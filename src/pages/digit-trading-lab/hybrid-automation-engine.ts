// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — HYBRID AUTOMATION ENGINE (blueprint §4–§7)
//
// Pure, deterministic strategy module for the Hybrid Automation tool.
// NO I/O, NO deps injection, NO React — every function here is unit-
// testable against fixed tick fixtures. The controller
// (`hybrid-automation-controller.ts`) owns the execution lifecycle and
// feeds this engine; the lab owns the subscriptions.
//
// Strategy (blueprint §5–§6):
//   • PRIMARY — least-digit DIGITDIFF scanning, equality patterns A/B/C
//     evaluated on RAW COUNTS (never rounded UI percentages), each
//     signal = captured snapshot + a REAL subsequent breakout tick.
//   • RECOVERY — DIGITOVER 2 (≥3 consecutive 0–2, breakout 4–8) or
//     DIGITUNDER 7 (≥2 consecutive 8–9, breakout 1–6); the barrier
//     settings are editable WITHOUT changing the detection ranges.
//   • State machine STOPPED → SCANNING_DIFFERS ⇄ DIFFERS_OPEN →
//     SCANNING_RECOVERY ⇄ RECOVERY_OPEN per blueprint §7.
// ═══════════════════════════════════════════════════════════════════════

// ───────────── Constants ─────────────

/** Recovery defaults (blueprint §6). Editable per-tool; editing NEVER
 * changes the streak/breakout detection ranges. */
export const HYBRID_OVER_BARRIER_DEFAULT = 2;
export const HYBRID_UNDER_BARRIER_DEFAULT = 7;

/** Recovery detection ranges (blueprint §6 table) — strictly fixed:
 * "below 3" = 0–2, "above 7" = 8–9, breakout targets inclusive. */
export const HYBRID_OVER_STREAK_DIGITS = [0, 1, 2];
export const HYBRID_OVER_STREAK_MIN = 3;
export const HYBRID_OVER_BREAKOUT_DIGITS = [4, 5, 6, 7, 8];
export const HYBRID_UNDER_STREAK_DIGITS = [8, 9];
export const HYBRID_UNDER_STREAK_MIN = 2;
export const HYBRID_UNDER_BREAKOUT_DIGITS = [1, 2, 3, 4, 5, 6];

/** Shared default analysis window (blueprint §4: 1,000 ticks per market
 * when consistent with the app — the lab's "Ticks to Analyse" default). */
export const HYBRID_DEFAULT_TICK_WINDOW = 1000;

// ───────────── Types ─────────────

/** Explicit strategy state machine (blueprint §7 diagram). */
export type HybridPhase = 'STOPPED' | 'SCANNING_DIFFERS' | 'DIFFERS_OPEN' | 'SCANNING_RECOVERY' | 'RECOVERY_OPEN';

/** User-facing run-state label (blueprint §2.4). */
export type HybridRunStateLabel =
    | 'Stopped'
    | 'Scanning Differs'
    | 'Differs Running'
    | 'Scanning Recovery'
    | 'Recovery Running';

export const hybridRunStateLabel = (phase: HybridPhase): HybridRunStateLabel => {
    switch (phase) {
        case 'STOPPED':
            return 'Stopped';
        case 'SCANNING_DIFFERS':
            return 'Scanning Differs';
        case 'DIFFERS_OPEN':
            return 'Differs Running';
        case 'SCANNING_RECOVERY':
            return 'Scanning Recovery';
        case 'RECOVERY_OPEN':
            return 'Recovery Running';
    }
};

/** Differs equality pattern (blueprint §5). B (three-way tie) is the
 * higher-priority form of A; C is the independent rank2==rank3 form. */
export type HybridDiffersPattern = 'A' | 'B' | 'C';

/** One market's digit distribution over ITS OWN rolling window
 * (blueprint §4 — raw counts are the source of truth). */
export type HybridDistribution = {
    counts: number[];
    percentages: number[];
    sampleSize: number;
    /** Digits 0–9 ordered by descending raw count, ascending digit
     * tie-break (blueprint §4 rank assignment). */
    ranks: number[];
    /** The least-appearing digit: smallest raw count; if tied, the
     * numerically smallest digit (blueprint §4). Always defined once
     * sampleSize > 0. */
    leastDigit: number;
    leastCount: number;
    /** True when 2+ digits share the minimum count (display honesty —
     * the least digit itself is still the deterministic choice above). */
    leastIsTied: boolean;
    /** Strongest valid equality pattern over the top-three ranks. */
    pattern: HybridDiffersPattern | null;
    /** The count gap that would have to close for the next-stronger
     * pattern (0 when a pattern is already valid). */
    equalityGap: number;
};

