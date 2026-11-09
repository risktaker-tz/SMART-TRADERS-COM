// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — OVER & UNDER AUTOMATION ENGINE
//
// Pure, deterministic strategy logic for the "Over & Under Automation"
// Trading Lab tool. It is a lab-side automation over the EXISTING
// DIGITOVER / DIGITUNDER purchase paths — no new broker contract code.
//
// Strategy identity (user's defaults, all four fields editable):
//   • BUY OVER 3  — qualified by the OVER 6 histogram data series.
//   • BUY UNDER 6 — qualified by the UNDER 3 histogram data series.
//
// Pipeline (all percentages come from ONE rolling sample so the two
// histogram series share the same denominator and are comparable):
//   1. DISTRIBUTION GATE — a market only becomes eligible for a side when
//      every losing digit of that side's PURCHASE prediction is strictly
//      below the threshold (default 9.8%, strictly "<", never "<=").
//        - Over B purchase: losing digits are 0 … B (default Over 3 → 0,1,2,3).
//        - Under B purchase: losing digits are B … 9 (default Under 6 → 6,7,8,9).
//        - Optional quality bonus digit (never a gate): Over → B+1 (4),
//          Under → B−1 (5). Prefer bonus-passing markets when CHOOSING a
//          candidate; never interrupt an already-eligible active market.
//   2. HISTOGRAM SERIES — Over data % = share of digits STRICTLY greater
//      than the Over data barrier (repo's established "Over X" semantics,
//      identical to buildOverUnderBars); Under data % = share of digits
//      STRICTLY less than the Under data barrier. Defaults: Over 6 data
//      (digits 7,8,9) and Under 3 data (digits 0,1,2).
//   3. SIGNAL STATE MACHINE (per side, mirrored) —
//        first entry   : primary rises from below into equality with the
//                        opposite series (a real crossing observed on a
//                        fresh tick) → ONE purchase of the side's BUY
//                        prediction (never the data barrier).
//        follow-on     : while equality holds, fresh ticks may purchase
//                        again, subject to the lab's existing concurrency
//                        policy, in-flight lock, limits and one-action-
//                        per-tick anti-duplication.
//        retest        : once the primary LEADS the opposite series, no
//                        chase-buy. Count 1–2 declines of the primary
//                        (while it never drops below the opposite), then
//                        require a renewed rise; only that rebound may
//                        purchase. A THIRD decline before the rebound
//                        invalidates the retest attempt and requires a
//                        brand-new setup (a future rise into equality).
//        dominance loss: primary drops below the opposite → no trade for
//                        that side; re-arm from a future valid crossing.
//
// Determinism details:
//   • Direction (rising/decline) is detected on INTEGER DIGIT COUNTS of
//     the same rolling sample — exact, immune to floating-point noise.
//   • Equality tolerance epsilon is expressed in percentage points over
//     the shared sample; the default 0 means exact count equality
//     (|overCount − underCount| must be 0 when the denominators match).
//   • One action per tick: a decision emitted for tick T cannot repeat
//     for tick T (the lab additionally enforces revision gating).
//   • PER-LANE independence (Both mode): the Over and Under sides each
//     hold their OWN market assignment (they may be the same symbol or
//     two different symbols), their OWN signal machine and their OWN
//     actionable handoff. Lanes on DIFFERENT markets never block each
//     other — each market's tick stream drives only the lane assigned
//     to it, and each lane's revision counter is per-market.
//   • Same-market Both conflict (both sides actionable on the SAME
//     market's tick): the side whose data histogram leads its opposite
//     series by the larger margin (percentage points) wins — the
//     "strongest normalized eligible signal". Exact tie → the Over side
//     (left) wins. Stable and documented; at most ONE purchase per
//     market tick on a shared market.
// ═══════════════════════════════════════════════════════════════════════

import {
    getAutoMarketGroup,
    isOneSecondContinuousIndex,
} from '@/external/bot-skeleton/services/tradeEngine/utils/auto-market-groups';
import type { AutoMarketMonitorRow, AutoMarketMonitorSide } from './auto-market-monitor-engine';

// ───────────── Types ─────────────

export type OuaSide = 'over' | 'under';

/** Rolling digit distribution of ONE market over the lab's shared
 * "Ticks to Analyse" window. Same shape conventions as the other lab
 * scanners (counts → percentages → ready snapshot). */
export type OuaDistributionSnapshot = {
    counts: number[];
    percentages: number[];
    sampleSize: number;
    requiredSampleSize: number;
    revision: number;
    updatedAt: number;
    /** True only on a complete, live sample (never on partial history). */
    ready: boolean;
};

/** Per-side distribution-gate evaluation. */
export type OuaSideQualification = {
    side: OuaSide;
    /** The purchase barrier whose losing digits are gated. */
    purchaseBarrier: number;
    /** Losing digits derived from the purchase barrier (Over: 0…B, Under: B…9). */
    digits: number[];
    /** Mandatory gate: every losing digit strictly below the threshold. */
    qualified: boolean;
    /** Optional quality bonus (Over: digit B+1, Under: digit B−1). */
    bonusDigit: number | null;
    bonus: boolean;
    /** Live percentages of the mandatory digits, in digit order. */
    digitPercentages: number[];
    bonusPercentage: number;
    /** Ranking basis — lower is stronger. */
    worstPercentage: number;
    averagePercentage: number;
};

/** The two comparable histogram series from ONE snapshot. */
export type OuaHistogramSeries = {
    sampleSize: number;
    /** Share of digits strictly greater than the Over data barrier (percent). */
    overPercent: number;
    /** Share of digits strictly less than the Under data barrier (percent). */
    underPercent: number;
    /** Exact integer counts — used for direction + equality detection. */
    overCount: number;
    underCount: number;
};

export type OuaSignalPhase =
    | 'WAIT_DISTRIBUTION'
    | 'WAIT_EQUALITY_CROSS'
    | 'EQUALITY_READY'
    | 'LEADING_WAIT_RETEST'
    | 'RETEST_DECLINE_1'
    | 'RETEST_DECLINE_2';

export type OuaSignalRelation = 'below' | 'equal' | 'leading';

export type OuaSignalDecision = {
    /** Phase AFTER this observation. */
    phase: OuaSignalPhase;
    /** 'buy' = the side is eligible for exactly ONE purchase on this tick. */
    action: 'none' | 'buy';
    /** Human-readable reason — surfaced verbatim in the Automation card. */
    reason: string;
    /** Retest declines counted in the current attempt (0–2). */
    declines: number;
    /** The tick this decision was made for. */
    tickId: number;
};

