/**
 * Tests for the Step Index Hedging Automation engine — the pure evaluation
 * core behind the standalone Step Index Hedging Automation card (Rise/Fall
 * contract view).
 *
 * Coverage mirrors the feature spec:
 *   - confirmation histogram percentages are byte-identical to the Rise/Fall
 *     Histogram card's CONFIRMATION formula (window movements = window + 1
 *     quotes; RISE/FALL/EQUAL always sum to exactly 100) and are only ever
 *     computed over the FULL configured window (no shorter-window substitute)
 *   - the signal state machine: threshold reach NEVER executes immediately;
 *     exactly ONE subsequent strict decline of the same qualifying percentage
 *     arms execution; increases and flat movements keep it waiting; the armed
 *     edge fires exactly once per sequence and a reset requires a fresh
 *     threshold → decline sequence
 *   - qualification is order-agnostic and side-agnostic: hedging tracks the
 *     dominant side (either RISE or FALL reaching the threshold, whichever is
 *     higher, including side flips), one-sided mode tracks ONLY the user's
 *     chosen side
 *   - trend filter: hedging default accepts a clear trend in EITHER
 *     direction; one-sided trading can require the exact direction; the
 *     filter is disable-able; neutral/unknown trends never pass while enabled
 *   - ranking: highest qualifying percentage first, execution-ready markets
 *     above threshold-only markets, deterministic tiebreak
 *   - settings normalization: defaults (master OFF, auto-execute ON, hedging
 *     mode, 70%, 5m trend, MA 14), clamps, invalid stored values
 *   - persistence round-trip through loadAllConfigs
 */
jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { loadAllConfigs } from '../digit-trading-engine';
import {
    advanceStepIndexMarketSignal,
    computeRiseFallPercentages,
    createDefaultStepIndexHedgingSettings,
    createStepIndexMarketRuntime,
    describeStepIndexHedgingSettings,
    evaluateStepIndexTrend,
    normalizeStepIndexHedgingSettings,
    rankStepIndexMarkets,
    resetStepIndexMarketRuntime,
    resolveQualifyingObservation,
    STEP_INDEX_TREND_TIMEFRAME_OPTIONS,
    stepIndexTrendAllows,
    stepIndexTrendCandleCount,
    type TStepIndexMarketRow,
} from '../step-index-hedging-engine';
import type { CandleData } from '../trend-scanner-utils';

const settings = (overrides: Partial<ReturnType<typeof createDefaultStepIndexHedgingSettings>> = {}) => ({
    ...createDefaultStepIndexHedgingSettings(),
    ...overrides,
});

// ── computeRiseFallPercentages ──────────────────────────────────────────

describe('computeRiseFallPercentages', () => {
    it('classifies consecutive-quote movements exactly like the histogram card', () => {
        // 5 quotes → 4 movements: up, up, down, flat.
        const histogram = computeRiseFallPercentages([1, 2, 3, 2, 2], 4);
        expect(histogram).not.toBeNull();
        expect(histogram!.sampleSize).toBe(4);
        expect(histogram!.risePercent).toBeCloseTo(50, 10);
        expect(histogram!.fallPercent).toBeCloseTo(25, 10);
        expect(histogram!.equalPercent).toBeCloseTo(25, 10);
        expect(histogram!.risePercent + histogram!.fallPercent + histogram!.equalPercent).toBeCloseTo(100, 10);
    });

    it('uses exactly window + 1 quotes (the full configured window)', () => {
        // Window 3 over 10 quotes — only the LAST 4 quotes may count.
        const histogram = computeRiseFallPercentages([9, 9, 9, 9, 9, 9, 1, 2, 3, 4], 3);
        expect(histogram).not.toBeNull();
        expect(histogram!.sampleSize).toBe(3);
        expect(histogram!.risePercent).toBeCloseTo(100, 10);
    });

    it('returns null until the full window is buffered (no shorter substitute)', () => {
        expect(computeRiseFallPercentages([1, 2, 3], 10)).toBeNull();
    });

    it('returns null for invalid windows or insufficient data', () => {
        expect(computeRiseFallPercentages([], 5)).toBeNull();
        expect(computeRiseFallPercentages([1], 5)).toBeNull();
        expect(computeRiseFallPercentages([1, 2, 3], 0)).toBeNull();
        expect(computeRiseFallPercentages([1, 2, 3], NaN)).toBeNull();
    });
});

// ── resolveQualifyingObservation ────────────────────────────────────────

