export interface StrategyEconomicEvidence {
    strategyId: string;
    samples: number;
    wins: number;
    losses: number;
    normalizedReturn: number;
    expectedReturn: number;
    positiveExpectedValueSamples: number;
    payoutMultipleTotal: number;
    brierTotal: number;
    peakReturn: number;
    maxDrawdown: number;
    pairedSamples: number;
    upliftVsChampion: number;
    regretVsChampion: number;
    lastObservedAt: number;
}

export interface PolicyEconomicEvidence {
    policyId: string;
    samples: number;
    wins: number;
    losses: number;
    exactCost: number;
    exactPayoutCredited: number;
    realizedPnl: number;
    peakPnl: number;
    maxDrawdown: number;
}

export interface SandboxEconomicSnapshot {
    strategies: StrategyEconomicEvidence[];
    policies: PolicyEconomicEvidence[];
}

export interface SandboxEconomicObservation {
    experimentId: string;
    role: 'champion' | 'challenger';
    strategyId: string;
    policyId: string;
    estimatedWinProbability: number;
    askPrice: number;
    payout: number;
    won: boolean;
    observedAt: number;
}

interface PairResult {
    role: 'champion' | 'challenger';
    strategyId: string;
    normalizedReturn: number;
}

const MAX_EVIDENCE_RECORDS = 256;
const MAX_PENDING_PAIRS = 100;
const round = (value: number, places = 8): number => {
    const scale = 10 ** places;
    return Math.round((value + Number.EPSILON) * scale) / scale;
};
const validProbability = (value: number): boolean => Number.isFinite(value) && value >= 0 && value <= 1;
const validCount = (value: number): boolean => Number.isFinite(value) && Number.isInteger(value) && value >= 0;

const emptyStrategy = (strategyId: string): StrategyEconomicEvidence => ({
    strategyId,
    samples: 0,
    wins: 0,
    losses: 0,
    normalizedReturn: 0,
    expectedReturn: 0,
    positiveExpectedValueSamples: 0,
    payoutMultipleTotal: 0,
    brierTotal: 0,
    peakReturn: 0,
    maxDrawdown: 0,
    pairedSamples: 0,
    upliftVsChampion: 0,
    regretVsChampion: 0,
    lastObservedAt: 0,
});

const emptyPolicy = (policyId: string): PolicyEconomicEvidence => ({
    policyId,
    samples: 0,
    wins: 0,
    losses: 0,
    exactCost: 0,
    exactPayoutCredited: 0,
    realizedPnl: 0,
    peakPnl: 0,
    maxDrawdown: 0,
});

/**
 * Exact economic evidence with strategy quality normalized away from stake
 * size and policy performance kept in account currency.
 */
export class SandboxEconomicEvaluator {
    private readonly strategies = new Map<string, StrategyEconomicEvidence>();
    private readonly policies = new Map<string, PolicyEconomicEvidence>();
    private readonly pendingPairs = new Map<string, PairResult[]>();

    constructor(snapshot?: SandboxEconomicSnapshot | null) {
        if (snapshot) this.restore(snapshot);
    }

    record(observation: SandboxEconomicObservation): boolean {
        if (
            !observation.experimentId ||
            !observation.strategyId ||
            !observation.policyId ||
            !validProbability(observation.estimatedWinProbability) ||
            !Number.isFinite(observation.askPrice) ||
            observation.askPrice <= 0 ||
            !Number.isFinite(observation.payout) ||
            observation.payout < observation.askPrice ||
            !Number.isFinite(observation.observedAt) ||
            observation.observedAt <= 0
        ) {
            return false;
        }

        const creditedPayout = observation.won ? observation.payout : 0;
        const pnl = creditedPayout - observation.askPrice;
        const normalizedReturn = pnl / observation.askPrice;
        const expectedReturn =
            (observation.estimatedWinProbability * observation.payout - observation.askPrice) / observation.askPrice;
        const outcome = observation.won ? 1 : 0;

        const strategy = this.ensureStrategy(observation.strategyId);
        strategy.samples += 1;
        strategy.wins += observation.won ? 1 : 0;
        strategy.losses += observation.won ? 0 : 1;
        strategy.normalizedReturn = round(strategy.normalizedReturn + normalizedReturn);
        strategy.expectedReturn = round(strategy.expectedReturn + expectedReturn);
        strategy.positiveExpectedValueSamples += expectedReturn > 0 ? 1 : 0;
        strategy.payoutMultipleTotal = round(strategy.payoutMultipleTotal + observation.payout / observation.askPrice);
        strategy.brierTotal = round(strategy.brierTotal + (observation.estimatedWinProbability - outcome) ** 2);
        strategy.peakReturn = Math.max(strategy.peakReturn, strategy.normalizedReturn);
        strategy.maxDrawdown = Math.max(strategy.maxDrawdown, strategy.peakReturn - strategy.normalizedReturn);
        strategy.lastObservedAt = Math.max(strategy.lastObservedAt, observation.observedAt);

        const policy = this.ensurePolicy(observation.policyId);
        policy.samples += 1;
        policy.wins += observation.won ? 1 : 0;
        policy.losses += observation.won ? 0 : 1;
        policy.exactCost = round(policy.exactCost + observation.askPrice, 2);
        policy.exactPayoutCredited = round(policy.exactPayoutCredited + creditedPayout, 2);
        policy.realizedPnl = round(policy.realizedPnl + pnl, 2);
        policy.peakPnl = Math.max(policy.peakPnl, policy.realizedPnl);
        policy.maxDrawdown = Math.max(policy.maxDrawdown, policy.peakPnl - policy.realizedPnl);

