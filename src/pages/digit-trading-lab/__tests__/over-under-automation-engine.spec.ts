import {
    appendOuaDigit,
    buildOuaMonitorRows,
    buildOuaScannerResult,
    clampOuaOverBarrier,
    clampOuaUnderBarrier,
    computeOuaHistogramSeries,
    createOuaDistributionFromCounts,
    deriveOuaLosingDigits,
    describeOuaPhase,
    describeOuaStrategy,
    evaluateOuaSideQualification,
    normalizeOuaEqualityTolerance,
    normalizeOuaThreshold,
    ouaBonusDigit,
    OuaDistributionSnapshot,
    ouaLaneKey,
    OuaSignalStateMachine,
    resolveOuaBothConflict,
    sortOuaScannerResults,
} from '../over-under-automation-engine';

// ───────────── Fixtures ─────────────
// Integer counts on a 1,000-tick sample (0.1% granularity): every
// requested percentage is exact, so the strict < 9.8% threshold and the
// integer-count equality comparisons are exact too. Every fixture sums
// to exactly 1,000 so the samples are complete (ready).
const SAMPLE = 1000;

const snapshotFromCounts = (
    countsByDigit: number[],
    opts: { ready?: boolean; revision?: number } = {},
): OuaDistributionSnapshot => {
    const counts = Array.from({ length: 10 }, (_, digit) => Math.max(0, Math.round(countsByDigit[digit] || 0)));
    return createOuaDistributionFromCounts(
        counts,
        counts.reduce((sum, count) => sum + count, 0),
        SAMPLE,
        opts.revision ?? 1,
        Date.now(),
        opts.ready ?? true,
    );
};

// Over gate passes WITH its bonus digit 4 (0-4 all below 9.8%); the
// Under gate passes without its bonus (digit 5 absorbs the remainder —
// all ten digits cannot sit below 9.8% on a complete sample).
//   digits 0–4 = 97, 96, 97, 97, 95 · digit 5 = 134 · digits 6–9 = 96, 97, 95, 96
const OVER_ELIGIBLE = [97, 96, 97, 97, 95, 134, 96, 97, 95, 96];

// Mirror fixture — Under gate passes WITH its bonus digit 5.
const UNDER_ELIGIBLE = [97, 96, 97, 97, 134, 95, 96, 97, 95, 96];

// A failing-Over variant: digit 0 at exactly 9.8% (98/1000).
const OVER_FAIL_AT_THRESHOLD = [98, 96, 97, 97, 95, 133, 96, 97, 95, 96];

// Observation helper — counts of the Over/Under DATA series.
const observe = (
    machine: OuaSignalStateMachine,
    params: {
        qualified: boolean;
        ready?: boolean;
        primaryCount: number;
        oppositeCount: number;
        tickId: number;
        tolerance?: number;
    },
) => machine.observe({
    tickId: params.tickId,
    qualified: params.qualified,
    ready: params.ready ?? true,
    primaryCount: params.primaryCount,
    oppositeCount: params.oppositeCount,
    sampleSize: SAMPLE,
    tolerancePercent: params.tolerance ?? 0,
});

