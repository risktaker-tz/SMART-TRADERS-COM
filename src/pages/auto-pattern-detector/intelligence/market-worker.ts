import { RingBuffer } from '../engine/ring-buffer';
import type { APDPredictionKind, APDSignal, APDTick } from '../types';
import { AlignedCandleAggregator, type Candle, CandleSeriesStore, MINUTE_SECONDS } from './candles';
import { classifyTimeframe, hierarchyContextKey, readHierarchy } from './context';
import { analyzeMinuteDigits, type DigitMinuteStats } from './digitStats';
import type { MinutePatternObservation, TimeframeState } from './types';

export type PredictionEvaluator = (kind: APDPredictionKind, barrier: number | null, digit: number) => boolean;

export interface OutcomeResolution {
    symbol: string;
    activationId: string;
    win: boolean;
    resolvedAtEpoch: number;
    contextKey: string;
    setupKey: string;
    /** Outcomes born in a partial first interval are excluded from learning. */
    excluded: boolean;
}

interface PendingOutcome {
    activationId: string;
    kind: APDPredictionKind;
    barrier: number | null;
    setupKey: string;
    contextKey: string;
    entryEpoch: number;
    durationTicks: number;
    excluded: boolean;
}

interface ActiveMinute {
    startEpoch: number;
    open: number;
    high: number;
    low: number;
    close: number;
    tickCount: number;
    counts: number[];
    patterns: MinutePatternObservation[];
    /** Applicable configured barrier observed among this minute's signals. */
    barrier: number | null;
    partial: boolean;
}

export interface MinuteFinalizedInput {
    symbol: string;
    minuteStartEpoch: number;
    minuteEndEpoch: number;
    ohlc: { open: number; high: number; low: number; close: number };
    tickCount: number;
    counts: number[];
    digits: DigitMinuteStats;
    patterns: MinutePatternObservation[];
    m1State: TimeframeState | null;
    m5State: TimeframeState | null;
    h1State: TimeframeState | null;
    m5CandleOpenTime: number | null;
    h1CandleOpenTime: number | null;
    indicatorsWarm: boolean;
    partial: boolean;
    hydrationOk: boolean;
}

export interface MarketWorkerCallbacks {
    onMinuteCompleted?: (input: MinuteFinalizedInput) => void;
    onOutcomesResolved?: (resolutions: OutcomeResolution[]) => void;
}

const M1_STORE_CAP = 180;
const M5_STORE_CAP = 96;
const H1_STORE_CAP = 48;
const PENDING_CAP = 600;

/**
 * One logical analytical worker per market.
 *
 * It owns:
 *  - the market's single bounded raw-tick buffer (Trade Settings history cap);
 *  - the active 1-minute aggregation and its per-minute checkpoint;
 *  - the completed 1M candle series plus the aligned 5M and 1H aggregators
 *    that consume those completed outputs (never raw ticks);
 *  - per-market pending outcome trackers with hypothetical resolution.
 *
 * A failure or slow stream here can never contaminate another market's worker.
 */
export class IntelligenceMarketWorker {
    private readonly rawTicks: RingBuffer<APDTick>;
    private readonly m1Series = new CandleSeriesStore(M1_STORE_CAP);
    private readonly m5Series = new CandleSeriesStore(M5_STORE_CAP);
    private readonly h1Series = new CandleSeriesStore(H1_STORE_CAP);
    private readonly m5Aggregator = new AlignedCandleAggregator(5 * MINUTE_SECONDS, 5);
    private readonly h1Aggregator = new AlignedCandleAggregator(60 * MINUTE_SECONDS, 60);
    private readonly pending: PendingOutcome[] = [];
    private readonly resolvedActivationIds = new Set<string>();
    private active: ActiveMinute | null = null;
    private lastTickEpoch = -1;
    private hydratedTickCount = 0;
    private hydrationComplete = false;
    dataQualityIssues = 0;

    constructor(
        readonly symbol: string,
        readonly displayName: string,
        historyCap: number,
        private readonly evaluate: PredictionEvaluator,
        private readonly callbacks: MarketWorkerCallbacks = {}
    ) {
        this.rawTicks = new RingBuffer(Math.max(100, Math.floor(historyCap)));
    }

