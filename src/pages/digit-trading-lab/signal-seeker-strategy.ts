// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER STRATEGY (pure, dependency-free)
//
// The authoritative four-state trade sequencer for the Signal Seeker tool
// (docs/signal-seeker-implementation-notes.md, master spec §3–§4). The tool
// purchases ONLY three digit contracts, with the numeric prediction fixed
// by the state machine — never inferred from chart analysis:
//
//   Over 1   → DIGITOVER  barrier '1'  (final digit strictly > 1 → 2–9)
//   Under 6  → DIGITUNDER barrier '6'  (final digit strictly < 6 → 0–5)
//   Over 2   → DIGITOVER  barrier '2'  (final digit strictly > 2 → 3–9)
//
// Barriers are EXCLUSIVE: a final digit equal to the barrier loses.
//
// The authoritative transition table (master spec §4.2 — do not extend):
//
//   | phase          | result | nextPhase      | advanceMarket |
//   |----------------|--------|----------------|---------------|
//   | NORMAL_OVER_1  | WIN    | NORMAL_OVER_1  | true          |
//   | NORMAL_OVER_1  | LOSS   | FIRST_UNDER_6  | false (same)  |
//   | FIRST_UNDER_6  | WIN    | NORMAL_OVER_1  | true          |
//   | FIRST_UNDER_6  | LOSS   | OVER_2         | true (leave)  |
//   | OVER_2         | WIN    | NORMAL_OVER_1  | true          |
//   | OVER_2         | LOSS   | FINAL_UNDER_6  | false (same)  |
//   | FINAL_UNDER_6  | WIN    | NORMAL_OVER_1  | true          |
//   | FINAL_UNDER_6  | LOSS   | NORMAL_OVER_1  | true          |
//
// A "recovery WIN" is exactly THIS trade settling WIN — it makes no claim
// about overall session P&L and must never reset the money-management
// progression (the shared MM engine owns the stake; this file owns only
// WHICH contract and WHEN the market advances).
//
// `transitionSignalSeeker` must be called exactly ONCE per CONFIRMED
// terminal settlement of an owned trade — never on buy failures,
// cancellations, disconnects, pending contracts or duplicate settlement
// messages (those are not losses; the controller handles them through the
// engine's explicit error policies).
// ═══════════════════════════════════════════════════════════════════════

export type SignalSeekerPhase = 'NORMAL_OVER_1' | 'FIRST_UNDER_6' | 'OVER_2' | 'FINAL_UNDER_6';

/** Only a confirmed terminal provider settlement produces one of these. */
export type SignalSeekerSettledResult = 'WIN' | 'LOSS';

/** Outcome of one transition: which phase comes next and whether the market advances. */
export type SignalSeekerAction = {
    nextPhase: SignalSeekerPhase;
    advanceMarket: boolean;
};

/** Fixed contract definition for a phase (barrier is exclusive). */
export type SignalSeekerContract = {
    contractType: 'DIGITOVER' | 'DIGITUNDER';
    /** Exclusive barrier passed to the proposal as a string. */
    barrier: string;
    /** Human-facing label used by the UI, monitor and logs. */
    displayLabel: string;
    /** Winning final last digits, derived from the exclusive barrier. */
    winningDigits: number[];
};

/** Initial state (master spec §4.1 #1): first eligible market, Over 1. */
export const SIGNAL_SEEKER_INITIAL_PHASE: SignalSeekerPhase = 'NORMAL_OVER_1';

/** All phases in canonical order (monitor rendering / logs). */
export const SIGNAL_SEEKER_PHASES: SignalSeekerPhase[] = ['NORMAL_OVER_1', 'FIRST_UNDER_6', 'OVER_2', 'FINAL_UNDER_6'];

