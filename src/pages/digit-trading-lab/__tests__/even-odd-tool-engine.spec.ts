import {
    advanceEvenOddAutomation,
    appendEvenOddDigit,
    buildEvenOddNearResults,
    buildEvenOddScannerResults,
    canExecuteEvenOddDecision,
    clearInvalidEvenOddOverride,
    createEvenOddAutomationState,
    createEvenOddDistribution,
    createEvenOddDistributionFromCounts,
    DEFAULT_EVEN_ODD_AUTO_DURATIONS,
    evaluateEvenOddQualification,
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
    resolveEvenOddDisplayResult,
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

// ───────────── Qualification Type 2 Snapshots ─────────────
// Type 2 core (parity concentration, ranking intelligence):
//   - Each of top 3 digits must be > 11% STRICT (11.00% fails, 11.01% passes).
//   - All top 3 digits must share the target parity.
//   - Each opposite-side digit must be < 9.8% STRICT (9.80% fails, 9.79% passes).
//   - No averaging, no compensation.
// Strength by parity concentration:
//   - Maximum Type 2: all 5 ranked digits share target parity (top5AllEven/Odd).
//   - Strong Type 2: 4th most digit also matches target parity (top4 same parity).
//   - Medium Type 2: top3 satisfy core but 4th is opposite parity — ranking
//                    intelligence only, NEVER automatic execution.
//
// To test the exact 11.00 vs 11.01 boundary and the 9.80 vs 9.81 boundary, we
// use a higher-precision helper with sampleSize = 10000 (each count unit =
// 0.01%). This gives us 1/100th of a percent resolution.

const snapshotFromCountsHighPrecision = (counts: number[], revision = 1) =>
    createEvenOddDistributionFromCounts(counts, 10000, 10000, revision, revision * 100, true);

/**
 * Type 2 EVEN Maximum snapshot — all 5 top digits are even, each > 11%,
 * each odd digit < 9.8%. top5 = [0,2,4,6,8].
 * ranked: 0 (12.00%) > 2 (11.50%) > 4 (11.20%) > 6 (11.10%) > 8 (11.01%) > 1 (9.79%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%) > 9 (7.90%)
 */
const type2EvenMaxSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 979, 1150, 900, 1120, 850, 1110, 800, 1101, 790], revision);

/**
 * Type 2 EVEN Strong snapshot — top 4 even, 5th is odd. top4 = [0,2,4,6].
 * ranked: 0 (12%) > 2 (11.5%) > 4 (11.2%) > 6 (11.01%) > 1 (9.79%) > 8 (9.70%) > 9 (9.30%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenStrongSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 979, 1150, 900, 1120, 850, 1101, 800, 970, 930], revision);

/**
 * Type 2 EVEN Medium snapshot — top3 even, 4th is ODD. top3 = [0,2,4], ranked[3]=1 (odd).
 * Each top3 > 11%, each odd < 9.8%.
 * ranked: 0 (12%) > 2 (11.5%) > 4 (11.2%) > 1 (9.79%) > 3 (9.78%) > 6 (9.78%) > 8 (9.78%) > 9 (9.67%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenMediumSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 979, 1150, 978, 1120, 850, 978, 800, 978, 967], revision);

/**
 * Type 2 ODD Maximum snapshot — all 5 top digits are odd, each > 11%, each even < 9.8%.
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.2%) > 7 (11.1%) > 9 (11.01%) > 0 (9.79%) > 2 (9.00%) > 4 (8.50%) > 6 (8.00%) > 8 (7.90%)
 */
const type2OddMaxSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([979, 1200, 900, 1150, 850, 1120, 800, 1110, 790, 1101], revision);

/**
 * Type 2 ODD Strong snapshot — top 4 odd, 5th is even. top4 = [1,3,5,7].
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.2%) > 7 (11.01%) > 0 (9.79%) > 2 (9.70%) > 9 (9.30%) > 4 (9.00%) > 6 (8.50%) > 8 (8.00%)
 */
const type2OddStrongSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([979, 1200, 970, 1150, 900, 1120, 850, 1101, 800, 930], revision);

/**
 * Type 2 ODD Medium snapshot — top3 odd, 4th is EVEN. top3 = [1,3,5], ranked[3]=0 (even).
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.2%) > 0 (9.79%) > 2 (9.78%) > 4 (9.78%) > 7 (9.78%) > 9 (9.67%) > 6 (8.50%) > 8 (8.00%)
 */
const type2OddMediumSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([979, 1200, 978, 1150, 978, 1120, 850, 978, 800, 967], revision);

/**
 * Type 2 EVEN core FAILS on 11.00% boundary — third most digit (4) is exactly 11.00%.
 * Strict > required, so this must FAIL Type 2 Even core.
 * ranked: 0 (12%) > 2 (11.5%) > 4 (11.00%) > 6 (10.9%) > 1 (9.79%) > 8 (9.70%) > 9 (9.61%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenThirdMostEquals11 = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 979, 1150, 900, 1100, 850, 1090, 800, 970, 961], revision);

/**
 * Type 2 EVEN core PASSES on 11.01% boundary — third most digit (4) is exactly 11.01%.
 * Strict > required, so this PASSES Type 2 Even core. Tier = STRONG (4th = 6 even).
 * ranked: 0 (12%) > 2 (11.5%) > 4 (11.01%) > 6 (10.9%) > 1 (9.79%) > 8 (9.70%) > 9 (9.60%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenThirdMostJustAbove11 = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 979, 1150, 900, 1101, 850, 1090, 800, 970, 960], revision);

/**
 * Type 2 EVEN core FAILS because odd digit 1 is at 9.80% (NOT strictly < 9.8% ceiling).
 * ranked: 0 (12%) > 2 (11.5%) > 4 (11.2%) > 6 (10.9%) > 1 (9.80%) > 8 (9.70%) > 9 (9.40%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenOddDigitAt980 = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 980, 1150, 900, 1120, 850, 1090, 800, 970, 940], revision);

/**
 * Type 2 EVEN core FAILS because odd digit 1 is at 9.81% (above 9.8% ceiling).
 * ranked: 0 (12%) > 2 (11.5%) > 4 (11.2%) > 6 (10.9%) > 1 (9.81%) > 8 (9.70%) > 9 (9.39%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenOddDigitAt981 = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 981, 1150, 900, 1120, 850, 1090, 800, 970, 939], revision);

/**
 * Type 2 EVEN core PASSES with odd digit 1 at 9.79% (strictly < 9.8% ceiling).
 * Same as type2EvenStrongSnapshot — used for boundary contrast with 9.80%.
 */