export type OuaSignalStatus = {
    side: OuaSide;
    phase: OuaSignalPhase;
    relation: OuaSignalRelation;
    declines: number;
    reason: string;
    primaryPercent: number | null;
    oppositePercent: number | null;
    lastActionTickId: number | null;
    updatedAt: number;
};

export type OuaSignalObservation = {
    /** Monotonic unique tick identity (the snapshot revision). */
    tickId: number;
    /** This side's distribution gate on the CURRENT complete sample. */
    qualified: boolean;
    /** Sample completeness — an incomplete/stale sample never trades. */
    ready: boolean;
    /** This side's own data-histogram count (Over data / Under data). */
    primaryCount: number;
    /** The opposite side's data-histogram count (same sample). */
    oppositeCount: number;
    sampleSize: number;
    /** Equality tolerance in percentage points (0 = exact counts). */
    tolerancePercent: number;
};

/** One market's scanner row — qualification for the enabled side(s). */
export type OuaScannerResult = {
    symbol: string;
    displayName: string;
    /** True when at least one ENABLED side's mandatory gate passes. */
    qualifies: boolean;
    over: OuaSideQualification | null;
    under: OuaSideQualification | null;
    /** The qualifying side's ranking basis (stronger side when both). */
    rankBasisWorst: number;
    rankBasisAverage: number;
    /** True when the ranking side also passes its bonus digit. */
    rankBasisBonus: boolean;
    /** The ranking side's bonus-digit percentage (monitor row basis). */
    rankBasisBonusPercentage: number;
    sampleSize: number;
    requiredSampleSize: number;
    ready: boolean;
    revision: number;
    updatedAt: number;
};

// ───────────── Constants + normalizers ─────────────

export const OUA_THRESHOLD_DEFAULT = 9.8;
export const OUA_THRESHOLD_MIN = 1;
export const OUA_THRESHOLD_MAX = 25;

/** Equality tolerance in percentage points. Default 0 = exact integer
 * count comparison (both series share one sample/denominator). */
export const OUA_EQUALITY_TOLERANCE_DEFAULT = 0;
export const OUA_EQUALITY_TOLERANCE_MIN = 0;
export const OUA_EQUALITY_TOLERANCE_MAX = 5;

/** Maximum retest declines before the attempt is invalidated. */
export const OUA_MAX_RETEST_DECLINES = 2;

// Purchase/data barrier defaults — the user's strategy identity.
export const OUA_OVER_PREDICTION_DEFAULT = 3;
export const OUA_UNDER_PREDICTION_DEFAULT = 6;
export const OUA_OVER_DATA_BARRIER_DEFAULT = 6;
export const OUA_UNDER_DATA_BARRIER_DEFAULT = 3;

// Deriv DIGITOVER / DIGITUNDER accepted barrier ranges (the same clamps
// the lab's Over + Under hedging uses: DIGITOVER 0–8, DIGITUNDER 1–9).
export const clampOuaOverBarrier = (value: number): number =>
    Math.min(8, Math.max(0, Math.round(value)));
export const clampOuaUnderBarrier = (value: number): number =>
    Math.min(9, Math.max(1, Math.round(value)));

export const normalizeOuaThreshold = (value: unknown): number => {
    const numeric = Number(value);
    const source = Number.isFinite(numeric) ? numeric : OUA_THRESHOLD_DEFAULT;
    const clamped = Math.min(OUA_THRESHOLD_MAX, Math.max(OUA_THRESHOLD_MIN, source));
    return Math.round(clamped * 100) / 100;
};

export const normalizeOuaEqualityTolerance = (value: unknown): number => {
    const numeric = Number(value);
    const source = Number.isFinite(numeric) ? numeric : OUA_EQUALITY_TOLERANCE_DEFAULT;
    const clamped = Math.min(OUA_EQUALITY_TOLERANCE_MAX, Math.max(OUA_EQUALITY_TOLERANCE_MIN, source));
    return Math.round(clamped * 100) / 100;
};

export const normalizeOuaMarketSelection = (value: unknown): Record<string, boolean> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .filter(([symbol]) => /^[A-Za-z0-9_.:-]{1,64}$/.test(symbol))
            .map(([symbol, enabled]) => [symbol, enabled !== false]),
    );
};

export const getOuaMarketGroup = (market: Record<string, unknown>): string => {
    const group = getAutoMarketGroup(market);
    return group === 'continuous_indices' && isOneSecondContinuousIndex(market)
        ? 'include_1s_indices'
        : group;
};

/** A market enters the automation scanner only when its group AND its
 * symbol are both selected in the tool's monitor settings. */
export const isOuaScannerMarketEnabled = (
    market: Record<string, unknown>,
    marketGroups: Record<string, boolean>,
    marketSelections: Record<string, boolean>,
): boolean => {
    const group = getOuaMarketGroup(market);
    const symbol = String(market.underlying_symbol || market.symbol || market.symbol_code || '');
    return Boolean(group && marketGroups[group] !== false && symbol && marketSelections[symbol] !== false);
};

// ───────────── Distribution snapshot helpers ─────────────

export const createOuaDistributionFromCounts = (
    countsInput: number[],
    sampleSizeInput: number,
    requiredSampleSizeInput: number,
    revision = 0,
    updatedAt = Date.now(),
    hasFreshLiveTick = false,
): OuaDistributionSnapshot => {
    const counts = Array.from({ length: 10 }, (_, digit) => Math.max(0, Math.round(Number(countsInput[digit]) || 0)));
    const sampleSize = Math.max(0, Math.round(Number(sampleSizeInput) || 0));
    const requiredSampleSize = Math.max(1, Math.round(Number(requiredSampleSizeInput) || 1));
    const percentages = counts.map(count => (sampleSize > 0 ? (count * 100) / sampleSize : 0));
    return {
        counts,
        percentages,
        sampleSize,
        requiredSampleSize,
        revision,
        updatedAt,
        ready:
            hasFreshLiveTick &&
            sampleSize === requiredSampleSize &&
            counts.reduce((sum, count) => sum + count, 0) === sampleSize,
    };
};

/** Sliding-window digit append — O(1) per tick, bounded memory. */
export const appendOuaDigit = (
    digits: number[],
    counts: number[],
    digit: number,
    requiredSampleSize: number,
): void => {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) return;
    digits.push(digit);
    counts[digit] += 1;
    while (digits.length > requiredSampleSize) {
        const removed = digits.shift();
        if (removed !== undefined) counts[removed] = Math.max(0, counts[removed] - 1);
    }
};