/** Winning final digits for an exclusive DIGITOVER barrier (digit > barrier wins). */
export const signalSeekerOverWinningDigits = (barrier: number): number[] => {
    if (!Number.isInteger(barrier) || barrier < 0 || barrier > 9)
        throw new Error(`Signal Seeker: invalid digit barrier ${barrier}`);
    return Array.from({ length: 10 }, (_, digit) => digit).filter(digit => digit > barrier);
};

/** Winning final digits for an exclusive DIGITUNDER barrier (digit < barrier wins). */
export const signalSeekerUnderWinningDigits = (barrier: number): number[] => {
    if (!Number.isInteger(barrier) || barrier < 0 || barrier > 9)
        throw new Error(`Signal Seeker: invalid digit barrier ${barrier}`);
    return Array.from({ length: 10 }, (_, digit) => digit).filter(digit => digit < barrier);
};

/**
 * The authoritative transition function. Pure: same input → same output,
 * no mutation. Unknown phases throw — a corrupt phase must never be
 * silently coerced into a trade decision.
 */
export function transitionSignalSeeker(
    phase: SignalSeekerPhase,
    result: SignalSeekerSettledResult
): SignalSeekerAction {
    switch (phase) {
        case 'NORMAL_OVER_1':
            return result === 'WIN'
                ? { nextPhase: 'NORMAL_OVER_1', advanceMarket: true }
                : { nextPhase: 'FIRST_UNDER_6', advanceMarket: false };
        case 'FIRST_UNDER_6':
            return result === 'WIN'
                ? { nextPhase: 'NORMAL_OVER_1', advanceMarket: true }
                : { nextPhase: 'OVER_2', advanceMarket: true };
        case 'OVER_2':
            return result === 'WIN'
                ? { nextPhase: 'NORMAL_OVER_1', advanceMarket: true }
                : { nextPhase: 'FINAL_UNDER_6', advanceMarket: false };
        case 'FINAL_UNDER_6':
            // The final Under 6's outcome NEVER changes the next-phase
            // choice: always next market, Over 1 (win or loss).
            return { nextPhase: 'NORMAL_OVER_1', advanceMarket: true };
        default:
            throw new Error(`Signal Seeker: unknown phase ${String(phase)}`);
    }
}

/** Fixed phase → contract mapping (strategy-default barriers). For the
 * user-configured prediction barriers see `signalSeekerContractForBarrier`
 * and the stage settings below — the PHASE remains the stage identity;
 * the numeric barrier is presentation/execution configuration only. */
export function signalSeekerContractFor(phase: SignalSeekerPhase): SignalSeekerContract {
    switch (phase) {
        case 'NORMAL_OVER_1':
            return signalSeekerContractForBarrier(phase, 1);
        case 'FIRST_UNDER_6':
        case 'FINAL_UNDER_6':
            return signalSeekerContractForBarrier(phase, 6);
        case 'OVER_2':
            return signalSeekerContractForBarrier(phase, 2);
        default:
            throw new Error(`Signal Seeker: unknown phase ${String(phase)}`);
    }
}

/** The contract for a phase with an EXPLICIT barrier (the user's per-stage
 * prediction setting). Side and routing stay owned by the phase; only the
 * exclusive barrier digit and its derived label/winners change. */
export function signalSeekerContractForBarrier(phase: SignalSeekerPhase, barrier: number): SignalSeekerContract {
    switch (phase) {
        case 'NORMAL_OVER_1':
            return {
                contractType: 'DIGITOVER',
                barrier: String(barrier),
                displayLabel: `Over ${barrier}`,
                winningDigits: signalSeekerOverWinningDigits(barrier),
            };
        case 'FIRST_UNDER_6':
        case 'FINAL_UNDER_6':
            return {
                contractType: 'DIGITUNDER',
                barrier: String(barrier),
                displayLabel: `Under ${barrier}`,
                winningDigits: signalSeekerUnderWinningDigits(barrier),
            };
        case 'OVER_2':
            return {
                contractType: 'DIGITOVER',
                barrier: String(barrier),
                displayLabel: `Over ${barrier}`,
                winningDigits: signalSeekerOverWinningDigits(barrier),
            };
        default:
            throw new Error(`Signal Seeker: unknown phase ${String(phase)}`);
    }
}

