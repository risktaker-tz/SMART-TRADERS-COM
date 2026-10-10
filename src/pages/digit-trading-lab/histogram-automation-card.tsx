// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — HISTOGRAM AUTOMATION CARD
//
// The "Histogram Automation" card that sits directly above each existing
// histogram card in every applicable Trading Lab contract section. It:
//   • reuses the SAME shared tick stream (useDigitAnalysisContext), the
//     SAME window preferences and the SAME percentage formulas as the
//     existing histogram cards (no second data pipeline, no new
//     subscriptions);
//   • drives the pure histogram-automation-engine on every new tick
//     observation;
//   • hands qualifying signals to the lab runtime bridge, which executes
//     them through the EXISTING Trading Lab pipeline (startTrading →
//     fireTrade) — never through a new connection or purchase path.
//
// The card is collapsed by default (its open state persists via
// CollapsibleCard's localStorage convention and is never reset by live
// updates), every toggle is disabled out of the box, and settings persist
// through the lab's existing per-contract config persistence.
// ═══════════════════════════════════════════════════════════════════════
import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { HISTOGRAM_WINDOW_MIN, useTradingLabHistogramDefaults } from '@/utils/trading-lab-histogram-defaults';
import CollapsibleCard from './collapsible-card';
import type { DigitContractType } from './digit-trading-engine';
import {
    buildOverUnderBars,
    computeDigitCounts,
    CONFIRMATION_HISTORY_MIN,
    defaultMirrorOf,
    type DistributionSnapshotLike,
    type MirrorBarrierSelection,
    OU_OVER_BARRIER_DEFAULT,
    OU_OVER_BARRIER_PREFERENCE,
    OU_UNDER_BARRIER_DEFAULT,
    OU_UNDER_BARRIER_PREFERENCE,
    pickOuSideBarrier,
    resolveHistogramDefaultWindow,
    type THistogramDefaultWindowResolution,
    toConfirmationStorageKey,
    toOuMajorStorageKey,
    toOuMirrorStorageKey,
    toPrimaryStorageKey,
    useHistogramWindowPreference,
} from './distribution-histogram-card';
import {
    createDefaultHistogramAutomationCondition,
    createDefaultHistogramAutomationGroup,
    createDefaultHistogramAutomationSettings,
    createDefaultHistogramAutomationStrategy,
    createHistogramAutomationEngineState,
    describeCondition,
    describeStrategy,
    HISTOGRAM_AUTOMATION_CONDITION_GROUP_ORDER,
    HISTOGRAM_AUTOMATION_CONDITION_META,
    HISTOGRAM_AUTOMATION_CYCLE_TRADES_MAX,
    HISTOGRAM_AUTOMATION_TEMPLATE_ORDER,
    HISTOGRAM_AUTOMATION_TEMPLATES,
    HISTOGRAM_BALANCE_DEFAULT_TOLERANCE,
    histogramBalanceModeOfCondition,
    isHistogramAutomationExecutionGateActive,
    isHistogramAutomationLevelArmedPolicy,
    isHistogramBalanceCategoryKey,
    mapHistogramBalanceCondition,
    normalizeHistogramAutomationSettings,
    observeHistogramAutomation,
    templateAvailableForRoles,
    type THistogramAutomationCondition,
    type THistogramAutomationConditionParams,
    type THistogramAutomationConditionType,
    type THistogramAutomationEvaluation,
    type THistogramAutomationGroup,
    type THistogramAutomationGroupLogic,
    type THistogramAutomationLabelResolver,
    type THistogramAutomationRole,
    type THistogramAutomationSettings,
    type THistogramAutomationSignal,
    type THistogramAutomationStrategy,
    type THistogramAutomationStrategyEvaluation,
    type THistogramAutomationTemplateId,
    type THistogramBalanceMode,
    type THistogramComparisonOperator,
} from './histogram-automation-engine';
import { createMatchesDistribution, resolveMatchesRank } from './matches-tool-engine';
import { getRankedDigitsFromDigits, type PercentageRank } from './strategy-builder-engine';

// ─── Runtime bridge (provided by DigitTradingLabInner) ──────────────────
export type THistogramAutomationSessionSnapshot = {
    isRunning: boolean;
    isWaitingForSettlement: boolean;
    purchaseInFlight: boolean;
    canStart: boolean;
};

export type THistogramAutomationBridge = {
    /** Latch a fresh qualifying signal for gated execution. */
    armSignal: (contractType: DigitContractType, signal: THistogramAutomationSignal) => void;
    /** Current latched signal (null once consumed or expired). */
    getSignal: (contractType: DigitContractType) => THistogramAutomationSignal | null;
    /** Expire/invalidate the latched signal. */
    expireSignal: (contractType: DigitContractType, status: 'EXPIRED' | 'INVALIDATED') => void;
    /** Mirror the engine's live qualification state for the execution gate. */
    syncRuntime: (contractType: DigitContractType, runtime: { obsIndex: number; liveQualified: boolean }) => void;
    /** Session/execution snapshot for status display. */
    getSessionSnapshot: (contractType: DigitContractType) => THistogramAutomationSessionSnapshot;
};

export const HistogramAutomationBridgeContext = React.createContext<THistogramAutomationBridge | null>(null);

// ─── Views ──────────────────────────────────────────────────────────────
export type THistogramAutomationViewId =
    | 'over_under'
    | 'even_odd'
    | 'matches_differs'
    | 'rise_fall'
    | 'rise_fall_tool'
    | 'advanced_over_under_pro'
    | 'over_under_tool'
    | 'even_odd_tool'
    | 'multipliers'
    | 'touch_no_touch'
    | 'vanilla_options'
    | 'turbo_options'
    | 'between_contracts'
    | 'in_out_contracts'
    | 'asian_options'
    | 'reset_call_put'
    | 'accumulators';

type TAutomationCategoryDef = {
    key: string;
    label: string;
    role: THistogramAutomationRole;
};

type TAutomationViewDef = {
    label: string;
    /** digits — Over/Under, Even/Odd, Matches/Differs (digit parity/barrier math).
     *  quotes — Rise/Fall movement math (needs N+1 quotes per window).
     *  distribution — tool workspaces' shared distribution snapshot. */
    dataKind: 'digits' | 'quotes' | 'distribution';
    categories: TAutomationCategoryDef[];
};

const RF_CATEGORIES = (prefix: string, primaryLabel: string, confirmationLabel: string): TAutomationCategoryDef[] => [
    { key: `${prefix}_primary_rise`, label: `${primaryLabel} RISE`, role: 'major' },
    { key: `${prefix}_primary_fall`, label: `${primaryLabel} FALL`, role: 'major' },
    { key: `${prefix}_primary_equal`, label: `${primaryLabel} EQUAL`, role: 'major' },
    { key: 'rf_primary_balance', label: `${primaryLabel} RISE−FALL balance (ticks)`, role: 'major' },
    { key: `${prefix}_confirmation_rise`, label: `${confirmationLabel} RISE`, role: 'confirmation' },
    { key: `${prefix}_confirmation_fall`, label: `${confirmationLabel} FALL`, role: 'confirmation' },
    { key: `${prefix}_confirmation_equal`, label: `${confirmationLabel} EQUAL`, role: 'confirmation' },
    { key: 'rf_confirmation_balance', label: `${confirmationLabel} RISE−FALL balance (ticks)`, role: 'confirmation' },
];

