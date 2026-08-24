import type { DigitMinuteStats } from './digitStats';
import type {
    MinuteConclusionPayload,
    MinuteLearningSnapshot,
    MinutePatternObservation,
    TimeframeState,
} from './types';
import { INTELLIGENCE_SCHEMA_VERSION } from './types';

/**
 * Minute Learning Snapshot construction and the per-market Minute Intelligence
 * Conclusion.
 *
 * The durable source of truth is the compact structured snapshot plus its
 * machine-readable conclusion codes/metrics; the user-facing sentence is
 * rendered deterministically from that structured evidence and is never the
 * primary stored dataset. Conclusions describe observed association only —
 * never unsupported causation — and are honest when evidence is insufficient.
 */

export interface SnapshotInput {
    loginId: string;
    symbol: string;
    minuteStartEpoch: number;
    minuteEndEpoch: number;
    ohlc: { open: number; high: number; low: number; close: number };
    tickCount: number;
    digits: DigitMinuteStats;
    patterns: MinutePatternObservation[];
    m1: TimeframeState | null;
    m5Ref: { state: TimeframeState | null; candleOpenTime: number | null };
    h1Ref: { state: TimeframeState | null; candleOpenTime: number | null };
    quality: { complete: boolean; partial: boolean; hydrationOk: boolean; indicatorsWarm: boolean };
    /** Verdicts for relationships whose outcomes resolved during this minute. */
    relationshipVerdicts?: Array<{ label: string; verdict: 'reinforced' | 'weakened' | 'neutral' }>;
}

const m5AlignmentCode = (input: SnapshotInput): string => {
    const m5 = input.m5Ref.state;
    const h1 = input.h1Ref.state;
    if (!m5 || !h1) return 'FORMING';
    if (m5.direction !== 'neutral' && m5.direction === h1.direction) return 'ALIGNED';
    if (m5.direction === 'neutral' || h1.direction === 'neutral') return 'TRANSITION';
    return 'OPPOSING';
};

const buildConclusionPayload = (input: SnapshotInput): MinuteConclusionPayload => {
    const codes: string[] = [];
    const metrics: Record<string, number | string> = {};

    if (input.quality.partial) codes.push('PARTIAL_MINUTE_EXCLUDED');

    metrics.minuteTicks = input.tickCount;
    metrics.upperHalfShare = Math.round(input.digits.upperHalfShare * 1000) / 1000;
    metrics.topThreeShare = Math.round(input.digits.topThreeShare * 1000) / 1000;
    metrics.maxRepeatRun = input.digits.maxRepeatRun;

    codes.push(
        input.h1Ref.state
            ? `H1_${input.h1Ref.state.direction.toUpperCase()}_${input.h1Ref.state.trendStrength.toUpperCase()}`
            : 'H1_FORMING'
    );
    codes.push(
        input.m5Ref.state ? `M5_${input.m5Ref.state.direction.toUpperCase()}_${m5AlignmentCode(input)}` : 'M5_FORMING'
    );
    codes.push(input.m1 ? `M1_CLOSE_${input.m1.candle.direction.toUpperCase()}` : 'M1_FORMING');

    codes.push(`DIGITS_${input.digits.skew.toUpperCase()}`);
    if (input.digits.balance === 'notable_imbalance') codes.push('DIGITS_IMBALANCED');
    if (input.digits.concentration !== 'normal_spread')
        codes.push(`DIGITS_${input.digits.concentration.toUpperCase()}`);
    metrics.minuteTicks = input.tickCount;
    metrics.upperHalfShare = Math.round(input.digits.upperHalfShare * 1000) / 1000;
    metrics.topThreeShare = Math.round(input.digits.topThreeShare * 1000) / 1000;
    metrics.maxRepeatRun = input.digits.maxRepeatRun;

    if (input.digits.barrierRelative) {
        codes.push(`BARRIER_REL_${input.digits.barrierRelative.leaning.toUpperCase()}`);
        metrics.configuredBarrier = input.digits.barrierRelative.barrier;
        metrics.aboveBarrier = input.digits.barrierRelative.above;
        metrics.belowBarrier = input.digits.barrierRelative.below;
    }

    input.patterns.slice(0, 8).forEach(pattern => codes.push(`PATTERN_SEEN:${pattern.targetId}`));
    if (!input.quality.indicatorsWarm) codes.push('INDICATORS_WARMING');
    if (!input.quality.hydrationOk) codes.push('DATA_QUALITY_DEGRADED');

    const verdicts = input.relationshipVerdicts ?? [];
    verdicts.forEach(verdict => codes.push(`RELATIONSHIP_${verdict.verdict.toUpperCase()}`));
    if (!verdicts.length) codes.push('LEARNING_INSUFFICIENT_EVIDENCE');

    return { codes, metrics };
};

