import type { Candlestick } from './indicators';
import { assessTrend, atr, rateOfChange, rsi } from './indicators';
import type {
    CandleFeatureSnapshot,
    FeatureSnapshot,
    MarketRegime,
    MomentumBand,
    RegimeStrength,
    VolatilityBand,
} from './types';

export const FEATURE_VERSION = 1;

const RSI_PERIOD = 14;
const ATR_PERIOD = 14;
const ROC_PERIOD = 10;

export const describeCandle = (candle: Candlestick): CandleFeatureSnapshot => {
    const range = Math.max(candle.high - candle.low, Number.EPSILON);
    const body = Math.abs(candle.close - candle.open);
    const upperWick = candle.high - Math.max(candle.open, candle.close);
    const lowerWick = Math.min(candle.open, candle.close) - candle.low;
    return {
        direction: candle.close > candle.open ? 'up' : candle.close < candle.open ? 'down' : 'flat',
        bodyRatio: body / range,
        upperWickRatio: upperWick / range,
        lowerWickRatio: lowerWick / range,
        rangeExpansion: 0,
    };
};

/**
 * Snapshot built strictly from completed candles plus the explicitly-flagged
 * forming candle. Returns null while indicator warm-up requirements are not
 * met — no fabricated values.
 */
export const buildFeatureSnapshot = (
    closed1m: Candlestick[],
    forming1m: Candlestick | null,
    capturedAtEpoch: number
): FeatureSnapshot | null => {
    if (closed1m.length < 60) return null;
    const closes = closed1m.map(candle => candle.close);
    const atrValue = atr(closed1m.slice(-(ATR_PERIOD + 40)), ATR_PERIOD);
    const rsiValue = rsi(closes, RSI_PERIOD);
    const rocValue = rateOfChange(closes, ROC_PERIOD);
    const trend = assessTrend(closes, 20, 50, atrValue);
    if (atrValue === null || rsiValue === null || rocValue === null || !trend) return null;

    const recentRanges = closed1m.slice(-30).map(candle => Math.max(candle.high - candle.low, Number.EPSILON));
    const medianRange = [...recentRanges].sort((left, right) => left - right)[Math.floor(recentRanges.length / 2)];
    const volatilityBand: VolatilityBand =
        medianRange > 0
            ? atrValue > medianRange * 1.4
                ? 'high'
                : atrValue < medianRange * 0.7
                  ? 'low'
                  : 'normal'
            : 'normal';
    const momentum: MomentumBand = rsiValue < 35 ? 'oversold' : rsiValue > 65 ? 'overbought' : 'neutral';

    const previousRange =
        closed1m.length >= 2
            ? Math.max(closed1m[closed1m.length - 2].high - closed1m[closed1m.length - 2].low, Number.EPSILON)
            : null;
    let lastCandle = describeCandle(closed1m[closed1m.length - 1]);
    lastCandle = {
        ...lastCandle,
        rangeExpansion: previousRange && forming1m ? Math.min(3, (forming1m.high - forming1m.low) / previousRange) : 0,
    };

    return {
        version: FEATURE_VERSION,
        capturedAtEpoch,
        candleLive: Boolean(forming1m),
        regime: trend.regime as MarketRegime,
        regimeStrength: trend.strength as RegimeStrength,
        momentum,
        volatility: volatilityBand,
        rsi14: rsiValue,
        atrRatio: medianRange > 0 ? atrValue / medianRange : 1,
        roc10: rocValue,
        emaSpread: trend.spreadRatio,
        trendConsistency: trend.consistency,
        candle: lastCandle,
    };
};

/**
 * Deterministic discretized bucket key. Continuous values are binned so that
 * evidence accumulates statistically instead of overfitting to raw floats.
 */
export const bucketKeyFor = (kind: string, barrier: number | null, features: FeatureSnapshot): string =>
    [
        kind,
        barrier === null ? 'x' : String(barrier),
        features.regime,
        features.regimeStrength,
        features.momentum,
        features.volatility,
        features.candle.direction,
        features.rsi14 < 35 ? 'rsi_low' : features.rsi14 > 65 ? 'rsi_high' : 'rsi_mid',
        features.roc10 < -0.15 ? 'roc_neg' : features.roc10 > 0.15 ? 'roc_pos' : 'roc_flat',
    ].join('|');
