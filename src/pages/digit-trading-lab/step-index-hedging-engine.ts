// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — STEP INDEX HEDGING AUTOMATION ENGINE (pure evaluation core)
//
// A self-contained automation layer for the Step Index Hedging Automation
// card (Rise/Fall contract view). It evaluates the Rise/Fall CONFIRMATION
// histogram — the exact same percentages the Rise/Fall Histogram card's
// CONFIRMATION section renders, computed from the same classification
// formula and the same user-configured window (or the same confidential
// admin default when left on DEFAULT) — and drives a deterministic,
// order-agnostic signal state machine per monitored step index market.
//
// The CONFIRMATION SEQUENCE is fully user-configurable, exactly like the
// Trading Lab Strategy Builder's condition steps:
//
//   1. THRESHOLD REACHED (always the first step) — a market qualifies when
//      the qualifying percentage (hedging: the higher of RISE/FALL;
//      one-sided: the user's chosen side) reaches the configured threshold
//      (default 73%). Reaching it NEVER executes by itself.
//   2. Any number of DECLINE and RETEST steps, each with its own repeat
//      count, in any valid order:
//        • DECLINE — one strict downward movement of that same qualifying
//          percentage (while it keeps increasing or stays flat the machine
//          keeps waiting; the first decline completes the step);
//        • RETEST — the qualifying percentage returns to (or above) the
//          threshold.
//      e.g. threshold → 1 decline → 1 retest → 1 decline, or
//           threshold → 2 declines → 1 retest, or
//           threshold → 1 decline → 3 retests → 1 decline.
//      The default sequence is [THRESHOLD, DECLINE] — the original
//      one-decline strategy, fully backward compatible. Trades only ever
//      execute after the COMPLETE configured sequence is satisfied.
//   3. TREND FILTER — a market may only execute when it is in a clear
//      uptrend (bullish moving average) or downtrend (bearish moving
//      average) on the configured candle timeframe (default 5 minutes).
//      Hedging accepts either direction by default; the direction is
//      fully configurable, and the whole filter can be disabled.
//
// TOGGLES (independent, both required for trading):
//   • ENABLE AUTOMATION — monitor-only. It starts/stops the per-market
//     monitoring and never trades by itself.
//   • AUTO EXECUTE — an armed signal executes through the existing
//     pipeline ONLY when this is also on. Trades require BOTH toggles
//     plus the fully satisfied sequence.
//
// MONEY MANAGEMENT — nothing is invented here. Executions reuse the
// application-wide money-management settings and the existing execution
// pipeline (per-leg stakes for the hedge, the user's stake/MM settings,
// session Take Profit / Stop Loss / trade limits). The only automation
// policy on top is the EXECUTION CYCLE, fully user-configurable with
// application-wide money management at every step:
//   • a qualifying signal runs up to N immediate trades (default 1) —
//     each executed through the existing pipeline on the SAME market,
//     one after another as each settles;
//   • a WIN ends the cycle immediately and monitoring resumes for the
//     next valid signal;
//   • after a losing execution, up to R immediate recovery attempts
//     (default 1) run on the SAME market with the existing configured
//     money-management rules (the losing leg(s) already advanced through
//     them — the recovery stake IS the existing MM progression);
//   • after the configured recoveries settle — win or lose — the cycle
//     is over and a FRESH qualifying signal is required before any
//     further trade. The market is never switched during recovery and
//     the configured limits are never exceeded.
//
// Execution itself never happens here: an armed signal is handed to the
// lab runtime bridge, which executes it through the EXISTING Trading Lab
// pipeline (startTrading → fireTrade → the existing Rise + Fall hedging
// batch or the existing one-sided purchase, money management untouched).
// This module is pure — no React, no subscriptions, no purchases.
// ═══════════════════════════════════════════════════════════════════════

import { analyzeEMA, type CandleData, type TrendScannerTimeframe } from './trend-scanner-utils';

