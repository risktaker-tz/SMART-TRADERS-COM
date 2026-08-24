import { RingBuffer } from '../engine/ring-buffer';
import type { APDPredictionKind, APDTick } from '../types';
import { CandleSeries } from './candles';
import { buildFeatureSnapshot } from './features';
import type { FeatureSnapshot } from './types';

export interface PendingOutcome {
    activationId: string;
    targetId: string;
    kind: APDPredictionKind;
    barrier: number | null;
    label: string;
    entryEpoch: number;
    entryTickIndex: number;
    durationTicks: number;
    features: FeatureSnapshot;
    contextDigits: number[];
    triggerDigit: number;
}

export interface ResolvedObservation {
    pending: PendingOutcome;
    win: boolean;
    resolvedAtEpoch: number;
}

const MAX_PENDING = 600;

/**
 * One logical learning worker per market: isolated bounded tick history
 * (capacity = the APD Trade Settings tick-history value), isolated candle
 * builders for 1m/5m/1h and an isolated pending-outcome queue. A failure or
 * slow stream in one market can never contaminate another market.
 */
export class IntelligenceMarketWorker {
    private readonly ticks: RingBuffer<APDTick>;
    readonly candles1m = new CandleSeries(60);
    readonly candles5m = new CandleSeries(300);
    readonly candles1h = new CandleSeries(3_600);
    private readonly pending: PendingOutcome[] = [];
    private hydratedTicks = 0;
    private lastTickEpoch = -1;
    dataQualityIssues = 0;

    constructor(
        readonly symbol: string,
        readonly displayName: string,
        historyCap: number
    ) {
        this.ticks = new RingBuffer(Math.max(100, Math.floor(historyCap)));
    }

    getTickCount(): number {
        return this.ticks.size();
    }

    getHydratedCount(): number {
        return this.hydratedTicks;
    }

    /** Initial hydration from a snapshot already fetched by the protected APD runtime. */
    hydrate(history: APDTick[], historyCap: number): void {
        const capped = history.slice(-Math.max(1, Math.floor(historyCap)));
        capped.forEach(tick => this.ingestTick(tick));
        this.hydratedTicks += capped.length;
        this.pending.length = 0;
    }

    setHistoryCap(capacity: number): void {
        this.ticks.setCapacity(Math.max(100, Math.floor(capacity)));
    }

    ingestTick(tick: APDTick): 'accepted' | 'duplicate' | 'out_of_order' {
        if (!Number.isFinite(tick.epoch) || !Number.isFinite(tick.price)) {
            this.dataQualityIssues += 1;
            return 'duplicate';
        }
        if (tick.epoch === this.lastTickEpoch) return 'duplicate';
        if (tick.epoch < this.lastTickEpoch) {
            this.dataQualityIssues += 1;
            return 'out_of_order';
        }
        this.lastTickEpoch = tick.epoch;
        this.ticks.push(tick);
        this.candles1m.ingest(tick.epoch, tick.price);
        this.candles5m.ingest(tick.epoch, tick.price);
        this.candles1h.ingest(tick.epoch, tick.price);
        return 'accepted';
    }

    latestFeatures(): FeatureSnapshot | null {
        const closed = this.candles1m.getClosed();
        return buildFeatureSnapshot(closed, this.candles1m.getForming(), this.lastTickEpoch);
    }

    /**
     * Queue a signal observation. The outcome is only ever resolved from ticks
     * that arrive strictly after the entry — no look-ahead is possible.
     */
    trackPending(pending: Omit<PendingOutcome, 'entryTickIndex'>): void {
        if (this.pending.some(item => item.activationId === pending.activationId)) return;
        this.pending.push({ ...pending, entryTickIndex: this.totalIngestedEstimate() });
        while (this.pending.length > MAX_PENDING) this.pending.shift();
    }

    /**
     * Resolve pending hypothetical outcomes once `durationTicks` further ticks
     * have been observed after entry.
     */
    resolvePending(
        evaluate: (kind: APDPredictionKind, barrier: number | null, digit: number) => boolean
    ): ResolvedObservation[] {
        const resolved: ResolvedObservation[] = [];
        const history = this.ticks.toArray();
        for (let index = this.pending.length - 1; index >= 0; index -= 1) {
            const pending = this.pending[index];
            const entryPosition = history.findIndex(tick => tick.epoch >= pending.entryEpoch);
            if (entryPosition < 0) continue;
            const settlementPosition = entryPosition + pending.durationTicks;
            if (settlementPosition >= history.length) continue;
            const settlementTick = history[settlementPosition];
            resolved.push({
                pending,
                win: evaluate(pending.kind, pending.barrier, settlementTick.digit),
                resolvedAtEpoch: settlementTick.epoch,
            });
            this.pending.splice(index, 1);
        }
        return resolved;
    }

    dropPending(activationId: string): void {
        const index = this.pending.findIndex(item => item.activationId === activationId);
        if (index >= 0) this.pending.splice(index, 1);
    }

    pendingCount(): number {
        return this.pending.length;
    }

    clearLearning(): void {
        this.pending.length = 0;
        this.hydratedTicks = 0;
        this.dataQualityIssues = 0;
    }

    private totalIngestedEstimate(): number {
        return this.hydratedTicks + this.ticks.size();
    }
}
