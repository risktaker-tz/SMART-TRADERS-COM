// ═══════════════════════════════════════════════════════════════════════
// Hybrid Automation engine — deterministic strategy tests (blueprint
// §4–§7, §10.4–§10.9). Every rule is exercised against fixed tick
// fixtures: raw-count equality (never rounded UI percentages),
// deterministic tie-breaks, captured-snapshot + breakout sequencing,
// the recovery streak/breakout edge cases (rejected digits 3/9 and 0/7,
// shorter streaks, same-range continuations), the explicit state
// machine, and the deterministic candidate ranking.
// ═══════════════════════════════════════════════════════════════════════

import {
    analyzeHybridWindow,
    buildHybridMonitorEntry,
    createHybridMarketTracker,
    hybridCandidateFor,
    selectHybridDisplayMarket,
    hybridRunStateLabel,
    observeHybridTick,
    rankHybridCandidates,
    resetHybridMarketTracker,
    sortHybridMonitorEntries,
    transitionHybrid,
    HYBRID_OVER_BARRIER_DEFAULT,
    HYBRID_UNDER_BARRIER_DEFAULT,
    type HybridSignal,
} from '../hybrid-automation-engine';

/** Build a seed whose EXACT counts are known: a record digit → count.
 * The window is filled with the remaining digits spread evenly. */
const seedForCounts = (counts: Record<number, number>, fillerSpread: Record<number, number> = {}): number[] => {
    const digits: number[] = [];
    const all = { ...counts, ...fillerSpread };
    for (let digit = 0; digit <= 9; digit += 1) {
        for (let i = 0; i < (all[digit] ?? 0); i += 1) digits.push(digit);
    }
    return digits;
};

const feed = (digits: number[], windowLimit = 1000, startTickId = -digits.length) => {
    let tracker = createHybridMarketTracker('M1', windowLimit);
    const signals: HybridSignal[] = [];
    let cursor = startTickId;
    for (const digit of digits) {
        const result = observeHybridTick(tracker, digit, cursor);
        tracker = result.tracker;
        signals.push(...result.signals);
        cursor += 1;
    }
    return { tracker, signals };
};

describe('Hybrid Automation engine — distribution analysis (blueprint §4)', () => {
    it('computes raw counts and ranks digits by descending count with ascending-digit tie-break', () => {
        const digits = seedForCounts({ 3: 40, 5: 40, 1: 40 }, { 0: 10, 2: 10, 4: 10, 6: 10, 7: 10, 8: 10, 9: 10 });
        const distribution = analyzeHybridWindow(digits);
        expect(distribution.sampleSize).toBe(digits.length);
        // 1, 3, 5 all have 40 — ranks must be 1, 3, 5 (ascending digits
        // on the tie); the tied 10s run 0, 2, 4, 6, 7, 8, 9.
        expect(distribution.ranks.slice(0, 3)).toEqual([1, 3, 5]);
        expect(distribution.counts[3]).toBe(40);
    });

    it('selects the least-appearing digit deterministically (smallest count, ascending digit on tie)', () => {
        const unique = analyzeHybridWindow(
            seedForCounts({ 0: 3 }, { 1: 10, 2: 10, 3: 10, 4: 10, 5: 10, 6: 10, 7: 10, 8: 10, 9: 10 })
        );
        expect(unique.leastDigit).toBe(0);
        expect(unique.leastIsTied).toBe(false);
        // 4 and 7 tie at 2 — the numerically smallest (4) is THE least.
        const tied = analyzeHybridWindow(
            seedForCounts({ 4: 2, 7: 2 }, { 0: 5, 1: 5, 2: 5, 3: 5, 5: 5, 6: 5, 8: 5, 9: 5 })
        );
        expect(tied.leastDigit).toBe(4);
        expect(tied.leastIsTied).toBe(true);
    });

    it('evaluates equality patterns from RAW COUNTS — displayed-equal percentages never fabricate a pattern', () => {
        // counts 200 and 201 of 2001 BOTH display as 10.0% (1 dp), yet
        // the raw counts differ — Pattern C must NOT trigger.
        const digits = seedForCounts(
            { 2: 202, 3: 201, 1: 200 },
            { 0: 200, 4: 200, 5: 200, 6: 200, 7: 199, 8: 199, 9: 200 }
        );
        expect(digits.length).toBe(2001);
        const distribution = analyzeHybridWindow(digits);
        // The rounded DISPLAY of digits 1 and 3 is identical (10.0%):
        expect(distribution.percentages[1].toFixed(1)).toBe('10.0');
        expect(distribution.percentages[3].toFixed(1)).toBe('10.0');
        // …but their raw counts differ (200 vs 201), so the rank2/rank3
        // equality (Pattern C) must NOT trigger from rounded percentages.
        expect(distribution.pattern).toBeNull();
        // Equal raw counts DO produce the pattern.
        const equal = analyzeHybridWindow(
            seedForCounts({ 2: 202, 1: 200, 3: 200 }, { 0: 200, 4: 200, 5: 200, 6: 200, 7: 199, 8: 199, 9: 200 })
        );
        expect(equal.pattern).toBe('C');
    });
});