// ─── Settings ───────────────────────────────────────────────────────────

export type TStepIndexExecutionMode = 'hedging' | 'one_sided';
export type TStepIndexSide = 'rise' | 'fall';
/** Required moving-average direction for the trend filter. 'any' accepts
 * a clear trend in EITHER direction (the hedging default). */
export type TStepIndexTrendRequirement = 'any' | 'bullish' | 'bearish';
/** One configurable confirmation-sequence step. 'threshold' is always the
 * first step; 'decline' and 'retest' can follow in any valid order. */
export type TStepIndexSequenceStep = 'threshold' | 'decline' | 'retest';

export type TStepIndexHedgingSettings = {
    /** Master switch — MONITOR-ONLY. Starts/stops the per-market
     * monitoring. Never trades by itself. Default OFF. */
    enabled: boolean;
    /** AUTO EXECUTE — an armed signal executes through the existing
     * pipeline only when this is ALSO on (trades require both toggles
     * plus the fully satisfied sequence). Default OFF. */
    autoExecute: boolean;
    /** 'hedging' → the existing Rise + Fall hedge (both legs, per-leg MM);
     *  'one_sided' → a single CALL/PUT on the user's chosen side. */
    executionMode: TStepIndexExecutionMode;
    /** One-sided execution direction. */
    side: TStepIndexSide;
    /** Qualification threshold in percent (50–100). Default 73. */
    thresholdPercent: number;
    /** Immediate trades executed per fully-qualified signal (1–10).
     * Default 1. Every trade runs through the existing pipeline on the
     * SAME market with the application-wide money management; a win
     * ends the cycle before the remaining trades run. */
    tradesPerSignal: number;
    /** Immediate recovery attempts after a losing execution (0–10).
     * Default 1. Each recovery runs on the SAME market with the
     * existing application-wide money-management rules; after the
     * configured attempts settle — win or lose — the cycle is over and
     * a fresh qualifying signal is required. */
    recoveryAttempts: number;
    /** The confirmation sequence. Default ['threshold', 'decline'] — the
     * original one-decline strategy. Consecutive equal entries are the
     * step's repeat count (e.g. ['threshold', 'decline', 'decline'] =
     * two consecutive declines). */
    sequenceSteps: TStepIndexSequenceStep[];
    /** Trend filter master switch. Default ON. */
    trendEnabled: boolean;
    /** Candle timeframe for the moving-average trend. Default '5m'. */
    trendTimeframe: TrendScannerTimeframe;
    /** Required MA direction — 'any' (clear trend either way), 'bullish'
     *  or 'bearish'. Default 'any'. */
    trendDirection: TStepIndexTrendRequirement;
    /** Moving-average period. Default 14 (the lab scanner's default). */
    trendMaPeriod: number;
    /** Selected step index markets (symbol → monitored?). */
    markets: Record<string, boolean>;
};

export const STEP_INDEX_HEDGING_THRESHOLD_MIN = 50;
export const STEP_INDEX_HEDGING_THRESHOLD_MAX = 100;
export const STEP_INDEX_HEDGING_MA_PERIOD_MIN = 2;
export const STEP_INDEX_HEDGING_MA_PERIOD_MAX = 200;
export const STEP_INDEX_SEQUENCE_MAX_STEPS = 8;
export const STEP_INDEX_TRADES_PER_SIGNAL_MAX = 10;
export const STEP_INDEX_RECOVERY_ATTEMPTS_MAX = 10;

export const STEP_INDEX_TREND_TIMEFRAME_OPTIONS: { value: TrendScannerTimeframe; label: string }[] = [
    { value: '1m', label: '1 minute' },
    { value: '5m', label: '5 minutes' },
    { value: '15m', label: '15 minutes' },
    { value: '30m', label: '30 minutes' },
    { value: '1h', label: '1 hour' },
    { value: '4h', label: '4 hours' },
];

