/**
 * Super Intelligence — virtual contract resolver (document sections 39/44/11).
 *
 * The win/loss determination of every simulated research trade is delegated
 * to the project's AUTHORITATIVE contract semantics — `evaluatePrediction`
 * from the APD configuration module, the exact function the protected engine
 * uses. This module invents no simplified settlement rules; it only sequences
 * the deterministic evaluation over strictly subsequent observed ticks
 * (no look-ahead is possible: callers pass only ticks that arrived after
 * entry).
 */

import { evaluatePrediction } from '../../configuration';
import type { APDPredictionKind, APDTick } from '../../types';

export interface ResolvedArm {
    activationId: string;
    kind: APDPredictionKind;
    barrier: number | null;
    entryEpoch: number;
    durationTicks: number;
}

export interface ArmResolution {
    activationId: string;
    win: boolean;
    settlementDigit: number;
    settlementEpoch: number;
}

/**
 * Resolve a hypothetical contract from ticks that arrived strictly after the
 * entry epoch. Returns null when insufficient post-entry data exists — never
 * guesses. Digit contracts settle on a single future tick (duration in ticks,
 * matching APD's `durationUnit: 't'` execution).
 */
export const resolveVirtualArms = (arm: ResolvedArm, subsequentTicks: APDTick[]): ArmResolution | null => {
    const forward = subsequentTicks.filter(tick => tick.epoch > arm.entryEpoch);
    if (forward.length < arm.durationTicks) return null;
    const settlementTick = forward[arm.durationTicks - 1];
    return {
        activationId: arm.activationId,
        win: evaluatePrediction({ targetId: 'virtual', kind: arm.kind, barrier: arm.barrier ?? undefined, label: 'virtual' }, settlementTick.digit),
        settlementDigit: settlementTick.digit,
        settlementEpoch: settlementTick.epoch,
    };
};
