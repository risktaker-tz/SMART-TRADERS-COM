jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));
jest.mock('@/services/copy-trading-service', () => ({
    notifyCopyTradingPurchase: jest.fn(),
    makeCopySourceTransactionId: () => 'test-source',
}));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { clearHotProposalSubscriptions, purchaseDigitContract } from '../digit-trading-engine';

describe('purchase latency bounds', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => { clearHotProposalSubscriptions(); jest.useRealTimers(); });

    it('buys immediately when the initialization returns a fresh quote, without waiting for the fallback timer', async () => {
        const send = jest.fn((request: Record<string, unknown>) => Promise.resolve(request.buy
            ? { buy: { contract_id: 12345, buy_price: 0.35 } }
            : { proposal: { id: 'hot', ask_price: 0.35 }, subscription: { id: 'hot-stream' } }));
        (api_base as any).api = { send, onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }) };
        let completed = false;
        void purchaseDigitContract({ symbol: 'R_100', currency: 'USD', stake: 0.35,
            contractType: 'DIGITEVEN', duration: 1 }, { useHotProposal: true }).then(() => { completed = true; });
        await jest.advanceTimersByTimeAsync(0);
        expect(completed).toBe(true);
        expect(send).toHaveBeenCalledWith({ buy: 'hot', price: 0.35 });
        expect(send.mock.calls.filter(([request]) => request.proposal && !request.subscribe)).toHaveLength(0);
    });

    it('falls back within 120 ms even when the first stream initialization never responds', async () => {
        const send = jest.fn((request: Record<string, unknown>) => {
            if (request.subscribe) return new Promise(() => undefined);
            if (request.buy) return Promise.resolve({ buy: { contract_id: 12345, buy_price: 0.35 } });
            return Promise.resolve({ proposal: { id: 'fresh', ask_price: 0.35 } });
        });
        (api_base as any).api = { send, onMessage: jest.fn() };
        let completed = false;
        const purchase = purchaseDigitContract({ symbol: 'R_100', currency: 'USD', stake: 0.35,
            contractType: 'DIGITEVEN', duration: 1, durationUnit: 't' }, { useHotProposal: true })
            .then(result => { completed = true; return result; });
        await jest.advanceTimersByTimeAsync(120);
        expect(completed).toBe(true);
        expect((await purchase)?.contract_id).toBe(12345);
        expect(send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    });

    it('uses a late initial quote if it beats the fresh fallback, without a second buy', async () => {
        const send = jest.fn((request: Record<string, unknown>) => {
            if (request.buy) return Promise.resolve({ buy: { contract_id: 12345, buy_price: 0.35 } });
            return new Promise(resolve => setTimeout(() => resolve({
                proposal: { id: request.subscribe ? 'hot' : 'fresh', ask_price: 0.35 },
                ...(request.subscribe ? { subscription: { id: 'hot-stream' } } : {}),
            }), 150));
        });
        (api_base as any).api = { send, onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }) };
        let completed = false;
        void purchaseDigitContract({ symbol: 'R_100', currency: 'USD', stake: 0.35,
            contractType: 'DIGITEVEN', duration: 1 }, { useHotProposal: true }).then(() => { completed = true; });
        await jest.advanceTimersByTimeAsync(150);
        expect(completed).toBe(true);
        expect(send).toHaveBeenCalledWith({ buy: 'hot', price: 0.35 });
        await jest.advanceTimersByTimeAsync(150);
        expect(send.mock.calls.filter(([request]) => request.buy)).toHaveLength(1);
    });

    it('forgets a late stream acknowledgment after Stop instead of resurrecting its listener', async () => {
        let acknowledge: (value: unknown) => void = () => undefined;
        const onMessage = jest.fn(() => ({ subscribe: jest.fn() }));
        const send = jest.fn((request: Record<string, unknown>) => {
            if (request.subscribe) return new Promise(resolve => { acknowledge = resolve; });
            if (request.buy) return Promise.resolve({ buy: { contract_id: 12345, buy_price: 0.35 } });
            return Promise.resolve({ proposal: { id: 'fresh', ask_price: 0.35 } });
        });
        (api_base as any).api = { send, onMessage };
        void purchaseDigitContract({ symbol: 'R_100', currency: 'USD', stake: 0.35,
            contractType: 'DIGITEVEN', duration: 1 }, { useHotProposal: true });
        clearHotProposalSubscriptions();
        acknowledge({ proposal: { id: 'late', ask_price: 0.35 }, subscription: { id: 'late-stream' } });
        await jest.advanceTimersByTimeAsync(0);
        expect(onMessage).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledWith({ forget: 'late-stream' });
    });
});
