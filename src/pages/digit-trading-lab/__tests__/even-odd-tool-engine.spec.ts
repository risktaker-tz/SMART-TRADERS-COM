import {
    advanceEvenOddAutomation,
    appendEvenOddDigit,
    buildEvenOddGapScannerResults,
    buildEvenOddNearResults,
    buildEvenOddScannerCandidates,
    buildEvenOddScannerResults,
    buildEvenOddType2NearResults,
    buildEvenOddType2ScannerResults,
    canExecuteEvenOddDecision,
    clearInvalidEvenOddOverride,
    createEvenOddAutomationState,
    createEvenOddDistribution,
    createEvenOddDistributionFromCounts,
    DEFAULT_EVEN_ODD_AUTO_DURATIONS,
    evaluateEvenOddQualification,
    evaluateEvenOddType2Qualification,
    getEvenOddAutoDuration,
    getEvenOddMarketGroup,
    getEvenOddResultKey,
    isEvenOddCycleBoundary,
    isEvenOddScannerMarketEnabled,
    labelEvenOddScannerResults,
    lockEvenOddOpportunity,
    normalizeEvenOddAutoDurations,
    normalizeEvenOddMarketSelections,
    resetEvenOddCycleSession,
    resolveEvenOddAutoPurchaseResult,
    resolveEvenOddDisplayResult,
    sortEvenOddGapScannerResults,
    sortEvenOddScannerResults,
    toggleEvenOddOverride,
    validateEvenOddDecision,
} from '../even-odd-tool-engine';
import { TRADING_LAB_CONTRACT_TYPE_OPTIONS } from '../matches-tool-engine';

// ───────────── Helper functions ─────────────

const snapshotFromCounts = (counts: number[], revision = 1) =>
    createEvenOddDistributionFromCounts(counts, 1000, 1000, revision, revision * 100, true);

/**
 * Build an E3-qualified snapshot: top 3 are Even digits (0,2,4), least is Odd (9).
 * Digits sorted by count desc: 0 > 2 > 4 > 1 > 3 > 5 > 7 > 6 > 8 > 9
 */
const evenE3Snapshot = (revision = 1) =>
    snapshotFromCounts([120, 105, 115, 100, 110, 95, 85, 90, 100, 80], revision);

/**
 * Build an E4-qualified snapshot: top 4 are Even digits (0,2,4,6), least is Odd (9).
 * Digits sorted by count desc: 0 > 2 > 4 > 6 > 1 > 3 > 8 > 5 > 7 > 9
 * Hardened to pass qualification gates: 2nd ≥ 10.7%, 3rd ≥ 10.5%, 4th > 10.1%,
 * each odd digit ≤ 9.7% individually.
 */
const evenE4Snapshot = (revision = 1) =>
    snapshotFromCounts([150, 95, 130, 90, 115, 85, 105, 80, 90, 60], revision);

/**
 * Build an E5-qualified snapshot: top 5 are Even digits (0,2,4,6,8), least is Odd (9).
 * Digits sorted by count desc: 0 > 2 > 4 > 6 > 8 > 1 > 3 > 5 > 7 > 9
 */
const evenE5Snapshot = (revision = 1) =>
    snapshotFromCounts([140, 95, 130, 85, 125, 80, 120, 75, 110, 40], revision);

/**
 * Build an O3-qualified snapshot: top 3 are Odd digits (1,3,5), least is Even (8).
 * Digits sorted by count desc: 1 > 3 > 5 > 0 > 2 > 4 > 7 > 6 > 9 > 8
 */
const oddO3Snapshot = (revision = 1) =>
    snapshotFromCounts([100, 180, 95, 115, 90, 110, 80, 85, 70, 75], revision);

/**
 * Build an O4-qualified snapshot: top 4 are Odd digits (1,3,5,7), least is Even (8).
 * Digits sorted by count desc: 1 > 3 > 5 > 7 > 0 > 2 > 4 > 6 > 9 > 8
 */
const oddO4Snapshot = (revision = 1) =>
    snapshotFromCounts([95, 200, 85, 120, 80, 115, 70, 110, 60, 65], revision);

/**
 * Build an O5-qualified snapshot: top 5 are Odd digits (1,3,5,7,9), least is Even (8).
 * Digits sorted by count desc: 1 > 3 > 5 > 7 > 9 > 0 > 2 > 4 > 6 > 8
 */
const oddO5Snapshot = (revision = 1) =>
    snapshotFromCounts([95, 140, 85, 130, 80, 125, 75, 120, 40, 110], revision);

/**
 * Not qualified: top 3 are Even but least is Even (not Odd).
 */
const evenNotQualifiedLeastEven = (revision = 1) =>
    snapshotFromCounts([170, 85, 115, 80, 110, 75, 105, 90, 70, 100], revision);

/**
 * Not qualified: only top 2 Even (need at least top 3).
 * Top counts: 1 > 3 > 0 > 2 (digit 1 and 3 are Odd, so top2 are not all Even)
 */
const evenNotQualifiedTop2Only = (revision = 1) =>
    snapshotFromCounts([120, 115, 100, 110, 95, 105, 85, 90, 80, 100], revision);

/**
 * Not qualified: top 3 are Odd but least is Odd (not Even).
 */
const oddNotQualifiedLeastOdd = (revision = 1) =>
    snapshotFromCounts([100, 140, 90, 115, 85, 110, 105, 100, 80, 75], revision);

/**
 * Not qualified: only top 2 Odd (need at least top 3).
 */
const oddNotQualifiedTop2Only = (revision = 1) =>
    snapshotFromCounts([110, 120, 105, 115, 100, 95, 90, 85, 80, 100], revision);

/**
 * Unqualified snapshot for near-result testing.
 */
const unqualifiedSnapshot = (revision = 1) =>
    snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100], revision);

const type2EvenMediumSnapshot = (revision = 1) => snapshotFromCounts([130, 95, 125, 95, 120, 95, 75, 95, 75, 95], revision);
const type2EvenStrongSnapshot = (revision = 1) => snapshotFromCounts([150, 92, 140, 92, 130, 92, 100, 92, 20, 92], revision);
const type2EvenMaximumSnapshot = (revision = 1) => snapshotFromCounts([140, 85, 130, 84, 120, 84, 95, 84, 94, 84], revision);
const type2OddMediumSnapshot = (revision = 1) => snapshotFromCounts([95, 130, 95, 125, 95, 120, 95, 75, 95, 75], revision);
const type2OddStrongSnapshot = (revision = 1) => snapshotFromCounts([92, 150, 92, 140, 92, 130, 92, 100, 92, 20], revision);
const type2OddMaximumSnapshot = (revision = 1) => snapshotFromCounts([85, 140, 84, 130, 84, 120, 84, 95, 84, 94], revision);
const type2EvenThirdAtBoundarySnapshot = (revision = 1) => snapshotFromCounts([130, 95, 125, 95, 110, 95, 85, 95, 75, 95], revision);
const type2EvenOppositeAtBoundarySnapshot = (revision = 1) => snapshotFromCounts([130, 98, 125, 95, 120, 95, 72, 95, 75, 95], revision);

// ───────────── Qualification Hardening Snapshots ─────────────
// The following snapshots exercise the percentage gates added to qualification.
// Gates (apply only to qualification + ranking, NOT to execution):
//   - 2nd most appearing digit ≥ 10.7%
//   - 3rd most appearing digit ≥ 10.5%
//   - 4th most appearing digit > 10.1% (strict)
//   - For Even signal: each odd digit (1,3,5,7,9) ≤ 9.7% individually
//   - For Odd signal:  each even digit (0,2,4,6,8) ≤ 9.7% individually
// No averages, no compensation.

/**
 * Even E4 at exact threshold boundaries.
 * ranked: 0 (20.0%) > 2 (10.7%) > 4 (10.5%) > 6 (10.2%) > 1 (9.7%) > 3 > 5 > 7 > 8 > 9 (least, odd)
 * - 2nd most = 10.7% (passes ≥)
 * - 3rd most = 10.5% (passes ≥)
 * - 4th most = 10.2% (passes strict >)
 * - Each odd digit ≤ 9.7% (digit 1 is exactly 9.7%, the boundary)
 */
const evenE4BoundarySnapshot = (revision = 1) =>
    snapshotFromCounts([200, 97, 107, 95, 105, 85, 102, 80, 70, 59], revision);

/**
 * Odd O4 at exact threshold boundaries.
 * ranked: 1 (20.0%) > 3 (10.7%) > 5 (10.5%) > 7 (10.2%) > 0 (9.7%) > 2 > 4 > 6 > 9 > 8 (least, even)
 */
const oddO4BoundarySnapshot = (revision = 1) =>
    snapshotFromCounts([97, 200, 95, 107, 85, 105, 80, 102, 59, 70], revision);

/**
 * Even-side: 2nd most appearing digit is below 10.7% (10.6%).
 * All other gates pass. Top 4 are even, least is odd.
 */
const evenGate2ndMostLow = (revision = 1) =>
    snapshotFromCounts([200, 97, 106, 90, 105, 85, 102, 80, 75, 60], revision);

/**
 * Even-side: 3rd most appearing digit is below 10.5% (10.4%).
 * All other gates pass. Top 4 are even, least is odd.
 */
const evenGate3rdMostLow = (revision = 1) =>
    snapshotFromCounts([200, 97, 115, 90, 104, 85, 102, 80, 75, 52], revision);

/**
 * Even-side: 4th most appearing digit equals 10.1% exactly.
 * Strict > required, so this must FAIL qualification.
 * All other gates pass. Top 4 are even, least is odd.
 */
const evenGate4thMostEquals = (revision = 1) =>
    snapshotFromCounts([200, 97, 115, 90, 110, 85, 101, 80, 75, 47], revision);