const EMPTY_COUNTS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

/** Analyze one market's OWN rolling window of last digits (oldest →
 * newest). Raw counts drive every equality decision. */
export const analyzeHybridWindow = (digits: readonly number[]): HybridDistribution => {
    const counts = [...EMPTY_COUNTS];
    for (const digit of digits) {
        if (Number.isInteger(digit) && digit >= 0 && digit <= 9) counts[digit] += 1;
    }
    const sampleSize = counts.reduce((sum, count) => sum + count, 0);
    const percentages = counts.map(count => (sampleSize ? (count * 100) / sampleSize : 0));
    const ranks = Array.from({ length: 10 }, (_, digit) => digit).sort(
        (left, right) => counts[right] - counts[left] || left - right
    );
    // Least-appearing digit — smallest raw count, numerically smallest
    // digit on a tie (blueprint §4; the scan is ascending so the first
    // strict minimum IS the numerically smallest tied digit).
    let leastDigit = 0;
    let leastCount = counts[0];
    let leastIsTied = false;
    for (let digit = 1; digit < 10; digit += 1) {
        if (counts[digit] < leastCount) {
            leastDigit = digit;
            leastCount = counts[digit];
            leastIsTied = false;
        } else if (counts[digit] === leastCount) {
            leastIsTied = true;
        }
    }
    const [rank1, rank2, rank3] = ranks;
    const c1 = counts[rank1];
    const c2 = counts[rank2];
    const c3 = counts[rank3];
    let pattern: HybridDiffersPattern | null = null;
    let equalityGap = 0;
    if (c1 === c2 && c2 === c3) {
        pattern = 'B';
    } else if (c1 === c2) {
        pattern = 'A';
        equalityGap = 0;
    } else if (c2 === c3) {
        pattern = 'C';
        equalityGap = 0;
    } else {
        // Closest-to-qualifying: the smallest adjacent top-three gap.
        equalityGap = Math.min(c1 - c2, c2 - c3);
    }
    return {
        counts,
        percentages,
        sampleSize,
        ranks,
        leastDigit,
        leastCount,
        leastIsTied,
        pattern,
        equalityGap,
    };
};

// ───────────── Differs signal detection (blueprint §5) ─────────────

/** A fired differs breakout event. The captured snapshot travels with
 * the signal — the purchase uses THESE values even if the window keeps
 * moving (blueprint §4 snapshot/breakout sequencing). */
export type HybridDiffersSignal = {
    kind: 'differs';
    /** Tick id of the BREAKOUT tick (the event identity — one purchase
     * per distinct qualifying breakout event). */
    tickId: number;
    /** Tick id of the preceding least-digit tick. */
    armedTickId: number;
    symbol: string;
    pattern: HybridDiffersPattern;
    /** The captured least-appearing digit = the DIGITDIFF barrier. */
    leastDigit: number;
    /** Captured top-three ranked digits (snapshot honesty for the
     * journal and the monitor). */
    topThree: number[];
    counts: number[];
};

/** A fired recovery breakout event (blueprint §6). */
export type HybridRecoverySignal = {
    kind: 'recovery';
    /** Tick id of the BREAKOUT tick. */
    tickId: number;
    symbol: string;
    side: 'over' | 'under';
    /** Contract for the purchase: DIGITOVER / DIGITUNDER. */
    contractType: 'DIGITOVER' | 'DIGITUNDER';
    /** Streak length that qualified the entry (≥3 over / ≥2 under). */
    streakLength: number;
};

export type HybridSignal = HybridDiffersSignal | HybridRecoverySignal;

/** Internal differs arm state: the snapshot captured while the observed
 * tick IS the least-appearing digit and a pattern is valid. The NEXT
 * tick's breakaway completes the signal. */
type HybridDiffersArm = {
    armedTickId: number;
    leastDigit: number;
    pattern: HybridDiffersPattern;
    topThree: number[];
    counts: number[];
};

/** Per-market tracker: rolling window + differs arm + recovery streaks.
 * Blueprint §4 — an unambiguous tick sequence, per-market isolation,
 * and no retroactive re-evaluation of a moved window. */
