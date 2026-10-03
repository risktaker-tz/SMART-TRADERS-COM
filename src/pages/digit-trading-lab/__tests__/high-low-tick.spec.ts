jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import {
    clearHotProposalSubscriptions,
    DEFAULT_CONFIG,
    discoverHighLowTickMarkets,
    getDerivContractType,
    getDurationLimits,
    getHotProposalKey,
    hasExecutionPrediction,
    HIGH_LOW_TICK_DERIV_TYPES,
    isHighLowTickDerivType,
    isHighLowTickSelectionValid,
    loadAllConfigs,
    processTradeResult,
    purchaseDigitContract,
    subscribeToContractSettlement,
} from '../digit-trading-engine';

describe('Trading Lab High/Low Tick mapping', () => {
    it('maps UI High to TICKHIGH and UI Low to TICKLOW exclusively', () => {
        expect(getDerivContractType('tick_high')).toBe('TICKHIGH');
        expect(getDerivContractType('tick_low')).toBe('TICKLOW');
    });

    it('never confuses High/Low Tick with Rise/Fall or Higher/Lower', () => {
        // Rise/Fall stays CALL/PUT — untouched by the new contract.
        expect(getDerivContractType('rise')).toBe('CALL');
        expect(getDerivContractType('fall')).toBe('PUT');
        // The High/Low Tick Deriv types are exactly TICKHIGH / TICKLOW.
        expect([...HIGH_LOW_TICK_DERIV_TYPES].sort()).toEqual(['TICKHIGH', 'TICKLOW']);
        expect(isHighLowTickDerivType('TICKHIGH')).toBe(true);
        expect(isHighLowTickDerivType('TICKLOW')).toBe(true);
        expect(isHighLowTickDerivType('CALL')).toBe(false);
        expect(isHighLowTickDerivType('PUT')).toBe(false);
        expect(isHighLowTickDerivType('HIGHER')).toBe(false);
        expect(isHighLowTickDerivType('LOWER')).toBe(false);
        expect(isHighLowTickDerivType('DIGITOVER')).toBe(false);
    });

    it('recognizes a High/Low Tick prediction as an executable prediction', () => {
        expect(hasExecutionPrediction('high_low_tick', { prediction: 'tick_high' })).toBe(true);
        expect(hasExecutionPrediction('high_low_tick', { prediction: 'tick_low' })).toBe(true);
        expect(hasExecutionPrediction('high_low_tick', { prediction: null })).toBe(false);
    });

    it('operates in tick duration with the shared duration limits', () => {
        expect(getDurationLimits('high_low_tick', 't')).toEqual({ min: 1, max: 10 });
    });
});

describe('Trading Lab High/Low Tick selected tick validation', () => {
    it('accepts positive integer positions inside the duration window', () => {
        expect(isHighLowTickSelectionValid(1, 1)).toBe(true);
        expect(isHighLowTickSelectionValid(5, 10)).toBe(true);
        expect(isHighLowTickSelectionValid(10, 10)).toBe(true);
    });

    it('rejects zero, negative, fractional and out-of-window positions', () => {
        expect(isHighLowTickSelectionValid(0, 10)).toBe(false);
        expect(isHighLowTickSelectionValid(-3, 10)).toBe(false);
        expect(isHighLowTickSelectionValid(2.5, 10)).toBe(false);
        expect(isHighLowTickSelectionValid(11, 10)).toBe(false);
        expect(isHighLowTickSelectionValid(5, 0)).toBe(false);
        expect(isHighLowTickSelectionValid(5, -1)).toBe(false);
        expect(isHighLowTickSelectionValid(NaN, 10)).toBe(false);
    });
});

