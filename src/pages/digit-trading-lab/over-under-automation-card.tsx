// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — OVER & UNDER AUTOMATION WORKSPACE (UI)
//
// Card composition of the "Over & Under Automation" tool (the lab entry
// directly below the original Over/Under contract). Every card is its own
// movable card (SortableCard via the wrapCard slot mechanism) and every
// control binds to the tool's isolated `ouAutomation*` config namespace —
// the original Over/Under tool, its monitor and every other module keep
// their own state untouched.
//
// REFERENCE PARITY (master prompt — the original Over/Under tool is the
// source of truth for every visual below):
//   main              — Over/Under signal side + Both toggle + the
//                       per-side purchase predictions (Over 3 / Under 6
//                       defaults, editable — a single authoritative state
//                       per side shared with the histogram panels).
//   digit_distribution— Live Digit Distribution rendered in the ORIGINAL
//                       tool's exact `digit-cycle` visual language: the
//                       ten circular digit indicators in two rows (0–4 /
//                       5–9) with live percentages, rank colouring
//                       (max/second/third/min/secondMin), the latest-tick
//                       arrow and the divider. ONLY the two auxiliary
//                       combined-metric boxes ("Consistently Gaining" /
//                       "Maintaining Distribution") are omitted. Truthful
//                       waiting states — never a permanent generic
//                       "Waiting for data" when the original receives
//                       ticks.
//   histogram         — TWO fully functional panels in the original
//                       histogram design language:
//                         • Single-side mode: LEFT "Major Histogram"
//                           (Predicting Over 3 | Analyzing Over 6 data)
//                           and RIGHT "Confirmation Histogram"
//                           (Predicting Over 3 | Actual Over 3 data —
//                           the ACTUAL purchase prediction's
//                           distribution, never the opposing series).
//                         • Both mode: LEFT "Over — Major Histogram" and
//                           RIGHT "Under — Major Histogram", each with
//                           its OWN market tag and its OWN market's live
//                           data (the sides may sit on different
//                           markets).
//                       Each panel carries the original's full control
//                       set: purchase prediction, independent
//                       analysis-data barrier, live percentage, live
//                       sample/freshness status and tooltips.
//   automation        — the strategy control + live debug surface
//                       (collapsed by default, directly below the
//                       histogram and above Start/Stop).
//   start_stop / trade_settings / auto_market_monitor are rendered by the
//   lab around this workspace (TradingPanel 'start-control' fragment and
//   the reused Auto Market Monitor card fed by the tool's scanner).
// ═══════════════════════════════════════════════════════════════════════

import React, { useMemo } from 'react';
import classNames from 'classnames';
import Text from '@/components/shared_ui/text';
import ToggleSwitch from '@/components/shared_ui/toggle-switch/toggle-switch';
import { buildDigitStats } from '@/utils/digit-stats';
import CollapsibleCard from './collapsible-card';
import {
    BarrierSelect,
    buildOverUnderBars,
    DistributionHistogram,
} from './distribution-histogram-card';
import { HintsBehindQuestion, NumberField, QuestionHint } from './form-fields';
import {
    clampOuaOverBarrier,
    clampOuaUnderBarrier,
    describeOuaPhase,
    describeOuaStrategy,
    OuaDistributionSnapshot,
    OuaScannerResult,
    OuaSide,
    OuaSignalStatus,
    OUA_EQUALITY_TOLERANCE_MAX,
    OUA_EQUALITY_TOLERANCE_MIN,
    OUA_THRESHOLD_MAX,
    OUA_THRESHOLD_MIN,
} from './over-under-automation-engine';
import type { ContractTypeConfig } from './digit-trading-engine';
import '../analysis-tool/tabs/tick-analyser/components/last-10-digits.scss';

export type OuaSideRuntime = {
    enabled: boolean;
    marketSymbol: string | null;
    marketDisplayName: string | null;
    /** The side's assigned market stopped qualifying — watch-only. */
    watchOnly: boolean;
    lastTickAt: number | null;
    /** The lane's next stake (per-(side, market) money management). */
    nextStake: number | null;
};

export type OuaAutomationRuntime = {
    running: boolean;
    switching: boolean;
    inFlight: boolean;
    waitingSettlement: boolean;
    lastReason: string | null;
    configError: string | null;
    sides: { over: OuaSideRuntime; under: OuaSideRuntime };
};

export type OuaActiveSelection = {
    symbol: string;
    displayName: string;
    snapshot: OuaDistributionSnapshot;
    lastDigit: number | null;
    recentDigits: number[];
} | null;

export type OuaActiveSelections = {
    over: OuaActiveSelection;
    under: OuaActiveSelection;
};

const OU_OVER_BAR_COLOR = '#818cf8';
const OU_UNDER_BAR_COLOR = '#f59e0b';
const OU_CONFIRMATION_COLOR = '#34d399';

const ouaAccentFor = (side: OuaSide) => (side === 'over' ? OU_OVER_BAR_COLOR : OU_UNDER_BAR_COLOR);

// ───────────── Live Digit Distribution (original digit-cycle parity) ─────────────

const UPPER_DIGITS = [0, 1, 2, 3, 4] as const;
const LOWER_DIGITS = [5, 6, 7, 8, 9] as const;

