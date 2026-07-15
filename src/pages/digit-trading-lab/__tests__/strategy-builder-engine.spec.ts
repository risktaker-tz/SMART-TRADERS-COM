jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import {
    DEFAULT_STRATEGY_DRAFT,
    describeStrategy,
    evaluateCandleStrategy,
    evaluateDigitMoveStrategy,
    getCandleTimeframeSeconds,
    getClosedCandles,
    normalizeStrategyRule,
    resolveFreshStrategySignals,
    StrategyRule,
} from '../strategy-builder-engine';

const strategy = (patch: Partial<StrategyRule> = {}): StrategyRule => normalizeStrategyRule({
    ...DEFAULT_STRATEGY_DRAFT,
    id: 'test-strategy',
    enabled: true,
    ...patch,
});

describe('Trading Lab Strategy Builder digit and move conditions', () => {
    it('matches only when every digit in the requested window satisfies the digit rule', () => {
        const rule = strategy({ lookback: 2, condition: 'even' });

        expect(evaluateDigitMoveStrategy(rule, [100.12, 100.14], 2).matched).toBe(true);
        expect(evaluateDigitMoveStrategy(rule, [100.12, 100.15], 2).matched).toBe(false);
    });

    it('uses the required digit value for over, under, and equal conditions', () => {
        const over = strategy({ lookback: 2, condition: 'over', conditionValue: 5 });
        const equal = strategy({ lookback: 2, condition: 'equal', conditionValue: 7 });

        expect(evaluateDigitMoveStrategy(over, [100.17, 100.19], 2).matched).toBe(true);
        expect(evaluateDigitMoveStrategy(over, [100.17, 100.15], 2).matched).toBe(false);
        expect(evaluateDigitMoveStrategy(equal, [100.17, 101.27], 2).matched).toBe(true);
    });

    it('distinguishes net rise/fall from strict only-ups/only-downs movement', () => {
        const rise = strategy({ source: 'moves', lookback: 2, condition: 'rise' });
        const onlyUps = strategy({ source: 'moves', lookback: 2, condition: 'only_ups' });

        expect(evaluateDigitMoveStrategy(rise, [100, 103, 102], 2).matched).toBe(true);
        expect(evaluateDigitMoveStrategy(onlyUps, [100, 103, 102], 2).matched).toBe(false);
        expect(evaluateDigitMoveStrategy(onlyUps, [100, 101, 102], 2).matched).toBe(true);
    });

    it('returns a stable key for the same signal window', () => {
        const rule = strategy({ lookback: 2, condition: 'odd' });
        const first = evaluateDigitMoveStrategy(rule, [100.11, 100.13], 2);
        const repeated = evaluateDigitMoveStrategy(rule, [100.11, 100.13], 2);

        expect(first.matched).toBe(true);
        expect(repeated.signalKey).toBe(first.signalKey);
    });

    it('migrates legacy combined digit/move rules without changing their meaning', () => {
        const legacyDigits = normalizeStrategyRule({ ...DEFAULT_STRATEGY_DRAFT, source: 'digits_moves', condition: 'odd' });
        const legacyMoves = normalizeStrategyRule({ ...DEFAULT_STRATEGY_DRAFT, source: 'digits_moves', condition: 'only_downs' });

        expect(legacyDigits.source).toBe('digits');
        expect(legacyMoves.source).toBe('moves');
    });

    it('uses a valid default condition whenever the condition source changes', () => {
        expect(strategy({ source: 'digits', condition: 'rise' }).condition).toBe('even');
        expect(strategy({ source: 'moves', condition: 'equal' }).condition).toBe('rise');
    });
});

describe('Trading Lab Strategy Builder closed-candle conditions', () => {
    const candles = [
        { epoch: 0, open: 100, close: 101 },
        { epoch: 60, open: 101, close: 102 },
        { epoch: 120, open: 102, close: 99 },
    ];

    it('excludes the currently open candle before evaluating the requested count', () => {
        const rule = strategy({
            source: 'candles',
            candleCount: 2,
            candleTimeframe: 1,
            candleTimeframeUnit: 'm',
            candleDirection: 'bullish',
        });

        expect(getClosedCandles(candles, 60, 170).map(candle => candle.epoch)).toEqual([0, 60]);
        expect(evaluateCandleStrategy(rule, candles, 170).matched).toBe(true);
        expect(evaluateCandleStrategy(rule, candles, 181).matched).toBe(false);
    });

    it('converts configurable seconds, minutes, hours, and days to API granularity seconds', () => {
        expect(getCandleTimeframeSeconds(15, 's')).toBe(15);
        expect(getCandleTimeframeSeconds(2, 'm')).toBe(120);
        expect(getCandleTimeframeSeconds(3, 'h')).toBe(10800);
        expect(getCandleTimeframeSeconds(2, 'd')).toBe(172800);
    });
});

describe('Trading Lab Strategy Builder action normalization', () => {
    it('forces digit contracts to ticks and clamps action-specific values', () => {
        const digitRule = strategy({ action: 'over', actionValue: 15, actionDuration: 20, actionDurationUnit: 'h' });
        const onlyUpsRule = strategy({ action: 'only_ups', actionDuration: 1, actionDurationUnit: 'm' });

        expect(digitRule.actionValue).toBe(9);
        expect(digitRule.actionDurationUnit).toBe('t');
        expect(digitRule.actionDuration).toBe(10);
        expect(onlyUpsRule.actionDurationUnit).toBe('t');
        expect(onlyUpsRule.actionDuration).toBe(2);
    });

    it('produces a readable saved-strategy description', () => {
        const rule = strategy({ condition: 'equal', conditionValue: 7, action: 'matches', actionValue: 7 });

        expect(describeStrategy(rule)).toBe('IF last 2 digits are Equal 7, THEN trade Matches 7 for 1 tick');
    });
});

describe('Trading Lab Strategy Builder signal serialization', () => {
    it('consumes simultaneous matches but executes only the first enabled rule in list order', () => {
        const first = strategy({ id: 'first', condition: 'even' });
        const second = strategy({ id: 'second', condition: 'over', conditionValue: 2 });
        const signal = { matched: true, signalKey: 'tick-window-1' };

        const initial = resolveFreshStrategySignals([
            { strategy: first, signal },
            { strategy: second, signal },
        ], {});
        const repeated = resolveFreshStrategySignals([
            { strategy: first, signal },
            { strategy: second, signal },
        ], initial.consumedSignals);

        expect(initial.triggered?.strategy.id).toBe('first');
        expect(initial.consumedSignals).toEqual({ first: 'tick-window-1', second: 'tick-window-1' });
        expect(repeated.triggered).toBeNull();
    });
});