    // ── Raw-tick entry (the ONLY raw-tick path) ──

    ingestTick(tick: APDTick): boolean {
        if (!Number.isFinite(tick.epoch) || !Number.isFinite(tick.price)) {
            this.dataQualityIssues += 1;
            return false;
        }
        if (tick.epoch === this.lastTickEpoch || tick.epoch < this.lastTickEpoch) {
            this.dataQualityIssues += tick.epoch < this.lastTickEpoch ? 1 : 0;
            return false;
        }
        this.lastTickEpoch = tick.epoch;
        this.rawTicks.push(tick);

        const minuteStart = Math.floor(tick.epoch / MINUTE_SECONDS) * MINUTE_SECONDS;
        if (!this.active) {
            const partial = !this.hydrationComplete && tick.epoch % MINUTE_SECONDS !== 0;
            this.active = this.startMinute(minuteStart, tick.price, partial);
        } else if (minuteStart > this.active.startEpoch) {
            this.finalizeMinute();
            this.active = this.startMinute(minuteStart, tick.price, false);
        }
        this.active.high = Math.max(this.active.high, tick.price);
        this.active.low = Math.min(this.active.low, tick.price);
        this.active.close = tick.price;
        this.active.tickCount += 1;
        this.active.counts[tick.digit] = (this.active.counts[tick.digit] ?? 0) + 1;

        this.resolvePendingOutcomes();
        return true;
    }

    /** Mark the end of a hydration replay; subsequent minutes are fully durable. */
    completeHydration(): void {
        this.hydrationComplete = true;
    }

    isHydrated(): boolean {
        return this.hydratedTickCount > 0;
    }

    getRawTickCount(): number {
        return this.rawTicks.size();
    }

    getClosedMinuteCount(): number {
        return this.m1Series.size();
    }

    setHistoryCap(capacity: number): void {
        this.rawTicks.setCapacity(Math.max(100, Math.floor(capacity)));
    }

    getForming5mOpenTime(): number | null {
        return this.m5Aggregator.formingOpenTime;
    }

    getForming1hOpenTime(): number | null {
        return this.h1Aggregator.formingOpenTime;
    }

    // ── Signal observation & counterfactual tracking ──

    /**
     * Record patterns/signals into the active minute's observation buffer.
     * Does NOT create outcome trackers — real outcomes arrive through
     * settlements and intentional shadows through trackShadow().
     */
    observeSignals(signals: APDSignal[]): void {
        const contextKey = this.currentContextKey();
        signals.forEach(signal => {
            if (!this.active) return;
            if (
                this.active.barrier === null &&
                (signal.target.kind === 'over' || signal.target.kind === 'under') &&
                Number.isFinite(signal.target.barrier)
            ) {
                // Applicable configured barrier for barrier-relative digit
                // summaries — only ever sourced from real APD signals.
                this.active.barrier = Number(signal.target.barrier);
            }
            if (contextKey) {
                this.active.patterns.push({
                    activationId: signal.activationId,
                    targetId: signal.target.targetId,
                    label: signal.target.label,
                    kind: signal.target.kind,
                    triggerDigit: signal.trigger,
                    contextDigits: [...signal.context],
                    contextKey,
                });
            }
        });
    }

    /**
     * Track an adaptively skipped signal as a shadow observation (document
     * section 17). The hypothetical contract uses the SAME prediction,
     * barrier and tick duration the APD signal carried, and its outcome can
     * only ever be established strictly from later market ticks.
     */
    trackShadow(request: {
        activationId: string;
        kind: APDPredictionKind;
        barrier: number | null;
        entryEpoch: number;
        durationTicks: number;
        contextKey: string;
        setupKey: string;
    }): boolean {
        if (this.resolvedActivationIds.has(request.activationId)) return false;
        if (this.pending.some(item => item.activationId === request.activationId)) return false;
        this.pending.push({
            activationId: request.activationId,
            kind: request.kind,
            barrier: request.barrier,
            setupKey: request.setupKey,
            contextKey: request.contextKey,
            entryEpoch: request.entryEpoch,
            durationTicks: Math.max(1, Math.floor(request.durationTicks)),
            excluded: false,
        });
        while (this.pending.length > PENDING_CAP) this.pending.shift();
        return true;
    }

