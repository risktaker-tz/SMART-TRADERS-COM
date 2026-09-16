import {
    discoverStrategyMarkets,
    purchaseDigitContract,
    subscribeToContractSettlement,
} from '../../digit-trading-lab/digit-trading-engine';
import { APDRuntime } from '../apd-runtime';
import { DEFAULT_APD_CONFIG } from '../configuration';
import type { APDIntelligenceController } from '../intelligence/types';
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

const makeSignal = (sessionId: string, activationId = 'activation-intel'): APDSignal => ({
    id: activationId,
    activationId,
    sessionId,
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'recovery',
    patternVersion: 0,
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
    isRecovery: true,
    recoveryKey: 'R_10|over:1|1',
});

type RuntimeTestAccess = {
    executeSignal: (signal: APDSignal, round: number) => Promise<void>;
};

const createHarness = (intelligence?: APDIntelligenceController) => {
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
        intelligence,
    });
    return { runtime, onEvent, api };
};

describe('APD runtime — Adaptive Market Intelligence integration points', () => {
    beforeEach(() => {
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
        mockedSettlement.mockReturnValue({ unsubscribe: () => undefined });
    });

    it('behaves identically when no intelligence controller is provided', async () => {
        const { runtime } = createHarness();
        await runtime.start(makeConfig());
        await (runtime as unknown as RuntimeTestAccess).executeSignal(makeSignal(runtime.getSummary().sessionId!), 1);
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        runtime.dispose();
    });

    it('shares warmed history once with the observer and creates no extra requests or subscriptions', async () => {
        const hydrateMarket = jest.fn();
        const marketStreamReady = jest.fn();
        const { runtime, api } = createHarness({ isEnabled: () => true, hydrateMarket, marketStreamReady });
        await runtime.start(makeConfig());

        expect(hydrateMarket).toHaveBeenCalledWith('R_10', 'Volatility 10 Index', expect.any(Array), 100);
        expect(marketStreamReady).toHaveBeenCalledWith('R_10');
        const historyCalls = api.send.mock.calls.filter(call => 'ticks_history' in call[0]);
        // One history fetch + one tick subscription for the market — the
        // observer reuses both instead of duplicating them.
        expect(api.send).toHaveBeenCalledTimes(historyCalls.length + 1);
        runtime.dispose();
    });

    it('suppresses only on AVOID with an explainable event', async () => {
        const intelligence: APDIntelligenceController = {
            isEnabled: () => true,
            assessSignal: () => ({
                stance: 'cautionary',
                state: 'avoid',
                action: 'skip_shadow',
                source: 'exact',
                reliability: 0.31,
                sampleCount: 40,
                recentWinRate: 0.2,
                overallWinRate: 0.6,
                baselineWinRate: 0.6,
                reasons: ['Comparable contexts have repeatedly underperformed recently.'],
            }),
        };
        const { runtime, onEvent } = createHarness(intelligence);
        await runtime.start(makeConfig());
        const sessionId = runtime.getSummary().sessionId!;
        const signal = makeSignal(sessionId, 'activation-adaptive');
        delete signal.isRecovery;
        delete signal.recoveryKey;
        signal.patternId = 'pattern-1';
        signal.patternVersion = 1;
        (
            runtime as unknown as {
                workers: Map<string, { engine: { isPatternCurrent: () => boolean } }>;
            }
        ).workers.get('R_10')!.engine.isPatternCurrent = () => true;

        await (runtime as unknown as RuntimeTestAccess).executeSignal(signal, 1);

        expect(mockedPurchase).not.toHaveBeenCalled();
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_EXECUTION_REJECTED',
                message: expect.stringContaining('Adaptive Decision Control'),
            })
        );
        runtime.dispose();
    });

    it('allows a qualified signal through unchanged when the gate says CAUTION', async () => {
        const intelligence: APDIntelligenceController = {
            isEnabled: () => true,
            assessSignal: () => ({
                stance: 'cautionary',
                state: 'caution',
                action: 'allow_marked',
                source: 'exact',
                reliability: 0.5,
                sampleCount: 20,
                recentWinRate: 0.4,
                overallWinRate: 0.6,
                baselineWinRate: 0.6,
                reasons: ['Weakened but not enough to block.'],
            }),
        };
        const { runtime } = createHarness(intelligence);
        await runtime.start(makeConfig());
        const sessionId = runtime.getSummary().sessionId!;
        // Bypass the arbiter's pattern-currency check so this test isolates
        // the gate decision itself.
        (
            runtime as unknown as {
                workers: Map<string, { engine: { isPatternCurrent: () => boolean } }>;
            }
        ).workers.get('R_10')!.engine.isPatternCurrent = () => true;
        const signal = makeSignal(sessionId, 'activation-caution');
        delete signal.isRecovery;
        delete signal.recoveryKey;
        signal.patternId = 'pattern-1';
        signal.patternVersion = 1;

        await (runtime as unknown as RuntimeTestAccess).executeSignal(signal, 1);

        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        runtime.dispose();
    });

    it('never consults adaptive assessment for recovery trades', async () => {
        const assess = jest.fn().mockReturnValue(null);
        const { runtime } = createHarness({ isEnabled: () => true, assessSignal: assess });
        await runtime.start(makeConfig());

        await (runtime as unknown as RuntimeTestAccess).executeSignal(
            makeSignal(runtime.getSummary().sessionId!, 'recovery-1'),
            1
        );

        expect(assess).not.toHaveBeenCalled();
        runtime.dispose();
    });
});