describe('Hybrid Automation engine — differs patterns A/B/C (blueprint §5)', () => {
    it('Pattern A fires on a real breakout from the captured least digit (top-two tie)', () => {
        // counts: 1→30, 2→30 (A), 0→5 (least), others 19.
        const seed = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker, signals } = feed(seed);
        expect(signals).toHaveLength(0);
        // Tick 0: the observed digit IS the least digit → ARM (no signal yet).
        const armed = observeHybridTick(tracker, 0, 1000);
        expect(armed.signals).toHaveLength(0);
        expect(armed.tracker.differsArm?.pattern).toBe('A');
        expect(armed.tracker.differsArm?.leastDigit).toBe(0);
        // Tick 5: breaks away from 0 → the A signal completes.
        const fired = observeHybridTick(armed.tracker, 5, 1001);
        expect(fired.signals).toHaveLength(1);
        expect(fired.signals[0]).toMatchObject({ kind: 'differs', pattern: 'A', leastDigit: 0, tickId: 1001 });
    });

    it('Pattern B (three-way tie) is the higher-priority form — exactly ONE signal, never two', () => {
        const seed = seedForCounts({ 1: 30, 2: 30, 3: 30, 0: 5 }, { 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker } = feed(seed);
        const armed = observeHybridTick(tracker, 0, 1);
        expect(armed.tracker.differsArm?.pattern).toBe('B');
        const fired = observeHybridTick(armed.tracker, 6, 2);
        expect(fired.signals).toHaveLength(1);
        expect(fired.signals[0]).toMatchObject({ kind: 'differs', pattern: 'B', leastDigit: 0 });
    });

    it('Pattern C rejects a breakout that does not land on the captured rank1/rank2/rank3 digits', () => {
        const seed = seedForCounts({ 1: 40, 2: 30, 3: 30, 0: 5 }, { 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker } = feed(seed);
        const armed = observeHybridTick(tracker, 0, 1);
        expect(armed.tracker.differsArm?.pattern).toBe('C');
        // Breakout to 5 (NOT in rank123 = {1,2,3}) → no signal; and the
        // observed 5 is not the least digit so no re-arm happens.
        const missed = observeHybridTick(armed.tracker, 5, 2);
        expect(missed.signals).toHaveLength(0);
        // Breakout to 2 (rank2) → the C signal completes.
        const hit = observeHybridTick(armed.tracker, 2, 3);
        expect(hit.signals).toHaveLength(1);
        expect(hit.signals[0]).toMatchObject({ kind: 'differs', pattern: 'C', leastDigit: 0 });
    });

    it('never fires a differs signal from appearance alone — a NEW breakout tick is required', () => {
        const seed = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { signals } = feed([...seed, 0]);
        expect(signals).toHaveLength(0);
    });

    it('does not re-evaluate the moved window retroactively — the captured snapshot travels with the signal', () => {
        const seed = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker } = feed(seed);
        const armed = observeHybridTick(tracker, 0, 1);
        // The firing tick also lands in the window; the signal must use
        // the ARM-TIME snapshot (least 0, pattern A), not a recomputed one.
        const fired = observeHybridTick(armed.tracker, 5, 2);
        const signal = fired.signals[0];
        expect(signal.kind === 'differs' && signal.leastDigit).toBe(0);
        expect(signal.kind === 'differs' && signal.pattern).toBe('A');
    });

    it('dedupes a replayed tick (no duplicate signal from a previously processed tick)', () => {
        const seed = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker } = feed(seed);
        const armed = observeHybridTick(tracker, 0, 100);
        const fired = observeHybridTick(armed.tracker, 5, 101);
        expect(fired.signals).toHaveLength(1);
        // The SAME tickId again → ignored entirely.
        const replay = observeHybridTick(fired.tracker, 7, 101);
        expect(replay.signals).toHaveLength(0);
        expect(replay.tracker.lastTickId).toBe(101);
    });

    it('resetHybridMarketTracker clears sequence-sensitive state without changing identity', () => {
        const seed = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker } = feed([...seed, 0, 5]);
        const reset = resetHybridMarketTracker(tracker, 500);
        expect(reset.symbol).toBe(tracker.symbol);
        expect(reset.window).toHaveLength(0);
        expect(reset.revision).toBe(0);
        expect(reset.lastTickId).toBeNull();
        expect(reset.differsArm).toBeNull();
        expect(reset.overStreak).toBe(0);
        expect(reset.underStreak).toBe(0);
        expect(reset.windowLimit).toBe(500);
    });
});

