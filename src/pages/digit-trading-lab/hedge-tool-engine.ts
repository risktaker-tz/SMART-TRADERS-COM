/**
 * Higher & Lower Hedging Tool — Trading Lab tool that pairs a Higher (CALL)
 * leg and a Lower (PUT) leg on the SAME market with the SAME entry moment.
 *
 * The two-leg hedge reduces directional exposure: as long as the combined
 * payout covers the total stake (one leg wins enough to pay for both),
 * the cycle ends positive. Money management is applied at the HEDGE level
 * (one logical cycle), NOT per leg — so a single martingale escalates the
 * combined stake rather than doubling each side independently.
 *
 * The engine itself is pure (no React, no api_base). It exposes the
 * classification helpers, the stability-score ranking helper, the hedge
 * economics computation, and the hedge-level MM decision resolver so the
 * React layer can drive the scanner + execution loop with deterministic
 * rules.
 *
 * Reuses the existing tick-based `quotes` array (a rolling buffer of tick
 * prices maintained by the digit trading lab). The 1H trend uses roughly
 * the last hour of ticks; the 1M alignment uses roughly the last minute
 * of ticks. There is NO separate candle API — the engine derives the
 * trend direction and 1M alignment purely from price displacement over
 * the configured tick window.
 *
 * Stability score (0–100):
 *   - Higher score = tighter price action (more stable / consolidating).
 *   - Lower score  = larger displacement / volatility.
 *   - Computed as a normalized inverse of the (displacement / volatility)
 *     ratio so a market that drifts strongly in one direction without
 *     much noise still ranks well, while a market that whipsaws back and
 *     forth (large stdev relative to net displacement) ranks poorly.
 *
 * Hedge economics:
 *   - totalStake        = higherStake + lowerStake (each leg gets half by
 *                          default, but the engine accepts the values the
 *                          caller computed)
 *   - higherNet         = higherPayout - higherStake  (profit if higher wins)
 *   - lowerNet          = lowerPayout  - lowerStake   (profit if lower wins)
 *   - isValid           = at least one leg's net is > 0 (i.e. the hedge
 *                          can end positive). When neither leg covers its
 *                          own stake, the hedge is mathematically guaranteed
 *                          to lose — the caller must skip the cycle.
 *
 * Hedge-level MM decision:
 *   - combinedPnl > 0 → 'reset'    (back to base stake, no martingale)
 *   - combinedPnl < 0 && mmEnabled → 'progress' (apply martingale once)
 *   - combinedPnl < 0 && !mmEnabled → 'keep'   (keep base stake)
 *   - combinedPnl === 0           → 'keep'    (no change; rare)
 */
import {
    MatchesDistributionSnapshot,
} from './matches-tool-engine';

// ───────────── Types ─────────────

export type HedgeTrendDirection = 'up' | 'down' | 'consolidation';

export type HedgeMinuteAlignment = 'aligned' | 'misaligned' | 'excluded';

export type HedgeMarketCandidate = {
    symbol: string;
    displayName: string;
    trend1H: HedgeTrendDirection;
    alignment1M: HedgeMinuteAlignment;
    stabilityScore: number;
    rank: number; // 1-based, assigned by sortHedgeCandidates
};

export type HedgeProposal = {
    barrier: number | null;
    payout: number;
    stake: number;
    proposalId: string | null;
    spot: number;
};

export type HedgeEconomics = {
    higherPayout: number;
    lowerPayout: number;
    totalStake: number;
    higherNet: number;
    lowerNet: number;
    isValid: boolean;
};

export type HedgeCycleState = {
    symbol: string;
    higherContractId: string | null;
    lowerContractId: string | null;
    status: 'waiting' | 'qualified' | 'executing' | 'active' | 'settled';
    higherPnl: number | null;
    lowerPnl: number | null;
    combinedPnl: number | null;
};

export type HedgeSessionState = {
    isRunning: boolean;
    currentStake: number;
    sessionPnl: number;
    consecutiveLosses: number;
    hedgeCount: number;
    wins: number;
    losses: number;
};

