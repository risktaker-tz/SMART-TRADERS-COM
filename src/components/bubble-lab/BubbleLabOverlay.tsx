// Bubble Lab — the floating trading assistant overlay.
//
// This component is a UI + context adapter ONLY. It renders the approved
// mascot/panel artwork, mirrors the Trading Lab's canonical state through
// bubble-lab-bridge, and dispatches the lab's own commands (start/stop,
// config patch, market/tool selection). It owns no trade logic, no
// validation, no subscriptions of its own beyond the bridge snapshot and
// the canonical journal stream (see MASTER_IMPLEMENTATION.md §5–§8).

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { observer } from 'mobx-react-lite';
import { createPortal } from 'react-dom';
import { useStore } from '@/hooks/useStore';
import {
    clearBubbleLabEvents,
    getBubbleLabActions,
    getBubbleLabContext,
    getBubbleLabEvents,
    pushBubbleLabEvent,
    subscribeBubbleLab,
    TBubbleLabContext,
    TBubbleLabEvent,
} from './bubble-lab-bridge';
import {
    getBubbleLabPrefs,
    isBubbleLabEnabled,
    isBubbleLabReducedMotion,
    subscribeBubbleLabEnabled,
    subscribeBubbleLabPrefs,
    updateBubbleLabPrefs,
} from './bubble-lab-preference';
import './bubble-lab.scss';

// Static, locally-bundled mascot sprites (no network fetch, MASTER_IMPLEMENTATION.md §8).
const MASCOT_SPRITES: Record<string, string> = {
    idle: '/assets/bubble-lab/idle.png',
    thinking: '/assets/bubble-lab/thinking.png',
    trading: '/assets/bubble-lab/trading.png',
    win: '/assets/bubble-lab/win.png',
    loss: '/assets/bubble-lab/loss.png',
};

const DURATION_UNIT_LIMITS: Record<string, { min: number; max: number; label: string }> = {
    t: { min: 1, max: 10, label: 'Ticks' },
    s: { min: 1, max: 15, label: 'Seconds' },
    m: { min: 1, max: 60, label: 'Minutes' },
    h: { min: 1, max: 24, label: 'Hours' },
    d: { min: 1, max: 365, label: 'Days' },
};

const MM_OPTIONS = [
    { value: 'none', label: 'None' },
    { value: 'martingale', label: 'Martingale' },
    { value: 'add', label: 'Add Fixed' },
    { value: 'percentage', label: '% of Balance' },
    { value: 'stake_list', label: 'Stake List' },
    { value: 'compound_win', label: 'Compound Win+Stake' },
    { value: 'cwr', label: 'Compound Win Recovery' },
];

const STAKE_MODE_OPTIONS = [
    { value: 'fixed', label: 'Base Stake' },
    { value: 'percentage', label: '% of Balance' },
];

const EXECUTION_MODE_OPTIONS = [
    { value: 'conditions', label: 'Check conditions each trade' },
    { value: 'continuous', label: 'Back to back after first signal' },
    { value: 'continuous_recovery_analysis', label: 'Back to back + analysis after recovery' },
];

const TICK_SPEED_OPTIONS = [
    { value: 'normal', label: 'Normal' },
    { value: 'medium', label: 'Medium' },
    { value: 'fast', label: 'Fast Tick' },
];

type TSurface = 'collapsed' | 'expanded';
type TExpression = 'idle' | 'thinking' | 'trading' | 'win' | 'loss';
type TTab = 'trade' | 'settings' | 'stats' | 'alerts';
type TAlertFilter = 'all' | 'trades' | 'warnings';

/** Shared tap-vs-drag suppression flag (set by the drag handlers). */
const suppressTapClickRef = { value: false };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const formatMoney = (value: number, currency: string) => {
    const sign = value > 0 ? '+' : '';
    try {
        return `${sign}${value.toFixed(2)} ${currency}`;
    } catch {
        return `${sign}${value.toFixed(2)}`;
    }
};

const formatClockTime = (time: number) => {
    const date = new Date(time);
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
};

const getEventSeverityClass = (event: TBubbleLabEvent) => {
    if (event.kind === 'error') return 'bl-event--error';
    if (event.kind === 'settlement') return (event.profit ?? 0) > 0 ? 'bl-event--win' : 'bl-event--loss';
    return 'bl-event--info';
};

const getJournalSeverityClass = (messageType: string) => {
    if (messageType === 'error') return 'bl-event--error';
    if (messageType === 'notify') return 'bl-event--warning';
    return 'bl-event--info';
};

const useViewportClamp = () => {
    return useCallback((x: number, y: number, width: number, height: number) => {
        const margin = 8;
        const maxX = Math.max(margin, window.innerWidth - width - margin);
        const maxY = Math.max(margin, window.innerHeight - height - margin);
        return { x: clamp(x, margin, maxX), y: clamp(y, margin, maxY) };
    }, []);
};

// ─── Collapsed mascot ───────────────────────────────────────────────────

const BubbleMascot: React.FC<{
    expression: TExpression;
    unread: number;
    onToggle: () => void;
    onDragStart: (event: React.PointerEvent) => void;
    isDragging: boolean;
    reducedMotion: boolean;
}> = ({ expression, unread, onToggle, onDragStart, isDragging, reducedMotion }) => (
    <button
        type='button'
        className={`bl-mascot ${isDragging ? 'bl-mascot--dragging' : ''} ${reducedMotion ? 'bl-mascot--reduced' : ''}`}
        aria-label={`Bubble Lab, ${unread > 0 ? `${unread} unread alerts, ` : ''}click to expand`}
        onPointerDown={onDragStart}
        onClick={() => {
            // A drag that moved suppresses the trailing click (tap ≠ drag).
            if (suppressTapClickRef.value) return;
            onToggle();
        }}
    >
        <span className='bl-mascot__rim' aria-hidden='true' />
        <img className='bl-mascot__face' src={MASCOT_SPRITES[expression]} alt='' draggable={false} />
        {unread > 0 && (
            <span className='bl-mascot__badge' aria-live='polite'>
                {unread > 9 ? '9+' : unread}
            </span>
        )}
    </button>
);

// ─── Shared field primitives ────────────────────────────────────────────

const FieldLabel: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <span className='bl-field__label'>{children}</span>
);

