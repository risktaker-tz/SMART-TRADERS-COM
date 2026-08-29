/**
 * Super Intelligence — hypothesis engine + innovation engine (document
 * sections 32-35, 56-57).
 *
 * Hypotheses arise ONLY from accumulated bucket evidence — the examples in
 * the specification are intent, never hardcoded rules. Every promising
 * hypothesis is then challenged (document section 35): temporal out-of-sample
 * validation decides supported vs rejected. Candidates never become live
 * behavior silently; only the promotion gate can move them.
 */

import type { APDPredictionKind } from '../types';
import { FAMILY_TRIGGER_FIELDS } from './decision-trace';
import {
    MIN_DISCOVERY_SAMPLES,
    MIN_STABILITY,
    PROMOTION_MIN_VALIDATION_SAMPLES,
    STALE_AFTER_MS,
    wilsonLowerBound,
} from './evidence';
import type { HypothesisRecord, StrategyCandidateRecord } from './models';
import { bucketKeyOf, type SpecialistRuntime } from './specialists';

export interface HypothesisSeed {
    symbol: string;
    loginId: string;
    kind: APDPredictionKind;
    contextKey: string;
    baselineSubject: number | 'family';
    candidateSubject: number | 'family';
    reason: string;
}

const marginFor = (samples: number): number => (samples >= 120 ? 0.08 : samples >= 60 ? 0.12 : 0.18);

/**
 * Scan one specialist's buckets for evidence-supported trigger-improvement
 * candidates: within a shared context, an alternative digit subject whose
 * Wilson lower bound beats the studied subject by a sample-size-aware margin.
 */
export const generateHypothesisSeeds = (
    specialist: SpecialistRuntime,
    symbol: string,
    loginId: string
): HypothesisSeed[] => {
    const seeds: HypothesisSeed[] = [];
    specialist.buckets.forEach(bucket => {
        if (bucket.subject === 'family') return;
        const total = bucket.recent.length;
        if (total < MIN_DISCOVERY_SAMPLES) return;
        const wins = bucket.recent.filter(entry => entry.win).length;
        const baselineBound = wilsonLowerBound(wins, total);
        specialist.buckets.forEach(sibling => {
            if (sibling.contextKey !== bucket.contextKey) return;
            if (sibling.subject === 'family' || sibling.subject === bucket.subject) return;
            const siblingTotal = sibling.recent.length;
            if (siblingTotal < MIN_DISCOVERY_SAMPLES) return;
            const siblingWins = sibling.recent.filter(entry => entry.win).length;
            const siblingBound = wilsonLowerBound(siblingWins, siblingTotal);
            if (siblingBound > baselineBound + marginFor(Math.min(total, siblingTotal))) {
                seeds.push({
                    symbol,
                    loginId,
                    kind: specialist.kind,
                    contextKey: bucket.contextKey,
                    baselineSubject: bucket.subject,
                    candidateSubject: sibling.subject,
                    reason:
                        `Alternative ${sibling.subject} outperformed ${bucket.subject} under ${bucket.contextKey} ` +
                        `(${Math.round((siblingWins / siblingTotal) * 100)}% vs ${Math.round((wins / total) * 100)}% over ${siblingTotal}/${total} samples).`,
                });
            }
        });
    });
    return seeds;
};

export const makeHypothesis = (seed: HypothesisSeed, at: number): HypothesisRecord => ({
    id: `hyp:${seed.symbol}:${seed.kind}:${Date.parse(seed.contextKey.replace(/\|/g, '-')) % 1_000_007}:${seed.candidateSubject}:${at}`,
    loginId: seed.loginId,
    symbol: seed.symbol,
    kind: seed.kind,
    proposedSubject: seed.candidateSubject,
    baselineSubject: seed.baselineSubject,
    contextKey: seed.contextKey,
    reason: seed.reason,
    status: 'testing',
    discoverySamples: 0,
    validationSamples: 0,
    validationWins: 0,
    createdAt: at,
    lastEvaluatedAt: null,
    resolvedAt: null,
});

/**
 * Challenge round: split each contributing bucket's recent outcomes into
 * discovery (before hypothesis creation) and validation (after). A hypothesis
 * is supported only when post-creation evidence independently confirms it.
 */
