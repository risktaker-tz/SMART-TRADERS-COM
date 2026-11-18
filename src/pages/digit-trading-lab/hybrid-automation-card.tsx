// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — HYBRID AUTOMATION UI CARDS (blueprint §2/§3/§9)
//
// Two cards, both presentation-only over the controller/engine data:
//   1. `HybridAutomationWorkspace` — the tool's status/execution view:
//      run state (Scanning Differs / Differs Running / Scanning Recovery
//      / Recovery Running / Stopped), current market, contract, barrier,
//      stake, last outcome, P/L, the reason for the next action, the
//      recent trade log, the Hybrid-specific recovery prediction
//      barriers (Over 2 / Under 7 defaults, editable WITHOUT touching
//      the detection ranges) and Reset to Defaults.
//   2. `HybridMonitorCard` — the Live Market Qualification Monitor:
//      every category market ranked qualified → closest-to-qualifying →
//      rest, with the real top-three digits, least-appearing digit,
//      equality pattern, breakout state and honest waiting states.
//      Disabled markets are listed as `Disabled / Not monitored`.
//
// Styling reuses the existing `dtl__ss-*` conventions; the few new
// `dtl__hy-*` rules live at the end of digit-trading-lab.scss.
// ═══════════════════════════════════════════════════════════════════════

import React from 'react';
import classNames from 'classnames';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
import { DropdownField, HintsBehindQuestion, NumberField } from './form-fields';
import type { HybridControllerSnapshot, HybridTradeRecord } from './hybrid-automation-controller';
import {
    clampHybridMinStreak,
    HYBRID_MIN_STREAK_MAX,
    HYBRID_MIN_STREAK_MIN,
    HYBRID_MONITOR_STATUS_LABELS,
    HYBRID_OVER_PREDICTION_MAX,
    HYBRID_OVER_PREDICTION_MIN,
    HYBRID_UNDER_PREDICTION_MAX,
    HYBRID_UNDER_PREDICTION_MIN,
    type HybridBreakoutState,
    type HybridMonitorEntry,
    sortHybridMonitorEntries,
} from './hybrid-automation-engine';

const formatSignedProfit = (profit: number): string => `${profit >= 0 ? '+' : ''}${profit.toFixed(2)}`;

const STATE_BADGE_CLASS: Record<string, string> = {
    Stopped: 'dtl__ss-badge--idle',
    'Scanning Differs': 'dtl__ss-badge--queued',
    'Differs Running': 'dtl__ss-badge--active_trading',
    'Scanning Recovery': 'dtl__ss-badge--active_paused',
    'Recovery Running': 'dtl__ss-badge--active_trading',
};

const recordLabel = (record: HybridTradeRecord): string => {
    if (record.kind === 'differs') return `DIGITDIFF ${record.barrier} (Pattern ${record.pattern ?? '—'})`;
    return `${record.contractType} ${record.barrier}${record.streakLength ? ` · streak ${record.streakLength}` : ''}`;
};

const HybridStateBadge = ({ snapshot }: { snapshot: HybridControllerSnapshot }) => {
    if (!snapshot.running) return <span className='dtl__ss-badge dtl__ss-badge--idle'>STOPPED</span>;
    return (
        <span className={classNames('dtl__ss-badge', STATE_BADGE_CLASS[snapshot.runState] ?? 'dtl__ss-badge--queued')}>
            {snapshot.runState.toUpperCase()}
        </span>
    );
};

const HybridTradeRow = ({ record, currency }: { record: HybridTradeRecord; currency: string }) => (
    <div className='dtl__ss-log-row'>
        <span className='dtl__ss-log-seq'>#{record.seq}</span>
        <span className='dtl__ss-log-main'>
            {recordLabel(record)} · {record.marketName}
        </span>
        <span className='dtl__ss-log-meta'>
            {record.stake.toFixed(2)} {currency} ·{' '}
            {record.outcome === 'PENDING' ? (
                'PENDING'
            ) : (
                <span className={record.outcome === 'WIN' ? 'dtl__hy-win' : 'dtl__hy-loss'}>
                    {record.outcome} {formatSignedProfit(record.profit ?? 0)}
                </span>
            )}
        </span>
    </div>
);

