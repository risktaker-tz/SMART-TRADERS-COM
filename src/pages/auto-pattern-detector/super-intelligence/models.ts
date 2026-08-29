/**
 * Super Intelligence — durable data models (document sections 29/30/33/34/41/57).
 *
 * Storage law ("learn broadly, store narrowly"): every persisted structure
 * below is a compact aggregate, fingerprint, status record or summary. Raw
 * tick streams, large candle histories, endless decision traces and
 * unbounded virtual ledgers are never persisted. Hard caps are enforced at
 * every mutation site.
 */

import type { APDPredictionKind } from '../types';
import type { VirtualProposalResult } from '../virtual-proposal';
import type { SandboxEconomicSnapshot } from './sandbox/economic-evaluator';
import type { SandboxPolicyPortfolioSnapshot } from './sandbox/policy-portfolio';

// ── Caps (hard bounds, enforced everywhere) ──

export const CAPS = {
    SPECIALISTS: 64,
    BUCKETS_PER_SPECIALIST: 24,
    RECENT_OUTCOMES_PER_BUCKET: 40,
    HYPOTHESES_PER_SPECIALIST: 20,
    STRATEGY_CANDIDATES: 16,
    LEDGER_MEMORY: 200,
    LEDGER_PERSISTED_TAIL: 100,
    ARCHIVED_CYCLES: 10,
    JOURNAL_ARCHIVED_WEEKS: 8,
    TIMELINE_MILESTONES: 200,
    TRACES_PER_MARKET: 120,
    AUDIT_LOG: 150,
} as const;

// ── Context fingerprints ──

/** Compact higher-timeframe state snapshot (approved lightweight form). */
export interface HtfSnapshot {
    /** 'warming' until one completed bucket exists. */
    state: 'warming' | 'bullish' | 'bearish' | 'neutral';
    strength: 'weak' | 'moderate' | 'strong';
    volatility: 'low' | 'normal' | 'high';
    /** Position of the forming price inside the prior completed range (0..1). */
    rangePosition: number | null;
    openTime: number | null;
}

/**
 * Context fingerprint combining 1M/5M/1H hierarchy keys (reused from the
 * existing layer) with the compact 4H/1D states. Degrades honestly —
 * unwarm segments render as their documented placeholder.
 */
export interface ContextFingerprint {
    key: string;
    m1: string;
    m5: string;
    h1: string;
    h4: string;
    d1: string;
}

// ── Digit distribution (document section 27) ──

export interface DigitDistribution {
    counts: number[];
    sampleSize: number;
    /** Share of the most frequent three digits (concentration). */
    topThreeShare: number;
    /** Total variation distance from the uniform 10% baseline. */
    imbalance: number;
    /** Recent-window share vs overall — signed shift in pp for top digit. */
    recentShiftTopPp: number;
}

// ── Knowledge objects (document section 30) ──

export type PromotionStatus =
    | 'researching'
    | 'requires_v2_revalidation'
    | 'ready_for_promotion'
    | 'promoted'
    | 'demoted'
    | 'retired';

export interface PromotionDecisionV2 {
    version: 2;
    strategyId: string;
    decidedAt: number;
    riskTier: 'standard' | 'higher_risk';
    samples: number;
    averageRealizedReturn: number;
    averageExpectedReturn: number;
    conservativeExpectedReturn: number;
    positiveExpectedValueShare: number;
    maxDrawdownPerSample: number;
}

export interface OutcomeTally {
    wins: number;
    losses: number;
    /** Recency-weighted effective sample (half-life decayed). */
    weighted: number;
    weightedWins: number;
}

export interface KnowledgeObject {
    id: string;
    loginId: string;
    symbol: string;
    kind: APDPredictionKind;
    /** Contract-family-specific research subject (e.g. barrier digit). */
    subject: number | 'family';
    setupPath: string;
    contextKey: string;
    schemaVersion: number;
    createdAt: number;
    updatedAt: number;
    lastConfirmedAt: number | null;
    lastChallengedAt: number | null;
    discovery: OutcomeTally;
    validation: OutcomeTally;
    contradictionScore: number;
    driftState: 'stable' | 'weakening' | 'strengthening';
    promotion: PromotionStatus;
    /** Exact sandbox strategy whose proposal-adjusted evidence governs promotion. */
    economicStrategyId?: string;
    /** Missing on legacy records; such records must revalidate before influence. */
    promotionDecision?: PromotionDecisionV2;
    explanation: string;
}

// ── Hypotheses & strategy candidates (document sections 33/57) ──

export type HypothesisStatus =
    | 'candidate'
    | 'testing'
    | 'supported'
    | 'rejected'
    | 'dormant'
    | 'promoted'
    | 'demoted'
    | 'retired';

export interface HypothesisRecord {
    id: string;
    loginId: string;
    symbol: string;
    kind: APDPredictionKind;
    /** Proposed alternative trigger value ('family' for non-trigger claims). */
    proposedSubject: number | 'family';
    baselineSubject: number | 'family';
    contextKey: string;
    reason: string;
    status: HypothesisStatus;
    discoverySamples: number;
    validationSamples: number;
    validationWins: number;
    createdAt: number;
    lastEvaluatedAt: number | null;
    resolvedAt: number | null;
}

/** Declarative, bounded research strategy — never executable source. */
export interface StrategyCandidateRecord {
    id: string;
    loginId: string;
    symbol: string;
    kind: APDPredictionKind;
    origin: 'evidence' | 'innovation';
    proposedSubject: number | 'family';
    policyVariant: string;
    hypothesisIds: string[];
    virtualTrades: number;
    virtualWins: number;
    virtualReturn: number;
    /** High-water mark for exact sandbox return; absent on legacy records. */
    virtualPeakReturn?: number;
    maxDrawdown: number;
    status: HypothesisStatus;
    createdAt: number;
    updatedAt: number;
    explanation: string;
}

