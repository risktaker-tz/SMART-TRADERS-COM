import type { Candlestick } from '../indicators';
import { atr, emaSeries, rateOfChange, realizedVolatility, rsi, stdev } from '../indicators';

const candle = (index: number, open: number, high: number, low: number, close: number): Candlestick => ({
    openTime: index * 60,
    closeTime: index * 60 + 60,
    open,
    high,
    low,
    close,
    volumeTicks: 1,
    complete: true,
});

describe('Adaptive Market Intelligence indicators', () => {
    it('computes EMA seeded with SMA and tracks a linear ramp deterministically', () => {
        const values = Array.from({ length: 10 }, (_, index) => index + 1);
        const series = emaSeries(values, 5);
        expect(series).not.toBeNull();
        expect(series![0]).toBeCloseTo(3, 10);
        // For inputs increasing by exactly 1 the EMA satisfies e(n) = n - 2.
        expect(series!.at(-1)).toBeCloseTo(8, 10);
    });

    it('returns null from EMA when warm-up data is insufficient instead of guessing', () => {
        expect(emaSeries([1, 2], 5)).toBeNull();
    });

    it('computes Wilder RSI with known ratios', () => {
        const closes = [100];
        for (let index = 0; index < 7; index += 1) closes.push(closes.at(-1)! + 2);
        for (let index = 0; index < 7; index += 1) closes.push(closes.at(-1)! - 1);
        for (let index = 0; index < 6; index += 1) closes.push(closes.at(-1)!);
        const value = rsi(closes, 14);
        expect(value).toBeCloseTo((100 * 2) / 3, 6);
    });

    it('returns 100 for pure uptrends and guards division by zero', () => {
        const closes = Array.from({ length: 20 }, (_, index) => 100 + index);
        expect(rsi(closes, 14)).toBe(100);
    });

    it('requires period + 1 closes for RSI', () => {
        expect(rsi([1, 2, 3], 14)).toBeNull();
    });

    it('computes ATR with Wilder smoothing over constant ranges', () => {
        const candles = Array.from({ length: 20 }, (_, index) => candle(index, 10, 12, 8, 11));
        expect(atr(candles, 14)).toBeCloseTo(4, 10);
        expect(atr(candles.slice(0, 5), 14)).toBeNull();
    });

    it('computes ROC relative to the close n periods earlier', () => {
        const closes = [100, 100, 100, 100, 100, 100, 110];
        expect(rateOfChange(closes, 5)).toBeCloseTo(10, 10);
        expect(rateOfChange([1, 2], 5)).toBeNull();
    });

    it('computes realized volatility from simple returns', () => {
        const flat = Array.from({ length: 21 }, () => 50);
        expect(realizedVolatility(flat, 20)).toBe(0);
        expect(stdev([1, 2, 3, 4])).toBeCloseTo(Math.sqrt(5 / 3), 10);
    });
});