/** One circular digit indicator — the original `digit-cycle__cell` markup
 * (rank colouring + live percentage + latest-tick arrow), unchanged. */
const OuaDigitCell = ({
    digit,
    percentage,
    isActive,
    rankLabel,
}: {
    digit: number;
    percentage: number;
    isActive: boolean;
    rankLabel?: string;
}) => {
    const rankClass =
        rankLabel === 'max'
            ? 'digit-cycle__cell--max'
            : rankLabel === 'second'
            ? 'digit-cycle__cell--second'
            : rankLabel === 'third'
            ? 'digit-cycle__cell--third'
            : rankLabel === 'min'
            ? 'digit-cycle__cell--min'
            : rankLabel === 'secondMin'
            ? 'digit-cycle__cell--second-min'
            : '';
    return (
        <div className={`digit-cycle__cell ${rankClass} ${isActive ? 'digit-cycle__cell--active' : ''}`}>
            <span className='digit-cycle__digit'>{digit}</span>
            <span className='digit-cycle__percent'>{percentage.toFixed(1)}%</span>
            {isActive && <div className='digit-cycle__arrow' />}
        </div>
    );
};

const OuaDigitRow = ({
    digits,
    statsMap,
    latestDigit,
}: {
    digits: readonly number[];
    statsMap: Map<number, { percentage: number; rankLabel?: string }>;
    latestDigit: number | null;
}) => (
    <div className='digit-cycle__row'>
        {digits.map(digit => {
            const stat = statsMap.get(digit);
            return (
                <OuaDigitCell
                    key={digit}
                    digit={digit}
                    percentage={stat?.percentage ?? 0}
                    isActive={latestDigit === digit}
                    rankLabel={stat?.rankLabel}
                />
            );
        })}
    </div>
);

/** The tool's Live Digit Distribution — the ORIGINAL Over/Under Live
 * Digit Distribution's exact wheel (two rows of five circular digit
 * indicators 0–9, live percentages, rank colouring, latest-tick arrow,
 * divider) computed from the side's market snapshot. Only the two
 * auxiliary insight boxes are intentionally absent. `statusText` is the
 * TRUTHFUL reason while no sample exists (loading, scanner off,
 * disconnected, waiting) — never a fabricated dataset. */
const OuaDigitCycle = ({
    snapshot,
    lastDigit,
    statusText,
}: {
    snapshot: OuaDistributionSnapshot | null;
    lastDigit: number | null;
    statusText: string;
}) => {
    const statsMap = useMemo(() => {
        if (!snapshot || snapshot.sampleSize <= 0 || snapshot.counts.length !== 10) {
            return new Map<number, { percentage: number; rankLabel?: string }>();
        }
        const rankedStats = buildDigitStats(snapshot.counts, snapshot.sampleSize);
        const map = new Map<number, { percentage: number; rankLabel?: string }>();
        rankedStats.forEach(stat => {
            map.set(stat.digit, { percentage: stat.percentage, rankLabel: stat.rankLabel });
        });
        return map;
    }, [snapshot]);

    if (!snapshot || snapshot.sampleSize <= 0) {
        return (
            <div className='digit-cycle'>
                <div className='digit-cycle__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Live Digit Distribution
                    </Text>
                </div>
                <div className='digit-cycle__loading'>
                    <Text size='xs' color='less-prominent'>{statusText}</Text>
                </div>
            </div>
        );
    }
    return (
        <div className='digit-cycle'>
            <div className='digit-cycle__header'>
                <Text size='m' weight='bold' color='prominent'>
                    Live Digit Distribution
                </Text>
            </div>
            <div className='digit-cycle__wheel'>
                <OuaDigitRow digits={UPPER_DIGITS} statsMap={statsMap} latestDigit={lastDigit} />
                <div className='digit-cycle__divider' />
                <OuaDigitRow digits={LOWER_DIGITS} statsMap={statsMap} latestDigit={lastDigit} />
            </div>
        </div>
    );
};

// ───────────── Histogram panels (original design language) ─────────────

/** One fully functional histogram panel. Carries the original major
 * histogram's full control set — purchase prediction, independent
 * analysis-data barrier (locked to the actual prediction only on the
 * single-side Confirmation panel, which by definition displays the
 * purchased barrier's own distribution), live percentage and live
 * sample/freshness status — rendered in the original section markup. */