// ───────────── Distribution gate ─────────────

/** Losing digits of a purchase prediction — Over B: 0…B, Under B: B…9. */
export const deriveOuaLosingDigits = (side: OuaSide, purchaseBarrier: number): number[] => {
    const barrier = Math.min(9, Math.max(0, Math.round(purchaseBarrier)));
    if (side === 'over') {
        const digits: number[] = [];
        for (let digit = 0; digit <= barrier; digit += 1) digits.push(digit);
        return digits;
    }
    const digits: number[] = [];
    for (let digit = barrier; digit <= 9; digit += 1) digits.push(digit);
    return digits;
};

/** Optional quality-bonus digit — Over → B+1, Under → B−1 (null outside 0–9). */
export const ouaBonusDigit = (side: OuaSide, purchaseBarrier: number): number | null => {
    const bonus = side === 'over' ? purchaseBarrier + 1 : purchaseBarrier - 1;
    return Number.isInteger(bonus) && bonus >= 0 && bonus <= 9 ? bonus : null;
};

/**
 * Evaluate ONE side's mandatory distribution gate on a snapshot.
 * Strictly-below semantics: a digit at exactly the threshold FAILS
 * (9.8 with threshold 9.8 is NOT below 9.8). Incomplete/stale samples
 * never qualify.
 */
export const evaluateOuaSideQualification = (
    side: OuaSide,
    purchaseBarrier: number,
    snapshot: OuaDistributionSnapshot,
    thresholdInput: number,
): OuaSideQualification => {
    const threshold = normalizeOuaThreshold(thresholdInput);
    const barrier = side === 'over' ? clampOuaOverBarrier(purchaseBarrier) : clampOuaUnderBarrier(purchaseBarrier);
    const digits = deriveOuaLosingDigits(side, barrier);
    const percentages = snapshot.percentages.length === 10 ? snapshot.percentages : new Array(10).fill(0);
    const digitPercentages = digits.map(digit => percentages[digit]);
    const bonusDigit = ouaBonusDigit(side, barrier);
    const bonusPercentage = bonusDigit === null ? Number.POSITIVE_INFINITY : percentages[bonusDigit];
    // Mandatory gate: ready sample AND every losing digit strictly below.
    const qualified = snapshot.ready && digitPercentages.every(percentage => percentage < threshold);
    const bonus = qualified && bonusDigit !== null && bonusPercentage < threshold;
    return {
        side,
        purchaseBarrier: barrier,
        digits,
        qualified,
        bonusDigit,
        bonus,
        digitPercentages,
        bonusPercentage: Number.isFinite(bonusPercentage) ? bonusPercentage : 0,
        worstPercentage: digitPercentages.length ? Math.max(...digitPercentages) : 0,
        averagePercentage: digitPercentages.length
            ? digitPercentages.reduce((sum, percentage) => sum + percentage, 0) / digitPercentages.length
            : 0,
    };
};

// ───────────── Histogram series ─────────────

/**
 * The two comparable data series from ONE rolling sample:
 *   overPercent  — share of digits STRICTLY greater than the Over data
 *                  barrier (repo "Over X" semantics; Over 6 → digits 7,8,9).
 *   underPercent — share of digits STRICTLY less than the Under data
 *                  barrier (Under 3 → digits 0,1,2).
 * Same market, same window, same denominator — null when the sample is
 * empty (the caller shows the stale/insufficient-data state instead of a
 * misleading percentage).
 */
export const computeOuaHistogramSeries = (
    snapshot: OuaDistributionSnapshot,
    overDataBarrier: number,
    underDataBarrier: number,
): OuaHistogramSeries | null => {
    const sampleSize = snapshot.counts.reduce((sum, count) => sum + count, 0);
    if (!sampleSize) return null;
    const overBarrier = clampOuaOverBarrier(overDataBarrier);
    const underBarrier = clampOuaUnderBarrier(underDataBarrier);
    let overCount = 0;
    let underCount = 0;
    snapshot.counts.forEach((count, digit) => {
        if (digit > overBarrier) overCount += count;
        if (digit < underBarrier) underCount += count;
    });
    return {
        sampleSize,
        overPercent: (overCount * 100) / sampleSize,
        underPercent: (underCount * 100) / sampleSize,
        overCount,
        underCount,
    };
};

// ───────────── Intra-histogram side comparison (addendum) ─────────────

/**
 * THE AUTHORITATIVE PER-SIDE COMPARISON — "Independent Intra-Histogram
 * Comparison". BOTH series of a side's signal are computed from ONE
 * market's snapshot: the side's OWN Major Histogram section.
 *
 *   Over side  → primary = the Over data series (digits > Over barrier),
 *                opposite = the paired Under data series (digits < Under
 *                barrier), BOTH from the Over side's market sample.
 *   Under side → primary = the Under data series (digits < Under
 *                barrier), opposite = the paired Over data series
 *                (digits > Over barrier), BOTH from the Under side's
 *                market sample.
 *
 * The two series always share one market, one tick window and one
 * denominator, so equality is exact integer-count equality. The opposite
 * side's Major Histogram (a different market in Both mode) NEVER
 * participates, and the Confirmation Histogram is never a comparison
 * source. Returns null on an empty sample (the caller shows the
 * stale/insufficient state instead of a fabricated comparison).
 */
export type OuaSideComparison = {
    side: OuaSide;
    sampleSize: number;
    /** The side's own data-histogram count (Over data / Under data). */
    primaryCount: number;
    /** The paired opposite data-histogram count — SAME market, SAME window. */
    oppositeCount: number;
    primaryPercent: number;
    oppositePercent: number;
    primaryDirection: OuaSide;
    oppositeDirection: OuaSide;
    primaryBarrier: number;
    oppositeBarrier: number;
};

export const computeOuaSideComparison = (
    side: OuaSide,
    snapshot: OuaDistributionSnapshot,
    overDataBarrier: number,
    underDataBarrier: number
): OuaSideComparison | null => {
    const series = computeOuaHistogramSeries(snapshot, overDataBarrier, underDataBarrier);
    if (!series) return null;
    const overBarrier = clampOuaOverBarrier(overDataBarrier);
    const underBarrier = clampOuaUnderBarrier(underDataBarrier);
    return side === 'over'
        ? {
              side,
              sampleSize: series.sampleSize,
              primaryCount: series.overCount,
              oppositeCount: series.underCount,
              primaryPercent: series.overPercent,
              oppositePercent: series.underPercent,
              primaryDirection: 'over',
              oppositeDirection: 'under',
              primaryBarrier: overBarrier,
              oppositeBarrier: underBarrier,
          }
        : {
              side,
              sampleSize: series.sampleSize,
              primaryCount: series.underCount,
              oppositeCount: series.overCount,
              primaryPercent: series.underPercent,
              oppositePercent: series.overPercent,
              primaryDirection: 'under',
              oppositeDirection: 'over',
              primaryBarrier: underBarrier,
              oppositeBarrier: overBarrier,
          };
};