describe('resolveQualifyingObservation', () => {
    const histogram = { sampleSize: 10, risePercent: 62, fallPercent: 38, equalPercent: 0 };

    it('hedging tracks the dominant side (either rise or fall)', () => {
        expect(resolveQualifyingObservation(histogram, settings()).side).toBe('rise');
        expect(
            resolveQualifyingObservation(
                { sampleSize: 10, risePercent: 30, fallPercent: 70, equalPercent: 0 },
                settings()
            ).side
        ).toBe('fall');
    });

    it('one-sided tracks ONLY the chosen side', () => {
        const oneSided = settings({ executionMode: 'one_sided', side: 'fall' });
        expect(resolveQualifyingObservation(histogram, oneSided)).toEqual({ side: 'fall', percent: 38 });
        const riseSide = settings({ executionMode: 'one_sided', side: 'rise' });
        expect(resolveQualifyingObservation(histogram, riseSide)).toEqual({ side: 'rise', percent: 62 });
    });
});

// ── Signal state machine ────────────────────────────────────────────────

describe('advanceStepIndexMarketSignal', () => {
    it('reaching the threshold does NOT arm immediately', () => {
        const runtime = createStepIndexMarketRuntime();
        const first = advanceStepIndexMarketSignal(
            runtime,
            { sampleSize: 10, risePercent: 72, fallPercent: 28, equalPercent: 0 },
            settings(),
            true
        );
        expect(first.thresholdReached).toBe(true);
        expect(first.armed).toBe(false);
        expect(first.runtime.phase).toBe('threshold_reached');
        expect(first.side).toBe('rise');
    });

    it('keeps waiting while the percentage keeps increasing', () => {
        let runtime = createStepIndexMarketRuntime();
        const observations = [70, 71.4, 72.8, 75, 80];
        let last;
        observations.forEach(percent => {
            last = advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent: percent, fallPercent: 100 - percent, equalPercent: 0 },
                settings(),
                true
            );
            runtime = last.runtime;
            expect(last.armed).toBe(false);
        });
        expect(last!.runtime.peakPercent).toBe(80);
    });

    it('does not arm on a flat movement (no decline yet)', () => {
        let runtime = createStepIndexMarketRuntime();
        const first = advanceStepIndexMarketSignal(
            runtime,
            { sampleSize: 10, risePercent: 70, fallPercent: 30, equalPercent: 0 },
            settings(),
            true
        );
        runtime = first.runtime;
        const flat = advanceStepIndexMarketSignal(
            runtime,
            { sampleSize: 10, risePercent: 70, fallPercent: 30, equalPercent: 0 },
            settings(),
            true
        );
        expect(flat.armed).toBe(false);
        expect(flat.runtime.declineSeen).toBe(false);
    });

    it('arms on exactly ONE strict decline after the threshold', () => {
        let runtime = createStepIndexMarketRuntime();
        const sequence = [70, 74.2, 73.5, 73];
        let armedResult: ReturnType<typeof advanceStepIndexMarketSignal> | null = null;
        sequence.forEach(percent => {
            const result = advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent: percent, fallPercent: 100 - percent, equalPercent: 0 },
                settings(),
                true
            );
            runtime = result.runtime;
            if (result.armed) armedResult = result;
        });
        expect(armedResult).not.toBeNull();
        expect(armedResult!.armed).toBe(true);
        expect(armedResult!.percent).toBe(73.5);
        expect(armedResult!.side).toBe('rise');
        expect(runtime.signaled).toBe(true);
    });

    it('arms only once per sequence — the edge does not repeat', () => {
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) =>
            advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent: percent, fallPercent: 100 - percent, equalPercent: 0 },
                settings(),
                true
            );
        runtime = fire(70).runtime;
        runtime = fire(71).runtime;
        const armed = fire(70.5);
        runtime = armed.runtime;
        expect(armed.armed).toBe(true);
        const later = fire(70);
        expect(later.armed).toBe(false);
        expect(later.runtime.signaled).toBe(true);
    });

    it('after a reset the next execution needs a fresh threshold → decline sequence', () => {
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) =>
            advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent: percent, fallPercent: 100 - percent, equalPercent: 0 },
                settings(),
                true
            );
        runtime = fire(70).runtime;
        const armed = fire(69);
        runtime = armed.runtime;
        expect(armed.armed).toBe(true);
        // Consume (auto-execute) → reset.
        runtime = resetStepIndexMarketRuntime();
        // Still above 70? No — 69 is below the 70 threshold, so a NEW
        // threshold crossing is required before any further decline matters.
        const below = fire(69.5);
        runtime = below.runtime;
        expect(below.armed).toBe(false);
        expect(below.thresholdReached).toBe(false);
        const crossed = fire(70.4);
        runtime = crossed.runtime;
        expect(crossed.armed).toBe(false);
        expect(crossed.thresholdReached).toBe(true);
        const second = fire(71);
        runtime = second.runtime;
        expect(second.armed).toBe(false);
        const third = fire(70.6);
        expect(third.armed).toBe(true);
    });

    it('a decline below the threshold itself completes the one-decline wait', () => {
        let runtime = createStepIndexMarketRuntime();
        runtime = advanceStepIndexMarketSignal(
            runtime,
            { sampleSize: 10, risePercent: 72, fallPercent: 28, equalPercent: 0 },
            settings(),
            true
        ).runtime;
        const collapse = advanceStepIndexMarketSignal(
            runtime,
            { sampleSize: 10, risePercent: 58, fallPercent: 42, equalPercent: 0 },
            settings(),
            true
        );
        expect(collapse.armed).toBe(true);
        expect(collapse.percent).toBe(58);
    });

    it('one-sided mode ignores the opposite side entirely', () => {
        const oneSided = settings({ executionMode: 'one_sided', side: 'rise' });
        let runtime = createStepIndexMarketRuntime();
        // FALL at 95% — irrelevant for a Rise-only trader: no qualification.
        const fallDominant = advanceStepIndexMarketSignal(
            runtime,
            { sampleSize: 10, risePercent: 40, fallPercent: 60, equalPercent: 0 },
            oneSided,
            true
        );
        runtime = fallDominant.runtime;
        expect(fallDominant.thresholdReached).toBe(false);
        expect(fallDominant.side).toBe('rise');
        expect(fallDominant.percent).toBe(40);
    });

    it('one-sided mode tracks only the chosen side through threshold and decline', () => {
        const oneSided = settings({ executionMode: 'one_sided', side: 'fall' });
        let runtime = createStepIndexMarketRuntime();
        const fire = (fallPercent: number) =>
            advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent: 100 - fallPercent, fallPercent, equalPercent: 0 },
                oneSided,
                true
            );
        runtime = fire(70).runtime;
        expect(runtime.phase).toBe('threshold_reached');
        runtime = fire(75).runtime;
        const declined = fire(71.5);
        expect(declined.armed).toBe(true);
        expect(declined.side).toBe('fall');
        expect(declined.percent).toBe(71.5);
    });

    it('hedging re-keys to the dominant side without restarting the decline wait', () => {
        let runtime = createStepIndexMarketRuntime();
        const fire = (risePercent: number, fallPercent: number) =>
            advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent, fallPercent, equalPercent: 0 },
                settings(),
                true
            );
        runtime = fire(70, 30).runtime; // rise qualifies
        expect(runtime.side).toBe('rise');
        runtime = fire(65, 76).runtime; // fall takes over while rise declines
        expect(runtime.side).toBe('fall');
        // Max went 70 → 76 (an increase) — still waiting.
        const stillRising = fire(60, 78);
        runtime = stillRising.runtime;
        expect(stillRising.armed).toBe(false);
        // Max 78 → 75 — the first decline of the qualifying percentage.
        const armed = fire(67, 75);
        expect(armed.armed).toBe(true);
        expect(armed.side).toBe('fall');
    });

    it('the trend filter gates the armed edge — a decline without trend waits for the trend', () => {
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number, trendPassed: boolean) =>
            advanceStepIndexMarketSignal(
                runtime,
                { sampleSize: 10, risePercent: percent, fallPercent: 100 - percent, equalPercent: 0 },
                settings(),
                trendPassed
            );
        runtime = fire(71, true).runtime;
        const declinedNoTrend = fire(70.2, false);
        runtime = declinedNoTrend.runtime;
        expect(declinedNoTrend.armed).toBe(false);
        expect(runtime.declineSeen).toBe(true);
        // The wait is complete — the moment the trend passes, execution fires
        // ("immediately chose the next available qualified when conditions
        // are met").
        const trendTurned = fire(70.2, true);
        expect(trendTurned.armed).toBe(true);
    });

    it('ignores null observations', () => {
        const runtime = createStepIndexMarketRuntime();
        const result = advanceStepIndexMarketSignal(runtime, null, settings(), true);
        expect(result.armed).toBe(false);
        expect(result.thresholdReached).toBe(false);
        expect(result.runtime).toBe(runtime);
    });
});