describe('Trading Lab High/Low Tick proposal payload', () => {
    const installApi = (send: jest.Mock) => {
        (api_base as unknown as { api: { send: jest.Mock; onMessage: jest.Mock } }).api = {
            send,
            onMessage: jest.fn(() => ({ subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })) })),
        };
    };

    it('includes selected_tick, tick duration unit and underlying_symbol only for TICKHIGH', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'hlt-1', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'hlt-contract-1', buy_price: '0.35' } });
        installApi(send);

        await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 0.35,
            contractType: 'TICKHIGH',
            duration: 10,
            durationUnit: 't',
            selectedTick: 5,
        });

        // The Deriv options API names the market field `underlying_symbol`
        // and rejects a parallel `symbol` property ("Properties not
        // allowed: symbol"), so the request must carry exactly one market
        // field for TICKHIGH / TICKLOW.
        expect(send.mock.calls[0][0]).toEqual({
            proposal: 1,
            amount: 0.35,
            basis: 'stake',
            contract_type: 'TICKHIGH',
            currency: 'USD',
            duration: 10,
            duration_unit: 't',
            underlying_symbol: 'R_100',
            selected_tick: 5,
        });
        expect(send.mock.calls[0][0].symbol).toBeUndefined();
    });

    it('switches the proposal contract type when the user flips High to Low', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'hlt-2', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'hlt-contract-2', buy_price: '0.35' } });
        installApi(send);

        await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 0.35,
            contractType: 'TICKLOW',
            duration: 8,
            durationUnit: 't',
            selectedTick: 3,
        });

        expect(send.mock.calls[0][0]).toMatchObject({
            contract_type: 'TICKLOW',
            duration_unit: 't',
            selected_tick: 3,
            underlying_symbol: 'R_100',
        });
        expect(send.mock.calls[0][0].symbol).toBeUndefined();
        expect(send.mock.calls[0][0].contract_type).not.toBe('TICKHIGH');
    });

    it('keeps the exact legacy request shape for non High/Low Tick contracts', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'rf-1', ask_price: '0.35' } })
            .mockResolvedValueOnce({ buy: { contract_id: 'rf-contract-1', buy_price: '0.35' } });
        installApi(send);

        await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 0.35,
            contractType: 'CALL',
            duration: 3,
            durationUnit: 't',
        });

        // Rise/Fall and every other contract must not gain selected_tick
        // or underlying_symbol — byte-identical request shape as before.
        expect(send.mock.calls[0][0]).toEqual({
            proposal: 1,
            amount: 0.35,
            basis: 'stake',
            contract_type: 'CALL',
            currency: 'USD',
            duration: 3,
            duration_unit: 't',
            symbol: 'R_100',
        });
    });

    it('buys through the proposal id returned by Deriv', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'buy-me-123', ask_price: '0.42' } })
            .mockResolvedValueOnce({ buy: { contract_id: 98765, buy_price: '0.42', payout: '0.80' } });
        installApi(send);

        const result = await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 0.42,
            contractType: 'TICKHIGH',
            duration: 10,
            durationUnit: 't',
            selectedTick: 5,
        });

        expect(send.mock.calls[1][0]).toEqual({ buy: 'buy-me-123', price: 0.42 });
        expect(result?.contract_id).toBe(98765);
        expect(result?.payout).toBe(0.8);
    });

    it('keys hot proposals by the selected tick so a tick switch cannot reuse the old stream', () => {
        const base = {
            symbol: 'R_100',
            currency: 'USD',
            stake: 0.35,
            contractType: 'TICKHIGH',
            duration: 10,
            durationUnit: 't' as const,
            selectedTick: 5,
        };

        expect(getHotProposalKey(base)).not.toBe(getHotProposalKey({ ...base, selectedTick: 6 }));
        expect(getHotProposalKey(base)).not.toBe(getHotProposalKey({ ...base, contractType: 'TICKLOW' }));
        expect(getHotProposalKey(base)).not.toBe(getHotProposalKey({ ...base, symbol: 'R_50' }));
        expect(getHotProposalKey(base)).not.toBe(getHotProposalKey({ ...base, duration: 8 }));
    });
});

describe('Trading Lab High/Low Tick supported market discovery', () => {
    const makeContractsForResponse = (types: string[]) => ({
        contracts_for: { available: types.map(contract_type => ({ contract_type })) },
    });

    const installSymbols = (symbols: Array<Record<string, unknown>>) => {
        (api_base as unknown as { active_symbols: Array<Record<string, unknown>> }).active_symbols = symbols;
        (api_base as unknown as { active_symbols_promise?: Promise<unknown> }).active_symbols_promise = undefined;
    };

    it('returns only markets whose contracts_for metadata lists TICKHIGH or TICKLOW', async () => {
        installSymbols([
            { symbol: 'R_10', display_name: 'Volatility 10 Index', market: 'synthetic_index', exchange_is_open: 1 },
            { symbol: 'R_100', display_name: 'Volatility 100 Index', market: 'synthetic_index', exchange_is_open: 1 },
            { symbol: '1HZ10V', display_name: 'Volatility 10 (1s) Index', market: 'synthetic_index', exchange_is_open: 1 },
        ]);
        const send = jest.fn((request: Record<string, unknown>) => {
            if (request.contracts_for === 'R_10') return Promise.resolve(makeContractsForResponse(['CALL', 'PUT']));
            if (request.contracts_for === 'R_100') return Promise.resolve(makeContractsForResponse(['CALL', 'PUT', 'TICKHIGH', 'TICKLOW']));
            if (request.contracts_for === '1HZ10V') return Promise.resolve(makeContractsForResponse(['DIGITEVEN']));
            return Promise.resolve(makeContractsForResponse([]));
        });
        (api_base as unknown as { api: { send: jest.Mock; onMessage: jest.Mock } }).api = {
            send,
            onMessage: jest.fn(() => ({ subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })) })),
        };

        const supported = await discoverHighLowTickMarkets();

        expect(supported.map(market => market.symbol)).toEqual(['R_100']);
        expect(supported[0].display_name).toBe('Volatility 100 Index');
    });

    it('excludes closed markets and never copies another tool market list', async () => {
        installSymbols([
            { symbol: 'R_CLOSED', display_name: 'Closed Market', market: 'synthetic_index', exchange_is_open: 0 },
        ]);
        (api_base as unknown as { api: { send: jest.Mock; onMessage: jest.Mock } }).api = {
            send: jest.fn(() => Promise.resolve(makeContractsForResponse(['TICKHIGH', 'TICKLOW', 'DIGITMATCH', 'DIGITDIFF']))),
            onMessage: jest.fn(() => ({ subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })) })),
        };

        const supported = await discoverHighLowTickMarkets();
        expect(supported).toEqual([]);
    });
});