const NumberInput: React.FC<{
    label: string;
    value: number;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
    hint?: string;
    onChange: (value: number) => void;
}> = ({ label, value, min, max, step = 1, disabled, hint, onChange }) => (
    <label className='bl-field'>
        <FieldLabel>{label}</FieldLabel>
        <input
            className='bl-field__input'
            type='number'
            value={Number.isFinite(value) ? value : 0}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            aria-label={label}
            onChange={event => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) onChange(next);
            }}
        />
        {hint && <span className='bl-field__hint'>{hint}</span>}
    </label>
);

const SelectInput: React.FC<{
    label: string;
    value: string;
    options: { value: string; label: string }[];
    disabled?: boolean;
    onChange: (value: string) => void;
}> = ({ label, value, options, disabled, onChange }) => (
    <label className='bl-field'>
        <FieldLabel>{label}</FieldLabel>
        <select
            className='bl-field__input bl-field__input--select'
            value={value}
            disabled={disabled}
            aria-label={label}
            onChange={event => onChange(event.target.value)}
        >
            {options.map(option => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
    </label>
);

// ─── Trade tab ──────────────────────────────────────────────────────────

const TradeTab: React.FC<{ context: TBubbleLabContext }> = ({ context }) => {
    const actions = getBubbleLabActions();
    const config = context.config;
    const contractOption = context.contractOptions.find(option => option.value === context.contractType);
    const usesPrediction = Boolean(contractOption?.uses_prediction);
    const usesBarrier = Boolean(contractOption?.uses_digit_barrier);
    const predictionValue = config.prediction || '';
    const durationUnit = DURATION_UNIT_LIMITS[config.durationUnit] || DURATION_UNIT_LIMITS.t;
    const duration = clamp(config.purchaseDuration, durationUnit.min, durationUnit.max);

    if (!actions) return null;

    return (
        <div className='bl-tab-body'>
            <div className='bl-grid bl-grid--two'>
                <label className='bl-field'>
                    <FieldLabel>Market</FieldLabel>
                    <select
                        className='bl-field__input bl-field__input--select'
                        value={context.symbol}
                        aria-label='Market'
                        onChange={event => actions.setSymbol(event.target.value)}
                    >
                        {context.marketOptions.length === 0 && <option value={context.symbol}>{context.symbolName || context.symbol}</option>}
                        {context.marketOptions.map(option => (
                            <option key={option.symbol} value={option.symbol}>
                                {option.name}
                            </option>
                        ))}
                        {!context.marketOptions.some(option => option.symbol === context.symbol) && context.symbol && (
                            <option value={context.symbol}>{context.symbolName || context.symbol}</option>
                        )}
                    </select>
                </label>
                <label className='bl-field'>
                    <FieldLabel>Contract / tool</FieldLabel>
                    <select
                        className='bl-field__input bl-field__input--select'
                        value={context.contractType}
                        aria-label='Contract or tool'
                        onChange={event => actions.setContractType(event.target.value)}
                    >
                        {context.contractOptions.map(option => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                </label>
            </div>

            {usesPrediction && context.predictionOptions.length > 0 && (
                <div className='bl-field'>
                    <FieldLabel>Direction</FieldLabel>
                    <div className='bl-direction-row' role='radiogroup' aria-label='Direction'>
                        {context.predictionOptions.map(option => (
                            <button
                                key={option.value}
                                type='button'
                                role='radio'
                                aria-checked={predictionValue === option.value}
                                className={`bl-direction-btn ${predictionValue === option.value ? 'bl-direction-btn--active' : ''}`}
                                onClick={() => actions.patchConfig({ prediction: option.value })}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {usesBarrier && (
                <div className='bl-field'>
                    <FieldLabel>Digit barrier</FieldLabel>
                    <div className='bl-digit-row' role='radiogroup' aria-label='Digit barrier'>
                        {Array.from({ length: 10 }, (_, digit) => (
                            <button
                                key={digit}
                                type='button'
                                role='radio'
                                aria-checked={context.barrierDigit === digit}
                                className={`bl-digit-btn ${context.barrierDigit === digit ? 'bl-digit-btn--active' : ''}`}
                                onClick={() => actions.setBarrierDigit(digit)}
                            >
                                {digit}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            <div className='bl-grid bl-grid--two'>
                <NumberInput
                    label={`Stake (${context.currency})`}
                    value={config.baseStake}
                    min={0.01}
                    step={0.01}
                    onChange={value => actions.patchConfig({ baseStake: Math.max(0.01, value) })}
                />
                <label className='bl-field'>
                    <FieldLabel>Duration</FieldLabel>
                    <div className='bl-duration-row'>
                        <input
                            className='bl-field__input'
                            type='number'
                            value={duration}
                            min={durationUnit.min}
                            max={durationUnit.max}
                            aria-label='Duration value'
                            onChange={event => {
                                const next = Number(event.target.value);
                                if (Number.isFinite(next)) {
                                    actions.patchConfig({
                                        purchaseDuration: clamp(Math.round(next), durationUnit.min, durationUnit.max),
                                    });
                                }
                            }}
                        />
                        <select
                            className='bl-field__input bl-field__input--select'
                            value={config.durationUnit}
                            aria-label='Duration unit'
                            onChange={event => actions.patchConfig({ durationUnit: event.target.value })}
                        >
                            {Object.entries(DURATION_UNIT_LIMITS).map(([unit, limits]) => (
                                <option key={unit} value={unit}>
                                    {limits.label}
                                </option>
                            ))}
                        </select>
                    </div>
                </label>
            </div>

            {contractOption?.has_dedicated_controls && (
                <p className='bl-note' role='note'>
                    {context.contractLabel} has dedicated setup controls in its Trading Lab card. Bubble Lab keeps the
                    shared execution controls above; the tool card itself stays the single source for its specialized
                    settings.
                </p>
            )}

            <div className='bl-actions'>
                {context.session.isRunning ? (
                    <button type='button' className='bl-btn bl-btn--stop' onClick={() => actions.stop()}>
                        Stop
                    </button>
                ) : (
                    <button
                        type='button'
                        className='bl-btn bl-btn--start'
                        disabled={Boolean(context.startBlockReason)}
                        title={context.startBlockReason || 'Start trading'}
                        onClick={() => actions.start()}
                    >
                        Start
                    </button>
                )}
                {context.session.totalTrades > 0 && !context.session.isRunning && (
                    <button type='button' className='bl-btn bl-btn--ghost' onClick={() => actions.resetSession()}>
                        Reset session
                    </button>
                )}
            </div>
            {context.startBlockReason && !context.session.isRunning && (
                <p className='bl-note bl-note--warn' role='status'>
                    {context.startBlockReason}
                </p>
            )}
        </div>
    );
};

// ─── Settings tab ───────────────────────────────────────────────────────

const SettingsTab: React.FC<{ context: TBubbleLabContext }> = ({ context }) => {
    const actions = getBubbleLabActions();
    const config = context.config;
    if (!actions) return null;

    const isRunning = context.session.isRunning;

    return (
        <div className='bl-tab-body'>
            <div className='bl-grid bl-grid--two'>
                <SelectInput
                    label='Stake basis'
                    value={config.stakeMode}
                    options={STAKE_MODE_OPTIONS}
                    onChange={value => actions.patchConfig({ stakeMode: value })}
                />
                {config.stakeMode === 'percentage' ? (
                    <NumberInput
                        label='Stake %'
                        value={config.percentageStake}
                        min={0.01}
                        max={100}
                        step={0.01}
                        onChange={value => actions.patchConfig({ percentageStake: clamp(value, 0.01, 100) })}
                    />
                ) : (
                    <NumberInput
                        label={`Base stake (${context.currency})`}
                        value={config.baseStake}
                        min={0.01}
                        step={0.01}
                        onChange={value => actions.patchConfig({ baseStake: Math.max(0.01, value) })}
                    />
                )}
            </div>
            <div className='bl-grid bl-grid--two'>
                <NumberInput
                    label={`Take profit (${context.currency}, 0 = off)`}
                    value={config.takeProfit}
                    min={0}
                    step={0.01}
                    onChange={value => actions.patchConfig({ takeProfit: Math.max(0, value) })}
                />
                <NumberInput
                    label={`Stop loss (${context.currency}, 0 = off)`}
                    value={config.stopLoss}
                    min={0}
                    step={0.01}
                    onChange={value => actions.patchConfig({ stopLoss: Math.max(0, value) })}
                />
            </div>
            <div className='bl-grid bl-grid--two'>
                <NumberInput
                    label='Trade limit (0 = unlimited)'
                    value={config.tradeLimit}
                    min={0}
                    step={1}
                    onChange={value => actions.patchConfig({ tradeLimit: Math.max(0, Math.round(value)) })}
                />
                <SelectInput
                    label='Execution mode'
                    value={config.executionMode}
                    options={EXECUTION_MODE_OPTIONS}
                    disabled={isRunning}
                    onChange={value => actions.patchConfig({ executionMode: value })}
                />
            </div>
            <div className='bl-grid bl-grid--two'>
                <SelectInput
                    label='Money management'
                    value={config.mmType}
                    options={MM_OPTIONS}
                    onChange={value => actions.patchConfig({ mmType: value })}
                />
                <NumberInput
                    label='MM parameter'
                    value={config.mmParam}
                    min={0}
                    step={0.01}
                    onChange={value => actions.patchConfig({ mmParam: Math.max(0, value) })}
                />
            </div>
            <div className='bl-grid bl-grid--two'>
                <SelectInput
                    label='Tick speed'
                    value={config.tickSpeed}
                    options={TICK_SPEED_OPTIONS}
                    disabled={isRunning}
                    onChange={value => actions.patchConfig({ tickSpeed: value })}
                />
                <div className='bl-field bl-field--static'>
                    <FieldLabel>Duration</FieldLabel>
                    <span className='bl-field__value'>
                        {config.purchaseDuration} {DURATION_UNIT_LIMITS[config.durationUnit]?.label || config.durationUnit}
                    </span>
                    <span className='bl-field__hint'>Editable on the Trade tab.</span>
                </div>
            </div>
            <p className='bl-note' role='note'>
                These are the Trade Settings the lab itself uses — every edit here updates the same stored configuration
                the Trading Lab card applies, with its existing validation and persistence. Entry-point, scanner and
                tool-specific options stay in their Trading Lab cards.
            </p>
        </div>
    );
};

// ─── Stats tab ──────────────────────────────────────────────────────────

const StatsTab: React.FC<{ context: TBubbleLabContext }> = ({ context }) => {
    const session = context.session;
    const net = session.sessionPnl;
    const grossWin = session.grossWin;
    const grossLoss = session.grossLoss;
    const currency = context.currency;

    return (
        <div className='bl-tab-body'>
            <p className='bl-scope'>
                Live session — {context.contractLabel} on {context.symbolName || context.symbol}. Realized results
                only; open contracts appear once settled.
            </p>
            <div className='bl-stats-grid'>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Net realized P/L</span>
                    <span className={`bl-stat-card__value ${net > 0 ? 'is-positive' : net < 0 ? 'is-negative' : ''}`}>
                        {formatMoney(net, currency)}
                    </span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Gross realized profit</span>
                    <span className='bl-stat-card__value is-positive'>{formatMoney(grossWin, currency)}</span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Gross realized loss</span>
                    <span className='bl-stat-card__value is-negative'>{grossLoss > 0 ? `-${formatMoney(grossLoss, currency)}` : formatMoney(0, currency)}</span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Wins</span>
                    <span className='bl-stat-card__value'>{session.wins}</span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Losses</span>
                    <span className='bl-stat-card__value'>{session.losses}</span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Total trades</span>
                    <span className='bl-stat-card__value'>{session.totalTrades}</span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Current stake</span>
                    <span className='bl-stat-card__value'>{formatMoney(session.currentStake, currency)}</span>
                </div>
                <div className='bl-stat-card'>
                    <span className='bl-stat-card__label'>Last settlement</span>
                    <span
                        className={`bl-stat-card__value ${session.lastProfit > 0 ? 'is-positive' : session.lastProfit < 0 ? 'is-negative' : ''}`}
                    >
                        {session.totalTrades > 0 ? formatMoney(session.lastProfit, currency) : '—'}
                    </span>
                </div>
            </div>
            {session.isRunning && (
                <p className='bl-note' role='status'>
                    Session is running. Counters update on each confirmed settlement.
                </p>
            )}
            {!session.isRunning && session.totalTrades > 0 && (
                <p className='bl-note' role='note'>
                    Session stopped. Settled results are kept until you press Reset session or start again.
                </p>
            )}
        </div>
    );
};

// ─── Alerts tab (journal-observing) ─────────────────────────────────────

const AlertsTab: React.FC<{
    context: TBubbleLabContext;
    events: TBubbleLabEvent[];
    journalMessages: {
        id: string;
        message: string;
        messageType: string;
        time: string;
    }[];
    filter: TAlertFilter;
    onFilterChange: (filter: TAlertFilter) => void;
    onClear: () => void;
}> = ({ context, events, journalMessages, filter, onFilterChange, onClear }) => {
    const rows = useMemo(() => {
        const eventRows = events.map(event => ({
            key: event.id,
            severity: getEventSeverityClass(event),
            title:
                event.kind === 'settlement'
                    ? `${event.profit !== null && event.profit > 0 ? 'Win' : event.profit !== null && event.profit < 0 ? 'Loss' : 'Settled'} — ${event.contractLabel}`
                    : event.kind === 'started'
                      ? 'Session started'
                      : event.kind === 'stopped'
                        ? 'Session stopped'
                        : 'Bubble Lab',
            detail:
                event.kind === 'settlement' && event.profit !== null
                    ? `${event.profit > 0 ? '+' : ''}${event.profit.toFixed(2)} ${context.currency}`
                    : event.message,
            time: formatClockTime(event.time),
        }));
        const journalRows = journalMessages.map(message => ({
            key: `journal-${message.id}`,
            severity: getJournalSeverityClass(message.messageType),
            title:
                message.messageType === 'error'
                    ? 'Trading Lab error'
                    : message.messageType === 'notify'
                      ? 'Trading Lab notification'
                      : 'Trading Lab',
            detail: message.message,
            time: message.time,
        }));

        const merged = [...eventRows, ...journalRows].sort((a, b) => (a.time < b.time ? 1 : -1));
        if (filter === 'trades') {
            return merged.filter(row => row.severity === 'bl-event--win' || row.severity === 'bl-event--loss');
        }
        if (filter === 'warnings') {
            return merged.filter(row => row.severity === 'bl-event--error' || row.severity === 'bl-event--warning');
        }
        return merged.slice(0, 100);
    }, [events, journalMessages, filter, context.currency]);

    return (
        <div className='bl-tab-body bl-tab-body--scroll'>
            <div className='bl-alerts-toolbar'>
                <div className='bl-chip-row' role='radiogroup' aria-label='Alert filter'>
                    {(
                        [
                            { value: 'all', label: 'All' },
                            { value: 'trades', label: 'Trades' },
                            { value: 'warnings', label: 'Warnings & errors' },
                        ] as { value: TAlertFilter; label: string }[]
                    ).map(option => (
                        <button
                            key={option.value}
                            type='button'
                            role='radio'
                            aria-checked={filter === option.value}
                            className={`bl-chip ${filter === option.value ? 'bl-chip--active' : ''}`}
                            onClick={() => onFilterChange(option.value)}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
                <button type='button' className='bl-btn bl-btn--ghost bl-btn--small' onClick={onClear}>
                    Clear Bubble Lab history
                </button>
            </div>
            {rows.length === 0 ? (
                <p className='bl-note' role='status'>
                    No events yet. Alerts appear here as the session starts, settles and reports issues.
                </p>
            ) : (
                <ul className='bl-event-list'>
                    {rows.map(row => (
                        <li key={row.key} className={`bl-event ${row.severity}`}>
                            <span className='bl-event__time'>{row.time}</span>
                            <span className='bl-event__title'>{row.title}</span>
                            <span className='bl-event__detail'>{row.detail}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

// ─── Panel ──────────────────────────────────────────────────────────────

const STATUS_TEXT: Record<string, string> = {
    ready: 'Ready',
    running: 'Running',
    waiting: 'Waiting for settlement',
    stopping: 'Stopping',
};

// Tab icons — small line icons matching the approved reference's tab row.
const TAB_ICONS: Record<TTab, React.ReactNode> = {
    trade: (
        <svg viewBox='0 0 24 24' aria-hidden='true'>
            <path d='M4 20V10m6 10V4m6 16v-7m4 7H2' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
        </svg>
    ),
    settings: (
        <svg viewBox='0 0 24 24' aria-hidden='true'>
            <circle cx='12' cy='12' r='3.2' fill='none' stroke='currentColor' strokeWidth='1.8' />
            <path d='M12 2.8v3m0 12.4v3M2.8 12h3m12.4 0h3M5.5 5.5l2.1 2.1m8.8 8.8 2.1 2.1m0-13-2.1 2.1m-8.8 8.8-2.1 2.1' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
        </svg>
    ),
    stats: (
        <svg viewBox='0 0 24 24' aria-hidden='true'>
            <path d='M5 20V14m7 6V8m7 12V4' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
        </svg>
    ),
    alerts: (
        <svg viewBox='0 0 24 24' aria-hidden='true'>
            <path d='M6 16v-5a6 6 0 1 1 12 0v5l1.5 2.5H4.5L6 16z' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinejoin='round' />
            <path d='M10 21a2 2 0 0 0 4 0' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
        </svg>
    ),
};

const BubblePanel: React.FC<{
    context: TBubbleLabContext;
    expression: TExpression;
    pinned: boolean;
    statusKey: string;
    tab: TTab;
    onTabChange: (tab: TTab) => void;
    unread: number;
    filter: TAlertFilter;
    journalMessages: {
        id: string;
        message: string;
        messageType: string;
        time: string;
    }[];
    events: TBubbleLabEvent[];
    maximized: boolean;
    headerRef: React.MutableRefObject<HTMLDivElement | null>;
    onHeaderPointerDown: (event: React.PointerEvent) => void;
    onPinToggle: () => void;
    onMaximizeToggle: () => void;
    onMinimize: () => void;
    onClose: () => void;
    onFilterChange: (filter: TAlertFilter) => void;
    onClearEvents: () => void;
    isDragging: boolean;
    reducedMotion: boolean;
    keyboardMove: (dx: number, dy: number) => void;
}> = ({
    context,
    expression,
    pinned,
    statusKey,
    tab,
    onTabChange,
    unread,
    filter,
    journalMessages,
    events,
    maximized,
    headerRef,
    onHeaderPointerDown,
    onPinToggle,
    onMaximizeToggle,
    onMinimize,
    onClose,
    onFilterChange,
    onClearEvents,
    isDragging,
    reducedMotion,
    keyboardMove,
}) => {
    const tabs: { id: TTab; label: string }[] = [
        { id: 'trade', label: 'Trade' },
        { id: 'settings', label: 'Settings' },
        { id: 'stats', label: 'Stats' },
        { id: 'alerts', label: `Alerts${unread > 0 ? ` (${unread})` : ''}` },
    ];

    return (
        <section
            className={`bl-panel ${maximized ? 'bl-panel--max' : ''} ${isDragging ? 'bl-panel--dragging' : ''} ${reducedMotion ? 'bl-panel--reduced' : ''}`}
            role='dialog'
            aria-label='Bubble Lab trading assistant'
        >
            <div
                className='bl-panel__header'
                ref={headerRef}
                onPointerDown={onHeaderPointerDown}
                onKeyDown={event => {
                    if (event.key === 'ArrowLeft') keyboardMove(-12, 0);
                    else if (event.key === 'ArrowRight') keyboardMove(12, 0);
                    else if (event.key === 'ArrowUp') keyboardMove(0, -12);
                    else if (event.key === 'ArrowDown') keyboardMove(0, 12);
                }}
            >
                <span className='bl-panel__mascot'>
                    <img src={MASCOT_SPRITES[expression]} alt='' draggable={false} />
                </span>
                <span className='bl-panel__title-wrap'>
                    <span className='bl-panel__title'>Bubble Lab</span>
                    <span className={`bl-panel__status bl-panel__status--${statusKey}`}>{STATUS_TEXT[statusKey] || 'Ready'}</span>
                </span>
                <span className='bl-panel__controls'>
                    <button
                        type='button'
                        className={`bl-panel__control ${pinned ? 'bl-panel__control--active' : ''}`}
                        aria-pressed={pinned}
                        aria-label={pinned ? 'Unpin position' : 'Pin position'}
                        title={pinned ? 'Unpin position' : 'Pin position'}
                        onClick={onPinToggle}
                    >
                        <svg viewBox='0 0 24 24' aria-hidden='true'>
                            <path d='M9 4h6l-1 6 3 3H7l3-3-1-6zM12 13v7' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round' />
                        </svg>
                    </button>
                    <button
                        type='button'
                        className='bl-panel__control'
                        aria-pressed={maximized}
                        aria-label={maximized ? 'Restore size' : 'Maximize size'}
                        title={maximized ? 'Restore size' : 'Maximize size'}
                        onClick={onMaximizeToggle}
                    >
                        {maximized ? (
                            <svg viewBox='0 0 24 24' aria-hidden='true'>
                                <path d='M8 8h8v8H8z' fill='none' stroke='currentColor' strokeWidth='1.8' />
                                <path d='M5 5h6M5 5v6M19 19h-6m6 0v-6' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
                            </svg>
                        ) : (
                            <svg viewBox='0 0 24 24' aria-hidden='true'>
                                <rect x='5' y='6' width='14' height='12' rx='1.5' fill='none' stroke='currentColor' strokeWidth='1.8' />
                            </svg>
                        )}
                    </button>
                    <button
                        type='button'
                        className='bl-panel__control'
                        aria-label='Minimize to mascot'
                        title='Minimize'
                        onClick={onMinimize}
                    >
                        <svg viewBox='0 0 24 24' aria-hidden='true'>
                            <path d='M5 12h14' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
                        </svg>
                    </button>
                    <button
                        type='button'
                        className='bl-panel__control bl-panel__control--close'
                        aria-label='Close Bubble Lab (stops its session)'
                        title='Close'
                        onClick={onClose}
                    >
                        <svg viewBox='0 0 24 24' aria-hidden='true'>
                            <path d='M6 6l12 12M18 6L6 18' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' />
                        </svg>
                    </button>
                </span>
            </div>

            <div className='bl-panel__tabs' role='tablist' aria-label='Bubble Lab sections'>
                {tabs.map(item => (
                    <button
                        key={item.id}
                        type='button'
                        role='tab'
                        aria-selected={tab === item.id}
                        className={`bl-panel__tab ${tab === item.id ? 'bl-panel__tab--active' : ''}`}
                        onClick={() => onTabChange(item.id)}
                    >
                        <span className='bl-panel__tab-icon'>{TAB_ICONS[item.id]}</span>
                        {item.label}
                    </button>
                ))}
            </div>

            <div className='bl-panel__body'>
                <div className='bl-panel__main'>
                    {tab === 'trade' && <TradeTab context={context} />}
                    {tab === 'settings' && <SettingsTab context={context} />}
                    {tab === 'stats' && <StatsTab context={context} />}
                    {tab === 'alerts' && (
                        <AlertsTab
                            context={context}
                            events={events}
                            journalMessages={journalMessages}
                            filter={filter}
                            onFilterChange={onFilterChange}
                            onClear={onClearEvents}
                        />
                    )}
                </div>
                <aside className='bl-panel__rail' aria-label='Live performance and recent events'>
                    <div className='bl-card'>
                        <h3 className='bl-card__title'>Live performance</h3>
                        <div className='bl-card__row'>
                            <span>Net P/L</span>
                            <strong className={context.session.sessionPnl > 0 ? 'is-positive' : context.session.sessionPnl < 0 ? 'is-negative' : ''}>
                                {formatMoney(context.session.sessionPnl, context.currency)}
                            </strong>
                        </div>
                        <div className='bl-card__row'>
                            <span>Wins</span>
                            <strong className='is-positive'>{context.session.wins}</strong>
                        </div>
                        <div className='bl-card__row'>
                            <span>Losses</span>
                            <strong className='is-negative'>{context.session.losses}</strong>
                        </div>
                        <div className='bl-card__row'>
                            <span>Trades</span>
                            <strong>{context.session.totalTrades}</strong>
                        </div>
                        <div className='bl-card__row'>
                            <span>Contract</span>
                            <strong>{context.contractLabel}</strong>
                        </div>
                        <div className='bl-card__row'>
                            <span>Market</span>
                            <strong>{context.symbolName || context.symbol}</strong>
                        </div>
                    </div>
                    <div className='bl-card'>
                        <h3 className='bl-card__title'>Recent events</h3>
                        {events.length === 0 ? (
                            <p className='bl-card__empty'>No events yet.</p>
                        ) : (
                            <ul className='bl-event-list bl-event-list--compact'>
                                {events.slice(0, 6).map(event => (
                                    <li key={event.id} className={`bl-event ${getEventSeverityClass(event)}`}>
                                        <span className='bl-event__time'>{formatClockTime(event.time)}</span>
                                        <span className='bl-event__detail'>
                                            {event.kind === 'settlement' && event.profit !== null
                                                ? `${event.profit > 0 ? '+' : ''}${event.profit.toFixed(2)} ${context.currency}`
                                                : event.message || event.kind}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </aside>
            </div>
        </section>
    );
};

// ─── Overlay root ───────────────────────────────────────────────────────

const MASCOT_SIZE_DEFAULT = 76;
const PANEL_WIDTH_DEFAULT = 720;
const PANEL_HEIGHT_DEFAULT = 530;
const PANEL_MARGIN = 12;

const BubbleLabOverlay: React.FC = observer(() => {
    const store = useStore();
    const journal = store?.journal;
    const enabled = useSyncExternalStore(subscribeBubbleLabEnabled, isBubbleLabEnabled, () => false);
    const prefs = useSyncExternalStore(subscribeBubbleLabPrefs, getBubbleLabPrefs, () => ({
        mascotX: null,
        mascotY: null,
        panelX: null,
        panelY: null,
        maximized: false,
        pinned: false,
        lastTab: 'trade',
        lastReadEventTime: 0,
    }));
    const context = useSyncExternalStore(subscribeBubbleLab, getBubbleLabContext, () => null);
    const events = useSyncExternalStore(subscribeBubbleLab, getBubbleLabEvents, () => []);

    const [surface, setSurface] = useState<TSurface>('collapsed');
    const [tab, setTab] = useState<TTab>((prefs.lastTab as TTab) || 'trade');
    const [filter, setFilter] = useState<TAlertFilter>('all');
    const [expression, setExpression] = useState<TExpression>('idle');
    const [isDragging, setIsDragging] = useState(false);
    const [mascotPos, setMascotPos] = useState<{ x: number; y: number } | null>(null);
    const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
    const [panelSize, setPanelSize] = useState<{ width: number; height: number }>({
        width: PANEL_WIDTH_DEFAULT,
        height: PANEL_HEIGHT_DEFAULT,
    });
    const [reducedMotion, setReducedMotion] = useState(isBubbleLabReducedMotion);

    const dragRef = useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        originX: number;
        originY: number;
        moved: boolean;
        target: 'mascot' | 'panel';
    } | null>(null);
    const resizeRef = useRef<{ pointerId: number; startX: number; startY: number; startW: number; startH: number } | null>(null);
    const settlementTimerRef = useRef<number | null>(null);
    const lastLoginidRef = useRef<string>('');
    const headerRef = useRef<HTMLDivElement | null>(null);

    const clampToViewport = useViewportClamp();

    // ── Supported context gating ──
    // The overlay only exists while the Trading Lab is mounted (the bridge
    // snapshot is non-null). Supported scope = the lab's own view, including
    // its app-owned Trading View full layer (the lab stays mounted beneath it).
    const isSupported = Boolean(context);
    const shouldRender = enabled && isSupported && Boolean(context && context.loginid);

    // ── Full disable (menu OFF) stops a Bubble Lab-owned running session first. ──
    useEffect(() => {
        if (!enabled && context?.session.isRunning) {
            getBubbleLabActions()?.stop();
            pushBubbleLabEvent({
                kind: 'stopped',
                profit: null,
                message: 'Session stopped — Bubble Lab switched off',
                contractLabel: context.contractLabel,
            });
        }
    }, [enabled, context?.session.isRunning, context?.contractLabel]);

    // ── Account switch: clear scoped UI data (settlements keep their canonical home). ──
    useEffect(() => {
        if (!context?.loginid) return;
        if (lastLoginidRef.current && lastLoginidRef.current !== context.loginid) {
            resetScopedData();
            setSurface('collapsed');
        }
        lastLoginidRef.current = context.loginid;
    }, [context?.loginid]);

    const resetScopedData = () => {
        clearBubbleLabEvents();
        updateBubbleLabPrefs({ lastReadEventTime: Date.now() });
    };

    // Mirror of prefs for effects that must NOT re-run on every preference
    // change (e.g. active drags persist positions, which would otherwise
    // reset live positions mid-gesture).
    const prefsRef = useRef(prefs);
    prefsRef.current = prefs;

    // ── Default positions on first show ──
    useEffect(() => {
        if (!shouldRender) return;
        const storedPrefs = prefsRef.current;
        setMascotPos(previous => {
            if (previous) return previous;
            const size = MASCOT_SIZE_DEFAULT;
            const stored =
                storedPrefs.mascotX !== null && storedPrefs.mascotY !== null
                    ? clampToViewport(storedPrefs.mascotX, storedPrefs.mascotY, size, size)
                    : null;
            return stored || { x: window.innerWidth - size - 28, y: Math.round(window.innerHeight * 0.6) };
        });
        setPanelPos(previous => {
            if (previous) return previous;
            const width = storedPrefs.maximized
                ? Math.min(window.innerWidth - PANEL_MARGIN * 2, window.innerWidth)
                : PANEL_WIDTH_DEFAULT;
            const height = storedPrefs.maximized
                ? Math.min(window.innerHeight - PANEL_MARGIN * 2, window.innerHeight)
                : PANEL_HEIGHT_DEFAULT;
            const stored =
                storedPrefs.panelX !== null && storedPrefs.panelY !== null
                    ? clampToViewport(storedPrefs.panelX, storedPrefs.panelY, width, height)
                    : null;
            return stored || clampToViewport(window.innerWidth - width - 40, Math.round(window.innerHeight * 0.2), width, height);
        });
    }, [shouldRender, clampToViewport]);

    // ── Clamp on resize / orientation change ──
    useEffect(() => {
        if (!shouldRender) return undefined;
        const onResize = () => {
            setMascotPos(previous =>
                previous ? clampToViewport(previous.x, previous.y, MASCOT_SIZE_DEFAULT, MASCOT_SIZE_DEFAULT) : previous
            );
            setPanelPos(previous => {
                if (!previous) return previous;
                const width = Math.min(panelSize.width, window.innerWidth - PANEL_MARGIN * 2);
                const height = Math.min(panelSize.height, window.innerHeight - PANEL_MARGIN * 2);
                setPanelSize({ width, height });
                return clampToViewport(previous.x, previous.y, width, height);
            });
        };
        window.addEventListener('resize', onResize);
        window.addEventListener('orientationchange', onResize);
        return () => {
            window.removeEventListener('resize', onResize);
            window.removeEventListener('orientationchange', onResize);
        };
    }, [shouldRender, panelSize.width, panelSize.height, clampToViewport]);

    // ── Reduced motion ──
    useEffect(() => {
        if (!window.matchMedia) return undefined;
        const query = window.matchMedia('(prefers-reduced-motion: reduce)');
        const onChange = () => setReducedMotion(query.matches);
        query.addEventListener?.('change', onChange);
        return () => query.removeEventListener?.('change', onChange);
    }, []);

    // ── Expression priority: settlement flash > trading > waiting > idle ──
    // Started/stopped transitions (from EITHER interface — the lab's own
    // Start/Stop buttons or Bubble Lab's) are recorded once per real
    // transition by watching the canonical session snapshot.
    const prevRunningRef = useRef(false);
    useEffect(() => {
        if (!context) return;
        const { isRunning, isWaitingForSettlement } = context.session;
        if (prevRunningRef.current !== isRunning) {
            pushBubbleLabEvent({
                kind: isRunning ? 'started' : 'stopped',
                profit: null,
                message: isRunning ? 'Session started' : 'Session stopped',
                contractLabel: context.contractLabel,
            });
            prevRunningRef.current = isRunning;
        }
        if (isRunning || isWaitingForSettlement) {
            setExpression(isWaitingForSettlement ? 'thinking' : 'trading');
        } else {
            setExpression(current => (current === 'win' || current === 'loss' ? current : 'idle'));
        }
    }, [context]);

    // ── Settlement flash: coalesce rapid settlements, no queued backlog ──
    const lastEventIdRef = useRef<string>('');
    useEffect(() => {
        const latest = events[0];
        if (!latest || latest.id === lastEventIdRef.current) return;
        lastEventIdRef.current = latest.id;
        if (latest.kind !== 'settlement') return;
        const profit = latest.profit ?? 0;
        setExpression(profit > 0 ? 'win' : profit < 0 ? 'loss' : 'idle');
        if (settlementTimerRef.current) window.clearTimeout(settlementTimerRef.current);
        settlementTimerRef.current = window.setTimeout(() => {
            setExpression(() => {
                const live = getBubbleLabContext();
                if (live?.session.isRunning) return 'trading';
                if (live?.session.isWaitingForSettlement) return 'thinking';
                return 'idle';
            });
        }, 1100);
        return () => {
            if (settlementTimerRef.current) {
                window.clearTimeout(settlementTimerRef.current);
                settlementTimerRef.current = null;
            }
        };
    }, [events]);

    // ── Unread badge: events arriving while collapsed or on other tabs ──
    const unread = useMemo(() => {
        const threshold = prefs.lastReadEventTime;
        return events.filter(event => event.time > threshold).length;
    }, [events, prefs.lastReadEventTime]);

    const markEventsRead = useCallback(() => {
        const latestTime = events[0]?.time ?? Date.now();
        if (latestTime > prefs.lastReadEventTime) {
            updateBubbleLabPrefs({ lastReadEventTime: latestTime });
        }
    }, [events, prefs.lastReadEventTime]);

    useEffect(() => {
        if (surface === 'expanded' && tab === 'alerts') markEventsRead();
    }, [surface, tab, markEventsRead]);

    // ── Journal messages (canonical stream, read-only) ──
    const journalMessages = useMemo(() => {
        const raw = (journal?.unfiltered_messages || []) as Array<{
            unique_id?: string;
            message?: unknown;
            message_type?: string;
            time?: string;
        }>;
        return raw.slice(0, 60).map(item => ({
            id: String(item.unique_id || `${item.time}-${Math.random()}`),
            message:
                typeof item.message === 'string'
                    ? item.message
                    : item.message instanceof Error
                      ? item.message.message
                      : String(item.message ?? ''),
            messageType: String(item.message_type || 'success'),
            time: String(item.time || ''),
        }));
    }, [journal?.unfiltered_messages]);

    // ── Drag logic (pointer capture + movement threshold distinguishes tap from drag) ──
    const beginDrag = (target: 'mascot' | 'panel') => (event: React.PointerEvent) => {
        if (event.button !== 0 && event.pointerType === 'mouse') return;
        if (prefs.pinned) return; // pin = position lock (never blocks Stop/Close)
        const origin = target === 'mascot' ? mascotPos : panelPos;
        if (!origin) return;
        event.preventDefault();
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originX: origin.x,
            originY: origin.y,
            moved: false,
            target,
        };
    };

    useEffect(() => {
        if (!shouldRender) return undefined;
        const onPointerMove = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            const dx = event.clientX - drag.startX;
            const dy = event.clientY - drag.startY;
            if (!drag.moved && Math.hypot(dx, dy) < 4) return;
            drag.moved = true;
            setIsDragging(true);
            if (drag.target === 'mascot') {
                setMascotPos(clampToViewport(drag.originX + dx, drag.originY + dy, MASCOT_SIZE_DEFAULT, MASCOT_SIZE_DEFAULT));
            } else {
                setPanelPos(
                    clampToViewport(drag.originX + dx, drag.originY + dy, panelSize.width, panelSize.height)
                );
            }
        };
        const endDrag = (event: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            dragRef.current = null;
            setIsDragging(false);
            if (drag.moved) {
                // Suppress the trailing click on the mascot (tap ≠ drag).
                suppressTapClickRef.value = true;
                window.setTimeout(() => {
                    suppressTapClickRef.value = false;
                }, 120);
                if (drag.target === 'mascot' && mascotPos) {
                    updateBubbleLabPrefs({ mascotX: mascotPos.x, mascotY: mascotPos.y });
                } else if (drag.target === 'panel' && panelPos) {
                    updateBubbleLabPrefs({ panelX: panelPos.x, panelY: panelPos.y });
                }
            }
        };
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', endDrag);
            window.removeEventListener('pointercancel', endDrag);
        };
    }, [shouldRender, mascotPos, panelPos, panelSize.width, panelSize.height, clampToViewport]);

    // ── Resize handles (desktop, edges + corner) ──
    const beginResize = (event: React.PointerEvent) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        resizeRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            startW: panelSize.width,
            startH: panelSize.height,
        };
    };

    useEffect(() => {
        if (!shouldRender) return undefined;
        const onPointerMove = (event: PointerEvent) => {
            const resize = resizeRef.current;
            if (!resize || resize.pointerId !== event.pointerId) return;
            const width = clamp(resize.startW + (event.clientX - resize.startX), 420, window.innerWidth - PANEL_MARGIN * 2);
            const height = clamp(resize.startH + (event.clientY - resize.startY), 360, window.innerHeight - PANEL_MARGIN * 2);
            setPanelSize({ width, height });
            setPanelPos(previous => (previous ? clampToViewport(previous.x, previous.y, width, height) : previous));
        };
        const endResize = (event: PointerEvent) => {
            if (!resizeRef.current || resizeRef.current.pointerId !== event.pointerId) return;
            resizeRef.current = null;
            setPanelPos(previous => {
                if (previous && panelPos) updateBubbleLabPrefs({ panelX: panelPos.x, panelY: panelPos.y });
                return previous;
            });
        };
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', endResize);
        return () => {
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerup', endResize);
        };
    }, [shouldRender, panelPos, clampToViewport]);

    // ── Surface transitions ──
    const expand = () => {
        if (!context) return;
        setSurface('expanded');
        setPanelPos(previous => (previous ? clampToViewport(previous.x, previous.y, panelSize.width, panelSize.height) : previous));
    };
    const minimize = () => setSurface('collapsed');

    // Full disable: same stop path as the menu switch — stop owned session, hide surface.
    // The stopped event itself is emitted by the session-transition watcher above
    // (it observes the canonical snapshot, whichever interface initiated the stop).
    const fullDisable = () => {
        const live = getBubbleLabContext();
        if (live?.session.isRunning) getBubbleLabActions()?.stop();
        setSurface('collapsed');
    };

    const toggleSurface = () => {
        if (surface === 'collapsed') expand();
        else minimize();
    };

    // ── Keyboard positioning alternative for the collapsed mascot ──
    const mascotKeyboardMove = (dx: number, dy: number) => {
        setMascotPos(previous => {
            if (!previous) return previous;
            const next = clampToViewport(previous.x + dx, previous.y + dy, MASCOT_SIZE_DEFAULT, MASCOT_SIZE_DEFAULT);
            updateBubbleLabPrefs({ mascotX: next.x, mascotY: next.y });
            return next;
        });
    };

    const panelKeyboardMove = (dx: number, dy: number) => {
        setPanelPos(previous => {
            if (!previous) return previous;
            const next = clampToViewport(previous.x + dx, previous.y + dy, panelSize.width, panelSize.height);
            updateBubbleLabPrefs({ panelX: next.x, panelY: next.y });
            return next;
        });
    };

    if (!shouldRender || !context || !mascotPos) return null;

    const statusKey = context.session.isRunning
        ? 'running'
        : context.session.isWaitingForSettlement
          ? 'waiting'
          : 'ready';

    return createPortal(
        <div className='bl-root' data-testid='dt_bubble_lab_overlay'>
            {surface === 'collapsed' ? (
                <div
                    className='bl-collapsed'
                    style={{ left: mascotPos.x, top: mascotPos.y }}
                    onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            toggleSurface();
                        } else if (event.key === 'ArrowLeft') mascotKeyboardMove(-8, 0);
                        else if (event.key === 'ArrowRight') mascotKeyboardMove(8, 0);
                        else if (event.key === 'ArrowUp') mascotKeyboardMove(0, -8);
                        else if (event.key === 'ArrowDown') mascotKeyboardMove(0, 8);
                    }}
                >
                    <BubbleMascot
                        expression={expression}
                        unread={unread}
                        onToggle={toggleSurface}
                        onDragStart={beginDrag('mascot')}
                        isDragging={isDragging}
                        reducedMotion={reducedMotion}
                    />
                </div>
            ) : (
                <div className='bl-expanded' style={{ left: panelPos?.x || 0, top: panelPos?.y || 0 }}>
                    <div className='bl-resize-handle bl-resize-handle--right' onPointerDown={beginResize} aria-hidden='true' />
                    <div className='bl-resize-handle bl-resize-handle--bottom' onPointerDown={beginResize} aria-hidden='true' />
                    <div className='bl-resize-handle bl-resize-handle--corner' onPointerDown={beginResize} aria-hidden='true' />
                    <BubblePanel
                        context={context}
                        expression={expression}
                        pinned={prefs.pinned}
                        statusKey={statusKey}
                        tab={tab}
                        onTabChange={nextTab => {
                            setTab(nextTab);
                            updateBubbleLabPrefs({ lastTab: nextTab });
                        }}
                        unread={unread}
                        filter={filter}
                        journalMessages={journalMessages}
                        events={events}
                        maximized={prefs.maximized}
                        headerRef={headerRef}
                        onHeaderPointerDown={beginDrag('panel')}
                        onPinToggle={() => updateBubbleLabPrefs({ pinned: !prefs.pinned })}
                        onMaximizeToggle={() => updateBubbleLabPrefs({ maximized: !prefs.maximized })}
                        onMinimize={minimize}
                        onClose={fullDisable}
                        onFilterChange={setFilter}
                        onClearEvents={() => clearBubbleLabEvents()}
                        isDragging={isDragging}
                        reducedMotion={reducedMotion}
                        keyboardMove={panelKeyboardMove}
                    />
                </div>
            )}
        </div>,
        document.body
    );
});

export default BubbleLabOverlay;
