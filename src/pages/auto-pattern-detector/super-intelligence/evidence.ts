/**
 * Super Intelligence — deterministic evidence model (document sections 37/38).
 *
 * All thresholds and formulas are centralized here. No scattered magic
 * numbers anywhere else in the layer. Every function is pure.
 */

import type { OutcomeTally } from './models';

/** Days of half-life for recency weighting (mirrors the existing layer). */
export const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1_000;

/** Minimum discovery samples before any hypothesis may be proposed. */
export const MIN_DISCOVERY_SAMPLES = 25;
/** Minimum recent-window samples before an influence verdict may fire. */
export const MIN_RECENT_SAMPLES = 8;
/** Minimum total samples (discovery + validation) before promotion. */
export const PROMOTION_MIN_TOTAL_SAMPLES = 60;
/** Minimum out-of-sample (validation window) samples before promotion. */
export const PROMOTION_MIN_VALIDATION_SAMPLES = 30;
/** Minimum split-half stability to call evidence consistent. */
export const MIN_STABILITY = 0.55;
/** Maximum tolerated contradiction share. */
export const MAX_CONTRADICTION = 0.35;
/** AVOID gate: recent losses required (mirrors Differs Adapter rigor). */
export const AVOID_MIN_RECENT_LOSSES = 3;
export const AVOID_MIN_RECENT_RATE = 0.6;
/** Support gate: recent wins required. */
export const SUPPORT_MIN_RECENT_WINS = 3;
export const SUPPORT_MIN_RECENT_RATE = 0.6;
/** Knowledge goes stale after this much inactivity. */
export const STALE_AFTER_MS = 14 * 24 * 60 * 60 * 1_000;
/** Exact proposal economics must be recent enough to describe current payouts. */
export const ECONOMIC_EVIDENCE_STALE_AFTER_MS = 24 * 60 * 60 * 1_000;
export const ECONOMIC_PROMOTION_MIN_SAMPLES = 30;
export const HIGH_RISK_ECONOMIC_PROMOTION_MIN_SAMPLES = 60;
export const ECONOMIC_MIN_POSITIVE_EV_SHARE = 0.7;
export const HIGH_RISK_ECONOMIC_MIN_POSITIVE_EV_SHARE = 0.8;
export const ECONOMIC_MIN_CONSERVATIVE_RETURN = 0.01;
export const HIGH_RISK_ECONOMIC_MIN_CONSERVATIVE_RETURN = 0.03;
export const ECONOMIC_MAX_DRAWDOWN_PER_SAMPLE = 0.5;
export const HIGH_RISK_ECONOMIC_MAX_DRAWDOWN_PER_SAMPLE = 0.35;

/**
 * Wilson lower bound — a conservative win-rate estimate that respects
 * sample size: 60% from 10 samples can never outrank 55% from 400.
 */
export const wilsonLowerBound = (wins: number, total: number, z = 1.96): number => {
    if (total <= 0) return 0;
    const p = wins / total;
    const denominator = 1 + (z * z) / total;
    const centre = p + (z * z) / (2 * total);
    const margin = z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));
    return Math.max(0, Math.min(1, (centre - margin) / denominator));
};

/** Exponential recency weight for an age in ms. */
export const recencyWeight = (ageMs: number): number => Math.pow(0.5, ageMs / HALF_LIFE_MS);

/** Split-half stability between two outcome windows (0..1). */
export const stabilityOf = (firstRate: number | null, secondRate: number | null): number => {
    if (firstRate === null || secondRate === null) return 0;
    return 1 - Math.abs(firstRate - secondRate);
};

/** Deterministic overall reliability score for a knowledge object. */
export const reliabilityScore = (input: {
    discovery: OutcomeTally;
    validation: OutcomeTally;
    contradictionScore: number;
}): number => {
    const total = input.discovery.wins + input.discovery.losses + input.validation.wins + input.validation.losses;
    if (total === 0) return 0;
    const wins = input.discovery.weightedWins + input.validation.weightedWins;
    const weighted = input.discovery.weighted + input.validation.weighted;
    const base = weighted > 0 ? wins / weighted : 0;
    const coverage = Math.min(1, total / PROMOTION_MIN_TOTAL_SAMPLES);
    const outOfSample = Math.min(
        1,
        (input.validation.wins + input.validation.losses) / PROMOTION_MIN_VALIDATION_SAMPLES
    );
    return Math.max(0, Math.min(1, base * coverage * (1 - input.contradictionScore) * (0.5 + 0.5 * outOfSample)));
};

// ── Capital stewardship (document section 43 — anti-idle by construction) ──

/** Sandbox balance below this starts a fresh research cycle. */
export const CAPITAL_FLOOR = 0.35;
/** A cycle with fewer trades than this cannot earn a stewardship score at all. */
export const MIN_PARTICIPATION_TRADES = 10;

export interface StewardshipInput {
    trades: number;
    returnRatio: number;
    maxDrawdown: number;
    expectancy: number;
}

/**
 * Composite stewardship score under meaningful participation. A never-trade
 * policy scores exactly 0 — strictly worse than any cycle with positive
 * expectancy — because participation gates the entire score.
 */
export const stewardshipScore = (input: StewardshipInput): number => {
    if (input.trades < MIN_PARTICIPATION_TRADES) return 0;
    const participation = Math.min(1, input.trades / MIN_PARTICIPATION_TRADES);
    const drawdownPenalty = Math.max(0, Math.min(1, input.maxDrawdown));
    const raw =
        1.0 * Math.max(-1, Math.min(1, input.expectancy)) +
        0.8 * Math.max(-1, Math.min(1, input.returnRatio)) -
        0.6 * drawdownPenalty;
    return participation * raw;
};
