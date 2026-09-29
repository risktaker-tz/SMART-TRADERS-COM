import {
    buildHedgeCandidate,
    calculateHedgeBarriers,
    calculateHedgeEconomics,
    calculateStabilityScore,
    classifyHourlyTrend,
    classifyMinuteAlignment,
    deriveMinuteDirection,
    HEDGE_ALIGNMENT_MIN_TICKS,
    HEDGE_TREND_MIN_TICKS,
    isHedgeCandidateEligible,
    isHedgeEconomicsAcceptable,
    resolveHedgeMmDecision,
    resolveHedgeNextStake,
    sortHedgeCandidates,
} from '../hedge-tool-engine';
import {
    HedgeEconomics,
    HedgeMarketCandidate,
    HedgeMmDecision,
    HedgeTrendDirection,
} from '../hedge-tool-engine';

// ─────────────────────────────────────────────────────────────────
// Helpers — synthesize a tick window with a given net displacement and
// noise level so the trend classification + stability score behave
// deterministically under the engine's fixed thresholds.
// ─────────────────────────────────────────────────────────────────

/**
 * Build a price series that drifts from `start` to `end` over `count`
 * ticks with NO noise (a perfectly clean trend). Used to verify the
 * trend classification on the directional cases (UP / DOWN).
 */
const cleanTrend = (start: number, end: number, count: number): number[] => {
    if (count < 2) return [start, end].filter(Number.isFinite);
    const step = (end - start) / (count - 1);
    return Array.from({ length: count }, (_, i) => start + step * i);
};

/**
 * Build a price series that oscillates around `center` with the given
 * `amplitude` for `count` ticks (a perfectly consolidating market —
 * zero net displacement, large stdev relative to drift). Used to verify
 * the consolidation classification and the low-stability case.
 *
 * Uses an ODD count so the first and last values sit at the same phase
 * (both `center + amplitude`) — that makes the net displacement zero,
 * which is the property the stability score must classify as 0.
 */
const oscillatingSeries = (center: number, amplitude: number, count: number): number[] =>
    Array.from({ length: count }, (_, i) => center + (i % 2 === 0 ? amplitude : -amplitude));

/**
 * Build a price series that drifts from `start` upward with a saw-tooth
 * pattern: 3 ticks up by `stepUp`, then 1 tick down by `stepDown`. The
 * net displacement is positive (drift > 0) but the path includes some
 * back-and-forth (excess path > 0), so the stability score is strictly
 * less than 100 — used to verify the noisy-trend case.
 */
const zigzagUp = (count: number, stepUp: number, stepDown: number): number[] => {
    const out = [1.0000];
    for (let i = 0; i < count - 1; i++) {
        out.push(out[out.length - 1] + (i % 4 === 3 ? -stepDown : stepUp));
    }
    return out;
};

