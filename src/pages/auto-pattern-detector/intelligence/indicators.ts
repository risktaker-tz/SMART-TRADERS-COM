import type { Candle } from './candles';
import { INDICATOR_PERIODS } from './types';

/**
 * Deterministic indicator mathematics for the adaptive layer. Every function
 * is pure, uses an established formula with explicit warm-up requirements and
 * returns null when history is insufficient — values are never invented.
 *
 *  - EMA: standard exponential average seeded with an SMA of the first period.
 *  - RSI: Wilder's smoothing, period 14.
 *  - ATR: Wilder's smoothing of true range, period 14.
 *  - ADX: Wilder's directional system (DI+/DI-, DX smoothed over the period).
 *  - MACD: EMA(fast) - EMA(slow), signal = EMA(macd, signal period).
 *  - ROC: percent change versus `period` closes earlier.
 */

export const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

export const clamp = (value: number, minimum = 0, maximum = 1): number => Math.min(maximum, Math.max(minimum, value));

const last = <T>(values: T[]): T | undefined => values.at(-1);

export const sma = (values: number[], period: number): number | null => {
    if (period < 1 || values.length < period) return null;
    let total = 0;
    for (let index = values.length - period; index < values.length; index += 1) total += values[index];
    return total / period;
};

export const emaSeries = (values: number[], period: number): number[] | null => {
    if (period < 1 || values.length < period) return null;
    const series: number[] = [];
    let previous = 0;
    for (let index = 0; index < period; index += 1) previous += values[index];
    previous /= period;
    series.push(previous);
    const multiplier = 2 / (period + 1);
    for (let index = period; index < values.length; index += 1) {
        previous = (values[index] - previous) * multiplier + previous;
        series.push(previous);
    }
    return series;
};

export const emaLast = (values: number[], period: number): number | null =>
    last(emaSeries(values, period) ?? []) ?? null;

/** Normalised slope of the fast EMA over the recent lookback, in ATR units per candle. */
export const emaSlope = (
    values: number[],
    period: number,
    lookback: number,
    atrValue: number | null
): number | null => {
    const series = emaSeries(values, period);
    if (!series || series.length < lookback + 1) return null;
    const now = last(series)!;
    const before = series[series.length - 1 - lookback];
    const normaliser = atrValue && atrValue > 0 ? atrValue : Math.abs(now) || 1;
    return (now - before) / lookback / normaliser;
};

export const rsiWilder = (closes: number[], period = INDICATOR_PERIODS.rsi): number | null => {
    if (period < 1 || closes.length < period + 1) return null;
    let gainTotal = 0;
    let lossTotal = 0;
    for (let index = 1; index <= period; index += 1) {
        const change = closes[index] - closes[index - 1];
        if (change >= 0) gainTotal += change;
        else lossTotal -= change;
    }
    let averageGain = gainTotal / period;
    let averageLoss = lossTotal / period;
    for (let index = period + 1; index < closes.length; index += 1) {
        const change = closes[index] - closes[index - 1];
        const gain = change > 0 ? change : 0;
        const loss = change < 0 ? -change : 0;
        averageGain = (averageGain * (period - 1) + gain) / period;
        averageLoss = (averageLoss * (period - 1) + loss) / period;
    }
    if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
    const relativeStrength = averageGain / averageLoss;
    return 100 - 100 / (1 + relativeStrength);
};

export const atrWilder = (candles: Candle[], period = INDICATOR_PERIODS.atr): number | null => {
    if (period < 1 || candles.length < period + 1) return null;
    const trueRanges: number[] = [];
    for (let index = 1; index < candles.length; index += 1) {
        const current = candles[index];
        const previousClose = candles[index - 1].close;
        trueRanges.push(
            Math.max(
                current.high - current.low,
                Math.abs(current.high - previousClose),
                Math.abs(current.low - previousClose)
            )
        );
    }
    let value = 0;
    for (let index = 0; index < period; index += 1) value += trueRanges[index];
    value /= period;
    for (let index = period; index < trueRanges.length; index += 1) {
        value = (value * (period - 1) + trueRanges[index]) / period;
    }
    return value;
};

export interface AdxReading {
    adx: number;
    plusDi: number;
    minusDi: number;
}

