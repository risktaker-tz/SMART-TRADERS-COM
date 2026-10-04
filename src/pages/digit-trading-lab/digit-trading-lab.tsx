import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { reaction } from 'mobx';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { DigitAnalysisProvider, useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import Icon from '@/components/shared_ui/icon/icon';
import MarketSelector from '@/components/shared_ui/market-selector';
import Text from '@/components/shared_ui/text';
import ToggleSwitch from '@/components/shared_ui/toggle-switch/toggle-switch';
import { contract_stages } from '@/constants/contract-stage';
import { LogTypes } from '@/external/bot-skeleton/constants/messages';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import {
    CONNECTION_STATUS,
    connectionStatus$,
} from '@/external/bot-skeleton/services/api/observables/connection-status-stream';
import { observer } from '@/external/bot-skeleton/utils';
import { useOnClickOutside } from '@/hooks/useOnClickOutside';
import { useStore } from '@/hooks/useStore';
import Last10Digits from '@/pages/analysis-tool/tabs/tick-analyser/components/last-10-digits';
import { APD_MARKET_GROUP_OPTIONS } from '@/pages/auto-pattern-detector/configuration';
import {
    DIGIT_STREAM_ENSURE_EVENT,
    LIVE_FEED_WATCHDOG_INTERVAL_MS,
    shouldRecoverLiveFeed,
} from '@/utils/live-feed-health';
import {
    consumeRecommendedStrategy,
    fetchAdminGuides,
    getPublishedStrategyRecommendations,
    hasQueuedRecommendedStrategy,
    RECOMMENDED_STRATEGY_QUEUED_EVENT,
    TAdminGuide,
} from '@/utils/supabase/adminGuides';
import CollapsibleCard from './collapsible-card';
import {
    ACTIVATION_OPTIONS,
    ActivationTrigger,
    BarrierCountDirection,
    BarrierCountMatchMode,
    BarrierMode,
    canOpenBeforeSettlement,
    calculateNextStake,
    calculateOupRiskFullRecoveryStake,
    checkBarrierCountCondition,
    checkSecondLeastToLeastCondition,
    clearHotProposalSubscriptions,
    computeExpiryEpoch,
    ContractTypeConfig,
    CWR_RECOVERY_OPTIONS,
    CwrRecoveryMode,
    DEFAULT_SESSION,
    DigitContractType,
    DigitDistributionSnapshot,
    DigitContractPurchaseParams,
    DigitContractPurchaseResult,
    discoverDigitMarkets,
    discoverHighLowTickMarkets,
    discoverStrategyMarkets,
    DURATION_UNIT_OPTIONS,
    DurationUnit,
    ENTRY_CONDITION_OPTIONS,
    EntryCondition,
    ExecutionMode,
    FixedEntryPointMode,
    FixedEntryPointSource,
    formatCountdown,
    getCwrRecoveryDefaultParam,
    getCwrRecoveryParamHint,
    getCwrRecoveryParamLabel,
    getDerivContractType,
    hasExecutionPrediction,
    getDigitMarkets,
    getDurationLimits,
    getLastDigitForSymbol,
    getMmDefaultParam,
    getMmDescription,
    getMmParamHint,
    getMmParamLabel,
    getPreferredAutoMarketCandidateIndex,
    getSettlementSoundId,
    getSettlementPollInterval,
    getTickDelay,
    isContinuousExecutionMode,
    isHighLowTickDerivType,
    isHighLowTickSelectionValid,
    isPurchaseBlocked,
    loadAllConfigs,
    MM_TYPE_OPTIONS,
    MmType,
    PredictionSide,
    PurchaseTimingMode,
    PurchaseTimingUnit,
    processTradeResult,
    processHedgeTradeResult,
    purchaseDigitContract,
    purchaseDigitContractsBatch,
    ResetStakeProfitMode,
    ResetStakeTrigger,
    resolveParityEntryTrigger,
    saveAnalysisPrefs,
    saveConfig,
    SessionState,
    rotateAutoMarketsAfterSymbol,
    shouldConsumeFastTrigger,
    shouldReplaceScheduledTrade,
    shouldRetryPurchaseAttempt,
    shouldResumeAnalysisAfterCycleReset,
    shouldUseChartFastTickDriver,
    STAKE_MODE_OPTIONS,
    StakeMode,
    subscribeToContractSettlement,
    TICK_SPEED_OPTIONS,
    TickSpeed,
    waitForPurchaseRetry,
} from './digit-trading-engine';
import {
    actionRequiresBarrier,
    APPLIED_PRICE_OPTIONS,
    advanceStrategyChainRuntime,
    CANDLE_PATTERN_OPTIONS,
    CandleDirection,
    CandleTimeframeUnit,
    ChainedAction,
    CHAINED_EXECUTION_MODE_OPTIONS,
    ChainedActionExecutionMode,
    ComparisonTargetMode,
    ConditionCountMode,
    conditionRequiresValue,
    CONFIRMATION_MODE_OPTIONS,
    ConfirmationMode,
    createDefaultChainedAction,
    createDefaultCondition,
    createDefaultConditionGroup,
    createDefaultStrategyDraft,
    createStrategyRule,
    describeStrategy,
    DIGIT_CONDITION_OPTIONS,
    DIGIT_GROUP_OPTIONS,
    DigitConditionOperator,
    DigitGroupPreset,
    duplicateStrategyRule,
    evaluateCandleCondition,
    evaluateStreakCondition,
    evaluateStrategyCondition,
    getCandleTimeframeSeconds,
    getStrategyDurationLimits,
    getStrategyRequiredTickHistory,
    STREAK_TYPE_OPTIONS,
    TIME_CONDITION_OPTIONS,
    INDICATOR_OPERAND_OPTIONS,
    LANDING_RULE_OPTIONS,
    landingRequiresGroup,
    landingRequiresValue,
    LandingRuleType,
    loadStrategies,
    MAX_PERCENTAGE_LOOKBACK,
    MARKET_STRUCTURE_OPTIONS,
    MIN_PERCENTAGE_LOOKBACK,
    MOVE_CONDITION_OPTIONS,
    MovementConditionOperator,
    normalizeStrategyCondition,
    normalizeStrategyRule,
    parseChainedRoute,
    PERCENTAGE_RANK_OPTIONS,
    PercentageRank,
    getRankedDigitsFromDigits,
    RANKED_DIGIT_TEST_OPTIONS,
    RankedDigitTest,
    RankedGroupScope,
    rankIsGroup,
    ReferenceDirection,
    resolveFreshStrategySignals,
    saveStrategies,
    stringifyChainedRoute,
    STRATEGY_ACTION_OPTIONS,
    StrategyCandle,
    StrategyCondition,
    StrategyConditionSource,
    StrategyConfirmation,
    StrategyChainRuntimeState,
    StrategyDraft,
    StrategyRule,
    StrategySignal,
    StrategySignalCandidate,
    StrategyEntryPoint,
    StrategyTradeAction,
    SetupChain,
} from './strategy-builder-engine';
import {
    AppliedPrice,
    CandlePattern,
    evaluateCandlePattern,
    evaluateIndicatorCondition,
    evaluateLiveCandleSegment,
    evaluateMarketStructureCondition,
    IndicatorComparison,
    IndicatorOperand,
    LiveCandleDirection,
    LiveCandleSegment,
    MarketStructureState,
    MovingAverageMethod,
} from './strategy-market-analysis';
import {
    fetchCandlesForScanner,
    qualifyMarket,
    rankAndSelectMarket,
    TIMEFRAME_GRANULARITIES,
    TIMEFRAME_OPTIONS,
    type TrendScannerConfig,
    type MarketQualificationResult,
} from './trend-scanner-utils';
import {
    advanceStrategyPathAction,
    applyHedgeBatchResults,
    applyIndependentStrategyResult,
    createStrategyLegSessions,
    getHedgeCompatibilityError,
    getSelectedExecutionStrategies,
    loadStrategyExecutionSettings,
    saveStrategyExecutionSettings,
    resolveStrategySignalLatch,
    StrategyExecutionSettings,
    StrategyPathActionState,
    StrategyPortfolioMode,
} from './strategy-execution-engine';
import {
    buildMatchesScannerResult,
    createMatchesDistribution,
    createMatchesDistributionFromCounts,
    filterMatchesScannerMarkets,
    getMatchesScannerMarketGroup,
    getMatchesSequenceDecision,
    isMatchesGapWithinRange,
    isMatchesScannerMarketEnabled,
    MATCHES_RANK_OPTIONS,
    MatchesDistributionSnapshot,
    MatchesRank,
    MatchesScannerResult,
    readFreshMatchesLiveTick,
    resolveMatchesDigit,
    resolveMatchesRank,
    sortMatchesScannerResults,
    TRADING_LAB_CONTRACT_TYPE_OPTIONS,
} from './matches-tool-engine';
import { OverUnderBarrierSelector, OverUnderDigitDistribution } from './over-under-tool-controls';
import { EvenOddDigitDistribution } from './even-odd-tool-controls';
import {
    advanceOverUnderAutomation,
    appendOverUnderDigit,
    buildOverUnderNearResults,
    buildOverUnderScannerResults,
    canExecuteOverUnderDecision,
    clearInvalidOverUnderOverride,
    createOverUnderAutomationState,
    createOverUnderDistribution,
    createOverUnderDistributionFromCounts,
    evaluateOverUnderQualification,
    getOverUnderAutoDuration,
    getOverUnderMarketGroup,
    getOverUnderResultKey,
    isOverUnderCycleBoundary,
    isOverUnderScannerMarketEnabled,
    lockOverUnderOpportunity,
    normalizeOverUnderAutoDurations,
    OverUnderAutomationState,
    OverUnderDistributionSnapshot,
    OverUnderExecutionDecision,
    OverUnderScannerResult,
    OverUnderToolSide,
    resetOverUnderCycleSession,
    resolveOverUnderDisplayResult,
    sortOverUnderScannerResults,
    toggleOverUnderOverride,
} from './over-under-tool-engine';
import {
    EvenOddToolScope,
    EvenOddToolSide,
    EvenOddStrengthTier,
    EvenOddScannerResult,
    EvenOddAutomationPhase,
    EvenOddAutomationState,
    EvenOddExecutionDecision,
    EvenOddDistributionSnapshot,
    EvenOddCycleSession,
    evaluateEvenOddQualification,
    buildEvenOddScannerCandidates,
    sortEvenOddScannerResults,
    getEvenOddResultKey,
    resolveEvenOddAutoPurchaseResult,
    resolveEvenOddDisplayResult,
    toggleEvenOddOverride,
    clearInvalidEvenOddOverride,
    createEvenOddAutomationState,
    lockEvenOddOpportunity,
    invalidateEvenOddAutomation,
    advanceEvenOddAutomation,
    validateEvenOddDecision,
    canExecuteEvenOddDecision,
    isEvenOddCycleBoundary,
    resetEvenOddCycleSession,
    getEvenOddAutoDuration,
    createEvenOddDistribution,
    createEvenOddDistributionFromCounts,
    appendEvenOddDigit,
    normalizeEvenOddAutoDurations,
    normalizeEvenOddMarketSelections,
    isEvenOddScannerMarketEnabled,
    getEvenOddMarketGroup,
    DEFAULT_EVEN_ODD_AUTO_DURATIONS,
} from './even-odd-tool-engine';
import {
    evaluateGapPattern,
    GapPatternMarketResult,
    GapPatternSignal,
    rankGapPatternMarkets,
} from './gap-pattern-engine';
import {
    buildDiffersScannerResult,
    detectDiffersTrigger,
    DiffersScannerResult,
    evaluateDiffersQualification,
    sortDiffersScannerResults,
} from './differs-tool-engine';
import {
    buildOupScannerResult,
    buildOupScannerResultAdvanced,
    detectOupEntryTrigger,
    evaluateOupQualification,
    evaluateOupQualificationAdvanced,
    OupAdvancedGapConfig,
    OupScannerResult,
    OupSequencePlan,
    sortOupScannerResults,
} from './advanced-over-under-pro-tool-engine';
import {
    EvenOddHistogramCard,
    OverUnderBarrierHistogramCard,
    OverUnderHistogramCard,
    OverUnderToolHistogramCard,
    RiseFallHistogramCard,
    SnapshotHistogramCard,
} from './distribution-histogram-card';
import './digit-trading-lab.scss';

// --------------- Types ---------------
const CONTRACT_TYPES: { value: DigitContractType; label: string }[] = [...TRADING_LAB_CONTRACT_TYPE_OPTIONS];
const MATCHES_MARKET_GROUP_OPTIONS = [
    ...APD_MARKET_GROUP_OPTIONS.filter(option => option.value === 'continuous_indices'),
    ...APD_MARKET_GROUP_OPTIONS
        .filter(option => option.value === 'include_1s_indices')
        .map(option => ({ ...option, label: '1-second indices' })),
    ...APD_MARKET_GROUP_OPTIONS.filter(option => !['continuous_indices', 'include_1s_indices'].includes(option.value)),
];

// The set of market groups shown in the Differs Tool's "Markets to
// Monitor" UI. Markets whose group is NOT in this set must never enter
// the Differs scanner pipeline — they should not be analyzed, ranked,
// armed, or purchased. `normalizeAutoMarketGroups()` defaults all 9
// groups to true, but only these 4 are surfaced in the UI; the others
// (crash_boom, range_break_indices, step_indices, forex_basket,
// commodity_basket) are not Differs-compatible and must be excluded.
const DIFFERS_ALLOWED_MARKET_GROUPS = new Set(
    MATCHES_MARKET_GROUP_OPTIONS.map(option => option.value),
);

// The set of market groups shown in the Advanced Over & Under Pro Tool's
// "Markets to Monitor" UI. Same 4 groups as the Differs Tool — these are
// the only groups compatible with the DIGITOVER/DIGITUNDER contracts used
// by the OUP execution path.
const ADVANCED_OVER_UNDER_PRO_ALLOWED_MARKET_GROUPS = new Set(
    MATCHES_MARKET_GROUP_OPTIONS.map(option => option.value),
);

const ANALYSIS_STORAGE_KEY = 'digit_trading_lab_config';

type StrategyAutoCandleCache = {
    candles: StrategyCandle[];
    nextRefreshEpoch: number;
    requestedCount: number;
};

const CANDLE_ANALYSIS_SOURCES = new Set<StrategyConditionSource>([
    'candles',
    'live_candle',
    'indicator',
    'market_structure',
]);

const getConditionGranularity = (condition: StrategyCondition) => condition.source === 'candles'
    ? getCandleTimeframeSeconds(condition.candleTimeframe, condition.candleTimeframeUnit)
    : getCandleTimeframeSeconds(condition.analysisTimeframe, condition.analysisTimeframeUnit);

const getConditionCandleCount = (condition: StrategyCondition) => {
    if (condition.source === 'candles') return Math.min(5000, Math.max(3, condition.candleCount + 2));
    if (condition.source === 'live_candle') return 3;
    if (condition.source === 'indicator') {
        const operands = [condition.indicatorLeft, condition.indicatorRight];
        const requiredPeriods = [3];
        if (operands.some(operand => operand.startsWith('bollinger_'))) {
            requiredPeriods.push(condition.bollingerPeriod + condition.bollingerShift);
        }
        if (operands.includes('moving_average')) {
            requiredPeriods.push(condition.movingAveragePeriod + condition.movingAverageShift);
        }
        return Math.min(5000, Math.max(...requiredPeriods) + 3);
    }
    if (condition.source === 'market_structure') return Math.min(5000, Math.max(20, condition.marketStructureLookback) + 2);
    return 0;
};

const getConfirmationRequirement = (confirmation: StrategyConfirmation): { granularity: number; count: number } | null => {
    if (confirmation.mode === 'candle_pattern') {
        return {
            granularity: getCandleTimeframeSeconds(
                confirmation.candleTimeframe,
                confirmation.candleTimeframeUnit,
            ),
            count: 6,
        };
    }
    if (confirmation.mode === 'candle_timing') {
        return {
            granularity: getCandleTimeframeSeconds(
                confirmation.timingTimeframe,
                confirmation.timingTimeframeUnit,
            ),
            count: 3,
        };
    }
    return null;
};

const evaluateExternalConfirmation = (
    confirmation: StrategyConfirmation,
    candles: StrategyCandle[],
    quotes: Array<number | string>,
    serverEpoch: number,
): StrategySignal | undefined => {
    const requirement = getConfirmationRequirement(confirmation);
    if (!requirement) return undefined;
    if (confirmation.mode === 'candle_pattern') {
        return evaluateCandlePattern(candles, requirement.granularity, serverEpoch, {
            pattern: confirmation.candlePattern,
            minimumBodyPercent: confirmation.minimumBodyPercent,
            wickToBodyRatio: confirmation.wickToBodyRatio,
            maximumNeutralBodyPercent: confirmation.maximumNeutralBodyPercent,
        });
    }
    const currentQuote = Number(quotes[quotes.length - 1]);
    const signal = evaluateLiveCandleSegment(
        candles,
        currentQuote,
        requirement.granularity,
        serverEpoch,
        confirmation.timingSegment,
        getCandleTimeframeSeconds(confirmation.timingWindow, confirmation.timingWindowUnit),
        'any',
        10,
    );
    return signal.matched && !confirmation.timingOncePerCandle
        ? { ...signal, signalKey: `${signal.signalKey}:${serverEpoch}:${currentQuote}` }
        : signal;
};

const evaluateCandleBackedCondition = (
    condition: StrategyCondition,
    candles: StrategyCandle[],
    quotes: Array<number | string>,
    serverEpoch: number,
): StrategySignal => {
    const granularity = getConditionGranularity(condition);
    if (condition.source === 'candles') return evaluateCandleCondition(condition, candles, serverEpoch);
    const currentQuote = Number(quotes[quotes.length - 1]);
    const candleStart = Math.floor(serverEpoch / granularity) * granularity;
    const liveCandles = candles.map(candle => candle.epoch === candleStart && Number.isFinite(currentQuote)
        ? {
            ...candle,
            close: currentQuote,
            high: Math.max(Number(candle.high ?? candle.open), currentQuote),
            low: Math.min(Number(candle.low ?? candle.open), currentQuote),
        }
        : candle);
    if (condition.source === 'live_candle') {
        const signal = evaluateLiveCandleSegment(
            liveCandles,
            currentQuote,
            granularity,
            serverEpoch,
            condition.liveCandleSegment,
            condition.liveCandleSeconds,
            condition.liveCandleDirection,
            condition.liveCandleNeutralBodyPercent,
        );
        return signal.matched && !condition.liveCandleOncePerCandle
            ? { ...signal, signalKey: `${signal.signalKey}:${serverEpoch}:${currentQuote}` }
            : signal;
    }
    if (condition.source === 'indicator') {
        return evaluateIndicatorCondition(liveCandles, granularity, serverEpoch, {
            left: condition.indicatorLeft,
            comparison: condition.indicatorComparison,
            right: condition.indicatorRight,
            priceApplied: condition.indicatorPriceApplied,
            bollinger: {
                period: condition.bollingerPeriod,
                deviation: condition.bollingerDeviation,
                shift: condition.bollingerShift,
                appliedPrice: condition.bollingerAppliedPrice,
            },
            movingAverage: {
                period: condition.movingAveragePeriod,
                shift: condition.movingAverageShift,
                method: condition.movingAverageMethod,
                appliedPrice: condition.movingAverageAppliedPrice,
            },
        });
    }
    return evaluateMarketStructureCondition(liveCandles, granularity, serverEpoch, currentQuote, {
        state: condition.marketStructureState,
        lookback: condition.marketStructureLookback,
        swingRadius: condition.marketStructureSwingRadius,
        minimumTouches: condition.marketStructureMinimumTouches,
        zoneAtrMultiplier: condition.marketStructureZoneAtrMultiplier,
        minimumStrength: condition.marketStructureMinimumStrength,
        maximumRetests: condition.marketStructureMaximumRetests,
        impulseAtrMultiplier: condition.marketStructureImpulseAtrMultiplier,
    });
};

type StrategyAutoMarketState = {
    symbol: string;
    quotes: Array<number | string>;
    digits: number[];
    decimalPlaces: number | null;
    revision: number;
    lastTickEpoch: number | null;
    strategies: StrategyRule[];
    runtime: Record<string, StrategyChainRuntimeState>;
    triggeredGroups: Record<string, number>;
    candles: Record<string, StrategyAutoCandleCache>;
    evaluating: boolean;
    pendingEvaluation: boolean;
    hasFreshRecoveryTick: boolean;
    subscriptionId: string | null;
    messageSubscription: { unsubscribe?: () => void } | null;
};

type StrategyAutoResult = {
    symbol: string;
    strategy: StrategyRule;
    signalKey: string;
    digits: number[];
    rankedBarrierDigit: number | null;
    triggeredGroupIndex: number;
};

type ContinuousStrategyExecution = {
    symbol: string;
    strategy: StrategyRule;
    signalKey: string;
    digits: number[];
    decimalPlaces: number | null;
    rankedBarrierDigit: number | null;
};

type StrategyJournalEntry = {
    contractId: string;
    openedAt: string;
    settledAt: string | null;
    strategy: string;
    market: string;
    stake: number;
    status: 'open' | 'won' | 'lost';
    profit: number | null;
};

type FixedEntrySmartState = {
    symbol: string;
    startedAt: number;
    lastRevision: number;
    previousContext: string | null;
    transitions: Record<string, { favourable: number; total: number }>;
    armedContext: string | null;
};

type TradingLabRunContext = { id: string; generation: number; controller: AbortController };

type MatchesScannerMarketState = {
    symbol: string;
    displayName: string;
    digits: number[];
    counts: number[];
    decimalPlaces: number;
    revision: number;
    lastTickEpoch: number | null;
    subscriptionId: string | null;
};

type MatchesScannerSelection = {
    symbol: string;
    snapshot: MatchesDistributionSnapshot;
    lastDigit: number | null;
    recentDigits: number[];
};

type MatchesSequencePlan = {
    symbol: string;
    barrierDigit: number;
    rankedBarrierResolved: boolean;
};

type OverUnderScannerMarketState = {
    symbol: string;
    displayName: string;
    digits: number[];
    counts: number[];
    decimalPlaces: number;
    revision: number;
    hasFreshLiveTick: boolean;
    lastTickEpoch: number | null;
    subscriptionId: string | null;
};

type OverUnderScannerSelection = {
    symbol: string;
    displayName: string;
    snapshot: OverUnderDistributionSnapshot;
    lastDigit: number | null;
};

type OverUnderExecutionPlan = {
    decision: OverUnderExecutionDecision;
};

type EvenOddScannerMarketState = {
    symbol: string;
    displayName: string;
    digits: number[];
    counts: number[];
    decimalPlaces: number;
    revision: number;
    hasFreshLiveTick: boolean;
    lastTickEpoch: number | null;
    subscriptionId: string | null;
};

type EvenOddScannerSelection = {
    symbol: string;
    displayName: string;
    snapshot: EvenOddDistributionSnapshot;
    lastDigit: number | null;
    /** Last N digits in arrival order (for E/O live strip). */
    lastDigits: number[];
};

type EvenOddExecutionPlan = {
    decision: EvenOddExecutionDecision;
};

// --------------- Drawer integration helpers ---------------
// These emit the same observer events that XML bots use, so the RunPanel drawer
// (Summary, Transactions, Journal tabs) shows lab trades just like a real bot.
// IMPORTANT: observer.emit() has NO internal try/catch — a throwing listener
// would break the calling trade flow. All emits go through safeEmit.
const safeEmit = (event: string, data?: unknown) => {
    try { observer.emit(event, data); } catch { /* non-critical: never break trade flow */ }
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const emitToJournal = (logType: LogTypes, extra?: Record<string, any>) => {
    safeEmit('ui.log.success', { log_type: logType, extra: extra || {} });
};

const emitError = (message: string) => {
    safeEmit('ui.log.error', message);
};

const emitContract = (contractData: Record<string, unknown>) => {
    safeEmit('bot.contract', contractData);
};

const emitContractStatus = (data: number | Record<string, unknown>) => {
    safeEmit('contract.status', data);
};

const playSettlementSound = (profit: number, enabled: boolean) => {
    const soundId = getSettlementSoundId(profit, enabled);
    const sound = soundId ? document.getElementById(soundId) : null;
    if (!(sound instanceof HTMLAudioElement)) return;

    sound.currentTime = 0;
    try {
        const playback = sound.play();
        if (playback) void playback.catch(() => undefined);
    } catch {
        // Settlement processing must never depend on optional audio playback.
    }
};

// Extract last decimal digit from a raw price, matching useDigitStream's logic.
const extractRawDigit = (quote: number | string, dp: number): number | null => {
    const num = Number(quote);
    if (!Number.isFinite(num)) return null;
    const formatted = num.toFixed(Math.max(0, dp));
    for (let i = formatted.length - 1; i >= 0; i--) {
        const ch = formatted.charCodeAt(i);
        if (ch >= 48 && ch <= 57) return ch - 48; // '0'-'9'
    }
    return null;
};

// --------------- Inner Component (inside Provider) ---------------
const DigitTradingLabInner = () => {
    const {
        quotes,
        digits: streamDigits,
        latestDigit: streamLatestDigit,
        decimalPlaces: streamDecimalPlaces,
        isLoading,
        symbol: streamSymbol,
    } = useDigitAnalysisContext();
    const { client, chart_store, run_panel, summary_card, transactions, common } = useStore();

    // ── Active contract expiry tracking (for countdown display) ──
    // Maps contractType → { expiryEpoch: number | null, isTicks: boolean }
    // Set after purchase, cleared on settlement or stop.
    const activeContractRef = useRef<Record<DigitContractType, { expiryEpoch: number | null; isTicks: boolean }>>({
        over_under: { expiryEpoch: null, isTicks: true },
        over_under_tool: { expiryEpoch: null, isTicks: true },
        even_odd_tool: { expiryEpoch: null, isTicks: true },
        gap_pattern_ranking: { expiryEpoch: null, isTicks: true },
        even_odd: { expiryEpoch: null, isTicks: true },
        matches_differs: { expiryEpoch: null, isTicks: true },
        matches_tool: { expiryEpoch: null, isTicks: true },
        differs_tool: { expiryEpoch: null, isTicks: true },
        rise_fall: { expiryEpoch: null, isTicks: true },
        rise_fall_tool: { expiryEpoch: null, isTicks: true },
        only_ups_downs: { expiryEpoch: null, isTicks: true },
        strategy_builder: { expiryEpoch: null, isTicks: true },
        advanced_over_under_pro: { expiryEpoch: null, isTicks: true },
        high_low_tick: { expiryEpoch: null, isTicks: true },
    });
    // Force re-render every second for countdown by ticking a dummy state off server_time
    const [, setCountdownTick] = useState(0);

    const [contractType, setContractType] = useState<DigitContractType>(() => {
        try { const s = localStorage.getItem(ANALYSIS_STORAGE_KEY); return s ? JSON.parse(s).contractType ?? 'over_under' : 'over_under'; } catch { return 'over_under'; }
    });
    const [tickCount, setTickCount] = useState<number>(() => {
        try { const s = localStorage.getItem(ANALYSIS_STORAGE_KEY); return s ? JSON.parse(s).tickCount ?? 1000 : 1000; } catch { return 1000; }
    });
    const [barrier, setBarrier] = useState<number>(() => {
        try { const s = localStorage.getItem(ANALYSIS_STORAGE_KEY); return s ? JSON.parse(s).barrier ?? 5 : 5; } catch { return 5; }
    });
    const [barrierMode, setBarrierMode] = useState<BarrierMode>(() => {
        try { const s = localStorage.getItem(ANALYSIS_STORAGE_KEY); return s ? JSON.parse(s).barrierMode ?? 'manual' : 'manual'; } catch { return 'manual'; }
    });
    const [barrierRank, setBarrierRank] = useState<PercentageRank>(() => {
        return 'most_1' as PercentageRank;
    });
    const [settlementSoundsEnabled, setSettlementSoundsEnabled] = useState<boolean>(() => {
        try { const s = localStorage.getItem(ANALYSIS_STORAGE_KEY); return s ? JSON.parse(s).settlementSoundsEnabled === true : false; } catch { return false; }
    });
    const [strategies, setStrategies] = useState<StrategyRule[]>(loadStrategies);
    const [strategyExecutionSettings, setStrategyExecutionSettings] = useState<StrategyExecutionSettings>(loadStrategyExecutionSettings);
    const [strategyScannerMarketCount, setStrategyScannerMarketCount] = useState(0);
    const [strategyScannerReady, setStrategyScannerReady] = useState(false);
    const [strategyJournal, setStrategyJournal] = useState<StrategyJournalEntry[]>([]);

    useEffect(() => {
        const openStrategyBuilder = () => setContractType('strategy_builder');

        if (hasQueuedRecommendedStrategy()) openStrategyBuilder();
        window.addEventListener(RECOMMENDED_STRATEGY_QUEUED_EVENT, openStrategyBuilder);
        return () => window.removeEventListener(RECOMMENDED_STRATEGY_QUEUED_EVENT, openStrategyBuilder);
    }, []);

    // Per-contract-type configs and sessions
    const [configs, setConfigs] = useState<Record<DigitContractType, ContractTypeConfig>>(loadAllConfigs);
    const [digitMarkets, setDigitMarkets] = useState(getDigitMarkets);
    const [matchesScannerResults, setMatchesScannerResults] = useState<MatchesScannerResult[]>([]);
    const [matchesScannerStatus, setMatchesScannerStatus] = useState<'idle' | 'loading' | 'scanning'>('idle');
    const [matchesScannerSelection, setMatchesScannerSelection] = useState<MatchesScannerSelection | null>(null);
    const [matchesScannerConnectionRevision, setMatchesScannerConnectionRevision] = useState(0);
    // Differs Tool — surgical sibling of the Matches Tool. The scanner state
    // is isolated under the `differs*` prefix; the Matches Tool's state is
    // never read or written by the Differs Tool.
    const [differsScannerResults, setDiffersScannerResults] = useState<DiffersScannerResult[]>([]);
    const [differsScannerStatus, setDiffersScannerStatus] = useState<'idle' | 'loading' | 'scanning'>('idle');
    const [differsScannerSelection, setDiffersScannerSelection] = useState<MatchesScannerSelection | null>(null);
    const [differsScannerConnectionRevision, setDiffersScannerConnectionRevision] = useState(0);
    // Advanced Over & Under Pro Tool — surgical sibling of the Differs Tool.
    // The scanner state is isolated under the `oup*` prefix; the Differs
    // Tool's state is never read or written by the OUP Tool.
    const [oupScannerResults, setOupScannerResults] = useState<OupScannerResult[]>([]);
    const [oupScannerStatus, setOupScannerStatus] = useState<'idle' | 'loading' | 'scanning'>('idle');
    const [oupScannerSelection, setOupScannerSelection] = useState<MatchesScannerSelection | null>(null);
    const [oupScannerConnectionRevision, setOupScannerConnectionRevision] = useState(0);
    const [overUnderScannerResults, setOverUnderScannerResults] = useState<OverUnderScannerResult[]>([]);
    const [overUnderScannerStatus, setOverUnderScannerStatus] = useState<'idle' | 'loading' | 'scanning'>('idle');
    const [overUnderScannerSelection, setOverUnderScannerSelection] = useState<OverUnderScannerSelection | null>(null);
    const [overUnderLockedResult, setOverUnderLockedResult] = useState<OverUnderScannerResult | null>(null);
    const [overUnderOverrideKey, setOverUnderOverrideKey] = useState<string | null>(null);
    const [overUnderAutomationPhase, setOverUnderAutomationPhase] = useState<OverUnderAutomationState['phase']>('IDLE');
    const [overUnderConnectionRevision, setOverUnderConnectionRevision] = useState(0);
    const [evenOddScannerResults, setEvenOddScannerResults] = useState<EvenOddScannerResult[]>([]);
    const [evenOddScannerStatus, setEvenOddScannerStatus] = useState<'idle' | 'loading' | 'scanning'>('idle');
    const [evenOddScannerSelection, setEvenOddScannerSelection] = useState<EvenOddScannerSelection | null>(null);
    const [evenOddLockedResult, setEvenOddLockedResult] = useState<EvenOddScannerResult | null>(null);
    const [evenOddOverrideKey, setEvenOddOverrideKey] = useState<string | null>(null);
    const [evenOddAutomationPhase, setEvenOddAutomationPhase] = useState<EvenOddAutomationState['phase']>('IDLE');
    const [evenOddConnectionRevision, setEvenOddConnectionRevision] = useState(0);
    const [sessions, setSessions] = useState<Record<DigitContractType, SessionState>>({
        over_under: { ...DEFAULT_SESSION },
        over_under_tool: { ...DEFAULT_SESSION },
        even_odd_tool: { ...DEFAULT_SESSION },
        gap_pattern_ranking: { ...DEFAULT_SESSION },
        even_odd: { ...DEFAULT_SESSION },
        matches_differs: { ...DEFAULT_SESSION },
        matches_tool: { ...DEFAULT_SESSION },
        differs_tool: { ...DEFAULT_SESSION },
        rise_fall: { ...DEFAULT_SESSION },
        rise_fall_tool: { ...DEFAULT_SESSION },
        only_ups_downs: { ...DEFAULT_SESSION },
        strategy_builder: { ...DEFAULT_SESSION },
        advanced_over_under_pro: { ...DEFAULT_SESSION },
        high_low_tick: { ...DEFAULT_SESSION },
    });

    // ── Refs to avoid stale closures ──
    const configsRef = useRef(configs);
    const sessionsRef = useRef(sessions);
    const contractTypeRef = useRef(contractType);
    const barrierRef = useRef(barrier);
    const barrierModeRef = useRef(barrierMode);
    const settlementSoundsEnabledRef = useRef(settlementSoundsEnabled);
    const barrierRankRef = useRef(barrierRank);
    const strategiesRef = useRef(strategies);
    const strategyExecutionSettingsRef = useRef(strategyExecutionSettings);
    const quotesRef = useRef(quotes);
    const digitsRef = useRef(streamDigits);
    const decimalPlacesRef = useRef(streamDecimalPlaces);
    const quoteRevisionRef = useRef(0);
    const fastTradeRevisionRef = useRef<Record<DigitContractType, number>>({
        over_under: -1,
        over_under_tool: -1,
        even_odd_tool: -1,
        gap_pattern_ranking: -1,
        even_odd: -1,
        matches_differs: -1,
        matches_tool: -1,
        differs_tool: -1,
        rise_fall: -1,
        rise_fall_tool: -1,
        only_ups_downs: -1,
        strategy_builder: -1,
        advanced_over_under_pro: -1,
        high_low_tick: -1,
    });
    const fastTriggerRevisionRef = useRef<Record<DigitContractType, number>>({
        over_under: 0,
        over_under_tool: 0,
        even_odd_tool: 0,
        gap_pattern_ranking: 0,
        even_odd: 0,
        matches_differs: 0,
        matches_tool: 0,
        differs_tool: 0,
        rise_fall: 0,
        rise_fall_tool: 0,
        only_ups_downs: 0,
        strategy_builder: 0,
        advanced_over_under_pro: 0,
        high_low_tick: 0,
    });
    const fixedEntrySmartStateRef = useRef<Partial<Record<DigitContractType, FixedEntrySmartState>>>({});
    const fixedEntryManualRevisionRef = useRef<Partial<Record<DigitContractType, number>>>({});
    const lastStrategySignalRef = useRef<Record<string, string>>({});
    const pendingStrategySignalsRef = useRef<StrategySignalCandidate[]>([]);
    const strategyRuntimeRef = useRef<Record<string, StrategyChainRuntimeState>>({});
    const strategyPathActionStateRef = useRef<Record<string, StrategyPathActionState>>({});
    const pathActionInFlightRef = useRef<Set<string>>(new Set());
    const chainImmCounterRef = useRef(0);
    const candleCacheRef = useRef<Record<string, { fetchedAt: number; requestedCount: number; candles: StrategyCandle[] }>>({});
    const autoStrategyResultsRef = useRef<StrategyAutoResult[]>([]);
    const lastResolvedDigitsRef = useRef<number[]>([]);
    const activeStrategyIdsRef = useRef<Set<string>>(new Set());
    const executedStrategySignalsRef = useRef<Set<string>>(new Set());
    const strategySignalLatchesRef = useRef<Record<string, boolean>>({});
    const continuousExecutionReadyRef = useRef<Record<DigitContractType, boolean>>({
        over_under: false,
        over_under_tool: false,
        even_odd_tool: false,
        gap_pattern_ranking: false,
        even_odd: false,
        matches_differs: false,
        matches_tool: false,
        differs_tool: false,
        rise_fall: false,
        rise_fall_tool: false,
        only_ups_downs: false,
        strategy_builder: false,
        advanced_over_under_pro: false,
        high_low_tick: false,
    });
    const continuousRecoveryAnalysisPendingRef = useRef<Record<DigitContractType, boolean>>({
        over_under: false,
        over_under_tool: false,
        even_odd_tool: false,
        gap_pattern_ranking: false,
        even_odd: false,
        matches_differs: false,
        matches_tool: false,
        differs_tool: false,
        rise_fall: false,
        rise_fall_tool: false,
        only_ups_downs: false,
        strategy_builder: false,
        advanced_over_under_pro: false,
        high_low_tick: false,
    });
    const continuousRecoveryAnalysisRevisionRef = useRef<Record<DigitContractType, number>>({
        over_under: -1,
        over_under_tool: -1,
        even_odd_tool: -1,
        gap_pattern_ranking: -1,
        even_odd: -1,
        matches_differs: -1,
        matches_tool: -1,
        differs_tool: -1,
        rise_fall: -1,
        rise_fall_tool: -1,
        only_ups_downs: -1,
        strategy_builder: -1,
        advanced_over_under_pro: -1,
        high_low_tick: -1,
    });
    const continuousStrategyExecutionRef = useRef<ContinuousStrategyExecution | null>(null);
    // Incremented on stay-on-winner loss to force the scanner useEffect to restart
    const strategyScannerGenerationRef = useRef(0);
    const [strategyScannerGeneration, setStrategyScannerGeneration] = useState(0);
    // Live digit stream for continuous mode ranked barriers — keeps digits fresh after scanner stops.
    const continuousDigitStreamRef = useRef<{
        digits: number[];
        decimalPlaces: number | null;
        subscriptionId: string | null;
        messageSubscription: { unsubscribe?: () => void } | null;
        cleanup: (() => void) | null;
    }>({ digits: [], decimalPlaces: null, subscriptionId: null, messageSubscription: null, cleanup: null });
    const strategyLegSessionsRef = useRef<Record<string, SessionState>>({});
    const strategyOpenContractCountRef = useRef<Record<string, number>>({});
    const openContractCountRef = useRef<Record<DigitContractType, number>>({
        over_under: 0,
        over_under_tool: 0,
        even_odd_tool: 0,
        gap_pattern_ranking: 0,
        even_odd: 0,
        matches_differs: 0,
        matches_tool: 0,
        differs_tool: 0,
        rise_fall: 0,
        rise_fall_tool: 0,
        only_ups_downs: 0,
        strategy_builder: 0,
        advanced_over_under_pro: 0,
        high_low_tick: 0,
    });
    const strategyNextEligibleAtRef = useRef<Record<string, number>>({});
    const strategyLastTradeTickRef = useRef<Record<string, number>>({});
    const strategyLastTradeTimeRef = useRef<Record<string, number>>({});
    const strategyTriggeredGroupRef = useRef<Record<string, number>>({});
    const strategySettlementUnsubsRef = useRef<Set<() => void>>(new Set());
    const hedgeBatchInFlightRef = useRef(false);
    const hedgeBatchRunIdRef = useRef<string | null>(null);
    const hedgeCyclePnlRef = useRef(0);
    const strategyResolutionInFlightRef = useRef(false);
    const strategyAutoScannerCleanupRef = useRef<() => void>(() => {});
    // Stay On Winning Market: when enabled + auto markets, locks to the market that
    // just won. On a loss, unlocks so the next winner from the scanner queue takes over.
    const stayOnWinnerMarketRef = useRef<string | null>(null);
    const lastAutoStrategyMarketRef = useRef<string | null>(null);
    const selectedMarketSymbolRef = useRef<string>('');
    const [selectedMarketSymbol, setSelectedMarketSymbol] = useState('');
    // Symbol snapshot ref: insulates manual-mode trades from the updateSymbol() clobber.
    // chart_store.updateSymbol() fires synchronously when run_panel.setIsRunning(true) and
    // overwrites chart_store.symbol with the Bot Builder's Blockly workspace market block.
    // This ref preserves the user's selected market across that clobber.
    const manualSymbolRef = useRef<string | undefined>(chart_store?.symbol);
    useEffect(() => { configsRef.current = configs; }, [configs]);
    useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
    useEffect(() => {
        contractTypeRef.current = contractType;
    }, [contractType]);
    useEffect(() => {
        barrierRef.current = barrier; }, [barrier]);
    useEffect(() => { barrierModeRef.current = barrierMode; }, [barrierMode]);
    useEffect(() => { barrierRankRef.current = barrierRank; }, [barrierRank]);
    useEffect(() => { settlementSoundsEnabledRef.current = settlementSoundsEnabled; }, [settlementSoundsEnabled]);
    useEffect(() => { strategiesRef.current = strategies; }, [strategies]);
    useEffect(() => { strategyExecutionSettingsRef.current = strategyExecutionSettings; }, [strategyExecutionSettings]);
    useEffect(() => {
        quotesRef.current = quotes;
        quoteRevisionRef.current += 1;
    }, [quotes]);
    useEffect(() => { digitsRef.current = streamDigits; }, [streamDigits]);
    useEffect(() => { decimalPlacesRef.current = streamDecimalPlaces; }, [streamDecimalPlaces]);
    useEffect(() => {
        if (!chart_store) return;
        return reaction(
            () => chart_store.symbol,
            nextSymbol => {
                const normalized = String(nextSymbol || '').trim();
                if (matchesScannerSelectedSymbolRef.current && matchesScannerSelectedSymbolRef.current !== normalized) {
                    matchesScannerSelectedSymbolRef.current = null;
                    setMatchesScannerSelection(null);
                }
                selectedMarketSymbolRef.current = normalized;
                setSelectedMarketSymbol(normalized);
            },
            { fireImmediately: true },
        );
    }, [chart_store]);

    // Unsubscribe refs per contract type
    const unsubRefs = useRef<Record<DigitContractType, (() => void) | null>>({
        over_under: null,
        over_under_tool: null,
        even_odd_tool: null,
        gap_pattern_ranking: null,
        even_odd: null, matches_differs: null, matches_tool: null, differs_tool: null, rise_fall: null, rise_fall_tool: null, only_ups_downs: null,
        strategy_builder: null,
        advanced_over_under_pro: null,
        high_low_tick: null,
    });

    // Running loop refs per contract type
    const runningLoopRef = useRef<Record<DigitContractType, boolean>>({
        over_under: false,
        over_under_tool: false,
        even_odd_tool: false,
        gap_pattern_ranking: false,
        even_odd: false, matches_differs: false, matches_tool: false, differs_tool: false, rise_fall: false, rise_fall_tool: false, only_ups_downs: false,
        strategy_builder: false,
        advanced_over_under_pro: false,
        high_low_tick: false,
    });

    const runGenerationRef = useRef<Record<DigitContractType, number>>({
        over_under: 0,
        over_under_tool: 0,
        even_odd_tool: 0,
        gap_pattern_ranking: 0,
        even_odd: 0, matches_differs: 0, matches_tool: 0, differs_tool: 0, rise_fall: 0, rise_fall_tool: 0, only_ups_downs: 0,
        strategy_builder: 0,
        advanced_over_under_pro: 0,
        high_low_tick: 0,
    });
    const runSequenceRef = useRef(0);
    const runContextRef = useRef<Record<DigitContractType, TradingLabRunContext | null>>({
        over_under: null,
        over_under_tool: null,
        even_odd_tool: null,
        gap_pattern_ranking: null,
        even_odd: null, matches_differs: null, matches_tool: null, differs_tool: null, rise_fall: null, rise_fall_tool: null, only_ups_downs: null,
        strategy_builder: null,
        advanced_over_under_pro: null,
        high_low_tick: null,
    });
    const isRunActive = useCallback((ct: DigitContractType, generation: number, runId?: string) => {
        const context = runContextRef.current[ct];
        return Boolean(context && context.generation === generation && (!runId || context.id === runId)
            && !context.controller.signal.aborted && runGenerationRef.current[ct] === generation
            && runningLoopRef.current[ct] && sessionsRef.current[ct].isRunning);
    }, []);

    const nextTradeTimerRef = useRef<Record<DigitContractType, ReturnType<typeof setTimeout> | null>>({
        over_under: null,
        over_under_tool: null,
        even_odd_tool: null,
        gap_pattern_ranking: null,
        even_odd: null, matches_differs: null, matches_tool: null, differs_tool: null, rise_fall: null, rise_fall_tool: null, only_ups_downs: null,
        strategy_builder: null,
        advanced_over_under_pro: null,
        high_low_tick: null,
    });
    const nextTradeDueAtRef = useRef<Record<DigitContractType, number | null>>({
        over_under: null,
        over_under_tool: null,
        even_odd_tool: null,
        gap_pattern_ranking: null,
        even_odd: null, matches_differs: null, matches_tool: null, differs_tool: null, rise_fall: null, rise_fall_tool: null, only_ups_downs: null,
        strategy_builder: null,
        advanced_over_under_pro: null,
        high_low_tick: null,
    });
    const runIntervalsRef = useRef<Record<DigitContractType, Set<ReturnType<typeof setInterval>>>>({
        over_under: new Set(),
        over_under_tool: new Set(),
        even_odd_tool: new Set(),
        gap_pattern_ranking: new Set(),
        even_odd: new Set(), matches_differs: new Set(), matches_tool: new Set(), differs_tool: new Set(), rise_fall: new Set(), rise_fall_tool: new Set(),
        only_ups_downs: new Set(), strategy_builder: new Set(),
        advanced_over_under_pro: new Set(),
        high_low_tick: new Set(),
    });

    const fireTradeRef = useRef<(ct: DigitContractType, generation: number) => void>(() => {});
    const scheduleTrade = useCallback((ct: DigitContractType, generation: number, delay: number) => {
        const context = runContextRef.current[ct];
        if (!context || !isRunActive(ct, generation, context.id)) return;
        const runId = context.id;
        const requestedDueAt = Date.now() + Math.max(0, delay);
        const currentTimer = nextTradeTimerRef.current[ct];
        const currentDueAt = nextTradeDueAtRef.current[ct];
        if (currentTimer && !shouldReplaceScheduledTrade(currentDueAt, requestedDueAt)) return;
        if (currentTimer) clearTimeout(currentTimer);
        nextTradeDueAtRef.current[ct] = requestedDueAt;
        nextTradeTimerRef.current[ct] = setTimeout(() => {
            nextTradeTimerRef.current[ct] = null;
            nextTradeDueAtRef.current[ct] = null;
            if (!isRunActive(ct, generation, runId) || contractTypeRef.current !== ct) return;
            fireTradeRef.current(ct, generation);
        }, Math.max(0, requestedDueAt - Date.now()));
    }, [isRunActive]);
    const scheduleFastTrade = useCallback((ct: DigitContractType, generation: number) => {
        fastTriggerRevisionRef.current[ct] += 1;
        scheduleTrade(ct, generation, 0);
    }, [scheduleTrade]);

    // Purchase-in-flight guard per contract type (serializes proposal/buy at every speed)
    const purchaseInFlightRef = useRef<Record<DigitContractType, boolean>>({
        over_under: false,
        over_under_tool: false,
        even_odd_tool: false,
        gap_pattern_ranking: false,
        even_odd: false, matches_differs: false, matches_tool: false, differs_tool: false, rise_fall: false, rise_fall_tool: false, only_ups_downs: false,
        strategy_builder: false,
        advanced_over_under_pro: false,
        high_low_tick: false,
    });
    const purchaseInFlightRunIdRef = useRef<Record<DigitContractType, string | null>>({
        over_under: null,
        over_under_tool: null,
        even_odd_tool: null,
        gap_pattern_ranking: null,
        even_odd: null, matches_differs: null, matches_tool: null, differs_tool: null, rise_fall: null, rise_fall_tool: null, only_ups_downs: null,
        strategy_builder: null,
        advanced_over_under_pro: null,
        high_low_tick: null,
    });

    // Fast mode is driven by fresh websocket quotes. Each quote may open at
    // most one new purchase cycle; proposal/buy serialization prevents a
    // second render or scanner event from duplicating that purchase.
    useEffect(() => {
        CONTRACT_TYPES.forEach(({ value: ct }) => {
            const config = configsRef.current[ct];
            const session = sessionsRef.current[ct];
            if (config.tickSpeed !== 'fast' || !runningLoopRef.current[ct] || !session.isRunning) return;
            if (!shouldUseChartFastTickDriver(
                ct,
                config.strategyAutoMarkets,
                Boolean(continuousStrategyExecutionRef.current),
                Boolean(continuousDigitStreamRef.current.subscriptionId),
            )) return;
            if (purchaseInFlightRef.current[ct]) return;
            if (ct === 'strategy_builder' && hedgeBatchInFlightRef.current) return;
            const isIndependentPortfolio = ct === 'strategy_builder' && strategyExecutionSettingsRef.current.mode === 'multiple';
            if (!isIndependentPortfolio && !canOpenBeforeSettlement(config.tickSpeed, config.mmType) && session.isWaitingForSettlement) return;
            if (config.tradeLimit > 0 && session.totalTrades + openContractCountRef.current[ct] >= config.tradeLimit) return;
            scheduleFastTrade(ct, runGenerationRef.current[ct]);
        });
    }, [quotes, scheduleFastTrade]);

    // ── Entry condition refs for matches/differs ──
    // Tracks the previous digit count snapshot to detect changes
    const conditionSnapshotRef = useRef<Record<DigitContractType, DigitDistributionSnapshot | null>>({
        over_under: null,
        over_under_tool: null,
        even_odd_tool: null,
        gap_pattern_ranking: null,
        even_odd: null, matches_differs: null, matches_tool: null, differs_tool: null, rise_fall: null, rise_fall_tool: null, only_ups_downs: null,
        strategy_builder: null,
        advanced_over_under_pro: null,
        high_low_tick: null,
    });
    // For auto-mode: stores the resolved { symbol, barrier } when condition triggers
    const autoConditionResultRef = useRef<{ symbol: string; barrier: number } | null>(null);
    // For single-market condition mode: digit buffer for the selected market
    const singleMarketDigitsRef = useRef<number[]>([]);
    const singleMarketCleanupRef = useRef<() => void>(() => {});
    const autoScannerCleanupRef = useRef<() => void>(() => {});
    const autoScannerSnapshotsRef = useRef<Record<string, DigitDistributionSnapshot>>({});
    const matchesScannerCleanupRef = useRef<() => void>(() => {});
    const matchesScannerRecalculateRef = useRef<() => void>(() => {});
    const matchesScannerDataRef = useRef<Record<string, MatchesScannerSelection>>({});
    const matchesScannerSelectedSymbolRef = useRef<string | null>(null);
    const matchesSequenceAttemptsRef = useRef(0);
    const matchesLastTriggerRevisionRef = useRef(-1);
    const matchesSequencePlanRef = useRef<MatchesSequencePlan | null>(null);
    const matchesScannerTickAtBySymbolRef = useRef<Record<string, number>>({});
    const matchesDisconnectedRef = useRef(false);
    // ── Differs Tool scanner state — surgical sibling of the Matches Tool.
    //   All refs are isolated under the `differs*` prefix; the Matches Tool's
    //   matches* refs are never read or written by the Differs Tool. ──
    const differsScannerCleanupRef = useRef<() => void>(() => {});
    const differsScannerRecalculateRef = useRef<() => void>(() => {});
    const differsScannerDataRef = useRef<Record<string, MatchesScannerSelection>>({});
    const differsScannerSelectedSymbolRef = useRef<string | null>(null);
    const differsSequenceAttemptsRef = useRef(0);
    const differsLastTriggerRevisionRef = useRef(-1);
    const differsSequencePlanRef = useRef<MatchesSequencePlan | null>(null);
    const differsScannerTickAtBySymbolRef = useRef<Record<string, number>>({});
    const differsPreviousTickDigitRef = useRef<number | null>(null);
    const differsDisconnectedRef = useRef(false);
    // Final-loss recovery: when the final configured run (attempts ===
    // maxRuns) settles as a LOSS, the bot must execute exactly ONE extra
    // recovery run before finalizing the cycle. This ref is set to true
    // when the final run loses, and the settlement block + fireTrade guard
    // use it to allow that one extra run. Reset on startTrading (new
    // cycle) and stopTrading (manual stop / cycle end).
    const differsFinalLossRecoveryPendingRef = useRef(false);
    // ── Advanced Over & Under Pro Tool scanner state — surgical sibling
    //   of the Differs Tool. All refs are isolated under the `oup*`
    //   prefix; the Differs Tool's differs* refs are never read or
    //   written by the OUP Tool. ──
    const oupScannerCleanupRef = useRef<() => void>(() => {});
    const oupScannerRecalculateRef = useRef<() => void>(() => {});
    const oupScannerDataRef = useRef<Record<string, MatchesScannerSelection>>({});
    const oupScannerSelectedSymbolRef = useRef<string | null>(null);
    const oupSequenceAttemptsRef = useRef(0);
    const oupLastTriggerRevisionRef = useRef(-1);
    const oupSequencePlanRef = useRef<OupSequencePlan | null>(null);
    const oupScannerTickAtBySymbolRef = useRef<Record<string, number>>({});
    const oupPreviousTickDigitRef = useRef<number | null>(null);
    const oupDisconnectedRef = useRef(false);
    // Final-loss recovery for OUP — same single-extra-run rule as Differs.
    const oupFinalLossRecoveryPendingRef = useRef(false);
    // Risk Full Recovery: tracks whether the recovery MM has taken over
    // (after the default MM had its recovery attempt and PnL is still
    // negative). Also tracks the number of recovery trades for
    // martingale compounding (each recovery trade multiplies the stake
    // by X, so the stake grows: base*X, base*X^2, base*X^3, ...).
    const oupRiskFullRecoveryActiveRef = useRef(false);
    const oupRiskFullRecoveryTradeCountRef = useRef(0);
    // Tracks whether the previous OUP settlement was a loss. Lets the
    // settlement block detect that the just-settled trade was the FIRST
    // recovery attempt (the trade right after a loss), so Risk Full
    // Recovery activates after exactly ONE default-MM recovery trade —
    // not after maxRuns of them. Without this, the condition
    // `recoveryComplete || maxRunsReached` lets the default MM fire
    // multiple times (compounding the martingale) before Risk Full
    // Recovery takes over, because `recoveryComplete` only triggers
    // when the recovery trade WINS and `maxRunsReached` only triggers
    // after all maxRuns attempts are used — a recovery trade that
    // LOSES satisfies neither, so the default MM keeps firing.
    const oupPrevSettlementWasLossRef = useRef(false);
    // Opposite Recovery — OUP-only feature that flips the trade direction
    // and uses the opposite-side barrier after a configurable number of
    // consecutive losses (default 2). When `oupOppositeRecoveryActiveRef`
    // is true, fireTrade overrides the resolved prediction to the opposite
    // side and uses the reverse barrier. The override ONLY changes the
    // barrier prediction and direction — it does NOT alter the normal
    // money-management systems or the Risk Full Recovery MM, which
    // continue to operate exactly as before. The override is cleared
    // when the cycle ends (PnL >= 0 / break-even) or when a new cycle
    // starts, so the normal prediction/barriers take over again. The
    // original prediction is recorded so fireTrade knows which side to
    // flip to (Over → Under, Under → Over).
    const oupOppositeRecoveryActiveRef = useRef(false);
    const oupOppositeRecoveryOriginalPredictionRef = useRef<'over' | 'under' | null>(null);
    // Count of opposite recovery trades executed since the override
    // activated. When this reaches `oupOppositeRecoveryMaxTrades`, the
    // bot stops and closes the cycle with an accepted loss.
    const oupOppositeRecoveryTradeCountRef = useRef(0);
    // Ignore Losing Market — OUP-only feature that blocks a market from
    // being armed/selected by the auto-scanner for N cycles after a
    // loss-led cycle. One cycle = analysis → execution → back to
    // analysis (a complete non-blocked market's run). The block never
    // interrupts live execution; it only filters arming/selection.
    // Toggle OFF resets all blocked markets. Toggle ON does NOT reset
    // (only OFF resets, per spec). Mode/cycles edits do NOT reset.
    type OupIgnoredMarketState = { remaining: number; aggressive: boolean };
    const oupIgnoredMarketsRef = useRef<Map<string, OupIgnoredMarketState>>(new Map());
    const [oupIgnoredMarketsForBadge, setOupIgnoredMarketsForBadge] = useState<Record<string, number>>({});
    // Re-render trigger helper — keeps the React state mirror in sync
    // with the ref Map. Called after every mutation of the ref Map.
    const syncOupIgnoredBadgeState = useCallback(() => {
        const snapshot: Record<string, number> = {};
        oupIgnoredMarketsRef.current.forEach((state, symbol) => {
            snapshot[symbol] = state.remaining;
        });
        setOupIgnoredMarketsForBadge(snapshot);
    }, []);
    // Ref mirror of selectOupScannerMarket — allows the OUP scanner
    // effect's `appendDigit` (which runs inside a tick callback, outside
    // the React render cycle) to call the LATEST selectOupScannerMarket
    // without capturing a stale closure. The scanner effect is defined
    // BEFORE selectOupScannerMarket in the component body, so it cannot
    // directly reference the const. This ref bridges that gap and is
    // kept in sync on every render (see assignment after the
    // selectOupScannerMarket definition below). Used for DIRECT arming
    // when the armed market drifts and a qualified replacement is
    // available on the same tick — eliminates the 150ms debounce
    // latency and ensures the scanner is always fresh.
    const selectOupScannerMarketRef = useRef<(result: OupScannerResult) => void>(() => {});
    const overUnderScannerCleanupRef = useRef<() => void>(() => {});
    const overUnderScannerRecalculateRef = useRef<() => void>(() => {});
    const overUnderScannerDataRef = useRef<Record<string, OverUnderScannerSelection>>({});
    const overUnderOverrideKeyRef = useRef<string | null>(null);
    const overUnderLockedResultRef = useRef<OverUnderScannerResult | null>(null);
    const overUnderAutomationRef = useRef<OverUnderAutomationState>(createOverUnderAutomationState());
    const overUnderAutomationByMarketRef = useRef<Record<string, OverUnderAutomationState>>({});
    const overUnderExecutionPlanRef = useRef<OverUnderExecutionPlan | null>(null);
    const overUnderDisconnectedRef = useRef(false);
    const overUnderScannerTickAtBySymbolRef = useRef<Record<string, number>>({});

    const evenOddScannerCleanupRef = useRef<() => void>(() => {});
    const evenOddScannerRecalculateRef = useRef<() => void>(() => {});
    const evenOddScannerDataRef = useRef<Record<string, EvenOddScannerSelection>>({});
    const evenOddExecutionCandidatesRef = useRef<EvenOddScannerResult[]>([]);
    const evenOddOverrideKeyRef = useRef<string | null>(null);
    const evenOddLockedResultRef = useRef<EvenOddScannerResult | null>(null);
    const evenOddAutomationRef = useRef<EvenOddAutomationState>(createEvenOddAutomationState());
    const evenOddAutomationByMarketRef = useRef<Record<string, EvenOddAutomationState>>({});
    const evenOddExecutionPlanRef = useRef<EvenOddExecutionPlan | null>(null);
    const evenOddDisconnectedRef = useRef(false);
    const evenOddScannerTickAtBySymbolRef = useRef<Record<string, number>>({});

    // ── High/Low Tick + Auto Market Trend Scanner shared state ──
    // `trendScannerResultRef` mirrors the AutoMarketTrendScanner's
    // `selectedResult` state. The scanner component keeps it in sync
    // via an effect; the main component reads it from the post-
    // settlement hook (finishHedgeSettlement) to decide whether to
    // switch markets mid-cycle (auto-execute only). Without this
    // mirror, the post-settlement hook would have no way to see the
    // scanner's latest qualified result — that state lives inside the
    // scanner component.
    const trendScannerResultRef = useRef<MarketQualificationResult | null>(null);
    // `hltHedgeRunCountRef` counts the hedges that have settled on the
    // current High/Low Tick market. In hedging + auto-execute mode, the
    // bot stays on the current market until 2 hedges have settled
    // before switching to a newly qualified market (enforces the
    // user's "if last two hedges run only then switch" rule). In normal
    // mode (hedging OFF), this counter is unused — the bot switches
    // after every settlement. The counter is reset to 0 every time the
    // active market changes (via selectHighLowTickMarket, both user-
    // initiated and auto-execute) and every time the bot stops
    // (stopTrading for high_low_tick).
    const hltHedgeRunCountRef = useRef(0);

    useEffect(() => {
        const subscription = connectionStatus$.subscribe(status => {
            if (status === CONNECTION_STATUS.CLOSED) {
                matchesDisconnectedRef.current = true;
                matchesScannerCleanupRef.current();
                matchesScannerCleanupRef.current = () => {};
                matchesScannerDataRef.current = {};
                setMatchesScannerResults([]);
                setMatchesScannerSelection(null);
                setMatchesScannerStatus(
                    contractTypeRef.current === 'matches_tool' && configsRef.current.matches_tool.matchesScannerEnabled
                        ? 'loading'
                        : 'idle'
                );
                return;
            }
            if (status === CONNECTION_STATUS.OPENED && matchesDisconnectedRef.current) {
                matchesDisconnectedRef.current = false;
                setMatchesScannerConnectionRevision(revision => revision + 1);
            }
        });
        return () => subscription.unsubscribe();
    }, []);

    useEffect(() => {
        const subscription = connectionStatus$.subscribe(status => {
            if (status === CONNECTION_STATUS.CLOSED) {
                overUnderDisconnectedRef.current = true;
                overUnderScannerCleanupRef.current();
                overUnderScannerCleanupRef.current = () => {};
                overUnderExecutionPlanRef.current = null;
                overUnderLockedResultRef.current = null;
                overUnderAutomationByMarketRef.current = {};
                overUnderAutomationRef.current = createOverUnderAutomationState('INVALIDATED');
                setOverUnderLockedResult(null);
                setOverUnderScannerResults([]);
                setOverUnderScannerSelection(null);
                setOverUnderScannerStatus(
                    contractTypeRef.current === 'over_under_tool' && configsRef.current.over_under_tool.overUnderAutoScan
                        ? 'loading'
                        : 'idle'
                );
                setOverUnderAutomationPhase('INVALIDATED');
                return;
            }
            if (status === CONNECTION_STATUS.OPENED && overUnderDisconnectedRef.current) {
                overUnderDisconnectedRef.current = false;
                setOverUnderConnectionRevision(revision => revision + 1);
            }
        });
        return () => subscription.unsubscribe();
    }, []);

    useEffect(() => {
        const subscription = connectionStatus$.subscribe(status => {
            if (status === CONNECTION_STATUS.CLOSED) {
                evenOddDisconnectedRef.current = true;
                evenOddScannerCleanupRef.current();
                evenOddScannerCleanupRef.current = () => {};
                evenOddExecutionPlanRef.current = null;
                evenOddLockedResultRef.current = null;
                evenOddAutomationByMarketRef.current = {};
                evenOddAutomationRef.current = createEvenOddAutomationState('INVALIDATED');
                evenOddExecutionCandidatesRef.current = [];
                setEvenOddLockedResult(null);
                setEvenOddScannerResults([]);
                setEvenOddScannerSelection(null);
                setEvenOddScannerStatus(
                    contractTypeRef.current === 'even_odd_tool' && configsRef.current.even_odd_tool.evenOddAutoScan
                        ? 'loading'
                        : 'idle'
                );
                setEvenOddAutomationPhase('INVALIDATED');
                return;
            }
            if (status === CONNECTION_STATUS.OPENED && evenOddDisconnectedRef.current) {
                evenOddDisconnectedRef.current = false;
                setEvenOddConnectionRevision(revision => revision + 1);
            }
        });
        return () => subscription.unsubscribe();
    }, []);

    useEffect(() => {
        let active = true;
        discoverDigitMarkets().then(markets => {
            if (active && markets.length) setDigitMarkets(markets);
        });
        return () => { active = false; };
    }, []);

    const matchesScannerEnabled = configs.matches_tool.matchesScannerEnabled;
    const matchesScannerMarketGroups = configs.matches_tool.matchesScannerMarketGroups;
    const matchesScannerMarkets = configs.matches_tool.matchesScannerMarkets;

    useEffect(() => {
        matchesScannerCleanupRef.current();
        matchesScannerCleanupRef.current = () => {};
        matchesScannerDataRef.current = {};
        setMatchesScannerResults([]);

        if (contractType !== 'matches_tool') {
            matchesScannerSelectedSymbolRef.current = null;
            setMatchesScannerSelection(null);
            setMatchesScannerStatus('idle');
            return;
        }

        if (!matchesScannerEnabled || !api_base?.api) {
            matchesScannerSelectedSymbolRef.current = null;
            setMatchesScannerSelection(null);
            setMatchesScannerStatus('idle');
            return;
        }

        let active = true;
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const states: MatchesScannerMarketState[] = [];
        const statesBySymbol = new Map<string, MatchesScannerMarketState>();
        const resultMap = new Map<string, MatchesScannerResult>();
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        const requiredSampleSize = Math.max(1, Math.round(tickCount));
        matchesScannerTickAtBySymbolRef.current = {};
        setMatchesScannerStatus('loading');

        const publish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                setMatchesScannerResults(sortMatchesScannerResults(Array.from(resultMap.values())));
                const selectedSymbol = matchesScannerSelectedSymbolRef.current;
                const selectedData = selectedSymbol ? matchesScannerDataRef.current[selectedSymbol] : null;
                if (selectedData) {
                    setMatchesScannerSelection(previous => previous?.symbol === selectedData.symbol
                        && previous.snapshot.revision === selectedData.snapshot.revision
                        ? previous
                        : selectedData);
                }
            }, 150);
        };

        const updateResult = (state: MatchesScannerMarketState) => {
            const snapshot = createMatchesDistributionFromCounts(
                state.counts,
                state.digits.length,
                state.revision,
                Date.now(),
            );
            const selection: MatchesScannerSelection = {
                symbol: state.symbol,
                snapshot,
                lastDigit: state.digits[state.digits.length - 1] ?? null,
                recentDigits: state.digits.slice(-10),
            };
            matchesScannerDataRef.current[state.symbol] = selection;
            if (matchesScannerSelectedSymbolRef.current === state.symbol) {
                setMatchesScannerSelection(selection);
            }
            const result = buildMatchesScannerResult(
                state.symbol,
                state.displayName,
                snapshot,
                configsRef.current.matches_tool.matchesScannerRankA,
                configsRef.current.matches_tool.matchesScannerRankB,
                configsRef.current.matches_tool.matchesScannerTolerance,
                requiredSampleSize,
                configsRef.current.matches_tool.matchesScannerMinimumTolerance,
            );
            if (result) resultMap.set(state.symbol, result);
            else resultMap.delete(state.symbol);
            publish();
        };

        const appendDigit = (state: MatchesScannerMarketState, digit: number) => {
            state.digits.push(digit);
            state.counts[digit] += 1;
            if (state.digits.length > requiredSampleSize) {
                const removed = state.digits.shift();
                if (removed !== undefined) state.counts[removed] = Math.max(0, state.counts[removed] - 1);
            }
            state.revision += 1;
            updateResult(state);
            if (
                matchesScannerSelectedSymbolRef.current === state.symbol
                && runningLoopRef.current.matches_tool
                && !matchesSequencePlanRef.current
                && !purchaseInFlightRef.current.matches_tool
                && !sessionsRef.current.matches_tool.isWaitingForSettlement
            ) {
                scheduleTrade('matches_tool', runGenerationRef.current.matches_tool, 0);
            }
        };

        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const eligibleMarkets = filterMatchesScannerMarkets(digitMarkets, market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol) || market;
            return isMatchesScannerMarketEnabled(metadata, matchesScannerMarketGroups, matchesScannerMarkets);
        });
        const eligibleSymbols = new Set(eligibleMarkets.map(market => market.symbol));
        if (
            matchesScannerSelectedSymbolRef.current
            && !eligibleSymbols.has(matchesScannerSelectedSymbolRef.current)
        ) {
            matchesScannerSelectedSymbolRef.current = null;
            setMatchesScannerSelection(null);
        }

        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!active || !api_base?.api) return;
            matchesScannerTickAtBySymbolRef.current[market.symbol] = Date.now();
            try {
                const history: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredSampleSize,
                    adjust_start_time: 1,
                });
                if (!active || history?.error) return;
                const rawPrecision = history?.pip_size
                    ?? history?.history?.pip_size
                    ?? (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                const decimalPlaces = Number.isInteger(parsedPrecision) && parsedPrecision >= 0 ? parsedPrecision : 2;
                const prices: Array<number | string> = (history?.history?.prices || []).slice(-requiredSampleSize);
                const digits = prices
                    .map(quote => extractRawDigit(quote, decimalPlaces))
                    .filter((digit): digit is number => digit !== null);
                const counts = new Array(10).fill(0) as number[];
                digits.forEach(digit => { counts[digit] += 1; });
                const times: number[] = (history?.history?.times || []).map((epoch: unknown) => Number(epoch));
                const latestEpoch = times[times.length - 1];
                const state: MatchesScannerMarketState = {
                    symbol: market.symbol,
                    displayName: market.display_name,
                    digits,
                    counts,
                    decimalPlaces,
                    revision: 1,
                    lastTickEpoch: Number.isFinite(latestEpoch) ? latestEpoch : null,
                    subscriptionId: null,
                };
                states.push(state);
                statesBySymbol.set(state.symbol, state);
                matchesScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                updateResult(state);

                const subscription: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscription?.subscription?.id || null;
                if (!active || subscription?.error) {
                    if (subscriptionId) void api_base.api.send({ forget: subscriptionId });
                    return;
                }
                state.subscriptionId = subscriptionId;

                const acceptTick = (tick: any) => {
                    if (!active || tick?.quote === undefined) return;
                    const epoch = Number(tick.epoch);
                    const digit = extractRawDigit(tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    matchesScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                    appendDigit(state, digit);
                };
                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscription);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    acceptTick(initialTick.tick);
                }
            } catch {
                // One unavailable market must not interrupt the other scanner workers.
            }
        };

        const start = async () => {
            messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                if (!active || data?.msg_type !== 'tick') return;
                const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
                if (typeof symbol !== 'string') return;
                const state = statesBySymbol.get(symbol);
                if (!state) return;
                const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                if (!liveTick) return;
                if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                const digit = extractRawDigit(liveTick.tick.quote, state.decimalPlaces);
                if (digit === null) return;
                const epoch = Number(liveTick.tick.epoch);
                if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                matchesScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                appendDigit(state, digit);
            }) || null;
            const concurrency = 4;
            for (let index = 0; index < eligibleMarkets.length && active; index += concurrency) {
                await Promise.all(eligibleMarkets.slice(index, index + concurrency).map(subscribeMarket));
            }
            if (active) setMatchesScannerStatus('scanning');
        };

        const cleanup = () => {
            if (!active) return;
            active = false;
            if (publishTimer) clearTimeout(publishTimer);
            publishTimer = null;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            states.forEach(state => {
                if (state.subscriptionId && api_base?.api) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: state.subscriptionId })).catch(() => undefined);
                    } catch {
                        /* best effort */
                    }
                }
                state.subscriptionId = null;
                state.digits.length = 0;
            });
            states.length = 0;
            statesBySymbol.clear();
            resultMap.clear();
            matchesScannerTickAtBySymbolRef.current = {};
            matchesScannerDataRef.current = {};
            matchesScannerRecalculateRef.current = () => {};
        };

        matchesScannerCleanupRef.current = cleanup;
        matchesScannerRecalculateRef.current = () => states.forEach(updateResult);
        void start();
        return cleanup;
    }, [
        contractType,
        digitMarkets,
        matchesScannerEnabled,
        matchesScannerConnectionRevision,
        matchesScannerMarketGroups,
        matchesScannerMarkets,
        scheduleTrade,
        tickCount,
    ]);

    useEffect(() => {
        matchesScannerRecalculateRef.current();
    }, [
        configs.matches_tool.matchesScannerRankA,
        configs.matches_tool.matchesScannerRankB,
        configs.matches_tool.matchesScannerMinimumTolerance,
        configs.matches_tool.matchesScannerTolerance,
    ]);

    // ── Differs Tool scanner — surgical sibling of the Matches Tool scanner.
    //   Lifecycle is identical (history fetch + tick subscribe + debounced
    //   publish + cleanup on unmount/contractType switch/scan disable). The
    //   only differences are:
    //     - result type is `DiffersScannerResult` (qualified + 4 ranks +
    //       3 gaps + unique least digit + tie flag)
    //     - recalculation triggers on `differsMaximumGap` change, not on
    //       matches rankA/rankB/tolerance change
    //     - on each live tick, updates the per-market previous-tick digit
    //       used by the Differs Rank1→Rank2 entry trigger
    //   Reuses `MatchesScannerMarketState` / `MatchesScannerSelection` /
    //   `readFreshMatchesLiveTick` / `isMatchesScannerMarketEnabled` /
    //   `filterMatchesScannerMarkets` / `getMatchesScannerMarketGroup` /
    //   `createMatchesDistributionFromCounts` — these are pure data helpers
    //   with no Matches-specific coupling.
    const differsScannerEnabled = configs.differs_tool.differsScannerEnabled;
    const differsScannerMarketGroups = configs.differs_tool.differsScannerMarketGroups;
    const differsScannerMarkets = configs.differs_tool.differsScannerMarkets;

    useEffect(() => {
        differsScannerCleanupRef.current();
        differsScannerCleanupRef.current = () => {};
        differsScannerDataRef.current = {};
        setDiffersScannerResults([]);
        differsPreviousTickDigitRef.current = null;

        if (contractType !== 'differs_tool') {
            differsScannerSelectedSymbolRef.current = null;
            setDiffersScannerSelection(null);
            setDiffersScannerStatus('idle');
            return;
        }

        if (!differsScannerEnabled || !api_base?.api) {
            differsScannerSelectedSymbolRef.current = null;
            setDiffersScannerSelection(null);
            setDiffersScannerStatus('idle');
            return;
        }

        let active = true;
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const states: MatchesScannerMarketState[] = [];
        const statesBySymbol = new Map<string, MatchesScannerMarketState>();
        // Per-market previous-tick digit, used by the Differs Rank1→Rank2
        // entry trigger. Maintained inside the effect so it stays in sync
        // with the scanner's own tick stream (independent of the live
        // chart's stream that fireTrade reads via `digitsRef`).
        const previousDigitBySymbol = new Map<string, number | null>();
        const resultMap = new Map<string, DiffersScannerResult>();
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        const requiredSampleSize = Math.max(1, Math.round(tickCount));
        differsScannerTickAtBySymbolRef.current = {};
        setDiffersScannerStatus('loading');

        const publish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                setDiffersScannerResults(sortDiffersScannerResults(Array.from(resultMap.values())));
                const selectedSymbol = differsScannerSelectedSymbolRef.current;
                const selectedData = selectedSymbol ? differsScannerDataRef.current[selectedSymbol] : null;
                if (selectedData) {
                    setDiffersScannerSelection(previous => previous?.symbol === selectedData.symbol
                        && previous.snapshot.revision === selectedData.snapshot.revision
                        ? previous
                        : selectedData);
                }
            }, 150);
        };

        const updateResult = (state: MatchesScannerMarketState) => {
            const snapshot = createMatchesDistributionFromCounts(
                state.counts,
                state.digits.length,
                state.revision,
                Date.now(),
            );
            const selection: MatchesScannerSelection = {
                symbol: state.symbol,
                snapshot,
                lastDigit: state.digits[state.digits.length - 1] ?? null,
                recentDigits: state.digits.slice(-10),
            };
            differsScannerDataRef.current[state.symbol] = selection;
            if (differsScannerSelectedSymbolRef.current === state.symbol) {
                setDiffersScannerSelection(selection);
            }
            const result = buildDiffersScannerResult(
                state.symbol,
                state.displayName,
                snapshot,
                configsRef.current.differs_tool.differsMaximumGap,
                requiredSampleSize,
            );
            if (result) resultMap.set(state.symbol, result);
            else resultMap.delete(state.symbol);
            publish();
        };

        const appendDigit = (state: MatchesScannerMarketState, digit: number) => {
            state.digits.push(digit);
            state.counts[digit] += 1;
            if (state.digits.length > requiredSampleSize) {
                const removed = state.digits.shift();
                if (removed !== undefined) state.counts[removed] = Math.max(0, state.counts[removed] - 1);
            }
            state.revision += 1;
            updateResult(state);
            // LIVE DRIFT UNARMING: if this tick just caused the currently
            // armed market to drift outside the configured gap tolerance,
            // unarm it IMMEDIATELY — on this same tick, before any trade
            // can be scheduled. This enforces the invariant:
            //   armedMarket === null OR armedMarket is currently qualified.
            // The check uses the JUST-COMPUTED result from updateResult
            // (which calls buildDiffersScannerResult with the current
            // live snapshot and the current configured tolerance), so it
            // is authoritative — not stale, not debounced.
            if (differsScannerSelectedSymbolRef.current === state.symbol) {
                // Only disarm on drift in the PRE-EXECUTION phase — before
                // any trade has been placed. Once the first trade fires,
                // differsSequencePlanRef is set (continuous mode) or a
                // purchase is in flight / settlement pending (conditions
                // mode). In that state the execution lock owns the market
                // and the drift check must NOT fire (Phase 12: DO NOT
                // interrupt active execution).
                //
                // Previously this checked !runningLoopRef.current.differs_tool
                // but that is set to true by startTrading BEFORE the first
                // trade fires — so the drift check was always skipped during
                // the arming phase, and armed markets stayed armed after
                // drifting. The fix uses the actual "has a trade been
                // placed" signals instead.
                const executionStarted = differsSequencePlanRef.current !== null
                    || purchaseInFlightRef.current.differs_tool
                    || sessionsRef.current.differs_tool.isWaitingForSettlement;
                if (!executionStarted) {
                    const justBuilt = resultMap.get(state.symbol);
                    const stillQualified = justBuilt
                        ? (justBuilt.qualified && !justBuilt.leastIsTied && justBuilt.leastDigit !== null)
                        : false;
                    if (!stillQualified) {
                        // Unarm the drifted market immediately. Clear all
                        // armed/trigger state so no stale callback can fire
                        // the initial entry. The auto-execute effect will
                        // re-evaluate on the next debounced publish and arm
                        // the current top-qualified candidate.
                        differsScannerSelectedSymbolRef.current = null;
                        setDiffersScannerSelection(null);
                        differsSequencePlanRef.current = null;
                        differsPreviousTickDigitRef.current = null;
                        differsLastTriggerRevisionRef.current = -1;
                        return;
                    }
                }
            }
            // Phase 5 (Stale Callback Protection): only the currently armed
            // candidate can schedule a Differs trade. Ticks from any other
            // market (e.g. a previously armed market that has just been
            // replaced by a new top-qualified candidate) update that
            // market's scanner state for ranking purposes but CANNOT
            // trigger a purchase, CANNOT update the active trigger state,
            // and CANNOT alter the active execution market.
            if (
                differsScannerSelectedSymbolRef.current === state.symbol
                && runningLoopRef.current.differs_tool
                && !differsSequencePlanRef.current
                && !purchaseInFlightRef.current.differs_tool
                && !sessionsRef.current.differs_tool.isWaitingForSettlement
            ) {
                scheduleTrade('differs_tool', runGenerationRef.current.differs_tool, 0);
            }
        };

        const acceptTick = (state: MatchesScannerMarketState, tick: any) => {
            if (!active || tick?.quote === undefined) return;
            const epoch = Number(tick.epoch);
            const digit = extractRawDigit(tick.quote, state.decimalPlaces);
            if (digit === null) return;
            if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
            differsScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
            // Phase 5 (Stale Callback Protection): only the currently armed
            // candidate can update the Differs entry-trigger state. Ticks
            // from any other market (e.g. a previously armed market that
            // has just been replaced by a new top-qualified candidate)
            // still update that market's scanner state for ranking
            // purposes, but CANNOT update `differsPreviousTickDigitRef`
            // (which fireTrade reads to detect Rank1 → next-tick Rank2).
            // This guard is what makes the atomic handoff safe — once
            // `selectDiffersScannerMarket` flips
            // `differsScannerSelectedSymbolRef.current` to the new market,
            // any in-flight tick from the old market is silently ignored
            // for trigger purposes.
            const isArmed = differsScannerSelectedSymbolRef.current === state.symbol;
            if (isArmed) {
                differsPreviousTickDigitRef.current =
                    previousDigitBySymbol.has(state.symbol)
                        ? previousDigitBySymbol.get(state.symbol) ?? null
                        : null;
                previousDigitBySymbol.set(state.symbol, digit);
            }
            appendDigit(state, digit);
        };

        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const eligibleMarkets = filterMatchesScannerMarkets(digitMarkets, market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol) || market;
            // Exclude markets whose group is not in the 4 allowed groups
            // shown in the Differs Tool's "Markets to Monitor" UI. This
            // prevents crash_boom, step_indices, range_break_indices,
            // forex_basket, and commodity_basket markets from entering
            // the Differs scanner pipeline even though
            // normalizeAutoMarketGroups() defaults them to true.
            const group = getMatchesScannerMarketGroup(metadata);
            if (!DIFFERS_ALLOWED_MARKET_GROUPS.has(group)) return false;
            return isMatchesScannerMarketEnabled(metadata, differsScannerMarketGroups, differsScannerMarkets);
        });
        const eligibleSymbols = new Set(eligibleMarkets.map(market => market.symbol));
        if (
            differsScannerSelectedSymbolRef.current
            && !eligibleSymbols.has(differsScannerSelectedSymbolRef.current)
        ) {
            differsScannerSelectedSymbolRef.current = null;
            setDiffersScannerSelection(null);
            differsPreviousTickDigitRef.current = null;
        }

        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!active || !api_base?.api) return;
            differsScannerTickAtBySymbolRef.current[market.symbol] = Date.now();
            try {
                const history: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredSampleSize,
                    adjust_start_time: 1,
                });
                if (!active || history?.error) return;
                const rawPrecision = history?.pip_size
                    ?? history?.history?.pip_size
                    ?? (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                const decimalPlaces = Number.isInteger(parsedPrecision) && parsedPrecision >= 0 ? parsedPrecision : 2;
                const prices: Array<number | string> = (history?.history?.prices || []).slice(-requiredSampleSize);
                const digits = prices
                    .map(quote => extractRawDigit(quote, decimalPlaces))
                    .filter((digit): digit is number => digit !== null);
                const counts = new Array(10).fill(0) as number[];
                digits.forEach(digit => { counts[digit] += 1; });
                const times: number[] = (history?.history?.times || []).map((epoch: unknown) => Number(epoch));
                const latestEpoch = times[times.length - 1];
                const state: MatchesScannerMarketState = {
                    symbol: market.symbol,
                    displayName: market.display_name,
                    digits,
                    counts,
                    decimalPlaces,
                    revision: 1,
                    lastTickEpoch: Number.isFinite(latestEpoch) ? latestEpoch : null,
                    subscriptionId: null,
                };
                states.push(state);
                statesBySymbol.set(state.symbol, state);
                differsScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                updateResult(state);

                const subscription: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscription?.subscription?.id || null;
                if (!active || subscription?.error) {
                    if (subscriptionId) void api_base.api.send({ forget: subscriptionId });
                    return;
                }
                state.subscriptionId = subscriptionId;

                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscription);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    acceptTick(state, initialTick.tick);
                }
            } catch {
                // One unavailable market must not interrupt the other scanner workers.
            }
        };

        const start = async () => {
            messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                if (!active || data?.msg_type !== 'tick') return;
                const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
                if (typeof symbol !== 'string') return;
                const state = statesBySymbol.get(symbol);
                if (!state) return;
                const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                if (!liveTick) return;
                if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                acceptTick(state, liveTick.tick);
            }) || null;
            const concurrency = 4;
            for (let index = 0; index < eligibleMarkets.length && active; index += concurrency) {
                await Promise.all(eligibleMarkets.slice(index, index + concurrency).map(subscribeMarket));
            }
            if (active) setDiffersScannerStatus('scanning');
        };

        const cleanup = () => {
            if (!active) return;
            active = false;
            if (publishTimer) clearTimeout(publishTimer);
            publishTimer = null;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            states.forEach(state => {
                if (state.subscriptionId && api_base?.api) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: state.subscriptionId })).catch(() => undefined);
                    } catch {
                        /* best effort */
                    }
                }
                state.subscriptionId = null;
                state.digits.length = 0;
            });
            states.length = 0;
            statesBySymbol.clear();
            previousDigitBySymbol.clear();
            resultMap.clear();
            differsScannerTickAtBySymbolRef.current = {};
            differsScannerDataRef.current = {};
            differsPreviousTickDigitRef.current = null;
            differsScannerRecalculateRef.current = () => {};
        };

        differsScannerCleanupRef.current = cleanup;
        differsScannerRecalculateRef.current = () => states.forEach(updateResult);
        void start();
        return cleanup;
    }, [
        contractType,
        digitMarkets,
        differsScannerEnabled,
        differsScannerConnectionRevision,
        differsScannerMarketGroups,
        differsScannerMarkets,
        scheduleTrade,
        tickCount,
    ]);

    useEffect(() => {
        differsScannerRecalculateRef.current();
    }, [
        configs.differs_tool.differsMaximumGap,
    ]);

    // ── Advanced Over & Under Pro Tool scanner — surgical sibling of the
    //   Differs Tool scanner. Lifecycle is identical (history fetch + tick
    //   subscribe + debounced publish + cleanup on unmount/contractType
    //   switch/scan disable). The only differences are:
    //     - result type is `OupScannerResult` (qualified + side + 4 ranks +
    //       3 gaps)
    //     - recalculation triggers on `oupMaximumGap` change
    //     - on each live tick, updates the per-market previous-tick digit
    //       used by the OUP directional reappearance entry trigger
    //   Reuses `MatchesScannerMarketState` / `MatchesScannerSelection` /
    //   `readFreshMatchesLiveTick` / `isMatchesScannerMarketEnabled` /
    //   `filterMatchesScannerMarkets` / `getMatchesScannerMarketGroup` /
    //   `createMatchesDistributionFromCounts` — these are pure data helpers
    //   with no Matches-specific coupling.
    const oupScannerEnabled = configs.advanced_over_under_pro.oupScannerEnabled;
    const oupScannerMarketGroups = configs.advanced_over_under_pro.oupScannerMarketGroups;
    const oupScannerMarkets = configs.advanced_over_under_pro.oupScannerMarkets;

    useEffect(() => {
        oupScannerCleanupRef.current();
        oupScannerCleanupRef.current = () => {};
        oupScannerDataRef.current = {};
        setOupScannerResults([]);
        oupPreviousTickDigitRef.current = null;

        if (contractType !== 'advanced_over_under_pro') {
            oupScannerSelectedSymbolRef.current = null;
            setOupScannerSelection(null);
            setOupScannerStatus('idle');
            return;
        }

        if (!oupScannerEnabled || !api_base?.api) {
            oupScannerSelectedSymbolRef.current = null;
            setOupScannerSelection(null);
            setOupScannerStatus('idle');
            return;
        }

        let active = true;
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const states: MatchesScannerMarketState[] = [];
        const statesBySymbol = new Map<string, MatchesScannerMarketState>();
        // Per-market previous-tick digit, used by the OUP directional
        // reappearance entry trigger. Maintained inside the effect so it
        // stays in sync with the scanner's own tick stream (independent
        // of the live chart's stream that fireTrade reads via `digitsRef`).
        const previousDigitBySymbol = new Map<string, number | null>();
        const resultMap = new Map<string, OupScannerResult>();
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        const requiredSampleSize = Math.max(1, Math.round(tickCount));
        oupScannerTickAtBySymbolRef.current = {};
        setOupScannerStatus('loading');

        const publish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                setOupScannerResults(sortOupScannerResults(Array.from(resultMap.values())));
                const selectedSymbol = oupScannerSelectedSymbolRef.current;
                const selectedData = selectedSymbol ? oupScannerDataRef.current[selectedSymbol] : null;
                if (selectedData) {
                    setOupScannerSelection(previous => previous?.symbol === selectedData.symbol
                        && previous.snapshot.revision === selectedData.snapshot.revision
                        ? previous
                        : selectedData);
                }
            }, 150);
        };

        const updateResult = (state: MatchesScannerMarketState) => {
            const snapshot = createMatchesDistributionFromCounts(
                state.counts,
                state.digits.length,
                state.revision,
                Date.now(),
            );
            const selection: MatchesScannerSelection = {
                symbol: state.symbol,
                snapshot,
                lastDigit: state.digits[state.digits.length - 1] ?? null,
                recentDigits: state.digits.slice(-10),
            };
            oupScannerDataRef.current[state.symbol] = selection;
            if (oupScannerSelectedSymbolRef.current === state.symbol) {
                setOupScannerSelection(selection);
            }
            const oupConfig = configsRef.current.advanced_over_under_pro;
            const result = oupConfig.oupGapMode === 'advanced'
                ? buildOupScannerResultAdvanced(
                    state.symbol,
                    state.displayName,
                    snapshot,
                    oupConfig.oupAdvancedGaps,
                    oupConfig.oupMaximumGap,
                    requiredSampleSize,
                )
                : buildOupScannerResult(
                    state.symbol,
                    state.displayName,
                    snapshot,
                    oupConfig.oupMaximumGap,
                    requiredSampleSize,
                );
            if (result) resultMap.set(state.symbol, result);
            else resultMap.delete(state.symbol);
            publish();
        };

        const appendDigit = (state: MatchesScannerMarketState, digit: number) => {
            state.digits.push(digit);
            state.counts[digit] += 1;
            if (state.digits.length > requiredSampleSize) {
                const removed = state.digits.shift();
                if (removed !== undefined) state.counts[removed] = Math.max(0, state.counts[removed] - 1);
            }
            state.revision += 1;
            updateResult(state);
            // LIVE DRIFT UNARMING: if this tick just caused the currently
            // armed market to drift outside the configured gap tolerance
            // OR lost its directional side, unarm it IMMEDIATELY — on
            // this same tick, before any trade can be scheduled. This
            // enforces the invariant:
            //   armedMarket === null OR armedMarket is currently qualified.
            // The check uses the JUST-COMPUTED result from updateResult
            // (which calls buildOupScannerResult with the current live
            // snapshot and the current configured tolerance), so it is
            // authoritative — not stale, not debounced.
            if (oupScannerSelectedSymbolRef.current === state.symbol) {
                // Only disarm on drift in the PRE-EXECUTION phase — before
                // any trade has been placed. Once the first trade fires,
                // oupSequencePlanRef is set (continuous mode) or a
                // purchase is in flight / settlement pending (conditions
                // mode). In that state the execution lock owns the market
                // and the drift check must NOT fire.
                const executionStarted = oupSequencePlanRef.current !== null
                    || purchaseInFlightRef.current.advanced_over_under_pro
                    || sessionsRef.current.advanced_over_under_pro.isWaitingForSettlement;
                if (!executionStarted) {
                    const justBuilt = resultMap.get(state.symbol);
                    // CONSISTENCY FIX: the live-drift block's "still
                    // qualified" check MUST match the auto-execute
                    // effect's `armedStillQualified` check exactly.
                    // Previously this only checked `justBuilt.qualified`,
                    // but the auto-execute effect also checks
                    // `directionAllows(side)` (the user's `oupDirection`
                    // preference) and `!oupIgnoredMarketsRef.has(symbol)`
                    // (Ignore Losing Market). Without these, a market
                    // qualified as Strong Over but the user configured
                    // `oupDirection='under'` would NOT be disarmed by the
                    // live-drift block (stillQualified=true) but WOULD be
                    // disarmed by the auto-execute effect
                    // (armedStillQualified=false) — an inconsistency that
                    // could leave the scanner stuck on a market that
                    // should have been disarmed. Now both paths use the
                    // same logic, so the scanner is always consistent.
                    const driftCfg = configsRef.current.advanced_over_under_pro;
                    const driftDirectionAllows = (side: 'over' | 'under' | null) => {
                        if (!side) return false;
                        if (driftCfg.oupDirection === 'both') return true;
                        return side === driftCfg.oupDirection;
                    };
                    const stillQualified = justBuilt
                        ? (justBuilt.qualified
                            && driftDirectionAllows(justBuilt.side)
                            && !oupIgnoredMarketsRef.current.has(state.symbol))
                        : false;
                    if (!stillQualified) {
                        // OUP SCANNER — DRIFT HANDOFF RULE.
                        // The armed market just drifted outside the
                        // configured qualification. Two cases:
                        //
                        //   (A) A DIFFERENT qualified market exists in
                        //       the current resultMap (matching the
                        //       user's `oupDirection` preference and
                        //       not blocked by Ignore Losing Market).
                        //       → Find the TOP-QUALIFIED replacement
                        //         (sorted by the scanner's sort order),
                        //         clear the trigger refs, and DIRECTLY
                        //         arm the replacement on this same tick
                        //         via selectOupScannerMarketRef. This
                        //         eliminates the 150ms debounce latency
                        //         and ensures the scanner is ALWAYS
                        //         fresh — the user sees the qualified
                        //         market armed the instant it qualifies,
                        //         not 150ms+ later.
                        //
                        //   (B) No qualified replacement exists.
                        //       → Keep the UI SELECTION (the user
                        //         continues to see this market's data),
                        //         but clear the execution-trigger refs
                        //         so NO purchase can fire on the
                        //         unqualified market. Only a qualified
                        //         market may be ARMED for execution. The
                        //         market will be re-armed automatically
                        //         when it re-qualifies OR when a new
                        //         qualified market appears in the top
                        //         list (handled by the auto-execute
                        //         effect AND by the safety-net arming
                        //         check below in this same function).
                        //
                        // This preserves the stability rule (no rapid
                        // shifting between qualified markets) and the
                        // live drift unarming (no execution on a drifted
                        // market) without downgrading any existing
                        // feature.
                        const oupCfg = configsRef.current.advanced_over_under_pro;
                        const replacementAllows = (side: 'over' | 'under' | null) => {
                            if (!side) return false;
                            if (oupCfg.oupDirection === 'both') return true;
                            return side === oupCfg.oupDirection;
                        };
                        // Find the TOP-QUALIFIED replacement using the
                        // scanner's sort order (qualified first, then
                        // smaller totalGap, then symbol alpha). This
                        // matches what the auto-execute effect would
                        // pick, so the direct arming is consistent with
                        // the debounced arming.
                        const sortedCandidates = sortOupScannerResults(Array.from(resultMap.values()));
                        const replacement = sortedCandidates.find(
                            other => other.symbol !== state.symbol
                                && other.qualified
                                && replacementAllows(other.side)
                                && !oupIgnoredMarketsRef.current.has(other.symbol),
                        );
                        // Clear trigger refs before arming (or keeping
                        // the selection). These must be cleared
                        // regardless of whether a replacement exists —
                        // no stale trigger can fire on the drifted
                        // market.
                        oupSequencePlanRef.current = null;
                        oupPreviousTickDigitRef.current = null;
                        oupLastTriggerRevisionRef.current = -1;
                        if (replacement) {
                            // Directly arm the replacement on this same
                            // tick. selectOupScannerMarketRef.current
                            // handles: setting the selected symbol ref,
                            // updating UI state, switching the chart
                            // subscription (unsubscribe from drifted
                            // market, subscribe to replacement), and
                            // starting trading if auto-execute is on.
                            // This is the "unsubscribe from the current
                            // one" the user requested.
                            selectOupScannerMarketRef.current(replacement);
                        } else {
                            // No replacement: keep the UI selection so
                            // the user continues to see the drifted
                            // market's data. The auto-execute effect
                            // and the safety-net arming check below
                            // will arm a qualified market as soon as
                            // one appears.
                        }
                        return;
                    }
                }
            }
            // Stale Callback Protection: only the currently armed
            // candidate can schedule an OUP trade. Ticks from any other
            // market update that market's scanner state for ranking
            // purposes but CANNOT trigger a purchase, CANNOT update
            // the active trigger state, and CANNOT alter the active
            // execution market.
            if (
                oupScannerSelectedSymbolRef.current === state.symbol
                && runningLoopRef.current.advanced_over_under_pro
                && !oupSequencePlanRef.current
                && !purchaseInFlightRef.current.advanced_over_under_pro
                && !sessionsRef.current.advanced_over_under_pro.isWaitingForSettlement
            ) {
                scheduleTrade('advanced_over_under_pro', runGenerationRef.current.advanced_over_under_pro, 0);
            }
            // ── SAFETY-NET ARMING: always-fresh scanner guarantee.
            // This block runs on EVERY tick (for every market) and is the
            // authoritative "always-fresh" guarantee. Two cases:
            //
            //   (1) NO market is currently armed (oupScannerSelectedSymbolRef
            //       is null) AND auto-execute is on AND no execution is in
            //       flight → find the top-qualified market in the live
            //       resultMap and arm it DIRECTLY on this tick. Catches:
            //         - armed market was cleared (by drift-unarming above,
            //           by stopTrading, or by the auto-execute effect) but
            //           the debounced auto-execute effect hasn't re-armed
            //           yet.
            //         - bot running for hours/days with a stale closure or
            //           missed re-render leaving the scanner unarmed.
            //
            //   (2) A market IS currently selected BUT it is NO LONGER
            //       qualified (drifted outside the gap tolerance, lost
            //       its directional side, blocked by Ignore Losing Market,
            //       OR no longer matches the user's oupDirection) AND a
            //       DIFFERENT qualified market exists in the live
            //       resultMap → UNSUBSCRIBE from the drifted market and
            //       DIRECTLY arm the top-qualified replacement on this
            //       same tick. This is the "unsubscribe from the current
            //       selected market to the top list of qualified strong
            //       opportunities" the user requested. Without this, the
            //       scanner would stay on the drifted market (keeping
            //       the UI selection) even when a qualified market is
            //       visible in the top list — because the live-drift
            //       block above only runs on the ARMED market's own
            //       tick, and if the armed market's tick stream is slow
            //       or the armed market was disarmed by a path that
            //       kept the UI selection (e.g., the auto-execute
            //       effect's drift branch B), the replacement would
            //       never get armed until the next debounced publish.
            //
            // Both cases respect all existing guards:
            //   - Only arms qualified markets matching oupDirection.
            //   - Skips blocked markets (Ignore Losing Market).
            //   - Skips when execution is in flight (purchaseInFlight or
            //     isWaitingForSettlement) — the locked execution market
            //     is never interrupted.
            //   - selectOupScannerMarketRef.current itself has the
            //     executionStarted guard, so even if this check races
            //     with a settlement, the guard prevents double-arming.
            //   - The stability rule is preserved: case (2) only fires
            //     when the selected market is NOT qualified, so a
            //     qualified armed market is never replaced just because
            //     another market has a smaller totalGap.
            if (
                configsRef.current.advanced_over_under_pro.oupScannerAutoExecute
                && !purchaseInFlightRef.current.advanced_over_under_pro
                && !sessionsRef.current.advanced_over_under_pro.isWaitingForSettlement
                && !oupSequencePlanRef.current
            ) {
                const safetyCfg = configsRef.current.advanced_over_under_pro;
                const safetyAllows = (side: 'over' | 'under' | null) => {
                    if (!side) return false;
                    if (safetyCfg.oupDirection === 'both') return true;
                    return side === safetyCfg.oupDirection;
                };
                // Check the currently selected market's qualification
                // state using the SAME logic as the auto-execute effect's
                // `armedStillQualified` check (qualified + direction +
                // not blocked) so the safety-net is always consistent
                // with the rest of the scanner.
                const currentSelectedSymbol = oupScannerSelectedSymbolRef.current;
                const currentResult = currentSelectedSymbol
                    ? resultMap.get(currentSelectedSymbol)
                    : null;
                const currentStillQualified = currentResult
                    ? (currentResult.qualified
                        && safetyAllows(currentResult.side)
                        && !oupIgnoredMarketsRef.current.has(currentSelectedSymbol))
                    : false;
                // Case (1): nothing selected → arm the top-qualified.
                // Case (2): selected market drifted → arm the
                // top-qualified replacement (must be a DIFFERENT symbol
                // so we don't re-arm the same drifted market).
                if (!currentSelectedSymbol || !currentStillQualified) {
                    const safetySorted = sortOupScannerResults(Array.from(resultMap.values()));
                    const safetyPick = safetySorted.find(
                        other => other.qualified
                            && safetyAllows(other.side)
                            && !oupIgnoredMarketsRef.current.has(other.symbol)
                            && other.symbol !== currentSelectedSymbol,
                    );
                    if (safetyPick) {
                        selectOupScannerMarketRef.current(safetyPick);
                    }
                }
            }
        };

        const acceptTick = (state: MatchesScannerMarketState, tick: any) => {
            if (!active || tick?.quote === undefined) return;
            const epoch = Number(tick.epoch);
            const digit = extractRawDigit(tick.quote, state.decimalPlaces);
            if (digit === null) return;
            if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
            oupScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
            // Stale Callback Protection: only the currently armed
            // candidate can update the OUP entry-trigger state. Ticks
            // from any other market still update that market's scanner
            // state for ranking purposes, but CANNOT update
            // `oupPreviousTickDigitRef` (which fireTrade reads to detect
            // the directional reappearance). This guard is what makes
            // the atomic handoff safe — once `selectOupScannerMarket`
            // flips `oupScannerSelectedSymbolRef.current` to the new
            // market, any in-flight tick from the old market is
            // silently ignored for trigger purposes.
            const isArmed = oupScannerSelectedSymbolRef.current === state.symbol;
            if (isArmed) {
                oupPreviousTickDigitRef.current =
                    previousDigitBySymbol.has(state.symbol)
                        ? previousDigitBySymbol.get(state.symbol) ?? null
                        : null;
                previousDigitBySymbol.set(state.symbol, digit);
            }
            appendDigit(state, digit);
        };

        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const eligibleMarkets = filterMatchesScannerMarkets(digitMarkets, market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol) || market;
            // Exclude markets whose group is not in the 4 allowed groups
            // shown in the OUP Tool's "Markets to Monitor" UI.
            const group = getMatchesScannerMarketGroup(metadata);
            if (!ADVANCED_OVER_UNDER_PRO_ALLOWED_MARKET_GROUPS.has(group)) return false;
            return isMatchesScannerMarketEnabled(metadata, oupScannerMarketGroups, oupScannerMarkets);
        });
        const eligibleSymbols = new Set(eligibleMarkets.map(market => market.symbol));
        if (
            oupScannerSelectedSymbolRef.current
            && !eligibleSymbols.has(oupScannerSelectedSymbolRef.current)
        ) {
            oupScannerSelectedSymbolRef.current = null;
            setOupScannerSelection(null);
            oupPreviousTickDigitRef.current = null;
        }

        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!active || !api_base?.api) return;
            oupScannerTickAtBySymbolRef.current[market.symbol] = Date.now();
            try {
                const history: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredSampleSize,
                    adjust_start_time: 1,
                });
                if (!active || history?.error) return;
                const rawPrecision = history?.pip_size
                    ?? history?.history?.pip_size
                    ?? (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                const decimalPlaces = Number.isInteger(parsedPrecision) && parsedPrecision >= 0 ? parsedPrecision : 2;
                const prices: Array<number | string> = (history?.history?.prices || []).slice(-requiredSampleSize);
                const digits = prices
                    .map(quote => extractRawDigit(quote, decimalPlaces))
                    .filter((digit): digit is number => digit !== null);
                const counts = new Array(10).fill(0) as number[];
                digits.forEach(digit => { counts[digit] += 1; });
                const times: number[] = (history?.history?.times || []).map((epoch: unknown) => Number(epoch));
                const latestEpoch = times[times.length - 1];
                const state: MatchesScannerMarketState = {
                    symbol: market.symbol,
                    displayName: market.display_name,
                    digits,
                    counts,
                    decimalPlaces,
                    revision: 1,
                    lastTickEpoch: Number.isFinite(latestEpoch) ? latestEpoch : null,
                    subscriptionId: null,
                };
                states.push(state);
                statesBySymbol.set(state.symbol, state);
                oupScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                updateResult(state);

                const subscription: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscription?.subscription?.id || null;
                if (!active || subscription?.error) {
                    if (subscriptionId) void api_base.api.send({ forget: subscriptionId });
                    return;
                }
                state.subscriptionId = subscriptionId;

                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscription);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    acceptTick(state, initialTick.tick);
                }
            } catch {
                // One unavailable market must not interrupt the other scanner workers.
            }
        };

        const start = async () => {
            messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                if (!active || data?.msg_type !== 'tick') return;
                const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
                if (typeof symbol !== 'string') return;
                const state = statesBySymbol.get(symbol);
                if (!state) return;
                const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                if (!liveTick) return;
                if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                acceptTick(state, liveTick.tick);
            }) || null;
            const concurrency = 4;
            for (let index = 0; index < eligibleMarkets.length && active; index += concurrency) {
                await Promise.all(eligibleMarkets.slice(index, index + concurrency).map(subscribeMarket));
            }
            if (active) setOupScannerStatus('scanning');
        };

        const cleanup = () => {
            if (!active) return;
            active = false;
            if (publishTimer) clearTimeout(publishTimer);
            publishTimer = null;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            states.forEach(state => {
                if (state.subscriptionId && api_base?.api) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: state.subscriptionId })).catch(() => undefined);
                    } catch {
                        /* best effort */
                    }
                }
                state.subscriptionId = null;
                state.digits.length = 0;
            });
            states.length = 0;
            statesBySymbol.clear();
            previousDigitBySymbol.clear();
            resultMap.clear();
            oupScannerTickAtBySymbolRef.current = {};
            oupScannerDataRef.current = {};
            oupPreviousTickDigitRef.current = null;
            oupScannerRecalculateRef.current = () => {};
        };

        oupScannerCleanupRef.current = cleanup;
        oupScannerRecalculateRef.current = () => states.forEach(updateResult);
        void start();
        return cleanup;
    }, [
        contractType,
        digitMarkets,
        oupScannerEnabled,
        oupScannerConnectionRevision,
        oupScannerMarketGroups,
        oupScannerMarkets,
        scheduleTrade,
        tickCount,
    ]);

    useEffect(() => {
        oupScannerRecalculateRef.current();
    }, [
        configs.advanced_over_under_pro.oupMaximumGap,
        configs.advanced_over_under_pro.oupGapMode,
        // Deep compare advancedGaps via JSON stringify since it's an array
        // of objects — React won't detect mutations within the array.
        JSON.stringify(configs.advanced_over_under_pro.oupAdvancedGaps),
    ]);

    const overUnderAutoScan = configs.over_under_tool.overUnderAutoScan;
    const overUnderAutoPurchase = configs.over_under_tool.overUnderAutoPurchase;
    const overUnderMarketGroups = configs.over_under_tool.overUnderMarketGroups;
    const overUnderMarkets = configs.over_under_tool.overUnderMarkets;

    useEffect(() => {
        overUnderScannerCleanupRef.current();
        overUnderScannerCleanupRef.current = () => {};
        overUnderScannerDataRef.current = {};
        overUnderExecutionPlanRef.current = null;
        overUnderLockedResultRef.current = null;
        overUnderAutomationByMarketRef.current = {};
        overUnderAutomationRef.current = createOverUnderAutomationState(overUnderAutoScan ? 'SCANNING' : 'IDLE');
        setOverUnderLockedResult(null);
        setOverUnderScannerSelection(null);
        setOverUnderAutomationPhase(overUnderAutoScan ? 'SCANNING' : 'IDLE');
        setOverUnderScannerResults([]);

        if (!overUnderAutoScan || !api_base?.api || contractType !== 'over_under_tool') {
            overUnderOverrideKeyRef.current = null;
            overUnderLockedResultRef.current = null;
            overUnderExecutionPlanRef.current = null;
            overUnderAutomationByMarketRef.current = {};
            overUnderAutomationRef.current = createOverUnderAutomationState('IDLE');
            setOverUnderOverrideKey(null);
            setOverUnderLockedResult(null);
            setOverUnderScannerSelection(null);
            setOverUnderAutomationPhase('IDLE');
            setOverUnderScannerStatus('idle');
            return;
        }

        let active = true;
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const states: OverUnderScannerMarketState[] = [];
        const statesBySymbol = new Map<string, OverUnderScannerMarketState>();
        const resultMap = new Map<string, OverUnderScannerResult>();
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        const requiredSampleSize = Math.max(1, Math.round(tickCount));
        overUnderScannerTickAtBySymbolRef.current = {};
        setOverUnderScannerStatus('loading');
        const publish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                const ranked = sortOverUnderScannerResults(Array.from(resultMap.values()));
                setOverUnderScannerResults(ranked);

                const currentOverrideKey = overUnderOverrideKeyRef.current;
                const validOverrideKey = clearInvalidOverUnderOverride(ranked, currentOverrideKey);
                if (validOverrideKey !== currentOverrideKey) {
                    overUnderOverrideKeyRef.current = validOverrideKey;
                    setOverUnderOverrideKey(null);
                }

                const locked = overUnderLockedResultRef.current;
                if (locked) {
                    const current = ranked.find(
                        result => getOverUnderResultKey(result) === getOverUnderResultKey(locked)
                    );
                    if (current) {
                        overUnderLockedResultRef.current = current;
                        setOverUnderLockedResult(current);
                    } else {
                        overUnderLockedResultRef.current = null;
                        overUnderExecutionPlanRef.current = null;
                        overUnderAutomationByMarketRef.current = {};
                        overUnderAutomationRef.current = createOverUnderAutomationState('INVALIDATED');
                        setOverUnderLockedResult(null);
                        setOverUnderAutomationPhase('INVALIDATED');
                    }
                }

                const selectedResult = resolveOverUnderDisplayResult(
                    ranked,
                    overUnderOverrideKeyRef.current,
                    overUnderLockedResultRef.current
                );
                const selectedData = selectedResult ? overUnderScannerDataRef.current[selectedResult.symbol] : null;
                if (selectedData) {
                    setOverUnderScannerSelection(selectedData);
                    if (
                        contractTypeRef.current === 'over_under_tool' &&
                        selectedMarketSymbolRef.current !== selectedResult.symbol
                    ) {
                        manualSymbolRef.current = selectedResult.symbol;
                        selectedMarketSymbolRef.current = selectedResult.symbol;
                        setSelectedMarketSymbol(selectedResult.symbol);
                        chart_store?.onSymbolChange(selectedResult.symbol);
                    }
                } else {
                    setOverUnderScannerSelection(null);
                }
            }, 250);
        };

        const updateResult = (state: OverUnderScannerMarketState) => {
            const snapshot = createOverUnderDistributionFromCounts(
                state.counts,
                state.digits.length,
                requiredSampleSize,
                state.revision,
                Date.now(),
                state.hasFreshLiveTick
            );
            const selection: OverUnderScannerSelection = {
                symbol: state.symbol,
                displayName: state.displayName,
                snapshot,
                lastDigit: state.digits[state.digits.length - 1] ?? null,
            };
            overUnderScannerDataRef.current[state.symbol] = selection;

            Array.from(resultMap.keys())
                .filter(key => key.startsWith(`${state.symbol}:`))
                .forEach(key => resultMap.delete(key));
            const qualified = buildOverUnderScannerResults(
                state.symbol,
                state.displayName,
                snapshot,
                configsRef.current.over_under_tool.overUnderScannerScope,
                configsRef.current.over_under_tool.overUnderAutoBarriers
            );
            if (qualified.length) {
                qualified.forEach(result => resultMap.set(getOverUnderResultKey(result), result));
            } else {
                buildOverUnderNearResults(
                    state.symbol,
                    state.displayName,
                    snapshot,
                    configsRef.current.over_under_tool.overUnderScannerScope
                ).forEach(result => resultMap.set(getOverUnderResultKey(result), result));
            }
            publish();
            return snapshot;
        };

        const appendDigit = (state: OverUnderScannerMarketState, digit: number) => {
            appendOverUnderDigit(state.digits, state.counts, digit, requiredSampleSize);
            state.revision += 1;
            state.hasFreshLiveTick = true;
            overUnderScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
            const snapshot = updateResult(state);
            const locked = overUnderLockedResultRef.current;
            if (!locked || locked.symbol !== state.symbol) return;

            const config = configsRef.current.over_under_tool;
            const automationKey = getOverUnderResultKey(locked);
            const outcome = advanceOverUnderAutomation(
                overUnderAutomationByMarketRef.current[automationKey] || overUnderAutomationRef.current,
                digit,
                snapshot,
                config.overUnderAutoBarriers
            );
            overUnderAutomationByMarketRef.current[automationKey] = outcome.state;
            overUnderAutomationRef.current = outcome.state;
            setOverUnderAutomationPhase(outcome.state.phase);
            if (outcome.state.phase === 'INVALIDATED') {
                overUnderLockedResultRef.current = null;
                overUnderExecutionPlanRef.current = null;
                overUnderAutomationByMarketRef.current = {};
                setOverUnderScannerResults([]);
                setOverUnderLockedResult(null);
                return;
            }
            if (
                outcome.decision &&
                config.overUnderAutoPurchase &&
                runningLoopRef.current.over_under_tool &&
                !purchaseInFlightRef.current.over_under_tool &&
                !sessionsRef.current.over_under_tool.isWaitingForSettlement &&
                !overUnderExecutionPlanRef.current
            ) {
                overUnderExecutionPlanRef.current = {
                    decision: outcome.decision,
                };
                scheduleTrade('over_under_tool', runGenerationRef.current.over_under_tool, 0);
            }
        };

        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const eligibleMarkets = digitMarkets.filter(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol);
            if (!metadata) return false;
            return isOverUnderScannerMarketEnabled(metadata, overUnderMarketGroups, overUnderMarkets);
        });

        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!active || !api_base?.api) return;
            overUnderScannerTickAtBySymbolRef.current[market.symbol] = Date.now();
            try {
                const history: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredSampleSize,
                    adjust_start_time: 1,
                });
                if (!active || history?.error) return;
                const rawPrecision =
                    history?.pip_size ??
                    history?.history?.pip_size ??
                    (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                if (!Number.isInteger(parsedPrecision) || parsedPrecision < 0) return;
                const decimalPlaces = parsedPrecision;
                const prices: Array<number | string> = (history?.history?.prices || []).slice(-requiredSampleSize);
                const digits = prices
                    .map(quote => extractRawDigit(quote, decimalPlaces))
                    .filter((digit): digit is number => digit !== null);
                const counts = new Array(10).fill(0) as number[];
                digits.forEach(digit => {
                    counts[digit] += 1;
                });
                const times: number[] = (history?.history?.times || []).map((epoch: unknown) => Number(epoch));
                const latestEpoch = times[times.length - 1];
                const state: OverUnderScannerMarketState = {
                    symbol: market.symbol,
                    displayName: market.display_name,
                    digits,
                    counts,
                    decimalPlaces,
                    revision: 1,
                    hasFreshLiveTick: false,
                    lastTickEpoch: Number.isFinite(latestEpoch) ? latestEpoch : null,
                    subscriptionId: null,
                };
                states.push(state);
                statesBySymbol.set(state.symbol, state);
                overUnderScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                updateResult(state);

                const subscription: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscription?.subscription?.id || null;
                if (!active || subscription?.error) {
                    if (subscriptionId) {
                        void Promise.resolve(api_base.api.send({ forget: subscriptionId })).catch(() => undefined);
                    }
                    return;
                }
                state.subscriptionId = subscriptionId;
                const acceptTick = (tick: any) => {
                    if (!active || tick?.quote === undefined) return;
                    const digit = extractRawDigit(tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    const epoch = Number(tick.epoch);
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    appendDigit(state, digit);
                };
                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscription);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    acceptTick(initialTick.tick);
                }
            } catch {
                // One unavailable market must not interrupt the other scanner workers.
            }
        };

        const start = async () => {
            messageSubscription =
                api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                    if (!active || data?.msg_type !== 'tick') return;
                    const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
                    if (typeof symbol !== 'string') return;
                    const state = statesBySymbol.get(symbol);
                    if (!state) return;
                    const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                    if (!liveTick) return;
                    if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                    const digit = extractRawDigit(liveTick.tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    const epoch = Number(liveTick.tick.epoch);
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    appendDigit(state, digit);
                }) || null;
            const concurrency = 4;
            for (let index = 0; index < eligibleMarkets.length && active; index += concurrency) {
                await Promise.all(eligibleMarkets.slice(index, index + concurrency).map(subscribeMarket));
            }
            if (active) setOverUnderScannerStatus('scanning');
        };
        const cleanup = () => {
            if (!active) return;
            active = false;
            if (publishTimer) clearTimeout(publishTimer);
            publishTimer = null;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            states.forEach(state => {
                if (state.subscriptionId && api_base?.api) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: state.subscriptionId })).catch(() => undefined);
                    } catch {
                        /* best effort */
                    }
                }
                state.subscriptionId = null;
                state.digits.length = 0;
            });
            states.length = 0;
            statesBySymbol.clear();
            resultMap.clear();
            overUnderScannerTickAtBySymbolRef.current = {};
            overUnderScannerDataRef.current = {};
            overUnderScannerRecalculateRef.current = () => {};
        };
        overUnderScannerCleanupRef.current = cleanup;
        overUnderScannerRecalculateRef.current = () => states.forEach(updateResult);
        void start();
        return cleanup;
    }, [
        chart_store,
        contractType,
        digitMarkets,
        overUnderAutoScan,
        overUnderConnectionRevision,
        overUnderMarketGroups,
        overUnderMarkets,
        scheduleTrade,
        tickCount,
    ]);

    useEffect(() => {
        overUnderExecutionPlanRef.current = null;
        overUnderLockedResultRef.current = null;
        overUnderAutomationByMarketRef.current = {};
        overUnderAutomationRef.current = createOverUnderAutomationState(
            configs.over_under_tool.overUnderAutoScan ? 'SCANNING' : 'IDLE'
        );
        setOverUnderLockedResult(null);
        setOverUnderAutomationPhase(configs.over_under_tool.overUnderAutoScan ? 'SCANNING' : 'IDLE');
        overUnderScannerRecalculateRef.current();
    }, [
        configs.over_under_tool.overUnderAutoScan,
        configs.over_under_tool.overUnderAutoBarriers,
        configs.over_under_tool.overUnderScannerScope,
    ]);

    const evenOddAutoScan = configs.even_odd_tool.evenOddAutoScan;
    const evenOddAutoPurchase = configs.even_odd_tool.evenOddAutoPurchase;
    const evenOddMarketGroups = configs.even_odd_tool.evenOddMarketGroups;
    const evenOddMarkets = configs.even_odd_tool.evenOddMarkets;

    useEffect(() => {
        evenOddScannerCleanupRef.current();
        evenOddScannerCleanupRef.current = () => {};
        evenOddScannerDataRef.current = {};
        evenOddExecutionCandidatesRef.current = [];
        evenOddExecutionPlanRef.current = null;
        evenOddLockedResultRef.current = null;
        evenOddAutomationByMarketRef.current = {};
        evenOddAutomationRef.current = createEvenOddAutomationState(evenOddAutoScan ? 'SCANNING' : 'IDLE');
        setEvenOddLockedResult(null);
        setEvenOddScannerSelection(null);
        setEvenOddAutomationPhase(evenOddAutoScan ? 'SCANNING' : 'IDLE');
        setEvenOddScannerResults([]);

        if (!evenOddAutoScan || !api_base?.api || contractType !== 'even_odd_tool') {
            evenOddOverrideKeyRef.current = null;
            evenOddLockedResultRef.current = null;
            evenOddExecutionPlanRef.current = null;
            evenOddAutomationByMarketRef.current = {};
            evenOddAutomationRef.current = createEvenOddAutomationState('IDLE');
            setEvenOddOverrideKey(null);
            setEvenOddLockedResult(null);
            setEvenOddScannerSelection(null);
            setEvenOddAutomationPhase('IDLE');
            setEvenOddScannerStatus('idle');
            return;
        }

        let active = true;
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const states: EvenOddScannerMarketState[] = [];
        const statesBySymbol = new Map<string, EvenOddScannerMarketState>();
        const resultMap = new Map<string, EvenOddScannerResult>();
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        const requiredSampleSize = Math.max(1, Math.round(tickCount));
        evenOddScannerTickAtBySymbolRef.current = {};
        setEvenOddScannerStatus('loading');
        const publish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                const rawCandidates = Array.from(resultMap.values());
                evenOddExecutionCandidatesRef.current = rawCandidates;
                const ranked = sortEvenOddScannerResults(rawCandidates);
                setEvenOddScannerResults(ranked);

                const currentOverrideKey = evenOddOverrideKeyRef.current;
                const validOverrideKey = clearInvalidEvenOddOverride(ranked, currentOverrideKey);
                if (validOverrideKey !== currentOverrideKey) {
                    evenOddOverrideKeyRef.current = validOverrideKey;
                    setEvenOddOverrideKey(null);
                }

                const locked = evenOddLockedResultRef.current;
                if (locked) {
                    const preferredAutoResult = resolveEvenOddAutoPurchaseResult(rawCandidates);
                    const shouldYieldType2Lock = configsRef.current.even_odd_tool.evenOddAutoPurchase &&
                        locked.qualificationType === 'type2' && preferredAutoResult &&
                        preferredAutoResult.qualificationType !== 'type2';
                    const current = shouldYieldType2Lock ? null : ranked.find(
                        result => getEvenOddResultKey(result) === getEvenOddResultKey(locked)
                    );
                    if (current) {
                        evenOddLockedResultRef.current = current;
                        setEvenOddLockedResult(current);
                    } else {
                        evenOddLockedResultRef.current = null;
                        evenOddExecutionPlanRef.current = null;
                        evenOddAutomationByMarketRef.current = {};
                        evenOddAutomationRef.current = createEvenOddAutomationState('INVALIDATED');
                        setEvenOddLockedResult(null);
                        setEvenOddAutomationPhase('INVALIDATED');
                    }
                }

                const selectedResult = resolveEvenOddDisplayResult(
                    ranked,
                    evenOddOverrideKeyRef.current,
                    evenOddLockedResultRef.current
                );
                const selectedData = selectedResult ? evenOddScannerDataRef.current[selectedResult.symbol] : null;
                if (selectedData) {
                    setEvenOddScannerSelection(selectedData);
                    if (
                        contractTypeRef.current === 'even_odd_tool' &&
                        selectedMarketSymbolRef.current !== selectedResult.symbol
                    ) {
                        manualSymbolRef.current = selectedResult.symbol;
                        selectedMarketSymbolRef.current = selectedResult.symbol;
                        setSelectedMarketSymbol(selectedResult.symbol);
                        chart_store?.onSymbolChange(selectedResult.symbol);
                    }
                } else {
                    setEvenOddScannerSelection(null);
                }
            }, 250);
        };

        const updateResult = (state: EvenOddScannerMarketState) => {
            const snapshot = createEvenOddDistributionFromCounts(
                state.counts,
                state.digits.length,
                requiredSampleSize,
                state.revision,
                Date.now(),
                state.hasFreshLiveTick
            );
            const selection: EvenOddScannerSelection = {
                symbol: state.symbol,
                displayName: state.displayName,
                snapshot,
                lastDigit: state.digits[state.digits.length - 1] ?? null,
                lastDigits: state.digits.slice(-10),
            };
            evenOddScannerDataRef.current[state.symbol] = selection;

            Array.from(resultMap.keys())
                .filter(key => key.startsWith(`${state.symbol}:`))
                .forEach(key => resultMap.delete(key));
            buildEvenOddScannerCandidates(
                state.symbol,
                state.displayName,
                snapshot,
                configsRef.current.even_odd_tool.evenOddScannerScope
            ).forEach(result => resultMap.set(getEvenOddResultKey(result), result));
            publish();
            return snapshot;
        };

        const appendDigit = (state: EvenOddScannerMarketState, digit: number) => {
            appendEvenOddDigit(state.digits, state.counts, digit, requiredSampleSize);
            state.revision += 1;
            state.hasFreshLiveTick = true;
            evenOddScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
            const snapshot = updateResult(state);
            const locked = evenOddLockedResultRef.current;
            if (!locked || locked.symbol !== state.symbol) return;

            const automationKey = getEvenOddResultKey(locked);
            const outcome = advanceEvenOddAutomation(
                evenOddAutomationByMarketRef.current[automationKey] || evenOddAutomationRef.current,
                digit,
                snapshot
            );
            evenOddAutomationByMarketRef.current[automationKey] = outcome.state;
            evenOddAutomationRef.current = outcome.state;
            setEvenOddAutomationPhase(outcome.state.phase);
            if (outcome.state.phase === 'INVALIDATED') {
                evenOddLockedResultRef.current = null;
                evenOddExecutionPlanRef.current = null;
                evenOddAutomationByMarketRef.current = {};
                evenOddExecutionCandidatesRef.current = [];
                setEvenOddScannerResults([]);
                setEvenOddLockedResult(null);
                return;
            }
            if (
                outcome.decision &&
                configsRef.current.even_odd_tool.evenOddAutoPurchase &&
                runningLoopRef.current.even_odd_tool &&
                !purchaseInFlightRef.current.even_odd_tool &&
                !sessionsRef.current.even_odd_tool.isWaitingForSettlement &&
                !evenOddExecutionPlanRef.current
            ) {
                evenOddExecutionPlanRef.current = {
                    decision: outcome.decision,
                };
                scheduleTrade('even_odd_tool', runGenerationRef.current.even_odd_tool, 0);
            }
        };

        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const eligibleMarkets = digitMarkets.filter(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol);
            if (!metadata) return false;
            return isEvenOddScannerMarketEnabled(metadata, evenOddMarketGroups, evenOddMarkets);
        });

        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!active || !api_base?.api) return;
            evenOddScannerTickAtBySymbolRef.current[market.symbol] = Date.now();
            try {
                const history: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredSampleSize,
                    adjust_start_time: 1,
                });
                if (!active || history?.error) return;
                const rawPrecision =
                    history?.pip_size ??
                    history?.history?.pip_size ??
                    (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                if (!Number.isInteger(parsedPrecision) || parsedPrecision < 0) return;
                const decimalPlaces = parsedPrecision;
                const prices: Array<number | string> = (history?.history?.prices || []).slice(-requiredSampleSize);
                const digits = prices
                    .map(quote => extractRawDigit(quote, decimalPlaces))
                    .filter((digit): digit is number => digit !== null);
                const counts = new Array(10).fill(0) as number[];
                digits.forEach(digit => {
                    counts[digit] += 1;
                });
                const times: number[] = (history?.history?.times || []).map((epoch: unknown) => Number(epoch));
                const latestEpoch = times[times.length - 1];
                const state: EvenOddScannerMarketState = {
                    symbol: market.symbol,
                    displayName: market.display_name,
                    digits,
                    counts,
                    decimalPlaces,
                    revision: 1,
                    hasFreshLiveTick: false,
                    lastTickEpoch: Number.isFinite(latestEpoch) ? latestEpoch : null,
                    subscriptionId: null,
                };
                states.push(state);
                statesBySymbol.set(state.symbol, state);
                evenOddScannerTickAtBySymbolRef.current[state.symbol] = Date.now();
                updateResult(state);

                const subscription: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscription?.subscription?.id || null;
                if (!active || subscription?.error) {
                    if (subscriptionId) {
                        void Promise.resolve(api_base.api.send({ forget: subscriptionId })).catch(() => undefined);
                    }
                    return;
                }
                state.subscriptionId = subscriptionId;
                const acceptTick = (tick: any) => {
                    if (!active || tick?.quote === undefined) return;
                    const digit = extractRawDigit(tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    const epoch = Number(tick.epoch);
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    appendDigit(state, digit);
                };
                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscription);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    acceptTick(initialTick.tick);
                }
            } catch {
                // One unavailable market must not interrupt the other scanner workers.
            }
        };

        const start = async () => {
            messageSubscription =
                api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                    if (!active || data?.msg_type !== 'tick') return;
                    const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
                    if (typeof symbol !== 'string') return;
                    const state = statesBySymbol.get(symbol);
                    if (!state) return;
                    const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                    if (!liveTick) return;
                    if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                    const digit = extractRawDigit(liveTick.tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    const epoch = Number(liveTick.tick.epoch);
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    appendDigit(state, digit);
                }) || null;
            const concurrency = 4;
            for (let index = 0; index < eligibleMarkets.length && active; index += concurrency) {
                await Promise.all(eligibleMarkets.slice(index, index + concurrency).map(subscribeMarket));
            }
            if (active) setEvenOddScannerStatus('scanning');
        };
        const cleanup = () => {
            if (!active) return;
            active = false;
            if (publishTimer) clearTimeout(publishTimer);
            publishTimer = null;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            states.forEach(state => {
                if (state.subscriptionId && api_base?.api) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: state.subscriptionId })).catch(() => undefined);
                    } catch {
                        /* best effort */
                    }
                }
                state.subscriptionId = null;
                state.digits.length = 0;
            });
            states.length = 0;
            statesBySymbol.clear();
            resultMap.clear();
            evenOddScannerTickAtBySymbolRef.current = {};
            evenOddScannerDataRef.current = {};
            evenOddExecutionCandidatesRef.current = [];
            evenOddScannerRecalculateRef.current = () => {};
        };
        evenOddScannerCleanupRef.current = cleanup;
        evenOddScannerRecalculateRef.current = () => states.forEach(updateResult);
        void start();
        return cleanup;
    }, [
        chart_store,
        contractType,
        digitMarkets,
        evenOddAutoScan,
        evenOddConnectionRevision,
        evenOddMarketGroups,
        evenOddMarkets,
        scheduleTrade,
        tickCount,
    ]);

    useEffect(() => {
        evenOddExecutionPlanRef.current = null;
        evenOddLockedResultRef.current = null;
        evenOddAutomationByMarketRef.current = {};
        evenOddAutomationRef.current = createEvenOddAutomationState(
            configs.even_odd_tool.evenOddAutoScan ? 'SCANNING' : 'IDLE'
        );
        setEvenOddLockedResult(null);
        setEvenOddAutomationPhase(configs.even_odd_tool.evenOddAutoScan ? 'SCANNING' : 'IDLE');
        evenOddScannerRecalculateRef.current();
    }, [
        configs.even_odd_tool.evenOddAutoScan,
        configs.even_odd_tool.evenOddScannerScope,
    ]);

    useEffect(() => {
        const recoverStaleScanner = () => {
            const now = Date.now();
            const hasStaleMarket = (lastTicks: Record<string, number>) =>
                Object.values(lastTicks).some(lastTickAt => shouldRecoverLiveFeed(true, lastTickAt, now));
            if (
                contractType === 'matches_tool' &&
                matchesScannerEnabled &&
                matchesScannerStatus !== 'idle' &&
                hasStaleMarket(matchesScannerTickAtBySymbolRef.current)
            ) {
                Object.keys(matchesScannerTickAtBySymbolRef.current).forEach(symbol => {
                    matchesScannerTickAtBySymbolRef.current[symbol] = now;
                });
                setMatchesScannerConnectionRevision(revision => revision + 1);
                return;
            }
            if (
                contractType === 'over_under_tool' &&
                overUnderAutoScan &&
                overUnderScannerStatus !== 'idle' &&
                hasStaleMarket(overUnderScannerTickAtBySymbolRef.current)
            ) {
                Object.keys(overUnderScannerTickAtBySymbolRef.current).forEach(symbol => {
                    overUnderScannerTickAtBySymbolRef.current[symbol] = now;
                });
                setOverUnderConnectionRevision(revision => revision + 1);
                return;
            }
            if (
                contractType === 'even_odd_tool' &&
                evenOddAutoScan &&
                evenOddScannerStatus !== 'idle' &&
                hasStaleMarket(evenOddScannerTickAtBySymbolRef.current)
            ) {
                Object.keys(evenOddScannerTickAtBySymbolRef.current).forEach(symbol => {
                    evenOddScannerTickAtBySymbolRef.current[symbol] = now;
                });
                setEvenOddConnectionRevision(revision => revision + 1);
                return;
            }
            // Differs Tool — surgical sibling of the Matches Tool recovery
            // branch. Bumps the connection revision to force the scanner
            // useEffect to re-subscribe stale markets.
            if (
                contractType === 'differs_tool' &&
                differsScannerEnabled &&
                differsScannerStatus !== 'idle' &&
                hasStaleMarket(differsScannerTickAtBySymbolRef.current)
            ) {
                Object.keys(differsScannerTickAtBySymbolRef.current).forEach(symbol => {
                    differsScannerTickAtBySymbolRef.current[symbol] = now;
                });
                setDiffersScannerConnectionRevision(revision => revision + 1);
            }
        };
        const recoverWhenVisible = () => {
            if (document.visibilityState === 'visible') recoverStaleScanner();
        };
        const watchdog = window.setInterval(recoverStaleScanner, LIVE_FEED_WATCHDOG_INTERVAL_MS);
        window.addEventListener('online', recoverStaleScanner);
        window.addEventListener('focus', recoverStaleScanner);
        document.addEventListener('visibilitychange', recoverWhenVisible);
        return () => {
            window.clearInterval(watchdog);
            window.removeEventListener('online', recoverStaleScanner);
            window.removeEventListener('focus', recoverStaleScanner);
            document.removeEventListener('visibilitychange', recoverWhenVisible);
        };
    }, [
        contractType,
        differsScannerEnabled,
        differsScannerStatus,
        evenOddAutoScan,
        evenOddScannerStatus,
        matchesScannerEnabled,
        matchesScannerStatus,
        overUnderAutoScan,
        overUnderScannerStatus,
    ]);

    // ── Tick countdown re-render every second via common.server_time ──
    useEffect(() => {
        if (!common) return;
        const dispose = reaction(
            () => common.server_time?.unix(),
            () => setCountdownTick(t => t + 1),
        );
        return dispose;
    }, [common]);

    useEffect(() => { saveAnalysisPrefs({ contractType, tickCount, barrier, barrierMode, barrierRank, settlementSoundsEnabled }); }, [contractType, tickCount, barrier, barrierMode, barrierRank, settlementSoundsEnabled]);

    // ── Listen for drawer Stop button — allows user to stop lab bot from drawer ──
    const startTradingRef = useRef<(ct: DigitContractType) => void>(() => {});
    const stopTradingRef = useRef<(ct: DigitContractType) => void>(() => {});
    // (stopTradingRef will be set after stopTrading is defined below)

    // NOTE: chart_store.symbol is a MobX observable but this component is NOT a MobX observer.
    // Reading it here gives the value at render time only. All trade-time reads must
    // use chart_store?.symbol directly (not this variable) to get the live value.
    const currentCurrency = client.currency || 'USD';

    // Config updater — updates BOTH state AND ref immediately so fireTrade
    // always reads the latest config on the next tick, even mid-session.
    const updateConfig = useCallback((ct: DigitContractType, patch: Partial<ContractTypeConfig>) => {
        setConfigs(prev => {
            const next = { ...prev, [ct]: { ...prev[ct], ...patch } };
            saveConfig(ct, next[ct]);
            // Update ref IMMEDIATELY so fireTrade (which runs in setTimeout/settlement callbacks) sees the change
            configsRef.current = next;
            return next;
        });
    }, []);

    const selectMatchesScannerMarket = useCallback((result: MatchesScannerResult) => {
        if (runningLoopRef.current.matches_tool) return;
        matchesScannerSelectedSymbolRef.current = result.symbol;
        const selectedData = matchesScannerDataRef.current[result.symbol];
        if (selectedData) setMatchesScannerSelection(selectedData);
        manualSymbolRef.current = result.symbol;
        selectedMarketSymbolRef.current = result.symbol;
        setSelectedMarketSymbol(result.symbol);
        matchesLastTriggerRevisionRef.current = -1;
        matchesSequenceAttemptsRef.current = 0;
        matchesSequencePlanRef.current = null;
        chart_store?.onSymbolChange(result.symbol);
        if (
            result.qualifies
            && configsRef.current.matches_tool.matchesScannerAutoExecute
            && !runningLoopRef.current.matches_tool
        ) {
            startTradingRef.current('matches_tool');
        }
    }, [chart_store]);

    // Differs Tool — surgical sibling of `selectMatchesScannerMarket`. Only
    // the qualified markets with a unique least-appearing digit are eligible
    // for auto-execution; a tied least digit means WAIT, not execute.
    const selectDiffersScannerMarket = useCallback((result: DiffersScannerResult) => {
        // Guard: don't re-arm if execution has already started (a trade
        // has been placed). This allows re-arming during the pre-execution
        // arming phase (when startTrading was called but no trade has
        // fired yet) — which is exactly when the drift-unarming logic
        // needs to hand off to a new candidate. Previously this checked
        // runningLoopRef.current.differs_tool, but that is set to true
        // by startTrading BEFORE the first trade fires, blocking all
        // re-arming during the arming phase.
        const executionStarted = differsSequencePlanRef.current !== null
            || purchaseInFlightRef.current.differs_tool
            || sessionsRef.current.differs_tool.isWaitingForSettlement;
        if (executionStarted) return;
        differsScannerSelectedSymbolRef.current = result.symbol;
        const selectedData = differsScannerDataRef.current[result.symbol];
        if (selectedData) setDiffersScannerSelection(selectedData);
        manualSymbolRef.current = result.symbol;
        selectedMarketSymbolRef.current = result.symbol;
        setSelectedMarketSymbol(result.symbol);
        differsLastTriggerRevisionRef.current = -1;
        differsSequenceAttemptsRef.current = 0;
        differsSequencePlanRef.current = null;
        differsPreviousTickDigitRef.current = null;
        chart_store?.onSymbolChange(result.symbol);
        if (
            result.qualified
            && !result.leastIsTied
            && result.leastDigit !== null
            && configsRef.current.differs_tool.differsScannerAutoExecute
            && !runningLoopRef.current.differs_tool
        ) {
            startTradingRef.current('differs_tool');
        }
    }, [chart_store]);

    // Advanced Over & Under Pro Tool — surgical sibling of
    // `selectDiffersScannerMarket`. Only qualified markets (Strong Over
    // or Strong Under) are eligible for auto-execution; the scanner's
    // side resolution drives the prediction ('over' | 'under') passed
    // to fireTrade via oupSequencePlanRef.
    const selectOupScannerMarket = useCallback((result: OupScannerResult) => {
        // Guard: don't re-arm if execution has already started (a trade
        // has been placed). This allows re-arming during the pre-execution
        // arming phase (when startTrading was called but no trade has
        // fired yet) — which is exactly when the drift-unarming logic
        // needs to hand off to a new candidate.
        const executionStarted = oupSequencePlanRef.current !== null
            || purchaseInFlightRef.current.advanced_over_under_pro
            || sessionsRef.current.advanced_over_under_pro.isWaitingForSettlement;
        if (executionStarted) return;
        // Ignore Losing Market: a blocked market cannot be ARMED for
        // execution. Auto-execute callers (the auto-execute effect and
        // the live-drift replacement lookup) already filter blocked
        // markets before calling here, but the user can still click a
        // blocked market in the scanner UI. In that case we honor the
        // selection (the user wants to SEE the market's data — update
        // selectedMarketSymbol + chart) but DO NOT start trading on it.
        // The UI badge already shows "Blocked", and the auto-execute
        // effect will refuse to arm it.
        const isIgnored = oupIgnoredMarketsRef.current.has(result.symbol);
        oupScannerSelectedSymbolRef.current = result.symbol;
        const selectedData = oupScannerDataRef.current[result.symbol];
        if (selectedData) setOupScannerSelection(selectedData);
        manualSymbolRef.current = result.symbol;
        selectedMarketSymbolRef.current = result.symbol;
        setSelectedMarketSymbol(result.symbol);
        oupLastTriggerRevisionRef.current = -1;
        oupSequenceAttemptsRef.current = 0;
        oupSequencePlanRef.current = null;
        oupPreviousTickDigitRef.current = null;
        chart_store?.onSymbolChange(result.symbol);
        if (
            result.qualified
            && !isIgnored
            && configsRef.current.advanced_over_under_pro.oupScannerAutoExecute
            && !runningLoopRef.current.advanced_over_under_pro
        ) {
            startTradingRef.current('advanced_over_under_pro');
        }
    }, [chart_store]);

    // Keep selectOupScannerMarketRef in sync with the latest
    // selectOupScannerMarket callback. The OUP scanner effect's
    // `appendDigit` uses this ref to directly arm a qualified
    // replacement on the same tick the armed market drifts —
    // eliminating the 150ms debounce latency and ensuring the
    // scanner is always fresh and accurate.
    selectOupScannerMarketRef.current = selectOupScannerMarket;

    // High/Low Tick — supported-market card selection. Selecting a market
    // from the card switches the single authoritative active market through
    // the existing central stream (chart_store.onSymbolChange unsubscribes
    // the previous market and subscribes the new one). The High/Low Tick
    // proposal subscription rebuilds itself off the new symbol, so a stale
    // proposal from the previous market can never be used to buy the new
    // one. Trade settings (direction, selected tick, duration, stake, MM)
    // are intentionally left untouched.
    //
    // The optional `force` parameter bypasses the running guard for
    // auto-execute mid-cycle switches. The guard exists to prevent
    // switching while a trade is in flight; mid-cycle, between
    // settlement and the next purchase, no trade is in flight and the
    // switch is safe. The force path is only used by the Auto Market
    // Trend Scanner's post-settlement hook (never by the user).
    const selectHighLowTickMarket = useCallback((symbol: string, force: boolean = false) => {
        if (!force && runningLoopRef.current.high_low_tick) return;
        if (!symbol || symbol === selectedMarketSymbolRef.current) return;
        manualSymbolRef.current = symbol;
        selectedMarketSymbolRef.current = symbol;
        setSelectedMarketSymbol(symbol);
        // Reset the hedge-run counter — a new market starts a fresh
        // 2-hedge throttle window (in hedging + auto-execute mode).
        hltHedgeRunCountRef.current = 0;
        chart_store?.onSymbolChange(symbol);
    }, [chart_store]);

    const selectOverUnderScannerResult = useCallback(
        (result: OverUnderScannerResult) => {
            if (configsRef.current.over_under_tool.overUnderAutoPurchase) return;
            const nextKey = toggleOverUnderOverride(
                overUnderOverrideKeyRef.current,
                result,
                configsRef.current.over_under_tool.overUnderAutoPurchase
            );
            overUnderOverrideKeyRef.current = nextKey;
            setOverUnderOverrideKey(nextKey);
            const nextResult = nextKey ? result : overUnderScannerResults[0] || result;
            const selectedData = overUnderScannerDataRef.current[nextResult.symbol];
            if (selectedData) setOverUnderScannerSelection(selectedData);
            manualSymbolRef.current = nextResult.symbol;
            selectedMarketSymbolRef.current = nextResult.symbol;
            setSelectedMarketSymbol(nextResult.symbol);
            chart_store?.onSymbolChange(nextResult.symbol);
            updateConfig('over_under_tool', { prediction: nextResult.side });
        },
        [chart_store, overUnderScannerResults, updateConfig]
    );

    useEffect(() => {
        const config = configs.matches_tool;
        if (
            contractType !== 'matches_tool'
            || !config.matchesScannerEnabled
            || !config.matchesScannerAutoExecute
        ) return;

        if (runningLoopRef.current.matches_tool) return;

        const selectedResult = matchesScannerResults.find(
            result => result.symbol === matchesScannerSelectedSymbolRef.current,
        );
        if (selectedResult?.qualifies) {
            if (!runningLoopRef.current.matches_tool) startTradingRef.current('matches_tool');
            return;
        }

        if (
            purchaseInFlightRef.current.matches_tool
            || sessionsRef.current.matches_tool.isWaitingForSettlement
        ) return;

        const nextQualified = matchesScannerResults.find(result => result.qualifies);
        if (nextQualified) selectMatchesScannerMarket(nextQualified);
    }, [
        contractType,
        configs.matches_tool.matchesScannerAutoExecute,
        configs.matches_tool.matchesScannerEnabled,
        matchesScannerResults,
        selectMatchesScannerMarket,
    ]);

    // Differs Tool — surgical sibling of the Matches Tool auto-execute
    // effect. The Differs-specific correction: ALWAYS arm the current
    // TOP-QUALIFIED market candidate. If the previously selected market is
    // no longer the top-qualified candidate (either because it became
    // unqualified, OR because another market now has a smaller total gap),
    // perform an atomic handoff:
    //   1. stop accepting new signals from the previous market
    //      (handled by `differsScannerSelectedSymbolRef` guard in acceptTick
    //       and appendDigit — only the selected symbol can update
    //       differsPreviousTickDigitRef or call scheduleTrade)
    //   2. unsubscribe the previous market's stale trigger/lock state
    //      (selectDiffersScannerMarket clears differsSequencePlanRef,
    //       differsPreviousTickDigitRef, differsLastTriggerRevisionRef)
    //   3. arm the new top-qualified candidate
    //   4. only the new candidate can produce live Differs events
    // Tied-least markets are skipped (Phase 7 — WAIT, do not execute).
    //
    // During active execution (runningLoopRef.current.differs_tool === true)
    // this effect returns early — the locked execution market remains
    // active until the existing loss → recovery → unlock cycle completes
    // (Phase 12 — DO NOT interrupt active execution).
    useEffect(() => {
        const config = configs.differs_tool;
        if (
            contractType !== 'differs_tool'
            || !config.differsScannerEnabled
            || !config.differsScannerAutoExecute
        ) return;

        // Phase 12 — once execution has STARTED (at least one trade placed),
        // the locked execution market remains active until the existing
        // loss → recovery → unlock cycle completes. Scanner ranking
        // changes do NOT interrupt execution.
        //
        // CRITICAL FIX: Previously this checked runningLoopRef.current
        // .differs_tool, but that is set to true by startTrading BEFORE
        // the first trade fires — so the auto-execute effect was always
        // skipped during the arming phase, and drifted markets stayed
        // armed. The fix uses the actual "has a trade been placed" signals:
        // differsSequencePlanRef (set when first trade fires in continuous
        // mode), purchaseInFlightRef (set during the buy API call), and
        // isWaitingForSettlement (set while awaiting contract settlement).
        // If none of these are true, we're in the pre-execution arming
        // phase and the auto-execute effect should run — to arm, unarm
        // drifted markets, and re-arm the next qualified candidate.
        const executionStarted = differsSequencePlanRef.current !== null
            || purchaseInFlightRef.current.differs_tool
            || sessionsRef.current.differs_tool.isWaitingForSettlement;
        if (executionStarted) return;

        // Phase 6 — determine the current TOP-QUALIFIED candidate.
        // `differsScannerResults` is already sorted by
        // `sortDiffersScannerResults` (qualified first, then smaller
        // totalGap first, then symbol alpha), so `find()` returns the
        // top-qualified candidate. Tied-least markets are NOT eligible for
        // arming (Phase 7 — WAIT).
        const topQualified = differsScannerResults.find(
            result => result.qualified && !result.leastIsTied && result.leastDigit !== null,
        );

        const selectedSymbol = differsScannerSelectedSymbolRef.current;
        const selectedResult = selectedSymbol
            ? differsScannerResults.find(result => result.symbol === selectedSymbol)
            : null;

        // Phase 11 — if the previously armed market is no longer the
        // top-qualified candidate, perform the atomic handoff. This
        // covers BOTH "selected became unqualified" AND "another market
        // is now top-qualified with a smaller total gap". The previous
        // market's stale callbacks cannot trigger anything because
        // `selectDiffersScannerMarket` clears differsSequencePlanRef /
        // differsPreviousTickDigitRef / differsLastTriggerRevisionRef,
        // and the acceptTick/appendDigit guards in the scanner effect
        // only act on `differsScannerSelectedSymbolRef.current === state.symbol`.
        if (
            purchaseInFlightRef.current.differs_tool
            || sessionsRef.current.differs_tool.isWaitingForSettlement
        ) return;

        // Qualification-drift fix: if the currently armed market is no
        // longer qualified (its gaps drifted outside the configured
        // threshold, or it fell out of the scanner results entirely),
        // unarm it immediately. This enforces the invariant:
        //   armedMarket === null OR armedMarket is currently qualified.
        // The armed market's stale callbacks cannot trigger the initial
        // entry because the scanner acceptTick/appendDigit guards only
        // act on `differsScannerSelectedSymbolRef.current === state.symbol`
        // — once we clear that ref, ticks from the old market are ignored
        // for trigger purposes.
        const armedStillQualified = selectedResult
            ? (selectedResult.qualified && !selectedResult.leastIsTied && selectedResult.leastDigit !== null)
            : false;
        if (selectedSymbol && !armedStillQualified) {
            // Unarm the drifted market: clear the selected-symbol ref,
            // clear the scanner selection state, and reset the trigger
            // refs so no stale callback can fire the initial entry.
            differsScannerSelectedSymbolRef.current = null;
            setDiffersScannerSelection(null);
            differsSequencePlanRef.current = null;
            differsPreviousTickDigitRef.current = null;
            differsLastTriggerRevisionRef.current = -1;
            // If there IS a top-qualified candidate, arm it via the
            // existing handoff path below. If there is NOT, the armed
            // state is now null — no market is armed, and the scanner
            // continues per its existing lifecycle (Phase 8 / Phase 14).
        }

        if (!topQualified) {
            // Phase 14 — no qualified market. Do NOT fall back to the
            // previously armed market if it is no longer top-qualified.
            // Phase F — NO MARKET ARMED, NO PURCHASE, NO UNQUALIFIED
            // FALLBACK. The scanner waits per its existing lifecycle.
            return;
        }

        // STABILITY RULE: if the currently armed market is still qualified
        // (all three gaps within the configured tolerance), KEEP it armed
        // — even if another market now has a smaller total gap. This
        // prevents subscription churn / blinking caused by the scanner
        // constantly switching to the top-ranked candidate on every
        // debounced publish. The armed market only gets unarmed and
        // replaced when it actually drifts outside the tolerance (handled
        // by the armedStillQualified check + the appendDigit drift check
        // in the scanner effect). This is the user's requested behavior:
        // "the market remains locked and armed as long as it is within
        // the percentage qualification so this way no much noise but
        // actual precision."
        if (selectedSymbol && armedStillQualified) {
            // The armed market is still qualified — keep it. Start
            // trading if not already running.
            if (!runningLoopRef.current.differs_tool) startTradingRef.current('differs_tool');
            return;
        }

        // The armed market is NOT qualified (or nothing is armed). Arm
        // the current top-qualified candidate. This only happens when:
        //   - nothing was armed (initial arming), OR
        //   - the armed market drifted outside the tolerance (drift
        //     unarming already cleared the refs above).
        // It does NOT happen merely because another market has a smaller
        // total gap — that case is handled by the stability rule above.
        selectDiffersScannerMarket(topQualified);
    }, [
        contractType,
        configs.differs_tool.differsScannerAutoExecute,
        configs.differs_tool.differsScannerEnabled,
        differsScannerResults,
        selectDiffersScannerMarket,
    ]);

    // Advanced Over & Under Pro Tool — surgical sibling of the Differs
    // Tool auto-execute effect. ALWAYS arm the current TOP-QUALIFIED
    // market candidate. If the previously selected market is no longer
    // the top-qualified candidate (either because it became unqualified
    // OR because another market now has a smaller total gap), perform
    // an atomic handoff (same as Differs). The OUP-specific addition:
    // the `oupDirection` config ('over' | 'under' | 'both') filters which
    // qualified sides are eligible for arming. 'both' (default) arms
    // either side; 'over' only arms Strong Over markets; 'under' only
    // arms Strong Under markets.
    useEffect(() => {
        const config = configs.advanced_over_under_pro;
        if (
            contractType !== 'advanced_over_under_pro'
            || !config.oupScannerEnabled
            || !config.oupScannerAutoExecute
        ) return;

        // Once execution has STARTED (at least one trade placed), the
        // locked execution market remains active until the existing
        // loss → recovery → unlock cycle completes. Scanner ranking
        // changes do NOT interrupt execution.
        const executionStarted = oupSequencePlanRef.current !== null
            || purchaseInFlightRef.current.advanced_over_under_pro
            || sessionsRef.current.advanced_over_under_pro.isWaitingForSettlement;
        if (executionStarted) return;

        // Determine the current TOP-QUALIFIED candidate. Filter by the
        // user's `oupDirection` preference so the arming only picks
        // markets matching the configured side.
        // Ignore Losing Market: also skip any market currently blocked by
        // the feature (blocked markets cannot be ARMED for execution).
        // The blocked-markets map is a ref read here so the filter is
        // always authoritative — never stale.
        const directionAllows = (side: 'over' | 'under' | null) => {
            if (!side) return false;
            if (config.oupDirection === 'both') return true;
            return side === config.oupDirection;
        };
        const topQualified = oupScannerResults.find(
            result => result.qualified
                && directionAllows(result.side)
                && !oupIgnoredMarketsRef.current.has(result.symbol),
        );

        const selectedSymbol = oupScannerSelectedSymbolRef.current;
        const selectedResult = selectedSymbol
            ? oupScannerResults.find(result => result.symbol === selectedSymbol)
            : null;

        if (
            purchaseInFlightRef.current.advanced_over_under_pro
            || sessionsRef.current.advanced_over_under_pro.isWaitingForSettlement
        ) return;

        // Qualification-drift fix: if the currently armed market is no
        // longer qualified (its gaps drifted outside the configured
        // threshold, lost its directional side, OR fell out of the
        // scanner results entirely), unarm it immediately.
        // Ignore Losing Market: a market that just became blocked by the
        // feature (e.g. it produced a loss-led cycle ending on this very
        // tick) is also treated as NOT-qualified here — so it gets
        // unselected when a replacement exists, exactly as a drifted
        // market would. (Blocking always happens at cycle-end via
        // `stopTrading`, so by the time this effect re-runs, the block
        // is already in the ref Map.)
        const armedStillQualified = selectedResult
            ? (selectedResult.qualified
                && directionAllows(selectedResult.side)
                && !oupIgnoredMarketsRef.current.has(selectedSymbol))
            : false;
        if (selectedSymbol && !armedStillQualified) {
            // OUP SCANNER — DRIFT HANDOFF RULE (auto-execute path).
            // Mirror of the live-drift block in the scanner effect's
            // `appendDigit`. When the armed market drifted:
            //
            //   (A) A qualified replacement exists (`topQualified` is
            //       non-null) → fully unarm AND unselect, then fall
            //       through to arm the top-qualified candidate below
            //       (atomic handoff).
            //
            //   (B) No qualified replacement → keep the UI SELECTION
            //       (so the user continues to see the previously
            //       selected market's data) but clear the
            //       execution-trigger refs so NO purchase can fire on
            //       the unqualified market. Only a qualified market
            //       may be ARMED for execution. The next tick that
            //       re-qualifies this market, OR a new qualified
            //       market appearing in the top list, will re-arm.
            //
            // This keeps the scanner UI stable when no qualified
            // market is available (no abrupt unselect), while still
            // guaranteeing no execution ever fires on an unqualified
            // market.
            if (topQualified) {
                oupScannerSelectedSymbolRef.current = null;
                setOupScannerSelection(null);
            }
            oupSequencePlanRef.current = null;
            oupPreviousTickDigitRef.current = null;
            oupLastTriggerRevisionRef.current = -1;
        }

        if (!topQualified) {
            // No qualified market matching the configured direction.
            // The scanner waits per its existing lifecycle.
            return;
        }

        // STABILITY RULE: if the currently armed market is still
        // qualified (and still matches the configured direction), KEEP
        // it armed — even if another market now has a smaller total
        // gap. This prevents subscription churn / blinking. The armed
        // market only gets unarmed and replaced when it actually drifts
        // outside the tolerance (handled by the armedStillQualified
        // check + the appendDigit drift check in the scanner effect).
        if (selectedSymbol && armedStillQualified) {
            if (!runningLoopRef.current.advanced_over_under_pro) startTradingRef.current('advanced_over_under_pro');
            return;
        }

        // The armed market is NOT qualified (or nothing is armed). Arm
        // the current top-qualified candidate.
        selectOupScannerMarket(topQualified);
    }, [
        contractType,
        configs.advanced_over_under_pro.oupScannerAutoExecute,
        configs.advanced_over_under_pro.oupScannerEnabled,
        configs.advanced_over_under_pro.oupDirection,
        oupScannerResults,
        selectOupScannerMarket,
    ]);

    // ── Ignore Losing Market — toggle watcher.
    // Per spec: turning the toggle OFF resets all blocked markets. The
    // cycle begins again when it is turned back ON. Mode/cycles edits do
    // NOT reset (only the OFF transition resets).
    // The watcher compares against a previous-ref so only the true
    // OFF transition triggers the reset. Toggling ON, or editing the
    // mode/cycles while ON, leaves existing blocks intact.
    const oupIgnoreLosingMarketPrevRef = useRef(false);
    useEffect(() => {
        const enabledNow = configs.advanced_over_under_pro.oupIgnoreLosingMarket;
        const wasEnabled = oupIgnoreLosingMarketPrevRef.current;
        oupIgnoreLosingMarketPrevRef.current = enabledNow;
        if (!enabledNow && wasEnabled) {
            // OFF transition: clear the blocked-markets map and badge
            // state. Per spec: "when this toggle is turned off it resets
            // all markets becomes unblocked meaning the cycle begins
            // again when it is turned back on."
            oupIgnoredMarketsRef.current = new Map();
            syncOupIgnoredBadgeState();
        }
    }, [
        configs.advanced_over_under_pro.oupIgnoreLosingMarket,
        syncOupIgnoredBadgeState,
    ]);

    useEffect(() => {
        if (!overUnderAutoScan || !overUnderAutoPurchase || !sessions.over_under_tool.isRunning) return;
        if (overUnderLockedResultRef.current) return;
        if (purchaseInFlightRef.current.over_under_tool || sessionsRef.current.over_under_tool.isWaitingForSettlement)
            return;
        const next = overUnderScannerResults[0];
        if (!next) {
            overUnderAutomationRef.current = createOverUnderAutomationState('SCANNING');
            setOverUnderAutomationPhase('SCANNING');
            return;
        }
        overUnderLockedResultRef.current = next;
        overUnderAutomationRef.current = lockOverUnderOpportunity(next);
        overUnderAutomationByMarketRef.current = {
            [getOverUnderResultKey(next)]: overUnderAutomationRef.current,
        };
        setOverUnderLockedResult(next);
        setOverUnderAutomationPhase('WAITING_FOR_TRIGGER');
        const selectedData = overUnderScannerDataRef.current[next.symbol];
        if (selectedData) setOverUnderScannerSelection(selectedData);
        if (contractTypeRef.current === 'over_under_tool') {
            manualSymbolRef.current = next.symbol;
            selectedMarketSymbolRef.current = next.symbol;
            setSelectedMarketSymbol(next.symbol);
            chart_store?.onSymbolChange(next.symbol);
        }
    }, [
        chart_store,
        overUnderAutoPurchase,
        overUnderAutoScan,
        overUnderScannerResults,
        sessions.over_under_tool.isRunning,
    ]);

    const overUnderScannerSelectedSymbol = overUnderScannerSelection?.symbol || null;
    useEffect(() => {
        if (contractType !== 'over_under_tool' || !overUnderScannerSelectedSymbol) return;
        manualSymbolRef.current = overUnderScannerSelectedSymbol;
        selectedMarketSymbolRef.current = overUnderScannerSelectedSymbol;
        setSelectedMarketSymbol(overUnderScannerSelectedSymbol);
        chart_store?.onSymbolChange(overUnderScannerSelectedSymbol);
    }, [chart_store, contractType, overUnderScannerSelectedSymbol]);

    const selectEvenOddScannerResult = useCallback(
        (result: EvenOddScannerResult) => {
            if (configsRef.current.even_odd_tool.evenOddAutoPurchase) return;
            const nextKey = toggleEvenOddOverride(
                evenOddOverrideKeyRef.current,
                result,
                configsRef.current.even_odd_tool.evenOddAutoPurchase
            );
            evenOddOverrideKeyRef.current = nextKey;
            setEvenOddOverrideKey(nextKey);
            const nextResult = nextKey ? result : evenOddScannerResults[0] || result;
            const selectedData = evenOddScannerDataRef.current[nextResult.symbol];
            if (selectedData) setEvenOddScannerSelection(selectedData);
            manualSymbolRef.current = nextResult.symbol;
            selectedMarketSymbolRef.current = nextResult.symbol;
            setSelectedMarketSymbol(nextResult.symbol);
            chart_store?.onSymbolChange(nextResult.symbol);
            updateConfig('even_odd_tool', { prediction: nextResult.side });
        },
        [chart_store, evenOddScannerResults, updateConfig]
    );

    useEffect(() => {
        if (!evenOddAutoScan || !evenOddAutoPurchase || !sessions.even_odd_tool.isRunning) return;
        if (evenOddLockedResultRef.current) return;
        if (purchaseInFlightRef.current.even_odd_tool || sessionsRef.current.even_odd_tool.isWaitingForSettlement)
            return;
        const next = resolveEvenOddAutoPurchaseResult(evenOddExecutionCandidatesRef.current);
        if (!next) {
            evenOddAutomationRef.current = createEvenOddAutomationState('SCANNING');
            setEvenOddAutomationPhase('SCANNING');
            return;
        }
        evenOddLockedResultRef.current = next;
        evenOddAutomationRef.current = lockEvenOddOpportunity(next);
        evenOddAutomationByMarketRef.current = {
            [getEvenOddResultKey(next)]: evenOddAutomationRef.current,
        };
        setEvenOddLockedResult(next);
        setEvenOddAutomationPhase('WAITING_FOR_TRIGGER');
        const selectedData = evenOddScannerDataRef.current[next.symbol];
        if (selectedData) setEvenOddScannerSelection(selectedData);
        if (contractTypeRef.current === 'even_odd_tool') {
            manualSymbolRef.current = next.symbol;
            selectedMarketSymbolRef.current = next.symbol;
            setSelectedMarketSymbol(next.symbol);
            chart_store?.onSymbolChange(next.symbol);
        }
    }, [
        chart_store,
        evenOddAutoPurchase,
        evenOddAutoScan,
        evenOddScannerResults,
        sessions.even_odd_tool.isRunning,
    ]);

    const evenOddScannerSelectedSymbol = evenOddScannerSelection?.symbol || null;
    useEffect(() => {
        if (contractType !== 'even_odd_tool' || !evenOddScannerSelectedSymbol) return;
        manualSymbolRef.current = evenOddScannerSelectedSymbol;
        selectedMarketSymbolRef.current = evenOddScannerSelectedSymbol;
        setSelectedMarketSymbol(evenOddScannerSelectedSymbol);
        chart_store?.onSymbolChange(evenOddScannerSelectedSymbol);
    }, [chart_store, contractType, evenOddScannerSelectedSymbol]);

    const updateStrategies = useCallback((updater: (current: StrategyRule[]) => StrategyRule[]) => {
        strategyAutoScannerCleanupRef.current();
        setStrategies(current => {
            const next = updater(current).map(rule => normalizeStrategyRule(rule));
            const validIds = new Set(next.map(strategy => strategy.id));
            const currentSettings = strategyExecutionSettingsRef.current;
            const nextSettings = {
                ...currentSettings,
                selectedStrategyIds: currentSettings.selectedStrategyIds.filter(id => validIds.has(id)),
            };
            strategyExecutionSettingsRef.current = nextSettings;
            setStrategyExecutionSettings(nextSettings);
            saveStrategyExecutionSettings(nextSettings);
            strategiesRef.current = next;
            strategyRuntimeRef.current = {};
            strategyPathActionStateRef.current = {};
            pathActionInFlightRef.current.clear();
            lastStrategySignalRef.current = {};
            pendingStrategySignalsRef.current = [];
            autoStrategyResultsRef.current = [];
            activeStrategyIdsRef.current.clear();
            executedStrategySignalsRef.current.clear();
            strategySignalLatchesRef.current = {};
            continuousExecutionReadyRef.current.strategy_builder = false;
            continuousStrategyExecutionRef.current = null;
            continuousDigitStreamRef.current.cleanup?.();
            continuousDigitStreamRef.current = { digits: [], decimalPlaces: null, subscriptionId: null, messageSubscription: null, cleanup: null };
            saveStrategies(next);
            return next;
        });
    }, []);

    const updateStrategyExecutionSettings = useCallback((patch: Partial<StrategyExecutionSettings>) => {
        const next = { ...strategyExecutionSettingsRef.current, ...patch };
        strategyExecutionSettingsRef.current = next;
        setStrategyExecutionSettings(next);
        saveStrategyExecutionSettings(next);
        if (next.mode !== 'disabled' && configsRef.current.strategy_builder.executionMode !== 'conditions') {
            updateConfig('strategy_builder', { executionMode: 'conditions' });
        }
    }, [updateConfig]);

    // Session updater
    const updateSession = useCallback((ct: DigitContractType, patch: Partial<SessionState>) => {
        setSessions(prev => ({ ...prev, [ct]: { ...prev[ct], ...patch } }));
    }, []);

    const resolveStrategySignal = useCallback(async (): Promise<StrategySignalCandidate | null> => {
        const queuedSignal = pendingStrategySignalsRef.current.shift();
        if (queuedSignal) return queuedSignal;
        const settings = strategyExecutionSettingsRef.current;
        const selectedStrategies = getSelectedExecutionStrategies(strategiesRef.current, settings);
        const configuredStrategies = settings.mode === 'multiple'
            ? selectedStrategies
            : selectedStrategies.slice(0, 1);
        const strategyConfig = configsRef.current.strategy_builder;
        const enabledStrategies = configuredStrategies.filter(strategy => {
            if (settings.mode !== 'multiple') return true;
            if (strategyLegSessionsRef.current[strategy.id]?.isRunning === false) return false;
            if ((strategyNextEligibleAtRef.current[strategy.id] || 0) > Date.now()) return false;
            if (strategy.cooldownValue && strategy.cooldownValue > 0) {
                if (strategy.cooldownUnit === 'seconds' || strategy.cooldownUnit === 'minutes') {
                    const cooldownMs = strategy.cooldownUnit === 'minutes' ? strategy.cooldownValue * 60000 : strategy.cooldownValue * 1000;
                    const elapsed = Date.now() - (strategyLastTradeTimeRef.current[strategy.id] || 0);
                    if (elapsed < cooldownMs) return false;
                } else {
                    const cooldownRemaining = quoteRevisionRef.current - (strategyLastTradeTickRef.current[strategy.id] || 0);
                    if (cooldownRemaining < strategy.cooldownValue) return false;
                }
            }
            const openContracts = strategyOpenContractCountRef.current[strategy.id] || 0;
            const hasRoutedActions = strategy.conditionGroups.some(group => (group.tradeActions?.length || 0) > 1);
            return (
                openContracts === 0 ||
                (!hasRoutedActions && strategyConfig.tickSpeed === 'fast' && strategyConfig.mmType === 'none')
            );
        });
        if (!enabledStrategies.length) return null;
        const candidates: StrategySignalCandidate[] = [];
        const serverEpoch = common?.server_time?.unix() ?? Math.floor(Date.now() / 1000);
        const getCandles = async (granularity: number, requestedCount: number): Promise<StrategyCandle[]> => {
            const liveSymbol = manualSymbolRef.current || chart_store?.symbol || 'R_100';
            const cacheKey = `${liveSymbol}:${granularity}`;
            const nowMs = Date.now();
            let cached = candleCacheRef.current[cacheKey];
            if (!cached || cached.requestedCount < requestedCount || nowMs - cached.fetchedAt >= 1000) {
                try {
                    const response: any = await api_base?.api?.send({
                        ticks_history: liveSymbol,
                        end: 'latest',
                        style: 'candles',
                        count: requestedCount,
                        granularity,
                        adjust_start_time: 1,
                    });
                    if (response?.error || !Array.isArray(response?.candles)) return [];
                    cached = {
                        fetchedAt: nowMs,
                        requestedCount,
                        candles: response.candles.map((candle: any) => ({
                            epoch: Number(candle.epoch),
                            open: Number(candle.open),
                            close: Number(candle.close),
                            high: Number(candle.high),
                            low: Number(candle.low),
                        })),
                    };
                    candleCacheRef.current[cacheKey] = cached;
                } catch {
                    return [];
                }
            }
            return cached.candles;
        };

        for (const strategy of enabledStrategies) {
            const conditionSignals: StrategySignal[] = [];

            for (const group of strategy.conditionGroups) {
                for (const condition of group.conditions) {
                    if (!CANDLE_ANALYSIS_SOURCES.has(condition.source) && condition.source !== 'time' && condition.source !== 'streak') {
                        conditionSignals.push(evaluateStrategyCondition(
                            condition,
                            quotesRef.current,
                            decimalPlacesRef.current,
                        ));
                        continue;
                    }
                    if (condition.source === 'time' || condition.source === 'streak') {
                        conditionSignals.push(evaluateStrategyCondition(
                            condition,
                            quotesRef.current,
                            decimalPlacesRef.current,
                        ));
                        continue;
                    }
                    const granularity = getConditionGranularity(condition);
                    const candles = await getCandles(granularity, getConditionCandleCount(condition));
                    conditionSignals.push(evaluateCandleBackedCondition(condition, candles, quotesRef.current, serverEpoch));
                }
            }

            // Handle streak conditions with session context
            for (const group of strategy.conditionGroups) {
                for (let ci = 0; ci < group.conditions.length; ci++) {
                    const condition = group.conditions[ci];
                    if (condition.source === 'streak') {
                        const legSession = strategyLegSessionsRef.current[strategy.id];
                        const currentStreak = condition.streakType === 'win'
                            ? (legSession?.currentWinStreak ?? 0)
                            : condition.streakType === 'loss'
                                ? (legSession?.currentLossStreak ?? 0)
                                : (legSession?.totalTrades ?? 0);
                        const flatIndex = strategy.conditionGroups.slice(0, strategy.conditionGroups.indexOf(group))
                            .reduce((sum, g) => sum + g.conditions.length, 0) + ci;
                        if (flatIndex < conditionSignals.length) {
                            conditionSignals[flatIndex] = evaluateStreakCondition(condition, currentStreak);
                        }
                    }
                }
            }

            const allConditions = strategy.conditionGroups.flatMap(group => group.conditions);
            const externalConfirmations: Record<string, StrategySignal | undefined> = {};
            for (const condition of allConditions) {
                const requirement = getConfirmationRequirement(condition.confirmation!);
                if (!requirement) continue;
                externalConfirmations[condition.id] = evaluateExternalConfirmation(
                    condition.confirmation!,
                    await getCandles(requirement.granularity, requirement.count),
                    quotesRef.current,
                    serverEpoch,
                );
            }
            const groupEntrySignals: Record<string, StrategySignal | undefined> = {};
            for (let groupIndex = 0; groupIndex < strategy.conditionGroups.length; groupIndex++) {
                const group = strategy.conditionGroups[groupIndex];
                const entryPoint = group.entryPoint || (groupIndex === 0 ? strategy.entryPoint : undefined);
                if (!entryPoint?.enabled) continue;
                const entryCondition = entryPoint.condition;
                const entryRequirement = getConfirmationRequirement(entryPoint.confirmation);
                if (entryRequirement) {
                    externalConfirmations[entryCondition.id] = evaluateExternalConfirmation(
                        entryPoint.confirmation,
                        await getCandles(entryRequirement.granularity, entryRequirement.count),
                        quotesRef.current,
                        serverEpoch,
                    );
                }
                let entrySignal: StrategySignal = { matched: false, signalKey: '' };
                if (entryPoint.source === 'strike') {
                    const latestQuote = Number(quotesRef.current[quotesRef.current.length - 1]);
                    const target = entryPoint.strikeValue;
                    const matched = entryPoint.strikeOperator === 'equal'
                        ? latestQuote === target
                        : entryPoint.strikeOperator === 'below' ? latestQuote < target : latestQuote > target;
                    entrySignal = { matched, signalKey: matched ? `strike:${strategy.id}:${group.id}:${latestQuote}` : '' };
                } else if (CANDLE_ANALYSIS_SOURCES.has(entryCondition.source)) {
                    const granularity = getConditionGranularity(entryCondition);
                    entrySignal = evaluateCandleBackedCondition(
                        entryCondition,
                        await getCandles(granularity, getConditionCandleCount(entryCondition)),
                        quotesRef.current,
                        serverEpoch,
                    );
                } else if (entryCondition.source === 'streak') {
                    const legSession = strategyLegSessionsRef.current[strategy.id];
                    const currentStreak = entryCondition.streakType === 'win'
                        ? (legSession?.currentWinStreak ?? 0)
                        : entryCondition.streakType === 'loss'
                            ? (legSession?.currentLossStreak ?? 0)
                            : (legSession?.totalTrades ?? 0);
                    entrySignal = evaluateStreakCondition(entryCondition, currentStreak);
                } else {
                    entrySignal = evaluateStrategyCondition(entryCondition, quotesRef.current, decimalPlacesRef.current);
                }
                groupEntrySignals[group.id] = entrySignal;
            }
            const entrySignal = groupEntrySignals[strategy.conditionGroups[0]?.id]
                || { matched: false, signalKey: '' };
            const strategyWithoutEntryPoint: StrategyRule = {
                ...strategy,
                entryPoint: { ...strategy.entryPoint, enabled: false },
                conditionGroups: strategy.conditionGroups.map(group => ({
                    ...group,
                    entryPoint: group.entryPoint ? { ...group.entryPoint, enabled: false } : undefined,
                })),
            };
            const runtimeResult = advanceStrategyChainRuntime(
                strategyWithoutEntryPoint,
                conditionSignals,
                quotesRef.current,
                decimalPlacesRef.current,
                quoteRevisionRef.current,
                serverEpoch,
                strategyRuntimeRef.current[strategy.id],
                externalConfirmations,
                entrySignal,
                groupEntrySignals,
            );
            strategyRuntimeRef.current[strategy.id] = runtimeResult.state;
            let acceptedSignal = runtimeResult.signal;
            let signalOffset = 0;
            strategy.conditionGroups.forEach((group, groupIndex) => {
                const setupIsActive = conditionSignals[signalOffset]?.matched === true
                    || (runtimeResult.signal.matched && runtimeResult.triggeredGroupIndex === groupIndex);
                signalOffset += group.conditions.length;
                const latchKey = `${strategy.id}:${group.id}`;
                const latchResult = resolveStrategySignalLatch(
                    strategySignalLatchesRef.current[latchKey] === true,
                    setupIsActive,
                    runtimeResult.signal.matched && runtimeResult.triggeredGroupIndex === groupIndex,
                );
                if (latchResult.latched) strategySignalLatchesRef.current[latchKey] = true;
                else delete strategySignalLatchesRef.current[latchKey];
                if (
                    runtimeResult.signal.matched &&
                    runtimeResult.triggeredGroupIndex === groupIndex &&
                    !latchResult.accepted
                ) {
                    acceptedSignal = { matched: false, signalKey: '' };
                }
            });
            if (acceptedSignal.matched) strategyTriggeredGroupRef.current[strategy.id] = runtimeResult.triggeredGroupIndex;
            candidates.push({ strategy, signal: acceptedSignal });
        }

        const resolution = resolveFreshStrategySignals(candidates, lastStrategySignalRef.current);
        lastStrategySignalRef.current = resolution.consumedSignals;
        pendingStrategySignalsRef.current.push(...resolution.pending);
        return resolution.triggered;
    }, [common]);

    const requestStrategyScannerRestart = useCallback(() => {
        const nextGeneration = strategyScannerGenerationRef.current + 1;
        strategyScannerGenerationRef.current = nextGeneration;
        setStrategyScannerGeneration(nextGeneration);
    }, []);

    const executeHedgeTrade = useCallback(async (symbol: string, signalKey: string, generation: number) => {
        const ct: DigitContractType = 'strategy_builder';
        const runContext = runContextRef.current[ct];
        if (!runContext || !isRunActive(ct, generation, runContext.id)) return;
        const runId = runContext.id;
        const releasePurchaseOwnership = () => {
            if (purchaseInFlightRunIdRef.current[ct] !== runId) return;
            purchaseInFlightRunIdRef.current[ct] = null;
            purchaseInFlightRef.current[ct] = false;
        };
        const releaseHedgeOwnership = () => {
            if (hedgeBatchRunIdRef.current !== runId) return;
            hedgeBatchRunIdRef.current = null;
            hedgeBatchInFlightRef.current = false;
        };
        const config = configsRef.current[ct];
        const selectedStrategies = getSelectedExecutionStrategies(strategiesRef.current, strategyExecutionSettingsRef.current);
        const compatibilityError = getHedgeCompatibilityError(selectedStrategies);
        if (compatibilityError) {
            emitError(`Hedging not started: ${compatibilityError}`);
            activeStrategyIdsRef.current.clear();
            return;
        }
        if (hedgeBatchInFlightRef.current || purchaseInFlightRef.current[ct] || sessionsRef.current[ct].isWaitingForSettlement) return;

        const executionKey = `hedge:${selectedStrategies.map(strategy => strategy.id).join(',')}:${signalKey}`;
        if (executedStrategySignalsRef.current.has(executionKey)) return;
        executedStrategySignalsRef.current.add(executionKey);
        if (executedStrategySignalsRef.current.size > 500) {
            const oldestKey = executedStrategySignalsRef.current.values().next().value;
            if (oldestKey) executedStrategySignalsRef.current.delete(oldestKey);
        }

        hedgeBatchInFlightRef.current = true;
        hedgeBatchRunIdRef.current = runId;
        purchaseInFlightRef.current[ct] = true;
        purchaseInFlightRunIdRef.current[ct] = runId;
        const liveBalance = parseFloat(client.balance) || 0;
        if (!Object.keys(strategyLegSessionsRef.current).length) {
            strategyLegSessionsRef.current = createStrategyLegSessions(selectedStrategies, config, liveBalance);
        }
        const params = selectedStrategies.map(strategy => {
            const pathAction = strategy.conditionGroups[0]?.tradeActions?.[0]
                || strategy.conditionGroups[0]?.actionOverride;
            const effectiveAction = pathAction?.action ?? strategy.action;
            const effectiveBarrier = pathAction?.actionValue ?? strategy.actionValue;
            const effectiveBarrierMode = pathAction?.actionBarrierMode ?? strategy.actionBarrierMode;
            const effectiveBarrierRank = pathAction?.actionBarrierRank ?? strategy.actionBarrierRank;
            const effectiveBarrierLookback = pathAction?.actionBarrierLookback ?? strategy.actionBarrierLookback;
            const effectiveDuration = pathAction?.actionDuration ?? strategy.actionDuration;
            const effectiveDurationUnit = pathAction?.actionDurationUnit ?? strategy.actionDurationUnit;
            const contractType = getDerivContractType(effectiveAction);
            const legSession = strategyLegSessionsRef.current[strategy.id] || DEFAULT_SESSION;
            const stake = config.stakeMode === 'percentage' && config.mmType === 'none'
                ? calculateNextStake(config, legSession, liveBalance)
                : legSession.currentStake;
            let hedgeBarrier = effectiveBarrier;
            let rankedResolved = false;
            if (effectiveBarrierMode === 'ranked') {
                try {
                    const ranked = getRankedDigitsFromDigits(digitsRef.current, effectiveBarrierLookback || 1000, effectiveBarrierRank || 'most_1');
                    if (ranked?.length && typeof ranked[0] === 'number') { hedgeBarrier = ranked[0]; rankedResolved = true; }
                } catch { /* fallback */ }
            }
            return {
                symbol,
                currency: currentCurrency,
                stake,
                contractType,
                barrier: ['DIGITOVER', 'DIGITUNDER', 'DIGITMATCH', 'DIGITDIFF'].includes(contractType)
                    ? hedgeBarrier
                    : undefined,
                duration: effectiveDuration,
                durationUnit: effectiveDurationUnit,
                rankedResolved,
            };
        });

        const results = await purchaseDigitContractsBatch(params, {
            shouldContinue: () => isRunActive(ct, generation, runId),
            signal: runContext.controller.signal,
        });
        releasePurchaseOwnership();
        activeStrategyIdsRef.current.clear();
        if (!isRunActive(ct, generation, runId)) {
            releaseHedgeOwnership();
            return;
        }

        const successfulLegs = results
            .map((result, index) => ({ result, strategy: selectedStrategies[index], params: params[index] }))
            .filter(leg => !leg.result.error && leg.result.contract_id);
        if (!successfulLegs.length) {
            releaseHedgeOwnership();
            runningLoopRef.current[ct] = false;
            const stopped = { ...sessionsRef.current[ct], isRunning: false, isWaitingForSettlement: false };
            sessionsRef.current = { ...sessionsRef.current, [ct]: stopped };
            updateSession(ct, stopped);
            emitError(`Hedge purchase failed: ${results.find(result => result.error)?.error || 'No contracts were purchased.'}`);
            try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); } catch { /* non-critical */ }
            return;
        }

        if (successfulLegs.length !== selectedStrategies.length) {
            runningLoopRef.current[ct] = false;
            emitError('Hedging warning: only part of the selected hedge was purchased. New entries were stopped; review the open contracts in Transactions.');
        }
        const buyTimes = new Set(successfulLegs.map(leg => leg.result.buy_time).filter(Boolean));
        if (buyTimes.size > 1) {
            runningLoopRef.current[ct] = false;
            emitError('Hedging timing warning: the provider acknowledged hedge legs at different entry times. New entries were stopped.');
        }

        const firstLeg = successfulLegs[0];
        try { run_panel?.setHasOpenContract(true); } catch { /* non-critical */ }
        activeContractRef.current[ct] = {
            expiryEpoch: firstLeg.result.buy_time
                ? computeExpiryEpoch(firstLeg.result.buy_time, firstLeg.params.duration, firstLeg.params.durationUnit)
                : null,
            isTicks: firstLeg.params.durationUnit === 't',
        };
        const waitingSession = { ...sessionsRef.current[ct], isWaitingForSettlement: true };
        sessionsRef.current = { ...sessionsRef.current, [ct]: waitingSession };
        updateSession(ct, waitingSession);

        const marketName = (api_base?.active_symbols as any[])?.find((market: any) => market.symbol === symbol)?.display_name || symbol;
        successfulLegs.forEach(({ result, strategy, params: legParams }) => {
            const predictionLabel = strategy.action.charAt(0).toUpperCase() + strategy.action.slice(1).replace(/_/g, ' ');
            const isRanked = strategy.actionBarrierMode === 'ranked' && (legParams as any).rankedResolved;
            const rankedNote = isRanked
                ? (() => {
                    const label = PERCENTAGE_RANK_OPTIONS.find(o => o.value === strategy.actionBarrierRank)?.label || strategy.actionBarrierRank || '';
                    return ` (${label}, ${strategy.actionBarrierLookback || 1000} ticks)`;
                })()
                : '';
            const barrierLabel = legParams.barrier === undefined ? '' : ` ${isRanked ? 'ranked digit' : 'barrier'} ${legParams.barrier}${rankedNote}`;
            const longcode = `${predictionLabel}${barrierLabel} on ${marketName} - synchronized hedge`;
            setStrategyJournal(current => [{
                contractId: String(result.contract_id),
                openedAt: new Date().toISOString(),
                settledAt: null,
                strategy: describeStrategy(strategy),
                market: marketName,
                stake: legParams.stake,
                status: 'open',
                profit: null,
            }, ...current].slice(0, 200));
            emitToJournal(LogTypes.PURCHASE, { longcode, transaction_id: result.transaction_ids?.buy });
            emitContract({
                contract_id: result.contract_id,
                id: result.contract_id,
                accountID: client.loginid,
                contract_type: legParams.contractType,
                shortcode: legParams.contractType,
                longcode,
                underlying_symbol: symbol,
                display_name: marketName,
                purchase_time: result.buy_time,
                date_start: result.buy_time,
                date_expiry: result.buy_time
                    ? computeExpiryEpoch(result.buy_time, legParams.duration, legParams.durationUnit)
                    : undefined,
                tick_count: legParams.durationUnit === 't' ? legParams.duration : undefined,
                is_sold: 0,
                status: 'open',
                buy_price: result.buy_price,
                payout: result.payout,
                profit: 0,
                currency: currentCurrency,
                transaction_ids: result.transaction_ids
                    ? { buy: result.transaction_ids.buy }
                    : undefined,
            });
        });

        const settledProfits: Record<string, number> = {};
        const settledContracts: Record<string, Record<string, unknown> | null> = {};
        const finishBatch = () => {
            if (Object.keys(settledProfits).length !== successfulLegs.length) return;
            releaseHedgeOwnership();
            if (!isRunActive(ct, generation, runId)) return;
            const balance = parseFloat(client.balance) || 0;
            const hedgeUpdate = applyHedgeBatchResults(
                settledProfits,
                configsRef.current[ct],
                strategyLegSessionsRef.current,
                hedgeCyclePnlRef.current,
                balance,
            );
            strategyLegSessionsRef.current = hedgeUpdate.legSessions;
            hedgeCyclePnlRef.current = hedgeUpdate.cyclePnl;

            const riskConfig: ContractTypeConfig = { ...configsRef.current[ct], mmType: 'none', activationTrigger: null };
            let aggregate = sessionsRef.current[ct];
            let stopReason: string | null = null;
            Object.values(settledProfits).forEach(profit => {
                if (stopReason) return;
                const processed = processTradeResult(profit, riskConfig, aggregate);
                aggregate = processed.session;
                if (processed.shouldStop) stopReason = processed.stopReason;
            });
            aggregate.currentStake = Object.values(hedgeUpdate.legSessions).reduce((total, leg) => total + leg.currentStake, 0);
            aggregate.isWaitingForSettlement = false;
            aggregate.isRunning = runningLoopRef.current[ct] && !stopReason;
            sessionsRef.current = { ...sessionsRef.current, [ct]: aggregate };
            setSessions(previous => ({ ...previous, [ct]: aggregate }));
            // Track cooldown ticks and time for each hedge leg
            for (const strategyId of Object.keys(settledProfits)) {
                strategyLastTradeTickRef.current[strategyId] = quoteRevisionRef.current;
                strategyLastTradeTimeRef.current[strategyId] = Date.now();
            }
            activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };

            const starts = new Set(Object.values(settledContracts)
                .map(contract => contract?.entry_tick_time ?? contract?.date_start)
                .filter(Boolean));
            const expiries = new Set(Object.values(settledContracts)
                .map(contract => contract?.exit_tick_time ?? contract?.date_expiry)
                .filter(Boolean));
            if (starts.size > 1 || expiries.size > 1) {
                emitError('Hedging timing warning: settled legs did not report identical entry and exit timestamps. New entries were stopped.');
                runningLoopRef.current[ct] = false;
                aggregate.isRunning = false;
            }
            if (stopReason) {
                runningLoopRef.current[ct] = false;
                emitError(`Digit Lab: ${stopReason} - Final PnL: ${aggregate.sessionPnl >= 0 ? '+' : ''}${aggregate.sessionPnl.toFixed(2)}`);
            }
            if (!runningLoopRef.current[ct]) {
                try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); } catch { /* non-critical */ }
                return;
            }
            const speed = configsRef.current[ct].tickSpeed;
            if (speed !== 'fast') scheduleTrade(ct, generation, getTickDelay(speed));
        };

        successfulLegs.forEach(({ result, strategy, params: legParams }) => {
            let unsubscribe = () => undefined;
            const subscription = subscribeToContractSettlement(
                result.contract_id,
                (profit, settledContract) => {
                    strategySettlementUnsubsRef.current.delete(unsubscribe);
                    if (!isRunActive(ct, generation, runId)) return;
                    settledProfits[strategy.id] = profit;
                    settledContracts[strategy.id] = settledContract;
                    const isWin = profit > 0;
                    playSettlementSound(profit, settlementSoundsEnabledRef.current);
                    if (settledContract) {
                        emitContract({
                            ...settledContract,
                            id: (settledContract as any).contract_id,
                            accountID: client.loginid,
                            contract_type: legParams.contractType,
                            shortcode: legParams.contractType,
                            underlying_symbol: symbol,
                            display_name: marketName,
                            currency: currentCurrency,
                            is_sold: true,
                            is_completed: true,
                            buy_price: result.buy_price,
                            payout: result.payout,
                            profit,
                            transaction_ids: result.transaction_ids
                                ? { ...(settledContract as any).transaction_ids, buy: result.transaction_ids.buy }
                                : (settledContract as any).transaction_ids,
                        });
                    }
                    emitToJournal(isWin ? LogTypes.PROFIT : LogTypes.LOST, { currency: currentCurrency, profit });
                    emitContractStatus({ id: result.contract_id, data: 3 });
                    setStrategyJournal(current => current.map(entry => entry.contractId === String(result.contract_id)
                        ? { ...entry, settledAt: new Date().toISOString(), status: isWin ? 'won' : 'lost', profit }
                        : entry));
                    // ── Chained action: advance state after hedge settlement ──
                    finishBatch();
                },
                legParams.durationUnit !== 't' ? 5000 : getSettlementPollInterval(config.tickSpeed),
            );
            unsubscribe = subscription.unsubscribe;
            strategySettlementUnsubsRef.current.add(unsubscribe);
        });
    }, [client.balance, client.loginid, currentCurrency, isRunActive, run_panel, scheduleTrade, updateSession]);

    // ── Chained action: evaluate activation rules, advance state ──
    // ── Chained action: apply escape route after chain step settles ──
    const resetPrimaryStrategyAnalysis = useCallback((strategyId: string) => {
        delete strategyRuntimeRef.current[strategyId];
        delete lastStrategySignalRef.current[strategyId];
        delete strategyTriggeredGroupRef.current[strategyId];
        pendingStrategySignalsRef.current = pendingStrategySignalsRef.current
            .filter(candidate => candidate.strategy.id !== strategyId);
        autoStrategyResultsRef.current = autoStrategyResultsRef.current
            .filter(result => result.strategy.id !== strategyId);
        activeStrategyIdsRef.current.delete(strategyId);
        executedStrategySignalsRef.current = new Set(
            Array.from(executedStrategySignalsRef.current)
                .filter(key => !key.startsWith(`${strategyId}:`)),
        );
        Object.keys(strategySignalLatchesRef.current)
            .filter(key => key.startsWith(`${strategyId}:`))
            .forEach(key => delete strategySignalLatchesRef.current[key]);
        if (continuousStrategyExecutionRef.current?.strategy.id === strategyId) {
            continuousStrategyExecutionRef.current = null;
        }
        continuousExecutionReadyRef.current.strategy_builder = false;
        strategyResolutionInFlightRef.current = false;
        if (configsRef.current.strategy_builder.strategyAutoMarkets) {
            requestStrategyScannerRestart();
        }
    }, [requestStrategyScannerRestart]);

    const resolvePathActionResult = useCallback((
        strategyId: string,
        groupId: string,
        actionIndex: number,
        isWin: boolean,
        symbol: string,
    ) => {
        const strategy = strategiesRef.current.find(candidate => candidate.id === strategyId);
        const group = strategy?.conditionGroups.find(candidate => candidate.id === groupId);
        const actions = group?.tradeActions || [];
        if (!strategy || !group || !actions.length) return;

        const stateKey = `${strategyId}:${groupId}`;
        const transition = advanceStrategyPathAction(
            actions,
            strategyPathActionStateRef.current[stateKey],
            actionIndex,
            isWin,
            symbol,
            configsRef.current.strategy_builder.executionMode,
        );
        transition.state.groupId = groupId;
        strategyPathActionStateRef.current[stateKey] = transition.state;
        if (transition.requiresConditionCheck) {
            resetPrimaryStrategyAnalysis(strategyId);
        }
        return transition;
    }, [resetPrimaryStrategyAnalysis]);

    // ── Fire a single trade (uses refs to avoid stale closures) ──
    const evaluateFixedEntryPoint = useCallback(async (
        ct: DigitContractType,
        symbol: string,
        config: ContractTypeConfig,
    ): Promise<boolean> => {
        if (ct === 'strategy_builder' || ct === 'high_low_tick' || !config.entryPoint.enabled) return true;
        const entry = config.entryPoint;
        const numericQuotes = quotesRef.current.map(Number).filter(Number.isFinite);
        const latestQuote = numericQuotes[numericQuotes.length - 1];
        const liveDigits = digitsRef.current.length
            ? digitsRef.current
            : numericQuotes.map(quote => extractRawDigit(quote, decimalPlacesRef.current ?? 2));
        const latestDigit = liveDigits[liveDigits.length - 1] ?? null;
        const revision = quoteRevisionRef.current;
        let matched = false;

        if (ct === 'even_odd') {
            const parityTrigger = resolveParityEntryTrigger(entry, config.prediction);
            const expectedParity = parityTrigger === 'odd' ? 1 : 0;
            const count = Math.max(1, entry.digitCount || 1);
            const sample = liveDigits.slice(-count);
            matched = sample.length === count && sample.every(digit => Math.abs(digit % 2) === expectedParity);
        } else if (entry.source === 'digits' || entry.source === 'percentage') {
            if (latestDigit !== null) {
                if (entry.source === 'percentage' || entry.digitTrigger.startsWith('most_') || entry.digitTrigger.startsWith('least_')) {
                    const rank = entry.source === 'percentage' && !entry.digitTrigger.includes('_') ? 'most_1' : entry.digitTrigger;
                    const ranked = getRankedDigitsFromDigits(digitsRef.current, entry.lookback, rank as PercentageRank);
                    matched = ranked?.[0] === latestDigit;
                } else if (entry.digitTrigger === 'barrier_count') {
                    matched = checkBarrierCountCondition(liveDigits, {
                        required: entry.barrierCountRequired,
                        matchMode: entry.barrierCountMode,
                        direction: entry.barrierCountDirection,
                        barrier: entry.barrierDigit,
                    }).matched;
                } else {
                    matched = entry.digitTrigger === 'exact' ? latestDigit === entry.digitValue
                        : entry.digitTrigger === 'even' ? latestDigit % 2 === 0
                            : entry.digitTrigger === 'odd' ? latestDigit % 2 !== 0
                                : false;
                }
            }
        } else if (entry.source === 'movements') {
            const count = Math.max(1, entry.movementCount);
            const sample = numericQuotes.slice(-(count + 1));
            const direction = entry.movementDirection;
            matched = sample.length === count + 1 && sample.slice(1).every((quote, index) =>
                direction === 'rise' ? quote > sample[index] : quote < sample[index],
            );
        } else if (entry.source === 'candles' && api_base?.api) {
            const granularity = getCandleTimeframeSeconds(entry.candleTimeframe, entry.candleTimeframeUnit);
            try {
                const response: any = await api_base.api.send({
                    ticks_history: symbol,
                    end: 'latest',
                    style: 'candles',
                    count: Math.max(2, entry.candleCount + 1),
                    granularity,
                    adjust_start_time: 1,
                });
                const now = common?.server_time?.unix() ?? Math.floor(Date.now() / 1000);
                const closed = (Array.isArray(response?.candles) ? response.candles : [])
                    .filter((candle: any) => Number(candle.epoch) + granularity <= now)
                    .slice(-Math.max(1, entry.candleCount));
                const direction = entry.candleDirection;
                matched = closed.length === Math.max(1, entry.candleCount) && closed.every((candle: any) =>
                    direction === 'bullish' ? Number(candle.close) > Number(candle.open) : Number(candle.close) < Number(candle.open),
                );
            } catch { matched = false; }
        }

        if (entry.mode === 'manual') {
            if (!matched || fixedEntryManualRevisionRef.current[ct] === revision) return false;
            fixedEntryManualRevisionRef.current[ct] = revision;
            return true;
        }

        const isFavourable = (digit: number, previousQuote: number, quote: number): boolean => {
            switch (config.prediction) {
                case 'over': return digit > barrierRef.current;
                case 'under': return digit < barrierRef.current;
                case 'matches': return digit === barrierRef.current;
                case 'differs': return digit !== barrierRef.current;
                case 'even': return digit % 2 === 0;
                case 'odd': return digit % 2 !== 0;
                case 'rise':
                case 'only_ups': return quote > previousQuote;
                case 'fall':
                case 'only_downs': return quote < previousQuote;
                default: return false;
            }
        };
        const parityContext = (digits: number[]): string | null => {
            if (!digits.length) return null;
            const parity = Math.abs(digits[digits.length - 1] % 2);
            let streak = 1;
            for (let index = digits.length - 2; index >= 0 && streak < 20; index -= 1) {
                if (Math.abs(digits[index] % 2) !== parity) break;
                streak += 1;
            }
            return `parity:${parity}:${streak}`;
        };
        const movementContext = (prices: number[]): string | null => {
            if (prices.length < 2) return null;
            const lastDirection = prices[prices.length - 1] > prices[prices.length - 2] ? 'rise'
                : prices[prices.length - 1] < prices[prices.length - 2] ? 'fall'
                    : 'flat';
            if (lastDirection === 'flat') return null;
            let streak = 1;
            for (let index = prices.length - 2; index > 0 && streak < 20; index -= 1) {
                const direction = prices[index] > prices[index - 1] ? 'rise'
                    : prices[index] < prices[index - 1] ? 'fall'
                        : 'flat';
                if (direction !== lastDirection) break;
                streak += 1;
            }
            return `movement:${lastDirection}:${streak}`;
        };
        const contextFor = (digits: number[], prices: number[]): string | null => {
            if (ct === 'over_under' || ct === 'matches_differs') {
                return digits.length ? `digit:${digits[digits.length - 1]}` : null;
            }
            if (ct === 'even_odd') return parityContext(digits);
            return movementContext(prices);
        };

        const now = common?.server_time?.unix() ?? Math.floor(Date.now() / 1000);
        const existing = fixedEntrySmartStateRef.current[ct];
        const state = !existing || existing.symbol !== symbol ? {
            symbol,
            startedAt: now,
            lastRevision: -1,
            previousContext: null,
            transitions: {},
            armedContext: null,
        } : existing;
        if (state.lastRevision === revision) return false;

        const currentContext = contextFor(liveDigits, numericQuotes);
        if (state.armedContext && currentContext === state.armedContext) {
            delete fixedEntrySmartStateRef.current[ct];
            return true;
        }
        state.lastRevision = revision;

        const priorDigits = liveDigits.slice(0, -1);
        const priorQuotes = numericQuotes.slice(0, -1);
        const precedingContext = contextFor(priorDigits, priorQuotes);
        if (precedingContext && latestDigit !== null && numericQuotes.length >= 2) {
            const transition = state.transitions[precedingContext] || { favourable: 0, total: 0 };
            transition.total += 1;
            if (isFavourable(latestDigit, numericQuotes[numericQuotes.length - 2], latestQuote)) {
                transition.favourable += 1;
            }
            state.transitions[precedingContext] = transition;
        }
        state.previousContext = currentContext;

        if (now - state.startedAt >= Math.max(5, entry.analysisWindowSeconds)) {
            const candidates = Object.entries(state.transitions)
                .filter(([, sample]) => sample.total >= 2 && sample.favourable > 0)
                .sort((left, right) => {
                    const leftScore = (left[1].favourable + 1) / (left[1].total + 2);
                    const rightScore = (right[1].favourable + 1) / (right[1].total + 2);
                    return rightScore - leftScore || right[1].total - left[1].total;
                });
            state.armedContext = candidates[0]?.[0] || null;
            state.startedAt = now;
            state.transitions = {};
        }
        fixedEntrySmartStateRef.current[ct] = state;
        return false;
    }, [common]);

    // ── Ignore Losing Market — OUP cycle-end hook.
    // Called from the OUP settlement block at every natural cycle-end
    // (Risk Full Recovery deactivation OR `shouldEndCycle` branch). Does
    // TWO things atomically:
    //
    //   1. BLOCK the market that just completed its cycle IF:
    //        - The feature toggle (`oupIgnoreLosingMarket`) is ON, AND
    //        - NORMAL mode     : `recoveryWasActive === true`
    //          (Risk Full Recovery activated for this cycle).
    //        - AGGRESSIVE mode : `cycleHadLoss === true`
    //          (any trade in the cycle was a loss).
    //
    //      The market gets `oupIgnoreLosingMarketCycles` cycles
    //      (default 3, editable) before it becomes eligible for arming
    //      again.
    //
    //   2. DECREMENT the remaining-cycles counter of EVERY OTHER
    //      blocked market by 1 — because "one complete cycle = analysis
    //      → execution → back to analysis" just completed for the bot.
    //      When a market's counter hits 0 it is unblocked and removed
    //      from the map.
    //
    // Per-cycle individual tracking (user-requested fix):
    //   - The just-completed market is preserved at its NEW (full)
    //     count ONLY when it was (re-)blocked this cycle. This is the
    //     "reset on re-block" rule.
    //   - If the just-completed market was already blocked from a
    //     previous cycle AND it was NOT re-blocked this cycle (e.g. its
    //     own cycle ended in a win), its counter DOES tick down by 1 —
    //     exactly like every other blocked market. This guarantees no
    //     blocked market's counter ever gets "stuck" just because it
    //     happened to be the just-completed market.
    //   - Every other blocked market always ticks down by 1 on every
    //     cycle end, individually and independently.
    //
    // Notes:
    //   - The hook does NOT interrupt live execution. The block is
    //     only consulted by the arming/selection paths
    //     (selectOupScannerMarket, the auto-execute effect, the
    //     live-drift replacement lookup).
    //   - A market currently armed is allowed to finish its cycle.
    //     The block applies to the NEXT arming decision.
    //   - `lossCount` is `newSession.losses` (the TOTAL number of
    //     losses in the cycle). NORMAL mode blocks after 2 losses
    //     (i.e., the default MM failed to recover on the first loss
    //     AND the second trade also lost — so 2 consecutive losses),
    //     NOT just because the Risk Full Recovery MM was used. This
    //     matches the user's spec: "becomes active only after 2 losses
    //     in normal mode but not just because the risk full recovery
    //     mm was used." AGGRESSIVE mode blocks after 1 loss (any
    //     loss in the cycle), per the user's spec: "in aggressive
    //     mode it can block the market with even a single loss from
    //     the first mm system."
    //   - The hook is a no-op when the toggle is OFF (the toggle-
    //     reset watcher clears the map).
    const handleOupCycleEnd = useCallback((symbol: string, lossCount: number) => {
        const cfg = configsRef.current.advanced_over_under_pro;
        if (!cfg.oupIgnoreLosingMarket) return;

        // ── 1. Block the just-completed market when applicable.
        //   - NORMAL mode: block iff the cycle had 2 or more losses
        //     (lossCount >= 2). This means the default MM failed to
        //     recover on the first loss AND the second trade also
        //     lost — so 2 consecutive losses. NOT just because Risk
        //     Full Recovery was used.
        //   - AGGRESSIVE mode: block iff ANY trade in the cycle was a
        //     loss (lossCount >= 1). This covers both recovery-led
        //     cycles AND default-MM-recovered cycles (loss in run N,
        //     win in run N+1, PnL positive).
        const aggressive = cfg.oupIgnoreLosingMarketMode === 'aggressive';
        const shouldBlock = aggressive ? lossCount >= 1 : lossCount >= 2;
        if (shouldBlock) {
            const cycles = Math.max(1, Math.round(cfg.oupIgnoreLosingMarketCycles));
            oupIgnoredMarketsRef.current.set(symbol, {
                remaining: cycles,
                aggressive,
            });
        }

        // ── 2. Decrement counters of every blocked market individually.
        // The just-completed market is preserved at its NEW (full)
        // count ONLY when it was (re-)blocked this cycle (shouldBlock).
        // Otherwise — including the case where it was already blocked
        // from a previous cycle but was NOT re-blocked this cycle — it
        // ticks down by 1 exactly like every other blocked market.
        // This guarantees each blocked market's counter is individually
        // tracked and ticks down on every cycle end, never getting
        // "stuck" because it happened to be the just-completed market.
        const decremented = new Map<string, OupIgnoredMarketState>();
        oupIgnoredMarketsRef.current.forEach((state, sym) => {
            if (sym === symbol && shouldBlock) {
                // Just-completed market was (re-)blocked this cycle:
                // preserve the new (full) count set above.
                decremented.set(sym, state);
                return;
            }
            // Every other blocked market (and the just-completed
            // market if it was NOT re-blocked) ticks down by 1.
            const nextRemaining = state.remaining - 1;
            if (nextRemaining > 0) {
                decremented.set(sym, { ...state, remaining: nextRemaining });
            }
            // else: drop from map → market is unblocked.
        });
        oupIgnoredMarketsRef.current = decremented;
        syncOupIgnoredBadgeState();
    }, [syncOupIgnoredBadgeState]);

    const fireTrade = useCallback(async (ct: DigitContractType, generation = runGenerationRef.current[ct]) => {
        const runContext = runContextRef.current[ct];
        if (!runContext || !isRunActive(ct, generation, runContext.id)) return;
        const runId = runContext.id;
        const config = configsRef.current[ct];
        const session = sessionsRef.current[ct];
        let currentBarrier = barrierRef.current;
        // Prefer manualSymbolRef (immune to updateSymbol() clobber) then
        // selectedMarketSymbolRef, then live store value. Auto-market modes
        // override tradeSymbol later via resolved.symbol.
        let tradeSymbol = manualSymbolRef.current || selectedMarketSymbolRef.current || chart_store?.symbol || 'R_100';
        let prediction = config.prediction;
        let tradeDuration = config.purchaseDuration;
        let rankedBarrierResolved = false;
        let tradeDurationUnit = config.durationUnit;
        let triggeredStrategy: StrategyRule | null = null;
        let triggeredStrategySignalKey = '';
        let triggeredGroupId = '';
        let triggeredActionIndex = 0;
        const isFast = config.tickSpeed === 'fast';
        const isContinuous = isContinuousExecutionMode(config.executionMode);
        const isRecoveryAnalysis = config.executionMode === 'continuous_recovery_analysis';
        const isMultipleStrategies = ct === 'strategy_builder' && strategyExecutionSettingsRef.current.mode === 'multiple';
        const hasRoutedStrategyActions = ct === 'strategy_builder' && getSelectedExecutionStrategies(
            strategiesRef.current,
            strategyExecutionSettingsRef.current,
        ).some(strategy => strategy.conditionGroups.some(group => (group.tradeActions?.length || 0) > 1));
        const canOverlapContracts = ct === 'matches_tool' || ct === 'over_under_tool' || ct === 'even_odd_tool' || ct === 'differs_tool' || ct === 'advanced_over_under_pro'
            ? false
            : ct === 'strategy_builder'
                ? isMultipleStrategies || (
                isContinuous &&
                !hasRoutedStrategyActions &&
                canOpenBeforeSettlement(config.tickSpeed, config.mmType)
            )
                : canOpenBeforeSettlement(config.tickSpeed, config.mmType);
        let strategyResolutionReserved = false;

        const releaseStrategyReservation = () => {
            strategyResolutionInFlightRef.current = false;
            strategyResolutionReserved = false;
            if (triggeredStrategy) activeStrategyIdsRef.current.delete(triggeredStrategy.id);
        };

        // Guard: check runningLoopRef (immediate) — the authoritative stop signal
        if (!hasExecutionPrediction(ct, config) || !isRunActive(ct, generation, runId)) return;

        if (!tradeSymbol && !(ct === 'strategy_builder' && config.strategyAutoMarkets)) {
            emitError('Trading Lab is waiting for a selected market. Choose a market and start again.');
            if (!isFast) scheduleTrade(ct, generation, 250);
            return;
        }

        if (ct === 'over_under_tool') {
            if (config.overUnderAutoPurchase) {
                const plan = overUnderExecutionPlanRef.current;
                if (!plan) return;
                const scannerData = overUnderScannerDataRef.current[plan.decision.symbol];
                if (
                    !scannerData ||
                    !overUnderLockedResultRef.current ||
                    !canExecuteOverUnderDecision(
                        plan.decision,
                        overUnderAutomationRef.current,
                        scannerData.snapshot,
                        config.overUnderAutoBarriers,
                        {
                            autoScan: config.overUnderAutoScan,
                            autoPurchase: config.overUnderAutoPurchase,
                            startActive: isRunActive(ct, generation, runId),
                            cycleOpen:
                                (config.takeProfit <= 0 || session.sessionPnl < config.takeProfit) &&
                                (config.stopLoss <= 0 || session.sessionPnl > -config.stopLoss),
                            feedCurrent: scannerData.snapshot.ready,
                            orderInFlight: purchaseInFlightRef.current[ct],
                            lockedSymbol: overUnderLockedResultRef.current?.symbol || null,
                            lockedSide: overUnderLockedResultRef.current?.side || null,
                        }
                    )
                ) {
                    overUnderExecutionPlanRef.current = null;
                    overUnderLockedResultRef.current = null;
                    overUnderAutomationByMarketRef.current = {};
                    overUnderAutomationRef.current = createOverUnderAutomationState('INVALIDATED');
                    setOverUnderLockedResult(null);
                    setOverUnderAutomationPhase('INVALIDATED');
                    return;
                }
                tradeSymbol = plan.decision.symbol;
                prediction = plan.decision.prediction;
                currentBarrier = plan.decision.barrier;
                const marketMetadata = (
                    api_base.active_symbols as Array<Record<string, unknown>> | undefined
                )?.find(market => market.symbol === plan.decision.symbol);
                if (!marketMetadata) {
                    overUnderScannerCleanupRef.current();
                    overUnderScannerCleanupRef.current = () => {};
                    overUnderExecutionPlanRef.current = null;
                    overUnderLockedResultRef.current = null;
                    overUnderAutomationByMarketRef.current = {};
                    overUnderAutomationRef.current = createOverUnderAutomationState('INVALIDATED');
                    setOverUnderScannerResults([]);
                    setOverUnderScannerSelection(null);
                    setOverUnderConnectionRevision(revision => revision + 1);
                    setOverUnderLockedResult(null);
                    setOverUnderAutomationPhase('INVALIDATED');
                    return;
                }
                const automaticDuration = getOverUnderAutoDuration(marketMetadata, config.overUnderAutoDurations);
                if (automaticDuration === null) {
                    overUnderExecutionPlanRef.current = null;
                    overUnderLockedResultRef.current = null;
                    overUnderAutomationByMarketRef.current = {};
                    overUnderAutomationRef.current = createOverUnderAutomationState('INVALIDATED');
                    setOverUnderLockedResult(null);
                    setOverUnderAutomationPhase('INVALIDATED');
                    return;
                }
                tradeDuration = automaticDuration;
                tradeDurationUnit = 't';
                overUnderExecutionPlanRef.current = null;
            } else {
                currentBarrier = config.overUnderManualBarrier;
                tradeDuration = config.purchaseDuration;
                tradeDurationUnit = config.durationUnit;
            }
        }

        if (ct === 'even_odd_tool') {
            if (config.evenOddAutoPurchase) {
                const plan = evenOddExecutionPlanRef.current;
                if (!plan) return;
                const scannerData = evenOddScannerDataRef.current[plan.decision.symbol];
                if (
                    !scannerData ||
                    !evenOddLockedResultRef.current ||
                    !canExecuteEvenOddDecision(
                        plan.decision,
                        evenOddAutomationRef.current,
                        scannerData.snapshot,
                        {
                            autoScan: config.evenOddAutoScan,
                            autoPurchase: config.evenOddAutoPurchase,
                            startActive: isRunActive(ct, generation, runId),
                            cycleOpen:
                                (config.takeProfit <= 0 || session.sessionPnl < config.takeProfit) &&
                                (config.stopLoss <= 0 || session.sessionPnl > -config.stopLoss),
                            feedCurrent: scannerData.snapshot.ready,
                            orderInFlight: purchaseInFlightRef.current[ct],
                            lockedSymbol: evenOddLockedResultRef.current?.symbol || null,
                            lockedSide: evenOddLockedResultRef.current?.side || null,
                        }
                    )
                ) {
                    evenOddExecutionPlanRef.current = null;
                    evenOddLockedResultRef.current = null;
                    evenOddAutomationByMarketRef.current = {};
                    evenOddAutomationRef.current = createEvenOddAutomationState('INVALIDATED');
                    evenOddExecutionCandidatesRef.current = [];
                    setEvenOddLockedResult(null);
                    setEvenOddAutomationPhase('INVALIDATED');
                    return;
                }
                tradeSymbol = plan.decision.symbol;
                prediction = plan.decision.prediction;
                const marketMetadata = (
                    api_base.active_symbols as Array<Record<string, unknown>> | undefined
                )?.find(market => market.symbol === plan.decision.symbol);
                if (!marketMetadata) {
                    evenOddScannerCleanupRef.current();
                    evenOddScannerCleanupRef.current = () => {};
                    evenOddExecutionPlanRef.current = null;
                    evenOddLockedResultRef.current = null;
                    evenOddAutomationByMarketRef.current = {};
                    evenOddAutomationRef.current = createEvenOddAutomationState('INVALIDATED');
                    setEvenOddScannerResults([]);
                    setEvenOddScannerSelection(null);
                    setEvenOddConnectionRevision(revision => revision + 1);
                    setEvenOddLockedResult(null);
                    setEvenOddAutomationPhase('INVALIDATED');
                    return;
                }
                const automaticDuration = getEvenOddAutoDuration(marketMetadata, config.evenOddAutoDurations);
                if (automaticDuration === null) {
                    evenOddExecutionPlanRef.current = null;
                    evenOddLockedResultRef.current = null;
                    evenOddAutomationByMarketRef.current = {};
                    evenOddAutomationRef.current = createEvenOddAutomationState('INVALIDATED');
                    setEvenOddLockedResult(null);
                    setEvenOddAutomationPhase('INVALIDATED');
                    return;
                }
                tradeDuration = automaticDuration;
                tradeDurationUnit = 't';
                evenOddExecutionPlanRef.current = null;
            } else {
                tradeDuration = config.purchaseDuration;
                tradeDurationUnit = config.durationUnit;
            }
        }

        // Gap Pattern Market Ranking — manual Even/Odd trading on the
        // market selected from the ranking list. No auto-purchase path; the
        // Gap Pattern scanner is purely informational (it ranks markets but
        // does not lock or auto-execute). fireTrade uses the same manual
        // duration / unit fields as even_odd_tool's manual mode.
        if (ct === 'gap_pattern_ranking') {
            tradeDuration = config.purchaseDuration;
            tradeDurationUnit = config.durationUnit;
        }

        // High/Low Tick (TICKHIGH / TICKLOW) — a tick-duration contract.
        // The duration is ALWAYS in ticks (never seconds/minutes) and the
        // selected tick must be a valid 1-based position inside the duration
        // window. Invalid selections never reach the Deriv proposal API;
        // they surface through the existing error notification path so no
        // malformed request is sent.
        if (ct === 'high_low_tick') {
            tradeDurationUnit = 't';
            if (!isHighLowTickSelectionValid(config.highLowTickSelectedTick, tradeDuration)) {
                if (!isFast) scheduleTrade(ct, generation, 250);
                emitError(
                    `High/Low Tick: the selected tick (${config.highLowTickSelectedTick}) must be between 1 and the duration (${tradeDuration} ticks).`,
                );
                return;
            }
        }

        if (ct === 'matches_tool') {
            if (matchesSequenceAttemptsRef.current >= Math.max(1, config.matchesMaximumRuns)) return;
            const lockedPlan = isContinuous ? matchesSequencePlanRef.current : null;
            if (lockedPlan) {
                tradeSymbol = lockedPlan.symbol;
                currentBarrier = lockedPlan.barrierDigit;
                rankedBarrierResolved = lockedPlan.rankedBarrierResolved;
                prediction = 'matches';
            } else {
                const scannerData = matchesScannerDataRef.current[tradeSymbol];
                const useScannerSnapshot = matchesScannerSelectedSymbolRef.current === tradeSymbol
                    && scannerData?.snapshot.sampleSize >= Math.max(1, tickCount);
                const snapshot = useScannerSnapshot
                    ? scannerData.snapshot
                    : createMatchesDistribution(digitsRef.current, tickCount, quoteRevisionRef.current, Date.now());
                const latestDigit = useScannerSnapshot
                    ? scannerData.lastDigit
                    : digitsRef.current[digitsRef.current.length - 1] ?? null;
                const revision = useScannerSnapshot ? scannerData.snapshot.revision : quoteRevisionRef.current;
                const triggerDigit = resolveMatchesDigit({
                    mode: config.matchesEntryMode,
                    digit: config.matchesEntryDigit,
                    rank: config.matchesEntryRank,
                }, snapshot);
                const barrierDigit = resolveMatchesDigit({
                    mode: config.matchesBarrierMode,
                    digit: config.matchesBarrierDigit,
                    rank: config.matchesBarrierRank,
                }, snapshot);
                const scannerRankA = resolveMatchesRank(snapshot, config.matchesScannerRankA);
                const scannerRankB = resolveMatchesRank(snapshot, config.matchesScannerRankB);
                const currentScannerGap = scannerRankA && scannerRankB
                    ? Math.abs(scannerRankA.percentage - scannerRankB.percentage)
                    : Number.POSITIVE_INFINITY;
                const scannerRangeIsCurrent = isMatchesGapWithinRange(
                    currentScannerGap,
                    config.matchesScannerMinimumTolerance,
                    config.matchesScannerTolerance,
                );
                const scannerDriftIsSafe = currentScannerGap <= config.matchesAbortTolerance + 1e-9;
                if (
                    snapshot.sampleSize < Math.max(1, tickCount)
                    || latestDigit === null
                    || triggerDigit === null
                    || barrierDigit === null
                    || (useScannerSnapshot && config.matchesScannerAutoExecute && !scannerRangeIsCurrent)
                    || (useScannerSnapshot && config.matchesAbortOnToleranceDrift && !scannerDriftIsSafe)
                    || revision <= matchesLastTriggerRevisionRef.current
                    || latestDigit !== triggerDigit
                ) {
                    if (!isFast) scheduleTrade(ct, generation, 100);
                    return;
                }
                matchesLastTriggerRevisionRef.current = revision;
                currentBarrier = barrierDigit;
                prediction = 'matches';
                rankedBarrierResolved = config.matchesBarrierMode === 'ranked';
                if (isContinuous) {
                    matchesSequencePlanRef.current = {
                        symbol: tradeSymbol,
                        barrierDigit,
                        rankedBarrierResolved,
                    };
                }
            }
        }

        // Differs Tool — surgical sibling of the Matches Tool. Uses the
        // Matches Tool's scanner snapshot format (`MatchesScannerSelection`)
        // so it can share the same history-fetch + tick-subscribe
        // infrastructure. The trigger is the Differs-specific two-tick
        // sequence: previousTick === Rank1 digit AND latestTick === Rank2
        // digit (immediate next tick). The barrier (purchase digit) is the
        // unique least-appearing digit among 0–9 — NOT Rank 4.
        if (ct === 'differs_tool') {
            // Pre-purchase guard: prevent exceeding the configured maximum
            // runs. The ONE exception is the final-loss recovery run: when
            // the final configured run (attempts === maxRuns) settled as a
            // loss, differsFinalLossRecoveryPendingRef is set to true, and
            // exactly one extra recovery run is allowed. This prevents
            // Run 11 in normal cases but permits the single recovery run
            // after a final-run loss.
            const maxRuns = Math.max(1, config.differsMaximumRuns);
            if (
                differsSequenceAttemptsRef.current >= maxRuns
                && !differsFinalLossRecoveryPendingRef.current
            ) return;
            const lockedPlan = isContinuous ? differsSequencePlanRef.current : null;
            // Phase 5 / Phase 21 (Stale Callback Protection + Stale Data
            // Protection): in the INITIAL arming phase (no locked plan
            // yet), only the currently armed candidate may purchase. If
            // `tradeSymbol` (resolved from the live chart's
            // selectedMarketSymbol) does not match the Differs scanner's
            // currently armed candidate, reject — this prevents a stale
            // chart-stream tick from a previous market from triggering a
            // purchase after the auto-execute effect has handed off to a
            // new top-qualified candidate. In continuous mode with a
            // locked plan, the locked execution market remains active
            // until the existing loss → recovery → unlock cycle completes
            // (Phase 12 — DO NOT interrupt active execution).
            if (!lockedPlan && differsScannerSelectedSymbolRef.current !== tradeSymbol) {
                if (!isFast) scheduleTrade(ct, generation, 100);
                return;
            }
            if (lockedPlan) {
                tradeSymbol = lockedPlan.symbol;
                currentBarrier = lockedPlan.barrierDigit;
                rankedBarrierResolved = lockedPlan.rankedBarrierResolved;
                prediction = 'differs';
            } else {
                const scannerData = differsScannerDataRef.current[tradeSymbol];
                const useScannerSnapshot = differsScannerSelectedSymbolRef.current === tradeSymbol
                    && scannerData?.snapshot.sampleSize >= Math.max(1, tickCount);
                const snapshot = useScannerSnapshot
                    ? scannerData.snapshot
                    : createMatchesDistribution(digitsRef.current, tickCount, quoteRevisionRef.current, Date.now());
                const latestDigit = useScannerSnapshot
                    ? scannerData.lastDigit
                    : digitsRef.current[digitsRef.current.length - 1] ?? null;
                const revision = useScannerSnapshot ? scannerData.snapshot.revision : quoteRevisionRef.current;
                const evaluation = evaluateDiffersQualification(snapshot, config.differsMaximumGap);
                const previousDigit = differsPreviousTickDigitRef.current;
                // Stale-data protection (Phase 21): every guard must pass.
                if (
                    !evaluation
                    || !evaluation.qualified
                    || evaluation.leastDigit === null
                    || evaluation.leastIsTied
                    || snapshot.sampleSize < Math.max(1, tickCount)
                    || latestDigit === null
                    || (useScannerSnapshot && config.differsAbortOnGapDrift
                        && (evaluation.gap1To2 > config.differsAbortGap + 1e-9
                            || evaluation.gap2To3 > config.differsAbortGap + 1e-9
                            || evaluation.gap3To4 > config.differsAbortGap + 1e-9))
                    || revision <= differsLastTriggerRevisionRef.current
                    || !detectDiffersTrigger(latestDigit, previousDigit, evaluation.rank1.digit, evaluation.rank2.digit)
                ) {
                    if (!isFast) scheduleTrade(ct, generation, 100);
                    return;
                }
                differsLastTriggerRevisionRef.current = revision;
                currentBarrier = evaluation.leastDigit;
                prediction = 'differs';
                rankedBarrierResolved = false;
                if (isContinuous) {
                    differsSequencePlanRef.current = {
                        symbol: tradeSymbol,
                        barrierDigit: evaluation.leastDigit,
                        rankedBarrierResolved: false,
                    };
                }
            }
        }

        // Advanced Over & Under Pro Tool — surgical sibling of the
        // Differs Tool. Uses the Matches Tool's scanner snapshot
        // format (`MatchesScannerSelection`) so it can share the same
        // history-fetch + tick-subscribe infrastructure. The trigger is
        // the OUP directional reappearance:
        //   - Strong Over (qualified side 'over'): previousDigit < 5
        //     (lower-side setup) AND latestDigit === rank1.digit
        //     (reappearance at the 1st-most upper-side digit).
        //   - Strong Under (qualified side 'under'): previousDigit > 4
        //     (upper-side setup) AND latestDigit === rank1.digit.
        // The barrier (purchase threshold) is oupOverBarrier for the
        // 'over' side and oupUnderBarrier for the 'under' side — these
        // are user-configurable (default Over 2, Under 7). The
        // `oupDirection` config filters which qualified sides are
        // eligible for arming (only applied during the initial arming
        // phase by the auto-execute effect; once a plan is locked the
        // side is fixed).
        if (ct === 'advanced_over_under_pro') {
            // Pre-purchase guard: prevent exceeding the configured
            // maximum runs. Exceptions:
            //   1. final-loss recovery run (same rule as Differs)
            //   2. Risk Full Recovery override — when the recovery ref
            //      is active (set by the settlement block after the
            //      default MM had its recovery attempt and PnL is still
            //      negative), keep trading past maxRuns until PnL >= 0.
            const maxRuns = Math.max(1, config.oupMaximumRuns);
            const riskFullRecoveryActive = oupRiskFullRecoveryActiveRef.current;
            if (
                oupSequenceAttemptsRef.current >= maxRuns
                && !oupFinalLossRecoveryPendingRef.current
                && !riskFullRecoveryActive
            ) return;
            const lockedPlan = isContinuous ? oupSequencePlanRef.current : null;
            // Stale Callback Protection: in the INITIAL arming phase,
            // only the currently armed candidate may purchase. In
            // continuous mode with a locked plan, the locked execution
            // market remains active until the existing loss → recovery
            // → unlock cycle completes.
            if (!lockedPlan && oupScannerSelectedSymbolRef.current !== tradeSymbol) {
                if (!isFast) scheduleTrade(ct, generation, 100);
                return;
            }
            if (lockedPlan) {
                tradeSymbol = lockedPlan.symbol;
                currentBarrier = lockedPlan.barrierDigit;
                rankedBarrierResolved = lockedPlan.rankedBarrierResolved;
                prediction = lockedPlan.prediction;
            } else {
                const scannerData = oupScannerDataRef.current[tradeSymbol];
                const useScannerSnapshot = oupScannerSelectedSymbolRef.current === tradeSymbol
                    && scannerData?.snapshot.sampleSize >= Math.max(1, tickCount);
                const snapshot = useScannerSnapshot
                    ? scannerData.snapshot
                    : createMatchesDistribution(digitsRef.current, tickCount, quoteRevisionRef.current, Date.now());
                const latestDigit = useScannerSnapshot
                    ? scannerData.lastDigit
                    : digitsRef.current[digitsRef.current.length - 1] ?? null;
                const revision = useScannerSnapshot ? scannerData.snapshot.revision : quoteRevisionRef.current;
                const evaluation = config.oupGapMode === 'advanced'
                    ? evaluateOupQualificationAdvanced(snapshot, config.oupAdvancedGaps, config.oupMaximumGap)
                    : evaluateOupQualification(snapshot, config.oupMaximumGap);
                const previousDigit = oupPreviousTickDigitRef.current;
                // Direction filter: respect the user's `oupDirection`
                // preference during the initial arming phase. Once a
                // plan is locked the side is fixed and the filter is
                // not re-applied.
                const directionAllows = (side: 'over' | 'under' | null) => {
                    if (!side) return false;
                    if (config.oupDirection === 'both') return true;
                    return side === config.oupDirection;
                };
                // Stale-data protection: every guard must pass.
                if (
                    !evaluation
                    || !evaluation.qualified
                    || !directionAllows(evaluation.side)
                    || snapshot.sampleSize < Math.max(1, tickCount)
                    || latestDigit === null
                    || revision <= oupLastTriggerRevisionRef.current
                    || !detectOupEntryTrigger(latestDigit, previousDigit, evaluation.rank1.digit, evaluation.side)
                ) {
                    if (!isFast) scheduleTrade(ct, generation, 100);
                    return;
                }
                oupLastTriggerRevisionRef.current = revision;
                prediction = evaluation.side;
                currentBarrier = evaluation.side === 'over'
                    ? config.oupOverBarrier
                    : config.oupUnderBarrier;
                rankedBarrierResolved = false;
                if (isContinuous) {
                    oupSequencePlanRef.current = {
                        symbol: tradeSymbol,
                        barrierDigit: currentBarrier,
                        rankedBarrierResolved: false,
                        prediction: evaluation.side,
                    };
                }
            }
            // OUP Opposite Recovery override: if the toggle is ON and the
            // consecutive-loss threshold has been reached, LOCK the
            // direction to the OPPOSITE of the original primary signal
            // and use the corresponding reverse barrier for ALL
            // subsequent trades until full recovery/break-even.
            //
            // The direction is LOCKED — it does NOT flip on each trade
            // based on the current scanner signal. This prevents "mixing
            // of directions" (the user's reported bug). Example: if the
            // bot was trading Over at barrier 2 and hit 2 consecutive
            // losses, the override LOCKS to Under at the Over→Under
            // reverse barrier (default 4) for every subsequent trade
            // until PnL >= 0. The scanner may re-evaluate and find new
            // Over or Under signals, but the override IGNORES them —
            // only the original primary signal matters.
            //
            // The locked direction comes from
            // `oupOppositeRecoveryOriginalPredictionRef` (recorded the
            // first time the override fired). If that ref is null (the
            // override was just activated but fireTrade hasn't recorded
            // the original yet), use the current `prediction` as the
            // original and record it. The locked direction is the
            // OPPOSITE of that original.
            //
            // CRITICAL: this override ONLY changes `prediction`,
            // `currentBarrier`, and `rankedBarrierResolved`. It does NOT
            // touch the stake computation, the normal money-management
            // systems (martingale, add, etc.), or the Risk Full Recovery
            // MM — those continue to operate exactly as before. The
            // stake is computed later in fireTrade using the normal
            // MM / RFR MM logic, completely independent of this
            // override.
            if (
                ct === 'advanced_over_under_pro'
                && config.oupOppositeRecovery
                && oupOppositeRecoveryActiveRef.current
                && (prediction === 'over' || prediction === 'under')
            ) {
                // Record the original primary prediction the first time
                // we enter the override (so the locked direction is
                // stable for the entire recovery period).
                if (oupOppositeRecoveryOriginalPredictionRef.current === null) {
                    oupOppositeRecoveryOriginalPredictionRef.current = prediction;
                }
                // LOCK the direction to the OPPOSITE of the original
                // primary signal. This direction is stable — it does
                // NOT change based on the current scanner signal.
                const originalPrediction = oupOppositeRecoveryOriginalPredictionRef.current;
                const lockedDirection: 'over' | 'under' = originalPrediction === 'over' ? 'under' : 'over';
                prediction = lockedDirection;
                // Use the reverse barrier corresponding to the LOCKED
                // direction. If locked to Over (original was Under),
                // use the Under→Over reverse barrier. If locked to
                // Under (original was Over), use the Over→Under reverse
                // barrier.
                currentBarrier = lockedDirection === 'over'
                    ? config.oupOppositeRecoveryUnderBarrier
                    : config.oupOppositeRecoveryOverBarrier;
                rankedBarrierResolved = false;
                // Update the locked plan so subsequent back-to-back
                // trades in the same sequence also use the LOCKED
                // prediction + reverse barrier.
                if (oupSequencePlanRef.current) {
                    oupSequencePlanRef.current = {
                        ...oupSequencePlanRef.current,
                        prediction: lockedDirection,
                        barrierDigit: currentBarrier,
                        rankedBarrierResolved: false,
                    };
                }
            }
        }

        if (
            isRecoveryAnalysis &&
            continuousRecoveryAnalysisPendingRef.current[ct] &&
            !(ct === 'strategy_builder' && config.strategyAutoMarkets) &&
            quoteRevisionRef.current <= continuousRecoveryAnalysisRevisionRef.current[ct]
        ) {
            if (!isFast) scheduleTrade(ct, generation, 250);
            return;
        }

        // Ranked barrier resolution: override currentBarrier from tick history
        if (barrierModeRef.current === 'ranked' && (ct === 'over_under' || ct === 'matches_differs')) {
            try {
                const ranked = getRankedDigitsFromDigits(
                    digitsRef.current,
                    typeof tickCount === 'number' ? tickCount : 1000,
                    barrierRankRef.current,
                );
                if (ranked != null && ranked.length > 0 && typeof ranked[0] === 'number') {
                    currentBarrier = ranked[0];
                    rankedBarrierResolved = true;
                }
            } catch { /* fall through to manual barrier value */ }
        }

        if (isFast && canOverlapContracts) {
            const revision = fastTriggerRevisionRef.current[ct];
            if (!shouldConsumeFastTrigger(fastTradeRevisionRef.current[ct], revision)) return;
            fastTradeRevisionRef.current[ct] = revision;
        }

        if (ct === 'strategy_builder') {
            const continuousStrategy = isContinuous ? continuousStrategyExecutionRef.current : null;
            // Result-routed immediate actions intentionally bypass setup conditions.
            // Conditional actions fall through to normal path evaluation below.
            if (!triggeredStrategy && !strategyResolutionInFlightRef.current) {
                const selectedIds = new Set(getSelectedExecutionStrategies(
                    strategiesRef.current,
                    strategyExecutionSettingsRef.current,
                ).map(strategy => strategy.id));
                immediateLoop: for (const strategy of strategiesRef.current) {
                    if (!strategy.enabled || !selectedIds.has(strategy.id)) continue;
                    for (const group of strategy.conditionGroups) {
                        const state = strategyPathActionStateRef.current[`${strategy.id}:${group.id}`];
                        const action = state && state.activeIndex > 0 ? group.tradeActions?.[state.activeIndex] : null;
                        if (!state || !action || action.executionMode !== 'immediate') continue;
                        const inFlightKey = `${strategy.id}:${group.id}:${state.activeIndex}`;
                        if (pathActionInFlightRef.current.has(inFlightKey)) continue;
                        triggeredStrategy = strategy;
                        triggeredGroupId = group.id;
                        triggeredActionIndex = state.activeIndex;
                        triggeredStrategySignalKey = `path_action_${group.id}_${state.activeIndex}_${++chainImmCounterRef.current}`;
                        tradeSymbol = state.symbol || tradeSymbol;
                        prediction = action.action;
                        currentBarrier = action.actionValue ?? strategy.actionValue;
                        tradeDuration = action.actionDuration;
                        tradeDurationUnit = action.actionDurationUnit;
                        if (action.actionBarrierMode === 'ranked') {
                            try {
                                const ranked = getRankedDigitsFromDigits(digitsRef.current, action.actionBarrierLookback || 1000, action.actionBarrierRank || 'most_1');
                                if (ranked?.length && typeof ranked[0] === 'number') { currentBarrier = ranked[0]; rankedBarrierResolved = true; }
                            } catch { /* wait for a complete ranked sample */ }
                            if (!rankedBarrierResolved) {
                                triggeredStrategy = null;
                                triggeredGroupId = '';
                                triggeredActionIndex = 0;
                                continue;
                            }
                        }
                        activeStrategyIdsRef.current.add(strategy.id);
                        break immediateLoop;
                    }
                }
            }

            if (continuousStrategy && !triggeredStrategy) {
                triggeredStrategy = continuousStrategy.strategy;
                triggeredStrategySignalKey = continuousStrategy.signalKey;
                tradeSymbol = continuousStrategy.symbol;
                const continuousGroupIndex = strategyTriggeredGroupRef.current[triggeredStrategy.id] ?? 0;
                const continuousGroup = triggeredStrategy.conditionGroups[continuousGroupIndex];
                const continuousAction = continuousGroup?.tradeActions?.[0];
                triggeredGroupId = continuousGroup?.id || '';
                triggeredActionIndex = 0;
                prediction = continuousAction?.action || triggeredStrategy.action;
                currentBarrier = continuousAction?.actionValue ?? triggeredStrategy.actionValue;
                const continuousBarrierMode = continuousAction?.actionBarrierMode || triggeredStrategy.actionBarrierMode;
                if (continuousBarrierMode === 'ranked') {
                    // Use live digit stream if available, otherwise pre-computed from lock-in time.
                    const liveDigits = continuousDigitStreamRef.current.digits;
                    const rankedSource = liveDigits.length ? liveDigits : continuousStrategy.digits;
                    if (rankedSource.length) {
                        try {
                            const ranked = getRankedDigitsFromDigits(
                                rankedSource,
                                continuousAction?.actionBarrierLookback || triggeredStrategy.actionBarrierLookback || 1000,
                                continuousAction?.actionBarrierRank || triggeredStrategy.actionBarrierRank || 'most_1',
                            );
                            if (ranked?.length && typeof ranked[0] === 'number') { currentBarrier = ranked[0]; rankedBarrierResolved = true; }
                        } catch { /* stay on actionValue — will not trade without rankedBarrierResolved */ }
                    }
                    if (!rankedBarrierResolved) {
                        // Ranked barrier required but not computable — skip this cycle.
                        if (!isFast) scheduleTrade(ct, generation, 250);
                        return;
                    }
                }
                tradeDuration = continuousAction?.actionDuration || triggeredStrategy.actionDuration;
                tradeDurationUnit = continuousAction?.actionDurationUnit || triggeredStrategy.actionDurationUnit;
            } else if (!triggeredStrategy) {
                if (
                    strategyResolutionInFlightRef.current ||
                    purchaseInFlightRef.current[ct] ||
                    (!canOverlapContracts && isPurchaseBlocked(false, config.tickSpeed, isMultipleStrategies ? false : session.isWaitingForSettlement)) ||
                    (!canOverlapContracts && session.isWaitingForSettlement)
                ) return;
                strategyResolutionInFlightRef.current = true;
                strategyResolutionReserved = true;
                let resolved;
                if (config.strategyAutoMarkets) {
                    // Stay On Winning Market: prefer results from the locked
                    // market. If none found, shift the first available and lock it.
                    const stayOnWinner = config.stayOnWinningMarket;
                    const lockedSymbol = stayOnWinnerMarketRef.current;
                    if (stayOnWinner && lockedSymbol) {
                        const idx = autoStrategyResultsRef.current.findIndex(r => r.symbol === lockedSymbol);
                        if (idx >= 0) {
                            resolved = autoStrategyResultsRef.current.splice(idx, 1)[0];
                        } else {
                            // No signal on locked market this cycle — wait
                            resolved = null;
                        }
                    } else {
                        const candidateIndex = getPreferredAutoMarketCandidateIndex(
                            autoStrategyResultsRef.current,
                            lastAutoStrategyMarketRef.current,
                        );
                        resolved = candidateIndex >= 0
                            ? autoStrategyResultsRef.current.splice(candidateIndex, 1)[0]
                            : null;
                    }
                    // Lock the market on first signal when no winner yet
                    if (stayOnWinner && resolved && !lockedSymbol) {
                        stayOnWinnerMarketRef.current = resolved.symbol;
                    }
                    if (resolved) lastAutoStrategyMarketRef.current = resolved.symbol;
                } else {
                    resolved = await resolveStrategySignal();
                }
                if (!isRunActive(ct, generation, runId)) {
                    if (resolved) activeStrategyIdsRef.current.delete(resolved.strategy.id);
                    releaseStrategyReservation();
                    return;
                }
                if (!resolved) {
                    releaseStrategyReservation();
                    if (!isFast) scheduleTrade(ct, generation, 250);
                    return;
                }
                triggeredStrategy = resolved.strategy;
                triggeredStrategySignalKey = 'signalKey' in resolved ? resolved.signalKey : resolved.signal.signalKey;
                activeStrategyIdsRef.current.add(triggeredStrategy.id);
                if ('symbol' in resolved) tradeSymbol = resolved.symbol;
                if ('triggeredGroupIndex' in resolved) {
                    strategyTriggeredGroupRef.current[triggeredStrategy.id] = resolved.triggeredGroupIndex;
                }
                // Apply per-OR-IF-group action override if the triggered group has one
                const triggeredGroupIdx2 = strategyTriggeredGroupRef.current[triggeredStrategy.id] ?? 0;
                const triggeredGroup = triggeredStrategy.conditionGroups[triggeredGroupIdx2];
                triggeredGroupId = triggeredGroup?.id || '';
                const groupActions = triggeredGroup?.tradeActions?.length
                    ? triggeredGroup.tradeActions
                    : triggeredGroup?.actionOverride
                        ? [{ id: `legacy-${triggeredGroup.id}`, ...triggeredGroup.actionOverride } as StrategyTradeAction]
                        : [];
                const pathStateKey = triggeredGroupId ? `${triggeredStrategy.id}:${triggeredGroupId}` : '';
                const pathState = pathStateKey ? strategyPathActionStateRef.current[pathStateKey] : null;
                triggeredActionIndex = pathState && pathState.activeIndex > 0
                    && groupActions[pathState.activeIndex]?.executionMode === 'conditional'
                    ? pathState.activeIndex
                    : 0;
                const groupOverride = groupActions[triggeredActionIndex] || groupActions[0] || triggeredGroup?.actionOverride;
                if (pathStateKey && !pathState) {
                    strategyPathActionStateRef.current[pathStateKey] = {
                        groupId: triggeredGroupId,
                        activeIndex: triggeredActionIndex,
                        consecutiveWins: 0,
                        consecutiveLosses: 0,
                        symbol: tradeSymbol,
                    };
                } else if (pathState) {
                    pathState.symbol = tradeSymbol;
                }
                if (groupOverride) {
                    prediction = groupOverride.action;
                    currentBarrier = groupOverride.actionValue ?? triggeredStrategy.actionValue;
                    tradeDuration = groupOverride.actionDuration ?? triggeredStrategy.actionDuration;
                    tradeDurationUnit = groupOverride.actionDurationUnit ?? triggeredStrategy.actionDurationUnit;
                    if (groupOverride.actionBarrierMode === 'ranked') {
                        // ranked barrier handling will follow below
                    }
                } else {
                    prediction = triggeredStrategy.action;
                }
                if (!groupOverride) {
                    currentBarrier = triggeredStrategy.actionValue;
                }
                const effectiveBarrierMode = groupOverride?.actionBarrierMode || triggeredStrategy.actionBarrierMode;
                if (effectiveBarrierMode === 'ranked') {
                    // Auto-scan: use pre-computed ranked barrier from signal time — no re-computation, no fallback.
                    // Non-auto (manual): compute from the live chart stream which IS the trade market.
                    const effectiveBarrierRank = groupOverride?.actionBarrierRank || triggeredStrategy.actionBarrierRank;
                    const effectiveBarrierLookback = groupOverride?.actionBarrierLookback || triggeredStrategy.actionBarrierLookback;
                    const precomputed = 'rankedBarrierDigit' in resolved && typeof resolved.rankedBarrierDigit === 'number'
                        ? resolved.rankedBarrierDigit
                        : null;
                    if (precomputed !== null) {
                        currentBarrier = precomputed;
                        rankedBarrierResolved = true;
                    } else if (!config.strategyAutoMarkets) {
                        // Non-auto mode: digitsRef.current is the live chart stream for the trade market.
                        try {
                            const ranked = getRankedDigitsFromDigits(digitsRef.current, effectiveBarrierLookback || 1000, effectiveBarrierRank || 'most_1');
                            if (ranked?.length && typeof ranked[0] === 'number') { currentBarrier = ranked[0]; rankedBarrierResolved = true; }
                        } catch { /* will abort below */ }
                    }
                    if (!rankedBarrierResolved) {
                        // Ranked barrier required but not computable — abort this trade.
                        activeStrategyIdsRef.current.delete(triggeredStrategy.id);
                        releaseStrategyReservation();
                        if (!isFast) scheduleTrade(ct, generation, 250);
                        return;
                    }
                }
                if (!groupOverride) {
                    tradeDuration = triggeredStrategy.actionDuration;
                    tradeDurationUnit = triggeredStrategy.actionDurationUnit;
                }
            }
        }

        if (
            ct === 'strategy_builder' &&
            strategyExecutionSettingsRef.current.mode === 'hedging' &&
            triggeredStrategy
        ) {
            strategyResolutionInFlightRef.current = false;
            strategyResolutionReserved = false;
            await executeHedgeTrade(tradeSymbol, triggeredStrategySignalKey, generation);
            return;
        }

        // ── Entry condition gate for matches/differs ──
        if (
            ct === 'matches_differs' &&
            config.entryCondition !== 'none' &&
            !(isContinuous && continuousExecutionReadyRef.current[ct])
        ) {
            const useAuto = config.entryConditionMarket === '__auto__';

            if (useAuto) {
                // Auto mode: check if auto scanner found a trigger
                const autoResult = autoConditionResultRef.current;
                if (autoResult) {
                    tradeSymbol = autoResult.symbol;
                    currentBarrier = autoResult.barrier;
                    autoConditionResultRef.current = null; // consume it
                } else {
                    // No trigger yet — reschedule check on next tick
                    return;
                }
            } else {
                // Single market mode: check condition on the selected market's digits
                const digitValues = singleMarketDigitsRef.current;
                if (!digitValues.length) {
                    // Not enough data yet — reschedule
                    return;
                }
                const checkResult = checkSecondLeastToLeastCondition(digitValues, tickCount, conditionSnapshotRef.current[ct]);
                conditionSnapshotRef.current[ct] = checkResult.newSnapshot;

                if (!checkResult.triggered) {
                    // Condition not met — reschedule check
                    return;
                }
                // Condition triggered — use the detected barrier digit and the selected market
                currentBarrier = checkResult.barrier;
                tradeSymbol = config.entryConditionMarket; // trade on the condition market, not chart market
            }
        }

        if (ct !== 'strategy_builder' &&
                !(ct === 'over_under_tool' && config.overUnderAutoPurchase) &&
                !(ct === 'even_odd_tool' && config.evenOddAutoPurchase) &&
                config.entryPoint.enabled && !(isContinuous && continuousExecutionReadyRef.current[ct])) {
            const entryPointMatched = await evaluateFixedEntryPoint(ct, tradeSymbol, config);
            if (!isRunActive(ct, generation, runId)) {
                if (strategyResolutionReserved) releaseStrategyReservation();
                return;
            }
            if (!entryPointMatched) {
                if (!isFast) scheduleTrade(ct, generation, 250);
                return;
            }
        }

        // Normal execution is result-serial. Medium and Fast keep their own
        // pacing while settlement updates the stake state in the background.
        if (
            purchaseInFlightRef.current[ct] ||
            (!canOverlapContracts && isPurchaseBlocked(false, config.tickSpeed, isMultipleStrategies ? false : session.isWaitingForSettlement)) ||
            (!canOverlapContracts && session.isWaitingForSettlement)
        ) {
            if (strategyResolutionReserved) releaseStrategyReservation();
            return;
        }

        // High/Low Tick hedging needs no High/Low prediction — the hedge
        // always takes BOTH sides. Every other contract type still requires
        // its prediction before a purchase may proceed.
        if (!prediction && !(ct === 'high_low_tick' && config.highLowTickHedging)) {
            if (strategyResolutionReserved) releaseStrategyReservation();
            return;
        }

        // ─── Rise and Fall Tool: Purchase Timing gate ───
        // Independent from Purchase Duration. Controls WHEN the next purchase
        // may begin. Beginning/Ending modes synchronize to interval boundaries.
        // Immediate mode has no synchronization wait.
        // A live countdown is published to the journal each second (same pattern
        // as the Bot Builder Synchronized Entry's publishCandleOpenMonitorCountdown).
        if (ct === 'rise_fall_tool' && config.purchaseTimingMode !== 'immediate') {
            const timingMs = Date.now();
            const intervalSeconds =
                config.purchaseTimingUnit === 't' ? 0 :
                config.purchaseTimingUnit === 's' ? 1 :
                config.purchaseTimingUnit === 'm' ? 60 :
                config.purchaseTimingUnit === 'h' ? 3600 :
                config.purchaseTimingUnit === 'd' ? 86400 : 60;
            if (intervalSeconds > 0) {
                const totalInterval = intervalSeconds * config.purchaseTimingValue;
                const secondsIntoInterval = (timingMs / 1000) % totalInterval;
                const isAtBeginning = secondsIntoInterval < 2; // within first 2 seconds of interval (timer tolerance)
                const secondsToEnd = totalInterval - secondsIntoInterval;
                const isAtEnding = secondsToEnd < 2; // within last 2 seconds of interval (timer tolerance)
                const unitLabel = config.purchaseTimingUnit === 's' ? 'second'
                    : config.purchaseTimingUnit === 'm' ? 'minute'
                    : config.purchaseTimingUnit === 'h' ? 'hour'
                    : config.purchaseTimingUnit === 'd' ? 'day' : 'tick';
                const intervalLabel = `${config.purchaseTimingValue} ${unitLabel}${config.purchaseTimingValue > 1 ? 's' : ''}`;
                if (config.purchaseTimingMode === 'beginning' && !isAtBeginning) {
                    if (strategyResolutionReserved) releaseStrategyReservation();
                    const msToNext = Math.ceil((totalInterval - secondsIntoInterval) * 1000);
                    const secondsToNext = Math.ceil(msToNext / 1000);
                    const replaceKey = `purchase-timing-countdown:${ct}`;
                    // Emit initial countdown to journal — uses replace_key so the same line
                    // updates in place (no stacking of duplicate messages).
                    safeEmit('ui.log.notify', { message: `Purchase Timing (${intervalLabel}, beginning): next boundary in ${secondsToNext}s.`, replace_key: replaceKey });
                    // Start a 1-second countdown interval that updates the SAME journal line
                    let countdownSecs = secondsToNext;
                    const timingCountdown = setInterval(() => {
                        countdownSecs -= 1;
                        if (countdownSecs <= 0 || !isRunActive(ct, generation, runId) || contractTypeRef.current !== ct) {
                            clearInterval(timingCountdown);
                            runIntervalsRef.current[ct].delete(timingCountdown);
                            return;
                        }
                        safeEmit('ui.log.notify', { message: `Purchase Timing (${intervalLabel}, beginning): next boundary in ${countdownSecs}s.`, replace_key: replaceKey });
                    }, 1000);
                    runIntervalsRef.current[ct].add(timingCountdown);
                    scheduleTrade(ct, generation, msToNext);
                    return;
                }
                if (config.purchaseTimingMode === 'ending' && !isAtEnding) {
                    if (strategyResolutionReserved) releaseStrategyReservation();
                    const msToEnd = Math.ceil(secondsToEnd * 1000);
                    const secondsToEndRounded = Math.ceil(msToEnd / 1000);
                    const replaceKey = `purchase-timing-countdown:${ct}`;
                    // Emit initial countdown to journal — uses replace_key so the same line
                    // updates in place (no stacking of duplicate messages).
                    safeEmit('ui.log.notify', { message: `Purchase Timing (${intervalLabel}, ending): interval ends in ${secondsToEndRounded}s.`, replace_key: replaceKey });
                    // Start a 1-second countdown interval that updates the SAME journal line
                    let countdownSecs = secondsToEndRounded;
                    const timingCountdown = setInterval(() => {
                        countdownSecs -= 1;
                        if (countdownSecs <= 0 || !isRunActive(ct, generation, runId) || contractTypeRef.current !== ct) {
                            clearInterval(timingCountdown);
                            runIntervalsRef.current[ct].delete(timingCountdown);
                            return;
                        }
                        safeEmit('ui.log.notify', { message: `Purchase Timing (${intervalLabel}, ending): interval ends in ${countdownSecs}s.`, replace_key: replaceKey });
                    }, 1000);
                    runIntervalsRef.current[ct].add(timingCountdown);
                    scheduleTrade(ct, generation, msToEnd);
                    return;
                }
            }
        }

        const strategyExecutionKey = triggeredStrategy && triggeredStrategySignalKey
            ? `${triggeredStrategy.id}:${triggeredStrategySignalKey}`
            : '';
        if (!isContinuous && strategyExecutionKey && executedStrategySignalsRef.current.has(strategyExecutionKey)) {
            releaseStrategyReservation();
            if (!isFast) scheduleTrade(ct, generation, 250);
            return;
        }
        const derivType = getDerivContractType(prediction);
        const needsBarrier = ['DIGITOVER', 'DIGITUNDER', 'DIGITMATCH', 'DIGITDIFF'].includes(derivType);
        const liveBalance = parseFloat(client.balance) || 0;
        const stakeSession = isMultipleStrategies && triggeredStrategy
            ? strategyLegSessionsRef.current[triggeredStrategy.id] || DEFAULT_SESSION
            : session;
        let stakeForTrade = config.stakeMode === 'percentage' && config.mmType === 'none'
            ? calculateNextStake(config, stakeSession, liveBalance)
            : stakeSession.currentStake;

        // OUP Risk Full Recovery override: the recovery MM stake is
        // used ONLY when the recovery ref is active (set by the
        // settlement block after the default MM had its recovery
        // attempt and PnL is still negative). Before the recovery
        // activates, the default MM handles the stake. The
        // recoveryTradeCount is passed for martingale compounding.
        if (ct === 'advanced_over_under_pro'
            && oupRiskFullRecoveryActiveRef.current) {
            stakeForTrade = calculateOupRiskFullRecoveryStake(
                config, session, liveBalance,
                oupRiskFullRecoveryTradeCountRef.current,
            );
        }

        if (config.tradeLimit > 0 && session.totalTrades + openContractCountRef.current[ct] >= config.tradeLimit) {
            if (strategyResolutionReserved) releaseStrategyReservation();
            return;
        }

        // Mark purchase in-flight
        purchaseInFlightRef.current[ct] = true;
        purchaseInFlightRunIdRef.current[ct] = runId;
        const releasePurchaseOwnership = () => {
            if (purchaseInFlightRunIdRef.current[ct] !== runId) return;
            purchaseInFlightRunIdRef.current[ct] = null;
            purchaseInFlightRef.current[ct] = false;
        };
        const pathActionInFlightKey = triggeredStrategy && triggeredGroupId && triggeredActionIndex > 0
            ? `${triggeredStrategy.id}:${triggeredGroupId}:${triggeredActionIndex}`
            : '';
        if (pathActionInFlightKey) pathActionInFlightRef.current.add(pathActionInFlightKey);
        if (!isContinuous && strategyExecutionKey) {
            executedStrategySignalsRef.current.add(strategyExecutionKey);
            if (executedStrategySignalsRef.current.size > 500) {
                const oldestKey = executedStrategySignalsRef.current.values().next().value;
                if (oldestKey) executedStrategySignalsRef.current.delete(oldestKey);
            }
        }
        if (strategyResolutionReserved) {
            strategyResolutionInFlightRef.current = false;
            strategyResolutionReserved = false;
        }

        // ─── High/Low Tick Hedging (OFF by default) ───
        // When enabled, the bot takes BOTH contract sides of the High/Low
        // Tick contract (TICKHIGH + TICKLOW) as ONE synchronized hedge:
        // identical market, stake, selected tick and duration — and, because
        // the batch validates every leg first and then submits both buy
        // requests together with no micro delays, identical entry and exit
        // spots. Each leg uses the same user-configured stake value. Money
        // management engages ONLY when the settled hedge's total PnL is
        // negative (both legs lost); see processHedgeTradeResult.
        if (ct === 'high_low_tick' && config.highLowTickHedging) {
            // ── Hedge Countdown: wait for the configured time boundary
            // before purchasing the hedge. This aligns both legs' entry
            // to the same candle/tick boundary, maximizing the chance
            // the server assigns identical buy_time to both legs. The
            // countdown is configurable (default 5 seconds, 0-60,
            // units: seconds/ticks/minutes/hours). When the countdown
            // is OFF or the value is 0, the hedge purchases immediately
            // (same as before).
            //
            // The countdown is displayed in the journal as a SINGLE
            // updating line (using replace_key so the same line updates
            // in place — no stacking of duplicate messages). The
            // countdown is ALWAYS shown in seconds regardless of the
            // selected unit, so the user sees a live second-by-second
            // countdown to the next candle boundary.
            if (config.highLowTickHedgeCountdown && config.highLowTickHedgeCountdownValue > 0) {
                const countdownValue = Math.min(60, Math.max(0, config.highLowTickHedgeCountdownValue));
                const countdownUnit = config.highLowTickHedgeCountdownUnit;
                // Convert the configured interval to seconds. For
                // all units, the countdown is displayed in seconds.
                const intervalSeconds =
                    countdownUnit === 's' ? countdownValue :
                    countdownUnit === 't' ? countdownValue * 2 : // ticks ~2s each
                    countdownUnit === 'm' ? countdownValue * 60 :
                    countdownUnit === 'h' ? countdownValue * 3600 : countdownValue;
                const nowSeconds = Date.now() / 1000;
                const secondsIntoInterval = nowSeconds % intervalSeconds;
                const delaySeconds = intervalSeconds - secondsIntoInterval;
                const delayMs = Math.max(0, Math.ceil(delaySeconds * 1000));
                const secondsRemaining = Math.ceil(delaySeconds);
                const unitLabel = countdownUnit === 's' ? 'second'
                    : countdownUnit === 't' ? 'tick'
                    : countdownUnit === 'm' ? 'minute'
                    : 'hour';
                const intervalLabel = `${countdownValue} ${unitLabel}${countdownValue > 1 ? 's' : ''}`;
                const replaceKey = `hedge-countdown:${ct}`;
                // Emit the initial countdown message — uses replace_key
                // so the SAME journal line updates in place (no stacking).
                safeEmit('ui.log.notify', { message: `Hedge countdown: ${secondsRemaining}s to next ${intervalLabel} candle boundary.`, replace_key: replaceKey });
                // Start a 1-second countdown interval that updates the
                // SAME journal line every second.
                let hedgeCountdownSecs = secondsRemaining;
                const hedgeCountdownInterval = setInterval(() => {
                    hedgeCountdownSecs -= 1;
                    if (hedgeCountdownSecs <= 0 || !isRunActive(ct, generation, runId) || contractTypeRef.current !== ct) {
                        clearInterval(hedgeCountdownInterval);
                        runIntervalsRef.current[ct].delete(hedgeCountdownInterval);
                        return;
                    }
                    safeEmit('ui.log.notify', { message: `Hedge countdown: ${hedgeCountdownSecs}s to next ${intervalLabel} candle boundary.`, replace_key: replaceKey });
                }, 1000);
                runIntervalsRef.current[ct].add(hedgeCountdownInterval);
                // Wait for the boundary.
                await new Promise<void>(resolve => {
                    const timer = setTimeout(() => {
                        clearInterval(hedgeCountdownInterval);
                        runIntervalsRef.current[ct].delete(hedgeCountdownInterval);
                        resolve();
                    }, delayMs);
                    // Allow cancellation if the bot is stopped.
                    const checkInterval = setInterval(() => {
                        if (!isRunActive(ct, generation, runId)) {
                            clearTimeout(timer);
                            clearInterval(checkInterval);
                            clearInterval(hedgeCountdownInterval);
                            runIntervalsRef.current[ct].delete(hedgeCountdownInterval);
                            resolve();
                        }
                    }, 500);
                    setTimeout(() => clearInterval(checkInterval), delayMs + 1000);
                });
                if (!isRunActive(ct, generation, runId)) return;
            }

            const hedgeLegTypes: ('TICKHIGH' | 'TICKLOW')[] = ['TICKHIGH', 'TICKLOW'];
            const hedgeParams: DigitContractPurchaseParams[] = hedgeLegTypes.map(contractType => ({
                symbol: tradeSymbol,
                currency: currentCurrency,
                stake: stakeForTrade,
                contractType,
                duration: tradeDuration,
                durationUnit: 't',
                selectedTick: config.highLowTickSelectedTick,
            }));

            let hedgeResults: DigitContractPurchaseResult[] = [];
            let hedgeLastError = '';
            for (let hedgeAttempt = 1; hedgeAttempt <= 5; hedgeAttempt++) {
                if (!isRunActive(ct, generation, runId)) {
                    releasePurchaseOwnership();
                    return;
                }
                hedgeResults = await purchaseDigitContractsBatch(hedgeParams, {
                    shouldContinue: () => isRunActive(ct, generation, runId),
                    signal: runContext.controller.signal,
                });
                // The batch aborts as a whole when any leg fails validation,
                // so "every leg failed" means nothing was purchased and a
                // retry is safe. A partial result means at least one leg is
                // live — never retry that (the retry could duplicate the
                // open leg or break the same-entry invariant).
                if (!hedgeResults.every(hedgeResult => hedgeResult.error)) break;
                hedgeLastError = hedgeResults[0]?.error || 'Unknown error';
                const hedgeIsDefinitive = hedgeLastError.includes('InputValidationFailed')
                    || hedgeLastError.includes('InvalidContractProposal')
                    || hedgeLastError.includes('Insufficient funds')
                    || hedgeLastError.includes('MinMax')
                    || hedgeLastError.includes('Authorization required');
                if (hedgeIsDefinitive || !shouldRetryPurchaseAttempt(hedgeLastError) || hedgeAttempt === 5) break;
                const hedgeMayRetry = await waitForPurchaseRetry(1000 * Math.pow(2, hedgeAttempt - 1), {
                    shouldContinue: () => isRunActive(ct, generation, runId),
                    signal: runContext.controller.signal,
                });
                if (!hedgeMayRetry) break;
            }

            // Clear purchase-in-flight immediately after the batch returns
            releasePurchaseOwnership();

            // Re-check running state after async purchase (may have been stopped)
            if (!isRunActive(ct, generation, runId)) return;

            const hedgeLegs = hedgeResults
                .map((hedgeResult, index) => ({ result: hedgeResult, legType: hedgeLegTypes[index] }))
                .filter(leg => !leg.result.error && leg.result.contract_id);

            if (!hedgeLegs.length) {
                runningLoopRef.current[ct] = false;
                sessionsRef.current = { ...sessionsRef.current, [ct]: { ...sessionsRef.current[ct], isRunning: false, isWaitingForSettlement: false } };
                updateSession(ct, { isRunning: false, isWaitingForSettlement: false });
                emitError(`Digit Lab purchase failed: ${hedgeLastError || 'Unknown error'}`);
                try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); run_panel?.setContractStage(contract_stages.NOT_RUNNING as any); } catch { /* non-critical */ }
                return;
            }

            // A partial hedge (one leg only) breaks the both-sides /
            // same-entry invariant, and split buy acknowledgments mean the
            // legs may not share an entry spot. Both cases stop NEW entries;
            // the purchased legs still settle and feed the session below so
            // the user never loses sight of the open exposure.
            if (hedgeLegs.length !== hedgeLegTypes.length) {
                runningLoopRef.current[ct] = false;
                emitError('High/Low Tick hedge warning: only part of the hedge was purchased. New entries were stopped; review the open contracts in Transactions.');
            } else {
                const hedgeBuyTimes = new Set(hedgeLegs.map(leg => leg.result.buy_time).filter(Boolean));
                if (hedgeBuyTimes.size > 1) {
                    runningLoopRef.current[ct] = false;
                    emitError('High/Low Tick hedge timing warning: the provider acknowledged the hedge legs at different entry times. New entries were stopped.');
                }
            }

            try { run_panel?.setHasOpenContract(true); } catch { /* non-critical */ }
            openContractCountRef.current[ct] += hedgeLegs.length;
            continuousRecoveryAnalysisPendingRef.current[ct] = false;

            const firstHedgeLeg = hedgeLegs[0];
            if (firstHedgeLeg.result.buy_time) {
                activeContractRef.current[ct] = {
                    expiryEpoch: computeExpiryEpoch(firstHedgeLeg.result.buy_time, tradeDuration, 't'),
                    isTicks: true,
                };
            }

            // Money management must wait for settlement so the next hedge's
            // legs always stake the latest MM value.
            if (!canOverlapContracts) {
                updateSession(ct, { isWaitingForSettlement: true });
                sessionsRef.current = { ...sessionsRef.current, [ct]: { ...sessionsRef.current[ct], isWaitingForSettlement: true } };
            }

            const hedgeMarketName = (api_base?.active_symbols as any[])?.find((s: any) => s.symbol === tradeSymbol)?.display_name || tradeSymbol;
            const hedgeDurationText = `${tradeDuration} tick${tradeDuration > 1 ? 's' : ''}`;

            // ── Emit each purchased leg to the journal + Summary drawer ──
            hedgeLegs.forEach(({ result: hedgeResult, legType }) => {
                const legLabel = legType === 'TICKHIGH' ? 'High Tick' : 'Low Tick';
                const hedgeLongcode = `${legLabel} — tick ${config.highLowTickSelectedTick} on ${hedgeMarketName} with ${hedgeDurationText} duration — synchronized hedge`;
                emitToJournal(LogTypes.PURCHASE, { longcode: hedgeLongcode, transaction_id: hedgeResult.transaction_ids?.buy });
                emitContract({
                    contract_id: hedgeResult.contract_id,
                    id: hedgeResult.contract_id,
                    accountID: client.loginid,
                    contract_type: legType,
                    shortcode: legType,
                    longcode: hedgeLongcode,
                    underlying_symbol: tradeSymbol,
                    display_name: hedgeMarketName,
                    purchase_time: hedgeResult.buy_time,
                    date_start: hedgeResult.buy_time,
                    date_expiry: hedgeResult.buy_time
                        ? computeExpiryEpoch(hedgeResult.buy_time, tradeDuration, 't')
                        : undefined,
                    tick_count: tradeDuration,
                    tick_passed: 0,
                    is_sold: 0,
                    is_expired: 0,
                    status: 'open',
                    buy_price: hedgeResult.buy_price,
                    payout: hedgeResult.payout,
                    bid_price: hedgeResult.buy_price,
                    profit: 0,
                    currency: currentCurrency,
                    sell_price: 0,
                    transaction_ids: hedgeResult.transaction_ids,
                    entry_spot: undefined,
                    exit_spot: undefined,
                    current_spot: undefined,
                });
            });

            // ── Settlement: combine BOTH legs into ONE hedge result ──
            // Each leg settles independently (drawer updates + per-leg
            // sounds), but the session's money management processes the
            // hedge as a single result — the user's MM engages only when
            // the settled hedge's total PnL is negative (both legs lost).
            const settledLegProfits: Record<string, number> = {};
            const settledLegContracts: Record<string, Record<string, unknown> | null> = {};
            const finishHedgeSettlement = () => {
                if (Object.keys(settledLegProfits).length !== hedgeLegs.length) return;
                if (!isRunActive(ct, generation, runId)) return;
                const combinedProfit = Math.round(
                    Object.values(settledLegProfits).reduce((total, profit) => total + profit, 0) * 100,
                ) / 100;
                const latestConfig = configsRef.current[ct];
                const latestSession = sessionsRef.current[ct];
                const settlementBalance = parseFloat(client.balance) || 0;
                const {
                    session: newSession,
                    shouldStop,
                    stopReason,
                } = processHedgeTradeResult(combinedProfit, latestConfig, latestSession, settlementBalance);
                const hedgeMustStop = shouldStop;

                // Same entry/exit spots are non-negotiable: if the settled
                // legs report different entry or exit timestamps the hedge
                // invariant was broken by the provider — stop new entries.
                const hedgeStarts = new Set(Object.values(settledLegContracts)
                    .map(contract => contract?.entry_tick_time ?? contract?.date_start)
                    .filter(Boolean));
                const hedgeExpiries = new Set(Object.values(settledLegContracts)
                    .map(contract => contract?.exit_tick_time ?? contract?.date_expiry)
                    .filter(Boolean));
                if (hedgeLegs.length > 1 && (hedgeStarts.size > 1 || hedgeExpiries.size > 1)) {
                    runningLoopRef.current[ct] = false;
                    emitError('High/Low Tick hedge timing warning: settled legs did not report identical entry and exit spots. New entries were stopped.');
                }

                // One journal entry for the settled hedge — the hedge is one
                // trade, so the journal matches the session's accounting.
                if (combinedProfit > 0) {
                    emitToJournal(LogTypes.PROFIT, { currency: currentCurrency, profit: combinedProfit });
                } else {
                    emitToJournal(LogTypes.LOST, { currency: currentCurrency, profit: combinedProfit });
                }

                if (hedgeMustStop) {
                    runningLoopRef.current[ct] = false;
                    newSession.isRunning = false;
                    // Cycle-end reset for the hedge-run counter — makes
                    // the next cycle (whether user-started or auto-
                    // executed) begin a fresh 2-hedge throttle window
                    // on its market. Matches the reset in stopTrading.
                    if (ct === 'high_low_tick') {
                        hltHedgeRunCountRef.current = 0;
                    }
                    try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); run_panel?.setContractStage(contract_stages.NOT_RUNNING as any); } catch { /* non-critical */ }
                    emitError(`Digit Lab: ${stopReason || 'Trading stopped'} — Final PnL: ${newSession.sessionPnl >= 0 ? '+' : ''}${newSession.sessionPnl.toFixed(2)}`);
                }

                // Next stake — shared by BOTH legs of the next hedge.
                if (!hedgeMustStop && runningLoopRef.current[ct]) {
                    newSession.currentStake = calculateNextStake(latestConfig, newSession, settlementBalance);
                } else {
                    newSession.currentStake = latestConfig.baseStake;
                }

                newSession.isWaitingForSettlement = false;
                activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                setSessions(prev => ({ ...prev, [ct]: newSession }));

                // ── Post-settlement market switch (auto-execute only) ──
                // When Auto Market Trend Scanner + Auto Execute are ON, the
                // bot may switch to a newly qualified market after each
                // hedge settles. Two modes:
                //   • Hedging ON: the bot stays on the current market until
                //     2 hedges have settled (enforces the user's "if last
                //     two hedges run only then switch" rule). After the
                //     2nd hedge settles, switch to the newly qualified
                //     market (if different). The counter is reset by
                //     selectHighLowTickMarket whenever the market changes.
                //   • Hedging OFF (normal mode): switch after EVERY
                //     settlement, AND set the prediction based on the
                //     trend direction (bullish → tick_high, bearish →
                //     tick_low) per the user's "in normal mode if trend
                //     is bullish purchase high tick and if bearish low
                //     tick" rule.
                // The switch is forced (bypasses the running guard)
                // because at this point no trade is in flight — the
                // hedge just settled and the next purchase hasn't been
                // scheduled yet. selectHighLowTickMarket(no, force=true)
                // updates manualSymbolRef synchronously, so the next
                // fireTrade (scheduled below) reads the new symbol.
                // Skipped when hedgeMustStop — the auto-execute effect
                // will handle the post-cycle restart/switch.
                let midCycleSwitchDelay = 0;
                if (!hedgeMustStop && ct === 'high_low_tick') {
                    hltHedgeRunCountRef.current += 1;
                    const scannerResult = trendScannerResultRef.current;
                    const autoExecuteOn = latestConfig.trendScannerEnabled && latestConfig.trendScannerAutoExecute;
                    if (autoExecuteOn && scannerResult && scannerResult.qualified
                        && scannerResult.symbol !== tradeSymbol) {
                        const isHedging = latestConfig.highLowTickHedging;
                        const canSwitch = !isHedging || hltHedgeRunCountRef.current >= 2;
                        if (canSwitch) {
                            selectHighLowTickMarket(scannerResult.symbol, true);
                            // In normal mode (hedging OFF), follow the
                            // trend direction for the prediction. This
                            // overrides the user's manual High/Low
                            // selection because auto-execute is ON —
                            // the whole point of auto-execute is to
                            // automate the trading, including the
                            // direction. The next fireTrade reads the
                            // updated prediction from configsRef.
                            if (!isHedging && scannerResult.direction) {
                                const desiredPrediction: PredictionSide | null
                                    = scannerResult.direction === 'bullish' ? 'tick_high' : 'tick_low';
                                if (latestConfig.prediction !== desiredPrediction) {
                                    updateConfig('high_low_tick', { prediction: desiredPrediction });
                                }
                            }
                            // Give the chart/proposal subscription a
                            // moment to rebuild on the new symbol before
                            // the next fireTrade reads it. 1500ms matches
                            // the auto-execute effect's start delay.
                            midCycleSwitchDelay = 1500;
                        }
                    }
                }

                // Auto-fire after settlement (same scheduling as the single path).
                const latestSpeed = configsRef.current[ct].tickSpeed;
                if (!hedgeMustStop && runningLoopRef.current[ct] && latestSpeed !== 'fast') {
                    scheduleTrade(ct, generation, midCycleSwitchDelay > 0 ? midCycleSwitchDelay : getTickDelay(latestSpeed));
                }
            };

            hedgeLegs.forEach(({ result: hedgeResult, legType }) => {
                let hedgeUnsubscribe = () => undefined;
                const hedgeSubscription = subscribeToContractSettlement(
                    hedgeResult.contract_id,
                    (profit: number, settledContract: Record<string, unknown> | null) => {
                        strategySettlementUnsubsRef.current.delete(hedgeUnsubscribe);
                        if (!isRunActive(ct, generation, runId)) return;
                        openContractCountRef.current[ct] = Math.max(0, openContractCountRef.current[ct] - 1);
                        settledLegProfits[legType] = profit;
                        settledLegContracts[legType] = settledContract;
                        playSettlementSound(profit, settlementSoundsEnabledRef.current);

                        // Feed the settled leg to the Summary drawer.
                        if (settledContract) {
                            emitContract({
                                ...settledContract,
                                id: (settledContract as any).contract_id,
                                accountID: client.loginid,
                                shortcode: legType,
                                contract_type: legType,
                                underlying_symbol: tradeSymbol,
                                display_name: hedgeMarketName,
                                currency: currentCurrency,
                                is_sold: true,
                                is_completed: true,
                                buy_price: hedgeResult.buy_price,
                                payout: hedgeResult.payout,
                                profit,
                                transaction_ids: hedgeResult.transaction_ids
                                    ? { ...(settledContract as any).transaction_ids, buy: hedgeResult.transaction_ids.buy }
                                    : (settledContract as any).transaction_ids,
                            });
                        }
                        emitContractStatus({ id: hedgeResult.contract_id, data: 3 });
                        finishHedgeSettlement();
                    },
                    getSettlementPollInterval(config.tickSpeed),
                );
                hedgeUnsubscribe = hedgeSubscription.unsubscribe;
                strategySettlementUnsubsRef.current.add(hedgeUnsubscribe);
            });
            return;
        }

        // Retry logic: retry ALL errors (network, API, socket) to match main bot's doUntilDone pattern.
        // Definitive API rejections (e.g. "InvalidContractProposal") are handled by the API response,
        // not by catch blocks. Anything reaching here as an error should be retried.
        let result: Awaited<ReturnType<typeof purchaseDigitContract>> | null = null;
        let lastError = '';
        const maxRetries = 5;
        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            if (!isRunActive(ct, generation, runId)) {
                releasePurchaseOwnership();
                if (pathActionInFlightKey) pathActionInFlightRef.current.delete(pathActionInFlightKey);
                if (triggeredStrategy) activeStrategyIdsRef.current.delete(triggeredStrategy.id);
                return;
            }
            result = await purchaseDigitContract({
                symbol: tradeSymbol,
                currency: currentCurrency,
                stake: stakeForTrade,
                contractType: derivType,
                barrier: needsBarrier ? currentBarrier : undefined,
                duration: tradeDuration,
                durationUnit: tradeDurationUnit,
                // High/Low Tick: the predicted highest/lowest tick position.
                // Only sent for TICKHIGH / TICKLOW — every other contract
                // keeps its exact existing request shape.
                selectedTick: ct === 'high_low_tick' ? config.highLowTickSelectedTick : undefined,
            }, {
                shouldContinue: () => isRunActive(ct, generation, runId),
                signal: runContext.controller.signal,
                useHotProposal: isFast,
            });
            if (result && !result.error) break; // success
            lastError = result?.error || 'Unknown error';
            // Only retry failures that happened before a buy request was submitted.
            // Retrying an ambiguous buy response can create a duplicate contract.
            const isDefinitive = lastError.includes('InputValidationFailed') ||
                lastError.includes('InvalidContractProposal') ||
                lastError.includes('Insufficient funds') ||
                lastError.includes('MinMax') ||
                lastError.includes('Authorization required');
            if (isDefinitive || !shouldRetryPurchaseAttempt(lastError) || attempt === maxRetries) break;
            // Exponential backoff: 1s, 2s, 4s, 8s
            const mayRetry = await waitForPurchaseRetry(1000 * Math.pow(2, attempt - 1), {
                shouldContinue: () => isRunActive(ct, generation, runId),
                signal: runContext.controller.signal,
            });
            if (!mayRetry) break;
        }

        // Clear purchase-in-flight immediately after API returns
        releasePurchaseOwnership();
        if (triggeredStrategy) activeStrategyIdsRef.current.delete(triggeredStrategy.id);

        // Re-check running state after async purchase (may have been stopped)
        if (!isRunActive(ct, generation, runId)) return;

        if (!result || result.error) {
            if (pathActionInFlightKey) pathActionInFlightRef.current.delete(pathActionInFlightKey);
            runningLoopRef.current[ct] = false;
            // Update sessionsRef immediately so guards work
            sessionsRef.current = { ...sessionsRef.current, [ct]: { ...sessionsRef.current[ct], isRunning: false, isWaitingForSettlement: false } };
            try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); run_panel?.setContractStage(contract_stages.NOT_RUNNING as any); } catch { /* non-critical */ }
            updateSession(ct, { isRunning: false, isWaitingForSettlement: false });
            emitError(`Digit Lab purchase failed: ${result?.error || 'Unknown error'}`);
            if (ct === 'over_under_tool') {
                overUnderExecutionPlanRef.current = null;
                overUnderAutomationRef.current = createOverUnderAutomationState('STOPPED');
                setOverUnderAutomationPhase('STOPPED');
            }
            if (ct === 'even_odd_tool') {
                evenOddExecutionPlanRef.current = null;
                evenOddAutomationRef.current = createEvenOddAutomationState('STOPPED');
                setEvenOddAutomationPhase('STOPPED');
            }
            return;
        }

        if (ct === 'matches_tool') matchesSequenceAttemptsRef.current += 1;
        if (ct === 'differs_tool') differsSequenceAttemptsRef.current += 1;
        if (ct === 'advanced_over_under_pro') oupSequenceAttemptsRef.current += 1;
        if (ct === 'over_under_tool' && config.overUnderAutoPurchase) {
            overUnderAutomationRef.current = {
                ...overUnderAutomationRef.current,
                phase: 'WAITING_FOR_RESULT',
            };
            setOverUnderAutomationPhase('WAITING_FOR_RESULT');
        }
        if (ct === 'even_odd_tool' && config.evenOddAutoPurchase) {
            evenOddAutomationRef.current = {
                ...evenOddAutomationRef.current,
                phase: 'WAITING_FOR_RESULT',
            };
            setEvenOddAutomationPhase('WAITING_FOR_RESULT');
        }

        try { run_panel?.setHasOpenContract(true); } catch { /* non-critical */ }
        openContractCountRef.current[ct] += 1;
        continuousRecoveryAnalysisPendingRef.current[ct] = false;

        if (isContinuous) {
            continuousExecutionReadyRef.current[ct] = true;
            if (
                ct === 'strategy_builder' &&
                triggeredStrategy &&
                triggeredActionIndex === 0 &&
                !continuousStrategyExecutionRef.current
            ) {
                const needsLiveRankedStream = triggeredStrategy.actionBarrierMode === 'ranked';
                const needsContinuousMarketStream = needsLiveRankedStream || config.tickSpeed === 'fast';
                const dp = needsLiveRankedStream
                    ? (lastResolvedDigitsRef.current.length
                        // Derive decimalPlaces from the auto-scan result's pre-computed barrier context
                        ? (continuousDigitStreamRef.current.decimalPlaces ?? null)
                        : null)
                    : null;
                continuousStrategyExecutionRef.current = {
                    symbol: tradeSymbol,
                    strategy: triggeredStrategy,
                    signalKey: triggeredStrategySignalKey,
                    digits: lastResolvedDigitsRef.current.length ? [...lastResolvedDigitsRef.current] : [...digitsRef.current],
                    decimalPlaces: dp,
                    rankedBarrierDigit: null,
                };
                autoStrategyResultsRef.current = [];
                // Stay On Winning Market: keep the scanner alive so it can resume
                // scanning after a loss. Only kill when stayOnWinner is OFF.
                if (isRecoveryAnalysis || !configsRef.current.strategy_builder.stayOnWinningMarket) {
                    strategyAutoScannerCleanupRef.current();
                }

                // Set up a dedicated live tick stream for the locked market so ranked barriers stay fresh.
                if (needsContinuousMarketStream && api_base?.api) {
                    continuousDigitStreamRef.current.cleanup?.();
                    continuousDigitStreamRef.current = { digits: [], decimalPlaces: null, subscriptionId: null, messageSubscription: null, cleanup: null };
                    const streamRef = continuousDigitStreamRef.current;
                    const initStream = async () => {
                        try {
                            let histResp: any = null;
                            if (needsLiveRankedStream) {
                                histResp = await api_base.api?.send({
                                    ticks_history: tradeSymbol,
                                    end: 'latest',
                                    style: 'ticks',
                                    count: Math.max(1000, triggeredStrategy.actionBarrierLookback || 1000),
                                    adjust_start_time: 1,
                                });
                                if (!isRunActive(ct, generation, runId) || histResp?.error) return;
                            }
                            if (!isRunActive(ct, generation, runId) || continuousDigitStreamRef.current !== streamRef) return;
                            const rawPip = histResp?.pip_size
                                ?? histResp?.history?.pip_size
                                ?? (api_base?.pip_sizes as Record<string, number>)?.[tradeSymbol];
                            const parsedPip = Number(rawPip);
                            const streamDp = Number.isInteger(parsedPip) && parsedPip >= 0 ? parsedPip : 2;
                            streamRef.decimalPlaces = streamDp;
                            const prices: number[] = histResp?.history?.prices ?? [];
                            streamRef.digits = prices.map(q => extractRawDigit(q, streamDp)).filter((d): d is number => d !== null);
                            const scheduleLockedFastTrade = () => {
                                const liveConfig = configsRef.current.strategy_builder;
                                const liveSession = sessionsRef.current.strategy_builder;
                                const canOverlap = canOpenBeforeSettlement('fast', liveConfig.mmType);
                                if (
                                    isRunActive(ct, generation, runId) &&
                                    liveConfig.tickSpeed === 'fast' &&
                                    !purchaseInFlightRef.current.strategy_builder &&
                                    (canOverlap || !liveSession.isWaitingForSettlement)
                                ) {
                                    scheduleFastTrade('strategy_builder', generation);
                                }
                            };

                            // Subscribe to live ticks.
                            const subResp: any = await api_base.api?.send({ ticks: tradeSymbol, subscribe: 1 });
                            const subId: string | null = subResp?.subscription?.id ?? null;
                            if (!isRunActive(ct, generation, runId) || continuousDigitStreamRef.current !== streamRef || subResp?.error) {
                                if (subId && api_base?.api) try { api_base.api.send({ forget: subId }); } catch { /* best-effort */ }
                                return;
                            }
                            streamRef.subscriptionId = subId;

                            // Process initial tick from subscription response.
                            if (subResp?.tick?.quote !== undefined) {
                                const d = extractRawDigit(subResp.tick.quote, streamDp);
                                if (d !== null) streamRef.digits.push(d);
                                scheduleLockedFastTrade();
                            }

                            // Listen for subsequent ticks.
                            streamRef.messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                                if (!isRunActive(ct, generation, runId) || continuousDigitStreamRef.current !== streamRef) return;
                                if (data?.msg_type !== 'tick' || data?.tick?.symbol !== tradeSymbol) return;
                                if (subId && data?.subscription?.id !== subId) return;
                                if (data?.tick?.quote === undefined) return;
                                const d = extractRawDigit(data.tick.quote, streamDp);
                                if (d !== null) streamRef.digits.push(d);
                                scheduleLockedFastTrade();
                                // Cap the buffer to avoid unbounded growth.
                                const maxLen = Math.max(1000, triggeredStrategy.actionBarrierLookback || 1000) + 500;
                                if (streamRef.digits.length > maxLen) {
                                    streamRef.digits.splice(0, streamRef.digits.length - maxLen);
                                }
                            }) ?? null;
                        } catch { /* best-effort — continuousStrategy.digits remains as fallback */ }
                    };
                    initStream();
                    streamRef.cleanup = () => {
                        streamRef.messageSubscription?.unsubscribe?.();
                        streamRef.messageSubscription = null;
                        if (streamRef.subscriptionId && api_base?.api) {
                            try { api_base.api.send({ forget: streamRef.subscriptionId }); } catch { /* best-effort */ }
                        }
                        streamRef.subscriptionId = null;
                    };
                }
            }
        }

        // Money management must wait for settlement so the next stake always
        // reflects the latest result. Fast mode overlaps only at a fixed stake.
        if (!canOverlapContracts) {
            updateSession(ct, { isWaitingForSettlement: true });
            // Also update ref immediately
            sessionsRef.current = { ...sessionsRef.current, [ct]: { ...sessionsRef.current[ct], isWaitingForSettlement: true } };
        }
        if (isMultipleStrategies && triggeredStrategy) {
            strategyOpenContractCountRef.current[triggeredStrategy.id] =
                (strategyOpenContractCountRef.current[triggeredStrategy.id] || 0) + 1;
        }

        // ── Track active contract expiry for countdown display ──
        const durUnit = tradeDurationUnit;
        const isTicks = durUnit === 't';
        if (result.buy_time) {
            const expiry = computeExpiryEpoch(result.buy_time, tradeDuration, durUnit);
            activeContractRef.current[ct] = { expiryEpoch: expiry, isTicks };
        }

        // ── Build human-readable longcode for journal + summary ──
        // High/Low Tick reads as "High Tick — tick 5" / "Low Tick — tick 3"
        // in the trade history so the selected tick is always identifiable.
        const isHighLowTickTrade = isHighLowTickDerivType(derivType);
        const predictionLabel = isHighLowTickTrade
            ? (derivType === 'TICKHIGH' ? 'High Tick' : 'Low Tick')
            : prediction.charAt(0).toUpperCase() + prediction.slice(1).replace(/_/g, ' ');
        const selectedTickText = isHighLowTickTrade && ct === 'high_low_tick'
            ? ` — tick ${config.highLowTickSelectedTick}`
            : '';
        const isRankedBarrier = rankedBarrierResolved && (
            triggeredStrategy?.actionBarrierMode === 'ranked'
            || (barrierModeRef.current === 'ranked' && (ct === 'over_under' || ct === 'matches_differs'))
            || (ct === 'matches_tool' && config.matchesBarrierMode === 'ranked')
        );
        const rankedAnnotation = isRankedBarrier
            ? (() => {
                const rankVal = triggeredStrategy?.actionBarrierRank
                    || (ct === 'matches_tool' ? config.matchesBarrierRank : barrierRankRef.current);
                const lookback = triggeredStrategy?.actionBarrierLookback || (typeof tickCount === 'number' ? tickCount : 1000);
                const label = PERCENTAGE_RANK_OPTIONS.find(o => o.value === rankVal)?.label || rankVal;
                return ` (${label}, ${lookback} ticks)`;
            })()
            : '';
        const digitPrefix = isRankedBarrier ? 'ranked digit' : ['DIGITMATCH', 'DIGITDIFF'].includes(derivType) ? 'digit' : 'barrier';
        const barrierText = needsBarrier ? ` ${digitPrefix} ${currentBarrier}${rankedAnnotation}` : '';
        const durationText = isTicks ? `${tradeDuration} tick${tradeDuration > 1 ? 's' : ''}` : `${tradeDuration} ${DURATION_UNIT_OPTIONS.find(o => o.value === durUnit)?.label || durUnit}${tradeDuration > 1 ? 's' : ''}`;
        const marketName = (api_base?.active_symbols as any[])?.find((s: any) => s.symbol === tradeSymbol)?.display_name || tradeSymbol;
        const conditionText = triggeredStrategy
            ? ` — Strategy trigger: ${describeStrategy(triggeredStrategy)}`
            : ct === 'matches_differs' && config.entryCondition !== 'none'
                ? config.entryConditionMarket === '__auto__' ? ' — Auto Scan trigger' : ' — Entry condition trigger'
                : '';
        const longcode = `${predictionLabel}${barrierText}${selectedTickText} on ${marketName} with ${durationText} duration${conditionText}`;
        const buyTransactionId = result.transaction_ids?.buy;

        if (ct === 'strategy_builder' && triggeredStrategy) {
            const journalEntry: StrategyJournalEntry = {
                contractId: String(result.contract_id),
                openedAt: new Date().toISOString(),
                settledAt: null,
                strategy: describeStrategy(triggeredStrategy),
                market: marketName,
                stake: stakeForTrade,
                status: 'open',
                profit: null,
            };
            setStrategyJournal(current => [journalEntry, ...current].slice(0, 200));
        }

        // ── Emit purchase to journal with contract ID and market type (matches normal bot format) ──
        emitToJournal(LogTypes.PURCHASE, { longcode, transaction_id: buyTransactionId });

        // ── Emit live contract to Summary drawer for countdown progress slider ──
        // Normal bots emit the full proposal_open_contract on every tick update.
        // We emit an initial snapshot right after purchase so the Summary tab shows
        // the progress slider / remaining-time countdown immediately.
        const expiryEpoch = result.buy_time ? computeExpiryEpoch(result.buy_time, tradeDuration, durUnit) : null;
        const buyTxId = result.transaction_ids?.buy;
        emitContract({
            contract_id: result.contract_id,
            id: result.contract_id,
            accountID: client.loginid,
            contract_type: derivType,
            longcode,
            underlying_symbol: tradeSymbol,
            display_name: marketName,
            shortcode: derivType,
            purchase_time: result.buy_time,
            date_start: result.buy_time,
            date_expiry: expiryEpoch,
            tick_count: isTicks ? tradeDuration : undefined,
            tick_passed: 0,
            is_sold: 0,
            is_expired: 0,
            status: 'open',
            buy_price: result.buy_price,
            payout: result.payout,
            bid_price: result.buy_price,
            profit: 0,
            currency: currentCurrency,
            sell_price: 0,
            transaction_ids: buyTxId === undefined
                ? undefined
                : { buy: buyTxId },
            entry_spot: undefined,
            exit_spot: undefined,
            current_spot: undefined,
        });

        // ── Journal countdown for Rise/Fall non-tick contracts ──
        if ((prediction === 'rise' || prediction === 'fall') && !isTicks && result.buy_time) {
            const totalSeconds = (() => {
                const d = tradeDuration;
                switch (durUnit) {
                    case 's': return d;
                    case 'm': return d * 60;
                    case 'h': return d * 3600;
                    case 'd': return d * 86400;
                    default: return 0;
                }
            })();
            if (totalSeconds > 0) {
                const unitLabel = DURATION_UNIT_OPTIONS.find(o => o.value === durUnit)?.label || durUnit;
                safeEmit('ui.log.success', {
                    log_type: LogTypes.PURCHASE,
                    extra: { longcode, transaction_id: buyTransactionId },
                    message: `Contract active: ${tradeDuration} ${unitLabel} (${formatCountdown(totalSeconds)} remaining)`,
                });
                // Update journal every 5 seconds with remaining time
                let countdownSecs = totalSeconds;
                const countdownInterval = setInterval(() => {
                    countdownSecs -= 5;
                    if (countdownSecs <= 0 || !isRunActive(ct, generation, runId)) {
                        clearInterval(countdownInterval);
                        runIntervalsRef.current[ct].delete(countdownInterval);
                        return;
                    }
                    safeEmit('ui.log.success', {
                        log_type: LogTypes.PURCHASE,
                        extra: { longcode, transaction_id: buyTransactionId },
                        message: `Contract closing in ${formatCountdown(countdownSecs)}`,
                    });
                }, 5000);
                runIntervalsRef.current[ct].add(countdownInterval);
            }
        }

        // Medium mode advances on a controlled timer after buy ACK.
        // Multiple Strategies uses the same timer to evaluate another selected
        // strategy while independent open legs settle. Fast is quote-driven.
        if (
            runningLoopRef.current[ct] &&
            config.tickSpeed === 'medium' &&
            (canOverlapContracts || isMultipleStrategies)
        ) {
            scheduleTrade(ct, generation, getTickDelay(config.tickSpeed));
        }

        // Subscribe to settlement. Fast execution is advanced by websocket
        // quotes, while settlement remains the source of precise MM state.
        let settlementUnsubscribe = () => undefined;
        const { unsubscribe } = subscribeToContractSettlement(
            result.contract_id,
            (profit: number, settledContract: Record<string, unknown> | null) => {
                strategySettlementUnsubsRef.current.delete(settlementUnsubscribe);
                if (!isRunActive(ct, generation, runId)) return;
                openContractCountRef.current[ct] = Math.max(0, openContractCountRef.current[ct] - 1);
                // Read LATEST config/session from refs
                const latestConfig = configsRef.current[ct];
                const latestSession = sessionsRef.current[ct];
                const isWin = profit > 0;
                playSettlementSound(profit, settlementSoundsEnabledRef.current);

                // Process the settled result before changing continuous state or scheduling.
                const settlementBalance = parseFloat(client.balance) || 0;
                const {
                    session: newSession,
                    shouldStop,
                    stopReason,
                    mmCycleJustReset,
                } = processTradeResult(profit, latestConfig, latestSession, settlementBalance);
                const resumeAnalysisAfterCycleReset = shouldResumeAnalysisAfterCycleReset(
                    latestConfig.executionMode,
                    mmCycleJustReset,
                );
                const overUnderCycleBoundary =
                    ct === 'over_under_tool' &&
                    isOverUnderCycleBoundary(latestConfig.overUnderAutoPurchase, shouldStop, stopReason);
                const evenOddCycleBoundary =
                    ct === 'even_odd_tool' &&
                    isEvenOddCycleBoundary(latestConfig.evenOddAutoPurchase, shouldStop, stopReason);
                const mustStop = shouldStop && !overUnderCycleBoundary && !evenOddCycleBoundary;

                if (resumeAnalysisAfterCycleReset) {
                    continuousExecutionReadyRef.current[ct] = false;
                    continuousRecoveryAnalysisPendingRef.current[ct] = true;
                    continuousRecoveryAnalysisRevisionRef.current[ct] = quoteRevisionRef.current;
                    conditionSnapshotRef.current[ct] = null;
                    delete fixedEntrySmartStateRef.current[ct];
                    delete fixedEntryManualRevisionRef.current[ct];
                    stayOnWinnerMarketRef.current = null;
                    continuousStrategyExecutionRef.current = null;
                    continuousDigitStreamRef.current.cleanup?.();
                    continuousDigitStreamRef.current = {
                        digits: [],
                        decimalPlaces: null,
                        subscriptionId: null,
                        messageSubscription: null,
                        cleanup: null,
                    };
                    if (ct === 'matches_differs') autoConditionResultRef.current = null;
                    if (ct === 'strategy_builder') {
                        lastStrategySignalRef.current = {};
                        pendingStrategySignalsRef.current = [];
                        strategyRuntimeRef.current = {};
                        autoStrategyResultsRef.current = [];
                        activeStrategyIdsRef.current.clear();
                        executedStrategySignalsRef.current.clear();
                        strategySignalLatchesRef.current = {};
                        strategyPathActionStateRef.current = {};
                        pathActionInFlightRef.current.clear();
                        strategyResolutionInFlightRef.current = false;
                        if (latestConfig.strategyAutoMarkets) requestStrategyScannerRestart();
                    }
                } else if (latestConfig.strategyAutoMarkets && latestConfig.stayOnWinningMarket && tradeSymbol) {
                    if (isWin) {
                        stayOnWinnerMarketRef.current = tradeSymbol;
                    } else {
                        stayOnWinnerMarketRef.current = null;
                        continuousStrategyExecutionRef.current = null;
                        continuousDigitStreamRef.current.cleanup?.();
                        continuousDigitStreamRef.current = { digits: [], decimalPlaces: null, subscriptionId: null, messageSubscription: null, cleanup: null };
                        requestStrategyScannerRestart();
                    }
                }

                // ── Feed into drawer: Transactions + Summary via bot.contract ──
                if (settledContract) {
                    emitContract({
                        ...settledContract,
                        id: (settledContract as any).contract_id,
                        accountID: client.loginid,
                        shortcode: derivType,
                        contract_type: derivType,
                        underlying_symbol: tradeSymbol,
                        display_name: marketName,
                        currency: currentCurrency,
                        is_sold: true,
                        is_completed: true,
                        buy_price: result?.buy_price,
                        payout: result?.payout,
                        profit,
                        transaction_ids: result?.transaction_ids
                            ? { ...(settledContract as any).transaction_ids, buy: result.transaction_ids.buy }
                            : (settledContract as any).transaction_ids,
                    });
                }

                // ── Feed into drawer: Journal ──
                if (isWin) {
                    emitToJournal(LogTypes.PROFIT, { currency: currentCurrency, profit });
                } else {
                    emitToJournal(LogTypes.LOST, { currency: currentCurrency, profit });
                }

                if (ct === 'strategy_builder' && triggeredStrategy) {
                    setStrategyJournal(current => current.map(entry => entry.contractId === String(result.contract_id)
                        ? {
                            ...entry,
                            settledAt: new Date().toISOString(),
                            status: isWin ? 'won' : 'lost',
                            profit,
                        }
                        : entry));
                }

                // ── Emit contract.sold status ──
                emitContractStatus({ id: result.contract_id, data: 3 });

                let routedActionArmed = false;
                if (
                    !resumeAnalysisAfterCycleReset &&
                    ct === 'strategy_builder' &&
                    triggeredStrategy &&
                    triggeredGroupId
                ) {
                    if (pathActionInFlightKey) pathActionInFlightRef.current.delete(pathActionInFlightKey);
                    const transition = resolvePathActionResult(
                        triggeredStrategy.id,
                        triggeredGroupId,
                        triggeredActionIndex,
                        isWin,
                        tradeSymbol,
                    );
                    routedActionArmed = Boolean(transition && transition.state.activeIndex > 0);
                }

                if (isMultipleStrategies && triggeredStrategy) {
                    const strategyId = triggeredStrategy.id;
                    strategyOpenContractCountRef.current[strategyId] = Math.max(
                        0,
                        (strategyOpenContractCountRef.current[strategyId] || 1) - 1,
                    );
                    const balance = settlementBalance;
                    const previousLeg = strategyLegSessionsRef.current[strategyId] || DEFAULT_SESSION;
                    strategyLegSessionsRef.current[strategyId] = applyIndependentStrategyResult(
                        profit,
                        latestConfig,
                        previousLeg,
                        balance,
                    );

                    const riskConfig: ContractTypeConfig = { ...latestConfig, mmType: 'none', activationTrigger: null };
                    const riskResult = processTradeResult(profit, riskConfig, latestSession);
                    const portfolioSession = riskResult.session;
                    const selectedLegs = getSelectedExecutionStrategies(
                        strategiesRef.current,
                        strategyExecutionSettingsRef.current,
                    );
                    portfolioSession.currentStake = selectedLegs.reduce((total, strategy) =>
                        total + (strategyLegSessionsRef.current[strategy.id]?.currentStake || latestConfig.baseStake), 0);
                    const totalOpenContracts = Object.values(strategyOpenContractCountRef.current)
                        .reduce((total, count) => total + count, 0);
                    portfolioSession.isWaitingForSettlement = totalOpenContracts > 0;
                    const allSelectedLegsStopped = selectedLegs.length > 0 && selectedLegs.every(strategy =>
                        strategyLegSessionsRef.current[strategy.id]?.isRunning === false);
                    if (riskResult.shouldStop || allSelectedLegsStopped) {
                        runningLoopRef.current[ct] = false;
                        portfolioSession.isRunning = false;
                        try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); run_panel?.setContractStage(contract_stages.NOT_RUNNING as any); } catch { /* non-critical */ }
                        emitError(`Digit Lab: ${riskResult.stopReason || 'All selected strategies reached their limits'} - Final PnL: ${portfolioSession.sessionPnl >= 0 ? '+' : ''}${portfolioSession.sessionPnl.toFixed(2)}`);
                    }
                    activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                    sessionsRef.current = { ...sessionsRef.current, [ct]: portfolioSession };
                    setSessions(previous => ({ ...previous, [ct]: portfolioSession }));

                    const latestSpeed = configsRef.current[ct].tickSpeed;
                    strategyNextEligibleAtRef.current[strategyId] = latestSpeed === 'fast'
                        ? 0
                        : Date.now() + getTickDelay(latestSpeed);
                    if (strategyId) {
                        strategyLastTradeTickRef.current[strategyId] = quoteRevisionRef.current;
                        strategyLastTradeTimeRef.current[strategyId] = Date.now();
                    }
                    if (!riskResult.shouldStop && !allSelectedLegsStopped && runningLoopRef.current[ct] && latestSpeed !== 'fast') {
                        scheduleTrade(ct, generation, getTickDelay(latestSpeed));
                    }
                    return;
                }

                if (mustStop) {
                    runningLoopRef.current[ct] = false;
                    newSession.isRunning = false;
                    try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); run_panel?.setContractStage(contract_stages.NOT_RUNNING as any); } catch { /* non-critical */ }
                    emitError(`Digit Lab: ${stopReason || 'Trading stopped'} — Final PnL: ${newSession.sessionPnl >= 0 ? '+' : ''}${newSession.sessionPnl.toFixed(2)}`);
                }

                // Calculate next stake using latest balance
                const bal = settlementBalance;
                if (!mustStop && runningLoopRef.current[ct]) {
                    // OUP Risk Full Recovery override: when the recovery
                    // ref is active, use the recovery MM stake (with
                    // compounding trade count) instead of the default MM.
                    if (ct === 'advanced_over_under_pro'
                        && oupRiskFullRecoveryActiveRef.current) {
                        newSession.currentStake = calculateOupRiskFullRecoveryStake(
                            latestConfig, newSession, bal,
                            oupRiskFullRecoveryTradeCountRef.current,
                        );
                    } else {
                        const actualNext = calculateNextStake(latestConfig, newSession, bal);
                        newSession.currentStake = actualNext;
                    }
                } else {
                    newSession.currentStake = latestConfig.baseStake;
                }

                if (ct === 'over_under_tool' && latestConfig.overUnderAutoPurchase) {
                    overUnderExecutionPlanRef.current = null;
                    if (overUnderCycleBoundary) {
                        Object.assign(newSession, resetOverUnderCycleSession(newSession, latestConfig.baseStake));
                        overUnderLockedResultRef.current = null;
                        overUnderAutomationByMarketRef.current = {};
                        overUnderAutomationRef.current = createOverUnderAutomationState('SCANNING');
                        setOverUnderScannerResults([]);
                        setOverUnderLockedResult(null);
                        setOverUnderAutomationPhase('SCANNING');
                        overUnderScannerRecalculateRef.current();
                        safeEmit('ui.log.notify', { message: `${stopReason}. Starting a fresh Over/Under cycle.` });
                    } else if (!mustStop && overUnderLockedResultRef.current) {
                        overUnderAutomationRef.current = lockOverUnderOpportunity(overUnderLockedResultRef.current);
                        overUnderAutomationByMarketRef.current = {
                            [getOverUnderResultKey(overUnderLockedResultRef.current)]:
                                overUnderAutomationRef.current,
                        };
                        setOverUnderAutomationPhase('WAITING_FOR_TRIGGER');
                    }
                }

                if (ct === 'even_odd_tool' && latestConfig.evenOddAutoPurchase) {
                    evenOddExecutionPlanRef.current = null;
                    if (evenOddCycleBoundary) {
                        Object.assign(newSession, resetEvenOddCycleSession(newSession, latestConfig.baseStake));
                        evenOddLockedResultRef.current = null;
                        evenOddAutomationByMarketRef.current = {};
                        evenOddAutomationRef.current = createEvenOddAutomationState('SCANNING');
                        evenOddExecutionCandidatesRef.current = [];
                        setEvenOddScannerResults([]);
                        setEvenOddLockedResult(null);
                        setEvenOddAutomationPhase('SCANNING');
                        evenOddScannerRecalculateRef.current();
                        safeEmit('ui.log.notify', { message: `${stopReason}. Starting a fresh Even/Odd cycle.` });
                    } else if (!mustStop && evenOddLockedResultRef.current) {
                        evenOddAutomationRef.current = lockEvenOddOpportunity(evenOddLockedResultRef.current);
                        evenOddAutomationByMarketRef.current = {
                            [getEvenOddResultKey(evenOddLockedResultRef.current)]:
                                evenOddAutomationRef.current,
                        };
                        setEvenOddAutomationPhase('WAITING_FOR_TRIGGER');
                    }
                }

                if (ct === 'matches_tool') {
                    const sequenceDecision = getMatchesSequenceDecision(
                        profit,
                        matchesSequenceAttemptsRef.current,
                        latestConfig.matchesMaximumRuns,
                    );
                    if (sequenceDecision !== 'continue') {
                        newSession.isWaitingForSettlement = false;
                        activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                        sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                        setSessions(previous => ({ ...previous, [ct]: newSession }));
                        safeEmit('ui.log.notify', {
                            message: sequenceDecision === 'stop_win'
                                ? 'Matches Tool sequence stopped after a winning trade.'
                                : `Matches Tool sequence reached ${latestConfig.matchesMaximumRuns} total trades.`,
                        });
                        stopTradingRef.current(ct);
                        return;
                    }
                }

                // Differs Tool — back-to-back execution lifecycle.
                // The Differs rule is DIFFERENT from the Matches Tool's
                // `getMatchesSequenceDecision` (which returns `stop_win` on
                // any positive profit, ending the cycle after the first
                // win). For Differs, the first valid Rank1→Rank2 entry
                // trigger INITIATES the execution sequence, then the bot
                // runs back-to-back until:
                //   1. A loss occurs AND is followed by a recovery win
                //      (a win after at least one loss in this cycle) →
                //      END CYCLE (return to scanner).
                //   2. The run counter reaches the configured maximum
                //      (default 10) → END CYCLE (return to scanner).
                //   3. The session-level take-profit / stop-loss / trade
                //      limit is reached → END CYCLE (handled by the outer
                //      `mustStop` flow, but we also stop here explicitly
                //      to release the market and return to scanner).
                // Otherwise, continue the back-to-back sequence — the
                // existing `differsSequencePlanRef` lock keeps the market
                // locked and the entry-trigger check is skipped on
                // subsequent runs (see fireTrade differs_tool branch).
                if (ct === 'differs_tool') {
                    const maxRuns = Math.max(1, Math.round(latestConfig.differsMaximumRuns));
                    const attempts = differsSequenceAttemptsRef.current;
                    // `newSession.losses` is reset only by `startTrading`
                    // (fresh DEFAULT_SESSION), so `newSession.losses > 0`
                    // means a loss occurred earlier in this cycle. A win
                    // after that = recovery complete.
                    const recoveryComplete = isWin && newSession.losses > 0;
                    const maxRunsReached = attempts >= maxRuns;

                    // Final-loss recovery: when the final configured run
                    // (attempts === maxRuns) settles as a LOSS, do NOT
                    // finalize the cycle immediately. Instead, set the
                    // final-loss-recovery-pending flag and let the cycle
                    // continue for exactly ONE extra recovery run. The
                    // recovery run uses the existing locked plan (no new
                    // Rank1→Rank2 trigger required). After the recovery run
                    // settles, the cycle finalizes regardless of win/loss.
                    // This prevents the bot from finally terminating while
                    // carrying a loss on the final configured run.
                    const finalLossRecoveryInProgress = differsFinalLossRecoveryPendingRef.current;
                    const finalRunWasLoss = maxRunsReached && !isWin && !finalLossRecoveryInProgress;

                    if (finalRunWasLoss) {
                        // Set the flag so the next run (the recovery run) is
                        // allowed by the fireTrade pre-purchase guard (which
                        // normally blocks attempts >= maxRuns). The recovery
                        // run will fire back-to-back via the existing
                        // differsSequencePlanRef lock + tickDelay=0 auto-fire.
                        differsFinalLossRecoveryPendingRef.current = true;
                        // Do NOT end the cycle — fall through to the normal
                        // auto-fire-after-settlement which schedules the
                        // recovery run.
                    } else {
                        // Either the final run was a WIN (normal stop at max),
                        // OR the recovery run just completed (win or loss).
                        // In both cases, finalize the cycle. The recovery
                        // run is exactly one — no second recovery.
                        const shouldEndCycle = mustStop
                            || recoveryComplete
                            || (maxRunsReached && isWin)
                            || finalLossRecoveryInProgress;
                        if (shouldEndCycle) {
                            differsFinalLossRecoveryPendingRef.current = false;
                            newSession.isWaitingForSettlement = false;
                            activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                            sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                            setSessions(previous => ({ ...previous, [ct]: newSession }));
                            const endReason = mustStop
                                ? stopReason
                                : finalLossRecoveryInProgress
                                    ? (isWin
                                        ? 'Differs Tool final-loss recovery won — cycle ended, returning to scanner.'
                                        : 'Differs Tool final-loss recovery lost — cycle ended, returning to scanner.')
                                    : recoveryComplete
                                        ? 'Differs Tool recovery complete — cycle ended, returning to scanner.'
                                        : `Differs Tool reached ${maxRuns} total runs — cycle ended, returning to scanner.`;
                            safeEmit('ui.log.notify', { message: endReason });
                            // stopTrading releases the locked execution market,
                            // clears differsSequencePlanRef /
                            // differsPreviousTickDigitRef /
                            // differsScannerSelectedSymbolRef, and lets the
                            // auto-execute effect re-evaluate the current
                            // top-qualified candidate from scratch.
                            stopTradingRef.current(ct);
                            return;
                        }
                    }
                }

                // Advanced Over & Under Pro Tool — back-to-back execution
                // lifecycle. Same lifecycle as the Differs Tool: the first
                // valid directional reappearance trigger INITIATES the
                // sequence, then the bot runs back-to-back until a loss →
                // recovery win OR the run counter reaches the configured
                // maximum (default 4). Take-profit can stop early via the
                // outer `mustStop` flow. The locked `oupSequencePlanRef`
                // keeps the market + prediction side locked for the
                // back-to-back sequence; the entry-trigger check is
                // skipped on subsequent runs (see fireTrade OUP branch).
                if (ct === 'advanced_over_under_pro') {
                    const maxRuns = Math.max(1, Math.round(latestConfig.oupMaximumRuns));
                    const attempts = oupSequenceAttemptsRef.current;
                    const recoveryComplete = isWin && newSession.losses > 0;
                    const maxRunsReached = attempts >= maxRuns;
                    const finalLossRecoveryInProgress = oupFinalLossRecoveryPendingRef.current;
                    const finalRunWasLoss = maxRunsReached && !isWin && !finalLossRecoveryInProgress;

                    // Risk Full Recovery: when enabled with a non-none MM
                    // type, the recovery MM takes over ONLY after the
                    // default MM has had its ONE recovery attempt and PnL
                    // is still negative. The flow is:
                    //
                    //   1. Loss occurs → default MM activates (martingale,
                    //      add, etc. from the TradingPanel config). The
                    //      FIRST recovery trade uses the DEFAULT MM stake.
                    //   2. If that trade wins and PnL is positive → cycle
                    //      ends normally (default MM recovered).
                    //   3. If that trade wins but PnL is STILL negative →
                    //      Risk Full Recovery takes over: activate the ref,
                    //      start counting recovery trades, keep trading
                    //      with the recovery MM stake until PnL >= 0.
                    //   4. If that trade loses → PnL is even more negative →
                    //      Risk Full Recovery takes over (same as #3).
                    //   5. While Risk Full Recovery is active, each trade
                    //      increments the trade count for martingale
                    //      compounding. When PnL reaches >= 0, the recovery
                    //      deactivates and the cycle ends → fresh cycle.
                    //
                    // If Risk Full Recovery MM type is 'none', the default
                    // MM system continues as-is (normal lifecycle).
                    const riskFullRecoveryEnabled = latestConfig.oupRiskFullRecovery
                        && latestConfig.oupRiskFullRecoveryMmType !== 'none';
                    const pnlStillNegative = newSession.sessionPnl < 0;

                    // Check if the recovery has already been activated
                    // (from a previous settlement in this cycle).
                    const recoveryAlreadyActive = oupRiskFullRecoveryActiveRef.current;

                    // Capture whether the PREVIOUS settlement was a loss
                    // BEFORE updating the ref for THIS settlement. If the
                    // previous trade was a loss, the current trade was the
                    // first recovery attempt, so Risk Full Recovery may
                    // now take over. This replaces the old condition
                    // `recoveryComplete || maxRunsReached` which let the
                    // default MM fire multiple times (compounding the
                    // martingale) before Risk Full Recovery took over,
                    // because `recoveryComplete` only triggers when the
                    // recovery trade WINS and `maxRunsReached` only
                    // triggers after all maxRuns attempts are used — a
                    // recovery trade that LOSES satisfied neither, so the
                    // default MM kept firing until maxRuns was hit.
                    // `prevSettlementWasLoss` covers BOTH step 3 (recovery
                    // won, prev was loss) AND step 4 (recovery lost, prev
                    // was loss). `recoveryComplete` becomes redundant (it
                    // is a subset of prevSettlementWasLoss).
                    const prevSettlementWasLoss = oupPrevSettlementWasLossRef.current;
                    oupPrevSettlementWasLossRef.current = !isWin;

                    // Determine if the default MM has had its recovery
                    // attempt: the previous settlement was a loss, which
                    // means the just-settled trade was the first recovery
                    // attempt. This is the trigger point where Risk Full
                    // Recovery should activate if PnL is still negative.
                    const defaultMmHadRecoveryAttempt = prevSettlementWasLoss;

                    // Activate Risk Full Recovery if:
                    //   - it's enabled with a non-none MM
                    //   - PnL is still negative
                    //   - the default MM has had its recovery attempt
                    //   - it's not already active (don't re-activate)
                    const shouldActivateRecovery = riskFullRecoveryEnabled
                        && pnlStillNegative
                        && defaultMmHadRecoveryAttempt
                        && !recoveryAlreadyActive;

                    // Deactivate Risk Full Recovery if PnL has reached
                    // break-even or positive — the recovery is done.
                    const shouldDeactivateRecovery = recoveryAlreadyActive
                        && !pnlStillNegative;

                    // ── Opposite Recovery activation/deactivation.
                    // When the toggle is ON, after `oupOppositeRecoveryThreshold`
                    // consecutive losses (default 2, editable), flip the trade
                    // direction and use the reverse barrier for subsequent
                    // trades. The override is cleared when PnL reaches
                    // break-even/positive (recovery complete) OR when the cycle
                    // ends. The original prediction is recorded so fireTrade
                    // knows which side to flip to (Over → Under, Under → Over).
                    //
                    // CRITICAL: this block ONLY touches the opposite-recovery
                    // refs. It does NOT touch the Risk Full Recovery refs or
                    // the stake/MM computation. The normal MM systems and the
                    // Risk Full Recovery MM continue to operate exactly as
                    // before — this feature only changes the barrier
                    // prediction and direction of the NEXT trade.
                    //
                    // The consecutive-loss count is `newSession.consecutiveLosses`
                    // (reset to 0 on a win, incremented on a loss), so the
                    // override automatically deactivates when a win resets
                    // the streak — even before PnL fully recovers. Per spec:
                    // "after full recovery or break even then normal cycles
                    // begin again meaning normal prediction barriers and
                    // everything takes over."
                    //
                    // Interaction with Ignore Losing Market: if both are ON,
                    // the market that just had the Opposite Recovery cycle
                    // becomes blocked for the next N cycles (default 3 or
                    // user-defined) per the Ignore Losing Market rules
                    // (NORMAL: lossCount >= 2, AGGRESSIVE: lossCount >= 1).
                    // The Opposite Recovery does not change this — it just
                    // adds the direction flip on top.
                    // Capture whether the override was active BEFORE this
                    // settlement's activation/deactivation logic runs. This is
                    // used by the max-trades counter below to only count trades
                    // that were purchased UNDER the override (not the trade
                    // that triggered the threshold activation).
                    const overrideWasActiveBeforeThisSettlement = oupOppositeRecoveryActiveRef.current;

                    if (latestConfig.oupOppositeRecovery) {
                        const threshold = Math.max(1, Math.round(latestConfig.oupOppositeRecoveryThreshold));
                        if (!isWin && newSession.consecutiveLosses >= threshold) {
                            // Threshold reached: activate the override.
                            // Capture the ORIGINAL prediction from the
                            // just-settled trade (the `prediction` variable
                            // in fireTrade's scope, which is the prediction
                            // that was used for the losing trade). This
                            // LOCKS the opposite direction to the opposite
                            // of this original — no mixing of directions
                            // on subsequent trades. The override fires in
                            // fireTrade reads `originalPredictionRef` and
                            // locks to its opposite for ALL subsequent
                            // trades until full recovery/break-even.
                            // Only capture on the FIRST activation (when
                            // the ref is null) — if the override is
                            // already active, keep the existing original
                            // so the locked direction is stable.
                            if (!oupOppositeRecoveryActiveRef.current) {
                                oupOppositeRecoveryActiveRef.current = true;
                                oupOppositeRecoveryOriginalPredictionRef.current =
                                    (prediction === 'over' || prediction === 'under') ? prediction : null;
                            }
                        } else if (!pnlStillNegative) {
                            // PnL has reached break-even or positive —
                            // full recovery attained. Deactivate the
                            // override. Per spec (non-negotiable): "when
                            // break even or full recovery is attained the
                            // normal processes again take over."
                            //
                            // CRITICAL: a single WIN that does NOT recover
                            // PnL does NOT deactivate the override. The
                            // override STICKS to its mirrored direction
                            // until PnL >= 0. This prevents "mixing of
                            // directions" — the user's reported bug where
                            // a win mid-recovery would deactivate the
                            // override, let the scanner resolve a new
                            // (possibly different) prediction, and then
                            // re-activate with a different original —
                            // causing the locked direction to flip.
                            if (overrideWasActiveBeforeThisSettlement) {
                                oupOppositeRecoveryActiveRef.current = false;
                                oupOppositeRecoveryOriginalPredictionRef.current = null;
                                oupOppositeRecoveryTradeCountRef.current = 0;
                                oupSequencePlanRef.current = null;
                                oupPreviousTickDigitRef.current = null;
                            }
                        }
                        // NOTE: when `isWin && pnlStillNegative` (a win
                        // that didn't recover PnL), we do NOTHING — the
                        // override stays active and locked to its
                        // mirrored direction. The consecutive-loss count
                        // was reset to 0 by the win, but the override is
                        // NOT re-evaluated against the threshold here
                        // (the `if (!isWin && ...)` branch only fires on
                        // a loss). So the override persists through
                        // intermediate wins until PnL >= 0.
                    } else {
                        // Toggle OFF: clear the override state.
                        oupOppositeRecoveryActiveRef.current = false;
                        oupOppositeRecoveryOriginalPredictionRef.current = null;
                        oupOppositeRecoveryTradeCountRef.current = 0;
                        if (overrideWasActiveBeforeThisSettlement) {
                            oupOppositeRecoveryTradeCountRef.current = 0;
                            oupSequencePlanRef.current = null;
                            oupPreviousTickDigitRef.current = null;
                        }
                    }

                    // ── Opposite Recovery Max Trades activation.
                    // When the opposite recovery is active, count each settled
                    // trade that was purchased UNDER the override. When the
                    // count reaches `oupOppositeRecoveryMaxTrades` (default 2,
                    // editable), the bot stops the opposite recovery and ends
                    // the cycle with an accepted loss.
                    if (oupOppositeRecoveryActiveRef.current && overrideWasActiveBeforeThisSettlement) {
                        oupOppositeRecoveryTradeCountRef.current += 1;
                        const maxOppositeTrades = Math.max(1, Math.round(latestConfig.oupOppositeRecoveryMaxTrades));
                        if (oupOppositeRecoveryTradeCountRef.current >= maxOppositeTrades) {
                            oupOppositeRecoveryActiveRef.current = false;
                            oupOppositeRecoveryOriginalPredictionRef.current = null;
                            oupOppositeRecoveryTradeCountRef.current = 0;
                            oupSequencePlanRef.current = null;
                            oupPreviousTickDigitRef.current = null;
                            oupFinalLossRecoveryPendingRef.current = false;
                            oupRiskFullRecoveryActiveRef.current = false;
                            oupRiskFullRecoveryTradeCountRef.current = 0;
                            newSession.isWaitingForSettlement = false;
                            activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                            sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                            setSessions(previous => ({ ...previous, [ct]: newSession }));
                            safeEmit('ui.log.notify', { message: `Advanced Over & Under Pro Opposite Recovery reached ${maxOppositeTrades} max trades — cycle ended with accepted loss.` });
                            handleOupCycleEnd(tradeSymbol, newSession.losses);
                            stopTradingRef.current(ct);
                            return;
                        }
                    }

                    // ── mustStop EARLY-RETURN GUARD (Ignore Losing Market
                    // correctness fix). When mustStop is true (Stop-Loss,
                    // Take-Profit, Trade-Limit, or manual stop), branches
                    // 1/3/4 below fall through to an auto-fire that is
                    // SKIPPED (gated on `!mustStop`), so the cycle ends
                    // without ever calling handleOupCycleEnd. This caused
                    // NORMAL mode to miss blocks when 2 losses occurred but
                    // the cycle was interrupted, and caused AGGRESSIVE
                    // mode to miss blocks on any mustStop-interrupted
                    // loss-led cycle. This guard handles the mustStop
                    // interruption UNIFORMLY — regardless of which branch
                    // would otherwise have been taken — by clearing
                    // state, calling the cycle-end hook with the cycle's
                    // loss count, and returning.
                    if (mustStop) {
                        oupFinalLossRecoveryPendingRef.current = false;
                        oupRiskFullRecoveryActiveRef.current = false;
                        oupRiskFullRecoveryTradeCountRef.current = 0;
                        oupOppositeRecoveryActiveRef.current = false;
                        oupOppositeRecoveryOriginalPredictionRef.current = null;
                        oupOppositeRecoveryTradeCountRef.current = 0;
                        newSession.isWaitingForSettlement = false;
                        activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                        sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                        setSessions(previous => ({ ...previous, [ct]: newSession }));
                        handleOupCycleEnd(tradeSymbol, newSession.losses);
                        stopTradingRef.current(ct);
                        return;
                    }

                    if (shouldActivateRecovery) {
                        oupRiskFullRecoveryActiveRef.current = true;
                        oupRiskFullRecoveryTradeCountRef.current = 0;
                        oupFinalLossRecoveryPendingRef.current = false;
                        // Ignore Losing Market — NORMAL mode trigger:
                        // Risk Full Recovery just activated (which only
                        // happens after a loss-led cycle). When the
                        // toggle is ON in NORMAL mode, the just-armed
                        // market becomes BLOCKED for the configured
                        // number of cycles. The block does NOT
                        // interrupt live execution — the in-flight
                        // recovery trades continue. The block takes
                        // effect on the NEXT arming decision (after
                        // stopTrading releases this cycle).
                        // The actual blocking is deferred to the
                        // cycle-end hook below (so we don't block the
                        // market that's currently executing the
                        // recovery).
                        // Fall through to auto-fire-after-settlement.
                    } else if (shouldDeactivateRecovery) {
                        // PnL has reached break-even or positive —
                        // recovery is complete. End the cycle.
                        oupRiskFullRecoveryActiveRef.current = false;
                        oupRiskFullRecoveryTradeCountRef.current = 0;
                        oupFinalLossRecoveryPendingRef.current = false;
                        oupOppositeRecoveryActiveRef.current = false;
                        oupOppositeRecoveryOriginalPredictionRef.current = null;
                        oupOppositeRecoveryTradeCountRef.current = 0;
                        newSession.isWaitingForSettlement = false;
                        activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                        sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                        setSessions(previous => ({ ...previous, [ct]: newSession }));
                        safeEmit('ui.log.notify', { message: 'Advanced Over & Under Pro Risk Full Recovery complete — PnL recovered, cycle ended.' });
                        // Ignore Losing Market — cycle-end hook: pass the
                        // cycle's total loss count. NORMAL mode blocks iff
                        // lossCount >= 2; AGGRESSIVE mode blocks iff
                        // lossCount >= 1. Recovery only activates after a
                        // loss-led cycle, so lossCount is always >= 1 here
                        // (AGGRESSIVE always blocks). NORMAL blocks only
                        // if 2+ losses occurred.
                        handleOupCycleEnd(tradeSymbol, newSession.losses);
                        stopTradingRef.current(ct);
                        return;
                    } else if (recoveryAlreadyActive && pnlStillNegative) {
                        // Risk Full Recovery is already active and PnL is
                        // still negative — increment the trade count and
                        // keep trading. The stake will be computed by
                        // calculateOupRiskFullRecoveryStake using this count
                        // for martingale compounding.
                        oupRiskFullRecoveryTradeCountRef.current += 1;
                        oupFinalLossRecoveryPendingRef.current = false;
                        // Fall through to auto-fire-after-settlement.
                    } else if (finalRunWasLoss) {
                        oupFinalLossRecoveryPendingRef.current = true;
                        // Fall through to auto-fire-after-settlement.
                    } else {
                        const shouldEndCycle = mustStop
                            || recoveryComplete
                            || (maxRunsReached && isWin)
                            || finalLossRecoveryInProgress;
                        if (shouldEndCycle) {
                            oupFinalLossRecoveryPendingRef.current = false;
                            oupRiskFullRecoveryActiveRef.current = false;
                            oupRiskFullRecoveryTradeCountRef.current = 0;
                            oupOppositeRecoveryActiveRef.current = false;
                            oupOppositeRecoveryOriginalPredictionRef.current = null;
                            oupOppositeRecoveryTradeCountRef.current = 0;
                            newSession.isWaitingForSettlement = false;
                            activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                            sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                            setSessions(previous => ({ ...previous, [ct]: newSession }));
                            const endReason = mustStop
                                ? stopReason
                                : finalLossRecoveryInProgress
                                    ? (isWin
                                        ? 'Advanced Over & Under Pro final-loss recovery won — cycle ended, returning to scanner.'
                                        : 'Advanced Over & Under Pro final-loss recovery lost — cycle ended, returning to scanner.')
                                    : recoveryComplete
                                        ? 'Advanced Over & Under Pro recovery complete — cycle ended, returning to scanner.'
                                        : `Advanced Over & Under Pro reached ${maxRuns} total runs — cycle ended, returning to scanner.`;
                            safeEmit('ui.log.notify', { message: endReason });
                            // Ignore Losing Market — cycle-end hook: pass
                            // the cycle's total loss count. NORMAL mode
                            // blocks iff lossCount >= 2 (2 losses, NOT just
                            // because Risk Full Recovery was used).
                            // AGGRESSIVE mode blocks iff lossCount >= 1
                            // (any loss). The hook also decrements EVERY
                            // blocked market's counter by 1 (except the
                            // just-completed market if it was re-blocked
                            // this cycle), so each blocked market's
                            // countdown is individually tracked.
                            handleOupCycleEnd(tradeSymbol, newSession.losses);
                            stopTradingRef.current(ct);
                            return;
                        }
                    }
                }

                // OUP Risk Full Recovery — re-stamp the saved stake to
                // match the actual purchase stake. The settlement stake
                // computation at line 6277 runs BEFORE the RFR activation
                // logic above, so it reads the PRE-activation ref value
                // and saves the default-MM-compounded stake into
                // newSession.currentStake. But fireTrade's override
                // (which reads the POST-activation ref) actually buys at
                // the RFR stake. This mismatch caused the UI to show the
                // wrong "next stake" (e.g. 4 instead of 2) while the
                // bot bought at the RFR stake — which the user perceived
                // as "the normal MM being applied twice." Re-stamping
                // here (AFTER the activation/increment branches have
                // flipped the ref and bumped the trade count) makes
                // newSession.currentStake match the actual purchase
                // stake. fireTrade's override becomes a redundant (but
                // harmless) safety net.
                if (ct === 'advanced_over_under_pro'
                    && !mustStop
                    && runningLoopRef.current[ct]
                    && oupRiskFullRecoveryActiveRef.current) {
                    newSession.currentStake = calculateOupRiskFullRecoveryStake(
                        latestConfig, newSession, settlementBalance,
                        oupRiskFullRecoveryTradeCountRef.current,
                    );
                }

                // Update state AND ref immediately
                newSession.isWaitingForSettlement = false;
                // Clear countdown — contract settled
                activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
                sessionsRef.current = { ...sessionsRef.current, [ct]: newSession };
                setSessions(prev => ({ ...prev, [ct]: newSession }));

                // Auto-fire after settlement unless fixed-stake fast mode already pre-scheduled.
                const latestSpeed = configsRef.current[ct].tickSpeed;
                if (
                    !mustStop &&
                    runningLoopRef.current[ct] &&
                    (
                        !(ct === 'over_under_tool' && latestConfig.overUnderAutoPurchase) &&
                        !(ct === 'even_odd_tool' && latestConfig.evenOddAutoPurchase) &&
                        (!canOverlapContracts ||
                            routedActionArmed ||
                            latestConfig.executionMode === 'continuous_recovery_analysis')
                    ) &&
                    latestSpeed !== 'fast'
                ) {
                    const tickDelay = (ct === 'matches_tool' && matchesSequencePlanRef.current)
                            || (ct === 'differs_tool' && differsSequencePlanRef.current)
                            || (ct === 'advanced_over_under_pro' && oupSequencePlanRef.current)
                        ? 0
                        : getTickDelay(latestSpeed);
                    scheduleTrade(ct, generation, tickDelay);
                }
            },
            tradeDurationUnit !== 't' ? 5000 : getSettlementPollInterval(config.tickSpeed),
            // onLiveUpdate: forward real-time contract updates to summary card's ProgressSlider
            isTicks ? undefined : (liveContract: Record<string, unknown>) => {
                if (!isRunActive(ct, generation, runId)) return;
                emitContract({
                    ...liveContract,
                    id: (liveContract as any).contract_id || result.contract_id,
                    accountID: client.loginid,
                    shortcode: derivType,
                    contract_type: derivType,
                    underlying_symbol: tradeSymbol,
                    display_name: marketName,
                    currency: currentCurrency,
                    is_sold: false,
                    is_expired: false,
                    status: 'open',
                    buy_price: result?.buy_price,
                    payout: result?.payout,
                    profit: 0,
                    transaction_ids: result?.transaction_ids
                        ? { ...(liveContract as any).transaction_ids, buy: result.transaction_ids.buy }
                        : (liveContract as any).transaction_ids,
                    // Preserve time-based fields for ProgressSlider (seconds/minutes/hours)
                    purchase_time: liveContract.purchase_time || result.buy_time,
                    date_start: liveContract.date_start || result.buy_time,
                    date_expiry: liveContract.date_expiry || expiryEpoch,
                    // Forward tick progress for tick-based contracts
                    tick_count: liveContract.tick_count || (isTicks ? tradeDuration : undefined),
                    tick_passed: liveContract.tick_passed || 0,
                });
            },
        );
        settlementUnsubscribe = unsubscribe;

        strategySettlementUnsubsRef.current.add(unsubscribe);
        if (!canOverlapContracts && !isMultipleStrategies) unsubRefs.current[ct] = unsubscribe;
    }, [currentCurrency, client.balance, client.loginid, evaluateFixedEntryPoint, executeHedgeTrade, isRunActive, requestStrategyScannerRestart, resolvePathActionResult, resolveStrategySignal, run_panel, scheduleFastTrade, scheduleTrade, tickCount, updateSession]);

    fireTradeRef.current = fireTrade;

    useEffect(() => {
        if (
            sessions.matches_tool.isRunning
            && !matchesScannerSelectedSymbolRef.current
            && !matchesSequencePlanRef.current
            && !purchaseInFlightRef.current.matches_tool
            && !sessionsRef.current.matches_tool.isWaitingForSettlement
        ) {
            scheduleTrade('matches_tool', runGenerationRef.current.matches_tool, 0);
        }
    }, [quotes, scheduleTrade, sessions.matches_tool.isRunning]);

    // Start trading
    const startTrading = useCallback((ct: DigitContractType) => {
        const config = configsRef.current[ct];
        if (!hasExecutionPrediction(ct, config) || runningLoopRef.current[ct]) return;
        if (ct === 'strategy_builder' && !strategiesRef.current.some(strategy => strategy.enabled)) return;
        const selectedStrategies = ct === 'strategy_builder'
            ? getSelectedExecutionStrategies(strategiesRef.current, strategyExecutionSettingsRef.current)
            : [];
        if (ct === 'strategy_builder') {
            const mode = strategyExecutionSettingsRef.current.mode;
            const setupError = mode === 'hedging'
                ? getHedgeCompatibilityError(selectedStrategies)
                : mode === 'multiple' && selectedStrategies.length === 0
                    ? 'Select at least one enabled saved strategy for Multiple Strategies.'
                    : selectedStrategies.length === 0
                        ? 'Add and enable at least one strategy.'
                        : null;
            if (setupError) {
                emitError(`Strategy Builder not started: ${setupError}`);
                return;
            }
        }

        const generation = runGenerationRef.current[ct] + 1;
        runContextRef.current[ct]?.controller.abort();
        runGenerationRef.current[ct] = generation;
        const controller = new AbortController();
        runContextRef.current[ct] = { id: `${ct}:${Date.now()}:${++runSequenceRef.current}`, generation, controller };
        fastTradeRevisionRef.current[ct] = 0;
        fastTriggerRevisionRef.current[ct] = 0;
        clearHotProposalSubscriptions();
        const staleTimer = nextTradeTimerRef.current[ct];
        if (staleTimer) clearTimeout(staleTimer);
        nextTradeTimerRef.current[ct] = null;
        nextTradeDueAtRef.current[ct] = null;
        runIntervalsRef.current[ct].forEach(interval => clearInterval(interval));
        runIntervalsRef.current[ct].clear();
        purchaseInFlightRef.current[ct] = false;
        purchaseInFlightRunIdRef.current[ct] = null;
        runningLoopRef.current[ct] = true;
        openContractCountRef.current[ct] = 0;
        continuousExecutionReadyRef.current[ct] = false;
        continuousRecoveryAnalysisPendingRef.current[ct] = false;
        continuousRecoveryAnalysisRevisionRef.current[ct] = quoteRevisionRef.current;
        if (ct === 'strategy_builder') continuousStrategyExecutionRef.current = null;
        if (ct === 'strategy_builder') continuousDigitStreamRef.current.cleanup?.();
        continuousDigitStreamRef.current = { digits: [], decimalPlaces: null, subscriptionId: null, messageSubscription: null, cleanup: null };
        conditionSnapshotRef.current[ct] = null;
        delete fixedEntrySmartStateRef.current[ct];
        delete fixedEntryManualRevisionRef.current[ct];
        if (ct === 'matches_differs') autoConditionResultRef.current = null;
        if (ct === 'matches_tool') {
            matchesSequenceAttemptsRef.current = 0;
            const selectedScannerData = matchesScannerSelectedSymbolRef.current
                ? matchesScannerDataRef.current[matchesScannerSelectedSymbolRef.current]
                : null;
            matchesLastTriggerRevisionRef.current = selectedScannerData?.snapshot.revision ?? quoteRevisionRef.current;
            matchesSequencePlanRef.current = null;
        }
        if (ct === 'differs_tool') {
            // Phase 24 (Restart): clean session. No stale locks, triggers,
            // least-digit selections, recovery state, or pending purchases.
            differsSequenceAttemptsRef.current = 0;
            const selectedScannerData = differsScannerSelectedSymbolRef.current
                ? differsScannerDataRef.current[differsScannerSelectedSymbolRef.current]
                : null;
            differsLastTriggerRevisionRef.current = selectedScannerData?.snapshot.revision ?? quoteRevisionRef.current;
            differsSequencePlanRef.current = null;
            differsPreviousTickDigitRef.current = null;
            differsFinalLossRecoveryPendingRef.current = false;
        }
        if (ct === 'advanced_over_under_pro') {
            // Phase 24 (Restart): clean session. No stale locks, triggers,
            // direction selections, recovery state, or pending purchases.
            oupSequenceAttemptsRef.current = 0;
            const selectedScannerData = oupScannerSelectedSymbolRef.current
                ? oupScannerDataRef.current[oupScannerSelectedSymbolRef.current]
                : null;
            oupLastTriggerRevisionRef.current = selectedScannerData?.snapshot.revision ?? quoteRevisionRef.current;
            oupSequencePlanRef.current = null;
            oupPreviousTickDigitRef.current = null;
            oupFinalLossRecoveryPendingRef.current = false;
            oupRiskFullRecoveryActiveRef.current = false;
            oupRiskFullRecoveryTradeCountRef.current = 0;
            oupPrevSettlementWasLossRef.current = false;
            oupOppositeRecoveryActiveRef.current = false;
            oupOppositeRecoveryOriginalPredictionRef.current = null;
            oupOppositeRecoveryTradeCountRef.current = 0;
        }
        if (ct === 'over_under_tool') {
            overUnderExecutionPlanRef.current = null;
            overUnderLockedResultRef.current = null;
            overUnderAutomationByMarketRef.current = {};
            overUnderAutomationRef.current = createOverUnderAutomationState(
                config.overUnderAutoPurchase ? 'SCANNING' : 'IDLE'
            );
            setOverUnderLockedResult(null);
            setOverUnderAutomationPhase(config.overUnderAutoPurchase ? 'SCANNING' : 'IDLE');
        }
        if (ct === 'even_odd_tool') {
            evenOddExecutionPlanRef.current = null;
            evenOddLockedResultRef.current = null;
            evenOddAutomationByMarketRef.current = {};
            evenOddAutomationRef.current = createEvenOddAutomationState(
                config.evenOddAutoPurchase ? 'SCANNING' : 'IDLE'
            );
            setEvenOddLockedResult(null);
            setEvenOddAutomationPhase(config.evenOddAutoPurchase ? 'SCANNING' : 'IDLE');
        }
        if (ct === 'strategy_builder') {
            lastStrategySignalRef.current = {};
            pendingStrategySignalsRef.current = [];
            strategyPathActionStateRef.current = {};
            pathActionInFlightRef.current.clear();
            strategyRuntimeRef.current = {};
            candleCacheRef.current = {};
            autoStrategyResultsRef.current = [];
            stayOnWinnerMarketRef.current = null;
            lastAutoStrategyMarketRef.current = null;
            activeStrategyIdsRef.current.clear();
            executedStrategySignalsRef.current.clear();
            strategySignalLatchesRef.current = {};
            strategyResolutionInFlightRef.current = false;
            chainImmCounterRef.current = 0;
            strategyOpenContractCountRef.current = {};
            strategyNextEligibleAtRef.current = {};
            hedgeBatchInFlightRef.current = false;
            hedgeCyclePnlRef.current = 0;
        }
        const startingBalance = parseFloat(client.balance) || 0;
        if (ct === 'strategy_builder' && strategyExecutionSettingsRef.current.mode !== 'disabled') {
            strategyLegSessionsRef.current = createStrategyLegSessions(selectedStrategies, config, startingBalance);
        } else if (ct === 'strategy_builder') {
            strategyLegSessionsRef.current = {};
        }
        const groupedStake = ct === 'strategy_builder' && strategyExecutionSettingsRef.current.mode !== 'disabled'
            ? Object.values(strategyLegSessionsRef.current).reduce((total, leg) => total + leg.currentStake, 0)
            : calculateNextStake(config, DEFAULT_SESSION, startingBalance);
        const freshSession: SessionState = {
            ...DEFAULT_SESSION,
            isRunning: true,
            currentStake: groupedStake,
        };
        // Update ref IMMEDIATELY so fireTrade (called via setTimeout) reads isRunning=true.
        // Do NOT rely on the useEffect([sessions]) which runs after next render — too late.
        sessionsRef.current = { ...sessionsRef.current, [ct]: freshSession };
        setSessions(prev => ({ ...prev, [ct]: freshSession }));

        // ── Freeze symbol and block Blockly clobber BEFORE setIsRunning ──
        // chart_store's MobX reaction fires synchronously on setIsRunning(true)
        // and calls updateSymbol() which reads the global Blockly workspace's
        // market block — overwriting the user's Digit Trading Lab selection.
        manualSymbolRef.current = selectedMarketSymbolRef.current || chart_store?.symbol;
        try { chart_store?.setIgnoreBlocklySymbol(true); } catch { /* non-critical */ }

        // ── Integrate with drawer: set running state, open drawer ──
        try {
            run_panel?.setIsRunning(true);
            run_panel?.setHasOpenContract(false);
            run_panel?.setContractStage(contract_stages.RUNNING);
            run_panel?.toggleDrawer(true);
        } catch { /* non-critical */ }
        window.dispatchEvent(new Event(DIGIT_STREAM_ENSURE_EVENT));

        // ── Ensure bot.contract listeners are registered for Summary + Transactions ──
        // run_panel.registerBotListeners() already registers these, but the lab bypasses
        // the XML bot flow. Unregister first to prevent duplicates, then re-register.
        try {
            const scHandler = summary_card?.onBotContractEvent;
            const txHandler = transactions?.onBotContractEvent;
            if (scHandler) { observer.unregister('bot.contract', scHandler); observer.register('bot.contract', scHandler); }
            if (txHandler) { observer.unregister('bot.contract', txHandler); observer.register('bot.contract', txHandler); }
        } catch { /* non-critical */ }

        if (config.tickSpeed !== 'fast' && !(ct === 'over_under_tool' && config.overUnderAutoPurchase) && !(ct === 'even_odd_tool' && config.evenOddAutoPurchase)) {
            scheduleTrade(ct, generation, getTickDelay(config.tickSpeed));
        }
    }, [client.balance, run_panel, scheduleTrade, summary_card, transactions]);

    startTradingRef.current = startTrading;

    // Stop trading
    const stopTrading = useCallback((ct: DigitContractType, fromDrawer = false) => {
        const stoppedRunId = runContextRef.current[ct]?.id || null;
        runContextRef.current[ct]?.controller.abort();
        runContextRef.current[ct] = null;
        runGenerationRef.current[ct] += 1;
        runningLoopRef.current[ct] = false;
        purchaseInFlightRef.current[ct] = false;
        purchaseInFlightRunIdRef.current[ct] = null;
        if (hedgeBatchRunIdRef.current === stoppedRunId) {
            hedgeBatchRunIdRef.current = null;
            hedgeBatchInFlightRef.current = false;
        }
        clearHotProposalSubscriptions();
        strategySettlementUnsubsRef.current.forEach(unsubscribe => unsubscribe());
        strategySettlementUnsubsRef.current.clear();
        openContractCountRef.current[ct] = 0;
        continuousExecutionReadyRef.current[ct] = false;
        continuousRecoveryAnalysisPendingRef.current[ct] = false;
        continuousRecoveryAnalysisRevisionRef.current[ct] = -1;
        if (ct === 'strategy_builder') {
            continuousStrategyExecutionRef.current = null;
            stayOnWinnerMarketRef.current = null;
            lastAutoStrategyMarketRef.current = null;
            continuousDigitStreamRef.current.cleanup?.();
            strategyScannerGenerationRef.current = 0;
            setStrategyScannerGeneration(0);
        }
        continuousDigitStreamRef.current = { digits: [], decimalPlaces: null, subscriptionId: null, messageSubscription: null, cleanup: null };
        const pendingTimer = nextTradeTimerRef.current[ct];
        if (pendingTimer) clearTimeout(pendingTimer);
        nextTradeTimerRef.current[ct] = null;
        nextTradeDueAtRef.current[ct] = null;
        runIntervalsRef.current[ct].forEach(interval => clearInterval(interval));
        runIntervalsRef.current[ct].clear();
        conditionSnapshotRef.current[ct] = null;
        delete fixedEntrySmartStateRef.current[ct];
        delete fixedEntryManualRevisionRef.current[ct];
        if (ct === 'matches_differs') autoConditionResultRef.current = null;
        if (ct === 'matches_tool') {
            matchesLastTriggerRevisionRef.current = -1;
            matchesSequencePlanRef.current = null;
        }
        if (ct === 'differs_tool') {
            // Phase 23 (Manual Stop): immediately clear all trigger/lock
            // state so no delayed callback can fire a purchase afterward.
            // Phase 13 (After Unlock): release the old execution market so
            // the auto-execute effect re-evaluates from scratch and arms the
            // CURRENT top-qualified candidate (not the just-unlocked one).
            // Without this, a previously-armed market that just finished
            // its loss → recovery → unlock cycle would remain "selected"
            // and the auto-execute effect would re-arm it even if another
            // market is now top-qualified.
            // Final-loss recovery: clear the pending flag so a manual Stop
            // during the final-loss recovery window prevents the recovery
            // run from firing. Manual Stop overrides everything.
            differsLastTriggerRevisionRef.current = -1;
            differsSequencePlanRef.current = null;
            differsPreviousTickDigitRef.current = null;
            differsScannerSelectedSymbolRef.current = null;
            setDiffersScannerSelection(null);
            differsFinalLossRecoveryPendingRef.current = false;
        }
        if (ct === 'advanced_over_under_pro') {
            // Manual Stop: same as Differs — immediately clear all
            // trigger/lock state so no delayed callback can fire a
            // purchase afterward. Release the old execution market so
            // the auto-execute effect re-evaluates from scratch and arms
            // the CURRENT top-qualified candidate. Clear the final-loss
            // recovery flag so a manual Stop during the final-loss
            // recovery window prevents the recovery run from firing.
            //
            // CRITICAL (user-requested fix): do NOT clear
            // `oupScannerSelectedSymbolRef` or `setOupScannerSelection`
            // here. The scanner ranking must ALWAYS remain active and
            // live as long as "Scan eligible markets" is ON — even
            // after Stop. Clearing the selection would make the scanner
            // appear to "freeze" (no highlighted market, no live
            // selection updates). Keeping the selection lets the user
            // see which market is selected while the ranking continues
            // to update around it. The auto-execute effect will
            // re-start the bot when conditions are met again (entry
            // trigger fires or a qualified market is armed), per spec:
            // "when the auto executor is on even if a user clicked on
            // stop when conditions meet again the execution remains
            // imminent."
            oupLastTriggerRevisionRef.current = -1;
            oupSequencePlanRef.current = null;
            oupPreviousTickDigitRef.current = null;
            oupFinalLossRecoveryPendingRef.current = false;
            oupRiskFullRecoveryActiveRef.current = false;
            oupRiskFullRecoveryTradeCountRef.current = 0;
            oupPrevSettlementWasLossRef.current = false;
            oupOppositeRecoveryActiveRef.current = false;
            oupOppositeRecoveryOriginalPredictionRef.current = null;
            oupOppositeRecoveryTradeCountRef.current = 0;
        }
        if (ct === 'high_low_tick') {
            // Manual Stop / cycle end: reset the hedge-run counter so
            // the next cycle (whether user-started or auto-executed)
            // begins a fresh 2-hedge throttle window on its market.
            // Without this, the count from the just-ended cycle would
            // persist and could let a new cycle switch markets before
            // running 2 hedges (in hedging + auto-execute mode).
            hltHedgeRunCountRef.current = 0;
        }
        if (ct === 'over_under_tool') {
            overUnderExecutionPlanRef.current = null;
            overUnderLockedResultRef.current = null;
            overUnderAutomationByMarketRef.current = {};
            overUnderAutomationRef.current = createOverUnderAutomationState('STOPPED');
            setOverUnderLockedResult(null);
            setOverUnderAutomationPhase('STOPPED');
        }
        if (ct === 'even_odd_tool') {
            evenOddExecutionPlanRef.current = null;
            evenOddLockedResultRef.current = null;
            evenOddAutomationByMarketRef.current = {};
            evenOddAutomationRef.current = createEvenOddAutomationState('STOPPED');
            setEvenOddLockedResult(null);
            setEvenOddAutomationPhase('STOPPED');
        }
        if (ct === 'matches_differs') {
            autoScannerCleanupRef.current();
            singleMarketCleanupRef.current();
            autoScannerSnapshotsRef.current = {};
            singleMarketDigitsRef.current = [];
        }
        if (ct === 'strategy_builder') {
            lastStrategySignalRef.current = {};
            pendingStrategySignalsRef.current = [];
            strategyPathActionStateRef.current = {};
            pathActionInFlightRef.current.clear();
            strategyRuntimeRef.current = {};
            candleCacheRef.current = {};
            autoStrategyResultsRef.current = [];
            activeStrategyIdsRef.current.clear();
            executedStrategySignalsRef.current.clear();
            strategySignalLatchesRef.current = {};
            strategyResolutionInFlightRef.current = false;
            strategyAutoScannerCleanupRef.current();
            strategyLegSessionsRef.current = {};
            strategyOpenContractCountRef.current = {};
            strategyNextEligibleAtRef.current = {};
            hedgeBatchInFlightRef.current = false;
            hedgeCyclePnlRef.current = 0;
        }
        unsubRefs.current[ct]?.();
        unsubRefs.current[ct] = null;
        // Clear countdown on stop
        activeContractRef.current[ct] = { expiryEpoch: null, isTicks: true };
        // Update sessionsRef IMMEDIATELY so fireTrade guard catches it (don't wait for React render)
        const stoppedSession = { ...sessionsRef.current[ct], isRunning: false, isWaitingForSettlement: false };
        sessionsRef.current = { ...sessionsRef.current, [ct]: stoppedSession };
        updateSession(ct, { isRunning: false, isWaitingForSettlement: false });

        // ── Re-allow Blockly symbol sync for Bot Builder ──
        try { chart_store?.setIgnoreBlocklySymbol(false); } catch { /* non-critical */ }

        // ── Integrate with drawer: stop state ──
        try {
            run_panel?.setIsRunning(false);
            run_panel?.setHasOpenContract(false);
            run_panel?.setContractStage(contract_stages.NOT_RUNNING);
        } catch { /* non-critical */ }
        window.dispatchEvent(new Event(DIGIT_STREAM_ENSURE_EVENT));

        // ── When stopped from drawer, emit bot.stop so the drawer transitions properly ──
        if (fromDrawer) {
            try { observer.emit('bot.stop'); } catch { /* non-critical */ }
            try { observer.emit('bot.trade_again', false); } catch { /* non-critical */ }
        }

        // ── Unregister bot.contract listeners ──
        try {
            observer.unregister('bot.contract', summary_card?.onBotContractEvent);
            observer.unregister('bot.contract', transactions?.onBotContractEvent);
        } catch { /* non-critical */ }

        emitToJournal(LogTypes.SELL, { sold_for: `${currentCurrency} — Lab stopped`, currency: currentCurrency });
    }, [updateSession, currentCurrency, summary_card, transactions]);

    // Keep stopTradingRef updated so the reaction always calls the latest version
    stopTradingRef.current = stopTrading;

    useEffect(() => {
        (Object.keys(runningLoopRef.current) as DigitContractType[]).forEach(activeContractType => {
            if (activeContractType !== contractType && runningLoopRef.current[activeContractType]) {
                stopTradingRef.current(activeContractType);
            }
        });
    }, [contractType]);

    // ── Watch drawer Stop button via MobX reactions ──
    // Two reactions are needed because the store's stopBot() has two code paths:
    //   1. has_open_contract=false → setIsRunning(false) immediately → reaction on is_running catches it
    //   2. has_open_contract=true  → setContractStage(IS_STOPPING) but is_running stays TRUE
    //      The lab sets has_open_contract=true, so path 2 is what actually fires.
    //      We must watch contract_stage for IS_STOPPING and force-stop the lab.
    useEffect(() => {
        if (!run_panel) return;

        // Reaction 1: is_running → false (covers the no-open-contract path)
        const disposeRunning = reaction(
            () => run_panel.is_running,
            (isRunning) => {
                if (isRunning) return; // only care about stop
                (Object.keys(runningLoopRef.current) as DigitContractType[]).forEach(ct => {
                    if (runningLoopRef.current[ct]) {
                        stopTradingRef.current(ct, true);
                    }
                });
            },
        );

        // Reaction 2: contract_stage → IS_STOPPING (covers the has-open-contract path)
        const disposeStage = reaction(
            () => run_panel.contract_stage,
            (stage) => {
                // IS_STOPPING = 5 — the store enters this when stopBot() sees has_open_contract=true
                if (stage !== 5) return;
                (Object.keys(runningLoopRef.current) as DigitContractType[]).forEach(ct => {
                    if (runningLoopRef.current[ct]) {
                        stopTradingRef.current(ct, true);
                    }
                });
            },
        );

        return () => { disposeRunning(); disposeStage(); };
    }, [run_panel]);

    // Cleanup on unmount — also reset drawer state
    useEffect(() => {
        return () => {
            (Object.keys(runningLoopRef.current) as DigitContractType[]).forEach(k => {
                runContextRef.current[k]?.controller.abort();
                runContextRef.current[k] = null;
                runGenerationRef.current[k] += 1;
                runningLoopRef.current[k] = false;
                purchaseInFlightRef.current[k] = false;
                purchaseInFlightRunIdRef.current[k] = null;
                const pendingTimer = nextTradeTimerRef.current[k];
                if (pendingTimer) clearTimeout(pendingTimer);
                nextTradeTimerRef.current[k] = null;
                nextTradeDueAtRef.current[k] = null;
                runIntervalsRef.current[k].forEach(interval => clearInterval(interval));
                runIntervalsRef.current[k].clear();
            });
            hedgeBatchRunIdRef.current = null;
            hedgeBatchInFlightRef.current = false;
            Object.values(unsubRefs.current).forEach(unsub => unsub?.());
            strategySettlementUnsubsRef.current.forEach(unsubscribe => unsubscribe());
            strategySettlementUnsubsRef.current.clear();
            clearHotProposalSubscriptions();
            try { run_panel?.setIsRunning(false); run_panel?.setHasOpenContract(false); run_panel?.setContractStage(contract_stages.NOT_RUNNING as any); } catch { /* non-critical */ }
            try {
                observer.unregister('bot.contract', summary_card?.onBotContractEvent);
                observer.unregister('bot.contract', transactions?.onBotContractEvent);
            } catch { /* non-critical */ }
            // Clean up auto-scanner and single-market subscriptions
            autoScannerCleanupRef.current();
            singleMarketCleanupRef.current();
            strategyAutoScannerCleanupRef.current();
            continuousDigitStreamRef.current.cleanup?.();
        };
    }, [run_panel, summary_card, transactions]);

    // ── Single-market condition monitor for matches/differs ──
    // When entryCondition is active and entryConditionMarket is a specific symbol (not '__auto__'),
    // subscribes to that market's ticks via api_base and buffers digits for condition checking.
    useEffect(() => {
        const mdConfig = configsRef.current.matches_differs;
        conditionSnapshotRef.current.matches_differs = null;
        // Only active when: condition enabled, specific market chosen, bot is running
        if (mdConfig.entryCondition === 'none' || mdConfig.entryConditionMarket === '__auto__') {
            singleMarketCleanupRef.current();
            singleMarketDigitsRef.current = [];
            return;
        }
        if (!runningLoopRef.current.matches_differs) {
            singleMarketCleanupRef.current();
            return;
        }

        // Lifecycle hardening: stop single-market monitoring when the user
        // is not on the Matches/Differs tool.
        if (contractType !== 'matches_differs') {
            singleMarketCleanupRef.current();
            return;
        }

        const targetSymbol = mdConfig.entryConditionMarket;
        if (!targetSymbol || !api_base?.api) return;
        const runContext = runContextRef.current.matches_differs;
        if (!runContext || !isRunActive('matches_differs', runContext.generation, runContext.id)) return;
        const { generation, id: runId } = runContext;

        let active = true;
        const isMonitorActive = () => active && isRunActive('matches_differs', generation, runId);
        const localDigits: number[] = [];
        let subId: string | null = null;
        let msgUnsub: { unsubscribe?: () => void } | null = null;

        const subscribe = async () => {
            try {
                // Fetch some history first for initial data
                const histResp: any = await api_base.api.send({
                    ticks_history: targetSymbol,
                    end: 'latest',
                    style: 'ticks',
                    count: 500,
                    adjust_start_time: 1,
                });
                if (!isMonitorActive()) return;
                if (!histResp?.error) {
                    (histResp?.history?.prices ?? []).forEach((price: number | string) => {
                        const digit = getLastDigitForSymbol(price, targetSymbol);
                        if (digit !== null) localDigits.push(digit);
                    });
                    singleMarketDigitsRef.current = localDigits;
                }

                if (!isMonitorActive()) return;

                // Subscribe to live ticks
                const subResp: any = await api_base.api.send({ ticks: targetSymbol, subscribe: 1 });
                const returnedSubId: string | null = subResp?.subscription?.id ?? null;
                if (!isMonitorActive() || subResp?.error) {
                    if (returnedSubId && api_base?.api) try { api_base.api.send({ forget: returnedSubId }); } catch { /* best-effort */ }
                    return;
                }

                subId = returnedSubId;

                if (subResp?.tick?.quote !== undefined) {
                    const digit = getLastDigitForSymbol(subResp.tick.quote, targetSymbol);
                    if (digit !== null) { localDigits.push(digit); singleMarketDigitsRef.current = localDigits; }
                }

                msgUnsub = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                    if (!isMonitorActive()) return;
                    if (data?.msg_type !== 'tick' || data?.tick?.symbol !== targetSymbol) return;
                    if (subId && data?.subscription?.id !== subId) return;

                    const quote = data.tick?.quote;
                    if (quote === undefined) return;
                    const digit = getLastDigitForSymbol(quote, targetSymbol);
                    if (digit === null) return;
                    localDigits.push(digit);
                    if (localDigits.length > 5000) localDigits.shift();
                    singleMarketDigitsRef.current = localDigits;
                });
            } catch {
                // Failed — condition checks will use empty buffer
            }
        };

        subscribe();

        singleMarketCleanupRef.current = () => {
            active = false;
            msgUnsub?.unsubscribe?.();
            msgUnsub = null;
            if (subId && api_base?.api) {
                try { api_base.api.send({ forget: subId }); } catch { /* best-effort */ }
            }
            subId = null;
            localDigits.length = 0;
            singleMarketDigitsRef.current = [];
        };

        return () => { singleMarketCleanupRef.current(); };
    }, [contractType, sessions.matches_differs.isRunning, configs.matches_differs.entryCondition, configs.matches_differs.entryConditionMarket, isRunActive, tickCount]);

    // ── Auto-market condition scanner for matches/differs ──
    // When entryConditionMarket === '__auto__', subscribes to ticks from all R_* markets
    // in PARALLEL (each on the SAME api_base WebSocket — Deriv supports multiple tick subs
    // on one connection). Checks condition on each. When triggered, sets autoConditionResultRef.
    // Uses api_base (NOT analysis_api) to avoid conflicting with useDigitStream's connection.
    useEffect(() => {
        const mdConfig = configsRef.current.matches_differs;
        if (mdConfig.entryCondition !== 'second_least_to_least' || mdConfig.entryConditionMarket !== '__auto__') {
            autoScannerCleanupRef.current();
            autoScannerSnapshotsRef.current = {};
            return;
        }
        if (!runningLoopRef.current.matches_differs) {
            autoScannerCleanupRef.current();
            return;
        }

        // Lifecycle hardening: stop auto-market scanner when the user is not
        // on the Matches/Differs tool.
        if (contractType !== 'matches_differs') {
            autoScannerCleanupRef.current();
            autoScannerSnapshotsRef.current = {};
            return;
        }
        const runContext = runContextRef.current.matches_differs;
        if (!runContext || !isRunActive('matches_differs', runContext.generation, runContext.id)) return;
        const { generation, id: runId } = runContext;

        let active = true;
        const isMonitorActive = () => active && isRunActive('matches_differs', generation, runId);
        const markets = digitMarkets;
        if (!markets.length) { autoScannerCleanupRef.current = () => {}; return; }

        // Each market gets its own: digit buffer, subscription ID, and onMessage unsub
        const marketState: Array<{
            symbol: string;
            digits: number[];
            subId: string | null;
            unsub: () => void;
        }> = [];

        // Subscribe to a single market — all markets run in parallel via Promise.all
        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!isMonitorActive()) return;
            if (!api_base?.api) return;
            const localDigits: number[] = [];

            try {
                // Step 1: Fetch tick history for initial data (small count to avoid rate limits)
                const histResp: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: 500,
                    adjust_start_time: 1,
                });
                if (!isMonitorActive()) return;

                if (histResp?.error) return; // skip this market

                const prices: (number | string)[] = histResp?.history?.prices ?? [];
                prices.forEach(price => {
                    const digit = getLastDigitForSymbol(price, market.symbol);
                    if (digit !== null) localDigits.push(digit);
                });

                const initialResult = checkSecondLeastToLeastCondition(localDigits, tickCount, null);
                autoScannerSnapshotsRef.current[market.symbol] = initialResult.newSnapshot;

                if (!isMonitorActive()) return;

                // Step 2: Subscribe to live ticks on the SAME api_base connection
                const subResp: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subId: string | null = subResp?.subscription?.id ?? null;
                if (!isMonitorActive() || subResp?.error) {
                    if (subId && api_base?.api) try { api_base.api.send({ forget: subId }); } catch { /* best-effort */ }
                    return;
                }

                // Process initial tick from subscribe response
                if (subResp?.tick?.quote !== undefined) {
                    const digit = getLastDigitForSymbol(subResp.tick.quote, market.symbol);
                    if (digit !== null) localDigits.push(digit);
                }

                // Step 3: Listen for live ticks via api_base's onMessage
                const msgSub = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                    if (!isMonitorActive()) return;
                    if (data?.msg_type !== 'tick' || data?.tick?.symbol !== market.symbol) return;
                    if (subId && data?.subscription?.id !== subId) return;

                    const quote = data.tick?.quote;
                    if (quote === undefined) return;
                    const digit = getLastDigitForSymbol(quote, market.symbol);
                    if (digit === null) return;
                    localDigits.push(digit);
                    if (localDigits.length > 5000) localDigits.shift();

                    // Check condition using the REF-based snapshot (not a const!)
                    const windowSize = tickCount;
                    const prevSnapshot = autoScannerSnapshotsRef.current[market.symbol] ?? null;
                    const result = checkSecondLeastToLeastCondition(localDigits, windowSize, prevSnapshot);
                    autoScannerSnapshotsRef.current[market.symbol] = result.newSnapshot;

                    if (result.triggered && !autoConditionResultRef.current) {
                        autoConditionResultRef.current = { symbol: market.symbol, barrier: result.barrier };
                    }
                });

                marketState.push({
                    symbol: market.symbol,
                    digits: localDigits,
                    subId,
                    unsub: () => {
                        msgSub?.unsubscribe?.();
                        // Also tell the server to forget this subscription
                        if (subId && api_base?.api) {
                            try { api_base.api.send({ forget: subId }); } catch { /* best-effort */ }
                        }
                    },
                });
            } catch {
                // Failed to subscribe to this market — skip it silently
            }
        };

        // Subscribe to ALL markets in parallel (no stagger — same WebSocket, no rate issue)
        Promise.all(markets.map(m => subscribeMarket(m)));

        autoScannerCleanupRef.current = () => {
            active = false;
            marketState.forEach(s => {
                try { s.unsub(); } catch { /* ignore */ }
            });
            marketState.length = 0;
            autoScannerSnapshotsRef.current = {};
        };

        return () => { autoScannerCleanupRef.current(); };
    }, [contractType, sessions.matches_differs.isRunning, configs.matches_differs.entryCondition, configs.matches_differs.entryConditionMarket, digitMarkets, isRunActive, tickCount]);

    // Every auto-monitored market owns its history, candle cache, runtime state,
    // and subscription. Unsupported market/action pairs never reach execution.
    useEffect(() => {
        strategyAutoScannerCleanupRef.current();
        strategyAutoScannerCleanupRef.current = () => {};
        autoStrategyResultsRef.current.forEach(result => activeStrategyIdsRef.current.delete(result.strategy.id));
        autoStrategyResultsRef.current = [];
        setStrategyScannerMarketCount(0);
        setStrategyScannerReady(false);

        const executionSettings = strategyExecutionSettingsRef.current;
        const selectedStrategies = getSelectedExecutionStrategies(strategies, executionSettings);
        const enabledStrategies = executionSettings.mode === 'multiple'
            ? selectedStrategies
            : selectedStrategies.slice(0, 1);
        // Lifecycle hardening: only run the Strategy Builder auto-scanner when
        // the user is on the Strategy Builder tool.
        if (contractType !== 'strategy_builder') {
            return;
        }

        const strategyConfig = configsRef.current.strategy_builder;
        if (
            !strategyConfig.strategyAutoMarkets ||
            !sessions.strategy_builder.isRunning ||
            !runningLoopRef.current.strategy_builder ||
            !enabledStrategies.length ||
            !api_base?.api
        ) return;
        const runContext = runContextRef.current.strategy_builder;
        if (!runContext || !isRunActive('strategy_builder', runContext.generation, runContext.id)) return;
        const { generation, id: runId } = runContext;

        let active = true;
        const isMonitorActive = () => active && isRunActive('strategy_builder', generation, runId);
        const marketStates: StrategyAutoMarketState[] = [];
        const requiredTickHistory = getStrategyRequiredTickHistory(enabledStrategies);

        const refreshCandles = async (
            state: StrategyAutoMarketState,
            granularity: number,
            requestedCount: number,
            nowEpoch: number,
        ) => {
            const cacheKey = String(granularity);
            const cached = state.candles[cacheKey];
            if (cached && cached.requestedCount >= requestedCount && nowEpoch < cached.nextRefreshEpoch) return;

            try {
                const response: any = await api_base.api?.send({
                    ticks_history: state.symbol,
                    end: 'latest',
                    style: 'candles',
                    count: requestedCount,
                    granularity,
                    adjust_start_time: 1,
                });
                if (!isMonitorActive() || response?.error || !Array.isArray(response?.candles)) return;
                state.candles[cacheKey] = {
                    requestedCount,
                    nextRefreshEpoch: Math.floor(nowEpoch / granularity) * granularity + granularity,
                    candles: response.candles.map((candle: any) => ({
                        epoch: Number(candle.epoch),
                        open: Number(candle.open),
                        close: Number(candle.close),
                        high: Number(candle.high),
                        low: Number(candle.low),
                    })),
                };
            } catch {
                if (cached) cached.nextRefreshEpoch = nowEpoch + Math.min(granularity, 5);
            }
        };

        const queueMarketEvaluation = (state: StrategyAutoMarketState) => {
            if (!isMonitorActive()) return;
            if (state.evaluating) {
                state.pendingEvaluation = true;
                return;
            }

            state.evaluating = true;
            void (async () => {
                try {
                    do {
                        state.pendingEvaluation = false;
                        const nowEpoch = common?.server_time?.unix() ?? Math.floor(Date.now() / 1000);
                        const candleRequirements = new Map<number, number>();
                        state.strategies.forEach(strategy => strategy.conditionGroups.flatMap(group => group.conditions).forEach(condition => {
                            if (!CANDLE_ANALYSIS_SOURCES.has(condition.source)) return;
                            const granularity = getConditionGranularity(condition);
                            candleRequirements.set(
                                granularity,
                                Math.max(candleRequirements.get(granularity) || 0, getConditionCandleCount(condition)),
                            );
                        }));
                        state.strategies.forEach(strategy => {
                            const stagedConditions = strategy.conditionGroups.flatMap(group => group.conditions);
                            strategy.conditionGroups.forEach((group, groupIndex) => {
                                const entryPoint = group.entryPoint || (groupIndex === 0 ? strategy.entryPoint : undefined);
                                if (entryPoint?.enabled && entryPoint.source !== 'strike') stagedConditions.push(entryPoint.condition);
                            });
                            stagedConditions.forEach(condition => {
                                if (CANDLE_ANALYSIS_SOURCES.has(condition.source)) {
                                    const granularity = getConditionGranularity(condition);
                                    candleRequirements.set(granularity, Math.max(
                                        candleRequirements.get(granularity) || 0,
                                        getConditionCandleCount(condition),
                                    ));
                                }
                                const requirement = getConfirmationRequirement(condition.confirmation!);
                                if (requirement) candleRequirements.set(
                                    requirement.granularity,
                                    Math.max(candleRequirements.get(requirement.granularity) || 0, requirement.count),
                                );
                            });
                            strategy.conditionGroups.forEach((group, groupIndex) => {
                                const entryPoint = group.entryPoint || (groupIndex === 0 ? strategy.entryPoint : undefined);
                                if (!entryPoint?.enabled) return;
                                const entryRequirement = getConfirmationRequirement(entryPoint.confirmation);
                                if (entryRequirement) candleRequirements.set(
                                    entryRequirement.granularity,
                                    Math.max(candleRequirements.get(entryRequirement.granularity) || 0, entryRequirement.count),
                                );
                            });
                        });

                        for (const [granularity, requestedCount] of candleRequirements) {
                            await refreshCandles(state, granularity, requestedCount, nowEpoch);
                            if (!active) return;
                        }

                        const quoteSnapshot = [...state.quotes];
                        const revision = state.revision;
                        for (const strategy of state.strategies) {
                            if (
                                continuousRecoveryAnalysisPendingRef.current.strategy_builder &&
                                !state.hasFreshRecoveryTick
                            )
                                continue;
                            if (activeStrategyIdsRef.current.has(strategy.id)) continue;
                            const conditionSignals: StrategySignal[] = strategy.conditionGroups.flatMap(group =>
                                group.conditions.map(condition => {
                                    if (condition.source === 'streak') {
                                        const legSession = strategyLegSessionsRef.current[strategy.id];
                                        const currentStreak = condition.streakType === 'win'
                                            ? (legSession?.currentWinStreak ?? 0)
                                            : condition.streakType === 'loss'
                                                ? (legSession?.currentLossStreak ?? 0)
                                                : (legSession?.totalTrades ?? 0);
                                        return evaluateStreakCondition(condition, currentStreak);
                                    }
                                    if (!CANDLE_ANALYSIS_SOURCES.has(condition.source)) {
                                        return evaluateStrategyCondition(condition, quoteSnapshot, state.decimalPlaces);
                                    }
                                    const granularity = getConditionGranularity(condition);
                                    const candles = state.candles[String(granularity)]?.candles || [];
                                    return evaluateCandleBackedCondition(condition, candles, quoteSnapshot, nowEpoch);
                                }),
                            );
                            const externalConfirmations: Record<string, StrategySignal | undefined> = {};
                            strategy.conditionGroups.flatMap(group => group.conditions).forEach(condition => {
                                const requirement = getConfirmationRequirement(condition.confirmation!);
                                if (!requirement) return;
                                externalConfirmations[condition.id] = evaluateExternalConfirmation(
                                    condition.confirmation!,
                                    state.candles[String(requirement.granularity)]?.candles || [],
                                    quoteSnapshot,
                                    nowEpoch,
                                );
                            });
                            const groupEntrySignals: Record<string, StrategySignal | undefined> = {};
                            for (let groupIndex = 0; groupIndex < strategy.conditionGroups.length; groupIndex++) {
                                const group = strategy.conditionGroups[groupIndex];
                                const entryPoint = group.entryPoint || (groupIndex === 0 ? strategy.entryPoint : undefined);
                                if (!entryPoint?.enabled) continue;
                                const entryCondition = entryPoint.condition;
                                const entryRequirement = getConfirmationRequirement(entryPoint.confirmation);
                                if (entryRequirement) {
                                    externalConfirmations[entryCondition.id] = evaluateExternalConfirmation(
                                        entryPoint.confirmation,
                                        state.candles[String(entryRequirement.granularity)]?.candles || [],
                                        quoteSnapshot,
                                        nowEpoch,
                                    );
                                }
                                let entrySignal: StrategySignal = { matched: false, signalKey: '' };
                                if (entryPoint.source === 'strike') {
                                    const latestQuote = Number(quoteSnapshot[quoteSnapshot.length - 1]);
                                    const target = entryPoint.strikeValue;
                                    const matched = entryPoint.strikeOperator === 'equal'
                                        ? latestQuote === target
                                        : entryPoint.strikeOperator === 'below' ? latestQuote < target : latestQuote > target;
                                    entrySignal = { matched, signalKey: matched ? `strike:${strategy.id}:${group.id}:${latestQuote}` : '' };
                                } else if (CANDLE_ANALYSIS_SOURCES.has(entryCondition.source)) {
                                    const granularity = getConditionGranularity(entryCondition);
                                    entrySignal = evaluateCandleBackedCondition(
                                        entryCondition,
                                        state.candles[String(granularity)]?.candles || [],
                                        quoteSnapshot,
                                        nowEpoch,
                                    );
                                } else if (entryCondition.source === 'streak') {
                                    const legSession = strategyLegSessionsRef.current[strategy.id];
                                    const currentStreak = entryCondition.streakType === 'win'
                                        ? (legSession?.currentWinStreak ?? 0)
                                        : entryCondition.streakType === 'loss'
                                            ? (legSession?.currentLossStreak ?? 0)
                                            : (legSession?.totalTrades ?? 0);
                                    entrySignal = evaluateStreakCondition(entryCondition, currentStreak);
                                } else {
                                    entrySignal = evaluateStrategyCondition(entryCondition, quoteSnapshot, state.decimalPlaces);
                                }
                                groupEntrySignals[group.id] = entrySignal;
                            }
                            const entrySignal = groupEntrySignals[strategy.conditionGroups[0]?.id]
                                || { matched: false, signalKey: '' };
                            const strategyWithoutEntryPoint: StrategyRule = {
                                ...strategy,
                                entryPoint: { ...strategy.entryPoint, enabled: false },
                                conditionGroups: strategy.conditionGroups.map(group => ({
                                    ...group,
                                    entryPoint: group.entryPoint ? { ...group.entryPoint, enabled: false } : undefined,
                                })),
                            };
                            const runtimeResult = advanceStrategyChainRuntime(
                                strategyWithoutEntryPoint,
                                conditionSignals,
                                quoteSnapshot,
                                state.decimalPlaces,
                                revision,
                                nowEpoch,
                                state.runtime[strategy.id],
                                externalConfirmations,
                                entrySignal,
                                groupEntrySignals,
                            );
                            state.runtime[strategy.id] = runtimeResult.state;
                            let acceptedSignal = runtimeResult.signal;
                            let signalOffset = 0;
                            strategy.conditionGroups.forEach((group, groupIndex) => {
                                const setupIsActive = conditionSignals[signalOffset]?.matched === true
                                    || (runtimeResult.signal.matched && runtimeResult.triggeredGroupIndex === groupIndex);
                                signalOffset += group.conditions.length;
                                const latchKey = `${strategy.id}:${group.id}:${state.symbol}`;
                                const latchResult = resolveStrategySignalLatch(
                                    strategySignalLatchesRef.current[latchKey] === true,
                                    setupIsActive,
                                    runtimeResult.signal.matched && runtimeResult.triggeredGroupIndex === groupIndex,
                                );
                                if (latchResult.latched) strategySignalLatchesRef.current[latchKey] = true;
                                else delete strategySignalLatchesRef.current[latchKey];
                                if (
                                    runtimeResult.signal.matched &&
                                    runtimeResult.triggeredGroupIndex === groupIndex &&
                                    !latchResult.accepted
                                ) {
                                    acceptedSignal = { matched: false, signalKey: '' };
                                }
                            });
                            if (acceptedSignal.matched) state.triggeredGroups[strategy.id] = runtimeResult.triggeredGroupIndex;
                            const signalResolution = resolveFreshStrategySignals(
                                [{ strategy, signal: acceptedSignal }],
                                lastStrategySignalRef.current,
                            );
                            lastStrategySignalRef.current = signalResolution.consumedSignals;
                            if (signalResolution.triggered && !activeStrategyIdsRef.current.has(strategy.id)) {
                                // Pre-compute ranked barrier at signal time from the market's live digit buffer.
                                let rankedBarrierDigit: number | null = null;
                                const triggeredGroupIndex = state.triggeredGroups[strategy.id] ?? 0;
                                const triggeredGroup = strategy.conditionGroups[triggeredGroupIndex];
                                const actionOverride = triggeredGroup?.tradeActions?.[0] || triggeredGroup?.actionOverride;
                                const effectiveBarrierMode = actionOverride?.actionBarrierMode || strategy.actionBarrierMode;
                                const effectiveBarrierLookback = actionOverride?.actionBarrierLookback || strategy.actionBarrierLookback;
                                const effectiveBarrierRank = actionOverride?.actionBarrierRank || strategy.actionBarrierRank;
                                if (effectiveBarrierMode === 'ranked') {
                                    try {
                                        const ranked = getRankedDigitsFromDigits(
                                            state.digits,
                                            effectiveBarrierLookback || 1000,
                                            effectiveBarrierRank || 'most_1',
                                        );
                                        if (ranked?.length && typeof ranked[0] === 'number') {
                                            rankedBarrierDigit = ranked[0];
                                        }
                                    } catch { /* computation failed — rankedBarrierDigit stays null */ }
                                    // If ranked barrier is required but could not be computed, skip this signal entirely.
                                    if (rankedBarrierDigit === null) {
                                        activeStrategyIdsRef.current.delete(strategy.id);
                                        continue;
                                    }
                                }
                                activeStrategyIdsRef.current.add(strategy.id);
                                autoStrategyResultsRef.current.push({
                                    symbol: state.symbol,
                                    strategy,
                                    signalKey: signalResolution.triggered.signal.signalKey,
                                    digits: [...state.digits],
                                    rankedBarrierDigit,
                                    triggeredGroupIndex,
                                });
                                if (configsRef.current.strategy_builder.tickSpeed === 'fast') {
                                    scheduleFastTrade('strategy_builder', generation);
                                }
                            }
                        }
                    } while (isMonitorActive() && state.pendingEvaluation);
                } finally {
                    state.evaluating = false;
                }
            })();
        };

        const subscribeMarket = async (market: Awaited<ReturnType<typeof discoverStrategyMarkets>>[number]) => {
            if (!isMonitorActive() || !api_base?.api) return;
            if (
                executionSettings.mode === 'hedging' &&
                !selectedStrategies.every(strategy => [
                    strategy.action,
                    ...strategy.conditionGroups.flatMap(group => group.tradeActions?.map(action => action.action)
                        || (group.actionOverride ? [group.actionOverride.action] : [])),
                ].every(action => market.contractTypes.includes(getDerivContractType(action))))
            ) return;
            const marketStrategies = enabledStrategies.filter(strategy => [
                strategy.action,
                ...strategy.conditionGroups.flatMap(group => group.tradeActions?.map(action => action.action)
                    || (group.actionOverride ? [group.actionOverride.action] : [])),
                ...(strategy.chainedActions || []).map(action => action.action),
            ].every(action => market.contractTypes.includes(getDerivContractType(action))));
            if (!marketStrategies.length) return;

            try {
                const historyResponse: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredTickHistory,
                    adjust_start_time: 1,
                });
                if (!isMonitorActive() || historyResponse?.error) return;

                const rawPrecision = historyResponse?.pip_size
                    ?? historyResponse?.history?.pip_size
                    ?? (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                const dp = Number.isInteger(parsedPrecision) && parsedPrecision >= 0 ? parsedPrecision : 2;
                const quotes: Array<number | string> = (historyResponse?.history?.prices ?? [])
                    .slice(-requiredTickHistory);
                const digits = quotes.map(q => extractRawDigit(q, dp)).filter((d): d is number => d !== null);
                const historyTimes: number[] = (historyResponse?.history?.times ?? [])
                    .slice(-requiredTickHistory)
                    .map((epoch: unknown) => Number(epoch));
                const latestHistoryEpoch = historyTimes[historyTimes.length - 1];
                const state: StrategyAutoMarketState = {
                    symbol: market.symbol,
                    quotes,
                    digits,
                    decimalPlaces: dp,
                    revision: 1,
                    lastTickEpoch: Number.isFinite(latestHistoryEpoch) ? latestHistoryEpoch : null,
                    strategies: marketStrategies,
                    runtime: {},
                    triggeredGroups: {},
                    candles: {},
                    evaluating: false,
                    pendingEvaluation: false,
                    hasFreshRecoveryTick: !continuousRecoveryAnalysisPendingRef.current.strategy_builder,
                    subscriptionId: null,
                    messageSubscription: null,
                };
                marketStates.push(state);

                const subscriptionResponse: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscriptionResponse?.subscription?.id ?? null;
                if (!isMonitorActive() || subscriptionResponse?.error) {
                    if (subscriptionId) {
                        try { api_base.api.send({ forget: subscriptionId }); } catch { /* best-effort */ }
                    }
                    return;
                }
                state.subscriptionId = subscriptionId;

                if (subscriptionResponse?.tick?.quote !== undefined) {
                    const tickEpoch = Number(subscriptionResponse.tick.epoch);
                    if (!Number.isFinite(tickEpoch) || tickEpoch !== state.lastTickEpoch) {
                        state.quotes.push(subscriptionResponse.tick.quote);
                        const d = extractRawDigit(subscriptionResponse.tick.quote, state.decimalPlaces);
                        if (d !== null) state.digits.push(d);
                        if (state.quotes.length > requiredTickHistory) {
                            state.quotes.splice(0, state.quotes.length - requiredTickHistory);
                            state.digits.splice(0, state.digits.length - requiredTickHistory);
                        }
                        if (Number.isFinite(tickEpoch)) state.lastTickEpoch = tickEpoch;
                        state.revision += 1;
                        state.hasFreshRecoveryTick = true;
                    }
                }

                state.messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                    if (!isMonitorActive()) return;
                    if (data?.msg_type !== 'tick' || data?.tick?.symbol !== state.symbol) return;
                    if (state.subscriptionId && data?.subscription?.id !== state.subscriptionId) return;
                    if (data?.tick?.quote === undefined) return;
                    const tickEpoch = Number(data.tick.epoch);
                    if (Number.isFinite(tickEpoch) && tickEpoch === state.lastTickEpoch) return;
                    state.quotes.push(data.tick.quote);
                    const d = extractRawDigit(data.tick.quote, state.decimalPlaces);
                    if (d !== null) state.digits.push(d);
                    if (state.quotes.length > requiredTickHistory) {
                        state.quotes.splice(0, state.quotes.length - requiredTickHistory);
                        state.digits.splice(0, state.digits.length - requiredTickHistory);
                    }
                    if (Number.isFinite(tickEpoch)) state.lastTickEpoch = tickEpoch;
                    state.revision += 1;
                        state.hasFreshRecoveryTick = true;
                    queueMarketEvaluation(state);
                }) ?? null;

                queueMarketEvaluation(state);
            } catch {
                // One unavailable market must not stop the other independent scanners.
            }
        };

        const startScanner = async () => {
            const requestedActions = Array.from(new Set(selectedStrategies.flatMap(strategy => [
                strategy.action,
                ...strategy.conditionGroups.flatMap(group => group.tradeActions?.map(action => action.action)
                    || (group.actionOverride ? [group.actionOverride.action] : [])),
                ...(strategy.chainedActions || []).map(action => action.action),
            ])));
            const discoveredMarkets = await discoverStrategyMarkets(requestedActions);
            if (!isMonitorActive()) return;
            const markets = rotateAutoMarketsAfterSymbol(
                discoveredMarkets,
                lastAutoStrategyMarketRef.current,
            );
            const concurrency = 4;
            for (let index = 0; index < markets.length && isMonitorActive(); index += concurrency) {
                await Promise.all(markets.slice(index, index + concurrency).map(subscribeMarket));
                if (isMonitorActive()) setStrategyScannerMarketCount(marketStates.filter(state => state.subscriptionId).length);
            }
            if (isMonitorActive()) setStrategyScannerReady(true);
        };

        const cleanup = () => {
            if (!active) return;
            active = false;
            autoStrategyResultsRef.current.forEach(result => activeStrategyIdsRef.current.delete(result.strategy.id));
            autoStrategyResultsRef.current = [];
            marketStates.forEach(state => {
                state.messageSubscription?.unsubscribe?.();
                state.messageSubscription = null;
                if (state.subscriptionId && api_base?.api) {
                    try { api_base.api.send({ forget: state.subscriptionId }); } catch { /* best-effort */ }
                }
                state.subscriptionId = null;
                state.quotes.length = 0;
                state.runtime = {};
                state.candles = {};
            });
            marketStates.length = 0;
        };

        strategyAutoScannerCleanupRef.current = cleanup;
        void startScanner();
        return cleanup;
    }, [
        contractType,
        configs.strategy_builder.strategyAutoMarkets,
        sessions.strategy_builder.isRunning,
        strategies,
        strategyExecutionSettings,
        isRunActive,
        scheduleFastTrade,
        strategyScannerGeneration,
    ]);

    // ── Non-fast mode: poll for condition trigger in matches/differs ──
    // In normal/medium mode, fireTrade only runs once per settlement cycle.
    // We need a periodic check that re-triggers fireTrade when the condition becomes true.
    useEffect(() => {
        const mdConfig = configsRef.current.matches_differs;
        if (mdConfig.entryCondition === 'none') return;
        if (mdConfig.tickSpeed === 'fast') return; // fast mode handles its own rescheduling
        if (!runningLoopRef.current.matches_differs) return;
        const runContext = runContextRef.current.matches_differs;
        if (!runContext || !isRunActive('matches_differs', runContext.generation, runContext.id)) return;
        const { generation, id: runId } = runContext;

        const interval = setInterval(() => {
            if (!isRunActive('matches_differs', generation, runId)) return;
            const session = sessionsRef.current.matches_differs;
            if (session.isWaitingForSettlement || session.isRunning === false) return;
            // Try to fire — the condition gate inside fireTrade will check and reschedule if not met
            fireTrade('matches_differs', generation);
        }, 1000);
        runIntervalsRef.current.matches_differs.add(interval);

        return () => {
            clearInterval(interval);
            runIntervalsRef.current.matches_differs.delete(interval);
        };
    }, [fireTrade, isRunActive, sessions.matches_differs.isRunning, configs.matches_differs.entryCondition, configs.matches_differs.entryConditionMarket, configs.matches_differs.tickSpeed]);

    // Reset session
    const resetSession = useCallback((ct: DigitContractType) => {
        stopTrading(ct);
        updateSession(ct, { ...DEFAULT_SESSION });
        if (ct === 'strategy_builder') setStrategyJournal([]);
    }, [stopTrading, updateSession]);

    // When isLoading (e.g., during a market auto-switch), we NO LONGER
    // return early with a loading screen. Returning early unmounts all
    // tool workspaces and their child components (MatchesToolFold,
    // CollapsibleCard), which resets the user's fold/unfold state to
    // defaults. Instead, the loading indicator is shown as an inline
    // banner at the top of the normal render flow, keeping all
    // workspaces mounted so their state persists.
    // (The isLoading variable is still used below in the render.)

    // Server time epoch for countdown (updates every second via MobX reaction)
    const serverTimeEpoch = common?.server_time?.unix() ?? null;
    const selectedExecutionStrategies = getSelectedExecutionStrategies(strategies, strategyExecutionSettings);
    const strategyStartError = strategyExecutionSettings.mode === 'hedging'
        ? getHedgeCompatibilityError(selectedExecutionStrategies)
        : strategyExecutionSettings.mode === 'multiple' && selectedExecutionStrategies.length === 0
            ? 'Select at least one enabled saved strategy for Multiple Strategies.'
            : selectedExecutionStrategies.length === 0
                ? 'Add and enable at least one strategy.'
                : null;

    return (
        <div className='dtl__scroll-wrap'>
            <div className='dtl'>
                {isLoading && (
                    <div className='dtl__loading' style={{ padding: '8px 12px', marginBottom: '4px' }}>
                        <Text size='xs' color='less-prominent'>Loading market data...</Text>
                    </div>
                )}
                <ConfigSection
                    contractType={contractType}
                    setContractType={setContractType}
                    tickCount={tickCount}
                    setTickCount={setTickCount}
                    barrier={barrier}
                    setBarrier={setBarrier}
                    barrierMode={barrierMode}
                    setBarrierMode={setBarrierMode}
                    barrierRank={barrierRank}
                    setBarrierRank={setBarrierRank}
                    settlementSoundsEnabled={settlementSoundsEnabled}
                    setSettlementSoundsEnabled={setSettlementSoundsEnabled}
                    mdEntryCondition={configs.matches_differs.entryCondition}
                />

                {contractType === 'over_under' && (
                    <>
                        <OverUnderPanel quotes={quotes} decimalPlaces={streamDecimalPlaces} tickCount={tickCount} barrier={barrier} />
                        <CollapsibleCard title='Live Digit Distribution' bodyClassName='dtl__collapsible-card-body--digit-cycle'>
                            <Last10Digits tickCount={tickCount} />
                        </CollapsibleCard>
                        <OverUnderHistogramCard
                            tickCount={tickCount}
                            barrier={barrier}
                            barrierMode={barrierMode}
                            barrierRank={barrierRank}
                            prediction={
                                configs.over_under.prediction === 'under'
                                    ? 'under'
                                    : configs.over_under.prediction === 'over'
                                        ? 'over'
                                        : null
                            }
                            persistenceKey='digit_trading_lab_histogram_open.over_under'
                        />
                        <TradingPanel
                            contractType='over_under'
                            config={configs.over_under}
                            session={sessions.over_under}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'over' as PredictionSide, label: 'Over' },
                                { value: 'under' as PredictionSide, label: 'Under' },
                            ]}
                            panelLabel='Over/Under'
                            panelColor='#818cf8'
                            contractInfo={activeContractRef.current.over_under}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'over_under_tool' && (
                    <>
                        <OverUnderToolWorkspace
                            config={configs.over_under_tool}
                            tickCount={tickCount}
                            digits={streamDigits}
                            streamLatestDigit={streamLatestDigit}
                            streamSymbol={streamSymbol}
                            markets={digitMarkets}
                            marketMetadataRevision={overUnderConnectionRevision}
                            scannerResults={overUnderScannerResults}
                            scannerStatus={overUnderScannerStatus}
                            selectedScannerSnapshot={overUnderScannerSelection}
                            lockedResult={overUnderLockedResult}
                            overrideKey={overUnderOverrideKey}
                            automationPhase={overUnderAutomationPhase}
                            isRunning={sessions.over_under_tool.isRunning}
                            startStopControls={
                                <OverUnderToolStartStopControls
                                    config={configs.over_under_tool}
                                    session={sessions.over_under_tool}
                                    startTrading={() => startTrading('over_under_tool')}
                                    stopTrading={() => stopTrading('over_under_tool')}
                                    resetSession={() => resetSession('over_under_tool')}
                                    contractInfo={activeContractRef.current.over_under_tool}
                                    serverTimeEpoch={serverTimeEpoch}
                                />
                            }
                            onConfigChange={patch => {
                                if (
                                    patch.overUnderAutoPurchase === false &&
                                    sessionsRef.current.over_under_tool.isRunning
                                ) {
                                    stopTrading('over_under_tool');
                                }
                                updateConfig('over_under_tool', patch);
                            }}
                            onSelectScannerResult={selectOverUnderScannerResult}
                        />
                        <OverUnderToolTradingControls
                            config={configs.over_under_tool}
                            session={sessions.over_under_tool}
                            updateConfig={patch => updateConfig('over_under_tool', patch)}
                        />
                    </>
                )}
                {contractType === 'even_odd_tool' && (
                    <>
                        <EvenOddToolWorkspace
                            config={configs.even_odd_tool}
                            tickCount={tickCount}
                            digits={streamDigits}
                            streamLatestDigit={streamLatestDigit}
                            streamSymbol={streamSymbol}
                            markets={digitMarkets}
                            marketMetadataRevision={evenOddConnectionRevision}
                            scannerResults={evenOddScannerResults}
                            scannerStatus={evenOddScannerStatus}
                            selectedScannerSnapshot={evenOddScannerSelection}
                            lockedResult={evenOddLockedResult}
                            overrideKey={evenOddOverrideKey}
                            automationPhase={evenOddAutomationPhase}
                            isRunning={sessions.even_odd_tool.isRunning}
                            startStopControls={
                                <EvenOddToolStartStopControls
                                    config={configs.even_odd_tool}
                                    session={sessions.even_odd_tool}
                                    startTrading={() => startTrading('even_odd_tool')}
                                    stopTrading={() => stopTrading('even_odd_tool')}
                                    resetSession={() => resetSession('even_odd_tool')}
                                    contractInfo={activeContractRef.current.even_odd_tool}
                                    serverTimeEpoch={serverTimeEpoch}
                                />
                            }
                            onConfigChange={patch => {
                                if (
                                    patch.evenOddAutoPurchase === false &&
                                    sessionsRef.current.even_odd_tool.isRunning
                                ) {
                                    stopTrading('even_odd_tool');
                                }
                                updateConfig('even_odd_tool', patch);
                            }}
                            onSelectScannerResult={selectEvenOddScannerResult}
                        />
                        <EvenOddToolTradingControls
                            config={configs.even_odd_tool}
                            session={sessions.even_odd_tool}
                            updateConfig={patch => updateConfig('even_odd_tool', patch)}
                        />
                    </>
                )}
                {contractType === 'gap_pattern_ranking' && (
                    <>
                        <GapPatternRankingPanel
                            config={configs.gap_pattern_ranking}
                            updateConfig={updateConfig}
                            tickCount={tickCount}
                            digitMarkets={digitMarkets}
                            marketGroups={configs.even_odd_tool.evenOddMarketGroups}
                            marketSelections={configs.even_odd_tool.evenOddMarkets}
                            selectedMarketSymbol={selectedMarketSymbol}
                            contractType={contractType}
                            onSelectMarket={(symbol) => {
                                manualSymbolRef.current = symbol;
                                selectedMarketSymbolRef.current = symbol;
                                setSelectedMarketSymbol(symbol);
                                chart_store?.onSymbolChange(symbol);
                            }}
                        />
                        <GapPatternTradingControls
                            config={configs.gap_pattern_ranking}
                            session={sessions.gap_pattern_ranking}
                            updateConfig={patch => updateConfig('gap_pattern_ranking', patch)}
                            startTrading={() => startTrading('gap_pattern_ranking')}
                            stopTrading={() => stopTrading('gap_pattern_ranking')}
                            resetSession={() => resetSession('gap_pattern_ranking')}
                            contractInfo={activeContractRef.current.gap_pattern_ranking}
                            serverTimeEpoch={serverTimeEpoch}
                            tickCount={tickCount}
                            digits={streamDigits}
                            streamLatestDigit={streamLatestDigit}
                            streamSymbol={selectedMarketSymbol}
                            markets={digitMarkets}
                        />
                    </>
                )}
                {contractType === 'even_odd' && (
                    <>
                        <EvenOddPanel quotes={quotes} decimalPlaces={streamDecimalPlaces} tickCount={tickCount} />
                        <CollapsibleCard title='Live Digit Distribution' bodyClassName='dtl__collapsible-card-body--digit-cycle'>
                            <Last10Digits tickCount={tickCount} />
                        </CollapsibleCard>
                        <EvenOddHistogramCard tickCount={tickCount} persistenceKey='digit_trading_lab_histogram_open.even_odd' />
                        <TradingPanel
                            contractType='even_odd'
                            config={configs.even_odd}
                            session={sessions.even_odd}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'even' as PredictionSide, label: 'Even' },
                                { value: 'odd' as PredictionSide, label: 'Odd' },
                            ]}
                            panelLabel='Even/Odd'
                            panelColor='#22c55e'
                            contractInfo={activeContractRef.current.even_odd}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'matches_differs' && (
                    <>
                        <MatchesDiffersPanel quotes={quotes} decimalPlaces={streamDecimalPlaces} tickCount={tickCount} barrier={barrier} />
                        <CollapsibleCard title='Live Digit Distribution' bodyClassName='dtl__collapsible-card-body--digit-cycle'>
                            <Last10Digits tickCount={tickCount} />
                        </CollapsibleCard>
                        <TradingPanel
                            contractType='matches_differs'
                            config={configs.matches_differs}
                            session={sessions.matches_differs}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'matches' as PredictionSide, label: 'Matches' },
                                { value: 'differs' as PredictionSide, label: 'Differs' },
                            ]}
                            panelLabel='Matches/Differs'
                            panelColor='#22c55e'
                            digitMarkets={digitMarkets}
                            contractInfo={activeContractRef.current.matches_differs}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'matches_tool' && (
                    <>
                        <MatchesToolWorkspace
                            quotes={quotes}
                            digits={streamDigits}
                            decimalPlaces={streamDecimalPlaces}
                            tickCount={tickCount}
                            config={configs.matches_tool}
                            scannerResults={matchesScannerResults}
                            scannerStatus={matchesScannerStatus}
                            markets={digitMarkets}
                            selectedMarketSymbol={selectedMarketSymbol}
                            selectedScannerSnapshot={matchesScannerSelection}
                            streamLatestDigit={streamLatestDigit}
                            streamSymbol={streamSymbol}
                            isRunning={sessions.matches_tool.isRunning}
                            onConfigChange={patch => updateConfig('matches_tool', patch)}
                            onSelectScannerMarket={selectMatchesScannerMarket}
                        />
                        <TradingPanel
                            contractType='matches_tool'
                            config={configs.matches_tool}
                            session={sessions.matches_tool}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[{ value: 'matches' as PredictionSide, label: 'Matches' }]}
                            panelLabel='Matches Tool'
                            panelColor='#22c55e'
                            contractInfo={activeContractRef.current.matches_tool}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'differs_tool' && (
                    <>
                        <DiffersToolWorkspace
                            quotes={quotes}
                            digits={streamDigits}
                            decimalPlaces={streamDecimalPlaces}
                            tickCount={tickCount}
                            config={configs.differs_tool}
                            session={sessions.differs_tool}
                            scannerResults={differsScannerResults}
                            scannerStatus={differsScannerStatus}
                            markets={digitMarkets}
                            selectedMarketSymbol={selectedMarketSymbol}
                            selectedScannerSnapshot={differsScannerSelection}
                            streamLatestDigit={streamLatestDigit}
                            streamSymbol={streamSymbol}
                            isRunning={sessions.differs_tool.isRunning}
                            onConfigChange={patch => updateConfig('differs_tool', patch)}
                            onSelectScannerMarket={selectDiffersScannerMarket}
                        />
                        <TradingPanel
                            contractType='differs_tool'
                            config={configs.differs_tool}
                            session={sessions.differs_tool}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[{ value: 'differs' as PredictionSide, label: 'Differs' }]}
                            panelLabel='Differs Tool'
                            panelColor='#f87171'
                            contractInfo={activeContractRef.current.differs_tool}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'advanced_over_under_pro' && (
                    <>
                        <OupToolWorkspace
                            quotes={quotes}
                            digits={streamDigits}
                            decimalPlaces={streamDecimalPlaces}
                            tickCount={tickCount}
                            config={configs.advanced_over_under_pro}
                            session={sessions.advanced_over_under_pro}
                            scannerResults={oupScannerResults}
                            scannerStatus={oupScannerStatus}
                            markets={digitMarkets}
                            selectedMarketSymbol={selectedMarketSymbol}
                            selectedScannerSnapshot={oupScannerSelection}
                            streamLatestDigit={streamLatestDigit}
                            streamSymbol={streamSymbol}
                            isRunning={sessions.advanced_over_under_pro.isRunning}
                            ignoredMarkets={oupIgnoredMarketsForBadge}
                            onConfigChange={patch => updateConfig('advanced_over_under_pro', patch)}
                            onSelectScannerMarket={selectOupScannerMarket}
                        />
                        <TradingPanel
                            contractType='advanced_over_under_pro'
                            config={configs.advanced_over_under_pro}
                            session={sessions.advanced_over_under_pro}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'over' as PredictionSide, label: 'Over' },
                                { value: 'under' as PredictionSide, label: 'Under' },
                            ]}
                            panelLabel='Advanced Over & Under Pro'
                            panelColor='#a855f7'
                            contractInfo={activeContractRef.current.advanced_over_under_pro}
                            serverTimeEpoch={serverTimeEpoch}
                            toolbarContent={configs.advanced_over_under_pro.oupScannerAutoExecute && configs.advanced_over_under_pro.oupDirection === 'both'
                                ? <div className='dtl__prediction-group'><span className='dtl__prediction-btn dtl__prediction-btn--auto'>Auto — qualified side</span></div>
                                : undefined}
                        />
                    </>
                )}
                {contractType === 'rise_fall' && (
                    <>
                        <RiseFallPanel quotes={quotes} tickCount={tickCount} />
                        <RiseFallHistogramCard
                            quotes={quotes}
                            tickCount={tickCount}
                            persistenceKey='digit_trading_lab_histogram_open.rise_fall'
                        />
                        <TradingPanel
                            contractType='rise_fall'
                            config={configs.rise_fall}
                            session={sessions.rise_fall}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'rise' as PredictionSide, label: 'Rise' },
                                { value: 'fall' as PredictionSide, label: 'Fall' },
                            ]}
                            panelLabel='Rise/Fall'
                            panelColor='#3b82f6'
                            contractInfo={activeContractRef.current.rise_fall}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'rise_fall_tool' && (
                    <>
                        <RiseFallPanel quotes={quotes} tickCount={tickCount} />
                        <RiseFallHistogramCard
                            quotes={quotes}
                            tickCount={tickCount}
                            persistenceKey='digit_trading_lab_histogram_open.rise_fall_tool'
                        />
                        <TradingPanel
                            contractType='rise_fall_tool'
                            config={configs.rise_fall_tool}
                            session={sessions.rise_fall_tool}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'rise' as PredictionSide, label: 'Rise' },
                                { value: 'fall' as PredictionSide, label: 'Fall' },
                            ]}
                            panelLabel='Rise and Fall Tool'
                            panelColor='#3b82f6'
                            contractInfo={activeContractRef.current.rise_fall_tool}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                        <CollapsibleCard title='Purchase Timing' defaultOpen>
                            <div className='dtl__config'>
                                <div className='dtl__config-field'>
                                    <DropdownField
                                        label='Timing'
                                        hint='When the next purchase may begin'
                                        value={configs.rise_fall_tool.purchaseTimingMode}
                                        options={[
                                            { value: 'beginning', label: 'Beginning' },
                                            { value: 'immediate', label: 'Immediate' },
                                            { value: 'ending', label: 'Ending' },
                                        ]}
                                        onChange={v => updateConfig('rise_fall_tool', {
                                            ...configs.rise_fall_tool,
                                            purchaseTimingMode: v as PurchaseTimingMode,
                                        })}
                                    />
                                </div>
                                {configs.rise_fall_tool.purchaseTimingMode !== 'immediate' && (
                                    <>
                                        <div className='dtl__config-field'>
                                            <NumberField
                                                label='Interval Value'
                                                hint='Synchronization interval'
                                                value={configs.rise_fall_tool.purchaseTimingValue}
                                                onChange={v => updateConfig('rise_fall_tool', {
                                                    ...configs.rise_fall_tool,
                                                    purchaseTimingValue: Math.max(1, Math.round(v)),
                                                })}
                                                min={1}
                                                step={1}
                                            />
                                        </div>
                                        <div className='dtl__config-field'>
                                            <DropdownField
                                                label='Interval Unit'
                                                hint='Time unit for the synchronization interval'
                                                value={configs.rise_fall_tool.purchaseTimingUnit}
                                                options={DURATION_UNIT_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                                                onChange={v => updateConfig('rise_fall_tool', {
                                                    ...configs.rise_fall_tool,
                                                    purchaseTimingUnit: v as PurchaseTimingUnit,
                                                })}
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        </CollapsibleCard>
                    </>
                )}
                {contractType === 'only_ups_downs' && (
                    <>
                        <OnlyUpsDownsPanel quotes={quotes} tickCount={tickCount} />
                        <TradingPanel
                            contractType='only_ups_downs'
                            config={configs.only_ups_downs}
                            session={sessions.only_ups_downs}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'only_ups' as PredictionSide, label: 'Only Ups' },
                                { value: 'only_downs' as PredictionSide, label: 'Only Downs' },
                            ]}
                            panelLabel='Only Ups/Downs'
                            panelColor='#f59e0b'
                            contractInfo={activeContractRef.current.only_ups_downs}
                            serverTimeEpoch={serverTimeEpoch}
                        />
                    </>
                )}
                {contractType === 'high_low_tick' && (
                    <>
                        <AutoMarketTrendScanner
                            config={configs.high_low_tick}
                            onConfigChange={patch => updateConfig('high_low_tick', patch)}
                            selectedMarketSymbol={selectedMarketSymbol}
                            onSelectMarket={selectHighLowTickMarket}
                            isRunning={sessions.high_low_tick.isRunning}
                            startTrading={startTrading}
                            isWaitingForSettlement={sessions.high_low_tick.isWaitingForSettlement}
                            scannerResultRef={trendScannerResultRef}
                        />
                        <HighLowTickMarketsPanel
                            config={configs.high_low_tick}
                            selectedMarketSymbol={selectedMarketSymbol}
                            isRunning={sessions.high_low_tick.isRunning}
                            currency={currentCurrency}
                            onSelectMarket={selectHighLowTickMarket}
                        />
                        <TradingPanel
                            contractType='high_low_tick'
                            config={configs.high_low_tick}
                            session={sessions.high_low_tick}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            predictionOptions={[
                                { value: 'tick_high' as PredictionSide, label: 'High' },
                                { value: 'tick_low' as PredictionSide, label: 'Low' },
                            ]}
                            panelLabel='High/Low Tick'
                            panelColor='#14b8a6'
                            contractInfo={activeContractRef.current.high_low_tick}
                            serverTimeEpoch={serverTimeEpoch}
                            canStart={(configs.high_low_tick.highLowTickHedging || Boolean(configs.high_low_tick.prediction))
                                && isHighLowTickSelectionValid(configs.high_low_tick.highLowTickSelectedTick, configs.high_low_tick.purchaseDuration)}
                            startHint={configs.high_low_tick.highLowTickHedging
                                ? 'Choose a valid selected tick — hedging takes both the High and Low sides'
                                : 'Choose High or Low and a valid selected tick'}
                        />
                    </>
                )}
                {contractType === 'strategy_builder' && (
                    <>
                        <StrategyBuilderEditor
                            strategies={strategies}
                            session={sessions.strategy_builder}
                            journal={strategyJournal}
                            executionSettings={strategyExecutionSettings}
                            onExecutionSettingsChange={updateStrategyExecutionSettings}
                            onAdd={draft => updateStrategies(current => [...current, createStrategyRule(draft)])}
                            onUpdate={(id, draft) => updateStrategies(current => current.map(strategy => strategy.id === id
                                ? normalizeStrategyRule({ ...draft, id, enabled: strategy.enabled })
                                : strategy))}
                            onToggle={id => updateStrategies(current => current.map(strategy => strategy.id === id
                                ? { ...strategy, enabled: !strategy.enabled }
                                : strategy))}
                            onDuplicate={id => updateStrategies(current => {
                                const source = current.find(strategy => strategy.id === id);
                                return source ? [...current, duplicateStrategyRule(source)] : current;
                            })}
                            onDelete={id => updateStrategies(current => current.filter(strategy => strategy.id !== id))}
                            onDeleteMany={ids => updateStrategies(current => {
                                const selectedIds = new Set(ids);
                                return current.filter(strategy => !selectedIds.has(strategy.id));
                            })}
                        />
                        <TradingPanel
                            contractType='strategy_builder'
                            config={configs.strategy_builder}
                            session={sessions.strategy_builder}
                            updateConfig={updateConfig}
                            startTrading={startTrading}
                            stopTrading={stopTrading}
                            resetSession={resetSession}
                            panelLabel='Strategy Builder'
                            panelColor='#14b8a6'
                            contractInfo={activeContractRef.current.strategy_builder}
                            serverTimeEpoch={serverTimeEpoch}
                            canStart={!strategyStartError}
                            startHint={strategyStartError || undefined}
                            lockExecutionMode={strategyExecutionSettings.mode !== 'disabled'}
                            hideDuration
                            toolbarContent={(
                                <div className='dtl__strategy-toolbar'>
                                    <div className='dtl__strategy-status'>
                                        <Text size='s' weight='bold' color='prominent'>Strategy Execution</Text>
                                        <Text size='xs' color='less-prominent'>
                                            {strategies.filter(strategy => strategy.enabled).length} enabled of {strategies.length}
                                        </Text>
                                    </div>
                                    <label className='dtl__strategy-auto-toggle' title='Scan each supported market independently using the enabled strategies'>
                                        <input
                                            type='checkbox'
                                            checked={configs.strategy_builder.strategyAutoMarkets}
                                            onChange={event => updateConfig('strategy_builder', { strategyAutoMarkets: event.target.checked })}
                                        />
                                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                                        <span className='dtl__strategy-auto-label'>Auto Markets Monitor</span>
                                        {sessions.strategy_builder.isRunning && configs.strategy_builder.strategyAutoMarkets && (
                                            <span className='dtl__strategy-market-count'>
                                                {strategyScannerReady ? `${strategyScannerMarketCount} markets` : 'Scanning'}
                                            </span>
                                        )}
                                    </label>
                                    {configs.strategy_builder.strategyAutoMarkets && (
                                        <label className='dtl__strategy-auto-toggle dtl__strategy-stay-winner' title='Lock to a winning market until it loses, then switch to the next winner'>
                                            <input
                                                type='checkbox'
                                                checked={configs.strategy_builder.stayOnWinningMarket}
                                                onChange={event => updateConfig('strategy_builder', { stayOnWinningMarket: event.target.checked })}
                                            />
                                            <span className='dtl__strategy-auto-track' aria-hidden='true' />
                                            <span className='dtl__strategy-auto-label'>Stay On Winning Market</span>
                                            {sessions.strategy_builder.isRunning && configs.strategy_builder.stayOnWinningMarket && stayOnWinnerMarketRef.current && (
                                                <span className='dtl__strategy-market-count dtl__strategy-winner-badge'>
                                                    {(api_base?.active_symbols as any[])?.find((m: any) => m.symbol === stayOnWinnerMarketRef.current)?.display_name || stayOnWinnerMarketRef.current}
                                                </span>
                                            )}
                                        </label>
                                    )}
                                </div>
                            )}
                        />
                    </>
                )}
            </div>
        </div>
    );
};

// --------------- Config Section (unchanged) ---------------
type ConfigProps = {
    contractType: DigitContractType;
    setContractType: (t: DigitContractType) => void;
    tickCount: number;
    setTickCount: (n: number) => void;
    barrier: number;
    setBarrier: (n: number) => void;
    barrierMode: BarrierMode;
    setBarrierMode: (m: BarrierMode) => void;
    barrierRank: PercentageRank;
    setBarrierRank: (r: PercentageRank) => void;
    settlementSoundsEnabled: boolean;
    setSettlementSoundsEnabled: (enabled: boolean) => void;
    mdEntryCondition?: string; // matches/differs entry condition — controls barrier visibility
};

const BARRIER_MODE_OPTIONS: { value: BarrierMode; label: string }[] = [
    { value: 'manual', label: 'Manual Digit' },
    { value: 'ranked', label: 'Ranked Digit' },
];

const ConfigSection = ({ contractType, setContractType, tickCount, setTickCount, barrier, setBarrier, barrierMode, setBarrierMode, barrierRank, setBarrierRank, settlementSoundsEnabled, setSettlementSoundsEnabled, mdEntryCondition }: ConfigProps) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const [localTick, setLocalTick] = useState(tickCount.toString());
    const [localBarrier, setLocalBarrier] = useState(barrier.toString());

    useEffect(() => { setLocalTick(tickCount.toString()); }, [tickCount]);
    useEffect(() => { setLocalBarrier(barrier.toString()); }, [barrier]);
    useOnClickOutside(ref, () => setOpen(false));

    const selected = CONTRACT_TYPES.find(t => t.value === contractType)?.label;
    const showBarrier = (contractType === 'over_under' || contractType === 'matches_differs') && !(contractType === 'matches_differs' && mdEntryCondition !== 'none');

    return (
        <CollapsibleCard title='Trading Lab'>
            <div className='dtl__config'>
                <div className='dtl__config-field'>
                    <Text size='xs' color='less-prominent'>Market</Text>
                    <MarketSelector />
                </div>
                <div className='dtl__config-field'>
                    <Text size='xs' color='less-prominent'>Contract Type</Text>
                    <div className='dtl__dropdown' ref={ref}>
                        <button className={classNames('dtl__dropdown-trigger', { 'dtl__dropdown-trigger--open': open })} onClick={() => setOpen(!open)}>
                            <Text size='s' color='prominent'>{selected}</Text>
                            <Icon icon='IcChevronDown' className={classNames('dtl__chevron', { 'dtl__chevron--open': open })} />
                        </button>
                        {open && (
                            <div className='dtl__dropdown-menu'>
                                {CONTRACT_TYPES.map(t => (
                                    <button key={t.value} className={classNames('dtl__dropdown-item', { 'dtl__dropdown-item--active': contractType === t.value })} onClick={() => { setContractType(t.value); setOpen(false); }}>
                                        <Text size='s' color='prominent'>{t.label}</Text>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
                {contractType !== 'strategy_builder' && (
                    <div className='dtl__config-field'>
                        <Text size='xs' color='less-prominent'>Ticks to Analyse (1 – 20,000)</Text>
                        <input
                            type='number'
                            className='dtl__input'
                            value={localTick}
                            min={1}
                            max={20000}
                            onChange={e => {
                                const v = e.target.value;
                                setLocalTick(v);
                                if (v !== '') { const n = parseInt(v); if (!isNaN(n)) setTickCount(Math.min(20000, Math.max(1, n))); }
                            }}
                            onBlur={() => setLocalTick(tickCount.toString())}
                        />
                    </div>
                )}
                {showBarrier && (
                    <div className='dtl__config-field'>
                        <Text size='xs' color='less-prominent'>Barrier Mode</Text>
                        <div className='dtl__barrier-mode-toggle'>
                                {BARRIER_MODE_OPTIONS.map(m => (
                                    <button
                                        key={m.value}
                                        className={classNames('dtl__barrier-mode-btn', { 'dtl__barrier-mode-btn--active': barrierMode === m.value })}
                                        onClick={() => setBarrierMode(m.value)}
                                    >
                                        <Text size='xs' color={barrierMode === m.value ? 'prominent' : 'general'}>{m.label}</Text>
                                    </button>
                                ))}
                            </div>
                    </div>
                )}
                {showBarrier && barrierMode === 'manual' && (
                    <div className='dtl__config-field'>
                        <Text size='xs' color='less-prominent'>Barrier Digit (0 – 9)</Text>
                        <input
                            type='number'
                            className='dtl__input'
                            value={localBarrier}
                            min={0}
                            max={9}
                            onChange={e => {
                                const v = e.target.value;
                                setLocalBarrier(v);
                                if (v !== '') { const n = parseInt(v); if (!isNaN(n)) setBarrier(Math.min(9, Math.max(0, n))); }
                            }}
                            onBlur={() => setLocalBarrier(barrier.toString())}
                        />
                    </div>
                )}
                {showBarrier && barrierMode === 'ranked' && (
                    <div className='dtl__config-field'>
                        <DropdownField
                            label='Ranked Barrier'
                            value={barrierRank}
                            options={PERCENTAGE_RANK_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                            onChange={v => setBarrierRank(v as PercentageRank)}
                        />
                    </div>
                )}
                <div className='dtl__config-field dtl__config-field--settlement-sounds'>
                    <div className='dtl__settlement-sound-copy'>
                        <Text size='xs' color='less-prominent'>Settlement Sounds</Text>
                        <Text size='xxs' color='less-prominent'>Play the existing win or loss sound after a trade settles.</Text>
                    </div>
                    <ToggleSwitch
                        id='dtl-settlement-sounds'
                        name='Settlement sounds'
                        is_enabled={settlementSoundsEnabled}
                        handleToggle={() => setSettlementSoundsEnabled(!settlementSoundsEnabled)}
                    />
                </div>
            </div>
        </CollapsibleCard>
    );
};

// --------------- Shared: Consecutive Badge (unchanged) ---------------
const ConsecutiveBadge = ({ count, type, typeLabel }: { count: number; type: string; typeLabel: string }) => (
    <div className={classNames('dtl__counter', `dtl__counter--${type}`)}>
        <Text size='xs' weight='bold' color='colored-background'>{count}x {typeLabel}</Text>
    </div>
);

// --------------- Shared: Live Strip (unchanged) ---------------
const LiveStrip = ({ items }: { items: { letter: string; type: string }[] }) => (
    <div className='dtl__live-strip'>
        {items.map((item, i) => (
            <span key={i} className={classNames('dtl__live-char', `dtl__live-char--${item.type}`)}>{item.letter}</span>
        ))}
    </div>
);

// --------------- Shared: Competition Bar (unchanged) ---------------
const CompetitionBar = ({ leftLabel, rightLabel, leftPct, rightPct, leftColor, rightColor }: {
    leftLabel: string; rightLabel: string; leftPct: number; rightPct: number; leftColor: string; rightColor: string;
}) => (
    <div className='dtl__bar-section'>
        <div className='dtl__bar-labels'>
            <span className='dtl__bar-label' style={{ color: leftColor }}>{leftLabel}</span>
            <span className='dtl__bar-label' style={{ color: rightColor }}>{rightLabel}</span>
        </div>
        <div className='dtl__bar-track'>
            <div className='dtl__bar-fill' style={{ width: `${leftPct}%`, background: `linear-gradient(90deg, ${leftColor}, ${leftColor}dd)` }} />
            <div className='dtl__bar-fill' style={{ width: `${rightPct}%`, background: `linear-gradient(90deg, ${rightColor}dd, ${rightColor})` }} />
        </div>
        <div className='dtl__bar-pcts'>
            <span className='dtl__bar-pct' style={{ color: leftColor }}>{leftPct.toFixed(1)}%</span>
            <span className='dtl__bar-pct' style={{ color: rightColor }}>{rightPct.toFixed(1)}%</span>
        </div>
    </div>
);

// --------------- Shared: Count Boxes (unchanged) ---------------
const CountBoxes = ({ leftLabel, rightLabel, leftCount, rightCount, leftColor, rightColor }: {
    leftLabel: string; rightLabel: string; leftCount: number; rightCount: number; leftColor: string; rightColor: string;
}) => (
    <div className='dtl__counts'>
        <div className='dtl__count-box' style={{ borderColor: `${leftColor}4d` }}>
            <span className='dtl__count-value'>{leftCount}</span>
            <span className='dtl__count-label'>{leftLabel}</span>
        </div>
        <div className='dtl__count-box' style={{ borderColor: `${rightColor}4d` }}>
            <span className='dtl__count-value'>{rightCount}</span>
            <span className='dtl__count-label'>{rightLabel}</span>
        </div>
    </div>
);

// --------------- Shared: Probability Comparison (unchanged) ---------------
const ProbComparison = ({ rows }: { rows: { label: string; theoretical: string; observed: string; observedColor: string }[] }) => (
    <div className='dtl__prob-section'>
        <div className='dtl__prob-header'>
            <span className='dtl__prob-title'>Trading Probability</span>
            <span className='dtl__prob-theory-label'>Theoretical</span>
            <span className='dtl__prob-observed-label'>Observed</span>
        </div>
        {rows.map((r, i) => (
            <div key={i} className='dtl__prob-row'>
                <span className='dtl__prob-label'>{r.label}</span>
                <span className='dtl__prob-theory'>{r.theoretical}</span>
                <span className='dtl__prob-observed' style={{ color: r.observedColor }}>{r.observed}</span>
            </div>
        ))}
    </div>
);

// --------------- Even/Odd Panel (unchanged) ---------------
const EVEN_DIGITS = [0, 2, 4, 6, 8];

const EvenOddPanel = ({ quotes, decimalPlaces, tickCount }: { quotes: number[]; decimalPlaces: number | null; tickCount: number }) => {
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'even' | 'odd' | null>(null);
    const lastProcessedRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'even' | 'odd' | null>(null);

    const data = useMemo(() => {
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        const digits = relevant.map(q => Number(q.toFixed(dp).slice(-1)));
        let evenCount = 0;
        const strip: { letter: string; type: string }[] = [];
        digits.forEach(d => {
            if (EVEN_DIGITS.includes(d)) { evenCount++; strip.push({ letter: 'E', type: 'even' }); }
            else { strip.push({ letter: 'O', type: 'odd' }); }
        });
        const oddCount = digits.length - evenCount;
        const total = digits.length || 1;
        return { evenCount, oddCount, evenPct: (evenCount / total) * 100, oddPct: (oddCount / total) * 100, last10: strip.slice(-10) };
    }, [quotes, decimalPlaces, tickCount]);

    useEffect(() => {
        if (!quotes.length || decimalPlaces === null) { currentTypeRef.current = null; lastProcessedRef.current = null; setConsecutiveCount(0); setCurrentType(null); return; }
        const lastQuote = quotes[quotes.length - 1];
        if (!lastQuote || lastProcessedRef.current === lastQuote) return;
        lastProcessedRef.current = lastQuote;
        const lastDigit = Number(lastQuote.toFixed(decimalPlaces ?? 2).slice(-1));
        const newType = EVEN_DIGITS.includes(lastDigit) ? 'even' : 'odd';
        if (newType === currentTypeRef.current) { setConsecutiveCount(prev => prev + 1); }
        else { currentTypeRef.current = newType; setCurrentType(newType); setConsecutiveCount(1); }
    }, [quotes, decimalPlaces]);

    if (!data) return <CollapsibleCard title='Even/Odd Analysis'><div className='dtl__empty'><Text size='xs' color='less-prominent'>Waiting for data...</Text></div></CollapsibleCard>;
    const showCounter = consecutiveCount > 0 && currentType !== null;
    return (
        <CollapsibleCard
            title='Even/Odd Analysis'
            headerActions={showCounter ? <ConsecutiveBadge count={consecutiveCount} type={currentType!} typeLabel={currentType === 'even' ? 'Even' : 'Odd'} /> : undefined}
        >
            <LiveStrip items={data.last10} />
            <CompetitionBar leftLabel='Even' rightLabel='Odd' leftPct={data.evenPct} rightPct={data.oddPct} leftColor='#22c55e' rightColor='#f87171' />
            <CountBoxes leftLabel='Even' rightLabel='Odd' leftCount={data.evenCount} rightCount={data.oddCount} leftColor='#22c55e' rightColor='#f87171' />
            <ProbComparison rows={[
                { label: 'Even', theoretical: '50.0%', observed: `${data.evenPct.toFixed(1)}%`, observedColor: data.evenPct >= 50 ? '#22c55e' : '#f87171' },
                { label: 'Odd', theoretical: '50.0%', observed: `${data.oddPct.toFixed(1)}%`, observedColor: data.oddPct >= 50 ? '#22c55e' : '#f87171' },
            ]} />
        </CollapsibleCard>
    );
};

// --------------- Over/Under Panel (unchanged) ---------------
const OverUnderPanel = ({ quotes, decimalPlaces, tickCount, barrier }: { quotes: number[]; decimalPlaces: number | null; tickCount: number; barrier: number }) => {
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'over' | 'under' | null>(null);
    const lastProcessedRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'over' | 'under' | null>(null);

    const data = useMemo(() => {
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        const digits = relevant.map(q => Number(q.toFixed(dp).slice(-1)));
        let overCount = 0;
        const strip: { letter: string; type: string }[] = [];
        digits.forEach(d => {
            if (d > barrier) { overCount++; strip.push({ letter: 'O', type: 'over' }); }
            else if (d < barrier) { strip.push({ letter: 'U', type: 'under' }); }
            else { strip.push({ letter: '=', type: 'neutral' }); }
        });
        const underCount = digits.length - overCount - digits.filter(d => d === barrier).length;
        const total = overCount + underCount || 1;
        const theoreticalOver = ((9 - barrier) / 10) * 100;
        const theoreticalUnder = (barrier / 10) * 100;
        return { overCount, underCount, overPct: (overCount / total) * 100, underPct: (underCount / total) * 100, last10: strip.slice(-10), theoreticalOver, theoreticalUnder };
    }, [quotes, decimalPlaces, tickCount, barrier]);

    useEffect(() => {
        if (!quotes.length || decimalPlaces === null) { currentTypeRef.current = null; lastProcessedRef.current = null; setConsecutiveCount(0); setCurrentType(null); return; }
        const lastQuote = quotes[quotes.length - 1];
        if (!lastQuote || lastProcessedRef.current === lastQuote) return;
        lastProcessedRef.current = lastQuote;
        const lastDigit = Number(lastQuote.toFixed(decimalPlaces ?? 2).slice(-1));
        let newType: 'over' | 'under' | null = null;
        if (lastDigit > barrier) newType = 'over';
        else if (lastDigit < barrier) newType = 'under';
        if (newType && newType === currentTypeRef.current) { setConsecutiveCount(prev => prev + 1); }
        else if (newType) { currentTypeRef.current = newType; setCurrentType(newType); setConsecutiveCount(1); }
    }, [quotes, decimalPlaces, barrier]);

    if (!data) return <CollapsibleCard title='Over/Under Analysis' subtitle={`Barrier: ${barrier}`}><div className='dtl__empty'><Text size='xs' color='less-prominent'>Waiting for data...</Text></div></CollapsibleCard>;
    const showCounter = consecutiveCount > 0 && currentType !== null;
    return (
        <CollapsibleCard
            title='Over/Under Analysis'
            subtitle={`Barrier: ${barrier}`}
            headerActions={showCounter ? <ConsecutiveBadge count={consecutiveCount} type={currentType!} typeLabel={currentType === 'over' ? 'Over' : 'Under'} /> : undefined}
        >
            <LiveStrip items={data.last10} />
            <CompetitionBar leftLabel='Over' rightLabel='Under' leftPct={data.overPct} rightPct={data.underPct} leftColor='#818cf8' rightColor='#f59e0b' />
            <CountBoxes leftLabel='Over' rightLabel='Under' leftCount={data.overCount} rightCount={data.underCount} leftColor='#818cf8' rightColor='#f59e0b' />
            <ProbComparison rows={[
                { label: `Over ${barrier}`, theoretical: `${data.theoreticalOver.toFixed(1)}%`, observed: `${data.overPct.toFixed(1)}%`, observedColor: data.overPct >= data.theoreticalOver ? '#22c55e' : '#f87171' },
                { label: `Under ${barrier}`, theoretical: `${data.theoreticalUnder.toFixed(1)}%`, observed: `${data.underPct.toFixed(1)}%`, observedColor: data.underPct >= data.theoreticalUnder ? '#22c55e' : '#f87171' },
            ]} />
        </CollapsibleCard>
    );
};

const MatchesToolFold = ({
    title,
    subtitle,
    defaultOpen = true,
    children,
}: {
    title: string;
    subtitle?: string;
    defaultOpen?: boolean;
    children: React.ReactNode;
}) => {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <section className='dtl__section dtl__matches-fold'>
            <button
                type='button'
                className='dtl__matches-fold-toggle'
                aria-expanded={open}
                onClick={() => setOpen(value => !value)}
            >
                <span>
                    <span className='dtl__matches-fold-title'>{title}</span>
                    {subtitle && <span className='dtl__matches-fold-subtitle'>{subtitle}</span>}
                </span>
                <Icon icon='IcChevronDown' className={classNames('dtl__matches-fold-chevron', { 'dtl__matches-fold-chevron--open': open })} />
            </button>
            {open && <div className='dtl__matches-fold-body'>{children}</div>}
        </section>
    );
};

const MatchesSelectionFields = ({
    title,
    mode,
    digit,
    rank,
    resolvedDigit,
    onModeChange,
    onDigitChange,
    onRankChange,
}: {
    title: string;
    mode: BarrierMode;
    digit: number;
    rank: MatchesRank;
    resolvedDigit: number | null;
    onModeChange: (mode: BarrierMode) => void;
    onDigitChange: (digit: number) => void;
    onRankChange: (rank: MatchesRank) => void;
}) => (
    <div className='dtl__matches-selection'>
        <div className='dtl__matches-selection-heading'>
            <Text size='s' weight='bold' color='prominent'>{title}</Text>
            <span className='dtl__matches-resolved'>Current digit {resolvedDigit ?? '–'}</span>
        </div>
        <div className='dtl__barrier-mode-toggle'>
            {BARRIER_MODE_OPTIONS.map(option => (
                <button
                    type='button'
                    key={option.value}
                    className={classNames('dtl__barrier-mode-btn', { 'dtl__barrier-mode-btn--active': mode === option.value })}
                    onClick={() => onModeChange(option.value)}
                >
                    <Text size='xs' color={mode === option.value ? 'prominent' : 'general'}>{option.label}</Text>
                </button>
            ))}
        </div>
        {mode === 'manual' ? (
            <NumberField label={`${title} Digit`} value={digit} onChange={value => onDigitChange(Math.min(9, Math.max(0, Math.round(value))))} min={0} max={9} step={1} />
        ) : (
            <DropdownField label={`${title} Rank`} value={rank} options={MATCHES_RANK_OPTIONS} onChange={value => onRankChange(value as MatchesRank)} />
        )}
    </div>
);

const MatchesToolWorkspace = ({
    quotes,
    digits,
    decimalPlaces,
    tickCount,
    config,
    scannerResults,
    scannerStatus,
    markets,
    selectedMarketSymbol,
    selectedScannerSnapshot,
    streamLatestDigit,
    streamSymbol,
    isRunning,
    onConfigChange,
    onSelectScannerMarket,
}: {
    quotes: number[];
    digits: number[];
    decimalPlaces: number | null;
    tickCount: number;
    config: ContractTypeConfig;
    scannerResults: MatchesScannerResult[];
    scannerStatus: 'idle' | 'loading' | 'scanning';
    markets: { symbol: string; display_name: string }[];
    selectedMarketSymbol: string;
    selectedScannerSnapshot: MatchesScannerSelection | null;
    streamLatestDigit: number | null;
    streamSymbol?: string;
    isRunning: boolean;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    onSelectScannerMarket: (result: MatchesScannerResult) => void;
}) => {
    const streamWindowDigits = useMemo(() => {
        if (digits.length) return digits.slice(-tickCount);
        const precision = decimalPlaces ?? 2;
        return quotes.slice(-tickCount)
            .map(quote => extractRawDigit(quote, precision))
            .filter((digit): digit is number => digit !== null);
    }, [decimalPlaces, digits, quotes, tickCount]);
    const hasCurrentMarketStream = streamSymbol === selectedMarketSymbol && streamWindowDigits.length > 0;
    const useScannerSnapshot = selectedScannerSnapshot?.symbol === selectedMarketSymbol && !hasCurrentMarketStream;
    const currentDigits = useScannerSnapshot
        ? selectedScannerSnapshot.recentDigits
        : streamWindowDigits;
    const distribution = useMemo(
        () => useScannerSnapshot
            ? selectedScannerSnapshot.snapshot
            : createMatchesDistribution(streamWindowDigits, tickCount),
        [selectedScannerSnapshot, streamWindowDigits, tickCount, useScannerSnapshot],
    );
    const latestDigit = hasCurrentMarketStream
        ? streamLatestDigit ?? streamWindowDigits[streamWindowDigits.length - 1] ?? null
        : useScannerSnapshot
        ? selectedScannerSnapshot.lastDigit
        : currentDigits[currentDigits.length - 1] ?? null;
    const entryDigit = resolveMatchesDigit({
        mode: config.matchesEntryMode,
        digit: config.matchesEntryDigit,
        rank: config.matchesEntryRank,
    }, distribution);
    const barrierDigit = resolveMatchesDigit({
        mode: config.matchesBarrierMode,
        digit: config.matchesBarrierDigit,
        rank: config.matchesBarrierRank,
    }, distribution);
    const rankedMost = MATCHES_RANK_OPTIONS.slice(0, 3).map(option => ({
        ...option,
        resolved: resolveMatchesRank(distribution, option.value),
    }));
    const rankedLeast = MATCHES_RANK_OPTIONS.slice(10, 13).map(option => ({
        ...option,
        resolved: resolveMatchesRank(distribution, option.value),
    }));
    const distributionRankByDigit = useMemo(() => {
        const ranks = new Map<number, number>();
        distribution.percentages
            .map((percentage, digit) => ({ digit, percentage }))
            .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
            .forEach((item, index) => ranks.set(item.digit, index + 1));
        return ranks;
    }, [distribution]);
    const mdItems = currentDigits.slice(-10).map(digit => ({
        letter: digit === barrierDigit ? 'M' : 'D',
        type: digit === barrierDigit ? 'matches' : 'differs',
    }));
    const updateMarketGroup = (key: string, enabled: boolean) => onConfigChange({
        matchesScannerMarketGroups: { ...config.matchesScannerMarketGroups, [key]: enabled },
    });
    const updateScannerMarket = (symbol: string, enabled: boolean) => onConfigChange({
        matchesScannerMarkets: { ...config.matchesScannerMarkets, [symbol]: enabled },
    });
    const marketsByGroup = useMemo(() => {
        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const grouped = Object.fromEntries(MATCHES_MARKET_GROUP_OPTIONS.map(option => [option.value, []])) as Record<
            string,
            { symbol: string; display_name: string }[]
        >;
        markets.forEach(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol) || market;
            const group = getMatchesScannerMarketGroup(metadata);
            if (grouped[group]) grouped[group].push(market);
        });
        Object.values(grouped).forEach(groupMarkets => {
            groupMarkets.sort((left, right) => left.display_name.localeCompare(right.display_name));
        });
        return grouped;
    }, [markets]);

    return (
        <>
            <CollapsibleCard
                title='Matches Tool'
                subtitle='Dynamic DIGITMATCH analysis and execution'
                className='dtl__matches-primary'
            >
                <div className='dtl__matches-config-grid'>
                    <MatchesSelectionFields
                        title='Entry Trigger'
                        mode={config.matchesEntryMode}
                        digit={config.matchesEntryDigit}
                        rank={config.matchesEntryRank}
                        resolvedDigit={entryDigit}
                        onModeChange={matchesEntryMode => onConfigChange({ matchesEntryMode })}
                        onDigitChange={matchesEntryDigit => onConfigChange({ matchesEntryDigit })}
                        onRankChange={matchesEntryRank => onConfigChange({ matchesEntryRank })}
                    />
                    <MatchesSelectionFields
                        title='Matches Barrier'
                        mode={config.matchesBarrierMode}
                        digit={config.matchesBarrierDigit}
                        rank={config.matchesBarrierRank}
                        resolvedDigit={barrierDigit}
                        onModeChange={matchesBarrierMode => onConfigChange({ matchesBarrierMode })}
                        onDigitChange={matchesBarrierDigit => onConfigChange({ matchesBarrierDigit })}
                        onRankChange={matchesBarrierRank => onConfigChange({ matchesBarrierRank })}
                    />
                    <NumberField
                        label='Maximum Total Runs'
                        hint='Initial trade included; any win stops the sequence'
                        value={config.matchesMaximumRuns}
                        onChange={value => onConfigChange({ matchesMaximumRuns: Math.max(1, Math.round(value)) })}
                        min={1}
                        step={1}
                    />
                </div>
            </CollapsibleCard>

            <MatchesToolFold title='M/D Analysis' subtitle={`Active Matches digit ${barrierDigit ?? '–'}`}>
                {mdItems.length ? <LiveStrip items={mdItems} /> : <Text size='xs' color='less-prominent'>Waiting for market data...</Text>}
            </MatchesToolFold>

            <MatchesToolFold title='Live Digit Distribution' subtitle={`${distribution.sampleSize} of ${tickCount} ticks`}>
                <div className='dtl__matches-digit-grid'>
                    {distribution.percentages.map((percentage, digit) => (
                        <div key={digit} className='dtl__matches-digit-cell'>
                            {latestDigit === digit && (
                                <Icon
                                    key={`latest-${distribution.revision}`}
                                    icon='IcChevronDown'
                                    className='dtl__matches-digit-pointer'
                                    aria-label={`Latest digit ${digit}`}
                                />
                            )}
                            <div
                                className={classNames(
                                    'dtl__matches-digit',
                                    `dtl__matches-digit--rank-${distributionRankByDigit.get(digit) || 10}`,
                                    { 'dtl__matches-digit--latest': latestDigit === digit },
                                )}
                            >
                                <span className='dtl__matches-digit-value'>{digit}</span>
                                <span className='dtl__matches-digit-percent'>{percentage.toFixed(1)}%</span>
                            </div>
                        </div>
                    ))}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Most Appearing' defaultOpen={false}>
                <div className='dtl__matches-rank-row'>
                    {rankedMost.map(item => <MatchesRankCard key={item.value} label={item.label} digit={item.resolved?.digit ?? null} percentage={item.resolved?.percentage ?? null} />)}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Least Appearing' defaultOpen={false}>
                <div className='dtl__matches-rank-row'>
                    {rankedLeast.map(item => <MatchesRankCard key={item.value} label={item.label} digit={item.resolved?.digit ?? null} percentage={item.resolved?.percentage ?? null} />)}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Auto Scanner' subtitle={scannerStatus === 'loading' ? 'Loading market history' : scannerStatus === 'scanning' ? 'Live scan active' : 'Off'}>
                <div className='dtl__matches-scanner-toggles'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.matchesScannerEnabled}
                            onChange={event => onConfigChange({
                                matchesScannerEnabled: event.target.checked,
                                ...(!event.target.checked ? { matchesScannerAutoExecute: false } : {}),
                            })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Scan eligible markets</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.matchesScannerAutoExecute}
                            onChange={event => onConfigChange({
                                matchesScannerAutoExecute: event.target.checked,
                                ...(event.target.checked ? { matchesScannerEnabled: true } : {}),
                            })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Executor</span>
                    </label>
                </div>
                <div className='dtl__matches-scanner-controls'>
                    <DropdownField label='Rank A' value={config.matchesScannerRankA} options={MATCHES_RANK_OPTIONS} onChange={value => onConfigChange({ matchesScannerRankA: value as MatchesRank })} />
                    <DropdownField label='Rank B' value={config.matchesScannerRankB} options={MATCHES_RANK_OPTIONS} onChange={value => onConfigChange({ matchesScannerRankB: value as MatchesRank })} />
                    <NumberField label='Minimum Gap' hint='Inclusive percentage-point gap' value={config.matchesScannerMinimumTolerance} onChange={value => onConfigChange({ matchesScannerMinimumTolerance: Math.min(config.matchesScannerTolerance, Math.max(0, value)) })} min={0} max={config.matchesScannerTolerance} step={0.1} suffix='pp' />
                    <NumberField label='Maximum Gap' hint='Inclusive percentage-point gap' value={config.matchesScannerTolerance} onChange={value => onConfigChange({ matchesScannerTolerance: Math.max(config.matchesScannerMinimumTolerance, value) })} min={config.matchesScannerMinimumTolerance} step={0.1} suffix='pp' />
                </div>
                <div className='dtl__matches-drift-guard'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.matchesAbortOnToleranceDrift}
                            onChange={event => onConfigChange({ matchesAbortOnToleranceDrift: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Abort execution if gap drifts</span>
                    </label>
                    {config.matchesAbortOnToleranceDrift && (
                        <NumberField label='Abort Above' hint='Rechecked immediately before purchase' value={config.matchesAbortTolerance} onChange={value => onConfigChange({ matchesAbortTolerance: Math.max(0, value) })} min={0} step={0.1} suffix='pp' />
                    )}
                </div>
                <div className='dtl__matches-results' aria-live='polite'>
                    {!config.matchesScannerEnabled && <Text size='xs' color='less-prominent'>Enable scanning to compare supported markets continuously.</Text>}
                    {config.matchesScannerEnabled && !scannerResults.length && (
                        <Text size='xs' color='less-prominent'>{scannerStatus === 'loading' ? 'Loading independent market histories...' : 'No market has a complete comparison yet. Scanning continues.'}</Text>
                    )}
                    {scannerResults.map(result => {
                        const isSelected = result.symbol === selectedMarketSymbol;
                        return (
                            <button
                                type='button'
                                key={result.symbol}
                                className={classNames('dtl__matches-result', {
                                    'dtl__matches-result--qualified': result.qualifies,
                                    'dtl__matches-result--selected': isSelected,
                                })}
                                aria-pressed={isSelected}
                                disabled={isRunning}
                                onClick={event => {
                                    event.currentTarget.blur();
                                    onSelectScannerMarket(result);
                                }}
                            >
                                <span className='dtl__matches-result-market'>{result.displayName}</span>
                                <span>A: {result.rankADigit} · {result.rankAPercentage.toFixed(1)}%</span>
                                <span>B: {result.rankBDigit} · {result.rankBPercentage.toFixed(1)}%</span>
                                <span className='dtl__matches-result-gap'>{result.gap.toFixed(2)} pp</span>
                                <span className='dtl__matches-result-state'>
                                    {isSelected ? (isRunning ? 'Armed' : 'Selected') : result.qualifies ? 'Qualified' : 'Watching'}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </MatchesToolFold>

            <MatchesToolFold
                title='Markets to Monitor'
                subtitle={`${MATCHES_MARKET_GROUP_OPTIONS.filter(option => config.matchesScannerMarketGroups[option.value] !== false).length} of ${MATCHES_MARKET_GROUP_OPTIONS.length} categories selected`}
                defaultOpen={false}
            >
                <div className='dtl__matches-category-grid'>
                    {MATCHES_MARKET_GROUP_OPTIONS.map(option => {
                        const checked = config.matchesScannerMarketGroups[option.value] !== false;
                        return (
                            <MatchesMarketGroupSelector
                                key={option.value}
                                label={option.label}
                                enabled={checked}
                                markets={marketsByGroup[option.value] || []}
                                marketSelections={config.matchesScannerMarkets}
                                disabled={isRunning}
                                onEnabledChange={enabled => updateMarketGroup(option.value, enabled)}
                                onMarketChange={updateScannerMarket}
                            />
                        );
                    })}
                </div>
            </MatchesToolFold>
        </>
    );
};

// ─────────────────────────────────────────────────────────────────
// DiffersToolWorkspace — surgical sibling of MatchesToolWorkspace.
// Mirrors the Matches Tool card hierarchy so users see a familiar
// interface, but every card surfaces the Differs-specific data:
//   - Rank 1, 2, 3, 4 digits and their adjacent percentage gaps
//   - Qualification status (all 3 gaps ≤ differsMaximumGap)
//   - Unique least-appearing digit (purchase target) + tie/wait state
//   - Current Rank1 → next-tick Rank2 entry-trigger status
//
// Reuses MatchesToolFold, MatchesRankCard, MatchesMarketGroupSelector,
// LiveStrip, Icon, Text, DropdownField, NumberField, classNames, and
// the shared matches-tool-engine helpers (createMatchesDistribution,
// resolveMatchesRank, MATCHES_RANK_OPTIONS, MATCHES_MARKET_GROUP_OPTIONS,
// getMatchesScannerMarketGroup). No Matches Tool state is read or
// written by this component.
// ─────────────────────────────────────────────────────────────────

const DiffersToolWorkspace = ({
    quotes,
    digits,
    decimalPlaces,
    tickCount,
    config,
    session,
    scannerResults,
    scannerStatus,
    markets,
    selectedMarketSymbol,
    selectedScannerSnapshot,
    streamLatestDigit,
    streamSymbol,
    isRunning,
    onConfigChange,
    onSelectScannerMarket,
}: {
    quotes: number[];
    digits: number[];
    decimalPlaces: number | null;
    tickCount: number;
    config: ContractTypeConfig;
    session: SessionState;
    scannerResults: DiffersScannerResult[];
    scannerStatus: 'idle' | 'loading' | 'scanning';
    markets: { symbol: string; display_name: string }[];
    selectedMarketSymbol: string;
    selectedScannerSnapshot: MatchesScannerSelection | null;
    streamLatestDigit: number | null;
    streamSymbol?: string;
    isRunning: boolean;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    onSelectScannerMarket: (result: DiffersScannerResult) => void;
}) => {
    const streamWindowDigits = useMemo(() => {
        if (digits.length) return digits.slice(-tickCount);
        const precision = decimalPlaces ?? 2;
        return quotes.slice(-tickCount)
            .map(quote => extractRawDigit(quote, precision))
            .filter((digit): digit is number => digit !== null);
    }, [decimalPlaces, digits, quotes, tickCount]);
    const hasCurrentMarketStream = streamSymbol === selectedMarketSymbol && streamWindowDigits.length > 0;
    // Use scanner snapshot when the stream doesn't match the selected
    // market (during auto-switch) OR when the stream exists but the
    // latest digit is null/stale. This prevents the tick pointer from
    // freezing on the old market's last digit after a market switch.
    const useScannerSnapshot = selectedScannerSnapshot?.symbol === selectedMarketSymbol
        && (!hasCurrentMarketStream || streamLatestDigit === null);
    const currentDigits = useScannerSnapshot
        ? selectedScannerSnapshot.recentDigits
        : streamWindowDigits;
    const distribution = useMemo(
        () => useScannerSnapshot
            ? selectedScannerSnapshot.snapshot
            : createMatchesDistribution(streamWindowDigits, tickCount),
        [selectedScannerSnapshot, streamWindowDigits, tickCount, useScannerSnapshot],
    );
    const latestDigit = streamLatestDigit !== null
        ? streamLatestDigit
        : useScannerSnapshot
        ? selectedScannerSnapshot.lastDigit
        : currentDigits[currentDigits.length - 1] ?? null;

    // Differs qualification evaluation for the currently-selected market.
    const evaluation = useMemo(
        () => evaluateDiffersQualification(distribution, config.differsMaximumGap),
        [distribution, config.differsMaximumGap],
    );
    const qualified = Boolean(evaluation?.qualified);
    const leastDigit = evaluation?.leastDigit ?? null;
    const leastIsTied = evaluation?.leastIsTied ?? false;
    const rank1Digit = evaluation?.rank1.digit ?? null;
    const rank2Digit = evaluation?.rank2.digit ?? null;
    const rank3Digit = evaluation?.rank3.digit ?? null;
    const rank4Digit = evaluation?.rank4.digit ?? null;

    const rankedMost = MATCHES_RANK_OPTIONS.slice(0, 4).map(option => ({
        ...option,
        resolved: resolveMatchesRank(distribution, option.value),
    }));
    const rankedLeast = MATCHES_RANK_OPTIONS.slice(10, 13).map(option => ({
        ...option,
        resolved: resolveMatchesRank(distribution, option.value),
    }));
    const distributionRankByDigit = useMemo(() => {
        const ranks = new Map<number, number>();
        distribution.percentages
            .map((percentage, digit) => ({ digit, percentage }))
            .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
            .forEach((item, index) => ranks.set(item.digit, index + 1));
        return ranks;
    }, [distribution]);

    // D-strip — 'M' when the tick matches the unique least digit (the
    // Differs purchase target / barrier), 'D' when it differs. This
    // mirrors the Matches Tool's M/D Analysis LiveStrip so the visual
    // language is consistent across both tools. When the least digit is
    // tied, show '?' for the latest tick to signal the WAIT state.
    const ddItems = currentDigits.slice(-10).map(digit => {
        if (leastDigit === null || leastIsTied) return { letter: '?', type: 'differs-wait' };
        return digit === leastDigit
            ? { letter: 'M', type: 'matches' }
            : { letter: 'D', type: 'differs' };
    });

    const updateMarketGroup = (key: string, enabled: boolean) => onConfigChange({
        differsScannerMarketGroups: { ...config.differsScannerMarketGroups, [key]: enabled },
    });
    const updateScannerMarket = (symbol: string, enabled: boolean) => onConfigChange({
        differsScannerMarkets: { ...config.differsScannerMarkets, [symbol]: enabled },
    });
    const marketsByGroup = useMemo(() => {
        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const grouped = Object.fromEntries(MATCHES_MARKET_GROUP_OPTIONS.map(option => [option.value, []])) as Record<
            string,
            { symbol: string; display_name: string }[]
        >;
        markets.forEach(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol) || market;
            const group = getMatchesScannerMarketGroup(metadata);
            if (grouped[group]) grouped[group].push(market);
        });
        Object.values(grouped).forEach(groupMarkets => {
            groupMarkets.sort((left, right) => left.display_name.localeCompare(right.display_name));
        });
        return grouped;
    }, [markets]);

    const qualificationStatusText = !evaluation
        ? 'Waiting for full sample'
        : qualified
            ? (leastIsTied ? 'Qualified — least digit tied (WAIT)' : 'Qualified')
            : `Not qualified — gap ${evaluation.gap1To2 > config.differsMaximumGap ? 'R1→R2'
                : evaluation.gap2To3 > config.differsMaximumGap ? 'R2→R3'
                : 'R3→R4'} exceeds ${config.differsMaximumGap.toFixed(2)} pp`;

    // Phase 8 / Phase 10 (Live Process Display + Candidate vs Locked):
    // Show the active armed/locked market so the user can see which
    // market the Differs Tool is currently acting on. The
    // `selectedMarketSymbol` prop is the chart's currently selected
    // market, which `selectDiffersScannerMarket` updates on every atomic
    // handoff — so this display always corresponds to the active armed
    // candidate (pre-execution) or the locked execution market (during
    // execution).
    const activeMarketName = markets.find(m => m.symbol === selectedMarketSymbol)?.display_name
        || selectedMarketSymbol
        || 'No active market';
    // Phase 22 (Live UI): show the run counter (X / max) and execution
    // status during back-to-back execution. `session.totalTrades` is the
    // number of completed contracts in this cycle (reset by startTrading).
    // `session.losses > 0` means a loss occurred earlier in this cycle —
    // a subsequent win = recovery complete.
    const maxRuns = Math.max(1, Math.round(config.differsMaximumRuns));
    const runsCompleted = session.totalTrades;
    const lossOccurred = session.losses > 0;
    const executionStatusText = !isRunning
        ? 'Idle'
        : session.isWaitingForSettlement
            ? `Executing — Run ${runsCompleted} / ${maxRuns} (settling)`
            : `Executing — Run ${runsCompleted} / ${maxRuns}`;
    const recoveryStatusText = isRunning && lossOccurred
        ? (session.isRecoveryMode
            ? `Recovery in progress — ${session.recoveryWins} recovery win(s)`
            : 'Recovery pending — loss occurred, awaiting recovery win')
        : '';
    const activeMarketStateText = isRunning
        ? `Locked execution market — ${activeMarketName}`
        : (config.differsScannerEnabled && config.differsScannerAutoExecute
            ? `Armed candidate — ${activeMarketName}`
            : `Selected market — ${activeMarketName}`);

    return (
        <>
            <CollapsibleCard
                title='Differs Tool'
                subtitle='Four-rank DIGITDIFF analysis and execution'
                className='dtl__matches-primary'
            >
                <div className='dtl__matches-config-grid'>
                    <NumberField
                        label='Maximum Adjacent Gap (R1→R2, R2→R3, R3→R4)'
                        hint='Percentage-point tolerance for Differs qualification'
                        value={config.differsMaximumGap}
                        onChange={value => onConfigChange({ differsMaximumGap: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                    <NumberField
                        label='Maximum Total Runs'
                        hint='Back-to-back execution stops at this many runs (default 10)'
                        value={config.differsMaximumRuns}
                        onChange={value => onConfigChange({ differsMaximumRuns: Math.max(1, Math.round(value)) })}
                        min={1}
                        step={1}
                    />
                </div>
                <div className='dtl__over-under-state' role='status'>
                    <span><strong>{activeMarketStateText}</strong></span>
                    <span><strong>{executionStatusText}</strong></span>
                    {recoveryStatusText && <span><strong>{recoveryStatusText}</strong></span>}
                    <span>{qualificationStatusText}</span>
                    <span>
                        Rank 1: <strong>{rank1Digit ?? '–'}</strong>
                        {' · '}Rank 2: <strong>{rank2Digit ?? '–'}</strong>
                        {' · '}Rank 3: <strong>{rank3Digit ?? '–'}</strong>
                        {' · '}Rank 4: <strong>{rank4Digit ?? '–'}</strong>
                    </span>
                    <span>
                        Gaps: {evaluation ? `${evaluation.gap1To2.toFixed(2)} / ${evaluation.gap2To3.toFixed(2)} / ${evaluation.gap3To4.toFixed(2)} pp` : '—'}
                    </span>
                    <span>
                        Least digit: <strong>{leastIsTied ? 'tied — WAIT' : (leastDigit ?? '–')}</strong>
                    </span>
                </div>
            </CollapsibleCard>

            <MatchesToolFold title='D/D Analysis' subtitle={`Differs target digit ${leastIsTied ? '— tied (WAIT)' : (leastDigit ?? '–')}`}>
                {ddItems.length ? <LiveStrip items={ddItems} /> : <Text size='xs' color='less-prominent'>Waiting for market data...</Text>}
            </MatchesToolFold>

            <MatchesToolFold title='Live Digit Distribution' subtitle={`${distribution.sampleSize} of ${tickCount} ticks`}>
                <div className='dtl__matches-digit-grid'>
                    {distribution.percentages.map((percentage, digit) => (
                        <div key={digit} className='dtl__matches-digit-cell'>
                            {latestDigit === digit && (
                                <Icon
                                    key={`latest-${distribution.revision}`}
                                    icon='IcChevronDown'
                                    className='dtl__matches-digit-pointer'
                                    aria-label={`Latest digit ${digit}`}
                                />
                            )}
                            <div
                                className={classNames(
                                    'dtl__matches-digit',
                                    `dtl__matches-digit--rank-${distributionRankByDigit.get(digit) || 10}`,
                                    { 'dtl__matches-digit--latest': latestDigit === digit },
                                )}
                            >
                                <span className='dtl__matches-digit-value'>{digit}</span>
                                <span className='dtl__matches-digit-percent'>{percentage.toFixed(1)}%</span>
                            </div>
                        </div>
                    ))}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Most Appearing (Ranks 1–4)' defaultOpen={false}>
                <div className='dtl__matches-rank-row'>
                    {rankedMost.map(item => <MatchesRankCard key={item.value} label={item.label} digit={item.resolved?.digit ?? null} percentage={item.resolved?.percentage ?? null} />)}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Least Appearing' defaultOpen={false}>
                <div className='dtl__matches-rank-row'>
                    {rankedLeast.map(item => <MatchesRankCard key={item.value} label={item.label} digit={item.resolved?.digit ?? null} percentage={item.resolved?.percentage ?? null} />)}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Auto Scanner' subtitle={scannerStatus === 'loading' ? 'Loading market history' : scannerStatus === 'scanning' ? 'Live scan active' : 'Off'}>
                <div className='dtl__matches-scanner-toggles'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.differsScannerEnabled}
                            onChange={event => onConfigChange({
                                differsScannerEnabled: event.target.checked,
                                ...(!event.target.checked ? { differsScannerAutoExecute: false } : {}),
                            })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Scan eligible markets</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.differsScannerAutoExecute}
                            onChange={event => onConfigChange({
                                differsScannerAutoExecute: event.target.checked,
                                ...(event.target.checked ? { differsScannerEnabled: true } : {}),
                            })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Executor</span>
                    </label>
                </div>
                <div className='dtl__matches-scanner-controls'>
                    <NumberField
                        label='Maximum Adjacent Gap'
                        hint='Inclusive percentage-point gap (R1→R2, R2→R3, R3→R4)'
                        value={config.differsMaximumGap}
                        onChange={value => onConfigChange({ differsMaximumGap: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                </div>
                <div className='dtl__matches-drift-guard'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.differsAbortOnGapDrift}
                            onChange={event => onConfigChange({ differsAbortOnGapDrift: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Abort execution if any gap drifts above</span>
                    </label>
                    {config.differsAbortOnGapDrift && (
                        <NumberField
                            label='Abort Above'
                            hint='Rechecked immediately before purchase'
                            value={config.differsAbortGap}
                            onChange={value => onConfigChange({ differsAbortGap: Math.max(0, value) })}
                            min={0}
                            step={0.01}
                            suffix='pp'
                        />
                    )}
                </div>
                <div className='dtl__matches-results' aria-live='polite'>
                    {!config.differsScannerEnabled && <Text size='xs' color='less-prominent'>Enable scanning to compare supported markets continuously.</Text>}
                    {config.differsScannerEnabled && !scannerResults.length && (
                        <Text size='xs' color='less-prominent'>{scannerStatus === 'loading' ? 'Loading independent market histories...' : 'No market has a complete comparison yet. Scanning continues.'}</Text>
                    )}
                    {scannerResults.map(result => {
                        const isSelected = result.symbol === selectedMarketSymbol;
                        return (
                            <button
                                type='button'
                                key={result.symbol}
                                className={classNames('dtl__matches-result', {
                                    'dtl__matches-result--qualified': result.qualified,
                                    'dtl__matches-result--selected': isSelected,
                                })}
                                aria-pressed={isSelected}
                                disabled={isRunning}
                                onClick={event => {
                                    event.currentTarget.blur();
                                    onSelectScannerMarket(result);
                                }}
                            >
                                <span className='dtl__matches-result-market'>{result.displayName}</span>
                                <span>R1: {result.rank1.digit} · {result.rank1.percentage.toFixed(1)}%</span>
                                <span>R2: {result.rank2.digit} · {result.rank2.percentage.toFixed(1)}%</span>
                                <span>R3: {result.rank3.digit} · {result.rank3.percentage.toFixed(1)}%</span>
                                <span>R4: {result.rank4.digit} · {result.rank4.percentage.toFixed(1)}%</span>
                                <span className='dtl__matches-result-gap'>
                                    Gaps {result.gap1To2.toFixed(2)} / {result.gap2To3.toFixed(2)} / {result.gap3To4.toFixed(2)} pp
                                </span>
                                <span>Least {result.leastIsTied ? 'tied (WAIT)' : (result.leastDigit ?? '–')}</span>
                                <span className='dtl__matches-result-state'>
                                    {isSelected ? (isRunning ? 'Armed' : 'Selected')
                                        : result.qualified
                                            ? (result.leastIsTied ? 'Waiting (tie)' : 'Qualified')
                                            : 'Watching'}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </MatchesToolFold>

            <MatchesToolFold
                title='Markets to Monitor'
                subtitle={`${MATCHES_MARKET_GROUP_OPTIONS.filter(option => config.differsScannerMarketGroups[option.value] !== false).length} of ${MATCHES_MARKET_GROUP_OPTIONS.length} categories selected`}
                defaultOpen={false}
            >
                <div className='dtl__matches-category-grid'>
                    {MATCHES_MARKET_GROUP_OPTIONS.map(option => {
                        const checked = config.differsScannerMarketGroups[option.value] !== false;
                        return (
                            <MatchesMarketGroupSelector
                                key={option.value}
                                label={option.label}
                                enabled={checked}
                                markets={marketsByGroup[option.value] || []}
                                marketSelections={config.differsScannerMarkets}
                                disabled={isRunning}
                                onEnabledChange={enabled => updateMarketGroup(option.value, enabled)}
                                onMarketChange={updateScannerMarket}
                            />
                        );
                    })}
                </div>
            </MatchesToolFold>
        </>
    );
};

// ─────────────────────────────────────────────────────────────────
// OupToolWorkspace — surgical sibling of DiffersToolWorkspace.
// Mirrors the Differs Tool card hierarchy so users see a familiar
// interface, but every card surfaces the OUP-specific data:
//   - Rank 1, 2, 3, 4 digits and their adjacent percentage gaps
//   - Qualification status (all 3 gaps ≤ oupMaximumGap AND ranks 1–3
//     are all upper-side for Strong Over / all lower-side for Strong
//     Under)
//   - Side resolution (Strong Over → 'over', Strong Under → 'under')
//   - Current directional reappearance entry-trigger status
//
// OUP-specific config fields surfaced:
//   - Maximum Adjacent Gap (oupMaximumGap)
//   - Maximum Total Runs (oupMaximumRuns)
//   - Over barrier (oupOverBarrier, 0–8)
//   - Under barrier (oupUnderBarrier, 1–9)
//   - Direction selector (oupDirection: 'over' | 'under' | 'both')
//
// Reuses MatchesToolFold, MatchesRankCard, MatchesMarketGroupSelector,
// LiveStrip, Icon, Text, DropdownField, NumberField, CollapsibleCard,
// classNames, and the shared matches-tool-engine helpers. No Differs
// Tool state is read or written by this component.
// ─────────────────────────────────────────────────────────────────

const OUP_DIRECTION_OPTIONS: { value: 'over' | 'under' | 'both'; label: string }[] = [
    { value: 'both', label: 'Both' },
    { value: 'over', label: 'Strong Over only' },
    { value: 'under', label: 'Strong Under only' },
];

const OupToolWorkspace = ({
    quotes,
    digits,
    decimalPlaces,
    tickCount,
    config,
    session,
    scannerResults,
    scannerStatus,
    markets,
    selectedMarketSymbol,
    selectedScannerSnapshot,
    streamLatestDigit,
    streamSymbol,
    isRunning,
    ignoredMarkets,
    onConfigChange,
    onSelectScannerMarket,
}: {
    quotes: number[];
    digits: number[];
    decimalPlaces: number | null;
    tickCount: number;
    config: ContractTypeConfig;
    session: SessionState;
    scannerResults: OupScannerResult[];
    scannerStatus: 'idle' | 'loading' | 'scanning';
    markets: { symbol: string; display_name: string }[];
    selectedMarketSymbol: string;
    selectedScannerSnapshot: MatchesScannerSelection | null;
    streamLatestDigit: number | null;
    streamSymbol?: string;
    isRunning: boolean;
    ignoredMarkets: Record<string, number>;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    onSelectScannerMarket: (result: OupScannerResult) => void;
}) => {
    const streamWindowDigits = useMemo(() => {
        if (digits.length) return digits.slice(-tickCount);
        const precision = decimalPlaces ?? 2;
        return quotes.slice(-tickCount)
            .map(quote => extractRawDigit(quote, precision))
            .filter((digit): digit is number => digit !== null);
    }, [decimalPlaces, digits, quotes, tickCount]);
    const hasCurrentMarketStream = streamSymbol === selectedMarketSymbol && streamWindowDigits.length > 0;
    // Use scanner snapshot when the stream doesn't match the selected
    // market (during auto-switch) OR when the stream exists but the
    // latest digit is null/stale. This prevents the tick pointer from
    // freezing on the old market's last digit after a market switch.
    const useScannerSnapshot = selectedScannerSnapshot?.symbol === selectedMarketSymbol
        && (!hasCurrentMarketStream || streamLatestDigit === null);
    const currentDigits = useScannerSnapshot
        ? selectedScannerSnapshot.recentDigits
        : streamWindowDigits;
    const distribution = useMemo(
        () => useScannerSnapshot
            ? selectedScannerSnapshot.snapshot
            : createMatchesDistribution(streamWindowDigits, tickCount),
        [selectedScannerSnapshot, streamWindowDigits, tickCount, useScannerSnapshot],
    );
    const latestDigit = streamLatestDigit !== null
        ? streamLatestDigit
        : useScannerSnapshot
        ? selectedScannerSnapshot.lastDigit
        : currentDigits[currentDigits.length - 1] ?? null;

    // OUP qualification evaluation for the currently-selected market.
    const evaluation = useMemo(
        () => config.oupGapMode === 'advanced'
            ? evaluateOupQualificationAdvanced(distribution, config.oupAdvancedGaps, config.oupMaximumGap)
            : evaluateOupQualification(distribution, config.oupMaximumGap),
        [distribution, config.oupMaximumGap, config.oupGapMode, config.oupAdvancedGaps],
    );
    const qualified = Boolean(evaluation?.qualified);
    const side = evaluation?.side ?? null;
    const rank1Digit = evaluation?.rank1.digit ?? null;
    const rank2Digit = evaluation?.rank2.digit ?? null;
    const rank3Digit = evaluation?.rank3.digit ?? null;
    const rank4Digit = evaluation?.rank4.digit ?? null;

    const rankedMost = MATCHES_RANK_OPTIONS.slice(0, 4).map(option => ({
        ...option,
        resolved: resolveMatchesRank(distribution, option.value),
    }));
    const rankedLeast = MATCHES_RANK_OPTIONS.slice(10, 13).map(option => ({
        ...option,
        resolved: resolveMatchesRank(distribution, option.value),
    }));
    const distributionRankByDigit = useMemo(() => {
        const ranks = new Map<number, number>();
        distribution.percentages
            .map((percentage, digit) => ({ digit, percentage }))
            .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
            .forEach((item, index) => ranks.set(item.digit, index + 1));
        return ranks;
    }, [distribution]);

    // O/U Analysis strip — 'O' when the digit is above the effective
    // barrier, 'U' when below, '=' when equal. The effective barrier is
    // the Over barrier if the market is Strong Over qualified, or the
    // Under barrier if Strong Under qualified. This mirrors the existing
    // Over/Under contract type's LiveStrip pattern (see OverUnderPanel).
    // When no side is qualified, show '?' to signal the WAIT state.
    const effectiveBarrier = side === 'over'
        ? config.oupOverBarrier
        : side === 'under'
            ? config.oupUnderBarrier
            : null;
    const ouItems = currentDigits.slice(-10).map(digit => {
        if (effectiveBarrier === null) return { letter: '?', type: 'neutral' };
        if (digit > effectiveBarrier) return { letter: 'O', type: 'over' };
        if (digit < effectiveBarrier) return { letter: 'U', type: 'under' };
        return { letter: '=', type: 'neutral' };
    });

    const updateMarketGroup = (key: string, enabled: boolean) => onConfigChange({
        oupScannerMarketGroups: { ...config.oupScannerMarketGroups, [key]: enabled },
    });
    const updateScannerMarket = (symbol: string, enabled: boolean) => onConfigChange({
        oupScannerMarkets: { ...config.oupScannerMarkets, [symbol]: enabled },
    });
    const marketsByGroup = useMemo(() => {
        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const grouped = Object.fromEntries(MATCHES_MARKET_GROUP_OPTIONS.map(option => [option.value, []])) as Record<
            string,
            { symbol: string; display_name: string }[]
        >;
        markets.forEach(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol) || market;
            const group = getMatchesScannerMarketGroup(metadata);
            if (grouped[group]) grouped[group].push(market);
        });
        Object.values(grouped).forEach(groupMarkets => {
            groupMarkets.sort((left, right) => left.display_name.localeCompare(right.display_name));
        });
        return grouped;
    }, [markets]);

    const qualificationStatusText = !evaluation
        ? 'Waiting for full sample'
        : qualified
            ? `Qualified — Strong ${side === 'over' ? 'Over' : 'Under'}`
            : !evaluation.side
                ? `Not qualified — Ranks 1–3 must all be 5–9 (Strong Over) or all 0–4 (Strong Under). Current: R1=${evaluation.rank1.digit}, R2=${evaluation.rank2.digit}, R3=${evaluation.rank3.digit}.`
                : `Not qualified — gap ${evaluation.gap1To2 > config.oupMaximumGap ? 'R1→R2'
                    : evaluation.gap2To3 > config.oupMaximumGap ? 'R2→R3'
                    : 'R3→R4'} exceeds ${config.oupMaximumGap.toFixed(2)} pp`;

    // Phase 8 / Phase 10 (Live Process Display + Candidate vs Locked):
    // Show the active armed/locked market so the user can see which
    // market the OUP Tool is currently acting on.
    const activeMarketName = markets.find(m => m.symbol === selectedMarketSymbol)?.display_name
        || selectedMarketSymbol
        || 'No active market';
    const maxRuns = Math.max(1, Math.round(config.oupMaximumRuns));
    const runsCompleted = session.totalTrades;
    const lossOccurred = session.losses > 0;
    const executionStatusText = !isRunning
        ? 'Idle'
        : session.isWaitingForSettlement
            ? `Executing — Run ${runsCompleted} / ${maxRuns} (settling)`
            : `Executing — Run ${runsCompleted} / ${maxRuns}`;
    const recoveryStatusText = isRunning && lossOccurred
        ? (session.isRecoveryMode
            ? `Recovery in progress — ${session.recoveryWins} recovery win(s)`
            : 'Recovery pending — loss occurred, awaiting recovery win')
        : '';
    const activeMarketStateText = isRunning
        ? `Locked execution market — ${activeMarketName}`
        : (config.oupScannerEnabled && config.oupScannerAutoExecute
            ? `Armed candidate — ${activeMarketName}`
            : `Selected market — ${activeMarketName}`);

    return (
        <>
            <CollapsibleCard
                title='Advanced Over & Under Pro'
                subtitle='Directional DIGITOVER/DIGITUNDER analysis and execution'
                className='dtl__matches-primary'
            >
                <div className='dtl__matches-config-grid'>
                    <DropdownField
                        label='Maximum Adjacent Gap Mode'
                        hint='Auto: single gap for all pairs. Advanced: configure each pair individually.'
                        value={config.oupGapMode}
                        options={[
                            { value: 'auto', label: 'Auto (single gap for all)' },
                            { value: 'advanced', label: 'Advanced (individual gaps)' },
                        ]}
                        onChange={value => onConfigChange({ oupGapMode: value as 'auto' | 'advanced' })}
                    />
                    {config.oupGapMode === 'auto' ? (
                        <NumberField
                            label='Maximum Adjacent Gap (R1→R2, R2→R3, R3→R4)'
                            hint='Percentage-point tolerance for OUP qualification'
                            value={config.oupMaximumGap}
                            onChange={value => onConfigChange({ oupMaximumGap: Math.max(0, value) })}
                            min={0}
                            step={0.01}
                            suffix='pp'
                        />
                    ) : (
                        <div style={{ gridColumn: '1 / -1' }}>
                            {config.oupAdvancedGaps.map((gap, i) => (
                                <div key={i} style={{ marginBottom: '8px', padding: '8px', border: '1px solid var(--border-less-prominent, #444)', borderRadius: '4px' }}>
                                    <Text size='xs' weight='bold' color='prominent' style={{ display: 'block', marginBottom: '6px' }}>
                                        R{i + 1}→R{i + 2} Gap Pair
                                    </Text>
                                    {/* Over side settings */}
                                    <Text size='xxs' weight='bold' color='less-prominent' style={{ display: 'block', marginBottom: '4px', color: '#818cf8' }}>
                                        OVER SIDE (applies when market is Strong Over)
                                    </Text>
                                    <div className='dtl__matches-config-grid' style={{ marginBottom: '4px' }}>
                                        <NumberField
                                            label={`R${i + 1}→R${i + 2} Over Max Gap`}
                                            hint='Max pp gap (Over side)'
                                            value={gap.over.maxGap}
                                            onChange={value => {
                                                const next = [...config.oupAdvancedGaps];
                                                next[i] = { ...next[i], over: { ...next[i].over, maxGap: Math.max(0, value) } };
                                                onConfigChange({ oupAdvancedGaps: next });
                                            }}
                                            min={0} step={0.01} suffix='pp'
                                        />
                                        <DropdownField
                                            label={`R${i + 1}→R${i + 2} Over Direction`}
                                            hint='Direction check (Over side)'
                                            value={gap.over.directionCheck}
                                            options={[
                                                { value: 'none', label: 'None' },
                                                { value: 'above', label: 'Above (>= boundary)' },
                                                { value: 'below', label: 'Below (<= boundary)' },
                                            ]}
                                            onChange={value => {
                                                const next = [...config.oupAdvancedGaps];
                                                next[i] = {
                                                    ...next[i],
                                                    over: {
                                                        ...next[i].over,
                                                        directionCheck: value as 'none' | 'above' | 'below',
                                                        directionBoundary: value === 'above' ? 4 : value === 'below' ? 5 : gap.over.directionBoundary,
                                                    },
                                                };
                                                onConfigChange({ oupAdvancedGaps: next });
                                            }}
                                        />
                                        {gap.over.directionCheck !== 'none' && (
                                            <NumberField
                                                label={`R${i + 1}→R${i + 2} Over Boundary`}
                                                hint='Boundary digit (0-9)'
                                                value={gap.over.directionBoundary}
                                                onChange={value => {
                                                    const next = [...config.oupAdvancedGaps];
                                                    next[i] = { ...next[i], over: { ...next[i].over, directionBoundary: Math.min(9, Math.max(0, Math.round(value))) } };
                                                    onConfigChange({ oupAdvancedGaps: next });
                                                }}
                                                min={0} max={9} step={1}
                                            />
                                        )}
                                    </div>
                                    {/* Under side settings */}
                                    <Text size='xxs' weight='bold' color='less-prominent' style={{ display: 'block', marginBottom: '4px', marginTop: '4px', color: '#f59e0b' }}>
                                        UNDER SIDE (applies when market is Strong Under)
                                    </Text>
                                    <div className='dtl__matches-config-grid' style={{ marginBottom: '4px' }}>
                                        <NumberField
                                            label={`R${i + 1}→R${i + 2} Under Max Gap`}
                                            hint='Max pp gap (Under side)'
                                            value={gap.under.maxGap}
                                            onChange={value => {
                                                const next = [...config.oupAdvancedGaps];
                                                next[i] = { ...next[i], under: { ...next[i].under, maxGap: Math.max(0, value) } };
                                                onConfigChange({ oupAdvancedGaps: next });
                                            }}
                                            min={0} step={0.01} suffix='pp'
                                        />
                                        <DropdownField
                                            label={`R${i + 1}→R${i + 2} Under Direction`}
                                            hint='Direction check (Under side)'
                                            value={gap.under.directionCheck}
                                            options={[
                                                { value: 'none', label: 'None' },
                                                { value: 'above', label: 'Above (>= boundary)' },
                                                { value: 'below', label: 'Below (<= boundary)' },
                                            ]}
                                            onChange={value => {
                                                const next = [...config.oupAdvancedGaps];
                                                next[i] = {
                                                    ...next[i],
                                                    under: {
                                                        ...next[i].under,
                                                        directionCheck: value as 'none' | 'above' | 'below',
                                                        directionBoundary: value === 'above' ? 4 : value === 'below' ? 5 : gap.under.directionBoundary,
                                                    },
                                                };
                                                onConfigChange({ oupAdvancedGaps: next });
                                            }}
                                        />
                                        {gap.under.directionCheck !== 'none' && (
                                            <NumberField
                                                label={`R${i + 1}→R${i + 2} Under Boundary`}
                                                hint='Boundary digit (0-9)'
                                                value={gap.under.directionBoundary}
                                                onChange={value => {
                                                    const next = [...config.oupAdvancedGaps];
                                                    next[i] = { ...next[i], under: { ...next[i].under, directionBoundary: Math.min(9, Math.max(0, Math.round(value))) } };
                                                    onConfigChange({ oupAdvancedGaps: next });
                                                }}
                                                min={0} max={9} step={1}
                                            />
                                        )}
                                    </div>
                                    {i >= 3 && (
                                        <button
                                            type='button'
                                            className='dtl__reset-btn'
                                            style={{ height: 'fit-content', marginTop: '4px' }}
                                            onClick={() => {
                                                const next = config.oupAdvancedGaps.filter((_, j) => j !== i);
                                                onConfigChange({ oupAdvancedGaps: next });
                                            }}
                                        >
                                            − Remove R{i + 1}→R{i + 2}
                                        </button>
                                    )}
                                </div>
                            ))}
                            {config.oupAdvancedGaps.length < 8 && (
                                <button
                                    type='button'
                                    className='dtl__start-btn'
                                    style={{ marginTop: '8px', fontSize: '13px', padding: '4px 12px' }}
                                    onClick={() => {
                                        const next = [...config.oupAdvancedGaps, {
                                            over: { enabled: true, maxGap: 0.3, directionCheck: 'none' as const, directionBoundary: 4 },
                                            under: { enabled: true, maxGap: 0.3, directionCheck: 'none' as const, directionBoundary: 5 },
                                        }];
                                        onConfigChange({ oupAdvancedGaps: next });
                                    }}
                                >
                                    + Add R{config.oupAdvancedGaps.length + 1}→R{config.oupAdvancedGaps.length + 2} Gap Pair
                                </button>
                            )}
                        </div>
                    )}
                    <NumberField
                        label='Maximum Total Runs'
                        hint='Back-to-back execution stops at this many runs (default 4)'
                        value={config.oupMaximumRuns}
                        onChange={value => onConfigChange({ oupMaximumRuns: Math.max(1, Math.round(value)) })}
                        min={1}
                        step={1}
                    />
                    <NumberField
                        label='Over Barrier'
                        hint='DIGITOVER barrier for Strong Over qualified markets (0–8)'
                        value={config.oupOverBarrier}
                        onChange={value => onConfigChange({ oupOverBarrier: Math.min(8, Math.max(0, Math.round(value))) })}
                        min={0}
                        max={8}
                        step={1}
                    />
                    <NumberField
                        label='Under Barrier'
                        hint='DIGITUNDER barrier for Strong Under qualified markets (1–9)'
                        value={config.oupUnderBarrier}
                        onChange={value => onConfigChange({ oupUnderBarrier: Math.min(9, Math.max(1, Math.round(value))) })}
                        min={1}
                        max={9}
                        step={1}
                    />
                    <DropdownField
                        label='Direction'
                        hint='Filter which qualified sides are armed (Both arms either Strong Over or Strong Under)'
                        value={config.oupDirection}
                        options={OUP_DIRECTION_OPTIONS}
                        onChange={value => onConfigChange({ oupDirection: value as 'over' | 'under' | 'both' })}
                    />
                </div>
                <div className='dtl__over-under-state' role='status'>
                    <span><strong>{activeMarketStateText}</strong></span>
                    <span><strong>{executionStatusText}</strong></span>
                    {recoveryStatusText && <span><strong>{recoveryStatusText}</strong></span>}
                    <span>{qualificationStatusText}</span>
                    <span>
                        Rank 1: <strong>{rank1Digit ?? '–'}</strong>
                        {' · '}Rank 2: <strong>{rank2Digit ?? '–'}</strong>
                        {' · '}Rank 3: <strong>{rank3Digit ?? '–'}</strong>
                        {' · '}Rank 4: <strong>{rank4Digit ?? '–'}</strong>
                    </span>
                    <span>
                        Gaps: {evaluation ? `${evaluation.gap1To2.toFixed(2)} / ${evaluation.gap2To3.toFixed(2)} / ${evaluation.gap3To4.toFixed(2)} pp` : '—'}
                    </span>
                    <span>
                        Side: <strong>{side === 'over' ? 'Strong Over' : side === 'under' ? 'Strong Under' : '— (not qualified)'}</strong>
                    </span>
                </div>
            </CollapsibleCard>

            <MatchesToolFold title='O/U Analysis' subtitle={`Barrier ${effectiveBarrier === null ? '— (not qualified)' : effectiveBarrier}`}>
                {ouItems.length ? <LiveStrip items={ouItems} /> : <Text size='xs' color='less-prominent'>Waiting for market data...</Text>}
            </MatchesToolFold>

            <OverUnderBarrierHistogramCard
                sections={[
                    { key: 'over', label: 'OVER', barrier: config.oupOverBarrier },
                    { key: 'under', label: 'UNDER', barrier: config.oupUnderBarrier },
                ]}
                distribution={distribution}
                tickCount={tickCount}
                persistenceKey='digit_trading_lab_histogram_open.advanced_over_under_pro'
            />

            <MatchesToolFold title='Live Digit Distribution' subtitle={`${distribution.sampleSize} of ${tickCount} ticks`}>
                <div className='dtl__matches-digit-grid'>
                    {distribution.percentages.map((percentage, digit) => (
                        <div key={digit} className='dtl__matches-digit-cell'>
                            {latestDigit === digit && (
                                <Icon
                                    key={`latest-${distribution.revision}`}
                                    icon='IcChevronDown'
                                    className='dtl__matches-digit-pointer'
                                    aria-label={`Latest digit ${digit}`}
                                />
                            )}
                            <div
                                className={classNames(
                                    'dtl__matches-digit',
                                    `dtl__matches-digit--rank-${distributionRankByDigit.get(digit) || 10}`,
                                    { 'dtl__matches-digit--latest': latestDigit === digit },
                                )}
                            >
                                <span className='dtl__matches-digit-value'>{digit}</span>
                                <span className='dtl__matches-digit-percent'>{percentage.toFixed(1)}%</span>
                            </div>
                        </div>
                    ))}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Most Appearing (Ranks 1–4)' defaultOpen={false}>
                <div className='dtl__matches-rank-row'>
                    {rankedMost.map(item => <MatchesRankCard key={item.value} label={item.label} digit={item.resolved?.digit ?? null} percentage={item.resolved?.percentage ?? null} />)}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Least Appearing' defaultOpen={false}>
                <div className='dtl__matches-rank-row'>
                    {rankedLeast.map(item => <MatchesRankCard key={item.value} label={item.label} digit={item.resolved?.digit ?? null} percentage={item.resolved?.percentage ?? null} />)}
                </div>
            </MatchesToolFold>

            <MatchesToolFold title='Auto Scanner' subtitle={scannerStatus === 'loading' ? 'Loading market history' : scannerStatus === 'scanning' ? 'Live scan active' : 'Off'}>
                <div className='dtl__matches-scanner-toggles'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.oupScannerEnabled}
                            onChange={event => onConfigChange({
                                oupScannerEnabled: event.target.checked,
                                ...(!event.target.checked ? { oupScannerAutoExecute: false } : {}),
                            })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Scan eligible markets</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.oupScannerAutoExecute}
                            onChange={event => onConfigChange({
                                oupScannerAutoExecute: event.target.checked,
                                ...(event.target.checked ? { oupScannerEnabled: true } : {}),
                            })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Executor</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.oupRiskFullRecovery}
                            onChange={event => onConfigChange({ oupRiskFullRecovery: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Risk Full Recovery</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.oupIgnoreLosingMarket}
                            onChange={event => onConfigChange({ oupIgnoreLosingMarket: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Ignore Losing Market</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.oupOppositeRecovery}
                            onChange={event => onConfigChange({ oupOppositeRecovery: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Opposite Recovery</span>
                    </label>
                </div>
                {config.oupRiskFullRecovery && (
                    <div className='dtl__matches-scanner-controls'>
                        <DropdownField
                            label='Recovery Money Management'
                            hint='Applied to every next trade while PnL is negative'
                            value={config.oupRiskFullRecoveryMmType}
                            options={[
                                { value: 'none', label: 'None (base stake)' },
                                { value: 'martingale', label: 'Martingale (X)' },
                                { value: 'add', label: 'Add Fixed (+X)' },
                                { value: 'percentage', label: 'Percentage of Balance (X%)' },
                                { value: 'compound_loss', label: 'Compound Loss + Stake' },
                            ]}
                            onChange={value => onConfigChange({
                                oupRiskFullRecoveryMmType: value as 'none' | 'martingale' | 'add' | 'percentage' | 'compound_loss',
                                ...(value === 'martingale' ? { oupRiskFullRecoveryMmParam: 1.3 } : {}),
                                ...(value === 'add' ? { oupRiskFullRecoveryMmParam: 1 } : {}),
                                ...(value === 'percentage' ? { oupRiskFullRecoveryMmParam: 10 } : {}),
                            })}
                        />
                        {config.oupRiskFullRecoveryMmType !== 'none' && config.oupRiskFullRecoveryMmType !== 'compound_loss' && (
                            <NumberField
                                label={
                                    config.oupRiskFullRecoveryMmType === 'martingale' ? 'Multiplier (X)'
                                    : config.oupRiskFullRecoveryMmType === 'add' ? 'Add Amount ($)'
                                    : 'Percentage (%)'
                                }
                                hint={
                                    config.oupRiskFullRecoveryMmType === 'martingale' ? 'Base stake multiplied by X'
                                    : config.oupRiskFullRecoveryMmType === 'add' ? 'Amount added to base stake'
                                    : 'X% of current balance'
                                }
                                value={config.oupRiskFullRecoveryMmParam}
                                onChange={value => onConfigChange({ oupRiskFullRecoveryMmParam: Math.max(0.01, value) })}
                                min={0.01}
                                step={config.oupRiskFullRecoveryMmType === 'percentage' ? 0.1 : 0.1}
                                suffix={
                                    config.oupRiskFullRecoveryMmType === 'percentage' ? '%' : ''
                                }
                            />
                        )}
                    </div>
                )}
                {config.oupIgnoreLosingMarket && (
                    <div className='dtl__matches-scanner-controls'>
                        <DropdownField
                            label='Block Trigger Mode'
                            hint='Normal: block after Risk Full Recovery activates. Aggressive: block on any cycle-ending loss.'
                            value={config.oupIgnoreLosingMarketMode}
                            options={[
                                { value: 'normal', label: 'Normal (recovery-led only)' },
                                { value: 'aggressive', label: 'Aggressive (any loss)' },
                            ]}
                            onChange={value => onConfigChange({
                                oupIgnoreLosingMarketMode: value as 'normal' | 'aggressive',
                            })}
                        />
                        <NumberField
                            label='Block Cycles'
                            hint='Number of complete cycles to block the market before it becomes eligible again.'
                            value={config.oupIgnoreLosingMarketCycles}
                            onChange={value => onConfigChange({
                                oupIgnoreLosingMarketCycles: Math.max(1, Math.round(value)),
                            })}
                            min={1}
                            step={1}
                            suffix='cycles'
                        />
                    </div>
                )}
                {config.oupOppositeRecovery && (
                    <div className='dtl__matches-scanner-controls'>
                        <NumberField
                            label='Consecutive Losses Threshold'
                            hint='After this many back-to-back losses, the bot flips direction and uses the reverse barriers below. Default 2 (editable).'
                            value={config.oupOppositeRecoveryThreshold}
                            onChange={value => onConfigChange({
                                oupOppositeRecoveryThreshold: Math.max(1, Math.round(value)),
                            })}
                            min={1}
                            step={1}
                            suffix='losses'
                        />
                        <NumberField
                            label='Over → Under Reverse Barrier'
                            hint='When trading Over and the threshold is hit, switch to Under at this barrier digit. Default 4 (editable).'
                            value={config.oupOppositeRecoveryOverBarrier}
                            onChange={value => onConfigChange({
                                oupOppositeRecoveryOverBarrier: Math.min(9, Math.max(0, Math.round(value))),
                            })}
                            min={0}
                            max={9}
                            step={1}
                            suffix='digit'
                        />
                        <NumberField
                            label='Under → Over Reverse Barrier'
                            hint='When trading Under and the threshold is hit, switch to Over at this barrier digit. Default 5 (editable).'
                            value={config.oupOppositeRecoveryUnderBarrier}
                            onChange={value => onConfigChange({
                                oupOppositeRecoveryUnderBarrier: Math.min(9, Math.max(0, Math.round(value))),
                            })}
                            min={0}
                            max={9}
                            step={1}
                            suffix='digit'
                        />
                        <NumberField
                            label='Max Opposite Recovery Trades'
                            hint='Maximum number of opposite recovery trades before stopping. Default 2 (editable).'
                            value={config.oupOppositeRecoveryMaxTrades}
                            onChange={value => onConfigChange({
                                oupOppositeRecoveryMaxTrades: Math.max(1, Math.round(value)),
                            })}
                            min={1}
                            step={1}
                            suffix='trades'
                        />
                    </div>
                )}
                <div className='dtl__matches-scanner-controls'>
                    <NumberField
                        label='Maximum Adjacent Gap'
                        hint='Inclusive percentage-point gap (R1→R2, R2→R3, R3→R4)'
                        value={config.oupMaximumGap}
                        onChange={value => onConfigChange({ oupMaximumGap: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                    <DropdownField
                        label='Direction Filter'
                        hint='Restrict arming to one qualified side (or Both)'
                        value={config.oupDirection}
                        options={OUP_DIRECTION_OPTIONS}
                        onChange={value => onConfigChange({ oupDirection: value as 'over' | 'under' | 'both' })}
                    />
                </div>
                <div className='dtl__matches-results' aria-live='polite'>
                    {!config.oupScannerEnabled && <Text size='xs' color='less-prominent'>Enable scanning to compare supported markets continuously.</Text>}
                    {config.oupScannerEnabled && !scannerResults.length && (
                        <Text size='xs' color='less-prominent'>{scannerStatus === 'loading' ? 'Loading independent market histories...' : 'No market has a complete comparison yet. Scanning continues.'}</Text>
                    )}
                    {scannerResults.map(result => {
                        const isSelected = result.symbol === selectedMarketSymbol;
                        const blockedRemaining = ignoredMarkets[result.symbol];
                        const isBlocked = blockedRemaining !== undefined;
                        // ARMED vs SELECTED distinction (user-requested):
                        // A market shows 'Armed' ONLY when it is currently
                        // selected AND the bot's run loop is active AND
                        // the market is STILL qualified (gaps within the
                        // configured tolerance, direction matches, and not
                        // blocked by Ignore Losing Market). When the
                        // selected market drifts outside the qualification
                        // AND no replacement exists, the live-drift block
                        // and the auto-execute effect KEEP the UI selection
                        // (so the user continues to see the market's data)
                        // but clear the execution-trigger refs. In that
                        // state, the market is NOT armed for execution —
                        // only a qualified market can be armed. So the
                        // badge must show 'Selected' (not 'Armed') to
                        // reflect the actual execution eligibility. When
                        // the market re-qualifies (gaps come back within
                        // the tolerance) the badge flips back to 'Armed'
                        // because result.qualified becomes true again.
                        const isStillQualified = result.qualified && !isBlocked;
                        const isArmed = isSelected && isRunning && isStillQualified;
                        return (
                            <button
                                type='button'
                                key={result.symbol}
                                className={classNames('dtl__matches-result', {
                                    'dtl__matches-result--qualified': isStillQualified,
                                    'dtl__matches-result--selected': isSelected,
                                })}
                                aria-pressed={isSelected}
                                disabled={isRunning}
                                onClick={event => {
                                    event.currentTarget.blur();
                                    onSelectScannerMarket(result);
                                }}
                            >
                                <span className='dtl__matches-result-market'>{result.displayName}</span>
                                <span>Side: {result.side === 'over' ? 'Strong Over' : result.side === 'under' ? 'Strong Under' : '—'}</span>
                                <span>R1: {result.rank1.digit} · {result.rank1.percentage.toFixed(1)}%</span>
                                <span>R2: {result.rank2.digit} · {result.rank2.percentage.toFixed(1)}%</span>
                                <span>R3: {result.rank3.digit} · {result.rank3.percentage.toFixed(1)}%</span>
                                <span>R4: {result.rank4.digit} · {result.rank4.percentage.toFixed(1)}%</span>
                                <span className='dtl__matches-result-gap'>
                                    Gaps {result.gap1To2.toFixed(2)} / {result.gap2To3.toFixed(2)} / {result.gap3To4.toFixed(2)} pp
                                </span>
                                <span className='dtl__matches-result-state'>
                                    {isBlocked
                                        ? `Blocked — ${blockedRemaining} cycle${blockedRemaining === 1 ? '' : 's'} left`
                                        : isArmed
                                            ? 'Armed'
                                            : isSelected
                                                ? 'Selected'
                                                : result.qualified
                                                    ? `Qualified — Strong ${result.side === 'over' ? 'Over' : 'Under'}`
                                                    : 'Watching'}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </MatchesToolFold>

            <MatchesToolFold
                title='Markets to Monitor'
                subtitle={`${MATCHES_MARKET_GROUP_OPTIONS.filter(option => config.oupScannerMarketGroups[option.value] !== false).length} of ${MATCHES_MARKET_GROUP_OPTIONS.length} categories selected`}
                defaultOpen={false}
            >
                <div className='dtl__matches-category-grid'>
                    {MATCHES_MARKET_GROUP_OPTIONS.map(option => {
                        const checked = config.oupScannerMarketGroups[option.value] !== false;
                        return (
                            <MatchesMarketGroupSelector
                                key={option.value}
                                label={option.label}
                                enabled={checked}
                                markets={marketsByGroup[option.value] || []}
                                marketSelections={config.oupScannerMarkets}
                                disabled={isRunning}
                                onEnabledChange={enabled => updateMarketGroup(option.value, enabled)}
                                onMarketChange={updateScannerMarket}
                            />
                        );
                    })}
                </div>
            </MatchesToolFold>
        </>
    );
};

const MatchesMarketGroupSelector = ({
    label,
    enabled,
    markets,
    marketSelections,
    disabled,
    onEnabledChange,
    onMarketChange,
    duration,
    durationDisabled,
    onDurationChange,
}: {
    label: string;
    enabled: boolean;
    markets: { symbol: string; display_name: string }[];
    marketSelections: Record<string, boolean>;
    disabled: boolean;
    onEnabledChange: (enabled: boolean) => void;
    onMarketChange: (symbol: string, enabled: boolean) => void;
    duration?: number;
    durationDisabled?: boolean;
    onDurationChange?: (duration: number) => void;
}) => {
    const [open, setOpen] = useState(false);
    const selectedCount = markets.filter(market => marketSelections[market.symbol] !== false).length;
    const disclosureId = `matches-markets-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

    return (
        <section className={classNames('dtl__matches-market-group', {
            'dtl__matches-market-group--checked': enabled,
        })}>
            <div className='dtl__matches-market-group-header'>
                <label className='dtl__matches-category'>
                    <input
                        type='checkbox'
                        checked={enabled}
                        disabled={disabled}
                        onChange={event => onEnabledChange(event.target.checked)}
                    />
                    <span>
                        <span className='dtl__matches-market-group-label'>{label}</span>
                        <span className='dtl__matches-market-group-count'>
                            {markets.length ? `${selectedCount} of ${markets.length} markets selected` : 'No supported markets available'}
                        </span>
                    </span>
                </label>
                {duration !== undefined && onDurationChange && (
                    <label className='dtl__over-under-duration'>
                        <span>Auto duration</span>
                        <input
                            type='number'
                            min={1}
                            max={10}
                            step={1}
                            value={duration}
                            disabled={durationDisabled ?? disabled}
                            onChange={event =>
                                onDurationChange(Math.min(10, Math.max(1, Math.round(Number(event.target.value) || 1))))
                            }
                        />
                        <span>ticks</span>
                    </label>
                )}
                <button
                    type='button'
                    className='dtl__matches-market-group-toggle'
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
                    aria-expanded={open}
                    aria-controls={disclosureId}
                    onClick={() => setOpen(value => !value)}
                >
                    <Icon icon='IcChevronDown' className={classNames('dtl__matches-fold-chevron', {
                        'dtl__matches-fold-chevron--open': open,
                    })} />
                </button>
            </div>
            {open && (
                <div id={disclosureId} className='dtl__matches-market-list' role='group' aria-label={`${label} markets`}>
                    {markets.map(market => {
                        const selected = marketSelections[market.symbol] !== false;
                        return (
                            <label key={market.symbol} className='dtl__matches-market-option'>
                                <input
                                    type='checkbox'
                                    checked={selected}
                                    disabled={disabled || !enabled}
                                    onChange={event => onMarketChange(market.symbol, event.target.checked)}
                                />
                                <span>{market.display_name}</span>
                            </label>
                        );
                    })}
                </div>
            )}
        </section>
    );
};

const MatchesRankCard = ({ label, digit, percentage }: { label: string; digit: number | null; percentage: number | null;
}) => (
    <div className='dtl__matches-rank-card'>
        <span className='dtl__matches-rank-label'>{label}</span>
        <span className='dtl__matches-rank-digit'>{digit ?? '–'}</span>
        <span className='dtl__matches-rank-percent'>{percentage === null ? 'Waiting' : `${percentage.toFixed(1)}%`}</span>
    </div>
);

// --------------- Matches/Differs Panel (unchanged) ---------------
const OverUnderToolWorkspace = ({
    config,
    tickCount,
    digits,
    streamLatestDigit,
    streamSymbol,
    markets,
    marketMetadataRevision,
    scannerResults,
    scannerStatus,
    selectedScannerSnapshot,
    lockedResult,
    overrideKey,
    automationPhase,
    isRunning,
    startStopControls,
    onConfigChange,
    onSelectScannerResult,
}: {
    config: ContractTypeConfig;
    tickCount: number;
    digits: number[];
    streamLatestDigit: number | null;
    streamSymbol?: string;
    markets: { symbol: string; display_name: string }[];
    marketMetadataRevision: number;
    scannerResults: OverUnderScannerResult[];
    scannerStatus: 'idle' | 'loading' | 'scanning';
    selectedScannerSnapshot: OverUnderScannerSelection | null;
    lockedResult: OverUnderScannerResult | null;
    overrideKey: string | null;
    automationPhase: OverUnderAutomationState['phase'];
    isRunning: boolean;
    startStopControls: React.ReactNode;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    onSelectScannerResult: (result: OverUnderScannerResult) => void;
}) => {
    const manualDigits = useMemo(() => digits.slice(-tickCount), [digits, tickCount]);
    const useScannerSnapshot = config.overUnderAutoScan && Boolean(selectedScannerSnapshot);
    const distribution = useMemo(
        () =>
            useScannerSnapshot && selectedScannerSnapshot
                ? selectedScannerSnapshot.snapshot
                : createOverUnderDistribution(manualDigits, tickCount, manualDigits.length, Date.now(), true),
        [manualDigits, selectedScannerSnapshot, tickCount, useScannerSnapshot]
    );
    const latestDigit = useScannerSnapshot
        ? (selectedScannerSnapshot?.lastDigit ?? null)
        : (streamLatestDigit ?? manualDigits[manualDigits.length - 1] ?? null);
    const selectedName = useScannerSnapshot
        ? selectedScannerSnapshot?.displayName
        : markets.find(market => market.symbol === streamSymbol)?.display_name || streamSymbol || 'Selected market';
    const qualification = evaluateOverUnderQualification(distribution);
    const marketsByGroup = useMemo(() => {
        void marketMetadataRevision;
        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const grouped = Object.fromEntries(MATCHES_MARKET_GROUP_OPTIONS.map(option => [option.value, []])) as Record<
            string,
            { symbol: string; display_name: string }[]
        >;
        markets.forEach(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol);
            if (!metadata) return;
            const group = getOverUnderMarketGroup(metadata);
            if (grouped[group]) grouped[group].push(market);
        });
        Object.values(grouped).forEach(groupMarkets =>
            groupMarkets.sort((left, right) => left.display_name.localeCompare(right.display_name))
        );
        return grouped;
    }, [marketMetadataRevision, markets]);
    const updateGroup = (group: string, enabled: boolean) =>
        onConfigChange({
            overUnderMarketGroups: { ...config.overUnderMarketGroups, [group]: enabled },
        });
    const updateMarket = (symbol: string, enabled: boolean) =>
        onConfigChange({
            overUnderMarkets: { ...config.overUnderMarkets, [symbol]: enabled },
        });
    const updateDuration = (group: string, duration: number) =>
        onConfigChange({
            overUnderAutoDurations: normalizeOverUnderAutoDurations({
                ...config.overUnderAutoDurations,
                [group]: duration,
            }),
        });
    const selectedResult =
        lockedResult ||
        scannerResults.find(result => getOverUnderResultKey(result) === overrideKey) ||
        scannerResults[0];

    return (
        <>
            <CollapsibleCard
                title='Over / Under Analysis'
                subtitle={`${selectedName || 'Selected market'} · ${distribution.sampleSize} of ${tickCount} ticks`}
            >
                <div className='dtl__over-under-analysis-grid'>
                    <div
                        className={classNames('dtl__over-under-analysis-side', {
                            'dtl__over-under-analysis-side--qualified': qualification?.baseOver,
                        })}
                    >
                        <Text size='s' weight='bold' color='prominent'>
                            Over
                        </Text>
                        <span>Digits 0–3 ≤ 9.6%</span>
                        <strong>{qualification?.baseOver ? 'Qualified' : 'Not qualified'}</strong>
                        <span>Score {qualification ? `${qualification.overBaseScore.toFixed(2)}%` : '—'}</span>
                        <span>Current trigger {qualification?.baseOver ? qualification.baseOverTrigger : '—'}</span>
                    </div>
                    <div
                        className={classNames('dtl__over-under-analysis-side', {
                            'dtl__over-under-analysis-side--qualified': qualification?.baseUnder,
                        })}
                    >
                        <Text size='s' weight='bold' color='prominent'>
                            Under
                        </Text>
                        <span>Digits 6–9 ≤ 9.6%</span>
                        <strong>{qualification?.baseUnder ? 'Qualified' : 'Not qualified'}</strong>
                        <span>Score {qualification ? `${qualification.underBaseScore.toFixed(2)}%` : '—'}</span>
                        <span>Current trigger {qualification?.baseUnder ? qualification.baseUnderTrigger : '—'}</span>
                    </div>
                </div>
                {(lockedResult || isRunning) && (
                    <div className='dtl__over-under-state' role='status'>
                        <span>
                            {lockedResult
                                ? `Locked: ${lockedResult.displayName} · ${lockedResult.side.toUpperCase()}`
                                : 'No active market lock'}
                        </span>
                        <span>{automationPhase.replace(/_/g, ' ')}</span>
                    </div>
                )}
            </CollapsibleCard>

            <CollapsibleCard
                title='Live Digit Distribution'
                subtitle={`${distribution.sampleSize} of ${tickCount} ticks`}
            >
                <OverUnderDigitDistribution distribution={distribution} latestDigit={latestDigit} />
            </CollapsibleCard>

            <OverUnderToolHistogramCard
                distribution={distribution}
                tickCount={tickCount}
                autoPurchase={Boolean(config.overUnderAutoPurchase)}
                manualBarrier={config.overUnderManualBarrier}
                manualPrediction={
                    config.prediction === 'under'
                        ? 'under'
                        : config.prediction === 'over'
                            ? 'over'
                            : null
                }
                enabledAutoBarriers={config.overUnderAutoBarriers}
                lockedEligibleBarriers={lockedResult?.eligibleBarriers}
                persistenceKey='digit_trading_lab_histogram_open.over_under_tool'
            />

            {startStopControls}

            <CollapsibleCard
                title='Auto Market Scan'
                subtitle={config.overUnderAutoScan ? 'Continuous scanning active' : 'Scanning is off'}
            >
                <div className='dtl__over-under-toggle-row'>
                    <label className='dtl__strategy-auto-toggle'>
                        <input
                            type='checkbox'
                            checked={config.overUnderAutoScan}
                            disabled={config.overUnderAutoPurchase}
                            onChange={event => onConfigChange({ overUnderAutoScan: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Scan</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle'>
                        <input
                            type='checkbox'
                            checked={config.overUnderAutoPurchase}
                            onChange={event =>
                                onConfigChange({
                                    overUnderAutoPurchase: event.target.checked,
                                    ...(event.target.checked ? { overUnderAutoScan: true } : {}),
                                })
                            }
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Purchase</span>
                    </label>
                    <DropdownField
                        label='Scanner Side'
                        value={config.overUnderScannerScope}
                        options={[
                            { value: 'over', label: 'Over' },
                            { value: 'under', label: 'Under' },
                            { value: 'both', label: 'Both' },
                        ]}
                        onChange={value =>
                            onConfigChange({
                                overUnderScannerScope: value as ContractTypeConfig['overUnderScannerScope'],
                            })
                        }
                    />
                </div>
                {config.overUnderAutoScan && (
                    <>
                        <div className='dtl__over-under-results' aria-live='polite'>
                            {scannerResults.map(result => {
                                const key = getOverUnderResultKey(result);
                                const isOverride = overrideKey === key;
                                const isLocked = Boolean(lockedResult && getOverUnderResultKey(lockedResult) === key);
                                return (
                                    <button
                                        type='button'
                                        key={key}
                                        className={classNames('dtl__over-under-result', {
                                            'dtl__over-under-result--selected': Boolean(
                                                selectedResult && getOverUnderResultKey(selectedResult) === key
                                            ),
                                            'dtl__over-under-result--near': result.isNear,
                                        })}
                                        disabled={config.overUnderAutoPurchase}
                                        onClick={() => onSelectScannerResult(result)}
                                    >
                                        <span className='dtl__over-under-result-rank'>#{result.rank}</span>
                                        <span className='dtl__over-under-result-market'>
                                            <strong>{result.displayName}</strong>
                                            <small>{result.symbol}</small>
                                        </span>
                                        <span
                                            className={`dtl__over-under-result-side dtl__over-under-result-side--${result.side}`}
                                        >
                                            {result.side.toUpperCase()}
                                        </span>
                                        <span>Digits {result.watchedDigits.join(', ')}</span>
                                        <span>
                                            {result.watchedPercentages.map(value => `${value.toFixed(2)}%`).join(' · ')}
                                        </span>
                                        <span>Score {result.score.toFixed(2)}%</span>
                                        <span>
                                            {result.label === 'Qualified'
                                                ? result.eligibleBarriers.map(item => item.replace('_', ' ')).join(', ')
                                                : result.label}
                                        </span>
                                        {isOverride && <span className='dtl__over-under-badge'>Override</span>}
                                        {isLocked && <span className='dtl__over-under-badge'>Locked</span>}
                                        {result.qualifiedSides?.length === 2 && <span className='dtl__over-under-badge'>Over + Under Qualified</span>}
                                        {result.label === 'Near Qualifying' && <span className='dtl__over-under-badge dtl__over-under-badge--near'>Near</span>}
                                        {result.label === 'Monitoring' && <span className='dtl__over-under-badge dtl__over-under-badge--monitoring'>Monitor</span>}
                                    </button>
                                );
                            })}
                            {!scannerResults.length && (
                                <Text size='xs' color='less-prominent'>
                                    {scannerStatus === 'loading'
                                        ? 'Loading complete market histories…'
                                        : 'Scanning for qualified Over/Under opportunities…'}
                                </Text>
                            )}
                        </div>
                        <MatchesToolFold
                            title='Market Categories'
                            subtitle={`${MATCHES_MARKET_GROUP_OPTIONS.filter(option => config.overUnderMarketGroups[option.value] !== false).length} of ${MATCHES_MARKET_GROUP_OPTIONS.length} categories selected`}
                        >
                            <div className='dtl__matches-category-grid'>
                                {MATCHES_MARKET_GROUP_OPTIONS.map(option => (
                                    <MatchesMarketGroupSelector
                                        key={option.value}
                                        label={option.label}
                                        enabled={config.overUnderMarketGroups[option.value] !== false}
                                        markets={marketsByGroup[option.value] || []}
                                        marketSelections={config.overUnderMarkets}
                                        disabled={isRunning && config.overUnderAutoPurchase}
                                        duration={config.overUnderAutoDurations[option.value] ?? 1}
                                        durationDisabled={false}
                                        onEnabledChange={enabled => updateGroup(option.value, enabled)}
                                        onMarketChange={updateMarket}
                                        onDurationChange={duration => updateDuration(option.value, duration)}
                                    />
                                ))}
                            </div>
                        </MatchesToolFold>
                    </>
                )}
            </CollapsibleCard>

            <CollapsibleCard
                title='Over / Under Trading Configuration'
                subtitle={config.overUnderAutoPurchase ? 'Automated barriers' : 'Manual contract selection'}
            >
                <div className='dtl__over-under-config'>
                    <div>
                        <Text size='xs' weight='bold' color='less-prominent'>
                            {config.overUnderAutoPurchase ? 'MANUAL TRADING (suppressed — auto purchase is on)' : 'MANUAL TRADING'}
                        </Text>
                        <div className='dtl__prediction-group'>
                            {(['over', 'under'] as OverUnderToolSide[]).map(side => {
                                const isManualActive = !config.overUnderAutoPurchase && config.prediction === side;
                                return (
                                    <button
                                        type='button'
                                        key={side}
                                        className={classNames('dtl__prediction-btn', {
                                            'dtl__prediction-btn--over-active': isManualActive && side === 'over',
                                            'dtl__prediction-btn--under-active': isManualActive && side === 'under',
                                            'dtl__prediction-btn--auto-suppressed': config.overUnderAutoPurchase,
                                        })}
                                        disabled={config.overUnderAutoPurchase}
                                        aria-pressed={isManualActive}
                                        onClick={() => onConfigChange({ prediction: side })}
                                    >
                                        {side === 'over' ? 'Over' : 'Under'}
                                    </button>
                                );
                            })}
                        </div>
                        <NumberField
                            label='Manual Barrier'
                            value={config.overUnderManualBarrier}
                            onChange={value =>
                                onConfigChange({ overUnderManualBarrier: Math.min(9, Math.max(0, Math.round(value))) })
                            }
                            min={0}
                            max={9}
                            step={1}
                        />
                    </div>
                    <div>
                        <Text size='xs' weight='bold' color='less-prominent'>
                            AUTO PURCHASE BARRIERS
                        </Text>
                        <OverUnderBarrierSelector
                            selection={config.overUnderAutoBarriers}
                            onChange={overUnderAutoBarriers => onConfigChange({ overUnderAutoBarriers })}
                        />
                    </div>
                </div>
            </CollapsibleCard>
        </>
    );
};

// --------------- Even/Odd Tool Workspace ---------------
const EvenOddToolWorkspace = ({
    config,
    tickCount,
    digits,
    streamLatestDigit,
    streamSymbol,
    markets,
    marketMetadataRevision,
    scannerResults,
    scannerStatus,
    selectedScannerSnapshot,
    lockedResult,
    overrideKey,
    automationPhase,
    isRunning,
    startStopControls,
    onConfigChange,
    onSelectScannerResult,
}: {
    config: ContractTypeConfig;
    tickCount: number;
    digits: number[];
    streamLatestDigit: number | null;
    streamSymbol?: string;
    markets: { symbol: string; display_name: string }[];
    marketMetadataRevision: number;
    scannerResults: EvenOddScannerResult[];
    scannerStatus: 'idle' | 'loading' | 'scanning';
    selectedScannerSnapshot: EvenOddScannerSelection | null;
    lockedResult: EvenOddScannerResult | null;
    overrideKey: string | null;
    automationPhase: EvenOddAutomationState['phase'];
    isRunning: boolean;
    startStopControls: React.ReactNode;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    onSelectScannerResult: (result: EvenOddScannerResult) => void;
}) => {
    const manualDigits = useMemo(() => digits.slice(-tickCount), [digits, tickCount]);
    const useScannerSnapshot = config.evenOddAutoScan && Boolean(selectedScannerSnapshot);
    const distribution = useMemo(
        () =>
            useScannerSnapshot && selectedScannerSnapshot
                ? selectedScannerSnapshot.snapshot
                : createEvenOddDistribution(manualDigits, tickCount, manualDigits.length, Date.now(), true),
        [manualDigits, selectedScannerSnapshot, tickCount, useScannerSnapshot]
    );
    const latestDigit = useScannerSnapshot
        ? (selectedScannerSnapshot?.lastDigit ?? null)
        : (streamLatestDigit ?? manualDigits[manualDigits.length - 1] ?? null);
    const selectedName = useScannerSnapshot
        ? selectedScannerSnapshot?.displayName
        : markets.find(market => market.symbol === streamSymbol)?.display_name || streamSymbol || 'Selected market';
    const qualification = evaluateEvenOddQualification(distribution);
    // ── Even/Odd parity analysis from the same distribution ──
    const evenOddParity = useMemo(() => {
        const counts = distribution.counts;
        const evenCount = counts[0] + counts[2] + counts[4] + counts[6] + counts[8];
        const oddCount = counts[1] + counts[3] + counts[5] + counts[7] + counts[9];
        const total = evenCount + oddCount || 1;
        const evenPct = (evenCount / total) * 100;
        const oddPct = (oddCount / total) * 100;
        // Resolve the last 10 digits for the E/O strip
        const last10Source = useScannerSnapshot
            ? (selectedScannerSnapshot?.lastDigits ?? [])
            : manualDigits;
        const last10 = last10Source.slice(-10);
        const strip: { letter: string; type: string }[] = last10.map(d =>
            EVEN_DIGITS.includes(d) ? { letter: 'E', type: 'even' } : { letter: 'O', type: 'odd' }
        );
        return { evenCount, oddCount, evenPct, oddPct, strip };
    }, [distribution, manualDigits, selectedScannerSnapshot, useScannerSnapshot]);
    const marketsByGroup = useMemo(() => {
        void marketMetadataRevision;
        const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
        const grouped = Object.fromEntries(MATCHES_MARKET_GROUP_OPTIONS.map(option => [option.value, []])) as Record<
            string,
            { symbol: string; display_name: string }[]
        >;
        markets.forEach(market => {
            const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol);
            if (!metadata) return;
            const group = getEvenOddMarketGroup(metadata);
            if (grouped[group]) grouped[group].push(market);
        });
        Object.values(grouped).forEach(groupMarkets =>
            groupMarkets.sort((left, right) => left.display_name.localeCompare(right.display_name))
        );
        return grouped;
    }, [marketMetadataRevision, markets]);
    const updateGroup = (group: string, enabled: boolean) =>
        onConfigChange({
            evenOddMarketGroups: { ...config.evenOddMarketGroups, [group]: enabled },
        });
    const updateMarket = (symbol: string, enabled: boolean) =>
        onConfigChange({
            evenOddMarkets: { ...config.evenOddMarkets, [symbol]: enabled },
        });
    const updateDuration = (group: string, duration: number) =>
        onConfigChange({
            evenOddAutoDurations: normalizeEvenOddAutoDurations({
                ...config.evenOddAutoDurations,
                [group]: duration,
            }),
        });
    const selectedResult =
        lockedResult ||
        scannerResults.find(result => `${result.symbol}:${result.side}` === overrideKey) ||
        scannerResults[0];

    return (
        <>
            <CollapsibleCard
                title='Even / Odd Analysis'
                subtitle={`${selectedName || 'Selected market'} · ${distribution.sampleSize} of ${tickCount} ticks`}
            >
                {evenOddParity.strip.length > 0 && (
                    <>
                        <LiveStrip items={evenOddParity.strip} />
                        <CompetitionBar leftLabel='Even' rightLabel='Odd' leftPct={evenOddParity.evenPct} rightPct={evenOddParity.oddPct} leftColor='#22c55e' rightColor='#f87171' />
                    </>
                )}
                <div className='dtl__over-under-analysis-grid'>
                    <div
                        className={classNames('dtl__over-under-analysis-side', {
                            'dtl__over-under-analysis-side--qualified': qualification?.evenQualified,
                        })}
                    >
                        <Text size='s' weight='bold' color='prominent'>
                            Even
                        </Text>
                        <span>Digits 0, 2, 4, 6, 8</span>
                        <strong>{qualification?.evenQualified ? 'Qualified' : 'Not qualified'}</strong>
                        <span>Tier {qualification?.evenAutoEligible ? (qualification.tier?.startsWith('E') ? qualification.tier : '—') : '—'}</span>
                    </div>
                    <div
                        className={classNames('dtl__over-under-analysis-side', {
                            'dtl__over-under-analysis-side--qualified': qualification?.oddQualified,
                        })}
                    >
                        <Text size='s' weight='bold' color='prominent'>
                            Odd
                        </Text>
                        <span>Digits 1, 3, 5, 7, 9</span>
                        <strong>{qualification?.oddQualified ? 'Qualified' : 'Not qualified'}</strong>
                        <span>Tier {qualification?.oddAutoEligible ? (qualification.tier?.startsWith('O') ? qualification.tier : '—') : '—'}</span>
                    </div>
                </div>
                {(lockedResult || isRunning) && (
                    <div className='dtl__over-under-state' role='status'>
                        <span>
                            {lockedResult
                                ? `Locked: ${lockedResult.displayName} · ${lockedResult.side.toUpperCase()}`
                                : 'No active market lock'}
                        </span>
                        <span>{automationPhase.replace(/_/g, ' ')}</span>
                    </div>
                )}
            </CollapsibleCard>

            <CollapsibleCard
                title='Live Digit Distribution'
                subtitle={`${distribution.sampleSize} of ${tickCount} ticks`}
            >
                <EvenOddDigitDistribution distribution={distribution} latestDigit={latestDigit} scope={config.evenOddScannerScope} />
            </CollapsibleCard>

            <SnapshotHistogramCard
                variant='even-odd'
                distribution={distribution}
                tickCount={tickCount}
                persistenceKey='digit_trading_lab_histogram_open.even_odd_tool'
            />

            {startStopControls}

            <CollapsibleCard
                title='Auto Market Scan'
                subtitle={config.evenOddAutoScan ? 'Continuous scanning active' : 'Scanning is off'}
            >
                <div className='dtl__over-under-toggle-row'>
                    <label className='dtl__strategy-auto-toggle'>
                        <input
                            type='checkbox'
                            checked={config.evenOddAutoScan}
                            disabled={config.evenOddAutoPurchase}
                            onChange={event => onConfigChange({ evenOddAutoScan: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Scan</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle'>
                        <input
                            type='checkbox'
                            checked={config.evenOddAutoPurchase}
                            onChange={event =>
                                onConfigChange({
                                    evenOddAutoPurchase: event.target.checked,
                                    ...(event.target.checked ? { evenOddAutoScan: true } : {}),
                                })
                            }
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Purchase</span>
                    </label>
                    <DropdownField
                        label='Scanner Side'
                        value={config.evenOddScannerScope}
                        options={[
                            { value: 'even', label: 'Even' },
                            { value: 'odd', label: 'Odd' },
                            { value: 'both', label: 'Both' },
                        ]}
                        onChange={value =>
                            onConfigChange({
                                evenOddScannerScope: value as ContractTypeConfig['evenOddScannerScope'],
                            })
                        }
                    />
                </div>
                {config.evenOddAutoScan && (
                    <>
                        <div className='dtl__over-under-results' aria-live='polite'>
                            {scannerResults.map(result => {
                                const key = getEvenOddResultKey(result);
                                const isOverride = overrideKey === key;
                                const isLocked =
                                    lockedResult?.symbol === result.symbol && lockedResult.side === result.side;
                                return (
                                    <button
                                        type='button'
                                        key={key}
                                        className={classNames('dtl__over-under-result', {
                                            'dtl__over-under-result--selected':
                                                selectedResult?.symbol === result.symbol &&
                                                selectedResult.side === result.side,
                                            'dtl__over-under-result--near': result.isNear,
                                        })}
                                        disabled={config.evenOddAutoPurchase}
                                        onClick={() => onSelectScannerResult(result)}
                                    >
                                        <span className='dtl__over-under-result-rank'>
                                            {result.rank > 0 ? `#${result.rank}` : 'Live'}
                                        </span>
                                        <span className='dtl__over-under-result-market'>
                                            <strong>{result.displayName}</strong>
                                            <small>{result.symbol}</small>
                                        </span>
                                        <span
                                            className={`dtl__over-under-result-side dtl__over-under-result-side--${result.side}`}
                                        >
                                            {result.side.toUpperCase()}
                                        </span>
                                        <span>Digits {result.watchedDigits.join(', ')}</span>
                                        <span>
                                            {result.watchedPercentages.map(value => `${value.toFixed(2)}%`).join(' · ')}
                                        </span>
                                        <span>Score {result.score.toFixed(2)}%</span>
                                        <span>Tier {result.tier}</span>
                                        {isOverride && <span className='dtl__over-under-badge'>Override</span>}
                                        {isLocked && <span className='dtl__over-under-badge'>Locked</span>}
                                        <span className={classNames('dtl__over-under-badge', {
                                            'dtl__over-under-badge--near': result.type1Status === 'Near Qualifying',
                                            'dtl__over-under-badge--monitoring': result.type1Status === 'Monitoring',
                                        })}>
                                            Type 1 · {result.type1Status || 'Monitoring'}
                                            {result.type1Side ? ` · ${result.type1Side === 'even' ? 'Even' : 'Odd'}` : ''}
                                        </span>
                                        <span className={classNames('dtl__over-under-badge', {
                                            'dtl__over-under-badge--monitoring': result.type2Status === 'Monitoring',
                                        })}>
                                            Type 2 · {result.type2Status === 'Medium Qualified – Type 2'
                                                ? 'Medium Qualified'
                                                : result.type2Status || 'Monitoring'}
                                            {result.type2Side ? ` · ${result.type2Side === 'even' ? 'Even' : 'Odd'}` : ''}
                                        </span>
                                    </button>
                                );
                            })}
                            {!scannerResults.length && (
                                <Text size='xs' color='less-prominent'>
                                    {scannerStatus === 'loading'
                                        ? 'Loading complete market histories…'
                                        : 'Scanning for qualified Even/Odd opportunities…'}
                                </Text>
                            )}
                        </div>
                        <MatchesToolFold
                            title='Market Categories'
                            subtitle={`${MATCHES_MARKET_GROUP_OPTIONS.filter(option => config.evenOddMarketGroups[option.value] !== false).length} of ${MATCHES_MARKET_GROUP_OPTIONS.length} categories selected`}
                        >
                            <div className='dtl__matches-category-grid'>
                                {MATCHES_MARKET_GROUP_OPTIONS.map(option => (
                                    <MatchesMarketGroupSelector
                                        key={option.value}
                                        label={option.label}
                                        enabled={config.evenOddMarketGroups[option.value] !== false}
                                        markets={marketsByGroup[option.value] || []}
                                        marketSelections={config.evenOddMarkets}
                                        disabled={isRunning && config.evenOddAutoPurchase}
                                        duration={config.evenOddAutoDurations[option.value] ?? 1}
                                        durationDisabled={false}
                                        onEnabledChange={enabled => updateGroup(option.value, enabled)}
                                        onMarketChange={updateMarket}
                                        onDurationChange={duration => updateDuration(option.value, duration)}
                                    />
                                ))}
                            </div>
                        </MatchesToolFold>
                    </>
                )}
            </CollapsibleCard>

            <CollapsibleCard
                title='Even / Odd Trading Configuration'
                subtitle={config.evenOddAutoPurchase ? 'Automated selection' : 'Manual contract selection'}
            >
                <div className='dtl__over-under-config'>
                    <div>
                        <Text size='xs' weight='bold' color='less-prominent'>
                            {config.evenOddAutoPurchase ? 'MANUAL TRADING (suppressed — auto purchase is on)' : 'MANUAL TRADING'}
                        </Text>
                        <div className='dtl__prediction-group'>
                            {(['even', 'odd'] as EvenOddToolSide[]).map(side => {
                                const isManualActive = !config.evenOddAutoPurchase && config.prediction === side;
                                return (
                                    <button
                                        type='button'
                                        key={side}
                                        className={classNames('dtl__prediction-btn', {
                                            'dtl__prediction-btn--over-active': isManualActive && side === 'even',
                                            'dtl__prediction-btn--under-active': isManualActive && side === 'odd',
                                            'dtl__prediction-btn--auto-suppressed': config.evenOddAutoPurchase,
                                        })}
                                        disabled={config.evenOddAutoPurchase}
                                        aria-pressed={isManualActive}
                                        onClick={() => onConfigChange({ prediction: side })}
                                    >
                                        {side === 'even' ? 'Even' : 'Odd'}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </CollapsibleCard>
        </>
    );
};

// --------------- Matches/Differs Panel (unchanged) ---------------
const MatchesDiffersPanel = ({ quotes, decimalPlaces, tickCount, barrier }: { quotes: number[]; decimalPlaces: number | null; tickCount: number; barrier: number;
}) => {
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'matches' | 'differs' | null>(null);
    const lastProcessedRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'matches' | 'differs' | null>(null);

    const data = useMemo(() => {
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        const digits = relevant.map(q => Number(q.toFixed(dp).slice(-1)));
        let matchesCount = 0;
        const strip: { letter: string; type: string }[] = [];
        digits.forEach(d => {
            if (d === barrier) { matchesCount++; strip.push({ letter: 'M', type: 'matches' }); }
            else { strip.push({ letter: 'D', type: 'differs' }); }
        });
        const differsCount = digits.length - matchesCount;
        const total = digits.length || 1;
        return { matchesCount, differsCount, matchesPct: (matchesCount / total) * 100, differsPct: (differsCount / total) * 100, last10: strip.slice(-10), theoreticalMatches: 10, theoreticalDiffers: 90 };
    }, [quotes, decimalPlaces, tickCount, barrier]);

    useEffect(() => {
        if (!quotes.length || decimalPlaces === null) { currentTypeRef.current = null; lastProcessedRef.current = null; setConsecutiveCount(0); setCurrentType(null); return; }
        const lastQuote = quotes[quotes.length - 1];
        if (!lastQuote || lastProcessedRef.current === lastQuote) return;
        lastProcessedRef.current = lastQuote;
        const lastDigit = Number(lastQuote.toFixed(decimalPlaces ?? 2).slice(-1));
        const newType = lastDigit === barrier ? 'matches' : 'differs';
        if (newType === currentTypeRef.current) { setConsecutiveCount(prev => prev + 1); }
        else { currentTypeRef.current = newType; setCurrentType(newType); setConsecutiveCount(1); }
    }, [quotes, decimalPlaces, barrier]);

    if (!data) return <CollapsibleCard title='Matches/Differs Analysis' subtitle={`Digit: ${barrier}`}><div className='dtl__empty'><Text size='xs' color='less-prominent'>Waiting for data...</Text></div></CollapsibleCard>;
    const showCounter = consecutiveCount > 0 && currentType !== null;
    return (
        <CollapsibleCard
            title='Matches/Differs Analysis'
            subtitle={`Digit: ${barrier}`}
            headerActions={showCounter ? <ConsecutiveBadge count={consecutiveCount} type={currentType!} typeLabel={currentType === 'matches' ? 'Matches' : 'Differs'} /> : undefined}
        >
            <LiveStrip items={data.last10} />
            <CompetitionBar leftLabel='Matches' rightLabel='Differs' leftPct={data.matchesPct} rightPct={data.differsPct} leftColor='#22c55e' rightColor='#f87171' />
            <CountBoxes leftLabel='Matches' rightLabel='Differs' leftCount={data.matchesCount} rightCount={data.differsCount} leftColor='#22c55e' rightColor='#f87171' />
            <ProbComparison rows={[
                { label: `Matches ${barrier}`, theoretical: `${data.theoreticalMatches.toFixed(1)}%`, observed: `${data.matchesPct.toFixed(1)}%`, observedColor: data.matchesPct >= data.theoreticalMatches ? '#22c55e' : '#f87171' },
                { label: `Differs ${barrier}`, theoretical: `${data.theoreticalDiffers.toFixed(1)}%`, observed: `${data.differsPct.toFixed(1)}%`, observedColor: data.differsPct >= data.theoreticalDiffers ? '#22c55e' : '#f87171' },
            ]} />
        </CollapsibleCard>
    );
};

// --------------- High/Low Tick Supported Markets Panel ---------------
// Dedicated card for the High/Low Tick contract. Dynamically lists every
// market the live Deriv `contracts_for` metadata reports as supporting
// TICKHIGH / TICKLOW — never a hard-coded copy of another tool's list.
//
// Each market row shows live data from the shared WebSocket connection:
//   - Market Name / Symbol (from active_symbols metadata)
//   - Current Live Price (per-market `ticks` subscription, forget-cleaned)
//   - Connection status: LIVE / CONNECTING / OFFLINE
//
// TICKHIGH / TICKLOW contracts carry no barrier (the Deriv proposal
// schema defines `selected_tick` for them, not `barrier`), so no barrier
// is displayed anywhere on this card.
//
// Clicking a market switches the single authoritative active market via
// the existing central stream, which unsubscribes the previous market.
// The live proposal subscription for the active market rebuilds itself on
// every relevant change (symbol / direction / selected tick / duration /
// stake) with generation-based stale-response protection, so a proposal
// from the previous market or an older configuration can never overwrite
// the current card state.
//
// All state is component-local: a tick landing here only re-renders this
// card (throttled), never the whole Trading Lab.
type HighLowTickLivePrice = { quote: number; epoch: number | null };

type HighLowTickProposalInfo = {
    id: string | null;
    askPrice: number | null;
    payout: number | null;
    error: string | null;
    // When hedging is ON, store per-leg values for combined display.
    highAskPrice: number | null;
    highPayout: number | null;
    lowAskPrice: number | null;
    lowPayout: number | null;
};

const HIGH_LOW_TICK_EMPTY_PROPOSAL: HighLowTickProposalInfo = {
    id: null,
    askPrice: null,
    payout: null,
    error: null,
    highAskPrice: null,
    highPayout: null,
    lowAskPrice: null,
    lowPayout: null,
};

// ── Auto Market Trend Scanner ──
// Analyzes supported High/Low Tick markets for directional trends using
// EMA, Bollinger Bands, and candle confirmation. When ON, selects the
// strongest qualified market and switches to it. When OFF, completely
// dormant — no market scanning, no API requests, no interference.

const AutoMarketTrendScanner: React.FC<{
    config: ContractTypeConfig;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    selectedMarketSymbol: string;
    onSelectMarket: (symbol: string) => void;
    isRunning: boolean;
    startTrading: (ct: DigitContractType) => void;
    isWaitingForSettlement: boolean;
    // Refs owned by the parent — kept in sync from inside this
    // component so the parent's post-settlement hook can read the
    // latest scanner result + hedge-run count without breaking the
    // single-direction data flow. `scannerResultRef` mirrors the
    // local `selectedResult` state; the parent reads it from
    // finishHedgeSettlement to decide mid-cycle market switches.
    scannerResultRef?: React.MutableRefObject<MarketQualificationResult | null>;
}> = ({ config, onConfigChange, selectedMarketSymbol, onSelectMarket, isRunning, startTrading, isWaitingForSettlement, scannerResultRef }) => {
    const [scannerStatus, setScannerStatus] = useState<'idle' | 'scanning' | 'qualified' | 'no-qualified' | 'error'>('idle');
    const [scannerResults, setScannerResults] = useState<MarketQualificationResult[]>([]);
    const [selectedResult, setSelectedResult] = useState<MarketQualificationResult | null>(null);
    const [markets, setMarkets] = useState<{ symbol: string; display_name: string }[]>([]);
    const scanGenerationRef = useRef(0);
    const scanInProgressRef = useRef(false);
    const autoExecSwitchedRef = useRef(false);

    // Mirror `selectedResult` into the parent-owned ref so the main
    // component's finishHedgeSettlement hook can read the latest
    // qualified market without lifting scanner state out of this
    // component. The ref is updated on every change to selectedResult
    // (initial null, scan complete, re-scan complete). Reading a ref is
    // safe from inside async callbacks (no stale closure).
    useEffect(() => {
        if (scannerResultRef) {
            scannerResultRef.current = selectedResult;
        }
    }, [selectedResult, scannerResultRef]);

    // Build the scanner config from the contract config
    const scannerConfig: TrendScannerConfig = {
        enabled: config.trendScannerEnabled,
        timeframe: config.trendScannerTimeframe,
        direction: config.trendScannerDirection,
        emaEnabled: config.trendScannerEMA,
        bbEnabled: config.trendScannerBB,
        candleConfirmation: config.trendScannerCandleConfirmation,
        confirmationCount: config.trendScannerConfirmationCount,
        confirmationTimeframe: config.trendScannerConfirmationTimeframe,
        emaPeriod: 14,
        bbPeriod: 20,
        bbDeviation: 2,
    };

    // Discover markets when scanner is ON
    useEffect(() => {
        if (!config.trendScannerEnabled) {
            setMarkets([]);
            setScannerResults([]);
            setSelectedResult(null);
            setScannerStatus('idle');
            return;
        }
        let active = true;
        discoverHighLowTickMarkets().then(discovered => {
            if (!active) return;
            setMarkets(discovered);
        }).catch(() => {
            if (active) setScannerStatus('error');
        });
        return () => { active = false; };
    }, [config.trendScannerEnabled]);

    // Scan markets when settings change or periodically
    useEffect(() => {
        if (!config.trendScannerEnabled || !markets.length) return;
        if (scanInProgressRef.current) return;
        const higherGranularity = TIMEFRAME_GRANULARITIES[scannerConfig.timeframe];
        const lowerGranularity = TIMEFRAME_GRANULARITIES[scannerConfig.confirmationTimeframe];
        const generation = ++scanGenerationRef.current;
        scanInProgressRef.current = true;
        setScannerStatus('scanning');
        (async () => {
            const results: MarketQualificationResult[] = [];
            const concurrency = 4;
            for (let i = 0; i < markets.length && scanGenerationRef.current === generation; i += concurrency) {
                const batch = markets.slice(i, Math.min(i + concurrency, markets.length));
                const batchResults = await Promise.allSettled(
                    batch.map(async market => {
                        // Fetch BOTH timeframes: higher for EMA/BB trend,
                        // lower for candle confirmation.
                        const [higherCandles, lowerCandles] = await Promise.all([
                            fetchCandlesForScanner(api_base.api, market.symbol, higherGranularity, 100),
                            fetchCandlesForScanner(api_base.api, market.symbol, lowerGranularity, 50),
                        ]);
                        return qualifyMarket(market.symbol, market.display_name, higherCandles, lowerCandles, scannerConfig);
                    }),
                );
                for (const settled of batchResults) {
                    if (settled.status === 'fulfilled') results.push(settled.value);
                }
            }
            if (scanGenerationRef.current !== generation) return;
            setScannerResults(results);
            const best = rankAndSelectMarket(results);
            setSelectedResult(best);
            setScannerStatus(best ? 'qualified' : 'no-qualified');
            // Auto-switch to the selected market if it's different from current
            // (only when NOT auto-executing — auto-execute handles its own switch)
            if (best && best.symbol !== selectedMarketSymbol && !isRunning && !config.trendScannerAutoExecute) {
                onSelectMarket(best.symbol);
            }
            scanInProgressRef.current = false;
        })();
    }, [
        config.trendScannerEnabled,
        config.trendScannerTimeframe,
        config.trendScannerDirection,
        config.trendScannerEMA,
        config.trendScannerBB,
        config.trendScannerCandleConfirmation,
        config.trendScannerConfirmationCount,
        config.trendScannerConfirmationTimeframe,
        config.trendScannerAutoExecute,
        markets,
    ]);

    // Re-scan every 30 seconds when enabled.
    // ALWAYS run the re-scan — even when the bot is actively running —
    // so the scanner keeps selectedResult fresh. If the current market
    // drifts away from good conditions, the next re-scan will detect it
    // and update selectedResult. When the trade settles (isRunning →
    // false), the auto-execute effect re-fires and sees the updated
    // result, switching to the next qualified market.
    // Market SWITCHING is only done when the bot is NOT running (the
    // guard at the switch line), so the re-scan never interrupts an
    // active trade.
    useEffect(() => {
        if (!config.trendScannerEnabled) return;
        const interval = setInterval(() => {
            scanInProgressRef.current = false;
            setScannerStatus('scanning');
            const higherGranularity = TIMEFRAME_GRANULARITIES[scannerConfig.timeframe];
            const lowerGranularity = TIMEFRAME_GRANULARITIES[scannerConfig.confirmationTimeframe];
            const generation = ++scanGenerationRef.current;
            (async () => {
                const results: MarketQualificationResult[] = [];
                const concurrency = 4;
                for (let i = 0; i < markets.length && scanGenerationRef.current === generation; i += concurrency) {
                    const batch = markets.slice(i, Math.min(i + concurrency, markets.length));
                    const batchResults = await Promise.allSettled(
                        batch.map(async market => {
                            const [higherCandles, lowerCandles] = await Promise.all([
                                fetchCandlesForScanner(api_base.api, market.symbol, higherGranularity, 100),
                                fetchCandlesForScanner(api_base.api, market.symbol, lowerGranularity, 50),
                            ]);
                            return qualifyMarket(market.symbol, market.display_name, higherCandles, lowerCandles, scannerConfig);
                        }),
                    );
                    for (const settled of batchResults) {
                        if (settled.status === 'fulfilled') results.push(settled.value);
                    }
                }
                if (scanGenerationRef.current !== generation) return;
                setScannerResults(results);
                const best = rankAndSelectMarket(results);
                setSelectedResult(best);
                setScannerStatus(best ? 'qualified' : 'no-qualified');
                // Only switch markets when the bot is NOT running —
                // never interrupt an active trade.
                if (best && best.symbol !== selectedMarketSymbol && !isRunning) {
                    onSelectMarket(best.symbol);
                }
                scanInProgressRef.current = false;
            })();
        }, 30000);
        return () => clearInterval(interval);
    }, [config.trendScannerEnabled, markets,
        scannerConfig.timeframe, scannerConfig.direction,
        scannerConfig.emaEnabled, scannerConfig.bbEnabled, scannerConfig.candleConfirmation,
        scannerConfig.confirmationCount, scannerConfig.confirmationTimeframe,
        selectedMarketSymbol, isRunning]);

    // ── Auto Execute: when ON and a qualified market is found, automatically
    // switch to it and start trading. When the current contract settles and
    // a new qualified market is available, switch and start again. When OFF,
    // the scanner only selects the market — the user must manually Start.
    //
    // The effect fires on every render where the deps change. The key
    // insight: `isRunning` transitions from true → false when a trade
    // settles (stopTrading sets it to false), which re-triggers this
    // effect. At that point, if the scanner has a fresh qualified
    // result, the effect switches to it and starts trading again —
    // creating the continuous auto-trading loop.
    useEffect(() => {
        if (!config.trendScannerEnabled || !config.trendScannerAutoExecute) {
            autoExecSwitchedRef.current = false;
            return;
        }
        // Guard: only act when the bot is NOT running and NOT waiting
        // for settlement. This covers:
        //   - Initial start (bot never started yet)
        //   - After settlement (isRunning flips to false)
        //   - After stopTrading (manual or risk stop)
        if (isRunning || isWaitingForSettlement) return;
        // Guard: need a qualified result
        if (!selectedResult || !selectedResult.qualified) return;

        // Switch to the qualified market if it's different from current.
        // selectHighLowTickMarket already guards against:
        //   - switching while running (runningLoopRef check)
        //   - switching to the same symbol
        //   - switching to an empty symbol
        if (selectedResult.symbol !== selectedMarketSymbol) {
            onSelectMarket(selectedResult.symbol);
        }

        // In normal mode (Hedging OFF) + Auto Execute ON, set the
        // prediction based on the trend direction:
        //   • bullish → tick_high (purchase High Tick)
        //   • bearish → tick_low (purchase Low Tick)
        // This overrides the user's manual High/Low selection because
        // auto-execute is ON — the whole point of auto-execute is to
        // automate the trading, including the direction. Skipped when
        // hedging is ON because the hedge takes BOTH sides (no
        // prediction is needed). The 2-hedge throttle for hedging mode
        // is enforced by the post-settlement hook in finishHedgeSettlement,
        // NOT here — this effect fires only on initial start or after a
        // full cycle ends (isRunning flips to false), so it switches
        // unconditionally.
        if (!config.highLowTickHedging && selectedResult.direction) {
            const desiredPrediction: PredictionSide = selectedResult.direction === 'bullish' ? 'tick_high' : 'tick_low';
            if (config.prediction !== desiredPrediction) {
                onConfigChange({ prediction: desiredPrediction });
            }
        }

        // Start trading after a short delay to allow the chart/proposal
        // to update to the new market. The existing startTrading flow
        // handles the purchase, hedging, settlement, and all risk controls.
        // The setTimeout checks sessionsRef.current (not the closure value
        // of isRunning) to avoid stale state — if the bot was started by
        // another path in the meantime, don't double-start.
        const startTimer = setTimeout(() => {
            if (
                !runningLoopRef.current.high_low_tick
                && !sessionsRef.current.high_low_tick.isWaitingForSettlement
                && !purchaseInFlightRef.current.high_low_tick
            ) {
                startTrading('high_low_tick');
            }
        }, 1500);
        return () => clearTimeout(startTimer);
    }, [
        config.trendScannerEnabled,
        config.trendScannerAutoExecute,
        config.highLowTickHedging,
        config.prediction,
        selectedResult,
        isRunning,
        isWaitingForSettlement,
        selectedMarketSymbol,
    ]);

    // When OFF, still render the card with the toggle visible — just hide
    // the controls and results. The user needs to see the toggle to turn
    // it ON. Previously returned null which made the entire card invisible.
    const statusLabel = scannerStatus === 'idle' ? 'OFF'
        : scannerStatus === 'scanning' ? 'SCANNING...'
        : scannerStatus === 'qualified' ? 'QUALIFIED'
        : scannerStatus === 'no-qualified' ? 'NO QUALIFIED MARKET'
        : scannerStatus === 'error' ? 'DATA UNAVAILABLE'
        : 'OFF';

    return (
        <CollapsibleCard
            title='Auto Market Trend Scanner'
            subtitle={`Status: ${statusLabel} · Timeframe: ${config.trendScannerTimeframe}`}
            className='dtl__hlt-markets'
            defaultOpen={false}
        >
            <div className='dtl__matches-scanner-toggles'>
                <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                    <input
                        type='checkbox'
                        checked={config.trendScannerEnabled}
                        onChange={event => onConfigChange({ trendScannerEnabled: event.target.checked })}
                    />
                    <span className='dtl__strategy-auto-track' aria-hidden='true' />
                    <span className='dtl__strategy-auto-label'>Auto Market Trend Scanner</span>
                </label>
            </div>
            {config.trendScannerEnabled && (
                <div className='dtl__matches-scanner-controls'>
                    <DropdownField
                        label='Scanner Timeframe (Trend)'
                        hint='Higher timeframe for EMA/BB trend definition. Default 1 Hour.'
                        value={config.trendScannerTimeframe}
                        options={TIMEFRAME_OPTIONS}
                        onChange={value => onConfigChange({ trendScannerTimeframe: value as '1m' | '5m' | '15m' | '30m' | '1h' | '4h' })}
                    />
                    <DropdownField
                        label='Confirmation Timeframe'
                        hint='Lower timeframe for candle confirmation. Must align with the higher timeframe trend. Default 1 Minute.'
                        value={config.trendScannerConfirmationTimeframe}
                        options={TIMEFRAME_OPTIONS}
                        onChange={value => onConfigChange({ trendScannerConfirmationTimeframe: value as '1m' | '5m' | '15m' | '30m' | '1h' | '4h' })}
                    />
                    <DropdownField
                        label='Trend Direction'
                        hint='Filter which directions to scan for.'
                        value={config.trendScannerDirection}
                        options={[
                            { value: 'both', label: 'BOTH (Bullish or Bearish)' },
                            { value: 'bullish', label: 'BULLISH ONLY' },
                            { value: 'bearish', label: 'BEARISH ONLY' },
                        ]}
                        onChange={value => onConfigChange({ trendScannerDirection: value as 'both' | 'bullish' | 'bearish' })}
                    />
                </div>
            )}
            {config.trendScannerEnabled && (
                <div className='dtl__matches-scanner-controls'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.trendScannerEMA}
                            onChange={event => onConfigChange({ trendScannerEMA: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>EMA</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.trendScannerBB}
                            onChange={event => onConfigChange({ trendScannerBB: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Bollinger Bands</span>
                    </label>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.trendScannerCandleConfirmation}
                            onChange={event => onConfigChange({ trendScannerCandleConfirmation: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Candle Confirmation</span>
                    </label>
                </div>
            )}
            {config.trendScannerEnabled && config.trendScannerCandleConfirmation && (
                <div className='dtl__matches-scanner-controls'>
                    <NumberField
                        label='Confirmation Candles'
                        hint='Number of consecutive completed candles required for confirmation. Default 3 (editable).'
                        value={config.trendScannerConfirmationCount}
                        onChange={value => onConfigChange({ trendScannerConfirmationCount: Math.max(1, Math.round(value)) })}
                        min={1}
                        step={1}
                        suffix='candles'
                    />
                </div>
            )}
            {config.trendScannerEnabled && (
                <div className='dtl__matches-scanner-controls'>
                    <label className='dtl__strategy-auto-toggle dtl__matches-scanner-toggle'>
                        <input
                            type='checkbox'
                            checked={config.trendScannerAutoExecute}
                            onChange={event => onConfigChange({ trendScannerAutoExecute: event.target.checked })}
                        />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span className='dtl__strategy-auto-label'>Auto Execute</span>
                    </label>
                </div>
            )}
            {config.trendScannerEnabled && (
                <div className='dtl__matches-results' aria-live='polite'>
                    {scannerStatus === 'scanning' && (
                        <Text size='xs' color='less-prominent'>Scanning markets on {config.trendScannerTimeframe} timeframe...</Text>
                    )}
                    {scannerStatus === 'no-qualified' && (
                        <Text size='xs' color='less-prominent'>NO QUALIFIED MARKET — {selectedResult?.reason || 'No market matches the configured filters.'}</Text>
                    )}
                    {scannerStatus === 'error' && (
                        <Text size='xs' color='less-prominent'>DATA UNAVAILABLE — Could not retrieve candle data. Retrying...</Text>
                    )}
                    {scannerStatus === 'qualified' && selectedResult && (
                        <div className='dtl__matches-result dtl__matches-result--qualified dtl__matches-result--selected'>
                            <span className='dtl__matches-result-market'>{selectedResult.displayName}</span>
                            <span>Trend: {selectedResult.direction === 'bullish' ? 'BULLISH' : 'BEARISH'}</span>
                            <span>EMA: {selectedResult.emaState ?? '—'}</span>
                            <span>BB: {selectedResult.bbState ?? '—'}</span>
                            <span>Candles: {selectedResult.candleCount}/{config.trendScannerConfirmationCount} {selectedResult.direction}</span>
                            <span>Timeframe: {config.trendScannerTimeframe}</span>
                            <span className='dtl__matches-result-state'>
                                {selectedResult.symbol === selectedMarketSymbol ? 'Selected' : 'Switching...'}
                            </span>
                        </div>
                    )}
                    {!config.trendScannerEMA && !config.trendScannerBB && (
                        <Text size='xs' color='less-prominent'>Both EMA and BB are OFF — no trend engine active. Enable at least one indicator.</Text>
                    )}
                </div>
            )}
        </CollapsibleCard>
    );
};

const HighLowTickMarketsPanel: React.FC<{
    config: ContractTypeConfig;
    selectedMarketSymbol: string;
    isRunning: boolean;
    currency: string;
    onSelectMarket: (symbol: string) => void;
}> = ({ config, selectedMarketSymbol, isRunning, currency, onSelectMarket }) => {
    const [markets, setMarkets] = useState<{ symbol: string; display_name: string }[]>([]);
    const [discoveryStatus, setDiscoveryStatus] = useState<'loading' | 'ready' | 'error'>('loading');
    const [connectionRevision, setConnectionRevision] = useState(0);
    const [livePrices, setLivePrices] = useState<Record<string, HighLowTickLivePrice>>({});
    const [liveStatuses, setLiveStatuses] = useState<Record<string, 'live' | 'connecting' | 'offline'>>({});
    const [proposalInfo, setProposalInfo] = useState<HighLowTickProposalInfo>(HIGH_LOW_TICK_EMPTY_PROPOSAL);

    // ── Market discovery: Deriv contracts_for metadata is the source of truth ──
    const disconnectedRef = useRef(false);
    useEffect(() => {
        const subscription = connectionStatus$.subscribe(status => {
            if (status === CONNECTION_STATUS.CLOSED) {
                disconnectedRef.current = true;
                setLiveStatuses({});
                setProposalInfo(HIGH_LOW_TICK_EMPTY_PROPOSAL);
                return;
            }
            if (status === CONNECTION_STATUS.OPENED && disconnectedRef.current) {
                disconnectedRef.current = false;
                setConnectionRevision(revision => revision + 1);
            }
        });
        return () => subscription.unsubscribe();
    }, []);

    useEffect(() => {
        let active = true;
        setDiscoveryStatus('loading');
        discoverHighLowTickMarkets()
            .then(discovered => {
                if (!active) return;
                if (discovered.length) {
                    setMarkets(discovered);
                    setDiscoveryStatus('ready');
                } else {
                    setDiscoveryStatus('error');
                }
            })
            .catch(() => {
                if (active) setDiscoveryStatus('error');
            });
        return () => { active = false; };
    }, [connectionRevision]);

    // ── Live prices: one `ticks` subscription per supported market on the
    // shared connection, forget-cleaned on unmount / market-list change.
    // Updates land in a ref and are flushed to state on a throttled timer so
    // a burst of ticks re-renders only this card, at most twice a second.
    const pricesRef = useRef<Record<string, HighLowTickLivePrice>>({});
    const statusesRef = useRef<Record<string, 'live' | 'connecting' | 'offline'>>({});
    const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const dirtyRef = useRef(false);

    const flushPriceUpdates = useCallback(() => {
        flushTimerRef.current = null;
        if (!dirtyRef.current) return;
        dirtyRef.current = false;
        setLivePrices({ ...pricesRef.current });
        setLiveStatuses({ ...statusesRef.current });
    }, []);

    const schedulePriceFlush = useCallback(() => {
        dirtyRef.current = true;
        if (flushTimerRef.current === null) {
            flushTimerRef.current = setTimeout(flushPriceUpdates, 500);
        }
    }, [flushPriceUpdates]);

    useEffect(() => {
        if (!markets.length || !api_base?.api) return;
        let active = true;
        const subscriptionIds = new Set<string>();
        const priceSubscriptionIds = new Set<string>();

        const messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
            if (!active || data?.msg_type !== 'tick') return;
            const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
            if (typeof symbol !== 'string' || !subscriptionIds.has(symbol)) return;
            const quote = Number(data?.tick?.quote);
            const epoch = Number(data?.tick?.epoch);
            if (!Number.isFinite(quote)) return;
            pricesRef.current[symbol] = { quote, epoch: Number.isFinite(epoch) ? epoch : null };
            statusesRef.current[symbol] = 'live';
            schedulePriceFlush();
        }) ?? null;

        const subscribeMarket = async (market: { symbol: string }) => {
            if (!active || !api_base?.api) return;
            statusesRef.current[market.symbol] = 'connecting';
            schedulePriceFlush();
            try {
                const response: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                if (!active) {
                    const subId = response?.subscription?.id;
                    if (subId && api_base?.api) {
                        try { api_base.api.send({ forget: subId }); } catch { /* best-effort */ }
                    }
                    return;
                }
                if (response?.error) {
                    statusesRef.current[market.symbol] = 'offline';
                    schedulePriceFlush();
                    return;
                }
                const subscriptionId = response?.subscription?.id || null;
                if (subscriptionId) {
                    subscriptionIds.add(market.symbol);
                    priceSubscriptionIds.add(subscriptionId);
                }
                const initialQuote = Number(response?.tick?.quote);
                const initialEpoch = Number(response?.tick?.epoch);
                if (Number.isFinite(initialQuote)) {
                    pricesRef.current[market.symbol] = {
                        quote: initialQuote,
                        epoch: Number.isFinite(initialEpoch) ? initialEpoch : null,
                    };
                    statusesRef.current[market.symbol] = 'live';
                }
                schedulePriceFlush();
            } catch {
                if (active) {
                    statusesRef.current[market.symbol] = 'offline';
                    schedulePriceFlush();
                }
            }
        };

        markets.forEach(market => { void subscribeMarket(market); });

        return () => {
            active = false;
            messageSubscription?.unsubscribe?.();
            if (flushTimerRef.current !== null) {
                clearTimeout(flushTimerRef.current);
                flushTimerRef.current = null;
            }
            // Forget ONLY this card's tick subscriptions — never a global
            // forget_all that would destroy other Trading Lab streams.
            priceSubscriptionIds.forEach(subscriptionId => {
                try { api_base?.api?.send({ forget: subscriptionId }); } catch { /* best-effort */ }
            });
            markets.forEach(market => {
                delete pricesRef.current[market.symbol];
                delete statusesRef.current[market.symbol];
            });
        };
    }, [markets, schedulePriceFlush]);

    // ── Live proposal for the ACTIVE market: subscribed through the shared
    // proposal mechanism and rebuilt whenever any pricing input changes.
    // A generation counter plus subscription-ID correlation guarantee a
    // stale stream (previous market or previous config) can never update
    // the card after the switch.
    const activeSymbol = selectedMarketSymbol || markets[0]?.symbol || '';
    const isHedging = config.highLowTickHedging;
    const derivType = config.prediction === 'tick_low' ? 'TICKLOW' : 'TICKHIGH';
    const proposalKey = [
        activeSymbol,
        isHedging ? 'BOTH' : derivType,
        config.baseStake.toFixed(2),
        config.purchaseDuration,
        config.highLowTickSelectedTick,
        currency,
    ].join('|');

    useEffect(() => {
        if (!api_base?.api || !activeSymbol) return;
        let active = true;
        let subscriptionIds: (string | null)[] = [];
        let messageSubscription: { unsubscribe?: () => void } | null = null;

        const applyProposal = (proposal: any, leg: 'single' | 'high' | 'low') => {
            if (!active) return;
            const id = String(proposal?.id || '');
            if (!id) return;
            const askPrice = Number(proposal?.ask_price) || null;
            const payout = Number(proposal?.payout) || null;
            if (leg === 'single') {
                setProposalInfo(prev => ({ ...prev, id, askPrice, payout, error: null }));
            } else if (leg === 'high') {
                setProposalInfo(prev => ({
                    ...prev,
                    highAskPrice: askPrice,
                    highPayout: payout,
                    // Combined display: total ask price = sum of both legs.
                    askPrice: prev.lowAskPrice !== null ? (askPrice ?? 0) + prev.lowAskPrice : askPrice,
                    // Net payout = max(highPayout, lowPayout) - stake (since
                    // exactly one leg always wins in a hedge).
                    payout: prev.lowPayout !== null
                        ? Math.max(payout ?? 0, prev.lowPayout) - (askPrice ?? 0)
                        : payout,
                    error: null,
                }));
            } else if (leg === 'low') {
                setProposalInfo(prev => ({
                    ...prev,
                    lowAskPrice: askPrice,
                    lowPayout: payout,
                    askPrice: prev.highAskPrice !== null ? (prev.highAskPrice + (askPrice ?? 0)) : askPrice,
                    payout: prev.highPayout !== null
                        ? Math.max(prev.highPayout, payout ?? 0) - (prev.highAskPrice ?? 0)
                        : payout,
                    error: null,
                }));
            }
        };

        const subscribeToLeg = async (contractType: 'TICKHIGH' | 'TICKLOW', leg: 'single' | 'high' | 'low') => {
            try {
                const response: any = await api_base.api?.send({
                    proposal: 1,
                    amount: config.baseStake,
                    basis: 'stake',
                    contract_type: contractType,
                    currency,
                    duration: config.purchaseDuration,
                    duration_unit: 't',
                    selected_tick: config.highLowTickSelectedTick,
                    underlying_symbol: activeSymbol,
                    subscribe: 1,
                });
                if (!active) {
                    const lateId = response?.subscription?.id;
                    if (lateId && api_base?.api) {
                        try { api_base.api.send({ forget: lateId }); } catch { /* best-effort */ }
                    }
                    return;
                }
                if (response?.error) {
                    setProposalInfo(prev => ({
                        ...prev,
                        error: response.error.message || response.error.code || 'Proposal unavailable',
                    }));
                    return;
                }
                subscriptionIds.push(response?.subscription?.id || null);
                applyProposal(response?.proposal, leg);
            } catch {
                if (active) {
                    setProposalInfo(prev => ({
                        ...prev,
                        error: 'Proposal request failed.',
                    }));
                }
            }
        };

        const subscribe = async () => {
            // Selected tick must be inside the duration window before a
            // proposal is requested — never send a malformed request.
            if (!isHighLowTickSelectionValid(config.highLowTickSelectedTick, config.purchaseDuration)) {
                setProposalInfo({
                    ...HIGH_LOW_TICK_EMPTY_PROPOSAL,
                    error: 'Select a tick between 1 and the duration.',
                });
                return;
            }
            // While discovery is still running there is no verdict yet —
            // keep the neutral placeholder instead of flashing an error.
            if (discoveryStatus === 'loading') return;
            if (!markets.length || !markets.some(market => market.symbol === activeSymbol)) {
                setProposalInfo({
                    ...HIGH_LOW_TICK_EMPTY_PROPOSAL,
                    error: 'This market does not support High/Low Tick. Pick a supported market below.',
                });
                return;
            }
            // When hedging is ON, subscribe to BOTH legs; when OFF,
            // subscribe to only the selected direction's leg.
            if (isHedging) {
                await Promise.all([
                    subscribeToLeg('TICKHIGH', 'high'),
                    subscribeToLeg('TICKLOW', 'low'),
                ]);
            } else {
                await subscribeToLeg(derivType, 'single');
            }
            // Listen for proposal updates on both subscriptions.
            messageSubscription = api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                if (!active || data?.msg_type !== 'proposal' || !data?.proposal) return;
                const subId = data?.subscription?.id;
                if (!subscriptionIds.includes(subId)) return;
                // Determine which leg this update is for based on the
                // proposal's contract type.
                const proposalContractType = data?.proposal?.contract_type;
                if (isHedging) {
                    if (proposalContractType === 'TICKHIGH') applyProposal(data.proposal, 'high');
                    else if (proposalContractType === 'TICKLOW') applyProposal(data.proposal, 'low');
                } else {
                    applyProposal(data.proposal, 'single');
                }
            }) ?? null;
        };

        setProposalInfo(HIGH_LOW_TICK_EMPTY_PROPOSAL);
        void subscribe();

        return () => {
            active = false;
            messageSubscription?.unsubscribe?.();
            for (const subId of subscriptionIds) {
                if (subId && api_base?.api) {
                    try { api_base.api.send({ forget: subId }); } catch { /* best-effort */ }
                }
            }
        };
        // proposalKey intentionally encodes every pricing input; config is
        // read through the key so the effect re-subscribes on any change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [proposalKey, activeSymbol, markets, discoveryStatus]);

    const sortedMarkets = useMemo(() => {
        const activeFirst = [...markets].sort((left, right) => {
            const leftActive = left.symbol === activeSymbol ? 0 : 1;
            const rightActive = right.symbol === activeSymbol ? 0 : 1;
            return leftActive - rightActive || left.display_name.localeCompare(right.display_name);
        });
        return activeFirst;
    }, [markets, activeSymbol]);

    const formatPrice = (value: number | undefined): string =>
        value === undefined || !Number.isFinite(value) ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 4 });

    const directionLabel = derivType === 'TICKHIGH' ? 'High' : 'Low';

    return (
        <CollapsibleCard
            title='High/Low Tick Markets'
            subtitle={`Markets supporting TICKHIGH / TICKLOW · ${markets.length} found`}
            className='dtl__hlt-markets'
        >
            <div className='dtl__hlt-proposal' aria-live='polite'>
                <div className='dtl__hlt-proposal-item'>
                    <span className='dtl__hlt-proposal-label'>Direction</span>
                    <span className='dtl__hlt-proposal-value'>{isHedging ? 'High + Low' : `${directionLabel} (${derivType})`}</span>
                </div>
                <div className='dtl__hlt-proposal-item'>
                    <span className='dtl__hlt-proposal-label'>Selected Tick</span>
                    <span className='dtl__hlt-proposal-value'>{config.highLowTickSelectedTick} of {config.purchaseDuration}</span>
                </div>
                <div className='dtl__hlt-proposal-item'>
                    <span className='dtl__hlt-proposal-label'>Ask Price</span>
                    <span className='dtl__hlt-proposal-value'>
                        {isHedging
                            ? (proposalInfo.highAskPrice !== null ? proposalInfo.highAskPrice.toFixed(2) : '—')
                            : (proposalInfo.askPrice !== null ? proposalInfo.askPrice.toFixed(2) : '—')}
                    </span>
                </div>
                <div className='dtl__hlt-proposal-item'>
                    <span className='dtl__hlt-proposal-label'>Payout {isHedging ? '(Net)' : ''}</span>
                    <span className='dtl__hlt-proposal-value'>
                        {proposalInfo.payout !== null ? proposalInfo.payout.toFixed(2) : '—'}
                    </span>
                </div>
            </div>
            {proposalInfo.error && (
                <div className='dtl__hlt-proposal-error'>
                    <Text size='xxs' color='less-prominent'>{proposalInfo.error}</Text>
                </div>
            )}
            <div className='dtl__hlt-market-list'>
                {discoveryStatus === 'loading' && (
                    <Text size='xs' color='less-prominent'>Discovering supported markets from Deriv contract metadata...</Text>
                )}
                {discoveryStatus === 'error' && (
                    <Text size='xs' color='less-prominent'>No High/Low Tick markets are currently available. Reconnect or try again later.</Text>
                )}
                {sortedMarkets.map(market => {
                    const isActive = market.symbol === activeSymbol;
                    const price = livePrices[market.symbol];
                    const status = liveStatuses[market.symbol] || 'connecting';
                    return (
                        <button
                            type='button'
                            key={market.symbol}
                            className={classNames('dtl__hlt-market', {
                                'dtl__hlt-market--active': isActive,
                                'dtl__hlt-market--offline': status === 'offline',
                            })}
                            aria-pressed={isActive}
                            disabled={isRunning}
                            onClick={event => {
                                event.currentTarget.blur();
                                onSelectMarket(market.symbol);
                            }}
                        >
                            <span className='dtl__hlt-market-name'>
                                <span className='dtl__hlt-market-title'>{market.display_name}</span>
                                <span className='dtl__hlt-market-symbol'>{market.symbol}</span>
                            </span>
                            <span className='dtl__hlt-market-price'>
                                <span className='dtl__hlt-market-price-value'>Price: {formatPrice(price?.quote)}</span>
                            </span>
                            <span className={classNames('dtl__hlt-market-status', `dtl__hlt-market-status--${status}`)}>
                                {isActive ? 'ACTIVE' : status === 'live' ? 'LIVE' : status === 'connecting' ? 'CONNECTING' : 'OFFLINE'}
                            </span>
                        </button>
                    );
                })}
            </div>
            <Text size='xxs' color='less-prominent'>
                Markets are filtered live by Deriv contract metadata. Price and status come from the shared tick stream.
            </Text>
        </CollapsibleCard>
    );
};

// --------------- Rise/Fall Panel ---------------
const RiseFallPanel = ({ quotes, tickCount }: { quotes: number[]; tickCount: number }) => {
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'rise' | 'fall' | null>(null);
    const lastProcessedRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'rise' | 'fall' | null>(null);

    const data = useMemo(() => {
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length || relevant.length < 2) return null;
        let riseCount = 0;
        const strip: { letter: string; type: string }[] = [];
        for (let i = 1; i < relevant.length; i++) {
            if (relevant[i] > relevant[i - 1]) { riseCount++; strip.push({ letter: 'R', type: 'rise' }); }
            else if (relevant[i] < relevant[i - 1]) { strip.push({ letter: 'F', type: 'fall' }); }
            else { strip.push({ letter: '=', type: 'neutral' }); }
        }
        const fallCount = strip.filter(s => s.type === 'fall').length;
        const total = (riseCount + fallCount) || 1;
        return { riseCount, fallCount, risePct: (riseCount / total) * 100, fallPct: (fallCount / total) * 100, last10: strip.slice(-10) };
    }, [quotes, tickCount]);

    useEffect(() => {
        if (quotes.length < 2) { currentTypeRef.current = null; lastProcessedRef.current = null; setConsecutiveCount(0); setCurrentType(null); return; }
        const lastQuote = quotes[quotes.length - 1];
        const prevQuote = quotes[quotes.length - 2];
        if (!lastQuote || !prevQuote || lastProcessedRef.current === lastQuote) return;
        lastProcessedRef.current = lastQuote;
        if (lastQuote > prevQuote) {
            if (currentTypeRef.current === 'rise') { setConsecutiveCount(prev => prev + 1); }
            else { currentTypeRef.current = 'rise'; setConsecutiveCount(1); setCurrentType('rise'); }
        } else if (lastQuote < prevQuote) {
            if (currentTypeRef.current === 'fall') { setConsecutiveCount(prev => prev + 1); }
            else { currentTypeRef.current = 'fall'; setConsecutiveCount(1); setCurrentType('fall'); }
        } else {
            // Equal ticks (=) break the streak — reset to no streak
            currentTypeRef.current = null;
            setConsecutiveCount(0);
            setCurrentType(null);
        }
    }, [quotes]);

    if (!data) return <CollapsibleCard title='Rise/Fall Analysis'><div className='dtl__empty'><Text size='xs' color='less-prominent'>Waiting for data...</Text></div></CollapsibleCard>;

    const isExtreme = consecutiveCount >= 5;
    const showCounter = consecutiveCount >= 1 && currentType !== null;
    const rfLabel = currentType === 'rise' ? 'Rise' : 'Fall';

    return (
        <CollapsibleCard
            title='Rise/Fall Analysis'
            headerActions={showCounter ? (
                    <div className={classNames('dtl__streak-signal', `dtl__streak-signal--${currentType}`, { 'dtl__streak-signal--extreme': isExtreme })}>
                        {consecutiveCount}x {rfLabel}
                    </div>
                ) : undefined}
        >
            <LiveStrip items={data.last10} />
            <CompetitionBar leftLabel='Rise' rightLabel='Fall' leftPct={data.risePct} rightPct={data.fallPct} leftColor='#3b82f6' rightColor='#f87171' />
            <CountBoxes leftLabel='Rise' rightLabel='Fall' leftCount={data.riseCount} rightCount={data.fallCount} leftColor='#3b82f6' rightColor='#f87171' />
            <ProbComparison rows={[
                { label: 'Rise', theoretical: '50.0%', observed: `${data.risePct.toFixed(1)}%`, observedColor: data.risePct >= 50 ? '#22c55e' : '#f87171' },
                { label: 'Fall', theoretical: '50.0%', observed: `${data.fallPct.toFixed(1)}%`, observedColor: data.fallPct >= 50 ? '#22c55e' : '#f87171' },
            ]} />
        </CollapsibleCard>
    );
};

// --------------- Only Ups/Downs Panel ---------------
const OnlyUpsDownsPanel = ({ quotes, tickCount }: { quotes: number[]; tickCount: number }) => {
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'rise' | 'fall' | null>(null);
    const lastProcessedRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'rise' | 'fall' | null>(null);

    type StreakLevel = 'Normal' | 'Medium' | 'Strong' | 'Extreme';

    const getStreakLevel = (count: number): StreakLevel | null => {
        if (count >= 5) return 'Extreme';
        if (count >= 4) return 'Strong';
        if (count >= 3) return 'Medium';
        if (count >= 2) return 'Normal';
        return null;
    };

    const data = useMemo(() => {
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length || relevant.length < 2) return null;
        let riseCount = 0;
        const strip: { letter: string; type: string }[] = [];
        for (let i = 1; i < relevant.length; i++) {
            if (relevant[i] > relevant[i - 1]) { riseCount++; strip.push({ letter: 'R', type: 'rise' }); }
            else if (relevant[i] < relevant[i - 1]) { strip.push({ letter: 'F', type: 'fall' }); }
            else { strip.push({ letter: '=', type: 'neutral' }); }
        }
        const fallCount = strip.filter(s => s.type === 'fall').length;
        const total = (riseCount + fallCount) || 1;
        return { riseCount, fallCount, risePct: (riseCount / total) * 100, fallPct: (fallCount / total) * 100, last10: strip.slice(-10) };
    }, [quotes, tickCount]);

    useEffect(() => {
        if (quotes.length < 2) { currentTypeRef.current = null; lastProcessedRef.current = null; setConsecutiveCount(0); setCurrentType(null); return; }
        const lastQuote = quotes[quotes.length - 1];
        const prevQuote = quotes[quotes.length - 2];
        if (!lastQuote || !prevQuote || lastProcessedRef.current === lastQuote) return;
        lastProcessedRef.current = lastQuote;
        if (lastQuote > prevQuote) {
            if (currentTypeRef.current === 'rise') { setConsecutiveCount(prev => prev + 1); }
            else { currentTypeRef.current = 'rise'; setConsecutiveCount(1); setCurrentType('rise'); }
        } else if (lastQuote < prevQuote) {
            if (currentTypeRef.current === 'fall') { setConsecutiveCount(prev => prev + 1); }
            else { currentTypeRef.current = 'fall'; setConsecutiveCount(1); setCurrentType('fall'); }
        } else {
            // Equal ticks (=) break the streak — reset to no streak
            currentTypeRef.current = null;
            setConsecutiveCount(0);
            setCurrentType(null);
        }
    }, [quotes]);

    if (!data) return <CollapsibleCard title='Only Ups/Downs Analysis'><div className='dtl__empty'><Text size='xs' color='less-prominent'>Waiting for data...</Text></div></CollapsibleCard>;

    const streakLevel = getStreakLevel(consecutiveCount);
    const showSignal = streakLevel !== null && currentType !== null;
    const signalDirection = currentType === 'rise' ? 'Only Ups' : 'Only Downs';
    const isExtreme = streakLevel === 'Extreme';

    return (
        <CollapsibleCard
            title='Only Ups/Downs Analysis'
            headerActions={showSignal ? (
                    <div className={classNames('dtl__streak-signal', `dtl__streak-signal--${currentType}`, { 'dtl__streak-signal--extreme': isExtreme })}>
                        {consecutiveCount}x {streakLevel} {signalDirection}
                    </div>
                ) : undefined}
        >
            <LiveStrip items={data.last10} />
            <CompetitionBar leftLabel='Rise' rightLabel='Fall' leftPct={data.risePct} rightPct={data.fallPct} leftColor='#22c55e' rightColor='#f87171' />
            <CountBoxes leftLabel='Rise' rightLabel='Fall' leftCount={data.riseCount} rightCount={data.fallCount} leftColor='#22c55e' rightColor='#f87171' />
            <ProbComparison rows={[
                { label: 'Rise', theoretical: '50.0%', observed: `${data.risePct.toFixed(1)}%`, observedColor: data.risePct >= 50 ? '#22c55e' : '#f87171' },
                { label: 'Fall', theoretical: '50.0%', observed: `${data.fallPct.toFixed(1)}%`, observedColor: data.fallPct >= 50 ? '#22c55e' : '#f87171' },
            ]} />
        </CollapsibleCard>
    );
};

// ═══════════════════════════════════════════════════════════════════
// CONTRACT COUNTDOWN — live countdown timer in stats bar
// ═══════════════════════════════════════════════════════════════════

const ContractCountdown: React.FC<{
    contractInfo: { expiryEpoch: number | null; isTicks: boolean };
    serverTimeEpoch: number | null;
}> = ({ contractInfo, serverTimeEpoch }) => {
    const { expiryEpoch, isTicks } = contractInfo;

    // No active contract
    if (!expiryEpoch || serverTimeEpoch === null) return null;

    const remaining = expiryEpoch - serverTimeEpoch;

    // Contract expired — flash green briefly
    if (remaining <= 0) {
        return (
            <div className='dtl__countdown dtl__countdown--done'>
                <span className='dtl__countdown-value'>Done</span>
            </div>
        );
    }

    if (isTicks) {
        // Tick contracts — show a pulsing "Tick" indicator (no predictable time)
        return (
            <div className='dtl__countdown dtl__countdown--ticks'>
                <span className='dtl__countdown-label'>Tick</span>
                <span className='dtl__countdown-value'>Active</span>
            </div>
        );
    }

    // Time-based contract — show live countdown
    const text = formatCountdown(remaining);
    const isUrgent = remaining <= 10; // last 10 seconds → red blink
    return (
        <div className={classNames('dtl__countdown', { 'dtl__countdown--urgent': isUrgent })}>
            <span className='dtl__countdown-label'>Closes</span>
            <span className='dtl__countdown-value'>{text}</span>
        </div>
    );
};

// ═══════════════════════════════════════════════════════════════════
// TRADING PANEL — Always-visible config + Prediction + Start/Stop + Stats
// ═══════════════════════════════════════════════════════════════════

interface StrategyBuilderEditorProps {
    strategies: StrategyRule[];
    session: SessionState;
    journal: StrategyJournalEntry[];
    executionSettings: StrategyExecutionSettings;
    onExecutionSettingsChange: (patch: Partial<StrategyExecutionSettings>) => void;
    onAdd: (draft: StrategyDraft) => void;
    onUpdate: (id: string, draft: StrategyDraft) => void;
    onToggle: (id: string) => void;
    onDuplicate: (id: string) => void;
    onDelete: (id: string) => void;
    onDeleteMany: (ids: string[]) => void;
}

const toStrategyDraft = (strategy: StrategyRule): StrategyDraft => ({
    logic: strategy.logic,
    conditions: strategy.conditions.map(condition => ({
        ...condition,
        breakout: condition.breakout ? { ...condition.breakout, landing: { ...condition.breakout.landing } } : undefined,
        confirmation: condition.confirmation ? { ...condition.confirmation, landing: { ...condition.confirmation.landing }, reappearanceLanding: { ...condition.confirmation.reappearanceLanding } } : undefined,
    })),
    conditionGroups: strategy.conditionGroups.map(group => ({
        id: group.id,
        conditions: group.conditions.map(condition => ({
            ...condition,
            breakout: condition.breakout ? { ...condition.breakout, landing: { ...condition.breakout.landing } } : undefined,
            confirmation: condition.confirmation ? { ...condition.confirmation, landing: { ...condition.confirmation.landing }, reappearanceLanding: { ...condition.confirmation.reappearanceLanding } } : undefined,
        })),
        setupChain: group.setupChain
            ? { ...group.setupChain, routes: group.setupChain.routes.map(route => ({ ...route })) }
            : undefined,
        entryPoint: group.entryPoint
            ? {
                ...group.entryPoint,
                condition: {
                    ...group.entryPoint.condition,
                    breakout: group.entryPoint.condition.breakout
                        ? { ...group.entryPoint.condition.breakout, landing: { ...group.entryPoint.condition.breakout.landing } }
                        : undefined,
                    confirmation: group.entryPoint.condition.confirmation
                        ? {
                            ...group.entryPoint.condition.confirmation,
                            landing: { ...group.entryPoint.condition.confirmation.landing },
                            reappearanceLanding: { ...group.entryPoint.condition.confirmation.reappearanceLanding },
                        }
                        : undefined,
                },
                breakout: { ...group.entryPoint.breakout, landing: { ...group.entryPoint.breakout.landing } },
                confirmation: {
                    ...group.entryPoint.confirmation,
                    landing: { ...group.entryPoint.confirmation.landing },
                    reappearanceLanding: { ...group.entryPoint.confirmation.reappearanceLanding },
                },
            }
            : undefined,
        tradeActions: group.tradeActions?.map(action => ({ ...action })),
        actionOverride: group.actionOverride ? { ...group.actionOverride } : undefined,
    })),
    breakout: { ...strategy.breakout, landing: { ...strategy.breakout.landing } },
    confirmation: { ...strategy.confirmation, landing: { ...strategy.confirmation.landing }, reappearanceLanding: { ...strategy.confirmation.reappearanceLanding } },
    setupChain: { ...strategy.setupChain, routes: strategy.setupChain.routes.map(route => ({ ...route })) },
    entryPoint: {
        ...strategy.entryPoint,
        condition: {
            ...strategy.entryPoint.condition,
            breakout: strategy.entryPoint.condition.breakout ? { ...strategy.entryPoint.condition.breakout, landing: { ...strategy.entryPoint.condition.breakout.landing } } : undefined,
            confirmation: strategy.entryPoint.condition.confirmation ? { ...strategy.entryPoint.condition.confirmation, landing: { ...strategy.entryPoint.condition.confirmation.landing }, reappearanceLanding: { ...strategy.entryPoint.condition.confirmation.reappearanceLanding } } : undefined,
        },
        breakout: { ...strategy.entryPoint.breakout, landing: { ...strategy.entryPoint.breakout.landing } },
        confirmation: { ...strategy.entryPoint.confirmation, landing: { ...strategy.entryPoint.confirmation.landing }, reappearanceLanding: { ...strategy.entryPoint.confirmation.reappearanceLanding } },
    },
    action: strategy.action,
    actionValue: strategy.actionValue,
    actionBarrierMode: strategy.actionBarrierMode,
    actionBarrierRank: strategy.actionBarrierRank,
    actionBarrierLookback: strategy.actionBarrierLookback,
    actionDuration: strategy.actionDuration,
    actionDurationUnit: strategy.actionDurationUnit,
    cooldownValue: strategy.cooldownValue,
    cooldownUnit: strategy.cooldownUnit,
    chainedActions: strategy.chainedActions?.map(ca => ({ ...ca })),
});

const InlineTextField: React.FC<{
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
}> = ({ label, value, onChange, placeholder }) => (
    <input
        type='text'
        className='dtl__strategy-text-input'
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={event => onChange(event.target.value)}
    />
);

const LandingRuleEditor: React.FC<{
    landing: StrategyRule['breakout']['landing'];
    onChange: (landing: StrategyRule['breakout']['landing']) => void;
    label?: string;
}> = ({ landing, onChange, label = 'LANDS ON' }) => (
    <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
        <span className='dtl__strategy-keyword'>{label}</span>
        <div className='dtl__strategy-control dtl__strategy-control--condition'>
            <DropdownField
                label='Landing rule'
                value={landing.type}
                options={LANDING_RULE_OPTIONS}
                onChange={value => onChange({ ...landing, type: value as LandingRuleType })}
                noLabel
            />
        </div>
        {landingRequiresValue(landing.type) && (
            <div className='dtl__strategy-control dtl__strategy-control--number'>
                <NumberField label='Landing digit' value={landing.value} onChange={value => onChange({ ...landing, value: Math.round(value) })} min={0} max={9} step={1} noLabel />
            </div>
        )}
        {landingRequiresGroup(landing.type) && (
            <>
                <div className='dtl__strategy-control dtl__strategy-control--group'>
                    <DropdownField
                        label='Landing digit group'
                        value={landing.groupPreset}
                        options={DIGIT_GROUP_OPTIONS}
                        onChange={value => onChange({ ...landing, groupPreset: value as DigitGroupPreset })}
                        noLabel
                    />
                </div>
                {landing.groupPreset === 'custom' && (
                    <div className='dtl__strategy-control dtl__strategy-control--custom'>
                        <InlineTextField label='Custom landing digits' value={landing.customGroup} onChange={value => onChange({ ...landing, customGroup: value })} placeholder='e.g. 1,3,7' />
                    </div>
                )}
            </>
        )}
        {landing.type === 'ranked' && (
            <>
                <span className='dtl__strategy-word'>FROM LAST</span>
                <div className='dtl__strategy-control dtl__strategy-control--sample'>
                    <NumberField
                        label='Landing percentage sample'
                        value={landing.percentageLookback}
                        onChange={value => onChange({ ...landing, percentageLookback: Math.round(value) })}
                        min={MIN_PERCENTAGE_LOOKBACK}
                        max={MAX_PERCENTAGE_LOOKBACK}
                        step={1}
                        noLabel
                    />
                </div>
                <div className='dtl__strategy-control dtl__strategy-control--rank'>
                    <DropdownField
                        label='Landing ranked digit'
                        value={landing.rank}
                        options={PERCENTAGE_RANK_OPTIONS}
                        onChange={value => onChange({ ...landing, rank: value as PercentageRank })}
                        noLabel
                    />
                </div>
            </>
        )}
    </div>
);

const BlockConfirmationEditor: React.FC<{
    confirmation: StrategyConfirmation;
    onConfirmationChange: (confirmation: StrategyConfirmation) => void;
    label?: string;
}> = ({ confirmation, onConfirmationChange, label = 'THEN CONFIRM' }) => {
    const usesMovement = ['exact_same', 'at_least_same', 'exact_opposite', 'at_least_opposite', 'sequence_breakout'].includes(confirmation.mode);
    const usesDigitBreakout = ['digit_sequence_breakout', 'breakout_reappearance', 'breakout_reappearance_second_breakout'].includes(confirmation.mode);
    const usesReappearance = ['breakout_reappearance', 'breakout_reappearance_second_breakout'].includes(confirmation.mode);
    const usesSecondBreakout = confirmation.mode === 'breakout_reappearance_second_breakout';
    const usesLanding = confirmation.mode === 'sequence_breakout' || usesDigitBreakout;
    const usesCandlePattern = confirmation.mode === 'candle_pattern';
    const usesCandleTiming = confirmation.mode === 'candle_timing';
    const update = (patch: Partial<StrategyConfirmation>) => onConfirmationChange({ ...confirmation, ...patch });
    const timingCandleSeconds = getCandleTimeframeSeconds(
        confirmation.timingTimeframe,
        confirmation.timingTimeframeUnit,
    );
    const timingWindowMaximum = Math.max(1, Math.floor(
        timingCandleSeconds / getCandleTimeframeSeconds(1, confirmation.timingWindowUnit),
    ));
    const timingWindowUnitOptions = ([
        { value: 's' as const, label: confirmation.timingWindow === 1 ? 'Second' : 'Seconds' },
        { value: 'm' as const, label: confirmation.timingWindow === 1 ? 'Minute' : 'Minutes' },
        { value: 'h' as const, label: confirmation.timingWindow === 1 ? 'Hour' : 'Hours' },
        { value: 'd' as const, label: confirmation.timingWindow === 1 ? 'Day' : 'Days' },
    ]).filter(option => getCandleTimeframeSeconds(1, option.value) <= timingCandleSeconds);
    const updateTimingCandle = (value: number, unit: CandleTimeframeUnit) => {
        const timingTimeframe = Math.max(1, Math.round(value));
        const candleSeconds = getCandleTimeframeSeconds(timingTimeframe, unit);
        const timingWindowUnit = getCandleTimeframeSeconds(1, confirmation.timingWindowUnit) <= candleSeconds
            ? confirmation.timingWindowUnit
            : 's';
        const maximum = Math.max(1, Math.floor(candleSeconds / getCandleTimeframeSeconds(1, timingWindowUnit)));
        update({
            timingTimeframe,
            timingTimeframeUnit: unit,
            timingWindowUnit,
            timingWindow: Math.min(confirmation.timingWindow, maximum),
        });
    };
    return (
        <details className='dtl__strategy-block-confirmation'>
            <summary>{confirmation.mode === 'none' ? 'No confirmation (optional)' : 'Edit confirmation'}</summary>
            <div className='dtl__strategy-block-confirmation-body'>
                <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                    <span className='dtl__strategy-keyword'>{label}</span>
                    <DropdownField
                        label='Block confirmation'
                        value={confirmation.mode}
                        options={CONFIRMATION_MODE_OPTIONS}
                        onChange={value => update({ mode: value as ConfirmationMode })}
                        noLabel
                    />
                    {usesMovement && (
                        <>
                            <NumberField label='Confirmation ticks' value={confirmation.count} onChange={value => update({ count: Math.round(value) })} min={1} max={100} step={1} noLabel />
                            <span className='dtl__strategy-word'>TICKS RELATIVE TO</span>
                            <DropdownField label='Reference direction' value={confirmation.referenceDirection} options={[{ value: 'rise', label: 'Rise' }, { value: 'fall', label: 'Fall' }]} onChange={value => update({ referenceDirection: value as ReferenceDirection })} noLabel />
                        </>
                    )}
                    {usesDigitBreakout && (
                        <>
                            <span className='dtl__strategy-word'>WITHIN</span>
                            <NumberField label='Breakout tick limit' value={confirmation.timeoutTicks} onChange={value => update({ timeoutTicks: Math.round(value) })} min={1} max={1000} step={1} noLabel />
                            <span className='dtl__strategy-word'>TICKS</span>
                        </>
                    )}
                    {usesReappearance && (
                        <>
                            <span className='dtl__strategy-word'>REAPPEARS WITHIN</span>
                            <NumberField label='Reappearance tick limit' value={confirmation.reappearanceTimeoutTicks} onChange={value => update({ reappearanceTimeoutTicks: Math.round(value) })} min={1} max={1000} step={1} noLabel />
                            <span className='dtl__strategy-word'>TICKS</span>
                        </>
                    )}
                    {usesSecondBreakout && (
                        <>
                            <span className='dtl__strategy-word'>BREAKS AGAIN WITHIN</span>
                            <NumberField label='Second breakout tick limit' value={confirmation.secondBreakoutTimeoutTicks} onChange={value => update({ secondBreakoutTimeoutTicks: Math.round(value) })} min={1} max={1000} step={1} noLabel />
                            <span className='dtl__strategy-word'>TICKS</span>
                        </>
                    )}
                    {usesCandleTiming && (
                        <>
                            <span className='dtl__strategy-word'>IN THE</span>
                            <DropdownField
                                label='Candle entry segment'
                                value={confirmation.timingSegment}
                                options={[{ value: 'beginning', label: 'First' }, { value: 'ending', label: 'Last' }]}
                                onChange={value => update({ timingSegment: value as 'beginning' | 'ending' })}
                                noLabel
                            />
                            <NumberField label='Entry window' value={confirmation.timingWindow} onChange={value => update({ timingWindow: Math.min(Math.round(value), timingWindowMaximum) })} min={1} max={timingWindowMaximum} step={1} noLabel />
                            <DropdownField
                                label='Entry window unit'
                                value={confirmation.timingWindowUnit}
                                options={timingWindowUnitOptions}
                                onChange={value => {
                                    const timingWindowUnit = value as CandleTimeframeUnit;
                                    const maximum = Math.max(1, Math.floor(timingCandleSeconds / getCandleTimeframeSeconds(1, timingWindowUnit)));
                                    update({ timingWindowUnit, timingWindow: Math.min(confirmation.timingWindow, maximum) });
                                }}
                                noLabel
                            />
                            <span className='dtl__strategy-word'>OF LIVE</span>
                            <NumberField label='Live candle timeframe' value={confirmation.timingTimeframe} onChange={value => updateTimingCandle(value, confirmation.timingTimeframeUnit)} min={1} max={9999} step={1} noLabel />
                            <DropdownField
                                label='Live candle timeframe unit'
                                value={confirmation.timingTimeframeUnit}
                                options={[
                                    { value: 's', label: 'Second Candle' },
                                    { value: 'm', label: 'Minute Candle' },
                                    { value: 'h', label: 'Hour Candle' },
                                    { value: 'd', label: 'Day Candle' },
                                ]}
                                onChange={value => updateTimingCandle(confirmation.timingTimeframe, value as CandleTimeframeUnit)}
                                noLabel
                            />
                            <label className='dtl__strategy-check dtl__strategy-check--inline'>
                                <input type='checkbox' checked={confirmation.timingOncePerCandle} onChange={event => update({ timingOncePerCandle: event.target.checked })} />
                                <span>Once per candle</span>
                            </label>
                        </>
                    )}
                    {usesCandlePattern && (
                        <>
                            <DropdownField label='Candle pattern' value={confirmation.candlePattern} options={CANDLE_PATTERN_OPTIONS} onChange={value => update({ candlePattern: value as CandlePattern })} noLabel />
                            <span className='dtl__strategy-word'>ON CLOSED</span>
                            <NumberField label='Pattern timeframe' value={confirmation.candleTimeframe} onChange={value => update({ candleTimeframe: Math.round(value) })} min={1} max={9999} step={1} noLabel />
                            <DropdownField
                                label='Pattern timeframe unit'
                                value={confirmation.candleTimeframeUnit}
                                options={[{ value: 's', label: 'Seconds' }, { value: 'm', label: 'Minutes' }, { value: 'h', label: 'Hours' }, { value: 'd', label: 'Days' }]}
                                onChange={value => update({ candleTimeframeUnit: value as CandleTimeframeUnit })}
                                noLabel
                            />
                            <details className='dtl__strategy-advanced-settings'>
                                <summary>Pattern thresholds</summary>
                                <div className='dtl__strategy-settings-grid'>
                                    <NumberField label='Minimum body %' value={confirmation.minimumBodyPercent} onChange={value => update({ minimumBodyPercent: value })} min={0} max={100} step={0.1} />
                                    <NumberField label='Wick to body ratio' value={confirmation.wickToBodyRatio} onChange={value => update({ wickToBodyRatio: value })} min={0.1} max={100} step={0.1} />
                                    <NumberField label='Neutral body maximum %' value={confirmation.maximumNeutralBodyPercent} onChange={value => update({ maximumNeutralBodyPercent: value })} min={0} max={100} step={0.1} />
                                </div>
                            </details>
                        </>
                    )}
                </div>
                {usesLanding && (
                    <>
                        <label className='dtl__strategy-landing-toggle'>
                            <input type='checkbox' checked={confirmation.landingEnabled} onChange={event => update({ landingEnabled: event.target.checked })} />
                            <span className='dtl__strategy-auto-track' aria-hidden='true' />
                            <span>Breakout lands on</span>
                            <span className='dtl__strategy-landing-status'>{confirmation.landingEnabled ? 'Enabled' : 'Optional'}</span>
                        </label>
                        {confirmation.landingEnabled && <LandingRuleEditor label='LANDS ON' landing={confirmation.landing} onChange={landing => update({ landing })} />}
                        {usesReappearance && (
                            <>
                                <label className='dtl__strategy-landing-toggle'>
                                    <input type='checkbox' checked={confirmation.reappearanceLandingEnabled} onChange={event => update({ reappearanceLandingEnabled: event.target.checked })} />
                                    <span className='dtl__strategy-auto-track' aria-hidden='true' />
                                    <span>Reappearance lands on</span>
                                    <span className='dtl__strategy-landing-status'>{confirmation.reappearanceLandingEnabled ? 'Enabled' : 'Optional'}</span>
                                </label>
                                {confirmation.reappearanceLandingEnabled && <LandingRuleEditor label='REAPPEARS ON' landing={confirmation.reappearanceLanding} onChange={reappearanceLanding => update({ reappearanceLanding })} />}
                            </>
                        )}
                    </>
                )}
            </div>
        </details>
    );
};

const StrategyConditionEditor: React.FC<{
    condition: StrategyCondition;
    index: number;
    marker: string;
    removable: boolean;
    onInsert: (label: 'AND IF' | 'AND') => void;
    onChange: (condition: StrategyCondition) => void;
    onDelete: () => void;
    canAddConditions: boolean;
    blockNumber?: number;
    showActions?: boolean;
    showBlockConfirmation?: boolean;
}> = ({ condition, index, marker, removable, onInsert, onChange, onDelete, canAddConditions, blockNumber = index + 1, showActions = true, showBlockConfirmation = true }) => {
    const [insertMenuOpen, setInsertMenuOpen] = useState(false);
    const insertMenuRef = useRef<HTMLDivElement>(null);
    useOnClickOutside(insertMenuRef, () => setInsertMenuOpen(false));
    const update = (patch: Partial<StrategyCondition>) => onChange(normalizeStrategyCondition({ ...condition, ...patch }));
    const changeSource = (value: string) => onChange(normalizeStrategyCondition({
        ...createDefaultCondition(value as StrategyConditionSource),
        id: condition.id,
        breakout: condition.breakout,
        confirmation: condition.confirmation,
    }));
    const candleTimeframeOptions = [
        { value: 's', label: condition.candleTimeframe === 1 ? 'Second' : 'Seconds' },
        { value: 'm', label: condition.candleTimeframe === 1 ? 'Minute' : 'Minutes' },
        { value: 'h', label: condition.candleTimeframe === 1 ? 'Hour' : 'Hours' },
        { value: 'd', label: condition.candleTimeframe === 1 ? 'Day' : 'Days' },
    ];
    const analysisTimeframeOptions = [
        { value: 's', label: condition.analysisTimeframe === 1 ? 'Second' : 'Seconds' },
        { value: 'm', label: condition.analysisTimeframe === 1 ? 'Minute' : 'Minutes' },
        { value: 'h', label: condition.analysisTimeframe === 1 ? 'Hour' : 'Hours' },
        { value: 'd', label: condition.analysisTimeframe === 1 ? 'Day' : 'Days' },
    ];
    const isWindowedSource = ['digits', 'moves', 'candles', 'percentage'].includes(condition.source);
    const usesBollinger = condition.source === 'indicator' && [condition.indicatorLeft, condition.indicatorRight]
        .some(value => value.startsWith('bollinger_'));
    const usesMovingAverage = condition.source === 'indicator' && [condition.indicatorLeft, condition.indicatorRight]
        .includes('moving_average');

    return (
        <div className='dtl__strategy-condition-row'>
            <div className='dtl__strategy-condition-marker'><span>{marker}</span><small>Block {blockNumber}</small></div>
            <div className='dtl__strategy-composer'>
                {/* For sources without ARE/IS verb, show a small NOT toggle */}
                {!isWindowedSource && condition.source !== 'indicator' && condition.source !== 'percentage' && (
                    <span
                        className={classNames('dtl__strategy-negate-chip', { 'dtl__strategy-negate-chip--active': !!condition.negate })}
                        onClick={() => update({ negate: !condition.negate })}
                        title={condition.negate ? 'Remove NOT' : 'Negate this condition'}
                    >NOT</span>
                )}
                {isWindowedSource && <span className='dtl__strategy-word'>{condition.source === 'percentage' ? 'IN LAST' : 'LAST'}</span>}
                {isWindowedSource && (
                    <div className='dtl__strategy-control dtl__strategy-control--number'>
                        <NumberField
                            label='Analysis length'
                            value={condition.source === 'candles'
                                ? condition.candleCount
                                : condition.source === 'percentage' ? condition.percentageLookback : condition.lookback}
                            onChange={value => condition.source === 'candles'
                                ? update({ candleCount: Math.round(value) })
                                : condition.source === 'percentage'
                                    ? update({ percentageLookback: Math.round(value) })
                                    : update({ lookback: Math.round(value) })}
                            min={condition.source === 'percentage' ? MIN_PERCENTAGE_LOOKBACK : 1}
                            max={condition.source === 'percentage' ? MAX_PERCENTAGE_LOOKBACK : 1000}
                            step={1}
                            noLabel
                        />
                    </div>
                )}
                {condition.source === 'percentage' && <span className='dtl__strategy-word'>TICKS</span>}
                {isWindowedSource && condition.source !== 'percentage' && (
                    <div className='dtl__strategy-control dtl__strategy-control--quantifier'>
                        <DropdownField
                            label='Quantity rule'
                            value={condition.countMode}
                            options={[
                                { value: 'exact', label: 'Exact' },
                                { value: 'at_least', label: 'or More' },
                                { value: 'at_most', label: 'or Fewer' },
                                { value: 'consecutive', label: 'Consecutive' },
                            ]}
                            onChange={value => update({ countMode: value as ConditionCountMode })}
                            noLabel
                        />
                    </div>
                )}
                <div className='dtl__strategy-control dtl__strategy-control--source'>
                    <DropdownField
                        label='Analysis source'
                        value={condition.source}
                        options={[
                            { value: 'digits', label: 'Digits' },
                            { value: 'moves', label: 'Movements' },
                            { value: 'candles', label: 'Candles' },
                            { value: 'percentage', label: 'Digit Percentage' },
                            { value: 'live_candle', label: 'Live Candle' },
                            { value: 'indicator', label: 'Indicators' },
                            { value: 'market_structure', label: 'Market Structure' },
                            { value: 'time', label: 'Time' },
                            { value: 'streak', label: 'Streak' },
                        ]}
                        onChange={changeSource}
                        noLabel
                    />
                </div>

                {condition.source === 'digits' && (
                    <>
                        <div className='dtl__strategy-control dtl__strategy-control--verb'>
                            <DropdownField label='Negate' value={condition.negate ? 'are_not' : 'are'} options={[{ value: 'are', label: 'ARE' }, { value: 'are_not', label: 'ARE NOT' }]} onChange={value => update({ negate: value === 'are_not' })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Digit condition' value={condition.digitOperator} options={DIGIT_CONDITION_OPTIONS} onChange={value => update({ digitOperator: value as DigitConditionOperator })} noLabel />
                        </div>
                        {conditionRequiresValue(condition.digitOperator) && (
                            <>
                                <div className='dtl__strategy-control dtl__strategy-control--target-mode'>
                                    <DropdownField
                                        label='Comparison target'
                                        value={condition.digitTargetMode}
                                        options={[{ value: 'fixed', label: 'Digit' }, { value: 'ranked', label: 'Ranked Digit' }]}
                                        onChange={value => update({ digitTargetMode: value as ComparisonTargetMode })}
                                        noLabel
                                    />
                                </div>
                                {condition.digitTargetMode === 'fixed' ? (
                                    <div className='dtl__strategy-control dtl__strategy-control--number'>
                                        <NumberField label='Condition digit' value={condition.digitValue} onChange={value => update({ digitValue: Math.round(value) })} min={0} max={9} step={1} noLabel />
                                    </div>
                                ) : (
                                    <>
                                        <span className='dtl__strategy-word'>FROM LAST</span>
                                        <div className='dtl__strategy-control dtl__strategy-control--sample'>
                                            <NumberField label='Rank sample' value={condition.digitTargetLookback} onChange={value => update({ digitTargetLookback: Math.round(value) })} min={MIN_PERCENTAGE_LOOKBACK} max={MAX_PERCENTAGE_LOOKBACK} step={1} noLabel />
                                        </div>
                                        <span className='dtl__strategy-word'>TICKS</span>
                                        <div className='dtl__strategy-control dtl__strategy-control--rank'>
                                            <DropdownField label='Ranked comparison digit' value={condition.digitTargetRank} options={PERCENTAGE_RANK_OPTIONS} onChange={value => update({ digitTargetRank: value as PercentageRank })} noLabel />
                                        </div>
                                    </>
                                )}
                            </>
                        )}
                        {condition.digitOperator === 'within_group' && (
                            <>
                                <div className='dtl__strategy-control dtl__strategy-control--group'>
                                    <DropdownField label='Digit group' value={condition.groupPreset} options={DIGIT_GROUP_OPTIONS} onChange={value => update({ groupPreset: value as DigitGroupPreset })} noLabel />
                                </div>
                                {condition.groupPreset === 'custom' && (
                                    <div className='dtl__strategy-control dtl__strategy-control--custom'>
                                        <InlineTextField label='Custom digit group' value={condition.customGroup} onChange={value => update({ customGroup: value })} placeholder='e.g. 0,2,7,9' />
                                    </div>
                                )}
                            </>
                        )}
                        {condition.digitOperator === 'range' && (
                            <>
                                <NumberField label='Range min' value={condition.digitValue} onChange={value => update({ digitValue: Math.round(value) })} min={0} max={9} step={1} noLabel />
                                <span className='dtl__strategy-word'>TO</span>
                                <NumberField label='Range max' value={condition.digitValueMax ?? condition.digitValue} onChange={value => update({ digitValueMax: Math.round(value) })} min={0} max={9} step={1} noLabel />
                            </>
                        )}
                    </>
                )}
                {condition.source === 'digits' && condition.digitOperator === 'match' && (
                    <InlineTextField
                        label='Match digits (comma-separated, e.g. 3,5,7)'
                        value={condition.digitValues || ''}
                        onChange={value => update({ digitValues: value })}
                        placeholder='e.g. 3,5,7'
                    />
                )}

                {condition.source === 'moves' && (
                    <>
                        <div className='dtl__strategy-control dtl__strategy-control--verb'>
                            <DropdownField label='Negate' value={condition.negate ? 'are_not' : 'are'} options={[{ value: 'are', label: 'ARE' }, { value: 'are_not', label: 'ARE NOT' }]} onChange={value => update({ negate: value === 'are_not' })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Movement condition' value={condition.movementOperator} options={MOVE_CONDITION_OPTIONS} onChange={value => update({ movementOperator: value as MovementConditionOperator })} noLabel />
                        </div>
                    </>
                )}

                {condition.source === 'candles' && (
                    <>
                        <span className='dtl__strategy-word'>OF</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField label='Candle timeframe' value={condition.candleTimeframe} onChange={value => update({ candleTimeframe: Math.round(value) })} min={1} max={9999} step={1} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--unit'>
                            <DropdownField label='Candle timeframe unit' value={condition.candleTimeframeUnit} options={candleTimeframeOptions} onChange={value => update({ candleTimeframeUnit: value as CandleTimeframeUnit })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--verb'>
                            <DropdownField label='Negate' value={condition.negate ? 'are_not' : 'are'} options={[{ value: 'are', label: 'ARE' }, { value: 'are_not', label: 'ARE NOT' }]} onChange={value => update({ negate: value === 'are_not' })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField
                                label='Candle direction'
                                value={condition.candleDirection}
                                options={[{ value: 'bullish', label: 'Bullish' }, { value: 'bearish', label: 'Bearish' }]}
                                onChange={value => update({ candleDirection: value as CandleDirection })}
                                noLabel
                            />
                        </div>
                    </>
                )}

                {condition.source === 'percentage' && (
                    <>
                        {rankIsGroup(condition.percentageRank) && (
                            <div className='dtl__strategy-control dtl__strategy-control--scope'>
                                <DropdownField
                                    label='Ranked group matching'
                                    value={condition.percentageScope}
                                    options={[{ value: 'any', label: 'Any Of' }, { value: 'all', label: 'All Of' }]}
                                    onChange={value => update({ percentageScope: value as RankedGroupScope })}
                                    noLabel
                                />
                            </div>
                        )}
                        <div className='dtl__strategy-control dtl__strategy-control--rank'>
                            <DropdownField label='Digit percentage rank' value={condition.percentageRank} options={PERCENTAGE_RANK_OPTIONS} onChange={value => update({ percentageRank: value as PercentageRank })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--verb'>
                            <DropdownField label='Negate' value={condition.negate ? (rankIsGroup(condition.percentageRank) ? 'are_not' : 'is_not') : (rankIsGroup(condition.percentageRank) ? 'are' : 'is')} options={rankIsGroup(condition.percentageRank) ? [{ value: 'are', label: 'ARE' }, { value: 'are_not', label: 'ARE NOT' }] : [{ value: 'is', label: 'IS' }, { value: 'is_not', label: 'IS NOT' }]} onChange={value => update({ negate: value === 'are_not' || value === 'is_not' })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Ranked digit test' value={condition.percentageTest} options={RANKED_DIGIT_TEST_OPTIONS} onChange={value => update({ percentageTest: value as RankedDigitTest })} noLabel />
                        </div>
                        {(condition.percentageTest === 'above' || condition.percentageTest === 'below') && (
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField label='Ranked digit value' value={condition.percentageValue} onChange={value => update({ percentageValue: Math.round(value) })} min={0} max={9} step={1} noLabel />
                            </div>
                        )}
                        {(condition.percentageTest === 'exact' || condition.percentageTest === 'exact_even' || condition.percentageTest === 'exact_odd') && (
                            <>
                                <div className='dtl__strategy-control dtl__strategy-control--target-mode'>
                                    <DropdownField
                                        label='Exact target source'
                                        value={condition.percentageTargetMode}
                                        options={[{ value: 'fixed', label: 'Digit' }, { value: 'ranked', label: 'Ranked Digit' }]}
                                        onChange={value => update({ percentageTargetMode: value as ComparisonTargetMode })}
                                        noLabel
                                    />
                                </div>
                                {condition.percentageTargetMode === 'fixed' ? (
                                    <div className='dtl__strategy-control dtl__strategy-control--number'>
                                        <NumberField label='Exact ranked digit target' value={condition.percentageValue} onChange={value => update({ percentageValue: Math.round(value) })} min={0} max={9} step={1} noLabel />
                                    </div>
                                ) : (
                                    <div className='dtl__strategy-control dtl__strategy-control--rank'>
                                        <DropdownField label='Exact ranked target' value={condition.percentageTargetRank} options={PERCENTAGE_RANK_OPTIONS} onChange={value => update({ percentageTargetRank: value as PercentageRank })} noLabel />
                                    </div>
                                )}
                            </>
                        )}
                        {condition.percentageTest === 'within_group' && (
                            <>
                                <div className='dtl__strategy-control dtl__strategy-control--group'>
                                    <DropdownField label='Percentage digit group' value={condition.percentageGroupPreset} options={DIGIT_GROUP_OPTIONS} onChange={value => update({ percentageGroupPreset: value as DigitGroupPreset })} noLabel />
                                </div>
                                {condition.percentageGroupPreset === 'custom' && (
                                    <div className='dtl__strategy-control dtl__strategy-control--custom'>
                                        <InlineTextField label='Custom percentage digit group' value={condition.percentageCustomGroup} onChange={value => update({ percentageCustomGroup: value })} placeholder='e.g. 1,3,5' />
                                    </div>
                                )}
                            </>
                        )}
                    </>
                )}

                {condition.source === 'live_candle' && (
                    <>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField
                                label='Live candle analysis'
                                value={condition.liveCandleSegment}
                                options={[
                                    { value: 'full', label: 'Whole Live Candle' },
                                    { value: 'beginning', label: 'Beginning' },
                                    { value: 'ending', label: 'Ending' },
                                ]}
                                onChange={value => update({ liveCandleSegment: value as LiveCandleSegment })}
                                noLabel
                            />
                        </div>
                        {condition.liveCandleSegment !== 'full' && (
                            <>
                                <div className='dtl__strategy-control dtl__strategy-control--number'>
                                    <NumberField label='Segment seconds' value={condition.liveCandleSeconds} onChange={value => update({ liveCandleSeconds: Math.round(value) })} min={1} max={86400} step={1} noLabel />
                                </div>
                                <span className='dtl__strategy-word'>SECONDS OF</span>
                            </>
                        )}
                        <span className='dtl__strategy-word'>LIVE</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField label='Live candle timeframe' value={condition.analysisTimeframe} onChange={value => update({ analysisTimeframe: Math.round(value) })} min={1} max={9999} step={1} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--unit'>
                            <DropdownField label='Live candle timeframe unit' value={condition.analysisTimeframeUnit} options={analysisTimeframeOptions} onChange={value => update({ analysisTimeframeUnit: value as CandleTimeframeUnit })} noLabel />
                        </div>
                        <span className='dtl__strategy-word'>CANDLE IS</span>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField
                                label='Live candle direction'
                                value={condition.liveCandleDirection}
                                options={[
                                    { value: 'any', label: 'Any Direction' },
                                    { value: 'bullish', label: 'Bullish' },
                                    { value: 'bearish', label: 'Bearish' },
                                    { value: 'neutral', label: 'Neutral' },
                                ]}
                                onChange={value => update({ liveCandleDirection: value as LiveCandleDirection })}
                                noLabel
                            />
                        </div>
                        {condition.liveCandleDirection === 'neutral' && (
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField label='Neutral body maximum percent' value={condition.liveCandleNeutralBodyPercent} onChange={value => update({ liveCandleNeutralBodyPercent: value })} min={0} max={100} step={0.1} noLabel />
                            </div>
                        )}
                        {condition.liveCandleSegment !== 'full' && (
                            <label className='dtl__strategy-check dtl__strategy-check--inline'>
                                <input type='checkbox' checked={condition.liveCandleOncePerCandle} onChange={event => update({ liveCandleOncePerCandle: event.target.checked })} />
                                <span>Trigger once per candle</span>
                            </label>
                        )}
                    </>
                )}

                {condition.source === 'indicator' && (
                    <>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Left indicator' value={condition.indicatorLeft} options={INDICATOR_OPERAND_OPTIONS} onChange={value => update({ indicatorLeft: value as IndicatorOperand })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--verb'>
                            <DropdownField label='Negate' value={condition.negate ? 'is_not' : 'is'} options={[{ value: 'is', label: 'IS' }, { value: 'is_not', label: 'IS NOT' }]} onChange={value => update({ negate: value === 'is_not' })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Indicator comparison' value={condition.indicatorComparison} options={[{ value: 'above', label: 'Above' }, { value: 'below', label: 'Below' }]} onChange={value => update({ indicatorComparison: value as IndicatorComparison })} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Right indicator' value={condition.indicatorRight} options={INDICATOR_OPERAND_OPTIONS} onChange={value => update({ indicatorRight: value as IndicatorOperand })} noLabel />
                        </div>
                        <span className='dtl__strategy-word'>ON</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField label='Indicator timeframe' value={condition.analysisTimeframe} onChange={value => update({ analysisTimeframe: Math.round(value) })} min={1} max={9999} step={1} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--unit'>
                            <DropdownField label='Indicator timeframe unit' value={condition.analysisTimeframeUnit} options={analysisTimeframeOptions} onChange={value => update({ analysisTimeframeUnit: value as CandleTimeframeUnit })} noLabel />
                        </div>
                        {(condition.indicatorLeft === 'price' || condition.indicatorRight === 'price') && (
                            <div className='dtl__strategy-control dtl__strategy-control--condition'>
                                <DropdownField label='Price source' value={condition.indicatorPriceApplied} options={APPLIED_PRICE_OPTIONS} onChange={value => update({ indicatorPriceApplied: value as AppliedPrice })} noLabel />
                            </div>
                        )}
                        {usesBollinger && (
                            <details className='dtl__strategy-advanced-settings'>
                                <summary>Bollinger settings</summary>
                                <div className='dtl__strategy-settings-grid'>
                                    <NumberField label='Period' value={condition.bollingerPeriod} onChange={value => update({ bollingerPeriod: Math.round(value) })} min={2} max={5000} step={1} />
                                    <NumberField label='Deviation' value={condition.bollingerDeviation} onChange={value => update({ bollingerDeviation: value })} min={0.001} max={100} step={0.001} />
                                    <NumberField label='Shift' value={condition.bollingerShift} onChange={value => update({ bollingerShift: Math.round(value) })} min={0} max={5000} step={1} />
                                    <DropdownField label='Applied price' value={condition.bollingerAppliedPrice} options={APPLIED_PRICE_OPTIONS} onChange={value => update({ bollingerAppliedPrice: value as AppliedPrice })} />
                                </div>
                            </details>
                        )}
                        {usesMovingAverage && (
                            <details className='dtl__strategy-advanced-settings'>
                                <summary>Moving average settings</summary>
                                <div className='dtl__strategy-settings-grid'>
                                    <NumberField label='Period' value={condition.movingAveragePeriod} onChange={value => update({ movingAveragePeriod: Math.round(value) })} min={2} max={5000} step={1} />
                                    <NumberField label='Shift' value={condition.movingAverageShift} onChange={value => update({ movingAverageShift: Math.round(value) })} min={0} max={5000} step={1} />
                                    <DropdownField
                                        label='Method'
                                        value={condition.movingAverageMethod}
                                        options={[
                                            { value: 'simple', label: 'Simple' },
                                            { value: 'exponential', label: 'Exponential' },
                                            { value: 'smoothed', label: 'Smoothed' },
                                            { value: 'linear_weighted', label: 'Linear Weighted' },
                                        ]}
                                        onChange={value => update({ movingAverageMethod: value as MovingAverageMethod })}
                                    />
                                    <DropdownField label='Applied price' value={condition.movingAverageAppliedPrice} options={APPLIED_PRICE_OPTIONS} onChange={value => update({ movingAverageAppliedPrice: value as AppliedPrice })} />
                                </div>
                            </details>
                        )}
                    </>
                )}

                {condition.source === 'market_structure' && (
                    <>
                        <span className='dtl__strategy-word'>WHEN</span>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField label='Market structure state' value={condition.marketStructureState} options={MARKET_STRUCTURE_OPTIONS} onChange={value => update({ marketStructureState: value as MarketStructureState })} noLabel />
                        </div>
                        <span className='dtl__strategy-word'>ON</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField label='Structure timeframe' value={condition.analysisTimeframe} onChange={value => update({ analysisTimeframe: Math.round(value) })} min={1} max={9999} step={1} noLabel />
                        </div>
                        <div className='dtl__strategy-control dtl__strategy-control--unit'>
                            <DropdownField label='Structure timeframe unit' value={condition.analysisTimeframeUnit} options={analysisTimeframeOptions} onChange={value => update({ analysisTimeframeUnit: value as CandleTimeframeUnit })} noLabel />
                        </div>
                        <details className='dtl__strategy-advanced-settings'>
                            <summary>Zone detection settings</summary>
                            <div className='dtl__strategy-settings-grid'>
                                <NumberField label='Closed candles' value={condition.marketStructureLookback} onChange={value => update({ marketStructureLookback: Math.round(value) })} min={20} max={5000} step={1} />
                                <NumberField label='Swing radius' value={condition.marketStructureSwingRadius} onChange={value => update({ marketStructureSwingRadius: Math.round(value) })} min={1} max={20} step={1} />
                                <NumberField label='Minimum touches' value={condition.marketStructureMinimumTouches} onChange={value => update({ marketStructureMinimumTouches: Math.round(value) })} min={1} max={20} step={1} />
                                <NumberField label='Zone width (ATR)' value={condition.marketStructureZoneAtrMultiplier} onChange={value => update({ marketStructureZoneAtrMultiplier: value })} min={0.05} max={10} step={0.05} />
                                <NumberField label='Minimum strength' value={condition.marketStructureMinimumStrength} onChange={value => update({ marketStructureMinimumStrength: value })} min={0} max={1} step={0.05} />
                                <NumberField label='Maximum retests' value={condition.marketStructureMaximumRetests} onChange={value => update({ marketStructureMaximumRetests: Math.round(value) })} min={0} max={100} step={1} />
                                <NumberField label='Impulse strength (ATR)' value={condition.marketStructureImpulseAtrMultiplier} onChange={value => update({ marketStructureImpulseAtrMultiplier: value })} min={0.1} max={20} step={0.1} />
                            </div>
                        </details>
                    </>
                )}

                {condition.source === 'time' && (
                    <>
                        <span className='dtl__strategy-word'>WHEN</span>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField
                                label='Time condition type'
                                value={condition.timeCondition || 'second_in_minute'}
                                options={TIME_CONDITION_OPTIONS}
                                onChange={value => update({ timeCondition: value as any })}
                                noLabel
                            />
                        </div>
                        <span className='dtl__strategy-word'>BETWEEN</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField
                                label='Start second'
                                value={condition.timeStart ?? 0}
                                onChange={value => update({ timeStart: Math.round(value) })}
                                min={0}
                                max={condition.timeCondition === 'second_in_minute' ? 59 : 3599}
                                step={1}
                                noLabel
                            />
                        </div>
                        <span className='dtl__strategy-word'>AND</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField
                                label='End second'
                                value={condition.timeEnd ?? (condition.timeCondition === 'second_in_minute' ? 29 : 1800)}
                                onChange={value => update({ timeEnd: Math.round(value) })}
                                min={0}
                                max={condition.timeCondition === 'second_in_minute' ? 59 : 3599}
                                step={1}
                                noLabel
                            />
                        </div>
                    </>
                )}

                {condition.source === 'streak' && (
                    <>
                        <span className='dtl__strategy-word'>WHEN</span>
                        <div className='dtl__strategy-control dtl__strategy-control--condition'>
                            <DropdownField
                                label='Streak type'
                                value={condition.streakType || 'loss'}
                                options={STREAK_TYPE_OPTIONS}
                                onChange={value => update({ streakType: value as any })}
                                noLabel
                            />
                        </div>
                        <span className='dtl__strategy-word'>STREAK REACHES</span>
                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                            <NumberField
                                label='Streak count'
                                value={condition.streakCount ?? 3}
                                onChange={value => update({ streakCount: Math.round(value) })}
                                min={1}
                                max={1000}
                                step={1}
                                noLabel
                            />
                        </div>
                    </>
                )}
            </div>
            {showBlockConfirmation && (
                <BlockConfirmationEditor
                    confirmation={condition.confirmation!}
                    onConfirmationChange={confirmation => update({ confirmation })}
                />
            )}
            {showActions && <div className='dtl__strategy-condition-actions'>
                {removable && (
                    <button className='dtl__strategy-action-btn dtl__strategy-action-btn--remove' onClick={onDelete} title='Remove condition' aria-label='Remove condition'>
                        <span aria-hidden='true'>&minus;</span>
                    </button>
                )}
                {canAddConditions && (
                    <div className='dtl__strategy-insert-menu' ref={insertMenuRef}>
                        <button
                            className='dtl__strategy-action-btn dtl__strategy-action-btn--add'
                            onClick={() => setInsertMenuOpen(current => !current)}
                            title='Add condition below'
                            aria-label='Add condition below'
                        >
                            <span aria-hidden='true'>+</span>
                        </button>
                        {insertMenuOpen && (
                            <div className='dtl__strategy-insert-popup'>
                                <button onClick={() => { onInsert('AND IF'); setInsertMenuOpen(false); }}>AND IF</button>
                                <button onClick={() => { onInsert('AND'); setInsertMenuOpen(false); }}>AND</button>
                            </div>
                        )}
                    </div>
                )}
            </div>}
        </div>
    );
};

const BranchChainEditor: React.FC<{
    chain: SetupChain;
    conditions: StrategyCondition[];
    onChange: (chain: SetupChain) => void;
}> = ({ chain, conditions, onChange }) => {
    const blocks = conditions.map((condition, index) => ({ value: condition.id, label: `Block ${index + 1}` }));
    const targets = [
        { value: 'next', label: 'Next Block' },
        { value: 'execute', label: 'Trade' },
        { value: 'reset', label: 'Restart This Branch' },
        ...blocks.map(block => ({ value: block.value, label: block.label })),
    ];
    const normalizedStart = blocks.some(block => block.value === chain.startBlockId)
        ? chain.startBlockId
        : blocks[0]?.value || '';

    return (
        <section className='dtl__strategy-branch-chain'>
            <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                <span className='dtl__strategy-keyword'>CHAIN OF CONFIRMATION</span>
                <DropdownField
                    label='Chain confirmation mode'
                    value={chain.mode}
                    options={[
                        { value: 'sequential', label: 'Follow Block to Block' },
                        { value: 'custom', label: 'Custom Route' },
                    ]}
                    onChange={value => onChange({ ...chain, mode: value as SetupChain['mode'] })}
                    noLabel
                />
            </div>
            {chain.mode === 'custom' && (
                <div className='dtl__strategy-chain-routes'>
                    <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                        <span className='dtl__strategy-word'>START FROM</span>
                        <DropdownField
                            label='Starting block'
                            value={normalizedStart}
                            options={blocks}
                            onChange={startBlockId => onChange({ ...chain, startBlockId })}
                            noLabel
                        />
                    </div>
                    {chain.routes.map((route, routeIndex) => (
                        <div className='dtl__strategy-composer dtl__strategy-composer--nested' key={route.id}>
                            <span className='dtl__strategy-word'>THEN</span>
                            <DropdownField
                                label='Route destination'
                                value={route.to}
                                options={targets}
                                onChange={to => onChange({
                                    ...chain,
                                    routes: chain.routes.map(current => current.id === route.id ? { ...current, to } : current),
                                })}
                                noLabel
                            />
                            <span className='dtl__strategy-word'>WHEN</span>
                            <DropdownField
                                label='Previous block'
                                value={route.fromBlockId}
                                options={blocks}
                                onChange={fromBlockId => onChange({
                                    ...chain,
                                    routes: chain.routes.map(current => current.id === route.id ? { ...current, fromBlockId } : current),
                                })}
                                noLabel
                            />
                            <DropdownField
                                label='Route event'
                                value={route.event}
                                options={[
                                    { value: 'confirmed', label: 'When Confirmed' },
                                    { value: 'expired', label: 'When Expired' },
                                    { value: 'failed', label: 'When Invalidated' },
                                ]}
                                onChange={event => onChange({
                                    ...chain,
                                    routes: chain.routes.map(current => current.id === route.id
                                        ? { ...current, event: event as typeof route.event }
                                        : current),
                                })}
                                noLabel
                            />
                            <button
                                className='dtl__strategy-action-btn dtl__strategy-action-btn--remove'
                                onClick={() => onChange({ ...chain, routes: chain.routes.filter(current => current.id !== route.id) })}
                                title={`Remove route ${routeIndex + 1}`}
                                aria-label={`Remove route ${routeIndex + 1}`}
                            >
                                <span aria-hidden='true'>&minus;</span>
                            </button>
                        </div>
                    ))}
                    <button
                        className='dtl__strategy-secondary-action'
                        onClick={() => onChange({
                            ...chain,
                            routes: [...chain.routes, {
                                id: `setup-route-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                fromBlockId: normalizedStart,
                                event: 'confirmed',
                                to: 'next',
                            }],
                        })}
                    >
                        + Add Route
                    </button>
                </div>
            )}
        </section>
    );
};

// Retained while legacy entry-point records remain schema-compatible; it is no longer rendered.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const EntryPointEditor: React.FC<{
    entryPoint: StrategyEntryPoint;
    onChange: (entryPoint: StrategyEntryPoint) => void;
}> = ({ entryPoint, onChange }) => {
    const sourceOptions = [
        { value: 'digits', label: 'Digits' },
        { value: 'moves', label: 'Movements' },
        { value: 'candles', label: 'Candles' },
        { value: 'percentage', label: 'Digit Percentage' },
        { value: 'live_candle', label: 'Live Candle Segment' },
        { value: 'indicator', label: 'Indicators' },
        { value: 'market_structure', label: 'Market Structure' },
        { value: 'time', label: 'Time' },
        { value: 'streak', label: 'Streak' },
        { value: 'strike', label: 'Strike Price' },
    ];
    return (
        <div className='dtl__strategy-entry-point dtl__strategy-entry-point--inside-action'>
            <label className='dtl__strategy-landing-toggle'>
                <input
                    type='checkbox'
                    checked={entryPoint.enabled}
                    onChange={event => onChange({ ...entryPoint, enabled: event.target.checked })}
                />
                <span className='dtl__strategy-auto-track' aria-hidden='true' />
                <span>Entry Point</span>
                <span className='dtl__strategy-landing-status'>{entryPoint.enabled ? 'Enabled' : 'Optional'}</span>
            </label>
            {entryPoint.enabled && (
                <div className='dtl__strategy-entry-point-body'>
                    <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                        <span className='dtl__strategy-keyword'>FINALLY WAIT FOR</span>
                        <DropdownField
                            label='Entry point mode'
                            value={entryPoint.mode}
                            options={[
                                { value: 'manual', label: 'Manual Trigger' },
                                { value: 'smart', label: 'Smart Trigger' },
                            ]}
                            onChange={mode => onChange({ ...entryPoint, mode: mode as StrategyEntryPoint['mode'] })}
                            noLabel
                        />
                        <DropdownField
                            label='Entry point source'
                            value={entryPoint.source}
                            options={sourceOptions}
                            onChange={value => {
                                const source = value as StrategyEntryPoint['source'];
                                onChange({
                                    ...entryPoint,
                                    source,
                                    condition: source === 'strike'
                                        ? entryPoint.condition
                                        : createDefaultCondition(source),
                                });
                            }}
                            noLabel
                        />
                        {entryPoint.mode === 'smart' && (
                            <>
                                <span className='dtl__strategy-word'>FRESH WINDOW</span>
                                <NumberField
                                    label='Smart analysis window seconds'
                                    value={entryPoint.analysisWindowSeconds}
                                    onChange={analysisWindowSeconds => onChange({ ...entryPoint, analysisWindowSeconds: Math.round(analysisWindowSeconds) })}
                                    min={1}
                                    max={3600}
                                    step={1}
                                    noLabel
                                />
                                <span className='dtl__strategy-word'>SECONDS</span>
                            </>
                        )}
                    </div>
                    {entryPoint.source === 'strike' ? (
                        <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                            <span className='dtl__strategy-word'>PRICE IS</span>
                            <DropdownField
                                label='Strike comparison'
                                value={entryPoint.strikeOperator}
                                options={[
                                    { value: 'above', label: 'Above' },
                                    { value: 'below', label: 'Below' },
                                    { value: 'equal', label: 'Equal To' },
                                ]}
                                onChange={strikeOperator => onChange({
                                    ...entryPoint,
                                    strikeOperator: strikeOperator as StrategyEntryPoint['strikeOperator'],
                                })}
                                noLabel
                            />
                            <NumberField
                                label='Strike price'
                                value={entryPoint.strikeValue}
                                onChange={strikeValue => onChange({ ...entryPoint, strikeValue })}
                                min={0}
                                max={Number.MAX_SAFE_INTEGER}
                                step={0.00001}
                                noLabel
                            />
                        </div>
                    ) : (
                        <StrategyConditionEditor
                            condition={entryPoint.condition}
                            index={0}
                            marker='WHEN'
                            removable={false}
                            canAddConditions={false}
                            showActions={false}
                            showBlockConfirmation={false}
                            onInsert={() => undefined}
                            onDelete={() => undefined}
                            onChange={condition => onChange({ ...entryPoint, source: condition.source, condition })}
                        />
                    )}
                    <BlockConfirmationEditor
                        label='THEN CONFIRM ENTRY'
                        confirmation={entryPoint.confirmation}
                        onConfirmationChange={confirmation => onChange({ ...entryPoint, confirmation })}
                    />
                </div>
            )}
        </div>
    );
};

type BranchActionConfig = StrategyTradeAction;

const BranchTradeActionEditor: React.FC<{
    label: string;
    actionIndex: number;
    actionCount: number;
    actionConfig: BranchActionConfig;
    onActionChange: (action: BranchActionConfig) => void;
    onAdd: () => void;
    onRemove: () => void;
    canRemove: boolean;
}> = ({ label, actionIndex, actionCount, actionConfig, onActionChange, onAdd, onRemove, canRemove }) => {
    const actionLimits = getStrategyDurationLimits(actionConfig.action, actionConfig.actionDurationUnit);
    const durationOptions = DURATION_UNIT_OPTIONS.map(option => ({
        value: option.value,
        label: actionConfig.actionDuration === 1 ? option.label.replace(/s$/, '') : option.label,
    }));
    const actionOptions = Array.from({ length: actionCount }, (_, index) => ({
        value: String(index),
        label: index === 0 ? '#0 Primary' : `#${index}`,
    }));
    const routeOptions = [
        { value: 'return_to_primary', label: 'Return to #0 Primary' },
        { value: 'stay_here', label: `Stay on #${actionIndex}` },
        ...Array.from({ length: actionCount }, (_, index) => ({ value: `goto:${index}`, label: `Go to #${index}` })),
    ];
    const changeAction = (value: string) => {
        const action = value as PredictionSide;
        const actionDurationUnit = action === 'rise' || action === 'fall'
            ? actionConfig.actionDurationUnit
            : 't';
        const limits = getStrategyDurationLimits(action, actionDurationUnit);
        onActionChange({
            ...actionConfig,
            action,
            actionDurationUnit,
            actionDuration: Math.min(limits.max, Math.max(limits.min, actionConfig.actionDuration)),
        });
    };

    return (
        <section className='dtl__strategy-trade-block dtl__strategy-trade-block--branch'>
            <div className='dtl__strategy-trade-block-header'>
                <div className='dtl__strategy-trade-block-title'>
                    <span className='dtl__strategy-chained-badge'>#{actionIndex}</span>
                    <Text size='xs' weight='bold' color='less-prominent'>{label}</Text>
                </div>
                <div className='dtl__strategy-condition-actions'>
                    <button type='button' className='dtl__strategy-condition-add' onClick={onAdd} title='Add another trade action' aria-label='Add trade action'>+</button>
                    {canRemove && (
                        <button type='button' className='dtl__strategy-condition-remove' onClick={onRemove} title='Remove trade action' aria-label='Remove trade action'>
                            <Icon icon='IcTrash' aria-hidden='true' />
                        </button>
                    )}
                </div>
            </div>
            {actionIndex > 0 && (
                <>
                    <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                        <span className='dtl__strategy-routing-word'>IF</span>
                        <DropdownField label='Result of action' value={String(actionConfig.activateAfterAction ?? Math.max(0, actionIndex - 1))} options={actionOptions.filter(option => Number(option.value) !== actionIndex)} onChange={value => onActionChange({ ...actionConfig, activateAfterAction: Number(value) })} noLabel />
                        <DropdownField label='Trade result' value={actionConfig.activateOnResult || 'loss'} options={[{ value: 'win', label: 'Wins' }, { value: 'loss', label: 'Losses' }, { value: 'any', label: 'Settles' }]} onChange={value => onActionChange({ ...actionConfig, activateOnResult: value as 'win' | 'loss' | 'any' })} noLabel />
                        <span className='dtl__strategy-word'>REACHES</span>
                        <NumberField label='Result count' value={actionConfig.activateOnCount || 1} onChange={value => onActionChange({ ...actionConfig, activateOnCount: Math.max(1, Math.round(value)) })} min={1} max={999} step={1} noLabel />
                        <span className='dtl__strategy-word'>THEN</span>
                    </div>
                    <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                        <span className='dtl__strategy-routing-word'>EXECUTE</span>
                        <DropdownField label='Execution timing' value={actionConfig.executionMode || 'immediate'} options={CHAINED_EXECUTION_MODE_OPTIONS} onChange={value => onActionChange({ ...actionConfig, executionMode: value as ChainedActionExecutionMode })} noLabel />
                    </div>
                </>
            )}
            <div className='dtl__strategy-composer dtl__strategy-composer--trade'>
                <span className='dtl__strategy-keyword'>THEN TRADE</span>
                <DropdownField
                    label='Contract to trade'
                    value={actionConfig.action}
                    options={STRATEGY_ACTION_OPTIONS}
                    onChange={changeAction}
                    noLabel
                />
                {actionRequiresBarrier(actionConfig.action) && (
                    <>
                        <div className='dtl__barrier-mode-toggle dtl__barrier-mode-toggle--strategy'>
                            {BARRIER_MODE_OPTIONS.map(mode => (
                                <button
                                    key={mode.value}
                                    className={classNames('dtl__barrier-mode-btn', {
                                        'dtl__barrier-mode-btn--active': (actionConfig.actionBarrierMode || 'manual') === mode.value,
                                    })}
                                    onClick={() => onActionChange({ ...actionConfig, actionBarrierMode: mode.value as BarrierMode })}
                                >
                                    <Text size='xxs' color={(actionConfig.actionBarrierMode || 'manual') === mode.value ? 'prominent' : 'general'}>
                                        {mode.label}
                                    </Text>
                                </button>
                            ))}
                        </div>
                        {(actionConfig.actionBarrierMode || 'manual') === 'manual' ? (
                            <NumberField
                                label={actionConfig.action === 'matches' || actionConfig.action === 'differs' ? 'Prediction digit' : 'Barrier digit'}
                                value={actionConfig.actionValue}
                                onChange={actionValue => onActionChange({ ...actionConfig, actionValue: Math.round(actionValue) })}
                                min={0}
                                max={9}
                                step={1}
                                noLabel
                            />
                        ) : (
                            <>
                                <DropdownField
                                    label='Ranked barrier'
                                    value={actionConfig.actionBarrierRank || 'most_1'}
                                    options={PERCENTAGE_RANK_OPTIONS}
                                    onChange={actionBarrierRank => onActionChange({
                                        ...actionConfig,
                                        actionBarrierRank: actionBarrierRank as PercentageRank,
                                    })}
                                    noLabel
                                />
                                <NumberField
                                    label='Rank sample ticks'
                                    value={actionConfig.actionBarrierLookback || 1000}
                                    onChange={actionBarrierLookback => onActionChange({
                                        ...actionConfig,
                                        actionBarrierLookback: Math.min(20000, Math.max(10, Math.round(actionBarrierLookback))),
                                    })}
                                    min={10}
                                    max={20000}
                                    step={1}
                                    noLabel
                                />
                            </>
                        )}
                    </>
                )}
                <span className='dtl__strategy-word'>FOR</span>
                <NumberField
                    label='Trade duration'
                    value={actionConfig.actionDuration}
                    onChange={actionDuration => onActionChange({
                        ...actionConfig,
                        actionDuration: Math.min(actionLimits.max, Math.max(actionLimits.min, Math.round(actionDuration))),
                    })}
                    min={actionLimits.min}
                    max={actionLimits.max}
                    step={1}
                    noLabel
                />
                {actionConfig.action === 'rise' || actionConfig.action === 'fall' ? (
                    <DropdownField
                        label='Trade duration unit'
                        value={actionConfig.actionDurationUnit}
                        options={durationOptions}
                        onChange={value => {
                            const actionDurationUnit = value as DurationUnit;
                            const limits = getStrategyDurationLimits(actionConfig.action, actionDurationUnit);
                            onActionChange({
                                ...actionConfig,
                                actionDurationUnit,
                                actionDuration: Math.min(limits.max, Math.max(limits.min, actionConfig.actionDuration)),
                            });
                        }}
                        noLabel
                    />
                ) : (
                    <span className='dtl__strategy-unit-value'>{actionConfig.actionDuration === 1 ? 'Tick' : 'Ticks'}</span>
                )}
            </div>
            {actionIndex > 0 && (
                <div className='dtl__strategy-chained-routing'>
                    <div className='dtl__strategy-routing-row'>
                        <span className='dtl__strategy-routing-word'>ON WIN →</span>
                        <DropdownField value={stringifyChainedRoute(actionConfig.onWinRoute || 'return_to_primary')} options={routeOptions} onChange={value => onActionChange({ ...actionConfig, onWinRoute: parseChainedRoute(value) })} noLabel />
                    </div>
                    <div className='dtl__strategy-routing-row'>
                        <span className='dtl__strategy-routing-word'>ON LOSS →</span>
                        <DropdownField value={stringifyChainedRoute(actionConfig.onLossRoute || 'return_to_primary')} options={routeOptions} onChange={value => onActionChange({ ...actionConfig, onLossRoute: parseChainedRoute(value) })} noLabel />
                    </div>
                </div>
            )}
        </section>
    );
};

const StrategyBuilderEditor: React.FC<StrategyBuilderEditorProps> = ({
    strategies,
    session,
    journal,
    executionSettings,
    onExecutionSettingsChange,
    onAdd,
    onUpdate,
    onToggle,
    onDuplicate,
    onDelete,
    onDeleteMany,
}) => {
    const [draft, setDraft] = useState<StrategyDraft>(createDefaultStrategyDraft);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [recommendations, setRecommendations] = useState<TAdminGuide[]>([]);
    const [recommendationsLoaded, setRecommendationsLoaded] = useState(false);
    const [recommendationsLoading, setRecommendationsLoading] = useState(false);
    const recommendationsRef = useRef<HTMLDetailsElement>(null);
    const updateDraft = (patch: Partial<StrategyDraft>) => setDraft(current => ({ ...current, ...patch }));
    const actionLimits = getStrategyDurationLimits(draft.action, draft.actionDurationUnit);
    const usesMovementConfirmation = [
        'exact_same',
        'at_least_same',
        'exact_opposite',
        'at_least_opposite',
        'sequence_breakout',
    ].includes(draft.confirmation.mode);
    const usesDigitBreakoutConfirmation = [
        'digit_sequence_breakout',
        'breakout_reappearance',
        'breakout_reappearance_second_breakout',
    ].includes(draft.confirmation.mode);
    const usesReappearanceConfirmation = [
        'breakout_reappearance',
        'breakout_reappearance_second_breakout',
    ].includes(draft.confirmation.mode);
    const usesSecondBreakoutConfirmation = draft.confirmation.mode === 'breakout_reappearance_second_breakout';
    const usesConfirmationLanding = draft.confirmation.mode === 'sequence_breakout' || usesDigitBreakoutConfirmation;
    const usesCandlePatternConfirmation = draft.confirmation.mode === 'candle_pattern';
    const usesCandleTimingConfirmation = draft.confirmation.mode === 'candle_timing';
    const timingCandleSeconds = getCandleTimeframeSeconds(
        draft.confirmation.timingTimeframe,
        draft.confirmation.timingTimeframeUnit,
    );
    const timingWindowMaximum = Math.max(1, Math.floor(
        timingCandleSeconds /
        getCandleTimeframeSeconds(1, draft.confirmation.timingWindowUnit),
    ));
    const timingWindowUnitOptions = ([
        { value: 's' as const, label: draft.confirmation.timingWindow === 1 ? 'Second' : 'Seconds' },
        { value: 'm' as const, label: draft.confirmation.timingWindow === 1 ? 'Minute' : 'Minutes' },
        { value: 'h' as const, label: draft.confirmation.timingWindow === 1 ? 'Hour' : 'Hours' },
        { value: 'd' as const, label: draft.confirmation.timingWindow === 1 ? 'Day' : 'Days' },
    ]).filter(option => getCandleTimeframeSeconds(1, option.value) <= timingCandleSeconds);
    const updateTimingCandle = (value: number, unit: CandleTimeframeUnit) => {
        const nextTimeframe = Math.max(1, Math.round(value));
        const nextCandleSeconds = getCandleTimeframeSeconds(nextTimeframe, unit);
        const nextWindowUnit = getCandleTimeframeSeconds(1, draft.confirmation.timingWindowUnit) <= nextCandleSeconds
            ? draft.confirmation.timingWindowUnit
            : 's';
        const nextMaximum = Math.max(1, Math.floor(
            nextCandleSeconds / getCandleTimeframeSeconds(1, nextWindowUnit),
        ));
        updateDraft({
            confirmation: {
                ...draft.confirmation,
                timingTimeframe: nextTimeframe,
                timingTimeframeUnit: unit,
                timingWindowUnit: nextWindowUnit,
                timingWindow: Math.min(draft.confirmation.timingWindow, nextMaximum),
            },
        });
    };
    const selectedStrategyIds = executionSettings.selectedStrategyIds;
    const allStrategiesSelected = strategies.length > 0 && selectedStrategyIds.length === strategies.length;
    const selectedEnabledStrategies = strategies.filter(strategy => strategy.enabled && selectedStrategyIds.includes(strategy.id));
    const hedgeCompatibilityError = executionSettings.mode === 'hedging'
        ? getHedgeCompatibilityError(selectedEnabledStrategies)
        : null;
    const numberedBlocks = draft.conditionGroups.flatMap(group => group.conditions).map((condition, index) => ({
        value: condition.id,
        label: `Block ${index + 1}`,
    }));
    const chainTargetOptions = [
        { value: 'next', label: 'Then next block' },
        { value: 'execute', label: 'Then trade' },
        { value: 'reset', label: 'Then restart analysis' },
        ...numberedBlocks.map(block => ({ value: block.value, label: `Then ${block.label}` })),
    ];
    const entrySourceOptions = [
        { value: 'digits', label: 'Digits' },
        { value: 'moves', label: 'Movements' },
        { value: 'candles', label: 'Candles' },
        { value: 'percentage', label: 'Digit Percentage' },
        { value: 'live_candle', label: 'Live Candle Segment' },
        { value: 'indicator', label: 'Indicators' },
        { value: 'market_structure', label: 'Market Structure' },
        { value: 'time', label: 'Time' },
        { value: 'streak', label: 'Streak' },
        { value: 'strike', label: 'Strike Price' },
    ];

    const resetBuilder = () => {
        setDraft(createDefaultStrategyDraft());
        setEditingId(null);
    };

    const loadRecommendedStrategy = useCallback((recommendation: TAdminGuide) => {
        if (!recommendation.strategy_json) return;
        const normalized = normalizeStrategyRule(recommendation.strategy_json as unknown as Partial<StrategyRule>);
        onAdd(toStrategyDraft(normalized));
        if (recommendationsRef.current) recommendationsRef.current.open = false;
        botNotification(`"${recommendation.title}" is saved and ready in your strategies.`, undefined, { className: 'success-toast' });
    }, [onAdd]);

    useEffect(() => {
        const consumeQueuedStrategy = () => {
            const queued = consumeRecommendedStrategy();
            if (queued) loadRecommendedStrategy(queued);
        };

        consumeQueuedStrategy();
        window.addEventListener(RECOMMENDED_STRATEGY_QUEUED_EVENT, consumeQueuedStrategy);
        return () => window.removeEventListener(RECOMMENDED_STRATEGY_QUEUED_EVENT, consumeQueuedStrategy);
    }, [loadRecommendedStrategy]);

    const updateCondition = (groupId: string, conditionId: string, nextCondition: StrategyCondition) => {
        const nextGroups = draft.conditionGroups.map(group =>
            group.id === groupId
                ? { ...group, conditions: group.conditions.map(c => c.id === conditionId ? nextCondition : c) }
                : group,
        );
        const nextConditions = nextGroups.flatMap(group => group.conditions);
        updateDraft({ conditionGroups: nextGroups, conditions: nextConditions });
    };

    const updateBranchChain = (groupId: string, setupChain: SetupChain) => {
        const groupIndex = draft.conditionGroups.findIndex(group => group.id === groupId);
        const nextGroups = draft.conditionGroups.map(group => group.id === groupId ? { ...group, setupChain } : group);
        updateDraft({
            conditionGroups: nextGroups,
            ...(groupIndex === 0 ? { setupChain } : {}),
        });
    };

    const updateBranchAction = (groupId: string, actionId: string, actionConfig: BranchActionConfig) => {
        const groupIndex = draft.conditionGroups.findIndex(group => group.id === groupId);
        const nextGroups = draft.conditionGroups.map(group => {
            if (group.id !== groupId) return group;
            const tradeActions = group.tradeActions?.length
                ? group.tradeActions.map(action => action.id === actionId ? actionConfig : action)
                : [actionConfig];
            const primary = tradeActions[0];
            return {
                ...group,
                tradeActions,
                actionOverride: groupIndex === 0 || !primary ? group.actionOverride : {
                    action: primary.action,
                    actionValue: primary.actionValue,
                    actionBarrierMode: primary.actionBarrierMode,
                    actionBarrierRank: primary.actionBarrierRank,
                    actionBarrierLookback: primary.actionBarrierLookback,
                    actionDuration: primary.actionDuration,
                    actionDurationUnit: primary.actionDurationUnit,
                },
            };
        });
        const primary = nextGroups[groupIndex]?.tradeActions?.[0];
        updateDraft({
            conditionGroups: nextGroups,
            ...(groupIndex === 0 && primary ? {
                action: primary.action,
                actionValue: primary.actionValue,
                actionBarrierMode: primary.actionBarrierMode,
                actionBarrierRank: primary.actionBarrierRank,
                actionBarrierLookback: primary.actionBarrierLookback,
                actionDuration: primary.actionDuration,
                actionDurationUnit: primary.actionDurationUnit,
            } : {}),
        });
    };

    const addBranchAction = (groupId: string, afterIndex: number) => {
        const nextGroups = draft.conditionGroups.map(group => {
            if (group.id !== groupId || (group.tradeActions?.length || 0) >= 10) return group;
            const source: StrategyTradeAction = group.tradeActions?.[afterIndex] || group.tradeActions?.[0] || {
                id: `trade-action-primary-${group.id}`,
                action: draft.action,
                actionValue: draft.actionValue,
                actionBarrierMode: draft.actionBarrierMode,
                actionBarrierRank: draft.actionBarrierRank,
                actionBarrierLookback: draft.actionBarrierLookback,
                actionDuration: draft.actionDuration,
                actionDurationUnit: draft.actionDurationUnit,
            };
            const nextAction: StrategyTradeAction = {
                ...source,
                id: `trade-action-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                activateAfterAction: afterIndex,
                activateOnResult: 'loss',
                activateOnCount: 1,
                executionMode: 'immediate',
                onWinRoute: 'return_to_primary',
                onLossRoute: 'return_to_primary',
            };
            const existing = group.tradeActions?.length ? group.tradeActions : [source];
            const tradeActions = [...existing];
            tradeActions.splice(afterIndex + 1, 0, nextAction);
            return { ...group, tradeActions };
        });
        updateDraft({ conditionGroups: nextGroups });
    };

    const removeBranchAction = (groupId: string, actionId: string) => {
        const groupIndex = draft.conditionGroups.findIndex(group => group.id === groupId);
        const nextGroups = draft.conditionGroups.map(group => {
            if (group.id !== groupId) return group;
            const removedIndex = (group.tradeActions || []).findIndex(action => action.id === actionId);
            const remapIndex = (index: number) => index === removedIndex
                ? Math.max(0, removedIndex - 1)
                : index > removedIndex ? index - 1 : index;
            const remapRoute = (route: StrategyTradeAction['onWinRoute']) =>
                typeof route === 'object' && route !== null ? { goto: remapIndex(route.goto) } : route;
            const tradeActions = (group.tradeActions || [])
                .filter(action => action.id !== actionId)
                .map((action, index) => ({
                    ...action,
                    activateAfterAction: index === 0 ? 0 : remapIndex(action.activateAfterAction ?? index - 1),
                    onWinRoute: remapRoute(action.onWinRoute),
                    onLossRoute: remapRoute(action.onLossRoute),
                }));
            const primary = tradeActions[0];
            return {
                ...group,
                tradeActions,
                actionOverride: groupIndex === 0 || !primary ? group.actionOverride : {
                    action: primary.action,
                    actionValue: primary.actionValue,
                    actionBarrierMode: primary.actionBarrierMode,
                    actionBarrierRank: primary.actionBarrierRank,
                    actionBarrierLookback: primary.actionBarrierLookback,
                    actionDuration: primary.actionDuration,
                    actionDurationUnit: primary.actionDurationUnit,
                },
            };
        });
        const primary = nextGroups[groupIndex]?.tradeActions?.[0];
        updateDraft({
            conditionGroups: nextGroups,
            ...(groupIndex === 0 && primary ? {
                action: primary.action,
                actionValue: primary.actionValue,
                actionBarrierMode: primary.actionBarrierMode,
                actionBarrierRank: primary.actionBarrierRank,
                actionBarrierLookback: primary.actionBarrierLookback,
                actionDuration: primary.actionDuration,
                actionDurationUnit: primary.actionDurationUnit,
            } : {}),
        });
    };

    const deleteCondition = (groupId: string, conditionId: string) => {
        const nextGroups = draft.conditionGroups.map(group =>
            group.id === groupId
                ? { ...group, conditions: group.conditions.filter(c => c.id !== conditionId) }
                : group,
        );
        const nextConditions = nextGroups.flatMap(group => group.conditions);
        updateDraft({ conditionGroups: nextGroups, conditions: nextConditions });
    };

    const insertCondition = (groupId: string, afterIndex: number, label: 'AND IF' | 'AND') => {
        const newCondition = { ...createDefaultCondition(), marker: label };
        const nextGroups = draft.conditionGroups.map(group => {
            if (group.id !== groupId) return group;
            const insertAt = afterIndex + 1;
            const conditions = [...group.conditions];
            if (conditions.length >= 20) return group;
            conditions.splice(insertAt, 0, newCondition);
            return { ...group, conditions };
        });
        const nextConditions = nextGroups.flatMap(group => group.conditions);
        updateDraft({ conditionGroups: nextGroups, conditions: nextConditions });
    };

    const addOrIfGroup = () => {
        setDraft(current => {
            if (current.conditionGroups.length >= 10) return current;
            const newGroup = {
                ...createDefaultConditionGroup(),
                tradeActions: [{
                    id: `trade-action-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    action: current.action,
                    actionValue: current.actionValue,
                    actionBarrierMode: current.actionBarrierMode,
                    actionBarrierRank: current.actionBarrierRank,
                    actionBarrierLookback: current.actionBarrierLookback,
                    actionDuration: current.actionDuration,
                    actionDurationUnit: current.actionDurationUnit,
                }],
                actionOverride: {
                    action: current.action,
                    actionValue: current.actionValue,
                    actionBarrierMode: current.actionBarrierMode,
                    actionBarrierRank: current.actionBarrierRank,
                    actionBarrierLookback: current.actionBarrierLookback,
                    actionDuration: current.actionDuration,
                    actionDurationUnit: current.actionDurationUnit,
                },
            };
            const conditionGroups = [...current.conditionGroups, newGroup];
            return {
                ...current,
                conditionGroups,
                conditions: conditionGroups.flatMap(group => group.conditions),
            };
        });
    };

    const deleteGroup = (groupId: string) => {
        const nextGroups = draft.conditionGroups.filter(group => group.id !== groupId);
        const nextConditions = nextGroups.flatMap(group => group.conditions);
        updateDraft({ conditionGroups: nextGroups, conditions: nextConditions });
    };

    const changeAction = (value: string) => {
        const action = value as PredictionSide;
        const actionDurationUnit: DurationUnit = action === 'rise' || action === 'fall' ? draft.actionDurationUnit : 't';
        const limits = getStrategyDurationLimits(action, actionDurationUnit);
        updateDraft({
            action,
            actionDurationUnit,
            actionDuration: Math.min(limits.max, Math.max(limits.min, draft.actionDuration)),
        });
    };

    const saveStrategy = () => {
        const normalized = normalizeStrategyRule({ ...draft, id: 'draft', enabled: true });
        const nextDraft = toStrategyDraft(normalized);
        if (editingId) {
            onUpdate(editingId, nextDraft);
        } else {
            onAdd(nextDraft);
        }
        resetBuilder();
    };

    const editStrategy = (strategy: StrategyRule) => {
        setDraft(toStrategyDraft(strategy));
        setEditingId(strategy.id);
    };

    const deleteStrategy = (id: string) => {
        onDelete(id);
        if (editingId === id) resetBuilder();
    };

    const toggleStrategySelection = (id: string) => {
        onExecutionSettingsChange({
            selectedStrategyIds: selectedStrategyIds.includes(id)
                ? selectedStrategyIds.filter(selectedId => selectedId !== id)
                : [...selectedStrategyIds, id],
        });
    };

    const toggleAllStrategies = () => {
        onExecutionSettingsChange({ selectedStrategyIds: allStrategiesSelected ? [] : strategies.map(strategy => strategy.id) });
    };

    const deleteSelectedStrategies = () => {
        if (!selectedStrategyIds.length) return;
        onDeleteMany(selectedStrategyIds);
        if (editingId && selectedStrategyIds.includes(editingId)) resetBuilder();
        onExecutionSettingsChange({ selectedStrategyIds: [] });
    };

    const loadRecommendations = async () => {
        if (recommendationsLoaded || recommendationsLoading) return;
        setRecommendationsLoading(true);
        try {
            setRecommendations(getPublishedStrategyRecommendations(await fetchAdminGuides()));
            setRecommendationsLoaded(true);
        } finally {
            setRecommendationsLoading(false);
        }
    };

    const downloadStrategyReport = () => {
        const strategyLines = strategies.length
            ? strategies.map((strategy, index) => `${index + 1}. [${strategy.enabled ? 'Enabled' : 'Disabled'}] ${describeStrategy(strategy)}`)
            : ['No saved strategies.'];
        const journalLines = journal.length
            ? journal.map(entry => [
                entry.openedAt,
                entry.status.toUpperCase(),
                entry.market,
                `Stake ${entry.stake.toFixed(2)}`,
                entry.profit === null ? 'PnL pending' : `PnL ${entry.profit >= 0 ? '+' : ''}${entry.profit.toFixed(2)}`,
                entry.strategy,
            ].join(' | '))
            : ['No Strategy Builder trades recorded in this session.'];
        const report = [
            'SMART TRADERS - Trading Lab Strategy Report',
            `Generated: ${new Date().toISOString()}`,
            '',
            'SESSION PERFORMANCE',
            `Trades: ${session.totalTrades}`,
            `Wins: ${session.wins}`,
            `Losses: ${session.losses}`,
            `PnL: ${session.sessionPnl >= 0 ? '+' : ''}${session.sessionPnl.toFixed(2)}`,
            '',
            'CONFIGURED STRATEGIES',
            ...strategyLines,
            '',
            'PERFORMANCE JOURNAL',
            ...journalLines,
        ].join('\n');
        const url = URL.createObjectURL(new Blob([report], { type: 'text/plain;charset=utf-8' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `trading-lab-report-${new Date().toISOString().slice(0, 10)}.txt`;
        anchor.click();
        URL.revokeObjectURL(url);
    };

    const tradeDurationOptions = DURATION_UNIT_OPTIONS.map(option => ({
        value: option.value,
        label: draft.actionDuration === 1 ? option.label.replace(/s$/, '') : option.label,
    }));

    return (
        <CollapsibleCard
            title={(
                <span className='dtl__strategy-heading'>
                    Strategy Builder
                    {editingId && <span className='dtl__strategy-editing'>Editing strategy</span>}
                </span>
            )}
            ariaLabel='Strategy Builder'
            className='dtl__section--strategy-builder'
            headerActions={<button className='dtl__strategy-reset' onClick={resetBuilder}>Reset Builder</button>}
        >

            <div className='dtl__strategy-conditions-header'>
                <Text size='xs' weight='bold' color='less-prominent'>SETUP CONDITIONS</Text>
            </div>

            {draft.conditionGroups.map((group, groupIndex) => {
                const fallbackAction: BranchActionConfig = {
                        id: `primary-${group.id}`,
                        action: draft.action,
                        actionValue: draft.actionValue,
                        actionBarrierMode: draft.actionBarrierMode,
                        actionBarrierRank: draft.actionBarrierRank,
                        actionBarrierLookback: draft.actionBarrierLookback,
                        actionDuration: draft.actionDuration,
                        actionDurationUnit: draft.actionDurationUnit,
                    };
                const branchActions = group.tradeActions?.length ? group.tradeActions : [fallbackAction];
                const branchChain = group.setupChain || (groupIndex === 0
                    ? draft.setupChain
                    : { mode: 'sequential' as const, startBlockId: group.conditions[0]?.id || '', routes: [] });
                return (
                <div key={group.id} className='dtl__strategy-condition-group'>
                    <div className='dtl__strategy-conditions'>
                        {group.conditions.map((condition, condIndex) => {
                            const marker = condIndex === 0
                                ? (groupIndex === 0 ? 'IF' : 'OR IF')
                                : (condition.marker || 'AND');
                            return (
                                <StrategyConditionEditor
                                    key={condition.id}
                                     condition={condition}
                                     index={condIndex}
                                     blockNumber={draft.conditionGroups.slice(0, groupIndex).reduce((total, current) => total + current.conditions.length, 0) + condIndex + 1}
                                     marker={marker}
                                    removable={group.conditions.length > 1}
                                    canAddConditions={group.conditions.length < 20}
                                    onInsert={label => insertCondition(group.id, condIndex, label)}
                                    onChange={nextCondition => updateCondition(group.id, condition.id, nextCondition)}
                                    onDelete={() => deleteCondition(group.id, condition.id)}
                                />
                            );
                        })}
                    </div>
                    {groupIndex > 0 && (
                        <button className='dtl__strategy-delete dtl__strategy-delete--group' onClick={() => deleteGroup(group.id)} title='Remove group' aria-label='Remove OR IF group'>
                            <Icon icon='IcTrash' aria-hidden='true' />
                            <span>Remove Group</span>
                        </button>
                    )}
                    <BranchChainEditor
                        chain={branchChain}
                        conditions={group.conditions}
                        onChange={setupChain => updateBranchChain(group.id, setupChain)}
                    />
                    {branchActions.map((branchAction, actionIndex) => (
                        <BranchTradeActionEditor
                            key={branchAction.id}
                            label={`${groupIndex === 0 ? 'IF PATH' : `OR IF PATH ${groupIndex + 1}`} TRADE ACTION`}
                            actionIndex={actionIndex}
                            actionCount={branchActions.length}
                            actionConfig={branchAction}
                            onActionChange={actionConfig => updateBranchAction(group.id, branchAction.id, actionConfig)}
                            onAdd={() => addBranchAction(group.id, actionIndex)}
                            onRemove={() => removeBranchAction(group.id, branchAction.id)}
                            canRemove={actionIndex > 0}
                        />
                    ))}
                </div>
                );
            })}

            <button
                type='button'
                className='dtl__strategy-secondary-action dtl__strategy-secondary-action--or-if'
                onClick={addOrIfGroup}
                disabled={draft.conditionGroups.length >= 10}
            >
                OR IF
            </button>

            {false && <>
            <div className='dtl__strategy-optional'>
                <label className='dtl__strategy-check'>
                    <input
                        type='checkbox'
                        checked={draft.breakout.enabled}
                        onChange={event => updateDraft({ breakout: { ...draft.breakout, enabled: event.target.checked } })}
                    />
                    <span>Wait for breakout landing</span>
                </label>
                {draft.breakout.enabled && (
                    <LandingRuleEditor
                        landing={draft.breakout.landing}
                        onChange={landing => updateDraft({ breakout: { ...draft.breakout, landing } })}
                    />
                )}
            </div>

            <div className='dtl__strategy-optional'>
                <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                    <span className='dtl__strategy-keyword'>ENTRY CONFIRMATION</span>
                    <div className='dtl__strategy-control dtl__strategy-control--confirmation'>
                        <DropdownField
                            label='Entry confirmation'
                            value={draft.confirmation.mode}
                            options={CONFIRMATION_MODE_OPTIONS}
                            onChange={value => updateDraft({ confirmation: { ...draft.confirmation, mode: value as ConfirmationMode } })}
                            noLabel
                        />
                    </div>
                    {usesMovementConfirmation && (
                        <>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField label='Confirmation ticks' value={draft.confirmation.count} onChange={value => updateDraft({ confirmation: { ...draft.confirmation, count: Math.round(value) } })} min={1} max={100} step={1} noLabel />
                            </div>
                            <span className='dtl__strategy-word'>TICKS RELATIVE TO</span>
                            <div className='dtl__strategy-control dtl__strategy-control--direction'>
                                <DropdownField
                                    label='Reference direction'
                                    value={draft.confirmation.referenceDirection}
                                    options={[{ value: 'rise', label: 'Rise' }, { value: 'fall', label: 'Fall' }]}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, referenceDirection: value as ReferenceDirection } })}
                                    noLabel
                                />
                            </div>
                        </>
                    )}
                    {usesDigitBreakoutConfirmation && (
                        <>
                            <span className='dtl__strategy-word'>BREAKOUT WITHIN</span>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField
                                    label='Confirmation time limit'
                                    value={draft.confirmation.timeoutTicks}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, timeoutTicks: Math.round(value) } })}
                                    min={1}
                                    max={1000}
                                    step={1}
                                    noLabel
                                />
                            </div>
                            <span className='dtl__strategy-word'>TICKS</span>
                        </>
                    )}
                    {usesReappearanceConfirmation && (
                        <>
                            <span className='dtl__strategy-word'>REAPPEAR WITHIN</span>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField
                                    label='Reappearance time limit'
                                    value={draft.confirmation.reappearanceTimeoutTicks}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, reappearanceTimeoutTicks: Math.round(value) } })}
                                    min={1}
                                    max={1000}
                                    step={1}
                                    noLabel
                                />
                            </div>
                            <span className='dtl__strategy-word'>TICKS</span>
                        </>
                    )}
                    {usesSecondBreakoutConfirmation && (
                        <>
                            <span className='dtl__strategy-word'>SECOND BREAKOUT WITHIN</span>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField
                                    label='Second breakout time limit'
                                    value={draft.confirmation.secondBreakoutTimeoutTicks}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, secondBreakoutTimeoutTicks: Math.round(value) } })}
                                    min={1}
                                    max={1000}
                                    step={1}
                                    noLabel
                                />
                            </div>
                            <span className='dtl__strategy-word'>TICKS</span>
                        </>
                    )}
                    {usesCandleTimingConfirmation && (
                        <>
                            <span className='dtl__strategy-word'>ENTER IN THE</span>
                            <div className='dtl__strategy-control dtl__strategy-control--condition'>
                                <DropdownField
                                    label='Candle entry segment'
                                    value={draft.confirmation.timingSegment}
                                    options={[{ value: 'beginning', label: 'First' }, { value: 'ending', label: 'Last' }]}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, timingSegment: value as 'beginning' | 'ending' } })}
                                    noLabel
                                />
                            </div>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField
                                    label='Entry window'
                                    value={draft.confirmation.timingWindow}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, timingWindow: Math.round(value) } })}
                                    min={1}
                                    max={timingWindowMaximum}
                                    step={1}
                                    noLabel
                                />
                            </div>
                            <div className='dtl__strategy-control dtl__strategy-control--unit'>
                                <DropdownField
                                    label='Entry window unit'
                                    value={draft.confirmation.timingWindowUnit}
                                    options={timingWindowUnitOptions}
                                    onChange={value => {
                                        const unit = value as CandleTimeframeUnit;
                                        const maximum = Math.max(1, Math.floor(
                                            timingCandleSeconds / getCandleTimeframeSeconds(1, unit),
                                        ));
                                        updateDraft({
                                            confirmation: {
                                                ...draft.confirmation,
                                                timingWindowUnit: unit,
                                                timingWindow: Math.min(draft.confirmation.timingWindow, maximum),
                                            },
                                        });
                                    }}
                                    noLabel
                                />
                            </div>
                            <span className='dtl__strategy-word'>OF LIVE</span>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField
                                    label='Live candle timeframe'
                                    value={draft.confirmation.timingTimeframe}
                                    onChange={value => updateTimingCandle(value, draft.confirmation.timingTimeframeUnit)}
                                    min={1}
                                    max={9999}
                                    step={1}
                                    noLabel
                                />
                            </div>
                            <div className='dtl__strategy-control dtl__strategy-control--unit'>
                                <DropdownField
                                    label='Live candle timeframe unit'
                                    value={draft.confirmation.timingTimeframeUnit}
                                    options={[
                                        { value: 's', label: draft.confirmation.timingTimeframe === 1 ? 'Second Candle' : 'Second Candles' },
                                        { value: 'm', label: draft.confirmation.timingTimeframe === 1 ? 'Minute Candle' : 'Minute Candles' },
                                        { value: 'h', label: draft.confirmation.timingTimeframe === 1 ? 'Hour Candle' : 'Hour Candles' },
                                        { value: 'd', label: draft.confirmation.timingTimeframe === 1 ? 'Day Candle' : 'Day Candles' },
                                    ]}
                                    onChange={value => updateTimingCandle(draft.confirmation.timingTimeframe, value as CandleTimeframeUnit)}
                                    noLabel
                                />
                            </div>
                            <label className='dtl__strategy-check dtl__strategy-check--inline'>
                                <input
                                    type='checkbox'
                                    checked={draft.confirmation.timingOncePerCandle}
                                    onChange={event => updateDraft({ confirmation: { ...draft.confirmation, timingOncePerCandle: event.target.checked } })}
                                />
                                <span>Once per candle</span>
                            </label>
                        </>
                    )}
                    {usesCandlePatternConfirmation && (
                        <>
                            <div className='dtl__strategy-control dtl__strategy-control--condition'>
                                <DropdownField
                                    label='Candle pattern'
                                    value={draft.confirmation.candlePattern}
                                    options={CANDLE_PATTERN_OPTIONS}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, candlePattern: value as CandlePattern } })}
                                    noLabel
                                />
                            </div>
                            <span className='dtl__strategy-word'>ON CLOSED</span>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField label='Pattern timeframe' value={draft.confirmation.candleTimeframe} onChange={value => updateDraft({ confirmation: { ...draft.confirmation, candleTimeframe: Math.round(value) } })} min={1} max={9999} step={1} noLabel />
                            </div>
                            <div className='dtl__strategy-control dtl__strategy-control--unit'>
                                <DropdownField
                                    label='Pattern timeframe unit'
                                    value={draft.confirmation.candleTimeframeUnit}
                                    options={[
                                        { value: 's', label: 'Seconds' },
                                        { value: 'm', label: 'Minutes' },
                                        { value: 'h', label: 'Hours' },
                                        { value: 'd', label: 'Days' },
                                    ]}
                                    onChange={value => updateDraft({ confirmation: { ...draft.confirmation, candleTimeframeUnit: value as CandleTimeframeUnit } })}
                                    noLabel
                                />
                            </div>
                            <details className='dtl__strategy-advanced-settings'>
                                <summary>Pattern thresholds</summary>
                                <div className='dtl__strategy-settings-grid'>
                                    <NumberField label='Minimum body %' value={draft.confirmation.minimumBodyPercent} onChange={value => updateDraft({ confirmation: { ...draft.confirmation, minimumBodyPercent: value } })} min={0} max={100} step={0.1} />
                                    <NumberField label='Wick to body ratio' value={draft.confirmation.wickToBodyRatio} onChange={value => updateDraft({ confirmation: { ...draft.confirmation, wickToBodyRatio: value } })} min={0.1} max={100} step={0.1} />
                                    <NumberField label='Neutral body maximum %' value={draft.confirmation.maximumNeutralBodyPercent} onChange={value => updateDraft({ confirmation: { ...draft.confirmation, maximumNeutralBodyPercent: value } })} min={0} max={100} step={0.1} />
                                </div>
                            </details>
                        </>
                    )}
                </div>
                {usesConfirmationLanding && (
                    <>
                        <span className='dtl__strategy-landing-label'>BREAKOUT AND REAPPEARANCE LANDING CONDITION</span>
                        <label className='dtl__strategy-landing-toggle'>
                            <input
                                type='checkbox'
                                checked={draft.confirmation.landingEnabled}
                                onChange={event => updateDraft({ confirmation: { ...draft.confirmation, landingEnabled: event.target.checked } })}
                            />
                            <span className='dtl__strategy-auto-track' aria-hidden='true' />
                            <span className='dtl__strategy-word'>BREAKOUT</span>
                            <span className='dtl__strategy-landing-status'>{draft.confirmation.landingEnabled ? 'Enabled' : 'Optional'}</span>
                        </label>
                        {draft.confirmation.landingEnabled && (
                            <LandingRuleEditor
                                label='BREAKOUT LANDS ON'
                                landing={draft.confirmation.landing}
                                onChange={landing => updateDraft({ confirmation: { ...draft.confirmation, landing } })}
                            />
                        )}
                        <label className='dtl__strategy-landing-toggle'>
                            <input
                                type='checkbox'
                                checked={draft.confirmation.reappearanceLandingEnabled}
                                onChange={event => updateDraft({ confirmation: { ...draft.confirmation, reappearanceLandingEnabled: event.target.checked } })}
                            />
                            <span className='dtl__strategy-auto-track' aria-hidden='true' />
                            <span className='dtl__strategy-word'>REAPPEARANCE</span>
                            <span className='dtl__strategy-landing-status'>{draft.confirmation.reappearanceLandingEnabled ? 'Enabled' : 'Optional'}</span>
                        </label>
                        {draft.confirmation.reappearanceLandingEnabled && (
                            <LandingRuleEditor
                                label='REAPPEARANCE LANDS ON'
                                landing={draft.confirmation.reappearanceLanding}
                                onChange={reappearanceLanding => updateDraft({ confirmation: { ...draft.confirmation, reappearanceLanding } })}
                            />
                        )}
                    </>
                )}
            </div>
            </>}

            <div className='dtl__strategy-chain-panel dtl__strategy-legacy-editor'>
                <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                    <span className='dtl__strategy-keyword'>CHAIN CONFIRMATION</span>
                    <DropdownField
                        label='Chain confirmation mode'
                        value={draft.setupChain.mode}
                        options={[
                            { value: 'sequential', label: 'Follow Block to Block' },
                            { value: 'custom', label: 'Custom Block Routes' },
                        ]}
                        onChange={value => updateDraft({ setupChain: { ...draft.setupChain, mode: value as 'sequential' | 'custom' } })}
                        noLabel
                    />
                    <span className='dtl__strategy-word'>START FROM</span>
                    <DropdownField
                        label='Starting block'
                        value={numberedBlocks.some(block => block.value === draft.setupChain.startBlockId) ? draft.setupChain.startBlockId : numberedBlocks[0]?.value || ''}
                        options={numberedBlocks}
                        onChange={value => updateDraft({ setupChain: { ...draft.setupChain, startBlockId: value } })}
                        noLabel
                    />
                </div>
                {draft.setupChain.mode === 'custom' && (
                    <div className='dtl__strategy-chain-routes'>
                        {draft.setupChain.routes.map((route, routeIndex) => (
                            <div className='dtl__strategy-composer dtl__strategy-composer--nested' key={route.id}>
                                <span className='dtl__strategy-word'>FROM</span>
                                <DropdownField label='From block' value={route.fromBlockId} options={numberedBlocks} onChange={value => {
                                    const routes = draft.setupChain.routes.map(current => current.id === route.id ? { ...current, fromBlockId: value } : current);
                                    updateDraft({ setupChain: { ...draft.setupChain, routes } });
                                }} noLabel />
                                <DropdownField label='Route event' value={route.event} options={[
                                    { value: 'confirmed', label: 'When Confirmed' },
                                    { value: 'expired', label: 'When Expired' },
                                    { value: 'failed', label: 'When Invalidated' },
                                ]} onChange={value => {
                                    const routes = draft.setupChain.routes.map(current => current.id === route.id ? { ...current, event: value as 'confirmed' | 'expired' | 'failed' } : current);
                                    updateDraft({ setupChain: { ...draft.setupChain, routes } });
                                }} noLabel />
                                <DropdownField label='Route destination' value={route.to} options={chainTargetOptions} onChange={value => {
                                    const routes = draft.setupChain.routes.map(current => current.id === route.id ? { ...current, to: value } : current);
                                    updateDraft({ setupChain: { ...draft.setupChain, routes } });
                                }} noLabel />
                                <button className='dtl__strategy-action-btn dtl__strategy-action-btn--remove' onClick={() => {
                                    updateDraft({ setupChain: { ...draft.setupChain, routes: draft.setupChain.routes.filter(current => current.id !== route.id) } });
                                }} title={`Remove route ${routeIndex + 1}`} aria-label={`Remove route ${routeIndex + 1}`}><span aria-hidden='true'>&minus;</span></button>
                            </div>
                        ))}
                        <button className='dtl__strategy-secondary-action' onClick={() => updateDraft({
                            setupChain: {
                                ...draft.setupChain,
                                routes: [...draft.setupChain.routes, {
                                    id: `setup-route-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                    fromBlockId: numberedBlocks[0]?.value || '',
                                    event: 'confirmed',
                                    to: 'next',
                                }],
                            },
                        })}>+ Add Route</button>
                    </div>
                )}
            </div>

            <details className='dtl__strategy-entry-point dtl__strategy-legacy-editor'>
                <summary>
                    <span>ENTRY POINT</span>
                    <span className='dtl__strategy-landing-status'>{draft.entryPoint.enabled ? 'Enabled' : 'Optional'}</span>
                </summary>
                <div className='dtl__strategy-entry-point-body'>
                    <label className='dtl__strategy-landing-toggle'>
                        <input type='checkbox' checked={draft.entryPoint.enabled} onChange={event => updateDraft({ entryPoint: { ...draft.entryPoint, enabled: event.target.checked } })} />
                        <span className='dtl__strategy-auto-track' aria-hidden='true' />
                        <span>Use entry point</span>
                    </label>
                    {draft.entryPoint.enabled && (
                        <>
                            <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                                <span className='dtl__strategy-keyword'>WAIT FOR</span>
                                <DropdownField label='Entry point mode' value={draft.entryPoint.mode} options={[{ value: 'manual', label: 'Manual Entry Point' }, { value: 'smart', label: 'Smart Entry Point' }]} onChange={value => updateDraft({ entryPoint: { ...draft.entryPoint, mode: value as 'manual' | 'smart' } })} noLabel />
                                <DropdownField label='Entry point source' value={draft.entryPoint.source} options={entrySourceOptions} onChange={value => {
                                    const source = value as typeof draft.entryPoint.source;
                                    updateDraft({ entryPoint: {
                                        ...draft.entryPoint,
                                        source,
                                        condition: source === 'strike' ? draft.entryPoint.condition : createDefaultCondition(source),
                                    } });
                                }} noLabel />
                                {draft.entryPoint.mode === 'smart' && (
                                    <>
                                        <span className='dtl__strategy-word'>FRESH WINDOW</span>
                                        <NumberField label='Smart analysis window seconds' value={draft.entryPoint.analysisWindowSeconds} onChange={value => updateDraft({ entryPoint: { ...draft.entryPoint, analysisWindowSeconds: Math.round(value) } })} min={1} max={3600} step={1} noLabel />
                                        <span className='dtl__strategy-word'>SECONDS</span>
                                    </>
                                )}
                            </div>
                            {draft.entryPoint.source === 'strike' ? (
                                <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                                    <span className='dtl__strategy-word'>PRICE IS</span>
                                    <DropdownField label='Strike comparison' value={draft.entryPoint.strikeOperator} options={[{ value: 'above', label: 'Above' }, { value: 'below', label: 'Below' }, { value: 'equal', label: 'Equal To' }]} onChange={value => updateDraft({ entryPoint: { ...draft.entryPoint, strikeOperator: value as 'above' | 'below' | 'equal' } })} noLabel />
                                    <NumberField label='Strike price' value={draft.entryPoint.strikeValue} onChange={value => updateDraft({ entryPoint: { ...draft.entryPoint, strikeValue: value } })} min={0} max={Number.MAX_SAFE_INTEGER} step={0.00001} noLabel />
                                </div>
                            ) : (
                                <StrategyConditionEditor
                                    condition={draft.entryPoint.condition}
                                    index={0}
                                    marker='WHEN'
                                    removable={false}
                                    canAddConditions={false}
                                    showActions={false}
                                    showBlockConfirmation={false}
                                    onInsert={() => undefined}
                                    onDelete={() => undefined}
                                    onChange={condition => updateDraft({ entryPoint: { ...draft.entryPoint, source: condition.source, condition } })}
                                />
                            )}
                            <BlockConfirmationEditor
                                label='THEN CONFIRM ENTRY'
                                confirmation={draft.entryPoint.confirmation}
                                onConfirmationChange={confirmation => updateDraft({ entryPoint: { ...draft.entryPoint, confirmation } })}
                            />
                        </>
                    )}
                </div>
            </details>

            <div className='dtl__strategy-trade-block dtl__strategy-legacy-editor'>
                <div className='dtl__strategy-trade-block-header'>
                    <Text size='xs' weight='bold' color='less-prominent'>TRADE ACTION</Text>
                    <button
                        className='dtl__strategy-chained-add-btn'
                        onClick={() => updateDraft({ chainedActions: [...(draft.chainedActions || []), createDefaultChainedAction(draft.chainedActions?.length ?? 0)] })}
                        title='Add chained trade action'
                    >+</button>
                </div>
                <div className='dtl__strategy-composer dtl__strategy-composer--trade'>
                    <span className='dtl__strategy-keyword'>THEN TRADE</span>
                    <div className='dtl__strategy-control dtl__strategy-control--action'>
                        <DropdownField
                            label='Contract to trade'
                            value={draft.action}
                            options={STRATEGY_ACTION_OPTIONS}
                            onChange={changeAction}
                            noLabel
                        />
                    </div>
                    {actionRequiresBarrier(draft.action) && (
                        <>
                            <div className='dtl__strategy-control dtl__strategy-control--mode'>
                                <div className='dtl__barrier-mode-toggle dtl__barrier-mode-toggle--strategy'>
                                    {BARRIER_MODE_OPTIONS.map(m => (
                                        <button
                                            key={m.value}
                                            className={classNames('dtl__barrier-mode-btn', { 'dtl__barrier-mode-btn--active': (draft.actionBarrierMode || 'manual') === m.value })}
                                            onClick={() => updateDraft({ actionBarrierMode: m.value as BarrierMode })}
                                        >
                                            <Text size='xxs' color={(draft.actionBarrierMode || 'manual') === m.value ? 'prominent' : 'general'}>{m.label}</Text>
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {(draft.actionBarrierMode || 'manual') === 'manual' && (
                                <div className='dtl__strategy-control dtl__strategy-control--number'>
                                    <NumberField label={draft.action === 'matches' || draft.action === 'differs' ? 'Prediction digit' : 'Barrier digit'} value={draft.actionValue} onChange={value => updateDraft({ actionValue: Math.round(value) })} min={0} max={9} step={1} noLabel />
                                </div>
                            )}
                            {(draft.actionBarrierMode || 'manual') === 'ranked' && (
                                <div className='dtl__strategy-control dtl__strategy-control--dropdown'>
                                    <DropdownField
                                        label='Ranked barrier'
                                        value={draft.actionBarrierRank || 'most_1'}
                                        options={PERCENTAGE_RANK_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                                        onChange={v => updateDraft({ actionBarrierRank: v as PercentageRank })}
                                        noLabel
                                    />
                                </div>
                            )}
                            {(draft.actionBarrierMode || 'manual') === 'ranked' && (
                                <div className='dtl__strategy-control dtl__strategy-control--number'>
                                    <NumberField label='N ticks' value={draft.actionBarrierLookback || 1000} onChange={value => updateDraft({ actionBarrierLookback: Math.min(20000, Math.max(10, Math.round(value))) })} min={10} max={20000} step={1} noLabel />
                                </div>
                            )}
                        </>
                    )}
                    <span className='dtl__strategy-word'>FOR</span>
                    <div className='dtl__strategy-control dtl__strategy-control--number'>
                        <NumberField
                            label='Trade duration'
                            value={draft.actionDuration}
                            onChange={value => updateDraft({ actionDuration: Math.min(actionLimits.max, Math.max(actionLimits.min, Math.round(value))) })}
                            min={actionLimits.min}
                            max={actionLimits.max}
                            step={1}
                            noLabel
                        />
                    </div>
                    <div className='dtl__strategy-control dtl__strategy-control--unit'>
                        {draft.action === 'rise' || draft.action === 'fall' ? (
                            <DropdownField
                                label='Trade duration unit'
                                value={draft.actionDurationUnit}
                                options={tradeDurationOptions}
                                onChange={value => {
                                    const unit = value as DurationUnit;
                                    const limits = getStrategyDurationLimits(draft.action, unit);
                                    updateDraft({
                                        actionDurationUnit: unit,
                                        actionDuration: Math.min(limits.max, Math.max(limits.min, draft.actionDuration)),
                                    });
                                }}
                                noLabel
                            />
                        ) : (
                            <span className='dtl__strategy-unit-value'>{draft.actionDuration === 1 ? 'Tick' : 'Ticks'}</span>
                        )}
                    </div>
                </div>
                <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                    <NumberField
                        label='Cooldown'
                        hint='Wait after a trade before re-evaluating (0 = disabled)'
                        value={draft.cooldownValue ?? 0}
                        onChange={value => updateDraft({ cooldownValue: Math.round(value) })}
                        min={0}
                        max={10000}
                        step={1}
                    />
                    <DropdownField
                        label='Cooldown unit'
                        value={draft.cooldownUnit ?? 'ticks'}
                        options={[
                            { value: 'ticks', label: 'Ticks' },
                            { value: 'seconds', label: 'Seconds' },
                            { value: 'minutes', label: 'Minutes' },
                        ]}
                        onChange={value => updateDraft({ cooldownUnit: value as 'ticks' | 'seconds' | 'minutes' })}
                    />
                </div>
            </div>

            {false && <>
            {/* Legacy global actions remain parseable for saved-strategy migration only. */}
            <div className='dtl__strategy-after-trade-header'>
                <div>
                    <Text size='xs' weight='bold' color='less-prominent'>AFTER-TRADE ACTIONS</Text>
                    <span>Optional result-based trade routes</span>
                </div>
                <button
                    className='dtl__strategy-chained-add-btn'
                    onClick={() => updateDraft({
                        chainedActions: [
                            ...(draft.chainedActions || []),
                            createDefaultChainedAction(draft.chainedActions?.length ?? 0),
                        ],
                    })}
                    title='Add after-trade action'
                    aria-label='Add after-trade action'
                >+</button>
            </div>
            {draft.chainedActions?.map((chainStep, ci) => {
                const chainLimits = getStrategyDurationLimits(chainStep.action, chainStep.actionDurationUnit);
                const actionLabels = [{ value: '0', label: '#0 Primary' }, ...draft.chainedActions!.map((_, gi) => ({ value: String(gi + 1), label: `#${gi + 1}` }))];
                const routeOptions = [
                    { value: 'return_to_primary', label: 'Return to #0' },
                    { value: 'stay_here', label: 'Stay here' },
                    ...draft.chainedActions!.map((_, gi) => ({ value: `goto:${gi + 1}`, label: `Go to #${gi + 1}` })),
                ];
                const updateChain = (patch: Partial<ChainedAction>) => {
                    const updated = [...draft.chainedActions!];
                    updated[ci] = { ...updated[ci], ...patch };
                    updateDraft({ chainedActions: updated });
                };
                const addAfter = () => {
                    const updated = [...draft.chainedActions!];
                    updated.splice(ci + 1, 0, createDefaultChainedAction(ci + 1));
                    updateDraft({ chainedActions: updated });
                };
                const removeThis = () => {
                    const updated = draft.chainedActions!.filter((_, i) => i !== ci);
                    updateDraft({ chainedActions: updated.length ? updated : [] });
                };

                return (
                    <div key={chainStep.id} className='dtl__strategy-chained-card'>
                        <div className='dtl__strategy-chained-header'>
                            <span className='dtl__strategy-chained-badge'>#{ci + 1}</span>
                            <button className='dtl__strategy-chained-add-btn' onClick={addAfter} title='Add action after this'>+</button>
                            <button className='dtl__strategy-chained-badge dtl__strategy-chained-badge--remove' onClick={removeThis} title='Remove this action'>−</button>
                        </div>
                        {/* Activation rule */}
                        <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                            <span className='dtl__strategy-routing-word'>IF</span>
                            <DropdownField label='Result of' value={String(chainStep.activateAfterAction)} options={actionLabels} onChange={v => updateChain({ activateAfterAction: Number(v) })} noLabel />
                            <DropdownField label='is' value={chainStep.activateOnResult} options={[{ value: 'win', label: 'Win' }, { value: 'loss', label: 'Loss' }, { value: 'any', label: 'Any' }]} onChange={v => updateChain({ activateOnResult: v as 'win' | 'loss' | 'any' })} noLabel />
                            <span className='dtl__strategy-routing-word'>×{chainStep.activateOnCount}</span>
                            <NumberField label='Count' value={chainStep.activateOnCount} onChange={v => updateChain({ activateOnCount: Math.max(0, Math.round(v)) })} min={0} max={999} step={1} noLabel />
                        </div>
                        {/* Execution mode */}
                        <div className='dtl__strategy-composer dtl__strategy-composer--nested'>
                            <span className='dtl__strategy-routing-word'>EXECUTE</span>
                            <DropdownField label='Execution mode' value={chainStep.executionMode} options={CHAINED_EXECUTION_MODE_OPTIONS} onChange={v => updateChain({ executionMode: v as ChainedActionExecutionMode })} noLabel />
                        </div>
                        {/* Trade definition */}
                        <div className='dtl__strategy-composer dtl__strategy-composer--trade'>
                            <div className='dtl__strategy-control dtl__strategy-control--action'>
                                <DropdownField label='Contract' value={chainStep.action} options={STRATEGY_ACTION_OPTIONS} onChange={v => { const p: Partial<ChainedAction> = { action: v as any }; if (!actionRequiresBarrier(v)) { p.actionBarrierMode = undefined; p.actionValue = undefined; } updateChain(p); }} noLabel />
                            </div>
                            {actionRequiresBarrier(chainStep.action) && (
                                <>
                                    <div className='dtl__strategy-control dtl__strategy-control--mode'>
                                        <div className='dtl__barrier-mode-toggle dtl__barrier-mode-toggle--strategy'>
                                            {BARRIER_MODE_OPTIONS.map(m => (
                                                <button key={m.value} className={classNames('dtl__barrier-mode-btn', { 'dtl__barrier-mode-btn--active': (chainStep.actionBarrierMode || 'manual') === m.value })} onClick={() => updateChain({ actionBarrierMode: m.value as BarrierMode })}>
                                                    <Text size='xxs' color={(chainStep.actionBarrierMode || 'manual') === m.value ? 'prominent' : 'general'}>{m.label}</Text>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    {(chainStep.actionBarrierMode || 'manual') === 'manual' && (
                                        <div className='dtl__strategy-control dtl__strategy-control--number'>
                                            <NumberField value={chainStep.actionValue ?? draft.actionValue} onChange={v => updateChain({ actionValue: Math.round(v) })} min={0} max={9} step={1} noLabel />
                                        </div>
                                    )}
                                    {(chainStep.actionBarrierMode || 'manual') === 'ranked' && (
                                        <>
                                            <div className='dtl__strategy-control dtl__strategy-control--dropdown'>
                                                <DropdownField value={chainStep.actionBarrierRank || 'most_1'} options={PERCENTAGE_RANK_OPTIONS.map(o => ({ value: o.value, label: o.label }))} onChange={v => updateChain({ actionBarrierRank: v as PercentageRank })} noLabel />
                                            </div>
                                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                                <NumberField value={chainStep.actionBarrierLookback || 1000} onChange={v => updateChain({ actionBarrierLookback: Math.min(20000, Math.max(10, Math.round(v))) })} min={10} max={20000} step={1} noLabel />
                                            </div>
                                        </>
                                    )}
                                </>
                            )}
                            <span className='dtl__strategy-word'>FOR</span>
                            <div className='dtl__strategy-control dtl__strategy-control--number'>
                                <NumberField value={chainStep.actionDuration} onChange={v => updateChain({ actionDuration: Math.min(chainLimits.max, Math.max(chainLimits.min, Math.round(v))) })} min={chainLimits.min} max={chainLimits.max} step={1} noLabel />
                            </div>
                            <div className='dtl__strategy-control dtl__strategy-control--unit'>
                                {chainStep.action === 'rise' || chainStep.action === 'fall' ? (
                                    <DropdownField value={chainStep.actionDurationUnit} options={tradeDurationOptions} onChange={v => { const unit = v as DurationUnit; const limits = getStrategyDurationLimits(chainStep.action, unit); updateChain({ actionDurationUnit: unit, actionDuration: Math.min(limits.max, Math.max(limits.min, chainStep.actionDuration)) }); }} noLabel />
                                ) : (
                                    <span className='dtl__strategy-unit-value'>{chainStep.actionDuration === 1 ? 'Tick' : 'Ticks'}</span>
                                )}
                            </div>
                        </div>
                        {/* Escape routes */}
                        <div className='dtl__strategy-chained-routing'>
                            <div className='dtl__strategy-routing-row'>
                                <span className='dtl__strategy-routing-word'>ON WIN →</span>
                                <DropdownField value={stringifyChainedRoute(chainStep.onWinRoute)} options={routeOptions} onChange={v => updateChain({ onWinRoute: parseChainedRoute(v) })} noLabel />
                            </div>
                            <div className='dtl__strategy-routing-row'>
                                <span className='dtl__strategy-routing-word'>ON LOSS →</span>
                                <DropdownField value={stringifyChainedRoute(chainStep.onLossRoute)} options={routeOptions} onChange={v => updateChain({ onLossRoute: parseChainedRoute(v) })} noLabel />
                            </div>
                        </div>
                    </div>
                );
            })}
            </>}

            <div className='dtl__strategy-actions'>
                <button className='dtl__strategy-add' onClick={saveStrategy}>
                    {editingId ? 'Update Strategy' : 'Add Strategy'}
                </button>
                {editingId && <button className='dtl__strategy-cancel' onClick={resetBuilder}>Cancel</button>}
            </div>

            <div className='dtl__strategy-list'>
                <div className='dtl__strategy-list-header'>
                    <div className='dtl__strategy-list-title'>
                        <Text size='xs' weight='bold' color='less-prominent'>SAVED STRATEGIES</Text>
                        <span className='dtl__strategy-count'>{strategies.length}</span>
                    </div>
                    {strategies.length > 0 && (
                        <div className='dtl__strategy-portfolio-controls'>
                            <label className='dtl__strategy-portfolio-toggle'>
                                <input
                                    type='checkbox'
                                    checked={executionSettings.mode !== 'disabled'}
                                    disabled={session.isRunning}
                                    onChange={event => onExecutionSettingsChange({
                                        mode: event.target.checked ? 'hedging' : 'disabled',
                                    })}
                                />
                                <span className='dtl__strategy-auto-track' aria-hidden='true' />
                                <span>Hedging / Multiple Strategies</span>
                            </label>
                            <div className='dtl__strategy-portfolio-mode'>
                                <DropdownField
                                    label='Grouped strategy execution'
                                    value={executionSettings.mode === 'disabled' ? 'hedging' : executionSettings.mode}
                                    options={[
                                        { value: 'hedging', label: 'Hedging' },
                                        { value: 'multiple', label: 'Multiple Strategies' },
                                    ]}
                                    onChange={value => onExecutionSettingsChange({ mode: value as StrategyPortfolioMode })}
                                    disabled={executionSettings.mode === 'disabled' || session.isRunning}
                                    noLabel
                                />
                            </div>
                            <details className='dtl__strategy-portfolio-help'>
                                <summary aria-label='Grouped execution guide' title='Grouped execution guide'>?</summary>
                                <div>
                                    {executionSettings.mode === 'multiple' ? (
                                        <>
                                            <strong>Multiple Strategies</strong>
                                            <span>Selected strategies are evaluated independently. Each trade keeps its own result-driven money management.</span>
                                        </>
                                    ) : (
                                        <>
                                            <strong>Hedging</strong>
                                            <span>Select strategies with identical setup, confirmation, market and duration. Only the prediction or barrier should differ. Their contracts are proposed first, then purchased together.</span>
                                        </>
                                    )}
                                </div>
                            </details>
                            {executionSettings.mode !== 'disabled' && (
                                <span className='dtl__strategy-portfolio-selected'>{selectedStrategyIds.length} selected</span>
                            )}
                        </div>
                    )}
                    {strategies.length > 0 && (
                        <div className='dtl__strategy-selection-actions'>
                            <label className='dtl__strategy-select-all'>
                                <input
                                    type='checkbox'
                                    checked={allStrategiesSelected}
                                    onChange={toggleAllStrategies}
                                    aria-label='Select all saved strategies'
                                />
                                <span className='dtl__strategy-selection-check' aria-hidden='true'>✓</span>
                                <span>{allStrategiesSelected ? 'Clear all' : 'Select all'}</span>
                            </label>
                            <button
                                className='dtl__strategy-delete-selected'
                                disabled={!selectedStrategyIds.length}
                                onClick={deleteSelectedStrategies}
                            >
                                <Icon icon='IcTrash' aria-hidden='true' />
                                <span>Delete selected{selectedStrategyIds.length ? ` (${selectedStrategyIds.length})` : ''}</span>
                            </button>
                        </div>
                    )}
                </div>
                {hedgeCompatibilityError && (
                    <div className='dtl__strategy-portfolio-warning' role='status'>{hedgeCompatibilityError}</div>
                )}
                {strategies.length === 0 ? (
                    <div className='dtl__strategy-empty'><Text size='xs' color='less-prominent'>No saved strategies</Text></div>
                ) : strategies.map((strategy, index) => (
                    <div className={classNames('dtl__strategy-item', {
                        'dtl__strategy-item--disabled': !strategy.enabled,
                        'dtl__strategy-item--selected': selectedStrategyIds.includes(strategy.id),
                    })} key={strategy.id}>
                        <label className='dtl__strategy-select' title='Select strategy'>
                            <input
                                type='checkbox'
                                checked={selectedStrategyIds.includes(strategy.id)}
                                onChange={() => toggleStrategySelection(strategy.id)}
                                aria-label={`Select saved strategy ${index + 1}`}
                            />
                            <span className='dtl__strategy-selection-check' aria-hidden='true'>✓</span>
                        </label>
                        <label className='dtl__strategy-toggle' title='Enable or disable strategy'>
                            <input type='checkbox' checked={strategy.enabled} onChange={() => onToggle(strategy.id)} />
                            <span aria-hidden='true' />
                        </label>
                        <span className='dtl__strategy-index'>{index + 1}</span>
                        <Text size='xs' color='prominent' className='dtl__strategy-description'>{describeStrategy(strategy)}</Text>
                        <button className='dtl__strategy-edit' onClick={() => editStrategy(strategy)} title='Edit strategy'>Edit</button>
                        <button className='dtl__strategy-edit dtl__strategy-duplicate' onClick={() => onDuplicate(strategy.id)} title='Duplicate strategy'>Duplicate</button>
                        <button className='dtl__strategy-delete' onClick={() => deleteStrategy(strategy.id)} title='Delete strategy' aria-label='Delete strategy'>
                            <Icon icon='IcTrash' aria-hidden='true' />
                        </button>
                    </div>
                ))}
            </div>

            <div className='dtl__strategy-resources'>
                <button className='dtl__strategy-report-button' type='button' onClick={downloadStrategyReport}>
                    Download Strategies & Performance
                </button>
                <details
                    ref={recommendationsRef}
                    className='dtl__strategy-recommendations'
                    onToggle={event => {
                        if (event.currentTarget.open) void loadRecommendations();
                    }}
                >
                    <summary>
                        <span>Recommended Trading Lab Strategies</span>
                        {recommendationsLoaded && <span className='dtl__strategy-count'>{recommendations.length}</span>}
                    </summary>
                    <div className='dtl__strategy-recommendations-body'>
                        {recommendationsLoading ? (
                            <Text size='xs' color='less-prominent'>Loading recommendations...</Text>
                        ) : recommendations.length === 0 ? (
                            <Text size='xs' color='less-prominent'>No recommendations are published right now.</Text>
                        ) : recommendations.map(recommendation => (
                            <article className='dtl__strategy-recommendation' key={recommendation.id}>
                                <Text as='h3' size='s' weight='bold' color='prominent'>{recommendation.title}</Text>
                                <Text as='p' size='xs' color='less-prominent'>{recommendation.content}</Text>
                                <button className='dtl__strategy-add' type='button' onClick={() => loadRecommendedStrategy(recommendation)}>Load Strategy</button>
                            </article>
                        ))}
                    </div>
                </details>
            </div>
        </CollapsibleCard>
    );
};

interface TradingPanelProps {
    contractType: DigitContractType;
    config: ContractTypeConfig;
    session: SessionState;
    updateConfig: (ct: DigitContractType, patch: Partial<ContractTypeConfig>) => void;
    startTrading: (ct: DigitContractType) => void;
    stopTrading: (ct: DigitContractType) => void;
    resetSession: (ct: DigitContractType) => void;
    predictionOptions?: { value: PredictionSide; label: string }[];
    panelLabel: string;
    panelColor: string;
    digitMarkets?: { symbol: string; display_name: string }[];
    contractInfo: { expiryEpoch: number | null; isTicks: boolean };
    serverTimeEpoch: number | null;
    canStart?: boolean;
    startHint?: string;
    toolbarContent?: React.ReactNode;
    hideDuration?: boolean;
    lockExecutionMode?: boolean;
}

const FixedEntryPointEditor: React.FC<{
    contractType: DigitContractType;
    config: ContractTypeConfig;
    onChange: (entryPoint: ContractTypeConfig['entryPoint']) => void;
}> = ({ contractType, config, onChange }) => {
    const entry = config.entryPoint;
    const directionalContract = contractType === 'rise_fall' || contractType === 'rise_fall_tool' || contractType === 'only_ups_downs';
    const digitBarrierContract = contractType === 'over_under' || contractType === 'matches_differs';
    const parityContract = contractType === 'even_odd';
    const compatibleSource: FixedEntryPointSource = directionalContract && (entry.source === 'digits' || entry.source === 'percentage')
        ? 'movements'
        : digitBarrierContract || parityContract ? 'digits' : entry.source;
    const rankedTriggerOptions = PERCENTAGE_RANK_OPTIONS.filter(option =>
        option.value.startsWith('most_') || option.value.startsWith('least_'),
    );
    const supportsBarrierCountTrigger = contractType === 'over_under';
    const update = (patch: Partial<ContractTypeConfig['entryPoint']>) => onChange({ ...entry, ...patch });

    return (
        <section className='dtl__fixed-entry'>
            <div className='dtl__fixed-entry-heading'>
                <div>
                    <Text size='s' weight='bold' color='prominent'>Entry Point</Text>
                    <Text size='xxs' color='less-prominent'>Optional</Text>
                </div>
                <ToggleSwitch
                    id={`dtl-entry-point-${contractType}`}
                    name='Entry Point'
                    is_enabled={entry.enabled}
                    handleToggle={() => update({ enabled: !entry.enabled, source: compatibleSource })}
                />
            </div>
            {entry.enabled && (
                <div className='dtl__fixed-entry-controls'>
                    <DropdownField
                        label='Trigger mode'
                        value={entry.mode}
                        options={[{ value: 'manual', label: 'Manual Trigger' }, { value: 'smart', label: 'Smart Trigger' }]}
                        onChange={value => update({ mode: value as FixedEntryPointMode, source: compatibleSource })}
                    />
                    {entry.mode === 'smart' && (
                        <NumberField label='Analysis Window' value={entry.analysisWindowSeconds} onChange={value => update({ analysisWindowSeconds: Math.max(5, Math.round(value)) })} min={5} max={3600} step={1} suffix='seconds' />
                    )}
                    {entry.mode === 'manual' && digitBarrierContract && (
                        <>
                            <DropdownField
                                label='Digit trigger'
                                value={entry.digitTrigger}
                                options={[
                                    { value: 'exact', label: 'Exact Digit' },
                                    ...(supportsBarrierCountTrigger ? [{ value: 'barrier_count', label: 'Digit Barrier Count' }] : []),
                                    ...rankedTriggerOptions,
                                ]}
                                onChange={value => update({ digitTrigger: value as ContractTypeConfig['entryPoint']['digitTrigger'] })}
                            />
                            {entry.digitTrigger === 'exact' && (
                                <NumberField label='Trigger Digit' value={entry.digitValue} onChange={value => update({ digitValue: Math.round(value) })} min={0} max={9} step={1} />
                            )}
                            {(entry.digitTrigger.includes('_') && entry.digitTrigger !== 'barrier_count') && (
                                <NumberField label='Distribution Ticks' value={entry.lookback} onChange={value => update({ lookback: Math.max(10, Math.min(20000, Math.round(value))) })} min={10} max={20000} step={1} />
                            )}
                            {entry.digitTrigger === 'barrier_count' && (
                                <>
                                    <NumberField
                                        label='Required Count'
                                        value={entry.barrierCountRequired}
                                        onChange={value => update({ barrierCountRequired: Math.max(1, Math.min(100, Math.round(value))) })}
                                        min={1}
                                        max={100}
                                        step={1}
                                    />
                                    <DropdownField
                                        label='Count Matching'
                                        value={entry.barrierCountMatch}
                                        options={[{ value: 'exact', label: 'Exact' }, { value: 'or_more', label: 'Or More' }]}
                                        onChange={value => update({ barrierCountMatch: value as BarrierCountMatchMode })}
                                    />
                                    <DropdownField
                                        label='Barrier Direction'
                                        value={entry.barrierCountDirection}
                                        options={[{ value: 'below', label: 'Below' }, { value: 'above', label: 'Above' }]}
                                        onChange={value => update({ barrierCountDirection: value as BarrierCountDirection })}
                                    />
                                    <NumberField
                                        label='Digit Barrier'
                                        value={entry.barrierDigit}
                                        onChange={value => update({ barrierDigit: Math.round(value) })}
                                        min={0}
                                        max={9}
                                        step={1}
                                    />
                                </>
                            )}
                        </>
                    )}
                    {entry.mode === 'manual' && parityContract && (
                        <>
                            <DropdownField
                                label='Observed digit condition'
                                value={resolveParityEntryTrigger(entry, config.prediction)}
                                options={[
                                    { value: 'even', label: 'Consecutive Even Digits' },
                                    { value: 'odd', label: 'Consecutive Odd Digits' },
                                ]}
                                onChange={value => update({ digitTrigger: value as 'even' | 'odd' })}
                            />
                            <NumberField
                                label='Consecutive Digits'
                                value={entry.digitCount || 1}
                                onChange={value => update({ digitCount: Math.max(1, Math.min(100, Math.round(value))) })}
                                min={1}
                                max={100}
                                step={1}
                            />
                        </>
                    )}
                    {entry.mode === 'manual' && directionalContract && (
                        <DropdownField
                            label='Trigger source'
                            value={compatibleSource}
                            options={[
                                { value: 'movements', label: 'Ticks / Movements' },
                                { value: 'candles', label: 'Closed Candles' },
                            ]}
                            onChange={value => update({ source: value as FixedEntryPointSource })}
                        />
                    )}
                    {entry.mode === 'manual' && directionalContract && compatibleSource === 'movements' && (
                        <>
                            <NumberField label='Movement Count' value={entry.movementCount} onChange={value => update({ movementCount: Math.max(1, Math.round(value)) })} min={1} max={100} step={1} />
                            <DropdownField label='Movement Direction' value={entry.movementDirection} options={[{ value: 'rise', label: 'Rise' }, { value: 'fall', label: 'Fall' }]} onChange={value => update({ movementDirection: value as 'rise' | 'fall' })} />
                        </>
                    )}
                    {entry.mode === 'manual' && directionalContract && compatibleSource === 'candles' && (
                        <>
                            <NumberField label='Closed Candles' value={entry.candleCount} onChange={value => update({ candleCount: Math.max(1, Math.round(value)) })} min={1} max={100} step={1} />
                            <NumberField label='Candle Timeframe' value={entry.candleTimeframe} onChange={value => update({ candleTimeframe: Math.max(1, Math.round(value)) })} min={1} max={1440} step={1} />
                            <DropdownField label='Timeframe Unit' value={entry.candleTimeframeUnit} options={[{ value: 's', label: 'Seconds' }, { value: 'm', label: 'Minutes' }, { value: 'h', label: 'Hours' }, { value: 'd', label: 'Days' }]} onChange={value => update({ candleTimeframeUnit: value as 's' | 'm' | 'h' | 'd' })} />
                            <DropdownField label='Candle Direction' value={entry.candleDirection} options={[{ value: 'bullish', label: 'Bullish' }, { value: 'bearish', label: 'Bearish' }]} onChange={value => update({ candleDirection: value as 'bullish' | 'bearish' })} />
                        </>
                    )}
                </div>
            )}
        </section>
    );
};

const TradingPanel: React.FC<TradingPanelProps> = ({
    contractType, config, session, updateConfig,
    startTrading, stopTrading, resetSession,
    predictionOptions = [], panelLabel, panelColor, digitMarkets = [],
    contractInfo, serverTimeEpoch,
    canStart, startHint, toolbarContent, hideDuration = false, lockExecutionMode = false,
}) => {
    const pnlColor = session.sessionPnl > 0 ? '#22c55e' : session.sessionPnl < 0 ? '#f87171' : 'var(--text-prominent)';
    const mmDesc = getMmDescription(config.mmType);
    const startEnabled = canStart ?? Boolean(config.prediction);
    const [matchesSettingsOpen, setMatchesSettingsOpen] = useState(false);
    useEffect(() => {
        if (contractType === 'matches_tool') setMatchesSettingsOpen(false);
    }, [contractType]);

    return (
        <CollapsibleCard title={`${panelLabel} Trading`} className={classNames('dtl__section--trading', {
            'dtl__section--matches-trading': contractType === 'matches_tool',
        })}>
            {/* ── Row 1: Prediction Buttons + Start/Stop ── */}
            <div className='dtl__trading-row'>
                {toolbarContent || (
                    <div className='dtl__prediction-group'>
                        {predictionOptions.map(opt => (
                            <button
                                key={opt.value}
                                className={classNames('dtl__prediction-btn', { 'dtl__prediction-btn--active': config.prediction === opt.value })}
                                style={config.prediction === opt.value ? { borderColor: panelColor, backgroundColor: `${panelColor}22`, color: panelColor } : undefined}
                                onClick={() => updateConfig(contractType, { prediction: opt.value })}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>
                )}
                <div className='dtl__action-group'>
                    <div className='dtl__execution-mode'>
                        <DropdownField
                            label='Execution mode'
                            value={config.executionMode}
                            options={[
                                { value: 'conditions', label: 'Check conditions each trade' },
                                { value: 'continuous', label: 'Back to back after first signal' },
                                {
                                    value: 'continuous_recovery_analysis',
                                    label: 'Back to back + analysis after recovery',
                                },
                            ]}
                            onChange={value => updateConfig(contractType, { executionMode: value as ExecutionMode })}
                            disabled={session.isRunning || lockExecutionMode}
                            noLabel
                        />
                    </div>
                    {!session.isRunning ? (
                        <button className='dtl__start-btn' disabled={!startEnabled} onClick={() => startTrading(contractType)} title={!startEnabled ? (startHint || 'Complete the required setup first') : 'Start trading'}>
                            Start
                        </button>
                    ) : (
                        <button className='dtl__stop-btn' onClick={() => stopTrading(contractType)}>
                            Stop
                        </button>
                    )}
                    {session.totalTrades > 0 && !session.isRunning && (
                        <button className='dtl__reset-btn' onClick={() => resetSession(contractType)}>Reset</button>
                    )}
                </div>
            </div>

            {/* High/Low Tick has no entry-point concept — the contract is a
                pure tick-position prediction (selected_tick), so the fixed
                entry-point editor is not rendered for it. */}
            {contractType !== 'strategy_builder' && contractType !== 'matches_tool' && contractType !== 'differs_tool' && contractType !== 'advanced_over_under_pro' && contractType !== 'high_low_tick' && (
                <FixedEntryPointEditor
                    contractType={contractType}
                    config={config}
                    onChange={entryPoint => updateConfig(contractType, { entryPoint })}
                />
            )}

            {/* ── Row 2: Session Stats Bar ── */}
            {session.totalTrades > 0 && (
                <div className='dtl__stats-bar'>
                    <div className='dtl__stat'>
                        <span className='dtl__stat-label'>PnL</span>
                        <span className='dtl__stat-value' style={{ color: pnlColor }}>
                            {session.sessionPnl >= 0 ? '+' : ''}{session.sessionPnl.toFixed(2)}
                        </span>
                    </div>
                    <div className='dtl__stat'>
                        <span className='dtl__stat-label'>Stake</span>
                        <span className='dtl__stat-value'>{session.currentStake.toFixed(2)}</span>
                    </div>
                    <div className='dtl__stat'>
                        <span className='dtl__stat-label'>W / L</span>
                        <span className='dtl__stat-value'>
                            <span style={{ color: '#22c55e' }}>{session.wins}</span>
                            <span className='dtl__stat-sep'>/</span>
                            <span style={{ color: '#f87171' }}>{session.losses}</span>
                        </span>
                    </div>
                    <div className='dtl__stat'>
                        <span className='dtl__stat-label'>Streak</span>
                        <span className='dtl__stat-value'>
                            {session.consecutiveLosses > 0 && <span style={{ color: '#f87171' }}>{session.consecutiveLosses}L</span>}
                            {session.consecutiveWins > 0 && <span style={{ color: '#22c55e' }}>{session.consecutiveWins}W</span>}
                            {session.consecutiveLosses === 0 && session.consecutiveWins === 0 && <span>-</span>}
                        </span>
                    </div>
                    {session.isRecoveryMode && (
                        <div className='dtl__stat dtl__stat--recovery'>
                            <span className='dtl__stat-label'>Recovery</span>
                            <span className='dtl__stat-value' style={{ color: '#f59e0b' }}>{session.recoveryWins}W</span>
                        </div>
                    )}
                    {session.isWaitingForSettlement && (
                        <ContractCountdown contractInfo={contractInfo} serverTimeEpoch={serverTimeEpoch} />
                    )}
                </div>
            )}

            {/* ── Row 3: Trading Config ── */}
            <div className={classNames('dtl__mm', { 'dtl__matches-trade-settings': contractType === 'matches_tool' })}>
                {contractType === 'matches_tool' ? (
                    <button
                        type='button'
                        className='dtl__matches-fold-toggle dtl__matches-trade-settings-toggle'
                        aria-expanded={matchesSettingsOpen}
                        onClick={() => setMatchesSettingsOpen(open => !open)}
                    >
                        <span>
                            <span className='dtl__matches-fold-title'>Trade Settings</span>
                            <span className='dtl__matches-fold-subtitle'>Stake, limits, duration, speed and money management</span>
                        </span>
                        <Icon icon='IcChevronDown' className={classNames('dtl__matches-fold-chevron', { 'dtl__matches-fold-chevron--open': matchesSettingsOpen })} />
                    </button>
                ) : (
                    <div className='dtl__mm-header'>
                        <Text size='xs' weight='bold' color='less-prominent'>TRADE SETTINGS</Text>
                    </div>
                )}
                {(contractType !== 'matches_tool' || matchesSettingsOpen) && (
                    <div className='dtl__mm-body'>
                    {/* Base Stake + Take Profit + Stop Loss + Duration */}
                    <div className='dtl__mm-row'>
                        <DropdownField
                            label='Stake Mode'
                            hint='How to determine stake per trade'
                            value={config.stakeMode}
                            options={STAKE_MODE_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                            onChange={v => updateConfig(contractType, { stakeMode: v as StakeMode })}
                        />
                        {config.stakeMode === 'fixed' ? (
                            <NumberField label='Base Stake ($)' hint='Initial amount per trade' value={config.baseStake} onChange={v => updateConfig(contractType, { baseStake: v })} min={0.35} step={0.01} />
                        ) : (
                            <NumberField label='Balance %' hint='Percentage of balance to stake per trade' value={config.percentageStake} onChange={v => updateConfig(contractType, { percentageStake: v })} min={0.01} max={100} step={0.01} suffix='%' />
                        )}
                        <NumberField label='Take Profit ($)' hint='Stop when session profit reaches this' value={config.takeProfit} onChange={v => updateConfig(contractType, { takeProfit: v })} min={0} step={0.5} />
                        <NumberField label='Stop Loss ($)' hint='Stop when session loss reaches this' value={config.stopLoss} onChange={v => updateConfig(contractType, { stopLoss: v })} min={0} step={0.5} />
                        <NumberField label='Trade Limit' hint='Maximum settled trades; 0 means unlimited' value={config.tradeLimit} onChange={v => updateConfig(contractType, { tradeLimit: Math.round(v) })} min={0} step={1} />
                        {!hideDuration && (
                            <NumberField
                                label={contractType === 'rise_fall' || contractType === 'rise_fall_tool' ? 'Duration' : 'Duration (ticks)'}
                                hint={contractType === 'rise_fall' || contractType === 'rise_fall_tool' ? `Duration per contract (1-${getDurationLimits(contractType, config.durationUnit).max})` : 'Ticks per contract (1-10)'}
                                value={config.purchaseDuration}
                                onChange={v => {
                                    const limits = getDurationLimits(contractType, config.durationUnit);
                                    updateConfig(contractType, { purchaseDuration: Math.min(limits.max, Math.max(limits.min, Math.round(v))) });
                                }}
                                min={getDurationLimits(contractType, config.durationUnit).min}
                                max={getDurationLimits(contractType, config.durationUnit).max}
                                step={1}
                            />
                        )}
                        {!hideDuration && (contractType === 'rise_fall' || contractType === 'rise_fall_tool') && (
                            <DropdownField
                                label='Duration Unit'
                                hint='Time unit for contract duration'
                                value={config.durationUnit}
                                options={DURATION_UNIT_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                                onChange={v => updateConfig(contractType, { durationUnit: v as DurationUnit })}
                            />
                        )}
                        {contractType === 'high_low_tick' && (
                            <NumberField
                                label='Selected Tick'
                                hint='The future tick predicted to be the highest (High) or lowest (Low) — separate from the duration'
                                value={config.highLowTickSelectedTick}
                                onChange={v => {
                                    // Respect the user's input: round to a whole
                                    // tick and only pull back to a valid position
                                    // when the value would fall outside the
                                    // duration window.
                                    const nextTick = Math.max(1, Math.round(v));
                                    const limits = getDurationLimits(contractType, config.durationUnit);
                                    const maxTick = Math.max(1, Math.min(limits.max, config.purchaseDuration));
                                    updateConfig(contractType, { highLowTickSelectedTick: Math.min(nextTick, maxTick) });
                                }}
                                min={1}
                                max={Math.max(1, Math.min(getDurationLimits(contractType, config.durationUnit).max, config.purchaseDuration))}
                                step={1}
                            />
                        )}
                        <DropdownField
                            label='Tick Speed'
                            hint={TICK_SPEED_OPTIONS.find(option => option.value === config.tickSpeed)?.description || 'Execution speed between trades'}
                            value={config.tickSpeed}
                            options={TICK_SPEED_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                            onChange={v => updateConfig(contractType, { tickSpeed: v as TickSpeed })}
                        />
                    </div>

                    {/* High/Low Tick Hedging — OFF by default. Both sides
                        (TICKHIGH + TICKLOW) bought together at the same
                        entry/exit spots; MM engages only when the settled
                        hedge's total PnL is negative (both legs lost). */}
                    {contractType === 'high_low_tick' && (
                        <div className='dtl__mm-row dtl__mm-row--activation'>
                            <div className='dtl__mm-field dtl__mm-field--full'>
                                <div className='dtl__mm-reset-heading'>
                                    <div>
                                        <Text size='s' color='prominent'>Hedging (High + Low)</Text>
                                        <Text size='xxs' color='less-prominent'>
                                            Off by default. When enabled, every trade buys BOTH sides (High Tick + Low Tick) together at the same entry spot and stake — same exit spot. Money management applies only when both legs lose (settled hedge PnL negative).
                                        </Text>
                                    </div>
                                    <ToggleSwitch
                                        id={`dtl-hlt-hedging-${contractType}`}
                                        name='Hedging (High + Low)'
                                        is_enabled={config.highLowTickHedging}
                                        handleToggle={() => updateConfig(contractType, { highLowTickHedging: !config.highLowTickHedging })}
                                    />
                                </div>
                                {config.highLowTickHedging && (
                                    <div className='dtl__mm-row'>
                                        <div className='dtl__mm-field'>
                                            <div className='dtl__mm-reset-heading'>
                                                <div>
                                                    <Text size='xs' color='prominent'>Hedge Countdown</Text>
                                                    <Text size='xxs' color='less-prominent'>
                                                        ON by default. Waits for the configured time boundary before each hedge purchase — aligns both legs to the same entry tick. Editable 0–60.
                                                    </Text>
                                                </div>
                                                <ToggleSwitch
                                                    id={`dtl-hlt-countdown-${contractType}`}
                                                    name='Hedge Countdown'
                                                    is_enabled={config.highLowTickHedgeCountdown}
                                                    handleToggle={() => updateConfig(contractType, { highLowTickHedgeCountdown: !config.highLowTickHedgeCountdown })}
                                                />
                                            </div>
                                        </div>
                                        {config.highLowTickHedgeCountdown && (
                                            <>
                                                <div className='dtl__mm-field'>
                                                    <NumberField
                                                        label='Countdown Value'
                                                        hint='Time to wait before each hedge purchase. Default 5 (editable 0–60).'
                                                        value={config.highLowTickHedgeCountdownValue}
                                                        onChange={value => updateConfig(contractType, {
                                                            highLowTickHedgeCountdownValue: Math.min(60, Math.max(0, Math.round(value))),
                                                        })}
                                                        min={0}
                                                        max={60}
                                                        step={1}
                                                    />
                                                </div>
                                                <div className='dtl__mm-field'>
                                                    <DropdownField
                                                        label='Countdown Unit'
                                                        hint='Seconds, ticks, minutes, or hours. Default seconds.'
                                                        value={config.highLowTickHedgeCountdownUnit}
                                                        options={[
                                                            { value: 's', label: 'Seconds' },
                                                            { value: 't', label: 'Ticks' },
                                                            { value: 'm', label: 'Minutes' },
                                                            { value: 'h', label: 'Hours' },
                                                        ]}
                                                        onChange={value => updateConfig(contractType, {
                                                            highLowTickHedgeCountdownUnit: value as 's' | 't' | 'm' | 'h',
                                                        })}
                                                    />
                                                </div>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* MM Strategy + Parameter */}
                    <div className='dtl__mm-row'>
                        <DropdownField
                            label='Money Management'
                            hint='How stake adjusts after trades'
                            value={config.mmType}
                            options={MM_TYPE_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                            onChange={v => {
                                const newMm = v as MmType;
                                updateConfig(contractType, {
                                    mmType: newMm,
                                    mmParam: getMmDefaultParam(newMm),
                                    activationTrigger: newMm === 'none' ? null : config.activationTrigger || 'loss',
                                    activationCount: Math.max(1, Math.round(config.activationCount || 1)),
                                });
                            }}
                        />
                        {config.mmType !== 'none' && mmDesc && (
                            <div className='dtl__mm-desc'>
                                <Text size='xxs' color='less-prominent'>{mmDesc}</Text>
                            </div>
                        )}
                        {!['none', 'compound_win', 'compound_loss', 'cwr'].includes(config.mmType) && (
                            <NumberField
                                label={getMmParamLabel(config.mmType)}
                                hint={getMmParamHint(config.mmType)}
                                value={config.mmParam}
                                onChange={v => updateConfig(contractType, { mmParam: v })}
                                min={
                                    config.mmType === 'percentage'
                                        ? 0.01
                                        : config.mmType === 'martingale' || config.mmType === 'cwr'
                                            ? 1.1
                                            : 0.01
                                }
                                max={config.mmType === 'percentage' ? 100 : undefined}
                                step={config.mmType === 'percentage' ? 0.01 : 0.1}
                            />
                        )}
                        {['compound_win', 'compound_loss', 'cwr'].includes(config.mmType) && (
                            <div className='dtl__mm-field'>
                                <Text size='xs' color='less-prominent'>Mode</Text>
                                <div className='dtl__mm-mode-badge'>
                                    <Text size='xs' color='prominent'>
                                        {config.mmType === 'compound_win'
                                            ? 'Accumulated Wins + Base Stake'
                                            : config.mmType === 'compound_loss'
                                                ? 'Loss Streak + Base Stake'
                                                : 'Compound Wins + Recovery Reset'}
                                    </Text>
                                </div>
                                <Text size='xxs' color='less-prominent' className='dtl__mm-mode-hint'>
                                    {config.mmType === 'compound_win'
                                        ? 'Next stake = base stake + qualifying accumulated win profit.'
                                        : config.mmType === 'compound_loss'
                                            ? 'Next stake = base stake + the active loss streak. Resets after a win.'
                                            : 'Each settled win is added to the active stake. Recovery begins only when your activation rule is met.'}
                                </Text>
                            </div>
                        )}
                        {config.mmType === 'cwr' && (
                            <>
                                <DropdownField
                                    label='Recovery Strategy'
                                    hint='How stake is calculated after the activation rule starts recovery'
                                    value={config.cwrRecoveryMode}
                                    options={CWR_RECOVERY_OPTIONS.map(option => ({
                                        value: option.value,
                                        label: option.label,
                                    }))}
                                    onChange={value => {
                                        const recoveryMode = value as CwrRecoveryMode;
                                        updateConfig(contractType, {
                                            cwrRecoveryMode: recoveryMode,
                                            cwrRecoveryMultiplier: getCwrRecoveryDefaultParam(recoveryMode),
                                        });
                                    }}
                                />
                                {config.cwrRecoveryMode !== 'none' && (
                                    <NumberField
                                        label={getCwrRecoveryParamLabel(config.cwrRecoveryMode)}
                                        hint={getCwrRecoveryParamHint(config.cwrRecoveryMode)}
                                        value={config.cwrRecoveryMultiplier}
                                        onChange={value => updateConfig(contractType, {
                                            cwrRecoveryMultiplier: value,
                                        })}
                                        min={config.cwrRecoveryMode === 'martingale' ? 1.01 : 0.01}
                                        max={config.cwrRecoveryMode === 'percentage_balance' ? 100 : undefined}
                                        step={config.cwrRecoveryMode === 'percentage_balance' ? 0.01 : 0.1}
                                        suffix={config.cwrRecoveryMode === 'percentage_balance' ? '%' : undefined}
                                    />
                                )}
                            </>
                        )}
                    </div>

                    {/* Activation levels (shown when MM is not None) */}
                    {config.mmType !== 'none' && (
                        <div className='dtl__mm-row dtl__mm-row--activation'>
                            <div className='dtl__mm-field dtl__mm-field--full'>
                                <Text size='s' color='less-prominent'>When to Apply Money Management</Text>
                                <div className='dtl__mm-activation'>
                                    <DropdownField
                                        label=''
                                        value={config.activationTrigger || 'loss'}
                                        options={ACTIVATION_OPTIONS}
                                        onChange={v => updateConfig(contractType, { activationTrigger: v as ActivationTrigger })}
                                        noLabel
                                    />
                                    <NumberField
                                        label=''
                                        hint={config.activationTrigger === 'drawdown' || config.activationTrigger === 'profit_target' ? 'Amount ($)' : 'Count'}
                                        value={config.activationCount}
                                        onChange={v => updateConfig(contractType, { activationCount: (config.activationTrigger === 'drawdown' || config.activationTrigger === 'profit_target') ? Math.max(0.01, Math.round(v * 100) / 100) : Math.max(1, Math.round(v)) })}
                                        min={config.activationTrigger === 'drawdown' || config.activationTrigger === 'profit_target' ? 0.01 : 1}
                                        step={config.activationTrigger === 'drawdown' || config.activationTrigger === 'profit_target' ? 0.5 : 1}
                                        noLabel
                                        suffix={config.activationTrigger === 'loss'
                                            ? 'consecutive loss(es)'
                                            : config.activationTrigger === 'win'
                                                ? 'consecutive win(s)'
                                                : config.activationTrigger === 'drawdown'
                                                    ? 'down ($)'
                                                    : config.activationTrigger === 'profit_target'
                                                        ? 'profit ($)'
                                                        : config.activationTrigger === 'total_trades'
                                                            ? 'trade(s)'
                                                            : 'recovery win(s)'}
                                    />
                                </div>
                                <Text size='xxs' color='less-prominent' className='dtl__mm-activation-hint'>
                                    {config.activationTrigger === 'loss'
                                        ? 'Money management kicks in after this many consecutive losses'
                                        : config.activationTrigger === 'win'
                                        ? 'Money management kicks in after this many consecutive wins'
                                        : config.activationTrigger === 'drawdown'
                                        ? 'Money management kicks in when session P&L drops to or below this amount'
                                        : config.activationTrigger === 'profit_target'
                                        ? 'Money management kicks in when session P&L reaches or exceeds this amount'
                                        : config.activationTrigger === 'total_trades'
                                        ? 'Money management kicks in after this many total trades (win or loss)'
                                        : 'Money management starts after the configured recovery wins and continues until PnL is positive.'}
                                </Text>
                            </div>
                        </div>
                    )}
                    {config.mmType !== 'none' && (
                        <div className='dtl__mm-row dtl__mm-row--activation'>
                            <div className='dtl__mm-field dtl__mm-field--full'>
                                <div className='dtl__mm-reset-heading'>
                                    <div>
                                        <Text size='s' color='prominent'>Reset back to base stake</Text>
                                        <Text size='xxs' color='less-prominent'>Start a fresh money-management cycle when the selected reset rule is met.</Text>
                                    </div>
                                    <ToggleSwitch
                                        id={`dtl-mm-reset-${contractType}`}
                                        name='Reset back to base stake'
                                        is_enabled={config.resetStakeEnabled}
                                        handleToggle={() => updateConfig(contractType, { resetStakeEnabled: !config.resetStakeEnabled })}
                                    />
                                </div>
                                {config.resetStakeEnabled && (
                                    <div className='dtl__mm-reset-controls'>
                                        {config.resetStakeTrigger !== 'profit_gte' ? (
                                            <>
                                                <Text size='xs' color='less-prominent'>After</Text>
                                                <NumberField
                                                    label=''
                                                    hint='Settled result count before resetting'
                                                    value={config.resetStakeCount}
                                                    onChange={value => updateConfig(contractType, {
                                                        resetStakeCount: Math.max(1, Math.round(value)),
                                                    })}
                                                    min={1}
                                                    step={1}
                                                    noLabel
                                                />
                                                <DropdownField
                                                    label=''
                                                    value={config.resetStakeTrigger}
                                                    options={[
                                                        { value: 'win', label: 'Win(s)' },
                                                        { value: 'loss', label: 'Loss(es)' },
                                                        { value: 'profit_gte', label: 'Profit is greater than or equal to' },
                                                    ]}
                                                    onChange={value => updateConfig(contractType, { resetStakeTrigger: value as ResetStakeTrigger })}
                                                    noLabel
                                                />
                                            </>
                                        ) : (
                                            <>
                                                <DropdownField
                                                    label=''
                                                    value={config.resetStakeTrigger}
                                                    options={[
                                                        { value: 'win', label: 'After X Win(s)' },
                                                        { value: 'loss', label: 'After X Loss(es)' },
                                                        { value: 'profit_gte', label: 'Profit is greater than or equal to' },
                                                    ]}
                                                    onChange={value => updateConfig(contractType, { resetStakeTrigger: value as ResetStakeTrigger })}
                                                    noLabel
                                                />
                                                <DropdownField
                                                    label=''
                                                    value={config.resetStakeProfitMode}
                                                    options={[
                                                        { value: 'base_stake', label: 'Base Stake' },
                                                        { value: 'custom', label: 'Manual Amount' },
                                                    ]}
                                                    onChange={value => updateConfig(contractType, {
                                                        resetStakeProfitMode: value as ResetStakeProfitMode,
                                                    })}
                                                    noLabel
                                                />
                                                {config.resetStakeProfitMode === 'custom' && (
                                                    <NumberField
                                                        label=''
                                                        hint='Cycle profit threshold before resetting'
                                                        value={config.resetStakeProfitThreshold}
                                                        onChange={value => updateConfig(contractType, {
                                                            resetStakeProfitThreshold: Math.max(0.01, Math.round(value * 100) / 100),
                                                        })}
                                                        min={0.01}
                                                        step={0.01}
                                                        noLabel
                                                    />
                                                )}
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                    {/* Entry Condition — Matches/Differs only */}
                    {contractType === 'matches_differs' && (
                        <div className='dtl__mm-row dtl__mm-row--activation'>
                            <div className='dtl__mm-field'>
                                <Text size='s' color='less-prominent'>Entry Condition</Text>
                                <div className='dtl__mm-activation'>
                                    <DropdownField
                                        label=''
                                        value={config.entryCondition}
                                        options={ENTRY_CONDITION_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                                        onChange={v => updateConfig(contractType, { entryCondition: v as EntryCondition })}
                                        noLabel
                                    />
                                </div>
                            </div>
                            {config.entryCondition !== 'none' && (
                                <div className='dtl__mm-field'>
                                    <Text size='s' color='less-prominent'>Condition Market</Text>
                                    <div className='dtl__mm-activation'>
                                        <DropdownField
                                            label=''
                                            value={config.entryConditionMarket}
                                            options={[
                                                { value: '__auto__', label: 'Auto Markets (scan all supported)' },
                                                ...digitMarkets.map(m => ({ value: m.symbol, label: m.display_name })),
                                            ]}
                                            onChange={v => updateConfig(contractType, { entryConditionMarket: v })}
                                            noLabel
                                        />
                                    </div>
                                    <Text size='xxs' color='less-prominent' className='dtl__mm-activation-hint'>
                                        {config.entryConditionMarket === '__auto__'
                                            ? 'Scans every supported market in parallel; the triggering digit becomes the barrier'
                                            : `Waits for condition on selected market — barrier auto-detected`}
                                    </Text>
                                </div>
                            )}
                        </div>
                    )}
                    </div>
                )}
            </div>
        </CollapsibleCard>
    );
};

// ═══════════════════════════════════════════════════════════════════
// Reusable Form Fields
// ═══════════════════════════════════════════════════════════════════

const NumberField: React.FC<{
    label: string; value: number; onChange: (v: number) => void;
    min: number; max?: number; step: number; disabled?: boolean; noLabel?: boolean;
    suffix?: string; hint?: string;
}> = ({ label, value, onChange, min, max, step, disabled, noLabel, suffix, hint }) => {
    const [local, setLocal] = useState(value.toString());
    useEffect(() => { setLocal(value.toString()); }, [value]);

    return (
        <div className={classNames('dtl__mm-field', { 'dtl__mm-field--nolabel': noLabel })}>
            {!noLabel && (
                <>
                    <Text size='xs' color='less-prominent'>{label}</Text>
                    {hint && <Text size='xxs' color='general' className='dtl__mm-hint'>{hint}</Text>}
                </>
            )}
            <div className='dtl__mm-input-wrap'>
                <input
                    type='number'
                    className='dtl__mm-input'
                    aria-label={label}
                    value={local}
                    min={min} max={max} step={step}
                    disabled={disabled}
                    onChange={e => {
                        const v = e.target.value;
                        setLocal(v);
                        if (v !== '') {
                            const n = parseFloat(v);
                            if (!isNaN(n) && n >= min) {
                                const clamped = max !== undefined ? Math.min(max, n) : n;
                                onChange(clamped);
                            }
                        }
                    }}
                    onBlur={() => setLocal(value.toString())}
                />
                {suffix && <span className='dtl__mm-suffix'>{suffix}</span>}
            </div>
        </div>
    );
};

const DropdownField: React.FC<{
    label: string; value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
    disabled?: boolean; noLabel?: boolean; hint?: string;
}> = ({ label, value, options, onChange, disabled, noLabel, hint }) => {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useOnClickOutside(ref, () => setOpen(false));

    const selectedLabel = options.find(o => o.value === value)?.label || value;

    return (
        <div className={classNames('dtl__mm-field', { 'dtl__mm-field--nolabel': noLabel })}>
            {!noLabel && (
                <>
                    <Text size='xs' color='less-prominent'>{label}</Text>
                    {hint && <Text size='xxs' color='general' className='dtl__mm-hint'>{hint}</Text>}
                </>
            )}
            <div className='dtl__dropdown' ref={ref}>
                <button
                    className={classNames('dtl__dropdown-trigger', 'dtl__mm-dropdown-trigger', { 'dtl__dropdown-trigger--open': open })}
                    aria-label={label}
                    onClick={() => !disabled && setOpen(!open)}
                    disabled={disabled}
                >
                    <Text size='xs' color='prominent'>{selectedLabel}</Text>
                    <Icon icon='IcChevronDown' className={classNames('dtl__chevron', { 'dtl__chevron--open': open })} />
                </button>
                {open && (
                    <div className='dtl__dropdown-menu'>
                        {options.map(o => (
                            <button key={o.value} className={classNames('dtl__dropdown-item', { 'dtl__dropdown-item--active': value === o.value })} onClick={() => { onChange(o.value); setOpen(false); }}>
                                <Text size='xs' color='prominent'>{o.label}</Text>
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

// --------------- Main Export ---------------
const OverUnderToolTradingControls = ({
    config,
    session,
    updateConfig,
}: {
    config: ContractTypeConfig;
    session: SessionState;
    updateConfig: (patch: Partial<ContractTypeConfig>) => void;
}) => {
    const mmDescription = getMmDescription(config.mmType);
    return (
        <>
            <CollapsibleCard
                title='Trade Settings'
                subtitle={
                    config.overUnderAutoPurchase
                        ? 'Manual duration remains separate from group auto durations'
                        : 'Manual execution settings'
                }
            >
                <div className='dtl__mm-row'>
                    <DropdownField
                        label='Stake Mode'
                        value={config.stakeMode}
                        options={STAKE_MODE_OPTIONS.map(option => ({ value: option.value, label: option.label }))}
                        onChange={value => updateConfig({ stakeMode: value as StakeMode })}
                    />
                    {config.stakeMode === 'fixed' ? (
                        <NumberField
                            label='Base Stake ($)'
                            value={config.baseStake}
                            onChange={baseStake => updateConfig({ baseStake })}
                            min={0.35}
                            step={0.01}
                        />
                    ) : (
                        <NumberField
                            label='Balance %'
                            value={config.percentageStake}
                            onChange={percentageStake => updateConfig({ percentageStake })}
                            min={0.01}
                            max={100}
                            step={0.01}
                            suffix='%'
                        />
                    )}
                    <NumberField
                        label='Take Profit ($)'
                        value={config.takeProfit}
                        onChange={takeProfit => updateConfig({ takeProfit })}
                        min={0}
                        step={0.5}
                    />
                    <NumberField
                        label='Stop Loss ($)'
                        value={config.stopLoss}
                        onChange={stopLoss => updateConfig({ stopLoss })}
                        min={0}
                        step={0.5}
                    />
                    <NumberField
                        label='Trade Limit'
                        hint='0 means unlimited'
                        value={config.tradeLimit}
                        onChange={tradeLimit => updateConfig({ tradeLimit: Math.round(tradeLimit) })}
                        min={0}
                        step={1}
                    />
                    <NumberField
                        label='Manual Duration (ticks)'
                        hint='Used only when Auto Purchase is off'
                        value={config.purchaseDuration}
                        onChange={purchaseDuration =>
                            updateConfig({ purchaseDuration: Math.min(10, Math.max(1, Math.round(purchaseDuration))) })
                        }
                        min={1}
                        max={10}
                        step={1}
                    />
                    <DropdownField
                        label='Tick Speed'
                        value={config.tickSpeed}
                        options={TICK_SPEED_OPTIONS.map(option => ({ value: option.value, label: option.label }))}
                        onChange={value => updateConfig({ tickSpeed: value as TickSpeed })}
                    />
                    <DropdownField
                        label='Execution Mode'
                        value={config.executionMode}
                        options={[
                            { value: 'conditions', label: 'Check conditions each trade' },
                            { value: 'continuous', label: 'Back to back after first signal' },
                            { value: 'continuous_recovery_analysis', label: 'Back to back + analysis after recovery' },
                        ]}
                        onChange={value => updateConfig({ executionMode: value as ExecutionMode })}
                        disabled={config.overUnderAutoPurchase || session.isRunning}
                    />
                </div>
            </CollapsibleCard>

            <CollapsibleCard title='Money Management' subtitle={mmDescription || 'Fixed base stake'}>
                <div className='dtl__mm-row'>
                    <DropdownField
                        label='Money Management'
                        value={config.mmType}
                        options={MM_TYPE_OPTIONS.map(option => ({ value: option.value, label: option.label }))}
                        onChange={value => {
                            const mmType = value as MmType;
                            updateConfig({
                                mmType,
                                mmParam: getMmDefaultParam(mmType),
                                activationTrigger: mmType === 'none' ? null : config.activationTrigger || 'loss',
                            });
                        }}
                    />
                    {!['none', 'compound_win', 'compound_loss', 'cwr'].includes(config.mmType) && (
                        <NumberField
                            label={getMmParamLabel(config.mmType)}
                            hint={getMmParamHint(config.mmType)}
                            value={config.mmParam}
                            onChange={mmParam => updateConfig({ mmParam })}
                            min={config.mmType === 'martingale' ? 1.1 : 0.01}
                            max={config.mmType === 'percentage' ? 100 : undefined}
                            step={config.mmType === 'percentage' ? 0.01 : 0.1}
                        />
                    )}
                    {config.mmType !== 'none' && (
                        <>
                            <DropdownField
                                label='Activation Trigger'
                                value={config.activationTrigger || 'loss'}
                                options={ACTIVATION_OPTIONS.map(option => ({
                                    value: option.value,
                                    label: option.label,
                                }))}
                                onChange={value => updateConfig({ activationTrigger: value as ActivationTrigger })}
                            />
                            <NumberField
                                label='Activation Value'
                                value={config.activationCount}
                                onChange={activationCount => updateConfig({ activationCount })}
                                min={0.01}
                                step={1}
                            />
                        </>
                    )}
                    {config.mmType === 'cwr' && (
                        <>
                            <DropdownField
                                label='Recovery Strategy'
                                value={config.cwrRecoveryMode}
                                options={CWR_RECOVERY_OPTIONS.map(option => ({
                                    value: option.value,
                                    label: option.label,
                                }))}
                                onChange={value =>
                                    updateConfig({
                                        cwrRecoveryMode: value as CwrRecoveryMode,
                                        cwrRecoveryMultiplier: getCwrRecoveryDefaultParam(value as CwrRecoveryMode),
                                    })
                                }
                            />
                            {config.cwrRecoveryMode !== 'none' && (
                                <NumberField
                                    label={getCwrRecoveryParamLabel(config.cwrRecoveryMode)}
                                    hint={getCwrRecoveryParamHint(config.cwrRecoveryMode)}
                                    value={config.cwrRecoveryMultiplier}
                                    onChange={cwrRecoveryMultiplier => updateConfig({ cwrRecoveryMultiplier })}
                                    min={0.01}
                                    step={0.1}
                                />
                            )}
                        </>
                    )}
                </div>
                {config.mmType !== 'none' && (
                    <div className='dtl__over-under-reset-settings'>
                        <label>
                            <input
                                type='checkbox'
                                checked={config.resetStakeEnabled}
                                onChange={event => updateConfig({ resetStakeEnabled: event.target.checked })}
                            />
                            <span>Reset stake rule</span>
                        </label>
                        {config.resetStakeEnabled && (
                            <>
                                <DropdownField
                                    label='Reset Trigger'
                                    value={config.resetStakeTrigger}
                                    options={[
                                        { value: 'win', label: 'Wins' },
                                        { value: 'loss', label: 'Losses' },
                                        { value: 'profit_gte', label: 'Profit threshold' },
                                    ]}
                                    onChange={value => updateConfig({ resetStakeTrigger: value as ResetStakeTrigger })}
                                />
                                {config.resetStakeTrigger === 'profit_gte' ? (
                                    <>
                                        <DropdownField
                                            label='Reset Profit Mode'
                                            value={config.resetStakeProfitMode}
                                            options={[
                                                { value: 'base_stake', label: 'Base stake profit' },
                                                { value: 'custom', label: 'Custom profit' },
                                            ]}
                                            onChange={value =>
                                                updateConfig({ resetStakeProfitMode: value as ResetStakeProfitMode })
                                            }
                                        />
                                        {config.resetStakeProfitMode === 'custom' && (
                                            <NumberField
                                                label='Profit Threshold ($)'
                                                value={config.resetStakeProfitThreshold}
                                                onChange={resetStakeProfitThreshold =>
                                                    updateConfig({ resetStakeProfitThreshold })
                                                }
                                                min={0.01}
                                                step={0.01}
                                            />
                                        )}
                                    </>
                                ) : (
                                    <NumberField
                                        label='Reset Count'
                                        value={config.resetStakeCount}
                                        onChange={resetStakeCount =>
                                            updateConfig({ resetStakeCount: Math.max(1, Math.round(resetStakeCount)) })
                                        }
                                        min={1}
                                        step={1}
                                    />
                                )}
                            </>
                        )}
                    </div>
                )}
            </CollapsibleCard>

        </>
    );
};

const OverUnderToolStartStopControls = ({
    config, session, startTrading, stopTrading, resetSession, contractInfo, serverTimeEpoch,
}: {
    config: ContractTypeConfig;
    session: SessionState;
    startTrading: () => void;
    stopTrading: () => void;
    resetSession: () => void;
    contractInfo: { expiryEpoch: number | null; isTicks: boolean };
    serverTimeEpoch: number | null;
}) => {
    const pnlColor = session.sessionPnl > 0 ? '#22c55e' : session.sessionPnl < 0 ? '#f87171' : 'var(--text-prominent)';
    return (
        <CollapsibleCard title='Start / Stop controls' subtitle={config.overUnderAutoPurchase ? 'Automated cycle control' : 'Manual trading control'}>
            <div className='dtl__over-under-start-row'>
                {!session.isRunning ? <button className='dtl__start-btn' onClick={startTrading}>Start</button> : <button className='dtl__stop-btn' onClick={stopTrading}>Stop</button>}
                {session.totalTrades > 0 && !session.isRunning && <button className='dtl__reset-btn' onClick={resetSession}>Reset</button>}
                <div className='dtl__stats-bar'>
                    <div className='dtl__stat'><span className='dtl__stat-label'>PnL</span><span className='dtl__stat-value' style={{ color: pnlColor }}>{session.sessionPnl >= 0 ? '+' : ''}{session.sessionPnl.toFixed(2)}</span></div>
                    <div className='dtl__stat'><span className='dtl__stat-label'>Stake</span><span className='dtl__stat-value'>{session.currentStake.toFixed(2)}</span></div>
                    <div className='dtl__stat'><span className='dtl__stat-label'>W / L</span><span className='dtl__stat-value'><span style={{ color: '#22c55e' }}>{session.wins}</span> / <span style={{ color: '#f87171' }}>{session.losses}</span></span></div>
                    {session.isWaitingForSettlement && <ContractCountdown contractInfo={contractInfo} serverTimeEpoch={serverTimeEpoch} />}
                </div>
            </div>
        </CollapsibleCard>
    );
};

// --------------- Even/Odd Tool Trading Controls ---------------
const EvenOddToolTradingControls = ({
    config,
    session,
    updateConfig,
}: {
    config: ContractTypeConfig;
    session: SessionState;
    updateConfig: (patch: Partial<ContractTypeConfig>) => void;
}) => {
    const mmDescription = getMmDescription(config.mmType);
    return (
        <>
            <CollapsibleCard
                title='Trade Settings'
                subtitle={
                    config.evenOddAutoPurchase
                        ? 'Manual duration remains separate from group auto durations'
                        : 'Manual execution settings'
                }
            >
                <div className='dtl__mm-row'>
                    <DropdownField
                        label='Stake Mode'
                        value={config.stakeMode}
                        options={STAKE_MODE_OPTIONS.map(option => ({ value: option.value, label: option.label }))}
                        onChange={value => updateConfig({ stakeMode: value as StakeMode })}
                    />
                    {config.stakeMode === 'fixed' ? (
                        <NumberField
                            label='Base Stake ($)'
                            value={config.baseStake}
                            onChange={baseStake => updateConfig({ baseStake })}
                            min={0.35}
                            step={0.01}
                        />
                    ) : (
                        <NumberField
                            label='Balance %'
                            value={config.percentageStake}
                            onChange={percentageStake => updateConfig({ percentageStake })}
                            min={0.01}
                            max={100}
                            step={0.01}
                            suffix='%'
                        />
                    )}
                    <NumberField
                        label='Take Profit ($)'
                        value={config.takeProfit}
                        onChange={takeProfit => updateConfig({ takeProfit })}
                        min={0}
                        step={0.5}
                    />
                    <NumberField
                        label='Stop Loss ($)'
                        value={config.stopLoss}
                        onChange={stopLoss => updateConfig({ stopLoss })}
                        min={0}
                        step={0.5}
                    />
                    <NumberField
                        label='Trade Limit'
                        hint='0 means unlimited'
                        value={config.tradeLimit}
                        onChange={tradeLimit => updateConfig({ tradeLimit: Math.round(tradeLimit) })}
                        min={0}
                        step={1}
                    />
                    <NumberField
                        label='Manual Duration (ticks)'
                        hint='Used only when Auto Purchase is off'
                        value={config.purchaseDuration}
                        onChange={purchaseDuration =>
                            updateConfig({ purchaseDuration: Math.min(10, Math.max(1, Math.round(purchaseDuration))) })
                        }
                        min={1}
                        max={10}
                        step={1}
                    />
                    <DropdownField
                        label='Tick Speed'
                        value={config.tickSpeed}
                        options={TICK_SPEED_OPTIONS.map(option => ({ value: option.value, label: option.label }))}
                        onChange={value => updateConfig({ tickSpeed: value as TickSpeed })}
                    />
                    <DropdownField
                        label='Execution Mode'
                        value={config.executionMode}
                        options={[
                            { value: 'conditions', label: 'Check conditions each trade' },
                            { value: 'continuous', label: 'Back to back after first signal' },
                            { value: 'continuous_recovery_analysis', label: 'Back to back + analysis after recovery' },
                        ]}
                        onChange={value => updateConfig({ executionMode: value as ExecutionMode })}
                        disabled={config.evenOddAutoPurchase || session.isRunning}
                    />
                </div>
            </CollapsibleCard>

            <CollapsibleCard title='Money Management' subtitle={mmDescription || 'Fixed base stake'}>
                <div className='dtl__mm-row'>
                    <DropdownField
                        label='Money Management'
                        value={config.mmType}
                        options={MM_TYPE_OPTIONS.map(option => ({ value: option.value, label: option.label }))}
                        onChange={value => {
                            const mmType = value as MmType;
                            updateConfig({
                                mmType,
                                mmParam: getMmDefaultParam(mmType),
                                activationTrigger: mmType === 'none' ? null : config.activationTrigger || 'loss',
                            });
                        }}
                    />
                    {!['none', 'compound_win', 'compound_loss', 'cwr'].includes(config.mmType) && (
                        <NumberField
                            label={getMmParamLabel(config.mmType)}
                            hint={getMmParamHint(config.mmType)}
                            value={config.mmParam}
                            onChange={mmParam => updateConfig({ mmParam })}
                            min={config.mmType === 'martingale' ? 1.1 : 0.01}
                            max={config.mmType === 'percentage' ? 100 : undefined}
                            step={config.mmType === 'percentage' ? 0.01 : 0.1}
                        />
                    )}
                    {config.mmType !== 'none' && (
                        <>
                            <DropdownField
                                label='Activation Trigger'
                                value={config.activationTrigger || 'loss'}
                                options={ACTIVATION_OPTIONS.map(option => ({
                                    value: option.value,
                                    label: option.label,
                                }))}
                                onChange={value => updateConfig({ activationTrigger: value as ActivationTrigger })}
                            />
                            <NumberField
                                label='Activation Value'
                                value={config.activationCount}
                                onChange={activationCount => updateConfig({ activationCount })}
                                min={0.01}
                                step={1}
                            />
                        </>
                    )}
                    {config.mmType === 'cwr' && (
                        <>
                            <DropdownField
                                label='Recovery Strategy'
                                value={config.cwrRecoveryMode}
                                options={CWR_RECOVERY_OPTIONS.map(option => ({
                                    value: option.value,
                                    label: option.label,
                                }))}
                                onChange={value =>
                                    updateConfig({
                                        cwrRecoveryMode: value as CwrRecoveryMode,
                                        cwrRecoveryMultiplier: getCwrRecoveryDefaultParam(value as CwrRecoveryMode),
                                    })
                                }
                            />
                            {config.cwrRecoveryMode !== 'none' && (
                                <NumberField
                                    label={getCwrRecoveryParamLabel(config.cwrRecoveryMode)}
                                    hint={getCwrRecoveryParamHint(config.cwrRecoveryMode)}
                                    value={config.cwrRecoveryMultiplier}
                                    onChange={cwrRecoveryMultiplier => updateConfig({ cwrRecoveryMultiplier })}
                                    min={0.01}
                                    step={0.1}
                                />
                            )}
                        </>
                    )}
                </div>
                {config.mmType !== 'none' && (
                    <div className='dtl__over-under-reset-settings'>
                        <label>
                            <input
                                type='checkbox'
                                checked={config.resetStakeEnabled}
                                onChange={event => updateConfig({ resetStakeEnabled: event.target.checked })}
                            />
                            <span>Reset stake rule</span>
                        </label>
                        {config.resetStakeEnabled && (
                            <>
                                <DropdownField
                                    label='Reset Trigger'
                                    value={config.resetStakeTrigger}
                                    options={[
                                        { value: 'win', label: 'Wins' },
                                        { value: 'loss', label: 'Losses' },
                                        { value: 'profit_gte', label: 'Profit threshold' },
                                    ]}
                                    onChange={value => updateConfig({ resetStakeTrigger: value as ResetStakeTrigger })}
                                />
                                {config.resetStakeTrigger === 'profit_gte' ? (
                                    <>
                                        <DropdownField
                                            label='Reset Profit Mode'
                                            value={config.resetStakeProfitMode}
                                            options={[
                                                { value: 'base_stake', label: 'Base stake profit' },
                                                { value: 'custom', label: 'Custom profit' },
                                            ]}
                                            onChange={value =>
                                                updateConfig({ resetStakeProfitMode: value as ResetStakeProfitMode })
                                            }
                                        />
                                        {config.resetStakeProfitMode === 'custom' && (
                                            <NumberField
                                                label='Profit Threshold ($)'
                                                value={config.resetStakeProfitThreshold}
                                                onChange={resetStakeProfitThreshold =>
                                                    updateConfig({ resetStakeProfitThreshold })
                                                }
                                                min={0.01}
                                                step={0.01}
                                            />
                                        )}
                                    </>
                                ) : (
                                    <NumberField
                                        label='Reset Count'
                                        value={config.resetStakeCount}
                                        onChange={resetStakeCount =>
                                            updateConfig({ resetStakeCount: Math.max(1, Math.round(resetStakeCount)) })
                                        }
                                        min={1}
                                        step={1}
                                    />
                                )}
                            </>
                        )}
                    </div>
                )}
            </CollapsibleCard>

        </>
    );
};

const EvenOddToolStartStopControls = ({
    config, session, startTrading, stopTrading, resetSession, contractInfo, serverTimeEpoch,
}: {
    config: ContractTypeConfig;
    session: SessionState;
    startTrading: () => void;
    stopTrading: () => void;
    resetSession: () => void;
    contractInfo: { expiryEpoch: number | null; isTicks: boolean };
    serverTimeEpoch: number | null;
}) => {
    const pnlColor = session.sessionPnl > 0 ? '#22c55e' : session.sessionPnl < 0 ? '#f87171' : 'var(--text-prominent)';
    return (
        <CollapsibleCard title='Start / Stop controls' subtitle={config.evenOddAutoPurchase ? 'Automated cycle control' : 'Manual trading control'}>
            <div className='dtl__over-under-start-row'>
                {!session.isRunning ? <button className='dtl__start-btn' onClick={startTrading}>Start</button> : <button className='dtl__stop-btn' onClick={stopTrading}>Stop</button>}
                {session.totalTrades > 0 && !session.isRunning && <button className='dtl__reset-btn' onClick={resetSession}>Reset</button>}
                <div className='dtl__stats-bar'>
                    <div className='dtl__stat'><span className='dtl__stat-label'>PnL</span><span className='dtl__stat-value' style={{ color: pnlColor }}>{session.sessionPnl >= 0 ? '+' : ''}{session.sessionPnl.toFixed(2)}</span></div>
                    <div className='dtl__stat'><span className='dtl__stat-label'>Stake</span><span className='dtl__stat-value'>{session.currentStake.toFixed(2)}</span></div>
                    <div className='dtl__stat'><span className='dtl__stat-label'>W / L</span><span className='dtl__stat-value'><span style={{ color: '#22c55e' }}>{session.wins}</span> / <span style={{ color: '#f87171' }}>{session.losses}</span></span></div>
                    {session.isWaitingForSettlement && <ContractCountdown contractInfo={contractInfo} serverTimeEpoch={serverTimeEpoch} />}
                </div>
            </div>
        </CollapsibleCard>
    );
};

// ─────────────────────────────────────────────────────────────────
// Gap Pattern Market Ranking — standalone Trading Lab tool
// Ranks ALL monitored markets by their top-5 digit gap pattern strength.
// Reuses the Even/Odd distribution snapshot infrastructure (history fetch
// + tick subscription) so the scanner shares the same websocket (api_base).
// ─────────────────────────────────────────────────────────────────

const GAP_PATTERN_SIGNAL_LABELS: Record<GapPatternSignal, string> = {
    strong_even: 'Strong Even',
    strong_odd: 'Strong Odd',
    weaker_even: 'Weaker Even',
    weaker_odd: 'Weaker Odd',
    no_pattern: 'No Pattern',
};

const GAP_PATTERN_SIGNAL_COLORS: Record<GapPatternSignal, string> = {
    strong_even: '#0d9488',
    strong_odd: '#d97706',
    weaker_even: '#5eead4',
    weaker_odd: '#fbbf24',
    no_pattern: 'var(--text-less-prominent)',
};

const GAP_PATTERN_ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'] as const;

const GapPatternRankingPanel: React.FC<{
    config: ContractTypeConfig;
    updateConfig: (ct: DigitContractType, patch: Partial<ContractTypeConfig>) => void;
    tickCount: number;
    digitMarkets: { symbol: string; display_name: string }[];
    marketGroups: Record<string, boolean>;
    marketSelections: Record<string, boolean>;
    selectedMarketSymbol: string;
    contractType: DigitContractType;
    onSelectMarket: (symbol: string) => void;
}> = ({
    config,
    updateConfig,
    tickCount,
    digitMarkets,
    marketGroups,
    marketSelections,
    selectedMarketSymbol,
    contractType,
    onSelectMarket,
}) => {
    const [results, setResults] = useState<GapPatternMarketResult[]>([]);
    const [status, setStatus] = useState<'idle' | 'loading' | 'scanning'>('idle');

    // Live ref to the latest config — the scanner reads gap thresholds from here
    // on every evaluation, so editing thresholds does NOT tear down subscriptions.
    const configRef = useRef(config);
    useEffect(() => { configRef.current = config; }, [config]);

    // Stable callback for selecting a market from the ranking list.
    const onSelectMarketRef = useRef(onSelectMarket);
    useEffect(() => { onSelectMarketRef.current = onSelectMarket; }, [onSelectMarket]);

    // Force re-evaluation of all existing snapshots when gap thresholds change.
    // Set inside the main scanner effect; called from a separate threshold watcher.
    const recalculateRef = useRef<() => void>(() => {});

    // Stable serialization of the market filter so we only re-subscribe when the
    // monitored set actually changes (NOT on every threshold keystroke).
    const marketGroupsKey = JSON.stringify(marketGroups);
    const marketSelectionsKey = JSON.stringify(marketSelections);
    const marketsKey = digitMarkets.map(market => market.symbol).join('|');
    const thresholdKey =
        `${config.gapPatternGap1Max}|${config.gapPatternGap2Max}|` +
        `${config.gapPatternGap3Max}|${config.gapPatternGap4Max}`;

    useEffect(() => {
        if (contractType !== 'gap_pattern_ranking') {
            setStatus('idle');
            setResults([]);
            recalculateRef.current = () => {};
            return;
        }
        if (!api_base?.api) {
            setStatus('idle');
            setResults([]);
            recalculateRef.current = () => {};
            return;
        }

        let active = true;
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const states: EvenOddScannerMarketState[] = [];
        const statesBySymbol = new Map<string, EvenOddScannerMarketState>();
        const resultMap = new Map<string, GapPatternMarketResult>();
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        const requiredSampleSize = Math.max(1, Math.round(tickCount));
        setStatus('loading');
        setResults([]); // first-time mount: clear any stale rows from a previous tool

        // Atomic, debounced publish — sort + setResults in ONE operation.
        const publish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                const ranked = rankGapPatternMarkets(Array.from(resultMap.values()));
                setResults(ranked);
            }, 250);
        };

        const updateResult = (state: EvenOddScannerMarketState) => {
            const snapshot = createEvenOddDistributionFromCounts(
                state.counts,
                state.digits.length,
                requiredSampleSize,
                state.revision,
                Date.now(),
                state.hasFreshLiveTick,
            );
            const evaluation = evaluateGapPattern(
                snapshot,
                configRef.current.gapPatternGap1Max,
                configRef.current.gapPatternGap2Max,
                configRef.current.gapPatternGap3Max,
                configRef.current.gapPatternGap4Max,
            );
            if (evaluation) {
                resultMap.set(state.symbol, {
                    ...evaluation,
                    symbol: state.symbol,
                    displayName: state.displayName,
                });
            } else {
                resultMap.delete(state.symbol);
            }
            publish();
        };

        const appendDigit = (state: EvenOddScannerMarketState, digit: number) => {
            appendEvenOddDigit(state.digits, state.counts, digit, requiredSampleSize);
            state.revision += 1;
            state.hasFreshLiveTick = true;
            updateResult(state);
        };

        const subscribeMarket = async (market: { symbol: string; display_name: string }) => {
            if (!active || !api_base?.api) return;
            try {
                const history: any = await api_base.api.send({
                    ticks_history: market.symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: requiredSampleSize,
                    adjust_start_time: 1,
                });
                if (!active || history?.error) return;
                const rawPrecision =
                    history?.pip_size ??
                    history?.history?.pip_size ??
                    (api_base?.pip_sizes as Record<string, number>)?.[market.symbol];
                const parsedPrecision = Number(rawPrecision);
                if (!Number.isInteger(parsedPrecision) || parsedPrecision < 0) return;
                const decimalPlaces = parsedPrecision;
                const prices: Array<number | string> = (history?.history?.prices || []).slice(-requiredSampleSize);
                const digits = prices
                    .map(quote => extractRawDigit(quote, decimalPlaces))
                    .filter((digit): digit is number => digit !== null);
                const counts = new Array(10).fill(0) as number[];
                digits.forEach(digit => { counts[digit] += 1; });
                const times: number[] = (history?.history?.times || []).map((epoch: unknown) => Number(epoch));
                const latestEpoch = times[times.length - 1];
                const state: EvenOddScannerMarketState = {
                    symbol: market.symbol,
                    displayName: market.display_name,
                    digits,
                    counts,
                    decimalPlaces,
                    revision: 1,
                    hasFreshLiveTick: false,
                    lastTickEpoch: Number.isFinite(latestEpoch) ? latestEpoch : null,
                    subscriptionId: null,
                };
                states.push(state);
                statesBySymbol.set(state.symbol, state);
                updateResult(state);

                const subscription: any = await api_base.api.send({ ticks: market.symbol, subscribe: 1 });
                const subscriptionId: string | null = subscription?.subscription?.id || null;
                if (!active || subscription?.error) {
                    if (subscriptionId) {
                        void Promise.resolve(api_base.api.send({ forget: subscriptionId })).catch(() => undefined);
                    }
                    return;
                }
                state.subscriptionId = subscriptionId;
                const acceptTick = (tick: any) => {
                    if (!active || tick?.quote === undefined) return;
                    const digit = extractRawDigit(tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    const epoch = Number(tick.epoch);
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    appendDigit(state, digit);
                };
                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscription);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    acceptTick(initialTick.tick);
                }
            } catch {
                // One unavailable market must not interrupt the other scanner workers.
            }
        };

        const start = async () => {
            messageSubscription =
                api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                    if (!active || data?.msg_type !== 'tick') return;
                    const symbol = data?.tick?.symbol || data?.echo_req?.ticks;
                    if (typeof symbol !== 'string') return;
                    const state = statesBySymbol.get(symbol);
                    if (!state) return;
                    const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                    if (!liveTick) return;
                    if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                    const digit = extractRawDigit(liveTick.tick.quote, state.decimalPlaces);
                    if (digit === null) return;
                    const epoch = Number(liveTick.tick.epoch);
                    if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                    appendDigit(state, digit);
                }) || null;
            const activeSymbols = (api_base.active_symbols as Array<Record<string, unknown>> | undefined) || [];
            const eligibleMarkets = digitMarkets.filter(market => {
                const metadata = activeSymbols.find(symbol => symbol.symbol === market.symbol);
                if (!metadata) return false;
                return isEvenOddScannerMarketEnabled(metadata, marketGroups, marketSelections);
            });
            const concurrency = 4;
            for (let index = 0; index < eligibleMarkets.length && active; index += concurrency) {
                await Promise.all(eligibleMarkets.slice(index, index + concurrency).map(subscribeMarket));
            }
            if (active) setStatus('scanning');
        };

        const cleanup = () => {
            if (!active) return;
            active = false;
            if (publishTimer) clearTimeout(publishTimer);
            publishTimer = null;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            states.forEach(state => {
                if (state.subscriptionId && api_base?.api) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: state.subscriptionId })).catch(() => undefined);
                    } catch {
                        /* best effort */
                    }
                }
                state.subscriptionId = null;
                state.digits.length = 0;
            });
            states.length = 0;
            statesBySymbol.clear();
            resultMap.clear();
        };

        recalculateRef.current = () => { states.forEach(updateResult); };
        void start();
        return () => {
            cleanup();
            recalculateRef.current = () => {};
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [contractType, tickCount, marketsKey, marketGroupsKey, marketSelectionsKey]);

    // Re-evaluate all existing snapshots when gap thresholds change.
    // This avoids tearing down the live subscriptions on every keystroke.
    useEffect(() => {
        recalculateRef.current();
    }, [thresholdKey]);

    const updateGap = (patch: Partial<ContractTypeConfig>) => updateConfig('gap_pattern_ranking', patch);

    return (
        <>
            <CollapsibleCard
                title='Gap Pattern Market Ranking'
                subtitle={
                    status === 'loading'
                        ? 'Loading market histories…'
                        : status === 'scanning'
                            ? `${results.length} market${results.length === 1 ? '' : 's'} ranked`
                            : 'Scanner idle'
                }
            >
                <Text size='xs' color='less-prominent'>
                    Ranks every monitored market by the parity pattern of its top-5 most-appearing
                    digits. Strong Even = ODD→EVEN→EVEN, Strong Odd = EVEN→ODD→ODD, with all four
                    percentage-point gaps (P1−P2, P2−P3, P3−P4, P4−P5) below their thresholds.
                    Weaker patterns keep the parity shape but miss at least one gap.
                </Text>
                <div className='dtl__gap-results' aria-live='polite'>
                    {status === 'loading' && !results.length && (
                        <Text size='xs' color='less-prominent'>
                            Loading independent market histories…
                        </Text>
                    )}
                    {status !== 'loading' && !results.length && (
                        <Text size='xs' color='less-prominent'>
                            No monitored market has a complete snapshot yet. Open the Even / Odd
                            market picker above to choose categories.
                        </Text>
                    )}
                    {results.map((result, index) => {
                        const isSelected = result.symbol === selectedMarketSymbol;
                        const signalColor = GAP_PATTERN_SIGNAL_COLORS[result.signal];
                        const digitParts = result.rankedDigits.map((digit, position) => {
                            const parity = digit % 2 === 0 ? 'EVEN' : 'ODD';
                            const percentage = result.percentages[position];
                            return `${GAP_PATTERN_ORDINALS[position]}: ${digit} (${parity}) — ${percentage.toFixed(2)}%`;
                        }).join(' | ');
                        const gapParts = result.gaps.map((gap, position) => `G${position + 1}=${gap.toFixed(2)}`).join(', ');
                        return (
                            <button
                                type='button'
                                key={result.symbol}
                                className={classNames('dtl__gap-result', {
                                    'dtl__gap-result--selected': isSelected,
                                    'dtl__gap-result--strong': result.signal === 'strong_even' || result.signal === 'strong_odd',
                                    'dtl__gap-result--weaker': result.signal === 'weaker_even' || result.signal === 'weaker_odd',
                                })}
                                aria-pressed={isSelected}
                                onClick={event => {
                                    event.currentTarget.blur();
                                    onSelectMarketRef.current(result.symbol);
                                }}
                            >
                                <span className='dtl__gap-result-rank'>#{index + 1}</span>
                                <span className='dtl__gap-result-market'>
                                    <strong>{result.displayName}</strong>
                                    <small>{result.symbol}</small>
                                </span>
                                <span
                                    className='dtl__gap-result-signal'
                                    style={{ color: signalColor }}
                                >
                                    {GAP_PATTERN_SIGNAL_LABELS[result.signal]}
                                </span>
                                <span className='dtl__gap-result-digits'>{digitParts}</span>
                                <span className='dtl__gap-result-gaps'>{gapParts}</span>
                                <span className='dtl__gap-result-strength'>
                                    Strength {result.strength.toFixed(2)}
                                    {result.fifthDigitBonus && <span className='dtl__gap-result-bonus'> +5th</span>}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </CollapsibleCard>

            <CollapsibleCard
                title='Gap Pattern Settings'
                subtitle='Maximum percentage-point gaps between consecutive top digits'
                defaultOpen={false}
            >
                <div className='dtl__gap-settings-grid'>
                    <NumberField
                        label='G1 Max (P1 − P2)'
                        hint='Smaller = stricter separation between top two digits'
                        value={config.gapPatternGap1Max}
                        onChange={value => updateGap({ gapPatternGap1Max: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                    <NumberField
                        label='G2 Max (P2 − P3)'
                        hint='Smaller = stricter separation between 2nd and 3rd'
                        value={config.gapPatternGap2Max}
                        onChange={value => updateGap({ gapPatternGap2Max: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                    <NumberField
                        label='G3 Max (P3 − P4)'
                        hint='Smaller = stricter separation between 3rd and 4th'
                        value={config.gapPatternGap3Max}
                        onChange={value => updateGap({ gapPatternGap3Max: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                    <NumberField
                        label='G4 Max (P4 − P5)'
                        hint='Smaller = stricter separation between 4th and 5th'
                        value={config.gapPatternGap4Max}
                        onChange={value => updateGap({ gapPatternGap4Max: Math.max(0, value) })}
                        min={0}
                        step={0.01}
                        suffix='pp'
                    />
                </div>
            </CollapsibleCard>
        </>
    );
};

// ─────────────────────────────────────────────────────────────────
// Gap Pattern Trading Controls — surgically transplanted from the
// Even/Odd Tool. Renders the manual-trading cards the Gap Pattern tool
// needs to actually execute DIGITEVEN / DIGITODD contracts on the
// market selected from the ranking list above.
//
// Cards transplanted (in the same order as the Even/Odd Tool):
//   1. Even / Odd Analysis          — live parity strip + competition bar
//   2. Live Digit Distribution      — EvenOddDigitDistribution grid
//   3. Start / Stop controls        — reuses EvenOddToolStartStopControls
//   4. Even / Odd Trading Config    — manual Even / Odd prediction picker
//   5. Trade Settings               — reuses EvenOddToolTradingControls
//   6. Money Management             — reuses EvenOddToolTradingControls
//
// Excluded (per spec): the Even/Odd Auto Market Scan card — the Gap
// Pattern tool has its own scanner (GapPatternRankingPanel above).
//
// All cards operate on the live stream of the market selected inside
// the Gap Pattern ranking (manualSymbolRef / selectedMarketSymbol),
// NOT on a scanner snapshot. No duplicate market feed is created —
// these cards read the same `streamDigits` / `streamLatestDigit` /
// `streamSymbol` already provided by the DigitAnalysisContext that
// every other Trading Lab tool reads.
// ─────────────────────────────────────────────────────────────────

const GapPatternTradingControls: React.FC<{
    config: ContractTypeConfig;
    session: SessionState;
    updateConfig: (patch: Partial<ContractTypeConfig>) => void;
    startTrading: () => void;
    stopTrading: () => void;
    resetSession: () => void;
    contractInfo: { expiryEpoch: number | null; isTicks: boolean };
    serverTimeEpoch: number | null;
    tickCount: number;
    digits: number[];
    streamLatestDigit: number | null;
    streamSymbol?: string;
    markets: { symbol: string; display_name: string }[];
}> = ({
    config,
    session,
    updateConfig,
    startTrading,
    stopTrading,
    resetSession,
    contractInfo,
    serverTimeEpoch,
    tickCount,
    digits,
    streamLatestDigit,
    streamSymbol,
    markets,
}) => {
    // Always operate on the live stream of the selected market — never on
    // a scanner snapshot (the Gap Pattern scanner is purely informational).
    const manualDigits = useMemo(
        () => digits.slice(-tickCount),
        [digits, tickCount]
    );
    const distribution = useMemo(
        () => createEvenOddDistribution(manualDigits, tickCount, manualDigits.length, Date.now(), true),
        [manualDigits, tickCount]
    );
    const latestDigit = streamLatestDigit ?? manualDigits[manualDigits.length - 1] ?? null;
    const selectedName = markets.find(market => market.symbol === streamSymbol)?.display_name
        || streamSymbol
        || 'Selected market';
    const qualification = evaluateEvenOddQualification(distribution);

    // Even/Odd parity strip — same logic as EvenOddToolWorkspace, but
    // always reading from the live manual digits (no scanner branch).
    const evenOddParity = useMemo(() => {
        const counts = distribution.counts;
        const evenCount = counts[0] + counts[2] + counts[4] + counts[6] + counts[8];
        const oddCount = counts[1] + counts[3] + counts[5] + counts[7] + counts[9];
        const total = evenCount + oddCount || 1;
        const evenPct = (evenCount / total) * 100;
        const oddPct = (oddCount / total) * 100;
        const last10 = manualDigits.slice(-10);
        const strip: { letter: string; type: string }[] = last10.map(d =>
            EVEN_DIGITS.includes(d) ? { letter: 'E', type: 'even' } : { letter: 'O', type: 'odd' }
        );
        return { evenCount, oddCount, evenPct, oddPct, strip };
    }, [distribution, manualDigits]);

    return (
        <>
            <CollapsibleCard
                title='Even / Odd Analysis'
                subtitle={`${selectedName} · ${distribution.sampleSize} of ${tickCount} ticks`}
            >
                {evenOddParity.strip.length > 0 && (
                    <>
                        <LiveStrip items={evenOddParity.strip} />
                        <CompetitionBar
                            leftLabel='Even'
                            rightLabel='Odd'
                            leftPct={evenOddParity.evenPct}
                            rightPct={evenOddParity.oddPct}
                            leftColor='#22c55e'
                            rightColor='#f87171'
                        />
                    </>
                )}
                <div className='dtl__over-under-analysis-grid'>
                    <div
                        className={classNames('dtl__over-under-analysis-side', {
                            'dtl__over-under-analysis-side--qualified': qualification?.evenQualified,
                        })}
                    >
                        <Text size='s' weight='bold' color='prominent'>
                            Even
                        </Text>
                        <span>Digits 0, 2, 4, 6, 8</span>
                        <strong>{qualification?.evenQualified ? 'Qualified' : 'Not qualified'}</strong>
                        <span>
                            Tier{' '}
                            {qualification?.evenAutoEligible
                                ? (qualification.tier?.startsWith('E') ? qualification.tier : '—')
                                : '—'}
                        </span>
                    </div>
                    <div
                        className={classNames('dtl__over-under-analysis-side', {
                            'dtl__over-under-analysis-side--qualified': qualification?.oddQualified,
                        })}
                    >
                        <Text size='s' weight='bold' color='prominent'>
                            Odd
                        </Text>
                        <span>Digits 1, 3, 5, 7, 9</span>
                        <strong>{qualification?.oddQualified ? 'Qualified' : 'Not qualified'}</strong>
                        <span>
                            Tier{' '}
                            {qualification?.oddAutoEligible
                                ? (qualification.tier?.startsWith('O') ? qualification.tier : '—')
                                : '—'}
                        </span>
                    </div>
                </div>
                {session.isRunning && (
                    <div className='dtl__over-under-state' role='status'>
                        <span>Manual Even / Odd cycle active</span>
                    </div>
                )}
            </CollapsibleCard>

            <CollapsibleCard
                title='Live Digit Distribution'
                subtitle={`${distribution.sampleSize} of ${tickCount} ticks`}
            >
                <EvenOddDigitDistribution
                    distribution={distribution}
                    latestDigit={latestDigit}
                    scope={config.evenOddScannerScope}
                />
            </CollapsibleCard>

            {/* Reuse the Even/Odd Tool's Start / Stop controls card verbatim.
                The subtitle resolves to "Manual trading control" because the
                Gap Pattern tool has no evenOddAutoPurchase path. */}
            <EvenOddToolStartStopControls
                config={config}
                session={session}
                startTrading={startTrading}
                stopTrading={stopTrading}
                resetSession={resetSession}
                contractInfo={contractInfo}
                serverTimeEpoch={serverTimeEpoch}
            />

            <CollapsibleCard
                title='Even / Odd Trading Configuration'
                subtitle='Manual contract selection'
            >
                <div className='dtl__over-under-config'>
                    <div>
                        <Text size='xs' weight='bold' color='less-prominent'>
                            MANUAL TRADING
                        </Text>
                        <div className='dtl__prediction-group'>
                            {(['even', 'odd'] as EvenOddToolSide[]).map(side => {
                                const isManualActive = config.prediction === side;
                                return (
                                    <button
                                        type='button'
                                        key={side}
                                        className={classNames('dtl__prediction-btn', {
                                            'dtl__prediction-btn--over-active': isManualActive && side === 'even',
                                            'dtl__prediction-btn--under-active': isManualActive && side === 'odd',
                                        })}
                                        aria-pressed={isManualActive}
                                        onClick={() => updateConfig({ prediction: side })}
                                    >
                                        {side === 'even' ? 'Even' : 'Odd'}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </CollapsibleCard>

            {/* Reuse the Even/Odd Tool's Trade Settings + Money Management
                cards verbatim. The validation guard `disabled={config.evenOddAutoPurchase || session.isRunning}`
                on Execution Mode resolves to `disabled={session.isRunning}`
                for the Gap Pattern tool (no auto-purchase path), preserving
                the Even/Odd tool's "lock execution mode while running"
                validation behavior exactly. */}
            <EvenOddToolTradingControls
                config={config}
                session={session}
                updateConfig={updateConfig}
            />
        </>
    );
};

// --------------- Main Export ---------------
const DigitTradingLab = () => (
    <DigitAnalysisProvider>
        <DigitTradingLabInner />
    </DigitAnalysisProvider>
);

export default DigitTradingLab;
