/**
 * Super Intelligence — promotion governance (document sections 52-54, 58).
 *
 * Learned / Researched ≠ Promoted ≠ Allowed to influence live decisions.
 * The gate is deliberately stricter than ordinary research: minimum total and
 * out-of-sample samples, stability, contradiction budget, freshness and
 * schema compatibility must ALL hold. Demotion/retirement preserve history —
 * nothing is silently deleted.
 */

import type { StrategyEconomicEvidence } from './sandbox/economic-evaluator';
import {
    ECONOMIC_EVIDENCE_STALE_AFTER_MS,
    ECONOMIC_MAX_DRAWDOWN_PER_SAMPLE,
    ECONOMIC_MIN_CONSERVATIVE_RETURN,
    ECONOMIC_MIN_POSITIVE_EV_SHARE,
    ECONOMIC_PROMOTION_MIN_SAMPLES,
    HIGH_RISK_ECONOMIC_MAX_DRAWDOWN_PER_SAMPLE,
    HIGH_RISK_ECONOMIC_MIN_CONSERVATIVE_RETURN,
    HIGH_RISK_ECONOMIC_MIN_POSITIVE_EV_SHARE,
    HIGH_RISK_ECONOMIC_PROMOTION_MIN_SAMPLES,
    MAX_CONTRADICTION,
    MIN_STABILITY,
    PROMOTION_MIN_TOTAL_SAMPLES,
    PROMOTION_MIN_VALIDATION_SAMPLES,
    reliabilityScore,
    STALE_AFTER_MS,
    wilsonLowerBound,
} from './evidence';
import type { KnowledgeObject, PromotionDecisionV2, PromotionStatus } from './models';
import { SUPER_INTELLIGENCE_SCHEMA_VERSION } from './types';

export interface PromotionGateResult {
    eligible: boolean;
    reasons: string[];
    decision?: PromotionDecisionV2;
}

export interface PromotionGateContext {
    economicEvidence?: StrategyEconomicEvidence | null;
    allowHighRiskContractInfluence: boolean;
}

export const getPromotionRiskTier = (knowledge: KnowledgeObject): 'standard' | 'higher_risk' => {
    if (knowledge.kind === 'over' && typeof knowledge.subject === 'number' && knowledge.subject >= 5) {
        return 'higher_risk';
    }
    if (knowledge.kind === 'under' && typeof knowledge.subject === 'number' && knowledge.subject <= 4) {
        return 'higher_risk';
    }
    return 'standard';
};

