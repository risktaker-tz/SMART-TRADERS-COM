import type { Candlestick } from './indicators';

/**
 * Exact time-bucketed candle aggregation for one market and one timeframe.
 * Bucket boundaries are computed as floor(epoch / seconds) * seconds so ticks
 * can never leak across candles. Forming (live) candles are tracked separately
 * from completed candles. Duplicate and out-of-order epochs are rejected.
 */

export interface CandleUpdate {
    candle: Candlestick;
    closed: Candlestick | null;
}

export class CandleSeries {
    private readonly seconds: number;
    private readonly capacity: number;
    private readonly closedCandles: Candlestick[] = [];
    private forming: Candlestick | null = null;
    private lastEpoch = -1;

    constructor(seconds: number, capacity = 400) {
        this.seconds = Math.max(1, Math.floor(seconds));
        this.capacity = Math.max(1, Math.floor(capacity));
    }

    get bucketSeconds(): number {
        return this.seconds;
    }

    /** Ingest one tick epoch/price. Returns the update plus any candle that just closed. */
    ingest(epoch: number, price: number): CandleUpdate {
        if (!Number.isFinite(epoch) || !Number.isFinite(price) || epoch <= this.lastEpoch) {
            return { candle: this.forming ?? this.closedCandles.at(-1) ?? emptyCandle(epoch), closed: null };
        }
        this.lastEpoch = epoch;
        const bucketStart = Math.floor(epoch / this.seconds) * this.seconds;
        let closed: Candlestick | null = null;
        if (this.forming && bucketStart > this.forming.openTime) {
            const completed = { ...this.forming, complete: true };
            this.closedCandles.push(completed);
            if (this.closedCandles.length > this.capacity) this.closedCandles.shift();
            closed = completed;
            this.forming = null;
        }
        if (!this.forming) {
            this.forming = {
                openTime: bucketStart,
                closeTime: bucketStart + this.seconds,
                open: price,
                high: price,
                low: price,
                close: price,
                volumeTicks: 1,
                complete: false,
            };
        } else {
            this.forming.high = Math.max(this.forming.high, price);
            this.forming.low = Math.min(this.forming.low, price);
            this.forming.close = price;
            this.forming.volumeTicks += 1;
        }
        return { candle: { ...this.forming }, closed };
    }

    /** Completed candles only — features must never read a forming close. */
    getClosed(): Candlestick[] {
        return [...this.closedCandles];
    }

    getForming(): Candlestick | null {
        return this.forming ? { ...this.forming } : null;
    }

    size(): number {
        return this.closedCandles.length + (this.forming ? 1 : 0);
    }

    clear(): void {
        this.closedCandles.length = 0;
        this.forming = null;
        this.lastEpoch = -1;
    }
}

const emptyCandle = (epoch: number): Candlestick => ({
    openTime: Math.floor(epoch / 60) * 60,
    closeTime: Math.ceil(epoch / 60) * 60,
    open: 0,
    high: 0,
    low: 0,
    close: 0,
    volumeTicks: 0,
    complete: false,
});
