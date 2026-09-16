/**
 * Candle construction for the adaptive layer.
 *
 * Data-construction law (document FINAL-A):
 *   raw ticks enter ONLY the per-market 1-minute aggregation owned by the
 *   market worker. 5M and 1H candles are produced exclusively from ALIGNED
 *   COMPLETED 1-minute candles by AlignedCandleAggregator — the aggregator
 *   exposes no tick-ingest entry point at all, which makes a
 *   higher-timeframe raw-tick pipeline structurally impossible.
 */

export interface Candle {
    openTime: number;
    open: number;
    high: number;
    low: number;
    close: number;
    tickCount: number;
}

export const MINUTE_SECONDS = 60;

/**
 * Groups consecutive aligned completed 1-minute candles into higher-timeframe
 * candles. Five aligned minutes build one 5M candle; sixty build one 1H
 * candle. Boundary alignment is exact (`openTime % bucketSeconds === 0`),
 * continuity gaps are counted explicitly, and a partially filled group is
 * never emitted early.
 */
export class AlignedCandleAggregator {
    private readonly bucketSeconds: number;
    private readonly requiredMinutes: number;
    private group: Candle | null = null;
    private groupMinutes = 0;
    private expectedNextOpenTime: number | null = null;
    gapCount = 0;

    constructor(bucketSeconds: number, requiredMinutes: number) {
        if (bucketSeconds <= 0 || requiredMinutes < 1 || bucketSeconds % MINUTE_SECONDS !== 0) {
            throw new Error('AlignedCandleAggregator requires whole-minute buckets.');
        }
        this.bucketSeconds = bucketSeconds;
        this.requiredMinutes = requiredMinutes;
    }

    get formingOpenTime(): number | null {
        return this.group?.openTime ?? null;
    }

    get forming(): Candle | null {
        return this.group ? { ...this.group } : null;
    }

    /**
     * Feed one COMPLETED 1-minute candle. Returns the completed higher-
     * timeframe candle when its final aligned minute arrives.
     */
    pushCompletedMinute(minuteCandle: Candle): Candle | null {
        const bucketStart = Math.floor(minuteCandle.openTime / this.bucketSeconds) * this.bucketSeconds;
        if (!this.group || bucketStart > this.group.openTime) {
            if (this.group && this.groupMinutes < this.requiredMinutes) {
                // An incomplete group is discarded only when a new bucket
                // begins; the gap is recorded so data quality stays honest.
                this.gapCount += 1;
            }
            this.startGroup(bucketStart, minuteCandle);
        } else if (bucketStart === this.group.openTime) {
            this.merge(minuteCandle);
        } else {
            this.gapCount += 1;
            this.startGroup(bucketStart, minuteCandle);
        }
        this.expectedNextOpenTime = minuteCandle.openTime + MINUTE_SECONDS;

        if (this.groupMinutes === this.requiredMinutes) {
            const completed: Candle = { ...this.group };
            this.group = null;
            this.groupMinutes = 0;
            return completed;
        }
        return null;
    }

    reset(): void {
        this.group = null;
        this.groupMinutes = 0;
        this.expectedNextOpenTime = null;
    }

    private startGroup(bucketStart: number, minuteCandle: Candle): void {
        this.group = { ...minuteCandle, openTime: bucketStart };
        this.groupMinutes = 1;
    }

    private merge(minuteCandle: Candle): void {
        if (!this.group) return;
        this.group.high = Math.max(this.group.high, minuteCandle.high);
        this.group.low = Math.min(this.group.low, minuteCandle.low);
        this.group.close = minuteCandle.close;
        this.group.tickCount += minuteCandle.tickCount;
        this.groupMinutes += 1;
    }
}

/** Bounded FIFO store for completed candles of one timeframe. */
export class CandleSeriesStore {
    private readonly candles: Candle[] = [];

    constructor(private readonly capacity: number) {}

    push(candle: Candle): void {
        this.candles.push(candle);
        while (this.candles.length > this.capacity) this.candles.shift();
    }

    getClosed(): Candle[] {
        return [...this.candles];
    }

    size(): number {
        return this.candles.length;
    }

    clear(): void {
        this.candles.length = 0;
    }
}
