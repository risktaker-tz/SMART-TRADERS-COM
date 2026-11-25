// ═══════════════════════════════════════════════════════════════════
// Candle Sniper Entry — pure candle-boundary eligibility math.
//
// Replaces the retired Smart Trigger adaptive learner inside the lab's
// Entry Point (FixedEntryPointEditor). Two event-driven modes:
//
//   • Opening Candle — the engine fires once per NEW candle opening of
//     the selected timeframe. Eligibility is pure boundary math on the
//     authoritative server clock: the current candle's opening epoch is
//     `floor(now / granularity) * granularity`; an opening is eligible
//     only within a small window after the boundary (the fireTrade loop
//     re-polls every 250 ms, so the earliest valid event opportunity is
//     taken). An opening that could not be executed within the window
//     is reported as MISSED — never replayed later, never purchased
//     late. Each opening epoch is consumed exactly once, so a purchase
//     can never repeat for the same opening event.
//
//   • Closed Candle — the engine evaluates the latest N fully completed
//     candles (the forming candle is always excluded) against the
//     selected direction: Bullish, Bearish or Any. Qualification is the
//     TRAILING consecutive run of matching candles reaching the required
//     count. A completion event (one candle epoch) can produce at most
//     one purchase: acted-upon completions are consumed, and a
//     completion that happened during an outage (older than the previous
//     boundary) is STALE — reported, never purchased on reconnect.
//
// The requested candle timeframe is separate from the contract
// duration: the engine never touches duration settings. Granularities
// are snapped DOWN to the candle intervals the provider actually
// serves (ticks_history style 'candles'), so no unsupported interval is
// ever requested. Pure functions only — no API, no state, no clocks:
// callers pass the authoritative server time.
// ═══════════════════════════════════════════════════════════════════

// The candle granularities the provider serves for ticks_history
// style 'candles' — anything else is rejected by the API, so the sniper
// never requests one of these.
export const SNIPER_CANDLE_GRANULARITIES = [
    60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400,
] as const;

// A newly formed candle's opening stays actionable for this long after
// the boundary. The fireTrade loop re-polls every 250 ms; the window
// absorbs candle-fetch latency and an in-flight purchase without ever
// submitting a late trade — past the window the opening is reported as
// missed instead.
export const SNIPER_OPEN_WINDOW_SECONDS = 10;

const SNIPER_UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;

export type SniperTimeframeUnit = keyof typeof SNIPER_UNIT_SECONDS;
export type SniperCandleDirection = 'bullish' | 'bearish' | 'any';

export interface SniperCandle {
    epoch: number;
    open: number;
    close: number;
}

// Resolve the requested timeframe to a supported provider granularity.
// Invalid values (zero, negative, decimal, nonnumeric — anything not a
// positive finite number) resolve to the smallest supported interval
// rather than fabricating one; valid values that the provider does not
// serve snap DOWN to the nearest supported interval (2000 minutes →
// 1-day candles, 45 seconds → 1-minute candles).
export const resolveSniperGranularity = (value: number, unit: SniperTimeframeUnit): number => {
    const unitSeconds = SNIPER_UNIT_SECONDS[unit] ?? 60;
    const requested = Number.isFinite(value) && value > 0 ? Math.floor(value) * unitSeconds : 0;
    if (requested <= 0) return SNIPER_CANDLE_GRANULARITIES[0];
    if (requested >= SNIPER_CANDLE_GRANULARITIES[SNIPER_CANDLE_GRANULARITIES.length - 1]) {
        return SNIPER_CANDLE_GRANULARITIES[SNIPER_CANDLE_GRANULARITIES.length - 1];
    }
    let resolved: number = SNIPER_CANDLE_GRANULARITIES[0];
    for (const granularity of SNIPER_CANDLE_GRANULARITIES) {
        if (granularity <= requested) resolved = granularity;
    }
    return resolved;
};

export type SniperOpeningDecision = 'eligible' | 'missed' | 'waiting';

export interface SniperOpeningVerdict {
    decision: SniperOpeningDecision;
    openEpoch: number;
    secondsSinceOpen: number;
    secondsToNextOpening: number;
}

