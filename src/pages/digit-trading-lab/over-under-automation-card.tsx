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
// Card sequence (the user's specified order):
//   main              — Over/Under signal side + Both toggle + the two
//                       Both-mode purchase predictions (replaces the
//                       original tool's Entry Point control).
//   digit_distribution— Live digit circles 0–9 with live percentages of
//                       the ACTIVE market's rolling sample. The two
//                       auxiliary combined metrics ("Consistently
//                       Gaining" / "Maintaining Distribution") are
//                       intentionally NOT part of this new tool.
//   histogram         — Over/Under Histogram with TWO equally capable
//                       sides: left Over, right Under, each with its own
//                       purchase prediction + independent data barrier
//                       and live values from ONE shared sample.
//   automation        — the strategy control + live debug surface
//                       (collapsed by default, directly below the
//                       histogram and above Start/Stop).
//   start_stop / trade_settings / auto_market_monitor are rendered by the
//   lab around this workspace (TradingPanel 'start-control' fragment and
//   the reused Auto Market Monitor card).
// ═══════════════════════════════════════════════════════════════════════

import React, { useMemo } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';
import Text from '@/components/shared_ui/text';
import ToggleSwitch from '@/components/shared_ui/toggle-switch/toggle-switch';
import CollapsibleCard from './collapsible-card';
import {
    buildOverUnderBars,
    DistributionHistogram,
} from './distribution-histogram-card';
import { DropdownField, HintsBehindQuestion, NumberField, QuestionHint } from './form-fields';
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

export type OuaAutomationRuntime = {
    running: boolean;
    /** No eligible market — the active market stays subscribed watch-only. */
    watchOnly: boolean;
    switching: boolean;
    scannerStatus: 'idle' | 'loading' | 'scanning';
    lastTickAt: number | null;
    inFlight: boolean;
    waitingSettlement: boolean;
    lastReason: string | null;
    armedSymbol: string | null;
    armedDisplayName: string | null;
    configError: string | null;
};

export type OuaActiveSelection = {
    symbol: string;
    displayName: string;
    snapshot: OuaDistributionSnapshot;
    lastDigit: number | null;
    recentDigits: number[];
} | null;

const OU_OVER_BAR_COLOR = '#818cf8';
const OU_UNDER_BAR_COLOR = '#f59e0b';

const OVER_BARRIER_OPTIONS = Array.from({ length: 9 }, (_, index) => index) // 0–8
    .map(barrier => ({ value: String(barrier), label: `Over ${barrier}` }));
const UNDER_BARRIER_OPTIONS = Array.from({ length: 9 }, (_, index) => index + 1) // 1–9
    .map(barrier => ({ value: String(barrier), label: `Under ${barrier}` }));

/** Compact digit-circle grid — the same visual language as the other lab
 * tools' Live Digit Distribution cards (rank colouring + latest-tick
 * pointer), WITHOUT the auxiliary combined-metric boxes. */
const OuaDigitCircles = ({
    snapshot,
    lastDigit,
}: {
    snapshot: OuaDistributionSnapshot | null;
    lastDigit: number | null;
}) => {
    if (!snapshot || snapshot.sampleSize <= 0) {
        return (
            <div className='dtl__empty'>
                <Text size='xs' color='less-prominent'>Waiting for market data...</Text>
            </div>
        );
    }
    const ranked = new Map<number, number>();
    snapshot.percentages
        .map((percentage, digit) => ({ digit, percentage }))
        .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
        .forEach((item, index) => ranked.set(item.digit, index + 1));
    return (
        <div className='dtl__matches-digit-grid'>
            {snapshot.percentages.map((percentage, digit) => (
                <div key={digit} className='dtl__matches-digit-cell'>
                    {lastDigit === digit && (
                        <Icon
                            key={`latest-${snapshot.revision}`}
                            icon='IcChevronDown'
                            className='dtl__matches-digit-pointer'
                            aria-label={`Latest digit ${digit}`}
                        />
                    )}
                    <div
                        className={classNames(
                            'dtl__matches-digit',
                            `dtl__matches-digit--rank-${ranked.get(digit) || 10}`,
                            { 'dtl__matches-digit--latest': lastDigit === digit },
                        )}
                    >
                        <span className='dtl__matches-digit-value'>{digit}</span>
                        <span className='dtl__matches-digit-percent'>{percentage.toFixed(1)}%</span>
                    </div>
                </div>
            ))}
        </div>
    );
};

/** One side of the dual histogram: purchase prediction + independent data
 * barrier, both editable, with the side's live OVER/UNDER/EQUAL bars
 * computed from the SAME shared sample as the opposite side. */
