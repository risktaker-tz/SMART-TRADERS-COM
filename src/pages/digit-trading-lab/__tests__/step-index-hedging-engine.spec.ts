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
 *   - the signal state machine walks the FULLY CONFIGURABLE confirmation
 *     sequence: threshold (never executes by itself) → any order of decline
 *     (one strict downward movement) and retest (back at/above the threshold)
 *     steps → the armed edge fires exactly once per completed sequence and a
 *     reset requires a fresh complete sequence. The default
 *     [threshold, decline] is the original one-decline strategy — every
 *     original behavior is preserved (backward compatibility)
 *   - qualification is order-agnostic and side-agnostic: hedging tracks the
 *     dominant side (either RISE or FALL reaching the threshold, whichever is
 *     higher, including side flips), one-sided mode tracks ONLY the user's
 *     chosen side
 *   - trend filter: hedging default accepts a clear trend in EITHER
 *     direction; one-sided trading can require the exact direction; the
 *     filter is disable-able; neutral/unknown trends never pass while enabled
 *   - automation cycle accounting: the win target pauses auto-execution once
 *     the accumulated settled P&L reaches it; the recovery limit accepts the
 *     loss and starts a fresh cycle after N consecutive negative cycles
 *   - ranking: highest qualifying percentage first, execution-ready markets
 *     above in-sequence markets, deterministic tiebreak
 *   - settings normalization: defaults (master OFF, auto-execute OFF —
 *     monitor-only, hedging mode, 70%, default one-decline sequence, 5m
 *     trend, MA 14), clamps, invalid stored values, sequence sanitization
 *   - persistence round-trip through loadAllConfigs
 */
jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { loadAllConfigs } from '../digit-trading-engine';
import {
    advanceStepIndexMarketSignal,
    applyStepIndexAutomationCycle,
    computeRiseFallPercentages,
    createDefaultStepIndexHedgingSettings,
    createDefaultStepIndexSequence,
    createStepIndexAutomationCycleState,
    createStepIndexMarketRuntime,
    describeStepIndexHedgingSettings,
    describeStepIndexSequence,
    evaluateStepIndexTrend,
    isStepIndexSequenceComplete,
    normalizeStepIndexHedgingSettings,
    normalizeStepIndexSequence,
    rankStepIndexMarkets,
    resetStepIndexMarketRuntime,
    resolveQualifyingObservation,
    STEP_INDEX_SEQUENCE_MAX_STEPS,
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

const histogramOf = (percent: number) => ({
    sampleSize: 10,
    risePercent: percent,
    fallPercent: 100 - percent,
    equalPercent: 0,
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

// ── Confirmation sequence normalization ─────────────────────────────────

describe('normalizeStepIndexSequence', () => {
    it('defaults to the original one-decline strategy', () => {
        expect(createDefaultStepIndexSequence()).toEqual(['threshold', 'decline']);
        expect(normalizeStepIndexSequence(undefined)).toEqual(['threshold', 'decline']);
        expect(normalizeStepIndexSequence(null)).toEqual(['threshold', 'decline']);
        expect(normalizeStepIndexSequence('junk')).toEqual(['threshold', 'decline']);
        expect(normalizeStepIndexSequence([])).toEqual(['threshold', 'decline']);
    });

    it('keeps declines and retests in any valid order', () => {
        expect(normalizeStepIndexSequence(['threshold', 'decline', 'retest'])).toEqual([
            'threshold',
            'decline',
            'retest',
        ]);
        expect(normalizeStepIndexSequence(['threshold', 'retest', 'decline', 'retest'])).toEqual([
            'threshold',
            'retest',
            'decline',
            'retest',
        ]);
        expect(normalizeStepIndexSequence(['threshold', 'decline', 'decline'])).toEqual([
            'threshold',
            'decline',
            'decline',
        ]);
    });

    it('forces the first step to threshold and drops invalid entries', () => {
        expect(normalizeStepIndexSequence(['decline', 'threshold', 'retest'])).toEqual(['threshold', 'retest']);
        expect(normalizeStepIndexSequence(['threshold', 'nonsense', 'decline'])).toEqual(['threshold', 'decline']);
    });

    it('caps the sequence length', () => {
        const long: string[] = ['threshold'];
        for (let index = 0; index < 20; index += 1) long.push(index % 2 ? 'retest' : 'decline');
        expect(normalizeStepIndexSequence(long)).toHaveLength(STEP_INDEX_SEQUENCE_MAX_STEPS);
    });
});

describe('describeStepIndexSequence', () => {
    it('renders a beginner-friendly chain', () => {
        expect(describeStepIndexSequence(['threshold', 'decline'], 70)).toBe('Threshold ≥ 70% → one decline');
        expect(describeStepIndexSequence(['threshold', 'decline', 'retest'], 70)).toBe(
            'Threshold ≥ 70% → one decline → one retest'
        );
        expect(describeStepIndexSequence(['threshold', 'decline', 'decline'], 82.5)).toBe(
            'Threshold ≥ 82.5% → one decline → one decline (#2)'
        );
    });
});

// ── Signal state machine ────────────────────────────────────────────────

describe('advanceStepIndexMarketSignal — default one-decline strategy (backward compatibility)', () => {
    it('reaching the threshold does NOT arm immediately', () => {
        const runtime = createStepIndexMarketRuntime();
        const first = advanceStepIndexMarketSignal(runtime, histogramOf(72), settings(), true);
        expect(first.thresholdReached).toBe(true);
        expect(first.armed).toBe(false);
        expect(first.runtime.stepIndex).toBe(1);
        expect(first.side).toBe('rise');
    });

    it('keeps waiting while the percentage keeps increasing', () => {
        let runtime = createStepIndexMarketRuntime();
        let last;
        [70, 71.4, 72.8, 75, 80].forEach(percent => {
            last = advanceStepIndexMarketSignal(runtime, histogramOf(percent), settings(), true);
            runtime = last.runtime;
            expect(last.armed).toBe(false);
        });
        expect(last!.runtime.peakPercent).toBe(80);
    });

    it('does not arm on a flat movement (no decline yet)', () => {
        const runtime = advanceStepIndexMarketSignal(
            createStepIndexMarketRuntime(),
            histogramOf(70),
            settings(),
            true
        ).runtime;
        const flat = advanceStepIndexMarketSignal(runtime, histogramOf(70), settings(), true);
        expect(flat.armed).toBe(false);
        expect(flat.runtime.stepIndex).toBe(1);
    });

    it('arms on exactly ONE strict decline after the threshold', () => {
        let runtime = createStepIndexMarketRuntime();
        let armedResult: ReturnType<typeof advanceStepIndexMarketSignal> | null = null;
        [70, 74.2, 73.5, 73].forEach(percent => {
            const result = advanceStepIndexMarketSignal(runtime, histogramOf(percent), settings(), true);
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
        const fire = (percent: number) => advanceStepIndexMarketSignal(runtime, histogramOf(percent), settings(), true);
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
        const fire = (percent: number) => advanceStepIndexMarketSignal(runtime, histogramOf(percent), settings(), true);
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
        const runtime = advanceStepIndexMarketSignal(
            createStepIndexMarketRuntime(),
            histogramOf(72),
            settings(),
            true
        ).runtime;
        const collapse = advanceStepIndexMarketSignal(runtime, histogramOf(58), settings(), true);
        expect(collapse.armed).toBe(true);
        expect(collapse.percent).toBe(58);
    });

    it('one-sided mode ignores the opposite side entirely', () => {
        const oneSided = settings({ executionMode: 'one_sided', side: 'rise' });
        // FALL at 60% — irrelevant for a Rise-only trader: no qualification.
        const fallDominant = advanceStepIndexMarketSignal(
            createStepIndexMarketRuntime(),
            histogramOf(40),
            oneSided,
            true
        );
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
                { ...histogramOf(100 - fallPercent), risePercent: 100 - fallPercent, fallPercent },
                oneSided,
                true
            );
        runtime = fire(70).runtime;
        expect(runtime.stepIndex).toBe(1);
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
            advanceStepIndexMarketSignal(runtime, histogramOf(percent), settings(), trendPassed);
        runtime = fire(71, true).runtime;
        const declinedNoTrend = fire(70.2, false);
        runtime = declinedNoTrend.runtime;
        expect(declinedNoTrend.armed).toBe(false);
        expect(isStepIndexSequenceComplete(runtime, settings())).toBe(true);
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

describe('advanceStepIndexMarketSignal — configurable sequences', () => {
    it('a threshold-only sequence arms on the threshold itself (explicit user choice)', () => {
        const immediate = settings({ sequenceSteps: ['threshold'] });
        const result = advanceStepIndexMarketSignal(createStepIndexMarketRuntime(), histogramOf(70.2), immediate, true);
        expect(result.armed).toBe(true);
        // Below the threshold it still never fires.
        expect(
            advanceStepIndexMarketSignal(createStepIndexMarketRuntime(), histogramOf(69.9), immediate, true).armed
        ).toBe(false);
    });

    it('two declines require TWO strict downward movements', () => {
        const doubleDecline = settings({ sequenceSteps: ['threshold', 'decline', 'decline'] });
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) =>
            advanceStepIndexMarketSignal(runtime, histogramOf(percent), doubleDecline, true);
        runtime = fire(75).runtime; // threshold
        expect(runtime.stepIndex).toBe(1);
        runtime = fire(74).runtime; // first decline
        expect(runtime.stepIndex).toBe(2);
        const stillWaiting = fire(74.4); // an increase — second decline pending
        runtime = stillWaiting.runtime;
        expect(stillWaiting.armed).toBe(false);
        expect(runtime.stepIndex).toBe(2);
        const second = fire(73.9); // second decline
        expect(second.armed).toBe(true);
        expect(second.percent).toBe(73.9);
    });

    it('decline → retest waits for the percentage to come back to the threshold', () => {
        const withRetest = settings({ sequenceSteps: ['threshold', 'decline', 'retest'] });
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) => advanceStepIndexMarketSignal(runtime, histogramOf(percent), withRetest, true);
        runtime = fire(78).runtime; // threshold
        runtime = fire(77).runtime; // decline
        expect(runtime.stepIndex).toBe(2);
        const below = fire(68); // dropped below the threshold — retest pending
        runtime = below.runtime;
        expect(below.armed).toBe(false);
        expect(runtime.stepIndex).toBe(2);
        const retested = fire(70.1); // back at/above the threshold
        expect(retested.armed).toBe(true);
        expect(retested.percent).toBe(70.1);
    });

    it('a retest completes immediately when the percentage never left the threshold', () => {
        const withRetest = settings({ sequenceSteps: ['threshold', 'decline', 'retest'] });
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) => advanceStepIndexMarketSignal(runtime, histogramOf(percent), withRetest, true);
        runtime = fire(80).runtime; // threshold
        runtime = fire(75).runtime; // decline — still above 70
        const retest = fire(75); // flat but still ≥ threshold → retest done
        expect(retest.runtime.stepIndex).toBe(3);
        expect(retest.armed).toBe(true);
    });

    it('mixed sequences execute only after every step completes in order', () => {
        const mixed = settings({ sequenceSteps: ['threshold', 'decline', 'retest', 'decline'] });
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) => advanceStepIndexMarketSignal(runtime, histogramOf(percent), mixed, true);
        runtime = fire(85).runtime; // 1: threshold
        expect(runtime.stepIndex).toBe(1);
        runtime = fire(84).runtime; // 2: decline
        expect(runtime.stepIndex).toBe(2);
        runtime = fire(70.5).runtime; // 3: retest (still ≥ threshold)
        expect(runtime.stepIndex).toBe(3);
        const waiting = fire(71); // waiting for the second decline
        runtime = waiting.runtime;
        expect(waiting.armed).toBe(false);
        const final = fire(70.2); // 4: decline
        expect(final.armed).toBe(true);
    });

    it('a rise after a completed decline does not undo sequence progress', () => {
        const doubleDecline = settings({ sequenceSteps: ['threshold', 'decline', 'decline'] });
        let runtime = createStepIndexMarketRuntime();
        const fire = (percent: number) =>
            advanceStepIndexMarketSignal(runtime, histogramOf(percent), doubleDecline, true);
        runtime = fire(90).runtime;
        runtime = fire(80).runtime; // first decline
        expect(runtime.stepIndex).toBe(2);
        runtime = fire(88).runtime; // rise — progress kept, new baseline
        expect(runtime.stepIndex).toBe(2);
        const second = fire(87);
        expect(second.armed).toBe(true);
    });

    it('a sequence that never crosses the threshold never progresses', () => {
        const mixed = settings({ sequenceSteps: ['threshold', 'decline', 'retest'] });
        let runtime = createStepIndexMarketRuntime();
        [69.9, 40, 60].forEach(percent => {
            runtime = advanceStepIndexMarketSignal(runtime, histogramOf(percent), mixed, true).runtime;
        });
        expect(runtime.stepIndex).toBe(0);
        expect(isStepIndexSequenceComplete(runtime, mixed)).toBe(false);
    });

    it('isStepIndexSequenceComplete mirrors the configured length', () => {
        const mixed = settings({ sequenceSteps: ['threshold', 'decline', 'retest'] });
        let runtime = createStepIndexMarketRuntime();
        expect(isStepIndexSequenceComplete(runtime, mixed)).toBe(false);
        runtime = advanceStepIndexMarketSignal(runtime, histogramOf(80), mixed, true).runtime;
        expect(isStepIndexSequenceComplete(runtime, mixed)).toBe(false);
        runtime = advanceStepIndexMarketSignal(runtime, histogramOf(75), mixed, true).runtime;
        expect(isStepIndexSequenceComplete(runtime, mixed)).toBe(false);
        runtime = advanceStepIndexMarketSignal(runtime, histogramOf(74), mixed, true).runtime;
        expect(isStepIndexSequenceComplete(runtime, mixed)).toBe(true);
    });
});

// ── Automation cycle accounting (win target + recovery limit) ───────────

describe('applyStepIndexAutomationCycle', () => {
    it('accumulates the realized P&L and resets the negative streak on a profit', () => {
        let state = createStepIndexAutomationCycleState();
        state = applyStepIndexAutomationCycle(state, -2, settings()).state;
        state = applyStepIndexAutomationCycle(state, -3, settings()).state;
        expect(state.consecutiveNegativeCycles).toBe(2);
        const recovered = applyStepIndexAutomationCycle(state, 5.5, settings());
        state = recovered.state;
        expect(state.realizedPnl).toBeCloseTo(0.5, 10);
        expect(state.consecutiveNegativeCycles).toBe(0);
        expect(recovered.acceptedLossAndReset).toBe(false);
    });

    it('treats break-even cycles as streak breakers, not failures', () => {
        let state = createStepIndexAutomationCycleState();
        state = applyStepIndexAutomationCycle(state, -2, settings()).state;
        state = applyStepIndexAutomationCycle(state, 0, settings()).state;
        expect(state.consecutiveNegativeCycles).toBe(0);
    });

    it('the recovery limit accepts the loss and starts a fresh cycle', () => {
        const limited = settings({ recoveryLimit: 3 });
        let state = createStepIndexAutomationCycleState();
        let result = applyStepIndexAutomationCycle(state, -2, limited);
        state = result.state;
        expect(result.acceptedLossAndReset).toBe(false);
        result = applyStepIndexAutomationCycle(state, -2, limited);
        state = result.state;
        expect(result.acceptedLossAndReset).toBe(false);
        // Third consecutive negative cycle — the limit is reached without
        // success: accept the loss, reset, fresh cycle.
        result = applyStepIndexAutomationCycle(state, -2, limited);
        state = result.state;
        expect(result.acceptedLossAndReset).toBe(true);
        expect(state.consecutiveNegativeCycles).toBe(0);
        expect(state.recoveryLimitHits).toBe(1);
        expect(state.realizedPnl).toBeCloseTo(-6, 10);
        // The streak restarts from zero afterwards.
        result = applyStepIndexAutomationCycle(state, -1, limited);
        expect(result.acceptedLossAndReset).toBe(false);
        expect(result.state.consecutiveNegativeCycles).toBe(1);
    });

    it('a recovery limit of 0 never resets (unlimited progression)', () => {
        let state = createStepIndexAutomationCycleState();
        for (let index = 0; index < 50; index += 1) {
            const result = applyStepIndexAutomationCycle(state, -1, settings());
            state = result.state;
            expect(result.acceptedLossAndReset).toBe(false);
        }
        expect(state.consecutiveNegativeCycles).toBe(50);
    });

    it('the win target latches exactly once on the crossing cycle', () => {
        const targeted = settings({ winTarget: 10 });
        let state = createStepIndexAutomationCycleState();
        let result = applyStepIndexAutomationCycle(state, 6, targeted);
        state = result.state;
        expect(result.winTargetJustReached).toBe(false);
        result = applyStepIndexAutomationCycle(state, 5, targeted);
        state = result.state;
        expect(result.winTargetJustReached).toBe(true);
        expect(state.winTargetReached).toBe(true);
        // Latched — further profitable cycles do not re-fire.
        result = applyStepIndexAutomationCycle(state, 2, targeted);
        expect(result.winTargetJustReached).toBe(false);
        expect(result.state.winTargetReached).toBe(true);
    });

    it('a win target of 0 is disabled', () => {
        const result = applyStepIndexAutomationCycle(createStepIndexAutomationCycleState(), 100, settings());
        expect(result.winTargetJustReached).toBe(false);
        expect(result.state.winTargetReached).toBe(false);
    });

    it('the win target can be crossed by the same cycle that ends a recovery streak', () => {
        const combined = settings({ winTarget: 4, recoveryLimit: 2 });
        let state = createStepIndexAutomationCycleState();
        state = applyStepIndexAutomationCycle(state, -10, combined).state;
        const result = applyStepIndexAutomationCycle(state, 16, combined);
        expect(result.acceptedLossAndReset).toBe(false);
        expect(result.winTargetJustReached).toBe(true);
        expect(result.state.realizedPnl).toBeCloseTo(6, 10);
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
        sequenceStep: 0,
        sequenceLength: 2,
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

    it('execution-ready markets rank above in-sequence markets', () => {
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
            autoExecute: false, // monitor-only default — execution needs an explicit opt-in
            executionMode: 'hedging',
            side: 'rise',
            thresholdPercent: 70, // default threshold 70%
            sequenceSteps: ['threshold', 'decline'], // the original one-decline strategy
            winTarget: 0, // disabled
            recoveryLimit: 0, // unlimited
            trendEnabled: true,
            trendTimeframe: '5m', // default 5-minute trend filter
            trendDirection: 'any', // clear uptrend OR downtrend
            trendMaPeriod: 14,
            markets: {},
        });
    });

    it('clamps threshold, MA period, win target and recovery limit', () => {
        const normalized = normalizeStepIndexHedgingSettings({
            thresholdPercent: 20,
            trendMaPeriod: 5000,
            winTarget: 999999,
            recoveryLimit: 5000,
        });
        expect(normalized.thresholdPercent).toBe(50);
        expect(normalized.trendMaPeriod).toBe(200);
        expect(normalized.winTarget).toBe(100000);
        expect(normalized.recoveryLimit).toBe(100);
        expect(normalizeStepIndexHedgingSettings({ winTarget: -5 }).winTarget).toBe(0);
        expect(normalizeStepIndexHedgingSettings({ recoveryLimit: -5 }).recoveryLimit).toBe(0);
    });

    it('preserves a disabled auto-execute and one-sided configuration', () => {
        const normalized = normalizeStepIndexHedgingSettings({
            enabled: true,
            autoExecute: false,
            executionMode: 'one_sided',
            side: 'fall',
            trendEnabled: false,
            thresholdPercent: 82.5,
            sequenceSteps: ['threshold', 'decline', 'retest'],
            winTarget: 12.5,
            recoveryLimit: 4,
        });
        expect(normalized.enabled).toBe(true);
        expect(normalized.autoExecute).toBe(false);
        expect(normalized.executionMode).toBe('one_sided');
        expect(normalized.side).toBe('fall');
        expect(normalized.trendEnabled).toBe(false);
        expect(normalized.thresholdPercent).toBe(82.5);
        expect(normalized.sequenceSteps).toEqual(['threshold', 'decline', 'retest']);
        expect(normalized.winTarget).toBe(12.5);
        expect(normalized.recoveryLimit).toBe(4);
    });

    it('auto-executes only when explicitly stored as true (monitor-only default)', () => {
        expect(normalizeStepIndexHedgingSettings({}).autoExecute).toBe(false);
        expect(normalizeStepIndexHedgingSettings({ autoExecute: true }).autoExecute).toBe(true);
        expect(normalizeStepIndexHedgingSettings({ autoExecute: 'yes' }).autoExecute).toBe(false);
    });

    it('rejects unknown enumerations and non-numeric junk', () => {
        const normalized = normalizeStepIndexHedgingSettings({
            executionMode: 'nonsense',
            side: 'sideways',
            trendTimeframe: '13m',
            trendDirection: 'diagonal',
            thresholdPercent: 'abc',
            sequenceSteps: 'junk',
            winTarget: 'abc',
            markets: { stpRNG: false, '': true, junk: 'yes' },
        });
        expect(normalized.executionMode).toBe('hedging');
        expect(normalized.side).toBe('rise');
        expect(normalized.trendTimeframe).toBe('5m');
        expect(normalized.trendDirection).toBe('any');
        expect(normalized.thresholdPercent).toBe(70);
        expect(normalized.sequenceSteps).toEqual(['threshold', 'decline']);
        expect(normalized.winTarget).toBe(0);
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
        expect(configs.rise_fall.stepIndexHedging.autoExecute).toBe(false);
        expect(configs.rise_fall.stepIndexHedging.sequenceSteps).toEqual(['threshold', 'decline']);
        // Unused contract types simply carry the disabled defaults.
        expect(configs.even_odd.stepIndexHedging.enabled).toBe(false);
    });

    it('describes the configured strategy in beginner-friendly language', () => {
        const description = describeStepIndexHedgingSettings(settings());
        expect(description).toContain('Hedging (Rise + Fall both legs)');
        expect(description).toContain('Threshold ≥ 70%');
        expect(description).toContain('one decline');
        expect(description).toContain('5m MA(14)');
        expect(description).toContain('clear trend either way');
        expect(description).toContain('recovery unlimited');
        expect(description).toContain('Auto-execute OFF');

        const oneSided = describeStepIndexHedgingSettings(
            settings({
                executionMode: 'one_sided',
                side: 'fall',
                trendEnabled: false,
                autoExecute: true,
                winTarget: 25,
                recoveryLimit: 3,
                sequenceSteps: ['threshold', 'decline', 'retest'],
            })
        );
        expect(oneSided).toContain('One-sided (Fall only)');
        expect(oneSided).toContain('one retest');
        expect(oneSided).toContain('disabled');
        expect(oneSided).toContain('win target 25');
        expect(oneSided).toContain('recovery limit 3');
        expect(oneSided).toContain('Auto-execute ON');
    });
});
