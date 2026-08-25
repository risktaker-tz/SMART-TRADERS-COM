import { clamp } from '../engine/statistics';
import type {
    DiffersBehaviourAggregate,
    DiffersDigitDistribution,
    DiffersExperience,
    DiffersMarketMemory,
    DiffersMemoryFile,
    SignalAssessment,
} from './types';
import { DIFFERS_POLICY, DIFFERS_SCHEMA_VERSION } from './types';

/**
 * Differs Adapter — a strictly isolated intelligence module dedicated to
 * Differs contracts (document sections 4-15, 29-30).
 *
 * It reuses the shared intelligence infrastructure (hierarchy context, market
 * workers, persistence, decision-state vocabulary) but keeps its learned
 * datasets, behaviour keys and thresholds fully separate from Over/Under
 * intelligence. Positive and negative evidence compete inside bounded
 * behavioural aggregates; a single win or loss can never become a permanent
 * label, and AVOID requires mature, recent, dominant negative evidence.
 */

const RECORDS_PER_MARKET_CAP = 200;
const TOP_THREE_CONCENTRATED = 0.45;

export interface DigitWindowInput {
    sequence: number[];
    counts: number[];
    sampleSize: number;
    predictionDigit: number;
}

/** Exact digit 0-9 percentage distribution over the captured window. */
export const computeDigitDistribution = ({
    counts,
    sampleSize,
    predictionDigit,
}: Omit<DigitWindowInput, 'sequence'>): DiffersDigitDistribution => {
    const safeSample = Math.max(0, sampleSize);
    const counts10 = Array.from({ length: 10 }, (_, digit) => Math.max(0, counts[digit] ?? 0));
    const percentages = counts10.map(count => (safeSample > 0 ? Math.round((count / safeSample) * 1000) / 10 : 0));
    const predictionCount = counts10[predictionDigit] ?? 0;
    const predictionDigitPct = safeSample > 0 ? Math.round((predictionCount / safeSample) * 1000) / 10 : 0;
    const nonPredictionCount = safeSample - predictionCount;
    const nonPredictionPct = safeSample > 0 ? Math.round((nonPredictionCount / safeSample) * 1000) / 10 : 0;
    const predictionBand: DiffersDigitDistribution['predictionBand'] =
        predictionDigitPct < DIFFERS_POLICY.rarePredPct
            ? 'rare'
            : predictionDigitPct > DIFFERS_POLICY.frequentPredPct
              ? 'frequent'
              : 'normal';
    return { percentages, sampleSize: safeSample, predictionDigitPct, nonPredictionPct, predictionBand };
};

export const maxRepeatRun = (sequence: number[]): number => {
    let best = 0;
    let run = 0;
    let previous = -1;
    sequence.forEach(digit => {
        run = digit === previous ? run + 1 : 1;
        previous = digit;
        best = Math.max(best, run);
    });
    return best;
};

export const topThreeShare = (counts: number[], sampleSize: number): number => {
    if (sampleSize <= 0) return 0;
    const sorted = [...counts].sort((left, right) => right - left);
    return Math.round(((sorted[0] + sorted[1] + sorted[2]) / sampleSize) * 100) / 100;
};

/**
 * Behavioural similarity key (document sections 7-8): digits may differ while
 * statistical behaviour remains similar. Deterministic and version-stable.
 */
export const buildBehaviourKey = (
    setupKey: string,
    hierarchyKey: string,
    distribution: DiffersDigitDistribution,
    concentrated: boolean
): string => {
    const hierarchySegments = hierarchyKey.split('|');
    const h1 = hierarchySegments[0] ?? 'h1:forming';
    const m5 = hierarchySegments[1] ?? 'm5:forming';
    const m1Segments = (hierarchySegments[2] ?? 'm1:forming').split(':');
    const m1Momentum = m1Segments[2] ?? 'forming';
    const volatility = m1Segments[3] ?? 'forming';
    return [
        setupKey,
        h1,
        m5,
        `mom:${m1Momentum}`,
        `vol:${volatility}`,
        `pred:${distribution.predictionBand}`,
        concentrated ? 'dist:concentrated' : 'dist:spread',
    ].join('|');
};

export interface DiffersDecisionInput {
    aggregate: DiffersBehaviourAggregate | null;
    now: number;
    /** Recent shadow outcomes for this behaviour key (self-correction, §28). */
    shadowRecent?: { wins: number; losses: number };
}

/**
 * Deterministic Differs decision classifier (document sections 22-24):
 * positive and negative evidence compete through the recent window; maturity
 * gates everything; INSUFFICIENT always falls back to baseline APD.
 * Self-correction (§28): if recent shadow outcomes prove past AVOID decisions
 * wrong, an otherwise-eligible AVOID is downgraded to CAUTION.
 */
