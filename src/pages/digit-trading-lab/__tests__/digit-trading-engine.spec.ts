jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';

import {
    calculateNextStake,
    checkSecondLeastToLeastCondition,
    ContractTypeConfig,
    DEFAULT_CONFIG,
    DEFAULT_SESSION,
    discoverDigitMarkets,
    getLastDigitForSymbol,
    isPurchaseBlocked,
} from '../digit-trading-engine';

const digitsFromCounts = (counts: number[]) => counts.flatMap((count, digit) => Array(count).fill(digit));

describe('Trading Lab entry condition', () => {
    it('triggers when the tracked second-least digit becomes least after dropping two percentage points', () => {
        const baseline = digitsFromCounts([5, 7, 11, 11, 11, 11, 11, 11, 11, 11]);
        const initial = checkSecondLeastToLeastCondition(baseline, 100, null);

        expect(initial.triggered).toBe(false);
        expect(initial.newSnapshot.trackedDigit).toBe(1);

        const shifted = digitsFromCounts([5, 4, 14, 11, 11, 11, 11, 11, 11, 11]);
        const result = checkSecondLeastToLeastCondition(shifted, 100, initial.newSnapshot);

        expect(result.triggered).toBe(true);
        expect(result.barrier).toBe(1);
    });

    it('does not trigger before the tracked digit loses two percentage points', () => {
        const baseline = digitsFromCounts([5, 7, 11, 11, 11, 11, 11, 11, 11, 11]);
        const initial = checkSecondLeastToLeastCondition(baseline, 100, null);
        const shifted = digitsFromCounts([7, 6, 11, 11, 11, 11, 11, 11, 11, 10]);

        const result = checkSecondLeastToLeastCondition(shifted, 100, initial.newSnapshot);

        expect(result.triggered).toBe(false);
    });

    it('is edge-triggered and does not repeat against the same distribution', () => {
        const baseline = digitsFromCounts([5, 7, 11, 11, 11, 11, 11, 11, 11, 11]);
        const initial = checkSecondLeastToLeastCondition(baseline, 100, null);
        const shifted = digitsFromCounts([5, 4, 14, 11, 11, 11, 11, 11, 11, 11]);
        const triggered = checkSecondLeastToLeastCondition(shifted, 100, initial.newSnapshot);

        const repeated = checkSecondLeastToLeastCondition(shifted, 100, triggered.newSnapshot);

        expect(repeated.triggered).toBe(false);
    });
});

describe('Trading Lab percentage stake', () => {
    const percentageConfig: ContractTypeConfig = {
        ...DEFAULT_CONFIG,
        stakeMode: 'percentage',
        percentageStake: 10,
    };

    it('uses the configured percentage of the current balance', () => {
        expect(calculateNextStake(percentageConfig, DEFAULT_SESSION, 250)).toBe(25);
    });

    it('clamps the configured percentage to the accepted range', () => {
        expect(calculateNextStake({ ...percentageConfig, percentageStake: 200 }, DEFAULT_SESSION, 10)).toBe(10);
        expect(calculateNextStake({ ...percentageConfig, percentageStake: 0 }, DEFAULT_SESSION, 10000)).toBe(1);
    });
});

describe('Trading Lab purchase serialization', () => {
    it.each(['normal', 'medium', 'fast'] as const)('blocks a second in-flight purchase in %s mode', speed => {
        expect(isPurchaseBlocked(true, speed, false)).toBe(true);
    });

    it('waits for settlement in normal and medium modes only', () => {
        expect(isPurchaseBlocked(false, 'normal', true)).toBe(true);
        expect(isPurchaseBlocked(false, 'medium', true)).toBe(true);
        expect(isPurchaseBlocked(false, 'fast', true)).toBe(false);
    });
});

describe('Trading Lab supported-market discovery', () => {
    it('includes every API-confirmed synthetic market, not only R_* symbols', async () => {
        const mockedApiBase = api_base as unknown as {
            active_symbols: Array<Record<string, unknown>>;
            api: { send: jest.Mock };
            pip_sizes: Record<string, number>;
        };
        mockedApiBase.active_symbols = [
            { symbol: 'R_100', display_name: 'Volatility 100 Index', market: 'synthetic_index' },
            { symbol: '1HZ100V', display_name: 'Volatility 100 (1s) Index', market: 'synthetic_index' },
            { symbol: 'JD10', display_name: 'Jump 10 Index', market: 'synthetic_index' },
            { symbol: 'frxEURUSD', display_name: 'EUR/USD', market: 'forex' },
        ];
        mockedApiBase.api = {
            send: jest.fn(({ contracts_for }: { contracts_for: string }) => Promise.resolve({
                contracts_for: {
                    available: contracts_for === 'JD10'
                        ? [{ contract_type: 'CALL' }]
                        : [{ contract_type: 'DIGITMATCH' }, { contract_type: 'DIGITDIFF' }],
                },
            })),
        };

        const markets = await discoverDigitMarkets();

        expect(markets.map(market => market.symbol)).toEqual(['R_100', '1HZ100V']);
        expect(mockedApiBase.api.send).toHaveBeenCalledTimes(3);
    });

    it('uses each market pip precision when extracting its last digit', () => {
        const mockedApiBase = api_base as unknown as { pip_sizes: Record<string, number> };
        mockedApiBase.pip_sizes = { R_100: 4 };

        expect(getLastDigitForSymbol(123.4567, 'R_100')).toBe(7);
    });
});