export type HybridAutomationWorkspaceProps = {
    snapshot: HybridControllerSnapshot;
    currency: string;
    overBarrier: number;
    underBarrier: number;
    onOverBarrierChange: (digit: number) => void;
    onUnderBarrierChange: (digit: number) => void;
    onReset: () => void;
    resetBlocked: boolean;
    foldPersistenceKey?: string;
    foldLegacyKeys?: string[];
    foldDefaultOpen?: boolean;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

export const HybridAutomationWorkspace = ({
    snapshot,
    currency,
    overBarrier,
    underBarrier,
    onOverBarrierChange,
    onUnderBarrierChange,
    onReset,
    resetBlocked,
    foldPersistenceKey,
    foldLegacyKeys,
    foldDefaultOpen = false,
    wrapCard,
}: HybridAutomationWorkspaceProps) => {
    const card = (
        <CollapsibleCard
            title='Hybrid Automation'
            subtitle='Least-digit DIGITDIFF with streak-breakout recovery — one qualified trade at a time'
            persistenceKey={foldPersistenceKey}
            legacyKeys={foldLegacyKeys}
            defaultOpen={foldDefaultOpen}
        >
            <div className='dtl__ss-layout'>
                <div className='dtl__ss-section'>
                    <div className='dtl__ss-row'>
                        <HybridStateBadge snapshot={snapshot} />
                        {snapshot.marketSymbol ? (
                            <Text size='xs' color='prominent'>
                                {snapshot.marketName ?? snapshot.marketSymbol}
                            </Text>
                        ) : (
                            <Text size='xs' color='less-prominent'>
                                No market selected — waiting for a qualified signal
                            </Text>
                        )}
                    </div>
                    <div className='dtl__ss-grid'>
                        <div className='dtl__ss-cell'>
                            <Text size='xxs' color='less-prominent'>
                                Current contract
                            </Text>
                            <Text size='xs' color='prominent'>
                                {snapshot.contractType
                                    ? `${snapshot.contractType} ${snapshot.barrier}`
                                    : '— scanning —'}
                            </Text>
                        </div>
                        <div className='dtl__ss-cell'>
                            <Text size='xxs' color='less-prominent'>
                                Stake
                            </Text>
                            <Text size='xs' color='prominent'>
                                {snapshot.stake !== null ? `${snapshot.stake.toFixed(2)} ${currency}` : '—'}
                            </Text>
                        </div>
                        <div className='dtl__ss-cell'>
                            <Text size='xxs' color='less-prominent'>
                                Last outcome
                            </Text>
                            <Text size='xs' color='prominent'>
                                {snapshot.lastResult
                                    ? `${snapshot.lastResult.outcome} ${formatSignedProfit(snapshot.lastResult.profit)}`
                                    : '—'}
                            </Text>
                        </div>
                        <div className='dtl__ss-cell'>
                            <Text size='xxs' color='less-prominent'>
                                Rotation excludes
                            </Text>
                            <Text size='xs' color='prominent'>
                                {snapshot.excludedMarket
                                    ? snapshot.marketName && snapshot.excludedMarket === snapshot.marketSymbol
                                        ? snapshot.marketName
                                        : snapshot.excludedMarket
                                    : '—'}
                            </Text>
                        </div>
                    </div>
                    {snapshot.reason ? (
                        <div className='dtl__hy-reason'>
                            <Text size='xxs' color='less-prominent'>
                                {snapshot.reason}
                            </Text>
                        </div>
                    ) : null}
                </div>
                <div className='dtl__ss-section'>
                    <div className='dtl__hy-barriers'>
                        <DropdownField
                            label='Over barrier'
                            value={String(overBarrier)}
                            options={OVER_PREDICTION_OPTIONS}
                            onChange={value => onOverBarrierChange(Number(value))}
                            disabled={resetBlocked}
                            hint='The DIGITOVER prediction purchased on a qualified Over breakout. Detection adapts: the configured minimum consecutive digits strictly below it, then a breakout strictly above it (9 excluded).'
                        />
                        <DropdownField
                            label='Under barrier'
                            value={String(underBarrier)}
                            options={UNDER_PREDICTION_OPTIONS}
                            onChange={value => onUnderBarrierChange(Number(value))}
                            disabled={resetBlocked}
                            hint='The DIGITUNDER prediction purchased on a qualified Under breakout. Detection adapts: the configured minimum consecutive digits strictly above it, then a breakout strictly below it (0 excluded).'
                        />
                    </div>
                    <div className='dtl__hy-actions'>
                        <button type='button' className='dtl__hy-reset' onClick={onReset} disabled={resetBlocked}>
                            Reset to Defaults
                        </button>
                    </div>
                </div>
                <div className='dtl__ss-section'>
                    <Text size='xxs' color='less-prominent'>
                        Trade log — real settled amounts from the shared journal
                    </Text>
                    <div className='dtl__ss-log'>
                        {snapshot.recent.length ? (
                            snapshot.recent
                                .slice()
                                .reverse()
                                .map(record => <HybridTradeRow key={record.seq} record={record} currency={currency} />)
                        ) : (
                            <Text size='xxs' color='less-prominent'>
                                No trades yet — the log fills as contracts settle.
                            </Text>
                        )}
                    </div>
                </div>
            </div>
        </CollapsibleCard>
    );
    return wrapCard ? wrapCard(card, 'hybrid_status') : card;
};

// ───────────── Live Market Qualification Monitor ─────────────

const BREAKOUT_LABEL: Record<HybridBreakoutState, string> = {
    ready: 'READY',
    in_progress: 'IN PROGRESS',
    absent: 'ABSENT',
};

const BREAKOUT_CLASS: Record<HybridBreakoutState, string> = {
    ready: 'dtl__hy-breakout--ready',
    in_progress: 'dtl__hy-breakout--progress',
    absent: 'dtl__hy-breakout--absent',
};

const PATTERN_LABEL: Record<string, string> = {
    A: 'A — top-two tie',
    B: 'B — three-way tie',
    C: 'C — rank2·rank3 tie',
};

const freshnessLabel = (observedAt: number): string => {
    if (!observedAt) return 'no data yet';
    const ageSeconds = Math.max(0, Math.round((Date.now() - observedAt) / 1000));
    return ageSeconds < 5 ? 'live' : `${ageSeconds}s ago`;
};

const STATUS_BADGE_CLASS: Record<string, string> = {
    qualified: 'dtl__hy-status--qualified',
    near: 'dtl__hy-status--near',
    not_qualified: 'dtl__hy-status--plain',
    insufficient: 'dtl__hy-status--plain',
    disconnected: 'dtl__hy-status--disconnected',
};

/** The market's LIVE last digit. Visually HIGHLIGHTED whenever it
 * matches that market's currently selected entry-trigger digit (its
 * least-appearing digit) — purely visual, never a filter. */
const HybridLiveLastDigit = ({ entry }: { entry: HybridMonitorEntry }) => {
    const hit = entry.lastDigit !== null && entry.leastDigit !== null && entry.lastDigit === entry.leastDigit;
    return (
        <span
            className={classNames('dtl__hy-lastdigit', {
                'dtl__hy-lastdigit--hit': hit,
            })}
            title={
                entry.lastDigit !== null
                    ? hit
                        ? `Live digit ${entry.lastDigit} — matches entry-trigger digit ${entry.leastDigit}`
                        : `Live digit ${entry.lastDigit}`
                    : 'Waiting for the first live tick'
            }
        >
            {entry.lastDigit !== null ? entry.lastDigit : '–'}
        </span>
    );
};

const HybridMonitorRow = ({ entry }: { entry: HybridMonitorEntry }) => (
    <div className={classNames('dtl__hy-monitor-row', { 'dtl__hy-monitor-row--disabled': !entry.enabled })}>
        <div className='dtl__hy-monitor-head'>
            <Text size='xs' color={entry.enabled ? 'prominent' : 'less-prominent'}>
                {entry.displayName}
            </Text>
            <HybridLiveLastDigit entry={entry} />
            {!entry.enabled ? (
                <span className='dtl__ss-badge dtl__ss-badge--idle'>DISABLED / NOT MONITORED</span>
            ) : (
                <>
                    <span className={classNames('dtl__hy-status', STATUS_BADGE_CLASS[entry.status])}>
                        {HYBRID_MONITOR_STATUS_LABELS[entry.status]}
                    </span>
                    <span className='dtl__hy-freshness'>{freshnessLabel(entry.observedAt)}</span>
                </>
            )}
        </div>
        {entry.enabled && entry.ready ? (
            <>
                <div className='dtl__hy-monitor-stats'>
                    {entry.topThree.map((rank, index) => (
                        <span key={rank.digit} className='dtl__hy-stat'>
                            <Text size='xxs' color='less-prominent'>
                                #{index + 1}
                            </Text>
                            <Text size='xs' color='prominent'>
                                {rank.digit} · {rank.percentage.toFixed(1)}%
                            </Text>
                        </span>
                    ))}
                    <span className='dtl__hy-stat'>
                        <Text size='xxs' color='less-prominent'>
                            Least
                        </Text>
                        <Text size='xs' color='prominent'>
                            {entry.leastDigit !== null
                                ? `${entry.leastDigit} · ${entry.leastPercentage.toFixed(1)}%`
                                : '—'}
                        </Text>
                    </span>
                </div>
                <div className='dtl__hy-monitor-meta'>
                    <span className={classNames('dtl__hy-breakout', BREAKOUT_CLASS[entry.breakoutState])}>
                        {BREAKOUT_LABEL[entry.breakoutState]}
                    </span>
                    {entry.pattern ? (
                        <span className='dtl__hy-pattern'>{PATTERN_LABEL[entry.pattern] ?? entry.pattern}</span>
                    ) : null}
                    <span className='dtl__hy-eligibility'>
                        Differs: {entry.differsEligible ? 'eligible' : '—'} · Recovery:{' '}
                        {entry.recoveryEligible ? 'eligible' : '—'}
                        {entry.overStreak > 0 ? ` · over streak ${entry.overStreak}` : ''}
                        {entry.underStreak > 0 ? ` · under streak ${entry.underStreak}` : ''}
                    </span>
                    <span className='dtl__hy-reason-text'>{entry.reason}</span>
                </div>
            </>
        ) : (
            <div className='dtl__hy-monitor-meta'>
                <span className='dtl__hy-reason-text'>{entry.reason}</span>
            </div>
        )}
    </div>
);

export type HybridMonitorCardProps = {
    entries: HybridMonitorEntry[];
    statusText: string;
    emptyMessage: string;
    foldPersistenceKey?: string;
    foldLegacyKeys?: string[];
    foldDefaultOpen?: boolean;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

export const HybridMonitorCard = ({
    entries,
    statusText,
    emptyMessage,
    foldPersistenceKey,
    foldLegacyKeys,
    foldDefaultOpen = false,
    wrapCard,
}: HybridMonitorCardProps) => {
    // Defensive deterministic ordering: qualified markets first, then
    // closest-to-qualifying, then the rest, disabled rows last (blueprint
    // §3). Callers usually pre-sort; the card never trusts that.
    const ordered = React.useMemo(() => sortHybridMonitorEntries(entries), [entries]);
    const card = (
        <CollapsibleCard
            title='Live Market Qualification Monitor'
            subtitle='Parallel per-market digit analysis — qualified markets first, closest-to-qualifying next'
            persistenceKey={foldPersistenceKey}
            legacyKeys={foldLegacyKeys}
            defaultOpen={foldDefaultOpen}
        >
            <div className='dtl__ss-section'>
                <Text size='xxs' color='less-prominent'>
                    {statusText}
                </Text>
                <div className='dtl__hy-monitor'>
                    {ordered.length ? (
                        ordered.map(entry => <HybridMonitorRow key={entry.symbol} entry={entry} />)
                    ) : (
                        <Text size='xxs' color='less-prominent'>
                            {emptyMessage}
                        </Text>
                    )}
                </div>
            </div>
        </CollapsibleCard>
    );
    return wrapCard ? wrapCard(card, 'hybrid_monitor') : card;
};

// ───────────── Prediction Settings (thresholds task §1/§3) ─────────────

const OVER_PREDICTION_OPTIONS = Array.from(
    { length: HYBRID_OVER_PREDICTION_MAX - HYBRID_OVER_PREDICTION_MIN + 1 },
    (_, index) => {
        const digit = HYBRID_OVER_PREDICTION_MIN + index;
        return { value: String(digit), label: `Over ${digit}` };
    }
);

const UNDER_PREDICTION_OPTIONS = Array.from(
    { length: HYBRID_UNDER_PREDICTION_MAX - HYBRID_UNDER_PREDICTION_MIN + 1 },
    (_, index) => {
        const digit = HYBRID_UNDER_PREDICTION_MIN + index;
        return { value: String(digit), label: `Under ${digit}` };
    }
);

export type HybridPredictionSettingsCardProps = {
    overBarrier: number;
    underBarrier: number;
    overMinStreak: number;
    underMinStreak: number;
    onOverBarrierChange: (digit: number) => void;
    onUnderBarrierChange: (digit: number) => void;
    onOverMinStreakChange: (minDigits: number) => void;
    onUnderMinStreakChange: (minDigits: number) => void;
    foldPersistenceKey?: string;
    foldLegacyKeys?: string[];
    foldDefaultOpen?: boolean;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

/** Prediction Settings — compact card in the SAME slot the retired Live
 * Digit Distribution card occupied, DIRECTLY ABOVE the Live Markets
 * ranking. Four independently editable settings wired DIRECTLY into the
 * entry engine: the streak/breakout detection ranges derive from the
 * predictions, the minimum consecutive digits drive the entry
 * thresholds, and the purchase barrier uses the predictions. Values
 * that would make the required breakout impossible are rejected by only
 * offering valid digits (Over 1–7, Under 2–8; thresholds 1–10). A
 * change retunes every market's tracker in place — no stale signals, no
 * reset, no resubscription. Minimal visible text: every explanation
 * lives behind the (?) hint icon beside its field. */
export const HybridPredictionSettingsCard = ({
    overBarrier,
    underBarrier,
    overMinStreak,
    underMinStreak,
    onOverBarrierChange,
    onUnderBarrierChange,
    onOverMinStreakChange,
    onUnderMinStreakChange,
    foldPersistenceKey,
    foldLegacyKeys,
    foldDefaultOpen = false,
    wrapCard,
}: HybridPredictionSettingsCardProps) => {
    const card = (
        <CollapsibleCard
            title='Prediction Settings'
            subtitle='Dynamic entry thresholds for Over & Under'
            persistenceKey={foldPersistenceKey}
            legacyKeys={foldLegacyKeys}
            defaultOpen={foldDefaultOpen}
        >
            <div className='dtl__ss-layout'>
                <div className='dtl__ss-section'>
                    <HintsBehindQuestion>
                        <div className='dtl__hy-barriers'>
                            <DropdownField
                                label='Over Prediction'
                                value={String(overBarrier)}
                                options={OVER_PREDICTION_OPTIONS}
                                onChange={value => onOverBarrierChange(Number(value))}
                                hint='Purchases DIGITOVER with this prediction. Entry waits for the configured minimum consecutive digits strictly below it, then ONE breakout tick strictly above it (9 excluded).'
                            />
                            <NumberField
                                label='Over Minimum Digits'
                                value={overMinStreak}
                                min={HYBRID_MIN_STREAK_MIN}
                                max={HYBRID_MIN_STREAK_MAX}
                                step={1}
                                onChange={value => onOverMinStreakChange(clampHybridMinStreak(value))}
                                hint='Minimum consecutive digits strictly below the Over Prediction before a breakout is awaited (1–10). Digits at or above the prediction reset the count.'
                            />
                            <DropdownField
                                label='Under Prediction'
                                value={String(underBarrier)}
                                options={UNDER_PREDICTION_OPTIONS}
                                onChange={value => onUnderBarrierChange(Number(value))}
                                hint='Purchases DIGITUNDER with this prediction. Entry waits for the configured minimum consecutive digits strictly above it, then ONE breakout tick strictly below it (0 excluded).'
                            />
                            <NumberField
                                label='Under Minimum Digits'
                                value={underMinStreak}
                                min={HYBRID_MIN_STREAK_MIN}
                                max={HYBRID_MIN_STREAK_MAX}
                                step={1}
                                onChange={value => onUnderMinStreakChange(clampHybridMinStreak(value))}
                                hint='Minimum consecutive digits strictly above the Under Prediction before a breakout is awaited (1–10). Digits at or below the prediction reset the count.'
                            />
                        </div>
                    </HintsBehindQuestion>
                </div>
            </div>
        </CollapsibleCard>
    );
    return wrapCard ? wrapCard(card, 'hybrid_predictions') : card;
};
