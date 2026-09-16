import { clamp, wilsonInterval } from '../engine/statistics';
import type {
    AssessmentStance,
    BucketOutcomeEntry,
    ConclusionTimelineEntry,
    DecisionSource,
    DecisionState,
    IntelligenceSnapshotFile,
    KnowledgeBucketData,
    MarketInsight,
    MarketKnowledgeData,
    SignalAssessment,
} from './types';
import { DECISION_POLICY } from './types';
import { INTELLIGENCE_SCHEMA_VERSION } from './types';

/**
 * Pattern memory: contextual relationships between the hierarchical market
 * environment and specific APD setups, per user and per market.
 *
 * Real (settled) and shadow (counterfactual) outcomes are stored with
 * distinct kinds so gating evidence never silently mixes financial results
 * with hypotheticals. Scoring uses recency-decayed Wilson lower bounds plus
 * split-half stability:
 *   repeated observation + sufficient sample + recent success + stability
 *     -> higher adaptive confidence
 *   previously strong but recently poor -> confidence reduced progressively
 *     (history is never erased immediately)
 */

const BUCKET_LOG_CAP = 150;
const OUTCOME_MAX_AGE_DAYS = DECISION_POLICY.staleDays;
const HALF_LIFE_DAYS = 7;
const MIN_BUCKET_EFFECTIVE_SAMPLE = DECISION_POLICY.minEffectiveSample;
const MARKET_READY_OUTCOMES = 25;
const DRIFT_MARGIN = DECISION_POLICY.cautionDeteriorationMargin;
const MAX_BUCKETS_PER_MARKET = 400;

export interface BucketScore {
    key: string;
    effectiveSample: number;
    weightedWinRate: number;
    recentWinRate: number;
    overallWinRate: number;
    stability: number;
    reliability: number;
    lastOutcomeAt: number;
    realCount: number;
    shadowCount: number;
    weightedRealSample: number;
}

const ageWeight = (timestamp: number, now: number): number => {
    const ageDays = Math.max(0, now - timestamp) / 86_400_000;
    return 0.5 ** (ageDays / HALF_LIFE_DAYS);
};

/**
 * Controlled-similarity retrieval (document section 10, level 2). Produces
 * progressively generalized variants of an exact bucket key by relaxing the
 * most granular segments first. The key shape is:
 *   h1:<dir>:<strength>|m5:<dir>|m1:<dir>:<momentum>:<volatility>|<setup>
 * Variants never cross market, contract family or barrier class — those are
 * part of `<setup>`/caller scoping — and order defines specificity.
 */
export const similarBucketKeys = (exactKey: string): string[] => {
    const segments = exactKey.split('|');
    if (segments.length < 4) return [];
    const [h1, m5, m1, setup] = segments;
    const m1Parts = m1.split(':');
    // Level 2a: drop 1M volatility granularity.
    // Level 2b: additionally drop 1M momentum granularity.
    // Level 2c: additionally drop 5M direction nuance (keep alignment-free).
    return [
        [h1, m5, [...m1Parts.slice(0, 3)].join(':'), setup].join('|'),
        [h1, m5, 'm1:any', setup].join('|'),
        ['h1:any', 'm5:any', 'm1:any', setup].join('|'),
    ];
};

export class KnowledgeEngine {
    private readonly markets = new Map<string, MarketKnowledgeData>();

    ensureMarket(symbol: string): MarketKnowledgeData {
        let market = this.markets.get(symbol);
        if (!market) {
            market = { updatedAt: Date.now(), buckets: {}, totalObservations: 0, totalOutcomes: 0 };
            this.markets.set(symbol, market);
        }
        return market;
    }

    removeMarket(symbol: string): void {
        this.markets.delete(symbol);
    }

    hasMarket(symbol: string): boolean {
        return this.markets.has(symbol);
    }

    recordObservation(symbol: string): void {
        this.ensureMarket(symbol).totalObservations += 1;
    }

    recordOutcome(
        symbol: string,
        bucketKey: string,
        win: boolean,
        occurredAt: number,
        kind: BucketOutcomeEntry['k']
    ): 'reinforced' | 'weakened' | 'neutral' | 'recorded' {
        const market = this.ensureMarket(symbol);
        const bucket: KnowledgeBucketData = market.buckets[bucketKey] || { outcomes: [] };
        const hadHistory = bucket.outcomes.length >= 6;
        bucket.outcomes.push({ t: occurredAt, w: win, k: kind });
        this.pruneBucket(bucket, Date.now());
        market.buckets[bucketKey] = bucket;
        market.totalOutcomes += 1;
        market.updatedAt = Date.now();
        this.enforceBucketLimit(market);

        if (!hadHistory || !this.isMarketReady(symbol)) return 'recorded';
        const score = this.scoreBucket(symbol, bucketKey, Date.now());
        if (!score) return 'recorded';
        if (score.recentWinRate < score.overallWinRate - DRIFT_MARGIN) return 'weakened';
        if (score.recentWinRate > score.overallWinRate + DRIFT_MARGIN) return 'reinforced';
        return 'neutral';
    }

