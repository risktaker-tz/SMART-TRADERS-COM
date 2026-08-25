/**
 * Super Intelligence — promotion governance (document sections 52-54, 58).
 *
 * Learned / Researched ≠ Promoted ≠ Allowed to influence live decisions.
 * The gate is deliberately stricter than ordinary research: minimum total and
 * out-of-sample samples, stability, contradiction budget, freshness and
 * schema compatibility must ALL hold. Demotion/retirement preserve history —
 * nothing is silently deleted.
 */

import {
    MAX_CONTRADICTION,
    MIN_STABILITY,
    PROMOTION_MIN_TOTAL_SAMPLES,
    PROMOTION_MIN_VALIDATION_SAMPLES,
    reliabilityScore,
    STALE_AFTER_MS,
} from './evidence';
import type { KnowledgeObject, PromotionStatus } from './models';
import { SUPER_INTELLIGENCE_SCHEMA_VERSION } from './types';

export interface PromotionGateResult {
    eligible: boolean;
    reasons: string[];
}

/** Pure evaluation of the strict promotion gate (document section 53). */
export const evaluatePromotionGate = (knowledge: KnowledgeObject, at: number): PromotionGateResult => {
    const reasons: string[] = [];
    // Numeric-safety first: any non-finite tally can never be promoted.
    const finite = (value: number): boolean => Number.isFinite(value);
    const talliesFinite =
        finite(knowledge.discovery.wins) &&
        finite(knowledge.discovery.losses) &&
        finite(knowledge.validation.wins) &&
        finite(knowledge.validation.losses) &&
        finite(knowledge.contradictionScore);
    if (!talliesFinite) {
        return { eligible: false, reasons: ['Evidence contains non-finite values.'] };
    }
    if (knowledge.schemaVersion !== SUPER_INTELLIGENCE_SCHEMA_VERSION) {
        reasons.push('Schema version mismatch.');
    }
    const discoveryTotal = knowledge.discovery.wins + knowledge.discovery.losses;
    const validationTotal = knowledge.validation.wins + knowledge.validation.losses;
    const total = discoveryTotal + validationTotal;
    if (total < PROMOTION_MIN_TOTAL_SAMPLES) reasons.push(`Only ${total} samples (needs ${PROMOTION_MIN_TOTAL_SAMPLES}).`);
    if (validationTotal < PROMOTION_MIN_VALIDATION_SAMPLES) {
        reasons.push(`Out-of-sample window has ${validationTotal} samples (needs ${PROMOTION_MIN_VALIDATION_SAMPLES}).`);
    }
    if (knowledge.contradictionScore > MAX_CONTRADICTION) {
        reasons.push(`Contradiction ${(knowledge.contradictionScore * 100).toFixed(0)}% exceeds budget.`);
    }
    const discoveryRate =
        discoveryTotal > 0 ? knowledge.discovery.wins / Math.max(1, knowledge.discovery.weighted || discoveryTotal) : null;
    const validationRate =
        validationTotal > 0 ? knowledge.validation.wins / Math.max(1, knowledge.validation.weighted || validationTotal) : null;
    if (MIN_STABILITY > 1 - Math.abs((discoveryRate ?? 0) - (validationRate ?? 0))) {
        // Rates diverge beyond the stability budget.
        if (discoveryRate !== null && validationRate !== null && 1 - Math.abs(discoveryRate - validationRate) < MIN_STABILITY) {
            reasons.push('Discovery/validation windows disagree.');
        }
    }
    if (reliabilityScore({ discovery: knowledge.discovery, validation: knowledge.validation, contradictionScore: knowledge.contradictionScore }) < 0.45) {
        reasons.push('Reliability below the decision threshold.');
    }
    if (knowledge.lastConfirmedAt !== null && at - knowledge.lastConfirmedAt > STALE_AFTER_MS) {
        reasons.push('Evidence is stale.');
    }
    return { eligible: reasons.length === 0, reasons };
};

export const promoteKnowledge = (knowledge: KnowledgeObject, at: number): void => {
    knowledge.promotion = 'promoted';
    knowledge.updatedAt = at;
};

export const demoteKnowledge = (knowledge: KnowledgeObject, at: number): void => {
    knowledge.promotion = 'demoted';
    knowledge.updatedAt = at;
};

export const retireKnowledge = (knowledge: KnowledgeObject, at: number): void => {
    knowledge.promotion = 'retired';
    knowledge.updatedAt = at;
};

/**
 * Continuous re-validation of promoted knowledge (document section 54):
 * deteriorating evidence demotes; dead evidence retires. History fields are
 * preserved on the object itself.
 */
export const reviewPromotedKnowledge = (knowledge: KnowledgeObject, at: number): 'demoted' | 'retired' | null => {
    if (knowledge.promotion !== 'promoted') return null;
    const validationTotal = knowledge.validation.wins + knowledge.validation.losses;
    const recentRate =
        knowledge.validation.weighted > 0 ? knowledge.validation.weightedWins / knowledge.validation.weighted : null;
    if (recentRate !== null && validationTotal >= PROMOTION_MIN_VALIDATION_SAMPLES && recentRate < 0.45) {
        demoteKnowledge(knowledge, at);
        return 'demoted';
    }
    const lastTouch = Math.max(knowledge.updatedAt, knowledge.lastChallengedAt ?? 0, knowledge.lastConfirmedAt ?? 0);
    if (at - lastTouch > STALE_AFTER_MS * 2) {
        retireKnowledge(knowledge, at);
        return 'retired';
    }
    return null;
};

export const describePromotionStatus = (status: PromotionStatus): string =>
    ({
        researching: 'under research',
        ready_for_promotion: 'ready for promotion',
        promoted: 'promoted',
        demoted: 'demoted',
        retired: 'retired',
    })[status];