export type HybridMarketTracker = {
    symbol: string;
    window: number[];
    windowLimit: number;
    revision: number;
    /** Tick id of the most recent accepted tick. */
    lastTickId: number | null;
    lastDigit: number | null;
    /** ms epoch of the most recent accepted tick (freshness). */
    observedAt: number;
    differsArm: HybridDiffersArm | null;
    /** Consecutive 0–2 run ending at the most recent tick. */
    overStreak: number;
    /** Consecutive 8–9 run ending at the most recent tick. */
    underStreak: number;
};

export const createHybridMarketTracker = (
    symbol: string,
    windowLimit = HYBRID_DEFAULT_TICK_WINDOW
): HybridMarketTracker => ({
    symbol,
    window: [],
    windowLimit: Math.max(1, Math.round(windowLimit)),
    revision: 0,
    lastTickId: null,
    lastDigit: null,
    observedAt: 0,
    differsArm: null,
    overStreak: 0,
    underStreak: 0,
});

/** Observe ONE settled last-digit tick. Returns every signal the tick
 * completes (differs breakaway and/or recovery breakout — the scanner
 * filters by the active phase). Dedupes by tick id so a replayed or
 * duplicated feed event can never fire twice (blueprint §5/§10.15). */
export const observeHybridTick = (
    tracker: HybridMarketTracker,
    digit: number,
    tickId: number,
    observedAt: number = Date.now()
): { tracker: HybridMarketTracker; signals: HybridSignal[] } => {
    if (tracker.lastTickId !== null && tickId <= tracker.lastTickId) {
        return { tracker, signals: [] };
    }
    const signals: HybridSignal[] = [];
    // 1. DIFFERS — a breakout against the armed snapshot completes the
    //    signal BEFORE the window moves (the arm's snapshot is frozen).
    const arm = tracker.differsArm;
    if (arm && digit !== arm.leastDigit) {
        // Pattern C extra condition: the breakout must land on one of
        // the digits currently classified rank1/rank2/rank3 in the
        // CAPTURED snapshot (blueprint §5 Pattern C).
        const landsOnRank123 = arm.pattern !== 'C' || arm.topThree.includes(digit);
        if (landsOnRank123) {
            signals.push({
                kind: 'differs',
                tickId,
                armedTickId: arm.armedTickId,
                symbol: tracker.symbol,
                pattern: arm.pattern,
                leastDigit: arm.leastDigit,
                topThree: arm.topThree,
                counts: arm.counts,
            });
        }
    }
    // 2. RECOVERY — the PRE-tick streak qualified and this tick is a
    //    qualifying breakout (blueprint §6: rejected digits 3 and 9 for
    //    Over, 0 and 7 for Under, shorter streaks, and same-range
    //    continuations never fire).
    if (tracker.overStreak >= HYBRID_OVER_STREAK_MIN && HYBRID_OVER_BREAKOUT_DIGITS.includes(digit)) {
        signals.push({
            kind: 'recovery',
            tickId,
            symbol: tracker.symbol,
            side: 'over',
            contractType: 'DIGITOVER',
            streakLength: tracker.overStreak,
        });
    }
    if (tracker.underStreak >= HYBRID_UNDER_STREAK_MIN && HYBRID_UNDER_BREAKOUT_DIGITS.includes(digit)) {
        signals.push({
            kind: 'recovery',
            tickId,
            symbol: tracker.symbol,
            side: 'under',
            contractType: 'DIGITUNDER',
            streakLength: tracker.underStreak,
        });
    }
    // 3. Advance the window and the trackers with THIS tick.
    const window = [...tracker.window, digit].slice(-tracker.windowLimit);
    const distribution = analyzeHybridWindow(window);
    // Re-arm differs from the POST-tick snapshot when the observed
    // digit is the least-appearing one and a pattern is valid. The
    // snapshot captured here is the "preceding state" the NEXT tick
    // must break out of (blueprint §5/§4).
    let differsArm: HybridDiffersArm | null = null;
    if (distribution.sampleSize > 0 && digit === distribution.leastDigit && distribution.pattern) {
        differsArm = {
            armedTickId: tickId,
            leastDigit: distribution.leastDigit,
            pattern: distribution.pattern,
            topThree: distribution.ranks.slice(0, 3),
            counts: distribution.counts,
        };
    }
    const overStreak = HYBRID_OVER_STREAK_DIGITS.includes(digit) ? tracker.overStreak + 1 : 0;
    const underStreak = HYBRID_UNDER_STREAK_DIGITS.includes(digit) ? tracker.underStreak + 1 : 0;
    const next: HybridMarketTracker = {
        ...tracker,
        window,
        revision: tracker.revision + 1,
        lastTickId: tickId,
        lastDigit: digit,
        observedAt,
        differsArm,
        overStreak,
        underStreak,
    };
    return { tracker: next, signals };
};

