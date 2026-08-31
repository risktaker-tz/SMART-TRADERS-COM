import {
    discoverStrategyMarkets,
    purchaseDigitContract,
    subscribeToContractSettlement,
} from '../../digit-trading-lab/digit-trading-engine';
import { APDRuntime } from '../apd-runtime';
import { DEFAULT_APD_CONFIG } from '../configuration';
import { SuperIntelligenceService } from '../super-intelligence/service';
import type { APDSuperIntelligenceController } from '../super-intelligence/types';
import type { APDConfig, APDSignal } from '../types';

jest.mock('../../digit-trading-lab/digit-trading-engine', () => {
    const defaultSession = {
        isRunning: false,
        currentStake: 0.35,
        sessionPnl: 0,
        totalTrades: 0,
        wins: 0,
        losses: 0,
        consecutiveWins: 0,
        consecutiveLosses: 0,
        consecutiveWinProfit: 0,
        lossStreakAccumulatedLoss: 0,
        isRecoveryMode: false,
        recoveryWins: 0,
        recoveryCompleted: false,
        mmCycleStartPnl: 0,
        mmCycleStartTrades: 0,
        mmActiveTrades: 0,
        mmResetWins: 0,
        mmResetLosses: 0,
    };
    return {
        DEFAULT_CONFIG: {},
        DEFAULT_SESSION: defaultSession,
        calculateNextStake: (config: { baseStake?: number }, session: typeof defaultSession) =>
            config.baseStake || session.currentStake,
        processTradeResult: (profit: number, _config: unknown, session: typeof defaultSession) => ({
            session: {
                ...session,
                sessionPnl: session.sessionPnl + profit,
                totalTrades: session.totalTrades + 1,
                consecutiveWins: profit > 0 ? session.consecutiveWins + 1 : 0,
                consecutiveLosses: profit < 0 ? session.consecutiveLosses + 1 : 0,
            },
            mmCycleJustReset: false,
        }),
        discoverStrategyMarkets: jest.fn(),
        getLastDigitForSymbol: jest.fn((quote: number) => Math.abs(Math.round(Number(quote) * 100)) % 10),
        purchaseDigitContract: jest.fn(),
        subscribeToContractSettlement: jest.fn(),
    };
});

const mockedPurchase = jest.mocked(purchaseDigitContract);
const mockedSettlement = jest.mocked(subscribeToContractSettlement);
const mockedDiscover = jest.mocked(discoverStrategyMarkets);

const makeConfig = (): APDConfig => ({
    ...JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG)),
    historySize: 100,
    dryRun: false,
});

const makeSignal = (sessionId: string, activationId = 'activation-super'): APDSignal => ({
    id: activationId,
    activationId,
    sessionId,
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'pattern-1',
    patternVersion: 1,
    target: { targetId: 'over:1', kind: 'over', barrier: 1, label: 'Over 1' },
    trigger: 3,
    context: [3],
    confidence: 0.9,
    hitRate: 0.9,
    sampleSize: 200,
    allowedRounds: 1,
    tickIndex: 100,
    epoch: 5_000,
    createdAt: Date.now(),
});

type RuntimeTestAccess = {
    executeSignal: (signal: APDSignal, round: number) => Promise<void>;
};

type RuntimePrivate = {
    workers: Map<string, { engine: { isPatternCurrent: () => boolean } }>;
};

const createHarness = (
    options: {
        intelligence?: unknown;
        superIntelligence?: APDSuperIntelligenceController;
    } = {}
) => {
    const api = {
        send: jest.fn(async (request: Record<string, unknown>) => {
            if (request.ticks_history) {
                return {
                    history: {
                        prices: Array.from({ length: 100 }, (_, index) => 100 + (index % 10) / 100),
                        times: Array.from({ length: 100 }, (_, index) => 1_000 + index),
                    },
                };
            }
            if (request.ticks) return { subscription: { id: `ticks-${request.ticks}` } };
            return {};
        }),
        onMessage: () => ({ subscribe: () => ({ unsubscribe: () => undefined }) }),
        connection: { addEventListener: () => undefined, removeEventListener: () => undefined },
    };
    const onEvent = jest.fn();
    const runtime = new APDRuntime({
        api: () => api,
        getBalance: () => 1_000,
        getCurrency: () => 'USD',
        getLoginId: () => 'VRTC1',
        onSummary: () => undefined,
        onEvent,
        onContract: () => undefined,
        onContractStatus: () => undefined,
        ...(options as object),
    });
    return { runtime, onEvent, api };
};