    dropPending(activationId: string): void {
        const index = this.pending.findIndex(item => item.activationId === activationId);
        if (index >= 0) this.pending.splice(index, 1);
    }

    pendingCount(): number {
        return this.pending.length;
    }

    currentHierarchy() {
        return readHierarchy(this.h1Series.getClosed(), this.m5Series.getClosed(), this.m1Series.getClosed());
    }

    currentContextKey(): string {
        return hierarchyContextKey(this.currentHierarchy());
    }

    /**
     * Bounded recent digit window for Differs Adapter snapshots (document
     * sections 5-7): reads the market's existing 1M raw-tick buffer only —
     * never a second history system. Returns the ascending sequence plus
     * exact 0-9 counts over that window.
     */
    recentDigitWindow(windowSize = 60): { sequence: number[]; counts: number[]; sampleSize: number } {
        const history = this.rawTicks.toArray();
        const slice = history.slice(-Math.max(1, Math.floor(windowSize)));
        const counts = new Array(10).fill(0) as number[];
        slice.forEach(tick => {
            counts[tick.digit] = (counts[tick.digit] ?? 0) + 1;
        });
        return {
            sequence: slice.map(tick => tick.digit),
            counts,
            sampleSize: slice.length,
        };
    }

    clearLearning(): void {
        this.pending.length = 0;
        this.resolvedActivationIds.clear();
        if (this.active) this.active.patterns = [];
    }

    // ── Internal mechanics ──

    /**
     * The one-minute checkpoint. Parent 5M/1H references are captured BEFORE
     * this minute's output feeds the aggregators, so they reflect exactly the
     * context that was valid during that minute. Then:
     *   completed 1M → m1 series → 5M aggregator → (completed) → m5 series
     *                              → 1H aggregator → (completed) → h1 series
     */
    private finalizeMinute(): void {
        const finished = this.active!;
        // Context valid DURING the minute (before this minute's candle lands).
        const parentM5State = classifyTimeframe(this.m5Series.getClosed());
        const parentH1State = classifyTimeframe(this.h1Series.getClosed());

        const completedMinute: Candle = {
            openTime: finished.startEpoch,
            open: finished.open,
            high: finished.high,
            low: finished.low,
            close: finished.close,
            tickCount: finished.tickCount,
        };
        this.m1Series.push(completedMinute);

        const completed5m = this.m5Aggregator.pushCompletedMinute(completedMinute);
        if (completed5m) this.m5Series.push(completed5m);
        const completed1h = this.h1Aggregator.pushCompletedMinute(completedMinute);
        if (completed1h) this.h1Series.push(completed1h);

        const m1State = classifyTimeframe(this.m1Series.getClosed());
        const digits = analyzeMinuteDigits({
            counts: finished.counts,
            totalTicks: finished.tickCount,
            barrier: finished.barrier,
        });

        const m5Closed = this.m5Series.getClosed();
        const h1Closed = this.h1Series.getClosed();
        this.callbacks.onMinuteCompleted?.({
            symbol: this.symbol,
            minuteStartEpoch: finished.startEpoch,
            minuteEndEpoch: finished.startEpoch + MINUTE_SECONDS,
            ohlc: { open: finished.open, high: finished.high, low: finished.low, close: finished.close },
            tickCount: finished.tickCount,
            counts: [...finished.counts],
            digits,
            patterns: finished.patterns.map(pattern => ({ ...pattern, contextDigits: [...pattern.contextDigits] })),
            m1State,
            m5State: parentM5State,
            h1State: parentH1State,
            m5CandleOpenTime: m5Closed.length
                ? m5Closed[m5Closed.length - 1].openTime
                : this.m5Aggregator.formingOpenTime,
            h1CandleOpenTime: h1Closed.length
                ? h1Closed[h1Closed.length - 1].openTime
                : this.h1Aggregator.formingOpenTime,
            indicatorsWarm: Boolean(m1State && parentM5State && parentH1State),
            partial: finished.partial,
            hydrationOk: this.dataQualityIssues === 0,
        });
    }

