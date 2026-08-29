/**
 * Super Intelligence — decision influence (document sections 48/49/78/79).
 *
 * Evaluates an ALREADY-QUALIFIED APD signal after the existing adaptive
 * intelligence layer has spoken. Deterministic ladder:
 *   promoted exact-context knowledge → promoted hierarchy-prefix knowledge →
 *   insufficient. Only PROMOTED knowledge can speak; weak or immature
 *   evidence always falls back to baseline behaviour.
 *
 * Trigger recommendations are structurally impossible for Even/Odd and are
 * range-checked against the contract-semantic table before being produced.
 */

import type { APDPredictionKind, APDSignal } from '../types';
import { FAMILY_TRIGGER_FIELDS } from './decision-trace';
import {
    AVOID_MIN_RECENT_LOSSES,
    AVOID_MIN_RECENT_RATE,
    ECONOMIC_EVIDENCE_STALE_AFTER_MS,
    MIN_RECENT_SAMPLES,
    SUPPORT_MIN_RECENT_RATE,
    SUPPORT_MIN_RECENT_WINS,
} from './evidence';
import type { KnowledgeObject, SuperRecommendation, TriggerRecommendation } from './models';
import type { SpecialistRuntime } from './specialists';
import { SUPER_INTELLIGENCE_SCHEMA_VERSION } from './types';

const RECO_RELIABILITY_THRESHOLD = 0.55;
const EDGE_BARRIER_RELIABILITY_THRESHOLD = 0.7;
const EDGE_BARRIER_MIN_OUTCOMES = 50;

export interface InfluenceInput {
    signal: APDSignal;
    contextKey: string;
    specialist: SpecialistRuntime | undefined;
    knowledge: KnowledgeObject[];
    allowHighRiskContractInfluence: boolean;
    isUserEnabledTarget: (kind: APDPredictionKind, barrier: number | null) => boolean;
}

/** Exact → relaxed-prefix retrieval over promoted knowledge only. */
export const findPromotedKnowledge = (
    knowledge: KnowledgeObject[],
    symbol: string,
    kind: APDPredictionKind,
    contextKey: string
): KnowledgeObject[] => {
    const now = Date.now();
    return (
        knowledge
            .filter(
                record =>
                    record.symbol === symbol &&
                    record.kind === kind &&
                    record.promotion === 'promoted' &&
                    record.promotionDecision?.version === 2 &&
                    now - record.promotionDecision.decidedAt <= ECONOMIC_EVIDENCE_STALE_AFTER_MS
            )
            .filter(record => record.schemaVersion === SUPER_INTELLIGENCE_SCHEMA_VERSION)
            .sort((left, right) => matchScore(right.contextKey, contextKey) - matchScore(left.contextKey, contextKey))
            // At least the top-level regime segment must match — otherwise the
            // knowledge simply does not speak for this context.
            .filter(record => matchScore(record.contextKey, contextKey) > 0)
    );
};

const SEGMENTS = 5; // d1|h4|h1|m5|m1

/** Hierarchy prefix similarity: how many leading segments match. */
export const matchScore = (candidateKey: string, liveKey: string): number => {
    const candidate = candidateKey.split('|');
    const live = liveKey.split('|');
    let score = 0;
    while (score < SEGMENTS && candidate[score] === live[score]) score += 1;
    return score;
};

const recentStats = (specialist: SpecialistRuntime | undefined, contextKey: string, subject: number | 'family') => {
    const bucket = specialist?.buckets.get(`${contextKey}::${subject}`);
    if (!bucket) return null;
    const recent = bucket.recent.slice(-MIN_RECENT_SAMPLES * 2);
    const wins = recent.filter(entry => entry.win).length;
    return { samples: recent.length, wins, rate: recent.length ? wins / recent.length : 0 };
};

/**
 * Produce the Super Intelligence recommendation for a qualified opportunity.
 * Returns null whenever the layer may not or cannot speak — the caller then
 * continues unchanged baseline execution.
 */