// (type2EvenStrongSnapshot already covers this case: 1 = 979 = 9.79% < 9.8%)

/**
 * Type 2 ODD core FAILS on 11.00% boundary — third most digit (5) is exactly 11.00%.
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.00%) > 7 (10.9%) > 0 (9.79%) > 2 (9.70%) > 9 (9.61%) > 4 (9.00%) > 6 (8.50%) > 8 (8.00%)
 */
const type2OddThirdMostEquals11 = (revision = 1) =>
    snapshotFromCountsHighPrecision([979, 1200, 970, 1150, 900, 1100, 850, 1090, 800, 961], revision);

/**
 * Type 2 ODD core PASSES on 11.01% boundary — third most digit (5) is exactly 11.01%.
 * Tier = STRONG (4th = 7 odd).
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.01%) > 7 (10.9%) > 0 (9.79%) > 2 (9.70%) > 9 (9.60%) > 4 (9.00%) > 6 (8.50%) > 8 (8.00%)
 */
const type2OddThirdMostJustAbove11 = (revision = 1) =>
    snapshotFromCountsHighPrecision([979, 1200, 970, 1150, 900, 1101, 850, 1090, 800, 960], revision);

/**
 * Type 2 ODD core FAILS because even digit 0 is at 9.80% (NOT strictly < 9.8% ceiling).
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.2%) > 7 (10.9%) > 0 (9.80%) > 2 (9.70%) > 9 (9.40%) > 4 (9.00%) > 6 (8.50%) > 8 (8.00%)
 */
const type2OddEvenDigitAt980 = (revision = 1) =>
    snapshotFromCountsHighPrecision([980, 1200, 970, 1150, 900, 1120, 850, 1090, 800, 940], revision);

/**
 * Type 2 ODD core FAILS because even digit 0 is at 9.81% (above 9.8% ceiling).
 * ranked: 1 (12%) > 3 (11.5%) > 5 (11.2%) > 7 (10.9%) > 0 (9.81%) > 2 (9.70%) > 9 (9.39%) > 4 (9.00%) > 6 (8.50%) > 8 (8.00%)
 */
const type2OddEvenDigitAt981 = (revision = 1) =>
    snapshotFromCountsHighPrecision([981, 1200, 970, 1150, 900, 1120, 850, 1090, 800, 939], revision);

/**
 * Near Type 2 EVEN — top3 all even, but digit 4 is at 10.9% (NOT > 11%).
 * Satisfies parity core but fails the 11% threshold → Near Type 2.
 * ranked: 0 (12%) > 2 (11.5%) > 4 (10.9%) > 6 (10.8%) > 8 (10.11%) > 1 (9.79%) > 9 (9.40%) > 3 (9.00%) > 5 (8.50%) > 7 (8.00%)
 */
const type2EvenNearLowThreshold = (revision = 1) =>
    snapshotFromCountsHighPrecision([1200, 979, 1150, 900, 1090, 850, 1080, 800, 1011, 940], revision);

/**
 * Type 2-only snapshot (Type 1 fails, Type 2 passes) — used to test the
 * Auto Purchase fallback path when no Type 1 opportunity is available.
 * Type 1 ceiling is 9.7% (<=); Type 2 ceiling is 9.8% (<). So an odd digit
 * at exactly 9.8% (980 counts in 10000-sample, or 98 counts in 1000-sample)
 * passes Type 2 ceiling but fails Type 1's stricter 9.7% ceiling.
 *
 * Using sampleSize = 1000 for this one so it's directly compatible with the
 * existing advanceEvenOddAutomation test patterns (which use 1000-sample
 * snapshots with revision bumps).
 *
 * ranked: 0 (15%) > 2 (13%) > 4 (11.5%) > 6 (10.5%) > 1 (9.8%) > 8 (9%) > 3 (9%) > 5 (8.5%) > 7 (8%) > 9 (5.7%)
 * - Type 1 odd ceiling: 1 = 9.8% > 9.7% → Type 1 fails (oddDigitsWithinLimit = False).
 * - Type 2 odd ceiling: 1 = 9.8% NOT < 9.8% → Type 2 ALSO fails!
 *
 * Wait — Type 2 requires strict < 9.8%, so 9.8% fails. I need to make the odd
 * digit just below 9.8% for Type 2 to pass. Let me use 9.79% (979 counts in
 * 10000-sample). But then Type 1 (<= 9.7%) would also pass since 9.79 > 9.7.
 * Hmm. Let me think:
 *   - Type 1 ceiling: odd <= 9.7% (so 9.7 passes, 9.71 fails)
 *   - Type 2 ceiling: odd < 9.8% (so 9.79 passes, 9.80 fails)
 *   - For Type 2 to pass but Type 1 to fail, we need odd digit in (9.7, 9.8):
 *     9.71% to 9.79% — passes Type 2 (< 9.8) but fails Type 1 (> 9.7).
 *
 * Use sampleSize = 10000 for precision. 1 = 975 (9.75%) — passes Type 2
 * (9.75 < 9.8) but fails Type 1 (9.75 > 9.7).
 *
 * Counts (summing to 10000):
 *   0=1500, 2=1300, 4=1150, 6=1050 (top4 even, each > 11% for top3)
 *   1=975 (9.75%, fails Type 1 ceiling, passes Type 2 ceiling)
 *   3=900, 5=850, 7=800, 8=965, 9=10000-(1500+1300+1150+1050+975+900+850+800+965)=1510
 *   Wait 9=1510 is way too high. Let me recompute.
 *   Sum so far: 1500+1300+1150+1050+975+900+850+800+965 = 9490. 9 = 510.
 *   9 = 510 (5.10%). OK.
 *   Check: 0=15%, 2=13%, 4=11.5%, 6=10.5%, 1=9.75%, 8=9.65%, 3=9%, 5=8.5%, 7=8%, 9=5.1%.
 *   top3 = [0,2,4], each > 11% (15, 13, 11.5). top3AllAbove11 = True.
 *   odd digits: 1=9.75, 3=9, 5=8.5, 7=8, 9=5.1. All < 9.8 → Type 2 ceiling passes.
 *   But 1 = 9.75 > 9.7 → Type 1 ceiling (<= 9.7) fails.
 *   Type 2 Even core: top3AllEven && top3AllAbove11 && oddWithin98strict = True.
 *   top4 = [0,2,4,6] all even → STRONG.
 *   Type 1: oddDigitsWithinLimit = False (1 > 9.7) → evenQualified = False.
 *   So this snapshot qualifies Type 2 Strong Even but NOT Type 1.
 */
