import {
    createEvenOddDistributionFromCounts,
} from '../even-odd-tool-engine';
import {
    evaluateGapPattern,
    GapPatternMarketResult,
    rankGapPatternMarkets,
} from '../gap-pattern-engine';

// ───────────── Helpers ─────────────

const DEFAULT_GAPS = {
    gap1: 0.20,
    gap2: 0.20,
    gap3: 0.30,
    gap4: 0.30,
};

/**
 * Build an EvenOdd-style snapshot from raw per-digit counts.
 * Sample size is always 1000 and the snapshot is marked ready so the
 * engine can evaluate it (mirrors how the live scanner builds snapshots).
 */
const snapshotFromCounts = (counts: number[], revision = 1) =>
    createEvenOddDistributionFromCounts(counts, 1000, 1000, revision, revision * 100, true);

const buildMarketResult = (
    symbol: string,
    evaluation: ReturnType<typeof evaluateGapPattern>,
): GapPatternMarketResult => {
    if (!evaluation) throw new Error('evaluation unexpectedly null');
    return {
        ...evaluation,
        symbol,
        displayName: symbol,
    };
};

// ───────────── Snapshot builders for each pattern shape ─────────────

/**
 * Strong Even shape: P1=ODD, P2=EVEN, P3=EVEN, P4=EVEN, P5=EVEN (with bonus).
 * Counts: digit 9 (ODD) leads, then digits 2,4,6,8 (EVEN), all gaps small.
 * All counts sum to exactly 1000 so the snapshot is ready.
 *
 *   counts[9]=112 (11.2%), counts[2]=111 (11.1%), counts[4]=110 (11.0%),
 *   counts[6]=107 (10.7%), counts[8]=105 (10.5%), counts[0]=95, counts[5]=95,
 *   counts[7]=95, counts[1]=85, counts[3]=85.
 *
 * Gaps: G1=0.1, G2=0.1, G3=0.3, G4=0.2 — all pass defaults (0.2,0.2,0.3,0.3).
 */
const strongEvenSnapshot = (revision = 1, opts?: { p5Odd?: boolean }) =>
    opts?.p5Odd
        ? snapshotFromCounts([95, 105, 111, 85, 110, 95, 107, 95, 85, 112], revision) // P5=1 (ODD, no bonus)
        : snapshotFromCounts([95, 85, 111, 85, 110, 95, 107, 95, 105, 112], revision); // P5=8 (EVEN, bonus)

/**
 * Strong Odd shape: P1=EVEN, P2=ODD, P3=ODD, P4=ODD, P5=ODD (with bonus).
 *
 *   counts[0]=112, counts[3]=111, counts[5]=110, counts[7]=107, counts[9]=105,
 *   counts[1]=100, counts[2]=95, counts[4]=90, counts[6]=85, counts[8]=85.
 *
 * Gaps: G1=0.1, G2=0.1, G3=0.3, G4=0.2 — all pass defaults.
 */
const strongOddSnapshot = (revision = 1, opts?: { p5Even?: boolean }) =>
    opts?.p5Even
        ? snapshotFromCounts([112, 100, 95, 111, 90, 110, 85, 107, 105, 85], revision) // P5=8 (EVEN, no bonus)
        : snapshotFromCounts([112, 100, 95, 111, 90, 110, 85, 107, 85, 105], revision); // P5=9 (ODD, bonus)

/**
 * Weaker Even shape: parity matches (P1=ODD, P2=EVEN, P3=EVEN) but G1 fails
 * badly (P1-P2 gap = 2.0 pp >> 0.20 max).
 *
 *   counts[9]=130 (13.0%), counts[2]=110 (11.0%, G1=2.0 FAIL),
 *   counts[4]=109 (10.9%, G2=0.1 PASS), counts[6]=105 (10.5%, G3=0.4 FAIL),
 *   counts[8]=100 (10.0%, G4=0.5 FAIL), counts[0]=96, counts[5]=90,
 *   counts[7]=90, counts[1]=85, counts[3]=85.
 */
const weakerEvenSnapshot = (revision = 1) =>
    snapshotFromCounts([96, 85, 110, 85, 109, 90, 105, 90, 100, 130], revision);

