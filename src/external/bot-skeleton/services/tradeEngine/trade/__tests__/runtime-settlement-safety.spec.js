jest.mock('@/services/copy-trading-service', () => ({ clearAllCopyTradingData: jest.fn() }), { virtual: true });
jest.mock('../../../api/api-base', () => ({ api_base: {
    account_info: { loginid: 'demo-safety', currency: 'USD' }, token: '',
} }));
jest.mock('../../utils/broadcast', () => ({
    contract: jest.fn(), contractStatus: jest.fn(), info: jest.fn(), log: jest.fn(), notify: jest.fn(),
}));
jest.mock('../../utils/helpers', () => ({
    ...jest.requireActual('../../utils/helpers'), recoverFromError: jest.fn(),
}));

import OpenContract from '../OpenContract';
import Purchase from '../Purchase';
import { BEFORE_PURCHASE } from '../state/constants';
import { recoverFromError } from '../../utils/helpers';
import { contractStatus } from '../../utils/broadcast';

it.each([undefined, null, 0, '0', '1.81'])(
    'keeps expired open data unconfirmed when sell_price is %s', sell_price => {
        const Engine = OpenContract(class {});
        const engine = new Engine();
        engine.setContractFlags({ is_sold: 0, is_expired: 1, status: 'open', sell_price });
        expect(engine.isExpired).toBe(true);
        expect(engine.isSold).toBe(false);
    }
);

it.each([
    { is_sold: 1, sell_price: 0, status: 'lost' },
    { is_sold: 1, sell_price: 1.81, status: 'won' },
    { is_sold: 0, sell_price: 0, status: 'sold' },
])('retains confirmed settlement including a zero payout: %j', contract => {
    const Engine = OpenContract(class {});
    const engine = new Engine();
    engine.setContractFlags({ ...contract, is_expired: 1 });
    expect(engine.isSold).toBe(true);
});

it('keeps a detached contract tracked until actual settlement is confirmed', () => {
    const Engine = OpenContract(class {});
    const engine = new Engine();
    engine.detachedRuntimeContractIds = new Set(['owned']);
    engine.store = { dispatch: jest.fn() };
    engine.handleOpenContract({ contract_id: 'owned', is_sold: 0, is_expired: 1, status: 'open', sell_price: null });
    expect(engine.detachedRuntimeContractIds.has('owned')).toBe(true);
    expect(contractStatus).not.toHaveBeenCalled();
    engine.handleOpenContract({ contract_id: 'owned', is_sold: 1, status: 'lost', sell_price: 0, transaction_ids: { sell: 'sell' } });
    expect(engine.detachedRuntimeContractIds.has('owned')).toBe(false);
    expect(contractStatus).toHaveBeenCalledTimes(1);
    expect(engine.store.dispatch).not.toHaveBeenCalled();
});

it.each([true, false])('initializes recovery before checking ready=%s, then unsubscribes exactly once', async initiallyReady => {
    const Engine = Purchase(class {});
    const engine = new Engine();
    let ready = initiallyReady;
    const listeners = new Set();
    const unsubscribe = jest.fn(listener => listeners.delete(listener));
    engine.store = {
        dispatch: jest.fn(),
        getState: () => ({ scope: BEFORE_PURCHASE, proposalsReady: ready }),
        subscribe: jest.fn(listener => { listeners.add(listener); return () => unsubscribe(listener); }),
    };
    engine.tradeOptions = { amount: 1, basis: 'stake', currency: 'USD', duration: 3, duration_unit: 't', symbol: 'R_100' };
    engine.options = { symbol: 'R_100', timeMachineEnabled: true };
    engine.accountInfo = { loginid: 'demo-safety' };
    engine.runtimeSessionId = 1;
    engine.runtimeMonitorsStopped = false;
    engine.is_proposal_subscription_required = true;
    engine.selectProposal = () => ({ id: 'mock-proposal', askPrice: 1 });
    engine.prepareManagedStakeForPurchase = jest.fn();
    engine.renewProposalsAfterPurchase = jest.fn();
    engine.subscribeOpenContractSilently = jest.fn();
    engine.ensureOpenContractStream = jest.fn(() => Promise.resolve(true));
    engine.updateAndReturnTotalRuns = jest.fn(() => 1);
    engine.observer = { emit: jest.fn() };
    const delay = jest.fn(() => Promise.resolve());
    let resolveResponse;
    const response = new Promise(resolve => { resolveResponse = resolve; });
    recoverFromError.mockImplementation((_action, recover) => { recover('PriceMoved', delay); return response; });

    const pending = engine.purchase('CALL');
    if (!initiallyReady) {
        expect(delay).not.toHaveBeenCalled();
        ready = true;
        [...listeners].forEach(listener => listener());
    }
    await Promise.resolve();
    expect(delay).toHaveBeenCalledTimes(1);
    expect(engine.observer.emit).toHaveBeenCalledWith('REVERT', 'before');
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(listeners.size).toBe(0);
    resolveResponse({ buy: { contract_id: 'confirmed', buy_price: 1, longcode: 'fixture', transaction_id: 'buy' } });
    await pending;
    expect(engine.contractId).toBe('confirmed');
    expect(engine.store.dispatch).toHaveBeenCalledTimes(1);
});