    scoreBucket(symbol: string, key: string, now = Date.now()): BucketScore | null {
        const bucket = this.markets.get(symbol)?.buckets[key];
        if (!bucket?.outcomes.length) return null;
        const fresh = bucket.outcomes.filter(entry => now - entry.t <= OUTCOME_MAX_AGE_DAYS * 86_400_000);
        if (!fresh.length) return null;
        let weightTotal = 0;
        let weightedWins = 0;
        let realCount = 0;
        let shadowCount = 0;
        let weightedRealSample = 0;
        fresh.forEach(entry => {
            const weight = ageWeight(entry.t, now);
            weightTotal += weight;
            if (entry.w) weightedWins += weight;
            if (entry.k === 'real') {
                realCount += 1;
                weightedRealSample += weight;
            } else {
                shadowCount += 1;
            }
        });
        const ordered = [...fresh].sort((left, right) => left.t - right.t);
        const splitIndex = Math.floor(ordered.length / 2);
        const rateOf = (entries: typeof ordered): number =>
            entries.length ? entries.filter(entry => entry.w).length / entries.length : 0.5;
        const recentSlice = ordered.slice(splitIndex);
        const olderSlice = ordered.slice(0, splitIndex);
        const recentWinRate = rateOf(recentSlice);
        const olderWinRate = olderSlice.length ? rateOf(olderSlice) : recentWinRate;
        const stability = clamp(1 - Math.abs(recentWinRate - olderWinRate) * 2.2);
        const interval = wilsonInterval(Math.round(weightedWins * 100), Math.round(weightTotal * 100));
        const coverage = clamp(weightTotal / 30);
        const reliability = clamp(interval.lower * 0.45 + stability * 0.25 + coverage * 0.3);
        return {
            key,
            effectiveSample: weightTotal,
            weightedWinRate: weightTotal > 0 ? weightedWins / weightTotal : 0.5,
            recentWinRate,
            overallWinRate: rateOf(ordered),
            stability,
            reliability,
            lastOutcomeAt: ordered[ordered.length - 1].t,
            realCount,
            shadowCount,
            weightedRealSample,
        };
    }

    /**
     * Level-1 (exact) retrieval with explicit fallback reason.
     */
    getExactScore(symbol: string, bucketKey: string, now = Date.now()): BucketScore | null {
        return this.scoreBucket(symbol, bucketKey, now);
    }

    /**
     * Level-2 controlled similarity (document section 10): walk the
     * deterministic generalization ladder. The ladder never crosses market,
     * contract family or barrier class — those live in the setup segment —
     * and a broad weak match can never override strong exact evidence
     * because exact evidence is always consulted first.
     */
    getSimilarScore(
        symbol: string,
        exactKey: string,
        now = Date.now()
    ): { score: BucketScore; key: string; level: number } | null {
        const variants = similarBucketKeys(exactKey);
        const depth = Math.min(variants.length, Math.max(1, DECISION_POLICY.maxSimilarityDepth));
        for (let level = 0; level < depth; level += 1) {
            const score = this.scoreBucket(symbol, variants[level], now);
            if (score && score.effectiveSample >= MIN_BUCKET_EFFECTIVE_SAMPLE) {
                return { score, key: variants[level], level: level + 1 };
            }
        }
        return null;
    }

