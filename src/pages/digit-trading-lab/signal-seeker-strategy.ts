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

/** Fixed phase → contract mapping. Barriers are strategy-owned, never user-adjustable. */
export function signalSeekerContractFor(phase: SignalSeekerPhase): SignalSeekerContract {
    switch (phase) {
        case 'NORMAL_OVER_1':
            return {
                contractType: 'DIGITOVER',
                barrier: '1',
                displayLabel: 'Over 1',
                winningDigits: signalSeekerOverWinningDigits(1),
            };
        case 'FIRST_UNDER_6':
        case 'FINAL_UNDER_6':
            return {
                contractType: 'DIGITUNDER',
                barrier: '6',
                displayLabel: 'Under 6',
                winningDigits: signalSeekerUnderWinningDigits(6),
            };
        case 'OVER_2':
            return {
                contractType: 'DIGITOVER',
                barrier: '2',
                displayLabel: 'Over 2',
                winningDigits: signalSeekerOverWinningDigits(2),
            };
        default:
            throw new Error(`Signal Seeker: unknown phase ${String(phase)}`);
    }
}

/** True when the given final last digit would win the given phase's contract. */
export const isSignalSeekerWinningDigit = (phase: SignalSeekerPhase, finalDigit: number): boolean =>
    signalSeekerContractFor(phase).winningDigits.includes(finalDigit);