export const AUTOMATION_VIEW_DEFS: Record<THistogramAutomationViewId, TAutomationViewDef> = {
    over_under: {
        label: 'Over/Under',
        dataKind: 'digits',
        categories: [
            { key: 'major_over', label: 'Major OVER', role: 'major' },
            { key: 'major_under', label: 'Major UNDER', role: 'major' },
            { key: 'major_equal', label: 'Major EQUAL', role: 'major' },
            { key: 'mirror_over', label: 'Mirror OVER', role: 'mirror' },
            { key: 'mirror_under', label: 'Mirror UNDER', role: 'mirror' },
            { key: 'mirror_equal', label: 'Mirror EQUAL', role: 'mirror' },
        ],
    },
    even_odd: {
        label: 'Even/Odd',
        dataKind: 'digits',
        categories: [
            { key: 'primary_even', label: 'Primary EVEN', role: 'major' },
            { key: 'primary_odd', label: 'Primary ODD', role: 'major' },
            { key: 'confirmation_even', label: 'Confirmation EVEN', role: 'confirmation' },
            { key: 'confirmation_odd', label: 'Confirmation ODD', role: 'confirmation' },
        ],
    },
    matches_differs: {
        label: 'Matches/Differs',
        dataKind: 'digits',
        categories: [
            { key: 'most_1', label: 'Most #1', role: 'major' },
            { key: 'most_2', label: 'Most #2', role: 'major' },
            { key: 'least_1', label: 'Least #1', role: 'mirror' },
            { key: 'least_2', label: 'Least #2', role: 'mirror' },
        ],
    },
    rise_fall: { label: 'Rise/Fall', dataKind: 'quotes', categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation') },
    rise_fall_tool: {
        label: 'Rise/Fall Tool',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    advanced_over_under_pro: {
        label: 'Advanced Over & Under Pro',
        dataKind: 'distribution',
        categories: [
            { key: 'over_side_win', label: 'OVER side', role: 'major' },
            { key: 'over_side_equal', label: 'OVER side EQUAL', role: 'major' },
            { key: 'under_side_win', label: 'UNDER side', role: 'mirror' },
            { key: 'under_side_equal', label: 'UNDER side EQUAL', role: 'mirror' },
        ],
    },
    over_under_tool: {
        label: 'Over/Under Tool',
        dataKind: 'distribution',
        categories: [
            { key: 'side_over', label: 'OVER side', role: 'major' },
            { key: 'side_equal', label: 'EQUAL', role: 'major' },
            { key: 'side_under', label: 'UNDER side', role: 'major' },
        ],
    },
    even_odd_tool: {
        label: 'Even/Odd Tool',
        dataKind: 'distribution',
        categories: [
            { key: 'tool_even', label: 'EVEN', role: 'major' },
            { key: 'tool_odd', label: 'ODD', role: 'major' },
        ],
    },
    multipliers: {
        label: 'Multipliers',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    touch_no_touch: {
        label: 'Touch/No Touch',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    vanilla_options: {
        label: 'Vanilla Options',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    turbo_options: {
        label: 'Turbo Options',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    between_contracts: {
        label: 'Between Contracts',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    in_out_contracts: {
        label: 'In/Out Contracts',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    asian_options: {
        label: 'Asian Options',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    reset_call_put: {
        label: 'Reset Call/Put',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
    // Accumulators read the SAME price-movement math as the other new
    // contract families (Rise/Fall histogram over the shared quotes).
    accumulators: {
        label: 'Accumulators',
        dataKind: 'quotes',
        categories: RF_CATEGORIES('rf', 'Primary', 'Confirmation'),
    },
};

const isRiseFallView = (view: THistogramAutomationViewId): boolean => AUTOMATION_VIEW_DEFS[view]?.dataKind === 'quotes';

// ─── Observation shape ──────────────────────────────────────────────────
type TAutomationObservationValues = Record<string, number | null>;

type TComputedObservation = {
    values: TAutomationObservationValues;
    availableRoles: THistogramAutomationRole[];
};

const computeParityPercentages = (digits: number[]): { even: number | null; odd: number | null } => {
    if (!digits.length) return { even: null, odd: null };
    let even = 0;
    digits.forEach(digit => {
        if (digit % 2 === 0) even += 1;
    });
    return { even: (even / digits.length) * 100, odd: ((digits.length - even) / digits.length) * 100 };
};

const computeMovementStats = (
    quotes: number[]
): {
    rise: number | null;
    fall: number | null;
    equal: number | null;
    riseCount: number;
    fallCount: number;
} => {
    // Identical math to the Rise/Fall histogram card: N movements need N+1
    // quotes; callers pass the already-sliced relevant window. The raw tick
    // counts additionally drive the beginner "tick balance" categories.
    if (quotes.length < 2) return { rise: null, fall: null, equal: null, riseCount: 0, fallCount: 0 };
    let rise = 0;
    let fall = 0;
    let equal = 0;
    for (let i = 1; i < quotes.length; i += 1) {
        if (quotes[i] > quotes[i - 1]) rise += 1;
        else if (quotes[i] < quotes[i - 1]) fall += 1;
        else equal += 1;
    }
    const total = quotes.length - 1;
    return {
        rise: (rise / total) * 100,
        fall: (fall / total) * 100,
        equal: (equal / total) * 100,
        riseCount: rise,
        fallCount: fall,
    };
};

export type THistogramAutomationCardProps = {
    view: THistogramAutomationViewId;
    contractType: DigitContractType;
    settings?: THistogramAutomationSettings;
    onSettingsChange?: (next: THistogramAutomationSettings) => void;
    /** General "Ticks to Analyse" window (barrier resolution + primary windows). */
    tickCount?: number;
    /** Over/Under view — barrier configuration (identical to the histogram card). */
    barrier?: number;
    barrierMode?: 'manual' | 'ranked';
    barrierRank?: PercentageRank;
    /** Tool views — the workspace's shared distribution snapshot. */
    distribution?: DistributionSnapshotLike | null;
    /** Advanced O/U Pro — the tool's over/under barriers. */
    ouOverBarrier?: number;
    ouUnderBarrier?: number;
    /** Over/Under Tool — manual barrier (manual mode). */
    ouManualBarrier?: number;
    /** Over/Under Tool — auto-purchase mode flag + barrier sources,
     * resolved with the SAME preference logic as the tool histogram card. */
    ouAutoPurchase?: boolean;
    ouEnabledAutoBarriers?: Record<string, boolean>;
    ouLockedEligibleBarriers?: string[] | null;
    /** Over/Under view — the user's prediction (for the data-source note). */
    prediction?: 'over' | 'under' | null;
    /** Over/Under view — the histogram card's lifted Major "Data" selection.
     * When the user analyses custom data (e.g. predicting UNDER 4 while
     * analysing UNDER 3), the automation reads THAT data; the trade always
     * executes the configured prediction. */
    ouMajorDataSelection?: MirrorBarrierSelection | null;
    /** Over/Under view — the histogram card's lifted Mirror selection
     * (default: the 9 − N opposite side). */
    ouMirrorSelection?: MirrorBarrierSelection | null;
};

const STATUS_TONES: Record<string, string> = {
    DISABLED: 'dtl__ha-status-chip--muted',
    MONITORING: 'dtl__ha-status-chip--info',
    QUALIFYING: 'dtl__ha-status-chip--warn',
    CONFIRMING: 'dtl__ha-status-chip--warn',
    EXECUTING: 'dtl__ha-status-chip--live',
    EXPIRED: 'dtl__ha-status-chip--muted',
    INVALIDATED: 'dtl__ha-status-chip--muted',
};

// ═══ Main card ═══
const HistogramAutomationCard = ({
    view,
    contractType,
    settings: settingsProp,
    onSettingsChange,
    tickCount = 1000,
    barrier = 5,
    barrierMode = 'manual',
    barrierRank = 'most_1',
    distribution = null,
    ouOverBarrier = 2,
    ouUnderBarrier = 7,
    ouManualBarrier = 5,
    ouAutoPurchase = false,
    ouEnabledAutoBarriers,
    ouLockedEligibleBarriers = null,
    prediction = null,
    ouMajorDataSelection = null,
    ouMirrorSelection = null,
}: THistogramAutomationCardProps) => {
    const bridge = useContext(HistogramAutomationBridgeContext);
    const { quotes, decimalPlaces, symbol: streamSymbol } = useDigitAnalysisContext();
    const { status: defaultsStatus, getValue } = useTradingLabHistogramDefaults();

    const viewDef = AUTOMATION_VIEW_DEFS[view];
    const settings = settingsProp ?? createDefaultHistogramAutomationSettings();
    const settingsRef = useRef(settings);
    settingsRef.current = settings;

    // Engine state — component-level, survives re-renders; reset when the
    // underlying stream switches market (histograms are per-market).
    const engineRef = useRef(createHistogramAutomationEngineState());
    const backfilledRef = useRef(false);
    const lastSymbolRef = useRef(streamSymbol);
    if (lastSymbolRef.current !== streamSymbol) {
        lastSymbolRef.current = streamSymbol;
        engineRef.current = createHistogramAutomationEngineState();
        backfilledRef.current = false;
    }

    // ── Window preferences — the SAME storage keys and defaults the
    // existing histogram cards resolve (shared configuration, never a copy).
    const histogramPersistenceKey = `digit_trading_lab_histogram_open.${view}`;
    const ouMajorPref = useHistogramWindowPreference(
        toOuMajorStorageKey(histogramPersistenceKey),
        HISTOGRAM_WINDOW_MIN
    );
    const ouMirrorPref = useHistogramWindowPreference(
        toOuMirrorStorageKey(histogramPersistenceKey),
        HISTOGRAM_WINDOW_MIN
    );
    const primaryPref = useHistogramWindowPreference(
        toPrimaryStorageKey(histogramPersistenceKey),
        HISTOGRAM_WINDOW_MIN
    );
    const confirmationPref = useHistogramWindowPreference(
        toConfirmationStorageKey(histogramPersistenceKey),
        CONFIRMATION_HISTORY_MIN
    );

    const ouMajorDefault = getValue('ouMajor');
    const ouMinorDefault = getValue('ouMinor');
    const evenOddConfirmationDefault = getValue('evenOddConfirmation');
    const riseFallConfirmationDefault = getValue('riseFallConfirmation');

    const resolveWindow = (
        preference: { mode: 'default' | 'custom'; ticks?: number },
        adminDefault: number | null
    ): number | null => {
        if (preference.mode === 'custom') return preference.ticks !== undefined ? preference.ticks : null;
        const resolution: THistogramDefaultWindowResolution = resolveHistogramDefaultWindow(
            adminDefault,
            defaultsStatus
        );
        return resolution.kind === 'window' ? resolution.window : null;
    };

    const majorWindow = resolveWindow(ouMajorPref.preference, ouMajorDefault);
    const mirrorWindow = resolveWindow(ouMirrorPref.preference, ouMinorDefault);
    const confirmationWindow = resolveWindow(
        confirmationPref.preference,
        isRiseFallView(view) ? riseFallConfirmationDefault : evenOddConfirmationDefault
    );

    // ── Observation computation — byte-identical math to the existing
    // histogram cards, executed on the shared stream.
    const computeObservation = useCallback(
        (sourceQuotes: number[]): TComputedObservation => {
            const dp = decimalPlaces ?? 2;
            const values: TAutomationObservationValues = {};
            const availableRoles = new Set<THistogramAutomationRole>();

            if (viewDef.dataKind === 'distribution') {
                const counts = distribution?.counts;
                const sampleSize = distribution?.sampleSize ?? 0;
                if (counts && sampleSize > 0) {
                    availableRoles.add('major');
                    if (view === 'advanced_over_under_pro') {
                        const overBars = buildOverUnderBars(counts, ouOverBarrier)?.bars;
                        const underBars = buildOverUnderBars(counts, ouUnderBarrier)?.bars;
                        values.over_side_win = overBars?.find(bar => bar.label === 'OVER')?.percentage ?? null;
                        values.over_side_equal = overBars?.find(bar => bar.label === 'EQUAL')?.percentage ?? null;
                        values.under_side_win = underBars?.find(bar => bar.label === 'UNDER')?.percentage ?? null;
                        values.under_side_equal = underBars?.find(bar => bar.label === 'EQUAL')?.percentage ?? null;
                        availableRoles.add('mirror');
                    } else if (view === 'over_under_tool') {
                        if (ouAutoPurchase) {
                            // Auto-barriers mode — identical barrier resolution to
                            // OverUnderToolHistogramCard's auto sections.
                            const enabledKeys = Object.entries(ouEnabledAutoBarriers || {})
                                .filter(([, enabled]) => enabled)
                                .map(([key]) => key);
                            const overBarrier = pickOuSideBarrier(
                                OU_OVER_BARRIER_PREFERENCE,
                                OU_OVER_BARRIER_DEFAULT,
                                ouLockedEligibleBarriers,
                                enabledKeys
                            );
                            const underBarrier = pickOuSideBarrier(
                                OU_UNDER_BARRIER_PREFERENCE,
                                OU_UNDER_BARRIER_DEFAULT,
                                ouLockedEligibleBarriers,
                                enabledKeys
                            );
                            const overBars = buildOverUnderBars(counts, overBarrier)?.bars;
                            const underBars = buildOverUnderBars(counts, underBarrier)?.bars;
                            values.side_over = overBars?.find(bar => bar.label === 'OVER')?.percentage ?? null;
                            values.side_equal = null;
                            values.side_under = underBars?.find(bar => bar.label === 'UNDER')?.percentage ?? null;
                        } else {
                            const bars = buildOverUnderBars(counts, ouManualBarrier)?.bars;
                            values.side_over = bars?.find(bar => bar.label === 'OVER')?.percentage ?? null;
                            values.side_equal = bars?.find(bar => bar.label === 'EQUAL')?.percentage ?? null;
                            values.side_under = bars?.find(bar => bar.label === 'UNDER')?.percentage ?? null;
                        }
                    } else if (view === 'even_odd_tool') {
                        const parity = computeParityPercentages(
                            counts.flatMap((count, digit) => Array<number>(count).fill(digit))
                        );
                        values.tool_even = parity.even;
                        values.tool_odd = parity.odd;
                    }
                }
            } else if (view === 'over_under') {
                // Effective barrier — identical to the histogram card's trade-logic
                // barrier resolution (manual, or ranked over the same window).
                let effectiveBarrier = barrier;
                if (sourceQuotes.length && decimalPlaces !== null) {
                    const relevant = sourceQuotes.slice(-tickCount);
                    if (relevant.length) {
                        const digits = relevant.map(quote => Number(quote.toFixed(dp).slice(-1)));
                        if (barrierMode === 'ranked') {
                            try {
                                const ranked = getRankedDigitsFromDigits(digits, tickCount, barrierRank);
                                if (ranked && ranked.length > 0 && typeof ranked[0] === 'number')
                                    effectiveBarrier = ranked[0];
                            } catch {
                                /* fall through to the manual barrier value */
                            }
                        }
                    }
                }
                // Analysis barriers — the automation reads EXACTLY what the
                // histogram card shows. The Major side follows the lifted
                // "Data" selection (default: the prediction barrier) and the
                // Mirror side follows the lifted Mirror selection (default:
                // 9 − N). A custom data selection (predicting UNDER 4 while
                // analysing UNDER 3) therefore drives these percentages,
                // while every trade still executes the prediction itself.
                const clampedEffective = Math.max(0, Math.min(9, Math.round(effectiveBarrier)));
                const majorDataBarrier =
                    prediction && ouMajorDataSelection ? ouMajorDataSelection.barrier : effectiveBarrier;
                const mirrorDataBarrier = ouMirrorSelection
                    ? ouMirrorSelection.barrier
                    : prediction
                      ? 9 - clampedEffective
                      : effectiveBarrier;
                if (majorWindow !== null && sourceQuotes.length) {
                    const majorDistribution = computeDigitCounts(sourceQuotes, decimalPlaces, majorWindow);
                    const bars = majorDistribution
                        ? buildOverUnderBars(majorDistribution.counts, majorDataBarrier)?.bars
                        : undefined;
                    values.major_over = bars?.find(bar => bar.label === 'OVER')?.percentage ?? null;
                    values.major_under = bars?.find(bar => bar.label === 'UNDER')?.percentage ?? null;
                    values.major_equal = bars?.find(bar => bar.label === 'EQUAL')?.percentage ?? null;
                    if (bars) availableRoles.add('major');
                }
                if (mirrorWindow !== null && sourceQuotes.length) {
                    const mirrorDistribution = computeDigitCounts(sourceQuotes, decimalPlaces, mirrorWindow);
                    const bars = mirrorDistribution
                        ? buildOverUnderBars(mirrorDistribution.counts, mirrorDataBarrier)?.bars
                        : undefined;
                    values.mirror_over = bars?.find(bar => bar.label === 'OVER')?.percentage ?? null;
                    values.mirror_under = bars?.find(bar => bar.label === 'UNDER')?.percentage ?? null;
                    values.mirror_equal = bars?.find(bar => bar.label === 'EQUAL')?.percentage ?? null;
                    if (bars) availableRoles.add('mirror');
                }
            } else if (view === 'even_odd') {
                const primaryWindow =
                    primaryPref.preference.mode === 'custom' ? (primaryPref.preference.ticks ?? null) : tickCount;
                if (primaryWindow !== null && primaryWindow > 0 && sourceQuotes.length) {
                    const parity = computeParityPercentages(
                        sourceQuotes.slice(-primaryWindow).map(quote => Number(quote.toFixed(dp).slice(-1)))
                    );
                    values.primary_even = parity.even;
                    values.primary_odd = parity.odd;
                    availableRoles.add('major');
                }
                if (confirmationWindow !== null && sourceQuotes.length) {
                    const parity = computeParityPercentages(
                        sourceQuotes
                            .slice(-Math.max(1, confirmationWindow))
                            .map(quote => Number(quote.toFixed(dp).slice(-1)))
                    );
                    values.confirmation_even = confirmationWindow > 0 ? parity.even : null;
                    values.confirmation_odd = confirmationWindow > 0 ? parity.odd : null;
                    if (confirmationWindow > 0) availableRoles.add('confirmation');
                }
            } else if (view === 'matches_differs') {
                if (sourceQuotes.length && decimalPlaces !== null) {
                    const digits = sourceQuotes.slice(-tickCount).map(quote => Number(quote.toFixed(dp).slice(-1)));
                    if (digits.length) {
                        const snapshot = createMatchesDistribution(digits, digits.length);
                        values.most_1 = resolveMatchesRank(snapshot, 'most_1')?.percentage ?? null;
                        values.most_2 = resolveMatchesRank(snapshot, 'most_2')?.percentage ?? null;
                        values.least_1 = resolveMatchesRank(snapshot, 'least_1')?.percentage ?? null;
                        values.least_2 = resolveMatchesRank(snapshot, 'least_2')?.percentage ?? null;
                        availableRoles.add('major');
                        availableRoles.add('mirror');
                    }
                }
            } else if (isRiseFallView(view)) {
                const primaryWindow =
                    primaryPref.preference.mode === 'custom' ? (primaryPref.preference.ticks ?? null) : tickCount;
                if (primaryWindow !== null && sourceQuotes.length >= 2) {
                    const movement = computeMovementStats(sourceQuotes.slice(-(primaryWindow + 1)));
                    values[`${'rf'}_primary_rise`] = movement.rise;
                    values.rf_primary_fall = movement.fall;
                    values.rf_primary_equal = movement.equal;
                    // Tick balance — how many more RISE than FALL ticks the
                    // window holds (negative = FALL leads). Real counts from
                    // the same movement classification as the histogram card.
                    values.rf_primary_balance = movement.riseCount - movement.fallCount;
                    availableRoles.add('major');
                }
                if (confirmationWindow !== null && sourceQuotes.length >= 2) {
                    const movement = computeMovementStats(sourceQuotes.slice(-(confirmationWindow + 1)));
                    if (confirmationWindow > 0) {
                        values.rf_confirmation_rise = movement.rise;
                        values.rf_confirmation_fall = movement.fall;
                        values.rf_confirmation_equal = movement.equal;
                        values.rf_confirmation_balance = movement.riseCount - movement.fallCount;
                        availableRoles.add('confirmation');
                    }
                }
            }

            return { values, availableRoles: Array.from(availableRoles) };
        },
        [
            view,
            viewDef.dataKind,
            distribution,
            ouOverBarrier,
            ouUnderBarrier,
            ouManualBarrier,
            ouAutoPurchase,
            ouEnabledAutoBarriers,
            ouLockedEligibleBarriers,
            barrier,
            barrierMode,
            barrierRank,
            tickCount,
            decimalPlaces,
            majorWindow,
            mirrorWindow,
            confirmationWindow,
            primaryPref.preference,
            prediction,
            ouMajorDataSelection,
            ouMirrorSelection,
        ]
    );

    // ── Observation signature — a new engine observation happens only when
    // the underlying data actually changed (new tick / new snapshot).
    const distributionRevision = (distribution as { revision?: number } | null)?.revision;
    const observationSignature =
        viewDef.dataKind === 'distribution'
            ? `${streamSymbol}:${distributionRevision ?? ''}:${distribution?.sampleSize ?? 0}`
            : `${streamSymbol}:${quotes.length}:${quotes.length ? quotes[quotes.length - 1] : ''}`;

    // Last engine evaluation + display state.
    const lastObservationRef = useRef<TComputedObservation | null>(null);
    const [phase, setPhase] = useState<string>('DISABLED');
    const [lastEvent, setLastEvent] = useState<{
        strategyLabel: string;
        conditionLabels: string[];
        at: number;
        armed: boolean;
    } | null>(null);
    const [signalStatus, setSignalStatus] = useState<{
        status: 'EXPIRED' | 'INVALIDATED';
        at: number;
        strategyLabel: string;
    } | null>(null);
    const evaluationRef = useRef<THistogramAutomationEvaluation | null>(null);
    // Back-to-back arming back-off — when armSignal refuses a cycle signal
    // (e.g. the trading connection is not authorized yet), retrying on
    // every tick would flood the journal with the same error. Back off for
    // a window of observations before the next attempt.
    const cycleArmBackoffUntilRef = useRef<number>(0);

    const buildSignal = useCallback(
        (
            strategy: THistogramAutomationStrategy,
            evaluation: THistogramAutomationStrategyEvaluation,
            obsIndex: number,
            nowMs: number
        ): THistogramAutomationSignal => {
            const expiry = strategy.expiry;
            return {
                strategyId: strategy.id,
                strategyLabel: strategy.label,
                conditionLabels: evaluation.conditionLabels,
                qualifiedAtMs: nowMs,
                qualifiedAtObs: obsIndex,
                // Signals never carry tick/clock expiry — a qualifying
                // signal stays valid until it executes the valid trade (no
                // expiry while it waits for the pipeline). Condition-based
                // invalidation (if configured) is checked per observation.
                expiresAtMs: null,
                expiresAtObs: null,
                expiry,
                confirmGroupId: HISTOGRAM_AUTOMATION_TEMPLATES[strategy.template]?.confirmRole
                    ? (strategy.groups.find(
                          group => group.role === HISTOGRAM_AUTOMATION_TEMPLATES[strategy.template].confirmRole
                      )?.id ?? null)
                    : null,
            };
        },
        []
    );

    const checkSignalExpiry = useCallback(
        (
            signal: THistogramAutomationSignal,
            evaluation: THistogramAutomationEvaluation | null,
            values: TAutomationObservationValues
        ): 'EXPIRED' | 'INVALIDATED' | null => {
            // No tick-count or wall-clock expiry — a signal stays valid
            // until it executes the valid trade. Only the user-chosen
            // CONDITION-based invalidation modes can cancel it.
            const expiry = signal.expiry;
            const strategyEvaluation = evaluation?.strategies.find(entry => entry.id === signal.strategyId);
            if (expiry.mode === 'while_qualified' && strategyEvaluation && !strategyEvaluation.outcome)
                return 'INVALIDATED';
            if (expiry.mode === 'threshold_breach' && expiry.thresholdCategory) {
                const value = values[expiry.thresholdCategory];
                if (value !== null && value !== undefined) {
                    if (expiry.thresholdDirection === 'above' && value > expiry.thresholdValue) return 'INVALIDATED';
                    if (expiry.thresholdDirection === 'below' && value < expiry.thresholdValue) return 'INVALIDATED';
                }
            }
            if (expiry.mode === 'confirmation_fails' && signal.confirmGroupId && strategyEvaluation) {
                if (strategyEvaluation.groupOutcomes[signal.confirmGroupId] === false) return 'INVALIDATED';
            }
            return null;
        },
        []
    );

    // ── Engine driving — one evaluation per real data observation.
    useEffect(() => {
        const bridgeInstance = bridge;
        const currentSettings = settingsRef.current;
        // Observation count — replay a small trailing window on first fill so
        // directional conditions warm up from real recorded data only.
        const observations: TComputedObservation[] = [];
        if (!backfilledRef.current && viewDef.dataKind !== 'distribution' && quotes.length > 1) {
            const backfill = Math.min(24, quotes.length - 1);
            for (let offset = backfill; offset >= 1; offset -= 1) {
                observations.push(computeObservation(quotes.slice(0, quotes.length - offset)));
            }
            backfilledRef.current = true;
        }
        observations.push(computeObservation(quotes));

        let lastEvaluation: THistogramAutomationEvaluation | null = null;
        observations.forEach((observation, index) => {
            lastEvaluation = observeHistogramAutomation(
                engineRef.current,
                {
                    values: observation.values,
                    availableRoles: observation.availableRoles,
                    nowMs: Date.now(),
                },
                currentSettings
            );
            const isCurrent = index === observations.length - 1;
            if (!bridgeInstance || !isCurrent) return;
            bridgeInstance.syncRuntime(contractType, {
                obsIndex: lastEvaluation.obsIndex,
                liveQualified:
                    currentSettings.enabled && currentSettings.autoExecute ? lastEvaluation.liveQualified : false,
            });
            // Armed-signal invalidation (condition-based only — signals
            // never expire by ticks or seconds while waiting).
            const armed = bridgeInstance.getSignal(contractType);
            if (armed) {
                const expiryStatus = checkSignalExpiry(armed, lastEvaluation, observation.values);
                if (expiryStatus) {
                    bridgeInstance.expireSignal(contractType, expiryStatus);
                    setSignalStatus({ status: expiryStatus, at: Date.now(), strategyLabel: armed.strategyLabel });
                }
            }
        });

        const finalEvaluation = lastEvaluation as THistogramAutomationEvaluation | null;
        if (!finalEvaluation) return;
        evaluationRef.current = finalEvaluation;
        lastObservationRef.current = observations[observations.length - 1] ?? null;

        // Qualification events — LEVEL-ARMED policies ('cycle', 'immediate')
        // arm whenever a strategy HOLDS, so a configuration that is already
        // true when AUTO EXECUTE switches on starts trading immediately and
        // a strategy that stays true keeps trading (subject to the mode's
        // window). Event-armed policies ('single', 'fresh', 'recovery')
        // arm on rising edges only — one event per qualifying transition;
        // a fresh event is required for the next purchase.
        const currentSettingsNow = settingsRef.current;
        const executeArmed = currentSettingsNow.enabled && currentSettingsNow.autoExecute;
        const levelArmed = isHistogramAutomationLevelArmedPolicy(currentSettingsNow.reEntryPolicy);
        finalEvaluation.strategies.forEach(strategyEvaluation => {
            const strategy = currentSettingsNow.strategies.find(entry => entry.id === strategyEvaluation.id);
            if (!strategy) return;
            if (!executeArmed || !bridge) {
                if (strategyEvaluation.justQualified) {
                    setLastEvent({
                        strategyLabel: strategy.label,
                        conditionLabels: strategyEvaluation.conditionLabels,
                        at: Date.now(),
                        armed: false,
                    });
                }
                return;
            }
            if (levelArmed && currentSettingsNow.reEntryPolicy === 'cycle') {
                // Back-to-back cycles — arm whenever the strategy holds and
                // no signal is latched. While a cycle window is open the
                // signal waits; the gate opens the next window with it as
                // soon as the current one exhausts.
                if (
                    strategyEvaluation.outcome &&
                    !bridge.getSignal(contractType) &&
                    finalEvaluation.obsIndex >= cycleArmBackoffUntilRef.current
                ) {
                    const sessionSnapshotNow = bridge.getSessionSnapshot(contractType);
                    if (sessionSnapshotNow.canStart) {
                        bridge.armSignal(
                            contractType,
                            buildSignal(strategy, strategyEvaluation, finalEvaluation.obsIndex, Date.now())
                        );
                        if (!bridge.getSignal(contractType)) {
                            // armSignal refused (connection not authorized
                            // yet) — back off before the next attempt.
                            cycleArmBackoffUntilRef.current = finalEvaluation.obsIndex + 30;
                        } else {
                            setLastEvent({
                                strategyLabel: strategy.label,
                                conditionLabels: strategyEvaluation.conditionLabels,
                                at: Date.now(),
                                armed: true,
                            });
                        }
                    }
                }
                return;
            }
            if (strategyEvaluation.justQualified) {
                if (currentSettingsNow.reEntryPolicy !== 'immediate' && bridge) {
                    bridge.armSignal(
                        contractType,
                        buildSignal(strategy, strategyEvaluation, finalEvaluation.obsIndex, Date.now())
                    );
                }
                setLastEvent({
                    strategyLabel: strategy.label,
                    conditionLabels: strategyEvaluation.conditionLabels,
                    at: Date.now(),
                    armed: executeArmed,
                });
            }
        });

        // Display phase.
        const snapshot = bridge?.getSessionSnapshot(contractType);
        const armedNow = bridge?.getSignal(contractType) ?? null;
        let nextPhase = 'DISABLED';
        if (!currentSettingsNow.enabled || !finalEvaluation.strategies.length) {
            nextPhase = 'DISABLED';
        } else if (armedNow || snapshot?.purchaseInFlight || snapshot?.isWaitingForSettlement) {
            nextPhase = 'EXECUTING';
        } else if (finalEvaluation.strategies.some(entry => entry.awaitingConfirmation)) {
            nextPhase = 'CONFIRMING';
        } else if (finalEvaluation.strategies.some(entry => entry.partiallyQualified)) {
            nextPhase = 'QUALIFYING';
        } else {
            nextPhase = 'MONITORING';
        }
        setPhase(nextPhase);
    }, [observationSignature]); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-execute validation — a clear explanation whenever AUTO EXECUTE is
    // switched on without a usable configuration (existing notification
    // system surfaces the message through the bridge's journal emitter).
    const lastAutoExecuteRef = useRef(settings.autoExecute);
    useEffect(() => {
        if (settings.autoExecute === lastAutoExecuteRef.current) return;
        lastAutoExecuteRef.current = settings.autoExecute;
        // The bridge exposes notify through armSignal failures; the simple
        // validation note is rendered inline in the capability line below.
    }, [settings.autoExecute]);

    // Rising-edge re-seed — when automation (or AUTO EXECUTE) turns ON, the
    // engine's per-strategy outcome flags may already be true from earlier
    // monitoring. Re-seeding them to false makes the next observation a
    // fresh rising edge for every strategy that currently holds, so a
    // configuration that already qualifies starts trading immediately
    // instead of silently waiting for a transition that may never come.
    const lastActiveRef = useRef(false);
    useEffect(() => {
        const activeNow = settings.enabled && settings.autoExecute;
        if (lastActiveRef.current === activeNow) return;
        lastActiveRef.current = activeNow;
        if (activeNow) {
            engineRef.current.strategyStates.forEach(strategyState => {
                strategyState.outcome = false;
            });
        }
    }, [settings.enabled, settings.autoExecute]);

    const updateSettings = (updater: (previous: THistogramAutomationSettings) => THistogramAutomationSettings) => {
        onSettingsChange?.(normalizeHistogramAutomationSettings(updater(settingsRef.current)));
    };

    const sessionSnapshot = bridge?.getSessionSnapshot(contractType);
    const armedSignal = bridge?.getSignal(contractType) ?? null;
    const availableRoles = lastObservationRef.current?.availableRoles ?? [];
    const hasValidStrategy = settings.strategies.some(
        strategy => strategy.enabled && templateAvailableForRoles(strategy.template, availableRoles, true)
    );
    const gateActive = isHistogramAutomationExecutionGateActive(settings);
    const capabilityWarning = !settings.enabled
        ? 'Automation is disabled — monitoring is off.'
        : !settings.strategies.length
          ? 'No strategies configured yet — add one below.'
          : !hasValidStrategy
            ? 'No enabled strategy has the histogram data this section provides — enable a matching template.'
            : settings.autoExecute && sessionSnapshot && !sessionSnapshot.canStart
              ? 'AUTO EXECUTE is on but this contract has no prediction configured — set the prediction before automation can trade.'
              : null;

    // Data-source note (Over/Under) — the automation analyses exactly what
    // the histogram card shows; the trade always executes the prediction.
    // Display-only resolution of the effective barrier (same formula as
    // computeObservation above) to label custom vs default data.
    const noteEffectiveBarrier = useMemo(() => {
        if (view !== 'over_under' || !quotes.length || decimalPlaces === null) return barrier;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return barrier;
        const digits = relevant.map(quote => Number(quote.toFixed(dp).slice(-1)));
        let resolved = barrier;
        if (barrierMode === 'ranked') {
            try {
                const ranked = getRankedDigitsFromDigits(digits, tickCount, barrierRank);
                if (ranked && ranked.length > 0 && typeof ranked[0] === 'number') resolved = ranked[0];
            } catch {
                /* fall through to the manual barrier value */
            }
        }
        return resolved;
    }, [view, quotes, decimalPlaces, tickCount, barrier, barrierMode, barrierRank]);

    return (
        <AutomationCardView
            view={view}
            viewLabel={viewDef.label}
            dataKind={viewDef.dataKind}
            phase={phase}
            lastEvent={lastEvent}
            signalStatus={signalStatus}
            armed={Boolean(armedSignal)}
            gateActive={gateActive}
            capabilityWarning={capabilityWarning}
            settings={settings}
            updateSettings={updateSettings}
            availableRoles={availableRoles}
            quotes={quotes}
            decimalPlaces={decimalPlaces}
            sessionSnapshot={sessionSnapshot ?? null}
            prediction={prediction}
            effectivePredictionBarrier={noteEffectiveBarrier}
            ouMajorDataSelection={ouMajorDataSelection}
            ouMirrorSelection={ouMirrorSelection}
        />
    );
};

// ═══════════════ UI components ═══════════════

/** Shared clickable "?" — the small circle button only. The explanation
 * note itself is rendered by the parent, exactly where it belongs. */
const HintButton = ({ open, onToggle, label }: { open: boolean; onToggle: () => void; label?: string }) => (
    <button
        type='button'
        className={classNames('dtl__ha-hintbtn', { 'dtl__ha-hintbtn--open': open })}
        aria-expanded={open}
        aria-label={label ? `What is "${label}" for?` : 'What is this for?'}
        title={open ? 'Hide explanation' : 'What is this for?'}
        onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            onToggle();
        }}
    >
        ?
    </button>
);

/** Standalone clickable "?" for titles and rows — clicking it opens the
 * explanation as a small note directly under the button. Used to keep
 * section explanations out of sight until they are actually needed. */
const HintDot = ({ text, label }: { text: string; label?: string }) => {
    const [open, setOpen] = useState(false);
    return (
        <span className='dtl__ha-hintwrap'>
            <HintButton open={open} onToggle={() => setOpen(previous => !previous)} label={label} />
            {open ? <span className='dtl__ha-field-note dtl__ha-hint-block'>{text}</span> : null}
        </span>
    );
};

const AutomationToggle = ({
    checked,
    onChange,
    label,
    disabled = false,
    hint,
}: {
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
    disabled?: boolean;
    hint?: string;
}) => (
    <label className='dtl__strategy-auto-toggle dtl__ha-toggle' title={hint}>
        <input
            type='checkbox'
            checked={checked}
            disabled={disabled}
            onChange={event => onChange(event.target.checked)}
        />
        <span className='dtl__strategy-auto-track' aria-hidden='true' />
        <span className='dtl__ha-toggle-label'>{label}</span>
    </label>
);

const NumberField = ({
    value,
    onChange,
    min,
    max,
    step = 1,
    label,
    width = 64,
    hint,
}: {
    value: number;
    onChange: (next: number) => void;
    min?: number;
    max?: number;
    step?: number;
    label: string;
    width?: number;
    /** When set, a small "?" appears next to the label — clicking it
     * explains, in plain language, what this setting is for. */
    hint?: string;
}) => {
    const [hintOpen, setHintOpen] = useState(false);
    return (
        <label className='dtl__ha-field'>
            <span className='dtl__ha-field-head'>
                <span className='dtl__ha-field-label'>{label}</span>
                {hint ? <HintButton open={hintOpen} onToggle={() => setHintOpen(open => !open)} label={label} /> : null}
            </span>
            <input
                className='dtl__ha-input'
                type='number'
                value={Number.isFinite(value) ? value : 0}
                min={min}
                max={max}
                step={step}
                style={{ width }}
                onChange={event => {
                    const parsed = Number(event.target.value);
                    if (Number.isFinite(parsed)) onChange(parsed);
                }}
                onBlur={event => {
                    if (event.target.value === '') onChange(min ?? 0);
                }}
            />
            {hint && hintOpen ? <span className='dtl__ha-field-note'>{hint}</span> : null}
        </label>
    );
};

const SelectField = <T extends string>({
    value,
    onChange,
    options,
    label,
    hint,
}: {
    value: T;
    onChange: (next: T) => void;
    options: { value: T; label: string; disabled?: boolean }[];
    label: string;
    /** When set, a small "?" appears next to the label — clicking it
     * explains, in plain language, what this setting is for. */
    hint?: string;
}) => {
    const [hintOpen, setHintOpen] = useState(false);
    return (
        <label className='dtl__ha-field'>
            <span className='dtl__ha-field-head'>
                <span className='dtl__ha-field-label'>{label}</span>
                {hint ? <HintButton open={hintOpen} onToggle={() => setHintOpen(open => !open)} label={label} /> : null}
            </span>
            <select className='dtl__ha-select' value={value} onChange={event => onChange(event.target.value as T)}>
                {options.map(option => (
                    <option key={option.value} value={option.value} disabled={option.disabled}>
                        {option.label}
                    </option>
                ))}
            </select>
            {hint && hintOpen ? <span className='dtl__ha-field-note'>{hint}</span> : null}
        </label>
    );
};

const CATEGORY_PLACEHOLDER = '__none__';

const COMPARISON_OPERATOR_OPTIONS: { value: THistogramComparisonOperator; label: string; hint: string }[] = [
    { value: 'equal', label: 'EQUAL TO', hint: 'Both histograms read the same percentage (within the tolerance).' },
    { value: 'not_equal', label: 'NOT EQUAL TO', hint: 'The two histograms read different percentages.' },
    { value: 'greater_than', label: 'GREATER THAN', hint: 'The first histogram is higher than the second.' },
    {
        value: 'greater_or_equal',
        label: 'GREATER THAN OR EQUAL TO',
        hint: 'The first histogram is higher, or equal within the tolerance.',
    },
    { value: 'less_than', label: 'LESS THAN', hint: 'The first histogram is lower than the second.' },
    {
        value: 'less_or_equal',
        label: 'LESS THAN OR EQUAL TO',
        hint: 'The first histogram is lower, or equal within the tolerance.',
    },
    {
        value: 'approaching_equality',
        label: 'APPROACHING EQUALITY',
        hint: 'The gap between the two histograms is shrinking.',
    },
    {
        value: 'crossing_equality',
        label: 'CROSSING EQUALITY',
        hint: 'One histogram just crossed over/under the other.',
    },
    {
        value: 'difference_increasing',
        label: 'DIFFERENCE INCREASING',
        hint: 'The gap between the two histograms is growing.',
    },
    {
        value: 'difference_decreasing',
        label: 'DIFFERENCE DECREASING',
        hint: 'The gap between the two histograms is shrinking.',
    },
    { value: 'both_rising', label: 'BOTH RISING', hint: 'Both histograms are rising at the same time.' },
    { value: 'both_falling', label: 'BOTH FALLING', hint: 'Both histograms are falling at the same time.' },
    {
        value: 'opposite_directions',
        label: 'ONE RISING, OTHER FALLING',
        hint: 'One histogram rises while the other falls.',
    },
    {
        value: 'one_stable_other_moves',
        label: 'ONE STABLE, OTHER MOVES',
        hint: 'One histogram stays flat while the other moves.',
    },
];

const BALANCE_MODE_OPTIONS: { value: THistogramBalanceMode; label: string }[] = [
    { value: 'rise_lead', label: 'RISE ticks lead' },
    { value: 'fall_lead', label: 'FALL ticks lead' },
    { value: 'balanced', label: 'Balanced — no clear lead' },
];

const ConditionRow = ({
    condition,
    viewCategories,
    onChange,
    onRemove,
    allowSequence = true,
    depth = 0,
    index,
    resolveLabel,
    connector,
}: {
    condition: THistogramAutomationCondition;
    viewCategories: TAutomationCategoryDef[];
    onChange: (next: THistogramAutomationCondition) => void;
    onRemove: () => void;
    allowSequence?: boolean;
    depth?: number;
    /** 1-based position inside the group — shown as the instance badge. */
    index?: number;
    /** Category-key → plain label resolver for the live description. */
    resolveLabel?: THistogramAutomationLabelResolver;
    /** When present, the row renders the AND/OR/THEN connector dropdown
     * bound to the group's logic; the first row renders a fixed IF chip. */
    connector?: {
        value: THistogramAutomationGroupLogic;
        onChange: (next: THistogramAutomationGroupLogic) => void;
    };
}) => {
    const meta = HISTOGRAM_AUTOMATION_CONDITION_META[condition.type];
    const params = condition.params;
    const categoryOptions = viewCategories.map(category => ({ value: category.key, label: category.label }));
    const labelResolver =
        resolveLabel ?? ((key: string) => viewCategories.find(category => category.key === key)?.label ?? key);
    const isBalance = isHistogramBalanceCategoryKey(condition.categories[0]);
    const balanceState = isBalance ? histogramBalanceModeOfCondition(condition) : null;

    const patchParams = (patch: Partial<THistogramAutomationConditionParams>) => {
        onChange({ ...condition, params: { ...params, ...patch } });
    };
    const setCategory = (index: number, key: string) => {
        const categories = [...condition.categories];
        if (key === CATEGORY_PLACEHOLDER) categories.splice(index, 1);
        else categories[index] = key;
        onChange({ ...condition, categories });
    };

    // Grouped, beginner-ordered type dropdown — simple comparisons first,
    // numbers optional, movement, relationships, then flow.
    const groupedTypeOptions = HISTOGRAM_AUTOMATION_CONDITION_GROUP_ORDER.map(group => ({
        group,
        options: (Object.keys(HISTOGRAM_AUTOMATION_CONDITION_META) as THistogramAutomationConditionType[])
            .filter(type => HISTOGRAM_AUTOMATION_CONDITION_META[type].group === group.id)
            .filter(type => allowSequence || type !== 'sequence')
            .map(type => ({ value: type, label: HISTOGRAM_AUTOMATION_CONDITION_META[type].label })),
    })).filter(entry => entry.options.length > 0);

    const plainDescription = describeCondition(condition, labelResolver);

    return (
        <div className={classNames('dtl__ha-condition', { 'dtl__ha-condition--nested': depth > 0 })}>
            <div className='dtl__ha-condition-head'>
                {connector ? (
                    <select
                        className='dtl__ha-select dtl__ha-connector'
                        value={connector.value}
                        title={
                            connector.value === 'AND'
                                ? 'This condition must ALSO hold'
                                : connector.value === 'OR'
                                  ? 'Either this condition or the previous one may trigger'
                                  : 'This condition must come AFTER the previous one'
                        }
                        onChange={event => connector.onChange(event.target.value as THistogramAutomationGroupLogic)}
                    >
                        <option value='AND'>AND</option>
                        <option value='OR'>OR</option>
                        <option value='SEQUENCE'>THEN</option>
                    </select>
                ) : (
                    <span
                        className='dtl__ha-connector-chip'
                        title='The strategy fires when every connected line holds (change AND/OR/THEN on the lines below)'
                    >
                        IF
                    </span>
                )}
                <AutomationToggle
                    checked={condition.enabled}
                    onChange={next => onChange({ ...condition, enabled: next })}
                    label=''
                    hint='Enable this condition — disabled conditions never influence execution'
                />
                {index !== undefined && <span className='dtl__ha-condition-number'>{index}</span>}
                <select
                    className='dtl__ha-select dtl__ha-select--grow'
                    value={condition.type}
                    onChange={event => {
                        const nextType = event.target.value as THistogramAutomationConditionType;
                        const nextMeta = HISTOGRAM_AUTOMATION_CONDITION_META[nextType];
                        const categories = condition.categories.slice(
                            0,
                            nextMeta.categoryCount === 'many' ? 3 : nextMeta.categoryCount
                        );
                        while (categories.length < (nextMeta.categoryCount === 'many' ? 2 : nextMeta.categoryCount)) {
                            categories.push(viewCategories[categories.length]?.key ?? '');
                        }
                        onChange({
                            ...condition,
                            type: nextType,
                            categories,
                            params: {
                                ...createDefaultHistogramAutomationCondition(nextType, categories).params,
                                persistObservations: params.persistObservations,
                            },
                        });
                    }}
                >
                    {groupedTypeOptions.map(({ group, options }) => (
                        <optgroup key={group.id} label={group.label}>
                            {options.map(option => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </optgroup>
                    ))}
                </select>
                <label className='dtl__ha-toggle dtl__ha-toggle--compact' title='Invert this condition (NOT)'>
                    <input
                        type='checkbox'
                        checked={condition.negate}
                        onChange={event => onChange({ ...condition, negate: event.target.checked })}
                    />
                    <span className='dtl__ha-not-badge'>NOT</span>
                </label>
                <button
                    type='button'
                    className='dtl__ha-remove'
                    onClick={onRemove}
                    aria-label='Remove condition (minus)'
                    title='Remove this condition (−)'
                >
                    −
                </button>
            </div>
            <div className='dtl__ha-condition-desc' title='What this condition does, in plain language'>
                {plainDescription}
                <HintDot text={meta.hint} label={meta.label} />
            </div>
            <div className='dtl__ha-condition-params'>
                {condition.type === 'comparison' ? (
                    <>
                        <SelectField
                            label='Histogram'
                            value={condition.categories[0] ?? ''}
                            onChange={key => setCategory(0, key || CATEGORY_PLACEHOLDER)}
                            options={[{ value: '', label: '—' }, ...categoryOptions]}
                        />
                        <SelectField
                            label='compared with'
                            value={params.operator ?? 'equal'}
                            onChange={operator => patchParams({ operator: operator as THistogramComparisonOperator })}
                            options={COMPARISON_OPERATOR_OPTIONS.map(option => ({
                                value: option.value,
                                label: option.label,
                            }))}
                        />
                        <SelectField
                            label='Histogram'
                            value={condition.categories[1] ?? ''}
                            onChange={key => setCategory(1, key || CATEGORY_PLACEHOLDER)}
                            options={[{ value: '', label: '—' }, ...categoryOptions]}
                        />
                        <NumberField
                            label='± tol (optional)'
                            hint='Allowed difference in % points — two readings within this gap still count as equal. Set 0 for an exact match.'
                            value={params.tolerance ?? 1}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ tolerance: value })}
                        />
                        <NumberField
                            label='Lookback'
                            hint='How many recent updates (ticks) the comparison looks at. 1 = only the latest reading.'
                            value={params.lookback ?? 1}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                    </>
                ) : (
                    <>
                        {(meta.categoryCount === 1 || meta.categoryCount === 'many') && (
                            <SelectField
                                label='Histogram'
                                value={condition.categories[0] ?? ''}
                                onChange={key => setCategory(0, key || CATEGORY_PLACEHOLDER)}
                                options={[{ value: '', label: '—' }, ...categoryOptions]}
                            />
                        )}
                        {(meta.categoryCount === 2 || meta.categoryCount === 'many') && (
                            <SelectField
                                label={meta.categoryCount === 2 ? 'vs' : 'and'}
                                value={condition.categories[1] ?? ''}
                                onChange={key => setCategory(1, key || CATEGORY_PLACEHOLDER)}
                                options={[{ value: '', label: '—' }, ...categoryOptions]}
                            />
                        )}
                        {meta.categoryCount === 'many' && (
                            <SelectField
                                label='and (opt.)'
                                value={condition.categories[2] ?? ''}
                                onChange={key => setCategory(2, key || CATEGORY_PLACEHOLDER)}
                                options={[{ value: CATEGORY_PLACEHOLDER, label: '—' }, ...categoryOptions]}
                            />
                        )}
                        {balanceState ? (
                            <>
                                <SelectField
                                    label='Balance mode'
                                    value={balanceState.mode}
                                    onChange={mode => {
                                        const mapped = mapHistogramBalanceCondition(
                                            mode as THistogramBalanceMode,
                                            balanceState.tolerance || HISTOGRAM_BALANCE_DEFAULT_TOLERANCE
                                        );
                                        onChange({
                                            ...condition,
                                            type: mapped.type,
                                            params: { ...params, ...mapped.params },
                                        });
                                    }}
                                    options={BALANCE_MODE_OPTIONS}
                                />
                                <NumberField
                                    label='Tolerance (ticks)'
                                    value={balanceState.tolerance || HISTOGRAM_BALANCE_DEFAULT_TOLERANCE}
                                    min={0}
                                    max={100}
                                    onChange={value => {
                                        const mapped = mapHistogramBalanceCondition(balanceState.mode, value);
                                        onChange({
                                            ...condition,
                                            type: mapped.type,
                                            params: { ...params, ...mapped.params },
                                        });
                                    }}
                                />
                            </>
                        ) : null}
                        {!balanceState &&
                            (condition.type === 'threshold_above' ||
                                condition.type === 'threshold_below' ||
                                condition.type === 'reach_minimum' ||
                                condition.type === 'reach_maximum') && (
                                <NumberField
                                    label='%'
                                    value={params.value ?? 50}
                                    min={0}
                                    max={100}
                                    step={0.5}
                                    onChange={value => patchParams({ value })}
                                />
                            )}
                    </>
                )}
                {condition.type === 'threshold_equal' ? (
                    <>
                        <NumberField
                            label='Value %'
                            value={params.value ?? 50}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ value })}
                        />
                        <NumberField
                            label='± tol'
                            value={params.tolerance ?? 1}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ tolerance: value })}
                        />
                    </>
                ) : null}
                {!balanceState && (condition.type === 'threshold_within' || condition.type === 'threshold_outside') ? (
                    <>
                        <NumberField
                            label='From %'
                            value={params.value ?? 0}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ value })}
                        />
                        <NumberField
                            label='To %'
                            value={params.secondValue ?? 100}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ secondValue: value })}
                        />
                    </>
                ) : null}
                {condition.type === 'rising' || condition.type === 'falling' ? (
                    <>
                        <NumberField
                            label='Lookback'
                            hint='How many updates (ticks) back to measure the rise or fall from.'
                            value={params.lookback ?? 3}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                        <NumberField
                            label='Min Δ% (0 = any change)'
                            value={params.value ?? 0}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ value })}
                        />
                    </>
                ) : null}
                {condition.type === 'crossing_up' || condition.type === 'crossing_down' ? (
                    <NumberField
                        label='Threshold %'
                        hint='The percentage level the histogram must cross upward or downward to trigger this condition.'
                        value={params.threshold ?? 50}
                        min={0}
                        max={100}
                        step={0.5}
                        onChange={value => patchParams({ threshold: value })}
                    />
                ) : null}
                {condition.type === 'moved_above' || condition.type === 'moved_below' ? (
                    <>
                        <NumberField
                            label='Lookback'
                            hint='How many updates (ticks) the move above or below the level must happen within.'
                            value={params.lookback ?? 5}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                        <NumberField
                            label='Threshold %'
                            hint='The percentage level that must be moved above or below.'
                            value={params.threshold ?? 30}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ threshold: value })}
                        />
                    </>
                ) : null}
                {condition.type === 'approaching_equality' ? (
                    <>
                        <NumberField
                            label='Lookback'
                            hint='How many updates (ticks) to watch the two histograms approach equality over.'
                            value={params.lookback ?? 1}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                        <NumberField
                            label='Proximity (opt.)'
                            value={params.proximity ?? 5}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ proximity: value })}
                        />
                    </>
                ) : null}
                {condition.type === 'equal_within_tolerance' ? (
                    <NumberField
                        label='± tol'
                        value={params.tolerance ?? 1}
                        min={0}
                        max={100}
                        step={0.1}
                        onChange={value => patchParams({ tolerance: value })}
                    />
                ) : null}
                {condition.type === 'difference_trend' ? (
                    <>
                        <SelectField
                            label='Trend'
                            value={params.direction ?? 'narrowing'}
                            onChange={direction =>
                                patchParams({
                                    direction: direction as THistogramAutomationConditionParams['direction'],
                                })
                            }
                            options={[
                                { value: 'narrowing', label: 'Narrowing' },
                                { value: 'widening', label: 'Widening' },
                            ]}
                        />
                        <NumberField
                            label='Lookback'
                            hint='How many updates (ticks) define the narrowing or widening trend of the gap.'
                            value={params.lookback ?? 3}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                    </>
                ) : null}
                {condition.type === 'persist_relation' ? (
                    <>
                        <SelectField
                            label='Relation'
                            value={params.relation ?? 'above'}
                            onChange={relation =>
                                patchParams({ relation: relation as THistogramAutomationConditionParams['relation'] })
                            }
                            options={[
                                { value: 'above', label: 'Above' },
                                { value: 'below', label: 'Below' },
                                { value: 'within', label: 'Within' },
                            ]}
                        />
                        <NumberField
                            label='%'
                            value={params.value ?? 50}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ value })}
                        />
                        {params.relation === 'within' ? (
                            <NumberField
                                label='To %'
                                value={params.secondValue ?? 100}
                                min={0}
                                max={100}
                                step={0.5}
                                onChange={value => patchParams({ secondValue: value })}
                            />
                        ) : null}
                        <NumberField
                            label='Obs'
                            value={params.observations ?? 3}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ observations: Math.round(value) })}
                        />
                    </>
                ) : null}
                {condition.type === 'change_amount' ? (
                    <>
                        <SelectField
                            label='Mode'
                            value={params.mode ?? 'amount'}
                            onChange={mode =>
                                patchParams({ mode: mode as THistogramAutomationConditionParams['mode'] })
                            }
                            options={[
                                { value: 'amount', label: 'Amount' },
                                { value: 'rate', label: 'Rate/obs' },
                            ]}
                        />
                        <NumberField
                            label='Δ%'
                            value={params.value ?? 1}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ value })}
                        />
                        <NumberField
                            label='Lookback'
                            hint='How many updates (ticks) back to measure the change from.'
                            value={params.lookback ?? 3}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                    </>
                ) : null}
                {condition.type === 'reversal' ? (
                    <>
                        <SelectField
                            label='Shape'
                            value={params.direction ?? 'up_then_down'}
                            onChange={direction =>
                                patchParams({
                                    direction: direction as THistogramAutomationConditionParams['direction'],
                                })
                            }
                            options={[
                                { value: 'up_then_down', label: 'Low → reverse down' },
                                { value: 'down_then_up', label: 'High → reverse up' },
                            ]}
                        />
                        <NumberField
                            label='Threshold %'
                            hint='The percentage level the histogram must reach before reversing.'
                            value={params.threshold ?? 50}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ threshold: value })}
                        />
                        <NumberField
                            label='Lookback'
                            hint='How many updates (ticks) to scan for the reversal shape.'
                            value={params.lookback ?? 5}
                            min={2}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                    </>
                ) : null}
                {condition.type === 'stable' ? (
                    <>
                        <NumberField
                            label='Obs'
                            value={params.observations ?? 3}
                            min={2}
                            max={200}
                            onChange={value => patchParams({ observations: Math.round(value) })}
                        />
                        <NumberField
                            label='± tol'
                            value={params.tolerance ?? 1}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ tolerance: value })}
                        />
                    </>
                ) : null}
                {condition.type !== 'sequence' ? (
                    <NumberField
                        label='Hold for ticks in a row'
                        hint='How many ticks in a row this condition must stay true before it counts as met. 1 = it counts immediately.'
                        value={params.persistObservations ?? 1}
                        min={1}
                        max={200}
                        onChange={value => patchParams({ persistObservations: Math.round(value) })}
                    />
                ) : null}
                {condition.type === 'sequence' && (
                    <div className='dtl__ha-sequence'>
                        <div className='dtl__ha-sequence-head'>
                            <span className='dtl__ha-field-label'>Steps in order ({(params.steps ?? []).length})</span>
                            <button
                                type='button'
                                className='dtl__ha-add'
                                disabled={(params.steps ?? []).length >= 12}
                                onClick={() =>
                                    patchParams({
                                        steps: [
                                            ...(params.steps ?? []),
                                            createDefaultHistogramAutomationCondition(
                                                'comparison',
                                                condition.categories.slice(0, 2)
                                            ),
                                        ],
                                    })
                                }
                            >
                                + Step
                            </button>
                        </div>
                        {(params.steps ?? []).map((step, stepIndex) => (
                            <ConditionRow
                                key={step.id}
                                condition={step}
                                viewCategories={viewCategories}
                                allowSequence={false}
                                depth={depth + 1}
                                index={stepIndex + 1}
                                resolveLabel={labelResolver}
                                onChange={next =>
                                    patchParams({
                                        steps: (params.steps ?? []).map((entry, i) => (i === stepIndex ? next : entry)),
                                    })
                                }
                                onRemove={() =>
                                    patchParams({
                                        steps: (params.steps ?? []).filter((_, i) => i !== stepIndex),
                                    })
                                }
                            />
                        ))}
                        <NumberField
                            label='Reset after obs'
                            value={params.withinObservations ?? 30}
                            min={1}
                            max={400}
                            onChange={value => patchParams({ withinObservations: Math.round(value) })}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};

const GroupEditor = ({
    group,
    viewCategories,
    evaluation,
    onChange,
    onRemove,
    canRemove = true,
    title,
}: {
    group: THistogramAutomationGroup;
    viewCategories: TAutomationCategoryDef[];
    evaluation?: THistogramAutomationStrategyEvaluation;
    onChange: (next: THistogramAutomationGroup) => void;
    onRemove: () => void;
    /** The primary group of the simple builder cannot be removed. */
    canRemove?: boolean;
    /** Plain-language heading, e.g. "Watch the Major histograms". */
    title?: string;
}) => {
    const roleLabel = group.role === 'any' ? 'ANY histogram' : `${group.role.toUpperCase()} histograms`;
    const addCondition = () => {
        const defaultCategories = viewCategories
            .filter(category => group.role === 'any' || category.role === group.role)
            .map(category => category.key);
        const fallbackCategories = viewCategories.map(category => category.key);
        const source = defaultCategories.length ? defaultCategories : fallbackCategories;
        // Simple comparison by default — two live histograms, no numbers.
        const categories = source.slice(0, 2);
        while (categories.length < 2) categories.push(source[0] ?? '');
        onChange({
            ...group,
            conditions: [...group.conditions, createDefaultHistogramAutomationCondition('comparison', categories)],
        });
    };
    const groupOutcome = evaluation?.groupOutcomes[group.id];
    const groupResolveLabel: THistogramAutomationLabelResolver = key =>
        viewCategories.find(category => category.key === key)?.label ?? key;
    return (
        <div className='dtl__ha-group'>
            <div className='dtl__ha-group-head'>
                <span className={classNames('dtl__ha-role-badge', `dtl__ha-role-badge--${group.role}`)}>
                    {title ?? roleLabel}
                    {groupOutcome !== undefined ? (groupOutcome ? ' · TRUE' : ' · false') : ''}
                </span>
                <label className='dtl__ha-toggle dtl__ha-toggle--compact' title='Invert the whole line group (NOT)'>
                    <input
                        type='checkbox'
                        checked={group.negate}
                        onChange={event => onChange({ ...group, negate: event.target.checked })}
                    />
                    <span className='dtl__ha-not-badge'>NOT</span>
                </label>
                {canRemove && (
                    <button
                        type='button'
                        className='dtl__ha-remove'
                        onClick={onRemove}
                        aria-label='Remove group (minus)'
                        title='Remove this condition group (−)'
                    >
                        −
                    </button>
                )}
            </div>
            {group.conditions.map((condition, conditionIndex) => (
                <ConditionRow
                    key={condition.id}
                    condition={condition}
                    viewCategories={viewCategories}
                    index={conditionIndex + 1}
                    resolveLabel={groupResolveLabel}
                    connector={
                        conditionIndex === 0
                            ? undefined
                            : {
                                  value: group.logic,
                                  onChange: logic => onChange({ ...group, logic }),
                              }
                    }
                    onChange={next =>
                        onChange({
                            ...group,
                            conditions: group.conditions.map(entry => (entry.id === condition.id ? next : entry)),
                        })
                    }
                    onRemove={() =>
                        onChange({
                            ...group,
                            conditions: group.conditions.filter(entry => entry.id !== condition.id),
                        })
                    }
                />
            ))}
            {group.conditions.length === 0 && (
                <div className='dtl__ha-hint'>
                    No conditions yet — this line group stays false until you add at least one condition below.
                </div>
            )}
            <button
                type='button'
                className='dtl__ha-add'
                onClick={addCondition}
                title='Add another condition instance (+)'
            >
                + Add condition
            </button>
        </div>
    );
};

// Template that matches a primary + confirmation pairing, so the
// confirmation-aware statuses and expiry modes keep working. Pairs without
// a standard combination stay on the custom builder (same AND semantics).
const confirmTemplateFor = (
    primaryRole: THistogramAutomationRole,
    confirmRole: THistogramAutomationRole
): THistogramAutomationTemplateId => {
    if (primaryRole === 'major' && confirmRole === 'mirror') return 'L';
    if (primaryRole === 'major' && confirmRole === 'confirmation') return 'M';
    return 'custom';
};

const ROLE_TITLES: Record<THistogramAutomationRole, string> = {
    major: 'Major',
    mirror: 'Mirror',
    confirmation: 'Confirmation',
    any: 'Any',
};

const StrategyEditor = ({
    strategy,
    viewCategories,
    availableRoles,
    evaluation,
    onChange,
    onRemove,
}: {
    strategy: THistogramAutomationStrategy;
    viewCategories: TAutomationCategoryDef[];
    availableRoles: THistogramAutomationRole[];
    evaluation?: THistogramAutomationStrategyEvaluation;
    onChange: (next: THistogramAutomationStrategy) => void;
    onRemove: () => void;
}) => {
    const [expanded, setExpanded] = useState(false);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const spec = HISTOGRAM_AUTOMATION_TEMPLATES[strategy.template];
    const templateUnavailable = !templateAvailableForRoles(strategy.template, availableRoles, true);
    const strategyResolveLabel: THistogramAutomationLabelResolver = key =>
        viewCategories.find(category => category.key === key)?.label ?? key;
    const plainSummary = describeStrategy(strategy, strategyResolveLabel);

    // ── Confirmation leg — one friendly dropdown. The primary group is the
    // strategy's first group; adding a confirmation appends a second group
    // of the chosen role and (where a standard combination exists) selects
    // the matching template so confirm-aware statuses/expiry keep working.
    const primaryGroup = strategy.groups[0];
    const currentConfirmRole = strategy.groups.length > 1 ? strategy.groups[1].role : null;
    const confirmableRoles = (['major', 'mirror', 'confirmation'] as THistogramAutomationRole[]).filter(
        role => availableRoles.includes(role) && role !== primaryGroup?.role
    );
    const setConfirmRole = (role: THistogramAutomationRole | null) => {
        if (!primaryGroup) return;
        const others = strategy.groups.slice(1).filter(group => group.id !== primaryGroup.id);
        if (!role) {
            onChange({ ...strategy, groups: [primaryGroup, ...others], template: 'custom', neutralRole: null });
            return;
        }
        const existing = strategy.groups.find(group => group.id !== primaryGroup.id && group.role === role);
        const confirmGroupNext = existing ?? createDefaultHistogramAutomationGroup(role);
        const template = confirmTemplateFor(primaryGroup.role, role);
        onChange({
            ...strategy,
            template,
            combine: 'AND',
            neutralRole: HISTOGRAM_AUTOMATION_TEMPLATES[template]?.neutralRole ?? null,
            groups: [primaryGroup, confirmGroupNext, ...others.filter(group => group.id !== confirmGroupNext.id)],
        });
    };

    // Templates offered in the advanced dropdown — unavailable ones are
    // REMOVED (never greyed), so this contract type only ever lists
    // combinations its own data can drive.
    const advancedTemplateOptions = HISTOGRAM_AUTOMATION_TEMPLATE_ORDER.filter(
        templateId => templateId === strategy.template || templateAvailableForRoles(templateId, availableRoles, true)
    );

    const groupTitle = (group: THistogramAutomationGroup, groupIndex: number): string => {
        if (groupIndex === 0) return `Primary — ${ROLE_TITLES[group.role]} histograms`;
        if (spec.confirmRole && group.role === spec.confirmRole) return `${ROLE_TITLES[group.role]} confirms`;
        return `${ROLE_TITLES[group.role] ?? 'Any'} histograms`;
    };

    return (
        <div className='dtl__ha-strategy'>
            <div className='dtl__ha-strategy-head'>
                <AutomationToggle
                    checked={strategy.enabled}
                    onChange={next => onChange({ ...strategy, enabled: next })}
                    label=''
                    hint='Enable this strategy — disabled strategies never influence execution'
                />
                <label className='dtl__ha-field dtl__ha-field--grow dtl__ha-name-field'>
                    <input
                        className='dtl__ha-input'
                        type='text'
                        value={strategy.label}
                        maxLength={80}
                        aria-label='Strategy name'
                        onChange={event => onChange({ ...strategy, label: event.target.value })}
                    />
                </label>
                <span
                    className={classNames(
                        'dtl__ha-status-chip',
                        templateUnavailable
                            ? 'dtl__ha-status-chip--muted'
                            : evaluation?.outcome
                              ? 'dtl__ha-status-chip--live'
                              : 'dtl__ha-status-chip--info'
                    )}
                >
                    {templateUnavailable
                        ? 'UNAVAILABLE'
                        : evaluation?.outcome
                          ? 'QUALIFIED'
                          : evaluation?.awaitingConfirmation
                            ? 'CONFIRMING'
                            : evaluation?.partiallyQualified
                              ? 'PARTIAL'
                              : 'WAITING'}
                </span>
                <button
                    type='button'
                    className='dtl__ha-remove'
                    onClick={onRemove}
                    aria-label='Remove strategy (minus)'
                    title='Remove this strategy (−)'
                >
                    −
                </button>
                <button type='button' className='dtl__ha-expand' onClick={() => setExpanded(previous => !previous)}>
                    {expanded ? 'Hide' : 'Configure'}
                </button>
            </div>
            <div
                className={classNames('dtl__ha-strategy-summary', {
                    'dtl__ha-strategy-summary--disabled': !strategy.enabled,
                })}
            >
                {strategy.enabled ? plainSummary : `Disabled — will not run. ${plainSummary}`}
            </div>
            {expanded && (
                <div className='dtl__ha-strategy-body'>
                    {templateUnavailable && (
                        <p className='dtl__ha-capability'>
                            This combination needs histogram data this section does not provide — switch it in Advanced
                            or pick another strategy.
                        </p>
                    )}
                    {strategy.groups.map((group, groupIndex) => (
                        <GroupEditor
                            key={group.id}
                            group={group}
                            viewCategories={viewCategories}
                            evaluation={evaluation}
                            title={groupTitle(group, groupIndex)}
                            canRemove={groupIndex > 0}
                            onChange={next =>
                                onChange({
                                    ...strategy,
                                    groups: strategy.groups.map(entry => (entry.id === group.id ? next : entry)),
                                })
                            }
                            onRemove={() =>
                                onChange({
                                    ...strategy,
                                    groups: strategy.groups.filter(entry => entry.id !== group.id),
                                })
                            }
                        />
                    ))}
                    {confirmableRoles.length > 0 && (
                        <div className='dtl__ha-row'>
                            <SelectField
                                label='Optional confirmation'
                                hint='A second histogram group that must also qualify before the strategy can fire.'
                                value={currentConfirmRole ?? '__none__'}
                                onChange={role =>
                                    setConfirmRole(role === '__none__' ? null : (role as THistogramAutomationRole))
                                }
                                options={[
                                    { value: '__none__', label: 'None — primary histograms only' },
                                    ...confirmableRoles.map(role => ({
                                        value: role,
                                        label: `${ROLE_TITLES[role]} histograms must confirm`,
                                    })),
                                ]}
                            />
                        </div>
                    )}
                    <button
                        type='button'
                        className='dtl__ha-expand dtl__ha-advanced-toggle'
                        onClick={() => setAdvancedOpen(previous => !previous)}
                    >
                        {advancedOpen ? '− Hide advanced' : '+ Advanced (groups, combination, expiry)'}
                    </button>
                    {advancedOpen && (
                        <div className='dtl__ha-advanced'>
                            <div className='dtl__ha-row'>
                                <SelectField
                                    label='Combination template'
                                    hint={spec.description}
                                    value={strategy.template}
                                    onChange={template => {
                                        const nextSpec = HISTOGRAM_AUTOMATION_TEMPLATES[template];
                                        const rebuilt = createDefaultHistogramAutomationStrategy(template);
                                        onChange({
                                            ...strategy,
                                            template,
                                            label: rebuilt.label,
                                            groups: rebuilt.groups,
                                            neutralRole: nextSpec.neutralRole ?? null,
                                        });
                                    }}
                                    options={advancedTemplateOptions.map(templateId => ({
                                        value: templateId,
                                        label: `${templateId === 'custom' ? 'Custom' : templateId} — ${
                                            HISTOGRAM_AUTOMATION_TEMPLATES[templateId].label
                                        }`,
                                    }))}
                                />
                            </div>
                            <div className='dtl__ha-row'>
                                <SelectField
                                    label='Group logic'
                                    hint='How the condition groups combine: AND = all must be true, OR = any one may fire, SEQUENCE = they must happen in order.'
                                    value={strategy.combine}
                                    onChange={combine =>
                                        onChange({ ...strategy, combine: combine as THistogramAutomationGroupLogic })
                                    }
                                    options={[
                                        { value: 'AND', label: 'AND' },
                                        { value: 'OR', label: 'OR' },
                                        { value: 'SEQUENCE', label: 'SEQUENCE (in order)' },
                                    ]}
                                />
                                <SelectField
                                    label='Add group role'
                                    hint='Adds another histogram group (for example Mirror or Confirmation) with its own conditions.'
                                    value={'__add__'}
                                    onChange={role => {
                                        if (role === '__add__') return;
                                        onChange({
                                            ...strategy,
                                            groups: [
                                                ...strategy.groups,
                                                createDefaultHistogramAutomationGroup(role as THistogramAutomationRole),
                                            ],
                                        });
                                    }}
                                    options={[
                                        { value: '__add__', label: '+ Add condition group…' },
                                        ...(['major', 'mirror', 'confirmation', 'any'] as THistogramAutomationRole[])
                                            .filter(role => availableRoles.includes(role) || role === 'any')
                                            .map(role => ({ value: role, label: ROLE_TITLES[role] })),
                                    ]}
                                />
                            </div>
                            {(spec.needsAgreement || spec.neutralRole) && (
                                <div className='dtl__ha-row'>
                                    <NumberField
                                        label='Agreement lookback'
                                        hint='How many recent observations all listed histograms must agree for.'
                                        value={strategy.agreementLookback}
                                        min={1}
                                        max={200}
                                        onChange={value =>
                                            onChange({ ...strategy, agreementLookback: Math.max(1, Math.round(value)) })
                                        }
                                    />
                                    <NumberField
                                        label='Stability ± tol'
                                        hint='How flat the neutral histogram must stay (± % points) to count as neutral.'
                                        value={strategy.stabilityTolerance}
                                        min={0}
                                        max={100}
                                        step={0.1}
                                        onChange={value =>
                                            onChange({ ...strategy, stabilityTolerance: Math.max(0, value) })
                                        }
                                    />
                                    {spec.neutralRole && (
                                        <span className='dtl__ha-field-label'>
                                            {spec.neutralRole.toUpperCase()} must remain neutral (stable)
                                        </span>
                                    )}
                                </div>
                            )}
                            <div className='dtl__ha-expiry'>
                                <div className='dtl__ha-section-head'>
                                    <span className='dtl__ha-section-title'>Signal lifetime (optional)</span>
                                    <HintDot text='What invalidates a signal that qualified but has not executed yet. Default: valid until it executes — no expiry while waiting. Cycle window trades always start from a fresh qualification.' />
                                </div>
                                <div className='dtl__ha-row'>
                                    <SelectField
                                        label='Signal'
                                        hint='Chooses the only situation that may cancel a waiting signal.'
                                        value={strategy.expiry.mode}
                                        onChange={mode =>
                                            onChange({
                                                ...strategy,
                                                expiry: {
                                                    ...strategy.expiry,
                                                    mode: mode as THistogramAutomationStrategy['expiry']['mode'],
                                                },
                                            })
                                        }
                                        options={[
                                            {
                                                value: 'none',
                                                label: 'Valid until it executes — no expiry while waiting',
                                            },
                                            {
                                                value: 'while_qualified',
                                                label: 'Cancel if the strategy stops being true',
                                            },
                                            {
                                                value: 'threshold_breach',
                                                label: 'Cancel when a histogram moves beyond a threshold',
                                            },
                                            {
                                                value: 'confirmation_fails',
                                                label: 'Cancel when the confirmation fails',
                                            },
                                        ]}
                                    />
                                    {strategy.expiry.mode === 'threshold_breach' && (
                                        <>
                                            <SelectField
                                                label='Histogram'
                                                value={strategy.expiry.thresholdCategory ?? ''}
                                                onChange={category =>
                                                    onChange({
                                                        ...strategy,
                                                        expiry: {
                                                            ...strategy.expiry,
                                                            thresholdCategory: category || null,
                                                        },
                                                    })
                                                }
                                                options={[
                                                    { value: '', label: '—' },
                                                    ...viewCategories.map(category => ({
                                                        value: category.key,
                                                        label: category.label,
                                                    })),
                                                ]}
                                            />
                                            <SelectField
                                                label='Direction'
                                                value={strategy.expiry.thresholdDirection}
                                                onChange={direction =>
                                                    onChange({
                                                        ...strategy,
                                                        expiry: {
                                                            ...strategy.expiry,
                                                            thresholdDirection: direction as 'above' | 'below',
                                                        },
                                                    })
                                                }
                                                options={[
                                                    { value: 'below', label: 'Falls below' },
                                                    { value: 'above', label: 'Rises above' },
                                                ]}
                                            />
                                            <NumberField
                                                label='%'
                                                value={strategy.expiry.thresholdValue}
                                                min={0}
                                                max={100}
                                                step={0.5}
                                                onChange={value =>
                                                    onChange({
                                                        ...strategy,
                                                        expiry: { ...strategy.expiry, thresholdValue: value },
                                                    })
                                                }
                                            />
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

type TAutomationCardViewProps = {
    view: THistogramAutomationViewId;
    viewLabel: string;
    dataKind: 'digits' | 'quotes' | 'distribution';
    phase: string;
    lastEvent: { strategyLabel: string; conditionLabels: string[]; at: number; armed: boolean } | null;
    signalStatus: { status: 'EXPIRED' | 'INVALIDATED'; at: number; strategyLabel: string } | null;
    armed: boolean;
    gateActive: boolean;
    capabilityWarning: string | null;
    settings: THistogramAutomationSettings;
    updateSettings: (updater: (previous: THistogramAutomationSettings) => THistogramAutomationSettings) => void;
    availableRoles: THistogramAutomationRole[];
    quotes: number[];
    decimalPlaces: number | null;
    sessionSnapshot: THistogramAutomationSessionSnapshot | null;
    prediction: 'over' | 'under' | null;
    effectivePredictionBarrier: number;
    ouMajorDataSelection: MirrorBarrierSelection | null;
    ouMirrorSelection: MirrorBarrierSelection | null;
};

// ═══ Rise/Fall tick-balance quick builder ═══
// The beginner path for Rise/Fall automation: pick what counts as a lead
// (how many more RISE than FALL ticks), which window watches it, and —
// optionally — which other histograms must confirm. Produces a DISABLED
// strategy built entirely from the standard condition vocabulary.
const BALANCE_TEMPLATES: Record<string, THistogramAutomationTemplateId> = {
    major: 'A',
    confirmation: 'C',
    'major+confirmation': 'M',
    'confirmation+major': 'M',
    'major+mirror': 'L',
    'mirror+major': 'L',
    'mirror+confirmation': 'F',
    'confirmation+mirror': 'F',
    'major+mirror+confirmation': 'G',
    'major+confirmation+mirror': 'G',
    'mirror+major+confirmation': 'G',
    'mirror+confirmation+major': 'G',
    'confirmation+major+mirror': 'G',
    'confirmation+mirror+major': 'G',
};

const TickBalanceBuilder = ({
    viewCategories,
    availableRoles,
    onAdd,
}: {
    viewCategories: TAutomationCategoryDef[];
    availableRoles: THistogramAutomationRole[];
    onAdd: (strategy: THistogramAutomationStrategy) => void;
}) => {
    const [tolerance, setTolerance] = useState<number>(HISTOGRAM_BALANCE_DEFAULT_TOLERANCE);
    const [mode, setMode] = useState<THistogramBalanceMode>('rise_lead');
    const [scope, setScope] = useState<'major' | 'confirmation'>('major');
    const [confirmations, setConfirmations] = useState<THistogramAutomationRole[]>([]);

    const balanceKeyFor = (role: THistogramAutomationRole): string =>
        role === 'confirmation' ? 'rf_confirmation_balance' : 'rf_primary_balance';
    const roleName = (role: THistogramAutomationRole): string =>
        role === 'major' ? 'Major (primary)' : role === 'confirmation' ? 'Confirmation' : 'Mirror';
    const confirmableRoles = (['major', 'confirmation'] as THistogramAutomationRole[]).filter(
        role =>
            role !== scope &&
            availableRoles.includes(role) &&
            viewCategories.some(category => category.key === balanceKeyFor(role))
    );

    const addBalanceStrategy = () => {
        const roles: THistogramAutomationRole[] = [scope, ...confirmations.filter(role => role !== scope)];
        const groups = roles.map(role => {
            const key = balanceKeyFor(role);
            const mapped = mapHistogramBalanceCondition(mode, tolerance);
            const base = createDefaultHistogramAutomationCondition(mapped.type, [key]);
            return {
                ...createDefaultHistogramAutomationGroup(role),
                conditions: [{ ...base, params: { ...base.params, ...mapped.params } }],
            };
        });
        const template = BALANCE_TEMPLATES[roles.join('+')] ?? 'custom';
        const modeLabel =
            mode === 'rise_lead'
                ? `RISE leads by ${tolerance}+ ticks`
                : mode === 'fall_lead'
                  ? `FALL leads by ${tolerance}+ ticks`
                  : `Balanced within ${tolerance} ticks`;
        const confirmLabel = roles.length > 1 ? ` + ${roles.slice(1).map(roleName).join(' + ')} confirm` : '';
        const base = createDefaultHistogramAutomationStrategy(template);
        onAdd({
            ...base,
            label: `${modeLabel}${confirmLabel}`.slice(0, 80),
            groups,
            enabled: false,
        });
    };

    return (
        <div className='dtl__ha-balance-builder'>
            <div className='dtl__ha-section-head'>
                <span className='dtl__ha-balance-builder-title'>Tick balance — the easy way</span>
                <HintDot text='Counts how many more RISE than FALL ticks your window holds (no percentages needed). Everything uses the same live tick data as the Rise/Fall histogram card — no assumptions about direction.' />
            </div>
            <div className='dtl__ha-row'>
                <SelectField
                    label='When'
                    hint='What counts as the trigger: RISE ticks lead, FALL ticks lead, or the two stay balanced.'
                    value={mode}
                    onChange={next => setMode(next as THistogramBalanceMode)}
                    options={BALANCE_MODE_OPTIONS}
                />
                <NumberField
                    label='Tolerance (ticks)'
                    hint='How many more RISE than FALL ticks count as a lead — or the allowed gap for Balanced.'
                    value={tolerance}
                    min={0}
                    max={100}
                    onChange={value => setTolerance(Math.max(0, Math.round(value)))}
                />
                <SelectField
                    label='Watched window'
                    hint='Which histogram window the tick balance is read from.'
                    value={scope}
                    onChange={next => {
                        setScope(next as 'major' | 'confirmation');
                        setConfirmations(previous => previous.filter(role => role !== next));
                    }}
                    options={[
                        { value: 'major', label: 'Major (primary) window' },
                        { value: 'confirmation', label: 'Confirmation window' },
                    ]}
                />
            </div>
            {confirmableRoles.length > 0 && (
                <div className='dtl__ha-row'>
                    <span className='dtl__ha-field-label'>Optional confirmation:</span>
                    {confirmableRoles.map(role => (
                        <label
                            key={role}
                            className='dtl__ha-toggle dtl__ha-toggle--compact'
                            title={`${roleName(role)} histogram must show the same balance`}
                        >
                            <input
                                type='checkbox'
                                checked={confirmations.includes(role)}
                                onChange={event =>
                                    setConfirmations(previous =>
                                        event.target.checked
                                            ? [...previous, role]
                                            : previous.filter(entry => entry !== role)
                                    )
                                }
                            />
                            <span className='dtl__ha-toggle-label'>{roleName(role)} confirms</span>
                        </label>
                    ))}
                </div>
            )}
            <button type='button' className='dtl__ha-add' onClick={addBalanceStrategy}>
                + Add as strategy (starts disabled)
            </button>
        </div>
    );
};

// ═══ Example strategy (one-click preset) ═══
// Rise/Fall-style views build the equal-distribution pattern: IF the RISE %
// and FALL % histograms become equally distributed (within ± 2 % points) AND
// the equality holds for 2 ticks in a row → execute what the user has set.
// Over/Under builds the classic "catch-up equality" pattern from the worked
// example: IF Major OVER is EQUAL TO Major UNDER AND the UNDER histogram
// emerged from below 30% while catching up — trade the configured prediction.
// Other contract types get a one-line simple-comparison preset. Everything
// the preset creates is fully editable afterwards.
const buildExampleStrategy = (view: THistogramAutomationViewId): THistogramAutomationStrategy | null => {
    const categories = AUTOMATION_VIEW_DEFS[view].categories;
    const keysOf = (role: THistogramAutomationRole) =>
        categories.filter(category => category.role === role).map(category => category.key);
    const majorKeys = keysOf('major');
    const mirrorKeys = keysOf('mirror');
    const base = createDefaultHistogramAutomationStrategy('custom');

    if (view === 'over_under' && majorKeys.length && mirrorKeys.length) {
        // The worked example — IF Major OVER EQUAL TO Major UNDER AND
        // Major UNDER emerged from below 30% (editable), trade.
        const equalSeed = createDefaultHistogramAutomationCondition('comparison', ['major_over', 'major_under']);
        const emergeSeed = createDefaultHistogramAutomationCondition('moved_above', ['major_under']);
        const emergeCond = {
            ...emergeSeed,
            params: { ...emergeSeed.params, threshold: 30, lookback: 5 },
        };
        const group = {
            ...createDefaultHistogramAutomationGroup('major'),
            conditions: [equalSeed, emergeCond],
        };
        return { ...base, label: 'Catch-up equality (example)', groups: [group], enabled: false };
    }

    // Rise/Fall percentage histograms — equal distribution held for 2 ticks.
    // Reads exactly as intended: "IF the RISE % and FALL % histograms become
    // equally distributed and they maintain the equal distribution for 2 ticks
    // in a row, then execute what I have set." The ± 2 tolerance and the 2-tick
    // hold stay editable via the ± tol / Hold for ticks in a row fields.
    const riseKey = majorKeys.find(key => key.endsWith('_primary_rise'));
    const fallKey = majorKeys.find(key => key.endsWith('_primary_fall'));
    if (riseKey && fallKey) {
        const equalSeed = createDefaultHistogramAutomationCondition('comparison', [riseKey, fallKey]);
        const equalCond = {
            ...equalSeed,
            params: { ...equalSeed.params, tolerance: 2, persistObservations: 2 },
        };
        const group = {
            ...createDefaultHistogramAutomationGroup('major'),
            conditions: [equalCond],
        };
        return { ...base, label: 'Equal distribution (example)', groups: [group], enabled: false };
    }

    const pair: string[] | null =
        majorKeys.length && mirrorKeys.length
            ? [majorKeys[0], mirrorKeys[0]]
            : majorKeys.length >= 2
              ? [majorKeys[0], majorKeys[1]]
              : categories.length >= 2
                ? [categories[0].key, categories[1].key]
                : null;
    if (!pair) return null;
    const group = {
        ...createDefaultHistogramAutomationGroup(majorKeys.length ? 'major' : categories[0].role),
        conditions: [createDefaultHistogramAutomationCondition('comparison', pair)],
    };
    return { ...base, label: 'Simple comparison (example)', groups: [group], enabled: false };
};

const AutomationCardView = ({
    view,
    dataKind,
    phase,
    lastEvent,
    signalStatus,
    armed,
    gateActive,
    capabilityWarning,
    settings,
    updateSettings,
    availableRoles,
    quotes,
    sessionSnapshot,
    prediction,
    effectivePredictionBarrier,
    ouMajorDataSelection,
    ouMirrorSelection,
}: TAutomationCardViewProps) => {
    const viewCategories = AUTOMATION_VIEW_DEFS[view].categories;
    const [primaryRole, setPrimaryRole] = useState<THistogramAutomationRole>(viewCategories[0]?.role ?? 'major');

    const addStrategy = (template: THistogramAutomationTemplateId) => {
        updateSettings(previous => ({
            ...previous,
            strategies: [
                ...previous.strategies,
                { ...createDefaultHistogramAutomationStrategy(template), enabled: false },
            ],
        }));
    };

    // ── Simple builder — pick the primary side, then build the strategy
    // with +/− condition lines. One clean entry point; the A–Z combination
    // templates stay available under Advanced for power users.
    const addPrimarySideStrategy = (role: THistogramAutomationRole) => {
        const categoriesForRole = viewCategories
            .filter(category => category.role === role)
            .map(category => category.key);
        const fallbackCategories = viewCategories.map(category => category.key);
        const source = categoriesForRole.length ? categoriesForRole : fallbackCategories;
        const categories = source.slice(0, 2);
        while (categories.length < 2) categories.push(source[0] ?? '');
        const group = {
            ...createDefaultHistogramAutomationGroup(role),
            conditions: [createDefaultHistogramAutomationCondition('comparison', categories)],
        };
        const base = createDefaultHistogramAutomationStrategy('custom');
        updateSettings(previous => ({
            ...previous,
            strategies: [
                ...previous.strategies,
                {
                    ...base,
                    label: `${ROLE_TITLES[role]} strategy`,
                    groups: [group],
                    enabled: false,
                },
            ],
        }));
    };

    // View-specific roles for the primary-side dropdown — only the roles
    // this contract type actually provides (never greyed, never absent).
    const viewRoles = Array.from(new Set(viewCategories.map(category => category.role)));

    // Advanced combinations dropdown — unavailable templates are REMOVED,
    // so every entry listed here can actually run on this contract type.
    const addableTemplates = HISTOGRAM_AUTOMATION_TEMPLATE_ORDER.filter(templateId =>
        templateAvailableForRoles(templateId, availableRoles, true)
    );

    // ── Example strategy — one click builds the classic "catch-up
    // equality" pattern for this contract type (fully editable after).
    const exampleStrategy = useMemo(() => buildExampleStrategy(view), [view]);

    const viewResolveLabel: THistogramAutomationLabelResolver = key =>
        viewCategories.find(category => category.key === key)?.label ?? key;

    // Execution-mode sentence for the end note (plain language).
    const executionSentence =
        settings.reEntryPolicy === 'cycle'
            ? `Back-to-back cycle (default) — each qualification opens a window of ${settings.cycleTrades} trade${
                  settings.cycleTrades === 1 ? '' : 's'
              } bought back-to-back; the window stops at your take-profit, stop-loss or trade limit, then automation returns to analysis and the next qualification starts the next window — repeating until you turn AUTO EXECUTE off.`
            : settings.reEntryPolicy === 'recovery'
              ? `Recovery execution — after a losing signal trade, up to ${settings.recoveryAttempts} recovery attempt${
                    settings.recoveryAttempts === 1 ? '' : 's'
                } run through the same pipeline; the first win or the exhausted attempts stop the run.`
              : 'Immediate execution — trades repeat while the strategy stays qualified.';

    // What the automation watches vs what it buys, in one sentence — kept
    // inside the section-1 "?" note.
    const dataSentence =
        view === 'over_under' && prediction
            ? (() => {
                  const clamped = Math.max(0, Math.min(9, Math.round(effectivePredictionBarrier)));
                  const majorCustom =
                      ouMajorDataSelection &&
                      (ouMajorDataSelection.direction !== prediction || ouMajorDataSelection.barrier !== clamped);
                  const mirrorDefault = defaultMirrorOf(prediction, effectivePredictionBarrier);
                  const mirrorCustom =
                      ouMirrorSelection &&
                      (ouMirrorSelection.direction !== mirrorDefault.direction ||
                          ouMirrorSelection.barrier !== mirrorDefault.barrier);
                  const major = ouMajorDataSelection
                      ? `${ouMajorDataSelection.direction.toUpperCase()} ${ouMajorDataSelection.barrier}${majorCustom ? ' (custom)' : ''}`
                      : `${prediction.toUpperCase()} ${clamped}`;
                  const mirror = ouMirrorSelection
                      ? `${ouMirrorSelection.direction.toUpperCase()} ${ouMirrorSelection.barrier}${mirrorCustom ? ' (custom)' : ''}`
                      : `${mirrorDefault.direction.toUpperCase()} ${mirrorDefault.barrier}`;
                  return `Analysing: Major data ${major} · Mirror ${mirror} — Executing: your prediction ${prediction.toUpperCase()} ${clamped}. Custom data changes what the automation watches, never what it buys.`;
              })()
            : dataKind === 'distribution'
              ? 'Live tool distribution snapshot — one observation per snapshot update.'
              : `Shared tick stream — ${quotes.length} ticks buffered; one observation per new tick.`;

    // Plain-language status — what the automation is doing right now, with
    // no jargon (replaces the raw lifecycle-stage strip).
    const statusSentence =
        phase === 'DISABLED'
            ? 'Automation is off — nothing is monitored and nothing executes.'
            : phase === 'EXECUTING'
              ? sessionSnapshot?.purchaseInFlight
                  ? 'Executing — a trade is being placed through your existing pipeline.'
                  : sessionSnapshot?.isWaitingForSettlement
                    ? 'Settling — the open trade is finishing; the next step follows automatically.'
                    : 'Executing — trades are running; your take-profit, stop-loss and limits apply.'
              : phase === 'CONFIRMING'
                ? 'Conditions qualify — waiting for the confirmation histograms to agree.'
                : phase === 'QUALIFYING'
                  ? 'Part of your strategy is true — waiting for the rest to qualify.'
                  : 'Monitoring the live histograms — waiting for your strategy to qualify.';

    return (
        <CollapsibleCard
            title='Histogram Automation'
            subtitle={
                <span
                    className={classNames('dtl__ha-status-chip', STATUS_TONES[phase] ?? 'dtl__ha-status-chip--muted')}
                >
                    {phase}
                    {armed ? ' · SIGNAL ARMED' : ''}
                </span>
            }
            defaultOpen={false}
            persistenceKey={`digit_trading_lab_histogram_automation_open.${view}`}
            className='dtl__histogram-automation-card'
        >
            <div className='dtl__ha'>
                {/* Status — one self-explanatory line + the latest events. */}
                <div className='dtl__ha-status-block'>
                    <div className='dtl__ha-status-line'>{statusSentence}</div>
                    {lastEvent && (
                        <div className='dtl__ha-last-event'>
                            <span className='dtl__ha-last-event-label'>
                                {lastEvent.armed ? 'Qualified → executing' : 'Qualified (monitoring only)'}:
                            </span>{' '}
                            <strong>{lastEvent.strategyLabel}</strong>
                            {lastEvent.conditionLabels.length > 0 && (
                                <span className='dtl__ha-last-event-conditions'>
                                    {' '}
                                    — {lastEvent.conditionLabels.join(', ')}
                                </span>
                            )}
                        </div>
                    )}
                    {signalStatus && (
                        <div className='dtl__ha-last-event dtl__ha-last-event--muted'>
                            Signal {signalStatus.status.toLowerCase()} ({signalStatus.strategyLabel}) — strategy
                            returned to monitoring.
                        </div>
                    )}
                    {capabilityWarning && <div className='dtl__ha-capability'>{capabilityWarning}</div>}
                    {gateActive && (
                        <div className='dtl__ha-capability dtl__ha-capability--info'>
                            AUTO EXECUTE is gating this contract&apos;s purchases — every trade now needs a qualifying
                            signal and runs through the existing execution pipeline. Turn automation off to return to
                            fully manual trading.
                        </div>
                    )}
                </div>

                {/* 1 · WHEN TO TRADE — define the strategy. */}
                <div className='dtl__ha-section'>
                    <div className='dtl__ha-section-head'>
                        <span className='dtl__ha-section-title'>1 · When to trade — your strategy</span>
                        <HintDot
                            label='When to trade'
                            text={`Pick the histogram side to watch, press + Add strategy, then build the sentence: every line starts with IF / AND / OR / THEN and explains itself. Add or remove lines with the + / − buttons — only the histograms this contract provides are ever offered. Disabled strategies never influence execution. ${dataSentence}`}
                        />
                    </div>
                    {isRiseFallView(view) && (
                        <TickBalanceBuilder
                            viewCategories={viewCategories}
                            availableRoles={availableRoles}
                            onAdd={strategy =>
                                updateSettings(previous => ({
                                    ...previous,
                                    strategies:
                                        previous.strategies.length < 24
                                            ? [...previous.strategies, strategy]
                                            : previous.strategies,
                                }))
                            }
                        />
                    )}
                    {settings.strategies.map((strategy, index) => (
                        <StrategyEditor
                            key={strategy.id}
                            strategy={strategy}
                            viewCategories={viewCategories}
                            availableRoles={availableRoles}
                            onChange={next =>
                                updateSettings(previous => ({
                                    ...previous,
                                    strategies: previous.strategies.map((entry, i) => (i === index ? next : entry)),
                                }))
                            }
                            onRemove={() =>
                                updateSettings(previous => ({
                                    ...previous,
                                    strategies: previous.strategies.filter((_, i) => i !== index),
                                }))
                            }
                        />
                    ))}
                    {settings.strategies.length < 24 && (
                        <div className='dtl__ha-row dtl__ha-add-row'>
                            <SelectField
                                label='Primary side'
                                value={viewRoles.includes(primaryRole) ? primaryRole : (viewRoles[0] ?? 'major')}
                                onChange={role => setPrimaryRole(role as THistogramAutomationRole)}
                                options={viewRoles.map(role => ({ value: role, label: ROLE_TITLES[role] }))}
                            />
                            <button
                                type='button'
                                className='dtl__ha-add'
                                onClick={() =>
                                    addPrimarySideStrategy(
                                        viewRoles.includes(primaryRole) ? primaryRole : (viewRoles[0] ?? 'major')
                                    )
                                }
                                title='Add a new strategy (plus)'
                            >
                                + Add strategy
                            </button>
                            <SelectField
                                label='Advanced combinations'
                                value={'__add__'}
                                onChange={template => {
                                    if (template === '__add__') return;
                                    addStrategy(template as THistogramAutomationTemplateId);
                                }}
                                options={[
                                    { value: '__add__', label: 'From combination…' },
                                    ...addableTemplates.map(templateId => ({
                                        value: templateId,
                                        label: `${templateId === 'custom' ? 'Custom' : templateId} — ${
                                            HISTOGRAM_AUTOMATION_TEMPLATES[templateId].label
                                        }`,
                                    })),
                                ]}
                            />
                        </div>
                    )}
                </div>

                {/* 2 · HOW IT EXECUTES — the master switches. */}
                <div className='dtl__ha-section'>
                    <div className='dtl__ha-section-head'>
                        <span className='dtl__ha-section-title'>2 · How it executes</span>
                        <HintDot
                            label='How it executes'
                            text='Monitoring starts the moment automation is enabled and reads the same live histogram data as the cards above. AUTO EXECUTE monitors without the Start button and executes as soon as the FULL configured strategy qualifies — it keeps taking trades for as long as the conditions hold, governed by the execution mode; with it off, trading stays fully manual. Trading always uses your existing contract, stake, duration, money management and risk settings.'
                        />
                    </div>
                    <div className='dtl__ha-row'>
                        <AutomationToggle
                            checked={settings.enabled}
                            onChange={next => updateSettings(previous => ({ ...previous, enabled: next }))}
                            label='Enable automation monitoring'
                            hint='Master switch — disabled automation never monitors and never executes'
                        />
                        <AutomationToggle
                            checked={settings.autoExecute}
                            onChange={next => updateSettings(previous => ({ ...previous, autoExecute: next }))}
                            label='AUTO EXECUTE'
                            hint='Qualifying strategies execute through the existing pipeline without pressing Start'
                        />
                        <SelectField
                            label='Execution mode'
                            hint='How trades repeat once the strategy qualifies: back-to-back to your limits (default), recovery on losses, or continuous while conditions hold.'
                            value={settings.reEntryPolicy}
                            onChange={reEntryPolicy => updateSettings(previous => ({ ...previous, reEntryPolicy }))}
                            options={[
                                { value: 'cycle', label: 'Back-to-back to TP/SL/limit (default)' },
                                { value: 'recovery', label: 'Recovery — retry losses, stop on win' },
                                { value: 'immediate', label: 'Trade while conditions hold' },
                            ]}
                        />
                        {settings.reEntryPolicy === 'recovery' && (
                            <NumberField
                                label='Recovery attempts'
                                hint='After a losing signal trade, how many recovery attempts to run before stopping — the first win ends the run.'
                                value={settings.recoveryAttempts}
                                min={1}
                                max={10}
                                onChange={value =>
                                    updateSettings(previous => ({
                                        ...previous,
                                        recoveryAttempts: Math.min(10, Math.max(1, Math.round(value))),
                                    }))
                                }
                            />
                        )}
                        {settings.reEntryPolicy === 'cycle' && (
                            <NumberField
                                label='Trades per cycle'
                                hint='How many trades to buy back-to-back each time the strategy qualifies — the window also stops early at your TP/SL.'
                                value={settings.cycleTrades}
                                min={1}
                                max={HISTOGRAM_AUTOMATION_CYCLE_TRADES_MAX}
                                onChange={value =>
                                    updateSettings(previous => ({
                                        ...previous,
                                        cycleTrades: Math.min(
                                            HISTOGRAM_AUTOMATION_CYCLE_TRADES_MAX,
                                            Math.max(1, Math.round(value))
                                        ),
                                    }))
                                }
                            />
                        )}
                    </div>
                </div>

                {/* 3 · WHAT WILL HAPPEN — the self-explanatory summary. */}
                <div className='dtl__ha-section dtl__ha-endnote'>
                    <div className='dtl__ha-section-head'>
                        <span className='dtl__ha-section-title'>3 · What will happen — in plain English</span>
                        <HintDot
                            label='What will happen'
                            text={`${
                                isRiseFallView(view)
                                    ? 'The worked example: IF the RISE % and FALL % histograms become equally distributed (within ± 2) AND they maintain the equal distribution for 2 ticks in a row → execute what you have set — trade your configured prediction, back-to-back to your TP/SL/limit, then wait for the histograms to become equal again.'
                                    : 'The worked example: IF Major OVER is EQUAL TO Major UNDER AND Major UNDER emerged from below 30% within the last 5 ticks → trade your configured prediction, back-to-back to your TP/SL/limit, then wait for the pattern to qualify again.'
                            } Execution: ${executionSentence} Every purchase runs through the existing Trading Lab pipeline — your contract, stake, duration, money management and risk settings always apply. Prediction barriers are handled by the other cards as always; automation only decides WHEN to press the button for you.`}
                        />
                    </div>
                    {settings.strategies.length === 0 ? (
                        <div className='dtl__ha-hint'>
                            No strategies yet —{' '}
                            {exampleStrategy ? (
                                <button
                                    type='button'
                                    className='dtl__ha-add dtl__ha-add--inline'
                                    title={`Adds the example (starts disabled) — ${describeStrategy(exampleStrategy, viewResolveLabel)}`}
                                    onClick={() =>
                                        updateSettings(previous => ({
                                            ...previous,
                                            strategies:
                                                previous.strategies.length < 24
                                                    ? [...previous.strategies, exampleStrategy]
                                                    : previous.strategies,
                                        }))
                                    }
                                >
                                    + Use the example strategy
                                </button>
                            ) : (
                                'pick a side above and press + Add strategy.'
                            )}
                        </div>
                    ) : (
                        <ol className='dtl__ha-endnote-list'>
                            {settings.strategies.map(strategy => (
                                <li
                                    key={strategy.id}
                                    className={classNames('dtl__ha-endnote-item', {
                                        'dtl__ha-endnote-item--disabled': !strategy.enabled,
                                    })}
                                >
                                    <strong>{strategy.label}</strong> —{' '}
                                    {strategy.enabled
                                        ? describeStrategy(strategy, viewResolveLabel)
                                        : 'disabled — will not run until you enable it.'}
                                </li>
                            ))}
                        </ol>
                    )}
                </div>
            </div>
        </CollapsibleCard>
    );
};

export default HistogramAutomationCard;
