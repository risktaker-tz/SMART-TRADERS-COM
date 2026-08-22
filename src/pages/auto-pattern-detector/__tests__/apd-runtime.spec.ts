import {
    discoverStrategyMarkets,
    purchaseDigitContract,
    subscribeToContractSettlement,
} from '../../digit-trading-lab/digit-trading-engine';
import { APDRuntime } from '../apd-runtime';
import { DEFAULT_APD_CONFIG } from '../configuration';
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
        calculateNextStake: (config: { baseStake?: number }) => config.baseStake || 0.35,
        processTradeResult: (
            profit: number,
            config: { baseStake?: number; mmParam?: number },
            session: typeof defaultSession
        ) => {
            const isWin = profit > 0;
            const baseStake = config.baseStake || 0.35;
            return {
                session: {
                    ...session,
                    sessionPnl: session.sessionPnl + profit,
                    totalTrades: session.totalTrades + 1,
                    consecutiveWins: isWin ? session.consecutiveWins + 1 : 0,
                    consecutiveLosses: isWin ? 0 : session.consecutiveLosses + 1,
                    currentStake: isWin ? baseStake : baseStake * (config.mmParam || 1),
                },
                mmCycleJustReset: false,
            };
        },
        discoverStrategyMarkets: jest.fn(),
        getLastDigitForSymbol: jest.fn((quote: number) => Math.abs(Math.round(Number(quote) * 100)) % 10),
        purchaseDigitContract: jest.fn(),
        subscribeToContractSettlement: jest.fn(),
    };
});

const mockedDiscover = jest.mocked(discoverStrategyMarkets);
const mockedPurchase = jest.mocked(purchaseDigitContract);
const mockedSettlement = jest.mocked(subscribeToContractSettlement);

type RuntimeTestAccess = {
    queueSignal: (signal: APDSignal) => void;
    executeSignal: (signal: APDSignal, round: number) => Promise<void>;
    workers: Map<string, { engine: { isPatternCurrent: (patternId: string, patternVersion: number) => boolean } }>;
};

const makeConfig = (): APDConfig => ({
    ...JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG)),
    historySize: 100,
    dryRun: false,
    detector: {
        ...DEFAULT_APD_CONFIG.detector,
        minimumObservations: 10,
    },
});

const makeSignal = (sessionId: string, activationId = 'activation-1'): APDSignal => ({
    id: activationId,
    activationId,
    sessionId,
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'recovery',
    patternVersion: 0,
    target: { targetId: 'over:1', kind: 'over', barrier: 1, label: 'Over 1' },
    trigger: 0,
    context: [0],
    confidence: 1,
    hitRate: 1,
    sampleSize: 100,
    allowedRounds: 1,
    tickIndex: 100,
    epoch: 1_000,
    createdAt: Date.now(),
    isRecovery: true,
    recoveryKey: 'R_10|over:1|1',
});

const makeNormalSignal = (sessionId: string, activationId = 'activation-1'): APDSignal => {
    const signal = makeSignal(sessionId, activationId);
    delete signal.isRecovery;
    delete signal.recoveryKey;
    signal.patternId = 'pattern-1';
    signal.patternVersion = 1;
    return signal;
};

const createHarness = () => {
    let messageHandler: ((message: unknown) => void) | null = null;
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
        onMessage: () => ({
            subscribe: (handler: (message: unknown) => void) => {
                messageHandler = handler;
                return { unsubscribe: jest.fn() };
            },
        }),
        connection: { addEventListener: jest.fn(), removeEventListener: jest.fn() },
    };
    const onSummary = jest.fn();
    const onEvent = jest.fn();
    const onContract = jest.fn();
    const onContractStatus = jest.fn();
    const runtime = new APDRuntime({
        api: () => api,
        getBalance: () => 1_000,
        getCurrency: () => 'USD',
        getLoginId: () => 'VRTC1',
        onSummary,
        onEvent,
        onContract,
        onContractStatus,
    });
    return { runtime, api, onSummary, onEvent, onContract, onContractStatus, getMessageHandler: () => messageHandler };
};

