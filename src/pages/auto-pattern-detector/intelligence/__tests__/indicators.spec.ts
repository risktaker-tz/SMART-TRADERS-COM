import type { Candle } from '../candles';
import { adxWilder, atrWilder, emaLast, macd, rateOfChange, rsiWilder, sma } from '../indicators';

const candle = (index: number, open: number, high: number, low: number, close: number): Candle => ({
    openTime: index * 60,
    open,
    high,
    low,
    close,
    tickCount: 1,
});

describe('indicator framework determinism', () => {
    it('computes SMA and SMA-seeded EMA exactly', () => {
        const values = Array.from({ length: 10 }, (_, index) => index + 1);
        expect(sma(values, 5)).toBe(8);
        // Linear ramp ⇒ EMA satisfies e(n) = n - 2 for period 5.
        expect(emaLast(values, 5)).toBeCloseTo(8, 10);
        expect(emaLast([1, 2], 5)).toBeNull();
    });

    it('computes Wilder RSI from known gains and losses', () => {
        const closes = [100];
        for (let index = 0; index < 7; index += 1) closes.push(closes[closes.length - 1] + 2);
        for (let index = 0; index < 7; index += 1) closes.push(closes[closes.length - 1] - 1);
        for (let index = 0; index < 6; index += 1) closes.push(closes[closes.length - 1]);
        expect(rsiWilder(closes, 14)).toBeCloseTo((100 * 2) / 3, 6);
        expect(
            rsiWilder(
                Array.from({ length: 20 }, (_, index) => 100 + index),
                14
            )
        ).toBe(100);
        expect(rsiWilder([1, 2, 3], 14)).toBeNull();
    });

    it('computes Wilder ATR over constant ranges', () => {
        const candles = Array.from({ length: 30 }, (_, index) => candle(index, 10, 12, 8, 11));
        expect(atrWilder(candles, 14)).toBeCloseTo(4, 10);
        expect(atrWilder(candles.slice(0, 5), 14)).toBeNull();
    });

    it('rates a strongly trending series with high ADX and a choppy series with low ADX', () => {
        const trending: Candle[] = [];
        let risingPrice = 100;
        for (let index = 0; index < 80; index += 1) {
            risingPrice += 1;
            trending.push(candle(index, risingPrice - 1, risingPrice, risingPrice - 1.5, risingPrice));
        }
        const trendingAdx = adxWilder(trending, 14)!;
        expect(trendingAdx.adx).toBeGreaterThan(25);

        const choppy: Candle[] = [];
        for (let index = 0; index < 80; index += 1) {
            const even = index % 2 === 0;
            choppy.push(candle(index, even ? 100 : 102, even ? 103 : 101, even ? 99 : 101, even ? 101 : 100));
        }
        const choppyAdx = adxWilder(choppy, 14)!;
        expect(choppyAdx.adx).toBeLessThan(trendingAdx.adx);
        expect(adxWilder(choppy.slice(0, 20), 14)).toBeNull();
    });

    it('computes MACD line, signal and histogram', () => {
        const rising = Array.from({ length: 60 }, (_, index) => 100 + index);
        const reading = macd(rising)!;
        expect(reading.macd).toBeGreaterThan(0);
        expect(reading.histogram).toBeCloseTo(reading.macd - reading.signal, 10);
        expect(macd(rising.slice(0, 20))).toBeNull();
    });

    it('computes ROC against the close n periods earlier', () => {
        const closes = [100, 100, 100, 100, 100, 100, 110];
        expect(rateOfChange(closes, 5)).toBeCloseTo(10, 10);
        expect(rateOfChange([1, 2], 5)).toBeNull();
    });
});