const OuaHistogramPanel = ({
    roleLabel,
    roleBadge,
    badgeTone,
    side,
    purchaseBarrier,
    dataBarrier,
    dataLockedToPrediction,
    onPurchaseBarrierChange,
    onDataBarrierChange,
    selection,
    requiredSampleSize,
    marketTag,
    marketStatus,
    editable,
}: {
    roleLabel: string;
    roleBadge: string;
    badgeTone: 'major' | 'confirmation';
    side: OuaSide;
    purchaseBarrier: number;
    dataBarrier: number;
    /** Confirmation semantics: the panel's data IS the actual purchase
     * prediction (no independent data barrier). */
    dataLockedToPrediction: boolean;
    onPurchaseBarrierChange: (barrier: number) => void;
    onDataBarrierChange: (barrier: number) => void;
    selection: OuaActiveSelection;
    requiredSampleSize: number;
    marketTag: string | null;
    marketStatus: 'live' | 'warming' | 'watch-only' | 'none';
    editable: boolean;
}) => {
    const accent = ouaAccentFor(side);
    const counts = selection?.snapshot.counts ?? null;
    const sampleSize = selection?.snapshot.sampleSize ?? 0;
    const effectiveDataBarrier = dataLockedToPrediction
        ? side === 'over'
            ? clampOuaOverBarrier(purchaseBarrier)
            : clampOuaUnderBarrier(purchaseBarrier)
        : side === 'over'
            ? clampOuaOverBarrier(dataBarrier)
            : clampOuaUnderBarrier(dataBarrier);
    const bars = counts && counts.length === 10 ? buildOverUnderBars(counts, effectiveDataBarrier) : null;
    const liveValue = bars ? (side === 'over' ? bars.bars[0].percentage : bars.bars[1].percentage) : null;
    const sideName = side === 'over' ? 'Over' : 'Under';
    const statusText =
        marketStatus === 'live'
            ? 'LIVE'
            : marketStatus === 'warming'
                ? 'WARMING UP'
                : marketStatus === 'watch-only'
                    ? 'WATCH-ONLY'
                    : 'NO MARKET';
    return (
        <div className={classNames('dtl__histogram-dual-section', 'dtl__histogram-dual-section--major', 'dtl__oua-panel', {
            'dtl__oua-panel--confirmation': badgeTone === 'confirmation',
            'dtl__oua-side--disabled': !editable,
        })}
        style={badgeTone === 'major' ? { borderColor: accent, background: `${accent}14` } : undefined}
        >
            <div className='dtl__histogram-section-title'>
                <span className='dtl__oua-panel-role' style={{ color: accent }}>{roleLabel}</span>
                <span
                    className={classNames('dtl__histogram-role-badge', badgeTone === 'major' ? 'dtl__histogram-role-badge--major' : 'dtl__oua-role-badge--confirmation')}
                    style={
                        badgeTone === 'major'
                            ? { color: accent, borderColor: `${accent}66`, background: `${accent}1a` }
                            : { color: OU_CONFIRMATION_COLOR, borderColor: `${OU_CONFIRMATION_COLOR}66`, background: `${OU_CONFIRMATION_COLOR}1a` }
                    }
                >
                    {roleBadge}
                </span>
            </div>
            <div className='dtl__oua-panel-prediction'>
                <span className='dtl__oua-panel-predicting' style={{ color: accent }}>
                    {`Predicting ${sideName} ${side === 'over' ? clampOuaOverBarrier(purchaseBarrier) : clampOuaUnderBarrier(purchaseBarrier)}`}
                </span>
                <span className='dtl__oua-panel-sep' aria-hidden='true'>|</span>
                <span className='dtl__oua-panel-dataline'>
                    {dataLockedToPrediction
                        ? `Actual ${sideName} ${side === 'over' ? clampOuaOverBarrier(purchaseBarrier) : clampOuaUnderBarrier(purchaseBarrier)} data`
                        : `Analyzing ${sideName} ${effectiveDataBarrier} data`}
                </span>
                {marketTag && (
                    <>
                        <span className='dtl__oua-panel-sep' aria-hidden='true'>|</span>
                        <span className='dtl__oua-market-tag' title={marketTag}>{`Market: ${marketTag}`}</span>
                    </>
                )}
            </div>
            <div className='dtl__oua-histogram-controls'>
                <span className='dtl__oua-control'>
                    <span className='dtl__oua-control-label'>Purchase prediction</span>
                    <BarrierSelect
                        value={{ direction: side, barrier: side === 'over' ? clampOuaOverBarrier(purchaseBarrier) : clampOuaUnderBarrier(purchaseBarrier) }}
                        onChange={selection => onPurchaseBarrierChange(selection.barrier)}
                        wrapClassName='dtl__histogram-major-select-wrap'
                        selectClassName='dtl__histogram-major-select'
                        chevronClassName='dtl__histogram-major-select-chevron'
                        ariaLabel={`${roleLabel} purchase prediction`}
                        directions={[side]}
                    />
                </span>
                <span className='dtl__oua-control'>
                    <span className='dtl__oua-control-label'>{dataLockedToPrediction ? 'Data (follows prediction)' : 'Data barrier'}</span>
                    <BarrierSelect
                        value={{ direction: side, barrier: effectiveDataBarrier }}
                        onChange={selection => onDataBarrierChange(selection.barrier)}
                        wrapClassName='dtl__histogram-major-select-wrap'
                        selectClassName='dtl__histogram-major-select'
                        chevronClassName='dtl__histogram-major-select-chevron'
                        ariaLabel={`${roleLabel} data barrier`}
                        directions={[side]}
                    />
                </span>
                <div className='dtl__oua-live-value'>
                    <Text size='xxs' color='less-prominent'>{`${sideName} ${effectiveDataBarrier} data`}</Text>
                    <Text size='s' weight='bold' style={{ color: accent }}>{liveValue === null ? '–' : `${liveValue.toFixed(2)}%`}</Text>
                </div>
            </div>
            {bars ? (
                <DistributionHistogram
                    bars={bars.bars}
                    chartLabel={`${roleLabel} ${sideName} ${effectiveDataBarrier} over versus under versus equal distribution histogram`}
                />
            ) : (
                <div className='dtl__empty'>
                    <Text size='xs' color='less-prominent'>
                        {selection ? `Warming up — ${sampleSize} of ${requiredSampleSize} ticks sampled.` : 'No market assigned yet — the scanner will arm one.'}
                    </Text>
                </div>
            )}
            <div className='dtl__oua-panel-meta'>
                <span>{`${sampleSize} of ${requiredSampleSize} ticks sampled`}</span>
                <span className={classNames('dtl__oua-panel-status', {
                    'dtl__oua-panel-status--live': marketStatus === 'live',
                    'dtl__oua-panel-status--watch': marketStatus === 'watch-only',
                })}>
                    {statusText}
                </span>
            </div>
        </div>
    );
};

