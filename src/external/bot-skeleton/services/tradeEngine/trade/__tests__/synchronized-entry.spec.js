jest.mock(
    '@/services/copy-trading-service',
    () => ({
        clearAllCopyTradingData: jest.fn(),
    }),
    { virtual: true }
);

import Ticks from '../Ticks';

describe('default bot synchronized entry gate', () => {
    const createEngine = () => {
        const Engine = Ticks(class {});
        return new Engine();
    };

    it('does nothing when synchronized entry is disabled', () => {
        const engine = createEngine();
        engine.isCandleOpenEntry = jest.fn();

        expect(engine.isSynchronizedEntry({ enabled: false }, 'PUT')).toBe(true);
        expect(engine.isCandleOpenEntry).not.toHaveBeenCalled();
    });

    it('passes the selected contract and default candle timeframe to the proven candle gate', () => {
        const engine = createEngine();
        engine.isCandleOpenEntry = jest.fn(() => true);

        expect(
            engine.isSynchronizedEntry(
                {
                    enabled: true,
                    mode: 'DEFAULT',
                    customInterval: 60,
                    blockId: 'trade-options',
                },
                'DIGITODD'
            )
        ).toBe(true);
        expect(engine.isCandleOpenEntry).toHaveBeenCalledWith({
            mode: 'DEFAULT',
            customInterval: 60,
            blockId: 'trade-options',
            direction: 'DIGITODD',
        });
    });

    it('preserves custom seconds and the configured Fall direction', () => {
        const engine = createEngine();
        engine.isCandleOpenEntry = jest.fn(() => false);

        expect(
            engine.isSynchronizedEntry(
                {
                    enabled: true,
                    mode: 'CUSTOM',
                    customInterval: 75,
                },
                'PUT'
            )
        ).toBe(false);
        expect(engine.isCandleOpenEntry).toHaveBeenCalledWith({
            mode: 'CUSTOM',
            customInterval: 75,
            blockId: 'default-synchronized-entry',
            direction: 'PUT',
        });
    });
});

describe('default bot prediction hedge entry gate', () => {
    const createEngine = digits => {
        const Engine = Ticks(class {});
        const engine = new Engine();
        engine.getCachedLastDigitList = jest.fn(() => digits.map(String));
        engine.predictionHedgeConfig = { enabled: true };
        return engine;
    };

    it('applies within-group as a pre-execution filter over the configured last digits', () => {
        const engine = createEngine([8, 0, 1, 2]);

        expect(
            engine.isUniversalEntryTrigger({
                mode: 'strategy_condition',
                condition: {
                    source: 'digits',
                    count: 3,
                    countMode: 'exact',
                    operator: 'within_group',
                    customGroup: '0,1,2,3,4',
                    confirmation: 'none',
                },
            })
        ).toBe(true);
    });

    it('stages the auto-market symbol without mutating the primary market cache', () => {
        const engine = createEngine([1, 2, 3]);
        engine.symbol = '1HZ10V';
        engine.options = { symbol: '1HZ10V' };
        engine.tradeOptions = { symbol: '1HZ10V' };
        engine.predictionHedgeAutoMarketMonitor = { active: true, purchasePending: false };
        engine.predictionHedgeAutoMarketCandidate = {
            symbol: 'R_25',
            displayName: 'Volatility 25 Index',
            tickKey: '100:123.45',
            digits: ['2', '4', '5'],
            consumed: false,
        };

        expect(engine.isUniversalEntryTrigger({ mode: 'strategy_condition', autoMarketMonitor: true })).toBe(true);
        expect(engine.predictionHedgeAutoMarketPurchaseContext).toMatchObject({
            symbol: 'R_25',
            tickKey: '100:123.45',
            digits: ['2', '4', '5'],
        });
        expect(engine.symbol).toBe('1HZ10V');
        expect(engine.options.symbol).toBe('1HZ10V');
        expect(engine.tradeOptions.symbol).toBe('1HZ10V');
    });
});