export const buildMinuteSnapshot = (input: SnapshotInput): MinuteLearningSnapshot => {
    return {
        schemaVersion: INTELLIGENCE_SCHEMA_VERSION,
        loginId: input.loginId,
        symbol: input.symbol,
        minuteStartEpoch: input.minuteStartEpoch,
        minuteEndEpoch: input.minuteEndEpoch,
        ohlc: { ...input.ohlc },
        tickCount: input.tickCount,
        digits: input.digits,
        patterns: input.patterns.map(pattern => ({ ...pattern, contextDigits: [...pattern.contextDigits] })),
        m1: input.m1 ? { ...input.m1, candle: { ...input.m1.candle }, evidence: { ...input.m1.evidence } } : null,
        m5Ref: {
            state: input.m5Ref.state
                ? {
                      ...input.m5Ref.state,
                      candle: { ...input.m5Ref.state.candle },
                      evidence: { ...input.m5Ref.state.evidence },
                  }
                : null,
            candleOpenTime: input.m5Ref.candleOpenTime,
        },
        h1Ref: {
            state: input.h1Ref.state
                ? {
                      ...input.h1Ref.state,
                      candle: { ...input.h1Ref.state.candle },
                      evidence: { ...input.h1Ref.state.evidence },
                  }
                : null,
            candleOpenTime: input.h1Ref.candleOpenTime,
        },
        quality: { ...input.quality },
        conclusion: buildConclusionPayload(input),
    };
};

const directionPhrase = (state: TimeframeState | null): string => {
    if (!state) return 'still forming';
    if (state.direction === 'bullish') return `bullish (${state.trendStrength} trend)`;
    if (state.direction === 'bearish') return `bearish (${state.trendStrength} trend)`;
    return 'neutral/ranging';
};

const strengthWord = (state: TimeframeState): string =>
    state.trendStrength === 'strong' ? 'strong' : state.trendStrength === 'weak' ? 'moderate' : 'little to no';

const momentumWord = (state: TimeframeState): string => {
    switch (state.momentum) {
        case 'bullish_strong':
            return 'strong bullish momentum';
        case 'bullish_mild':
            return 'mild bullish momentum';
        case 'bearish_strong':
            return 'strong bearish momentum';
        case 'bearish_mild':
            return 'mild bearish momentum';
        default:
            return 'flat momentum';
    }
};

/**
 * Deterministic simple-language rendering of one completed minute. Wording
 * describes association and observation only — it never claims causality —
 * and states honestly when evidence is still insufficient.
 */
export const renderMinuteConclusion = (snapshot: MinuteLearningSnapshot, marketName: string): string => {
    const parts: string[] = [];
    const h1 = snapshot.h1Ref.state;
    const m5 = snapshot.m5Ref.state;
    const m1 = snapshot.m1;

    const h1Text = h1
        ? `The hourly context is ${directionPhrase(h1)} with ${strengthWord(h1)} directional strength and ${momentumWord(h1)}.`
        : 'The hourly context is still forming.';
    const m5Text = m5
        ? `Inside that, the 5-minute picture is ${directionPhrase(m5)} and is ${
              h1 ? describeAlignmentPhrase(snapshot) : 'waiting for an hourly reading'
          }.`
        : 'The 5-minute picture is still forming.';
    const m1Text = m1
        ? `This minute's candle closed ${m1.candle.direction} with ${momentumWord(m1)} and ${m1.volatility} volatility.`
        : "This minute's context is still forming.";

    parts.push(`${marketName}: ${h1Text} ${m5Text} ${m1Text}`);

    const digits = snapshot.digits;
    const digitParts: string[] = [];
    if (digits.skew === 'higher_skewed') digitParts.push('digits leaned toward higher values');
    else if (digits.skew === 'lower_skewed') digitParts.push('digits leaned toward lower values');
    else digitParts.push('digits were relatively balanced between higher and lower halves');
    if (digits.balance === 'notable_imbalance') digitParts.push('the spread across digits was uneven');
    if (digits.concentration === 'concentrated') digitParts.push('activity concentrated in a small set of digits');
    if (digits.concentration === 'dispersed') digitParts.push('activity was unusually dispersed across digits');
    if (digits.barrierRelative) {
        digitParts.push(
            `${digits.barrierRelative.above} ticks landed above and ${digits.barrierRelative.below} below your configured barrier ${digits.barrierRelative.barrier}`
        );
    }
    parts.push(
        `During this minute ${digitParts.join(', ')}, while the broader contexts above were as described — an observation recorded for learning, not a proven cause.`
    );

    if (snapshot.patterns.length) {
        const labels = Array.from(new Set(snapshot.patterns.map(pattern => pattern.label))).slice(0, 3);
        parts.push(`APD patterns observed this minute: ${labels.join(', ')}.`);
    }

    const verdicts = snapshot.conclusion.codes.filter(code => code.startsWith('RELATIONSHIP_'));
    if (verdicts.includes('RELATIONSHIP_REINFORCED')) {
        parts.push('Recent results strengthened confidence in a previously learned relationship for this market.');
    } else if (verdicts.includes('RELATIONSHIP_WEAKENED')) {
        parts.push(
            'A previously useful relationship performed less consistently recently, so its adaptive confidence has been reduced.'
        );
    } else {
        parts.push('There is not yet enough evidence to call any relationship reliable.');
    }

    if (snapshot.quality.partial) {
        parts.push('(Partial first interval after enabling — excluded from long-term learning.)');
    }
    return parts.join(' ');
};

const describeAlignmentPhrase = (snapshot: MinuteLearningSnapshot): string => {
    const m5 = snapshot.m5Ref.state!;
    const h1 = snapshot.h1Ref.state!;
    if (m5.direction === 'neutral' || h1.direction === 'neutral') return 'transitioning relative to the hourly trend';
    return m5.direction === h1.direction ? 'aligned with the hourly trend' : 'moving against the hourly trend';
};
