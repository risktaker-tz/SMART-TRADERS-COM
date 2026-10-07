// ═══════════════════════════════════════════════════════════════════
// Copy trading replication — Trading Lab purchase trigger.
// Verifies: every ACCEPTED purchase (manual single + hedge batch) notifies
// the copy trading service with the exact accepted contract parameters and
// a stable source transaction id; rejected/failed buys never notify; the
// proposal envelope keys (`proposal`, `subscribe`) never leak into the
// mirrored parameters.
// ═══════════════════════════════════════════════════════════════════

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));
const mockNotifyPurchase = jest.fn().mockResolvedValue(undefined);
jest.mock('@/services/copy-trading-service', () => ({
    notifyCopyTradingPurchase: (...args: unknown[]) => mockNotifyPurchase(...args),
    // No provider dispatch hint in these scenarios → the unified path never
    // applies and every purchase keeps the direct + notify behavior.
    resolveProviderDispatchHint: async () => ({ sharingEnabled: false, activeCopiers: 0, updatedAt: 0 }),
    requestUnifiedCopyPurchase: async () => null,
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

beforeEach(() => {
    mockNotifyPurchase.mockClear();
});

beforeEach(resetApi);
afterEach(resetApi);

describe('copy trading replication — accepted purchases mirror to the service', () => {
    it('notifies with the exact accepted parameters and the buy transaction id', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-1', ask_price: '0.35' } })
            .mockResolvedValueOnce({
                buy: {
                    contract_id: 'c-1',
                    buy_price: '0.35',
                    payout: '0.63',
                    balance_after: '100',
                    transaction_ids: { buy: '501' },
                },
            });
        installApi(send);

        const result = await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 10,
            contractType: 'CALL',
            duration: 1,
            durationUnit: 't',
        });

        expect(result?.error).toBeUndefined();
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
        expect(mockNotifyPurchase).toHaveBeenCalledWith(
            {
                amount: 10,
                basis: 'stake',
                contract_type: 'CALL',
                currency: 'USD',
                duration: 1,
                duration_unit: 't',
                symbol: 'R_100',
            },
            '501'
        );
    });

    it('never notifies when the buy is rejected', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-2', ask_price: '0.35' } })
            .mockResolvedValueOnce({ error: { code: 'RateLimit', message: 'Too many purchases' } });
        installApi(send);

        const result = await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 10,
            contractType: 'PUT',
            duration: 1,
            durationUnit: 't',
        });

        expect(result?.error).toContain('Buy rejected');
        await flushAsync();
        expect(mockNotifyPurchase).not.toHaveBeenCalled();
    });

    it('falls back to the contract id when the buy response carries no transaction id', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-3', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'c-9', buy_price: '0.35', payout: '0.63', balance_after: '100' } });
        installApi(send);

        await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 5,
            contractType: 'CALLE',
            duration: 5,
            durationUnit: 't',
        });

        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(1);
        expect(mockNotifyPurchase.mock.calls[0][1]).toBe('c-9');
    });

    it('mirrors barrier digit contracts with the barrier included', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-4', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'c-4', buy_price: '0.35', transaction_ids: { buy: 777 } } });
        installApi(send);

        await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 1,
            contractType: 'DIGITOVER',
            barrier: 5,
            duration: 1,
            durationUnit: 't',
        });

        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledWith(
            {
                amount: 1,
                barrier: '5',
                basis: 'stake',
                contract_type: 'DIGITOVER',
                currency: 'USD',
                duration: 1,
                duration_unit: 't',
                symbol: 'R_100',
            },
            '777'
        );
    });

    it('mirrors High/Low Tick purchases through underlying_symbol + selected_tick', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p-5', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'hlt-1', buy_price: '0.35', transaction_ids: { buy: 601 } } });
        installApi(send);

        await purchaseDigitContract({
            symbol: 'R_10',
            currency: 'USD',
            stake: 1,
            contractType: 'TICKHIGH',
            selectedTick: 5,
            duration: 5,
            durationUnit: 't',
        });

        await flushAsync();
        const [parameters, sourceId] = mockNotifyPurchase.mock.calls[0];
        expect(parameters).toEqual({
            amount: 1,
            basis: 'stake',
            contract_type: 'TICKHIGH',
            currency: 'USD',
            duration: 5,
            duration_unit: 't',
            underlying_symbol: 'R_10',
            selected_tick: 5,
        });
        expect((parameters as Record<string, unknown>).symbol).toBeUndefined();
        expect(sourceId).toBe('601');
    });

    it('notifies once per accepted hedge leg with each leg\u2019s own contract shape', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'hp-1', ask_price: '0.35' } })
            .mockResolvedValueOnce({ proposal: { id: 'hp-2', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'h-1', buy_price: '0.35', transaction_ids: { buy: 901 } } })
            .mockResolvedValueOnce({ buy: { contract_id: 'h-2', buy_price: '0.35', transaction_ids: { buy: 902 } } });
        installApi(send);

        const results = await purchaseDigitContractsBatch([
            {
                symbol: 'R_100',
                currency: 'USD',
                stake: 1,
                contractType: 'DIGITOVER',
                barrier: 5,
                duration: 1,
                durationUnit: 't',
            },
            {
                symbol: 'R_100',
                currency: 'USD',
                stake: 1,
                contractType: 'DIGITUNDER',
                barrier: 4,
                duration: 1,
                durationUnit: 't',
            },
        ]);

        expect(results.every(item => !item.error)).toBe(true);
        await flushAsync();
        expect(mockNotifyPurchase).toHaveBeenCalledTimes(2);
        expect(mockNotifyPurchase).toHaveBeenCalledWith(
            expect.objectContaining({ contract_type: 'DIGITOVER', barrier: '5' }),
            '901'
        );
        expect(mockNotifyPurchase).toHaveBeenCalledWith(
            expect.objectContaining({ contract_type: 'DIGITUNDER', barrier: '4' }),
            '902'
        );
        // The proposal envelope key must never leak into mirrored parameters.
        for (const call of mockNotifyPurchase.mock.calls) {
            expect((call[0] as Record<string, unknown>).proposal).toBeUndefined();
        }
    });
});
