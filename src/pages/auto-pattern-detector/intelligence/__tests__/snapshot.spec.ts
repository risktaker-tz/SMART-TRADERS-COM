import type { DigitMinuteStats } from '../digitStats';
import { analyzeMinuteDigits } from '../digitStats';
import { buildMinuteSnapshot, renderMinuteConclusion } from '../snapshot';
import type { MinutePatternObservation, TimeframeState } from '../types';
import { INTELLIGENCE_SCHEMA_VERSION } from '../types';

const counts = (distribution: number[]): number[] => Array.from({ length: 10 }, (_, digit) => distribution[digit] ?? 0);

const stats = (over: Partial<DigitMinuteStats> = {}): DigitMinuteStats =>
    analyzeMinuteDigits({ counts: counts([10, 10, 10, 10, 10, 10, 10, 10, 10, 10]), totalTicks: 100, ...over });

const state = (direction: 'bullish' | 'bearish' | 'neutral'): TimeframeState => ({
    version: 1,
    computedFromCandleOpenTime: 0,
    direction,
    trendStrength: 'strong',
    momentum: 'bullish_mild',
    volatility: 'normal',
    candle: { direction, bodyRatio: 0.6, upperWickRatio: 0.2, lowerWickRatio: 0.2, rangeExpansion: 1 },
    evidence: { emaSpread: 0.3, emaSlope: 0.05, adx: 30, rsi: 58, macdHistogram: 0.4, atrRatio: 1.1 },
});

const pattern = (id: string): MinutePatternObservation => ({
    activationId: id,
    targetId: id,
    label: 'Over 2',
    kind: 'over',
    triggerDigit: 5,
    contextDigits: [5],
    contextKey: 'k',
});

const baseInput = (overrides: Record<string, unknown> = {}) => ({
    loginId: 'CR1',
    symbol: 'R_10',
    minuteStartEpoch: 60_000,
    minuteEndEpoch: 60_060,
    ohlc: { open: 100, high: 101, low: 99, close: 100.5 },
    tickCount: 100,
    digits: stats(),
    patterns: [] as MinutePatternObservation[],
    m1: state('bullish'),
    m5Ref: { state: state('bullish'), candleOpenTime: 57_000 },
    h1Ref: { state: state('bullish'), candleOpenTime: 3_600 },
    quality: { complete: true, partial: false, hydrationOk: true, indicatorsWarm: true },
    ...overrides,
});

describe('minute digit statistics', () => {
    it('detects higher/lower skew from the mathematical halves without any contract assumption', () => {
        const lowerSkewed = analyzeMinuteDigits({
            counts: counts([25, 20, 15, 10, 8, 6, 6, 4, 3, 3]),
            totalTicks: 100,
        });
        expect(lowerSkewed.skew).toBe('lower_skewed');
        const higherSkewed = analyzeMinuteDigits({
            counts: counts([3, 3, 4, 6, 6, 8, 10, 15, 20, 25]),
            totalTicks: 100,
        });
        expect(higherSkewed.skew).toBe('higher_skewed');
        const balanced = analyzeMinuteDigits({ counts: counts(Array(10).fill(10)), totalTicks: 100 });
        expect(balanced.skew).toBe('balanced');
        expect(balanced.barrierRelative).toBeUndefined();
    });

    it('reports barrier-relative counts only when an applicable configured barrier exists', () => {
        const withBarrier = analyzeMinuteDigits({
            counts: counts([5, 5, 5, 5, 5, 15, 15, 15, 15, 15]),
            totalTicks: 100,
            barrier: 4,
        });
        expect(withBarrier.barrierRelative).toMatchObject({ barrier: 4, above: 75, below: 20, equal: 5 });
        expect(withBarrier.barrierRelative!.leaning).toBe('above_barrier');
    });

    it('flags concentration and repeated clusters', () => {
        const concentrated = analyzeMinuteDigits({ counts: counts([40, 40, 5, 5, 2, 2, 2, 2, 1, 1]), totalTicks: 100 });
        expect(concentrated.concentration).toBe('concentrated');
        expect(concentrated.notable).toBe(true);
    });
});

describe('minute learning snapshot & conclusion', () => {
    it('builds a compact versioned snapshot with parent references and reason codes', () => {
        const snapshot = buildMinuteSnapshot(
            baseInput({ digits: stats(), patterns: [pattern('a-1')] }) as Parameters<typeof buildMinuteSnapshot>[0]
        );
        expect(snapshot.schemaVersion).toBe(INTELLIGENCE_SCHEMA_VERSION);
        expect(snapshot.m5Ref.candleOpenTime).toBe(57_000);
        expect(snapshot.h1Ref.candleOpenTime).toBe(3_600);
        expect(snapshot.conclusion.codes).toContain('H1_BULLISH_STRONG');
        expect(snapshot.conclusion.codes).toContain('M5_BULLISH_ALIGNED');
        expect(snapshot.conclusion.codes).toContain('M1_CLOSE_BULLISH');
        expect(snapshot.conclusion.codes).toContain('LEARNING_INSUFFICIENT_EVIDENCE');
    });

    it('renders association wording, never causation, and admits insufficient evidence', () => {
        const snapshot = buildMinuteSnapshot(baseInput() as Parameters<typeof buildMinuteSnapshot>[0]);
        const text = renderMinuteConclusion(snapshot, 'Volatility 10 Index');
        expect(text).toContain('Volatility 10 Index');
        expect(text.toLowerCase()).toContain('hourly context is bullish');
        expect(text).toContain('aligned with the hourly trend');
        expect(text).toContain('not a proven cause');
        expect(text).toContain('not yet enough evidence');
        expect(text.toLowerCase()).not.toContain('caused');
    });

    it('renders barrier-relative phrasing only from the configured barrier', () => {
        const snapshot = buildMinuteSnapshot(
            baseInput({
                digits: analyzeMinuteDigits({
                    counts: counts([2, 2, 3, 3, 5, 15, 18, 18, 17, 17]),
                    totalTicks: 100,
                    barrier: 4,
                }),
            }) as Parameters<typeof buildMinuteSnapshot>[0]
        );
        const text = renderMinuteConclusion(snapshot, 'V10');
        expect(text).toContain('configured barrier 4');
    });

    it('marks partial intervals as excluded from long-term learning', () => {
        const snapshot = buildMinuteSnapshot(
            baseInput({
                quality: { complete: false, partial: true, hydrationOk: true, indicatorsWarm: true },
            }) as Parameters<typeof buildMinuteSnapshot>[0]
        );
        expect(snapshot.quality.partial).toBe(true);
        expect(renderMinuteConclusion(snapshot, 'V10')).toContain('excluded from long-term learning');
    });
});