/** Reset a tracker's sequence-sensitive state (market selection change,
 * history-length change, reconnect rebuild — blueprint §4). */
export const resetHybridMarketTracker = (tracker: HybridMarketTracker, windowLimit?: number): HybridMarketTracker => ({
    ...tracker,
    window: [],
    revision: 0,
    lastTickId: null,
    lastDigit: null,
    observedAt: 0,
    differsArm: null,
    overStreak: 0,
    underStreak: 0,
    ...(windowLimit !== undefined ? { windowLimit: Math.max(1, Math.round(windowLimit)) } : {}),
});

// ───────────── State machine (blueprint §7) ─────────────

export type HybridOutcome = 'WIN' | 'LOSS';

/** Exactly ONE transition per CONFIRMED settlement (blueprint §7):
 * Differs win → Scanning Differs; Differs loss → Scanning Recovery;
 * Recovery win → Scanning Differs; Recovery loss → STAY in Scanning
 * Recovery (a new qualified signal on a different market). The next
 * state is fully determined by the contract kind and the outcome — the
 * table's source states are always the matching *_OPEN phase. */
export const transitionHybrid = (kind: 'differs' | 'recovery', outcome: HybridOutcome): HybridPhase => {
    if (kind === 'differs') {
        return outcome === 'WIN' ? 'SCANNING_DIFFERS' : 'SCANNING_RECOVERY';
    }
    return outcome === 'WIN' ? 'SCANNING_DIFFERS' : 'SCANNING_RECOVERY';
};

// ───────────── Candidate ranking (blueprint §3) ─────────────

/** A rotation-filtered, purchase-ready candidate built from a fired
 * signal. Ranking is deterministic and NEVER overrides eligibility or
 * the no-consecutive-same-market rule. */
export type HybridCandidate = {
    signal: HybridSignal;
    /** Pattern strength for differs: B=3, A=2, C=1; recovery ranks after
     * every differs candidate within its own phase scan (the phases
     * never mix: Scanning Differs sees only differs candidates). */
    patternScore: number;
    /** Raw-count gap that would close the next-stronger equality (0 for
     * valid patterns; recovery uses the streak surplus). */
    gap: number;
};

const DIFFERS_PATTERN_SCORE: Record<HybridDiffersPattern, number> = { B: 3, A: 2, C: 1 };

export const hybridCandidateFor = (signal: HybridSignal): HybridCandidate => {
    if (signal.kind === 'differs') {
        return {
            signal,
            patternScore: DIFFERS_PATTERN_SCORE[signal.pattern],
            gap: 0,
        };
    }
    return {
        signal,
        patternScore: signal.side === 'over' ? 2 : 1,
        gap:
            signal.side === 'over'
                ? signal.streakLength - HYBRID_OVER_STREAK_MIN
                : signal.streakLength - HYBRID_UNDER_STREAK_MIN,
    };
};

/** Deterministic ordering among simultaneously-qualified candidates:
 * strongest valid equality grouping first (B > A > C), then the
 * smallest remaining gap, then symbol — stable and replayable
 * (blueprint §3: "deterministic ranking based on actual condition
 * fulfillment and tick-count gaps"). */
export const rankHybridCandidates = (candidates: HybridCandidate[]): HybridCandidate[] =>
    [...candidates].sort(
        (left, right) =>
            right.patternScore - left.patternScore ||
            left.gap - right.gap ||
            left.signal.symbol.localeCompare(right.signal.symbol)
    );

// ───────────── Live monitor model (blueprint §3) ─────────────

export type HybridBreakoutState = 'ready' | 'in_progress' | 'absent';

/** Live Markets ranking status (task §5). Derived ONLY from real,
 * current data — a market is never labelled Qualified without a live
 * qualifying condition. */
export type HybridMonitorStatus = 'qualified' | 'near' | 'not_qualified' | 'insufficient' | 'disconnected';

export const HYBRID_MONITOR_STATUS_LABELS: Record<HybridMonitorStatus, string> = {
    qualified: 'Qualified',
    near: 'Near Qualification',
    not_qualified: 'Not Qualified',
    insufficient: 'Insufficient Data',
    disconnected: 'Disconnected',
};

/** A market whose freshest tick is older than this is Disconnected. */
export const HYBRID_STALE_MS = 30_000;
/** Below this sample size a market has Insufficient Data. */
export const HYBRID_MIN_SAMPLE = 50;