export const challengeHypothesis = (
    hypothesis: HypothesisRecord,
    specialist: SpecialistRuntime,
    at: number
): 'supported' | 'rejected' | null => {
    if (hypothesis.status === 'promoted' || hypothesis.status === 'retired') return null;
    const candidateBucket = specialist.buckets.get(bucketKeyOf(hypothesis.contextKey, hypothesis.proposedSubject));
    // The baseline arm may not exist yet (or was evicted) — absence simply
    // means the candidate must stand on its own validation evidence.
    if (!candidateBucket) return null;
    const baselineBucket = specialist.buckets.get(bucketKeyOf(hypothesis.contextKey, hypothesis.baselineSubject));

    const discovery = candidateBucket.recent.filter(entry => entry.at < hypothesis.createdAt);
    const validation = candidateBucket.recent.filter(entry => entry.at >= hypothesis.createdAt);
    const baselineValidation = baselineBucket
        ? baselineBucket.recent.filter(entry => entry.at >= hypothesis.createdAt)
        : [];

    // Freshness: untouched hypotheses go dormant instead of rotting in testing.
    const newestEntry = candidateBucket.recent[candidateBucket.recent.length - 1];
    if (!newestEntry || at - newestEntry.at > STALE_AFTER_MS) {
        if (hypothesis.status === 'testing') hypothesis.status = 'dormant';
        hypothesis.lastEvaluatedAt = at;
        return null;
    }

    hypothesis.discoverySamples = Math.max(hypothesis.discoverySamples, discovery.length);
    hypothesis.validationSamples = validation.length;
    hypothesis.validationWins = validation.filter(entry => entry.win).length;
    hypothesis.lastEvaluatedAt = at;

    if (validation.length < PROMOTION_MIN_VALIDATION_SAMPLES) return null;

    const validationRate = hypothesis.validationWins / validation.length;
    const baselineRate =
        baselineValidation.length >= PROMOTION_MIN_VALIDATION_SAMPLES / 2
            ? baselineValidation.filter(entry => entry.win).length / baselineValidation.length
            : null;

    // Split-half stability of the validation window itself.
    const half = Math.floor(validation.length / 2);
    const firstHalf = validation.slice(0, half);
    const secondHalf = validation.slice(half);
    const rateOf = (window: typeof validation): number | null =>
        window.length ? window.filter(entry => entry.win).length / window.length : null;
    const stability =
        firstHalf.length && secondHalf.length ? 1 - Math.abs((rateOf(firstHalf) ?? 0) - (rateOf(secondHalf) ?? 0)) : 0;

    const beatsBaseline = baselineRate === null || validationRate > baselineRate;
    if (
        wilsonLowerBound(hypothesis.validationWins, validation.length) >= 0.5 &&
        stability >= MIN_STABILITY &&
        beatsBaseline
    ) {
        hypothesis.status = 'supported';
        hypothesis.resolvedAt = at;
        return 'supported';
    }
    hypothesis.status = 'rejected';
    hypothesis.resolvedAt = at;
    return 'rejected';
};

/**
 * Innovation Engine (document section 56): propose bounded declarative
 * strategy candidates from existing hypothesis/evidence structure. Output is
 * data describing a research idea — never executable logic — and everything
 * it proposes can only ever be exercised inside the virtual sandbox.
 */
export const generateStrategyCandidates = (
    hypotheses: HypothesisRecord[],
    loginId: string,
    at: number,
    existingIds: Set<string>
): StrategyCandidateRecord[] => {
    const candidates: StrategyCandidateRecord[] = [];
    const supported = hypotheses.filter(record => record.status === 'supported');
    const grouped = new Map<string, HypothesisRecord[]>();
    supported.forEach(record => {
        const groupKey = `${record.symbol}|${record.kind}`;
        const group = grouped.get(groupKey) ?? [];
        group.push(record);
        grouped.set(groupKey, group);
    });
    grouped.forEach((group, groupKey) => {
        const [symbol, kind] = groupKey.split('|') as [string, APDPredictionKind];
        const field = FAMILY_TRIGGER_FIELDS[kind];
        if (!field.hasDigitField) return;
        const dominant = [...group].sort(
            (left, right) =>
                right.validationWins / Math.max(1, right.validationSamples) -
                left.validationWins / Math.max(1, left.validationSamples)
        )[0];
        const id = `strategy:${symbol}:${kind}:${dominant.proposedSubject}`;
        if (existingIds.has(id)) return;
        candidates.push({
            id,
            loginId,
            symbol,
            kind,
            origin: 'innovation',
            proposedSubject: dominant.proposedSubject,
            policyVariant: 'flat_virtual_stake',
            hypothesisIds: group.map(record => record.id),
            virtualTrades: 0,
            virtualWins: 0,
            virtualReturn: 0,
            virtualPeakReturn: 0,
            maxDrawdown: 0,
            status: 'candidate',
            createdAt: at,
            updatedAt: at,
            explanation: `Innovation candidate: favour subject ${String(dominant.proposedSubject)} for ${kind} on ${symbol}, supported by ${group.length} validated relationship(s).`,
        });
    });
    return candidates;
};