export const createDefaultStepIndexSequence = (): TStepIndexSequenceStep[] => ['threshold', 'decline'];

export const createDefaultStepIndexHedgingSettings = (): TStepIndexHedgingSettings => ({
    enabled: false,
    autoExecute: false,
    executionMode: 'hedging',
    side: 'rise',
    thresholdPercent: 73,
    tradesPerSignal: 1,
    recoveryAttempts: 1,
    sequenceSteps: createDefaultStepIndexSequence(),
    trendEnabled: true,
    trendTimeframe: '5m',
    trendDirection: 'any',
    trendMaPeriod: 14,
    markets: {},
});

// ─── Confirmation-sequence helpers ──────────────────────────────────────

/** Sanitize a stored sequence: the first step is always 'threshold'
 * (stored entries before the first threshold are dropped); later steps
 * accept only 'decline'/'retest'; capped at the maximum length. Invalid,
 * empty or threshold-less storage falls back to the default one-decline
 * strategy (full backward compatibility). */
export const normalizeStepIndexSequence = (stored: unknown): TStepIndexSequenceStep[] => {
    if (!Array.isArray(stored)) return createDefaultStepIndexSequence();
    const thresholdIndex = stored.indexOf('threshold');
    if (thresholdIndex === -1) return createDefaultStepIndexSequence();
    const steps: TStepIndexSequenceStep[] = ['threshold'];
    stored.slice(thresholdIndex + 1, thresholdIndex + STEP_INDEX_SEQUENCE_MAX_STEPS).forEach(entry => {
        if (steps.length >= STEP_INDEX_SEQUENCE_MAX_STEPS) return;
        if (entry === 'decline' || entry === 'retest') steps.push(entry);
    });
    return steps;
};

const STEP_LABELS: Record<TStepIndexSequenceStep, string> = {
    threshold: 'Threshold',
    decline: 'Decline',
    retest: 'Retest',
};

/** A run of consecutive identical steps — the step's explicit repeat
 * count (e.g. [threshold, decline, decline] → threshold ×1, decline ×2). */
export type TStepIndexSequenceGroup = {
    type: TStepIndexSequenceStep;
    count: number;
    /** Index of the group's first step in the flat array. */
    startIndex: number;
};

/** Group the flat sequence into consecutive same-type runs so the UI and
 * descriptions can present each step's repeat count explicitly. */
export const groupStepIndexSequenceSteps = (steps: TStepIndexSequenceStep[]): TStepIndexSequenceGroup[] => {
    const groups: TStepIndexSequenceGroup[] = [];
    steps.forEach((type, index) => {
        const last = groups[groups.length - 1];
        if (last && last.type === type && last.startIndex + last.count === index) last.count += 1;
        else groups.push({ type, count: 1, startIndex: index });
    });
    return groups;
};

/** Stable signature of the settings that DEFINE a qualifying signal.
 * Any change to these (threshold, sequence order/counts, execution mode
 * or side) invalidates every in-progress machine state — the card resets
 * all per-market machines so qualification, ranking and execution
 * eligibility update dynamically under the new definition. */
export const stepIndexSignalSettingsKey = (
    settings: Pick<TStepIndexHedgingSettings, 'thresholdPercent' | 'sequenceSteps' | 'executionMode' | 'side'>
): string =>
    `${settings.thresholdPercent}|${settings.sequenceSteps.join(',')}|${settings.executionMode}|${settings.side}`;

/** Beginner-friendly one-line description of the sequence, e.g.
 * "Threshold ≥ 73% → 1 decline → 1 retest → 1 decline" — consecutive
 * repeats are spelled out ("2 declines", "3 retests"). */
export const describeStepIndexSequence = (steps: TStepIndexSequenceStep[], thresholdPercent: number): string =>
    groupStepIndexSequenceSteps(steps)
        .map((group, groupIndex) => {
            if (groupIndex === 0 && group.type === 'threshold')
                return `${STEP_LABELS.threshold} ≥ ${thresholdPercent}%`;
            const noun = STEP_LABELS[group.type].toLowerCase();
            return group.count === 1 ? `1 ${noun}` : `${group.count} ${noun}s`;
        })
        .join(' → ');