describe('Over & Under Automation — barriers and gates', () => {
    it('clamps purchase/data barriers to the DIGITOVER 0–8 / DIGITUNDER 1–9 ranges', () => {
        expect(clampOuaOverBarrier(-3)).toBe(0);
        expect(clampOuaOverBarrier(11)).toBe(8);
        expect(clampOuaUnderBarrier(0)).toBe(1);
        expect(clampOuaUnderBarrier(14)).toBe(9);
    });

    it('derives losing digits from the purchased prediction (Over B: 0…B, Under B: B…9)', () => {
        expect(deriveOuaLosingDigits('over', 3)).toEqual([0, 1, 2, 3]);
        expect(deriveOuaLosingDigits('under', 6)).toEqual([6, 7, 8, 9]);
        expect(deriveOuaLosingDigits('over', 5)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(deriveOuaLosingDigits('under', 2)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
        expect(ouaBonusDigit('over', 3)).toBe(4);
        expect(ouaBonusDigit('under', 6)).toBe(5);
        expect(ouaBonusDigit('under', 0)).toBeNull();
    });

    it('normalizes the threshold and equality tolerance with safe bounds', () => {
        expect(normalizeOuaThreshold(undefined)).toBe(9.8);
        expect(normalizeOuaThreshold(0)).toBe(1);
        expect(normalizeOuaThreshold(99)).toBe(25);
        expect(normalizeOuaThreshold('9.85')).toBe(9.85);
        expect(normalizeOuaEqualityTolerance(undefined)).toBe(0);
        expect(normalizeOuaEqualityTolerance(-2)).toBe(0);
        expect(normalizeOuaEqualityTolerance(12)).toBe(5);
    });

    it('Example A — Over 3 gate passes when each of 0,1,2,3 is strictly below 9.8%', () => {
        const snapshot = snapshotFromCounts(OVER_ELIGIBLE);
        const qualification = evaluateOuaSideQualification('over', 3, snapshot, 9.8);
        expect(qualification.qualified).toBe(true);
        expect(qualification.digits).toEqual([0, 1, 2, 3]);
        // Digit 4 also below threshold → optional bonus active.
        expect(qualification.bonusDigit).toBe(4);
        expect(qualification.bonus).toBe(true);
    });

    it('Example B — a digit at exactly 9.8% FAILS the strict threshold (never <=)', () => {
        const snapshot = snapshotFromCounts(OVER_FAIL_AT_THRESHOLD);
        const qualification = evaluateOuaSideQualification('over', 3, snapshot, 9.8);
        expect(qualification.qualified).toBe(false);
        // The Under side still passes on the same sample.
        expect(evaluateOuaSideQualification('under', 6, snapshot, 9.8).qualified).toBe(true);
    });

    it('Example D — Under 6 gate passes when each of 6,7,8,9 is strictly below 9.8%', () => {
        const snapshot = snapshotFromCounts(UNDER_ELIGIBLE);
        const qualification = evaluateOuaSideQualification('under', 6, snapshot, 9.8);
        expect(qualification.qualified).toBe(true);
        expect(qualification.digits).toEqual([6, 7, 8, 9]);
        expect(qualification.bonusDigit).toBe(5);
        expect(qualification.bonus).toBe(true);
    });

    it('never qualifies on an incomplete or stale sample', () => {
        const snapshot = snapshotFromCounts(OVER_ELIGIBLE, { ready: false });
        expect(evaluateOuaSideQualification('over', 3, snapshot, 9.8).qualified).toBe(false);
        expect(evaluateOuaSideQualification('under', 6, snapshot, 9.8).qualified).toBe(false);
    });

    it('changed predictions derive their own losing-digit sets (never silently 0–3 / 6–9)', () => {
        const snapshot = snapshotFromCounts(OVER_ELIGIBLE);
        // Over 5 requires digits 0..5 < threshold; digit 5 (13.4%) fails.
        expect(evaluateOuaSideQualification('over', 5, snapshot, 9.8).qualified).toBe(false);
        // Under 3 requires digits 3..9 < threshold; digits 4,5 fail.
        expect(evaluateOuaSideQualification('under', 3, snapshot, 9.8).qualified).toBe(false);
    });
});

describe('Over & Under Automation — histogram series', () => {
    it('maps defaults exactly: Over 6 data = share of digits 7,8,9; Under 3 data = share of digits 0,1,2', () => {
        const snapshot = snapshotFromCounts(OVER_ELIGIBLE);
        const series = computeOuaHistogramSeries(snapshot, 6, 3);
        expect(series).not.toBeNull();
        // digits 7,8,9 = 97 + 95 + 96 = 288 → 28.8%
        expect(series!.overCount).toBe(288);
        expect(series!.overPercent).toBeCloseTo(28.8, 10);
        // digits 0,1,2 = 97 + 96 + 97 = 290 → 29.0%
        expect(series!.underCount).toBe(290);
        expect(series!.underPercent).toBeCloseTo(29.0, 10);
        // Same sample, same denominator.
        expect(series!.sampleSize).toBe(SAMPLE);
    });

    it('returns null for an empty sample (no misleading percentages)', () => {
        const empty = createOuaDistributionFromCounts(new Array(10).fill(0), 0, SAMPLE);
        expect(computeOuaHistogramSeries(empty, 6, 3)).toBeNull();
    });

    it('maintains the rolling window with O(1) appends', () => {
        const digits: number[] = [];
        const counts = new Array(10).fill(0) as number[];
        for (let index = 0; index < SAMPLE + 25; index += 1) {
            appendOuaDigit(digits, counts, index % 10, SAMPLE);
        }
        expect(digits.length).toBe(SAMPLE);
        expect(counts.reduce((sum, count) => sum + count, 0)).toBe(SAMPLE);
    });
});

describe('Over & Under Automation — signal state machine (Examples A, C, D, G)', () => {
    it('Example A — first entry: a rise from below into equality buys exactly once', () => {
        const machine = new OuaSignalStateMachine('over');
        // Qualified but below: no action.
        expect(observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 }).action).toBe('none');
        // Rises into equality (previous relation was below) → FIRST ENTRY.
        const decision = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        expect(decision.action).toBe('buy');
        expect(decision.phase).toBe('EQUALITY_READY');
        // Equality holds on the next fresh tick → follow-on entry eligible.
        const followOn = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 3 });
        expect(followOn.action).toBe('buy');
        // Duplicate tick never re-acts.
        const duplicate = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 3 });
        expect(duplicate.action).toBe('none');
        expect(duplicate.reason).toBe('Duplicate tick ignored');
    });

    it('Example C — leading does not chase; one decline + rebound buys; two declines + rebound buys', () => {
        const machine = new OuaSignalStateMachine('over');
        // From below into equality (first entry consumed).
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        // Now leading — no purchase on the higher reading.
        let decision = observe(machine, { qualified: true, primaryCount: 330, oppositeCount: 300, tickId: 3 });
        expect(decision.action).toBe('none');
        expect(decision.phase).toBe('LEADING_WAIT_RETEST');
        // One decline while still >= opposite → RETEST_DECLINE_1.
        decision = observe(machine, { qualified: true, primaryCount: 325, oppositeCount: 300, tickId: 4 });
        expect(decision.action).toBe('none');
        expect(decision.phase).toBe('RETEST_DECLINE_1');
        // Renewed rise → exactly ONE eligible purchase.
        decision = observe(machine, { qualified: true, primaryCount: 328, oppositeCount: 300, tickId: 5 });
        expect(decision.action).toBe('buy');
        // Same path with TWO declines also qualifies.
        const second = new OuaSignalStateMachine('over');
        observe(second, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(second, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        observe(second, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 3 });
        observe(second, { qualified: true, primaryCount: 335, oppositeCount: 300, tickId: 4 });
        let next = observe(second, { qualified: true, primaryCount: 330, oppositeCount: 300, tickId: 5 });
        expect(next.phase).toBe('RETEST_DECLINE_2');
        next = observe(second, { qualified: true, primaryCount: 333, oppositeCount: 300, tickId: 6 });
        expect(next.action).toBe('buy');
    });

    it('Example C — dropping below the opposite resets with zero orders', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 3 });
        // Declines BELOW the opposite series → reset, no purchase.
        const decision = observe(machine, { qualified: true, primaryCount: 280, oppositeCount: 300, tickId: 4 });
        expect(decision.action).toBe('none');
        expect(decision.phase).toBe('WAIT_EQUALITY_CROSS');
        // A later rebound alone is not a trade while below.
        const rebound = observe(machine, { qualified: true, primaryCount: 295, oppositeCount: 300, tickId: 5 });
        expect(rebound.action).toBe('none');
        // A NEW rise into equality is required before the next purchase.
        const freshCross = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 6 });
        expect(freshCross.action).toBe('buy');
    });

    it('a THIRD decline before the rebound invalidates the retest attempt', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 3 });
        observe(machine, { qualified: true, primaryCount: 335, oppositeCount: 300, tickId: 4 });
        observe(machine, { qualified: true, primaryCount: 330, oppositeCount: 300, tickId: 5 });
        // Third decline → invalidated, waiting for a brand-new setup.
        const decision = observe(machine, { qualified: true, primaryCount: 325, oppositeCount: 300, tickId: 6 });
        expect(decision.action).toBe('none');
        expect(decision.phase).toBe('WAIT_EQUALITY_CROSS');
        // A rebound from the stale retest state is NOT a trade.
        const staleRebound = observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 7 });
        expect(staleRebound.action).toBe('none');
        expect(staleRebound.phase).toBe('LEADING_WAIT_RETEST');
    });

    it('startup already-equal IS the entry condition — equality authorizes immediately (user report)', () => {
        const machine = new OuaSignalStateMachine('over');
        // The machine arms while the series are ALREADY numerically equal —
        // master prompt TEST 5: "reaches exact equality → entry
        // authorization". No earlier rise needs to be invented: the fresh,
        // qualified observation IS the evidence.
        const decision = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 1 });
        expect(decision.action).toBe('buy');
        expect(decision.phase).toBe('EQUALITY_READY');
        // Equality holding on the next fresh tick → follow-on entry eligible.
        expect(observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 }).action).toBe('buy');
        // Rising while equal becomes LEADING → retest gate enforced (no chase-buy).
        const leading = observe(machine, { qualified: true, primaryCount: 301, oppositeCount: 300, tickId: 3 });
        expect(leading.action).toBe('none');
        expect(leading.phase).toBe('LEADING_WAIT_RETEST');
    });

    it('startup already-leading enforces the retest gate (no chase-buy)', () => {
        const machine = new OuaSignalStateMachine('over');
        const decision = observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 1 });
        expect(decision.action).toBe('none');
        expect(decision.phase).toBe('LEADING_WAIT_RETEST');
        // Decline + rebound while still leading → valid entry.
        observe(machine, { qualified: true, primaryCount: 330, oppositeCount: 300, tickId: 2 });
        const rebound = observe(machine, { qualified: true, primaryCount: 335, oppositeCount: 300, tickId: 3 });
        expect(rebound.action).toBe('buy');
    });

    it('a jump from below straight past equality counts as the observed crossing (first entry only)', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        const decision = observe(machine, { qualified: true, primaryCount: 360, oppositeCount: 300, tickId: 2 });
        expect(decision.action).toBe('buy');
        // Subsequent leading ticks require retests.
        const next = observe(machine, { qualified: true, primaryCount: 370, oppositeCount: 300, tickId: 3 });
        expect(next.action).toBe('none');
        expect(next.phase).toBe('LEADING_WAIT_RETEST');
    });

    it('Example D — the Under side mirrors every Over rule', () => {
        const machine = new OuaSignalStateMachine('under');
        observe(machine, { qualified: true, primaryCount: 260, oppositeCount: 300, tickId: 1 });
        const entry = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        expect(entry.action).toBe('buy');
        observe(machine, { qualified: true, primaryCount: 350, oppositeCount: 300, tickId: 3 });
        let decision = observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 4 });
        expect(decision.phase).toBe('RETEST_DECLINE_1');
        decision = observe(machine, { qualified: true, primaryCount: 330, oppositeCount: 300, tickId: 5 });
        expect(decision.phase).toBe('RETEST_DECLINE_2');
        decision = observe(machine, { qualified: true, primaryCount: 322, oppositeCount: 300, tickId: 6 });
        expect(decision.phase).toBe('WAIT_EQUALITY_CROSS'); // third decline invalidated
        decision = observe(machine, { qualified: true, primaryCount: 280, oppositeCount: 300, tickId: 7 });
        expect(decision.action).toBe('none'); // lost dominance
        decision = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 8 });
        expect(decision.action).toBe('buy');  // new valid crossing
    });

    it('distribution-gate loss blocks everything and fully re-arms the side', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        // Gate fails → WAIT_DISTRIBUTION, no stale setup survives.
        const blocked = observe(machine, { qualified: false, primaryCount: 300, oppositeCount: 300, tickId: 3 });
        expect(blocked.action).toBe('none');
        expect(blocked.phase).toBe('WAIT_DISTRIBUTION');
        // Requalification while STILL at numerical equality → the equality
        // condition is met on the fresh qualified sample: authorize (the
        // pre-fix deadlock waited forever for a rise nobody could see).
        const requalified = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 4 });
        expect(requalified.action).toBe('buy');
        expect(requalified.phase).toBe('EQUALITY_READY');
    });

    it('Example G — no-change samples never manufacture a rise or decline', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 3 });
        // No change in count while leading → still LEADING_WAIT_RETEST.
        const decision = observe(machine, { qualified: true, primaryCount: 340, oppositeCount: 300, tickId: 4 });
        expect(decision.phase).toBe('LEADING_WAIT_RETEST');
        expect(decision.declines).toBe(0);
    });

    it('equality tolerance widens the equal band (configurable epsilon)', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        // 5 counts apart on 1000 = 0.5pp > 0.05 tolerance → still below.
        expect(observe(machine, { qualified: true, primaryCount: 295, oppositeCount: 300, tickId: 2, tolerance: 0.05 }).action).toBe('none');
        // Within tolerance → equality crossing → buy.
        expect(observe(machine, { qualified: true, primaryCount: 298, oppositeCount: 300, tickId: 3, tolerance: 0.25 }).action).toBe('buy');
    });

    it('reset forces a new valid setup and keeps the one-action-per-tick guard', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 1 });
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        machine.reset('Configuration changed');
        expect(machine.status().phase).toBe('WAIT_DISTRIBUTION');
        // After the reset the relation is BELOW (not at equality): no
        // action until a fresh transition forms.
        const decision = observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 3 });
        expect(decision.action).toBe('none');
        expect(decision.phase).toBe('WAIT_EQUALITY_CROSS');
        // The fresh rise into equality is the new setup → entry.
        const fresh = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 4 });
        expect(fresh.action).toBe('buy');
    });

    it('reset during PERSISTENT equality recovers immediately — the next fresh equality observation buys', () => {
        const machine = new OuaSignalStateMachine('over');
        observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 1 });
        machine.reset('Market switched — a new valid setup must form');
        // The series are still equal after the reset (persistent equality):
        // the condition IS met on this fresh qualified sample — never
        // deadlock waiting for a rise that happened before the reset.
        const recovered = observe(machine, { qualified: true, primaryCount: 300, oppositeCount: 300, tickId: 2 });
        expect(recovered.action).toBe('buy');
        expect(recovered.phase).toBe('EQUALITY_READY');
    });
});