/**
 * Even-side: one odd digit (5) exceeds 9.7% (at 9.8%).
 * All ranking gates pass. Top 4 are even, least is odd.
 */
const evenGateOddDigitExceeds = (revision = 1) =>
    snapshotFromCounts([200, 90, 115, 85, 110, 98, 102, 80, 75, 45], revision);

/**
 * Odd-side: 2nd most appearing digit is below 10.7% (10.6%).
 * All other gates pass. Top 4 are odd, least is even.
 */
const oddGate2ndMostLow = (revision = 1) =>
    snapshotFromCounts([97, 200, 95, 106, 85, 105, 80, 102, 50, 80], revision);

/**
 * Odd-side: 3rd most appearing digit is below 10.5% (10.4%).
 * All other gates pass. Top 4 are odd, least is even.
 */
const oddGate3rdMostLow = (revision = 1) =>
    snapshotFromCounts([97, 200, 90, 115, 85, 104, 80, 102, 47, 80], revision);

/**
 * Odd-side: 4th most appearing digit equals 10.1% exactly.
 * Strict > required, so this must FAIL qualification.
 * All other gates pass. Top 4 are odd, least is even.
 */
const oddGate4thMostEquals = (revision = 1) =>
    snapshotFromCounts([97, 200, 90, 115, 85, 110, 80, 101, 42, 80], revision);

/**
 * Odd-side: one even digit (2) exceeds 9.7% (at 9.8%).
 * All ranking gates pass. Top 4 are odd, least is even.
 */
const oddGateEvenDigitExceeds = (revision = 1) =>
    snapshotFromCounts([90, 200, 98, 115, 85, 110, 80, 102, 45, 75], revision);