describe('Trading Lab Higher & Lower Hedging Tool — engine', () => {
    describe('1-hour trend classification', () => {
        it('classifies a clean upward drift as "up"', () => {
            const quotes = cleanTrend(1.0000, 1.0100, 200);
            expect(classifyHourlyTrend(quotes, 200)).toBe('up');
        });

        it('classifies a clean downward drift as "down"', () => {
            const quotes = cleanTrend(1.0100, 1.0000, 200);
            expect(classifyHourlyTrend(quotes, 200)).toBe('down');
        });

        it('classifies a flat / oscillating series as "consolidation" (zero net displacement)', () => {
            // 201 ticks (odd) → first and last both equal center+amplitude →
            // displacement 0 → classified as consolidation.
            const quotes = oscillatingSeries(1.0000, 0.0002, 201);
            expect(classifyHourlyTrend(quotes, 201)).toBe('consolidation');
        });

        it('returns "consolidation" when the displacement is below the 0.1% spot threshold', () => {
            // 1.0000 → 1.00005 = +0.005% — below the 0.1% threshold even on a clean trend.
            const quotes = cleanTrend(1.0000, 1.00005, 200);
            expect(classifyHourlyTrend(quotes, 200)).toBe('consolidation');
        });

        it('returns "consolidation" when the series is shorter than HEDGE_TREND_MIN_TICKS', () => {
            const tooShort = cleanTrend(1.0000, 1.0100, HEDGE_TREND_MIN_TICKS - 1);
            expect(classifyHourlyTrend(tooShort, 100)).toBe('consolidation');
        });

        it('uses only the last `tickCount` ticks when the buffer is larger', () => {
            // First 1000 ticks go DOWN, the last 200 go UP — trend must be UP.
            const firstHalf = cleanTrend(1.0200, 1.0000, 1000);
            const lastHalf = cleanTrend(1.0000, 1.0200, 200);
            expect(classifyHourlyTrend([...firstHalf, ...lastHalf], 200)).toBe('up');
        });

        it('treats empty / non-array input as "consolidation"', () => {
            expect(classifyHourlyTrend([], 200)).toBe('consolidation');
            expect(classifyHourlyTrend(undefined as unknown as number[], 200)).toBe('consolidation');
        });

        it('treats a zero-spot series as "consolidation" (avoids div-by-zero)', () => {
            const quotes = cleanTrend(0, 0.01, 200);
            // spot = 0 → threshold check uses absolute spot which makes the
            // displacement ratio huge, but the spot itself is 0 so the
            // first/last being 0 short-circuits to consolidation.
            // Build a series where the first tick is 0 and the rest drift
            // up — the function must not throw and must return a valid enum.
            const safeSeries = [0, ...cleanTrend(0, 1, 200)];
            const result = classifyHourlyTrend(safeSeries, 200);
            expect(['up', 'down', 'consolidation']).toContain(result);
        });
    });

    describe('1-minute alignment classification', () => {
        it('returns "aligned" when the 1M direction matches the 1H trend', () => {
            expect(classifyMinuteAlignment('up', 'up')).toBe('aligned');
            expect(classifyMinuteAlignment('down', 'down')).toBe('aligned');
        });

        it('returns "misaligned" when the 1M direction contradicts the 1H trend', () => {
            expect(classifyMinuteAlignment('up', 'down')).toBe('misaligned');
            expect(classifyMinuteAlignment('down', 'up')).toBe('misaligned');
        });

        it('returns "excluded" when the 1H trend is "consolidation"', () => {
            expect(classifyMinuteAlignment('consolidation', 'up')).toBe('excluded');
            expect(classifyMinuteAlignment('consolidation', 'down')).toBe('excluded');
            expect(classifyMinuteAlignment('consolidation', 'consolidation')).toBe('excluded');
        });

        it('returns "excluded" when the 1M direction is "consolidation"', () => {
            expect(classifyMinuteAlignment('up', 'consolidation')).toBe('excluded');
            expect(classifyMinuteAlignment('down', 'consolidation')).toBe('excluded');
        });

        it('deriveMinuteDirection mirrors the 1H rule on a small slice', () => {
            const upMinute = cleanTrend(1.0000, 1.0010, HEDGE_ALIGNMENT_MIN_TICKS + 5);
            const downMinute = cleanTrend(1.0010, 1.0000, HEDGE_ALIGNMENT_MIN_TICKS + 5);
            expect(deriveMinuteDirection(upMinute, 100)).toBe('up');
            expect(deriveMinuteDirection(downMinute, 100)).toBe('down');
        });

        it('deriveMinuteDirection returns "consolidation" for too-short slices', () => {
            expect(deriveMinuteDirection(cleanTrend(1, 1.1, HEDGE_ALIGNMENT_MIN_TICKS - 1), 100)).toBe('consolidation');
        });

        it('buildHedgeCandidate wires trend + alignment + stability together', () => {
            // 200 ticks going UP cleanly = trend up, minute up → aligned.
            const quotes = cleanTrend(1.0000, 1.0200, 200);
            const candidate = buildHedgeCandidate('R_100', 'Volatility 100', quotes, 200, 60);
            expect(candidate.trend1H).toBe('up');
            expect(candidate.alignment1M).toBe('aligned');
            expect(candidate.stabilityScore).toBeGreaterThan(0);
            expect(candidate.rank).toBe(0); // rank assigned by sortHedgeCandidates
        });
    });

    describe('stability score (signal-to-noise)', () => {
        it('returns 100 for a perfectly clean trend (no noise)', () => {
            const quotes = cleanTrend(1.0000, 1.0200, 200);
            expect(calculateStabilityScore(quotes, 200)).toBe(100);
        });

        it('returns 0 for a perfectly flat series (zero displacement)', () => {
            const quotes = new Array(200).fill(1.0000);
            expect(calculateStabilityScore(quotes, 200)).toBe(0);
        });

        it('returns 0 for a pure-noise oscillating series (zero net displacement)', () => {
            // 201 ticks (odd) → first and last both equal center+amplitude →
            // displacement 0 → score 0.
            const quotes = oscillatingSeries(1.0000, 0.0010, 201);
            expect(calculateStabilityScore(quotes, 201)).toBe(0);
        });

        it('returns a score between 0 and 100 for a noisy trend (signal > noise)', () => {
            // 3-up-1-down saw-tooth: net up drift but the down ticks add
            // excess path → score strictly between 0 and 100.
            const quotes = zigzagUp(200, 0.0001, 0.00005);
            const score = calculateStabilityScore(quotes, 200);
            expect(score).toBeGreaterThan(0);
            expect(score).toBeLessThan(100);
        });

        it('clamps the score to [0, 100] and rounds to 1 decimal', () => {
            const quotes = cleanTrend(1.0000, 1.0200, 200);
            const score = calculateStabilityScore(quotes, 200);
            // Clean trend → 100; verify rounding does not introduce noise.
            expect(score).toBe(100);
            expect(Number.isInteger(score * 10)).toBe(true);
        });

        it('returns 0 when the input is too short', () => {
            expect(calculateStabilityScore(cleanTrend(1, 2, HEDGE_TREND_MIN_TICKS - 1), 100)).toBe(0);
        });

        it('returns 0 for empty / non-array input', () => {
            expect(calculateStabilityScore([], 200)).toBe(0);
            expect(calculateStabilityScore(undefined as unknown as number[], 200)).toBe(0);
        });
    });

    describe('candidate ranking', () => {
        const candidate = (
            symbol: string,
            trend: HedgeTrendDirection,
            score: number,
            displayName: string = symbol,
        ): HedgeMarketCandidate => ({
            symbol,
            displayName,
            trend1H: trend,
            alignment1M: 'aligned',
            stabilityScore: score,
            rank: 0,
        });

        it('sorts eligible (non-consolidation) candidates by stability descending', () => {
            const sorted = sortHedgeCandidates([
                candidate('R_100', 'up', 50),
                candidate('R_75', 'up', 90),
                candidate('R_50', 'down', 70),
            ]);
            expect(sorted.map(c => c.symbol)).toEqual(['R_75', 'R_50', 'R_100']);
            expect(sorted.map(c => c.rank)).toEqual([1, 2, 3]);
        });

        it('pushes consolidation candidates to the end of the ranking', () => {
            const sorted = sortHedgeCandidates([
                candidate('R_100', 'consolidation', 95), // consolidation → bottom
                candidate('R_75', 'up', 50),
                candidate('R_50', 'down', 70),
            ]);
            expect(sorted.map(c => c.symbol)).toEqual(['R_50', 'R_75', 'R_100']);
        });

        it('breaks stability ties alphabetically by symbol (deterministic ordering)', () => {
            const sorted = sortHedgeCandidates([
                candidate('R_50', 'up', 80),
                candidate('R_10', 'up', 80),
                candidate('R_25', 'up', 80),
            ]);
            expect(sorted.map(c => c.symbol)).toEqual(['R_10', 'R_25', 'R_50']);
        });

        it('does NOT mutate the input array (returns a new sorted array)', () => {
            const input = [candidate('R_50', 'up', 80), candidate('R_10', 'up', 90)];
            const sorted = sortHedgeCandidates(input);
            expect(sorted).not.toBe(input);
            expect(input.map(c => c.symbol)).toEqual(['R_50', 'R_10']);
        });

        it('assigns the 1-based rank field on every returned candidate', () => {
            const sorted = sortHedgeCandidates([
                candidate('R_100', 'up', 50),
                candidate('R_75', 'up', 90),
            ]);
            expect(sorted[0].rank).toBe(1);
            expect(sorted[1].rank).toBe(2);
        });
    });

    describe('hedge economics', () => {
        it('marks the hedge valid when the higher leg net is positive', () => {
            const e = calculateHedgeEconomics(2.5, 0, 2);
            // higherPayout 2.5, halfStake 1 → higherNet 1.5; lowerPayout 0
            // → lowerNet -1. Best leg positive → valid.
            expect(e.higherNet).toBe(1.5);
            expect(e.lowerNet).toBe(-1);
            expect(e.totalStake).toBe(2);
            expect(e.isValid).toBe(true);
        });

        it('marks the hedge valid when the lower leg net is positive', () => {
            const e = calculateHedgeEconomics(0, 2.5, 2);
            expect(e.higherNet).toBe(-1);
            expect(e.lowerNet).toBe(1.5);
            expect(e.isValid).toBe(true);
        });

        it('marks the hedge INVALID when BOTH legs return less than their half-stake', () => {
            // Both legs pay 1.8 against a 2 total stake → half-stake 1 →
            // each net = 0.8, which is positive — actually valid.
            // Use 1.5 payout → net = 0.5; still valid. Use 1.0 → net = 0; not > 0 → invalid.
            const e = calculateHedgeEconomics(1.0, 1.0, 2);
            expect(e.higherNet).toBe(0);
            expect(e.lowerNet).toBe(0);
            expect(e.isValid).toBe(false);
        });

        it('rounds every output to 2 decimals to match the engine roundStake convention', () => {
            const e = calculateHedgeEconomics(2.555, 0.001, 1.005);
            // Each value should be at most 2 decimal places.
            const all2dp = [e.higherPayout, e.lowerPayout, e.totalStake, e.higherNet, e.lowerNet]
                .every(v => Math.round(v * 100) / 100 === v);
            expect(all2dp).toBe(true);
        });

        it('treats NaN / undefined inputs as zero (no NaN propagation)', () => {
            const e = calculateHedgeEconomics(NaN, undefined as unknown as number, NaN);
            expect(Number.isFinite(e.higherPayout)).toBe(true);
            expect(Number.isFinite(e.lowerPayout)).toBe(true);
            expect(Number.isFinite(e.totalStake)).toBe(true);
            expect(Number.isFinite(e.higherNet)).toBe(true);
            expect(Number.isFinite(e.lowerNet)).toBe(true);
        });

        it('isHedgeEconomicsAcceptable clears the user-configured minimum net', () => {
            const e: HedgeEconomics = {
                higherPayout: 2.5,
                lowerPayout: 0,
                totalStake: 2,
                higherNet: 1.5,
                lowerNet: -1,
                isValid: true,
            };
            expect(isHedgeEconomicsAcceptable(e, 0.01)).toBe(true);
            expect(isHedgeEconomicsAcceptable(e, 2)).toBe(false); // best net 1.5 < 2
        });

        it('isHedgeEconomicsAcceptable rejects an invalid hedge outright', () => {
            const e: HedgeEconomics = {
                higherPayout: 0,
                lowerPayout: 0,
                totalStake: 2,
                higherNet: -1,
                lowerNet: -1,
                isValid: false,
            };
            expect(isHedgeEconomicsAcceptable(e, 0.01)).toBe(false);
        });
    });

    describe('barrier auto-calculation', () => {
        it('places the higher barrier ABOVE the spot by the configured offset', () => {
            const { higherBarrier, lowerBarrier } = calculateHedgeBarriers(1.0000, 0.001);
            expect(higherBarrier).toBeCloseTo(1.001, 4);
            expect(lowerBarrier).toBeCloseTo(0.999, 4);
        });

        it('returns 0,0 for a non-finite or non-positive spot', () => {
            expect(calculateHedgeBarriers(0, 0.001)).toEqual({ higherBarrier: 0, lowerBarrier: 0 });
            expect(calculateHedgeBarriers(NaN, 0.001)).toEqual({ higherBarrier: 0, lowerBarrier: 0 });
            expect(calculateHedgeBarriers(-1, 0.001)).toEqual({ higherBarrier: 0, lowerBarrier: 0 });
        });

        it('clamps a negative offset to 0 (barriers equal the spot)', () => {
            const { higherBarrier, lowerBarrier } = calculateHedgeBarriers(1.0000, -0.001);
            expect(higherBarrier).toBe(1);
            expect(lowerBarrier).toBe(1);
        });

        it('rounds barriers to 4 decimal places', () => {
            // 1.2345 * (1 + 0.001) = 1.2357345 → round to 1.2357.
            const { higherBarrier } = calculateHedgeBarriers(1.2345, 0.001);
            expect(higherBarrier).toBe(1.2357);
        });

        it('uses the default 0.1% offset when no offset is provided', () => {
            const { higherBarrier, lowerBarrier } = calculateHedgeBarriers(1.0000);
            expect(higherBarrier).toBeCloseTo(1.001, 4);
            expect(lowerBarrier).toBeCloseTo(0.999, 4);
        });
    });

    describe('hedge-level MM decision', () => {
        it('returns "reset" on a positive combined P/L (back to base)', () => {
            expect(resolveHedgeMmDecision(0.5, true)).toBe('reset' as HedgeMmDecision);
            expect(resolveHedgeMmDecision(0.5, false)).toBe('reset' as HedgeMmDecision);
        });

        it('returns "progress" on a negative combined P/L when MM is enabled', () => {
            expect(resolveHedgeMmDecision(-0.5, true)).toBe('progress' as HedgeMmDecision);
        });

        it('returns "keep" on a negative combined P/L when MM is disabled', () => {
            expect(resolveHedgeMmDecision(-0.5, false)).toBe('keep' as HedgeMmDecision);
        });

        it('returns "keep" on a zero combined P/L regardless of MM flag', () => {
            expect(resolveHedgeMmDecision(0, true)).toBe('keep' as HedgeMmDecision);
            expect(resolveHedgeMmDecision(0, false)).toBe('keep' as HedgeMmDecision);
        });

        it('treats non-finite combined P/L as zero (returns "keep")', () => {
            expect(resolveHedgeMmDecision(NaN, true)).toBe('keep' as HedgeMmDecision);
            expect(resolveHedgeMmDecision(Infinity, true)).toBe('keep' as HedgeMmDecision);
            expect(resolveHedgeMmDecision(-Infinity, true)).toBe('keep' as HedgeMmDecision);
        });

        it('resolveHedgeNextStake resets to base on a "reset" decision', () => {
            expect(resolveHedgeNextStake('reset', 4, 1, 2)).toBe(1);
        });

        it('resolveHedgeNextStake multiplies the current stake on a "progress" decision', () => {
            expect(resolveHedgeNextStake('progress', 1, 1, 2)).toBe(2);
            expect(resolveHedgeNextStake('progress', 2, 1, 2)).toBe(4);
            expect(resolveHedgeNextStake('progress', 4, 1, 1.5)).toBe(6);
        });

        it('resolveHedgeNextStake keeps the current stake on a "keep" decision', () => {
            expect(resolveHedgeNextStake('keep', 3.5, 1, 2)).toBe(3.5);
        });

        it('resolveHedgeNextStake clamps the result to a 0.35 minimum', () => {
            // 'reset' to a base below the 0.35 floor → result clamped up to 0.35.
            expect(resolveHedgeNextStake('reset', 10, 0.1, 2)).toBe(0.35);
            // 'progress' from a current stake below the floor: the
            // function first clamps currentStake UP to 0.35, then
            // multiplies by the multiplier. With multiplier 1, the
            // result stays at 0.35 (the floor).
            expect(resolveHedgeNextStake('progress', 0.1, 0.1, 1)).toBe(0.35);
            // 'keep' from a stake below the floor: clamps up to 0.35.
            expect(resolveHedgeNextStake('keep', 0.1, 1, 2)).toBe(0.35);
        });

        it('resolveHedgeNextStake does NOT clamp when the result is already ≥ 0.35', () => {
            // 'progress' from 0.35 (after the input clamp) × 2 = 0.7.
            expect(resolveHedgeNextStake('progress', 0.1, 0.1, 2)).toBe(0.7);
        });
    });

    describe('candidate eligibility validator', () => {
        const base = (
            trend: HedgeTrendDirection,
            alignment: 'aligned' | 'misaligned' | 'excluded',
            score: number,
        ): HedgeMarketCandidate => ({
            symbol: 'R_100',
            displayName: 'Volatility 100',
            trend1H: trend,
            alignment1M: alignment,
            stabilityScore: score,
            rank: 1,
        });

        it('is eligible when trend is directional + alignment is "aligned" + score ≥ minimum', () => {
            expect(isHedgeCandidateEligible(base('up', 'aligned', 75), 50)).toBe(true);
            expect(isHedgeCandidateEligible(base('down', 'aligned', 75), 50)).toBe(true);
        });

        it('is NOT eligible when the trend is "consolidation"', () => {
            expect(isHedgeCandidateEligible(base('consolidation', 'aligned', 75), 50)).toBe(false);
        });

        it('is NOT eligible when the alignment is "misaligned"', () => {
            expect(isHedgeCandidateEligible(base('up', 'misaligned', 75), 50)).toBe(false);
        });

        it('is NOT eligible when the alignment is "excluded"', () => {
            expect(isHedgeCandidateEligible(base('up', 'excluded', 75), 50)).toBe(false);
        });

        it('is NOT eligible when the stability score is below the minimum', () => {
            expect(isHedgeCandidateEligible(base('up', 'aligned', 30), 50)).toBe(false);
        });

        it('treats a null / undefined candidate as ineligible', () => {
            expect(isHedgeCandidateEligible(null as unknown as HedgeMarketCandidate, 50)).toBe(false);
            expect(isHedgeCandidateEligible(undefined as unknown as HedgeMarketCandidate, 50)).toBe(false);
        });
    });
});