export type HedgeMmDecision = 'reset' | 'progress' | 'keep';

// ───────────── Tunable constants ─────────────

/**
 * Minimum number of ticks required to classify the 1-hour trend. With less
 * than this many ticks the trend is conservatively reported as
 * 'consolidation' (no directional bias).
 */
export const HEDGE_TREND_MIN_TICKS = 60;

/**
 * Minimum number of ticks required to classify the 1-minute alignment.
 * Less than this many ticks in the last minute → 'excluded' (the alignment
 * cannot be trusted).
 */
export const HEDGE_ALIGNMENT_MIN_TICKS = 5;

/**
 * Slope (price change per tick) below which the trend is considered
 * 'consolidation'. Expressed as a fraction of the spot price (e.g. 0.0005
 * = 5 pips per tick on a 1.0000 spot). The displacement / stdev ratio also
 * feeds in — see `classifyHourlyTrend` for the exact rule.
 */
export const HEDGE_CONSOLIDATION_DISPLACEMENT_RATIO = 0.001; // 0.1% of spot

/**
 * Barrier offset (as a fraction of spot) used by the auto-calculation
 * helper. The Higher leg barrier = spot * (1 + offset), the Lower leg
 * barrier = spot * (1 - offset). 0.001 = 0.1% of spot.
 */
export const HEDGE_BARRIER_OFFSET_RATIO = 0.001;

// ───────────── Internal helpers ─────────────

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const round4 = (value: number): number => Math.round((value + Number.EPSILON) * 10000) / 10000;

const safeSlice = <T>(arr: T[], count: number): T[] => {
    if (!Array.isArray(arr)) return [];
    if (count <= 0) return [];
    return arr.slice(-Math.min(arr.length, count));
};

const mean = (values: number[]): number => {
    if (!values.length) return 0;
    return values.reduce((sum, v) => sum + v, 0) / values.length;
};

const stdev = (values: number[]): number => {
    if (values.length < 2) return 0;
    const m = mean(values);
    const variance = values.reduce((sum, v) => sum + (v - m) * (v - m), 0) / values.length;
    return Math.sqrt(variance);
};

// ───────────── 1-hour trend classification ─────────────

/**
 * Classify the 1-hour trend as 'up', 'down', or 'consolidation'.
 *
 * The rule:
 *   - Take the last `tickCount` quotes (or fewer if the buffer is shorter).
 *   - Compute the net displacement = lastPrice - firstPrice.
 *   - Compute the volatility (stdev of the prices).
 *   - If the absolute displacement is below `HEDGE_CONSOLIDATION_DISPLACEMENT_RATIO`
 *     × spot → consolidation (price barely moved).
 *   - Otherwise: positive displacement → 'up', negative → 'down'.
 *
 * Returns 'consolidation' when the input is empty or has fewer than
 * `HEDGE_TREND_MIN_TICKS` ticks (a directional bias computed from too
 * little data is untrustworthy).
 *
 * `tickCount` is the maximum number of ticks to consider. When the
 * buffer has more ticks than this, only the last `tickCount` are used
 * (so the trend reflects the most recent ~1 hour of price action when
 * the caller passes the equivalent of 1h of ticks).
 */
