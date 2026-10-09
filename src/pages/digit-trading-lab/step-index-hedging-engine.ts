// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — STEP INDEX HEDGING AUTOMATION ENGINE (pure evaluation core)
//
// A self-contained automation layer for the Step Index Hedging Automation
// card (Rise/Fall contract view). It evaluates the Rise/Fall CONFIRMATION
// histogram — the exact same percentages the Rise/Fall Histogram card's
// CONFIRMATION section renders, computed from the same classification
// formula and the same user-configured window (or the same confidential
// admin default when left on DEFAULT) — and drives a deterministic,
// order-agnostic signal state machine per monitored step index market:
//
//   1. THRESHOLD — a market qualifies when the qualifying percentage
//      (hedging: the higher of RISE/FALL; one-sided: the user's chosen
//      side) reaches the configured threshold (default 70%).
//   2. ONE-DECLINE WAIT — reaching the threshold NEVER executes
//      immediately. The machine waits for exactly ONE subsequent downward
//      movement of that same qualifying percentage. While the percentage
//      keeps increasing (or stays flat) the machine keeps waiting; the
//      first strict decline completes the wait (once — rising edge).
//   3. TREND FILTER — a market may only execute when it is in a clear
//      uptrend (bullish moving average) or downtrend (bearish moving
//      average) on the configured candle timeframe (default 5 minutes).
//      Hedging accepts either direction by default; the direction is
//      fully configurable, and the whole filter can be disabled.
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

export type TStepIndexHedgingSettings = {
    /** Master switch — monitoring only starts when on. Default OFF. */
    enabled: boolean;
    /** AUTO EXECUTE — an armed signal starts/executes through the existing
     * pipeline WITHOUT the Start button. Default ON (the card's purpose). */
    autoExecute: boolean;
    /** 'hedging' → the existing Rise + Fall hedge (both legs, per-leg MM);
     *  'one_sided' → a single CALL/PUT on the user's chosen side. */
    executionMode: TStepIndexExecutionMode;
    /** One-sided execution direction. */
    side: TStepIndexSide;
    /** Qualification threshold in percent (50–100). Default 70. */
    thresholdPercent: number;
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
    /** Re-scan cadence (seconds) for markets that were sampled and found
     *  unqualified (their live subscription is released). Default 30. */
    rescanSeconds: number;
};

export const STEP_INDEX_HEDGING_THRESHOLD_MIN = 50;
export const STEP_INDEX_HEDGING_THRESHOLD_MAX = 100;
export const STEP_INDEX_HEDGING_MA_PERIOD_MIN = 2;
export const STEP_INDEX_HEDGING_MA_PERIOD_MAX = 200;
export const STEP_INDEX_HEDGING_RESCAN_MIN = 10;
export const STEP_INDEX_HEDGING_RESCAN_MAX = 300;
export const STEP_INDEX_HEDGING_RESCAN_DEFAULT = 30;

export const STEP_INDEX_TREND_TIMEFRAME_OPTIONS: { value: TrendScannerTimeframe; label: string }[] = [
    { value: '1m', label: '1 minute' },
    { value: '5m', label: '5 minutes' },
    { value: '15m', label: '15 minutes' },
    { value: '30m', label: '30 minutes' },
    { value: '1h', label: '1 hour' },
    { value: '4h', label: '4 hours' },
];

export const createDefaultStepIndexHedgingSettings = (): TStepIndexHedgingSettings => ({
    enabled: false,
    autoExecute: true,
    executionMode: 'hedging',
    side: 'rise',
    thresholdPercent: 70,
    trendEnabled: true,
    trendTimeframe: '5m',
    trendDirection: 'any',
    trendMaPeriod: 14,
    markets: {},
    rescanSeconds: STEP_INDEX_HEDGING_RESCAN_DEFAULT,
});

// ─── Sanitization (used by the config persistence layer) ────────────────
const clampNumber = (value: unknown, fallback: number, min: number, max: number): number => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(max, Math.max(min, numeric));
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
        autoExecute: source.autoExecute !== false,
        executionMode: source.executionMode === 'one_sided' ? 'one_sided' : 'hedging',
        side: source.side === 'fall' ? 'fall' : 'rise',
        thresholdPercent: Math.round(threshold * 10) / 10,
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
        rescanSeconds: Math.round(
            clampNumber(
                source.rescanSeconds,
                defaults.rescanSeconds,
                STEP_INDEX_HEDGING_RESCAN_MIN,
                STEP_INDEX_HEDGING_RESCAN_MAX
            )
        ),
    };
};

