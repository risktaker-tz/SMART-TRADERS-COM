/**
 * Super Intelligence — multi-timeframe context (document sections 20-25).
 *
 * Raw ticks are analysed at the 1-minute level ONLY. 5M/1H states arrive as
 * completed outputs of the existing aligned aggregation; the compact 4H and
 * 1D snapshots below are chained exclusively from those completed outputs —
 * there is no tick-ingest entry point and no historical download anywhere in
 * this module. Only rolling compact state is kept (approved clarification:
 * lightweight snapshots, never large HTF candle histories).
 */

import type { ContextFingerprint, HtfSnapshot } from './models';

interface HtfAccumulatorOptions {
    /** Bucket length in seconds (14400 = 4H, 86400 = 1D). */
    bucketSeconds: number;
    /** How many completed bucket summaries to retain for slope/volatility. */
    retained: number;
}

interface BucketSummary {
    openTime: number;
    open: number;
    high: number;
    low: number;
    close: number;
    minutes: number;
}

const VOLATILITY_WINDOW = 20;

/**
 * Rolling aligned OHLC accumulator over COMPLETED lower-timeframe candles.
 * Forming vs completed is explicit; a forming bucket is never reported as a
 * completed state and never feeds the previous decision's fingerprint.
 */
export class HtfAccumulator {
    private current: BucketSummary | null = null;
    private readonly completed: BucketSummary[] = [];
    private readonly closesWindow: number[] = [];

    constructor(private readonly options: HtfAccumulatorOptions) {}

    /** Feed one completed lower-timeframe candle (openTime epoch seconds). */
    pushCompleted(openTime: number, o: number, h: number, l: number, c: number): void {
        const bucketStart = Math.floor(openTime / this.options.bucketSeconds) * this.options.bucketSeconds;
        if (!this.current || bucketStart > this.current.openTime) {
            if (this.current && this.current.minutes > 0) this.retain(this.current);
            this.current = { openTime: bucketStart, open: o, high: h, low: l, close: c, minutes: 1 };
        } else if (bucketStart === this.current.openTime) {
            this.current.high = Math.max(this.current.high, h);
            this.current.low = Math.min(this.current.low, l);
            this.current.close = c;
            this.current.minutes += 1;
        } else {
            // Out-of-order input — ignore rather than corrupt alignment.
            return;
        }
    }

    private retain(bucket: BucketSummary): void {
        this.completed.push({ ...bucket });
        while (this.completed.length > this.options.retained) this.completed.shift();
        this.closesWindow.push(bucket.close);
        while (this.closesWindow.length > VOLATILITY_WINDOW) this.closesWindow.shift();
    }

    snapshot(nowOpenTime: number | null): HtfSnapshot {
        const last = this.completed[this.completed.length - 1];
        if (!last) return { state: 'warming', strength: 'weak', volatility: 'normal', rangePosition: null, openTime: null };
        const body = last.close - last.open;
        const range = Math.max(last.high - last.low, Number.EPSILON);
        const bodyRatio = body / range;
        const state: HtfSnapshot['state'] =
            Math.abs(bodyRatio) < 0.15 ? 'neutral' : bodyRatio > 0 ? 'bullish' : 'bearish';
        const strength: HtfSnapshot['strength'] =
            Math.abs(bodyRatio) > 0.6 ? 'strong' : Math.abs(bodyRatio) > 0.3 ? 'moderate' : 'weak';
        const volatility = volatilityRegime(this.closesWindow);
        const positionInRange =
            nowOpenTime !== null
                ? Math.max(0, Math.min(1, (nowOpenTime - last.low) / Math.max(range, Number.EPSILON)))
                : null;
        return { state, strength, volatility, rangePosition: positionInRange, openTime: last.openTime };
    }

    completedCount(): number {
        return this.completed.length;
    }
}

const volatilityRegime = (closes: number[]): HtfSnapshot['volatility'] => {
    if (closes.length < 4) return 'normal';
    let sum = 0;
    let sumSq = 0;
    closes.forEach((value, index) => {
        const prev = index === 0 ? value : closes[index - 1];
        const ret = (value - prev) / Math.max(prev, Number.EPSILON);
        sum += ret;
        sumSq += ret * ret;
    });
    const mean = sum / closes.length;
    const variance = Math.max(0, sumSq / closes.length - mean * mean);
    // Relative thresholds tuned for Deriv synthetic index behaviour.
    const sd = Math.sqrt(variance);
    if (sd < 0.0004) return 'low';
    if (sd > 0.0025) return 'high';
    return 'normal';
};

export const describeHtf = (snapshot: HtfSnapshot): string =>
    snapshot.state === 'warming' ? 'warming' : `${snapshot.state}_${snapshot.strength}_vol-${snapshot.volatility}`;

/** Build the full hierarchy fingerprint; unwarm segments degrade honestly. */
export const buildFingerprint = (parts: {
    m1: string | null;
    m5: string | null;
    h1: string | null;
    h4: HtfSnapshot;
    d1: HtfSnapshot;
}): ContextFingerprint => {
    const m1 = parts.m1 ?? 'forming';
    const m5 = parts.m5 ?? 'forming';
    const h1 = parts.h1 ?? 'forming';
    const h4 = describeHtf(parts.h4);
    const d1 = describeHtf(parts.d1);
    return { key: `${d1}|${h4}|${h1}|${m5}|${m1}`, m1, m5, h1, h4, d1 };
};