export const classifyHourlyTrend = (
    quotes: number[],
    tickCount: number,
): HedgeTrendDirection => {
    if (!Array.isArray(quotes) || quotes.length < HEDGE_TREND_MIN_TICKS) {
        return 'consolidation';
    }
    const window = safeSlice(quotes, Math.max(HEDGE_TREND_MIN_TICKS, Math.round(tickCount) || quotes.length));
    if (window.length < HEDGE_TREND_MIN_TICKS) return 'consolidation';

    const first = Number(window[0]);
    const last = Number(window[window.length - 1]);
    if (!Number.isFinite(first) || !Number.isFinite(last) || first === 0) {
        return 'consolidation';
    }
    const spot = Math.abs(last);
    const displacement = last - first;
    const absDisplacement = Math.abs(displacement);
    const threshold = HEDGE_CONSOLIDATION_DISPLACEMENT_RATIO * Math.abs(spot);

    // Volatility check: a market that whipsawed violently but ended up
    // back where it started is consolidation, not a directional trend.
    // The displacement/stdev ratio must be > 1 (displacement exceeds
    // noise) for a directional classification.
    const volatility = stdev(window);
    const ratio = volatility > 0 ? absDisplacement / volatility : absDisplacement;

    if (absDisplacement < threshold || ratio < 1) {
        return 'consolidation';
    }
    return displacement > 0 ? 'up' : 'down';
};

// ───────────── 1-minute alignment classification ─────────────

/**
 * Classify the 1-minute alignment against the cached 1-hour trend.
 *
 * The rule:
 *   - Take the last ~60 seconds of ticks (a small slice of `quotes`).
 *   - If the slice has fewer than `HEDGE_ALIGNMENT_MIN_TICKS` ticks →
 *     'excluded' (cannot trust the alignment).
 *   - Compute the 1M direction = 'up' if lastPrice > firstPrice, 'down'
 *     if lastPrice < firstPrice, 'consolidation' if equal.
 *   - If the 1H trend is 'consolidation' → 'excluded' (a hedge should
 *     not fire during consolidation — no directional bias to align with).
 *   - If 1M direction matches 1H trend → 'aligned'.
 *   - Otherwise → 'misaligned'.
 *
 * `tickCount` here is the maximum number of ticks considered to be
 * "the last minute". For a typical synthetic index that emits ~2 ticks
 * per second, 120 ticks ≈ 60 seconds.
 */
export const classifyMinuteAlignment = (
    trend1H: HedgeTrendDirection,
    minuteDirection: HedgeTrendDirection,
): HedgeMinuteAlignment => {
    if (trend1H === 'consolidation') return 'excluded';
    if (minuteDirection === 'consolidation') return 'excluded';
    if (minuteDirection === trend1H) return 'aligned';
    return 'misaligned';
};

/**
 * Derive the 1-minute direction from the last `tickCount` ticks.
 *
 * Helper for callers that have the full quotes buffer and want the
 * engine to compute the 1M direction the same way it computes the 1H
 * direction (so the alignment is consistent).
 */
export const deriveMinuteDirection = (
    quotes: number[],
    tickCount: number,
): HedgeTrendDirection => {
    if (!Array.isArray(quotes) || quotes.length < HEDGE_ALIGNMENT_MIN_TICKS) {
        return 'consolidation';
    }
    const window = safeSlice(quotes, Math.max(HEDGE_ALIGNMENT_MIN_TICKS, Math.round(tickCount) || quotes.length));
    if (window.length < HEDGE_ALIGNMENT_MIN_TICKS) return 'consolidation';
    const first = Number(window[0]);
    const last = Number(window[window.length - 1]);
    if (!Number.isFinite(first) || !Number.isFinite(last)) return 'consolidation';
    if (last === first) return 'consolidation';
    return last > first ? 'up' : 'down';
};

// ───────────── Stability score ─────────────

/**
 * Compute a 0–100 stability score for a market based on its recent ticks.
 *
 * Definition (matches the spec):
 *   - A higher score = a market that has clean directional momentum (the
 *     price moves consistently in one direction with little back-and-forth
 *     noise).
 *   - A lower score  = a market that whipsaws (large excess path relative
 *     to net displacement) or has no directional momentum.
 *
 * Formula:
 *   displacement = |last - first|
 *   totalPath    = sum |price[i] - price[i-1]|  (the actual path traveled)
 *   excessPath   = max(0, totalPath - displacement)   (path traveled
 *                  sideways / back-and-forth in excess of the net drift)
 *   score        = 100 × displacement / (displacement + excessPath)
 *
 * Properties:
 *   - Clean linear trend  → excessPath = 0 → score = 100.
 *   - Pure oscillation   → displacement = 0, excessPath > 0 → score = 0.
 *   - Flat series        → displacement = 0, excessPath = 0 → score = 0
 *                          (treated as consolidating; excluded by the
 *                          scanner).
 *   - Noisy trend        → excessPath small relative to displacement →
 *                          score 70–95.
 *   - Choppy market      → excessPath large relative to displacement →
 *                          score 0–30.
 *
 * Returns 0 when the input is too short or the spot is 0 (avoids div-by-zero).
 */