// ───────────── User-reported no-trade scenarios (end-to-end) ─────────────
// The FULL production pipeline per observation: raw digit counts →
// snapshot (ready gate) → computeOuaSideComparison (Over 6 vs Under 3
// defaults) → evaluateOuaSideQualification (Over 3, 9.8%) →
// OuaSignalStateMachine.observe. Fixtures sum to EXACTLY 1,000 with
// digits 0–3 strictly below 9.8% so both gates pass.

const e2eWindow = 1000;
const e2eCountsToDigits = (counts: number[]): number[] => {
    const digits: number[] = [];
    counts.forEach((count, digit) => {
        for (let i = 0; i < count; i++) digits.push(digit);
    });
    return digits;
};

// digits 0–2 share `underEach` (the Under-3 data series), digit 3 ≤ 97
// (qualification), digits 7–9 sum to `overTotal` (the Over-6 data
// series), digits 4–6 absorb the remainder (no gate constraint).
const e2eCounts = (overTotal: number, underEach: number, digit3: number): number[] => {
    const under = underEach * 3;
    const filler = Math.round((e2eWindow - under - digit3 - overTotal) / 3);
    const counts = [underEach, underEach, underEach, digit3, filler, filler, filler];
    const remainder = overTotal % 3;
    counts.push((overTotal - remainder) / 3, (overTotal - remainder) / 3, (overTotal - remainder) / 3 + remainder);
    if (counts.reduce((a, b) => a + b, 0) !== e2eWindow) throw new Error('fixture must sum to 1000');
    return counts;
};

