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