// ── Trend filter ────────────────────────────────────────────────────────

describe('evaluateStepIndexTrend + stepIndexTrendAllows', () => {
    const candles = (closes: number[]): CandleData[] =>
        closes.map((close, index) => ({ epoch: index + 1, open: close - 1, high: close + 1, low: close - 2, close }));

    it('returns unknown without enough completed candles', () => {
        expect(evaluateStepIndexTrend([], 14).state).toBe('unknown');
        const few = candles(Array.from({ length: 10 }, (_, index) => 100 + index));
        expect(evaluateStepIndexTrend(few, 14).state).toBe('unknown');
    });

    it('classifies a steady uptrend as bullish and a downtrend as bearish', () => {
        const up = candles(Array.from({ length: 40 }, (_, index) => 100 + index));
        const down = candles(Array.from({ length: 40 }, (_, index) => 200 - index));
        expect(evaluateStepIndexTrend(up, 14).state).toBe('bullish');
        expect(evaluateStepIndexTrend(down, 14).state).toBe('bearish');
    });

    it('hedging default accepts a clear trend in EITHER direction', () => {
        const config = settings(); // trendEnabled, direction 'any'
        expect(stepIndexTrendAllows(config, 'bullish')).toBe(true);
        expect(stepIndexTrendAllows(config, 'bearish')).toBe(true);
        expect(stepIndexTrendAllows(config, 'neutral')).toBe(false);
        expect(stepIndexTrendAllows(config, 'unknown')).toBe(false);
    });

    it('one-sided trading can require the exact direction', () => {
        const bullish = settings({ trendDirection: 'bullish' });
        expect(stepIndexTrendAllows(bullish, 'bullish')).toBe(true);
        expect(stepIndexTrendAllows(bullish, 'bearish')).toBe(false);
        const bearish = settings({ trendDirection: 'bearish' });
        expect(stepIndexTrendAllows(bearish, 'bearish')).toBe(true);
        expect(stepIndexTrendAllows(bearish, 'bullish')).toBe(false);
    });

    it('a disabled trend filter passes everything', () => {
        const disabled = settings({ trendEnabled: false });
        expect(stepIndexTrendAllows(disabled, 'neutral')).toBe(true);
        expect(stepIndexTrendAllows(disabled, 'unknown')).toBe(true);
    });

    it('candle count scales with the MA period and stays within caps', () => {
        expect(stepIndexTrendCandleCount(14)).toBe(30);
        expect(stepIndexTrendCandleCount(200)).toBe(210);
        expect(stepIndexTrendCandleCount(2)).toBe(30);
    });

    it('exposes the documented timeframe options (5m default)', () => {
        expect(STEP_INDEX_TREND_TIMEFRAME_OPTIONS.map(option => option.value)).toEqual([
            '1m',
            '5m',
            '15m',
            '30m',
            '1h',
            '4h',
        ]);
    });
});