// ─── Sanitization (used by the config persistence layer) ────────────────
const clampNumber = (value: unknown, fallback: number, min: number, max: number): number => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(max, Math.max(min, numeric));
};

// Execution counts treat null/undefined/'' as UNSET (documented default);
// note Number(null) === 0, which would otherwise silently disable the
// recovery instead of keeping the configured default.
const sanitizeCount = (value: unknown, fallback: number, min: number, max: number): number => {
    if (value === null || value === undefined || value === '') return fallback;
    return Math.round(clampNumber(value, fallback, min, max));
};

export const normalizeStepIndexHedgingSettings = (stored: unknown): TStepIndexHedgingSettings => {
    const defaults = createDefaultStepIndexHedgingSettings();
    if (!stored || typeof stored !== 'object') return defaults;
    const source = stored as Record<string, unknown>;
    const markets: Record<string, boolean> = {};
    if (source.markets && typeof source.markets === 'object') {
        Object.entries(source.markets as Record<string, unknown>).forEach(([symbol, value]) => {
            if (typeof symbol === 'string' && symbol.trim() !== '') markets[symbol.slice(0, 64)] = value !== false;
        });
    }
    const threshold = clampNumber(
        source.thresholdPercent,
        defaults.thresholdPercent,
        STEP_INDEX_HEDGING_THRESHOLD_MIN,
        STEP_INDEX_HEDGING_THRESHOLD_MAX
    );
    return {
        enabled: source.enabled === true,
        // Monitor-only default: execution requires an explicit opt-in.
        autoExecute: source.autoExecute === true,
        executionMode: source.executionMode === 'one_sided' ? 'one_sided' : 'hedging',
        side: source.side === 'fall' ? 'fall' : 'rise',
        thresholdPercent: Math.round(threshold * 10) / 10,
        // At least ONE trade per signal; 0 recovery attempts disables the
        // recovery (a losing cycle then simply waits for a fresh signal).
        tradesPerSignal: sanitizeCount(source.tradesPerSignal, 1, 1, STEP_INDEX_TRADES_PER_SIGNAL_MAX),
        recoveryAttempts: sanitizeCount(source.recoveryAttempts, 1, 0, STEP_INDEX_RECOVERY_ATTEMPTS_MAX),
        sequenceSteps: normalizeStepIndexSequence(source.sequenceSteps),
        trendEnabled: source.trendEnabled !== false,
        trendTimeframe: STEP_INDEX_TREND_TIMEFRAME_OPTIONS.some(option => option.value === source.trendTimeframe)
            ? (source.trendTimeframe as TrendScannerTimeframe)
            : defaults.trendTimeframe,
        trendDirection:
            source.trendDirection === 'bullish' || source.trendDirection === 'bearish' ? source.trendDirection : 'any',
        trendMaPeriod: Math.round(
            clampNumber(
                source.trendMaPeriod,
                defaults.trendMaPeriod,
                STEP_INDEX_HEDGING_MA_PERIOD_MIN,
                STEP_INDEX_HEDGING_MA_PERIOD_MAX
            )
        ),
        markets,
    };
};