export type HybridMonitorEntry = {
    symbol: string;
    displayName: string;
    /** Enabled in the Market Category selection — disabled markets are
     * listed as `Disabled / Not monitored`, never hidden. */
    enabled: boolean;
    status: HybridMonitorStatus;
    ready: boolean;
    observedAt: number;
    sampleSize: number;
    topThree: Array<{ digit: number; count: number; percentage: number }>;
    leastDigit: number | null;
    leastPercentage: number;
    pattern: HybridDiffersPattern | null;
    breakoutState: HybridBreakoutState;
    overStreak: number;
    underStreak: number;
    differsEligible: boolean;
    recoveryEligible: boolean;
    reason: string;
};

const percent1 = (value: number): number => Math.round(value * 10) / 10;

/** Build one monitor row from a tracker (or a disabled placeholder). */
export const buildHybridMonitorEntry = (
    symbol: string,
    displayName: string,
    enabled: boolean,
    tracker: HybridMarketTracker | undefined,
    distribution: HybridDistribution | undefined
): HybridMonitorEntry => {
    if (!enabled || !tracker || !distribution || distribution.sampleSize === 0) {
        // Stale-with-data: the feed went quiet (or was lost) — the
        // monitor says Disconnected rather than showing stale numbers.
        const stale =
            enabled && (tracker?.observedAt ?? 0) > 0 && Date.now() - (tracker?.observedAt ?? 0) > HYBRID_STALE_MS;
        return {
            symbol,
            displayName,
            enabled,
            status: !enabled ? 'not_qualified' : stale ? 'disconnected' : 'insufficient',
            ready: false,
            observedAt: tracker?.observedAt ?? 0,
            sampleSize: distribution?.sampleSize ?? 0,
            topThree: [],
            leastDigit: null,
            leastPercentage: 0,
            pattern: null,
            breakoutState: 'absent',
            overStreak: tracker?.overStreak ?? 0,
            underStreak: tracker?.underStreak ?? 0,
            differsEligible: false,
            recoveryEligible: false,
            reason: !enabled
                ? 'Disabled / Not monitored'
                : stale
                  ? 'Disconnected — waiting for fresh ticks'
                  : 'Collecting tick history…',
        };
    }
    const topThree = distribution.ranks.slice(0, 3).map(digit => ({
        digit,
        count: distribution.counts[digit],
        percentage: percent1(distribution.percentages[digit]),
    }));
    // Breakout state: differs arm pending → ready; recovery streak
    // already ≥ min → ready; valid pattern or building streaks → in
    // progress; otherwise absent.
    let breakoutState: HybridBreakoutState = 'absent';
    if (tracker.differsArm) breakoutState = 'ready';
    else if (tracker.overStreak >= HYBRID_OVER_STREAK_MIN || tracker.underStreak >= HYBRID_UNDER_STREAK_MIN)
        breakoutState = 'ready';
    else if (distribution.pattern || tracker.overStreak > 0 || tracker.underStreak > 0 || distribution.equalityGap <= 2)
        breakoutState = 'in_progress';
    const recoveryEligible =
        tracker.overStreak >= HYBRID_OVER_STREAK_MIN || tracker.underStreak >= HYBRID_UNDER_STREAK_MIN;
    const reasonParts: string[] = [];
    if (distribution.pattern) {
        reasonParts.push(
            distribution.pattern === 'B'
                ? 'Three-way rank tie (Pattern B)'
                : distribution.pattern === 'A'
                  ? 'Top-two rank tie (Pattern A)'
                  : 'Rank2–rank3 tie (Pattern C)'
        );
    }
    if (tracker.overStreak >= HYBRID_OVER_STREAK_MIN)
        reasonParts.push(`Over streak ${tracker.overStreak}× 0–2 — awaiting 4–8 breakout`);
    if (tracker.underStreak >= HYBRID_UNDER_STREAK_MIN)
        reasonParts.push(`Under streak ${tracker.underStreak}× 8–9 — awaiting 1–6 breakout`);
    if (!reasonParts.length && distribution.equalityGap > 0)
        reasonParts.push(`Top-three gap ${distribution.equalityGap} count(s) from a tie`);
    // Status ladder — Qualified only on a LIVE qualifying condition,
    // Near Qualification on real building state, Insufficient Data below
    // the minimum sample, Disconnected when the feed went stale.
    const stale = Date.now() - tracker.observedAt > HYBRID_STALE_MS;
    let status: HybridMonitorStatus;
    if (stale) {
        status = 'disconnected';
    } else if (distribution.sampleSize < HYBRID_MIN_SAMPLE) {
        status = 'insufficient';
    } else if (distribution.pattern || tracker.differsArm || recoveryEligible) {
        status = 'qualified';
    } else if (
        tracker.overStreak > 0 ||
        tracker.underStreak > 0 ||
        (distribution.equalityGap > 0 && distribution.equalityGap <= 5)
    ) {
        status = 'near';
    } else {
        status = 'not_qualified';
    }
    return {
        symbol,
        displayName,
        enabled: true,
        status,
        ready: true,
        observedAt: tracker.observedAt,
        sampleSize: distribution.sampleSize,
        topThree,
        leastDigit: distribution.leastDigit,
        leastPercentage: percent1(distribution.percentages[distribution.leastDigit]),
        pattern: distribution.pattern,
        breakoutState,
        overStreak: tracker.overStreak,
        underStreak: tracker.underStreak,
        differsEligible: Boolean(distribution.pattern),
        recoveryEligible,
        reason: reasonParts.length ? reasonParts.join(' · ') : 'No qualifying pattern yet',
    };
};