// ── Ranking ─────────────────────────────────────────────────────────────

describe('rankStepIndexMarkets', () => {
    const row = (overrides: Partial<TStepIndexMarketRow>): TStepIndexMarketRow => ({
        symbol: 'stpRNG',
        displayName: 'Step Index',
        percent: null,
        side: null,
        phase: 'watching',
        trendState: 'unknown',
        trendPassed: false,
        qualification: 'none',
        sampleSize: 0,
        subscribed: true,
        lastArmedAt: null,
        ...overrides,
    });

    it('ranks by qualifying percentage, highest first', () => {
        const ranked = rankStepIndexMarkets([
            row({ symbol: 'A', percent: 61, qualification: 'none' }),
            row({ symbol: 'B', percent: 74, qualification: 'threshold' }),
            row({ symbol: 'C', percent: 70.5, qualification: 'threshold' }),
        ]);
        expect(ranked.map(entry => entry.symbol)).toEqual(['B', 'C', 'A']);
    });

    it('execution-ready markets rank above threshold-only markets', () => {
        const ranked = rankStepIndexMarkets([
            row({ symbol: 'A', percent: 80, qualification: 'threshold' }),
            row({ symbol: 'B', percent: 70.1, qualification: 'ready' }),
        ]);
        expect(ranked[0].symbol).toBe('B');
    });

    it('breaks percentage ties deterministically by symbol', () => {
        const ranked = rankStepIndexMarkets([
            row({ symbol: 'stpB', percent: 70 }),
            row({ symbol: 'stpA', percent: 70 }),
        ]);
        expect(ranked.map(entry => entry.symbol)).toEqual(['stpA', 'stpB']);
    });

    it('rows without data rank last', () => {
        const ranked = rankStepIndexMarkets([
            row({ symbol: 'NoData', percent: null }),
            row({ symbol: 'HasData', percent: 55 }),
        ]);
        expect(ranked[0].symbol).toBe('HasData');
    });
});

