jest.mock(
    '@/services/copy-trading-service',
    () => ({
        clearAllCopyTradingData: jest.fn(),
    }),
    { virtual: true }
);

import Ticks, {
    evaluateSynchronizedSniperWindow,
    getSynchronizedSniperCountdownStatus,
    normalizeSynchronizedSniperConfig,
} from '../Ticks';

describe('default bot synchronized entry gate', () => {
    const createEngine = () => {
        const Engine = Ticks(class {});
        return new Engine();
    };

    it('does nothing when synchronized entry is disabled', () => {
        const engine = createEngine();
        engine.isCandleOpenEntry = jest.fn();

        expect(engine.isSynchronizedEntry({ enabled: false }, 'PUT')).toBe(true);
        expect(engine.isSynchronizedEntry({ enabled: false }, 'PUT', {}, false)).toBe(false);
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

    it('bypasses synchronized timing only while recover-first is actively recovering', () => {
        const engine = createEngine();
        engine.symbol = 'R_50';
        engine.isPredictionHedgeRecoveryActive = jest.fn(() => true);
        engine.isCandleOpenEntry = jest.fn(() => false);

        expect(engine.isSynchronizedEntry({ enabled: true, mode: '60' }, 'CALL', {}, true)).toBe(true);
        expect(engine.isCandleOpenEntry).not.toHaveBeenCalled();
    });

    it('keeps the proven candle-open gate untouched when the sniper window is off', () => {
        const engine = createEngine();
        engine.isCandleOpenEntry = jest.fn(() => true);

        expect(
            engine.isSynchronizedEntry(
                {
                    enabled: true,
                    mode: '60',
                    sniperWindow: { enabled: false, timing: 'end_seconds', value: 5 },
                },
                'CALL'
            )
        ).toBe(true);
        expect(engine.isCandleOpenEntry).toHaveBeenCalledTimes(1);
        expect(
            engine.isSynchronizedEntry(
                {
                    enabled: true,
                    mode: '60',
                    sniperWindow: { enabled: false, timing: 'end_seconds', value: 5 },
                },
                'CALL',
                {},
                false
            )
        ).toBe(false);
        expect(engine.isCandleOpenEntry).toHaveBeenCalledTimes(1);
    });

    it('holds a signal outside the window and releases it in the final server-timed seconds', () => {
        const engine = createEngine();
        const ticks = [{ epoch: 150, quote: 100.1 }];
        engine.symbol = 'R_10';
        engine.options = { candleInterval: 60 };
        engine.$scope = { ticksService: { ticks: new Map([['R_10', ticks]]) } };
        engine.isRuntimeMonitorStopped = jest.fn(() => false);
        const config = {
            enabled: true,
            mode: '60',
            blockId: 'sniper-test',
            sniperWindow: { enabled: true, timing: 'end_seconds', value: 5 },
        };

        expect(engine.isSynchronizedEntry(config, 'CALL', { checkEachTrade: false }, true)).toBe(false);
        ticks.push({ epoch: 177, quote: 100.2 });
        expect(engine.isSynchronizedEntry(config, 'CALL', { checkEachTrade: false }, false)).toBe(true);
    });

    it('rechecks an armed entry condition after the sniper window opens', () => {
        const engine = createEngine();
        const ticks = [{ epoch: 150, quote: 100.1 }];
        engine.symbol = 'R_25';
        engine.options = { candleInterval: 60 };
        engine.$scope = { ticksService: { ticks: new Map([['R_25', ticks]]) } };
        engine.isRuntimeMonitorStopped = jest.fn(() => false);
        engine.isUniversalEntryTrigger = jest.fn(() => true);
        const config = {
            enabled: true,
            mode: '60',
            sniperWindow: { enabled: true, timing: 'end_seconds', value: 5 },
        };
        const entryConfig = { mode: 'digit', checkEachTrade: true };

        expect(engine.isSynchronizedEntry(config, 'CALL', entryConfig, true)).toBe(false);
        ticks.push({ epoch: 177, quote: 100.2 });
        expect(engine.isSynchronizedEntry(config, 'CALL', entryConfig, false)).toBe(true);
        expect(engine.isUniversalEntryTrigger).toHaveBeenCalledWith(entryConfig, {
            remember: false,
            symbol: 'R_25',
        });
    });

    it('isolates identical candle windows by market symbol', () => {
        const engine = createEngine();
        const ticksBySymbol = new Map([
            ['R_10', [{ epoch: 122, quote: 100.1 }]],
            ['R_50', [{ epoch: 122, quote: 200.1 }]],
        ]);
        engine.options = { candleInterval: 60 };
        engine.$scope = { ticksService: { ticks: ticksBySymbol } };
        engine.isRuntimeMonitorStopped = jest.fn(() => false);
        const config = {
            enabled: true,
            mode: '60',
            sniperWindow: { enabled: true, timing: 'beginning_seconds', value: 5 },
        };

        engine.symbol = 'R_10';
        expect(engine.isSynchronizedEntry(config, 'CALL', {}, true)).toBe(true);
        engine.symbol = 'R_50';
        expect(engine.isSynchronizedEntry(config, 'CALL', {}, true)).toBe(true);
    });

    it('holds auto-market signals per symbol without blocking another market window', () => {
        const engine = createEngine();
        engine.options = { candleInterval: 60 };
        engine.isRuntimeMonitorStopped = jest.fn(() => false);
        const config = {
            enabled: true,
            mode: '60',
            sniperWindow: { enabled: true, timing: 'end_seconds', value: 5 },
        };
        const marketA = {
            currentConditionEvaluated: true,
            epoch: 150,
            monitorState: { digits: ['1'], runtime: {}, lastTickKey: '150:100.1' },
            symbol: 'R_10',
            tickEpochs: [119, 150],
            tickKey: '150:100.1',
        };
        const marketB = {
            currentConditionEvaluated: true,
            epoch: 177,
            monitorState: { digits: ['2'], runtime: {}, lastTickKey: '177:200.2' },
            symbol: 'R_50',
            tickEpochs: [119, 177],
            tickKey: '177:200.2',
        };

        expect(engine.isSynchronizedSniperEntry(config, {}, true, marketA, true)).toBe(false);
        expect(engine.isSynchronizedSniperEntry(config, {}, true, marketB, true)).toBe(true);
        expect(
            Array.from(engine.synchronizedSniperStates.values()).find(state => state.symbol === 'R_10')
        ).toMatchObject({ signalHeld: true });
    });

    it('starts no sniper runtime on initial disabled configuration and rotates only after a real change', () => {
        const engine = createEngine();
        engine.beginRuntimeSession = jest.fn();
        engine.clearSynchronizedSniperRuntime = jest.fn();

        engine.configureSynchronizedEntry({ enabled: true, mode: '60', sniperWindow: { enabled: false } });
        expect(engine.beginRuntimeSession).not.toHaveBeenCalled();
        expect(engine.runtimePlan.synchronizedSniperEntry).toBe(false);

        engine.configureSynchronizedEntry({
            enabled: true,
            mode: '60',
            sniperWindow: { enabled: true, timing: 'end_seconds', value: 5 },
        });
        expect(engine.beginRuntimeSession).toHaveBeenCalledWith('synchronized-entry-configuration');
        expect(engine.runtimePlan.synchronizedSniperEntry).toBe(true);
    });
});

describe('normal trade entry triggers', () => {
    const createEngine = () => {
        const Engine = Ticks(class {});
        return new Engine();
    };

    it('matches only the configured manual digit', () => {
        const engine = createEngine();

        expect(engine.isUniversalEntryTrigger({ mode: 'last_digit_equals', digit: 7 }, { digits: ['4', '7'] })).toBe(
            true
        );
        expect(engine.isUniversalEntryTrigger({ mode: 'last_digit_equals', digit: 3 }, { digits: ['4', '7'] })).toBe(
            false
        );
    });

    it('ranks exactly the latest 1000 digits and ignores older history', () => {
        const engine = createEngine();
        const latestThousand = Array.from({ length: 1000 }, (_, index) => String((index + 1) % 10));
        const digits = ['9', ...latestThousand];

        expect(
            engine.isUniversalEntryTrigger(
                { mode: 'distribution_rank', lookback: 1000, order: 'most', rank: 1 },
                { digits }
            )
        ).toBe(true);
    });

    it('uses quote movement for rise and fall streak triggers', () => {
        const engine = createEngine();
        engine.symbol = 'R_10';
        engine.$scope = {
            ticksService: {
                ticks: new Map([['R_10', [{ quote: 100 }, { quote: 101 }, { quote: 102 }, { quote: 103 }]]]),
            },
        };

        expect(
            engine.isUniversalEntryTrigger({ mode: 'rise_fall_streak', riseFallDirection: 'rise', riseFallCount: 3 })
        ).toBe(true);
        expect(
            engine.isUniversalEntryTrigger({ mode: 'rise_fall_streak', riseFallDirection: 'fall', riseFallCount: 3 })
        ).toBe(false);
    });
});

describe('synchronized sniper window calculations', () => {
    it('reports both the pending execution window and parent candle countdown', () => {
        const windowState = evaluateSynchronizedSniperWindow({
            epoch: 150,
            granularity: 60,
            sniper: { enabled: true, timing: 'end_seconds', value: 5 },
        });

        expect(
            getSynchronizedSniperCountdownStatus({
                granularity: 60,
                signalHeld: true,
                sniper: { enabled: true, timing: 'end_seconds', value: 5 },
                windowState,
            })
        ).toMatchObject({
            message: 'Sniper execution window opens in 25s. Qualified signal held. Current 1m candle closes in 30s.',
        });
    });

    it('reports tick progress without converting ticks into seconds', () => {
        const windowState = evaluateSynchronizedSniperWindow({
            epoch: 122,
            granularity: 60,
            sniper: { enabled: true, timing: 'beginning_ticks', value: 5 },
            tickOrdinal: 2,
        });

        expect(
            getSynchronizedSniperCountdownStatus({
                granularity: 60,
                sniper: { enabled: true, timing: 'beginning_ticks', value: 5 },
                tickOrdinal: 2,
                windowState,
            })
        ).toMatchObject({
            message:
                'Sniper window open at tick 2 of 5. Waiting for a qualified entry condition. Current 1m candle closes in 58s.',
        });
    });

    it('requires a positive whole number for X', () => {
        expect(
            normalizeSynchronizedSniperConfig({
                enabled: true,
                sniperWindow: { enabled: true, timing: 'end_seconds', value: 1.5 },
            })
        ).toMatchObject({ enabled: true, value: null });
    });

    it('rejects time windows larger than their parent timeframe', () => {
        expect(
            evaluateSynchronizedSniperWindow({
                epoch: 150,
                granularity: 60,
                sniper: { enabled: true, timing: 'beginning_minutes', value: 2 },
            })
        ).toMatchObject({ valid: false });
    });

    it('opens only within the configured beginning tick count', () => {
        expect(
            evaluateSynchronizedSniperWindow({
                epoch: 122,
                granularity: 60,
                sniper: { enabled: true, timing: 'beginning_ticks', value: 2 },
                tickOrdinal: 2,
            })
        ).toMatchObject({ open: true, valid: true });
        expect(
            evaluateSynchronizedSniperWindow({
                epoch: 123,
                granularity: 60,
                sniper: { enabled: true, timing: 'beginning_ticks', value: 2 },
                tickOrdinal: 3,
            })
        ).toMatchObject({ open: false, valid: true });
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
