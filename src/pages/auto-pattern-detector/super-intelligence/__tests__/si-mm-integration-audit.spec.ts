import type { APDSignal, APDTick } from '../../types';
import type { VirtualProposalResult } from '../../virtual-proposal';
import {
    calculateSandboxMmStake,
    createSandboxMmPolicyState,
    type SandboxMmPolicyConfig,
    settleSandboxMmPolicy,
} from '../sandbox/mm-policy';
import { SandboxPolicyPortfolio, type SandboxPolicyPortfolioSnapshot } from '../sandbox/policy-portfolio';
import { SuperIntelligenceService, type SuperIntelligenceServiceDependencies } from '../service';
import { SuperMarketWorker } from '../specialists';

const risk = (virtualEquity: number, maxRisk = virtualEquity, minStake = 0.35) => ({
    virtualEquity,
    maxRisk,
    minStake,
});

const settle = (
    config: SandboxMmPolicyConfig,
    state: ReturnType<typeof createSandboxMmPolicyState>,
    outcome: 'win' | 'loss',
    pnl: number
) => settleSandboxMmPolicy(config, state, { outcome, pnl });

const history = (): APDTick[] => [
    { epoch: 100, price: 1_000.01, digit: 1 },
    { epoch: 101, price: 1_000.02, digit: 2 },
];

const signal = (activationId: string, patternVersion: number, tickIndex: number, epoch: number): APDSignal => ({
    id: activationId,
    activationId,
    sessionId: 'audit-run',
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'audit-pattern',
    patternVersion,
    target: { targetId: 'over-4', kind: 'over', barrier: 4, label: 'Over 4' },
    trigger: 7,
    context: [2, 7],
    confidence: 0.8,
    hitRate: 0.75,
    sampleSize: 100,
    allowedRounds: 1,
    tickIndex,
    epoch,
    createdAt: 1_000 + tickIndex,
});

const flushPromises = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
};