// ───────────── Signal state machine ─────────────

const relationOf = (primaryCount: number, oppositeCount: number, sampleSize: number, tolerancePercent: number): OuaSignalRelation => {
    if (sampleSize <= 0) return 'below';
    const differencePercent = ((primaryCount - oppositeCount) * 100) / sampleSize;
    if (Math.abs(differencePercent) <= tolerancePercent + 1e-9) return 'equal';
    return differencePercent > 0 ? 'leading' : 'below';
};

const phaseLabel = (phase: OuaSignalPhase): string => {
    switch (phase) {
        case 'WAIT_DISTRIBUTION': return 'Waiting for eligible distribution';
        case 'WAIT_EQUALITY_CROSS': return 'Waiting for rising equality';
        case 'EQUALITY_READY': return 'Equal — entry ready';
        case 'LEADING_WAIT_RETEST': return 'Leading — waiting for retest';
        case 'RETEST_DECLINE_1': return 'Retest decline 1';
        case 'RETEST_DECLINE_2': return 'Retest decline 2';
    }
};

export const describeOuaPhase = (phase: OuaSignalPhase): string => phaseLabel(phase);

/**
 * Deterministic per-side signal machine. Pure transition logic — every
 * observe() call processes exactly one FRESH, ordered tick of the active
 * market and returns the decision for that tick. All numeric direction
 * detection works on integer counts of the shared sample, so no
 * floating-point noise can manufacture a rise/decline.
 */
export class OuaSignalStateMachine {
    readonly side: OuaSide;
    private phase: OuaSignalPhase = 'WAIT_DISTRIBUTION';
    private declines = 0;
    private reason = 'Waiting for eligible distribution';
    private prevPrimaryCount: number | null = null;
    private lastActionTickId: number | null = null;
    private lastTickId = Number.NEGATIVE_INFINITY;
    private lastRelation: OuaSignalRelation | null = null;
    private lastPrimaryPercent: number | null = null;
    private lastOppositePercent: number | null = null;
    private updatedAt = 0;

    constructor(side: OuaSide) {
        this.side = side;
    }

    reset(reason = 'Reset — a new valid setup must form'): void {
        this.phase = 'WAIT_DISTRIBUTION';
        this.declines = 0;
        this.reason = reason;
        this.prevPrimaryCount = null;
        this.lastRelation = null;
        // Keep lastActionTickId — a reset must never re-arm the SAME tick
        // that already produced an action (one action per tick).
    }

    status(): OuaSignalStatus {
        return {
            side: this.side,
            phase: this.phase,
            relation: this.lastRelation ?? 'below',
            declines: this.declines,
            reason: this.reason,
            primaryPercent: this.lastPrimaryPercent,
            oppositePercent: this.lastOppositePercent,
            lastActionTickId: this.lastActionTickId,
            updatedAt: this.updatedAt,
        };
    }

