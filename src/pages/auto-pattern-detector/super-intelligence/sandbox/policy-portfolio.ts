import {
    calculateSandboxMmStake,
    createSandboxMmPolicyState,
    type SandboxMmPolicyConfig,
    type SandboxMmPolicyKind,
    type SandboxMmPolicyState,
    type SandboxMmStakeDecision,
    settleSandboxMmPolicy,
} from './mm-policy';

const CHALLENGER_KINDS: readonly SandboxMmPolicyKind[] = [
    'percentage-equity',
    'add-after-loss',
    'martingale-from-base',
    'compound-win',
    'compound-loss',
    'compound-recovery-reset',
];
const MIN_EXPLORATION_TRADES = 4;
const EXPLORATION_INTERVAL = 7;
const MAX_POLICY_RECORDS = 256;

export interface SandboxPolicyPerformance {
    trades: number;
    wins: number;
    losses: number;
    pnl: number;
    peakPnl: number;
    maxDrawdown: number;
}

export interface SandboxPolicyRecordSnapshot {
    policyId: string;
    strategyId: string;
    kind: SandboxMmPolicyKind;
    state: SandboxMmPolicyState;
    performance: SandboxPolicyPerformance;
    lastSelected: number;
}

export interface SandboxPolicyPortfolioSnapshot {
    initialCapital: number;
    selectionSequence: number;
    records: SandboxPolicyRecordSnapshot[];
}

export interface SandboxPolicySelectionInput {
    strategyId: string;
    role: 'champion' | 'challenger';
    virtualEquity: number;
    maxRisk: number;
    minStake: number;
}

export interface SandboxPolicySelection {
    policyId: string;
    strategyId: string;
    kind: SandboxMmPolicyKind;
    stateRevision: number;
    decision: SandboxMmStakeDecision;
}

const roundCents = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const emptyPerformance = (): SandboxPolicyPerformance => ({
    trades: 0,
    wins: 0,
    losses: 0,
    pnl: 0,
    peakPnl: 0,
    maxDrawdown: 0,
});

const policyIdFor = (strategyId: string, kind: SandboxMmPolicyKind): string => `${strategyId}::${kind}`;

const configFor = (policyId: string, kind: SandboxMmPolicyKind, initialCapital: number): SandboxMmPolicyConfig => {
    const baseStake = Math.max(0.35, roundCents(initialCapital * 0.02));
    switch (kind) {
        case 'fixed-risk':
            return { policyId, kind, baseStake };
        case 'percentage-equity':
            return { policyId, kind, baseStake, percentage: 1.25 };
        case 'add-after-loss':
            return { policyId, kind, baseStake, addAmount: 0.35, maxLossSteps: 2 };
        case 'martingale-from-base':
            return { policyId, kind, baseStake, multiplier: 1.5, maxLossSteps: 2 };
        case 'compound-win':
            return { policyId, kind, baseStake, growthPercent: 10, maxWinSteps: 3 };
        case 'compound-loss':
            return { policyId, kind, baseStake, growthPercent: 10, maxLossSteps: 2 };
        case 'compound-recovery-reset':
            return {
                policyId,
                kind,
                baseStake,
                winCompoundPercent: 10,
                recoveryMultiplier: 2,
                recoveryEscalationMultiplier: 1.5,
                maxRecoverySteps: 2,
            };
    }
};

const cloneRecord = (record: SandboxPolicyRecordSnapshot): SandboxPolicyRecordSnapshot => ({
    ...record,
    state: { ...record.state },
    performance: { ...record.performance },
});

const isWholeNonNegative = (value: number): boolean => Number.isFinite(value) && Number.isInteger(value) && value >= 0;

const isValidPerformance = (performance: SandboxPolicyPerformance): boolean => {
    if (!performance) return false;
    const { trades, wins, losses, pnl, peakPnl, maxDrawdown } = performance;
    return (
        isWholeNonNegative(trades) &&
        isWholeNonNegative(wins) &&
        isWholeNonNegative(losses) &&
        wins + losses === trades &&
        Number.isFinite(pnl) &&
        Number.isFinite(peakPnl) &&
        Number.isFinite(maxDrawdown) &&
        peakPnl >= pnl &&
        maxDrawdown >= 0 &&
        maxDrawdown >= peakPnl - pnl
    );
};

/**
 * Bounded, deterministic policy research. Strategy identity and money-
 * management identity remain separate, and the wallet's maxRisk always wins.
 */
export class SandboxPolicyPortfolio {
    private initialCapital: number;
    private selectionSequence = 0;
    private readonly records = new Map<string, SandboxPolicyRecordSnapshot>();

    constructor(initialCapital: number, snapshot?: SandboxPolicyPortfolioSnapshot | null) {
        this.initialCapital = Math.max(1, roundCents(initialCapital));
        if (snapshot) this.restore(snapshot);
    }

    select(input: SandboxPolicySelectionInput): SandboxPolicySelection {
        const strategyId = input.strategyId.trim() || 'unidentified-strategy';
        const kind = input.role === 'champion' ? 'fixed-risk' : this.selectChallengerKind(strategyId);
        const record = this.ensureRecord(strategyId, kind);
        const config = configFor(record.policyId, record.kind, this.initialCapital);
        const decision = calculateSandboxMmStake(config, record.state, {
            virtualEquity: input.virtualEquity,
            maxRisk: input.maxRisk,
            minStake: input.minStake,
        });
        this.selectionSequence += 1;
        record.lastSelected = this.selectionSequence;
        return {
            policyId: record.policyId,
            strategyId,
            kind,
            stateRevision: record.state.revision,
            decision,
        };
    }