/** Beginner-friendly self-description used by the card status line. */
export const describeStepIndexHedgingSettings = (settings: TStepIndexHedgingSettings): string => {
    const mode =
        settings.executionMode === 'hedging'
            ? 'Hedging (Rise + Fall both legs)'
            : `One-sided (${settings.side === 'fall' ? 'Fall' : 'Rise'} only)`;
    const trend = settings.trendEnabled
        ? `${settings.trendTimeframe} MA(${settings.trendMaPeriod}) — ${
              settings.trendDirection === 'bullish'
                  ? 'bullish only'
                  : settings.trendDirection === 'bearish'
                    ? 'bearish only'
                    : 'clear trend either way'
          }`
        : 'disabled';
    const risk = `${settings.tradesPerSignal} ${settings.tradesPerSignal === 1 ? 'trade' : 'trades'} per signal · losses: up to ${settings.recoveryAttempts} immediate ${settings.recoveryAttempts === 1 ? 'recovery attempt' : 'recovery attempts'} on the same market, then a fresh signal — stakes from your existing money management`;
    const execution = settings.autoExecute ? 'Auto-execute ON' : 'Auto-execute OFF (monitor only)';
    return `${mode} · Trigger: ${describeStepIndexSequence(settings.sequenceSteps, settings.thresholdPercent)} · Trend: ${trend} · ${risk} · ${execution}`;
};

// ─── Confirmation histogram (same formula as the Rise/Fall card) ────────
//
// `window` movements require window + 1 consecutive quotes — byte-identical
// classification to RiseFallHistogramCard's CONFIRMATION section: every
// movement is RISE, FALL or EQUAL; the three percentages always sum to
// exactly 100 and sampleSize always equals the number of analysed movements.

export type TStepIndexHistogram = {
    sampleSize: number;
    risePercent: number;
    fallPercent: number;
    equalPercent: number;
};

export const computeRiseFallPercentages = (quotes: number[], window: number): TStepIndexHistogram | null => {
    if (!Number.isFinite(window) || window < 1) return null;
    const needed = Math.floor(window) + 1;
    // Data integrity: the percentages are only ever computed over the FULL
    // configured window (window movements = window + 1 quotes) — the same
    // quantity the Rise/Fall Histogram card analyses. While the monitor's
    // buffer is still filling (large CUSTOM windows), no value is produced
    // rather than substituting a shorter, different window.
    if (quotes.length < needed) return null;
    const relevant = quotes.slice(-needed);
    let riseCount = 0;
    let fallCount = 0;
    let equalCount = 0;
    for (let index = 1; index < relevant.length; index += 1) {
        if (relevant[index] > relevant[index - 1]) riseCount += 1;
        else if (relevant[index] < relevant[index - 1]) fallCount += 1;
        else equalCount += 1;
    }
    const total = riseCount + fallCount + equalCount;
    if (!total) return null;
    return {
        sampleSize: total,
        risePercent: (riseCount / total) * 100,
        fallPercent: (fallCount / total) * 100,
        equalPercent: (equalCount / total) * 100,
    };
};

// ─── Qualifying percentage ──────────────────────────────────────────────
//
// Hedging mode tracks the histogram's dominant side (the higher of the two
// percentages — "either rise or fall reaches the threshold"); one-sided
// mode tracks ONLY the user's chosen side ("the user can choose only which
// side should be above or equal to the threshold before execution").

export const resolveQualifyingObservation = (
    histogram: TStepIndexHistogram,
    settings: Pick<TStepIndexHedgingSettings, 'executionMode' | 'side'>
): { side: TStepIndexSide; percent: number } =>
    settings.executionMode === 'one_sided'
        ? { side: settings.side, percent: settings.side === 'fall' ? histogram.fallPercent : histogram.risePercent }
        : histogram.risePercent >= histogram.fallPercent
          ? { side: 'rise', percent: histogram.risePercent }
          : { side: 'fall', percent: histogram.fallPercent };

// ─── Per-market signal state machine ────────────────────────────────────
//
// The machine walks the user's configured confirmation sequence step by
// step against the stream of qualifying percentages:
//
//   step 0 ('threshold')  — percent ≥ threshold arms the sequence
//   step N ('decline')    — one strict downward movement of the
//                           qualifying percentage completes the step
//                           (increases and flat movements keep waiting)
//   step N ('retest')     — the percentage returns to ≥ threshold
//
// When EVERY step is complete AND the trend filter passes, the ARMED
// rising edge fires exactly once; the caller resets the machine so the
// next execution always needs a fresh complete sequence. Side re-keying
// (hedging: the dominant side may flip mid-sequence) never restarts the
// walk — the tracked percentage simply follows the qualifying side.