// ─── Prediction Barrier Settings (enhancement spec §2) ──────────────────
// Four INDEPENDENT, user-editable prediction settings — one per execution
// stage, each with its own contract side (Over/Under) and exclusive
// barrier digit. Stage identity is the PHASE (the transition table is
// keyed by phase and never by barrier or side value); these settings
// change ONLY the contract purchased at each stage. Even though stages 2
// and 4 share the default 6 and the default side Under, they are separate
// settings — editing one never touches the other.

export type SignalSeekerStageKey =
    | 'stage_1_initial_over'
    | 'stage_2_first_under'
    | 'stage_3_recovery_over'
    | 'stage_4_final_under';

/** Stages in execution order (drives the settings card). */
export const SIGNAL_SEEKER_STAGE_KEYS: SignalSeekerStageKey[] = [
    'stage_1_initial_over',
    'stage_2_first_under',
    'stage_3_recovery_over',
    'stage_4_final_under',
];

/** Default contract side per stage (Over, Under, Over, Under). Each side
 * is independently user-selectable in the Prediction Barrier Settings
 * card; these are the fallbacks used when no saved side exists. */
export const SIGNAL_SEEKER_STAGE_SIDES: Record<SignalSeekerStageKey, 'over' | 'under'> = {
    stage_1_initial_over: 'over',
    stage_2_first_under: 'under',
    stage_3_recovery_over: 'over',
    stage_4_final_under: 'under',
};

/** Defaults 1 / 6 / 2 / 6 — used only when no saved barrier value exists. */
export const SIGNAL_SEEKER_DEFAULT_BARRIERS: Record<SignalSeekerStageKey, number> = {
    stage_1_initial_over: 1,
    stage_2_first_under: 6,
    stage_3_recovery_over: 2,
    stage_4_final_under: 6,
};

export type SignalSeekerPredictionBarriers = Record<SignalSeekerStageKey, number>;

/** The two independently configurable four-stage series (dual-series spec
 * §1–§3). A recovery cycle runs ENTIRELY on the series chosen at its
 * fresh Stage 1 — never hopping mid-cycle. Series A is the existing
 * four-stage settings set (existing saved values become Series A);
 * Series B is the new Under-side series. */
export type SignalSeekerSeries = 'A' | 'B';

/** Series B default contract sides (§2.1): Under / Over / Under / Over. */
export const SIGNAL_SEEKER_SERIES_B_SIDES: Record<SignalSeekerStageKey, 'over' | 'under'> = {
    stage_1_initial_over: 'under',
    stage_2_first_under: 'over',
    stage_3_recovery_over: 'under',
    stage_4_final_under: 'over',
};

/** Series B default barriers (§2.1): Under 8 / Over 3 / Under 7 / Over 3. */
export const SIGNAL_SEEKER_SERIES_B_BARRIERS: Record<SignalSeekerStageKey, number> = {
    stage_1_initial_over: 8,
    stage_2_first_under: 3,
    stage_3_recovery_over: 7,
    stage_4_final_under: 3,
};

/** Phase → stage key (the stable identity used by the settings card). */
export const signalSeekerStageForPhase = (phase: SignalSeekerPhase): SignalSeekerStageKey => {
    switch (phase) {
        case 'NORMAL_OVER_1':
            return 'stage_1_initial_over';
        case 'FIRST_UNDER_6':
            return 'stage_2_first_under';
        case 'OVER_2':
            return 'stage_3_recovery_over';
        case 'FINAL_UNDER_6':
            return 'stage_4_final_under';
        default:
            throw new Error(`Signal Seeker: unknown phase ${String(phase)}`);
    }
};

/** The Deriv digit-contract barrier clamps, identical to the Over & Under
 * Automation engine's accepted ranges: Over 0–8, Under 1–9 (exclusive
 * comparisons; these ranges keep at least one winning digit). */
