jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import {
    advanceStrategyRuntime,
    combineConditionSignals,
    createDefaultCondition,
    createDefaultRuntimeState,
    createDefaultStrategyDraft,
    DEFAULT_PERCENTAGE_LOOKBACK,
    describeStrategy,
    evaluateCandleCondition,
    evaluateLandingRule,
    evaluateStrategyCondition,
    getCandleTimeframeSeconds,
    getClosedCandles,
    getRankedDigits,
    getStrategyRequiredTickHistory,
    loadStrategies,
    MAX_PERCENTAGE_LOOKBACK,
    MIN_PERCENTAGE_LOOKBACK,
    normalizeStrategyRule,
    parseDigitGroup,
    resolveFreshStrategySignals,
    saveStrategies,
    StrategyRule,
} from '../strategy-builder-engine';

const strategy = (patch: Partial<StrategyRule> = {}): StrategyRule => normalizeStrategyRule({
    ...createDefaultStrategyDraft(),
    id: 'test-strategy',
    enabled: true,
    ...patch,
});

describe('Trading Lab Strategy Builder normalization', () => {
    beforeEach(() => localStorage.clear());

    it('migrates legacy flat digit, movement, and candle rules', () => {
        const digit = normalizeStrategyRule({ source: 'digits_moves', condition: 'odd', lookback: 3 });
        const move = normalizeStrategyRule({ source: 'digits_moves', condition: 'only_downs', lookback: 4 });
        const candle = normalizeStrategyRule({ source: 'candles', candleCount: 5, candleDirection: 'bearish' });

        expect(digit.conditions[0]).toMatchObject({ source: 'digits', digitOperator: 'odd', lookback: 3 });
        expect(move.conditions[0]).toMatchObject({ source: 'moves', movementOperator: 'only_downs', lookback: 4 });
        expect(candle.conditions[0]).toMatchObject({ source: 'candles', candleCount: 5, candleDirection: 'bearish' });
    });

    it('clamps invalid actions to contract-specific duration rules', () => {
        const digit = strategy({ action: 'over', actionValue: 15, actionDuration: 20, actionDurationUnit: 'h' });
        const onlyUps = strategy({ action: 'only_ups', actionDuration: 1, actionDurationUnit: 'm' });

        expect(digit).toMatchObject({ actionValue: 9, actionDuration: 10, actionDurationUnit: 't' });
        expect(onlyUps).toMatchObject({ actionDuration: 2, actionDurationUnit: 't' });
    });

    it('defaults digit percentage to 1000 ticks and accepts 10 through 20000', () => {
        const percentage = createDefaultCondition('percentage');
        const minimum = normalizeStrategyRule({
            ...createDefaultStrategyDraft(),
            conditions: [{ ...percentage, percentageLookback: 1 }],
        });
        const maximum = normalizeStrategyRule({
            ...createDefaultStrategyDraft(),
            conditions: [{ ...percentage, percentageLookback: 50000 }],
        });

        expect(percentage.percentageLookback).toBe(DEFAULT_PERCENTAGE_LOOKBACK);
        expect(minimum.conditions[0].percentageLookback).toBe(MIN_PERCENTAGE_LOOKBACK);
        expect(maximum.conditions[0].percentageLookback).toBe(MAX_PERCENTAGE_LOOKBACK);
    });

    it('sizes each auto-market history for the deepest enabled strategy requirement', () => {
        const percentage = strategy({
            conditions: [{ ...createDefaultCondition('percentage'), percentageLookback: 12000 }],
        });
        const moves = strategy({
            conditions: [{ ...createDefaultCondition('moves'), lookback: 50 }],
        });
        const disabled = strategy({
            enabled: false,
            conditions: [{ ...createDefaultCondition('percentage'), percentageLookback: 20000 }],
        });

        expect(getStrategyRequiredTickHistory([percentage, moves, disabled])).toBe(12000);
        expect(getStrategyRequiredTickHistory([moves])).toBe(51);
    });

    it('persists per-device deletion of saved strategies', () => {
        const first = strategy({ id: 'first' });
        const second = strategy({ id: 'second' });
        saveStrategies([first, second]);
        saveStrategies(loadStrategies().filter(item => item.id !== 'first'));

        expect(loadStrategies().map(item => item.id)).toEqual(['second']);
    });
});

