/**
 * Deterministic indicator mathematics for the Adaptive Market Intelligence
 * layer. Every function is pure, has an explicit warm-up contract and never
 * invents values: insufficient history yields null instead of a guess.
 */

export interface Candlestick {
    openTime: number;
    closeTime: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volumeTicks: number;
    complete: boolean;
}

export const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

export const sma = (values: number[], period: number): number | null => {
    if (period < 1 || values.length < period) return null;
    let total = 0;
    for (let index = values.length - period; index < values.length; index += 1) total += values[index];
    return total / period;
};

/** Standard exponential moving average seeded with an SMA of the first `period` closes. */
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

export const ema = (values: number[], period: number): number | null => emaSeries(values, period)?.at(-1) ?? null;

/** Wilder's RSI with SMA seed; requires at least period + 1 closes. */
export const rsi = (closes: number[], period = 14): number | null => {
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

/** Wilder's Average True Range over completed candles; requires at least `period` candles. */
export const atr = (candles: Candlestick[], period = 14): number | null => {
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

/** Rate of change in percent between the latest close and `period` closes earlier. */
export const rateOfChange = (closes: number[], period = 10): number | null => {
    if (period < 1 || closes.length < period + 1) return null;
    const reference = closes[closes.length - 1 - period];
    if (!Number.isFinite(reference) || reference === 0) return null;
    return ((closes[closes.length - 1] - reference) / reference) * 100;
};

export const stdev = (values: number[]): number | null => {
    if (values.length < 2) return null;
    const averageValue = values.reduce((total, value) => total + value, 0) / values.length;
    const variance = values.reduce((total, value) => total + (value - averageValue) ** 2, 0) / (values.length - 1);
    return Math.sqrt(variance);
};

/** Realized volatility: standard deviation of the last `period` log-free simple returns. */
export const realizedVolatility = (closes: number[], period = 20): number | null => {
    if (closes.length < period + 1) return null;
    const returns: number[] = [];
    for (let index = closes.length - period; index < closes.length; index += 1) {
        const previous = closes[index - 1];
        if (!Number.isFinite(previous) || previous === 0) return null;
        returns.push((closes[index] - previous) / previous);
    }
    return stdev(returns);
};

export interface TrendAssessment {
    regime: 'trend_up' | 'trend_down' | 'range';
    strength: 'strong' | 'weak';
    spreadRatio: number;
    slopeRatio: number;
    consistency: number;
}

/**
 * Trend from quantitative evidence only: EMA relationship, normalized slope
 * over recent closes, and directional consistency of the last few closes.
 */
export const assessTrend = (
    closes: number[],
    fastPeriod = 20,
    slowPeriod = 50,
    atrValue: number | null
): TrendAssessment | null => {
    if (closes.length < slowPeriod + 5) return null;
    const fastSeries = emaSeries(closes, fastPeriod);
    const slowSeries = emaSeries(closes, slowPeriod);
    if (!fastSeries || !slowSeries) return null;
    const fast = fastSeries.at(-1)!;
    const slow = slowSeries.at(-1)!;
    const normalizer = atrValue && atrValue > 0 ? atrValue : Math.abs(slow) || 1;
    const spreadRatio = (fast - slow) / normalizer;
    const lookback = Math.min(5, fastSeries.length - 1);
    const slope = (fast - fastSeries[fastSeries.length - 1 - lookback]) / lookback / normalizer;
    let upMoves = 0;
    let downMoves = 0;
    for (let index = closes.length - 6; index < closes.length; index += 1) {
        if (index <= 0) continue;
        const change = closes[index] - closes[index - 1];
        if (change > 0) upMoves += 1;
        else if (change < 0) downMoves += 1;
    }
    const consistency = Math.abs(upMoves - downMoves) / Math.max(1, upMoves + downMoves);
    const regime = spreadRatio > 0.08 ? 'trend_up' : spreadRatio < -0.08 ? 'trend_down' : 'range';
    const strengthScore = Math.max(Math.abs(spreadRatio), Math.abs(slope));
    return {
        regime,
        strength: strengthScore >= 0.35 && consistency >= 0.4 ? 'strong' : 'weak',
        spreadRatio,
        slopeRatio: slope,
        consistency,
    };
};
