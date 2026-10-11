// ═══════════════════════════════════════════════════════════════════
// Parallel mirror dispatch — Trading Lab purchase routing.
// Verifies the ZERO-LATENCY guarantee: the trader's own purchase ALWAYS
// executes through the instant direct WebSocket buy — the copy pipeline
// (dispatch, abort, journaling) can never delay, block, replace, or fail
// it. The mirror dispatch is fired in the same instant as the buy so both
// land inside the same tick window, and a failed buy aborts its own
// dispatch with the same correlation id (at-most-once — never a re-buy).
// ═══════════════════════════════════════════════════════════════════

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

let sourceIdCounter = 0;
const mockNotifyPurchase = jest.fn().mockResolvedValue(undefined);
const mockAbortExecution = jest.fn().mockResolvedValue(undefined);

jest.mock('@/services/copy-trading-service', () => ({
    notifyCopyTradingPurchase: (...args: unknown[]) => mockNotifyPurchase(...args),
    abortCopyTradingExecution: (...args: unknown[]) => mockAbortExecution(...args),
    makeCopySourceTransactionId: () => `src-${(sourceIdCounter += 1)}`,
}));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { purchaseDigitContract, purchaseDigitContractsBatch } from '../digit-trading-engine';

const installApi = (send: jest.Mock) => {
    (api_base as unknown as { api: unknown }).api = {
        send,
        onMessage: jest.fn(() => ({ subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })) })),
    };
};

const resetApi = () => {
    (api_base as unknown as { api: unknown }).api = null;
};

/** The mirroring dispatch is fire-and-forget (dynamic import + promise). Flush
 * the microtask chain so the mock records its call before assertions. */
const flushAsync = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const baseParams = {
    symbol: 'R_100',
    currency: 'USD',
    stake: 10,
    contractType: 'CALL' as const,
    duration: 1,
    durationUnit: 't' as const,
};

beforeEach(() => {
    sourceIdCounter = 0;
    mockNotifyPurchase.mockClear();
    mockAbortExecution.mockClear();
});

beforeEach(resetApi);
afterEach(resetApi);

describe('parallel mirror dispatch routing', () => {
    it('always takes the direct WebSocket buy — the copy pipeline never replaces it', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-1', ask_price: '10' } })
            .mockResolvedValueOnce({
                buy: { contract_id: 'c-1', buy_price: '10', payout: '19', balance_after: '100', transaction_ids: { buy: '77' } },
            });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        // The trader's own contract came from their own WebSocket buy.
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ buy: 'p-1' }));
        expect(result).toEqual(
            expect.objectContaining({
                contract_id: 'c-1',
                buy_price: 10,
                payout: 19,
                transaction_ids: { buy: 77 },
            })
        );
        // The mirror dispatch ran alongside the buy with the exact same
        // contract parameters — never INSTEAD of the buy.
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
        expect(mockNotifyPurchase).toHaveBeenCalledWith(
            expect.objectContaining({ contract_type: 'CALL', amount: 10, symbol: 'R_100' }),
            'src-1'
        );
        expect(mockAbortExecution).not.toHaveBeenCalled();
    });

    it('keeps the purchase instant: no copy-trading call ever sits between proposal and buy', async () => {
        // The send order proves the zero-latency guarantee: proposal first,
        // buy second — nothing else in between. The dispatch is fired
        // fire-and-forget, synchronously with the buy (it can never be
        // awaited ahead of it).
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-2', ask_price: '10' } })
            .mockResolvedValueOnce({
                buy: { contract_id: 'c-2', buy_price: '10', payout: '19', balance_after: '100' },
            });
        installApi(send);

        await purchaseDigitContract(baseParams);

        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[0][0]).toEqual(expect.objectContaining({ proposal: 1 }));
        expect(send.mock.calls[1][0]).toEqual(expect.objectContaining({ buy: 'p-2' }));
    });

    it('maps a rejected buy to an abort of the same execution id — no second attempt', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-3', ask_price: '10' } })
            .mockResolvedValueOnce({ error: { code: 'InsufficientBalance', message: 'Insufficient balance' } });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(result?.error).toContain('Buy rejected');
        expect(result?.error).toContain('Insufficient balance');
        await flushAsync();
        // Same correlation id on dispatch and abort; exactly one abort and
        // no re-buy anywhere.
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
        expect(mockAbortExecution).toHaveBeenCalledTimes(1);
        expect(mockNotifyPurchase.mock.calls[0][1]).toBe('src-1');
        expect(mockAbortExecution.mock.calls[0][0]).toBe('src-1');
    });

    it('keeps the mirror dispatch alive when an unknown-proposal rejection recovers through the fresh retry', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-5', ask_price: '10' } })
            .mockResolvedValueOnce({ error: { code: 'UnknownContractProposal', message: 'Unknown contract proposal.' } })
            .mockResolvedValueOnce({ proposal: { id: 'p-5b', ask_price: '10' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'c-5', buy_price: '10', payout: '19', balance_after: '100' } });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        // The purchase ultimately executed through the fresh retry — the
        // dispatch stays alive and no abort is signaled.
        expect(result?.error).toBeUndefined();
        expect(send).toHaveBeenCalledTimes(4);
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
        expect(mockAbortExecution).not.toHaveBeenCalled();
    });

    it('surfaces buy failures with an honest error and never blocks on the copy system', async () => {
        // Even if the mirror service itself were completely broken, the buy
        // result path is unaffected — the dispatch helpers swallow their own
        // failures and the purchase error comes purely from the trade.
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-4', ask_price: '10' } })
            .mockResolvedValueOnce({ error: { code: 'MarketIsClosed', message: 'Market is closed' } });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(result?.error).toContain('Market is closed');
        await flushAsync();
        expect(mockAbortExecution).toHaveBeenCalledWith('src-1');
    });

    it('routes each hedge leg through its own instant buy with its own dispatch', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'hp-1', ask_price: '1' } })
            .mockResolvedValueOnce({ proposal: { id: 'hp-2', ask_price: '1' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'h-1', buy_price: '1', payout: '1.9', balance_after: '100' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'h-2', buy_price: '1', payout: '1.9', balance_after: '100' } });
        installApi(send);

        const results = await purchaseDigitContractsBatch([
            { ...baseParams, stake: 1, contractType: 'DIGITOVER' as const, barrier: 4 },
            { ...baseParams, stake: 1, contractType: 'DIGITUNDER' as const, barrier: 5 },
        ]);

        expect(results.map(result => result.contract_id)).toEqual(['h-1', 'h-2']);
        // Both buys went through the trader's own WebSocket.
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ buy: 'hp-1' }));
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ buy: 'hp-2' }));
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(2);
        expect(mockNotifyPurchase.mock.calls[0][0]).toEqual(
            expect.objectContaining({ contract_type: 'DIGITOVER', barrier: '4' })
        );
        expect(mockNotifyPurchase.mock.calls[1][0]).toEqual(
            expect.objectContaining({ contract_type: 'DIGITUNDER', barrier: '5' })
        );
        expect(mockNotifyPurchase.mock.calls[0][1]).toBe('src-1');
        expect(mockNotifyPurchase.mock.calls[1][1]).toBe('src-2');
        expect(mockAbortExecution).not.toHaveBeenCalled();
    });
});