export const signalSeekerBarrierIsValid = (side: 'over' | 'under', barrier: number): boolean =>
    Number.isInteger(barrier) && (side === 'over' ? barrier >= 0 && barrier <= 8 : barrier >= 1 && barrier <= 9);

/** Sanitize a stored/corrupt/legacy barriers blob into a complete valid
 * setting: unknown stages fall back to their defaults, invalid values
 * (blank, noninteger, out of the stage's CURRENT side's accepted range)
 * fall back to that stage's default — a purchase is never constructed
 * from an invalid digit. `sides` defaults to the strategy defaults; pass
 * the user's resolved sides so a digit is validated against the side it
 * will actually be purchased with. */
export const normalizeSignalSeekerPredictionBarriers = (
    value: unknown,
    sides: Record<SignalSeekerStageKey, 'over' | 'under'> = SIGNAL_SEEKER_STAGE_SIDES,
    defaults: Record<SignalSeekerStageKey, number> = SIGNAL_SEEKER_DEFAULT_BARRIERS
): SignalSeekerPredictionBarriers => {
    const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    return Object.fromEntries(
        SIGNAL_SEEKER_STAGE_KEYS.map(stage => {
            // Strict parse: a BLANK string must NOT coerce to a valid
            // digit (Number('') === 0 would silently buy Over 0) — only a
            // real number or a non-empty numeric string is considered.
            const raw = source[stage];
            const numeric =
                typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
            const side = sides[stage];
            const barrier =
                Number.isInteger(numeric) && signalSeekerBarrierIsValid(side, numeric) ? numeric : defaults[stage];
            return [stage, barrier];
        })
    ) as SignalSeekerPredictionBarriers;
};

/** True when the given final last digit would win the given phase's contract. */
export const isSignalSeekerWinningDigit = (phase: SignalSeekerPhase, finalDigit: number): boolean =>
    signalSeekerContractFor(phase).winningDigits.includes(finalDigit);

/** The contract for an EXPLICIT side + barrier — the user's per-stage
 * prediction setting (side and digit are independent settings). */
export function signalSeekerContractForSide(side: 'over' | 'under', barrier: number): SignalSeekerContract {
    return side === 'over'
        ? {
              contractType: 'DIGITOVER',
              barrier: String(barrier),
              displayLabel: `Over ${barrier}`,
              winningDigits: signalSeekerOverWinningDigits(barrier),
          }
        : {
              contractType: 'DIGITUNDER',
              barrier: String(barrier),
              displayLabel: `Under ${barrier}`,
              winningDigits: signalSeekerUnderWinningDigits(barrier),
          };
}

export type SignalSeekerPredictionSides = Record<SignalSeekerStageKey, 'over' | 'under'>;

/** Sanitize a stored/corrupt/legacy sides blob into a complete valid
 * setting: unknown stages fall back to their strategy defaults, anything
 * other than 'over'/'under' falls back to that stage's default side. */
export const normalizeSignalSeekerPredictionSides = (
    value: unknown,
    defaults: Record<SignalSeekerStageKey, 'over' | 'under'> = SIGNAL_SEEKER_STAGE_SIDES
): SignalSeekerPredictionSides => {
    const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
    return Object.fromEntries(
        SIGNAL_SEEKER_STAGE_KEYS.map(stage => {
            const raw = source[stage];
            const side = raw === 'over' || raw === 'under' ? raw : defaults[stage];
            return [stage, side];
        })
    ) as SignalSeekerPredictionSides;
};

/** The per-series sides/barriers resolution used by the controller and
 * the persistence loader (§2): each series sanitizes against ITS OWN
 * defaults — an invalid/corrupt value never leaks across series. */