describe('Trading Lab Strategy Builder digit and movement conditions', () => {
    it('supports parity, value comparisons, match, differs, barriers, and groups', () => {
        const even = { ...createDefaultCondition('digits'), lookback: 2, digitOperator: 'even' as const };
        const match = { ...even, digitOperator: 'match' as const, digitValue: 4 };
        const differs = { ...even, digitOperator: 'differs' as const, digitValue: 5 };
        const above = { ...even, digitOperator: 'above_barrier' as const, digitValue: 3 };
        const group = { ...even, digitOperator: 'within_group' as const, groupPreset: 'custom' as const, customGroup: '2,4,8' };
        const quotes = [100.12, 100.14];

        expect(evaluateStrategyCondition(even, quotes, 2).matched).toBe(true);
        expect(evaluateStrategyCondition(match, quotes, 2).matched).toBe(false);
        expect(evaluateStrategyCondition(differs, quotes, 2).matched).toBe(true);
        expect(evaluateStrategyCondition(above, quotes, 2).matched).toBe(false);
        expect(evaluateStrategyCondition(group, quotes, 2).matched).toBe(true);
    });

    it('supports low, mid, high, and sanitized custom digit groups', () => {
        expect(parseDigitGroup('low_0_4', '')).toEqual([0, 1, 2, 3, 4]);
        expect(parseDigitGroup('mid_3_6', '')).toEqual([3, 4, 5, 6]);
        expect(parseDigitGroup('high_5_9', '')).toEqual([5, 6, 7, 8, 9]);
        expect(parseDigitGroup('custom', '9, 3, 3, x, 12, 1')).toEqual([1, 3, 9]);
    });

    it('distinguishes net rise/fall from strict only-ups/only-downs', () => {
        const rise = { ...createDefaultCondition('moves'), lookback: 2, movementOperator: 'rise' as const };
        const onlyUps = { ...rise, movementOperator: 'only_ups' as const };

        expect(evaluateStrategyCondition(rise, [100, 103, 102], 2).matched).toBe(true);
        expect(evaluateStrategyCondition(onlyUps, [100, 103, 102], 2).matched).toBe(false);
        expect(evaluateStrategyCondition(onlyUps, [100, 101, 102], 2).matched).toBe(true);
    });
});

describe('Trading Lab Strategy Builder percentage rankings', () => {
    const quotes = [100.01, 101.01, 102.01, 100.02, 101.02, 100.03, 100.04, 100.05, 100.06, 100.07];

    it('exposes individual most/least ranks and top/bottom groups', () => {
        expect(getRankedDigits(quotes, 2, 10, 'most_1')).toEqual([1]);
        expect(getRankedDigits(quotes, 2, 10, 'most_2')).toEqual([2]);
        expect(getRankedDigits(quotes, 2, 10, 'top_3')).toEqual([1, 2, 3]);
        expect(getRankedDigits(quotes, 2, 10, 'bottom_2')).toHaveLength(2);
        expect(getRankedDigits(quotes.slice(0, 9), 2, 10, 'most_1')).toEqual([]);
    });

    it('tests ranked digits by parity, value, and group membership with ANY or ALL', () => {
        const base = {
            ...createDefaultCondition('percentage'),
            percentageLookback: 10,
            percentageRank: 'top_3' as const,
        };
        const anyOdd = { ...base, percentageTest: 'odd' as const, percentageScope: 'any' as const };
        const allOdd = { ...base, percentageTest: 'odd' as const, percentageScope: 'all' as const };
        const inGroup = {
            ...base,
            percentageTest: 'within_group' as const,
            percentageScope: 'all' as const,
            percentageGroupPreset: 'custom' as const,
            percentageCustomGroup: '1,2,3',
        };

        expect(evaluateStrategyCondition(anyOdd, quotes, 2).matched).toBe(true);
        expect(evaluateStrategyCondition(allOdd, quotes, 2).matched).toBe(false);
        expect(evaluateStrategyCondition(inGroup, quotes, 2).matched).toBe(true);
    });
});