export type TStepIndexMarketRuntime = {
    /** Index of the step currently being awaited (0 = threshold). */
    stepIndex: number;
    /** Side currently tracked (one-sided: always the chosen side). */
    side: TStepIndexSide | null;
    /** Previous qualifying percentage (decline detection + baselines). */
    previousPercent: number | null;
    /** Highest qualifying percentage observed since the threshold. */
    peakPercent: number | null;
    /** Latched after the armed edge — prevents a second edge in the same
     * sequence when the caller does not reset immediately. */
    signaled: boolean;
    /** Diagnostics of the completed (latched) signal. */
    armedSide: TStepIndexSide | null;
    armedPercent: number | null;
};

export const createStepIndexMarketRuntime = (): TStepIndexMarketRuntime => ({
    stepIndex: 0,
    side: null,
    previousPercent: null,
    peakPercent: null,
    signaled: false,
    armedSide: null,
    armedPercent: null,
});

export type TStepIndexSignalEvaluation = {
    runtime: TStepIndexMarketRuntime;
    /** Currently tracked side + percentage (null while no data). */
    side: TStepIndexSide | null;
    percent: number | null;
    /** True once the threshold step is satisfied (the sequence started). */
    thresholdReached: boolean;
    /** True ONLY on the armed rising edge (execute now). */
    armed: boolean;
};

export type TStepIndexSignalSettings = Pick<
    TStepIndexHedgingSettings,
    'executionMode' | 'side' | 'thresholdPercent' | 'sequenceSteps'
>;

/** Is the machine's sequence fully complete (all steps satisfied)? */
export const isStepIndexSequenceComplete = (
    runtime: TStepIndexMarketRuntime,
    settings: Pick<TStepIndexSignalSettings, 'sequenceSteps'>
): boolean => runtime.stepIndex >= settings.sequenceSteps.length;

export const advanceStepIndexMarketSignal = (
    previous: TStepIndexMarketRuntime,
    histogram: TStepIndexHistogram | null,
    settings: TStepIndexSignalSettings,
    trendPassed: boolean
): TStepIndexSignalEvaluation => {
    if (!histogram) {
        return {
            runtime: previous,
            side: previous.side,
            percent: previous.previousPercent,
            thresholdReached: previous.stepIndex >= 1,
            armed: false,
        };
    }
    const { side, percent } = resolveQualifyingObservation(histogram, settings);
    const runtime: TStepIndexMarketRuntime = { ...previous, side };
    const steps = settings.sequenceSteps;

    if (runtime.stepIndex === 0) {
        // Step 1 — the threshold. A reach never executes by itself; it
        // only STARTS the configured sequence.
        if (percent >= settings.thresholdPercent) {
            runtime.stepIndex = Math.min(1, steps.length);
            runtime.previousPercent = percent;
            runtime.peakPercent = percent;
        }
        if (runtime.stepIndex === 0) {
            return { runtime, side, percent, thresholdReached: false, armed: false };
        }
    } else if (runtime.stepIndex < steps.length) {
        // Exactly ONE step may complete per observation — the next step's
        // condition is evaluated from the NEXT observation on.
        const currentStep = steps[runtime.stepIndex];
        const stepCompleted =
            currentStep === 'decline'
                ? // One strict downward movement of the qualifying percentage.
                  // While it increases or stays flat, keep waiting.
                  runtime.previousPercent !== null && percent < runtime.previousPercent
                : // Retest — the percentage returns to (or above) the threshold.
                  percent >= settings.thresholdPercent;
        if (stepCompleted) runtime.stepIndex = runtime.stepIndex + 1;
        // The baseline for the next step is always the latest observation.
        runtime.previousPercent = percent;
    }
    runtime.peakPercent = runtime.peakPercent !== null ? Math.max(runtime.peakPercent, percent) : percent;

    const complete = runtime.stepIndex >= steps.length;
    const armed = complete && trendPassed && !runtime.signaled;
    if (armed) {
        runtime.signaled = true;
        runtime.armedSide = side;
        runtime.armedPercent = percent;
    }
    return { runtime, side, percent, thresholdReached: true, armed };
};