    /**
     * Centralized decision classifier (document sections 6/7/13/14). Pure and
     * deterministic over a mature score + market baseline.
     */
    classifyDecision(score: BucketScore, baseline: number, source: DecisionSource): SignalAssessment {
        const reasons: string[] = [];
        const p = DECISION_POLICY;
        const deteriorated =
            score.recentWinRate <= score.overallWinRate - p.avoidDeteriorationMargin &&
            score.recentWinRate <= baseline - p.avoidDeteriorationMargin &&
            score.overallWinRate >= baseline - p.cautionDeteriorationMargin;
        const canAvoid =
            score.effectiveSample >= p.avoidMinEffectiveSample &&
            score.realCount >= p.avoidMinRealOutcomes &&
            score.weightedRealSample >= p.avoidMinWeightedRealSample &&
            deteriorated;

        let state: DecisionState;
        if (canAvoid) {
            state = 'avoid';
            reasons.push(
                'Comparable contexts have repeatedly underperformed recently with sufficient mature evidence.'
            );
        } else if (
            score.recentWinRate >= baseline + p.supportOutperformanceMargin &&
            score.stability >= p.minStabilityForSupport
        ) {
            state = 'support';
            reasons.push('Similar contexts have remained consistently successful recently.');
        } else if (
            score.recentWinRate < score.overallWinRate - p.cautionDeteriorationMargin ||
            score.stability < p.minStabilityForSupport
        ) {
            state = 'caution';
            reasons.push('Similar contexts have weakened recently, but the evidence is not strong enough to block.');
        } else {
            state = 'neutral';
            reasons.push('Learned evidence exists here without material support or opposition.');
        }
        reasons.push(
            `Based on ${Math.max(1, Math.round(score.effectiveSample))} comparable outcomes (${score.realCount} real, ${score.shadowCount} shadow), ${source} match.`
        );
        const stance: AssessmentStance =
            state === 'support'
                ? 'supportive'
                : state === 'avoid'
                  ? 'cautionary'
                  : state === 'caution'
                    ? 'cautionary'
                    : 'neutral';
        return {
            stance,
            state,
            action:
                state === 'avoid'
                    ? 'skip_shadow'
                    : state === 'caution'
                      ? 'allow_marked'
                      : ('allow' as SignalAssessment['action']),
            source,
            reliability: state === 'avoid' ? score.reliability * 0.9 : score.reliability,
            sampleCount: Math.max(1, Math.round(score.effectiveSample)),
            recentWinRate: score.recentWinRate,
            overallWinRate: score.overallWinRate,
            baselineWinRate: baseline,
            reasons,
        };
    }

    marketBaseline(symbol: string): number | null {
        const market = this.markets.get(symbol);
        if (!market) return null;
        let wins = 0;
        let total = 0;
        Object.values(market.buckets).forEach(bucket =>
            bucket.outcomes.forEach(entry => {
                total += 1;
                if (entry.w) wins += 1;
            })
        );
        return total >= 10 ? wins / total : null;
    }

    isMarketReady(symbol: string): boolean {
        const market = this.markets.get(symbol);
        if (!market || market.totalOutcomes < MARKET_READY_OUTCOMES) return false;
        const now = Date.now();
        return Object.keys(market.buckets).some(key => {
            const score = this.scoreBucket(symbol, key, now);
            return Boolean(score && score.effectiveSample >= MIN_BUCKET_EFFECTIVE_SAMPLE);
        });
    }

    /**
     * Full assessment path used by Adaptive Decision Control: readiness gate →
     * exact retrieval → controlled similarity → centralized classification.
     * Returns an INSUFFICIENT evaluation (allow) whenever evidence cannot
     * support a decision, so the baseline APD always remains the fallback.
     */
    assessDecision(symbol: string, contextKey: string, setupKey: string, now = Date.now()): SignalAssessment {
        const insufficient = (reason: string): SignalAssessment => ({
            stance: 'neutral',
            state: 'insufficient',
            action: 'allow',
            source: 'none',
            reliability: 0,
            sampleCount: 0,
            recentWinRate: 0,
            overallWinRate: 0,
            baselineWinRate: this.marketBaseline(symbol) ?? 0,
            reasons: [reason],
        });
        if (!this.isMarketReady(symbol)) return insufficient('Not enough validated learning for this market yet.');
        const exactKey = `${contextKey}|${setupKey}`;
        const baseline = this.marketBaseline(symbol);
        const exact = this.getExactScore(symbol, exactKey, now);
        if (
            exact &&
            exact.effectiveSample >= MIN_BUCKET_EFFECTIVE_SAMPLE &&
            now - exact.lastOutcomeAt <= OUTCOME_MAX_AGE_DAYS * 86_400_000
        ) {
            if (!baseline) return insufficient('No reliable market baseline yet.');
            return this.classifyDecision(exact, baseline, 'exact');
        }
        const similar = this.getSimilarScore(symbol, exactKey, now);
        if (similar && !baseline) return insufficient('No reliable market baseline yet.');
        if (similar)
            return this.classifyDecision(
                similar.score,
                baseline!,
                (similar.source as DecisionSource) === 'exact' ? 'exact' : 'similar'
            );
        return insufficient('This exact context does not yet have enough trustworthy memory.');
    }

