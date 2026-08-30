import type { DigitTrendSnapshot } from '../trend/types';
import type { APDPredictionKind, APDSignal, APDTick } from '../types';

/**
 * Adaptive Market Intelligence — an optional learning layer that studies the
 * multi-timeframe market context surrounding the existing APD's digit
 * behaviour. The protected APD core never depends on anything in this folder
 * except the narrow `APDIntelligenceController` hook interface consumed by
 * apd-runtime.ts through fully optional calls.
 */

export const INTELLIGENCE_SCHEMA_VERSION = 2;
export const INTELLIGENCE_STORAGE_PREFIX = 'apd_adaptive_intelligence';
export const SETTINGS_STORAGE_KEY = 'apd_adaptive_intelligence_settings_v1';

// ── Status model ──

export type IntelligenceStatus =
    | 'disabled'
    | 'initializing'
    | 'learning_insufficient_data'
    | 'building_confidence'
    | 'ready'
    | 'learning_and_adapting'
    | 'data_issue';

export const INTELLIGENCE_STATUS_LABELS: Record<IntelligenceStatus, string> = {
    disabled: 'Disabled',
    // Lifecycle rule (document sections 10/36): initialization is internal and
    // brief — the user-facing family always reads "Learning".
    initializing: 'Learning · Building Context',
    learning_insufficient_data: 'Learning · Insufficient Data',
    building_confidence: 'Learning · Building Confidence',
    ready: 'Adaptive Intelligence Ready',
    learning_and_adapting: 'Learning and Adapting',
    data_issue: 'Data Issue / Fallback Active',
};

// ── Indicator framework ──

/** Centrally configurable indicator periods — never scattered through code. */
export const INDICATOR_PERIODS = {
    emaFast: 20,
    emaSlow: 50,
    adx: 14,
    rsi: 14,
    atr: 14,
    roc: 10,
    macdFast: 12,
    macdSlow: 26,
    macdSignal: 9,
} as const;

export type Direction = 'bullish' | 'bearish' | 'neutral';
export type TrendStrength = 'ranging' | 'weak' | 'strong';
export type VolatilityBand = 'low' | 'normal' | 'high';
export type MomentumState = 'bearish_strong' | 'bearish_mild' | 'neutral' | 'bullish_mild' | 'bullish_strong';

export interface CandleStructure {
    direction: Direction;
    bodyRatio: number;
    upperWickRatio: number;
    lowerWickRatio: number;
    rangeExpansion: number;
}

export interface TimeframeState {
    version: typeof INTELLIGENCE_SCHEMA_VERSION;
    computedFromCandleOpenTime: number;
    direction: Direction;
    trendStrength: TrendStrength;
    momentum: MomentumState;
    volatility: VolatilityBand;
    candle: CandleStructure;
    /** Raw evidence kept for the advanced technical view and reason codes. */
    evidence: {
        emaSpread: number;
        emaSlope: number;
        adx: number;
        rsi: number;
        macdHistogram: number;
        atrRatio: number;
    };
}

export type Alignment = 'aligned' | 'opposing' | 'transition';

export interface HierarchyContext {
    h1: TimeframeState | null;
    m5: TimeframeState | null;
    m1: TimeframeState | null;
    m5ToH1: Alignment | null;
    m1ToM5: Alignment | null;
}

// ── Digit behaviour ──

export interface DigitMinuteStats {
    totalTicks: number;
    counts: number[];
    /** Share of digits 5–9; the complementary share is the lower half 0–4. */
    upperHalfShare: number;
    skew: 'lower_skewed' | 'balanced' | 'higher_skewed';
    balance: 'balanced' | 'notable_imbalance';
    concentration: 'normal_spread' | 'concentrated' | 'dispersed';
    topThreeShare: number;
    maxRepeatRun: number;
    mostRepeatedDigit: number | null;
    /** Present only when an applicable configured APD barrier exists. */
    barrierRelative?: {
        barrier: number;
        above: number;
        below: number;
        equal: number;
        leaning: 'above_barrier' | 'below_barrier' | 'even';
    };
    notable: boolean;
}

// ── Minute Learning Snapshot (atomic durable unit) ──

export interface MinutePatternObservation {
    activationId: string;
    targetId: string;
    label: string;
    kind: APDPredictionKind;
    triggerDigit: number;
    contextDigits: number[];
    /** Hierarchical context key valid at the moment the signal appeared. */
    contextKey: string;
}

export interface MinuteConclusionPayload {
    codes: string[];
    metrics: Record<string, number | string>;
}

export interface MinuteLearningSnapshot {
    schemaVersion: typeof INTELLIGENCE_SCHEMA_VERSION;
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
    quality: {
        complete: boolean;
        partial: boolean;
        hydrationOk: boolean;
        indicatorsWarm: boolean;
    };
    conclusion: MinuteConclusionPayload;
}

