jest.mock(
    '@/services/copy-trading-service',
    () => ({
        clearAllCopyTradingData: jest.fn(),
    }),
    { virtual: true }
);

jest.mock('../../utils/broadcast', () => ({
    contractStatus: jest.fn(),
    info: jest.fn(),
    log: jest.fn(),
    notify: jest.fn(),
}));

import Purchase from '../Purchase';
import Ticks from '../Ticks';
import { BEFORE_PURCHASE } from '../state/constants';

const createPurchaseEngine = () => {
    const Engine = Purchase(class {});
    const engine = new Engine();
    engine.store = {
        dispatch: jest.fn(),
        getState: jest.fn(() => ({ scope: BEFORE_PURCHASE })),
    };
    engine.tradeOptions = {
        amount: 1,
        basis: 'stake',
        currency: 'USD',
        duration: 1,
        duration_unit: 't',
        symbol: 'R_10',
    };
    engine.options = { symbol: 'R_10', timeMachineEnabled: false };
    engine.accountInfo = { loginid: 'VRTC1' };
    engine.is_proposal_subscription_required = false;
    engine.buyWithFastContractStream = jest.fn(() =>
        Promise.resolve({
            buy: {
                buy_price: 1,
                contract_id: 'contract-1',
                longcode: 'test contract',
                transaction_id: 'transaction-1',
            },
        })
    );
    engine.subscribeOpenContractSilently = jest.fn();
    engine.updateAndReturnTotalRuns = jest.fn(() => 1);
    engine.completePredictionHedgeAutoMarketPurchase = jest.fn();
    return engine;
};

describe('Default Bot purchase routing', () => {
    it('keeps the legacy Normal purchase on the workspace symbol', async () => {
        const engine = createPurchaseEngine();

        await engine.purchase('CALL');

        expect(engine.buyWithFastContractStream).toHaveBeenCalledTimes(1);
        expect(engine.buyWithFastContractStream.mock.calls[0][0]).toEqual(
            expect.objectContaining({
                parameters: expect.objectContaining({ contract_type: 'CALL', symbol: 'R_10' }),
            })
        );
    });

    it('passes an Auto-Market signal symbol and action into the same purchase path', async () => {
        const engine = createPurchaseEngine();
        engine.defaultBotStrategyPendingExecution = {
            actions: [{ contract: 'DIGITODD' }],
            pathId: 'path-1',
            signalKey: 'signal-1',
            symbol: 'R_50',
        };
        engine.beginPredictionHedgeAutoMarketPurchase = jest.fn(() => ({ symbol: 'R_50' }));

        await engine.purchaseDefaultStrategyActions('CALL');

        expect(engine.buyWithFastContractStream).toHaveBeenCalledTimes(1);
        expect(engine.buyWithFastContractStream.mock.calls[0][0]).toEqual(
            expect.objectContaining({
                parameters: expect.objectContaining({ contract_type: 'DIGITODD', symbol: 'R_50' }),
            })
        );
        expect(engine.completePredictionHedgeAutoMarketPurchase).toHaveBeenCalledTimes(1);
        expect(engine.defaultBotStrategyPendingExecution).toBeNull();
    });
});

describe('Default Bot Auto-Market signal reservation', () => {
    it('restores the accepted strategy action while entry analysis is bypassed', () => {
        const Engine = Ticks(class {});
        const engine = new Engine();
        engine.shouldBypassPredictionHedgeEntry = jest.fn(() => true);
        engine.stageDefaultBotStrategyImmediateExecution = jest.fn(() => false);
        engine.stagePredictionHedgeRecoveryStrategyExecution = jest.fn(() => true);

        expect(engine.isUniversalEntryTrigger({ mode: 'default_strategy' })).toBe(true);
        expect(engine.stagePredictionHedgeRecoveryStrategyExecution).toHaveBeenCalledTimes(1);
    });

    it('allows a confirmed candidate to be consumed only once', () => {
        const Engine = Ticks(class {});
        const engine = new Engine();
        engine.predictionHedgeAutoMarketCandidate = {
            symbol: 'R_50',
            displayName: 'Volatility 50 Index',
            tickKey: '100:123.45',
            digits: [4, 5],
            actions: [{ contract: 'DIGITODD' }],
            consumed: false,
        };
        engine.predictionHedgeAutoMarketMonitor = { purchasePending: false };
        engine.canEvaluatePredictionHedgeSignal = jest.fn(() => true);
        engine.acceptPredictionHedgeEntrySignal = jest.fn();

        expect(engine.isUniversalEntryTrigger({ mode: 'default_strategy', autoMarketMonitor: true })).toBe(true);
        expect(engine.isUniversalEntryTrigger({ mode: 'default_strategy', autoMarketMonitor: true })).toBe(false);
        expect(engine.predictionHedgeAutoMarketCandidate.consumed).toBe(true);
        expect(engine.predictionHedgeAutoMarketPurchaseContext.symbol).toBe('R_50');
    });
});