describe('Phase 4 Super Intelligence MM integration audit', () => {
    const services: SuperIntelligenceService[] = [];

    beforeEach(() => window.localStorage.clear());

    afterEach(() => {
        services.splice(0).forEach(service => service.setEnabled(false));
    });

    it('keeps service strategy evidence isolated while sizing each percentage policy from current equity', async () => {
        const requestedStakes: number[] = [];
        const quoteVirtualContract: NonNullable<
            SuperIntelligenceServiceDependencies['quoteVirtualContract']
        > = async input => {
            requestedStakes.push(input.stake);
            const payout = Math.round(input.stake * 1.8 * 100) / 100;
            return {
                schemaVersion: 2,
                proposalId: `audit-proposal-${requestedStakes.length}`,
                symbol: input.symbol,
                kind: input.kind,
                contractType: 'DIGITOVER',
                barrier: input.barrier,
                durationTicks: input.durationTicks,
                requestedStake: input.stake,
                currency: 'USD',
                askPrice: input.stake,
                payout,
                netWin: payout - input.stake,
                payoutRate: (payout - input.stake) / input.stake,
                breakEvenWinRate: input.stake / payout,
                spot: 1_000.02,
                spotTime: 101,
                dateStart: 101,
                receivedAt: 1_001,
            } satisfies VirtualProposalResult;
        };
        const service = new SuperIntelligenceService({ quoteVirtualContract });
        services.push(service);
        service.setEnabled(true);
        service.setLearning(true);
        service.setResearch(true);
        service.setAuthenticatedUser('CR-MM-AUDIT');
        service.syncScope(['R_10'], new Set());
        await service.getController().sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR-MM-AUDIT', 'audit-run');
        service.getController().hydrateMarket?.('R_10', 'Volatility 10 Index', history(), 1_000);

        const internals = service as unknown as {
            workers: Map<string, SuperMarketWorker>;
            openSandboxArm: (
                worker: SuperMarketWorker,
                source: APDSignal,
                barrier: number,
                baseline: 'candidate',
                hypothesisId: string
            ) => void;
        };
        const worker = internals.workers.get('R_10')!;

        internals.openSandboxArm(worker, signal('strategy-a-arm', 1, 10, 101), 4, 'candidate', 'strategy-a');
        await flushPromises();
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.09, digit: 9 } });

        internals.openSandboxArm(worker, signal('strategy-b-arm', 2, 11, 102), 4, 'candidate', 'strategy-b');
        await flushPromises();
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 103, price: 1_000.09, digit: 9 } });

        expect(requestedStakes).toEqual([1.25, 1.26]);
        const records = service.getTransparencyReport().policyPortfolio.records;
        const strategyA = records.find(record => record.strategyId === 'strategy-a');
        const strategyB = records.find(record => record.strategyId === 'strategy-b');
        expect(strategyA).toMatchObject({ kind: 'percentage-equity', performance: { trades: 1, wins: 1 } });
        expect(strategyB).toMatchObject({ kind: 'percentage-equity', performance: { trades: 1, wins: 1 } });
        expect(strategyA?.policyId).not.toBe(strategyB?.policyId);
    });

    it('derives add and Martingale progressions from base stake rather than the previous arbitrary stake', () => {
        const addConfig = {
            policyId: 'audit-add',
            kind: 'add-after-loss',
            baseStake: 1,
            addAmount: 0.5,
            maxLossSteps: 2,
        } as const;
        let addState = createSandboxMmPolicyState(addConfig);
        addState = settle(addConfig, addState, 'loss', -1);
        addState = { ...addState, currentStake: 99 };
        expect(calculateSandboxMmStake(addConfig, addState, risk(100)).stake).toBe(1.5);
        addState = settle(addConfig, addState, 'loss', -1.5);
        expect(calculateSandboxMmStake(addConfig, addState, risk(100)).stake).toBe(2);

        const martingaleConfig = {
            policyId: 'audit-martingale',
            kind: 'martingale-from-base',
            baseStake: 0.5,
            multiplier: 2,
            maxLossSteps: 3,
        } as const;
        let martingaleState = createSandboxMmPolicyState(martingaleConfig);
        martingaleState = settle(martingaleConfig, martingaleState, 'loss', -0.5);
        martingaleState = { ...martingaleState, currentStake: 99 };
        expect(calculateSandboxMmStake(martingaleConfig, martingaleState, risk(100)).stake).toBe(1);
        martingaleState = settle(martingaleConfig, martingaleState, 'loss', -1);
        expect(calculateSandboxMmStake(martingaleConfig, martingaleState, risk(100)).stake).toBe(2);
    });

    it('compounds wins and losses independently and resets on the opposite outcome', () => {
        const winConfig = {
            policyId: 'audit-compound-win',
            kind: 'compound-win',
            baseStake: 1,
            growthPercent: 10,
            maxWinSteps: 3,
        } as const;
        let winState = createSandboxMmPolicyState(winConfig);
        winState = settle(winConfig, winState, 'win', 0.8);
        winState = settle(winConfig, winState, 'win', 0.88);
        expect(calculateSandboxMmStake(winConfig, winState, risk(100)).stake).toBe(1.21);
        winState = settle(winConfig, winState, 'loss', -1.21);
        expect(calculateSandboxMmStake(winConfig, winState, risk(100)).stake).toBe(1);

        const lossConfig = {
            policyId: 'audit-compound-loss',
            kind: 'compound-loss',
            baseStake: 1,
            growthPercent: 25,
            maxLossSteps: 2,
        } as const;
        let lossState = createSandboxMmPolicyState(lossConfig);
        lossState = settle(lossConfig, lossState, 'loss', -1);
        lossState = settle(lossConfig, lossState, 'loss', -1.25);
        expect(calculateSandboxMmStake(lossConfig, lossState, risk(100)).stake).toBe(1.56);
        lossState = settle(lossConfig, lossState, 'win', 1.3);
        expect(calculateSandboxMmStake(lossConfig, lossState, risk(100)).stake).toBe(1);
    });

    it('resets compound recovery only after exact cycle PnL is recovered and repeats from base', () => {
        const config = {
            policyId: 'audit-recovery',
            kind: 'compound-recovery-reset',
            baseStake: 1,
            winCompoundPercent: 10,
            recoveryMultiplier: 2,
            recoveryEscalationMultiplier: 2,
            maxRecoverySteps: 2,
        } as const;
        let state = createSandboxMmPolicyState(config);
        state = settle(config, state, 'win', 1);
        state = settle(config, state, 'loss', -2);
        expect(state).toMatchObject({ inRecovery: true, currentStake: 2, cyclePnl: -1 });

        state = settle(config, state, 'win', 0.5);
        expect(state).toMatchObject({ inRecovery: true, currentStake: 2, cyclePnl: -0.5 });
        state = settle(config, state, 'win', 0.5);
        expect(state).toMatchObject({
            inRecovery: false,
            currentStake: 1,
            cyclePnl: 0,
            cycleNumber: 2,
            consecutiveWins: 0,
            consecutiveLosses: 0,
        });
        expect(calculateSandboxMmStake(config, state, risk(100)).stake).toBe(1);
    });

    it('makes the capital risk budget authoritative over every policy request', () => {
        const config = {
            policyId: 'audit-risk-cap',
            kind: 'martingale-from-base',
            baseStake: 2,
            multiplier: 3,
            maxLossSteps: 4,
        } as const;
        const state = settle(config, createSandboxMmPolicyState(config), 'loss', -2);

        expect(calculateSandboxMmStake(config, state, risk(100, 1.237))).toMatchObject({
            allowed: true,
            desiredStake: 6,
            stake: 1.23,
            availableRisk: 1.23,
        });
        expect(calculateSandboxMmStake(config, state, risk(100, 0.349))).toMatchObject({
            allowed: false,
            stake: 0,
            reason: 'insufficient-budget',
        });
    });

    it('rejects malformed persisted records instead of accepting or silently repairing them', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const validSelection = portfolio.select({
            strategyId: 'valid-strategy',
            role: 'challenger',
            virtualEquity: 100,
            maxRisk: 2,
            minStake: 0.35,
        });
        portfolio.settle(validSelection.policyId, true, 1);
        const snapshot = portfolio.snapshot();
        const valid = snapshot.records[0];
        const malformed = [
            {
                ...valid,
                policyId: 'poisoned-strategy::compound-recovery-reset',
                strategyId: 'poisoned-strategy',
                kind: 'compound-recovery-reset' as const,
                state: {
                    ...valid.state,
                    policyId: 'poisoned-strategy::compound-recovery-reset',
                    kind: 'compound-recovery-reset' as const,
                    currentStake: null,
                },
            },
            {
                ...valid,
                policyId: 'identity-a::percentage-equity',
                strategyId: 'identity-b',
                state: { ...valid.state, policyId: 'identity-a::percentage-equity' },
            },
            {
                ...valid,
                policyId: 'bad-performance::percentage-equity',
                strategyId: 'bad-performance',
                state: { ...valid.state, policyId: 'bad-performance::percentage-equity' },
                performance: { ...valid.performance, trades: -1, pnl: null },
            },
        ] as unknown as SandboxPolicyPortfolioSnapshot['records'];

        const restored = new SandboxPolicyPortfolio(100, {
            ...snapshot,
            records: [valid, ...malformed],
        }).snapshot();

        expect(restored.records).toHaveLength(1);
        expect(restored.records[0].policyId).toBe(valid.policyId);
    });

    it('explores every challenger deterministically and does not remain idle on one policy', () => {
        const run = (): string[] => {
            const portfolio = new SandboxPolicyPortfolio(100);
            const kinds: string[] = [];
            for (let index = 0; index < 24; index += 1) {
                const selected = portfolio.select({
                    strategyId: 'exploration-strategy',
                    role: 'challenger',
                    virtualEquity: 100,
                    maxRisk: 2,
                    minStake: 0.35,
                });
                kinds.push(selected.kind);
                portfolio.settle(
                    selected.policyId,
                    selected.kind === 'compound-win',
                    selected.kind === 'compound-win' ? 1 : -0.2
                );
            }
            return kinds;
        };

        const firstRun = run();
        expect(run()).toEqual(firstRun);
        expect(new Set(firstRun)).toEqual(
            new Set([
                'percentage-equity',
                'add-after-loss',
                'martingale-from-base',
                'compound-win',
                'compound-loss',
                'compound-recovery-reset',
            ])
        );
    });
});