export interface ConclusionTimelineEntry {
    symbol: string;
    minuteEndEpoch: number;
    text: string;
    codes: string[];
    partial: boolean;
    recordedAt: number;
}

// ── Knowledge / pattern memory ──

export interface BucketOutcomeEntry {
    t: number;
    w: boolean;
    /** 'real' = settled purchase; 'shadow' = counterfactual (skipped/never executed). */
    k: 'real' | 'shadow';
}

export interface KnowledgeBucketData {
    outcomes: BucketOutcomeEntry[];
}

export interface MarketKnowledgeData {
    updatedAt: number;
    buckets: Record<string, KnowledgeBucketData>;
    totalObservations: number;
    totalOutcomes: number;
}

export interface IntelligenceSnapshotFile {
    schemaVersion: typeof INTELLIGENCE_SCHEMA_VERSION;
    savedAt: number;
    knowledge: Record<string, MarketKnowledgeData>;
    timelines: Record<string, ConclusionTimelineEntry[]>;
    decisions?: Record<string, DecisionAuditEntry[]>;
    daily?: DailyIntelligenceSnapshot | null;
    /** Differs Adapter memory — isolated from Over/Under knowledge. */
    differs?: DiffersMemoryFile;
}

export type AssessmentStance = 'supportive' | 'neutral' | 'cautionary';

/**
 * Adaptive Decision Memory decision states (document section 6 step 6).
 * SUPPORT/NEUTRAL/CAUTION/INSUFFICIENT all allow the already-qualified APD
 * signal through the existing pipeline; only AVOID suppresses it.
 */
export type DecisionState = 'support' | 'neutral' | 'caution' | 'avoid' | 'insufficient';

export type DecisionSource = 'exact' | 'similar';

export interface SignalAssessment {
    stance: AssessmentStance;
    state: DecisionState;
    action: 'allow' | 'allow_marked' | 'skip_shadow';
    source: DecisionSource | 'none';
    reliability: number;
    sampleCount: number;
    recentWinRate: number;
    overallWinRate: number;
    baselineWinRate: number;
    reasons: string[];
}

export interface MarketActivityEvent {
    kind: 'signal_seen' | 'executed' | 'skipped' | 'won' | 'lost';
    label: string;
    at: number;
}

export interface MarketInsight {
    symbol: string;
    observations: number;
    outcomes: number;
    latestMinuteAt: number | null;
    latestMinuteText: string | null;
    timeline: ConclusionTimelineEntry[];
    topRelationships: Array<{
        key: string;
        summary: string;
        sampleCount: number;
        recentWinRate: number;
        overallWinRate: number;
        reliability: number;
        stance: AssessmentStance;
    }>;
    /** Live trade/signal activity inside the current/latest minute window. */
    recentActivity: MarketActivityEvent[];
    /** Last known REAL execution on this market (epoch ms) — survives beyond the current minute. */
    lastExecutedAt: number | null;
}

// ── Decision audit & reporting ──

export interface DecisionAuditEntry {
    activationId: string;
    recordedAt: number;
    symbol: string;
    fingerprintKey: string;
    setupKey: string;
    state: DecisionState;
    source: DecisionSource | 'none';
    sampleCount: number;
    reliability: number;
    reason: string;
}

export interface FourHourWindowSummary {
    windowIndex: number;
    windowStartEpochMs: number;
    windowEndEpochMs: number;
    minutesObserved: number;
    realOutcomes: number;
    shadowOutcomesResolved: number;
    decisionsAllowed: number;
    decisionsCaution: number;
    decisionsAvoided: number;
    contextsStrengthening: number;
    contextsWeakening: number;
    dataQualityEvents: number;
    dominantRegime: string | null;
}

export interface DailyIntelligenceSnapshot {
    /** Local calendar date (YYYY-MM-DD, user timezone). */
    date: string;
    windows: FourHourWindowSummary[];
}

export interface IntelligenceStatusReport {
    enabled: boolean;
    status: IntelligenceStatus;
    statusLabel: string;
    headline: string;
    markets: MarketInsight[];
    lastUpdatedAt: number | null;
}

// ── Differs Adapter (strictly isolated from Over/Under intelligence) ──

export const DIFFERS_SCHEMA_VERSION = 1;