// ── Settings defaults + normalization ───────────────────────────────────

describe('settings defaults + normalization', () => {
    it('defaults match the documented example set exactly', () => {
        const defaults = createDefaultStepIndexHedgingSettings();
        expect(defaults).toEqual({
            enabled: false, // master toggle DISABLED by default
            autoExecute: true, // auto-execute without the Start button
            executionMode: 'hedging',
            side: 'rise',
            thresholdPercent: 70, // default threshold 70%
            trendEnabled: true,
            trendTimeframe: '5m', // default 5-minute trend filter
            trendDirection: 'any', // clear uptrend OR downtrend
            trendMaPeriod: 14,
            markets: {},
            rescanSeconds: 30,
        });
    });

    it('clamps threshold, MA period and rescan cadence', () => {
        const normalized = normalizeStepIndexHedgingSettings({
            thresholdPercent: 20,
            trendMaPeriod: 5000,
            rescanSeconds: 1,
        });
        expect(normalized.thresholdPercent).toBe(50);
        expect(normalized.trendMaPeriod).toBe(200);
        expect(normalized.rescanSeconds).toBe(10);
    });

    it('preserves a disabled auto-execute and one-sided configuration', () => {
        const normalized = normalizeStepIndexHedgingSettings({
            enabled: true,
            autoExecute: false,
            executionMode: 'one_sided',
            side: 'fall',
            trendEnabled: false,
            thresholdPercent: 82.5,
        });
        expect(normalized.enabled).toBe(true);
        expect(normalized.autoExecute).toBe(false);
        expect(normalized.executionMode).toBe('one_sided');
        expect(normalized.side).toBe('fall');
        expect(normalized.trendEnabled).toBe(false);
        expect(normalized.thresholdPercent).toBe(82.5);
    });

    it('rejects unknown enumerations and non-numeric junk', () => {
        const normalized = normalizeStepIndexHedgingSettings({
            executionMode: 'nonsense',
            side: 'sideways',
            trendTimeframe: '13m',
            trendDirection: 'diagonal',
            thresholdPercent: 'abc',
            markets: { stpRNG: false, '': true, junk: 'yes' },
        });
        expect(normalized.executionMode).toBe('hedging');
        expect(normalized.side).toBe('rise');
        expect(normalized.trendTimeframe).toBe('5m');
        expect(normalized.trendDirection).toBe('any');
        expect(normalized.thresholdPercent).toBe(70);
        expect(normalized.markets).toEqual({ stpRNG: false, junk: true });
    });

    it('returns the disabled defaults for null/undefined/malformed storage', () => {
        expect(normalizeStepIndexHedgingSettings(undefined)).toEqual(createDefaultStepIndexHedgingSettings());
        expect(normalizeStepIndexHedgingSettings(null)).toEqual(createDefaultStepIndexHedgingSettings());
        expect(normalizeStepIndexHedgingSettings('junk')).toEqual(createDefaultStepIndexHedgingSettings());
    });

    it('round-trips through loadAllConfigs (master disabled by default)', () => {
        const configs = loadAllConfigs();
        expect(configs.rise_fall.stepIndexHedging.enabled).toBe(false);
        expect(configs.rise_fall.stepIndexHedging.thresholdPercent).toBe(70);
        expect(configs.rise_fall.stepIndexHedging.executionMode).toBe('hedging');
        expect(configs.rise_fall.stepIndexHedging.autoExecute).toBe(true);
        // Unused contract types simply carry the disabled defaults.
        expect(configs.even_odd.stepIndexHedging.enabled).toBe(false);
    });

    it('describes the configured strategy in beginner-friendly language', () => {
        const description = describeStepIndexHedgingSettings(settings());
        expect(description).toContain('Hedging (Rise + Fall both legs)');
        expect(description).toContain('70%');
        expect(description).toContain('one decline');
        expect(description).toContain('5m MA(14)');
        expect(description).toContain('clear trend either way');
        expect(description).toContain('Auto-execute ON');

        const oneSided = describeStepIndexHedgingSettings(
            settings({ executionMode: 'one_sided', side: 'fall', trendEnabled: false, autoExecute: false })
        );
        expect(oneSided).toContain('One-sided (Fall only)');
        expect(oneSided).toContain('FALL');
        expect(oneSided).toContain('disabled');
        expect(oneSided).toContain('Auto-execute OFF');
    });
});