    observe(observation: OuaSignalObservation): OuaSignalDecision {
        const {
            tickId,
            qualified,
            ready,
            primaryCount,
            oppositeCount,
            sampleSize,
            tolerancePercent,
        } = observation;
        const primaryPercent = sampleSize > 0 ? (primaryCount * 100) / sampleSize : 0;
        const oppositePercent = sampleSize > 0 ? (oppositeCount * 100) / sampleSize : 0;
        this.lastPrimaryPercent = primaryPercent;
        this.lastOppositePercent = oppositePercent;
        this.updatedAt = Date.now();
        // Duplicate tick (same id) — never reprocess, never re-act.
        if (Number.isFinite(tickId) && tickId <= this.lastTickId) {
            return this.decision('none', 'Duplicate tick ignored');
        }
        this.lastTickId = tickId;
        const relation = relationOf(primaryCount, oppositeCount, sampleSize, tolerancePercent);
        const previousRelation = this.lastRelation;
        this.lastRelation = relation;
        const primaryDeclined = this.prevPrimaryCount !== null && primaryCount < this.prevPrimaryCount;
        const primaryRose = this.prevPrimaryCount !== null && primaryCount > this.prevPrimaryCount;
        this.prevPrimaryCount = primaryCount;

        // Gate first — an ineligible or incomplete sample blocks everything
        // and fully re-arms the side (fresh setup when it requalifies).
        if (!ready || !qualified) {
            this.phase = 'WAIT_DISTRIBUTION';
            this.declines = 0;
            this.reason = !ready
                ? 'Warming up — sample incomplete or stale'
                : 'Distribution gate failed — waiting for eligible digits';
            return this.decision('none', this.reason);
        }

        switch (this.phase) {
            case 'WAIT_DISTRIBUTION': {
                // Qualified now. An observed below→equal/lead crossing or a
                // later valid retest arms the side — and so does the
                // equality condition ITSELF: genuine numerical equality on
                // a fresh, qualified, ready sample IS the §5-A entry
                // condition ("Primary histogram reaches exact equality →
                // entry authorization"). A session that starts — or a
                // machine that re-arms — while the series are already
                // equal must execute, not wait for a rise that happened
                // before anyone was watching.
                if (relation === 'below') {
                    this.phase = 'WAIT_EQUALITY_CROSS';
                    this.reason = 'Qualified — watching the histogram rise toward equality';
                } else if (relation === 'equal') {
                    this.phase = 'EQUALITY_READY';
                    this.reason = 'Qualified and at numerical equality — entry eligible';
                    return this.emitBuy();
                } else {
                    this.phase = 'LEADING_WAIT_RETEST';
                    this.declines = 0;
                    this.reason = 'Qualified but already leading — retest gate enforced';
                }
                return this.decision('none', this.reason);
            }
            case 'WAIT_EQUALITY_CROSS': {
                if (relation === 'below') {
                    this.reason = 'Below the opposite series — waiting for the rise into equality';
                    return this.decision('none', this.reason);
                }
                // relation is equal or leading.
                if (previousRelation === 'below') {
                    // A REAL crossing observed on a fresh tick — first entry
                    // (a jump straight past equality counts as the cross).
                    this.phase = 'EQUALITY_READY';
                    this.reason = relation === 'equal'
                        ? 'Rose into equality — first entry eligible'
                        : 'Crossed above the opposite series — first entry eligible';
                    return this.emitBuy();
                }
                if (relation === 'leading') {
                    // Leading without an observed rise from below (startup
                    // or a rise from equality) — the retest gate applies.
                    this.phase = 'LEADING_WAIT_RETEST';
                    this.declines = 0;
                    this.reason = 'Leading — retest gate enforced before the next entry';
                    return this.decision('none', this.reason);
                }
                // Persistent equality (startup or a re-arm after reset):
                // the equality condition is met on THIS fresh, qualified
                // sample — authorize the entry (master prompt TEST 5/6).
                this.phase = 'EQUALITY_READY';
                this.reason = 'At numerical equality on a fresh qualified sample — entry eligible';
                return this.emitBuy();
            }
            case 'EQUALITY_READY': {
                if (relation === 'below') {
                    this.phase = 'WAIT_EQUALITY_CROSS';
                    this.declines = 0;
                    this.reason = 'Dropped below the opposite series — re-armed for a new crossing';
                    return this.decision('none', this.reason);
                }
                if (relation === 'leading') {
                    this.phase = 'LEADING_WAIT_RETEST';
                    this.declines = 0;
                    this.reason = 'Now leading — waiting for 1–2 declines and a rebound';
                    return this.decision('none', this.reason);
                }
                // Equality holding on a fresh tick — follow-on entry,
                // subject to the lab's in-flight lock and trade settings.
                this.reason = 'Equality holding — follow-on entry eligible';
                return this.emitBuy();
            }
            case 'LEADING_WAIT_RETEST': {
                if (relation === 'below') {
                    this.phase = 'WAIT_EQUALITY_CROSS';
                    this.declines = 0;
                    this.reason = 'Lost dominance — re-armed for a new crossing';
                    return this.decision('none', this.reason);
                }
                if (primaryDeclined) {
                    this.phase = 'RETEST_DECLINE_1';
                    this.declines = 1;
                    this.reason = 'Retest decline 1 — waiting for the rebound';
                    return this.decision('none', this.reason);
                }
                this.reason = 'Leading — waiting for the first decline of the retest';
                return this.decision('none', this.reason);
            }
            case 'RETEST_DECLINE_1': {
                if (relation === 'below') {
                    this.phase = 'WAIT_EQUALITY_CROSS';
                    this.declines = 0;
                    this.reason = 'Lost dominance during retest — re-armed';
                    return this.decision('none', this.reason);
                }
                if (primaryDeclined) {
                    this.phase = 'RETEST_DECLINE_2';
                    this.declines = 2;
                    this.reason = 'Retest decline 2 — one rebound may qualify';
                    return this.decision('none', this.reason);
                }
                if (primaryRose) {
                    this.phase = 'EQUALITY_READY';
                    this.reason = 'Rebound confirmed after 1 decline — entry eligible';
                    return this.emitBuy();
                }
                this.reason = 'Retest decline 1 held — waiting for the rebound';
                return this.decision('none', this.reason);
            }
            case 'RETEST_DECLINE_2': {
                if (relation === 'below') {
                    this.phase = 'WAIT_EQUALITY_CROSS';
                    this.declines = 0;
                    this.reason = 'Lost dominance during retest — re-armed';
                    return this.decision('none', this.reason);
                }
                if (primaryDeclined) {
                    // THIRD decline — the retest attempt is invalidated; a
                    // brand-new setup (future rise into equality) is needed.
                    this.phase = 'WAIT_EQUALITY_CROSS';
                    this.declines = 0;
                    this.reason = 'Third decline — retest invalidated, waiting for a new setup';
                    return this.decision('none', this.reason);
                }
                if (primaryRose) {
                    this.phase = 'EQUALITY_READY';
                    this.reason = 'Rebound confirmed after 2 declines — entry eligible';
                    return this.emitBuy();
                }
                this.reason = 'Retest decline 2 held — waiting for the rebound';
                return this.decision('none', this.reason);
            }
        }
    }

    private emitBuy(): OuaSignalDecision {
        // One action per tick — the lab re-checks freshness, the in-flight
        // lock and every trade-setting gate before purchasing.
        if (this.lastActionTickId === this.lastTickId) {
            return this.decision('none', 'Already acted on this tick');
        }
        this.lastActionTickId = this.lastTickId;
        return this.decision('buy', this.reason);
    }

    private decision(action: 'none' | 'buy', reason: string): OuaSignalDecision {
        return {
            phase: this.phase,
            action,
            reason,
            declines: this.declines,
            tickId: this.lastTickId,
        };
    }
}

// ───────────── Both-mode conflict resolution ─────────────

export type OuaConflictCandidate = {
    side: OuaSide;
    /** The side's own data-histogram count on the deciding tick. */
    primaryCount: number;
    /** The opposite side's data-histogram count on the deciding tick. */
    oppositeCount: number;
    sampleSize: number;
};

/**
 * Deterministic Both-mode conflict resolution — applies ONLY when both
 * sides are actionable on the SAME market's SAME tick (one shared
 * stream): the side whose data histogram leads its opposite series by
 * the larger margin (percentage points — the strongest normalized
 * eligible signal) wins. An exact tie resolves to the Over side (the
 * left histogram). Returns exactly ONE side — a shared market never
 * submits two opposing orders on one tick. Lanes on DIFFERENT markets
 * are fully independent and NEVER pass through this function.
 */
export const resolveOuaBothConflict = (candidates: OuaConflictCandidate[]): OuaSide | null => {
    if (!candidates.length) return null;
    if (candidates.length === 1) return candidates[0].side;
    const marginPercent = (candidate: OuaConflictCandidate): number =>
        candidate.sampleSize > 0
            ? ((candidate.primaryCount - candidate.oppositeCount) * 100) / candidate.sampleSize
            : 0;
    const ranked = [...candidates].sort((left, right) => {
        const difference = marginPercent(right) - marginPercent(left);
        if (Math.abs(difference) > 1e-9) return difference;
        // Stable documented tie-break — the Over (left) side wins.
        return left.side === 'over' ? -1 : 1;
    });
    return ranked[0].side;
};

// ───────────── Scanner ranking ─────────────

/**
 * Build one market's scanner row from its live snapshot. `enabledSides`
 * restricts qualification to the tool's active side(s) — single-side
 * mode evaluates only the selected side; Both mode qualifies a market
 * when AT LEAST ONE side passes (the bot then trades only the side whose
 * complete signal is valid).
 */
