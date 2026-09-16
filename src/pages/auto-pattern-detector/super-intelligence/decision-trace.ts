/**
 * Super Intelligence — APD Understanding Layer artifacts (document sections
 * 7-13): the static APD structure descriptors and the immutable Decision
 * Trace capture. This layer is read-only toward APD decision logic and
 * write-capable only toward Super Intelligence memory/research state. It is
 * observational — it never reimplements or executes any APD behaviour.
 */

import type { APDPredictionKind } from '../types';
import type { DecisionTrace } from './models';
import { SUPER_INTELLIGENCE_SCHEMA_VERSION } from './types';

/**
 * Contract-semantic safety table (document section 51). Populated from the
 * committed implementation: `evaluatePrediction`/`contractTypeForPrediction`
 * in configuration.ts define each family's real field and semantics.
 *
 *  - Over  → DIGITOVER, field: barrier digit (win when digit > barrier). Valid barriers 0-8.
 *  - Under → DIGITUNDER, field: barrier digit (win when digit < barrier). Valid barriers 1-9.
 *  - Differs → DIGITDIFF, field: resolved barrier digit (win when digit ≠ barrier). Valid digits 0-9.
 *  - Even/Odd → DIGITEVEN/DIGITODD — NO prediction-digit field exists; trigger
 *    recommendations are structurally impossible and never produced.
 */
export interface FamilyTriggerField {
    kind: APDPredictionKind;
    contractType: string;
    hasDigitField: boolean;
    validRange: readonly number[] | null;
}

export const FAMILY_TRIGGER_FIELDS: Record<APDPredictionKind, FamilyTriggerField> = {
    over: { kind: 'over', contractType: 'DIGITOVER', hasDigitField: true, validRange: [0, 1, 2, 3, 4, 5, 6, 7, 8] },
    under: { kind: 'under', contractType: 'DIGITUNDER', hasDigitField: true, validRange: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    differs: {
        kind: 'differs',
        contractType: 'DIGITDIFF',
        hasDigitField: true,
        validRange: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    },
    even: { kind: 'even', contractType: 'DIGITEVEN', hasDigitField: false, validRange: null },
    odd: { kind: 'odd', contractType: 'DIGITODD', hasDigitField: false, validRange: null },
};

/** Static APD structure knowledge (document section 9) — descriptive data only. */
export const STATIC_APD_STRUCTURE = {
    executionAuthority: 'apd-runtime executeSignal → arbiter.reserve → purchaseDigitContract',
    qualificationFlows: {
        over: 'engine pattern-engine qualification → signal quality filter → arbiter',
        under: 'engine pattern-engine qualification → signal quality filter → arbiter',
        differs: 'engine ranked-digit resolution → pattern-engine qualification → arbiter',
        even: 'engine pattern-engine qualification → signal quality filter → arbiter',
        odd: 'engine pattern-engine qualification → signal quality filter → arbiter',
    } as Record<APDPredictionKind, string>,
    protectionLayer: 'execution locks · active-trade guard · duplicate-entry guard · recovery ledger',
} as const;

export const DECISION_TRACE_SCHEMA_VERSION = SUPER_INTELLIGENCE_SCHEMA_VERSION;

/**
 * Freeze a trace at creation: entry-time features can never be mutated after
 * the fact, which structurally enforces the no-look-ahead rule — outcomes
 * attach through explicit later updates of the two label fields only.
 */
export const createDecisionTrace = (
    seed: Omit<DecisionTrace, 'schemaVersion' | 'createdAt' | 'outcome'>
): DecisionTrace =>
    Object.freeze({
        ...seed,
        influenceDecision: Object.freeze({
            ...seed.influenceDecision,
            reasons: Object.freeze([...seed.influenceDecision.reasons]),
        }),
        schemaVersion: DECISION_TRACE_SCHEMA_VERSION,
        createdAt: Date.now(),
        outcome: seed.executed ? 'pending' : 'not_executed',
    });