/** Centralized, documented, testable Differs thresholds — no scattered magic numbers. */
export const DIFFERS_POLICY = {
    /** Minimum recent-digit window sample before a snapshot is trusted. */
    minDigitSample: 30,
    /** Digit-window length used for distribution/sequence capture. */
    digitWindow: 60,
    /** Behavioural maturity: minimum completed experiences per behaviour key. */
    minSamples: 8,
    /** Recency window (entries) used for the recent win/loss comparison. */
    recentWindow: 20,
    /** SUPPORT thresholds. */
    supportMinWins: 3,
    supportWinRate: 0.6,
    /** AVOID thresholds — negative evidence must be mature AND dominant. */
    avoidMinLosses: 3,
    avoidLossRate: 0.6,
    /** CAUTION threshold (measurable weakness, still allows). */
    cautionLossRate: 0.5,
    /** Experiences older than this no longer drive decisions. */
    staleDays: 10,
    /** Prediction-digit appearance bands vs the uniform 10% baseline. */
    rarePredPct: 6,
    frequentPredPct: 14,
} as const;

export interface DiffersDigitDistribution {
    /** Percentage (0–100, one decimal) per digit 0–9; sums to ~100. */
    percentages: number[];
    sampleSize: number;
    predictionDigitPct: number;
    nonPredictionPct: number;
    predictionBand: 'rare' | 'normal' | 'frequent';
}

export interface DiffersEntrySnapshot {
    differsSchemaVersion: typeof DIFFERS_SCHEMA_VERSION;
    activationId: string;
    loginId: string;
    symbol: string;
    entryEpoch: number;
    recordedAt: number;
    predictionDigit: number;
    setupKey: string;
    recentSequence: number[];
    distribution: DiffersDigitDistribution;
    maxRepeatRun: number;
    topThreeShare: number;
    hierarchyKey: string;
    h1Direction: string;
    m5Direction: string;
    m1Momentum: string;
    volatility: string;
    apdPatternId: string;
    quality: { sampleOk: boolean; indicatorsWarm: boolean; hydrationOk: boolean };
}

export interface DiffersOutcome {
    win: boolean;
    profit: number;
    contractId: string;
    settledAt: number;
}

export interface DiffersExperience extends DiffersEntrySnapshot {
    outcome: DiffersOutcome | null;
}

export interface DiffersBehaviourAggregate {
    behaviourKey: string;
    samples: number;
    wins: number;
    losses: number;
    recentWins: number;
    recentLosses: number;
    lastAt: number;
}

export interface DiffersMarketMemory {
    records: DiffersExperience[];
}

export interface DiffersMemoryFile {
    differsSchemaVersion: typeof DIFFERS_SCHEMA_VERSION;
    markets: Record<string, DiffersMarketMemory>;
}

export interface DiffersReport {
    learningEnabled: boolean;
    decisionEnabled: boolean;
    experiences: number;
    wins: number;
    losses: number;
    lastInsight: string | null;
}

// ── Centralized decision policy (document section 13) ──
/**
 * Conservative, centrally configurable maturity/decision thresholds. All
 * decision gating flows through these values — no magic numbers in UI or
 * business logic. Every value is exercised by tests.
 */
export const DECISION_POLICY = {
    /** Minimum decayed effective sample for any memory use. */
    minEffectiveSample: 8,
    /** Extra evidence required before the gate may suppress a qualified signal. */
    avoidMinEffectiveSample: 12,
    avoidMinRealOutcomes: 2,
    /** Recency-decayed REAL sample required before AVOID may fire. */
    avoidMinWeightedRealSample: 10,
    /** Recent-vs-baseline deterioration required to justify AVOID. */
    avoidDeteriorationMargin: 0.12,
    /** Smaller weakening that yields CAUTION (still allows). */
    cautionDeteriorationMargin: 0.05,
    /** Stability required before positive SUPPORT is issued. */
    minStabilityForSupport: 0.5,
    supportOutperformanceMargin: 0.12,
    /** Outcomes older than this cannot drive decisions. */
    staleDays: 10,
    /** Maximum controlled-similarity relaxation depth (level count). */
    maxSimilarityDepth: 3,
} as const;

// ── Runtime hook surface ──

/**
 * Narrow, fully optional hook object handed to the protected APDRuntime.
 * Every method must tolerate absence and internal failure without ever
 * propagating into APD execution.
 */
export interface APDIntelligenceController {
    isEnabled?: () => boolean;
    sessionStarted?: (config: { historySize: number; duration: number }, loginId: string) => void | Promise<void>;
    sessionStopped?: () => void;
    hydrateMarket?: (symbol: string, displayName: string, ticks: APDTick[], historyCap: number) => void;
    marketStreamReady?: (symbol: string) => void;
    removeMarket?: (symbol: string) => void;
    observeTick?: (input: { symbol: string; displayName: string; tick: APDTick; trend?: DigitTrendSnapshot }) => void;
    observeSignals?: (signals: APDSignal[]) => void;
    assessSignal?: (signal: APDSignal) => SignalAssessment | null;
    executionStarted?: (signal: APDSignal, stake: number) => void;
    settlementRecorded?: (signal: APDSignal, profit: number, contractId: string) => void;
}
