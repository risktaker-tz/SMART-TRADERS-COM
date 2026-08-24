import { clamp, wilsonInterval } from '../engine/statistics';
import { bucketKeyFor } from './features';
import type {
    AssessmentStance,
    FeatureSnapshot,
    IntelligenceSnapshotV1,
    KnowledgeBucket,
    MarketInsight,
    MarketKnowledge,
    SignalAssessment,
} from './types';
import { INTELLIGENCE_SCHEMA_VERSION } from './types';

/**
 * Statistical learning core. Evidence is stored as bounded outcome logs per
 * discretized context bucket and scored with recency-decayed Wilson lower
 * bounds plus split-half stability so that:
 *   long-term stable evidence + recent confirmation -> stronger confidence
 *   old evidence + deteriorating recent behaviour  -> reduced confidence
 */

const BUCKET_LOG_CAP = 120;
const OUTCOME_MAX_AGE_DAYS = 14;
const HALF_LIFE_DAYS = 7;
const STALE_DAYS = 10;
const MIN_BUCKET_EFFECTIVE_SAMPLE = 8;
const MARKET_READY_OUTCOMES = 25;
const DRIFT_MARGIN = 0.12;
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
}

const ageWeight = (timestamp: number, now: number): number => {
    const ageDays = Math.max(0, now - timestamp) / 86_400_000;
    return 0.5 ** (ageDays / HALF_LIFE_DAYS);
};

export class KnowledgeEngine {
    private readonly markets = new Map<string, MarketKnowledge>();

    getMarketCount(): number {
        return this.markets.size;
    }

    hasMarket(symbol: string): boolean {
        return this.markets.has(symbol);
    }

    ensureMarket(symbol: string): MarketKnowledge {
        let market = this.markets.get(symbol);
        if (!market) {
            market = {
                updatedAt: Date.now(),
                buckets: {},
                totalObservations: 0,
                totalOutcomes: 0,
                dataQualityIssues: 0,
            };
            this.markets.set(symbol, market);
        }
        return market;
    }

    removeMarket(symbol: string): void {
        this.markets.delete(symbol);
    }

    recordObservation(symbol: string): void {
        this.ensureMarket(symbol).totalObservations += 1;
    }

    recordOutcome(
        symbol: string,
        kind: string,
        barrier: number | null,
        features: FeatureSnapshot,
        win: boolean,
        occurredAt: number
    ): void {
        const market = this.ensureMarket(symbol);
        const key = bucketKeyFor(kind, barrier, features);
        const bucket: KnowledgeBucket = market.buckets[key] || { outcomes: [] };
        bucket.outcomes.push({ t: occurredAt, e: occurredAt, w: win });
        this.pruneBucket(bucket, Date.now());
        market.buckets[key] = bucket;
        market.totalOutcomes += 1;
        market.updatedAt = Date.now();
        this.enforceBucketLimit(market);
    }

    /** Restore persisted knowledge; incompatible schema versions are rejected. */
    loadSnapshot(snapshot: IntelligenceSnapshotV1 | null): boolean {
        this.markets.clear();
        if (!snapshot || snapshot.schemaVersion !== INTELLIGENCE_SCHEMA_VERSION) return false;
        Object.entries(snapshot.markets || {}).forEach(([symbol, market]) => {
            if (!market || typeof market !== 'object') return;
            const restored: MarketKnowledge = {
                updatedAt: Number(market.updatedAt) || Date.now(),
                buckets: {},
                totalObservations: Math.max(0, Math.floor(Number(market.totalObservations) || 0)),
                totalOutcomes: Math.max(0, Math.floor(Number(market.totalOutcomes) || 0)),
                dataQualityIssues: Math.max(0, Math.floor(Number(market.dataQualityIssues) || 0)),
            };
            Object.entries(market.buckets || {}).forEach(([key, bucket]) => {
                if (!bucket || !Array.isArray(bucket.outcomes)) return;
                const outcomes = bucket.outcomes
                    .filter(entry => entry && Number.isFinite(entry.t) && typeof entry.w === 'boolean')
                    .slice(-BUCKET_LOG_CAP)
                    .map(entry => ({ t: Number(entry.t), e: Number(entry.e ?? entry.t), w: Boolean(entry.w) }));
                if (outcomes.length) restored.buckets[key] = { outcomes };
            });
            if (Object.keys(restored.buckets).length) this.markets.set(symbol, restored);
        });
        return true;
    }