describe('Over & Under Automation — user-reported no-trade scenarios (end-to-end)', () => {
    const observeMarket = (machine: OuaSignalStateMachine, digits: number[], revision: number) => {
        const snapshot = snapshotFromCounts(
            new Array(10).fill(0).map((_, digit) => digits.filter(d => d === digit).length),
            { revision },
        );
        const comparison = computeOuaSideComparison('over', snapshot, 6, 3)!;
        const qualification = evaluateOuaSideQualification('over', 3, snapshot, 9.8);
        return {
            decision: machine.observe({
                tickId: revision,
                qualified: qualification.qualified,
                ready: snapshot.ready,
                primaryCount: comparison.primaryCount,
                oppositeCount: comparison.oppositeCount,
                sampleSize: comparison.sampleSize,
                tolerancePercent: 0,
            }),
            qualified: qualification.qualified,
            overCount: comparison.primaryCount,
            underCount: comparison.oppositeCount,
        };
    };

    it('EQUALITY visible on the Major Histogram → entry fires (equality IS the entry condition)', () => {
        // over=267 (digits 7,8,9), under=267 (digits 0,1,2), digit 3 = 9.4%.
        const equal = e2eCountsToDigits(e2eCounts(267, 89, 94));
        const machine = new OuaSignalStateMachine('over');
        const first = observeMarket(machine, equal, 1);
        expect(first.qualified).toBe(true);
        expect(first.overCount).toBe(first.underCount);
        expect(first.decision.action).toBe('buy');
        // Equality holding keeps follow-on entries eligible.
        expect(observeMarket(machine, equal.slice(), 2).decision.action).toBe('buy');
    });

    it('SURPASS after one decline + rebound → entry fires; two declines + rebound → entry fires', () => {
        // over=336 leads under=267 from the first tick (startup-leading).
        const leading = e2eCountsToDigits(e2eCounts(336, 89, 94));
        const shift = (digits: number[], out: number, inc: number) => {
            digits.splice(digits.indexOf(out), 1);
            digits.push(inc);
        };
        // ONE decline then rebound.
        const machine1 = new OuaSignalStateMachine('over');
        expect(observeMarket(machine1, leading.slice(), 1).decision.phase).toBe('LEADING_WAIT_RETEST');
        const declined1 = leading.slice(); shift(declined1, 7, 4);   // 336 → 335
        expect(observeMarket(machine1, declined1, 2).decision.phase).toBe('RETEST_DECLINE_1');
        const rebound1 = declined1.slice(); shift(rebound1, 4, 9);   // 335 → 336
        expect(observeMarket(machine1, rebound1, 3).decision.action).toBe('buy');
        // TWO declines then rebound.
        const machine2 = new OuaSignalStateMachine('over');
        observeMarket(machine2, leading.slice(), 1);
        const d1 = leading.slice(); shift(d1, 7, 4);
        observeMarket(machine2, d1, 2);
        const d2 = d1.slice(); shift(d2, 8, 4);                      // 335 → 334
        expect(observeMarket(machine2, d2, 3).decision.phase).toBe('RETEST_DECLINE_2');
        const rebound2 = d2.slice(); shift(rebound2, 4, 9);          // 334 → 335
        expect(observeMarket(machine2, rebound2, 4).decision.action).toBe('buy');
    });

    it('SURPASS after retests performed at equality (below → equal → decline → gain) → entry fires', () => {
        const below = e2eCountsToDigits(e2eCounts(237, 89, 94));     // over=237 < under=267
        const equal = e2eCountsToDigits(e2eCounts(267, 89, 94));     // rise into equality
        const machine = new OuaSignalStateMachine('over');
        expect(observeMarket(machine, below, 1).decision.phase).toBe('WAIT_EQUALITY_CROSS');
        expect(observeMarket(machine, equal, 2).decision.action).toBe('buy'); // equality entry
        const shift = (digits: number[], out: number, inc: number) => {
            digits.splice(digits.indexOf(out), 1);
            digits.push(inc);
        };
        const decline1 = equal.slice(); shift(decline1, 7, 4);       // 267 → 266 (below)
        expect(observeMarket(machine, decline1, 3).decision.phase).toBe('WAIT_EQUALITY_CROSS');
        const gain = decline1.slice(); shift(gain, 4, 9);            // 266 → 267 (back to equality)
        expect(observeMarket(machine, gain, 4).decision.action).toBe('buy');  // observed crossing
    });
});

describe('Over & Under Automation — Both-mode conflict resolution (Example E)', () => {
    it('returns the single side with the strongest normalized lead', () => {
        expect(resolveOuaBothConflict([
            { side: 'over', primaryCount: 330, oppositeCount: 300, sampleSize: SAMPLE },
            { side: 'under', primaryCount: 310, oppositeCount: 300, sampleSize: SAMPLE },
        ])).toBe('over');
        expect(resolveOuaBothConflict([
            { side: 'over', primaryCount: 305, oppositeCount: 300, sampleSize: SAMPLE },
            { side: 'under', primaryCount: 350, oppositeCount: 300, sampleSize: SAMPLE },
        ])).toBe('under');
    });

    it('resolves an exact tie to the Over side (documented stable tie-break)', () => {
        expect(resolveOuaBothConflict([
            { side: 'over', primaryCount: 330, oppositeCount: 300, sampleSize: SAMPLE },
            { side: 'under', primaryCount: 330, oppositeCount: 300, sampleSize: SAMPLE },
        ])).toBe('over');
    });

    it('returns null for no candidates and the only candidate otherwise', () => {
        expect(resolveOuaBothConflict([])).toBeNull();
        expect(resolveOuaBothConflict([
            { side: 'under', primaryCount: 300, oppositeCount: 300, sampleSize: SAMPLE },
        ])).toBe('under');
    });
});