export const calculateStabilityScore = (
    quotes: number[],
    tickCount: number,
): number => {
    if (!Array.isArray(quotes) || quotes.length < HEDGE_TREND_MIN_TICKS) return 0;
    const window = safeSlice(quotes, Math.max(HEDGE_TREND_MIN_TICKS, Math.round(tickCount) || quotes.length));
    if (window.length < HEDGE_TREND_MIN_TICKS) return 0;

    const first = Number(window[0]);
    const last = Number(window[window.length - 1]);
    if (!Number.isFinite(first) || !Number.isFinite(last)) return 0;

    const displacement = Math.abs(last - first);
    // Sum the absolute price change between adjacent ticks = total path.
    let totalPath = 0;
    for (let i = 1; i < window.length; i++) {
        const delta = Number(window[i]) - Number(window[i - 1]);
        if (Number.isFinite(delta)) totalPath += Math.abs(delta);
    }
    // Excess path = path traveled that did not contribute to the net
    // drift (whipsaw / back-and-forth). Always ≥ 0.
    const excessPath = Math.max(0, totalPath - displacement);

    // No displacement (flat or pure oscillation) → not a hedgeable trend.
    if (displacement === 0) return 0;
    // No excess path (perfectly clean trend) → score 100.
    if (excessPath === 0) return 100;

    const score = (100 * displacement) / (displacement + excessPath);
    // Clamp to [0, 100] and round to 1 decimal for stable UI display.
    return Math.max(0, Math.min(100, Math.round(score * 10) / 10));
};

// ───────────── Candidate ranking ─────────────

/**
 * Sort hedge candidates by stability score descending.
 *
 * Excludes candidates with trend1H === 'consolidation' from the eligible
 * pool (they are pushed to the end so they appear after every directional
 * candidate). Within the eligible pool, higher stability wins; ties are
 * broken alphabetically by symbol for deterministic ordering.
 *
 * The function returns a NEW array (does not mutate the input) and
 * assigns the 1-based `rank` field on each candidate.
 */
export const sortHedgeCandidates = (
    candidates: HedgeMarketCandidate[],
): HedgeMarketCandidate[] => {
    const sorted = [...candidates].sort((left, right) => {
        const leftEligible = left.trend1H !== 'consolidation' ? 1 : 0;
        const rightEligible = right.trend1H !== 'consolidation' ? 1 : 0;
        if (leftEligible !== rightEligible) return rightEligible - leftEligible;
        if (right.stabilityScore !== left.stabilityScore) {
            return right.stabilityScore - left.stabilityScore;
        }
        return left.symbol.localeCompare(right.symbol);
    });
    return sorted.map((candidate, index) => ({
        ...candidate,
        rank: index + 1,
    }));
};

// ───────────── Barrier calculation ─────────────

/**
 * Auto-calculate the Higher (CALL) and Lower (PUT) barriers from a live
 * spot price.
 *
 * Higher barrier = spot × (1 + offsetRatio)
 * Lower barrier  = spot × (1 - offsetRatio)
 *
 * Returns rounded-to-4dp numbers (the Deriv CALL/PUT barrier is a price,
 * not a digit, so 4 dp matches most synthetic-index precisions). The
 * caller can override either barrier by storing a non-null value in
 * `hedgeHigherBarrier` / `hedgeLowerBarrier` in the ContractTypeConfig.
 */