describe('Trading Lab High/Low Tick defaults and persistence', () => {
    it('provides a default selected tick on the shared config', () => {
        expect(DEFAULT_CONFIG.highLowTickSelectedTick).toBeGreaterThanOrEqual(1);
    });

    it('loads a high_low_tick config with tick duration, a prediction and a valid selected tick', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        const config = all.high_low_tick;

        expect(config.prediction).toBe('tick_high');
        expect(config.durationUnit).toBe('t');
        expect(isHighLowTickSelectionValid(config.highLowTickSelectedTick, config.purchaseDuration)).toBe(true);
    });

    it('restores a stored selected tick and forces the tick duration unit', () => {
        localStorage.clear();
        const stored = loadAllConfigs();
        stored.high_low_tick = {
            ...stored.high_low_tick,
            prediction: 'tick_low',
            purchaseDuration: 8,
            durationUnit: 'm' as never,
            highLowTickSelectedTick: 7,
        };
        localStorage.setItem('digit_trading_lab_config', JSON.stringify(stored));

        const reloaded = loadAllConfigs().high_low_tick;
        expect(reloaded.prediction).toBe('tick_low');
        expect(reloaded.highLowTickSelectedTick).toBe(7);
        expect(reloaded.durationUnit).toBe('t');
    });

    it('sanitizes an invalid stored selected tick back to a positive integer', () => {
        localStorage.clear();
        const stored = loadAllConfigs();
        stored.high_low_tick = {
            ...stored.high_low_tick,
            highLowTickSelectedTick: -4.7,
        };
        localStorage.setItem('digit_trading_lab_config', JSON.stringify(stored));

        const reloaded = loadAllConfigs().high_low_tick;
        expect(Number.isInteger(reloaded.highLowTickSelectedTick)).toBe(true);
        expect(reloaded.highLowTickSelectedTick).toBeGreaterThanOrEqual(1);
    });
});

describe('Trading Lab High/Low Tick risk integration', () => {
    it('flows through the shared take-profit stop rule', () => {
        const config = { ...DEFAULT_CONFIG, takeProfit: 5, stopLoss: 0 };
        const session = {
            sessionPnl: 5.5,
            totalTrades: 10,
        } as never;

        const result = processTradeResult(0.5, config, session, 100);
        expect(result.shouldStop).toBe(true);
        expect(String(result.stopReason).toLowerCase()).toContain('take profit');
    });

    it('flows through the shared stop-loss rule', () => {
        const config = { ...DEFAULT_CONFIG, takeProfit: 0, stopLoss: 5 };
        const session = {
            sessionPnl: -5.5,
            totalTrades: 10,
        } as never;

        const result = processTradeResult(-0.5, config, session, 100);
        expect(result.shouldStop).toBe(true);
    });

    it('never marks a trade lost while the broker contract is still open', () => {
        let messageHandler: ((message: unknown) => void) | null = null;
        const send = jest.fn().mockResolvedValue({});
        (api_base as unknown as { api: { send: jest.Mock; onMessage: jest.Mock } }).api = {
            send,
            onMessage: jest.fn(() => ({
                subscribe: jest.fn((handler: (message: unknown) => void) => {
                    messageHandler = handler;
                    return { unsubscribe: jest.fn() };
                }),
            })),
        };
        const onSettled = jest.fn();
        subscribeToContractSettlement('777', onSettled, 60_000);

        // Live (not sold) contract update — must NOT settle the trade.
        messageHandler?.({
            data: {
                proposal_open_contract: {
                    contract_id: 777,
                    is_sold: 0,
                    status: 'open',
                    profit: '-0.10',
                    selected_tick: 5,
                },
            },
        });
        expect(onSettled).not.toHaveBeenCalled();

        // Broker-settled result is authoritative for WIN/LOSS.
        messageHandler?.({
            data: {
                proposal_open_contract: {
                    contract_id: 777,
                    is_sold: 1,
                    status: 'won',
                    profit: '0.82',
                },
            },
        });
        expect(onSettled).toHaveBeenCalledWith(0.82, expect.objectContaining({ status: 'won' }));
    });
});

describe('Trading Lab High/Low Tick stop semantics', () => {
    it('aborts an in-flight purchase when the run is stopped (no new trades after Stop)', async () => {
        const send = jest.fn(() => new Promise(() => { /* never resolves */ }));
        (api_base as unknown as { api: { send: jest.Mock; onMessage: jest.Mock } }).api = {
            send,
            onMessage: jest.fn(() => ({ subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })) })),
        };

        const result = await purchaseDigitContract({
            symbol: 'R_100',
            currency: 'USD',
            stake: 0.35,
            contractType: 'TICKHIGH',
            duration: 10,
            durationUnit: 't',
            selectedTick: 5,
        }, {
            shouldContinue: () => false,
        });

        expect(result?.error).toBe('Purchase cancelled before proposal');
        expect(send).not.toHaveBeenCalled();
        clearHotProposalSubscriptions();
    });
});