export const classifyDiffersDecision = ({ aggregate, now, shadowRecent }: DiffersDecisionInput): SignalAssessment => {
    const insufficient = (reason: string): SignalAssessment => ({
        stance: 'neutral',
        state: 'insufficient',
        action: 'allow',
        source: 'none' as const,
        reliability: 0,
        sampleCount: 0,
        recentWinRate: 0,
        overallWinRate: 0,
        baselineWinRate: 0,
        reasons: [reason],
    });
    if (!aggregate || aggregate.samples < DIFFERS_POLICY.minSamples) {
        return insufficient('The Differs Adapter is still building enough evidence for this context.');
    }
    const ageDays = (now - aggregate.lastAt) / 86_400_000;
    if (ageDays > DIFFERS_POLICY.staleDays) {
        return insufficient('Comparable Differs experience exists but is too old to drive decisions.');
    }

    const recentTotal = aggregate.recentWins + aggregate.recentLosses;
    const recentLossRate = recentTotal > 0 ? aggregate.recentLosses / recentTotal : 0;
    const recentWinRate = recentTotal > 0 ? aggregate.recentWins / recentTotal : 0;
    const overallWinRate = aggregate.samples > 0 ? aggregate.wins / aggregate.samples : 0.5;
    const shadowTotal = shadowRecent ? shadowRecent.wins + shadowRecent.losses : 0;
    const shadowWinRate = shadowTotal > 0 && shadowRecent ? shadowRecent.wins / shadowTotal : 0;
    // Self-correction: past AVOIDs were wrong often enough to soften the gate.
    const avoidDiscredited = shadowTotal >= 3 && shadowWinRate >= 0.7;

    const reasons: string[] = [];
    let state: SignalAssessment['state'];
    let stance: SignalAssessment['stance'] = 'neutral';
    let action: SignalAssessment['action'] = 'allow';
    let reliability = clamp(0.3 + 0.07 * Math.min(10, aggregate.samples));

    if (
        aggregate.recentLosses >= DIFFERS_POLICY.avoidMinLosses &&
        recentTotal >= DIFFERS_POLICY.minSamples / 2 &&
        recentLossRate >= DIFFERS_POLICY.avoidLossRate &&
        !avoidDiscredited
    ) {
        state = 'avoid';
        stance = 'cautionary';
        action = 'skip_shadow';
        reliability *= 0.9;
        reasons.push(
            'Comparable Differs setups have repeatedly underperformed recently with sufficient mature evidence.'
        );
    } else if (avoidDiscredited && recentLossRate >= DIFFERS_POLICY.cautionLossRate) {
        state = 'caution';
        stance = 'cautionary';
        reliability *= 0.8;
        reasons.push(
            'Earlier avoid decisions for this context were frequently wrong, so the gate softened to caution.'
        );
    } else if (
        aggregate.recentWins >= DIFFERS_POLICY.supportMinWins &&
        recentTotal >= DIFFERS_POLICY.minSamples / 2 &&
        recentWinRate >= DIFFERS_POLICY.supportWinRate
    ) {
        state = 'support';
        stance = 'supportive';
        reasons.push('Similar Differs setups have recently performed consistently in this context.');
    } else if (recentLossRate >= DIFFERS_POLICY.cautionLossRate && recentTotal >= 4) {
        state = 'caution';
        stance = 'cautionary';
        reasons.push(
            'Comparable Differs setups show measurable recent weakness, but evidence is not strong enough to block.'
        );
    } else {
        state = 'neutral';
        reasons.push('Learned Differs evidence exists here without material support or opposition.');
    }
    reasons.push(
        `Based on ${aggregate.samples} comparable Differs experiences (${aggregate.wins}W/${aggregate.losses}L, recent ${aggregate.recentWins}W/${aggregate.recentLosses}L).`
    );
    return {
        stance,
        state,
        action,
        source: 'exact',
        reliability,
        sampleCount: aggregate.samples,
        recentWinRate,
        overallWinRate,
        baselineWinRate: overallWinRate,
        reasons,
    };
};

/**
 * User- and market-specific Differs experience memory. Records are bounded,
 * immutable after settlement, and aggregates are derived deterministically.
 */
export class DiffersAdapterStore {
    private readonly markets = new Map<string, DiffersMarketMemory>();
    private readonly shadows = new Map<string, Array<{ w: boolean; t: number }>>();

    /** Bounded shadow log per behaviour key (virtual only — never P&L). */
    recordShadow(behaviourKey: string, win: boolean, at: number): void {
        const log = this.shadows.get(behaviourKey) ?? [];
        log.push({ w: win, t: at });
        while (log.length > 30) log.shift();
        this.shadows.set(behaviourKey, log);
    }

    /** Recent shadow split (last 10) used for AVOID self-correction. */
    shadowRecent(behaviourKey: string, now: number): { wins: number; losses: number } | null {
        const log = this.shadows.get(behaviourKey);
        if (!log?.length) return null;
        const fresh = log.filter(entry => now - entry.t <= DIFFERS_POLICY.staleDays * 86_400_000).slice(-10);
        if (!fresh.length) return null;
        return {
            wins: fresh.filter(entry => entry.w).length,
            losses: fresh.filter(entry => !entry.w).length,
        };
    }