/** Per-side signal status row for the Automation card. */
const OuaSignalRow = ({
    side,
    status,
    enabled,
}: {
    side: OuaSide;
    status: OuaSignalStatus | null;
    enabled: boolean;
}) => (
    <div className={classNames('dtl__oua-signal-row', { 'dtl__oua-signal-row--disabled': !enabled })}>
        <span className='dtl__oua-signal-side'>{side === 'under' ? 'Under' : 'Over'}</span>
        <span className='dtl__oua-signal-phase'>{status ? describeOuaPhase(status.phase) : 'Not monitored'}</span>
        <span className='dtl__oua-signal-values'>
            {status?.primaryPercent !== null && status?.primaryPercent !== undefined
                ? `${status.primaryPercent.toFixed(2)}%`
                : '–'}
            {' vs '}
            {status?.oppositePercent !== null && status?.oppositePercent !== undefined
                ? `${status.oppositePercent.toFixed(2)}%`
                : '–'}
        </span>
        {status && status.declines > 0 && (
            <span className='dtl__oua-signal-declines'>{`Retest declines: ${status.declines}`}</span>
        )}
        <span className='dtl__oua-signal-reason'>{status?.reason ?? (enabled ? 'Waiting for the scanner' : 'Side disabled — enable Both or select this side')}</span>
    </div>
);

