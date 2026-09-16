/**
 * Super Intelligence — self-evaluation of influence (document section 80).
 *
 * Super Intelligence must measure whether its influence actually helps.
 * Avoided signals are shadow-resolved: repeated would-have-wins reduce
 * avoidance confidence; underperforming recommended triggers reduce
 * recommendation confidence. Aggregates stay compact and bounded.
 */

import type { SelfEvalCounters } from './models';

export const emptySelfEval = (): SelfEvalCounters => ({
    avoidsIssued: 0,
    avoidedWouldHaveWon: 0,
    triggersRecommended: 0,
    recommendedWins: 0,
    originalTriggerShadowWins: 0,
    originalTriggerShadowLosses: 0,
});

export class SelfEvaluationLedger {
    private readonly counters = new Map<string, SelfEvalCounters>();

    keyFor(loginId: string, symbol: string, kind: string): string {
        return `${loginId}|${symbol}|${kind}`;
    }

    recordAvoidIssued(key: string): void {
        this.entry(key).avoidsIssued += 1;
    }

    /** AVOID shadow resolved — winning shadows erode avoidance trust. */
    recordAvoidShadow(key: string, wouldHaveWon: boolean): void {
        if (wouldHaveWon) this.entry(key).avoidedWouldHaveWon += 1;
    }

    recordTriggerRecommended(key: string): void {
        this.entry(key).triggersRecommended += 1;
    }

    recordRecommendedOutcome(key: string, won: boolean): void {
        if (won) this.entry(key).recommendedWins += 1;
    }

    recordOriginalTriggerShadow(key: string, won: boolean): void {
        const entry = this.entry(key);
        if (won) entry.originalTriggerShadowWins += 1;
        else entry.originalTriggerShadowLosses += 1;
    }

    get(key: string): SelfEvalCounters {
        return this.counters.get(key) ?? emptySelfEval();
    }

    all(): Record<string, SelfEvalCounters> {
        return Object.fromEntries(this.counters.entries());
    }

    restore(snapshot: Record<string, SelfEvalCounters> | undefined): void {
        if (!snapshot) return;
        Object.entries(snapshot).forEach(([key, value]) => this.counters.set(key, { ...emptySelfEval(), ...value }));
    }

    /**
     * Avoidance calibration: the share of avoided trades that would have
     * won. Sustained values above one third mean Super Intelligence is
     * suppressing good trades and must loosen its avoid stance.
     */
    avoidRegretShare(key: string): number | null {
        const entry = this.get(key);
        return entry.avoidsIssued > 0 ? entry.avoidedWouldHaveWon / entry.avoidsIssued : null;
    }

    private entry(key: string): SelfEvalCounters {
        let entry = this.counters.get(key);
        if (!entry) {
            entry = emptySelfEval();
            this.counters.set(key, entry);
        }
        return entry;
    }
}