describe('Over & Under Automation — scanner ranking (Example F)', () => {
    it('ranks qualified markets first, then bonus, then strength, then symbol', () => {
        // Strong Over: digits 0-3 at 9.0-9.3% (worst 9.3%).
        const strongCounts = [90, 91, 92, 93, 111, 110, 103, 104, 103, 103];
        // Weak Over: digits 0-3 at 9.6-9.7% (worst 9.7%).
        const weakCounts = [97, 96, 97, 97, 100, 100, 103, 104, 103, 103];
        const strong = buildOuaScannerResult('RDBEAR', 'Strong', snapshotFromCounts(strongCounts), 3, 6, 9.8, ['over', 'under']);
        const weak = buildOuaScannerResult('RDBULL', 'Weak', snapshotFromCounts(weakCounts), 3, 6, 9.8, ['over', 'under']);
        // Fails BOTH sides: digit 0 at exactly 9.8% (Over) and digit 6 at
        // exactly 9.8% (Under).
        const failing = buildOuaScannerResult('AAAFAIL', 'Failing', snapshotFromCounts([98, 96, 97, 97, 95, 134, 98, 96, 95, 94]), 3, 6, 9.8, ['over', 'under']);
        const ranked = sortOuaScannerResults([failing, weak, strong]);
        expect(ranked[0].symbol).toBe('RDBEAR');
        expect(ranked[1].symbol).toBe('RDBULL');
        expect(ranked[2].qualifies).toBe(false);
    });

    it('single-side mode evaluates only the selected side; Both qualifies on at least one', () => {
        // Over passes (digits 0-3 below 9.8%), Under fails (digits 6-9 far above).
        const overOnlyCounts = [97, 96, 97, 97, 100, 100, 103, 104, 103, 103];
        const snapshot = snapshotFromCounts(overOnlyCounts);
        const overOnly = buildOuaScannerResult('SYMA', 'A', snapshot, 3, 6, 9.8, ['over']);
        expect(overOnly.qualifies).toBe(true);
        expect(overOnly.under).toBeNull();
        const both = buildOuaScannerResult('SYMB', 'B', snapshot, 3, 6, 9.8, ['over', 'under']);
        expect(both.qualifies).toBe(true); // at least one side passes
    });

    it('carries the purchase barriers it gated on', () => {
        const snapshot = snapshotFromCounts(OVER_ELIGIBLE);
        const result = buildOuaScannerResult('SYM', 'Sym', snapshot, 3, 6, 9.8, ['over', 'under']);
        expect(result.over?.purchaseBarrier).toBe(3);
        expect(result.under?.purchaseBarrier).toBe(6);
        expect(result.over?.digits).toEqual([0, 1, 2, 3]);
        expect(result.under?.digits).toEqual([6, 7, 8, 9]);
    });
});

describe('Over & Under Automation — presentation helpers', () => {
    it('describes every phase in human words', () => {
        expect(describeOuaPhase('WAIT_DISTRIBUTION')).toBe('Waiting for eligible distribution');
        expect(describeOuaPhase('WAIT_EQUALITY_CROSS')).toBe('Waiting for rising equality');
        expect(describeOuaPhase('EQUALITY_READY')).toBe('Equal — entry ready');
        expect(describeOuaPhase('LEADING_WAIT_RETEST')).toBe('Leading — waiting for retest');
        expect(describeOuaPhase('RETEST_DECLINE_1')).toBe('Retest decline 1');
        expect(describeOuaPhase('RETEST_DECLINE_2')).toBe('Retest decline 2');
    });

    it('exposes a serializable status for the Automation card', () => {
        const machine = new OuaSignalStateMachine('under');
        observe(machine, { qualified: true, primaryCount: 250, oppositeCount: 300, tickId: 7 });
        const status = machine.status();
        expect(status.side).toBe('under');
        expect(status.phase).toBe('WAIT_EQUALITY_CROSS');
        expect(status.primaryPercent).toBeCloseTo(25, 10);
        expect(status.oppositePercent).toBeCloseTo(30, 10);
        expect(status.lastActionTickId).toBeNull();
    });
});

describe('Over & Under Automation — per-lane identity and monitor rows (repair round)', () => {
    it('keys an execution lane by side and symbol', () => {
        expect(ouaLaneKey('over', 'R_100')).toBe('over:R_100');
        expect(ouaLaneKey('under', '1HZ100V')).toBe('under:1HZ100V');
        // Different sides/markets never collide — the lane identity is
        // the immutable (side, symbol) pair money management routes to.
        expect(ouaLaneKey('over', 'R_100')).not.toBe(ouaLaneKey('under', 'R_100'));
        expect(ouaLaneKey('over', 'R_100')).not.toBe(ouaLaneKey('over', 'R_50'));
    });

    it('exposes the ranking side’s bonus percentage on every scanner result', () => {
        // OVER_ELIGIBLE: digits 0–4 all below 9.8% — the Over side also
        // passes its bonus digit 4 (9.5%).
        const result = buildOuaScannerResult('R_100', 'Volatility 100 Index', snapshotFromCounts(OVER_ELIGIBLE), 3, 6, 9.8, ['over', 'under']);
        expect(result.rankBasisBonus).toBe(true);
        expect(result.rankBasisBonusPercentage).toBeCloseTo(9.5, 10);
    });

    it('maps scanner results into the monitor row shape with the DERIVED digit sides', () => {
        // Over passes (0–3 below threshold), Under fails (6–9 above).
        const overOnlyCounts = [97, 96, 97, 97, 100, 100, 103, 104, 103, 103];
        const snapshot = snapshotFromCounts(overOnlyCounts);
        const result = buildOuaScannerResult('R_100', 'Volatility 100 Index', snapshot, 3, 6, 9.8, ['over', 'under']);
        const [row] = buildOuaMonitorRows([result], { over: null, under: null }, {
            R_100: { group: 'continuous_indices', groupName: 'Continuous Indices' },
        });
        expect(row.symbol).toBe('R_100');
        expect(row.displayName).toBe('Volatility 100 Index');
        expect(row.group).toBe('continuous_indices');
        expect(row.groupName).toBe('Continuous Indices');
        expect(row.qualifies).toBe(true);
        expect(row.side).toBe('over'); // the derived losing-digit side, not the monitor’s fixed 0-3/6-9 sets
        expect(row.rank).toBe(1);
        expect(row.sampleSize).toBe(SAMPLE);
        expect(row.requiredSampleSize).toBe(SAMPLE);
        expect(row.automationAssignment).toBeUndefined(); // assigned to neither side
    });

    it('marks each side’s assignment — over, under, both and none', () => {
        const overRow = buildOuaScannerResult('SYM_O', 'Over Market', snapshotFromCounts(OVER_ELIGIBLE), 3, 6, 9.8, ['over', 'under']);
        const underRow = buildOuaScannerResult('SYM_U', 'Under Market', snapshotFromCounts(UNDER_ELIGIBLE), 3, 6, 9.8, ['over', 'under']);
        const sharedRow = buildOuaScannerResult('SYM_S', 'Shared Market', snapshotFromCounts(UNDER_ELIGIBLE), 3, 6, 9.8, ['over', 'under']);
        const rows = buildOuaMonitorRows(
            [overRow, underRow, sharedRow],
            { over: 'SYM_O', under: 'SYM_U' },
            {},
        );
        expect(rows[0].automationAssignment).toBe('over');
        expect(rows[1].automationAssignment).toBe('under');
        // A market assigned to BOTH sides carries the shared assignment.
        const shared = buildOuaMonitorRows([sharedRow], { over: 'SYM_S', under: 'SYM_S' }, {});
        expect(shared[0].automationAssignment).toBe('both');
    });

    it('keeps the scanner’s deterministic order as the monitor rank', () => {
        const strongCounts = [90, 91, 92, 93, 111, 110, 103, 104, 103, 103];
        const weakCounts = [97, 96, 97, 97, 100, 100, 103, 104, 103, 103];
        const strong = buildOuaScannerResult('RDBEAR', 'Strong', snapshotFromCounts(strongCounts), 3, 6, 9.8, ['over', 'under']);
        const weak = buildOuaScannerResult('RDBULL', 'Weak', snapshotFromCounts(weakCounts), 3, 6, 9.8, ['over', 'under']);
        const rows = buildOuaMonitorRows(sortOuaScannerResults([weak, strong]), { over: null, under: null }, {});
        expect(rows.map(row => row.symbol)).toEqual(['RDBEAR', 'RDBULL']);
        expect(rows.map(row => row.rank)).toEqual([1, 2]);
        // The numeric ranking basis travels with the row (rankBasisAdditional
        // is the ranking side’s bonus-digit percentage — a number).
        expect(typeof rows[0].rankBasisAdditional).toBe('number');
    });

    it('describes Both mode as independent per-side market lanes with a shared-market tiebreak', () => {
        const both = describeOuaStrategy({
            bothEnabled: true,
            overPrediction: 3,
            underPrediction: 6,
            overDataBarrier: 6,
            underDataBarrier: 3,
            threshold: 9.8,
            tolerancePercent: 0,
            singleSide: 'over',
        });
        expect(both).toContain('own market assignment');
        expect(both).toContain('stake progression');
        expect(both).toContain('own qualifying markets');
        expect(both).toContain('shared market');

        const single = describeOuaStrategy({
            bothEnabled: false,
            overPrediction: 3,
            underPrediction: 6,
            overDataBarrier: 6,
            underDataBarrier: 3,
            threshold: 9.8,
            tolerancePercent: 0,
            singleSide: 'under',
        });
        expect(single).toContain('Single-side mode');
        expect(single).toContain('Under side');
    });
});