/** Pure evaluation of the strict promotion gate (document section 53). */
export const evaluatePromotionGate = (
    knowledge: KnowledgeObject,
    at: number,
    context: PromotionGateContext
): PromotionGateResult => {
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
    if (total < PROMOTION_MIN_TOTAL_SAMPLES)
        reasons.push(`Only ${total} samples (needs ${PROMOTION_MIN_TOTAL_SAMPLES}).`);
    if (validationTotal < PROMOTION_MIN_VALIDATION_SAMPLES) {
        reasons.push(
            `Out-of-sample window has ${validationTotal} samples (needs ${PROMOTION_MIN_VALIDATION_SAMPLES}).`
        );
    }
    if (knowledge.contradictionScore > MAX_CONTRADICTION) {
        reasons.push(`Contradiction ${(knowledge.contradictionScore * 100).toFixed(0)}% exceeds budget.`);
    }
    const discoveryRate =
        discoveryTotal > 0
            ? knowledge.discovery.wins / Math.max(1, knowledge.discovery.weighted || discoveryTotal)
            : null;
    const validationRate =
        validationTotal > 0
            ? knowledge.validation.wins / Math.max(1, knowledge.validation.weighted || validationTotal)
            : null;
    if (MIN_STABILITY > 1 - Math.abs((discoveryRate ?? 0) - (validationRate ?? 0))) {
        // Rates diverge beyond the stability budget.
        if (
            discoveryRate !== null &&
            validationRate !== null &&
            1 - Math.abs(discoveryRate - validationRate) < MIN_STABILITY
        ) {
            reasons.push('Discovery/validation windows disagree.');
        }
    }
    if (
        reliabilityScore({
            discovery: knowledge.discovery,
            validation: knowledge.validation,
            contradictionScore: knowledge.contradictionScore,
        }) < 0.45
    ) {
        reasons.push('Reliability below the decision threshold.');
    }
    if (knowledge.lastConfirmedAt !== null && at - knowledge.lastConfirmedAt > STALE_AFTER_MS) {
        reasons.push('Evidence is stale.');
    }
    const riskTier = getPromotionRiskTier(knowledge);
    if (riskTier === 'higher_risk' && !context.allowHighRiskContractInfluence) {
        reasons.push('Higher-risk contract influence is not enabled by the user.');
    }
    const economic = context.economicEvidence;
    let decision: PromotionDecisionV2 | undefined;
    if (!knowledge.economicStrategyId || !economic || economic.strategyId !== knowledge.economicStrategyId) {
        reasons.push('Current proposal-adjusted V2 evidence is missing.');
    } else {
        const minimumSamples =
            riskTier === 'higher_risk' ? HIGH_RISK_ECONOMIC_PROMOTION_MIN_SAMPLES : ECONOMIC_PROMOTION_MIN_SAMPLES;
        const minimumPositiveShare =
            riskTier === 'higher_risk' ? HIGH_RISK_ECONOMIC_MIN_POSITIVE_EV_SHARE : ECONOMIC_MIN_POSITIVE_EV_SHARE;
        const minimumConservativeReturn =
            riskTier === 'higher_risk' ? HIGH_RISK_ECONOMIC_MIN_CONSERVATIVE_RETURN : ECONOMIC_MIN_CONSERVATIVE_RETURN;
        const maximumDrawdownPerSample =
            riskTier === 'higher_risk' ? HIGH_RISK_ECONOMIC_MAX_DRAWDOWN_PER_SAMPLE : ECONOMIC_MAX_DRAWDOWN_PER_SAMPLE;
        const samples = economic.samples;
        const averageRealizedReturn = samples > 0 ? economic.normalizedReturn / samples : 0;
        const averageExpectedReturn = samples > 0 ? economic.expectedReturn / samples : 0;
        const positiveExpectedValueShare = samples > 0 ? economic.positiveExpectedValueSamples / samples : 0;
        const averagePayoutMultiple = samples > 0 ? economic.payoutMultipleTotal / samples : 0;
        const conservativeExpectedReturn = wilsonLowerBound(economic.wins, samples) * averagePayoutMultiple - 1;
        const maxDrawdownPerSample = samples > 0 ? economic.maxDrawdown / samples : Number.POSITIVE_INFINITY;

        if (samples < minimumSamples) reasons.push(`Only ${samples} exact proposal samples (needs ${minimumSamples}).`);
        if (averageRealizedReturn <= 0) reasons.push('Proposal-adjusted realized return is not positive.');
        if (averageExpectedReturn <= 0) reasons.push('Proposal-adjusted expected return is not positive.');
        if (positiveExpectedValueShare < minimumPositiveShare) {
            reasons.push('Too few exact proposal samples had positive expected value.');
        }
        if (conservativeExpectedReturn < minimumConservativeReturn) {
            reasons.push('Conservative proposal-adjusted expectancy is below the promotion threshold.');
        }
        if (maxDrawdownPerSample > maximumDrawdownPerSample) {
            reasons.push('Proposal-adjusted drawdown exceeds the promotion budget.');
        }
        if (at - economic.lastObservedAt > ECONOMIC_EVIDENCE_STALE_AFTER_MS) {
            reasons.push('Proposal-adjusted evidence is stale.');
        }
        decision = {
            version: 2,
            strategyId: economic.strategyId,
            decidedAt: at,
            riskTier,
            samples,
            averageRealizedReturn,
            averageExpectedReturn,
            conservativeExpectedReturn,
            positiveExpectedValueShare,
            maxDrawdownPerSample,
        };
    }
    return { eligible: reasons.length === 0, reasons, decision: reasons.length === 0 ? decision : undefined };
};

export const promoteKnowledge = (knowledge: KnowledgeObject, at: number, decision: PromotionDecisionV2): void => {
    knowledge.promotion = 'promoted';
    knowledge.promotionDecision = { ...decision };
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
    const lastTouch = Math.max(knowledge.updatedAt, knowledge.lastChallengedAt ?? 0, knowledge.lastConfirmedAt ?? 0);
    if (at - lastTouch > STALE_AFTER_MS * 2) {
        retireKnowledge(knowledge, at);
        return 'retired';
    }
    if (
        knowledge.promotionDecision?.version !== 2 ||
        at - knowledge.promotionDecision.decidedAt > ECONOMIC_EVIDENCE_STALE_AFTER_MS
    ) {
        demoteKnowledge(knowledge, at);
        return 'demoted';
    }
    const validationTotal = knowledge.validation.wins + knowledge.validation.losses;
    const recentRate =
        knowledge.validation.weighted > 0 ? knowledge.validation.weightedWins / knowledge.validation.weighted : null;
    if (recentRate !== null && validationTotal >= PROMOTION_MIN_VALIDATION_SAMPLES && recentRate < 0.45) {
        demoteKnowledge(knowledge, at);
        return 'demoted';
    }
    return null;
};

export const describePromotionStatus = (status: PromotionStatus): string =>
    ({
        researching: 'under research',
        requires_v2_revalidation: 'requires proposal-evidence revalidation',
        ready_for_promotion: 'ready for promotion',
        promoted: 'promoted',
        demoted: 'demoted',
        retired: 'retired',
    })[status];