export const classifyInfluence = (input: InfluenceInput): SuperRecommendation | null => {
    const { signal, contextKey, specialist, knowledge } = input;
    if (!knowledge.length || !specialist) return null;
    const kind = signal.target.kind as APDPredictionKind;
    const matches = findPromotedKnowledge(knowledge, signal.market, kind, contextKey);
    if (!matches.length) return null;
    const primary = matches[0];

    // The subject this knowledge speaks about; family-level knowledge falls back to the proposed barrier.
    const subject = primary.subject === 'family' ? Number(signal.target.barrier ?? NaN) : primary.subject;
    if (!Number.isFinite(subject)) return null;

    const stats = recentStats(specialist, primary.contextKey, primary.subject);
    const lifetimeTotal =
        primary.validation.wins + primary.validation.losses + primary.discovery.wins + primary.discovery.losses;
    const reasons = [
        `Promoted knowledge ${primary.id}: ${Math.round(
            ((primary.validation.wins + primary.discovery.wins) / Math.max(1, lifetimeTotal)) * 100
        )}% lifetime across ${lifetimeTotal} outcomes.`,
    ];

    if (stats && stats.samples >= MIN_RECENT_SAMPLES) {
        const losses = stats.samples - stats.wins;
        if (losses >= AVOID_MIN_RECENT_LOSSES && losses / stats.samples >= AVOID_MIN_RECENT_RATE) {
            return {
                action: 'avoid_shadow',
                state: 'avoid',
                reasons: [
                    ...reasons,
                    `Recent context performance ${stats.wins}W/${losses}L is below the avoid threshold.`,
                ],
                reliability: reliabilityOf(primary),
                sampleCount: stats.samples,
            };
        }
    }

    if (
        stats &&
        stats.samples >= MIN_RECENT_SAMPLES &&
        stats.rate >= SUPPORT_MIN_RECENT_RATE &&
        stats.wins >= SUPPORT_MIN_RECENT_WINS
    ) {
        const trigger = triggerRecommendation(
            signal,
            primary,
            reasons,
            input.allowHighRiskContractInfluence,
            input.isUserEnabledTarget
        );
        if (trigger) {
            return {
                action: 'recommend_trigger',
                state: 'support',
                reasons,
                reliability: reliabilityOf(primary),
                sampleCount: stats.samples,
                trigger,
            };
        }
        return {
            action: 'allow',
            state: 'support',
            reasons,
            reliability: reliabilityOf(primary),
            sampleCount: stats.samples,
        };
    }

    if (
        (primary.contradictionScore > 0.25 || (stats && stats.rate < 0.5)) &&
        stats &&
        stats.samples >= MIN_RECENT_SAMPLES
    ) {
        return {
            action: 'allow',
            state: 'caution',
            reasons: [...reasons, 'Mixed recent evidence — proceeding under caution.'],
            reliability: reliabilityOf(primary),
            sampleCount: stats.samples,
        };
    }

    return {
        action: 'allow',
        state: 'neutral',
        reasons,
        reliability: reliabilityOf(primary),
        sampleCount: stats?.samples ?? 0,
    };
};

const reliabilityOf = (knowledge: KnowledgeObject): number => {
    const total =
        knowledge.validation.wins + knowledge.validation.losses + knowledge.discovery.wins + knowledge.discovery.losses;
    const weighted = knowledge.discovery.weighted + knowledge.validation.weighted;
    if (weighted <= 0 || total === 0) return 0;
    const wins = knowledge.discovery.weightedWins + knowledge.validation.weightedWins;
    return Math.max(0, Math.min(1, wins / weighted));
};

/**
 * Same-family, valid-range trigger recommendation. Even/Odd return null by
 * construction (no digit field exists to recommend).
 */
export const triggerRecommendation = (
    signal: APDSignal,
    knowledge: KnowledgeObject,
    reasons: string[],
    allowHighRiskContractInfluence: boolean,
    isUserEnabledTarget: (kind: APDPredictionKind, barrier: number | null) => boolean
): TriggerRecommendation | null => {
    const field = FAMILY_TRIGGER_FIELDS[signal.target.kind];
    const originalBarrier = Number(signal.target.barrier);
    if (!field.hasDigitField || !field.validRange || !Number.isFinite(originalBarrier)) return null;
    const recommended = knowledge.subject;
    if (typeof recommended !== 'number') return null;
    if (!field.validRange.includes(recommended)) return null;
    if (recommended === originalBarrier) return null;
    if (!isUserEnabledTarget(signal.target.kind, recommended)) return null;
    const reliability = reliabilityOf(knowledge);
    const outcomes =
        knowledge.validation.wins + knowledge.validation.losses + knowledge.discovery.wins + knowledge.discovery.losses;
    const isHigherRisk =
        (signal.target.kind === 'over' && recommended >= 5) || (signal.target.kind === 'under' && recommended <= 4);
    if (isHigherRisk && !allowHighRiskContractInfluence) return null;
    if (
        isHigherRisk
            ? reliability < EDGE_BARRIER_RELIABILITY_THRESHOLD || outcomes < EDGE_BARRIER_MIN_OUTCOMES
            : reliability < RECO_RELIABILITY_THRESHOLD
    ) {
        return null;
    }
    reasons.push(
        `Recommending ${field.contractType} barrier ${recommended} instead of ${originalBarrier} — same contract family.`
    );
    return {
        kind: signal.target.kind,
        originalBarrier,
        recommendedBarrier: recommended,
        knowledgeId: knowledge.id,
    };
};