describe('Trading Lab Strategy Builder candle and logic conditions', () => {
    const candles = [
        { epoch: 0, open: 100, close: 101 },
        { epoch: 60, open: 101, close: 102 },
        { epoch: 120, open: 102, close: 99 },
    ];

    it('uses only closed candles across configurable timeframe units', () => {
        const condition = {
            ...createDefaultCondition('candles'),
            candleCount: 2,
            candleTimeframe: 1,
            candleTimeframeUnit: 'm' as const,
            candleDirection: 'bullish' as const,
        };

        expect(getClosedCandles(candles, 60, 170).map(candle => candle.epoch)).toEqual([0, 60]);
        expect(evaluateCandleCondition(condition, candles, 170).matched).toBe(true);
        expect(evaluateCandleCondition(condition, candles, 181).matched).toBe(false);
        expect(getCandleTimeframeSeconds(15, 's')).toBe(15);
        expect(getCandleTimeframeSeconds(2, 'm')).toBe(120);
        expect(getCandleTimeframeSeconds(3, 'h')).toBe(10800);
        expect(getCandleTimeframeSeconds(2, 'd')).toBe(172800);
    });

    it('combines setup conditions using simple ALL or ANY logic', () => {
        const conditions = [createDefaultCondition('digits'), createDefaultCondition('moves')];
        const all = strategy({ conditions, logic: 'all' });
        const any = strategy({ conditions, logic: 'any' });
        const signals = [
            { matched: true, signalKey: 'digit-window' },
            { matched: false, signalKey: 'move-window' },
        ];

        expect(combineConditionSignals(all, signals).matched).toBe(false);
        expect(combineConditionSignals(any, signals).matched).toBe(true);
    });
});