export const signalSeekerSeriesDefaults = (
    series: SignalSeekerSeries
): {
    sides: Record<SignalSeekerStageKey, 'over' | 'under'>;
    barriers: Record<SignalSeekerStageKey, number>;
} =>
    series === 'B'
        ? { sides: SIGNAL_SEEKER_SERIES_B_SIDES, barriers: SIGNAL_SEEKER_SERIES_B_BARRIERS }
        : { sides: SIGNAL_SEEKER_STAGE_SIDES, barriers: SIGNAL_SEEKER_DEFAULT_BARRIERS };

// ─── Market Qualification Filter (master spec §2 + execution correction) ──
// With the filter ON, the ACTUAL market intended for a purchase must
// qualify on ITS OWN tick sample before the purchase may fire:
//   1. every "required" digit's occurrence percentage over the analysis
//      window is <= 9.8% (INCLUSIVE, compared on the unrounded value),
//      and — for the SIGNAL-SEEKING stages (1 and 3) only —
//   2. the last two CONSECUTIVE observed ticks of that market form the
//      contract's required digit transition. The IMMEDIATE RECOVERY
//      stages (2 and 4) execute on percentage qualification alone.
// The required digits are the contract's LOSING digits — the rule the
// established default rows share (Over 1 → 0,1; Over 2 → 0,1,2;
// Under 6 → 6,7,8,9) — so it adapts to a customized barrier without
// inventing a new strategy. The transition rules below reproduce the
// established table EXACTLY for Over 1, Over 2 and Under 6.

export const SIGNAL_SEEKER_QUALIFICATION_THRESHOLD = 9.8;

export type SignalSeekerQualificationState = 'ready' | 'waiting' | 'blocked';

export type SignalSeekerQualification = {
    state: SignalSeekerQualificationState;
    /** Short human reason for waiting/blocked states ('' when ready). */
    reason: string;
};

/** Execution type per STAGE (execution-correction spec §1): stages 1 and
 * 3 are SIGNAL-SEEKING (percentage qualification + pointer breakout);
 * stages 2 and 4 are IMMEDIATE RECOVERY (percentage qualification ONLY —
 * the trade fires the moment a market qualifies, with no pointer
 * requirement). Keyed by the STAGE identity — never by the contract —
 * so customizing a barrier can never convert a recovery stage into a
 * breakout-dependent stage or vice versa. */
export type SignalSeekerStageExecution = 'signal' | 'immediate';

export const SIGNAL_SEEKER_STAGE_EXECUTION: Record<SignalSeekerStageKey, SignalSeekerStageExecution> = {
    stage_1_initial_over: 'signal',
    stage_2_first_under: 'immediate',
    stage_3_recovery_over: 'signal',
    stage_4_final_under: 'immediate',
};

/** The digits whose occurrence percentage the contract's qualification
 * requires at or below the threshold: the losing digits (Over N → 0..N,
 * Under N → N..9). */
export const signalSeekerQualificationDigits = (side: 'over' | 'under', barrier: number): number[] => {
    const digits: number[] = [];
    if (side === 'over') {
        for (let digit = 0; digit <= barrier; digit += 1) digits.push(digit);
    } else {
        for (let digit = barrier; digit <= 9; digit += 1) digits.push(digit);
    }
    return digits;
};

/** The required CONSECUTIVE last-digit transition for a contract (dual-
 * series spec §6.1/§6.2): Over launches from 0 or 1 and lands on a winning
 * digit B+1..8 (never 9); Under launches from 8 or 9 and lands on
 * 1..B−1 — never on 0. Digit 0 remains a WINNING settlement digit for an
 * Under contract; the exclusions shape the ENTRY signal only, never the
 * payout. These rules reproduce the specified default signals exactly:
 * Over 1 → 0/1→2..8, Over 2 → 0/1→3..8, Under 8 → 8/9→1..7,
 * Under 7 → 8/9→1..6, Under 6 → 8/9→1..5. */