export const calculateHedgeBarriers = (
    spot: number,
    offsetRatio: number = HEDGE_BARRIER_OFFSET_RATIO,
): { higherBarrier: number; lowerBarrier: number } => {
    if (!Number.isFinite(spot) || spot <= 0) {
        return { higherBarrier: 0, lowerBarrier: 0 };
    }
    const safeOffset = Math.max(0, Number(offsetRatio) || 0);
    return {
        higherBarrier: round4(spot * (1 + safeOffset)),
        lowerBarrier: round4(spot * (1 - safeOffset)),
    };
};

// ───────────── Hedge economics ─────────────

/**
 * Compute the hedge economics from the two legs' payout and the total
 * stake.
 *
 * Inputs:
 *   - higherPayout: total payout returned by the Higher (CALL) leg if it
 *     wins (the Deriv `payout` field, NOT the profit).
 *   - lowerPayout:  total payout returned by the Lower (PUT)  leg if it wins.
 *   - totalStake:   combined stake (higherStake + lowerStake). The legs are
 *     split 50/50 by default in the caller; this function is agnostic to
 *     the split as long as `totalStake` matches what was actually paid.
 *
 * Outputs:
 *   - higherNet: higherPayout - (totalStake / 2). The profit if the Higher
 *                leg wins (and the Lower leg loses its stake).
 *   - lowerNet:  lowerPayout  - (totalStake / 2). The profit if the Lower
 *                leg wins (and the Higher leg loses its stake).
 *   - isValid:   true if AT LEAST ONE leg's net is > 0 (the hedge can end
 *                positive). When both nets are ≤ 0, the hedge is
 *                mathematically guaranteed to lose → the caller must skip.
 *
 * Note: only one leg can win in a Higher/Lower hedge on a single candle
 * (the price ends either above the higher barrier, below the lower
 * barrier, or in between). When the price lands in between, BOTH legs
 * lose (combined loss = totalStake). The economics validator only checks
 * the BEST CASE (one leg wins) — the caller must separately validate the
 * minimum net against `hedgeMinimumNet` to ensure the win case is
 * profitable enough to be worth the risk.
 */
export const calculateHedgeEconomics = (
    higherPayout: number,
    lowerPayout: number,
    totalStake: number,
): HedgeEconomics => {
    const safeHigher = Math.max(0, Number(higherPayout) || 0);
    const safeLower = Math.max(0, Number(lowerPayout) || 0);
    const safeTotal = Math.max(0, Number(totalStake) || 0);
    const halfStake = safeTotal / 2;

    const higherNet = round2(safeHigher - halfStake);
    const lowerNet = round2(safeLower - halfStake);
    const isValid = higherNet > 0 || lowerNet > 0;

    return {
        higherPayout: round2(safeHigher),
        lowerPayout: round2(safeLower),
        totalStake: round2(safeTotal),
        higherNet,
        lowerNet,
        isValid,
    };
};

/**
 * Resolve the hedge-level MM decision from the combined P/L of a settled
 * hedge cycle.
 *
 *   - combinedPnl > 0 → 'reset'    (always reset to base stake on a win)
 *   - combinedPnl < 0 && mmEnabled → 'progress' (apply martingale once)
 *   - combinedPnl < 0 && !mmEnabled → 'keep'    (keep base stake)
 *   - combinedPnl === 0 → 'keep' (rare — no change)
 *
 * The caller translates these to the actual stake:
 *   - 'reset'    → config.baseStake
 *   - 'progress' → currentStake × config.hedgeMartingaleMultiplier
 *   - 'keep'     → currentStake (no change)
 */
export const resolveHedgeMmDecision = (
    combinedPnl: number,
    mmEnabled: boolean,
): HedgeMmDecision => {
    const safePnl = Number.isFinite(combinedPnl) ? combinedPnl : 0;
    if (safePnl > 0) return 'reset';
    if (safePnl < 0) return mmEnabled ? 'progress' : 'keep';
    return 'keep';
};