/** Beginner-friendly self-description used by the card status line. */
export const describeStepIndexHedgingSettings = (settings: TStepIndexHedgingSettings): string => {
    const mode =
        settings.executionMode === 'hedging'
            ? 'Hedging (Rise + Fall both legs)'
            : `One-sided (${settings.side === 'fall' ? 'Fall' : 'Rise'} only)`;
    const sideLabel =
        settings.executionMode === 'hedging' ? 'RISE or FALL' : settings.side === 'fall' ? 'FALL' : 'RISE';
    const trend = settings.trendEnabled
        ? `${settings.trendTimeframe} MA(${settings.trendMaPeriod}) — ${
              settings.trendDirection === 'bullish'
                  ? 'bullish only'
                  : settings.trendDirection === 'bearish'
                    ? 'bearish only'
                    : 'clear trend either way'
          }`
        : 'disabled';
    const execution = settings.autoExecute ? 'Auto-execute ON' : 'Auto-execute OFF (monitor only)';
    return `${mode} · Trigger: ${sideLabel} ≥ ${settings.thresholdPercent}% then one decline of that percentage · Trend: ${trend} · ${execution}`;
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
// watching → (percent ≥ threshold) → threshold_reached → (ONE strict
// decline of the qualifying percentage AND the trend filter passing) →
// ARMED rising edge → the card hands the signal to the bridge and resets
// the machine, so the next execution always needs a fresh qualifying
// sequence. The armed edge fires exactly once per sequence.

export type TStepIndexMarketPhase = 'watching' | 'threshold_reached';

export type TStepIndexMarketRuntime = {
    phase: TStepIndexMarketPhase;
    /** Side currently tracked (one-sided: always the chosen side). */
    side: TStepIndexSide | null;
    /** Previous qualifying percentage (decline detection). */
    previousPercent: number | null;
    /** Highest qualifying percentage observed since the threshold. */
    peakPercent: number | null;
    /** True once exactly one downward movement has been observed. */
    declineSeen: boolean;
    /** Latched after the armed edge — prevents a second edge in the same
     * sequence when the caller does not reset immediately. */
    signaled: boolean;
    /** Diagnostics of the completed (latched) signal. */
    armedSide: TStepIndexSide | null;
    armedPercent: number | null;
};

export const createStepIndexMarketRuntime = (): TStepIndexMarketRuntime => ({
    phase: 'watching',
    side: null,
    previousPercent: null,
    peakPercent: null,
    declineSeen: false,
    signaled: false,
    armedSide: null,
    armedPercent: null,
});

export type TStepIndexSignalEvaluation = {
    runtime: TStepIndexMarketRuntime;
    /** Currently tracked side + percentage (null while no data). */
    side: TStepIndexSide | null;
    percent: number | null;
    thresholdReached: boolean;
    /** True ONLY on the armed rising edge (execute now). */
    armed: boolean;
};

export const advanceStepIndexMarketSignal = (
    previous: TStepIndexMarketRuntime,
    histogram: TStepIndexHistogram | null,
    settings: Pick<TStepIndexHedgingSettings, 'executionMode' | 'side' | 'thresholdPercent'>,
    trendPassed: boolean
): TStepIndexSignalEvaluation => {
    if (!histogram) {
        return {
            runtime: previous,
            side: previous.side,
            percent: previous.previousPercent,
            thresholdReached: false,
            armed: false,
        };
    }
    const { side, percent } = resolveQualifyingObservation(histogram, settings);
    const runtime: TStepIndexMarketRuntime = { ...previous, side };

    if (runtime.phase === 'watching') {
        if (percent >= settings.thresholdPercent) {
            runtime.phase = 'threshold_reached';
            runtime.previousPercent = percent;
            runtime.peakPercent = percent;
            runtime.declineSeen = false;
        }
        return { runtime, side, percent, thresholdReached: runtime.phase === 'threshold_reached', armed: false };
    }

    // threshold_reached — wait for exactly ONE strict decline of the same
    // qualifying percentage, then (trend permitting) arm once.
    if (runtime.previousPercent !== null && percent < runtime.previousPercent) {
        runtime.declineSeen = true;
    }
    runtime.previousPercent = percent;
    runtime.peakPercent = runtime.peakPercent !== null ? Math.max(runtime.peakPercent, percent) : percent;

    const armed = runtime.declineSeen && trendPassed && !runtime.signaled;
    if (armed) {
        runtime.signaled = true;
        runtime.armedSide = side;
        runtime.armedPercent = percent;
    }
    return { runtime, side, percent, thresholdReached: true, armed };
};

/** Reset one market's machine after its signal was consumed — the next
 * execution requires a fresh threshold → one-decline sequence. */
export const resetStepIndexMarketRuntime = (): TStepIndexMarketRuntime => createStepIndexMarketRuntime();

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

export type TStepIndexMarketQualification = 'none' | 'threshold' | 'ready';

export type TStepIndexMarketRow = {
    symbol: string;
    displayName: string;
    /** Current qualifying percentage (null while sampling). */
    percent: number | null;
    side: TStepIndexSide | null;
    phase: TStepIndexMarketPhase;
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
    row.qualification === 'ready' ? 2 : row.qualification === 'threshold' ? 1 : 0;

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