    shadowCount(behaviourKey: string): number {
        return this.shadows.get(behaviourKey)?.length ?? 0;
    }

    ensureMarket(symbol: string): DiffersMarketMemory {
        let market = this.markets.get(symbol);
        if (!market) {
            market = { records: [] };
            this.markets.set(symbol, market);
        }
        return market;
    }

    removeMarket(symbol: string): void {
        this.markets.delete(symbol);
    }

    clear(): void {
        this.markets.clear();
        this.shadows.clear();
    }

    /** Symbols that currently hold any Differs experience (for reporting). */
    knownMarkets(): string[] {
        return Array.from(this.markets.keys());
    }

    addExperience(symbol: string, experience: DiffersExperience): void {
        const market = this.ensureMarket(symbol);
        market.records.push(experience);
        while (market.records.length > RECORDS_PER_MARKET_CAP) market.records.shift();
    }

    hasExperience(activationId: string): boolean {
        return Array.from(this.markets.values()).some(market =>
            market.records.some(record => record.activationId === activationId)
        );
    }

    counts(symbol: string): { experiences: number; wins: number; losses: number } {
        const records = this.markets.get(symbol)?.records ?? [];
        const settled = records.filter(record => record.outcome !== null);
        return {
            experiences: records.length,
            wins: settled.filter(record => record.outcome!.win).length,
            losses: settled.filter(record => record.outcome && !record.outcome.win).length,
        };
    }

    /**
     * Aggregate the behaviour key over bounded records, splitting the recent
     * window from the older tail so positive and negative evidence compete.
     */
    aggregateFor(symbol: string, behaviourKey: string, now = Date.now()): DiffersBehaviourAggregate | null {
        const records = this.markets.get(symbol)?.records ?? [];
        const cutoff = now - DIFFERS_POLICY.staleDays * 86_400_000;
        const matching = records
            .filter(record => record.outcome !== null && this.behaviourKeyOf(record) === behaviourKey)
            .filter(record => record.outcome!.settledAt >= cutoff)
            .sort((left, right) => left.outcome!.settledAt - right.outcome!.settledAt);
        if (!matching.length) return null;
        const recentSlice = matching.slice(-DIFFERS_POLICY.recentWindow);
        const aggregate: DiffersBehaviourAggregate = {
            behaviourKey,
            samples: matching.length,
            wins: matching.filter(record => record.outcome!.win).length,
            losses: matching.filter(record => !record.outcome!.win).length,
            recentWins: recentSlice.filter(record => record.outcome!.win).length,
            recentLosses: recentSlice.filter(record => !record.outcome!.win).length,
            lastAt: matching[matching.length - 1].outcome!.settledAt,
        };
        return aggregate;
    }

    /** Deterministic behaviour key recomputation from a stored record. */
    private behaviourKeyOf(record: DiffersExperience): string {
        return buildBehaviourKey(
            record.setupKey,
            record.hierarchyKey,
            record.distribution,
            record.topThreeShare >= TOP_THREE_CONCENTRATED
        );
    }

    lastInsight(symbol: string): string | null {
        const records = this.markets.get(symbol)?.records ?? [];
        const newest = records.filter(record => record.outcome !== null).at(-1);
        if (!newest?.outcome) return null;
        const counts = this.counts(symbol);
        return `Differs ${newest.predictionDigit} on ${symbol}: ${newest.outcome.win ? 'WIN' : 'LOSS'} (${newest.outcome.profit >= 0 ? '+' : ''}${newest.outcome.profit.toFixed(2)}) — market history ${counts.wins}W/${counts.losses}L across ${counts.experiences} experiences.`;
    }

    exportFile(): DiffersMemoryFile {
        const markets: Record<string, DiffersMarketMemory> = {};
        this.markets.forEach((market, symbol) => {
            markets[symbol] = { records: market.records.map(record => ({ ...record })) };
        });
        return { differsSchemaVersion: DIFFERS_SCHEMA_VERSION, markets };
    }

    loadFile(file: DiffersMemoryFile | null | undefined): boolean {
        this.markets.clear();
        if (!file || file.differsSchemaVersion !== DIFFERS_SCHEMA_VERSION) return false;
        Object.entries(file.markets ?? {}).forEach(([symbol, market]) => {
            if (!market || !Array.isArray(market.records)) return;
            const records = market.records
                .filter(record => record && typeof record.activationId === 'string' && record.distribution)
                .slice(-RECORDS_PER_MARKET_CAP)
                .map(record => ({ ...record }) as DiffersExperience);
            if (records.length) this.markets.set(symbol, { records });
        });
        return true;
    }
}