// ═══════════════════════════════════════════════════════════════════════
// ADDENDUM — INDEPENDENT INTRA-HISTOGRAM COMPARISON
//
// The signal comparison ALWAYS happens between the internal Over and
// Under series of the SAME relevant Major Histogram section (same
// market, same tick window, same valid observations). It NEVER compares
// the Over Major against the Under Major, Major against Confirmation,
// different markets, or different tick samples — and equality is exact
// integer-count equality over the shared denominator.
// ═══════════════════════════════════════════════════════════════════════
import {
    computeOuaSideComparison,
    computeOuaWindowedCounts,
    isOuaLaneExecutionValid,
    isOuaLaneSwitchDeferred,
    resolveOuaManualClickSides,
    resolveOuaSideMarketTarget,
    normalizeOuaHistogramOption,
    normalizeOuaPanelSettings,
    OUA_HISTOGRAM_DEFAULT_TICKS,
    OUA_PANEL_BUFFER_TICKS,
    resolveOuaPanelWindow,
} from '../over-under-automation-engine';

describe('Addendum — computeOuaSideComparison (intra-histogram, same section)', () => {
    // Market X: overCount (digits > 6) = 350 · underCount (digits < 3) = 290.
    const MARKET_X = [100, 95, 95, 100, 100, 30, 130, 120, 130, 100];
    // Market Y: DIFFERENT distribution — overCount = 160 · underCount = 450.
    const MARKET_Y = [150, 150, 150, 100, 100, 90, 100, 60, 60, 40];

    it('Over signal compares the Over series against ITS OWN paired Under series from the SAME market snapshot', () => {
        const comparison = computeOuaSideComparison('over', snapshotFromCounts(MARKET_X), 6, 3);
        expect(comparison).not.toBeNull();
        // Over 6 data = digits 7,8,9 = 120+130+100 = 350 of 1000.
        expect(comparison!.primaryCount).toBe(350);
        // The paired Under 3 data = digits 0,1,2 = 100+95+95 = 290 — the
        // SAME snapshot's internal Under series, never another market's.
        expect(comparison!.oppositeCount).toBe(290);
        expect(comparison!.sampleSize).toBe(SAMPLE);
        expect(comparison!.primaryDirection).toBe('over');
        expect(comparison!.oppositeDirection).toBe('under');
        expect(comparison!.primaryBarrier).toBe(6);
        expect(comparison!.oppositeBarrier).toBe(3);
    });

    it('Under signal compares the Under series against ITS OWN paired Over series from the SAME market snapshot', () => {
        const comparison = computeOuaSideComparison('under', snapshotFromCounts(MARKET_Y), 6, 3);
        expect(comparison).not.toBeNull();
        // Under 3 data = digits 0,1,2 = 450 of 1000 (Market Y's own series).
        expect(comparison!.primaryCount).toBe(450);
        // The paired Over 6 data = Market Y's digits 7,8,9 = 160 — SAME
        // snapshot, never the Over lane's market series.
        expect(comparison!.oppositeCount).toBe(160);
        expect(comparison!.primaryDirection).toBe('under');
        expect(comparison!.oppositeDirection).toBe('over');
    });

    it('Both mode: different markets NEVER share comparison data — each side resolves against its own snapshot only', () => {
        const overOnX = computeOuaSideComparison('over', snapshotFromCounts(MARKET_X), 6, 3)!;
        const underOnY = computeOuaSideComparison('under', snapshotFromCounts(MARKET_Y), 6, 3)!;
        // The Over lane's opposite is Market X's Under series (290),
        // NOT Market Y's Under series (450).
        expect(overOnX.oppositeCount).toBe(290);
        expect(overOnX.oppositeCount).not.toBe(450);
        // The Under lane's opposite is Market Y's Over series (160),
        // NOT Market X's Over series (350).
        expect(underOnY.oppositeCount).toBe(160);
        expect(underOnY.oppositeCount).not.toBe(350);
        // Both sides share the same denominator within their own section.
        expect(overOnX.sampleSize).toBe(SAMPLE);
        expect(underOnY.sampleSize).toBe(SAMPLE);
    });

    it('equality is exact integer-count equality over the shared denominator (no rounded-label equality)', () => {
        // Same-market counts: primary 350 vs opposite 290 → NOT equal.
        const unequal = computeOuaSideComparison('over', snapshotFromCounts(MARKET_X), 6, 3)!;
        expect(unequal.primaryCount).not.toBe(unequal.oppositeCount);
        expect(unequal.primaryPercent).toBeCloseTo(35, 10);
        expect(unequal.oppositePercent).toBeCloseTo(29, 10);
        // A crafted equal-count snapshot: digits > 6 == digits < 3 == 300.
        const equalCounts = [100, 100, 100, 100, 50, 50, 200, 100, 100, 100];
        const equal = computeOuaSideComparison('over', snapshotFromCounts(equalCounts), 6, 3)!;
        expect(equal.primaryCount).toBe(300);
        expect(equal.oppositeCount).toBe(300);
        expect(equal.primaryPercent).toBe(equal.oppositePercent);
    });

    it('rejects comparisons on an empty/incomplete sample instead of fabricating one', () => {
        const empty = snapshotFromCounts(new Array(10).fill(0), { ready: false });
        expect(computeOuaSideComparison('over', empty, 6, 3)).toBeNull();
        expect(computeOuaSideComparison('under', empty, 6, 3)).toBeNull();
    });

    it('clamps the approved barrier pairing into the valid Over 0–8 / Under 1–9 ranges', () => {
        const comparison = computeOuaSideComparison('over', snapshotFromCounts(MARKET_X), 99, -4);
        expect(comparison!.primaryBarrier).toBe(8);
        expect(comparison!.oppositeBarrier).toBe(1);
    });
});