    settle(policyId: string, won: boolean, pnl: number): SandboxPolicyRecordSnapshot | null {
        const record = this.records.get(policyId);
        if (!record || !Number.isFinite(pnl)) return null;
        const config = configFor(record.policyId, record.kind, this.initialCapital);
        record.state = settleSandboxMmPolicy(config, record.state, {
            outcome: won ? 'win' : 'loss',
            pnl: roundCents(pnl),
        });
        const performance = record.performance;
        performance.trades += 1;
        performance.wins += won ? 1 : 0;
        performance.losses += won ? 0 : 1;
        performance.pnl = roundCents(performance.pnl + pnl);
        performance.peakPnl = Math.max(performance.peakPnl, performance.pnl);
        performance.maxDrawdown = Math.max(performance.maxDrawdown, performance.peakPnl - performance.pnl);
        return cloneRecord(record);
    }

    /** New capital cycle resets stake/recovery state but keeps policy evidence. */
    startNewCapitalCycle(initialCapital: number): void {
        this.initialCapital = Math.max(1, roundCents(initialCapital));
        this.records.forEach(record => {
            record.state = createSandboxMmPolicyState(configFor(record.policyId, record.kind, this.initialCapital));
        });
    }

    snapshot(): SandboxPolicyPortfolioSnapshot {
        return {
            initialCapital: this.initialCapital,
            selectionSequence: this.selectionSequence,
            records: [...this.records.values()].map(cloneRecord),
        };
    }

    restore(snapshot: SandboxPolicyPortfolioSnapshot): void {
        if (
            !snapshot ||
            !Number.isFinite(snapshot.initialCapital) ||
            snapshot.initialCapital <= 0 ||
            !isWholeNonNegative(snapshot.selectionSequence) ||
            !Array.isArray(snapshot.records)
        ) {
            return;
        }
        this.initialCapital = roundCents(snapshot.initialCapital);
        this.selectionSequence = snapshot.selectionSequence;
        this.records.clear();
        (snapshot.records ?? []).slice(-MAX_POLICY_RECORDS).forEach(candidate => {
            try {
                if (
                    !candidate ||
                    !candidate.strategyId?.trim() ||
                    candidate.policyId !== policyIdFor(candidate.strategyId, candidate.kind) ||
                    !isWholeNonNegative(candidate.lastSelected) ||
                    candidate.lastSelected > this.selectionSequence ||
                    !isValidPerformance(candidate.performance)
                ) {
                    throw new Error('Malformed persisted policy record.');
                }
                const config = configFor(candidate.policyId, candidate.kind, this.initialCapital);
                calculateSandboxMmStake(config, candidate.state, {
                    virtualEquity: this.initialCapital,
                    maxRisk: this.initialCapital,
                    minStake: 0.35,
                });
                this.records.set(candidate.policyId, cloneRecord(candidate));
            } catch {
                // Malformed persisted policy state is excluded, never repaired silently.
            }
        });
    }

    private selectChallengerKind(strategyId: string): SandboxMmPolicyKind {
        const records = CHALLENGER_KINDS.map(kind => this.ensureRecord(strategyId, kind));
        const leastTested = [...records].sort(
            (left, right) =>
                left.performance.trades - right.performance.trades ||
                CHALLENGER_KINDS.indexOf(left.kind) - CHALLENGER_KINDS.indexOf(right.kind)
        )[0];
        if (leastTested.performance.trades < MIN_EXPLORATION_TRADES) return leastTested.kind;
        if ((this.selectionSequence + 1) % EXPLORATION_INTERVAL === 0) return leastTested.kind;
        return [...records].sort((left, right) => this.policyScore(right) - this.policyScore(left))[0].kind;
    }

    private policyScore(record: SandboxPolicyRecordSnapshot): number {
        if (record.performance.trades === 0) return Number.NEGATIVE_INFINITY;
        const averagePnl = record.performance.pnl / record.performance.trades;
        const lossShare = record.performance.losses / record.performance.trades;
        return averagePnl - record.performance.maxDrawdown * 0.25 - lossShare * 0.01;
    }

    private ensureRecord(strategyId: string, kind: SandboxMmPolicyKind): SandboxPolicyRecordSnapshot {
        const policyId = policyIdFor(strategyId, kind);
        const existing = this.records.get(policyId);
        if (existing) return existing;
        if (this.records.size >= MAX_POLICY_RECORDS) {
            const oldest = [...this.records.values()].sort((left, right) => left.lastSelected - right.lastSelected)[0];
            if (oldest) this.records.delete(oldest.policyId);
        }
        const config = configFor(policyId, kind, this.initialCapital);
        const record: SandboxPolicyRecordSnapshot = {
            policyId,
            strategyId,
            kind,
            state: createSandboxMmPolicyState(config),
            performance: emptyPerformance(),
            lastSelected: 0,
        };
        this.records.set(policyId, record);
        return record;
    }
}