/** Wilder's ADX. Requires at least 2 × period + 1 candles to produce a value. */
export const adxWilder = (candles: Candle[], period = INDICATOR_PERIODS.adx): AdxReading | null => {
    if (period < 2 || candles.length < period * 2 + 1) return null;
    const plusDm: number[] = [];
    const minusDm: number[] = [];
    const tr: number[] = [];
    for (let index = 1; index < candles.length; index += 1) {
        const current = candles[index];
        const previous = candles[index - 1];
        const upMove = current.high - previous.high;
        const downMove = previous.low - current.low;
        plusDm.push(upMove > downMove && upMove > 0 ? upMove : 0);
        minusDm.push(downMove > upMove && downMove > 0 ? downMove : 0);
        tr.push(
            Math.max(
                current.high - current.low,
                Math.abs(current.high - previous.close),
                Math.abs(current.low - previous.close)
            )
        );
    }
    const smooth = (values: number[]): number[] => {
        const out: number[] = [];
        let running = 0;
        for (let index = 0; index < period; index += 1) running += values[index];
        out.push(running);
        for (let index = period; index < values.length; index += 1) {
            running = running - running / period + values[index];
            out.push(running);
        }
        return out;
    };
    const smoothPlus = smooth(plusDm);
    const smoothMinus = smooth(minusDm);
    const smoothTr = smooth(tr);
    const dxValues: number[] = [];
    let plusDi = 0;
    let minusDi = 0;
    for (let index = 0; index < smoothTr.length; index += 1) {
        if (smoothTr[index] === 0) continue;
        plusDi = (100 * smoothPlus[index]) / smoothTr[index];
        minusDi = (100 * smoothMinus[index]) / smoothTr[index];
        const sum = plusDi + minusDi;
        dxValues.push(sum === 0 ? 0 : (100 * Math.abs(plusDi - minusDi)) / sum);
    }
    if (dxValues.length < period) return null;
    let adx = 0;
    for (let index = 0; index < period; index += 1) adx += dxValues[index];
    adx /= period;
    for (let index = period; index < dxValues.length; index += 1) {
        adx = (adx * (period - 1) + dxValues[index]) / period;
    }
    return { adx, plusDi, minusDi };
};

export interface MacdReading {
    macd: number;
    signal: number;
    histogram: number;
}

export const macd = (
    closes: number[],
    fastPeriod = INDICATOR_PERIODS.macdFast,
    slowPeriod = INDICATOR_PERIODS.macdSlow,
    signalPeriod = INDICATOR_PERIODS.macdSignal
): MacdReading | null => {
    if (closes.length < slowPeriod + signalPeriod) return null;
    const fast = emaSeries(closes, fastPeriod);
    const slow = emaSeries(closes, slowPeriod);
    if (!fast || !slow) return null;
    // Align tails: both series end at the latest close.
    const offset = fast.length - slow.length;
    if (offset < 0) return null;
    const macdLine: number[] = [];
    for (let index = 0; index < slow.length; index += 1) macdLine.push(fast[index + offset] - slow[index]);
    const signal = emaSeries(macdLine, signalPeriod);
    if (!signal) return null;
    const macdValue = last(macdLine)!;
    const signalValue = last(signal)!;
    return { macd: macdValue, signal: signalValue, histogram: macdValue - signalValue };
};

export const rateOfChange = (closes: number[], period = INDICATOR_PERIODS.roc): number | null => {
    if (period < 1 || closes.length < period + 1) return null;
    const reference = closes[closes.length - 1 - period];
    if (!Number.isFinite(reference) || reference === 0) return null;
    return ((last(closes)! - reference) / reference) * 100;
};

export const stdev = (values: number[]): number | null => {
    if (values.length < 2) return null;
    const averageValue = values.reduce((total, value) => total + value, 0) / values.length;
    const variance = values.reduce((total, value) => total + (value - averageValue) ** 2, 0) / (values.length - 1);
    return Math.sqrt(variance);
};

export const medianRange = (candles: Candle[], lookback: number): number => {
    const ranges = candles.slice(-lookback).map(candle => Math.max(candle.high - candle.low, Number.EPSILON));
    if (!ranges.length) return 0;
    const sorted = [...ranges].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)];
};