export const signalSeekerTransitionRule = (
    side: 'over' | 'under',
    barrier: number
): { from: number[]; to: number[] } => {
    if (side === 'over') {
        const to: number[] = [];
        for (let digit = barrier + 1; digit <= 8; digit += 1) to.push(digit);
        return { from: [0, 1], to };
    }
    const to: number[] = [];
    for (let digit = 1; digit <= barrier - 1; digit += 1) to.push(digit);
    return { from: [8, 9], to };
};

/** True when the configured SIGNAL-stage contract has at least one valid
 * breakout destination under the §6.2 template: Over B needs B+1..8
 * (B ≤ 7), Under B needs 1..B−1 (B ≥ 2). Over 8 / Under 1 have NO valid
 * destination — such a selection is surfaced as blocked by the
 * qualification and must never be silently converted into a
 * percentage-only trade or another contract (§6.2). */
export const signalSeekerSignalRuleIsValid = (side: 'over' | 'under', barrier: number): boolean =>
    side === 'over' ? barrier >= 0 && barrier <= 7 : barrier >= 2 && barrier <= 9;

/** Evaluate one market's qualification for ONE contract. `percentages`
 * are the market's OWN unrounded occurrence percentages (index = digit,
 * 0–100), `sampleSize`/`requiredSample` the window's fill state, and —
 * for signal stages only — `priorDigit`/`lastDigit` the market's last
 * two CONSECUTIVE observed ticks. Missing/stale data NEVER qualifies
 * (master spec test 12). In 'immediate' mode the pointer is irrelevant:
 * a passing percentage window qualifies outright. */
export const evaluateSignalSeekerQualification = (
    side: 'over' | 'under',
    barrier: number,
    percentages: number[] | null,
    sampleSize: number,
    requiredSample: number,
    priorDigit: number | null,
    lastDigit: number | null,
    mode: SignalSeekerStageExecution = 'signal',
    /** §5 (dynamic Stage-1 spec v2): the SAVED Filter-ON per-digit
     * threshold for the active series/stage — default 9.8%. Inclusive
     * (`<=` qualifies); never a Filter-OFF average value. */
    threshold: number = SIGNAL_SEEKER_QUALIFICATION_THRESHOLD
): SignalSeekerQualification => {
    // An unsatisfiable breakout selection (§6.2) can NEVER trade: no
    // percentage state, no window, no fallback — surfaced as blocked.
    if (mode === 'signal' && !signalSeekerSignalRuleIsValid(side, barrier)) {
        return {
            state: 'blocked',
            reason: `No valid breakout destination for ${side === 'over' ? 'Over' : 'Under'} ${barrier} — adjust the prediction barrier`,
        };
    }
    if (!percentages || sampleSize < requiredSample || requiredSample < 1) {
        return { state: 'waiting', reason: 'Analysis window not ready' };
    }
    const offending = signalSeekerQualificationDigits(side, barrier).find(
        digit => (percentages[digit] ?? 100) > threshold
    );
    if (offending !== undefined) {
        return {
            state: 'blocked',
            reason: `Digit ${offending} at ${(percentages[offending] ?? 0).toFixed(1)}%`,
        };
    }
    if (mode === 'immediate') {
        // Recovery stage: percentage qualification is SUFFICIENT — no
        // pointer breakout, no specific last digit, nothing else.
        return { state: 'ready', reason: '' };
    }
    if (priorDigit === null || lastDigit === null) {
        return { state: 'waiting', reason: 'Waiting for consecutive ticks' };
    }
    const rule = signalSeekerTransitionRule(side, barrier);
    if (!rule.from.includes(priorDigit) || !rule.to.includes(lastDigit)) {
        return { state: 'waiting', reason: 'Waiting for digit transition' };
    }
    return { state: 'ready', reason: '' };
};

// ═══ Filter OFF — adaptive Stage 1 selection and average gates (§8) ═══
//
// Filter OFF never uses the pointer breakout, never uses the Filter-ON
// per-digit 9.8% test, and never chooses a series blindly at random.
// Instead every candidate contract is qualified by the ARITHMETIC
// AVERAGE of its losing-digit percentages (§8.1) — inclusive, computed
// from unrounded values — with an optional per-digit cap for the
// stricter tier. These are authorized entry rules, not a ranking or a
// fallback.