/** Monitor ordering (blueprint §3): qualified first, then
 * closest-to-qualifying, then the rest; disabled rows last. Purely a
 * DISPLAY order — eligibility and rotation are enforced at execution. */
export const sortHybridMonitorEntries = (entries: HybridMonitorEntry[]): HybridMonitorEntry[] =>
    [...entries].sort((left, right) => {
        if (left.enabled !== right.enabled) return left.enabled ? -1 : 1;
        const disconnectedDelta = Number(left.status === 'disconnected') - Number(right.status === 'disconnected');
        if (disconnectedDelta) return disconnectedDelta;
        const readyDelta = Number(right.ready) - Number(left.ready);
        if (readyDelta) return readyDelta;
        const leftQualified = left.breakoutState === 'ready' ? 1 : 0;
        const rightQualified = right.breakoutState === 'ready' ? 1 : 0;
        if (leftQualified !== rightQualified) return rightQualified - leftQualified;
        const leftStrength = (left.pattern ? DIFFERS_PATTERN_SCORE[left.pattern] : 0) + (left.recoveryEligible ? 2 : 0);
        const rightStrength =
            (right.pattern ? DIFFERS_PATTERN_SCORE[right.pattern] : 0) + (right.recoveryEligible ? 2 : 0);
        if (leftStrength !== rightStrength) return rightStrength - leftStrength;
        if (left.ready && right.ready) {
            const leftGap =
                left.topThree.length >= 3 ? left.topThree[0].count - left.topThree[2].count : Number.MAX_SAFE_INTEGER;
            const rightGap =
                right.topThree.length >= 3
                    ? right.topThree[0].count - right.topThree[2].count
                    : Number.MAX_SAFE_INTEGER;
            if (leftGap !== rightGap) return leftGap - rightGap;
        }
        return left.symbol.localeCompare(right.symbol);
    });

/** The currently monitored TOP-RANKED eligible market: the first
 * enabled row of the deterministic monitor ranking. The Live Digit
 * Distribution card displays EXACTLY this market — switching it never
 * touches subscriptions or other markets' trackers (pure derivation). */
export const selectHybridDisplayMarket = (
    entries: HybridMonitorEntry[]
): { symbol: string; displayName: string } | null => {
    const displayed = sortHybridMonitorEntries(entries).find(entry => entry.enabled);
    return displayed ? { symbol: displayed.symbol, displayName: displayed.displayName } : null;
};

// ───────────── Config defaults (blueprint §2/§8) ─────────────

/** Hybrid-specific config overrides merged over the shared
 * `DEFAULT_CONFIG` by `loadAllConfigs()` — Martingale is THIS tool's
 * default money management only; every other tool keeps its own
 * defaults (blueprint §1.3/§8). */
export const HYBRID_AUTOMATION_CONFIG_DEFAULTS = {
    prediction: 'differs' as const,
    executionMode: 'continuous' as const,
    mmType: 'martingale' as const,
    hybridOverBarrier: HYBRID_OVER_BARRIER_DEFAULT,
    hybridUnderBarrier: HYBRID_UNDER_BARRIER_DEFAULT,
    hybridMarketGroups: {} as Record<string, boolean>,
    hybridMarkets: {} as Record<string, boolean>,
};