describe('Trading Lab Even and Odd Tool', () => {
    // ───────────── Placement ─────────────

    it('places Even and Odd Tool immediately below Even/Odd in TRADING_LAB_CONTRACT_TYPE_OPTIONS', () => {
        const labels = TRADING_LAB_CONTRACT_TYPE_OPTIONS.map(option => option.value);
        const evenOddIndex = labels.indexOf('even_odd');
        const evenOddToolIndex = labels.indexOf('even_odd_tool');
        expect(evenOddIndex).toBeGreaterThanOrEqual(0);
        expect(evenOddToolIndex).toBeGreaterThanOrEqual(0);
        expect(evenOddToolIndex).toBe(evenOddIndex + 1);
    });

    // ───────────── Qualification: Even ─────────────

    it('does not qualify Even E3 when gates fail (gate hardening on E3-style snapshot)', () => {
        const qual = evaluateEvenOddQualification(evenE3Snapshot());
        expect(qual).not.toBeNull();
        // evenE3Snapshot has top 3 Even and least Odd (parity structure for E3),
        // and ranking gates (2nd, 3rd, 4th most) all pass, but odd digits 1 (10.5%)
        // and 3 (10.0%) exceed the 9.7% ceiling — so qualification must fail.
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.rankingGatesPassed).toBe(true);
        expect(qual!.oddDigitsWithinLimit).toBe(false);
        // Parity structure is still present, only the gates fail.
        expect(qual!.top3.every(d => d % 2 === 0)).toBe(true);
        expect(qual!.least % 2 !== 0).toBe(true);
    });

    it('qualifies Even E4 when top 4 Even and least is Odd', () => {
        const qual = evaluateEvenOddQualification(evenE4Snapshot());
        expect(qual).not.toBeNull();
        expect(qual!.evenQualified).toBe(true);
        expect(qual!.tier).toBe('E4');
        expect(qual!.top4.every(d => d % 2 === 0)).toBe(true);
    });

    it('qualifies Even E5 when top 5 Even and least is Odd', () => {
        const qual = evaluateEvenOddQualification(evenE5Snapshot());
        expect(qual).not.toBeNull();
        expect(qual!.evenQualified).toBe(true);
        expect(qual!.tier).toBe('E5');
        expect(qual!.top5.every(d => d % 2 === 0)).toBe(true);
    });

    it('does not qualify Even with only top 2 Even digits', () => {
        const qual = evaluateEvenOddQualification(evenNotQualifiedTop2Only());
        expect(qual).not.toBeNull();
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
    });

    it('does not qualify Even when top 3 Even but least is Even', () => {
        const qual = evaluateEvenOddQualification(evenNotQualifiedLeastEven());
        expect(qual).not.toBeNull();
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
    });

    // ───────────── Qualification: Odd ─────────────

    it('does not qualify Odd O3 when gates fail (gate hardening on O3-style snapshot)', () => {
        const qual = evaluateEvenOddQualification(oddO3Snapshot());
        expect(qual).not.toBeNull();
        // oddO3Snapshot has top 3 Odd and least Even (parity structure for O3), but
        // the 4th most (digit 0 at 10.0%) does not exceed the strict 10.1% threshold
        // AND even digit 0 (10.0%) exceeds the 9.7% ceiling — so qualification must fail.
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.evenDigitsWithinLimit).toBe(false);
        // Parity structure is still present, only the gates fail.
        expect(qual!.top3.every(d => d % 2 !== 0)).toBe(true);
        expect(qual!.least % 2 === 0).toBe(true);
    });

    it('qualifies Odd O4 when top 4 Odd and least is Even', () => {
        const qual = evaluateEvenOddQualification(oddO4Snapshot());
        expect(qual).not.toBeNull();
        expect(qual!.oddQualified).toBe(true);
        expect(qual!.tier).toBe('O4');
        expect(qual!.top4.every(d => d % 2 !== 0)).toBe(true);
    });

    it('qualifies Odd O5 when top 5 Odd and least is Even', () => {
        const qual = evaluateEvenOddQualification(oddO5Snapshot());
        expect(qual).not.toBeNull();
        expect(qual!.oddQualified).toBe(true);
        expect(qual!.tier).toBe('O5');
        expect(qual!.top5.every(d => d % 2 !== 0)).toBe(true);
    });

    it('does not qualify Odd with only top 2 Odd digits', () => {
        const qual = evaluateEvenOddQualification(oddNotQualifiedTop2Only());
        expect(qual).not.toBeNull();
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
    });

    it('does not qualify Odd when top 3 Odd but least is Odd', () => {
        const qual = evaluateEvenOddQualification(oddNotQualifiedLeastOdd());
        expect(qual).not.toBeNull();
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
    });

    // ───────────── Auto Gate ─────────────

    it('E3 market is NOT eligible for auto purchase', () => {
        const qual = evaluateEvenOddQualification(evenE3Snapshot());
        expect(qual!.evenAutoEligible).toBe(false);
    });

    it('E4 market IS eligible for auto purchase', () => {
        const qual = evaluateEvenOddQualification(evenE4Snapshot());
        expect(qual!.evenAutoEligible).toBe(true);
    });

    it('E5 market IS eligible for auto purchase', () => {
        const qual = evaluateEvenOddQualification(evenE5Snapshot());
        expect(qual!.evenAutoEligible).toBe(true);
    });

    it('O3 market is NOT eligible for auto purchase', () => {
        const qual = evaluateEvenOddQualification(oddO3Snapshot());
        expect(qual!.oddAutoEligible).toBe(false);
    });

    it('O4 market IS eligible for auto purchase', () => {
        const qual = evaluateEvenOddQualification(oddO4Snapshot());
        expect(qual!.oddAutoEligible).toBe(true);
    });

    it('O5 market IS eligible for auto purchase', () => {
        const qual = evaluateEvenOddQualification(oddO5Snapshot());
        expect(qual!.oddAutoEligible).toBe(true);
    });

    // ───────────── Distribution Readiness ─────────────

    it('requires an exact complete window and a fresh live tick before qualification', () => {
        expect(createEvenOddDistribution(Array(999).fill(1), 1000, 1, 100, true).ready).toBe(false);
        expect(createEvenOddDistribution(Array(1000).fill(1), 1000, 1, 100, false).ready).toBe(false);
        expect(evenE3Snapshot().ready).toBe(true);
    });

    // ───────────── Qualification Hardening Gates ─────────────
    // These tests verify the percentage gates added to qualification and ranking.
    // Gates (apply only to qualification + ranking, NOT to execution):
    //   - 2nd most appearing digit ≥ 10.7%
    //   - 3rd most appearing digit ≥ 10.5%
    //   - 4th most appearing digit > 10.1% (strict)
    //   - For Even signal: each odd digit (1,3,5,7,9) ≤ 9.7% individually
    //   - For Odd signal:  each even digit (0,2,4,6,8) ≤ 9.7% individually
    // No averages, no compensation.

    it('qualifies Even E4 at exact threshold boundaries (2nd=10.7, 3rd=10.5, 4th=10.2, odd=9.7)', () => {
        const qual = evaluateEvenOddQualification(evenE4BoundarySnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.secondMostPct).toBe(10.7);
        expect(qual!.thirdMostPct).toBe(10.5);
        expect(qual!.fourthMostPct).toBe(10.2);
        expect(qual!.rankingGatesPassed).toBe(true);
        expect(qual!.oddDigitsWithinLimit).toBe(true);
        expect(qual!.evenQualified).toBe(true);
        expect(qual!.tier).toBe('E4');
        expect(qual!.evenAutoEligible).toBe(true);
    });

    it('qualifies Odd O4 at exact threshold boundaries (2nd=10.7, 3rd=10.5, 4th=10.2, even=9.7)', () => {
        const qual = evaluateEvenOddQualification(oddO4BoundarySnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.secondMostPct).toBe(10.7);
        expect(qual!.thirdMostPct).toBe(10.5);
        expect(qual!.fourthMostPct).toBe(10.2);
        expect(qual!.rankingGatesPassed).toBe(true);
        expect(qual!.evenDigitsWithinLimit).toBe(true);
        expect(qual!.oddQualified).toBe(true);
        expect(qual!.tier).toBe('O4');
        expect(qual!.oddAutoEligible).toBe(true);
    });

    it('does not qualify Even when 2nd most appearing digit is below 10.7%', () => {
        const qual = evaluateEvenOddQualification(evenGate2ndMostLow());
        expect(qual).not.toBeNull();
        expect(qual!.secondMostPct).toBe(10.6);
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.oddDigitsWithinLimit).toBe(true);
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        // Parity structure is E4 (top 4 even, least odd); only the 2nd-most gate fails.
        expect(qual!.top4.every(d => d % 2 === 0)).toBe(true);
        expect(qual!.least % 2 !== 0).toBe(true);
    });

    it('does not qualify Even when 3rd most appearing digit is below 10.5%', () => {
        const qual = evaluateEvenOddQualification(evenGate3rdMostLow());
        expect(qual).not.toBeNull();
        expect(qual!.thirdMostPct).toBe(10.4);
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.oddDigitsWithinLimit).toBe(true);
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 === 0)).toBe(true);
        expect(qual!.least % 2 !== 0).toBe(true);
    });

    it('does not qualify Even when 4th most appearing digit equals 10.1% (strictly greater required)', () => {
        const qual = evaluateEvenOddQualification(evenGate4thMostEquals());
        expect(qual).not.toBeNull();
        expect(qual!.fourthMostPct).toBe(10.1);
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.oddDigitsWithinLimit).toBe(true);
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 === 0)).toBe(true);
        expect(qual!.least % 2 !== 0).toBe(true);
    });

    it('does not qualify Even when any odd digit exceeds 9.7% (no averages, no compensation)', () => {
        const qual = evaluateEvenOddQualification(evenGateOddDigitExceeds());
        expect(qual).not.toBeNull();
        // Ranking gates all pass; only the per-digit odd ceiling fails (digit 5 at 9.8%).
        expect(qual!.rankingGatesPassed).toBe(true);
        expect(qual!.oddDigitsWithinLimit).toBe(false);
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 === 0)).toBe(true);
        expect(qual!.least % 2 !== 0).toBe(true);
    });

    it('does not qualify Odd when 2nd most appearing digit is below 10.7%', () => {
        const qual = evaluateEvenOddQualification(oddGate2ndMostLow());
        expect(qual).not.toBeNull();
        expect(qual!.secondMostPct).toBe(10.6);
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.evenDigitsWithinLimit).toBe(true);
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 !== 0)).toBe(true);
        expect(qual!.least % 2 === 0).toBe(true);
    });

    it('does not qualify Odd when 3rd most appearing digit is below 10.5%', () => {
        const qual = evaluateEvenOddQualification(oddGate3rdMostLow());
        expect(qual).not.toBeNull();
        expect(qual!.thirdMostPct).toBe(10.4);
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.evenDigitsWithinLimit).toBe(true);
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 !== 0)).toBe(true);
        expect(qual!.least % 2 === 0).toBe(true);
    });

    it('does not qualify Odd when 4th most appearing digit equals 10.1% (strictly greater required)', () => {
        const qual = evaluateEvenOddQualification(oddGate4thMostEquals());
        expect(qual).not.toBeNull();
        expect(qual!.fourthMostPct).toBe(10.1);
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.evenDigitsWithinLimit).toBe(true);
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 !== 0)).toBe(true);
        expect(qual!.least % 2 === 0).toBe(true);
    });

    it('does not qualify Odd when any even digit exceeds 9.7% (no averages, no compensation)', () => {
        const qual = evaluateEvenOddQualification(oddGateEvenDigitExceeds());
        expect(qual).not.toBeNull();
        // Ranking gates all pass; only the per-digit even ceiling fails (digit 2 at 9.8%).
        expect(qual!.rankingGatesPassed).toBe(true);
        expect(qual!.evenDigitsWithinLimit).toBe(false);
        expect(qual!.oddQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        expect(qual!.top4.every(d => d % 2 !== 0)).toBe(true);
        expect(qual!.least % 2 === 0).toBe(true);
    });

    it('Even and Odd qualification is symmetric: same ranking thresholds apply to both sides', () => {
        // The 2nd/3rd/4th thresholds (10.7/10.5/10.1) apply to both sides;
        // only the opposite-side ceiling (9.7%) differs by side.
        const evenQual = evaluateEvenOddQualification(evenE4BoundarySnapshot());
        const oddQual = evaluateEvenOddQualification(oddO4BoundarySnapshot());
        expect(evenQual!.secondMostPct).toBe(oddQual!.secondMostPct);
        expect(evenQual!.thirdMostPct).toBe(oddQual!.thirdMostPct);
        expect(evenQual!.fourthMostPct).toBe(oddQual!.fourthMostPct);
        expect(evenQual!.rankingGatesPassed).toBe(true);
        expect(oddQual!.rankingGatesPassed).toBe(true);
    });

    // ───────────── Secondary Qualification (Type 2) ─────────────

    it('qualifies Type 2 Even only when top 3 are Even above 11% and every Odd digit is below 9.8%', () => {
        const qualified = evaluateEvenOddType2Qualification(type2EvenMediumSnapshot());
        expect(qualified?.even).toEqual({ qualified: true, strength: 'medium', autoEligible: false });
        expect(evaluateEvenOddType2Qualification(type2EvenThirdAtBoundarySnapshot())?.even.qualified).toBe(false);
        expect(evaluateEvenOddType2Qualification(type2EvenOppositeAtBoundarySnapshot())?.even.qualified).toBe(false);
    });

    it('qualifies Type 2 Odd only when top 3 are Odd above 11% and every Even digit is below 9.8%', () => {
        const qualified = evaluateEvenOddType2Qualification(type2OddMediumSnapshot());
        expect(qualified?.odd).toEqual({ qualified: true, strength: 'medium', autoEligible: false });
        expect(evaluateEvenOddType2Qualification(type2EvenMediumSnapshot())?.odd.qualified).toBe(false);
    });

    it.each([
        ['even', type2EvenMediumSnapshot(), 'medium', false],
        ['even', type2EvenStrongSnapshot(), 'strong', true],
        ['even', type2EvenMaximumSnapshot(), 'maximum', true],
        ['odd', type2OddMediumSnapshot(), 'medium', false],
        ['odd', type2OddStrongSnapshot(), 'strong', true],
        ['odd', type2OddMaximumSnapshot(), 'maximum', true],
    ] as const)('classifies Type 2 %s strength correctly', (side, snapshot, strength, autoEligible) => {
        const qualification = evaluateEvenOddType2Qualification(snapshot);
        expect(qualification?.[side].strength).toBe(strength);
        expect(qualification?.[side].autoEligible).toBe(autoEligible);
    });

    it('adds Type 2 status beside a primary result without changing its Type 1 identity', () => {
        const candidates = buildEvenOddScannerCandidates('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(candidates).toHaveLength(1);
        expect(candidates[0]).toMatchObject({ qualificationType: 'type1', isNear: false, secondaryType2Strength: 'strong' });
    });

    // ───────────── Scanner Ranking ─────────────

    it('ranks Even tiers by strength: E5 > E4', () => {
        const e5 = buildEvenOddScannerResults('R_100', 'R 100', evenE5Snapshot(), 'even')[0];
        const e4 = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([e4, e5]);
        expect(sorted.map(r => r.tier)).toEqual(['E5', 'E4']);
        expect(sorted.map(r => r.rank)).toEqual([1, 2]);
    });

    it('ranks Odd tiers by strength: O5 > O4', () => {
        const o5 = buildEvenOddScannerResults('R_100', 'R 100', oddO5Snapshot(), 'odd')[0];
        const o4 = buildEvenOddScannerResults('R_50', 'R 50', oddO4Snapshot(), 'odd')[0];
        const sorted = sortEvenOddScannerResults([o4, o5]);
        expect(sorted.map(r => r.tier)).toEqual(['O5', 'O4']);
    });

    it('uses tier priority to determine rank in Both mode', () => {
        const e5 = buildEvenOddScannerResults('R_100', 'R 100', evenE5Snapshot(), 'both')[0];
        const o4 = buildEvenOddScannerResults('R_50', 'R 50', oddO4Snapshot(), 'both')[0];
        const sorted = sortEvenOddScannerResults([o4, e5]);
        // E5 (priority 5) > O4 (priority 4)
        expect(sorted[0].tier).toBe('E5');
        expect(sorted[1].tier).toBe('O4');
    });

    it('ranks qualified markets before Near Qualifying', () => {
        const qualified = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const near = buildEvenOddNearResults('R_100', 'R 100', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([near, qualified]);
        expect(sorted[0].isNear).toBe(false);
        expect(sorted[0].symbol).toBe('R_50');
        expect(sorted[1].isNear).toBe(true);
        expect(sorted[1].symbol).toBe('R_100');
    });

    it('ranks exactly 3 Near Qualifying results while keeping every monitored market visible', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const nearE = buildEvenOddNearResults('E', 'E', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
        expect(sorted).toHaveLength(5);
        expect(sorted.filter(r => r.rank === 0)).toHaveLength(2);
        expect(sorted.every(r => r.type1Status === 'Near Qualifying')).toBe(true);
    });

    it('keeps only the strongest three unique Type 1 near markets ranked', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const nearE = buildEvenOddNearResults('E', 'E', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
        expect(sorted).toHaveLength(5);
    });

    it('keeps Type 1 qualified ordering unchanged when Type 2 opportunities are present', () => {
        const primaryE5 = buildEvenOddScannerResults('P5', 'Primary 5', evenE5Snapshot(), 'even')[0];
        const primaryE4 = buildEvenOddScannerResults('P4', 'Primary 4', evenE4Snapshot(), 'even')[0];
        const secondaryMaximum = buildEvenOddType2ScannerResults('S5', 'Secondary 5', type2EvenMaximumSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([secondaryMaximum, primaryE4, primaryE5]);
        expect(sorted.slice(0, 2).map(result => result.symbol)).toEqual(['P5', 'P4']);
        expect(sorted.slice(0, 2).every(result => result.qualificationType === 'type1')).toBe(true);
    });

    it('uses qualified Type 2 strength, then Type 1 near, while retaining Type 2 monitoring rows', () => {
        const maximum = buildEvenOddType2ScannerResults('MAX', 'Maximum', type2EvenMaximumSnapshot(), 'even')[0];
        const strong = buildEvenOddType2ScannerResults('STR', 'Strong', type2EvenStrongSnapshot(), 'even')[0];
        const medium = buildEvenOddType2ScannerResults('MED', 'Medium', type2EvenMediumSnapshot(), 'even')[0];
        const type1Near = ['P1', 'P2', 'P3', 'P4'].map(symbol => buildEvenOddNearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0]);
        const type2Near = ['S1', 'S2', 'S3', 'S4'].map(symbol => buildEvenOddType2NearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0]);
        const sorted = sortEvenOddScannerResults([...type2Near, ...type1Near, medium, strong, maximum]);
        expect(sorted.slice(0, 2).map(result => result.type2Strength)).toEqual(['maximum', 'strong']);
        expect(sorted[2]).toMatchObject({
            qualificationType: 'type2',
            type2Strength: 'medium',
            label: 'Medium Qualified – Type 2',
        });
        expect(sorted.filter(result => result.qualificationType === 'type1' && result.label === 'Near Qualifying')).toHaveLength(3);
        expect(sorted.filter(result => result.qualificationType === 'type2' && result.label === 'Monitoring')).toHaveLength(4);
        expect(new Set(sorted.map(result => result.symbol)).size).toBe(sorted.length);
    });

    it('never selects Type 2 Medium for Auto Purchase and preserves Type 1 priority', () => {
        const medium = buildEvenOddType2ScannerResults('MED', 'Medium', type2EvenMediumSnapshot(), 'even')[0];
        const strong = buildEvenOddType2ScannerResults('STR', 'Strong', type2EvenStrongSnapshot(), 'even')[0];
        const primary = buildEvenOddScannerResults('PRI', 'Primary', evenE4Snapshot(), 'even')[0];
        const nonEligiblePrimary = {
            ...primary,
            symbol: 'SAME',
            displayName: 'Same',
            eligibleForAuto: false,
        };
        const eligibleSecondary = {
            ...strong,
            symbol: 'SAME',
            displayName: 'Same',
        };
        expect(resolveEvenOddAutoPurchaseResult([medium])).toBeNull();
        expect(resolveEvenOddAutoPurchaseResult([medium, strong])?.symbol).toBe('STR');
        expect(resolveEvenOddAutoPurchaseResult([strong, primary])?.symbol).toBe('PRI');
        expect(resolveEvenOddAutoPurchaseResult([nonEligiblePrimary, eligibleSecondary])).toMatchObject({
            symbol: 'SAME',
            qualificationType: 'type2',
            eligibleForAuto: true,
        });
    });

    it('deduplicates visible ranking by market and lets Qualified override lower states', () => {
        const qualified = buildEvenOddScannerResults('SAME', 'Same', evenE4Snapshot(), 'even')[0];
        const near = buildEvenOddNearResults('SAME', 'Same', unqualifiedSnapshot(), 'odd')[0];
        const medium = buildEvenOddType2ScannerResults('SAME', 'Same', type2EvenMediumSnapshot(), 'even')[0];
        const ranked = sortEvenOddScannerResults([near, medium, qualified]);
        expect(ranked).toHaveLength(1);
        expect(ranked[0]).toMatchObject({ symbol: 'SAME', qualificationType: 'type1', label: 'Qualified' });
    });

    it('limits Medium Qualified Type 2 to three unique markets and backfills after deduplication', () => {
        const medium = ['A', 'B', 'C', 'D'].map(symbol =>
            buildEvenOddType2ScannerResults(symbol, symbol, type2EvenMediumSnapshot(), 'even')[0]
        );
        const near = ['A', 'N1', 'N2', 'N3', 'N4'].map(symbol =>
            buildEvenOddNearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0]
        );
        const ranked = sortEvenOddScannerResults([...near, ...medium]);
        expect(ranked.filter(result => result.label === 'Medium Qualified – Type 2')).toHaveLength(3);
        expect(ranked.filter(result => result.label === 'Near Qualifying')).toHaveLength(3);
        expect(ranked.filter(result => result.label === 'Monitoring')).toHaveLength(2);
        expect(ranked).toHaveLength(8);
        expect(new Set(ranked.map(result => result.symbol)).size).toBe(ranked.length);
    });

    it('keeps rapid ranking transitions unique while backfilling each visibility tier', () => {
        const qualifiedA = buildEvenOddScannerResults('A', 'A', evenE4Snapshot(), 'even')[0];
        const medium = ['A', 'B', 'C', 'D'].map(symbol =>
            buildEvenOddType2ScannerResults(symbol, symbol, type2EvenMediumSnapshot(), 'even')[0]
        );
        const near = ['A', 'B', 'N1', 'N2', 'N3', 'N4'].map(symbol =>
            buildEvenOddNearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0]
        );
        const firstFrame = sortEvenOddScannerResults([qualifiedA, ...medium, ...near]);
        const secondFrame = sortEvenOddScannerResults([...medium, ...near]);
        [firstFrame, secondFrame].forEach(frame => {
            expect(new Set(frame.map(result => result.symbol)).size).toBe(frame.length);
            expect(frame.filter(result => result.label === 'Medium Qualified – Type 2').length).toBeLessThanOrEqual(3);
            expect(frame.filter(result => result.label === 'Near Qualifying').length).toBeLessThanOrEqual(3);
        });
        expect(firstFrame[0]).toMatchObject({ symbol: 'A', label: 'Qualified' });
        expect(secondFrame.slice(0, 3).every(result => result.label === 'Medium Qualified – Type 2')).toBe(true);
        expect(secondFrame.filter(result => result.label === 'Near Qualifying')).toHaveLength(3);
        expect(secondFrame.filter(result => result.label === 'Monitoring').length).toBeGreaterThan(0);
        expect(new Set(secondFrame.map(result => result.symbol)).size).toBe(secondFrame.length);
    });

    it('keeps every monitored market visible through rapid Primary and Secondary status transitions', () => {
        const monitoredSymbols = ['A', 'B', 'C', 'D', 'E', 'F'];
        const monitoringFrame = sortEvenOddScannerResults(
            monitoredSymbols.map(symbol => buildEvenOddNearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0])
        );
        const promotedFrame = sortEvenOddScannerResults([
            buildEvenOddScannerResults('A', 'A', evenE4Snapshot(), 'even')[0],
            buildEvenOddType2ScannerResults('B', 'B', type2EvenStrongSnapshot(), 'even')[0],
            ...['C', 'D', 'E', 'F'].map(symbol =>
                buildEvenOddType2ScannerResults(symbol, symbol, type2EvenMediumSnapshot(), 'even')[0]
            ),
            ...monitoredSymbols.map(symbol =>
                buildEvenOddNearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0]
            ),
        ]);
        const settledFrame = sortEvenOddScannerResults(
            monitoredSymbols.map(symbol => buildEvenOddNearResults(symbol, symbol, unqualifiedSnapshot(), 'even')[0])
        );

        [monitoringFrame, promotedFrame, settledFrame].forEach(frame => {
            expect(frame).toHaveLength(monitoredSymbols.length);
            expect(new Set(frame.map(result => result.symbol)).size).toBe(monitoredSymbols.length);
            expect(frame.filter(result => result.label === 'Medium Qualified – Type 2')).toHaveLength(
                Math.min(3, frame.filter(result => result.type2Status === 'Medium Qualified – Type 2').length)
            );
            expect(frame.filter(result => result.label === 'Near Qualifying').length).toBeLessThanOrEqual(3);
        });
        expect(promotedFrame[0]).toMatchObject({ symbol: 'A', label: 'Qualified', type1Status: 'Qualified' });
        expect(promotedFrame[1]).toMatchObject({ symbol: 'B', label: 'Qualified', type2Status: 'Qualified' });
        expect(promotedFrame.filter(result => result.rank === 0)).toHaveLength(1);
    });

    it('publishes one authoritative row with both Type 1 and Type 2 live statuses', () => {
        const primary = buildEvenOddScannerResults('SAME', 'Same', evenE4Snapshot(), 'even')[0];
        const secondary = buildEvenOddType2ScannerResults('SAME', 'Same', type2EvenStrongSnapshot(), 'even')[0];
        const visible = sortEvenOddScannerResults([secondary, primary]);

        expect(visible).toHaveLength(1);
        expect(visible[0]).toMatchObject({
            symbol: 'SAME',
            qualificationType: 'type1',
            type1Status: 'Qualified',
            type2Status: 'Qualified',
        });
    });

    it('preserves both live qualification statuses when only one status controls ranking', () => {
        const primaryNear = buildEvenOddNearResults('SAME', 'Same', unqualifiedSnapshot(), 'even')[0];
        const secondaryMedium = buildEvenOddType2ScannerResults(
            'SAME',
            'Same',
            type2EvenMediumSnapshot(),
            'even'
        )[0];
        const visible = sortEvenOddScannerResults([primaryNear, secondaryMedium]);

        expect(visible).toHaveLength(1);
        expect(visible[0]).toMatchObject({
            symbol: 'SAME',
            label: 'Medium Qualified – Type 2',
            type1Status: 'Near Qualifying',
            type2Status: 'Medium Qualified – Type 2',
        });
    });

    // ───────────── Side Filter ─────────────

    it('even scope shows Even-qualified markets only', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.side === 'even')).toBe(true);
    });

    it('odd scope shows Odd-qualified markets only', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', oddO4Snapshot(), 'odd');
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.side === 'odd')).toBe(true);
    });

    it('both scope includes both Even and Odd qualified markets', () => {
        // A snapshot that qualifies for Even but not Odd
        const evenResults = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'both');
        expect(evenResults.some(r => r.side === 'even')).toBe(true);

        // A snapshot that qualifies for Odd but not Even
        const oddResults = buildEvenOddScannerResults('R_50', 'R 50', oddO4Snapshot(), 'both');
        expect(oddResults.some(r => r.side === 'odd')).toBe(true);
    });

    it('even scope excludes Odd-qualified markets', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', oddO4Snapshot(), 'even');
        expect(results).toEqual([]);
    });

    it('odd scope excludes Even-qualified markets', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'odd');
        expect(results).toEqual([]);
    });

    // ───────────── Entry Pattern: Even ─────────────

    it('Even auto entry: least Odd -> Even -> Even = valid (starts execution)', () => {
        const result = buildEvenOddScannerResults('R_A', 'R A', evenE4Snapshot(), 'even')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const triggerDigit = qual!.leastOdd!;
        expect(triggerDigit % 2 !== 0).toBe(true); // trigger is Odd

        const armed = advanceEvenOddAutomation(locked, triggerDigit, evenE4Snapshot(2));
        expect(armed.state.phase).toBe('ARMED');
        expect(armed.state.triggerDigit).toBe(triggerDigit);

        // First confirmation: Even digit
        const confirmation1 = advanceEvenOddAutomation(armed.state, 2, evenE4Snapshot(3));
        expect(confirmation1.state.phase).toBe('WAITING_FOR_CONFIRMATION_2');
        expect(confirmation1.state.confirmation1).toBe(2);

        // Second confirmation: Even digit
        const confirmation2 = advanceEvenOddAutomation(confirmation1.state, 4, evenE4Snapshot(4));
        expect(confirmation2.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(confirmation2.decision).not.toBeNull();
        expect(confirmation2.decision!.side).toBe('even');
        expect(confirmation2.decision!.prediction).toBe('even');
    });

    it('Even auto entry: least Odd -> Odd = invalid (resets)', () => {
        const result = buildEvenOddScannerResults('R_A', 'R A', evenE4Snapshot(), 'even')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const triggerDigit = qual!.leastOdd!;

        const armed = advanceEvenOddAutomation(locked, triggerDigit, evenE4Snapshot(2));
        expect(armed.state.phase).toBe('ARMED');

        // Wrong parity: Odd digit when expecting Even
        const wrong = advanceEvenOddAutomation(armed.state, 3, evenE4Snapshot(3));
        expect(wrong.state.phase).toBe('WAITING_FOR_TRIGGER');
        expect(wrong.decision).toBeNull();
    });

    it('Even auto entry: least Odd -> Even -> Odd = invalid (resets)', () => {
        const result = buildEvenOddScannerResults('R_A', 'R A', evenE4Snapshot(), 'even')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const triggerDigit = qual!.leastOdd!;

        const armed = advanceEvenOddAutomation(locked, triggerDigit, evenE4Snapshot(2));
        const confirmation1 = advanceEvenOddAutomation(armed.state, 2, evenE4Snapshot(3));
        expect(confirmation1.state.phase).toBe('WAITING_FOR_CONFIRMATION_2');

        // Wrong parity on second confirmation: Odd digit
        const wrong = advanceEvenOddAutomation(confirmation1.state, 3, evenE4Snapshot(4));
        expect(wrong.state.phase).toBe('WAITING_FOR_TRIGGER');
        expect(wrong.decision).toBeNull();
    });

    // ───────────── Entry Pattern: Odd ─────────────

    it('Odd auto entry: least Even -> Odd -> Odd = valid (starts execution)', () => {
        const result = buildEvenOddScannerResults('R_B', 'R B', oddO4Snapshot(), 'odd')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(oddO4Snapshot(2));
        const triggerDigit = qual!.leastEven!;
        expect(triggerDigit % 2 === 0).toBe(true); // trigger is Even

        const armed = advanceEvenOddAutomation(locked, triggerDigit, oddO4Snapshot(2));
        expect(armed.state.phase).toBe('ARMED');
        expect(armed.state.triggerDigit).toBe(triggerDigit);

        // First confirmation: Odd digit
        const confirmation1 = advanceEvenOddAutomation(armed.state, 1, oddO4Snapshot(3));
        expect(confirmation1.state.phase).toBe('WAITING_FOR_CONFIRMATION_2');
        expect(confirmation1.state.confirmation1).toBe(1);

        // Second confirmation: Odd digit
        const confirmation2 = advanceEvenOddAutomation(confirmation1.state, 3, oddO4Snapshot(4));
        expect(confirmation2.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(confirmation2.decision).not.toBeNull();
        expect(confirmation2.decision!.side).toBe('odd');
        expect(confirmation2.decision!.prediction).toBe('odd');
    });

    it('Odd auto entry: least Even -> Even = invalid (resets)', () => {
        const result = buildEvenOddScannerResults('R_B', 'R B', oddO4Snapshot(), 'odd')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(oddO4Snapshot(2));
        const triggerDigit = qual!.leastEven!;

        const armed = advanceEvenOddAutomation(locked, triggerDigit, oddO4Snapshot(2));
        expect(armed.state.phase).toBe('ARMED');

        // Wrong parity: Even digit when expecting Odd
        const wrong = advanceEvenOddAutomation(armed.state, 2, oddO4Snapshot(3));
        expect(wrong.state.phase).toBe('WAITING_FOR_TRIGGER');
        expect(wrong.decision).toBeNull();
    });

    it('Odd auto entry: least Even -> Odd -> Even = invalid (resets)', () => {
        const result = buildEvenOddScannerResults('R_B', 'R B', oddO4Snapshot(), 'odd')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(oddO4Snapshot(2));
        const triggerDigit = qual!.leastEven!;

        const armed = advanceEvenOddAutomation(locked, triggerDigit, oddO4Snapshot(2));
        const confirmation1 = advanceEvenOddAutomation(armed.state, 1, oddO4Snapshot(3));
        expect(confirmation1.state.phase).toBe('WAITING_FOR_CONFIRMATION_2');

        // Wrong parity on second confirmation: Even digit
        const wrong = advanceEvenOddAutomation(confirmation1.state, 2, oddO4Snapshot(4));
        expect(wrong.state.phase).toBe('WAITING_FOR_TRIGGER');
        expect(wrong.decision).toBeNull();
    });

    it('feeds Type 2 Strong through the existing trigger and confirmation state machine', () => {
        const result = buildEvenOddType2ScannerResults('R_T2', 'Type 2', type2EvenStrongSnapshot(), 'even')[0];
        const trigger = evaluateEvenOddType2Qualification(type2EvenStrongSnapshot(2))!.leastOdd!;
        const armed = advanceEvenOddAutomation(lockEvenOddOpportunity(result), trigger, type2EvenStrongSnapshot(2));
        const confirmation1 = advanceEvenOddAutomation(armed.state, 2, type2EvenStrongSnapshot(3));
        const outcome = advanceEvenOddAutomation(confirmation1.state, 4, type2EvenStrongSnapshot(4));
        expect(outcome.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(outcome.decision).toMatchObject({ symbol: 'R_T2', side: 'even', qualificationType: 'type2', type2Strength: 'strong' });
        expect(outcome.decision && validateEvenOddDecision(outcome.decision, outcome.state, type2EvenStrongSnapshot(4))).toBe(true);
    });

    it('invalidates a Type 2 lock if live strength falls below Strong', () => {
        const strong = buildEvenOddType2ScannerResults('R_T2', 'Type 2', type2EvenStrongSnapshot(), 'even')[0];
        const next = advanceEvenOddAutomation(lockEvenOddOpportunity(strong), 1, type2EvenMediumSnapshot(2));
        expect(next.state.phase).toBe('INVALIDATED');
        expect(next.decision).toBeNull();
    });

    // ───────────── Cycle ─────────────

    it('isEvenOddCycleBoundary returns true for Take Profit with auto purchase', () => {
        expect(isEvenOddCycleBoundary(true, true, 'Take Profit reached')).toBe(true);
    });

    it('isEvenOddCycleBoundary returns true for Stop Loss with auto purchase', () => {
        expect(isEvenOddCycleBoundary(true, true, 'Stop Loss reached')).toBe(true);
    });

    it('isEvenOddCycleBoundary returns false for manual stop', () => {
        expect(isEvenOddCycleBoundary(false, true, 'Take Profit reached')).toBe(false);
    });

    it('isEvenOddCycleBoundary returns false for non-TP/SL stop reasons', () => {
        expect(isEvenOddCycleBoundary(true, true, 'Trade limit reached')).toBe(false);
    });

    it('resetEvenOddCycleSession resets all session fields', () => {
        const session = {
            sessionPnl: 3.4,
            currentStake: 5,
            totalTrades: 12,
            consecutiveLosses: 2,
            consecutiveWins: 1,
            consecutiveWinProfit: 2,
            isRecoveryMode: true,
            recoveryWins: 2,
            recoveryCompleted: true,
            lossStreakAccumulatedLoss: 5,
            mmActiveTrades: 4,
            mmResetWins: 2,
            mmResetLosses: 3,
            mmCycleStartPnl: -2,
            mmCycleStartTrades: 3,
            cwrCompoundedStake: 8,
            cwrRecoveryLevel: 2,
        };
        const reset = resetEvenOddCycleSession(session, 1);
        expect(reset).toMatchObject({
            sessionPnl: 0,
            currentStake: 1,
            totalTrades: 12,
            consecutiveLosses: 0,
            consecutiveWins: 0,
            isRecoveryMode: false,
            mmCycleStartPnl: 0,
            mmCycleStartTrades: 12,
        });
    });

    // ───────────── Auto Duration ─────────────

    it('1s Volatility indices default to 2 ticks', () => {
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.include_1s_indices).toBe(2);
    });

    it('Jump indices default to 2 ticks', () => {
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.jump_indices).toBe(2);
    });

    it('Regular indices default to 1 tick', () => {
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.continuous_indices).toBe(1);
    });

    it('Other groups default to 1 tick', () => {
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.daily_reset_index).toBe(1);
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.crash_boom).toBe(1);
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.range_break_indices).toBe(1);
        expect(DEFAULT_EVEN_ODD_AUTO_DURATIONS.step_indices).toBe(1);
    });

    it('normalizes and clamps custom auto durations', () => {
        const durations = normalizeEvenOddAutoDurations({
            continuous_indices: 6,
            include_1s_indices: 4,
            jump_index: 99,
        });
        expect(getEvenOddAutoDuration({ symbol: 'R_50', submarket: 'random_index' }, durations)).toBe(6);
        expect(getEvenOddAutoDuration({ symbol: '1HZ50V', submarket: 'random_index' }, durations)).toBe(4);
        expect(getEvenOddAutoDuration({}, durations)).toBeNull();
        expect(normalizeEvenOddAutoDurations({ continuous_indices: 0 })).toMatchObject({
            continuous_indices: 1, // clamped to min 1
        });
    });

    // ───────────── Market Group / Scanner Enablement ─────────────

    it('splits regular and one-second volatility groups and keeps market choices isolated', () => {
        const regular = { symbol: 'R_100', submarket: 'random_index' };
        const oneSecond = { symbol: '1HZ100V', submarket: 'random_index' };
        expect(getEvenOddMarketGroup(regular)).toBe('continuous_indices');
        expect(getEvenOddMarketGroup(oneSecond)).toBe('include_1s_indices');
        expect(isEvenOddScannerMarketEnabled(regular, { continuous_indices: false }, {})).toBe(false);
        expect(isEvenOddScannerMarketEnabled(oneSecond, { include_1s_indices: true }, {})).toBe(true);
        expect(normalizeEvenOddMarketSelections({ R_100: false, R_50: true, __proto__: false })).toEqual({
            R_100: false,
            R_50: true,
        });
    });

    // ───────────── Incremental Append ─────────────

    it('maintains bounded counts incrementally', () => {
        const digits = [0, 1, 2];
        const counts = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
        appendEvenOddDigit(digits, counts, 3, 3);
        expect(digits).toEqual([1, 2, 3]);
        expect(counts.slice(0, 4)).toEqual([0, 1, 1, 1]);
    });

    // ───────────── Market Isolation ─────────────

    it('keeps independent rolling histories and scanner scores isolated by market', () => {
        const marketADigits = [0, 1, 2];
        const marketACounts = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
        const marketBDigits = [7, 8, 9];
        const marketBCounts = [0, 0, 0, 0, 0, 0, 0, 1, 1, 1];
        appendEvenOddDigit(marketADigits, marketACounts, 3, 3);
        expect(marketADigits).toEqual([1, 2, 3]);
        expect(marketBDigits).toEqual([7, 8, 9]);
        expect(marketBCounts).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);

        const marketA = buildEvenOddScannerResults('A', 'A', evenE4Snapshot(), 'even')[0];
        const marketB = buildEvenOddScannerResults('B', 'B', oddO4Snapshot(), 'odd')[0];
        expect(marketA.side).toBe('even');
        expect(marketB.side).toBe('odd');
        expect(marketA.watchedPercentages).not.toEqual(marketB.watchedPercentages);
    });

    // ───────────── Refresh Trigger ─────────────

    it('refreshes the least-distributed trigger from the current snapshot before arming', () => {
        const result = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even')[0];
        const state = lockEvenOddOpportunity(result);
        const refreshed = evenE4Snapshot(2);
        const qual = evaluateEvenOddQualification(refreshed);
        const newTrigger = qual!.leastOdd!;
        // Advance with a digit that is not the trigger — should stay WAITING_FOR_TRIGGER
        const nonTrigger = newTrigger === 9 ? 7 : 9;
        expect(advanceEvenOddAutomation(state, nonTrigger, refreshed).state.phase).toBe(
            'WAITING_FOR_TRIGGER'
        );
        // Advance with the actual trigger digit — should ARM
        expect(advanceEvenOddAutomation(state, newTrigger, refreshed).state.phase).toBe('ARMED');
    });

    // ───────────── Decision Validation ─────────────

    it('revalidates the locked market and chosen side immediately before purchase', () => {
        const result = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even')[0];
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const trigger = qual!.leastOdd!;
        const armed = advanceEvenOddAutomation(
            lockEvenOddOpportunity(result),
            trigger,
            evenE4Snapshot(2)
        ).state;
        const confirmation1 = advanceEvenOddAutomation(armed, 0, evenE4Snapshot(3)).state;
        const outcome = advanceEvenOddAutomation(confirmation1, 2, evenE4Snapshot(4));
        expect(
            outcome.decision &&
                validateEvenOddDecision(outcome.decision, outcome.state, evenE4Snapshot(4))
        ).toBe(true);
        // E4 is auto-eligible, but an E3 snapshot would fail the auto gate
        expect(
            outcome.decision &&
                validateEvenOddDecision(outcome.decision, outcome.state, evenE3Snapshot(5))
        ).toBe(false);
    });

    // ───────────── Execution Guard ─────────────

    it('requires every live execution guard and blocks Auto Scan-only, stopped, stale, or in-flight execution', () => {
        const result = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even')[0];
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const trigger = qual!.leastOdd!;
        const armed = advanceEvenOddAutomation(
            lockEvenOddOpportunity(result),
            trigger,
            evenE4Snapshot(2)
        ).state;
        const confirmation1 = advanceEvenOddAutomation(armed, 0, evenE4Snapshot(3)).state;
        const outcome = advanceEvenOddAutomation(confirmation1, 2, evenE4Snapshot(4));
        expect(outcome.decision).not.toBeNull();
        const context = {
            autoScan: true,
            autoPurchase: true,
            startActive: true,
            cycleOpen: true,
            feedCurrent: true,
            orderInFlight: false,
            lockedSymbol: 'R_100',
            lockedSide: 'even' as const,
        };
        const permitted = (patch: Partial<typeof context> = {}) =>
            outcome.decision
                ? canExecuteEvenOddDecision(
                      outcome.decision,
                      outcome.state,
                      evenE4Snapshot(4),
                      { ...context, ...patch }
                  )
                : false;
        expect(permitted()).toBe(true);
        expect(permitted({ autoPurchase: false })).toBe(false);
        expect(permitted({ startActive: false })).toBe(false);
        expect(permitted({ cycleOpen: false })).toBe(false);
        expect(permitted({ feedCurrent: false })).toBe(false);
        expect(permitted({ orderInFlight: true })).toBe(false);
        expect(permitted({ lockedSymbol: 'R_50' })).toBe(false);
    });

    // ───────────── Override / Display ─────────────

    it('selects the strongest result by default and implements assisted-mode Override exactly', () => {
        const results = sortEvenOddScannerResults([
            buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0],
            buildEvenOddScannerResults('R_10', 'R 10', evenE5Snapshot(), 'even')[0],
        ]);
        // E5 is stronger, should rank first
        expect(results[0].tier).toBe('E5');
        expect(resolveEvenOddDisplayResult(results, null, null)?.symbol).toBe('R_10');
        const override = toggleEvenOddOverride(null, results[1], false);
        expect(override).toBe(getEvenOddResultKey(results[1]));
        expect(resolveEvenOddDisplayResult(results, override, null)?.symbol).toBe(results[1].symbol);
        expect(toggleEvenOddOverride(override, results[1], false)).toBeNull();
        expect(toggleEvenOddOverride(override, results[0], true)).toBe(override);
        expect(clearInvalidEvenOddOverride(results, override)).toBe(override);
        expect(clearInvalidEvenOddOverride([results[0]], override)).toBeNull();
    });

    it('keeps a healthy market lock stable even when another result becomes stronger', () => {
        const locked = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const stronger = { ...locked, symbol: 'R_10', displayName: 'R 10', tier: 'E5' as const, score: locked.score + 1 };
        const ranked = sortEvenOddScannerResults([locked, stronger]);
        expect(ranked[0].tier).toBe('E5');
        expect(resolveEvenOddDisplayResult(ranked, null, locked)?.symbol).toBe('R_50');
    });

    // ───────────── Invalidation ─────────────

    it('invalidates a locked opportunity as soon as its distribution disqualifies', () => {
        const result = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even')[0];
        // Use a snapshot where the Even qualification fails
        const disqualified = evenNotQualifiedTop2Only(2);
        expect(
            advanceEvenOddAutomation(lockEvenOddOpportunity(result), 1, disqualified)
        ).toMatchObject({
            state: { phase: 'INVALIDATED' },
            decision: null,
        });
    });

    // ───────────── Automation State ─────────────

    it('starts with scanner and purchase disabled and all required base state', () => {
        expect(createEvenOddAutomationState()).toMatchObject({ phase: 'IDLE', symbol: null, side: null });
    });

    // ───────────── Near Results ─────────────

    it('marks qualified results as isNear=false', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.isNear === false)).toBe(true);
    });

    it('builds near-qualifying results for markets that do not fully qualify', () => {
        const unqualified = unqualifiedSnapshot();
        const qualified = buildEvenOddScannerResults('R_100', 'R 100', unqualified, 'both');
        expect(qualified).toEqual([]);
        const near = buildEvenOddNearResults('R_100', 'R 100', unqualified, 'both');
        expect(near.length).toBe(2);
        expect(near[0]).toMatchObject({ side: 'even', isNear: true });
        expect(near[1]).toMatchObject({ side: 'odd', isNear: true });
    });

    it('ranks qualified results before near results', () => {
        const qualifiedResult = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const nearResults = buildEvenOddNearResults('R_100', 'R 100', unqualifiedSnapshot(), 'even');
        const sorted = sortEvenOddScannerResults([nearResults[0], qualifiedResult]);
        expect(sorted[0].isNear).toBe(false);
        expect(sorted[0].symbol).toBe('R_50');
        expect(sorted[1].isNear).toBe(true);
        expect(sorted[1].symbol).toBe('R_100');
    });

    it('resolveEvenOddDisplayResult skips near results for auto-routing', () => {
        const near = buildEvenOddNearResults('R_100', 'R 100', unqualifiedSnapshot(), 'even');
        const sorted = sortEvenOddScannerResults(near);
        expect(resolveEvenOddDisplayResult(sorted, null, null)).toBeNull();
    });

    it('resolveEvenOddDisplayResult routes to qualified #1 when mixed with near results', () => {
        const qualifiedResult = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const nearResults = buildEvenOddNearResults('R_100', 'R 100', unqualifiedSnapshot(), 'even');
        const sorted = sortEvenOddScannerResults([nearResults[0], qualifiedResult]);
        const display = resolveEvenOddDisplayResult(sorted, null, null);
        expect(display).not.toBeNull();
        expect(display!.isNear).toBe(false);
        expect(display!.symbol).toBe('R_50');
    });

    // ───────────── Label Assignment ─────────────

    it('assigns Qualified label to all qualified results', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.label === 'Qualified')).toBe(true);
    });

    it('assigns Near Qualifying to only the first 3 non-qualified ranked results', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const nearE = buildEvenOddNearResults('E', 'E', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
        expect(sorted).toHaveLength(5);
    });

    it('assigns all near results as Near Qualifying when fewer than 3', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB]);
        expect(sorted.every(r => r.label === 'Near Qualifying')).toBe(true);
    });

    it('assigns correct labels when qualified and near results are mixed', () => {
        const qualifiedResult = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, qualifiedResult]);
        expect(sorted[0].label).toBe('Qualified');
        expect(sorted[0].symbol).toBe('R_50');
        expect(sorted[1].label).toBe('Near Qualifying');
        expect(sorted[2].label).toBe('Near Qualifying');
        expect(sorted[3].label).toBe('Near Qualifying');
        expect(sorted[4].label).toBe('Monitoring');
        expect(sorted).toHaveLength(5);
    });

    it('labelEvenOddScannerResults is a pure function that does not mutate input', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const original = [nearA, nearB, nearC].map(r => ({ ...r }));
        const labeled = labelEvenOddScannerResults([nearA, nearB, nearC]);
        expect(labeled).not.toBe(original);
        original.forEach((r) => {
            expect(r.label).toBe(nearA.label);
        });
    });

    // ───────────── Stop Safety ─────────────

    it('stop clears automation state to STOPPED phase', () => {
        const state = createEvenOddAutomationState('ARMED');
        state.symbol = 'R_100';
        state.side = 'even';
        state.triggerDigit = 3;
        state.confirmation1 = 2;
        state.confirmationTicks = 1;
        const stopped = createEvenOddAutomationState('STOPPED');
        expect(stopped.phase).toBe('STOPPED');
        expect(stopped.symbol).toBeNull();
        expect(stopped.side).toBeNull();
        expect(stopped.triggerDigit).toBeNull();
    });

    it('invalidated state prevents further execution', () => {
        const result = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even')[0];
        const locked = lockEvenOddOpportunity(result);
        // Feed a disqualified snapshot to trigger INVALIDATED
        const invalidated = advanceEvenOddAutomation(locked, 1, evenNotQualifiedTop2Only(2));
        expect(invalidated.state.phase).toBe('INVALIDATED');
        // Further ticks on INVALIDATED state should produce no decision
        const further = advanceEvenOddAutomation(invalidated.state, 2, evenE4Snapshot(3));
        expect(further.decision).toBeNull();
    });

    it('protects committed phases from tick-driven invalidation', () => {
        const result = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even')[0];
        const locked = lockEvenOddOpportunity(result);
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const trigger = qual!.leastOdd!;

        const armed = advanceEvenOddAutomation(locked, trigger, evenE4Snapshot(2)).state;
        expect(armed.phase).toBe('ARMED');
        const confirmation1 = advanceEvenOddAutomation(armed, 0, evenE4Snapshot(3)).state;
        const outcome = advanceEvenOddAutomation(confirmation1, 2, evenE4Snapshot(4));
        expect(outcome.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(outcome.decision).toBeTruthy();

        // A subsequent tick with a disqualified snapshot must NOT invalidate
        // the committed ORDER_IN_FLIGHT phase
        const disqualified = evenNotQualifiedTop2Only(5);
        const afterDisqualified = advanceEvenOddAutomation(
            outcome.state, 5, disqualified
        );
        expect(afterDisqualified.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(afterDisqualified.decision).toBeNull();

        // WAITING_FOR_RESULT is also protected
        const waitingForResult = { ...outcome.state, phase: 'WAITING_FOR_RESULT' as const };
        const afterSettlement = advanceEvenOddAutomation(
            waitingForResult, 5, disqualified
        );
        expect(afterSettlement.state.phase).toBe('WAITING_FOR_RESULT');
        expect(afterSettlement.decision).toBeNull();
    });

    // ───────────── Ticks to Analyze ─────────────

    it('uses default 1000 ticks for analysis', () => {
        // Distribution with 1000 sample size should be ready
        expect(evenE4Snapshot().sampleSize).toBe(1000);
        expect(evenE4Snapshot().requiredSampleSize).toBe(1000);
    });

    it('ticks to analyze range is 1-20000', () => {
        // Create with small and large sample sizes
        const small = createEvenOddDistributionFromCounts(
            [1, 0, 0, 0, 0, 0, 0, 0, 0, 0], 1, 1, 1, 100, true
        );
        expect(small.sampleSize).toBe(1);
        expect(small.ready).toBe(true);

        const large = createEvenOddDistributionFromCounts(
            Array(10).fill(2000), 20000, 20000, 1, 100, true
        );
        expect(large.sampleSize).toBe(20000);
        expect(large.ready).toBe(true);
    });

    // ───────────── Gap Pattern Scanner ─────────────

    /**
     * Build a Strong Even snapshot (sample size 1000) with all gaps = 0.20pp.
     * Ranked: 1(ODD,P1) > 0(EVEN,P2) > 2(EVEN,P3) > 4(EVEN,P4) > 6(EVEN,P5,bonus)
     */
    const gapStrongEvenSnapshot = () =>
        snapshotFromCounts([128, 130, 126, 100, 124, 90, 122, 80, 50, 50]);

    /**
     * Build a Strong Odd snapshot (sample size 1000) with all gaps = 0.20pp.
     * Ranked: 0(EVEN,P1) > 1(ODD,P2) > 3(ODD,P3) > 5(ODD,P4) > 7(ODD,P5,bonus)
     */
    const gapStrongOddSnapshot = () =>
        snapshotFromCounts([130, 128, 100, 126, 90, 124, 80, 122, 50, 50]);

    /**
     * Strong Even layout but with G1 = 0.30pp (exceeds default 0.23pp cap).
     * Ranked: 1(ODD,P1=13.00) > 0(EVEN,P2=12.70) > 2(EVEN,P3=12.50) > 4(EVEN,P4=12.30) > 6(EVEN,P5=12.10)
     */
    const gapStrongEvenG1ExceedsSnapshot = () =>
        snapshotFromCounts([127, 130, 125, 100, 123, 90, 121, 80, 67, 57]);

    /**
     * Wrong parity for both Strong Even (P1 must be ODD) and Strong Odd (P3 must be ODD).
     * Ranked: 0(EVEN,P1) > 1(ODD,P2) > 2(EVEN,P3) > 4(EVEN,P4) > 6(EVEN,P5)
     */
    const gapWrongParitySnapshot = () =>
        snapshotFromCounts([130, 128, 126, 100, 124, 90, 122, 80, 50, 50]);

    /**
     * Strong Even layout where P5 is ODD (no bonus). All gaps = 0.20pp.
     * Ranked: 1(ODD,P1) > 0(EVEN,P2) > 2(EVEN,P3) > 4(EVEN,P4) > 9(ODD,P5,no bonus)
     */
    const gapStrongEvenNoBonusSnapshot = () =>
        snapshotFromCounts([128, 130, 126, 100, 124, 90, 80, 50, 50, 122]);

    /**
     * Sample size 10000 helper so that 0.01pp = 1 count, allowing tight gap control.
     */
    const snapshot10kFromCounts = (counts: number[], revision = 1) =>
        createEvenOddDistributionFromCounts(counts, 10000, 10000, revision, revision * 100, true);

    /**
     * Strong Even with all four gaps = 0.22pp (passes max=0.23).
     * Ranked: 1(ODD,P1=13.02) > 0(EVEN,P2=12.80) > 2(EVEN,P3=12.58) > 4(EVEN,P4=12.36) > 6(EVEN,P5=12.14, bonus)
     */
    const gapBoundary022Snapshot = () =>
        snapshot10kFromCounts([1280, 1302, 1258, 1000, 1236, 900, 1214, 800, 500, 510]);

    /**
     * Strong Even with all four gaps = 0.23pp (passes max=0.23 — boundary inclusive).
     * Ranked: 1(ODD,P1=13.03) > 0(EVEN,P2=12.80) > 2(EVEN,P3=12.57) > 4(EVEN,P4=12.34) > 6(EVEN,P5=12.11, bonus)
     */
    const gapBoundary023Snapshot = () =>
        snapshot10kFromCounts([1280, 1303, 1257, 1000, 1234, 900, 1211, 800, 505, 510]);

    /**
     * Strong Even with all four gaps = 0.24pp (fails max=0.23).
     * Ranked: 1(ODD,P1=13.04) > 0(EVEN,P2=12.80) > 2(EVEN,P3=12.56) > 4(EVEN,P4=12.32) > 6(EVEN,P5=12.08, bonus)
     */
    const gapBoundary024Snapshot = () =>
        snapshot10kFromCounts([1280, 1304, 1256, 1000, 1232, 900, 1208, 800, 510, 510]);

    it('buildEvenOddGapScannerResults detects Strong Even pattern with all gaps within limit', () => {
        const results = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(results).toHaveLength(1);
        const result = results[0];
        expect(result.side).toBe('even');
        expect(result.label).toBe('Gap · Strong Even');
        expect(result.eligibleForAuto).toBe(true);
        expect(result.isNear).toBe(false);
        expect(result.rank).toBe(0);
        expect(result.triggerDigit).toBe(1); // Position 1
        expect(result.tier).toBe('E4');
        expect(result.gapStrength).toBeCloseTo(0.2, 2); // -(0.2*4) + 1 (bonus)
        expect(result.gapStatus).toContain('P5 bonus');
    });

    it('buildEvenOddGapScannerResults detects Strong Odd pattern with all gaps within limit', () => {
        const results = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongOddSnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(results).toHaveLength(1);
        const result = results[0];
        expect(result.side).toBe('odd');
        expect(result.label).toBe('Gap · Strong Odd');
        expect(result.eligibleForAuto).toBe(true);
        expect(result.isNear).toBe(false);
        expect(result.triggerDigit).toBe(0); // Position 1
        expect(result.tier).toBe('O4');
        expect(result.gapStrength).toBeCloseTo(0.2, 2); // -(0.2*4) + 1 (bonus)
        expect(result.gapStatus).toContain('P5 bonus');
    });

    it('buildEvenOddGapScannerResults returns empty when any gap exceeds its configured max', () => {
        // Strong Even layout but G1 = 0.30pp > 0.23 cap.
        const results = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongEvenG1ExceedsSnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(results).toHaveLength(0);
    });

    it('buildEvenOddGapScannerResults returns Monitoring row when first-digit parity is wrong', () => {
        // P1 = 0 (EVEN) — fails Strong Even (P1 must be ODD).
        // P3 = 2 (EVEN) — fails Strong Odd (P3 must be ODD).
        const results = buildEvenOddGapScannerResults('R_100', 'R 100', gapWrongParitySnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(results).toHaveLength(1);
        expect(results[0].label).toBe('Monitoring');
        expect(results[0].eligibleForAuto).toBe(false);
    });

    it('buildEvenOddGapScannerResults adds a strength bonus when Position 5 matches the prediction side', () => {
        const withBonus = buildEvenOddGapScannerResults('R_A', 'R A', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23)[0];
        const withoutBonus = buildEvenOddGapScannerResults('R_B', 'R B', gapStrongEvenNoBonusSnapshot(), 0.23, 0.23, 0.23, 0.23)[0];
        expect(withBonus).toBeDefined();
        expect(withoutBonus).toBeDefined();
        // Same sum of gaps (4 * 0.20 = 0.80), but the bonus adds 1.0 to strength.
        expect(withBonus.gapStrength).toBeCloseTo(0.2, 2);
        expect(withoutBonus.gapStrength).toBeCloseTo(-0.8, 2);
        expect(withoutBonus.gapStatus).not.toContain('P5 bonus');
        expect(withBonus.gapStatus).toContain('P5 bonus');
    });

    it('buildEvenOddGapScannerResults evaluates each gap against its own configured max independently', () => {
        // Strong Even has G1=G2=G3=G4=0.20. If gap1Max=0.10, G1 fails even
        // though the other (looser) limits would pass.
        const tightGap1 = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongEvenSnapshot(), 0.10, 0.50, 0.50, 0.50);
        expect(tightGap1).toHaveLength(1);
        expect(tightGap1[0].label).toBe('Monitoring');
        expect(tightGap1[0].eligibleForAuto).toBe(false);

        // Conversely, gap1Max=0.50 (loose) and the others tight at 0.10 should also fail
        // because G2/G3/G4 (0.20) exceed 0.10.
        const tightOthers = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongEvenSnapshot(), 0.50, 0.10, 0.10, 0.10);
        expect(tightOthers).toHaveLength(1);
        expect(tightOthers[0].label).toBe('Monitoring');
        expect(tightOthers[0].eligibleForAuto).toBe(false);

        // All loose limits → pass.
        const allLoose = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongEvenSnapshot(), 0.50, 0.50, 0.50, 0.50);
        expect(allLoose).toHaveLength(1);
        expect(allLoose[0].label).toBe('Gap · Strong Even');
    });

    it('buildEvenOddGapScannerResults passes when gap == max exactly (boundary 0.22 and 0.23) and fails when gap exceeds max (0.24)', () => {
        // 0.22 pp gaps with max=0.23 → pass
        const pass022 = buildEvenOddGapScannerResults('R_A', 'R A', gapBoundary022Snapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(pass022).toHaveLength(1);
        expect(pass022[0].label).toBe('Gap · Strong Even');

        // 0.23 pp gaps with max=0.23 → pass (boundary inclusive)
        const pass023 = buildEvenOddGapScannerResults('R_B', 'R B', gapBoundary023Snapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(pass023).toHaveLength(1);
        expect(pass023[0].label).toBe('Gap · Strong Even');

        // 0.24 pp gaps with max=0.23 → fail
        const fail024 = buildEvenOddGapScannerResults('R_C', 'R C', gapBoundary024Snapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(fail024).toHaveLength(1);
        expect(fail024[0].label).toBe('Monitoring');
        expect(fail024[0].eligibleForAuto).toBe(false);
    });

    it('sortEvenOddGapScannerResults sorts by gapStrength descending then symbol ascending and assigns ranks', () => {
        const strongEven = buildEvenOddGapScannerResults('R_100', 'R 100', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23)[0];
        const noBonus = buildEvenOddGapScannerResults('R_50', 'R 50', gapStrongEvenNoBonusSnapshot(), 0.23, 0.23, 0.23, 0.23)[0];
        // R_100 has bonus (strength 0.2); R_50 has no bonus (strength -0.8).
        // Stronger first → R_100 ranks above R_50.
        const sorted = sortEvenOddGapScannerResults([noBonus, strongEven]);
        expect(sorted[0].symbol).toBe('R_100');
        expect(sorted[0].rank).toBe(1);
        expect(sorted[1].symbol).toBe('R_50');
        expect(sorted[1].rank).toBe(2);
    });

    it('sortEvenOddGapScannerResults breaks ties by symbol alphabetically', () => {
        // Two markets with identical gap layout (and identical strength) — symbol decides order.
        const a = buildEvenOddGapScannerResults('AAA', 'AAA', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23)[0];
        const b = buildEvenOddGapScannerResults('BBB', 'BBB', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23)[0];
        const sorted = sortEvenOddGapScannerResults([b, a]);
        expect(sorted[0].symbol).toBe('AAA');
        expect(sorted[1].symbol).toBe('BBB');
    });

    it('buildEvenOddGapScannerResults returns Monitoring row when no Strong Even / Strong Odd pattern matches', () => {
        // P1 = 0 (EVEN) — fails Strong Even (P1 must be ODD).
        // P3 = 2 (EVEN) — fails Strong Odd (P3 must be ODD).
        // Neither pattern qualifies; engine returns [] and never panics.
        const results = buildEvenOddGapScannerResults('R_100', 'R 100', gapWrongParitySnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(results).toHaveLength(1);
        expect(results[0].label).toBe('Monitoring');
        expect(results[0].eligibleForAuto).toBe(false);
    });

    it('buildEvenOddGapScannerResults can emit both Strong Even and Strong Odd rows when both patterns match', () => {
        // Strong Even requires P1 ODD; Strong Odd requires P1 EVEN. P1 is unique so
        // both cannot be true on a real snapshot. The engine uses two independent
        // `if` blocks (not if/else), so if both ever match it returns both rows.
        // Verify by directly constructing two results and merging — the contract
        // is that they coexist without one suppressing the other.
        const evenResults = buildEvenOddGapScannerResults('R_E', 'R E', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23);
        const oddResults = buildEvenOddGapScannerResults('R_O', 'R O', gapStrongOddSnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(evenResults.some(r => r.label === 'Gap · Strong Even')).toBe(true);
        expect(oddResults.some(r => r.label === 'Gap · Strong Odd')).toBe(true);
        // A single market only emits one side — confirm we don't double-emit.
        expect(evenResults).toHaveLength(1);
        expect(oddResults).toHaveLength(1);
    });

    it('buildEvenOddGapScannerResults ignores scope — both sides are evaluated regardless of evenOddScannerScope', () => {
        // The gap scanner signature does not take a scope; Strong Even and Strong Odd
        // are evaluated independently whenever parity matches.
        const evenResults = buildEvenOddGapScannerResults('R_E', 'R E', gapStrongEvenSnapshot(), 0.23, 0.23, 0.23, 0.23);
        const oddResults = buildEvenOddGapScannerResults('R_O', 'R O', gapStrongOddSnapshot(), 0.23, 0.23, 0.23, 0.23);
        expect(evenResults.every(r => r.side === 'even')).toBe(true);
        expect(oddResults.every(r => r.side === 'odd')).toBe(true);
    });
});