export const buildOuaScannerResult = (
    symbol: string,
    displayName: string,
    snapshot: OuaDistributionSnapshot,
    overPurchaseBarrier: number,
    underPurchaseBarrier: number,
    threshold: number,
    enabledSides: OuaSide[],
    revision = snapshot.revision,
    updatedAt = snapshot.updatedAt,
): OuaScannerResult => {
    const sides: OuaSide[] = enabledSides.includes('over') || enabledSides.includes('under')
        ? enabledSides
        : ['over'];
    const over = sides.includes('over')
        ? evaluateOuaSideQualification('over', overPurchaseBarrier, snapshot, threshold)
        : null;
    const under = sides.includes('under')
        ? evaluateOuaSideQualification('under', underPurchaseBarrier, snapshot, threshold)
        : null;
    const qualifying = [over, under].filter((side): side is OuaSideQualification => Boolean(side?.qualified));
    // Ranking basis: the qualifying side's own metrics; when both sides
    // qualify, the STRONGER side (lower worst mandatory percentage).
    const basis = qualifying.length
        ? qualifying.reduce((best, current) => (current.worstPercentage < best.worstPercentage ? current : best))
        : over ?? under ?? evaluateOuaSideQualification('over', overPurchaseBarrier, snapshot, threshold);
    return {
        symbol,
        displayName,
        qualifies: qualifying.length > 0,
        over,
        under,
        rankBasisWorst: basis.worstPercentage,
        rankBasisAverage: basis.averagePercentage,
        rankBasisBonus: basis.bonus,
        rankBasisBonusPercentage: basis.bonusPercentage,
        sampleSize: snapshot.sampleSize,
        requiredSampleSize: snapshot.requiredSampleSize,
        ready: snapshot.ready,
        revision,
        updatedAt,
    };
};

/**
 * Deterministic candidate ranking:
 *   1. Qualified markets first (mandatory gate).
 *   2. Bonus-digit gate next (quality preference — never a gate).
 *   3. Strength: lower worst mandatory percentage, then lower average.
 *   4. Freshness (higher revision), then alphabetical symbol.
 * The ACTIVE market is sticky while it still qualifies — this ranking
 * only chooses a NEW candidate.
 */
export const sortOuaScannerResults = (results: OuaScannerResult[]): OuaScannerResult[] =>
    [...results].sort(
        (left, right) =>
            Number(right.qualifies) - Number(left.qualifies) ||
            Number(right.rankBasisBonus) - Number(left.rankBasisBonus) ||
            left.rankBasisWorst - right.rankBasisWorst ||
            left.rankBasisAverage - right.rankBasisAverage ||
            right.revision - left.revision ||
            left.symbol.localeCompare(right.symbol),
    );

/** Human summary of the tool's strategy identity (Automation card hint). */
export const describeOuaStrategy = (params: {
    bothEnabled: boolean;
    overPrediction: number;
    underPrediction: number;
    overDataBarrier: number;
    underDataBarrier: number;
    threshold: number;
    tolerancePercent: number;
    singleSide: OuaSide;
}): string => {
    const { bothEnabled, overPrediction, underPrediction, overDataBarrier, underDataBarrier, threshold, tolerancePercent, singleSide } = params;
    const sideText = bothEnabled
        ? `Both sides are hunted independently: buy Over ${overPrediction} (qualified by Over ${overDataBarrier} data) and buy Under ${underPrediction} (qualified by Under ${underDataBarrier} data). Each side keeps its own market assignment — the same symbol or two different symbols — and each side's signal, stake progression and settlement are evaluated independently, subject to the tool's shared risk limits. Both sides may purchase on their own qualifying markets; only a shared market's same tick is resolved to the stronger side.`
        : `Single-side mode: only the ${singleSide === 'over' ? 'Over' : 'Under'} side is hunted.`;
    return (
        `Mandatory digit gate first — every losing digit of the purchase prediction must sit strictly below ${threshold.toFixed(2)}% ` +
        `(Over ${overPrediction}: digits 0–${overPrediction}; Under ${underPrediction}: digits ${underPrediction}–9). ` +
        `The bot then waits for the data histogram to rise into equality${tolerancePercent > 0 ? ` (±${tolerancePercent.toFixed(2)} pp)` : ' (exact counts)'} ` +
        `and re-arms behind 1–2 declines plus a rebound while leading. ${sideText}`
    );
};

// ───────────── Per-side market binding (subscription follows qualification) ─────────────

/**
 * Resolve ONE side's desired market binding — the subscription decision
 * the sticky auto-arm effect applies on every scanner publish (both
 * enabled sides in Both mode, the monitored side in single-side mode).
 *
 * SUBSCRIPTION FOLLOWS QUALIFICATION in EVERY session state; only
 * EXECUTION waits for Start:
 *  1. Assigned market still meets THIS side's percentage distribution
 *     (every losing digit of the purchase prediction strictly below the
 *     threshold — Over 3 → digits 0–3 with 4 as the quality bonus;
 *     Under 6 → digits 6–9 with 5 as the quality bonus) → STICKY: keep
 *     it subscribed. Never switch away merely because another market
 *     ranks higher.
 *  2. Assigned market has DRIFTED from those conditions → switch to the
 *     strongest market qualifying for THIS side the moment one exists
 *     (scanner order: qualified, then bonus-digit strength, then lower
 *     worst mandatory percentage) — immediately, whether the session is
 *     running or not. Only the side whose OWN purchase is executing
 *     defers its switch (settlement integrity); with no qualifying
 *     candidate the side keeps WATCHING its current market until one
 *     appears.
 *  3. No assignment yet → the user's central market is honored ONLY
 *     while it qualifies for THIS side; an unqualified default market is
 *     never locked over a qualifying one. Otherwise the strongest
 *     side-qualified market; else the central market as an honest
 *     watch-only placeholder (if scanned); else the best any-side
 *     qualified market; else the first scanned market.
 *
 * Returns the symbol to bind, or null when the current binding must stay
 * untouched (sticky / deferred / watch-only-with-no-candidate).
 */