// Opening Candle mode: decide what the current candle boundary means.
//   eligible — a fresh opening inside the actionable window (fire once)
//   missed   — a fresh opening whose window already expired (report, consume)
//   waiting  — inside a candle that was already acted upon
export const evaluateSniperOpening = (
    nowSeconds: number,
    granularity: number,
    consumedOpenEpoch: number | null
): SniperOpeningVerdict => {
    const openEpoch = Math.floor(nowSeconds / granularity) * granularity;
    const secondsSinceOpen = Math.max(0, nowSeconds - openEpoch);
    const secondsToNextOpening = Math.max(0, openEpoch + granularity - nowSeconds);
    if (consumedOpenEpoch !== null && consumedOpenEpoch >= openEpoch) {
        return { decision: 'waiting', openEpoch, secondsSinceOpen, secondsToNextOpening };
    }
    if (secondsSinceOpen <= SNIPER_OPEN_WINDOW_SECONDS) {
        return { decision: 'eligible', openEpoch, secondsSinceOpen, secondsToNextOpening };
    }
    return { decision: 'missed', openEpoch, secondsSinceOpen, secondsToNextOpening };
};

// Direction match for one closed candle. Bullish/bearish preserve the
// established convention: a doji (open === close) matches neither. Any
// removes the bullish-versus-bearish restriction entirely.
export const sniperCandleMatches = (candle: SniperCandle, direction: SniperCandleDirection): boolean => {
    if (direction === 'any') return true;
    if (direction === 'bullish') return candle.close > candle.open;
    return candle.close < candle.open;
};

// The trailing consecutive run of direction-matching CLOSED candles,
// capped at the required count — the progress indicator for Closed
// Candle mode. Candles must be ordered oldest → newest.
export const getSniperQualifyingCount = (
    closedCandles: SniperCandle[],
    direction: SniperCandleDirection,
    required: number
): number => {
    let run = 0;
    for (let index = closedCandles.length - 1; index >= 0; index -= 1) {
        if (!sniperCandleMatches(closedCandles[index], direction)) break;
        run += 1;
    }
    return Math.min(run, Math.max(1, required));
};

export type SniperClosedDecision = 'eligible' | 'unqualified' | 'stale' | 'waiting';

export interface SniperClosedVerdict {
    decision: SniperClosedDecision;
    qualifyingCount: number;
    lastClosedEpoch: number | null;
}

// Closed Candle mode: decide what the latest completion event means.
// `closedCandles` must contain ONLY fully completed candles (epoch +
// granularity <= now) ordered oldest → newest; `currentOpenEpoch` is the
// forming candle's opening epoch (floor(now/granularity)*granularity).
//   eligible    — fresh completion, qualification met (fire once, consume)
//   unqualified — fresh completion, qualification not met (no purchase)
//   stale       — the newest completion predates the previous boundary:
//                 it happened during an outage; reported, never purchased
//   waiting     — insufficient history, or this completion already handled
export const evaluateSniperClosed = (
    closedCandles: SniperCandle[],
    direction: SniperCandleDirection,
    required: number,
    currentOpenEpoch: number,
    granularity: number,
    consumedClosedEpoch: number | null
): SniperClosedVerdict => {
    const needed = Math.max(1, Math.floor(required));
    const lastClosedEpoch = closedCandles.length ? closedCandles[closedCandles.length - 1].epoch : null;
    const qualifyingCount = getSniperQualifyingCount(closedCandles, direction, needed);
    if (lastClosedEpoch === null || closedCandles.length < needed) {
        return { decision: 'waiting', qualifyingCount, lastClosedEpoch };
    }
    if (consumedClosedEpoch !== null && consumedClosedEpoch >= lastClosedEpoch) {
        return { decision: 'waiting', qualifyingCount, lastClosedEpoch };
    }
    if (lastClosedEpoch < currentOpenEpoch - granularity) {
        return { decision: 'stale', qualifyingCount, lastClosedEpoch };
    }
    if (qualifyingCount >= needed) {
        return { decision: 'eligible', qualifyingCount, lastClosedEpoch };
    }
    return { decision: 'unqualified', qualifyingCount, lastClosedEpoch };
};

// Human label for a supported granularity ("1m", "2h", "1d") — used by
// the countdown and event journal lines so the reported interval is
// always the RESOLVED (provider-supported) one.
export const formatSniperInterval = (granularity: number): string => {
    if (granularity % 86400 === 0) {
        const days = granularity / 86400;
        return `${days}d`;
    }
    if (granularity % 3600 === 0) {
        const hours = granularity / 3600;
        return `${hours}h`;
    }
    if (granularity % 60 === 0) {
        const minutes = granularity / 60;
        return `${minutes}m`;
    }
    return `${granularity}s`;
};