const qualifiedSignal = (runtime: APDRuntime, activationId: string): APDSignal => {
    (runtime as unknown as RuntimePrivate).workers.get('R_10')!.engine.isPatternCurrent = () => true;
    const signal = makeSignal(runtime.getSummary().sessionId!, activationId);
    delete signal.isRecovery;
    delete signal.recoveryKey;
    return signal;
};

describe('APD runtime — Super Intelligence integration points', () => {
    beforeEach(() => {
        window.localStorage.clear();
        jest.clearAllMocks();
        mockedDiscover.mockResolvedValue([
            {
                symbol: 'R_10',
                display_name: 'Volatility 10 Index',
                contractTypes: ['DIGITOVER', 'DIGITUNDER', 'DIGITDIFF', 'DIGITEVEN', 'DIGITODD'],
            },
        ]);
        mockedPurchase.mockResolvedValue({
            contract_id: 'contract-1',
            buy_price: 0.35,
            payout: 0.6,
            buy_time: 2_000,
            transaction_ids: { buy: 'buy-1' },
        });
        mockedSettlement.mockReturnValue({ unsubscribe: () => undefined } as never);
    });

    it('passes the unique APD run ID into the Super Intelligence session boundary', async () => {
        const sessionStarted = jest.fn();
        const { runtime } = createHarness({ superIntelligence: { sessionStarted } });

        await runtime.start(makeConfig());

        expect(sessionStarted).toHaveBeenCalledWith(
            expect.objectContaining({ historySize: 100, duration: expect.any(Number) }),
            'VRTC1',
            runtime.getSummary().sessionId
        );
        runtimeDispose(runtime);
    });

    it('starts the core APD when optional intelligence session initialization never resolves', async () => {
        const never = new Promise<void>(() => undefined);
        const intelligenceSessionStarted = jest.fn(() => never);
        const superSessionStarted = jest.fn(() => never);
        const { runtime } = createHarness({
            intelligence: { sessionStarted: intelligenceSessionStarted },
            superIntelligence: { sessionStarted: superSessionStarted },
        });

        await expect(runtime.start(makeConfig())).resolves.toBeUndefined();

        expect(intelligenceSessionStarted).toHaveBeenCalledTimes(1);
        expect(superSessionStarted).toHaveBeenCalledTimes(1);
        expect(runtime.getSummary().runState).toBe('scanning');
        expect(runtime.getSummary().markets).toHaveLength(1);
        runtimeDispose(runtime);
    });

    it('Super Intelligence OFF ⇒ byte-identical purchases and event flow to baseline', async () => {
        // Baseline run — no SI controller at all.
        const baseline = createHarness();
        await baseline.runtime.start(makeConfig());
        await (baseline.runtime as unknown as RuntimeTestAccess).executeSignal(
            qualifiedSignal(baseline.runtime, 'baseline-1'),
            1
        );
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        const baselineParams = mockedPurchase.mock.calls[0][0];
        runtimeDispose(baseline.runtime);
        const eventNamesBaseline = collectEventNames(onEventsOf(baseline));

        // Second run — REAL SuperIntelligenceService attached but every mode OFF.
        jest.clearAllMocks();
        mockedPurchase.mockResolvedValue({
            contract_id: 'contract-1',
            buy_price: 0.35,
            payout: 0.6,
            buy_time: 2_000,
            transaction_ids: { buy: 'buy-1' },
        });
        mockedSettlement.mockReturnValue({ unsubscribe: () => undefined } as never);
        const service = new SuperIntelligenceService();
        expect(service.isEnabled()).toBe(false);
        const withDisabled = createHarness({ superIntelligence: service.getController() });
        await withDisabled.runtime.start(makeConfig());
        await (withDisabled.runtime as unknown as RuntimeTestAccess).executeSignal(
            qualifiedSignal(withDisabled.runtime, 'disabled-1'),
            1
        );
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        expect(mockedPurchase.mock.calls[0][0]).toEqual(baselineParams);
        expect(collectEventNames(onEventsOf(withDisabled))).toEqual(eventNamesBaseline);
        runtimeDispose(withDisabled.runtime);
    });

    it('treats an observer callback as non-influential while decision influence is off', async () => {
        const assessQualifiedSignal = jest.fn(() => ({
            action: 'recommend_trigger' as const,
            state: 'support' as const,
            reasons: ['This observer result must not influence execution.'],
            reliability: 1,
            sampleCount: 1_000,
            trigger: { kind: 'over' as const, originalBarrier: 1, recommendedBarrier: 3, knowledgeId: 'kn:off' },
        }));
        const { runtime, onEvent } = createHarness({
            superIntelligence: {
                isEnabled: () => true,
                canInfluence: () => false,
                assessQualifiedSignal,
            },
        });
        await runtime.start(makeConfig());

        await (runtime as unknown as RuntimeTestAccess).executeSignal(qualifiedSignal(runtime, 'observer-only'), 1);

        expect(assessQualifiedSignal).toHaveBeenCalledTimes(1);
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        expect(mockedPurchase.mock.calls[0][0]).toEqual(expect.objectContaining({ barrier: 1 }));
        expect(
            onEvent.mock.calls.some(
                call =>
                    (call[0] as { name: string; message: string }).name === 'APD_INTELLIGENCE' &&
                    (call[0] as { name: string; message: string }).message.includes('advice')
            )
        ).toBe(false);
        runtime.dispose();
    });

    it('mature AVOID suppresses only an already-qualified NON-recovery signal, with explanation', async () => {
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: () => ({
                action: 'avoid_shadow',
                state: 'avoid',
                reasons: ['Recent context performance 0W/5L is below the avoid threshold.'],
                reliability: 0.4,
                sampleCount: 9,
            }),
        };
        const { runtime, onEvent } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());

        const fresh = qualifiedSignal(runtime, 'avoid-1');
        await (runtime as unknown as RuntimeTestAccess).executeSignal(fresh, 1);
        expect(mockedPurchase).not.toHaveBeenCalled();
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_EXECUTION_REJECTED',
                message: expect.stringContaining('Super Intelligence'),
                details: expect.objectContaining({ superDecision: 'avoid' }),
            })
        );

        // Recovery signals are exempt by law.
        const recovery = makeSignal(runtime.getSummary().sessionId!, 'recovery-si');
        recovery.isRecovery = true;
        recovery.recoveryKey = 'R_10|over:1|1';
        await (runtime as unknown as RuntimeTestAccess).executeSignal(recovery, 1);
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        runtime.dispose();
    });

    it('recommend_trigger substitutes ONLY the purchase barrier — locks/stake untouched', async () => {
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: () => ({
                action: 'recommend_trigger',
                state: 'support',
                reasons: ['Mature promoted knowledge favours barrier 3 in this context.'],
                reliability: 0.7,
                sampleCount: 12,
                trigger: { kind: 'over', originalBarrier: 1, recommendedBarrier: 3, knowledgeId: 'kn:x' },
            }),
        };
        const { runtime, onEvent } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());
        const signal = qualifiedSignal(runtime, 'reco-1');

        await (runtime as unknown as RuntimeTestAccess).executeSignal(signal, 1);

        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        const params = mockedPurchase.mock.calls[0][0] as Record<string, unknown>;
        expect(params.barrier).toBe(3); // substituted
        expect(params.contractType).toBe('DIGITOVER'); // family unchanged
        expect(params.stake).toBe(0.35); // money management untouched
        expect(params.duration).toBe(makeConfig().duration);
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_EXECUTION_REQUESTED',
                details: expect.objectContaining({
                    superOriginalTrigger: 1,
                    superAppliedTrigger: 3,
                    stake: 0.35,
                }),
            })
        );
        runtime.dispose();
    });

    it.each([
        {
            name: 'a different contract family',
            trigger: { kind: 'under' as const, originalBarrier: 1, recommendedBarrier: 8, knowledgeId: 'kn:family' },
        },
        {
            name: 'a mismatched original barrier',
            trigger: { kind: 'over' as const, originalBarrier: 2, recommendedBarrier: 3, knowledgeId: 'kn:source' },
        },
        {
            name: 'an invalid boundary barrier',
            trigger: { kind: 'over' as const, originalBarrier: 1, recommendedBarrier: 9, knowledgeId: 'kn:boundary' },
        },
        {
            name: 'a target the user did not enable',
            trigger: { kind: 'over' as const, originalBarrier: 1, recommendedBarrier: 8, knowledgeId: 'kn:disabled' },
        },
    ])('ignores Super Intelligence advice containing $name', async ({ trigger }) => {
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: () => ({
                action: 'recommend_trigger',
                state: 'support',
                reasons: ['Injected recommendation.'],
                reliability: 0.99,
                sampleCount: 1_000,
                trigger,
            }),
        };
        const { runtime, onEvent } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());

        await (runtime as unknown as RuntimeTestAccess).executeSignal(
            qualifiedSignal(runtime, `invalid-${trigger.knowledgeId}`),
            1
        );

        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        expect(mockedPurchase.mock.calls[0][0]).toEqual(
            expect.objectContaining({ contractType: 'DIGITOVER', barrier: 1 })
        );
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_INTELLIGENCE',
                message: expect.stringContaining('advice was ignored'),
            })
        );
        runtime.dispose();
    });

    it('rejects a signal that becomes stale while Super Intelligence is reviewing it', async () => {
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: signal => {
                signal.createdAt = Date.now() - 5_001;
                return {
                    action: 'allow',
                    state: 'support',
                    reasons: ['Late advice.'],
                    reliability: 0.9,
                    sampleCount: 100,
                };
            },
        };
        const { runtime, onEvent } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());

        await (runtime as unknown as RuntimeTestAccess).executeSignal(
            qualifiedSignal(runtime, 'stale-after-advice'),
            1
        );

        expect(mockedPurchase).not.toHaveBeenCalled();
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_EXECUTION_REJECTED',
                message: expect.stringContaining('changed during Super Intelligence review'),
            })
        );
        runtime.dispose();
    });

    it('ignores advice that exceeds the synchronous influence budget and executes baseline APD', async () => {
        let now = Date.now();
        const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now);
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: () => {
                now += 26;
                return {
                    action: 'recommend_trigger',
                    state: 'support',
                    reasons: ['Late recommendation.'],
                    reliability: 0.99,
                    sampleCount: 1_000,
                    trigger: { kind: 'over', originalBarrier: 1, recommendedBarrier: 3, knowledgeId: 'kn:slow' },
                };
            },
        };
        const { runtime, onEvent } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());

        await (runtime as unknown as RuntimeTestAccess).executeSignal(qualifiedSignal(runtime, 'slow-advice'), 1);

        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        expect(mockedPurchase.mock.calls[0][0]).toEqual(expect.objectContaining({ barrier: 1 }));
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_INTELLIGENCE',
                message: expect.stringContaining('exceeded its execution budget'),
            })
        );
        runtime.dispose();
        nowSpy.mockRestore();
    });

    it('allow/support verdicts continue the UNCHANGED pipeline', async () => {
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: () => ({
                action: 'allow',
                state: 'support',
                reasons: ['Promoted knowledge confirms this context.'],
                reliability: 0.8,
                sampleCount: 30,
            }),
        };
        const { runtime } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());
        await (runtime as unknown as RuntimeTestAccess).executeSignal(qualifiedSignal(runtime, 'support-1'), 1);
        const params = mockedPurchase.mock.calls[0][0] as Record<string, unknown>;
        expect(params.barrier).toBe(1); // original trigger preserved
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        runtime.dispose();
    });

    it('failure injection: a crashing Super Intelligence can never disturb trading', async () => {
        const superIntelligence: APDSuperIntelligenceController = {
            isEnabled: () => true,
            assessQualifiedSignal: () => {
                throw new Error('research layer exploded');
            },
            observeTick: () => {
                throw new Error('boom');
            },
            settlementRecorded: () => {
                throw new Error('boom');
            },
        };
        const { runtime } = createHarness({ superIntelligence });
        await runtime.start(makeConfig());
        await (runtime as unknown as RuntimeTestAccess).executeSignal(qualifiedSignal(runtime, 'crash-1'), 1);
        expect(mockedPurchase).toHaveBeenCalledTimes(1); // trade executed normally
        const params = mockedPurchase.mock.calls[0][0] as Record<string, unknown>;
        expect(params.barrier).toBe(1);
        runtime.dispose();
    });

    it('creates zero extra API traffic beyond the shared history + one subscription', async () => {
        const service = new SuperIntelligenceService();
        service.setEnabled(true);
        service.setLearning(true);
        const { runtime, api } = createHarness({
            superIntelligence: service.getController(),
        });
        await runtime.start(makeConfig());
        const historyCalls = api.send.mock.calls.filter(call => 'ticks_history' in call[0]);
        expect(api.send).toHaveBeenCalledTimes(historyCalls.length + 1);
        runtime.dispose();
    });

    function onEventsOf(harness: { onEvent: jest.Mock }) {
        return harness.onEvent;
    }

    function collectEventNames(onEvent: jest.Mock): string[] {
        return onEvent.mock.calls.map(call => (call[0] as { name: string }).name);
    }

    function runtimeDispose(runtime: APDRuntime): void {
        runtime.dispose();
    }
});