export const resolveOuaSideMarketTarget = (params: {
    side: OuaSide;
    /** The side's currently assigned symbol (null = none yet). */
    assigned: string | null;
    /** Whether the assigned market qualifies for THIS side right now. */
    assignedQualified: boolean;
    /** The user's central/chart market selection (may be null). */
    central: string | null;
    /** Whether the central market is among the scanner's results. */
    centralScanned: boolean;
    /** Whether the central market qualifies for THIS side right now. */
    centralQualified: boolean;
    /** Best scanner result qualifying for THIS side (sorted, best first). */
    topSideQualified: string | null;
    /** Best scanner result qualifying for EITHER side (sorted). */
    topAnyQualified: string | null;
    /** First scanned market (last-resort watch-only placeholder). */
    firstScanned: string | null;
    /** True while THIS side's own purchase is in flight / settling. */
    switchDeferred: boolean;
}): string | null => {
    const { assigned, assignedQualified, central, centralScanned, centralQualified, topSideQualified, topAnyQualified, firstScanned, switchDeferred } = params;
    if (assigned) {
        if (assignedQualified) return null; // STICKY — subscribed while it still qualifies.
        if (switchDeferred) return null; // this lane's own purchase is executing.
        // Drifted: the next qualified market (or keep watching).
        return topSideQualified && topSideQualified !== assigned ? topSideQualified : null;
    }
    if (centralQualified && central) return central;
    if (topSideQualified) return topSideQualified;
    if (central && centralScanned) return central;
    return topAnyQualified ?? firstScanned ?? null;
};

/**
 * Route a MANUAL live-ranking row click to the side(s) whose data the
 * clicked market should drive (Both mode: an Over-qualified market feeds
 * the Over panels only, an Under-qualified market the Under panels only;
 * a market qualifying for both feeds both). Single-side mode: only the
 * monitored side, and only when the clicked market qualifies for it.
 *
 * Returns the sides to rebind. An EMPTY array means the clicked market
 * qualifies for NO enabled side — an inspection-only click: the central
 * chart may follow it, but NO side assignment changes, so the automatic
 * subscribe/unsubscribe behavior remains intact (the auto-binding
 * resolver keeps owning every side's market).
 */
export const resolveOuaManualClickSides = (params: {
    bothEnabled: boolean;
    singleSide: OuaSide;
    overQualified: boolean;
    underQualified: boolean;
}): OuaSide[] => {
    const { bothEnabled, singleSide, overQualified, underQualified } = params;
    if (bothEnabled) {
        const routes: OuaSide[] = [];
        if (overQualified) routes.push('over');
        if (underQualified) routes.push('under');
        return routes;
    }
    return (singleSide === 'over' ? overQualified : underQualified) ? [singleSide] : [];
};

// ───────────── Per-lane execution identity ─────────────

/** The immutable execution-lane identity of an Over & Under Automation
 * purchase: `(side, symbol)`. Money-management progression is keyed by
 * this lane — a loss on one market advances ONLY that (side, market)
 * lane's stake; the other side and every other market keep their own
 * progression. A late settlement always updates the lane the contract
 * was purchased on, even after the scanner switched the displayed
 * active market. */
export const ouaLaneKey = (side: OuaSide, symbol: string): string => `${side}:${symbol}`;

/** Map the automation scanner's live results into the Auto Market
 * Monitor's ranking-row shape so the tool's monitor renders the REAL
 * eligibility the automation trades on (derived losing digits — not the
 * fixed Strong Over/Under digit sets). `assignments` marks the symbol
 * currently assigned to each side; `groupNamesBySymbol` supplies the
 * monitor's group labels. Rows keep the scanner's deterministic order —
 * rank is the position in that order. */
export const buildOuaMonitorRows = (
    results: OuaScannerResult[],
    assignments: { over: string | null; under: string | null },
    groupNamesBySymbol: Record<string, { group: string; groupName: string }>,
): AutoMarketMonitorRow[] =>
    results.map((result, index) => {
        const info = groupNamesBySymbol[result.symbol];
        const overQualified = result.over?.qualified === true;
        const underQualified = result.under?.qualified === true;
        const assignedOver = assignments.over === result.symbol;
        const assignedUnder = assignments.under === result.symbol;
        return {
            symbol: result.symbol,
            displayName: result.displayName,
            group: info?.group || '',
            groupName: info?.groupName || '',
            qualifies: result.qualifies,
            side: overQualified && underQualified ? 'both' : overQualified ? 'over' : underQualified ? 'under' : null,
            additionalSide: result.over?.bonus && result.under?.bonus
                ? 'both'
                : result.over?.bonus
                    ? 'over'
                    : result.under?.bonus
                        ? 'under'
                        : null,
            overPercentages: result.over?.digitPercentages ?? [],
            underPercentages: result.under?.digitPercentages ?? [],
            over4Percentage: result.over?.bonusPercentage ?? 0,
            under5Percentage: result.under?.bonusPercentage ?? 0,
            overAdditional: result.over?.bonus === true,
            underAdditional: result.under?.bonus === true,
            rankBasisWorst: result.rankBasisWorst,
            rankBasisAverage: result.rankBasisAverage,
            rankBasisAdditional: result.rankBasisBonusPercentage,
            rank: index + 1,
            sampleSize: result.sampleSize,
            requiredSampleSize: result.requiredSampleSize,
            revision: result.revision,
            updatedAt: result.updatedAt,
            subscribed: result.ready,
            // The automation-scanner extension of the row: which side(s)
            // this market is currently ASSIGNED to (over / under / both).
            ...(assignedOver || assignedUnder
                ? { automationAssignment: (assignedOver && assignedUnder ? 'both' : assignedOver ? 'over' : 'under') as AutoMarketMonitorSide }
                : {}),
        };
    });

// ───────────── Lane execution + handoff validation (subscription repair) ─────────────

/**
 * Whether ONE side's market switch is deferred because THAT side's own
 * purchase is executing (in flight or awaiting its settlement). The two
 * lanes are independent: a purchase on one lane must never starve the
 * other lane's scanner-driven market re-binding — settlement tracking is
 * contract-id based (the execution lane is captured at purchase time), so
 * the lane that is NOT executing can always switch to a newly qualified
 * market without endangering any open contract. `lastPurchasedSide` is
 * the side fireTrade recorded for the CURRENT in-flight/pending purchase;
 * when no purchase is executing (`executionBusy` false) nothing defers.
 */
export const isOuaLaneSwitchDeferred = (
    side: OuaSide,
    executionBusy: boolean,
    lastPurchasedSide: OuaSide | null,
): boolean => executionBusy && lastPurchasedSide === side;