    buildInsights(symbol: string): Pick<MarketInsight, 'observations' | 'outcomes' | 'topRelationships'> & {
        bucketCount: number;
    } {
        const market = this.markets.get(symbol);
        const now = Date.now();
        const topRelationships = market
            ? Object.keys(market.buckets)
                  .map(key => this.scoreBucket(symbol, key, now))
                  .filter((score): score is BucketScore => Boolean(score && score.effectiveSample >= 4))
                  .sort((left, right) => right.reliability - left.reliability)
                  .slice(0, 5)
                  .map(score => ({
                      key: score.key,
                      summary: describeBucket(score.key),
                      sampleCount: Math.max(1, Math.round(score.effectiveSample)),
                      recentWinRate: score.recentWinRate,
                      overallWinRate: score.overallWinRate,
                      reliability: score.reliability,
                      stance: (score.recentWinRate < score.overallWinRate - DRIFT_MARGIN
                          ? 'cautionary'
                          : score.recentWinRate >= score.overallWinRate + DRIFT_MARGIN
                            ? 'supportive'
                            : 'neutral') as AssessmentStance,
                  }))
            : [];
        return {
            observations: market?.totalObservations ?? 0,
            outcomes: market?.totalOutcomes ?? 0,
            bucketCount: market ? Object.keys(market.buckets).length : 0,
            topRelationships,
        };
    }

    loadSnapshot(snapshot: IntelligenceSnapshotFile | null): boolean {
        this.markets.clear();
        if (!snapshot || snapshot.schemaVersion !== INTELLIGENCE_SCHEMA_VERSION) return false;
        Object.entries(snapshot.knowledge ?? {}).forEach(([symbol, data]) => {
            if (!data || typeof data !== 'object') return;
            const restored: MarketKnowledgeData = {
                updatedAt: Number(data.updatedAt) || Date.now(),
                buckets: {},
                totalObservations: Math.max(0, Math.floor(Number(data.totalObservations) || 0)),
                totalOutcomes: Math.max(0, Math.floor(Number(data.totalOutcomes) || 0)),
            };
            Object.entries(data.buckets ?? {}).forEach(([key, bucket]) => {
                if (!bucket || !Array.isArray(bucket.outcomes)) return;
                const outcomes: BucketOutcomeEntry[] = bucket.outcomes
                    .filter(entry => entry && Number.isFinite(entry.t) && typeof entry.w === 'boolean')
                    .slice(-BUCKET_LOG_CAP)
                    .map(entry => ({
                        t: Number(entry.t),
                        w: Boolean(entry.w),
                        k: entry.k === 'real' ? ('real' as const) : ('shadow' as const),
                    }));
                if (outcomes.length) restored.buckets[key] = { outcomes };
            });
            if (Object.keys(restored.buckets).length) this.markets.set(symbol, restored);
        });
        return true;
    }

    exportSnapshot(timelines: Record<string, ConclusionTimelineEntry[]>): IntelligenceSnapshotFile {
        const knowledge: Record<string, MarketKnowledgeData> = {};
        this.markets.forEach((market, symbol) => {
            knowledge[symbol] = {
                ...market,
                buckets: Object.fromEntries(
                    Object.entries(market.buckets).map(([key, bucket]) => [key, { outcomes: [...bucket.outcomes] }])
                ),
            };
        });
        return {
            schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
            savedAt: Date.now(),
            knowledge,
            timelines: Object.fromEntries(
                Object.entries(timelines).map(([symbol, entries]) => [symbol, entries.slice(-30)])
            ),
        };
    }

    clear(): void {
        this.markets.clear();
    }

    private pruneBucket(bucket: KnowledgeBucketData, now: number): void {
        const cutoff = now - OUTCOME_MAX_AGE_DAYS * 86_400_000;
        while (bucket.outcomes.length && bucket.outcomes[0].t < cutoff) bucket.outcomes.shift();
        while (bucket.outcomes.length > BUCKET_LOG_CAP) bucket.outcomes.shift();
    }

    private enforceBucketLimit(market: MarketKnowledgeData): void {
        const keys = Object.keys(market.buckets);
        if (keys.length <= MAX_BUCKETS_PER_MARKET) return;
        keys.map(key => ({ key, last: Math.max(...market.buckets[key].outcomes.map(entry => entry.t), 0) }))
            .sort((left, right) => left.last - right.last)
            .slice(0, keys.length - MAX_BUCKETS_PER_MARKET)
            .forEach(entry => delete market.buckets[entry.key]);
    }
}

/** Human-readable description of a stored relationship bucket key. */
export const describeBucket = (key: string): string => {
    // Key shape: "<h1>|<m5>|<m1>|<setup>" produced by the service.
    const segments = key.split('|');
    const h1 = segments[0] || 'unknown hourly';
    const m5 = segments[1] || 'unknown 5-minute';
    const m1 = segments[2] || 'unknown minute';
    const setup = segments[3] || 'unknown setup';
    return `${h1}, ${m5}, ${m1} — ${setup}`;
};