/** Reset one market's machine after its signal was consumed — the next
 * execution requires a fresh complete confirmation sequence. */
export const resetStepIndexMarketRuntime = (): TStepIndexMarketRuntime => createStepIndexMarketRuntime();

// ─── Execution-cycle gate (configurable counts, existing MM only) ────────
//
// Pure decision over ONE settled automation execution (hedging: the
// combined two-leg P&L from the existing decision matrix; one-sided: the
// single trade's P&L). No money management lives here — stakes always
// come from the application-wide settings through the existing pipeline:
//
//   settledPnl ≥ 0        → the cycle is OVER (win or break-even); the
//                           remaining trades/recoveries never run and
//                           monitoring resumes for the next valid signal.
//   settledPnl < 0 and    → the NEXT immediate trade of the signal's
//   immediateRemaining > 0   configured count runs (same market, no
//                           re-qualification — it is the same signal).
//   settledPnl < 0,       → the next immediate RECOVERY attempt runs on
//   immediateRemaining=0,    the SAME market (existing MM rules decide
//   recoveryRemaining > 0    the stake).
//   otherwise             → the configured limits are exhausted: the
//                           cycle is OVER regardless of the outcome — a
//                           fresh qualifying signal is required. The
//                           limits are never exceeded.

export type TStepIndexCycleDecision = {
    /** True when the next IMMEDIATE trade of the signal's configured
     * trade count should run (same market, no re-qualification). */
    continueImmediate: boolean;
    /** True when one immediate RECOVERY attempt should run on the same
     * market (existing application-wide MM rules decide the stake). */
    attemptRecovery: boolean;
    /** True when the cycle is finished (win, break-even, or the
     * configured limits exhausted) — a fresh qualifying signal is
     * required before any further trade. */
    cycleOver: boolean;
};

export const resolveStepIndexCycleDecision = (
    settledPnl: number,
    immediateRemaining: number,
    recoveryRemaining: number
): TStepIndexCycleDecision => {
    if (settledPnl >= 0) return { continueImmediate: false, attemptRecovery: false, cycleOver: true };
    if (immediateRemaining > 0) return { continueImmediate: true, attemptRecovery: false, cycleOver: false };
    if (recoveryRemaining > 0) return { continueImmediate: false, attemptRecovery: true, cycleOver: false };
    return { continueImmediate: false, attemptRecovery: false, cycleOver: true };
};

// ─── Trend filter (moving average on candles) ───────────────────────────
//
// Reuses the exact indicator implementation the Auto Market Trend Scanner
// and the Rise/Fall Trend Identifier use (analyzeEMA on completed candles).

export type TStepIndexTrendState = 'bullish' | 'bearish' | 'neutral' | 'unknown';

export type TStepIndexTrendEvaluation = {
    state: TStepIndexTrendState;
    maValue: number | null;
};

export const evaluateStepIndexTrend = (candles: CandleData[], maPeriod: number): TStepIndexTrendEvaluation => {
    if (!candles.length) return { state: 'unknown', maValue: null };
    // analyzeEMA needs period + 1 completed candles; strip the still-forming
    // candle exactly like the scanners do.
    const completed = candles.length > 1 ? candles.slice(0, candles.length - 1) : [];
    if (completed.length < maPeriod + 1) return { state: 'unknown', maValue: null };
    const { value, direction } = analyzeEMA(completed, maPeriod);
    if (value === null || direction === 'neutral') return { state: 'neutral', maValue: value };
    return { state: direction, maValue: value };
};