        this.recordPair(observation.experimentId, {
            role: observation.role,
            strategyId: observation.strategyId,
            normalizedReturn,
        });
        return true;
    }

    snapshot(): SandboxEconomicSnapshot {
        return {
            strategies: [...this.strategies.values()]
                .sort((left, right) => left.strategyId.localeCompare(right.strategyId))
                .map(value => ({ ...value })),
            policies: [...this.policies.values()]
                .sort((left, right) => left.policyId.localeCompare(right.policyId))
                .map(value => ({ ...value })),
        };
    }

    restore(snapshot: SandboxEconomicSnapshot): void {
        this.strategies.clear();
        this.policies.clear();
        (snapshot.strategies ?? []).slice(-MAX_EVIDENCE_RECORDS).forEach(value => {
            if (this.validStrategy(value)) this.strategies.set(value.strategyId, { ...value });
        });
        (snapshot.policies ?? []).slice(-MAX_EVIDENCE_RECORDS).forEach(value => {
            if (this.validPolicy(value)) this.policies.set(value.policyId, { ...value });
        });
        this.pendingPairs.clear();
    }

    private recordPair(experimentId: string, result: PairResult): void {
        const existing = this.pendingPairs.get(experimentId) ?? [];
        if (existing.some(item => item.role === result.role)) return;
        existing.push(result);
        this.pendingPairs.set(experimentId, existing);
        const champion = existing.find(item => item.role === 'champion');
        const challenger = existing.find(item => item.role === 'challenger');
        if (!champion || !challenger) {
            while (this.pendingPairs.size > MAX_PENDING_PAIRS) {
                this.pendingPairs.delete(this.pendingPairs.keys().next().value as string);
            }
            return;
        }
        const strategy = this.strategies.get(challenger.strategyId);
        if (strategy) {
            const uplift = challenger.normalizedReturn - champion.normalizedReturn;
            strategy.pairedSamples += 1;
            strategy.upliftVsChampion = round(strategy.upliftVsChampion + uplift);
            if (challenger.normalizedReturn < champion.normalizedReturn) {
                strategy.regretVsChampion = round(strategy.regretVsChampion - uplift);
            }
        }
        this.pendingPairs.delete(experimentId);
    }

    private ensureStrategy(strategyId: string): StrategyEconomicEvidence {
        const existing = this.strategies.get(strategyId);
        if (existing) return existing;
        if (this.strategies.size >= MAX_EVIDENCE_RECORDS)
            this.strategies.delete(this.strategies.keys().next().value as string);
        const created = emptyStrategy(strategyId);
        this.strategies.set(strategyId, created);
        return created;
    }

    private ensurePolicy(policyId: string): PolicyEconomicEvidence {
        const existing = this.policies.get(policyId);
        if (existing) return existing;
        if (this.policies.size >= MAX_EVIDENCE_RECORDS)
            this.policies.delete(this.policies.keys().next().value as string);
        const created = emptyPolicy(policyId);
        this.policies.set(policyId, created);
        return created;
    }

    private validStrategy(value: StrategyEconomicEvidence): boolean {
        if (!value?.strategyId?.trim()) return false;
        const {
            samples,
            wins,
            losses,
            normalizedReturn,
            expectedReturn,
            positiveExpectedValueSamples,
            payoutMultipleTotal,
            brierTotal,
            peakReturn,
            maxDrawdown,
            pairedSamples,
            upliftVsChampion,
            regretVsChampion,
            lastObservedAt,
        } = value;
        return (
            validCount(samples) &&
            validCount(wins) &&
            validCount(losses) &&
            wins + losses === samples &&
            validCount(positiveExpectedValueSamples) &&
            positiveExpectedValueSamples <= samples &&
            Number.isFinite(payoutMultipleTotal) &&
            payoutMultipleTotal >= samples &&
            validCount(pairedSamples) &&
            pairedSamples <= samples &&
            Number.isFinite(normalizedReturn) &&
            Number.isFinite(expectedReturn) &&
            Number.isFinite(brierTotal) &&
            brierTotal >= 0 &&
            Number.isFinite(peakReturn) &&
            peakReturn >= normalizedReturn &&
            Number.isFinite(maxDrawdown) &&
            maxDrawdown >= 0 &&
            maxDrawdown >= peakReturn - normalizedReturn &&
            Number.isFinite(upliftVsChampion) &&
            Number.isFinite(regretVsChampion) &&
            regretVsChampion >= 0 &&
            Number.isFinite(lastObservedAt) &&
            lastObservedAt > 0
        );
    }

    private validPolicy(value: PolicyEconomicEvidence): boolean {
        if (!value?.policyId?.trim()) return false;
        const { samples, wins, losses, exactCost, exactPayoutCredited, realizedPnl, peakPnl, maxDrawdown } = value;
        return (
            validCount(samples) &&
            validCount(wins) &&
            validCount(losses) &&
            wins + losses === samples &&
            Number.isFinite(exactCost) &&
            exactCost >= 0 &&
            Number.isFinite(exactPayoutCredited) &&
            exactPayoutCredited >= 0 &&
            Number.isFinite(realizedPnl) &&
            Math.abs(realizedPnl - (exactPayoutCredited - exactCost)) <= 0.01 &&
            Number.isFinite(peakPnl) &&
            peakPnl >= realizedPnl &&
            Number.isFinite(maxDrawdown) &&
            maxDrawdown >= 0 &&
            maxDrawdown >= peakPnl - realizedPnl
        );
    }
}