describe('Trading Lab Strategy Builder breakout and confirmation runtime', () => {
    const setupSignal = { matched: true, signalKey: 'setup-window' };

    it('executes immediately when setup has no breakout or confirmation', () => {
        const result = advanceStrategyRuntime(strategy(), setupSignal, [100.12], 2, 1);

        expect(result.signal.matched).toBe(true);
        expect(result.state.phase).toBe('setup');
    });

    it('arms on setup and waits for a later breakout landing', () => {
        const rule = strategy({
            breakout: { enabled: true, landing: { type: 'any_odd', value: 5, groupPreset: 'low_0_4', customGroup: '', rank: 'most_1', percentageLookback: 10 } },
        });
        const armed = advanceStrategyRuntime(rule, setupSignal, [100.12], 2, 1);
        const repeated = advanceStrategyRuntime(rule, setupSignal, [100.12], 2, 1, armed.state);
        const landed = advanceStrategyRuntime(rule, { matched: false, signalKey: '' }, [100.12, 100.13], 2, 2, repeated.state);

        expect(armed.state.phase).toBe('breakout');
        expect(repeated.signal.matched).toBe(false);
        expect(landed.signal.matched).toBe(true);
    });

    it('waits for an exact same-direction confirmation sequence', () => {
        const rule = strategy({
            confirmation: { mode: 'exact_same', referenceDirection: 'rise', count: 2, landing: createDefaultStrategyDraft().confirmation.landing },
        });
        const armed = advanceStrategyRuntime(rule, setupSignal, [100], 2, 1);
        const first = advanceStrategyRuntime(rule, setupSignal, [100, 101], 2, 2, armed.state);
        const second = advanceStrategyRuntime(rule, setupSignal, [100, 101, 102], 2, 3, first.state);

        expect(first.signal.matched).toBe(false);
        expect(first.state.sequenceCount).toBe(1);
        expect(second.signal.matched).toBe(true);
    });

    it('supports opposite-direction sequences and breakout after a sequence', () => {
        const opposite = strategy({
            confirmation: { mode: 'at_least_opposite', referenceDirection: 'rise', count: 2, landing: createDefaultStrategyDraft().confirmation.landing },
        });
        const oppositeArmed = advanceStrategyRuntime(opposite, setupSignal, [100], 2, 1);
        const oppositeOne = advanceStrategyRuntime(opposite, setupSignal, [100, 99], 2, 2, oppositeArmed.state);
        const oppositeTwo = advanceStrategyRuntime(opposite, setupSignal, [100, 99, 98], 2, 3, oppositeOne.state);

        const sequence = strategy({
            confirmation: {
                mode: 'sequence_breakout',
                referenceDirection: 'rise',
                count: 2,
                landing: { type: 'any_odd', value: 5, groupPreset: 'low_0_4', customGroup: '', rank: 'most_1', percentageLookback: 10 },
            },
        });
        const sequenceArmed = advanceStrategyRuntime(sequence, setupSignal, [100], 2, 1);
        const sequenceOne = advanceStrategyRuntime(sequence, setupSignal, [100, 101], 2, 2, sequenceArmed.state);
        const sequenceTwo = advanceStrategyRuntime(sequence, setupSignal, [100, 101, 102], 2, 3, sequenceOne.state);
        const breakout = advanceStrategyRuntime(sequence, setupSignal, [100, 101, 102, 102.03], 2, 4, sequenceTwo.state);

        expect(oppositeTwo.signal.matched).toBe(true);
        expect(sequenceTwo.state.phase).toBe('confirmation_breakout');
        expect(breakout.signal.matched).toBe(true);
    });

    it('evaluates landing groups and ranked digits', () => {
        const groupLanding = { type: 'group' as const, value: 5, groupPreset: 'custom' as const, customGroup: '2,4,6', rank: 'most_1' as const, percentageLookback: 10 };
        const rankedLanding = { ...groupLanding, type: 'ranked' as const, rank: 'most_1' as const };
        const rankedQuotes = [100.01, 101.01, 102.01, 100.02, 101.02, 100.03, 100.04, 100.05, 100.06, 101.01];

        expect(evaluateLandingRule(groupLanding, [100.14], 2)).toBe(true);
        expect(evaluateLandingRule(rankedLanding, rankedQuotes, 2)).toBe(true);
    });
});

describe('Trading Lab Strategy Builder summaries and serialization', () => {
    it('produces a readable multi-stage strategy summary', () => {
        const conditions = [
            { ...createDefaultCondition('digits'), digitOperator: 'within_group' as const, groupPreset: 'low_0_4' as const },
            { ...createDefaultCondition('moves'), movementOperator: 'only_ups' as const },
        ];
        const rule = strategy({
            logic: 'all',
            conditions,
            breakout: { enabled: true, landing: { type: 'any_odd', value: 5, groupPreset: 'low_0_4', customGroup: '', rank: 'most_1', percentageLookback: 100 } },
            action: 'matches',
            actionValue: 7,
        });

        expect(describeStrategy(rule)).toContain('IF last 2 digits are Within Group Low 0-4 AND last 2 moves are Only Ups');
        expect(describeStrategy(rule)).toContain('wait for Any Odd');
        expect(describeStrategy(rule)).toContain('THEN trade Matches 7 for 1 tick');
    });

    it('consumes simultaneous matches but executes only the first enabled rule', () => {
        const first = strategy({ id: 'first' });
        const second = strategy({ id: 'second' });
        const signal = { matched: true, signalKey: 'revision-1' };
        const initial = resolveFreshStrategySignals([{ strategy: first, signal }, { strategy: second, signal }], {});
        const repeated = resolveFreshStrategySignals(
            [{ strategy: first, signal }, { strategy: second, signal }],
            initial.consumedSignals,
        );

        expect(initial.triggered?.strategy.id).toBe('first');
        expect(initial.consumedSignals).toEqual({ first: 'revision-1', second: 'revision-1' });
        expect(repeated.triggered).toBeNull();
        expect(createDefaultRuntimeState().phase).toBe('setup');
    });
});