/**
 * Fire-time revalidation of ONE lane (a machine handoff about to be
 * consumed, or a back-to-back continuation): the assigned market must
 * still be READY (complete live sample), FRESHLY ticking (within the
 * live-tick age window — a stale or disconnected feed never fabricates a
 * purchase) and QUALIFIED for the side's purchase prediction under the
 * configured threshold. Used identically by both entry paths so a handoff
 * that waited for the serial engine is held to exactly the same market
 * validity standard as a back-to-back continuation.
 */
export const isOuaLaneExecutionValid = (params: {
    side: OuaSide;
    purchaseBarrier: number;
    snapshot: OuaDistributionSnapshot;
    threshold: number;
    lastTickAt: number | null;
    now: number;
    maxTickAgeMs: number;
}): boolean => {
    const { side, purchaseBarrier, snapshot, threshold, lastTickAt, now, maxTickAgeMs } = params;
    if (!snapshot.ready) return false;
    if (lastTickAt === null || now - lastTickAt > maxTickAgeMs) return false;
    return evaluateOuaSideQualification(side, purchaseBarrier, snapshot, threshold).qualified;
};

// ───────────── Histogram panel windows + visual selectors ─────────────

/** One choice of the FULL 18-option catalog (Over 0–8, Under 9–1) —
 * a visual inspection selector's value on any histogram panel. */
export type OuaHistogramOption = { direction: OuaSide; barrier: number };

/** Validate a stored/edited catalog choice. Out-of-range or malformed
 * values resolve to null (the untouched default), never to a silently
 * normalized different barrier. Over 0–8 and Under 1–9 only. */
export const normalizeOuaHistogramOption = (value: unknown): OuaHistogramOption | null => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const direction = (value as { direction?: unknown }).direction;
    const barrier = Number((value as { barrier?: unknown }).barrier);
    if (direction !== 'over' && direction !== 'under') return null;
    if (!Number.isInteger(barrier)) return null;
    if (direction === 'over' && (barrier < 0 || barrier > 8)) return null;
    if (direction === 'under' && (barrier < 1 || barrier > 9)) return null;
    return { direction, barrier };
};

/**
 * A histogram panel's visual inspection settings. A null field means
 * "untouched — follow the mode defaults": display prediction follows the
 * side's actual trade prediction and displayed data follows the side's
 * analysis series (Confirmation: both follow the trade prediction). Once
 * the user customizes a field it holds an explicit OuaHistogramOption
 * and is NEVER overwritten by later trade-prediction edits.
 */
export type OuaPanelVisualSettings = {
    displayPrediction: OuaHistogramOption | null;
    displayedData: OuaHistogramOption | null;
};

export type OuaPanelSettingsRecord = {
    singleMajor: OuaPanelVisualSettings;
    confirmation: OuaPanelVisualSettings;
    overMajor: OuaPanelVisualSettings;
    underMajor: OuaPanelVisualSettings;
};

export const OUA_PANEL_SETTINGS_DEFAULT: OuaPanelSettingsRecord = {
    singleMajor: { displayPrediction: null, displayedData: null },
    confirmation: { displayPrediction: null, displayedData: null },
    overMajor: { displayPrediction: null, displayedData: null },
    underMajor: { displayPrediction: null, displayedData: null },
};

const normalizeOuaPanelVisualSettings = (value: unknown): OuaPanelVisualSettings => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { displayPrediction: null, displayedData: null };
    }
    const source = value as { displayPrediction?: unknown; displayedData?: unknown };
    return {
        displayPrediction: normalizeOuaHistogramOption(source.displayPrediction),
        displayedData: normalizeOuaHistogramOption(source.displayedData),
    };
};

export const normalizeOuaPanelSettings = (value: unknown): OuaPanelSettingsRecord => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return OUA_PANEL_SETTINGS_DEFAULT;
    }
    const source = value as Record<string, unknown>;
    return {
        singleMajor: normalizeOuaPanelVisualSettings(source.singleMajor),
        confirmation: normalizeOuaPanelVisualSettings(source.confirmation),
        overMajor: normalizeOuaPanelVisualSettings(source.overMajor),
        underMajor: normalizeOuaPanelVisualSettings(source.underMajor),
    };
};

/** The histogram panels' DEFAULT sampling window — internal constant,
 * never displayed anywhere in the ordinary UI (the label is the literal
 * `Default ticks sampled`). Deliberately independent of the Live Digit
 * Distribution / qualification window (the tool's shared tick sample). */
export const OUA_HISTOGRAM_DEFAULT_TICKS = 30;

/** Per-market digit-buffer depth of the automation scanner — deep enough
 * that every supported panel window (DEFAULT 30 / CUSTOM up to the Deriv
 * ticks_history single-request cap) resolves from real ticks of that
 * market immediately after bootstrap. The qualification snapshot keeps
 * its own trailing window (the tool's tick setting) inside the buffer. */
export const OUA_PANEL_BUFFER_TICKS = 5000;

// A live market whose assigned feed has not produced a tick for this long
// is treated as STALE: the scanner watchdog re-subscribes it, the digit
// sections show a truthful Stale status and the execution loop never
// back-to-back-purchases on it (connection-status enforcement).
export const OUA_LIVE_TICK_MAX_AGE_MS = 30000;

/** Resolve a panel's effective tick window from its Default/Custom
 * preference. Default → the hidden 30-tick window; Custom → the user's
 * validated positive integer. */
export const resolveOuaPanelWindow = (mode: 'default' | 'custom', customTicks: number | undefined): number => {
    if (mode !== 'custom' || !Number.isFinite(customTicks)) return OUA_HISTOGRAM_DEFAULT_TICKS;
    const rounded = Math.round(customTicks as number);
    return rounded >= 1 ? rounded : OUA_HISTOGRAM_DEFAULT_TICKS;
};

/** Digit counts over the LAST `windowSize` valid digits of one market's
 * buffer — the basis of a panel's own-window histogram. The window is
 * computed from real ticks of THAT market only; a shorter buffer yields
 * the honest partial sample (the caller reports the warm-up state). */
export const computeOuaWindowedCounts = (
    digits: number[],
    windowSize: number
): { counts: number[]; sampleSize: number } | null => {
    if (!Number.isInteger(windowSize) || windowSize <= 0 || !digits.length) return null;
    const relevant = digits.slice(-windowSize);
    const counts = new Array(10).fill(0) as number[];
    let sampleSize = 0;
    relevant.forEach(digit => {
        if (Number.isInteger(digit) && digit >= 0 && digit <= 9) {
            counts[digit] += 1;
            sampleSize += 1;
        }
    });
    return sampleSize > 0 ? { counts, sampleSize } : null;
};