describe('Addendum — histogram panel windows and visual selectors', () => {
    it('resolves the panel window: hidden 30-tick DEFAULT (never displayed) or validated CUSTOM', () => {
        expect(OUA_HISTOGRAM_DEFAULT_TICKS).toBe(30);
        expect(resolveOuaPanelWindow('default', undefined)).toBe(30);
        expect(resolveOuaPanelWindow('default', 9999)).toBe(30);
        expect(resolveOuaPanelWindow('custom', undefined)).toBe(30);
        expect(resolveOuaPanelWindow('custom', 0)).toBe(30);
        expect(resolveOuaPanelWindow('custom', 12.6)).toBe(13);
        expect(resolveOuaPanelWindow('custom', 200)).toBe(200);
    });

    it('exposes a 5000-deep per-market panel buffer (≥ any supported panel window, ≥ the qualification window)', () => {
        expect(OUA_PANEL_BUFFER_TICKS).toBe(5000);
        expect(OUA_PANEL_BUFFER_TICKS).toBeGreaterThanOrEqual(OUA_HISTOGRAM_DEFAULT_TICKS);
    });

    it('computes windowed counts from the LAST N valid digits of ONE market buffer (honest partial sample)', () => {
        const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2, 3, 4];
        expect(computeOuaWindowedCounts(digits, 10)).toEqual({
            counts: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
            sampleSize: 10,
        });
        // Partial: fewer digits than the window → the real available count.
        expect(computeOuaWindowedCounts([7, 7, 8], 1000)).toEqual({
            counts: [0, 0, 0, 0, 0, 0, 0, 2, 1, 0],
            sampleSize: 3,
        });
        expect(computeOuaWindowedCounts([], 30)).toBeNull();
        expect(computeOuaWindowedCounts(digits, 0)).toBeNull();
        expect(computeOuaWindowedCounts(digits, -1)).toBeNull();
    });

    it('validates visual catalog options without silently normalizing them', () => {
        expect(normalizeOuaHistogramOption({ direction: 'over', barrier: 0 })).toEqual({
            direction: 'over',
            barrier: 0,
        });
        expect(normalizeOuaHistogramOption({ direction: 'under', barrier: 9 })).toEqual({
            direction: 'under',
            barrier: 9,
        });
        // Degenerate/malformed/out-of-range → null (the untouched default),
        // never a normalized different barrier.
        expect(normalizeOuaHistogramOption({ direction: 'over', barrier: 9 })).toBeNull();
        expect(normalizeOuaHistogramOption({ direction: 'under', barrier: 0 })).toBeNull();
        expect(normalizeOuaHistogramOption({ direction: 'sideways', barrier: 4 })).toBeNull();
        expect(normalizeOuaHistogramOption({ direction: 'over', barrier: 3.5 })).toBeNull();
        expect(normalizeOuaHistogramOption(null)).toBeNull();
        expect(normalizeOuaHistogramOption('over:3')).toBeNull();
    });

    it('normalizes persisted panel settings — untouched fields stay null (follow the defaults)', () => {
        expect(normalizeOuaPanelSettings(undefined)).toEqual({
            singleMajor: { displayPrediction: null, displayedData: null },
            confirmation: { displayPrediction: null, displayedData: null },
            overMajor: { displayPrediction: null, displayedData: null },
            underMajor: { displayPrediction: null, displayedData: null },
        });
        const stored = {
            singleMajor: {
                displayPrediction: { direction: 'under', barrier: 2 },
                displayedData: { direction: 'over', barrier: 5 },
            },
            confirmation: { displayPrediction: 'bogus', displayedData: { direction: 'over', barrier: 42 } },
        };
        const normalized = normalizeOuaPanelSettings(stored);
        expect(normalized.singleMajor.displayPrediction).toEqual({ direction: 'under', barrier: 2 });
        expect(normalized.singleMajor.displayedData).toEqual({ direction: 'over', barrier: 5 });
        // Invalid entries resolve to null — never to a different barrier.
        expect(normalized.confirmation.displayPrediction).toBeNull();
        expect(normalized.confirmation.displayedData).toBeNull();
    });
});

// ═══════════ Lane execution + handoff validation (subscription repair) ═══════════

describe('Lane execution + handoff validation', () => {
    const qualifiedCounts = OVER_ELIGIBLE; // every Over losing digit (0-3) strictly below 9.8%
    const unqualifiedCounts = [150, 150, 150, 150, 100, 100, 100, 100, 50, 50]; // digit 0 = 15% — fails

    describe('isOuaLaneSwitchDeferred — per-side switch deferral', () => {
        it('defers ONLY the side whose own purchase is executing', () => {
            // Over is purchasing (lastPurchasedSide = 'over') while the
            // engine is busy: Over defers, Under keeps hunting freely.
            expect(isOuaLaneSwitchDeferred('over', true, 'over')).toBe(true);
            expect(isOuaLaneSwitchDeferred('under', true, 'over')).toBe(false);
            // Mirrored: Under purchasing → Under defers, Over stays free.
            expect(isOuaLaneSwitchDeferred('under', true, 'under')).toBe(true);
            expect(isOuaLaneSwitchDeferred('over', true, 'under')).toBe(false);
        });

        it('defers nothing when the engine is free — regardless of history', () => {
            expect(isOuaLaneSwitchDeferred('over', false, 'over')).toBe(false);
            expect(isOuaLaneSwitchDeferred('under', false, 'over')).toBe(false);
            expect(isOuaLaneSwitchDeferred('over', false, null)).toBe(false);
        });

        it('defers nothing before the first purchase of the session', () => {
            expect(isOuaLaneSwitchDeferred('over', true, null)).toBe(false);
            expect(isOuaLaneSwitchDeferred('under', true, null)).toBe(false);
        });
    });

    describe('isOuaLaneExecutionValid — fire-time lane revalidation', () => {
        const NOW = 1_000_000;
        const base = {
            threshold: 9.8,
            now: NOW,
            maxTickAgeMs: 30_000,
        };

        it('accepts a lane that is ready, freshly ticking and still qualified', () => {
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'over',
                    purchaseBarrier: 3,
                    snapshot: snapshotFromCounts(qualifiedCounts),
                    lastTickAt: NOW - 1_000,
                })
            ).toBe(true);
        });

        it('rejects an unqualified lane even with a fresh feed (drifted distribution)', () => {
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'over',
                    purchaseBarrier: 3,
                    snapshot: snapshotFromCounts(unqualifiedCounts),
                    lastTickAt: NOW - 1_000,
                })
            ).toBe(false);
        });

        it('rejects a stale or disconnected feed — staleness never fabricates a purchase', () => {
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'over',
                    purchaseBarrier: 3,
                    snapshot: snapshotFromCounts(qualifiedCounts),
                    lastTickAt: NOW - 30_001,
                })
            ).toBe(false);
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'over',
                    purchaseBarrier: 3,
                    snapshot: snapshotFromCounts(qualifiedCounts),
                    lastTickAt: null,
                })
            ).toBe(false);
        });

        it('rejects an incomplete sample (not ready) even when a tick just arrived', () => {
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'under',
                    purchaseBarrier: 6,
                    snapshot: snapshotFromCounts(qualifiedCounts, { ready: false }),
                    lastTickAt: NOW,
                })
            ).toBe(false);
        });

        it('validates the Under side against its own gate (digits 6-9 below threshold)', () => {
            const UNDER_ELIGIBLE = [134, 96, 97, 95, 96, 97, 96, 97, 95, 97];
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'under',
                    purchaseBarrier: 6,
                    snapshot: snapshotFromCounts(UNDER_ELIGIBLE),
                    lastTickAt: NOW - 500,
                })
            ).toBe(true);
            // Digit 6 at 15% fails the Under gate — an Over-eligible
            // market is NOT automatically Under-eligible.
            expect(
                isOuaLaneExecutionValid({
                    ...base,
                    side: 'under',
                    purchaseBarrier: 6,
                    snapshot: snapshotFromCounts(unqualifiedCounts),
                    lastTickAt: NOW - 500,
                })
            ).toBe(false);
        });
    });
});