    exportSnapshot(): IntelligenceSnapshotV1 {
        const markets: Record<string, MarketKnowledge> = {};
        this.markets.forEach((market, symbol) => {
            markets[symbol] = {
                ...market,
                buckets: Object.fromEntries(
                    Object.entries(market.buckets).map(([key, bucket]) => [key, { outcomes: [...bucket.outcomes] }])
                ),
            };
        });
        return { schemaVersion: INTELLIGENCE_SCHEMA_VERSION, savedAt: Date.now(), markets };
    }

    clear(): void {
        this.markets.clear();
    }

    scoreBucket(symbol: string, key: string, now = Date.now()): BucketScore | null {
        const market = this.markets.get(symbol);
        const bucket = market?.buckets[key];
        if (!bucket || !bucket.outcomes.length) return null;
        const fresh = bucket.outcomes.filter(entry => now - entry.t <= OUTCOME_MAX_AGE_DAYS * 86_400_000);
        if (!fresh.length) return null;
        let weightTotal = 0;
        let weightedWins = 0;
        fresh.forEach(entry => {
            const weight = ageWeight(entry.t, now);
            weightTotal += weight;
            if (entry.w) weightedWins += weight;
        });
        const ordered = [...fresh].sort((left, right) => left.t - right.t);
        const splitIndex = Math.floor(ordered.length / 2);
        const recentSlice = ordered.slice(splitIndex);
        const olderSlice = ordered.slice(0, splitIndex);
        const rateOf = (entries: typeof ordered) =>
            entries.length ? entries.filter(entry => entry.w).length / entries.length : 0.5;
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
            lastOutcomeAt: ordered.at(-1)!.t,
        };
    }

    totalOutcomesFor(symbol: string): number {
        return this.markets.get(symbol)?.totalOutcomes ?? 0;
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
     * Explainable assessment for one signal. Returns neutral unless there is
     * enough validated evidence; cautionary only when a previously useful
     * condition has demonstrably stopped performing recently.
     */
    assess(
        symbol: string,
        kind: string,
        barrier: number | null,
        features: FeatureSnapshot,
        now = Date.now()
    ): SignalAssessment | null {
        if (!this.isMarketReady(symbol)) return null;
        const key = bucketKeyFor(kind, barrier, features);
        const score = this.scoreBucket(symbol, key, now);
        const baseline = this.marketBaseline(symbol);
        if (!score || !baseline) return null;
        if (score.effectiveSample < MIN_BUCKET_EFFECTIVE_SAMPLE) return null;
        if (now - score.lastOutcomeAt > STALE_DAYS * 86_400_000) return null;

        const reasons: string[] = [];
        let stance: AssessmentStance = 'neutral';
        let reliability = score.reliability;

        if (
            score.recentWinRate < score.overallWinRate - DRIFT_MARGIN &&
            score.recentWinRate < baseline &&
            score.overallWinRate >= baseline
        ) {
            stance = 'cautionary';
            reliability *= 0.6;
            reasons.push(
                'This setup performed consistently in the past but its recent results weakened, so adaptive confidence was reduced.'
            );
        } else if (score.recentWinRate >= baseline + DRIFT_MARGIN && score.stability >= 0.5) {
            stance = 'supportive';
            reasons.push('This setup has recently performed more consistently than usual for this market.');
        } else {
            reasons.push('Learned evidence exists for this setup but it does not justify changing execution.');
        }
        reasons.push(`Based on ${Math.max(1, Math.round(score.effectiveSample))} comparable historical outcomes.`);

        return {
            stance,
            reliability,
            sampleCount: Math.max(1, Math.round(score.effectiveSample)),
            recentWinRate: score.recentWinRate,
            overallWinRate: score.overallWinRate,
            baselineWinRate: baseline,
            reasons,
        };
    }

    buildInsights(symbol: string, status: MarketInsight['status'], tickCount: number): MarketInsight {
        const market = this.markets.get(symbol);
        const now = Date.now();
        const topBuckets = market
            ? Object.keys(market.buckets)
                  .map(key => this.scoreBucket(symbol, key, now))
                  .filter((score): score is BucketScore => Boolean(score && score.effectiveSample >= 4))
                  .sort((left, right) => right.reliability - left.reliability)
                  .slice(0, 5)
                  .map(score => ({
                      key: score.key,
                      summary: describeBucketKey(score.key),
                      sampleCount: Math.max(1, Math.round(score.effectiveSample)),
                      recentWinRate: score.recentWinRate,
                      overallWinRate: score.overallWinRate,
                      reliability: score.reliability,
                      stance:
                          score.recentWinRate < score.overallWinRate - DRIFT_MARGIN
                              ? ('cautionary' as AssessmentStance)
                              : score.recentWinRate >= score.overallWinRate + DRIFT_MARGIN
                                ? ('supportive' as AssessmentStance)
                                : ('neutral' as AssessmentStance),
                  }))
            : [];
        return {
            symbol,
            status,
            observationCount: market?.totalObservations ?? 0,
            resolvedOutcomeCount: market?.totalOutcomes ?? 0,
            tickCount,
            bucketCount: market ? Object.keys(market.buckets).length : 0,
            topBuckets,
        };
    }

    private pruneBucket(bucket: KnowledgeBucket, now: number): void {
        const cutoff = now - OUTCOME_MAX_AGE_DAYS * 86_400_000;
        while (bucket.outcomes.length && bucket.outcomes[0].t < cutoff) bucket.outcomes.shift();
        while (bucket.outcomes.length > BUCKET_LOG_CAP) bucket.outcomes.shift();
    }

    private enforceBucketLimit(market: MarketKnowledge): void {
        const keys = Object.keys(market.buckets);
        if (keys.length <= MAX_BUCKETS_PER_MARKET) return;
        keys.map(key => ({ key, last: Math.max(...market.buckets[key].outcomes.map(entry => entry.t), 0) }))
            .sort((left, right) => left.last - right.last)
            .slice(0, keys.length - MAX_BUCKETS_PER_MARKET)
            .forEach(entry => delete market.buckets[entry.key]);
    }
}

export const describeBucketKey = (key: string): string => {
    const parts = key.split('|');
    const [kind, barrier, regime, strength, momentum, volatility, candleDirection] = parts;
    const regimeText =
        regime === 'trend_up' ? 'upward trend' : regime === 'trend_down' ? 'downward trend' : 'ranging market';
    const strengthText = strength === 'strong' ? 'strong' : 'weak';
    const momentumText =
        momentum === 'oversold'
            ? 'oversold momentum'
            : momentum === 'overbought'
              ? 'overbought momentum'
              : 'neutral momentum';
    const volatilityText =
        volatility === 'high' ? 'higher volatility' : volatility === 'low' ? 'quieter conditions' : 'normal volatility';
    const directionText = candleDirection === 'up' ? 'bullish' : candleDirection === 'down' ? 'bearish' : 'flat';
    const barrierText = barrier === 'x' || barrier === undefined ? '' : ` ${barrier}`;
    return `${capitalise(kind)}${barrierText} during a ${strengthText} ${regimeText}, ${momentumText}, ${volatilityText}, last 1-minute candle ${directionText}`;
};

const capitalise = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);