export const OverUnderAutomationWorkspace = ({
    config,
    onConfigChange,
    tickCount,
    activeSelections,
    signalStatus,
    runtime,
    scannerResults,
    scannerStatus,
    disconnected,
    isRunning,
    wrapCard,
}: {
    config: ContractTypeConfig;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    tickCount: number;
    activeSelections: OuaActiveSelections;
    signalStatus: { over: OuaSignalStatus | null; under: OuaSignalStatus | null };
    runtime: OuaAutomationRuntime;
    scannerResults: OuaScannerResult[];
    scannerStatus: 'idle' | 'loading' | 'scanning';
    disconnected: boolean;
    isRunning: boolean;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
}) => {
    const wrap = (node: React.ReactNode, slot: string) => (wrapCard ? wrapCard(node, slot) : node);
    const bothEnabled = config.ouAutomationBothEnabled;
    const singleSide: OuaSide = config.prediction === 'under' ? 'under' : 'over';

    // Single authoritative per-side purchase predictions (the tool's own
    // namespace — defaults Over 3 / Under 6, always editable here and on
    // the histogram panels; the original Over/Under tool's Barrier
    // controls are never touched).
    const overPurchaseBarrier = clampOuaOverBarrier(config.ouAutomationOverPrediction);
    const underPurchaseBarrier = clampOuaUnderBarrier(config.ouAutomationUnderPrediction);
    const overDataBarrier = clampOuaOverBarrier(config.ouAutomationOverDataBarrier);
    const underDataBarrier = clampOuaUnderBarrier(config.ouAutomationUnderDataBarrier);

    const requiredSampleSize = Math.max(1, Math.round(tickCount));
    const strategyHint = describeOuaStrategy({
        bothEnabled,
        overPrediction: overPurchaseBarrier,
        underPrediction: underPurchaseBarrier,
        overDataBarrier,
        underDataBarrier,
        threshold: config.ouAutomationThreshold,
        tolerancePercent: config.ouAutomationEqualityTolerance,
        singleSide,
    });

    // ── Panel wiring (mode-dependent — master prompt §3 mapping table) ──
    const overSelection = activeSelections.over;
    const underSelection = activeSelections.under;
    const activeSideSelection = singleSide === 'over' ? overSelection : underSelection;
    const distributionSelection = bothEnabled ? overSelection : activeSideSelection;
    const distributionSnapshot = distributionSelection?.snapshot ?? null;

    const panelMarketStatus = (selection: OuaActiveSelection, watchOnly: boolean): 'live' | 'warming' | 'watch-only' | 'none' => {
        if (!selection) return 'none';
        if (watchOnly) return 'watch-only';
        return selection.snapshot.ready ? 'live' : 'warming';
    };

    const distributionStatusText = disconnected
        ? 'Disconnected — waiting for the connection to recover…'
        : scannerStatus === 'idle'
            ? 'Scanner off — turn on Scan Eligible Markets to stream a market.'
            : scannerStatus === 'loading'
                ? 'Loading market histories…'
                : distributionSelection
                    ? `Warming up — ${distributionSelection.snapshot.sampleSize} of ${requiredSampleSize} ticks sampled.`
                    : 'Waiting for the scanner to arm a market…';

    const distributionSubtitle = distributionSelection
        ? `${distributionSelection.displayName} · ${distributionSelection.snapshot.sampleSize} of ${requiredSampleSize} ticks`
            + (bothEnabled && underSelection && underSelection.symbol !== distributionSelection.symbol
                ? ` · Under market: ${underSelection.displayName}`
                : '')
        : 'No active market yet';

    const scannerSubtitle = scannerStatus === 'loading'
        ? 'Loading market histories'
        : scannerStatus === 'scanning'
            ? `${scannerResults.filter(result => result.qualifies).length} eligible of ${scannerResults.length} scanned`
            : 'Scanner off';

    const sideResult = (side: OuaSide): OuaScannerResult | null => {
        const symbol = runtime.sides[side].marketSymbol;
        return symbol ? scannerResults.find(result => result.symbol === symbol) ?? null : null;
    };

    return (
        <HintsBehindQuestion>
            {wrap(
                <CollapsibleCard
                    title='Over/Under Automation Trading'
                    subtitle={bothEnabled ? 'Both sides — buy Over & Under independently' : `Single side — hunting ${singleSide === 'over' ? 'Over' : 'Under'} signals`}
                    className='dtl__oua-primary'
                >
                    <div className='dtl__config'>
                        <div className='dtl__config-field'>
                            <Text size='xs' color='less-prominent'>Signal Side</Text>
                            <div className='dtl__prediction-group'>
                                <button
                                    type='button'
                                    className={classNames('dtl__prediction-btn', {
                                        'dtl__prediction-btn--active': !bothEnabled && singleSide === 'over',
                                        'dtl__prediction-btn--locked': bothEnabled,
                                    })}
                                    style={!bothEnabled && singleSide === 'over' ? { borderColor: '#818cf8', backgroundColor: '#818cf822', color: '#818cf8' } : undefined}
                                    disabled={bothEnabled || isRunning}
                                    aria-disabled={bothEnabled || isRunning}
                                    title={bothEnabled ? 'Both is ON — each side keeps its own market and signal. Turn Both off to hunt a single side.' : undefined}
                                    onClick={() => onConfigChange({ prediction: 'over' })}
                                >
                                    Over
                                </button>
                                <button
                                    type='button'
                                    className={classNames('dtl__prediction-btn', {
                                        'dtl__prediction-btn--active': !bothEnabled && singleSide === 'under',
                                        'dtl__prediction-btn--locked': bothEnabled,
                                    })}
                                    style={!bothEnabled && singleSide === 'under' ? { borderColor: '#f59e0b', backgroundColor: '#f59e0b22', color: '#f59e0b' } : undefined}
                                    disabled={bothEnabled || isRunning}
                                    aria-disabled={bothEnabled || isRunning}
                                    title={bothEnabled ? 'Both is ON — each side keeps its own market and signal. Turn Both off to hunt a single side.' : undefined}
                                    onClick={() => onConfigChange({ prediction: 'under' })}
                                >
                                    Under
                                </button>
                            </div>
                            {bothEnabled && (
                                <Text size='xxs' color='less-prominent'>Faded while Both is ON — your single-side choice is kept.</Text>
                            )}
                        </div>
                        <div className='dtl__config-field dtl__config-field--settlement-sounds'>
                            <div className='dtl__settlement-sound-copy'>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='less-prominent'>Both</Text>
                                    <QuestionHint
                                        label='Both'
                                        text='Monitor Over AND Under independently — each side keeps its OWN market assignment (the same symbol or two different symbols), its own signal and its own stake progression. Both sides may purchase on their own qualifying markets, subject to the shared risk limits; only a shared market&apos;s same tick is resolved to the stronger side. Default OFF.'
                                    />
                                </span>
                            </div>
                            <ToggleSwitch
                                id='dtl-oua-both'
                                name='Both'
                                is_enabled={bothEnabled}
                                handleToggle={() => onConfigChange({ ouAutomationBothEnabled: !bothEnabled })}
                            />
                        </div>
                        {bothEnabled ? (
                            <>
                                <div className='dtl__config-field'>
                                    <NumberField
                                        label='Over Prediction'
                                        hint='The barrier the bot BUYS for the Over side while Both is ON (default 3). The Over panel of the histogram edits the same value — one source of truth.'
                                        value={config.ouAutomationOverPrediction}
                                        onChange={value => onConfigChange({ ouAutomationOverPrediction: clampOuaOverBarrier(value) })}
                                        min={0}
                                        max={8}
                                        step={1}
                                    />
                                </div>
                                <div className='dtl__config-field'>
                                    <NumberField
                                        label='Under Prediction'
                                        hint='The barrier the bot BUYS for the Under side while Both is ON (default 6). The Under panel of the histogram edits the same value — one source of truth.'
                                        value={config.ouAutomationUnderPrediction}
                                        onChange={value => onConfigChange({ ouAutomationUnderPrediction: clampOuaUnderBarrier(value) })}
                                        min={1}
                                        max={9}
                                        step={1}
                                    />
                                </div>
                            </>
                        ) : (
                            <div className='dtl__config-field'>
                                <NumberField
                                    label={`${singleSide === 'over' ? 'Over' : 'Under'} Prediction`}
                                    hint={`The barrier the bot BUYS on the ${singleSide === 'over' ? 'Over' : 'Under'} side (default ${singleSide === 'over' ? '3' : '6'}). The histogram panels edit the same value — one source of truth.`}
                                    value={singleSide === 'over' ? config.ouAutomationOverPrediction : config.ouAutomationUnderPrediction}
                                    onChange={value => onConfigChange(
                                        singleSide === 'over'
                                            ? { ouAutomationOverPrediction: clampOuaOverBarrier(value) }
                                            : { ouAutomationUnderPrediction: clampOuaUnderBarrier(value) },
                                    )}
                                    min={singleSide === 'over' ? 0 : 1}
                                    max={singleSide === 'over' ? 8 : 9}
                                    step={1}
                                />
                            </div>
                        )}
                        <div className='dtl__config-field dtl__config-field--settlement-sounds'>
                            <div className='dtl__settlement-sound-copy'>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='less-prominent'>Scan Eligible Markets</Text>
                                    <QuestionHint
                                        label='Scan Eligible Markets'
                                        text='While ON, the tool continuously samples your selected market categories, ranks eligible markets and arms a qualifying one per side when a side&apos;s market stops qualifying. Each side&apos;s market stays sticky while it qualifies for that side.'
                                    />
                                </span>
                            </div>
                            <ToggleSwitch
                                id='dtl-oua-scanner'
                                name='Scan eligible markets'
                                is_enabled={config.ouAutomationScannerEnabled}
                                handleToggle={() => onConfigChange({ ouAutomationScannerEnabled: !config.ouAutomationScannerEnabled })}
                            />
                        </div>
                    </div>
                </CollapsibleCard>,
                'main')}

            {wrap(
                <CollapsibleCard title='Live Digit Distribution' subtitle={distributionSubtitle} bodyClassName='dtl__collapsible-card-body--digit-cycle'>
                    <OuaDigitCycle
                        snapshot={distributionSnapshot}
                        lastDigit={distributionSelection?.lastDigit ?? null}
                        statusText={distributionStatusText}
                    />
                </CollapsibleCard>,
                'digit_distribution')}

            {wrap(
                <CollapsibleCard
                    title='Over/Under Histogram'
                    subtitle={
                        bothEnabled
                            ? `Over Major: buy Over ${overPurchaseBarrier} on Over ${overDataBarrier} data · Under Major: buy Under ${underPurchaseBarrier} on Under ${underDataBarrier} data`
                            : `Major: buy ${singleSide === 'over' ? 'Over' : 'Under'} ${singleSide === 'over' ? overPurchaseBarrier : underPurchaseBarrier} on ${singleSide === 'over' ? `Over ${overDataBarrier}` : `Under ${underDataBarrier}`} data · Confirmation: actual ${singleSide === 'over' ? 'Over' : 'Under'} ${singleSide === 'over' ? overPurchaseBarrier : underPurchaseBarrier} data`
                    }
                    persistenceKey='digit_trading_lab_histogram_open.over_under_automation'
                >
                    <div className='dtl__histogram-dual'>
                        {bothEnabled ? (
                            <>
                                <OuaHistogramPanel
                                    roleLabel='Over — Major Histogram'
                                    roleBadge='MAJOR'
                                    badgeTone='major'
                                    side='over'
                                    purchaseBarrier={overPurchaseBarrier}
                                    dataBarrier={overDataBarrier}
                                    dataLockedToPrediction={false}
                                    onPurchaseBarrierChange={value => onConfigChange({ ouAutomationOverPrediction: clampOuaOverBarrier(value) })}
                                    onDataBarrierChange={value => onConfigChange({ ouAutomationOverDataBarrier: clampOuaOverBarrier(value) })}
                                    selection={overSelection}
                                    requiredSampleSize={requiredSampleSize}
                                    marketTag={overSelection?.displayName ?? null}
                                    marketStatus={panelMarketStatus(overSelection, runtime.sides.over.watchOnly)}
                                    editable
                                />
                                <OuaHistogramPanel
                                    roleLabel='Under — Major Histogram'
                                    roleBadge='MAJOR'
                                    badgeTone='major'
                                    side='under'
                                    purchaseBarrier={underPurchaseBarrier}
                                    dataBarrier={underDataBarrier}
                                    dataLockedToPrediction={false}
                                    onPurchaseBarrierChange={value => onConfigChange({ ouAutomationUnderPrediction: clampOuaUnderBarrier(value) })}
                                    onDataBarrierChange={value => onConfigChange({ ouAutomationUnderDataBarrier: clampOuaUnderBarrier(value) })}
                                    selection={underSelection}
                                    requiredSampleSize={requiredSampleSize}
                                    marketTag={underSelection?.displayName ?? null}
                                    marketStatus={panelMarketStatus(underSelection, runtime.sides.under.watchOnly)}
                                    editable
                                />
                            </>
                        ) : singleSide === 'over' ? (
                            <>
                                <OuaHistogramPanel
                                    roleLabel='Major Histogram'
                                    roleBadge='MAJOR'
                                    badgeTone='major'
                                    side='over'
                                    purchaseBarrier={overPurchaseBarrier}
                                    dataBarrier={overDataBarrier}
                                    dataLockedToPrediction={false}
                                    onPurchaseBarrierChange={value => onConfigChange({ ouAutomationOverPrediction: clampOuaOverBarrier(value) })}
                                    onDataBarrierChange={value => onConfigChange({ ouAutomationOverDataBarrier: clampOuaOverBarrier(value) })}
                                    selection={overSelection}
                                    requiredSampleSize={requiredSampleSize}
                                    marketTag={overSelection?.displayName ?? null}
                                    marketStatus={panelMarketStatus(overSelection, runtime.sides.over.watchOnly)}
                                    editable
                                />
                                <OuaHistogramPanel
                                    roleLabel='Confirmation Histogram'
                                    roleBadge='CONFIRMATION'
                                    badgeTone='confirmation'
                                    side='over'
                                    purchaseBarrier={overPurchaseBarrier}
                                    dataBarrier={overPurchaseBarrier}
                                    dataLockedToPrediction
                                    onPurchaseBarrierChange={value => onConfigChange({ ouAutomationOverPrediction: clampOuaOverBarrier(value) })}
                                    onDataBarrierChange={() => undefined}
                                    selection={overSelection}
                                    requiredSampleSize={requiredSampleSize}
                                    marketTag={overSelection?.displayName ?? null}
                                    marketStatus={panelMarketStatus(overSelection, runtime.sides.over.watchOnly)}
                                    editable
                                />
                            </>
                        ) : (
                            <>
                                <OuaHistogramPanel
                                    roleLabel='Major Histogram'
                                    roleBadge='MAJOR'
                                    badgeTone='major'
                                    side='under'
                                    purchaseBarrier={underPurchaseBarrier}
                                    dataBarrier={underDataBarrier}
                                    dataLockedToPrediction={false}
                                    onPurchaseBarrierChange={value => onConfigChange({ ouAutomationUnderPrediction: clampOuaUnderBarrier(value) })}
                                    onDataBarrierChange={value => onConfigChange({ ouAutomationUnderDataBarrier: clampOuaUnderBarrier(value) })}
                                    selection={underSelection}
                                    requiredSampleSize={requiredSampleSize}
                                    marketTag={underSelection?.displayName ?? null}
                                    marketStatus={panelMarketStatus(underSelection, runtime.sides.under.watchOnly)}
                                    editable
                                />
                                <OuaHistogramPanel
                                    roleLabel='Confirmation Histogram'
                                    roleBadge='CONFIRMATION'
                                    badgeTone='confirmation'
                                    side='under'
                                    purchaseBarrier={underPurchaseBarrier}
                                    dataBarrier={underPurchaseBarrier}
                                    dataLockedToPrediction
                                    onPurchaseBarrierChange={value => onConfigChange({ ouAutomationUnderPrediction: clampOuaUnderBarrier(value) })}
                                    onDataBarrierChange={() => undefined}
                                    selection={underSelection}
                                    requiredSampleSize={requiredSampleSize}
                                    marketTag={underSelection?.displayName ?? null}
                                    marketStatus={panelMarketStatus(underSelection, runtime.sides.under.watchOnly)}
                                    editable
                                />
                            </>
                        )}
                    </div>
                    <div className='dtl__histogram-mirror-footer'>
                        {bothEnabled
                            ? 'Both panels are full majors on their OWN markets — the Over and Under assignments may be the same symbol or two different symbols. Predictions and data barriers are editable per side (one source of truth with the trading card).'
                            : `Single-side mode: the Major panel analyses the ${singleSide === 'over' ? `Over ${overDataBarrier}` : `Under ${underDataBarrier}`} data series (independently editable) while the Confirmation panel always displays the ACTUAL purchase prediction's distribution — visual confirmation, never an extra trade trigger. Enable Both for two independent majors with their own markets.`}
                    </div>
                </CollapsibleCard>,
                'histogram')}

            {wrap(
                <CollapsibleCard
                    title='Automation'
                    subtitle={`${runtime.running ? 'Running' : 'Stopped'} · Over: ${runtime.sides.over.marketDisplayName ?? 'no market'}${bothEnabled ? ` · Under: ${runtime.sides.under.marketDisplayName ?? 'no market'}` : ''}`}
                    defaultOpen={false}
                    persistenceKey='digit_trading_lab_oua_automation_open'
                >
                    <div className='dtl__oua-automation'>
                        <div className='dtl__oua-automation-strategy'>
                            <span className='dtl__mm-labelrow'>
                                <Text size='xs' color='prominent'>Strategy</Text>
                                <QuestionHint label='Automation strategy' text={strategyHint} />
                            </span>
                        </div>
                        <div className='dtl__oua-controls'>
                            <NumberField
                                label='Distribution Threshold (%)'
                                hint='A losing digit qualifies only STRICTLY below this value. Default 9.8 — a digit at exactly 9.8 fails. Applies to this tool only.'
                                value={config.ouAutomationThreshold}
                                onChange={value => onConfigChange({ ouAutomationThreshold: Math.min(OUA_THRESHOLD_MAX, Math.max(OUA_THRESHOLD_MIN, value)) })}
                                min={OUA_THRESHOLD_MIN}
                                max={OUA_THRESHOLD_MAX}
                                step={0.1}
                                suffix='%'
                            />
                            <NumberField
                                label='Equality Tolerance (pp)'
                                hint='How close the two data histograms must be to count as equal, in percentage points. Default 0 = exact integer-count equality (both series share one sample).'
                                value={config.ouAutomationEqualityTolerance}
                                onChange={value => onConfigChange({ ouAutomationEqualityTolerance: Math.min(OUA_EQUALITY_TOLERANCE_MAX, Math.max(OUA_EQUALITY_TOLERANCE_MIN, value)) })}
                                min={OUA_EQUALITY_TOLERANCE_MIN}
                                max={OUA_EQUALITY_TOLERANCE_MAX}
                                step={0.05}
                                suffix='pp'
                            />
                        </div>
                        <div className='dtl__oua-gates'>
                            {(['over', 'under'] as OuaSide[]).map(side => {
                                const sideRuntime = runtime.sides[side];
                                const enabled = bothEnabled || side === singleSide;
                                const result = sideResult(side);
                                const qualification = side === 'over' ? result?.over ?? null : result?.under ?? null;
                                const purchaseBarrier = side === 'over' ? overPurchaseBarrier : underPurchaseBarrier;
                                return (
                                    <div key={side} className={classNames('dtl__oua-gate', { 'dtl__oua-gate--disabled': !enabled })}>
                                        <span className='dtl__oua-gate-heading' style={{ color: ouaAccentFor(side) }}>
                                            {`${side === 'over' ? 'Over' : 'Under'} gate — buy ${side === 'over' ? `Over ${purchaseBarrier}` : `Under ${purchaseBarrier}`}`}
                                        </span>
                                        <span className='dtl__oua-gate-market'>
                                            {sideRuntime.marketDisplayName
                                                ? `${sideRuntime.marketDisplayName}${sideRuntime.watchOnly ? ' (watch-only)' : ''}`
                                                : 'No market assigned'}
                                        </span>
                                        {qualification ? (
                                            <>
                                                <span className='dtl__oua-gate-digits'>
                                                    {qualification.digits.map((digit, index) => (
                                                        <span key={digit} className={classNames('dtl__oua-gate-digit', {
                                                            'dtl__oua-gate-digit--pass': qualification.digitPercentages[index] < config.ouAutomationThreshold,
                                                        })}>
                                                            {`${digit}: ${qualification.digitPercentages[index].toFixed(2)}%`}
                                                        </span>
                                                    ))}
                                                    {qualification.bonusDigit !== null && (
                                                        <span className={classNames('dtl__oua-gate-digit', 'dtl__oua-gate-digit--bonus', { 'dtl__oua-gate-digit--pass': qualification.bonus })}>
                                                            {`${qualification.bonusDigit}: ${qualification.bonusPercentage.toFixed(2)}% (bonus)`}
                                                        </span>
                                                    )}
                                                </span>
                                                <span className='dtl__oua-gate-verdict'>
                                                    {qualification.qualified ? 'PASS — each digit strictly below threshold' : 'FAIL — waiting for eligible digits'}
                                                </span>
                                            </>
                                        ) : (
                                            <span className='dtl__oua-gate-verdict'>
                                                {sideRuntime.marketSymbol ? 'Waiting for the market&apos;s sample…' : 'Waiting for the scanner to assign a market…'}
                                            </span>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <div className='dtl__oua-signals'>
                            <OuaSignalRow side='over' status={signalStatus.over} enabled={bothEnabled || singleSide === 'over'} />
                            <OuaSignalRow side='under' status={signalStatus.under} enabled={bothEnabled || singleSide === 'under'} />
                        </div>
                        <div className='dtl__oua-safeguards'>
                            {(['over', 'under'] as OuaSide[]).map(side => {
                                const sideRuntime = runtime.sides[side];
                                if (!sideRuntime.enabled) return null;
                                return (
                                    <span key={side}>
                                        <Text size='xxs' color='less-prominent'>{`${side === 'over' ? 'Over' : 'Under'} market:`}</Text>
                                        {' '}{sideRuntime.marketDisplayName ?? '—'}
                                        {sideRuntime.watchOnly ? ' (watch-only — execution blocked)' : ''}
                                        {sideRuntime.nextStake !== null ? ` · next stake ${sideRuntime.nextStake.toFixed(2)}` : ''}
                                        {sideRuntime.lastTickAt ? ` · last tick ${new Date(sideRuntime.lastTickAt).toLocaleTimeString()}` : ''}
                                    </span>
                                );
                            })}
                            <span><Text size='xxs' color='less-prominent'>Both:</Text> {bothEnabled ? 'ON' : 'OFF'}</span>
                            <span><Text size='xxs' color='less-prominent'>In-flight:</Text> {runtime.inFlight || runtime.waitingSettlement ? 'Yes' : 'No'}</span>
                            <span><Text size='xxs' color='less-prominent'>Scanner:</Text> {scannerSubtitle}</span>
                            {disconnected && <span className='dtl__oua-error'>Disconnected — the scanner resubscribes automatically on reconnect.</span>}
                            {runtime.configError && <span className='dtl__oua-error'>{runtime.configError}</span>}
                            {runtime.lastReason && <span className='dtl__oua-lastreason'><Text size='xxs' color='less-prominent'>Last decision:</Text> {runtime.lastReason}</span>}
                        </div>
                    </div>
                </CollapsibleCard>,
                'automation')}
        </HintsBehindQuestion>
    );
};

export default OverUnderAutomationWorkspace;
