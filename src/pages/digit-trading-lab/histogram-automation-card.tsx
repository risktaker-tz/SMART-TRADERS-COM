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
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import classNames from 'classnames';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { HISTOGRAM_WINDOW_MIN, useTradingLabHistogramDefaults } from '@/utils/trading-lab-histogram-defaults';
import CollapsibleCard from './collapsible-card';
import type { DigitContractType } from './digit-trading-engine';
import {
    buildOverUnderBars,
    computeDigitCounts,
    CONFIRMATION_HISTORY_MIN,
    type DistributionSnapshotLike,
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
    HISTOGRAM_AUTOMATION_CONDITION_META,
    HISTOGRAM_AUTOMATION_TEMPLATE_ORDER,
    HISTOGRAM_AUTOMATION_TEMPLATES,
    isHistogramAutomationExecutionGateActive,
    normalizeHistogramAutomationSettings,
    observeHistogramAutomation,
    templateAvailableForRoles,
    type THistogramAutomationCondition,
    type THistogramAutomationConditionParams,
    type THistogramAutomationConditionType,
    type THistogramAutomationEvaluation,
    type THistogramAutomationGroup,
    type THistogramAutomationGroupLogic,
    type THistogramAutomationRole,
    type THistogramAutomationSettings,
    type THistogramAutomationSignal,
    type THistogramAutomationStrategy,
    type THistogramAutomationStrategyEvaluation,
    type THistogramAutomationTemplateId,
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
    | 'reset_call_put';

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
    { key: `${prefix}_confirmation_rise`, label: `${confirmationLabel} RISE`, role: 'confirmation' },
    { key: `${prefix}_confirmation_fall`, label: `${confirmationLabel} FALL`, role: 'confirmation' },
    { key: `${prefix}_confirmation_equal`, label: `${confirmationLabel} EQUAL`, role: 'confirmation' },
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

const computeMovementPercentages = (
    quotes: number[]
): { rise: number | null; fall: number | null; equal: number | null } => {
    // Identical math to the Rise/Fall histogram card: N movements need N+1
    // quotes; callers pass the already-sliced relevant window.
    if (quotes.length < 2) return { rise: null, fall: null, equal: null };
    let rise = 0;
    let fall = 0;
    let equal = 0;
    for (let i = 1; i < quotes.length; i += 1) {
        if (quotes[i] > quotes[i - 1]) rise += 1;
        else if (quotes[i] < quotes[i - 1]) fall += 1;
        else equal += 1;
    }
    const total = quotes.length - 1;
    return { rise: (rise / total) * 100, fall: (fall / total) * 100, equal: (equal / total) * 100 };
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
                if (majorWindow !== null && sourceQuotes.length) {
                    const majorDistribution = computeDigitCounts(sourceQuotes, decimalPlaces, majorWindow);
                    const bars = majorDistribution
                        ? buildOverUnderBars(majorDistribution.counts, effectiveBarrier)?.bars
                        : undefined;
                    values.major_over = bars?.find(bar => bar.label === 'OVER')?.percentage ?? null;
                    values.major_under = bars?.find(bar => bar.label === 'UNDER')?.percentage ?? null;
                    values.major_equal = bars?.find(bar => bar.label === 'EQUAL')?.percentage ?? null;
                    if (bars) availableRoles.add('major');
                }
                if (mirrorWindow !== null && sourceQuotes.length) {
                    const mirrorDistribution = computeDigitCounts(sourceQuotes, decimalPlaces, mirrorWindow);
                    const bars = mirrorDistribution
                        ? buildOverUnderBars(mirrorDistribution.counts, effectiveBarrier)?.bars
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
                    const movement = computeMovementPercentages(sourceQuotes.slice(-(primaryWindow + 1)));
                    values[`${'rf'}_primary_rise`] = movement.rise;
                    values.rf_primary_fall = movement.fall;
                    values.rf_primary_equal = movement.equal;
                    availableRoles.add('major');
                }
                if (confirmationWindow !== null && sourceQuotes.length >= 2) {
                    const movement = computeMovementPercentages(sourceQuotes.slice(-(confirmationWindow + 1)));
                    if (confirmationWindow > 0) {
                        values.rf_confirmation_rise = movement.rise;
                        values.rf_confirmation_fall = movement.fall;
                        values.rf_confirmation_equal = movement.equal;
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
                expiresAtMs: expiry.mode === 'duration' ? nowMs + expiry.durationSeconds * 1000 : null,
                expiresAtObs: expiry.mode === 'observations' ? obsIndex + expiry.observations : null,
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
            values: TAutomationObservationValues,
            obsIndex: number
        ): 'EXPIRED' | 'INVALIDATED' | null => {
            if (signal.expiresAtMs !== null && Date.now() > signal.expiresAtMs) return 'EXPIRED';
            if (signal.expiresAtObs !== null && obsIndex > signal.expiresAtObs) return 'EXPIRED';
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
            // Armed-signal expiry (time/observation based checks run here;
            // condition-based checks use the current evaluation below).
            const armed = bridgeInstance.getSignal(contractType);
            if (armed) {
                const expiryStatus = checkSignalExpiry(
                    armed,
                    lastEvaluation,
                    observation.values,
                    lastEvaluation.obsIndex
                );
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

        // Qualification events — rising edges only (one event per
        // qualifying transition; a fresh event is required for the next
        // purchase unless the user configured the immediate re-entry policy).
        const currentSettingsNow = settingsRef.current;
        finalEvaluation.strategies.forEach(strategyEvaluation => {
            if (!strategyEvaluation.justQualified) return;
            const strategy = currentSettingsNow.strategies.find(entry => entry.id === strategyEvaluation.id);
            if (!strategy) return;
            const shouldExecute = currentSettingsNow.enabled && currentSettingsNow.autoExecute;
            if (shouldExecute && bridge) {
                bridge.armSignal(
                    contractType,
                    buildSignal(strategy, strategyEvaluation, finalEvaluation.obsIndex, Date.now())
                );
            }
            setLastEvent({
                strategyLabel: strategy.label,
                conditionLabels: strategyEvaluation.conditionLabels,
                at: Date.now(),
                armed: shouldExecute,
            });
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
        />
    );
};

// ═══════════════ UI components ═══════════════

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
}: {
    value: number;
    onChange: (next: number) => void;
    min?: number;
    max?: number;
    step?: number;
    label: string;
    width?: number;
}) => (
    <label className='dtl__ha-field'>
        <span className='dtl__ha-field-label'>{label}</span>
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
    </label>
);

const SelectField = <T extends string>({
    value,
    onChange,
    options,
    label,
}: {
    value: T;
    onChange: (next: T) => void;
    options: { value: T; label: string; disabled?: boolean }[];
    label: string;
}) => (
    <label className='dtl__ha-field'>
        <span className='dtl__ha-field-label'>{label}</span>
        <select className='dtl__ha-select' value={value} onChange={event => onChange(event.target.value as T)}>
            {options.map(option => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                    {option.label}
                </option>
            ))}
        </select>
    </label>
);

const CATEGORY_PLACEHOLDER = '__none__';

const ConditionRow = ({
    condition,
    viewCategories,
    onChange,
    onRemove,
    allowSequence = true,
    depth = 0,
}: {
    condition: THistogramAutomationCondition;
    viewCategories: TAutomationCategoryDef[];
    onChange: (next: THistogramAutomationCondition) => void;
    onRemove: () => void;
    allowSequence?: boolean;
    depth?: number;
}) => {
    const meta = HISTOGRAM_AUTOMATION_CONDITION_META[condition.type];
    const params = condition.params;
    const categoryOptions = viewCategories.map(category => ({ value: category.key, label: category.label }));

    const patchParams = (patch: Partial<THistogramAutomationConditionParams>) => {
        onChange({ ...condition, params: { ...params, ...patch } });
    };
    const setCategory = (index: number, key: string) => {
        const categories = [...condition.categories];
        if (key === CATEGORY_PLACEHOLDER) categories.splice(index, 1);
        else categories[index] = key;
        onChange({ ...condition, categories });
    };

    const typeOptions = (Object.keys(HISTOGRAM_AUTOMATION_CONDITION_META) as THistogramAutomationConditionType[])
        .filter(type => allowSequence || type !== 'sequence')
        .map(type => ({ value: type, label: HISTOGRAM_AUTOMATION_CONDITION_META[type].label }));

    return (
        <div className={classNames('dtl__ha-condition', { 'dtl__ha-condition--nested': depth > 0 })}>
            <div className='dtl__ha-condition-head'>
                <AutomationToggle
                    checked={condition.enabled}
                    onChange={next => onChange({ ...condition, enabled: next })}
                    label=''
                />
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
                    {typeOptions.map(option => (
                        <option key={option.value} value={option.value}>
                            {option.label}
                        </option>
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
                <button type='button' className='dtl__ha-remove' onClick={onRemove} aria-label='Remove condition'>
                    ×
                </button>
            </div>
            <div className='dtl__ha-condition-params'>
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
                {condition.type === 'threshold_above' ||
                condition.type === 'threshold_below' ||
                condition.type === 'reach_minimum' ||
                condition.type === 'reach_maximum' ? (
                    <NumberField
                        label='%'
                        value={params.value ?? 50}
                        min={0}
                        max={100}
                        step={0.5}
                        onChange={value => patchParams({ value })}
                    />
                ) : null}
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
                {condition.type === 'threshold_within' || condition.type === 'threshold_outside' ? (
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
                            value={params.lookback ?? 3}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                        <NumberField
                            label='Min Δ%'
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
                            value={params.lookback ?? 5}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                        <NumberField
                            label='Threshold %'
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
                            value={params.threshold ?? 50}
                            min={0}
                            max={100}
                            step={0.5}
                            onChange={value => patchParams({ threshold: value })}
                        />
                        <NumberField
                            label='Lookback'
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
                {condition.type === 'comparison' ? (
                    <>
                        <SelectField
                            label='Operator'
                            value={params.operator ?? 'equal'}
                            onChange={operator =>
                                patchParams({ operator: operator as THistogramAutomationConditionParams['operator'] })
                            }
                            options={[
                                { value: 'equal', label: 'EQUAL' },
                                { value: 'not_equal', label: 'NOT EQUAL' },
                                { value: 'greater_than', label: 'GREATER THAN' },
                                { value: 'greater_or_equal', label: 'GREATER OR EQUAL' },
                                { value: 'less_than', label: 'LESS THAN' },
                                { value: 'less_or_equal', label: 'LESS OR EQUAL' },
                                { value: 'approaching_equality', label: 'APPROACHING EQUALITY' },
                                { value: 'crossing_equality', label: 'CROSSING EQUALITY' },
                                { value: 'difference_increasing', label: 'DIFFERENCE INCREASING' },
                                { value: 'difference_decreasing', label: 'DIFFERENCE DECREASING' },
                                { value: 'both_rising', label: 'BOTH RISING' },
                                { value: 'both_falling', label: 'BOTH FALLING' },
                                { value: 'opposite_directions', label: 'ONE RISING, OTHER FALLING' },
                                { value: 'one_stable_other_moves', label: 'ONE STABLE, OTHER MOVES' },
                            ]}
                        />
                        <NumberField
                            label='± tol'
                            value={params.tolerance ?? 1}
                            min={0}
                            max={100}
                            step={0.1}
                            onChange={value => patchParams({ tolerance: value })}
                        />
                        <NumberField
                            label='Lookback'
                            value={params.lookback ?? 1}
                            min={1}
                            max={200}
                            onChange={value => patchParams({ lookback: Math.round(value) })}
                        />
                    </>
                ) : null}
                {condition.type !== 'sequence' ? (
                    <NumberField
                        label='Hold obs'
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
                                                'threshold_above',
                                                condition.categories.slice(0, 1)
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
            <div className='dtl__ha-condition-hint'>{meta.hint}</div>
        </div>
    );
};

const GroupEditor = ({
    group,
    viewCategories,
    evaluation,
    onChange,
    onRemove,
}: {
    group: THistogramAutomationGroup;
    viewCategories: TAutomationCategoryDef[];
    evaluation?: THistogramAutomationStrategyEvaluation;
    onChange: (next: THistogramAutomationGroup) => void;
    onRemove: () => void;
}) => {
    const roleLabel = group.role === 'any' ? 'ANY histogram' : `${group.role.toUpperCase()} histogram`;
    const addCondition = () => {
        const defaultCategories = viewCategories
            .filter(category => group.role === 'any' || category.role === group.role)
            .map(category => category.key);
        const fallbackCategories = viewCategories.map(category => category.key);
        const categories = (defaultCategories.length ? defaultCategories : fallbackCategories).slice(0, 1);
        onChange({
            ...group,
            conditions: [...group.conditions, createDefaultHistogramAutomationCondition('threshold_above', categories)],
        });
    };
    const groupOutcome = evaluation?.groupOutcomes[group.id];
    return (
        <div className='dtl__ha-group'>
            <div className='dtl__ha-group-head'>
                <span className={classNames('dtl__ha-role-badge', `dtl__ha-role-badge--${group.role}`)}>
                    {roleLabel}
                    {groupOutcome !== undefined ? (groupOutcome ? ' · TRUE' : ' · false') : ''}
                </span>
                <SelectField
                    label='Logic'
                    value={group.logic}
                    onChange={logic => onChange({ ...group, logic: logic as THistogramAutomationGroupLogic })}
                    options={[
                        { value: 'AND', label: 'AND' },
                        { value: 'OR', label: 'OR' },
                        { value: 'SEQUENCE', label: 'SEQUENCE (in order)' },
                    ]}
                />
                <label className='dtl__ha-toggle dtl__ha-toggle--compact' title='Invert the whole group (NOT)'>
                    <input
                        type='checkbox'
                        checked={group.negate}
                        onChange={event => onChange({ ...group, negate: event.target.checked })}
                    />
                    <span className='dtl__ha-not-badge'>NOT</span>
                </label>
                <button type='button' className='dtl__ha-remove' onClick={onRemove} aria-label='Remove group'>
                    ×
                </button>
            </div>
            {group.conditions.map(condition => (
                <ConditionRow
                    key={condition.id}
                    condition={condition}
                    viewCategories={viewCategories}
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
            <button type='button' className='dtl__ha-add' onClick={addCondition}>
                + Add condition
            </button>
        </div>
    );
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
    const spec = HISTOGRAM_AUTOMATION_TEMPLATES[strategy.template];
    const templateUnavailable = !templateAvailableForRoles(strategy.template, availableRoles, true);
    return (
        <div className='dtl__ha-strategy'>
            <div className='dtl__ha-strategy-head'>
                <AutomationToggle
                    checked={strategy.enabled}
                    onChange={next => onChange({ ...strategy, enabled: next })}
                    label=''
                    hint='Enable this strategy — disabled strategies never influence execution'
                />
                <SelectField
                    label='Combination'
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
                    options={HISTOGRAM_AUTOMATION_TEMPLATE_ORDER.map(templateId => {
                        const templateSpec = HISTOGRAM_AUTOMATION_TEMPLATES[templateId];
                        const available = templateAvailableForRoles(templateId, availableRoles, true);
                        return {
                            value: templateId,
                            label: `${templateId === 'custom' ? 'Custom' : templateId} — ${templateSpec.label}${available ? '' : ' (data unavailable here)'}`,
                            disabled: templateId !== 'custom' && templateId !== strategy.template && !available,
                        };
                    })}
                />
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
                <button type='button' className='dtl__ha-remove' onClick={onRemove} aria-label='Remove strategy'>
                    ×
                </button>
                <button type='button' className='dtl__ha-expand' onClick={() => setExpanded(previous => !previous)}>
                    {expanded ? 'Hide' : 'Configure'}
                </button>
            </div>
            {expanded && (
                <div className='dtl__ha-strategy-body'>
                    <p className='dtl__ha-template-description'>{spec.description}</p>
                    <div className='dtl__ha-row'>
                        <label className='dtl__ha-field dtl__ha-field--grow'>
                            <span className='dtl__ha-field-label'>Strategy name</span>
                            <input
                                className='dtl__ha-input'
                                type='text'
                                value={strategy.label}
                                maxLength={80}
                                onChange={event => onChange({ ...strategy, label: event.target.value })}
                            />
                        </label>
                        <SelectField
                            label='Group logic'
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
                    </div>
                    {(spec.needsAgreement || spec.neutralRole) && (
                        <div className='dtl__ha-row'>
                            <NumberField
                                label='Agreement lookback'
                                value={strategy.agreementLookback}
                                min={1}
                                max={200}
                                onChange={value =>
                                    onChange({ ...strategy, agreementLookback: Math.max(1, Math.round(value)) })
                                }
                            />
                            <NumberField
                                label='Stability ± tol'
                                value={strategy.stabilityTolerance}
                                min={0}
                                max={100}
                                step={0.1}
                                onChange={value => onChange({ ...strategy, stabilityTolerance: Math.max(0, value) })}
                            />
                            {spec.neutralRole && (
                                <span className='dtl__ha-field-label'>
                                    {spec.neutralRole.toUpperCase()} must remain neutral (stable)
                                </span>
                            )}
                        </div>
                    )}
                    {strategy.groups.map(group => (
                        <GroupEditor
                            key={group.id}
                            group={group}
                            viewCategories={viewCategories}
                            evaluation={evaluation}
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
                    <div className='dtl__ha-row'>
                        <SelectField
                            label='Add group role'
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
                                { value: 'major', label: 'Major' },
                                { value: 'mirror', label: 'Mirror' },
                                { value: 'confirmation', label: 'Confirmation' },
                                { value: 'any', label: 'Any' },
                            ]}
                        />
                    </div>
                    <div className='dtl__ha-expiry'>
                        <span className='dtl__ha-section-title'>Signal expiry &amp; invalidation</span>
                        <div className='dtl__ha-row'>
                            <SelectField
                                label='Expiry'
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
                                    { value: 'none', label: 'No expiry' },
                                    { value: 'observations', label: 'After N observations' },
                                    { value: 'duration', label: 'After N seconds' },
                                    { value: 'while_qualified', label: 'When the qualifying condition turns false' },
                                    { value: 'threshold_breach', label: 'When a histogram moves beyond a threshold' },
                                    { value: 'confirmation_fails', label: 'When confirmation fails' },
                                ]}
                            />
                            {strategy.expiry.mode === 'observations' && (
                                <NumberField
                                    label='Observations'
                                    value={strategy.expiry.observations}
                                    min={1}
                                    max={400}
                                    onChange={value =>
                                        onChange({
                                            ...strategy,
                                            expiry: {
                                                ...strategy.expiry,
                                                observations: Math.max(1, Math.round(value)),
                                            },
                                        })
                                    }
                                />
                            )}
                            {strategy.expiry.mode === 'duration' && (
                                <NumberField
                                    label='Seconds'
                                    value={strategy.expiry.durationSeconds}
                                    min={1}
                                    max={86400}
                                    onChange={value =>
                                        onChange({
                                            ...strategy,
                                            expiry: {
                                                ...strategy.expiry,
                                                durationSeconds: Math.max(1, Math.round(value)),
                                            },
                                        })
                                    }
                                />
                            )}
                            {strategy.expiry.mode === 'threshold_breach' && (
                                <>
                                    <SelectField
                                        label='Histogram'
                                        value={strategy.expiry.thresholdCategory ?? ''}
                                        onChange={category =>
                                            onChange({
                                                ...strategy,
                                                expiry: { ...strategy.expiry, thresholdCategory: category || null },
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
};

const AutomationCardView = ({
    view,
    viewLabel,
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
}: TAutomationCardViewProps) => {
    const viewCategories = AUTOMATION_VIEW_DEFS[view].categories;

    const addStrategy = (template: THistogramAutomationTemplateId) => {
        updateSettings(previous => ({
            ...previous,
            strategies: [
                ...previous.strategies,
                { ...createDefaultHistogramAutomationStrategy(template), enabled: false },
            ],
        }));
    };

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
                {/* Status block — the automation lifecycle at a glance. */}
                <div className='dtl__ha-status-block'>
                    <div className='dtl__ha-lifecycle'>
                        {[
                            'IDLE',
                            'MONITORING',
                            'CONDITIONS QUALIFY',
                            'CONFIRMATION',
                            'EXECUTION',
                            'SETTLEMENT',
                            'REVALIDATION',
                        ].map((stage, index, all) => (
                            <React.Fragment key={stage}>
                                <span
                                    className={classNames('dtl__ha-lifecycle-stage', {
                                        'dtl__ha-lifecycle-stage--active':
                                            (stage === 'IDLE' && phase === 'DISABLED') ||
                                            (stage === 'MONITORING' &&
                                                (phase === 'MONITORING' ||
                                                    phase === 'QUALIFYING' ||
                                                    phase === 'CONFIRMING')) ||
                                            (stage === 'CONDITIONS QUALIFY' &&
                                                (phase === 'QUALIFYING' || phase === 'CONFIRMING')) ||
                                            (stage === 'CONFIRMATION' && phase === 'CONFIRMING') ||
                                            (stage === 'EXECUTION' &&
                                                phase === 'EXECUTING' &&
                                                sessionSnapshot?.purchaseInFlight) ||
                                            (stage === 'SETTLEMENT' &&
                                                phase === 'EXECUTING' &&
                                                sessionSnapshot?.isWaitingForSettlement) ||
                                            (stage === 'REVALIDATION' &&
                                                phase === 'EXECUTING' &&
                                                !sessionSnapshot?.purchaseInFlight &&
                                                !sessionSnapshot?.isWaitingForSettlement),
                                    })}
                                >
                                    {stage}
                                </span>
                                {index < all.length - 1 && <span className='dtl__ha-lifecycle-arrow'>→</span>}
                            </React.Fragment>
                        ))}
                    </div>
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
                            AUTO EXECUTE is gating this contract&apos;s purchases — every trade now requires a fresh
                            qualifying signal and runs through the existing execution pipeline.
                        </div>
                    )}
                </div>

                {/* Automation master controls. */}
                <div className='dtl__ha-section'>
                    <span className='dtl__ha-section-title'>Automation</span>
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
                            label='Re-entry'
                            value={settings.reEntryPolicy}
                            onChange={reEntryPolicy => updateSettings(previous => ({ ...previous, reEntryPolicy }))}
                            options={[
                                { value: 'single', label: 'Single trade per signal (stop after settle)' },
                                { value: 'fresh', label: 'Fresh signal per trade (loop keeps running)' },
                                { value: 'immediate', label: 'Immediate while qualified' },
                            ]}
                        />
                    </div>
                    <div className='dtl__ha-hint'>
                        Monitoring reads the same live histogram data as the cards above. AUTO EXECUTE monitors without
                        the Start button; with it off, trading stays fully manual. Trading always uses your existing
                        contract, stake, duration, money management and risk settings.
                    </div>
                </div>

                {/* Read-only histogram availability. */}
                <div className='dtl__ha-section'>
                    <span className='dtl__ha-section-title'>Available histograms ({viewLabel})</span>
                    <div className='dtl__ha-categories'>
                        {viewCategories.map(category => {
                            const roleAvailable = availableRoles.includes(category.role);
                            return (
                                <span
                                    key={category.key}
                                    className={classNames('dtl__ha-category', {
                                        'dtl__ha-category--available': roleAvailable,
                                        'dtl__ha-category--unavailable': !roleAvailable,
                                    })}
                                >
                                    {category.label} · {category.role}
                                    {roleAvailable ? '' : ' (no data)'}
                                </span>
                            );
                        })}
                        <span className='dtl__ha-hint'>
                            {dataKind === 'distribution'
                                ? 'Live tool distribution snapshot — one observation per snapshot update.'
                                : `Shared tick stream — ${quotes.length} ticks buffered; one observation per new tick.`}
                        </span>
                    </div>
                </div>

                {/* Strategies. */}
                <div className='dtl__ha-section'>
                    <span className='dtl__ha-section-title'>Strategies ({settings.strategies.length})</span>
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
                        <div className='dtl__ha-row'>
                            <SelectField
                                label='Add strategy'
                                value={'__add__'}
                                onChange={template => {
                                    if (template === '__add__') return;
                                    addStrategy(template as THistogramAutomationTemplateId);
                                }}
                                options={[
                                    { value: '__add__', label: '+ Add strategy from combination…' },
                                    ...HISTOGRAM_AUTOMATION_TEMPLATE_ORDER.map(templateId => {
                                        const templateSpec = HISTOGRAM_AUTOMATION_TEMPLATES[templateId];
                                        const available = templateAvailableForRoles(templateId, availableRoles, true);
                                        return {
                                            value: templateId,
                                            label: `${templateId === 'custom' ? 'Custom' : templateId} — ${templateSpec.label}${available ? '' : ' (data unavailable here)'}`,
                                            disabled: templateId !== 'custom' && !available,
                                        };
                                    }),
                                ]}
                            />
                        </div>
                    )}
                    <div className='dtl__ha-hint'>
                        Strategies evaluate on every new tick observation. A strategy qualifies on its rising edge — one
                        qualifying event per transition; a fresh event is required before the next purchase (unless
                        re-entry is set to Immediate). Disabled strategies never influence execution.
                    </div>
                </div>
            </div>
        </CollapsibleCard>
    );
};

export default HistogramAutomationCard;