/** The two Stage 1 strictness tiers. The tier is bound to the SLOT
 * (standard/enhanced), never to a contract: a customized barrier keeps
 * its tier's gates and recomputes its losing-digit set (§8.4). */
export type SignalSeekerOffTier = 'standard' | 'enhanced';

/** One Filter-OFF gate: inclusive losing-digit average maximum plus an
 * optional inclusive per-digit cap (enhanced tier / Stage 3 only). */
export type SignalSeekerOffGate = {
    averageMax: number;
    /** null = no individual cap added (standard tier). */
    digitCap: number | null;
};

/** Evaluate one market's Filter-OFF qualification for ONE contract
 * against ONE tier gate (§8.1/§8.2): losing-digit average <= averageMax
 * (inclusive) and — when a cap is set — every losing digit <= digitCap
 * (inclusive). Unrounded math throughout; only the DISPLAYED reasons
 * round. Missing/stale data never qualifies. */
export const evaluateSignalSeekerOffQualification = (
    side: 'over' | 'under',
    barrier: number,
    percentages: number[] | null,
    sampleSize: number,
    requiredSample: number,
    gate: SignalSeekerOffGate
): SignalSeekerQualification => {
    if (!percentages || sampleSize < requiredSample || requiredSample < 1) {
        return { state: 'waiting', reason: 'Analysis window not ready' };
    }
    const losing = signalSeekerQualificationDigits(side, barrier);
    const values = losing.map(digit => percentages[digit] ?? 0);
    const average = values.reduce((sum, value) => sum + value, 0) / losing.length;
    // Inclusive comparisons with a 1e-9 epsilon: the gates govern the
    // DECIMAL values (10.0000% passes a 10.0% gate, 10.0001% fails —
    // §8.2), never the binary-float noise of e.g.
    // (9 + 9 + 10 + 10.7 + 10.7 + 10.6) / 6 === 10.000000000000002.
    if (!(average <= gate.averageMax + 1e-9)) {
        return {
            state: 'blocked',
            reason: `Losing-digit average ${average.toFixed(4)}% > ${gate.averageMax}%`,
        };
    }
    if (gate.digitCap !== null) {
        const capped = losing.find(digit => (percentages[digit] ?? 0) > gate.digitCap! + 1e-9);
        if (capped !== undefined) {
            return {
                state: 'blocked',
                reason: `Digit ${capped} at ${(percentages[capped] ?? 0).toFixed(4)}% > cap ${gate.digitCap}%`,
            };
        }
    }
    return { state: 'ready', reason: '' };
};

/** Default Filter-OFF gates (§8.2/§8.4): standard tier (standard Stage 1
 * candidates and recovery Stages 2/4) average <= 10.0% with NO
 * individual cap; enhanced tier (enhanced Stage 1 candidates and
 * recovery Stage 3) average <= 9.8% AND every losing digit <= 10.0%. */
export const SIGNAL_SEEKER_OFF_STANDARD_AVERAGE_DEFAULT = 10.0;
export const SIGNAL_SEEKER_OFF_ENHANCED_AVERAGE_DEFAULT = 9.8;
export const SIGNAL_SEEKER_OFF_ENHANCED_CAP_DEFAULT = 10.0;

/** The gate for a tier and series from the user's SAVED Filter-OFF
 * thresholds (per-series overrides; defaults only where unsaved). */
export type SignalSeekerOffThresholds = {
    standardAverageMax: number;
    enhancedAverageMax: number;
    enhancedDigitCap: number;
};

export const signalSeekerOffGateFor = (
    tier: SignalSeekerOffTier,
    thresholds: SignalSeekerOffThresholds
): SignalSeekerOffGate =>
    tier === 'enhanced'
        ? { averageMax: thresholds.enhancedAverageMax, digitCap: thresholds.enhancedDigitCap }
        : { averageMax: thresholds.standardAverageMax, digitCap: null };

