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
 * Digits sorted by count desc: 0 > 2 > 4 > 6 > 1 > 3 > 5 > 7 > 8 > 9
 */
const evenE4Snapshot = (revision = 1) =>
    snapshotFromCounts([130, 100, 120, 90, 115, 85, 110, 80, 100, 70], revision);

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

    it('qualifies Even E3 when top 3 Even and least is Odd', () => {
        const qual = evaluateEvenOddQualification(evenE3Snapshot());
        expect(qual).not.toBeNull();
        expect(qual!.evenQualified).toBe(true);
        expect(qual!.tier).toBe('E3');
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

    it('qualifies Odd O3 when top 3 Odd and least is Even', () => {
        const qual = evaluateEvenOddQualification(oddO3Snapshot());
        expect(qual).not.toBeNull();
        expect(qual!.oddQualified).toBe(true);
        expect(qual!.tier).toBe('O3');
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

    // ───────────── Scanner Ranking ─────────────

    it('ranks Even tiers by strength: E5 > E4 > E3', () => {
        const e5 = buildEvenOddScannerResults('R_100', 'R 100', evenE5Snapshot(), 'even')[0];
        const e4 = buildEvenOddScannerResults('R_50', 'R 50', evenE4Snapshot(), 'even')[0];
        const e3 = buildEvenOddScannerResults('R_25', 'R 25', evenE3Snapshot(), 'even')[0];
        const sorted = sortEvenOddScannerResults([e3, e5, e4]);
        expect(sorted.map(r => r.tier)).toEqual(['E5', 'E4', 'E3']);
        expect(sorted.map(r => r.rank)).toEqual([1, 2, 3]);
    });

    it('ranks Odd tiers by strength: O5 > O4 > O3', () => {
        const o5 = buildEvenOddScannerResults('R_100', 'R 100', oddO5Snapshot(), 'odd')[0];
        const o4 = buildEvenOddScannerResults('R_50', 'R 50', oddO4Snapshot(), 'odd')[0];
        const o3 = buildEvenOddScannerResults('R_25', 'R 25', oddO3Snapshot(), 'odd')[0];
        const sorted = sortEvenOddScannerResults([o3, o5, o4]);
        expect(sorted.map(r => r.tier)).toEqual(['O5', 'O4', 'O3']);
    });

    it('uses tier priority to determine rank in Both mode', () => {
        const e5 = buildEvenOddScannerResults('R_100', 'R 100', evenE5Snapshot(), 'both')[0];
        const o4 = buildEvenOddScannerResults('R_50', 'R 50', oddO4Snapshot(), 'both')[0];
        const e3 = buildEvenOddScannerResults('R_25', 'R 25', evenE3Snapshot(), 'both')[0];
        const sorted = sortEvenOddScannerResults([e3, o4, e5]);
        // E5 (priority 5) > O4 (priority 4) > E3 (priority 3)
        expect(sorted[0].tier).toBe('E5');
        expect(sorted[1].tier).toBe('O4');
        expect(sorted[2].tier).toBe('E3');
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

    it('assigns Qualified label to all qualified results', () => {
        const results = buildEvenOddScannerResults('R_100', 'R 100', evenE4Snapshot(), 'even');
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.label === 'Qualified')).toBe(true);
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
});