    private resolvePendingOutcomes(): void {
        const history = this.rawTicks.toArray();
        if (!history.length || !this.pending.length) return;
        const resolved: OutcomeResolution[] = [];
        for (let index = this.pending.length - 1; index >= 0; index -= 1) {
            const pending = this.pending[index];
            let entryPosition = -1;
            for (let cursor = 0; cursor < history.length; cursor += 1) {
                if (history[cursor].epoch >= pending.entryEpoch) {
                    entryPosition = cursor;
                    break;
                }
            }
            if (entryPosition < 0) continue;
            const settlementPosition = entryPosition + pending.durationTicks;
            if (settlementPosition >= history.length) continue;
            const settlementTick = history[settlementPosition];
            resolved.push({
                symbol: this.symbol,
                activationId: pending.activationId,
                win: this.evaluate(pending.kind, pending.barrier, settlementTick.digit),
                resolvedAtEpoch: settlementTick.epoch,
                contextKey: pending.contextKey,
                setupKey: pending.setupKey,
                excluded: pending.excluded,
            });
            this.resolvedActivationIds.add(pending.activationId);
            this.pending.splice(index, 1);
        }
        if (resolved.length) this.callbacks.onOutcomesResolved?.(resolved);
    }

    private startMinute(startEpoch: number, price: number, partial: boolean): ActiveMinute {
        return {
            startEpoch,
            open: price,
            high: price,
            low: price,
            close: price,
            tickCount: 1,
            counts: new Array(10).fill(0) as number[],
            patterns: [],
            barrier: null,
            partial,
        };
    }

    /**
     * Initial hydration (document section 23): the bounded historical window
     * is consumed ONCE. Ticks fill the market's raw buffer, then are grouped
     * into aligned 1-minute buckets that seed the completed-1M series and the
     * 5M/1H aggregators. No snapshot or conclusion is emitted during
     * initialization, and no separate higher-timeframe request exists.
     */
    hydrate(history: APDTick[]): void {
        const ascending = [...history].sort((left, right) => left.epoch - right.epoch);
        const minuteBuckets = new Map<number, APDTick[]>();
        ascending.forEach(tick => {
            if (!Number.isFinite(tick.epoch) || !Number.isFinite(tick.price)) return;
            this.lastTickEpoch = Math.max(this.lastTickEpoch, tick.epoch);
            this.rawTicks.push(tick);
            this.hydratedTickCount += 1;
            const bucketStart = Math.floor(tick.epoch / MINUTE_SECONDS) * MINUTE_SECONDS;
            const bucket = minuteBuckets.get(bucketStart);
            if (bucket) bucket.push(tick);
            else minuteBuckets.set(bucketStart, [tick]);
        });
        Array.from(minuteBuckets.keys())
            .sort((left, right) => left - right)
            .forEach(bucketStart => {
                const ticks = minuteBuckets.get(bucketStart)!;
                let high = ticks[0].price;
                let low = ticks[0].price;
                ticks.forEach(tick => {
                    high = Math.max(high, tick.price);
                    low = Math.min(low, tick.price);
                });
                const minuteCandle: Candle = {
                    openTime: bucketStart,
                    open: ticks[0].price,
                    high,
                    low,
                    close: ticks[ticks.length - 1].price,
                    tickCount: ticks.length,
                };
                this.m1Series.push(minuteCandle);
                const completed5m = this.m5Aggregator.pushCompletedMinute(minuteCandle);
                if (completed5m) this.m5Series.push(completed5m);
                const completed1h = this.h1Aggregator.pushCompletedMinute(minuteCandle);
                if (completed1h) this.h1Series.push(completed1h);
            });
        // The live minute continues from wherever hydration ended.
        // Documented partial-interval rule: a minute that did not start under
        // this layer's own observation is excluded from long-term learning,
        // so it is deterministically marked partial.
        if (ascending.length) {
            const lastTick = ascending[ascending.length - 1];
            const resumeMinuteStart = Math.floor(lastTick.epoch / MINUTE_SECONDS) * MINUTE_SECONDS;
            this.active = this.startMinute(resumeMinuteStart, lastTick.price, true);
            this.active.tickCount = 0;
            this.lastTickEpoch = lastTick.epoch;
        }
        this.completeHydration();
    }
}