/** Sanitize one persisted percentage threshold (§5/§8.2): a finite
 * number clamped to 0–100 with decimals preserved; anything corrupt or
 * missing falls back to the supplied default. Filter-ON and Filter-OFF
 * thresholds are separate saved values — one never feeds the other. */
export const normalizeSignalSeekerPercent = (value: unknown, fallback: number): number => {
    const numeric =
        typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(100, Math.max(0, numeric));
};

/** Sanitize one persisted contract SIDE for the enhanced Stage 1
 * candidate slots (§2.2). */
export const normalizeSignalSeekerEnhancedSide = (value: unknown, fallback: 'over' | 'under'): 'over' | 'under' =>
    value === 'over' || value === 'under' ? value : fallback;

/** Sanitize one persisted enhanced-candidate BARRIER against its own
 * side's accepted range (Over 0–8, Under 1–9); corrupt/out-of-range
 * values fall back to that series' default, never across series. */
export const normalizeSignalSeekerEnhancedBarrier = (
    value: unknown,
    side: 'over' | 'under',
    fallback: number
): number => {
    const numeric =
        typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    return Number.isInteger(numeric) && signalSeekerBarrierIsValid(side, numeric) ? numeric : fallback;
};

/** One evaluated Stage 1 candidate (§8.2): four alternatives at Stage 1
 * — two per series — each against its own tier gate and actual
 * configured contract. */
export type SignalSeekerOffStage1Candidate = {
    series: SignalSeekerSeries;
    tier: SignalSeekerOffTier;
    side: 'over' | 'under';
    barrier: number;
    /** Unrounded losing-digit average of the candidate's market. */
    average: number;
    /** The market this candidate was evaluated on. */
    market: string;
    /** Whether the candidate PASSED its own tier's gates on that
     * market's current sample. The selector expects pre-filtered lists
     * (§8.3.1: failing candidates are never considered); the flag rides
     * along for the scan cache and diagnostics. */
    qualified?: boolean;
};

/** Deterministic Stage 1 choice (§8.3): prefer whichever tier has ANY
 * qualified candidate (enhanced over standard), then the LOWEST
 * unrounded losing-digit average; exact ties resolve by cyclic market
 * order beginning immediately AFTER the previously purchased market,
 * then Series A before B. No randomness, no forced alternation. */
export const selectSignalSeekerOffStage1 = (
    qualified: SignalSeekerOffStage1Candidate[],
    marketOrder: string[],
    lastMarket: string | null
): SignalSeekerOffStage1Candidate | null => {
    if (!qualified.length) return null;
    const lastIndex = lastMarket ? marketOrder.indexOf(lastMarket) : -1;
    const marketRank = (market: string): number => {
        const index = marketOrder.indexOf(market);
        if (index < 0) return Number.MAX_SAFE_INTEGER;
        // Rank 0 = the market immediately AFTER the previously purchased
        // one (§8.3.3: the cyclic order BEGINS after lastMarket — which is
        // itself excluded from the scan by §8.3.1).
        return lastIndex >= 0 ? (index - lastIndex - 1 + marketOrder.length) % marketOrder.length : index;
    };
    const seriesRank = (series: SignalSeekerSeries): number => (series === 'A' ? 0 : 1);
    const tierRank = (tier: SignalSeekerOffTier): number => (tier === 'enhanced' ? 0 : 1);
    const hasEnhanced = qualified.some(candidate => candidate.tier === 'enhanced');
    const pool = hasEnhanced ? qualified.filter(candidate => candidate.tier === 'enhanced') : qualified;
    return [...pool].sort(
        (left, right) =>
            tierRank(left.tier) - tierRank(right.tier) ||
            left.average - right.average ||
            marketRank(left.market) - marketRank(right.market) ||
            seriesRank(left.series) - seriesRank(right.series)
    )[0];
};