// ── Decision influence (document sections 48/49) ──

export type InfluenceState = 'support' | 'neutral' | 'caution' | 'avoid' | 'insufficient';

export interface TriggerRecommendation {
    kind: APDPredictionKind;
    originalBarrier: number;
    recommendedBarrier: number;
    knowledgeId: string;
}

export interface SuperRecommendation {
    action: 'allow' | 'avoid_shadow' | 'recommend_trigger';
    state: InfluenceState;
    reasons: string[];
    reliability: number;
    sampleCount: number;
    trigger?: TriggerRecommendation;
}

export interface InfluenceAuditDecision {
    action: 'learning_only' | 'baseline' | SuperRecommendation['action'];
    state: InfluenceState | 'learning_only' | 'no_opinion';
    reasons: readonly string[];
    reliability: number | null;
    sampleCount: number;
    recommendedBarrier: number | null;
}

// ── Virtual research account (document sections 39-47) ──

export interface ResearchCycle {
    cycleNumber: number;
    startingCapital: number;
    balance: number;
    highWaterMark: number;
    lowestBalance: number;
    realizedPnl: number;
    maxDrawdown: number;
    trades: number;
    wins: number;
    losses: number;
    startedAt: number;
    endedAt: number | null;
    endReason: 'floor_reset' | 'manual_new_cycle' | 'capital_halted' | null;
}

export interface WalletState {
    configuredCapital: number;
    cycle: ResearchCycle;
    archivedCycles: ResearchCycle[];
    lifetimeTrades: number;
    lifetimeWins: number;
    lifetimeLosses: number;
    /** Phase 3 capital state. Missing legacy values normalize to active. */
    capitalState?: 'active' | 'defensive' | 'capital_halted';
    capitalHaltReason?:
        | 'hard_drawdown'
        | 'insufficient_minimum_risk'
        | 'accounting_failure'
        | 'invalid_configuration'
        | null;
    failedCycles?: number;
    explicitResets?: number;
}

export interface LedgerEntry {
    id: string;
    cycleNumber: number;
    at: number;
    symbol: string;
    kind: APDPredictionKind;
    hypothesisId: string | null;
    stake: number;
    balanceBefore: number;
    win: boolean | null;
    pnl: number;
    balanceAfter: number;
    drawdown: number;
    /** Net profit per unit stake from the Deriv proposal used by this virtual arm. */
    payoutRate?: number | null;
    /** Exact proposal-only quote terms used by the virtual arm. */
    quote?: VirtualProposalResult | null;
    /** Strategy and MM identities are deliberately independent. */
    strategyId?: string;
    policyId?: string;
    policyKind?: string;
    policyRevision?: number;
    baselineArm: 'apd_original' | 'candidate' | 'shadow';
    knowledgeIds: string[];
}

// ── Journal / timeline / age (document sections 19/68-73) ──

export interface JournalDailySection {
    date: string;
    activeLearningMs: number;
    marketsObserved: number;
    hypothesesOpened: number;
    hypothesesRejected: number;
    knowledgePromoted: number;
    knowledgeDemotedRetired: number;
    discoveries: string[];
    virtualSummary: string;
}

export interface WeeklyJournal {
    weekId: string;
    startedAt: number;
    updatedAt: number;
    finalized: boolean;
    sections: JournalDailySection[];
}

export interface TimelineMilestone {
    at: number;
    kind: 'activation' | 'promotion' | 'demotion' | 'retirement' | 'cycle_reset' | 'discovery';
    text: string;
}

export interface IntelligenceAgeState {
    firstActivatedAt: number | null;
    totalActiveMs: number;
    lastSessionStartedAt: number | null;
    knowledgeVersion: number;
}

/** Aggregate self-evaluation counters per specialist (document section 80). */
export interface SelfEvalCounters {
    avoidsIssued: number;
    avoidedWouldHaveWon: number;
    triggersRecommended: number;
    recommendedWins: number;
    originalTriggerShadowWins: number;
    originalTriggerShadowLosses: number;
}

// ── Persistence envelope ──

export interface SuperIntelligenceDataFile {
    schemaVersion: number;
    savedAt: number;
    knowledge: Record<string, KnowledgeObject[]>;
    hypotheses: Record<string, HypothesisRecord[]>;
    strategyCandidates: StrategyCandidateRecord[];
    wallet: WalletState | null;
    ledgerTail: LedgerEntry[];
    journalCurrent: WeeklyJournal | null;
    journalArchived: WeeklyJournal[];
    timeline: TimelineMilestone[];
    age: IntelligenceAgeState;
    selfEval?: Record<string, SelfEvalCounters>;
    policyPortfolio?: SandboxPolicyPortfolioSnapshot;
    economicEvidence?: SandboxEconomicSnapshot;
}

/** Compact in-memory-only decision trace (document section 8) — never persisted raw. */
export interface DecisionTrace {
    schemaVersion: number;
    loginId: string;
    activationId: string;
    symbol: string;
    kind: APDPredictionKind;
    patternPath: string;
    proposedBarrier: number | null;
    triggerDigit: number;
    confidence: number;
    hitRate: number;
    sampleSize: number;
    contextKey: string;
    context: ContextFingerprint | null;
    amiState: string | null;
    executed: boolean;
    recovery: boolean;
    appliedBarrier: number | null;
    /** Bounded, in-memory explanation of what optional influence decided. */
    influenceDecision: InfluenceAuditDecision;
    epoch: number;
    createdAt: number;
    outcome: 'win' | 'loss' | 'pending' | 'not_executed';
    profit: number | null;
}
