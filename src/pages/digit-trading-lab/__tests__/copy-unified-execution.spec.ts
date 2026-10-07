// ═══════════════════════════════════════════════════════════════════
// Unified same-request copy execution — Trading Lab routing.
// Verifies: when the account is ACTIVELY copying others (sharing on AND
// ≥1 active copier), the trader's own purchase is routed through the
// unified endpoint INSTEAD of the direct WebSocket buy — one Deriv bulk
// request buys the trader and every copier, so entry/exit spots are
// identical. At-most-once is enforced client-side: executed results are
// returned as-is (no double buy, no notify), ambiguous outcomes error out
// with NO second attempt, and only definitive pre-execution rejections
// fall back to the legacy direct purchase.
// ═══════════════════════════════════════════════════════════════════

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

const mockHint = jest.fn();
const mockUnified = jest.fn();
const mockNotifyPurchase = jest.fn().mockResolvedValue(undefined);

jest.mock('@/services/copy-trading-service', () => ({
    notifyCopyTradingPurchase: (...args: unknown[]) => mockNotifyPurchase(...args),
    resolveProviderDispatchHint: (...args: unknown[]) => mockHint(...args),
    requestUnifiedCopyPurchase: (...args: unknown[]) => mockUnified(...args),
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

/** The mirroring notify is fire-and-forget (dynamic import + promise). Flush
 * the microtask chain so the mock records its call before assertions. */
const flushAsync = async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

const activeProvider = {
    sharingEnabled: true,
    activeCopiers: 2,
    hasExecutionToken: true,
    updatedAt: Date.now(),
};
const activeProviderWithoutToken = {
    sharingEnabled: true,
    activeCopiers: 2,
    hasExecutionToken: false,
    updatedAt: Date.now(),
};
const soloTrader = { sharingEnabled: true, activeCopiers: 0, hasExecutionToken: false, updatedAt: Date.now() };

const baseParams = {
    symbol: 'R_100',
    currency: 'USD',
    stake: 10,
    contractType: 'CALL' as const,
    duration: 1,
    durationUnit: 't' as const,
};

beforeEach(() => {
    mockHint.mockReset();
    mockUnified.mockReset();
    mockNotifyPurchase.mockClear();
    mockHint.mockResolvedValue(soloTrader);
    mockUnified.mockResolvedValue(null);
});

beforeEach(resetApi);
afterEach(resetApi);

describe('unified same-request execution routing', () => {
    it('routes an active provider purchase through the unified endpoint and never buys locally', async () => {
        mockHint.mockResolvedValue(activeProvider);
        mockUnified.mockResolvedValue({
            status: 'executed',
            traderBuy: { contract_id: '900', transaction_id: '55', buy_price: 10 },
            copied: 2,
            requested: 2,
            failed: 0,
            executionId: 'execution-1',
        });
        // The proposal validates upstream first; NO buy request may follow.
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-1', ask_price: '10' } })
            .mockResolvedValueOnce({
                // post-purchase enrichment read — never a buy
                proposal_open_contract: { payout: '19.5', buy_time: 1893456000 },
            });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(mockHint).toHaveBeenCalledTimes(1);
        expect(mockUnified).toHaveBeenCalledTimes(1);
        expect(mockUnified).toHaveBeenCalledWith(
            expect.objectContaining({
                amount: 10,
                basis: 'stake',
                contract_type: 'CALL',
                currency: 'USD',
                duration: 1,
                duration_unit: 't',
                symbol: 'R_100',
            })
        );
        // The direct buy NEVER ran — the contract exists upstream already.
        expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ buy: expect.anything() }));
        // No legacy notify — the fan-out happened inside the unified request.
        expect(mockNotifyPurchase).not.toHaveBeenCalled();
        expect(result).toEqual(
            expect.objectContaining({
                contract_id: '900',
                buy_price: 10,
                payout: 19.5,
                transaction_ids: { buy: 55 },
            })
        );
    });

    it('keeps the direct purchase when the account is not actively copying others', async () => {
        mockHint.mockResolvedValue(soloTrader);
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-2', ask_price: '10' } })
            .mockResolvedValueOnce({
                buy: { contract_id: 'c-2', buy_price: '10', payout: '19', balance_after: '100', transaction_ids: { buy: '77' } },
            });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(mockUnified).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ buy: 'p-2' }));
        expect(result?.contract_id).toBe('c-2');
        // Solo trades still mirror through the legacy notify.
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
    });

    it('keeps the instant direct purchase when the provider has no registered execution token', async () => {
        // The official bulk-purchase endpoint needs a per-account trade-scoped
        // PAT for every accounts[] entry — an OAuth token there is silently
        // dropped. Without the registered token the unified path can never
        // include the trader's own leg, so the purchase takes the instant
        // direct route and mirrors via the legacy notify instead.
        mockHint.mockResolvedValue(activeProviderWithoutToken);
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-2b', ask_price: '10' } })
            .mockResolvedValueOnce({
                buy: { contract_id: 'c-2b', buy_price: '10', payout: '19', balance_after: '100', transaction_ids: { buy: '78' } },
            });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        // ZERO copy-trading round trips in front of the purchase.
        expect(mockUnified).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ buy: 'p-2b' }));
        expect(result?.contract_id).toBe('c-2b');
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
    });

    it('falls back to the direct purchase after a definitive pre-execution rejection', async () => {
        mockHint.mockResolvedValue(activeProvider);
        mockUnified.mockResolvedValue({ status: 'not-executed', fallbackAllowed: true, reason: 'sharing_disabled' });
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-3', ask_price: '10' } })
            .mockResolvedValueOnce({
                buy: { contract_id: 'c-3', buy_price: '10', payout: '19', balance_after: '100', transaction_ids: { buy: '88' } },
            });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(mockUnified).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith(expect.objectContaining({ buy: 'p-3' }));
        expect(result?.contract_id).toBe('c-3');
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
    });

    it('refuses to double-buy on an ambiguous unified outcome — no local purchase, no retry', async () => {
        mockHint.mockResolvedValue(activeProvider);
        mockUnified.mockResolvedValue({
            status: 'not-executed',
            fallbackAllowed: false,
            reason: 'execution_unconfirmed',
        });
        const send = jest.fn().mockResolvedValueOnce({ proposal: { id: 'p-4', ask_price: '10' } });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(mockUnified).toHaveBeenCalledTimes(1);
        // Exactly ONE send (the proposal) — the buy step never ran again.
        expect(send).toHaveBeenCalledTimes(1);
        expect(result?.error).toContain('could not be confirmed');
        expect(result?.error).toContain('No automatic retry');
        expect(mockNotifyPurchase).not.toHaveBeenCalled();
    });

    it('surfaces the upstream Deriv error alongside the unconfirmed outcome', async () => {
        mockHint.mockResolvedValue(activeProvider);
        mockUnified.mockResolvedValue({
            status: 'not-executed',
            fallbackAllowed: false,
            reason: 'trader_purchase_failed',
            error: 'Insufficient balance on the trader account.',
        });
        const send = jest.fn().mockResolvedValueOnce({ proposal: { id: 'p-4b', ask_price: '10' } });
        installApi(send);

        const result = await purchaseDigitContract(baseParams);

        expect(result?.error).toContain('could not be confirmed (trader_purchase_failed)');
        expect(result?.error).toContain('Insufficient balance on the trader account.');
        expect(mockNotifyPurchase).not.toHaveBeenCalled();
    });

    it('routes each hedge leg through its own unified request when copying', async () => {
        mockHint.mockResolvedValue(activeProvider);
        mockUnified
            .mockResolvedValueOnce({
                status: 'executed',
                traderBuy: { contract_id: 'h-1', transaction_id: '901', buy_price: 1 },
                copied: 2,
                requested: 2,
                failed: 0,
                executionId: 'execution-h1',
            })
            .mockResolvedValueOnce({
                status: 'executed',
                traderBuy: { contract_id: 'h-2', transaction_id: '902', buy_price: 1 },
                copied: 2,
                requested: 2,
                failed: 0,
                executionId: 'execution-h2',
            });
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'hp-1', ask_price: '1' } })
            .mockResolvedValueOnce({ proposal: { id: 'hp-2', ask_price: '1' } })
            .mockResolvedValue({ proposal_open_contract: { payout: '1.9', buy_time: 1893456000 } });
        installApi(send);

        const results = await purchaseDigitContractsBatch([
            { ...baseParams, stake: 1, contractType: 'DIGITOVER' as const, barrier: 4 },
            { ...baseParams, stake: 1, contractType: 'DIGITUNDER' as const, barrier: 5 },
        ]);

        expect(mockUnified).toHaveBeenCalledTimes(2);
        const sentParameters = mockUnified.mock.calls.map(call => call[0]);
        expect(sentParameters[0]).toEqual(expect.objectContaining({ contract_type: 'DIGITOVER', barrier: '4' }));
        expect(sentParameters[1]).toEqual(expect.objectContaining({ contract_type: 'DIGITUNDER', barrier: '5' }));
        expect(send).not.toHaveBeenCalledWith(expect.objectContaining({ buy: expect.anything() }));
        expect(mockNotifyPurchase).not.toHaveBeenCalled();
        expect(results.map(result => result.contract_id)).toEqual(['h-1', 'h-2']);
    });
});