describe('APDRuntime safety boundaries', () => {
    afterEach(() => {
        jest.useRealTimers();
    });

    beforeEach(() => {
        jest.clearAllMocks();
        mockedDiscover.mockResolvedValue([
            {
                symbol: 'R_10',
                display_name: 'Volatility 10 Index',
                contractTypes: ['DIGITOVER', 'DIGITUNDER', 'DIGITDIFF', 'DIGITEVEN', 'DIGITODD'],
            },
            {
                symbol: 'R_100',
                display_name: 'Volatility 100 Index',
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
        mockedSettlement.mockReturnValue({ unsubscribe: jest.fn() });
    });

    it('warms and subscribes every market with isolated history requests', async () => {
        const { runtime, api } = createHarness();
        await runtime.start(makeConfig());

        expect(api.send).toHaveBeenCalledWith(expect.objectContaining({ ticks_history: 'R_10' }));
        expect(api.send).toHaveBeenCalledWith(expect.objectContaining({ ticks_history: 'R_100' }));
        expect(api.send).toHaveBeenCalledWith({ ticks: 'R_10', subscribe: 1 });
        expect(api.send).toHaveBeenCalledWith({ ticks: 'R_100', subscribe: 1 });
        expect(runtime.getSummary().markets).toHaveLength(2);

        runtime.dispose();
    });

    it('cancels a queued signal before it can purchase after Stop', async () => {
        const { runtime } = createHarness();
        await runtime.start(makeConfig());
        jest.useFakeTimers();
        const sessionId = runtime.getSummary().sessionId!;

        (runtime as unknown as RuntimeTestAccess).queueSignal(makeSignal(sessionId));
        runtime.stop('Stopped by user.');
        jest.advanceTimersByTime(100);

        expect(mockedPurchase).not.toHaveBeenCalled();
        runtime.dispose();
    });

    it('purchases only once for a duplicate activation', async () => {
        const { runtime } = createHarness();
        await runtime.start(makeConfig());
        const signal = makeSignal(runtime.getSummary().sessionId!);
        const access = runtime as unknown as RuntimeTestAccess;

        await access.executeSignal(signal, 1);
        await access.executeSignal(signal, 1);

        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        runtime.dispose();
    });

    it('discards a second signal while the same market still has an open contract', async () => {
        const { runtime, onEvent } = createHarness();
        await runtime.start(makeConfig());
        const sessionId = runtime.getSummary().sessionId!;
        const access = runtime as unknown as RuntimeTestAccess;

        await access.executeSignal(makeSignal(sessionId, 'activation-1'), 1);
        await access.executeSignal(makeSignal(sessionId, 'activation-2'), 1);

        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_EXECUTION_REJECTED',
                activationId: 'activation-2',
                message: expect.stringContaining('accepted contract is still open'),
            })
        );
        runtime.dispose();
    });

    it('preserves the Deriv contract ID type for settlement matching and logs a usable purchase ID', async () => {
        const { runtime, onEvent } = createHarness();
        mockedPurchase.mockResolvedValueOnce({
            contract_id: 12345 as unknown as string,
            buy_price: 0.35,
            payout: 0.6,
            buy_time: 2_000,
            transaction_ids: { buy: 98765 },
            balance_after: 999.65,
        });
        await runtime.start(makeConfig());

        await (runtime as unknown as RuntimeTestAccess).executeSignal(makeSignal(runtime.getSummary().sessionId!), 1);

        expect(mockedSettlement).toHaveBeenCalledWith(12345, expect.any(Function), 1_000, expect.any(Function));
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_EXECUTION_PURCHASED',
                details: expect.objectContaining({
                    contractId: '12345',
                    transactionId: 98765,
                    market: 'R_10',
                }),
            })
        );
        runtime.dispose();
    });

    it('reports settlement for an accepted contract after Stop without starting another trade', async () => {
        const { runtime, onContract, onContractStatus } = createHarness();
        let settle: ((profit: number, contract: Record<string, unknown> | null) => void) | null = null;
        mockedSettlement.mockImplementation((_contractId, callback) => {
            settle = callback;
            return { unsubscribe: jest.fn() };
        });
        await runtime.start(makeConfig());
        await (runtime as unknown as RuntimeTestAccess).executeSignal(makeSignal(runtime.getSummary().sessionId!), 1);

        runtime.stop('Stopped by user.');
        settle?.(0.25, { contract_id: 'contract-1', is_sold: 1, status: 'won', profit: 0.25 });

        expect(onContractStatus).toHaveBeenCalledWith(
            expect.objectContaining({ contract_id: 'contract-1', is_sold: 1, is_completed: true })
        );
        expect(onContract).toHaveBeenLastCalledWith(
            expect.objectContaining({
                contract_id: 'contract-1',
                underlying_symbol: 'R_10',
                display_name: 'Volatility 10 Index',
                is_sold: 1,
                is_completed: true,
                profit: 0.25,
            })
        );
        expect(mockedPurchase).toHaveBeenCalledTimes(1);
        runtime.dispose();
    });

    it('locks immediate recovery to the losing market and resets after the configured attempt limit', async () => {
        const { runtime, onEvent } = createHarness();
        const settlements = new Map<string, (profit: number, contract: Record<string, unknown> | null) => void>();
        let purchaseNumber = 0;
        mockedPurchase.mockImplementation(async request => {
            purchaseNumber += 1;
            return {
                contract_id: `contract-${purchaseNumber}`,
                buy_price: request.stake,
                payout: request.stake * 1.8,
                buy_time: 2_000 + purchaseNumber,
                transaction_ids: { buy: `buy-${purchaseNumber}` },
            };
        });
        mockedSettlement.mockImplementation((contractId, callback) => {
            settlements.set(String(contractId), callback);
            return { unsubscribe: jest.fn() };
        });
        await runtime.start({ ...makeConfig(), maximumImmediateRecoveryAttempts: 1 });
        const sessionId = runtime.getSummary().sessionId!;
        const access = runtime as unknown as RuntimeTestAccess;
        access.workers.forEach(worker => jest.spyOn(worker.engine, 'isPatternCurrent').mockReturnValue(true));

        await access.executeSignal(makeNormalSignal(sessionId), 1);
        settlements.get('contract-1')?.(-0.35, { contract_id: 'contract-1', is_sold: 1, status: 'lost' });
        await Promise.resolve();
        await Promise.resolve();

        expect(mockedPurchase).toHaveBeenCalledTimes(2);
        expect(mockedPurchase).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({ symbol: 'R_10', contractType: 'DIGITOVER', barrier: 1 }),
            expect.any(Object)
        );

        const competingSignal = {
            ...makeNormalSignal(sessionId, 'activation-other-market'),
            market: 'R_100',
            marketName: 'Volatility 100 Index',
        };
        await access.executeSignal(competingSignal, 1);
        expect(mockedPurchase).toHaveBeenCalledTimes(2);

        settlements.get('contract-2')?.(-0.7, { contract_id: 'contract-2', is_sold: 1, status: 'lost' });
        await Promise.resolve();
        await Promise.resolve();

        expect(mockedPurchase).toHaveBeenCalledTimes(2);
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'APD_RECOVERY_CLEARED',
                market: 'R_10',
                message: expect.stringContaining('1-attempt recovery limit'),
            })
        );
        runtime.dispose();
    });
});