const OuaHistogramSide = ({
    side,
    purchaseBarrier,
    dataBarrier,
    onPurchaseBarrierChange,
    onDataBarrierChange,
    counts,
    sampleSize,
    editable,
}: {
    side: OuaSide;
    purchaseBarrier: number;
    dataBarrier: number;
    onPurchaseBarrierChange: (barrier: number) => void;
    onDataBarrierChange: (barrier: number) => void;
    counts: number[] | null;
    sampleSize: number;
    editable: boolean;
}) => {
    const accent = side === 'over' ? OU_OVER_BAR_COLOR : OU_UNDER_BAR_COLOR;
    const bars = useMemo(
        () => (counts && counts.length === 10 ? buildOverUnderBars(counts, dataBarrier) : null),
        [counts, dataBarrier],
    );
    const liveValue = bars
        ? side === 'over' ? bars.bars[0].percentage : bars.bars[1].percentage
        : null;
    const dataOptions = side === 'over' ? OVER_BARRIER_OPTIONS : UNDER_BARRIER_OPTIONS;
    return (
        <div className={classNames('dtl__histogram-dual-section', { 'dtl__oua-side--disabled': !editable })}>
            <div className='dtl__histogram-section-title'>
                <span style={{ color: accent }}>{side === 'over' ? 'OVER SIDE' : 'UNDER SIDE'}</span>
                <span
                    className='dtl__histogram-role-badge dtl__histogram-role-badge--major'
                    style={{ color: accent, borderColor: `${accent}66`, background: `${accent}1a` }}
                >
                    {`BUY ${side.toUpperCase()} ${side === 'over' ? clampOuaOverBarrier(purchaseBarrier) : clampOuaUnderBarrier(purchaseBarrier)}`}
                </span>
            </div>
            <div className='dtl__oua-histogram-controls'>
                <DropdownField
                    label='Purchase prediction'
                    value={String(side === 'over' ? clampOuaOverBarrier(purchaseBarrier) : clampOuaUnderBarrier(purchaseBarrier))}
                    options={dataOptions}
                    disabled={!editable}
                    onChange={value => onPurchaseBarrierChange(Number(value))}
                />
                <DropdownField
                    label='Data barrier'
                    value={String(side === 'over' ? clampOuaOverBarrier(dataBarrier) : clampOuaUnderBarrier(dataBarrier))}
                    options={dataOptions}
                    onChange={value => onDataBarrierChange(Number(value))}
                />
                <div className='dtl__oua-live-value'>
                    <Text size='xxs' color='less-prominent'>{side === 'over' ? `OVER ${dataBarrier} data` : `UNDER ${dataBarrier} data`}</Text>
                    <Text size='s' weight='bold' style={{ color: accent }}>{liveValue === null ? '–' : `${liveValue.toFixed(2)}%`}</Text>
                </div>
            </div>
            {bars ? (
                <DistributionHistogram
                    bars={bars.bars}
                    chartLabel={`${side === 'over' ? 'Over' : 'Under'} automation side barrier ${dataBarrier} over versus under versus equal distribution histogram`}
                />
            ) : (
                <div className='dtl__empty'>
                    <Text size='xs' color='less-prominent'>Waiting for data...</Text>
                </div>
            )}
            <Text size='xxs' color='less-prominent'>
                {side === 'over'
                    ? `Buys Over ${clampOuaOverBarrier(purchaseBarrier)} — decided by the Over ${clampOuaOverBarrier(dataBarrier)} data series (digits ${clampOuaOverBarrier(dataBarrier) + 1}–9).`
                    : `Buys Under ${clampOuaUnderBarrier(purchaseBarrier)} — decided by the Under ${clampOuaUnderBarrier(dataBarrier)} data series (digits 0–${clampOuaUnderBarrier(dataBarrier) - 1}).`}
                {' '}{`${sampleSize} ticks sampled.`}
            </Text>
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
    barrier,
    barrierMode,
    activeSelection,
    signalStatus,
    runtime,
    scannerResults,
    isRunning,
    wrapCard,
}: {
    config: ContractTypeConfig;
    onConfigChange: (patch: Partial<ContractTypeConfig>) => void;
    tickCount: number;
    /** The lab-level single-side barrier (manual value from the pinned
     * first card — the single source of truth in single-side mode). */
    barrier: number;
    barrierMode: 'manual' | 'ranked';
    activeSelection: OuaActiveSelection;
    signalStatus: { over: OuaSignalStatus | null; under: OuaSignalStatus | null };
    runtime: OuaAutomationRuntime;
    scannerResults: OuaScannerResult[];
    isRunning: boolean;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
}) => {
    const wrap = (node: React.ReactNode, slot: string) => (wrapCard ? wrapCard(node, slot) : node);
    const bothEnabled = config.ouAutomationBothEnabled;
    const singleSide: OuaSide = config.prediction === 'under' ? 'under' : 'over';

    // Single-side purchase prediction: the pinned first card's barrier
    // (manual) — ranked mode resolves live in the lab and arrives via the
    // same `barrier` prop (already rank-resolved by the caller).
    const singleSideBarrier = singleSide === 'over'
        ? clampOuaOverBarrier(barrier)
        : clampOuaUnderBarrier(barrier);

    const overPurchaseBarrier = bothEnabled
        ? clampOuaOverBarrier(config.ouAutomationOverPrediction)
        : singleSide === 'over'
            ? singleSideBarrier
            : clampOuaOverBarrier(config.ouAutomationOverPrediction);
    const underPurchaseBarrier = bothEnabled
        ? clampOuaUnderBarrier(config.ouAutomationUnderPrediction)
        : singleSide === 'under'
            ? singleSideBarrier
            : clampOuaUnderBarrier(config.ouAutomationUnderPrediction);

    const snapshot = activeSelection?.snapshot ?? null;
    const sampleSize = snapshot?.sampleSize ?? 0;
    const requiredSampleSize = Math.max(1, Math.round(tickCount));
    const strategyHint = describeOuaStrategy({
        bothEnabled,
        overPrediction: overPurchaseBarrier,
        underPrediction: underPurchaseBarrier,
        overDataBarrier: config.ouAutomationOverDataBarrier,
        underDataBarrier: config.ouAutomationUnderDataBarrier,
        threshold: config.ouAutomationThreshold,
        tolerancePercent: config.ouAutomationEqualityTolerance,
        singleSide,
    });

    const distributionSubtitle = activeSelection
        ? `${activeSelection.displayName} · ${sampleSize} of ${requiredSampleSize} ticks`
        : 'No active market yet';

    const scannerSubtitle = runtime.scannerStatus === 'loading'
        ? 'Loading market histories'
        : runtime.scannerStatus === 'scanning'
            ? `${scannerResults.filter(result => result.qualifies).length} eligible of ${scannerResults.length} scanned`
            : 'Scanner off';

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
                                    title={bothEnabled ? 'Both is ON — each side is monitored independently. Turn Both off to hunt a single side.' : undefined}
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
                                    title={bothEnabled ? 'Both is ON — each side is monitored independently. Turn Both off to hunt a single side.' : undefined}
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
                                        text='Monitor Over AND Under independently on the eligible market and execute ONLY the side whose complete signal qualifies. Never two opposing orders on one tick. Default OFF.'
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
                        {bothEnabled && (
                            <>
                                <div className='dtl__config-field'>
                                    <NumberField
                                        label='Over Prediction'
                                        hint='The barrier the bot BUYS for the Over side while Both is ON (default 3). Overrides the single-side barrier without erasing it.'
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
                                        hint='The barrier the bot BUYS for the Under side while Both is ON (default 6). Overrides the single-side barrier without erasing it.'
                                        value={config.ouAutomationUnderPrediction}
                                        onChange={value => onConfigChange({ ouAutomationUnderPrediction: clampOuaUnderBarrier(value) })}
                                        min={1}
                                        max={9}
                                        step={1}
                                    />
                                </div>
                            </>
                        )}
                        {!bothEnabled && (
                            <div className='dtl__config-field'>
                                <Text size='xs' color='less-prominent'>Purchase Prediction</Text>
                                <Text size='s' color='prominent'>
                                    {`${singleSide === 'over' ? 'Over' : 'Under'} ${singleSideBarrier}`}
                                    {barrierMode === 'ranked' ? ' (ranked)' : ''}
                                </Text>
                                <Text size='xxs' color='less-prominent'>From the Barrier Mode / Barrier Digit controls on the lab's first card.</Text>
                            </div>
                        )}
                        <div className='dtl__config-field dtl__config-field--settlement-sounds'>
                            <div className='dtl__settlement-sound-copy'>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='less-prominent'>Scan Eligible Markets</Text>
                                    <QuestionHint
                                        label='Scan Eligible Markets'
                                        text='While ON, the tool continuously samples your selected market categories, ranks eligible markets and switches to a qualifying one when the active market stops qualifying. The active market stays sticky while it qualifies.'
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
                    <OuaDigitCircles snapshot={snapshot} lastDigit={activeSelection?.lastDigit ?? null} />
                </CollapsibleCard>,
                'digit_distribution')}

            {wrap(
                <CollapsibleCard
                    title='Over/Under Histogram'
                    subtitle={activeSelection ? `${activeSelection.displayName} · buy Over ${overPurchaseBarrier} on Over ${config.ouAutomationOverDataBarrier} data · buy Under ${underPurchaseBarrier} on Under ${config.ouAutomationUnderDataBarrier} data` : 'No active market yet'}
                    persistenceKey='digit_trading_lab_histogram_open.over_under_automation'
                >
                    <div className='dtl__histogram-dual'>
                        <OuaHistogramSide
                            side='over'
                            purchaseBarrier={overPurchaseBarrier}
                            dataBarrier={config.ouAutomationOverDataBarrier}
                            onPurchaseBarrierChange={value => {
                                if (bothEnabled) onConfigChange({ ouAutomationOverPrediction: clampOuaOverBarrier(value) });
                            }}
                            onDataBarrierChange={value => onConfigChange({ ouAutomationOverDataBarrier: clampOuaOverBarrier(value) })}
                            counts={snapshot?.counts ?? null}
                            sampleSize={sampleSize}
                            editable={bothEnabled}
                        />
                        <OuaHistogramSide
                            side='under'
                            purchaseBarrier={underPurchaseBarrier}
                            dataBarrier={config.ouAutomationUnderDataBarrier}
                            onPurchaseBarrierChange={value => {
                                if (bothEnabled) onConfigChange({ ouAutomationUnderPrediction: clampOuaUnderBarrier(value) });
                            }}
                            onDataBarrierChange={value => onConfigChange({ ouAutomationUnderDataBarrier: clampOuaUnderBarrier(value) })}
                            counts={snapshot?.counts ?? null}
                            sampleSize={sampleSize}
                            editable={bothEnabled}
                        />
                    </div>
                    <div className='dtl__histogram-mirror-footer'>
                        {bothEnabled
                            ? 'Both predictions are editable on their histogram sides and on the trading card — one source of truth. Data barriers stay independent of the purchase predictions.'
                            : `Single-side mode: the ${singleSide === 'over' ? 'Over' : 'Under'} side's prediction follows the first card's Barrier controls; enable Both to edit both sides here.`}
                    </div>
                </CollapsibleCard>,
                'histogram')}

            {wrap(
                <CollapsibleCard
                    title='Automation'
                    subtitle={`${runtime.running ? (runtime.watchOnly ? 'Running — watch-only' : 'Running') : 'Stopped'} · ${runtime.armedDisplayName ?? 'no active market'}`}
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
                                const enabled = bothEnabled || side === singleSide;
                                const result = scannerResults.find(item => item.symbol === runtime.armedSymbol);
                                const qualification = side === 'over' ? result?.over ?? null : result?.under ?? null;
                                return (
                                    <div key={side} className={classNames('dtl__oua-gate', { 'dtl__oua-gate--disabled': !enabled })}>
                                        <span className='dtl__oua-gate-heading' style={{ color: side === 'over' ? OU_OVER_BAR_COLOR : OU_UNDER_BAR_COLOR }}>
                                            {`${side === 'over' ? 'Over' : 'Under'} gate — buy ${side === 'over' ? `Over ${overPurchaseBarrier}` : `Under ${underPurchaseBarrier}`}`}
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
                                            <span className='dtl__oua-gate-verdict'>Waiting for the active market's sample…</span>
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
                            <span><Text size='xxs' color='less-prominent'>Active market:</Text> {runtime.armedDisplayName ?? '—'}</span>
                            <span><Text size='xxs' color='less-prominent'>Sample:</Text> {`${sampleSize} of ${requiredSampleSize} ticks`}</span>
                            <span><Text size='xxs' color='less-prominent'>Last tick:</Text> {runtime.lastTickAt ? new Date(runtime.lastTickAt).toLocaleTimeString() : '—'}</span>
                            <span><Text size='xxs' color='less-prominent'>Both:</Text> {bothEnabled ? 'ON' : 'OFF'}</span>
                            <span><Text size='xxs' color='less-prominent'>In-flight:</Text> {runtime.inFlight || runtime.waitingSettlement ? 'Yes' : 'No'}</span>
                            <span><Text size='xxs' color='less-prominent'>Scanner:</Text> {scannerSubtitle}</span>
                            {runtime.watchOnly && <span className='dtl__oua-watchonly'>Watch-only — no eligible market, execution blocked.</span>}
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