// ═══════════ Per-side market binding (subscription follows qualification) ═══════════

describe('resolveOuaSideMarketTarget — qualification-driven binding', () => {
    const base = {
        side: 'over' as const,
        assigned: null,
        assignedQualified: false,
        central: null,
        centralScanned: false,
        centralQualified: false,
        topSideQualified: null,
        topAnyQualified: null,
        firstScanned: null,
        switchDeferred: false,
    };

    it('STICKY — an assigned market that still qualifies is never switched away', () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                assigned: 'R_100',
                assignedQualified: true,
                topSideQualified: 'R_10', // a different market may rank higher — irrelevant.
            })
        ).toBeNull();
    });

    it('an unqualified assigned market is never locked over a qualifying one — idle OR running', () => {
        // The resolver has no running input by design: subscription follows
        // qualification in EVERY session state; only execution waits for Start.
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                assigned: 'R_100',
                assignedQualified: false,
                topSideQualified: 'R_25',
            })
        ).toBe('R_25');
    });

    it('drifted with NO qualifying candidate → keep watching the current market', () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                assigned: 'R_100',
                assignedQualified: false,
                topSideQualified: null,
            })
        ).toBeNull();
    });

    it("drifted while THIS lane's own purchase is executing → deferred until settlement", () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                assigned: 'R_100',
                assignedQualified: false,
                topSideQualified: 'R_25',
                switchDeferred: true,
            })
        ).toBeNull();
    });

    it('drifted and the only candidate IS the assigned market → no churn', () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                assigned: 'R_25',
                assignedQualified: false,
                topSideQualified: 'R_25',
            })
        ).toBeNull();
    });

    it("unassigned + the user's central market QUALIFIES for the side → bind the central market", () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                central: 'R_100',
                centralScanned: true,
                centralQualified: true,
                topSideQualified: 'R_25', // central wins while it still qualifies.
            })
        ).toBe('R_100');
    });

    it('unassigned + unqualified default market + a qualified one found → bind the QUALIFIED market (the reported lock)', () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                central: 'R_100',
                centralScanned: true,
                centralQualified: false,
                topSideQualified: 'R_25',
            })
        ).toBe('R_25');
    });

    it('unassigned + nothing qualifies yet + central scanned → central as an honest watch-only placeholder', () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                central: 'R_100',
                centralScanned: true,
                centralQualified: false,
                topSideQualified: null,
            })
        ).toBe('R_100');
    });

    it('unassigned + central not scanned + an any-side qualified market exists → bind it, else the first scanned market', () => {
        expect(resolveOuaSideMarketTarget({ ...base, topAnyQualified: 'R_10' })).toBe('R_10');
        expect(resolveOuaSideMarketTarget({ ...base, firstScanned: 'R_50' })).toBe('R_50');
        expect(resolveOuaSideMarketTarget({ ...base })).toBeNull();
    });

    it('Under side resolves against ITS own qualification inputs (per-side independence)', () => {
        expect(
            resolveOuaSideMarketTarget({
                ...base,
                side: 'under',
                assigned: 'R_100',
                assignedQualified: false,
                topSideQualified: 'R_10',
            })
        ).toBe('R_10');
    });
});

// ═══════════ Manual live-ranking click routing ═══════════

describe('resolveOuaManualClickSides — qualification-routed clicks', () => {
    it('Both mode: an Over-qualified click feeds ONLY the Over side', () => {
        expect(resolveOuaManualClickSides({ bothEnabled: true, singleSide: 'over', overQualified: true, underQualified: false })).toEqual(['over']);
    });

    it('Both mode: an Under-qualified click feeds ONLY the Under side', () => {
        expect(resolveOuaManualClickSides({ bothEnabled: true, singleSide: 'over', overQualified: false, underQualified: true })).toEqual(['under']);
    });

    it('Both mode: a market qualifying for both feeds both sides', () => {
        expect(resolveOuaManualClickSides({ bothEnabled: true, singleSide: 'under', overQualified: true, underQualified: true })).toEqual(['over', 'under']);
    });

    it('Both mode: a click on a market qualifying for NEITHER side is inspection-only (no side rebind)', () => {
        expect(resolveOuaManualClickSides({ bothEnabled: true, singleSide: 'over', overQualified: false, underQualified: false })).toEqual([]);
    });

    it('Single-side mode: the monitored side binds only when the clicked market qualifies for it', () => {
        expect(resolveOuaManualClickSides({ bothEnabled: false, singleSide: 'over', overQualified: true, underQualified: false })).toEqual(['over']);
        expect(resolveOuaManualClickSides({ bothEnabled: false, singleSide: 'over', overQualified: false, underQualified: true })).toEqual([]);
        expect(resolveOuaManualClickSides({ bothEnabled: false, singleSide: 'under', overQualified: false, underQualified: true })).toEqual(['under']);
        expect(resolveOuaManualClickSides({ bothEnabled: false, singleSide: 'under', overQualified: true, underQualified: false })).toEqual([]);
    });
});
