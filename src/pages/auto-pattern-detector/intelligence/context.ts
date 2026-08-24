import type { Candle } from './candles';
import { adxWilder, atrWilder, clamp, emaLast, emaSlope, macd, medianRange, round4, rsiWilder } from './indicators';
import type { Alignment, Direction, HierarchyContext, MomentumState, TimeframeState, VolatilityBand } from './types';
import { INDICATOR_PERIODS } from './types';
/**
 * Hierarchical context engine.
 *
 * Each timeframe's state is classified strictly from its own completed candle
 * series (1H from 1H candles, 5M from 5M candles, 1M from completed 1M
 * candles) — never from separate raw-tick collections. Classification is
 * deterministic and returns null until indicator warm-up requirements are met.
 */

const EMA_SLOPE_LOOKBACK = 5;
const DIRECTION_SPREAD_THRESHOLD = 0.08;
const ADX_RANGING = 20;
const ADX_STRONG = 25;
const RSI_MILD = 45;
const RSI_STRONG = 60;
const ATR_LOW_RATIO = 0.7;
const ATR_HIGH_RATIO = 1.4;

export const minimumWarmupCandles = (): number => INDICATOR_PERIODS.emaSlow + EMA_SLOPE_LOOKBACK + 2;

const momentumFrom = (rsiValue: number, histogram: number): MomentumState => {
    if (rsiValue >= RSI_STRONG && histogram > 0) return 'bullish_strong';
    if (rsiValue >= RSI_MILD) return 'bullish_mild';
    if (rsiValue <= 100 - RSI_STRONG && histogram < 0) return 'bearish_strong';
    if (rsiValue <= 100 - RSI_MILD) return 'bearish_mild';
    return 'neutral';
};

/** Classify one timeframe from its completed candle series. */
export const classifyTimeframe = (candles: Candle[]): TimeframeState | null => {
    if (candles.length < minimumWarmupCandles()) return null;
    const closes = candles.map(candle => candle.close);
    const atrValue = atrWilder(candles.slice(-(INDICATOR_PERIODS.atr * 3 + 10)), INDICATOR_PERIODS.atr);
    const fastEma = emaLast(closes, INDICATOR_PERIODS.emaFast);
    const slowEma = emaLast(closes, INDICATOR_PERIODS.emaSlow);
    const slope = emaSlope(closes, INDICATOR_PERIODS.emaFast, EMA_SLOPE_LOOKBACK, atrValue);
    const adxReading = adxWilder(candles, INDICATOR_PERIODS.adx);
    const rsiValue = rsiWilder(closes, INDICATOR_PERIODS.rsi);
    const macdReading = macd(closes);
    if (
        fastEma === null ||
        slowEma === null ||
        atrValue === null ||
        !atrValue ||
        slope === null ||
        !adxReading ||
        rsiValue === null ||
        !macdReading
    ) {
        return null;
    }
    const spread = (fastEma - slowEma) / atrValue;
    const direction: Direction =
        spread > DIRECTION_SPREAD_THRESHOLD ? 'bullish' : spread < -DIRECTION_SPREAD_THRESHOLD ? 'bearish' : 'neutral';
    const trendStrength = adxReading.adx >= ADX_STRONG ? 'strong' : adxReading.adx >= ADX_RANGING ? 'weak' : 'ranging';
    const momentum = momentumFrom(rsiValue, macdReading.histogram);

    const medianRangeValue = medianRange(candles, 30);
    const volatility: VolatilityBand =
        medianRangeValue > 0
            ? atrValue > medianRangeValue * ATR_HIGH_RATIO
                ? 'high'
                : atrValue < medianRangeValue * ATR_LOW_RATIO
                  ? 'low'
                  : 'normal'
            : 'normal';

    const lastCandle = candles[candles.length - 1];
    const previousCandle = candles.length >= 2 ? candles[candles.length - 2] : null;
    const range = Math.max(lastCandle.high - lastCandle.low, Number.EPSILON);
    const body = Math.abs(lastCandle.close - lastCandle.open);
    const previousRange = previousCandle ? Math.max(previousCandle.high - previousCandle.low, Number.EPSILON) : range;
    const candle = {
        direction:
            lastCandle.close > lastCandle.open
                ? ('bullish' as Direction)
                : lastCandle.close < lastCandle.open
                  ? ('bearish' as Direction)
                  : ('neutral' as Direction),
        bodyRatio: round4(clamp(body / range)),
        upperWickRatio: round4(clamp((lastCandle.high - Math.max(lastCandle.open, lastCandle.close)) / range)),
        lowerWickRatio: round4(clamp((Math.min(lastCandle.open, lastCandle.close) - lastCandle.low) / range)),
        rangeExpansion: round4((lastCandle.high - lastCandle.low) / previousRange),
    };

    return {
        version: 1,
        computedFromCandleOpenTime: lastCandle.openTime,
        direction,
        trendStrength,
        momentum,
        volatility,
        candle,
        evidence: {
            emaSpread: round4(spread),
            emaSlope: round4(slope),
            adx: Math.round(adxReading.adx * 100) / 100,
            rsi: Math.round(rsiValue * 100) / 100,
            macdHistogram: round4(macdReading.histogram),
            atrRatio: medianRangeValue > 0 ? round4(atrValue / medianRangeValue) : 1,
        },
    };
};

export const alignmentOf = (lower: TimeframeState | null, higher: TimeframeState | null): Alignment | null => {
    if (!lower || !higher) return null;
    if (lower.direction === 'neutral' || higher.direction === 'neutral') return 'transition';
    return lower.direction === higher.direction ? 'aligned' : 'opposing';
};

/**
 * Read the decision hierarchy top-down: 1H first, then 5M inside that 1H
 * environment, then completed-1M context inside both. All inputs are
 * completed-candle series owned by this market's worker.
 */
export const readHierarchy = (
    h1Candles: Candle[],
    m5Candles: Candle[],
    m1ClosedCandles: Candle[]
): HierarchyContext => {
    const h1 = classifyTimeframe(h1Candles);
    const m5 = classifyTimeframe(m5Candles);
    const m1 = classifyTimeframe(m1ClosedCandles);
    return {
        h1,
        m5,
        m1,
        m5ToH1: alignmentOf(m5, h1),
        m1ToM5: alignmentOf(m1, m5),
    };
};

/**
 * Deterministic discretised key describing the hierarchical environment.
 * Timeframes whose indicators are still warming contribute an explicit
 * `forming` segment so learning can begin immediately at coarse resolution
 * and naturally refines as higher-timeframe context matures.
 */
export const hierarchyContextKey = (context: HierarchyContext): string => {
    const { h1, m5, m1 } = context;
    const h1Segment = h1 ? `h1:${h1.direction}:${h1.trendStrength}` : 'h1:forming';
    let m5Segment = 'm5:forming';
    if (m5) {
        const alignment = h1 ? alignmentOf(m5, h1) : null;
        m5Segment = `m5:${m5.direction}:${alignment ?? 'forming'}`;
    }
    const m1Segment = m1 ? `m1:${m1.direction}:${m1.momentum}:${m1.volatility}` : 'm1:forming';
    return [h1Segment, m5Segment, m1Segment].join('|');
};
