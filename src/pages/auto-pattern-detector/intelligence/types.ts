import type { APDPredictionKind, APDSignal, APDTick } from '../types';

/**
 * Adaptive Market Intelligence — isolated optional learning layer.
 * None of these types are consumed by the protected APD core except the
 * narrow `APDIntelligenceController` hook interface in apd-runtime.ts.
 */

export const INTELLIGENCE_SCHEMA_VERSION = 1;
export const INTELLIGENCE_STORAGE_PREFIX = 'apd_adaptive_intelligence';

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
    initializing: 'Initializing',
    learning_insufficient_data: 'Learning — Insufficient Data',
    building_confidence: 'Learning — Building Confidence',
    ready: 'Adaptive Intelligence Ready',
    learning_and_adapting: 'Learning and Adapting',
    data_issue: 'Data Issue / Fallback Active',
};

export type AssessmentStance = 'supportive' | 'neutral' | 'cautionary';

export interface SignalAssessment {
    stance: AssessmentStance;
    reliability: number;
    sampleCount: number;
    recentWinRate: number;
    overallWinRate: number;
    baselineWinRate: number;
    reasons: string[];
}

export type MarketRegime = 'trend_up' | 'trend_down' | 'range';
export type RegimeStrength = 'strong' | 'weak';
export type VolatilityBand = 'low' | 'normal' | 'high';
export type MomentumBand = 'oversold' | 'neutral' | 'overbought';

export interface CandleFeatureSnapshot {
    direction: 'up' | 'down' | 'flat';
    bodyRatio: number;
    upperWickRatio: number;
    lowerWickRatio: number;
    rangeExpansion: number;
}

export interface FeatureSnapshot {
    version: number;
    capturedAtEpoch: number;
    candleLive: boolean;
    regime: MarketRegime;
    regimeStrength: RegimeStrength;
    momentum: MomentumBand;
    volatility: VolatilityBand;
    rsi14: number;
    atrRatio: number;
    roc10: number;
    emaSpread: number;
    trendConsistency: number;
    candle: CandleFeatureSnapshot;
}

export interface ObservationOutcome {
    win: boolean;
    resolvedAtEpoch: number;
    source: 'hypothetical' | 'settled';
    profit?: number;
}

export interface ObservationRecord {
    id: string;
    market: string;
    targetId: string;
    kind: APDPredictionKind;
    barrier: number | null;
    label: string;
    createdAt: number;
    entryEpoch: number;
    durationTicks: number;
    contextDigits: number[];
    triggerDigit: number;
    executed: boolean;
    features: FeatureSnapshot;
    outcome: ObservationOutcome | null;
}

export interface BucketOutcomeEntry {
    t: number;
    e: number;
    w: boolean;
}

export interface KnowledgeBucket {
    outcomes: BucketOutcomeEntry[];
}

export interface MarketKnowledge {
    updatedAt: number;
    buckets: Record<string, KnowledgeBucket>;
    totalObservations: number;
    totalOutcomes: number;
    dataQualityIssues: number;
}

export interface IntelligenceSnapshotV1 {
    schemaVersion: typeof INTELLIGENCE_SCHEMA_VERSION;
    savedAt: number;
    markets: Record<string, MarketKnowledge>;
}

export interface MarketInsight {
    symbol: string;
    status: IntelligenceStatus;
    observationCount: number;
    resolvedOutcomeCount: number;
    tickCount: number;
    bucketCount: number;
    topBuckets: Array<{
        key: string;
        summary: string;
        sampleCount: number;
        recentWinRate: number;
        overallWinRate: number;
        reliability: number;
        stance: AssessmentStance;
    }>;
}

export interface IntelligenceStatusReport {
    enabled: boolean;
    status: IntelligenceStatus;
    statusLabel: string;
    headline: string;
    markets: MarketInsight[];
    lastUpdatedAt: number | null;
}

/**
 * Narrow hook surface the protected APD runtime may call. Every method is
 * optional and must never throw; a missing or failing controller means the
 * APD behaves exactly as it did before this layer existed.
 */
export interface APDIntelligenceController {
    isEnabled?: () => boolean;
    sessionStarted?: (config: { historySize: number; duration: number }, loginId: string) => void;
    sessionStopped?: () => void;
    hydrateMarket?: (symbol: string, displayName: string, ticks: APDTick[], historyCap: number) => void;
    removeMarket?: (symbol: string) => void;
    observeTick?: (input: { symbol: string; displayName: string; tick: APDTick }) => void;
    observeSignals?: (signals: APDSignal[]) => void;
    assessSignal?: (signal: APDSignal) => SignalAssessment | null;
    executionStarted?: (signal: APDSignal, stake: number) => void;
    settlementRecorded?: (signal: APDSignal, profit: number, contractId: string) => void;
}