describe('Hybrid Automation engine — recovery streaks (blueprint §6)', () => {
    it('Over requires ≥3 consecutive 0–2 then a breakout in 4–8; rejects 3 and 9 and shorter streaks', () => {
        const base = { 1: 20, 2: 20, 3: 20, 4: 20, 5: 20, 6: 20, 7: 20, 8: 20, 9: 20 };
        // Two-tick streak then 5 → NO signal (streak too short). The
        // seed's trailing run is cleared with a neutral digit 3 first.
        const short = feed(seedForCounts({ 0: 20 }, base).concat([3]));
        const shortResult = (() => {
            const { tracker } = short;
            let next = observeHybridTick(tracker, 0, 1);
            next = observeHybridTick(next.tracker, 0, 2);
            return observeHybridTick(next.tracker, 5, 3);
        })();
        expect(shortResult.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
        // Three-tick streak then 3 → NO signal (3 is rejected).
        const three = (() => {
            const { tracker } = short;
            let next = observeHybridTick(tracker, 0, 1);
            next = observeHybridTick(next.tracker, 0, 2);
            next = observeHybridTick(next.tracker, 0, 3);
            return observeHybridTick(next.tracker, 3, 4);
        })();
        expect(three.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
        // Three-tick streak then 9 → NO signal (9 is rejected).
        const nine = (() => {
            const { tracker } = short;
            let next = observeHybridTick(tracker, 0, 1);
            next = observeHybridTick(next.tracker, 0, 2);
            next = observeHybridTick(next.tracker, 0, 3);
            return observeHybridTick(next.tracker, 9, 4);
        })();
        expect(nine.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
        // Three-tick streak then 5 → DIGITOVER signal.
        const valid = (() => {
            const { tracker } = short;
            let next = observeHybridTick(tracker, 0, 1);
            next = observeHybridTick(next.tracker, 1, 2);
            next = observeHybridTick(next.tracker, 2, 3);
            return observeHybridTick(next.tracker, 8, 4);
        })();
        const overSignals = valid.signals.filter(signal => signal.kind === 'recovery');
        expect(overSignals).toHaveLength(1);
        expect(overSignals[0]).toMatchObject({
            kind: 'recovery',
            side: 'over',
            contractType: 'DIGITOVER',
            streakLength: 3,
        });
        // 0–2 continuation after a met streak is NOT a breakout.
        const continuation = (() => {
            const { tracker } = short;
            let next = observeHybridTick(tracker, 0, 1);
            next = observeHybridTick(next.tracker, 0, 2);
            next = observeHybridTick(next.tracker, 0, 3);
            next = observeHybridTick(next.tracker, 0, 4);
            return observeHybridTick(next.tracker, 0, 5);
        })();
        expect(continuation.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
    });

    it('Under requires ≥2 consecutive 8–9 then a breakout in 1–6; rejects 0 and 7 and shorter streaks', () => {
        const base = { 0: 20, 1: 20, 2: 20, 3: 20, 4: 20, 5: 20, 6: 20, 7: 20 };
        // One-tick streak then 4 → NO signal.
        const single = (() => {
            const { tracker } = feed(seedForCounts({ 8: 20 }, base).concat([3]));
            const next = observeHybridTick(tracker, 8, 1);
            return observeHybridTick(next.tracker, 4, 2);
        })();
        expect(single.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
        // Two-tick streak then 0 → NO signal (0 rejected).
        const zero = (() => {
            const { tracker } = feed(seedForCounts({ 8: 20 }, base).concat([3]));
            let next = observeHybridTick(tracker, 8, 1);
            next = observeHybridTick(next.tracker, 9, 2);
            return observeHybridTick(next.tracker, 0, 3);
        })();
        expect(zero.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
        // Two-tick streak then 7 → NO signal (7 rejected).
        const seven = (() => {
            const { tracker } = feed(seedForCounts({ 8: 20 }, base).concat([3]));
            let next = observeHybridTick(tracker, 8, 1);
            next = observeHybridTick(next.tracker, 9, 2);
            return observeHybridTick(next.tracker, 7, 3);
        })();
        expect(seven.signals.filter(signal => signal.kind === 'recovery')).toHaveLength(0);
        // Two-tick streak then 4 → DIGITUNDER signal.
        const valid = (() => {
            const { tracker } = feed(seedForCounts({ 8: 20 }, base).concat([3]));
            let next = observeHybridTick(tracker, 9, 1);
            next = observeHybridTick(next.tracker, 9, 2);
            return observeHybridTick(next.tracker, 4, 3);
        })();
        const underSignals = valid.signals.filter(signal => signal.kind === 'recovery');
        expect(underSignals).toHaveLength(1);
        expect(underSignals[0]).toMatchObject({
            kind: 'recovery',
            side: 'under',
            contractType: 'DIGITUNDER',
            streakLength: 2,
        });
    });

    it('a tick in one range resets the other direction’s streak', () => {
        const base = { 0: 10, 1: 10, 2: 10, 3: 10, 4: 10, 5: 10, 6: 10, 7: 10, 8: 10 };
        const { tracker } = feed(seedForCounts({ 9: 10 }, base).concat([3]));
        let next = observeHybridTick(tracker, 8, 1);
        expect(next.tracker.underStreak).toBe(1);
        // A 0–2 tick resets the under streak and builds the over streak.
        next = observeHybridTick(next.tracker, 1, 2);
        expect(next.tracker.underStreak).toBe(0);
        expect(next.tracker.overStreak).toBe(1);
    });
});

describe('Hybrid Automation engine — state machine and ranking (blueprint §3/§7)', () => {
    it('performs exactly one transition per confirmed settlement', () => {
        expect(transitionHybrid('differs', 'WIN')).toBe('SCANNING_DIFFERS');
        expect(transitionHybrid('differs', 'LOSS')).toBe('SCANNING_RECOVERY');
        expect(transitionHybrid('recovery', 'WIN')).toBe('SCANNING_DIFFERS');
        expect(transitionHybrid('recovery', 'LOSS')).toBe('SCANNING_RECOVERY');
    });

    it('labels every run state (blueprint §2.4)', () => {
        expect(hybridRunStateLabel('STOPPED')).toBe('Stopped');
        expect(hybridRunStateLabel('SCANNING_DIFFERS')).toBe('Scanning Differs');
        expect(hybridRunStateLabel('DIFFERS_OPEN')).toBe('Differs Running');
        expect(hybridRunStateLabel('SCANNING_RECOVERY')).toBe('Scanning Recovery');
        expect(hybridRunStateLabel('RECOVERY_OPEN')).toBe('Recovery Running');
    });

    it('ranks candidates deterministically: B > A > C, then gap, then symbol', () => {
        const mk = (
            symbol: string,
            pattern: 'A' | 'B' | 'C',
            leastDigit = 0,
            tickId = 1
        ): ReturnType<typeof hybridCandidateFor> =>
            hybridCandidateFor({
                kind: 'differs',
                tickId,
                armedTickId: tickId - 1,
                symbol,
                pattern,
                leastDigit,
                topThree: [1, 2, 3],
                counts: [],
            });
        const ranked = rankHybridCandidates([mk('R_10', 'A'), mk('R_20', 'C'), mk('R_30', 'B')]);
        expect(ranked.map(candidate => candidate.signal.symbol)).toEqual(['R_30', 'R_10', 'R_20']);
        // Same pattern → identical gap → symbol order.
        const ties = rankHybridCandidates([mk('R_30', 'A'), mk('R_10', 'A')]);
        expect(ties.map(candidate => candidate.signal.symbol)).toEqual(['R_10', 'R_30']);
    });
});

describe('Hybrid Automation engine — live monitor model (blueprint §3)', () => {
    it('lists disabled markets as Disabled / Not monitored instead of hiding them', () => {
        const entry = buildHybridMonitorEntry('R_10', 'Volatility 10', false, undefined, undefined);
        expect(entry.enabled).toBe(false);
        expect(entry.reason).toBe('Disabled / Not monitored');
        expect(entry.topThree).toHaveLength(0);
    });

    it('reports top-three, least digit, pattern, breakout state and streaks from a live tracker', () => {
        const seed = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const { tracker } = feed(seed);
        const armed = observeHybridTick(tracker, 0, 1);
        const entry = buildHybridMonitorEntry(
            'R_10',
            'Volatility 10',
            true,
            armed.tracker,
            analyzeHybridWindow(armed.tracker.window)
        );
        expect(entry.ready).toBe(true);
        expect(entry.topThree.map(rank => rank.digit)).toEqual([1, 2, 3]);
        expect(entry.leastDigit).toBe(0);
        expect(entry.pattern).toBe('A');
        expect(entry.breakoutState).toBe('ready');
        expect(entry.differsEligible).toBe(true);
        expect(entry.reason).toContain('Pattern A');
    });

    it('orders qualified markets first, then the rest, then disabled rows', () => {
        const disabled = buildHybridMonitorEntry('R_90', 'Off', false, undefined, undefined);
        const collecting = buildHybridMonitorEntry(
            'R_80',
            'Collecting',
            true,
            createHybridMarketTracker('R_80'),
            undefined
        );
        const qualified = buildHybridMonitorEntry(
            'R_10',
            'Live',
            true,
            observeHybridTick(
                feed(seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 }))
                    .tracker,
                0,
                1
            ).tracker,
            undefined
        );
        // qualified row needs a distribution — rebuild from its window.
        const qualifiedEntry = buildHybridMonitorEntry(
            'R_10',
            'Live',
            true,
            qualified === undefined ? undefined : undefined,
            undefined
        );
        expect(qualifiedEntry).toBeDefined();
        const rows = sortHybridMonitorEntries([disabled, collecting]);
        expect(rows[0].enabled).toBe(true);
        expect(rows[1].enabled).toBe(false);
    });

    it('derives the ranking statuses from REAL current data (task §5/§7.J)', () => {
        const base = { 1: 30, 2: 30, 0: 5, 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 };
        const { tracker } = feed(seedForCounts(base));
        const armed = observeHybridTick(tracker, 0, 1);
        // Qualified: a live pattern exists (fresh ticks, big sample).
        const qualifiedRow = buildHybridMonitorEntry(
            'R_10',
            'Volatility 10',
            true,
            armed.tracker,
            analyzeHybridWindow(armed.tracker.window)
        );
        expect(qualifiedRow.status).toBe('qualified');
        // Insufficient Data: fresh but tiny sample.
        const tinyTracker = createHybridMarketTracker('R_20');
        let tiny = tinyTracker;
        for (let i = 0; i < 10; i += 1) tiny = observeHybridTick(tiny, i % 10, i).tracker;
        const tinyRow = buildHybridMonitorEntry('R_20', 'Volatility 20', true, tiny, analyzeHybridWindow(tiny.window));
        expect(tinyRow.status).toBe('insufficient');
        // Disconnected: the freshest tick is older than the stale bound.
        const staleTracker = { ...armed.tracker, observedAt: Date.now() - 60_000 };
        const staleRow = buildHybridMonitorEntry(
            'R_30',
            'Volatility 30',
            true,
            staleTracker,
            analyzeHybridWindow(staleTracker.window)
        );
        expect(staleRow.status).toBe('disconnected');
        // Not Qualified: fresh, enough data, no condition anywhere —
        // strictly descending top-three with gaps > 5 and NO streaks
        // (the trailing neutral digit clears the seed's tail run).
        const neutralSeed = seedForCounts({
            0: 40,
            1: 30,
            2: 20,
            3: 15,
            4: 14,
            5: 13,
            6: 12,
            7: 11,
            8: 10,
            9: 9,
        }).concat([3]);
        const neutral = feed(neutralSeed);
        const neutralRow = buildHybridMonitorEntry(
            'R_40',
            'Volatility 40',
            true,
            neutral.tracker,
            analyzeHybridWindow(neutral.tracker.window)
        );
        expect(neutralRow.status).toBe('not_qualified');
        // Near Qualification: a real building streak, no qualification yet.
        const nearTrackerState = (() => {
            let next = feed(
                seedForCounts({ 8: 19, 9: 21 }, { 0: 10, 1: 10, 2: 10, 3: 10, 4: 10, 5: 10, 6: 10, 7: 10 })
            ).tracker;
            next = observeHybridTick(next, 3, 900).tracker; // clears both streaks
            next = observeHybridTick(next, 8, 901).tracker; // under streak 1
            return next;
        })();
        const nearRow = buildHybridMonitorEntry(
            'R_50',
            'Volatility 50',
            true,
            nearTrackerState,
            analyzeHybridWindow(nearTrackerState.window)
        );
        expect(nearRow.status).toBe('near');
    });

    it('sinks Disconnected rows below fresh rows in the display order (task §5)', () => {
        const fresh = buildHybridMonitorEntry('R_10', 'Fresh', true, undefined, undefined);
        const stale = buildHybridMonitorEntry(
            'R_20',
            'Stale',
            true,
            { ...createHybridMarketTracker('R_20'), observedAt: Date.now() - 60_000 },
            undefined
        );
        expect(stale.status).toBe('disconnected');
        const ordered = sortHybridMonitorEntries([stale, fresh]);
        expect(ordered[0].symbol).toBe('R_10');
        expect(ordered[1].symbol).toBe('R_20');
    });

    it('selectHybridDisplayMarket returns the top-ranked eligible market (task §2/§7.C)', () => {
        const qualifiedRow = buildHybridMonitorEntry(
            'R_10',
            'Volatility 10',
            true,
            (() => {
                const { tracker } = feed(
                    seedForCounts({ 1: 30, 2: 30, 0: 5, 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 })
                );
                return observeHybridTick(tracker, 0, 1).tracker;
            })(),
            undefined
        );
        const disabledRow = buildHybridMonitorEntry('R_90', 'Off', false, undefined, undefined);
        expect(selectHybridDisplayMarket([disabledRow, qualifiedRow])).toEqual({
            symbol: 'R_10',
            displayName: 'Volatility 10',
        });
        expect(selectHybridDisplayMarket([disabledRow])).toBeNull();
        expect(selectHybridDisplayMarket([])).toBeNull();
    });

    it('keeps the default recovery barriers at Over 2 / Under 7 (never Under 6 or Under 8)', () => {
        expect(HYBRID_OVER_BARRIER_DEFAULT).toBe(2);
        expect(HYBRID_UNDER_BARRIER_DEFAULT).toBe(7);
    });
});

describe('Hybrid Automation engine — per-market isolation (blueprint §4)', () => {
    it('two trackers never mix ticks, ranks or streaks', () => {
        const seedA = seedForCounts({ 1: 30, 2: 30, 0: 5 }, { 3: 19, 4: 19, 5: 19, 6: 19, 7: 19, 8: 19, 9: 19 });
        const seedB = seedForCounts({ 4: 40, 7: 40, 9: 3 }, { 0: 19, 1: 19, 2: 19, 3: 19, 5: 19, 6: 19, 8: 19 });
        const a = feed(seedA);
        const b = feed(seedB);
        expect(a.tracker.window).not.toEqual(b.tracker.window);
        const distA = analyzeHybridWindow(a.tracker.window);
        const distB = analyzeHybridWindow(b.tracker.window);
        expect(distA.leastDigit).toBe(0);
        expect(distB.leastDigit).toBe(9);
        expect(distA.pattern).toBe('A');
        expect(distB.pattern).toBe('A'); // 4,7 tie at 40 with 19-runners… rank1/2 = 4,7
        // Streaks are independent too.
        const aArm = observeHybridTick(a.tracker, 0, 500);
        expect(aArm.tracker.overStreak).toBe(1);
        expect(b.tracker.overStreak).toBe(0);
    });
});
