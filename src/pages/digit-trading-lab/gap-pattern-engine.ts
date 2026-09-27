/**
 * Gap Pattern Market Ranking — standalone Trading Lab tool.
 *
 * Ranks ALL monitored markets by their top-5 digit gap pattern strength.
 * Reuses the Even/Odd distribution snapshot format so the live scanner can
 * share infrastructure (history fetch + tick subscription) with the
 * existing Even/Odd Tool scanner.
 *
 * Signal classification:
 *   - Strong Even: P1=ODD, P2=EVEN, P3=EVEN  AND all 4 gaps pass their max
 *   - Strong Odd : P1=EVEN, P2=ODD, P3=ODD  AND all 4 gaps pass their max
 *   - Weaker Even: parity matches Even pattern but at least one gap fails
 *   - Weaker Odd : parity matches Odd pattern but at least one gap fails
 *   - No Pattern : parity does not match either of the two required shapes
 *
 * Strength:
 *   - +100 when parity matches
 *   - + (gapMax_i - actualGap_i) for every gap that passes (tighter = stronger)
 *   - +10 when P5 matches the preferred parity (Even→EVEN, Odd→ODD)
 *   - -100 when parity does NOT match (much weaker)
 */
import type { EvenOddDistributionSnapshot } from './even-odd-tool-engine';

// ───────────── Types ─────────────

export type GapPatternSignal =
    | 'strong_even'
    | 'strong_odd'
    | 'weaker_even'
    | 'weaker_odd'
    | 'no_pattern';

/**
 * Engine-only evaluation result — does not yet know which market it belongs to.
 * The UI scanner pairs this with a symbol + displayName to build a full
 * {@link GapPatternMarketResult} for ranking.
 */
export type GapPatternEvaluation = {
    signal: GapPatternSignal;
    rankedDigits: number[]; // top 5 digits [P1, P2, P3, P4, P5]
    percentages: number[]; // [P1%, P2%, P3%, P4%, P5%]
    gaps: number[]; // [G1, G2, G3, G4] (percentage-point gaps, rounded to 2 decimals)
    gapsPass: boolean; // true if all 4 gaps pass their configured max
    strength: number; // higher = stronger pattern
    isParityMatch: boolean; // true if first 3 positions match required parity
    fifthDigitBonus: boolean; // true if P5 matches the preferred parity
    revision: number;
    updatedAt: number;
};

export type GapPatternMarketResult = GapPatternEvaluation & {
    symbol: string;
    displayName: string;
};

// ───────────── Internal helpers ─────────────

const isEven = (digit: number): boolean => digit % 2 === 0;
const isOdd = (digit: number): boolean => digit % 2 !== 0;

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Sort digits 0-9 by count descending (most appearing first).
 * Ties are broken by digit ascending for deterministic ordering.
 * Mirrors the rankDigitsByCount helper in even-odd-tool-engine.
 */
const rankDigitsByCount = (counts: number[]): number[] =>
    Array.from({ length: 10 }, (_, i) => i)
        .sort((a, b) => counts[b] - counts[a] || a - b);

// ───────────── Evaluation ─────────────

/**
 * Evaluate a single market's digit distribution snapshot against the four
 * gap thresholds. Returns null when the snapshot is not yet ready or the
 * ranking cannot produce 5 digits (defensive — the ranking algorithm always
 * returns 10 entries, but we keep the guard for forward compatibility).
 */
export const evaluateGapPattern = (
    snapshot: EvenOddDistributionSnapshot,
    gap1Max: number,
    gap2Max: number,
    gap3Max: number,
    gap4Max: number,
): GapPatternEvaluation | null => {
    if (!snapshot.ready || snapshot.percentages.length !== 10) return null;

    const ranked = rankDigitsByCount(snapshot.counts);
    const top5 = ranked.slice(0, 5);
    if (top5.length < 5) return null;

    const percentages = top5.map(digit => snapshot.percentages[digit]);
    const rawGaps = [
        percentages[0] - percentages[1], // G1 = P1 - P2
        percentages[1] - percentages[2], // G2 = P2 - P3
        percentages[2] - percentages[3], // G3 = P3 - P4
        percentages[3] - percentages[4], // G4 = P4 - P5
    ];
    const gaps = rawGaps.map(round2);
    const gapMaxes = [gap1Max, gap2Max, gap3Max, gap4Max];
    const gapPasses = gaps.map((gap, index) => gap <= gapMaxes[index]);
    const gapsPass = gapPasses.every(Boolean);

    // Parity shape checks
    const strongEvenParity = isOdd(top5[0]) && isEven(top5[1]) && isEven(top5[2]);
    const strongOddParity = isEven(top5[0]) && isOdd(top5[1]) && isOdd(top5[2]);

    let isParityMatch = false;
    let preferredParity: 'even' | 'odd' | null = null;
    let signal: GapPatternSignal = 'no_pattern';

    if (strongEvenParity) {
        isParityMatch = true;
        preferredParity = 'even';
        signal = gapsPass ? 'strong_even' : 'weaker_even';
    } else if (strongOddParity) {
        isParityMatch = true;
        preferredParity = 'odd';
        signal = gapsPass ? 'strong_odd' : 'weaker_odd';
    } else {
        signal = 'no_pattern';
    }

    // Fifth-digit bonus: P5 matches the preferred parity (Even→EVEN, Odd→ODD)
    const fifthDigitBonus =
        isParityMatch &&
        preferredParity !== null &&
        ((preferredParity === 'even' && isEven(top5[4])) ||
            (preferredParity === 'odd' && isOdd(top5[4])));

    // Strength: parity match dominates; tighter passing gaps add a small bonus.
    let strength = 0;
    if (isParityMatch) strength += 100;
    else strength -= 100;
    gapPasses.forEach((passes, index) => {
        if (passes) strength += gapMaxes[index] - gaps[index];
    });
    if (fifthDigitBonus) strength += 10;

    return {
        signal,
        rankedDigits: top5,
        percentages,
        gaps,
        gapsPass,
        strength,
        isParityMatch,
        fifthDigitBonus,
        revision: snapshot.revision,
        updatedAt: snapshot.updatedAt,
    };
};

// ───────────── Ranking ─────────────

/**
 * Sort all evaluated markets by strength descending, then by symbol
 * alphabetically for deterministic ordering. Weak markets are NOT filtered
 * out — the UI displays every monitored market ranked from strongest to
 * weakest so the trader can see the full picture at a glance.
 */
export const rankGapPatternMarkets = (
    results: GapPatternMarketResult[],
): GapPatternMarketResult[] =>
    [...results].sort(
        (left, right) =>
            right.strength - left.strength ||
            left.symbol.localeCompare(right.symbol),
    );