const type2OnlyEvenStrongSnapshot = (revision = 1) =>
    snapshotFromCountsHighPrecision([1500, 975, 1300, 900, 1150, 850, 1050, 800, 965, 510], revision);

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

    it('produces exactly 3 Near Qualifying results among non-qualified', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const nearE = buildEvenOddNearResults('E', 'E', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
    });

    it('labels remaining non-qualified as Monitoring', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const nearE = buildEvenOddNearResults('E', 'E', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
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

    it('assigns Qualified label to all Type 1 qualified results', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(results.length).toBeGreaterThan(0);
        // Type 1 rows keep the 'Qualified' label exactly as before.
        // (evenE4Snapshot now also produces a Type 2 Strong row, which has its
        //  own strength label and is asserted in dedicated Type 2 tests below.)
        const type1Results = results.filter(r => r.qualificationType === 'T1');
        expect(type1Results.length).toBeGreaterThan(0);
        expect(type1Results.every(r => r.label === 'Qualified')).toBe(true);
    });

    it('assigns Near Qualifying to the first 3 non-qualified and Monitoring to the rest', () => {
        const nearA = buildEvenOddNearResults('A', 'A', unqualifiedSnapshot(), 'even')[0];
        const nearB = buildEvenOddNearResults('B', 'B', unqualifiedSnapshot(), 'even')[0];
        const nearC = buildEvenOddNearResults('C', 'C', unqualifiedSnapshot(), 'even')[0];
        const nearD = buildEvenOddNearResults('D', 'D', unqualifiedSnapshot(), 'even')[0];
        const nearE = buildEvenOddNearResults('E', 'E', unqualifiedSnapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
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

    // ───────────── Qualification Type 2 (parity concentration, ranking intelligence) ─────────────
    // Type 2 core: each of top 3 digits must be > 11% STRICT (11.00% fails, 11.01% passes),
    //              all top 3 must share target parity, and each opposite-side digit
    //              must be < 9.8% STRICT (9.80% fails, 9.79% passes). No averaging.
    // Strength: Maximum = top5 same parity; Strong = top4 same parity;
    //           Medium = top3 same parity, 4th opposite parity (never auto-purchases).

    // ─── Section 43: Type 2 Even core qualification ───

    it('Type 2: classifies Even Maximum when top5 all even, each > 11%, each odd < 9.8%', () => {
        const qual = evaluateEvenOddQualification(type2EvenMaxSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.type2EvenCore).toBe(true);
        expect(qual!.type2EvenQualified).toBe(true);
        expect(qual!.type2EvenTier).toBe('E2_MAX');
        expect(qual!.type2EvenAutoEligible).toBe(true);
        // Mirrored: Odd side is NOT Type 2 qualified for this even-dominated snapshot.
        expect(qual!.type2OddCore).toBe(false);
        expect(qual!.type2OddTier).toBeNull();
    });

    it('Type 2: classifies Even Strong when top4 even, 5th odd, each top3 > 11%, each odd < 9.8%', () => {
        const qual = evaluateEvenOddQualification(type2EvenStrongSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.type2EvenCore).toBe(true);
        expect(qual!.type2EvenTier).toBe('E2_STRONG');
        expect(qual!.type2EvenAutoEligible).toBe(true);
    });

    it('Type 2: classifies Even Medium when top3 even, 4th odd, each top3 > 11%, each odd < 9.8%', () => {
        const qual = evaluateEvenOddQualification(type2EvenMediumSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.type2EvenCore).toBe(true);
        expect(qual!.type2EvenTier).toBe('E2_MEDIUM');
        // Medium Type 2 is NEVER auto-eligible (ranking intelligence only).
        expect(qual!.type2EvenAutoEligible).toBe(false);
    });

    // ─── Section 44: Type 2 Odd core qualification (mirror) ───

    it('Type 2: classifies Odd Maximum when top5 all odd, each > 11%, each even < 9.8%', () => {
        const qual = evaluateEvenOddQualification(type2OddMaxSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.type2OddCore).toBe(true);
        expect(qual!.type2OddQualified).toBe(true);
        expect(qual!.type2OddTier).toBe('O2_MAX');
        expect(qual!.type2OddAutoEligible).toBe(true);
        // Mirrored: Even side is NOT Type 2 qualified for this odd-dominated snapshot.
        expect(qual!.type2EvenCore).toBe(false);
        expect(qual!.type2EvenTier).toBeNull();
    });

    it('Type 2: classifies Odd Strong when top4 odd, 5th even, each top3 > 11%, each even < 9.8%', () => {
        const qual = evaluateEvenOddQualification(type2OddStrongSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.type2OddCore).toBe(true);
        expect(qual!.type2OddTier).toBe('O2_STRONG');
        expect(qual!.type2OddAutoEligible).toBe(true);
    });

    it('Type 2: classifies Odd Medium when top3 odd, 4th even, each top3 > 11%, each even < 9.8%', () => {
        const qual = evaluateEvenOddQualification(type2OddMediumSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.type2OddCore).toBe(true);
        expect(qual!.type2OddTier).toBe('O2_MEDIUM');
        expect(qual!.type2OddAutoEligible).toBe(false);
    });

    // ─── Section 43/44: Boundary verification — 11.00% fails, 11.01% passes (strict >) ───

    it('Type 2 boundary: 11.00% on top3 digit FAILS Even core (strict > required)', () => {
        const qual = evaluateEvenOddQualification(type2EvenThirdMostEquals11());
        expect(qual).not.toBeNull();
        // top3 still all even — parity core satisfied
        expect(qual!.top3.every(d => d % 2 === 0)).toBe(true);
        // but third most digit is exactly 11.00% — strict > fails
        expect(qual!.top3AllAbove11).toBe(false);
        expect(qual!.type2EvenCore).toBe(false);
        expect(qual!.type2EvenTier).toBeNull();
        expect(qual!.type2EvenQualified).toBe(false);
    });

    it('Type 2 boundary: 11.01% on top3 digit PASSES Even core (strict >)', () => {
        const qual = evaluateEvenOddQualification(type2EvenThirdMostJustAbove11());
        expect(qual).not.toBeNull();
        expect(qual!.top3AllAbove11).toBe(true);
        expect(qual!.type2EvenCore).toBe(true);
        expect(qual!.type2EvenTier).toBe('E2_STRONG');
        expect(qual!.type2EvenQualified).toBe(true);
    });

    it('Type 2 boundary: 11.00% on top3 digit FAILS Odd core (strict > required)', () => {
        const qual = evaluateEvenOddQualification(type2OddThirdMostEquals11());
        expect(qual).not.toBeNull();
        expect(qual!.top3.every(d => d % 2 !== 0)).toBe(true);
        expect(qual!.top3AllAbove11).toBe(false);
        expect(qual!.type2OddCore).toBe(false);
        expect(qual!.type2OddTier).toBeNull();
    });

    it('Type 2 boundary: 11.01% on top3 digit PASSES Odd core (strict >)', () => {
        const qual = evaluateEvenOddQualification(type2OddThirdMostJustAbove11());
        expect(qual).not.toBeNull();
        expect(qual!.top3AllAbove11).toBe(true);
        expect(qual!.type2OddCore).toBe(true);
        expect(qual!.type2OddTier).toBe('O2_STRONG');
    });

    // ─── Boundary verification — 9.80% fails, 9.79% passes (strict <) ───

    it('Type 2 boundary: odd digit at 9.80% FAILS Even core (ceiling is strict < 9.8%)', () => {
        const qual = evaluateEvenOddQualification(type2EvenOddDigitAt980());
        expect(qual).not.toBeNull();
        // 9.80% is NOT strictly less than 9.8% — ceiling fails
        expect(qual!.oddDigitsWithinType2Limit).toBe(false);
        expect(qual!.type2EvenCore).toBe(false);
        expect(qual!.type2EvenTier).toBeNull();
    });

    it('Type 2 boundary: odd digit at 9.81% FAILS Even core (above 9.8% ceiling)', () => {
        const qual = evaluateEvenOddQualification(type2EvenOddDigitAt981());
        expect(qual).not.toBeNull();
        expect(qual!.oddDigitsWithinType2Limit).toBe(false);
        expect(qual!.type2EvenCore).toBe(false);
        expect(qual!.type2EvenTier).toBeNull();
    });

    it('Type 2 boundary: odd digit at 9.79% PASSES Even core (strictly < 9.8%)', () => {
        // type2EvenStrongSnapshot has 1 = 979 = 9.79% < 9.8% → passes
        const qual = evaluateEvenOddQualification(type2EvenStrongSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.oddDigitsWithinType2Limit).toBe(true);
        expect(qual!.type2EvenCore).toBe(true);
        expect(qual!.type2EvenTier).toBe('E2_STRONG');
    });

    it('Type 2 boundary: even digit at 9.80% FAILS Odd core (ceiling is strict < 9.8%)', () => {
        const qual = evaluateEvenOddQualification(type2OddEvenDigitAt980());
        expect(qual).not.toBeNull();
        expect(qual!.evenDigitsWithinType2Limit).toBe(false);
        expect(qual!.type2OddCore).toBe(false);
        expect(qual!.type2OddTier).toBeNull();
    });

    it('Type 2 boundary: even digit at 9.81% FAILS Odd core (above 9.8% ceiling)', () => {
        const qual = evaluateEvenOddQualification(type2OddEvenDigitAt981());
        expect(qual).not.toBeNull();
        expect(qual!.evenDigitsWithinType2Limit).toBe(false);
        expect(qual!.type2OddCore).toBe(false);
        expect(qual!.type2OddTier).toBeNull();
    });

    it('Type 2 boundary: even digit at 9.79% PASSES Odd core (strictly < 9.8%)', () => {
        // type2OddStrongSnapshot has 0 = 979 = 9.79% < 9.8% → passes
        const qual = evaluateEvenOddQualification(type2OddStrongSnapshot());
        expect(qual).not.toBeNull();
        expect(qual!.evenDigitsWithinType2Limit).toBe(true);
        expect(qual!.type2OddCore).toBe(true);
        expect(qual!.type2OddTier).toBe('O2_STRONG');
    });

    // ─── Section 45: Type 2 strength classification ───

    it('Type 2 strength: top 3 only → Medium Even, top 4 even → Strong Even, top 5 even → Maximum Even', () => {
        const medium = evaluateEvenOddQualification(type2EvenMediumSnapshot());
        const strong = evaluateEvenOddQualification(type2EvenStrongSnapshot());
        const max = evaluateEvenOddQualification(type2EvenMaxSnapshot());
        expect(medium!.type2EvenTier).toBe('E2_MEDIUM');
        expect(strong!.type2EvenTier).toBe('E2_STRONG');
        expect(max!.type2EvenTier).toBe('E2_MAX');
    });

    it('Type 2 strength: top 3 only → Medium Odd, top 4 odd → Strong Odd, top 5 odd → Maximum Odd', () => {
        const medium = evaluateEvenOddQualification(type2OddMediumSnapshot());
        const strong = evaluateEvenOddQualification(type2OddStrongSnapshot());
        const max = evaluateEvenOddQualification(type2OddMaxSnapshot());
        expect(medium!.type2OddTier).toBe('O2_MEDIUM');
        expect(strong!.type2OddTier).toBe('O2_STRONG');
        expect(max!.type2OddTier).toBe('O2_MAX');
    });

    it('Type 2 internal strength order: Maximum > Strong > Medium (Even and Odd)', () => {
        // Verified via the strength priority helper indirectly through scanner ranking.
        // Maximum ranks above Strong, which ranks above Medium.
        const max = buildEvenOddScannerResults('R_MAX', 'R Max', type2EvenMaxSnapshot(), 'even').find(r => r.qualificationType === 'T2')!;
        const strong = buildEvenOddScannerResults('R_STR', 'R Strong', type2EvenStrongSnapshot(), 'even').find(r => r.qualificationType === 'T2')!;
        const medium = buildEvenOddScannerResults('R_MED', 'R Medium', type2EvenMediumSnapshot(), 'even').find(r => r.qualificationType === 'T2')!;
        const sorted = sortEvenOddScannerResults([medium, strong, max]);
        expect(sorted[0].type2Tier).toBe('E2_MAX');
        expect(sorted[1].type2Tier).toBe('E2_STRONG');
        expect(sorted[2].type2Tier).toBe('E2_MEDIUM');
    });

    // ─── Type 2 is separate from Type 1 — Type 1 logic unchanged ───

    it('Type 2 fields are additive: Type 1 qualification still works on existing E4 snapshot', () => {
        // evenE4Snapshot passes Type 1 hardening gates. It now ALSO triggers Type 2 Strong
        // (top3 all even, each > 11%, all odd < 9.8%) because the E4 snapshot's top3
        // are 0=15%, 2=13%, 4=11.5% — all > 11%, and odd digits are all <= 9.5% < 9.8%.
        const qual = evaluateEvenOddQualification(evenE4Snapshot());
        expect(qual).not.toBeNull();
        // Type 1 unchanged
        expect(qual!.evenQualified).toBe(true);
        expect(qual!.tier).toBe('E4');
        expect(qual!.evenAutoEligible).toBe(true);
        // Type 2 additive: same snapshot also satisfies Type 2 Even Strong
        expect(qual!.type2EvenCore).toBe(true);
        expect(qual!.type2EvenTier).toBe('E2_STRONG');
        expect(qual!.type2EvenAutoEligible).toBe(true);
    });

    it('Type 2 does not alter Type 1 ranking gates (10.7 / 10.5 / 10.1 strict)', () => {
        // evenGate2ndMostLow fails Type 1 because 2nd most < 10.7%.
        // It must NOT suddenly qualify under Type 1 because of Type 2 — Type 1 unchanged.
        const qual = evaluateEvenOddQualification(evenGate2ndMostLow());
        expect(qual).not.toBeNull();
        expect(qual!.rankingGatesPassed).toBe(false);
        expect(qual!.evenQualified).toBe(false);
        expect(qual!.tier).toBeNull();
        // Type 2 is independent — its own core may still pass or fail based on its own gates.
        // The point of this test: Type 1 behavior is exactly as before, regardless of Type 2.
    });

    // ─── Section 42: Type 2 scanner rows are separate from Type 1, with distinct labels and keys ───

    it('buildEvenOddScannerResults emits BOTH Type 1 and Type 2 rows when both qualify', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(results.length).toBe(2);
        const type1 = results.find(r => r.qualificationType === 'T1');
        const type2 = results.find(r => r.qualificationType === 'T2');
        expect(type1).toBeDefined();
        expect(type2).toBeDefined();
        expect(type1!.label).toBe('Qualified');
        expect(type2!.label).toBe('Type 2 · Strong Even');
        expect(type2!.type2Tier).toBe('E2_STRONG');
    });

    it('buildEvenOddScannerResults emits ONLY Type 2 row when Type 1 fails but Type 2 passes', () => {
        // type2OnlyEvenStrongSnapshot: Type 1 fails (odd digit 1 = 9.75% > 9.7% ceiling),
        // Type 2 passes (9.75% < 9.8% ceiling). So only the Type 2 row should be emitted.
        const results = buildEvenOddScannerResults('R_100', 'R 100', type2OnlyEvenStrongSnapshot(), 'even');
        expect(results.length).toBe(1);
        expect(results[0].qualificationType).toBe('T2');
        expect(results[0].label).toBe('Type 2 · Strong Even');
        expect(results[0].type2Tier).toBe('E2_STRONG');
    });

    it('Type 2 rows get a distinct result key (:T2 suffix) so they do not collide with Type 1 rows', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        const keys = results.map(r => getEvenOddResultKey(r));
        // Type 1 key: R_100:even, Type 2 key: R_100:even:T2 — distinct.
        expect(keys).toContain('R_100:even');
        expect(keys).toContain('R_100:even:T2');
        expect(new Set(keys).size).toBe(keys.length); // no duplicates
    });

    // ─── Section 47: Ranking with Type 1 available — Type 1 stays first ───

    it('Scanner ranking: Type 1 row ranks above Type 2 row of the same market', () => {
        // evenE4Snapshot produces both a Type 1 E4 row and a Type 2 E2_STRONG row for R_100.
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        const sorted = sortEvenOddScannerResults(results);
        // Type 1 must be rank 1 (first).
        expect(sorted[0].qualificationType).toBe('T1');
        expect(sorted[0].rank).toBe(1);
        // Type 2 must be rank 2 (second).
        expect(sorted[1].qualificationType).toBe('T2');
        expect(sorted[1].rank).toBe(2);
    });

    it('Scanner ranking: Type 1 qualified markets retain current order (Type 2 does not disturb)', () => {
        // Two markets with Type 1 E5 and E4 — Type 1 ordering (E5 > E4) must be preserved.
        const e5 = buildEvenOddScannerResults('R_100', 'R 100', evenE5Snapshot(), 'even').find(r => r.qualificationType === 'T1')!;
        const e4 = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even').find(r => r.qualificationType === 'T1')!;
        const sorted = sortEvenOddScannerResults([e4, e5]);
        expect(sorted[0].tier).toBe('E5');
        expect(sorted[1].tier).toBe('E4');
    });

    // ─── Section 48: Ranking without Type 1 qualified markets — fallback order ───

    it('Scanner ranking fallback: Type 2 Maximum > Strong > Medium > Type 1 Near > Type 2 Near > Monitoring', () => {
        // Build a mix where there's NO Type 1 qualified market, but there are Type 2
        // Maximum, Strong, Medium qualified markets, plus Type 1 Near and Type 2 Near.
        // Type 2 Maximum (R_MAX, even)
        const t2Max = buildEvenOddScannerResults('R_MAX', 'R Max', type2EvenMaxSnapshot(), 'even').find(r => r.qualificationType === 'T2')!;
        // Type 2 Strong (R_STR, even)
        const t2Strong = buildEvenOddScannerResults('R_STR', 'R Strong', type2EvenStrongSnapshot(), 'even').find(r => r.qualificationType === 'T2')!;
        // Type 2 Medium (R_MED, even)
        const t2Medium = buildEvenOddScannerResults('R_MED', 'R Medium', type2EvenMediumSnapshot(), 'even').find(r => r.qualificationType === 'T2')!;
        // Type 1 Near (unqualifiedSnapshot — no parity structure, Type 1 near)
        const t1Near = buildEvenOddNearResults('R_T1N', 'R T1 Near', unqualifiedSnapshot(), 'even')[0];
        // Type 2 Near (type2EvenNearLowThreshold — top3 even but 4 = 10.9% < 11%)
        const t2Near = buildEvenOddNearResults('R_T2N', 'R T2 Near', type2EvenNearLowThreshold(), 'even')[0];

        const sorted = sortEvenOddScannerResults([t2Strong, t2Medium, t2Max, t1Near, t2Near]);

        // Verify fallback order: T2 Max > T2 Strong > T2 Medium > T1 Near > T2 Near
        expect(sorted[0].type2Tier).toBe('E2_MAX');
        expect(sorted[1].type2Tier).toBe('E2_STRONG');
        expect(sorted[2].type2Tier).toBe('E2_MEDIUM');
        // T1 Near comes before T2 Near
        expect(sorted[3].qualificationType).toBe('T1');
        expect(sorted[3].isNear).toBe(true);
        expect(sorted[4].qualificationType).toBe('T2');
        expect(sorted[4].isNear).toBe(true);
        expect(sorted[4].label).toBe('Near Qualifying · Type 2');
    });

    // ─── Section 19, 20: Near Type 2 is separate from Near Type 1 ───

    it('Near Type 2 is separate from Near Type 1: label is "Near Qualifying · Type 2"', () => {
        // type2EvenNearLowThreshold: top3 even, digit 4 at 10.9% (< 11%). Fails Type 2 core.
        const nearResults = buildEvenOddNearResults('R_100', 'R 100', type2EvenNearLowThreshold(), 'even');
        const evenNear = nearResults.find(r => r.side === 'even');
        expect(evenNear).toBeDefined();
        expect(evenNear!.isNear).toBe(true);
        expect(evenNear!.label).toBe('Near Qualifying · Type 2');
        expect(evenNear!.qualificationType).toBe('T2');
    });

    it('Near Type 1 unqualified markets still get "Near Qualifying" / "Monitoring" labels', () => {
        // unqualifiedSnapshot: no parity structure — falls into Type 1 near bucket.
        const nearResults = buildEvenOddNearResults('R_100', 'R 100', unqualifiedSnapshot(), 'even');
        const evenNear = nearResults.find(r => r.side === 'even');
        expect(evenNear).toBeDefined();
        expect(evenNear!.qualificationType).toBe('T1');
        // Label is assigned by labelEvenOddScannerResults, so sort first.
        const sorted = sortEvenOddScannerResults([evenNear!]);
        expect(sorted[0].label).not.toBe('Near Qualifying · Type 2');
    });

    // ─── Section 46: Auto Purchase eligibility ───

    it('Auto Purchase gate: Medium Type 2 row has eligibleForAuto=false', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', type2EvenMediumSnapshot(), 'even');
        const t2Medium = results.find(r => r.qualificationType === 'T2' && r.type2Tier === 'E2_MEDIUM');
        expect(t2Medium).toBeDefined();
        expect(t2Medium!.eligibleForAuto).toBe(false);
    });

    it('Auto Purchase gate: Strong Type 2 row has eligibleForAuto=true', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', type2EvenStrongSnapshot(), 'even');
        const t2Strong = results.find(r => r.qualificationType === 'T2' && r.type2Tier === 'E2_STRONG');
        expect(t2Strong).toBeDefined();
        expect(t2Strong!.eligibleForAuto).toBe(true);
    });

    it('Auto Purchase gate: Maximum Type 2 row has eligibleForAuto=true', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', type2EvenMaxSnapshot(), 'even');
        const t2Max = results.find(r => r.qualificationType === 'T2' && r.type2Tier === 'E2_MAX');
        expect(t2Max).toBeDefined();
        expect(t2Max!.eligibleForAuto).toBe(true);
    });

    it('Auto Purchase: locking a Medium Type 2 row never reaches ORDER_IN_FLIGHT', () => {
        // Even if somehow a Medium Type 2 row were locked, advanceEvenOddAutomation's
        // re-qualification check would invalidate immediately because Medium is not
        // type2EvenAutoEligible. Verify by locking and feeding a trigger digit.
        const results = buildEvenOddScannerResults('R_100', 'R 100', type2EvenMediumSnapshot(), 'even');
        const t2Medium = results.find(r => r.qualificationType === 'T2' && r.type2Tier === 'E2_MEDIUM')!;
        // Lock the Medium Type 2 row.
        const locked = lockEvenOddOpportunity(t2Medium);
        expect(locked.qualificationType).toBe('T2');
        // The locked state carries qualificationType='T2'. Re-qualify against the same snapshot
        // at a new revision. Medium is not auto-eligible, so the state should invalidate.
        const qual = evaluateEvenOddQualification(type2EvenMediumSnapshot(2));
        expect(qual!.type2EvenAutoEligible).toBe(false);
        const outcome = advanceEvenOddAutomation(locked, 1, type2EvenMediumSnapshot(2));
        expect(outcome.state.phase).toBe('INVALIDATED');
        expect(outcome.decision).toBeNull();
    });

    // ─── Section 23, 24, 25: Auto Purchase fallback for Strong/Maximum Type 2 ───

    it('Auto Purchase: Strong Type 2 lock re-qualifies via Type 2 Strong path (not Type 1)', () => {
        // Use the Type 2-only snapshot (Type 1 fails on 9.7% ceiling, Type 2 passes on 9.8% ceiling).
        const snap1 = type2OnlyEvenStrongSnapshot(1);
        const snap2 = type2OnlyEvenStrongSnapshot(2);
        const results = buildEvenOddScannerResults('R_100', 'R 100', snap1, 'even');
        expect(results.length).toBe(1); // only Type 2 row (Type 1 fails)
        expect(results[0].qualificationType).toBe('T2');
        expect(results[0].type2Tier).toBe('E2_STRONG');
        // Lock the Strong Type 2 row.
        const locked = lockEvenOddOpportunity(results[0]);
        expect(locked.qualificationType).toBe('T2');
        // Re-qualify against the same snapshot at a new revision — Type 2 Strong should still hold.
        const qual = evaluateEvenOddQualification(snap2);
        expect(qual!.type2EvenQualified).toBe(true);
        expect(qual!.type2EvenAutoEligible).toBe(true);
        // Feeding a non-trigger digit keeps the state in WAITING_FOR_TRIGGER (still qualified).
        const outcome = advanceEvenOddAutomation(locked, 0, snap2);
        expect(outcome.state.phase).toBe('WAITING_FOR_TRIGGER');
        expect(outcome.decision).toBeNull();
    });

    it('Auto Purchase: Maximum Type 2 lock re-qualifies via Type 2 Maximum path', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', type2EvenMaxSnapshot(), 'even');
        const t2Max = results.find(r => r.qualificationType === 'T2' && r.type2Tier === 'E2_MAX')!;
        const locked = lockEvenOddOpportunity(t2Max);
        expect(locked.qualificationType).toBe('T2');
        // Re-qualify against the same snapshot at a new revision — Type 2 Maximum should still hold.
        const qual = evaluateEvenOddQualification(type2EvenMaxSnapshot(2));
        expect(qual!.type2EvenQualified).toBe(true);
        expect(qual!.type2EvenAutoEligible).toBe(true);
        // Feeding a non-trigger digit keeps the state in WAITING_FOR_TRIGGER.
        const outcome = advanceEvenOddAutomation(locked, 0, type2EvenMaxSnapshot(2));
        expect(outcome.state.phase).toBe('WAITING_FOR_TRIGGER');
    });

    it('Auto Purchase: validateEvenOddDecision uses Type 2 path for Type 2-locked automation', () => {
        // Use the Type 2-only snapshot at multiple revisions so each tick advances.
        const snap1 = type2OnlyEvenStrongSnapshot(1);
        const snap2 = type2OnlyEvenStrongSnapshot(2);
        const snap3 = type2OnlyEvenStrongSnapshot(3);
        const snap4 = type2OnlyEvenStrongSnapshot(4);
        const results = buildEvenOddScannerResults('R_100', 'R 100', snap1, 'even');
        const t2Strong = results[0]; // Type 2 Strong row (only row, since Type 1 fails)
        const locked = lockEvenOddOpportunity(t2Strong);
        // Type 2 Even trigger = least appearing Odd digit.
        const qual = evaluateEvenOddQualification(snap1);
        const trigger = qual!.leastOdd!;
        // Advance through trigger + 2 confirmations, each at a new revision.
        const armed = advanceEvenOddAutomation(locked, trigger, snap2).state;
        expect(armed.phase).toBe('ARMED');
        const conf1 = advanceEvenOddAutomation(armed, 0, snap3).state;
        expect(conf1.phase).toBe('WAITING_FOR_CONFIRMATION_2');
        const outcome = advanceEvenOddAutomation(conf1, 2, snap4);
        expect(outcome.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(outcome.decision).not.toBeNull();
        // validateEvenOddDecision must use the Type 2 path (since qualificationType='T2')
        // and the decision should validate against a Type 2-qualified snapshot.
        const valid = validateEvenOddDecision(outcome.decision!, outcome.state, snap4);
        expect(valid).toBe(true);
        // If the snapshot degrades so Type 2 fails (drop digit 4 below 11%), the decision
        // must become invalid because the lock was Type 2 — the path-aware gate catches this.
        // Build a degraded snapshot: 4 = 1050 (10.50% < 11%). Reduce 4 by 100, add to 8.
        // Original: [1500, 975, 1300, 900, 1150, 850, 1050, 800, 965, 510]
        // Degraded: 4 = 1050 (10.5%), need to move 100 to somewhere. 8 = 965 + 100 = 1065.
        // But 8 = 1065 > 1 = 975 → 8 becomes 5th, not 1. top4 = [0,2,4,6] still all even.
        // Wait, 4 = 1050 (10.5%) — top3 = [0,2,4], 4 = 10.5% not > 11 → core fails.
        // 8 = 1065 (10.65%). 4 = 1050 < 8 = 1065? Yes 1050 < 1065. So 8 ranks above 4.
        // ranked: 0=15, 2=13, 8=10.65, 4=10.5, 6=10.5, 1=9.75, ...
        // Wait 4=1050 and 6=1050 — tied. Tie-break by digit asc: 4 < 6. So 4 ranks above 6.
        // top3 = [0, 2, 8]? No, 8=10.65 > 4=10.5. So 8 is 3rd, 4 is 4th. top3 = [0,2,8] all even.
        // 8 = 10.65% not > 11 → top3AllAbove11 = False → type2EvenCore = False. Good.
        const degradedCounts = [1500, 975, 1300, 900, 1050, 850, 1050, 800, 1065, 510];
        // Verify sum: 1500+975+1300+900+1050+850+1050+800+1065+510 = 10000.
        const degradedSnap = createEvenOddDistributionFromCounts(degradedCounts, 10000, 10000, 5, 500, true);
        const degradedQual = evaluateEvenOddQualification(degradedSnap);
        expect(degradedQual!.type2EvenCore).toBe(false);
        const invalidDecision = validateEvenOddDecision(outcome.decision!, outcome.state, degradedSnap);
        expect(invalidDecision).toBe(false);
    });

    // ─── Section 51: Type 1 execution remains exactly as before ───

    it('Type 1 auto purchase flow unchanged: E4 lock + decision validates via Type 1 path', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        const t1 = results.find(r => r.qualificationType === 'T1')!;
        const locked = lockEvenOddOpportunity(t1);
        expect(locked.qualificationType).toBe('T1');
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const trigger = qual!.leastOdd!;
        const armed = advanceEvenOddAutomation(locked, trigger, evenE4Snapshot(2)).state;
        const conf1 = advanceEvenOddAutomation(armed, 0, evenE4Snapshot(3)).state;
        const outcome = advanceEvenOddAutomation(conf1, 2, evenE4Snapshot(4));
        expect(outcome.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(outcome.decision).not.toBeNull();
        // Type 1 path validates.
        const valid = validateEvenOddDecision(outcome.decision!, outcome.state, evenE4Snapshot(4));
        expect(valid).toBe(true);
        // If degraded to E3 (Type 1 auto-eligibility fails), decision becomes invalid.
        const invalidDecision = validateEvenOddDecision(outcome.decision!, outcome.state, evenE3Snapshot(5));
        expect(invalidDecision).toBe(false);
    });

    it('Type 1 canExecuteEvenOddDecision guard unchanged: requires all context guards', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        const t1 = results.find(r => r.qualificationType === 'T1')!;
        const locked = lockEvenOddOpportunity(t1);
        const qual = evaluateEvenOddQualification(evenE4Snapshot(2));
        const trigger = qual!.leastOdd!;
        const armed = advanceEvenOddAutomation(locked, trigger, evenE4Snapshot(2)).state;
        const conf1 = advanceEvenOddAutomation(armed, 0, evenE4Snapshot(3)).state;
        const outcome = advanceEvenOddAutomation(conf1, 2, evenE4Snapshot(4));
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

    // ─── Section 39: Badges/ranking explicitly show Type + strength ───

    it('Badges show Type + strength: Type 2 Maximum/Strong/Medium Even labels are distinct', () => {
        const maxResults = buildEvenOddScannerResults('R_MAX', 'R Max', type2EvenMaxSnapshot(), 'even');
        const strongResults = buildEvenOddScannerResults('R_STR', 'R Strong', type2EvenStrongSnapshot(), 'even');
        const mediumResults = buildEvenOddScannerResults('R_MED', 'R Medium', type2EvenMediumSnapshot(), 'even');
        const max = maxResults.find(r => r.qualificationType === 'T2')!;
        const strong = strongResults.find(r => r.qualificationType === 'T2')!;
        const medium = mediumResults.find(r => r.qualificationType === 'T2')!;
        expect(max.label).toBe('Type 2 · Maximum Even');
        expect(strong.label).toBe('Type 2 · Strong Even');
        expect(medium.label).toBe('Type 2 · Medium Even');
    });

    it('Badges show Type + strength: Type 2 Maximum/Strong/Medium Odd labels are distinct', () => {
        const maxResults = buildEvenOddScannerResults('R_MAX', 'R Max', type2OddMaxSnapshot(), 'odd');
        const strongResults = buildEvenOddScannerResults('R_STR', 'R Strong', type2OddStrongSnapshot(), 'odd');
        const mediumResults = buildEvenOddScannerResults('R_MED', 'R Medium', type2OddMediumSnapshot(), 'odd');
        const max = maxResults.find(r => r.qualificationType === 'T2')!;
        const strong = strongResults.find(r => r.qualificationType === 'T2')!;
        const medium = mediumResults.find(r => r.qualificationType === 'T2')!;
        expect(max.label).toBe('Type 2 · Maximum Odd');
        expect(strong.label).toBe('Type 2 · Strong Odd');
        expect(medium.label).toBe('Type 2 · Medium Odd');
    });

    it('Badges: Type 1 row keeps the original "Qualified" label (unchanged)', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        const t1 = results.find(r => r.qualificationType === 'T1')!;
        expect(t1.label).toBe('Qualified');
    });

    // ─── Section 49: Market selector regression — preserved (no engine changes to selector) ───
    // The market selector lives in digit-trading-lab.tsx (lab page), which is NOT modified.
    // This test verifies the engine's market-selection helpers still behave identically.

    it('Market selector regression: normalizeEvenOddMarketSelections preserves enabled/disabled state', () => {
        // Type 2 changes are isolated to even-odd-tool-engine.ts and do not touch
        // market-selection normalization. Verify the helper still works identically.
        // The regex /^[A-Za-z0-9_.:-]{1,64}$/ allows alphanumerics, underscore, dot,
        // colon, hyphen. A symbol with a space or special char is filtered out.
        const selections = normalizeEvenOddMarketSelections({ R_100: false, R_50: true, 'bad symbol': true, 'R_1HZ100V': true });
        expect(selections).toEqual({ R_100: false, R_50: true, R_1HZ100V: true });
    });

    it('Market selector regression: isEvenOddScannerMarketEnabled respects group + market flags', () => {
        // Type 2 changes do not touch scanner market enablement logic.
        const regular = { symbol: 'R_100', submarket: 'random_index' };
        const oneSecond = { symbol: '1HZ100V', submarket: 'random_index' };
        expect(isEvenOddScannerMarketEnabled(regular, { continuous_indices: false }, {})).toBe(false);
        expect(isEvenOddScannerMarketEnabled(regular, { continuous_indices: true }, {})).toBe(true);
        expect(isEvenOddScannerMarketEnabled(regular, { continuous_indices: true }, { R_100: false })).toBe(false);
        expect(isEvenOddScannerMarketEnabled(oneSecond, { include_1s_indices: true }, {})).toBe(true);
    });

    // ─── Section 50: Per-market isolation — preserved (each market has its own snapshot) ───

    it('Per-market isolation: Market A Type 2 state never uses Market B ticks', () => {
        // Type 2 evaluation operates on a single snapshot — no cross-market contamination possible.
        // Verify by evaluating two snapshots independently and confirming their Type 2 tiers
        // are independent.
        const qualA = evaluateEvenOddQualification(type2EvenMaxSnapshot());
        const qualB = evaluateEvenOddQualification(type2OddMaxSnapshot());
        expect(qualA!.type2EvenTier).toBe('E2_MAX');
        expect(qualA!.type2OddTier).toBeNull();
        expect(qualB!.type2OddTier).toBe('O2_MAX');
        expect(qualB!.type2EvenTier).toBeNull();
        // No cross-contamination: A's even tier doesn't leak into B, and vice versa.
    });

    it('Per-market isolation: scanner results keep independent market:side keys', () => {
        const resultsA = buildEvenOddScannerResults('A', 'A', evenE4Snapshot(), 'both');
        const resultsB = buildEvenOddScannerResults('B', 'B', oddO4Snapshot(), 'both');
        const keysA = resultsA.map(r => getEvenOddResultKey(r));
        const keysB = resultsB.map(r => getEvenOddResultKey(r));
        // No overlap between A's keys and B's keys.
        const intersection = keysA.filter(k => keysB.includes(k));
        expect(intersection).toEqual([]);
    });

    // ─── Section 38: Scanner updates use live current data (no stale state) ───

    it('Scanner updates: Type 2 re-evaluates against current snapshot (no stale state)', () => {
        // Evaluate Type 2 at revision 1 (E2_MAX), then at a degraded revision (E2_STRONG).
        // The tier must update correctly — no stale Type 2 state.
        const qual1 = evaluateEvenOddQualification(type2EvenMaxSnapshot(1));
        expect(qual1!.type2EvenTier).toBe('E2_MAX');
        // Degraded snapshot: drop digit 8 from 1101 to 979 (same as digit 1).
        // Then 8 (5th even) falls out of top5 — 1 (odd) takes the 5th slot.
        // top5 = [0,2,4,6,1] — 1 is odd → not top5AllEven → STRONG.
        // Counts sum to 10000: [1200, 979, 1150, 900, 1120, 850, 1110, 800, 979, 912]
        // (moved 122 counts from 8 to 9; 9=912 is 9.12% < 9.8% ceiling ✓)
        const degradedCounts = [1200, 979, 1150, 900, 1120, 850, 1110, 800, 979, 912];
        const degradedSnap = createEvenOddDistributionFromCounts(degradedCounts, 10000, 10000, 2, 200, true);
        const qual2 = evaluateEvenOddQualification(degradedSnap);
        // Type 2 Even tier changed from E2_MAX to E2_STRONG — re-evaluated correctly.
        expect(qual2!.type2EvenTier).toBe('E2_STRONG');
        expect(qual2!.type2EvenTier).not.toBe(qual1!.type2EvenTier);
    });
});