/**
 * No Pattern shape: P1=EVEN, P2=EVEN, P3=ODD — neither Strong Even
 * (need ODD→EVEN→EVEN) nor Strong Odd (need EVEN→ODD→ODD).
 *
 *   counts[0]=130 (P1, EVEN), counts[2]=120 (P2, EVEN), counts[5]=110 (P3, ODD),
 *   counts[7]=105, counts[4]=100, counts[1]=95, counts[6]=90, counts[8]=85,
 *   counts[3]=80, counts[9]=85.
 */
const noPatternSnapshot = (revision = 1) =>
    snapshotFromCounts([130, 95, 120, 80, 100, 110, 90, 105, 85, 85], revision);

// ───────────── Tests ─────────────

describe('Gap Pattern Market Ranking engine', () => {
    it('detects a Strong Even pattern (P1=ODD → P2=EVEN → P3=EVEN) when all gaps pass', () => {
        const snapshot = strongEvenSnapshot();
        const result = evaluateGapPattern(
            snapshot,
            DEFAULT_GAPS.gap1,
            DEFAULT_GAPS.gap2,
            DEFAULT_GAPS.gap3,
            DEFAULT_GAPS.gap4,
        );
        expect(result).not.toBeNull();
        expect(result?.signal).toBe('strong_even');
        expect(result?.isParityMatch).toBe(true);
        expect(result?.gapsPass).toBe(true);
        expect(result?.rankedDigits).toHaveLength(5);
        expect(result?.percentages).toHaveLength(5);
        expect(result?.gaps).toHaveLength(4);
        // P1 must be ODD, P2 and P3 must be EVEN for a Strong Even pattern.
        expect(result!.rankedDigits[0] % 2).toBe(1); // ODD
        expect(result!.rankedDigits[1] % 2).toBe(0); // EVEN
        expect(result!.rankedDigits[2] % 2).toBe(0); // EVEN
    });

    it('detects a Strong Odd pattern (P1=EVEN → P2=ODD → P3=ODD) when all gaps pass', () => {
        const snapshot = strongOddSnapshot();
        const result = evaluateGapPattern(
            snapshot,
            DEFAULT_GAPS.gap1,
            DEFAULT_GAPS.gap2,
            DEFAULT_GAPS.gap3,
            DEFAULT_GAPS.gap4,
        );
        expect(result).not.toBeNull();
        expect(result?.signal).toBe('strong_odd');
        expect(result?.isParityMatch).toBe(true);
        expect(result?.gapsPass).toBe(true);
        expect(result!.rankedDigits[0] % 2).toBe(0); // EVEN
        expect(result!.rankedDigits[1] % 2).toBe(1); // ODD
        expect(result!.rankedDigits[2] % 2).toBe(1); // ODD
    });

    it('demotes a parity-matching pattern to Weaker Even when at least one gap fails', () => {
        const snapshot = weakerEvenSnapshot();
        const result = evaluateGapPattern(snapshot, 0.20, 0.20, 0.30, 0.30);
        expect(result).not.toBeNull();
        expect(result?.signal).toBe('weaker_even');
        expect(result?.isParityMatch).toBe(true);
        expect(result?.gapsPass).toBe(false);
        // Strength still includes the +100 parity bonus and the +5th-digit bonus.
        expect(result?.strength).toBeGreaterThanOrEqual(100);
    });

    it('classifies a non-matching parity shape as No Pattern', () => {
        const snapshot = noPatternSnapshot();
        const result = evaluateGapPattern(
            snapshot,
            DEFAULT_GAPS.gap1,
            DEFAULT_GAPS.gap2,
            DEFAULT_GAPS.gap3,
            DEFAULT_GAPS.gap4,
        );
        expect(result).not.toBeNull();
        expect(result?.signal).toBe('no_pattern');
        expect(result?.isParityMatch).toBe(false);
        // Strength starts at 0, parity doesn't match → -100; no fifth-digit bonus.
        expect(result?.strength).toBeLessThanOrEqual(-90);
    });

    it('returns null when the snapshot is not ready', () => {
        const unready = createEvenOddDistributionFromCounts(
            [150, 50, 130, 110, 70, 65, 80, 75, 90, 100],
            1000,
            1000,
            1,
            100,
            false, // no fresh live tick → not ready
        );
        const result = evaluateGapPattern(unready, 0.2, 0.2, 0.3, 0.3);
        expect(result).toBeNull();
    });

    it('increases strength by 10 when the fifth digit matches the preferred parity (Strong Even bonus)', () => {
        // Both snapshots have identical top-4 (P1=ODD, P2=EVEN, P3=EVEN, P4=EVEN)
        // and identical gaps. Only P5 differs (EVEN vs ODD), so the strength delta
        // must be exactly the +10 fifth-digit bonus.
        const bonus = strongEvenSnapshot(1, { p5Odd: false }); // P5=EVEN → bonus
        const noBonus = strongEvenSnapshot(1, { p5Odd: true }); // P5=ODD → no bonus
        const r1 = evaluateGapPattern(bonus, 0.20, 0.20, 0.30, 0.30);
        const r2 = evaluateGapPattern(noBonus, 0.20, 0.20, 0.30, 0.30);
        expect(r1).not.toBeNull();
        expect(r2).not.toBeNull();
        expect(r1?.fifthDigitBonus).toBe(true);
        expect(r2?.fifthDigitBonus).toBe(false);
        expect(r1?.strength).toBeGreaterThan(r2?.strength ?? -Infinity);
        expect((r1?.strength ?? 0) - (r2?.strength ?? 0)).toBeCloseTo(10, 5);
    });

    it('increases strength by 10 when the fifth digit matches the preferred parity (Strong Odd bonus)', () => {
        const bonus = strongOddSnapshot(1, { p5Even: false }); // P5=ODD → bonus
        const noBonus = strongOddSnapshot(1, { p5Even: true }); // P5=EVEN → no bonus
        const r1 = evaluateGapPattern(bonus, 0.20, 0.20, 0.30, 0.30);
        const r2 = evaluateGapPattern(noBonus, 0.20, 0.20, 0.30, 0.30);
        expect(r1?.fifthDigitBonus).toBe(true);
        expect(r2?.fifthDigitBonus).toBe(false);
        expect(r1?.strength).toBeGreaterThan(r2?.strength ?? -Infinity);
        expect((r1?.strength ?? 0) - (r2?.strength ?? 0)).toBeCloseTo(10, 5);
    });

    it('evaluates each of the four gaps independently against its own max threshold', () => {
        // Top-5: 9(ODD), 2(EVEN), 4(EVEN), 6(EVEN), 8(EVEN).
        // G1 = 11.2 - 11.0 = 0.2 (≤ 0.20 → PASS)
        // G2 = 11.0 - 10.8 = 0.2 (≤ 0.20 → PASS)
        // G3 = 10.8 - 10.0 = 0.8 (> 0.30 → FAIL)
        // G4 = 10.0 -  9.7 = 0.3 (≤ 0.30 → PASS)
        const counts = [95, 95, 110, 95, 108, 95, 100, 93, 97, 112];
        const snapshot = snapshotFromCounts(counts);
        const result = evaluateGapPattern(snapshot, 0.20, 0.20, 0.30, 0.30);
        expect(result).not.toBeNull();
        expect(result?.gaps).toHaveLength(4);
        // The third gap (P3 - P4) must exceed its configured max.
        expect(result?.gaps[2]).toBeGreaterThan(0.30);
        expect(result?.gapsPass).toBe(false);
        // The other three gaps individually fit their configured maxes.
        expect(result?.gaps[0]).toBeLessThanOrEqual(0.20);
        expect(result?.gaps[1]).toBeLessThanOrEqual(0.20);
        expect(result?.gaps[3]).toBeLessThanOrEqual(0.30);
        // Parity still matches → weaker_even (not no_pattern).
        expect(result?.signal).toBe('weaker_even');
    });

    it('treats gap == max as a pass (inclusive boundary) and gap > max by 0.01 as a fail', () => {
        // Top-5: 9(ODD), 2(EVEN), 4(EVEN), 6(EVEN), 8(EVEN).
        // G1 = 20.0 - 18.0 = 2.0
        // G2 = 18.0 - 16.0 = 2.0
        // G3 = 16.0 - 13.0 = 3.0
        // G4 = 13.0 - 10.0 = 3.0
        const counts = [46, 46, 180, 46, 160, 46, 130, 46, 100, 200];
        const snapshot = snapshotFromCounts(counts);

        // Set maxes equal to the gaps: every gap sits on its boundary → pass.
        const onBoundary = evaluateGapPattern(snapshot, 2.0, 2.0, 3.0, 3.0);
        expect(onBoundary?.gapsPass).toBe(true);
        expect(onBoundary?.signal).toBe('strong_even');

        // Tighten G3 by 0.01: G3 (3.0) > max (2.99) → fails G3 only → demote to weaker_even.
        const overBoundary = evaluateGapPattern(snapshot, 2.0, 2.0, 2.99, 3.0);
        expect(overBoundary?.gapsPass).toBe(false);
        expect(overBoundary?.signal).toBe('weaker_even');
    });

    it('rounds gap values to 2 decimal places (matches spec)', () => {
        // Top-5 with gaps that need 1-decimal precision (clean under integer counts
        // and sampleSize=1000). The engine's round2 must preserve them exactly
        // and not introduce floating-point noise.
        const counts = [76, 76, 153, 76, 100, 76, 90, 75, 78, 200];
        const snapshot = snapshotFromCounts(counts);
        const result = evaluateGapPattern(snapshot, 5, 6, 2, 2);
        expect(result).not.toBeNull();
        expect(result?.gaps).toEqual([4.7, 5.3, 1.0, 1.2]);
        // Every gap value must have at most 2 decimal places.
        result?.gaps.forEach(gap => {
            const rounded = Math.round(gap * 100) / 100;
            expect(gap).toBeCloseTo(rounded, 10);
        });
    });

    it('ranks stronger markets higher and keeps ALL markets visible (does not filter)', () => {
        const strong = buildMarketResult(
            'R_100',
            evaluateGapPattern(strongEvenSnapshot(), 0.20, 0.20, 0.30, 0.30),
        );
        const weaker = buildMarketResult(
            'R_50',
            evaluateGapPattern(weakerEvenSnapshot(), 0.20, 0.20, 0.30, 0.30),
        );
        const none = buildMarketResult(
            'R_25',
            evaluateGapPattern(noPatternSnapshot(), 0.20, 0.20, 0.30, 0.30),
        );
        // Manually override strength to force a known ordering — the ranker sorts
        // by strength desc and keeps every market (no filtering).
        const inputs: GapPatternMarketResult[] = [
            { ...none, strength: -50 },
            { ...weaker, strength: 100 },
            { ...strong, strength: 200 },
        ];
        const ranked = rankGapPatternMarkets(inputs);
        expect(ranked).toHaveLength(3); // all markets visible — no filtering
        expect(ranked[0].symbol).toBe('R_100');
        expect(ranked[1].symbol).toBe('R_50');
        expect(ranked[2].symbol).toBe('R_25');
    });

    it('breaks strength ties alphabetically by symbol for deterministic ordering', () => {
        const base = evaluateGapPattern(strongEvenSnapshot(), 0.20, 0.20, 0.30, 0.30);
        if (!base) throw new Error('base snapshot unexpectedly null');
        const a = buildMarketResult('R_75', base);
        const b = buildMarketResult('R_10', base);
        const c = buildMarketResult('R_25', base);
        const ranked = rankGapPatternMarkets([a, b, c]);
        expect(ranked.map(r => r.symbol)).toEqual(['R_10', 'R_25', 'R_75']);
    });

    it('does not mutate the input array (returns a new sorted array)', () => {
        const base = evaluateGapPattern(strongEvenSnapshot(), 0.20, 0.20, 0.30, 0.30);
        if (!base) throw new Error('base snapshot unexpectedly null');
        const a = buildMarketResult('R_75', base);
        const b = buildMarketResult('R_10', base);
        const input: GapPatternMarketResult[] = [a, b];
        const ranked = rankGapPatternMarkets(input);
        // Input order must be unchanged.
        expect(input[0].symbol).toBe('R_75');
        expect(input[1].symbol).toBe('R_10');
        // Output must be sorted.
        expect(ranked.map(r => r.symbol)).toEqual(['R_10', 'R_75']);
    });
});