/** Does the market's trend satisfy the configured filter? When the filter
 * is disabled every trend passes (the gate is inert). */
export const stepIndexTrendAllows = (
    settings: Pick<TStepIndexHedgingSettings, 'trendEnabled' | 'trendDirection'>,
    trendState: TStepIndexTrendState
): boolean => {
    if (!settings.trendEnabled) return true;
    if (trendState !== 'bullish' && trendState !== 'bearish') return false;
    if (settings.trendDirection === 'bullish') return trendState === 'bullish';
    if (settings.trendDirection === 'bearish') return trendState === 'bearish';
    return true; // 'any' — a clear trend in either direction
};

/** How many candles to fetch for the MA (period + headroom, capped). */
export const stepIndexTrendCandleCount = (maPeriod: number): number => Math.min(300, Math.max(maPeriod + 10, 30));

// ─── Ranked market rows ─────────────────────────────────────────────────

/** 'none' — watching for the threshold; 'threshold' — the sequence
 * started (threshold reached); 'signal' — a complete sequence already
 * FIRED its single arm edge (informational — not executable); 'ready' —
 * the sequence is complete, the trend passes and the arm edge has NOT
 * fired yet (the only genuinely executable state). */
export type TStepIndexMarketQualification = 'none' | 'threshold' | 'signal' | 'ready';

export type TStepIndexMarketRow = {
    symbol: string;
    displayName: string;
    /** Current qualifying percentage (null while sampling). */
    percent: number | null;
    side: TStepIndexSide | null;
    /** Index of the sequence step currently being awaited. */
    sequenceStep: number;
    /** Total steps of the configured confirmation sequence. */
    sequenceLength: number;
    trendState: TStepIndexTrendState;
    trendPassed: boolean;
    qualification: TStepIndexMarketQualification;
    sampleSize: number;
    /** True while the market holds a live tick subscription. */
    subscribed: boolean;
    /** Epoch ms of the last completed (latched) signal, for display. */
    lastArmedAt: number | null;
};

const qualificationTier = (row: TStepIndexMarketRow): number =>
    row.qualification === 'ready' ? 3 : row.qualification === 'signal' ? 2 : row.qualification === 'threshold' ? 1 : 0;

/** Rank markets by qualifying percentage, highest first. Execution-ready
 * markets always rank above threshold-only markets at equal percentages,
 * and the symbol tiebreak keeps the order deterministic. */
export const rankStepIndexMarkets = (rows: TStepIndexMarketRow[]): TStepIndexMarketRow[] =>
    [...rows].sort((a, b) => {
        const tierDifference = qualificationTier(b) - qualificationTier(a);
        if (tierDifference !== 0) return tierDifference;
        const percentDifference = (b.percent ?? -1) - (a.percent ?? -1);
        if (percentDifference !== 0) return percentDifference;
        return a.symbol.localeCompare(b.symbol);
    });

// ─── Step index market discovery ────────────────────────────────────────
//
// The same text/submarket conventions the lab's own market scanners use
// (auto-market-groups / advanced-market-scanner): a step index is a
// synthetic whose submarket is the step family, whose code starts with
// 'stp', or whose display name says "step".

export type TStepIndexMarketInfo = {
    symbol: string;
    displayName: string;
};

export const isStepIndexActiveSymbol = (entry: Record<string, unknown>): boolean => {
    const code = String(entry.symbol ?? entry.underlying_symbol ?? '').trim();
    const submarket = String(entry.submarket ?? '').toLowerCase();
    const displayName = String(entry.display_name ?? '').toLowerCase();
    if (submarket === 'step_index' || submarket === 'step_indices') return true;
    if (/^stp/i.test(code)) return true;
    return displayName.includes('step');
};

/** Only open markets are monitorable — closed ones never qualify. */
export const isStepIndexMarketOpen = (entry: Record<string, unknown>): boolean =>
    entry.exchange_is_open !== 0 && entry.exchange_is_open !== false;
