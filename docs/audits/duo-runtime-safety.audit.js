// Explicit acceptance probes, run separately from the established regression suite.
// Mocked broker/error delivery only. These assertions express required safety.
jest.mock('@/services/copy-trading-service', () => ({ clearAllCopyTradingData: jest.fn() }), { virtual: true });
jest.mock('../../src/external/bot-skeleton/services/api/api-base', () => ({ api_base: {
    account_info: { loginid: 'demo-audit', currency: 'USD' }, token: '',
} }));
jest.mock('../../src/external/bot-skeleton/services/tradeEngine/utils/broadcast', () => ({
    contract: jest.fn(), contractStatus: jest.fn(), info: jest.fn(), log: jest.fn(), notify: jest.fn(),
}));
jest.mock('../../src/external/bot-skeleton/services/tradeEngine/utils/helpers', () => ({
    ...jest.requireActual('../../src/external/bot-skeleton/services/tradeEngine/utils/helpers'),
    // Exercise the production retry callback with proposals already ready.
    recoverFromError: (_action, recover) => { recover('PriceMoved', () => Promise.resolve()); return Promise.resolve(); },
}));

import OpenContract from '../../src/external/bot-skeleton/services/tradeEngine/trade/OpenContract';
import Purchase from '../../src/external/bot-skeleton/services/tradeEngine/trade/Purchase';
import { BEFORE_PURCHASE } from '../../src/external/bot-skeleton/services/tradeEngine/trade/state/constants';

it('does not classify expired-but-unconfirmed open data as a sold contract', () => {
    const Engine = OpenContract(class {});
    const engine = new Engine();
    engine.setContractFlags({ is_sold: 0, is_expired: 1, status: 'open', sell_price: null });
    expect(engine.isExpired).toBe(true);
    expect(engine.isSold).toBe(false);
});

it('handles immediately ready PriceMoved recovery without reading an uninitialized subscription', () => {
    const Engine = Purchase(class {});
    const engine = new Engine();
    engine.store = {
        dispatch: jest.fn(),
        getState: () => ({ scope: BEFORE_PURCHASE, proposalsReady: true }),
        subscribe: jest.fn(() => jest.fn()),
    };
    engine.tradeOptions = { amount: 1, basis: 'stake', currency: 'USD', duration: 3, duration_unit: 't', symbol: 'R_100' };
    engine.options = { symbol: 'R_100', timeMachineEnabled: true };
    engine.runtimeSessionId = 1;
    engine.runtimeMonitorsStopped = false;
    engine.is_proposal_subscription_required = true;
    engine.selectProposal = () => ({ id: 'mock-proposal', askPrice: 1 });
    engine.prepareManagedStakeForPurchase = jest.fn();
    engine.renewProposalsAfterPurchase = jest.fn();
    engine.observer = { emit: jest.fn() };
    expect(() => engine.purchase('CALL')).not.toThrow();
});