/**
 * Compute the next hedge stake from the decision and the current stake.
 *
 *   - 'reset'    → baseStake
 *   - 'progress' → currentStake × martingaleMultiplier (clamped to ≥ 0.35)
 *   - 'keep'     → currentStake
 *
 * Returns the next stake rounded to 2 decimals (matches the engine's
 * `roundStake` convention so the UI/summary shows the same value the
 * purchase flow will use).
 */
export const resolveHedgeNextStake = (
    decision: HedgeMmDecision,
    currentStake: number,
    baseStake: number,
    martingaleMultiplier: number,
): number => {
    const safeCurrent = Math.max(0.35, Number(currentStake) || 0);
    const safeBase = Math.max(0.35, Number(baseStake) || 0);
    const safeMult = Math.max(1, Number(martingaleMultiplier) || 1);

    let nextStake: number;
    switch (decision) {
        case 'reset':
            nextStake = safeBase;
            break;
        case 'progress':
            nextStake = safeCurrent * safeMult;
            break;
        case 'keep':
        default:
            nextStake = safeCurrent;
            break;
    }
    return round2(Math.max(0.35, nextStake));
};

// ───────────── Convenience: build a hedge candidate ─────────────

/**
 * Build a `HedgeMarketCandidate` from a market + its quotes window.
 *
 * Centralizes the trend + stability + alignment computation so the
 * scanner loop in the React layer can call one helper per market. The
 * 1H trend and stability use the FULL quotes window (the last ~1h of
 * ticks); the 1M alignment uses the last `minuteTickCount` ticks.
 *
 * `rank` is left as 0 — `sortHedgeCandidates` assigns the actual rank.
 */
export const buildHedgeCandidate = (
    symbol: string,
    displayName: string,
    quotes: number[],
    hourlyTickCount: number,
    minuteTickCount: number,
): HedgeMarketCandidate => {
    const trend1H = classifyHourlyTrend(quotes, hourlyTickCount);
    const minuteDirection = deriveMinuteDirection(quotes, minuteTickCount);
    const alignment1M = classifyMinuteAlignment(trend1H, minuteDirection);
    const stabilityScore = calculateStabilityScore(quotes, hourlyTickCount);
    return {
        symbol,
        displayName,
        trend1H,
        alignment1M,
        stabilityScore,
        rank: 0,
    };
};

// ───────────── Convenience: validate the hedge against user limits ─────────────

/**
 * Returns true when the candidate is eligible for hedge execution:
 *   - trend1H is 'up' or 'down' (NOT consolidation)
 *   - alignment1M is 'aligned'
 *   - stabilityScore ≥ minimumStability
 */
export const isHedgeCandidateEligible = (
    candidate: HedgeMarketCandidate,
    minimumStability: number,
): boolean => {
    if (!candidate) return false;
    if (candidate.trend1H === 'consolidation') return false;
    if (candidate.alignment1M !== 'aligned') return false;
    const minStability = Math.max(0, Math.min(100, Number(minimumStability) || 0));
    return candidate.stabilityScore >= minStability;
};

/**
 * Returns true when the hedge economics clear the user-configured minimum
 * net (config.hedgeMinimumNet). The minimum net applies to the BEST leg
 * (the leg that wins). When neither leg's net is above the threshold,
 * the hedge is not worth executing.
 */
export const isHedgeEconomicsAcceptable = (
    economics: HedgeEconomics,
    minimumNet: number,
): boolean => {
    if (!economics) return false;
    if (!economics.isValid) return false;
    const minNet = Math.max(0, Number(minimumNet) || 0);
    return Math.max(economics.higherNet, economics.lowerNet) >= minNet;
};

// ───────────── Re-exports ─────────────
// The Hedge Tool's UI/scanner reuses these Matches Tool exports directly
// because they are pure data helpers with no Matches-specific coupling.
// Re-exporting keeps the import site self-documenting.

export type {
    MatchesDistributionSnapshot,
};
