import React, { useEffect, useId, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import Icon from '@/components/shared_ui/icon/icon';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
import type { MatchesRank } from './matches-tool-engine';
import { createMatchesDistribution, MATCHES_RANK_OPTIONS, resolveMatchesRank } from './matches-tool-engine';
import type { PercentageRank } from './strategy-builder-engine';
import { getRankedDigitsFromDigits } from './strategy-builder-engine';

// ═══════════════════════════════════════════════════════════════════
// VERTICAL DISTRIBUTION HISTOGRAM CARDS
//
// Additional visualization layer for the Trading Lab. Every card renders
// a VERTICAL bar histogram beneath the existing distribution section and
// is COLLAPSED by default (CollapsibleCard defaultOpen={false}).
//
// Data sources (single source of truth — no second pipeline):
//   • Context cards consume useDigitAnalysisContext() — the exact same
//     tick stream used by Last10Digits / EvenOddPanel.
//   • Snapshot cards consume the exact distribution object rendered by
//     the existing Live Digit Distribution circles (tool workspaces).
//   • Rise/Fall cards consume the same quotes prop + tick window used
//     by RiseFallPanel.
//
// The existing circles, panels and calculations are untouched.
// ═══════════════════════════════════════════════════════════════════

export type HistogramBar = {
    label: string;
    percentage: number;
    rank?: number;
    color?: string;
};

// Structural subset shared by OverUnder / EvenOdd distribution snapshots.
export type DistributionSnapshotLike = {
    counts: number[];
    percentages: number[];
    sampleSize: number;
};

const EVEN_BAR_COLOR = '#22c55e';
const ODD_BAR_COLOR = '#f87171';
const RISE_BAR_COLOR = '#3b82f6';
const FALL_BAR_COLOR = '#f87171';
const EQUAL_BAR_COLOR = '#94a3b8';
// Over/Under barrier bars — OVER/UNDER colours match the existing
// Over/Under Analysis panel (Over indigo, Under amber); EQUAL uses the
// same neutral slate as the Rise/Fall card's EQUAL bar.
const OU_OVER_BAR_COLOR = '#818cf8';
const OU_UNDER_BAR_COLOR = '#f59e0b';
const OU_EQUAL_BAR_COLOR = '#94a3b8';

// Same ranking logic as the Live Digit Distribution circles
// (OverUnderDigitDistribution / EvenOddDigitDistribution) so each bar's
// colour matches the rank colour of its circle counterpart.
const rankDigits = (percentages: number[]): Map<number, number> => {
    const ranks = new Map<number, number>();
    percentages
        .map((percentage, digit) => ({ digit, percentage }))
        .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
        .forEach((item, index) => ranks.set(item.digit, index + 1));
    return ranks;
};

// Fixed 0–100% Y-axis: every level from 0% to 100% is permanently
// available and each bar's height maps 1:1 to its percentage (a 64% bar is
// always exactly 64% of the chart height). The previous dynamic "nice
// step" rescaling jumped the axis top when the maximum crossed a step
// boundary (e.g. 60% → 64% switched the top from 60% to 80%, making the
// bar visually SHRINK while its percentage grew). A permanently fixed
// scale makes growth/shrinkage always match the data — zero guessing.

const SCALE_MAX = 100;
const GRIDLINE_VALUES = [100, 75, 50, 25, 0];

const HistogramEmptyState = ({ message }: { message: string }) => (
    <div className='dtl__empty'>
        <Text size='xs' color='less-prominent'>{message}</Text>
    </div>
);

// ───────────── Confirmation history (Rise/Fall & Even/Odd) ─────────────
// Short-term confirmation windows for the Rise/Fall and Even/Odd
// histogram cards. Each card owns an INDEPENDENT confirmation history:
//   • Default: 100 ticks.
//   • Editable range: 0 – 20,000 ticks.
//   • Persisted per card view under its own localStorage key
//     ('digit_trading_lab_histogram_confirmation.<view>', derived from
//     the card's open/close persistenceKey) so changing the confirmation
//     window NEVER touches the primary "Ticks to Analyse" setting — and
//     vice versa: the primary history lives in the engine config and is
//     never read or written from a histogram card.

const CONFIRMATION_HISTORY_DEFAULT = 100;
const CONFIRMATION_HISTORY_MIN = 0;
const CONFIRMATION_HISTORY_MAX = 20000;
const HISTOGRAM_OPEN_STORAGE_PREFIX = 'digit_trading_lab_histogram_open.';
const CONFIRMATION_STORAGE_PREFIX = 'digit_trading_lab_histogram_confirmation.';

const toConfirmationStorageKey = (persistenceKey: string): string =>
    persistenceKey.startsWith(HISTOGRAM_OPEN_STORAGE_PREFIX)
        ? CONFIRMATION_STORAGE_PREFIX + persistenceKey.slice(HISTOGRAM_OPEN_STORAGE_PREFIX.length)
        : `${persistenceKey}.confirmation_history`;

const normalizeConfirmationHistory = (value: number): number => {
    if (!Number.isFinite(value)) return CONFIRMATION_HISTORY_DEFAULT;
    return Math.min(CONFIRMATION_HISTORY_MAX, Math.max(CONFIRMATION_HISTORY_MIN, Math.round(value)));
};

// Confirmation-window state. Lives in the CARD component (above
// CollapsibleCard's children) so it survives fold/unfold, and persists to
// the card's own localStorage key so it survives reloads and market
// switches. The primary history is never read or written here.
const useConfirmationHistory = (persistenceKey: string): {
    confirmationHistory: number;
    setConfirmationHistory: (value: number) => void;
} => {
    const storageKey = toConfirmationStorageKey(persistenceKey);
    const [confirmationHistory, setConfirmationHistoryState] = useState<number>(() => {
        try {
            const stored = window.localStorage.getItem(storageKey);
            if (stored === null) return CONFIRMATION_HISTORY_DEFAULT;
            const parsed = Number(stored);
            return Number.isFinite(parsed) ? normalizeConfirmationHistory(parsed) : CONFIRMATION_HISTORY_DEFAULT;
        } catch {
            return CONFIRMATION_HISTORY_DEFAULT;
        }
    });
    const setConfirmationHistory = (value: number) => {
        const next = normalizeConfirmationHistory(value);
        setConfirmationHistoryState(next);
        try {
            window.localStorage.setItem(storageKey, String(next));
        } catch {
            /* best-effort — the window still applies */
        }
    };
    return { confirmationHistory, setConfirmationHistory };
};

// Compact number input for the confirmation window — the same editing
// conventions as the "Ticks to Analyse" input (local string state, clamped
// commit on every keystroke, display restored on blur).
const ConfirmationHistoryControl = ({
    value,
    onChange,
}: {
    value: number;
    onChange: (value: number) => void;
}) => {
    const inputId = useId();
    const [local, setLocal] = useState(value.toString());
    useEffect(() => {
        setLocal(value.toString());
    }, [value]);

    return (
        <div className='dtl__histogram-confirmation-control'>
            <label className='dtl__histogram-confirmation-label' htmlFor={inputId}>
                {'Confirmation History (0 – 20,000)'}
            </label>
            <input
                id={inputId}
                type='number'
                className='dtl__histogram-confirmation-input'
                value={local}
                min={CONFIRMATION_HISTORY_MIN}
                max={CONFIRMATION_HISTORY_MAX}
                step={1}
                onChange={event => {
                    const raw = event.target.value;
                    setLocal(raw);
                    if (raw !== '') {
                        const parsed = parseInt(raw, 10);
                        if (!Number.isNaN(parsed)) onChange(parsed);
                    }
                }}
                onBlur={() => setLocal(value.toString())}
            />
            <span className='dtl__histogram-confirmation-suffix'>ticks</span>
        </div>
    );
};

// Shared section shell for the PRIMARY / CONFIRMATION dual layout — a
// centered bold title with its role badge, matching the existing
// dual-section design language of the Over/Under histogram cards.
const HistogramSectionTitle = ({ title, badge }: { title: string; badge: string }) => (
    <div className='dtl__histogram-section-title'>
        {title}
        <span className='dtl__histogram-role-badge'>{badge}</span>
    </div>
);

// Footer note shared by the PRIMARY + CONFIRMATION cards.
const CONFIRMATION_FOOTNOTE =
    'Primary analyses the Trading Lab tick history (Ticks to Analyse); Confirmation analyses its own independent short-term window — changing either never changes the other.';

const DistributionHistogram = ({ bars, chartLabel }: { bars: HistogramBar[]; chartLabel: string }) => {
    const ariaSummary = `${chartLabel}. ${bars
        .map(bar => `${bar.label}: ${bar.percentage.toFixed(1)} percent`)
        .join(', ')}.`;

    return (
        <div className='dtl__histogram' role='img' aria-label={ariaSummary}>
            <div className='dtl__histogram-headroom' aria-hidden='true' />
            <div className='dtl__histogram-axis' aria-hidden='true'>
                {GRIDLINE_VALUES.map(value => (
                    <span
                        key={value}
                        className='dtl__histogram-axis-label'
                        style={{ bottom: `${(value / SCALE_MAX) * 100}%` }}
                    >
                        {value}%
                    </span>
                ))}
            </div>
            <div className='dtl__histogram-grid'>
                {GRIDLINE_VALUES.map(value => (
                    <span
                        key={value}
                        className={classNames('dtl__histogram-gridline', {
                            'dtl__histogram-gridline--baseline': value === 0,
                        })}
                        style={{ bottom: `${(value / SCALE_MAX) * 100}%` }}
                    />
                ))}
                <div className='dtl__histogram-bars'>
                    {bars.map((bar, index) => {
                        // 1:1 mapping on the fixed 0–100% scale — height always
                        // equals the bar's percentage, so it can only grow when
                        // the percentage grows and shrink when it shrinks.
                        const height = Math.max(0, Math.min(100, (bar.percentage / SCALE_MAX) * 100));
                        return (
                            <div
                                key={`${bar.label}-${index}`}
                                className={classNames('dtl__histogram-col', {
                                    'dtl__histogram-col--pair': bars.length <= 2,
                                })}
                            >
                                <span
                                    className='dtl__histogram-value'
                                    style={{ bottom: `calc(${height}% + 0.4rem)` }}
                                >
                                    {bar.percentage.toFixed(1)}%
                                </span>
                                <div
                                    className={classNames('dtl__histogram-bar', {
                                        [`dtl__histogram-bar--rank-${bar.rank}`]: bar.rank,
                                    })}
                                    style={{
                                        height: `${height}%`,
                                        ...(bar.color ? { background: bar.color } : {}),
                                    }}
                                />
                            </div>
                        );
                    })}
                </div>
            </div>
            <div className='dtl__histogram-labels'>
                {bars.map((bar, index) => (
                    <span
                        key={`${bar.label}-${index}`}
                        className={classNames('dtl__histogram-label', {
                            'dtl__histogram-label--pair': bars.length <= 2,
                        })}
                    >
                        {bar.label}
                    </span>
                ))}
            </div>
        </div>
    );
};

// ───────────── Over/Under barrier histograms (O / U / E) ─────────────
// Every Over/Under histogram shows exactly THREE bars against the
// prediction barrier: OVER (digit > barrier), UNDER (digit < barrier)
// and EQUAL (digit === barrier). The three percentages always sum to
// exactly 100% and the analysed count always equals the distribution's
// full tick window — no digit is dropped from the denominator.
//
// MIRROR PAIRS (single-barrier contexts — the basic Over/Under contract
// and the Over and Under Tool's manual mode): the card is split into TWO
// EQUAL sections replicating the dual-section design of the Advanced
// Over and Under Pro card, but built around the user's OWN prediction:
//   • MAJOR  — the user's chosen prediction, e.g. OVER 3. The section
//     always shows the LIVE prediction ("PREDICTING OVER 3" + MAJOR
//     badge) above a Data dropdown that can repoint ONLY the displayed
//     distribution to any prediction barrier (Over 0 … 8, Under 9 … 1) —
//     default: the prediction itself; custom: anything else, marked with
//     a CUSTOM chip. The actual prediction (what the bot purchases with)
//     is NEVER changed from the histogram — it stays configured in the
//     trading panel.
//   • MIRROR — configurable through a dropdown holding EVERY prediction
//     barrier (Over 0 … Over 8 and Under 9 … Under 1). By default it
//     mirrors the prediction — the opposite side at barrier 9 − N, e.g.
//     OVER 3 mirrors UNDER 6 — and it re-defaults automatically the
//     moment the user changes the prediction side or barrier. Until then
//     any dropdown pick stays put, so the user can compare e.g. OVER 1
//     vs OVER 2 or OVER 1 vs UNDER 3 on the same live distribution.
// The MAJOR section is visually dominant (direction-coloured border +
// tint + MAJOR badge, full-strength bars) while a MIRROR side stays
// clearly readable but subdued (dashed border, MIRROR badge, dimmed
// bars) — EXCEPT when the mirror is set to the prediction itself
// (e.g. Over 3 vs Over 3): both sides then render IDENTICALLY as
// majors, so the user can instantly differentiate the chosen side from
// the unchosen mirror side and measure the major side's strength
// against it.

export type OverUnderHistogramSection = {
    key: string;
    label: string;
    barrier: number;
    /** Full prediction title override, e.g. "OVER 3" (defaults to "LABEL · Barrier N"). */
    title?: string;
    /** Prediction direction of this section — drives the win-side strength line. */
    direction?: 'over' | 'under';
    /** Emphasis role: 'major' (user's chosen prediction) or 'mirror' (opposite side at 9 − N). */
    role?: 'major' | 'mirror';
    /**
     * Visual treatment override — when the mirror is set to the prediction
     * itself (Over 3 mirrored against Over 3) both sides render IDENTICALLY
     * as majors: solid direction-coloured box, full-strength bars.
     */
    emphasis?: 'major' | 'mirror';
    /** Direction colour used for the major highlight and role badges. */
    accent?: string;
    /**
     * Strength-line label override — when the MAJOR side displays custom
     * data (a barrier other than the prediction), the strength line reads
     * e.g. "Major data UNDER 5" instead of the prediction title.
     */
    strengthLabel?: string;
    /** Accessible chart-label override for custom major data ("data UNDER 5"). */
    chartTitle?: string;
};

const buildOverUnderBars = (counts: number[], barrier: number) => {
    let overCount = 0;
    let underCount = 0;
    let equalCount = 0;
    counts.forEach((count, digit) => {
        if (digit > barrier) overCount += count;
        else if (digit < barrier) underCount += count;
        else equalCount += count;
    });
    const total = overCount + underCount + equalCount;
    if (!total) return null;
    return {
        sampleSize: total,
        bars: [
            { label: 'OVER', percentage: (overCount / total) * 100, color: OU_OVER_BAR_COLOR },
            { label: 'UNDER', percentage: (underCount / total) * 100, color: OU_UNDER_BAR_COLOR },
            { label: 'EQUAL', percentage: (equalCount / total) * 100, color: OU_EQUAL_BAR_COLOR },
        ],
    };
};

const ouAccentFor = (direction: 'over' | 'under') =>
    direction === 'over' ? OU_OVER_BAR_COLOR : OU_UNDER_BAR_COLOR;

export const OU_MIRROR_FOOTNOTE =
    'Mirror = opposite side at barrier 9 - N (Over 0 mirrors Under 9 ... Over 8 mirrors Under 1).';

// ───────────── Configurable MIRROR barrier ─────────────
// The MIRROR side of a MAJOR vs MIRROR pair is user-configurable through
// a dropdown holding EVERY prediction barrier: Over 0 … Over 8 and
// Under 9 … Under 1. By default the mirror follows the prediction — the
// opposite side at barrier 9 − N (Over 3 mirrors Under 6) — and it
// re-defaults automatically the moment the user changes the prediction
// side or barrier. Until then any barrier picked from the dropdown stays
// put, so the user can compare e.g. OVER 1 vs OVER 2 or OVER 1 vs
// UNDER 3 against the same live distribution. Selecting the prediction
// itself (e.g. Over 3 mirrored against Over 3) renders both sides
// identically as majors.

export type MirrorBarrierSelection = {
    direction: 'over' | 'under';
    barrier: number;
};

// Every barrier offered by the mirror dropdown: all Over barriers
// (0 – 8) and all Under barriers (9 – 1).
const MIRROR_OVER_BARRIERS = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const MIRROR_UNDER_BARRIERS = [9, 8, 7, 6, 5, 4, 3, 2, 1];

const mirrorOptionKey = (direction: 'over' | 'under', barrier: number) => `${direction}:${barrier}`;

const parseMirrorOptionKey = (key: string): MirrorBarrierSelection | null => {
    const separator = key.indexOf(':');
    if (separator < 0) return null;
    const direction = key.slice(0, separator);
    const barrier = Number(key.slice(separator + 1));
    if ((direction !== 'over' && direction !== 'under') || !Number.isInteger(barrier) || barrier < 0 || barrier > 9) {
        return null;
    }
    return { direction, barrier };
};

const clampBarrier = (barrier: number) => Math.max(0, Math.min(9, Math.round(barrier)));

// Default mirror of a prediction: the opposite side at barrier 9 − N.
export const defaultMirrorOf = (prediction: 'over' | 'under', barrier: number): MirrorBarrierSelection => ({
    direction: prediction === 'over' ? 'under' : 'over',
    barrier: 9 - clampBarrier(barrier),
});

const sameMirrorSelection = (
    left: MirrorBarrierSelection | null | undefined,
    right: MirrorBarrierSelection | null | undefined
) => Boolean(left && right && left.direction === right.direction && left.barrier === right.barrier);

// Mirror-barrier dropdown state. A custom selection survives ticks, card
// folds and market switches, but resets to the DEFAULT mirror the moment
// the prediction side or effective barrier changes (manual edit,
// ranked-digit resolution, prediction flip) — "first mirror by default,
// then leave the user to override".
const useMirrorBarrierSelection = (
    prediction: 'over' | 'under' | null | undefined,
    barrier: number
): { mirrorSelection: MirrorBarrierSelection | null; setMirrorSelection: (selection: MirrorBarrierSelection) => void } => {
    const predictionKey = prediction ? `${prediction}:${clampBarrier(barrier)}` : null;
    const [state, setState] = useState<{ predictionKey: string | null; custom: MirrorBarrierSelection | null }>({
        predictionKey: null,
        custom: null,
    });
    // Adjust during render (React's recommended pattern for prop-derived
    // state): a changed prediction key synchronously drops the custom
    // selection, so the mirror never flashes a stale custom barrier
    // against a freshly changed prediction.
    if (state.predictionKey !== predictionKey) {
        setState({ predictionKey, custom: null });
    }
    return {
        mirrorSelection: prediction
            ? (state.predictionKey === predictionKey ? state.custom : null) ?? defaultMirrorOf(prediction, barrier)
            : null,
        setMirrorSelection: (selection: MirrorBarrierSelection) => setState({ predictionKey, custom: selection }),
    };
};

// Major-DATA barrier dropdown state — the analysis-only companion of the
// mirror dropdown. The MAJOR section's histogram can display the
// distribution of ANY prediction barrier (a "what if" view — e.g.
// analysing the more risky Under 5 while purchasing the less risky
// Over 3 configured in the panel), while the actual prediction — the
// side + barrier the bot purchases with — stays completely untouched.
// By default the data follows the prediction itself; a custom selection
// survives ticks, card folds and market switches, and resets to the
// prediction the moment the prediction side or effective barrier changes
// (manual edit, ranked-digit resolution, prediction flip).
const useMajorDataSelection = (
    prediction: 'over' | 'under' | null | undefined,
    barrier: number
): { majorDataSelection: MirrorBarrierSelection | null; setMajorDataSelection: (selection: MirrorBarrierSelection) => void } => {
    const predictionKey = prediction ? `${prediction}:${clampBarrier(barrier)}` : null;
    const [state, setState] = useState<{ predictionKey: string | null; custom: MirrorBarrierSelection | null }>({
        predictionKey: null,
        custom: null,
    });
    // Adjust during render (same pattern as the mirror hook): a changed
    // prediction key synchronously drops the custom data selection, so
    // the major histogram never flashes a stale custom barrier against
    // a freshly changed prediction.
    if (state.predictionKey !== predictionKey) {
        setState({ predictionKey, custom: null });
    }
    return {
        majorDataSelection: prediction
            ? (state.predictionKey === predictionKey ? state.custom : null) ?? {
                  direction: prediction,
                  barrier: clampBarrier(barrier),
              }
            : null,
        setMajorDataSelection: (selection: MirrorBarrierSelection) => setState({ predictionKey, custom: selection }),
    };
};

// The shared barrier dropdown — every prediction barrier in one menu:
// Over 0 … Over 8 and Under 9 … Under 1 (plus the degenerate Over 9 /
// Under 0, listed only while they are the active value of an edge
// prediction). Used as the MIRROR side's live title AND as the MAJOR
// side's Data selector — it always shows the live barrier (default or
// custom) of whichever side it drives.
const BarrierSelect = ({
    value,
    onChange,
    wrapClassName,
    selectClassName,
    chevronClassName,
    ariaLabel,
}: {
    value: MirrorBarrierSelection;
    onChange: (selection: MirrorBarrierSelection) => void;
    wrapClassName: string;
    selectClassName: string;
    chevronClassName: string;
    ariaLabel: string;
}) => {
    const selectId = useId();
    const overBarriers =
        value.direction === 'over' && value.barrier === 9 ? [...MIRROR_OVER_BARRIERS, 9] : MIRROR_OVER_BARRIERS;
    const underBarriers =
        value.direction === 'under' && value.barrier === 0 ? [...MIRROR_UNDER_BARRIERS, 0] : MIRROR_UNDER_BARRIERS;
    return (
        <span className={wrapClassName}>
            <select
                id={selectId}
                className={selectClassName}
                value={mirrorOptionKey(value.direction, value.barrier)}
                aria-label={ariaLabel}
                onChange={event => {
                    const parsed = parseMirrorOptionKey(event.target.value);
                    if (parsed) onChange(parsed);
                }}
            >
                <optgroup label='Over'>
                    {overBarriers.map(barrier => (
                        <option key={mirrorOptionKey('over', barrier)} value={mirrorOptionKey('over', barrier)}>
                            {`Over ${barrier}`}
                        </option>
                    ))}
                </optgroup>
                <optgroup label='Under'>
                    {underBarriers.map(barrier => (
                        <option key={mirrorOptionKey('under', barrier)} value={mirrorOptionKey('under', barrier)}>
                            {`Under ${barrier}`}
                        </option>
                    ))}
                </optgroup>
            </select>
            <Icon icon='IcChevronDown' className={chevronClassName} />
        </span>
    );
};

// The MAJOR section's live control — the actual prediction, then the
// data barrier. The prediction line ("PREDICTING OVER 3" + MAJOR badge)
// is the user's REAL configured prediction and is never editable here:
// the bot always purchases with the panel-configured prediction barrier.
// The Data dropdown below it switches ONLY the distribution displayed in
// the major histogram — default: the prediction itself; custom: any
// barrier (Over 0 … 8, Under 9 … 1), marked with a CUSTOM chip so the
// split between "predicting X" and "viewing data Y" is instantly
// visible at first glance.
const MajorDataControl = ({
    prediction,
    barrier,
    dataSelection,
    onChangeDataSelection,
}: {
    prediction: 'over' | 'under';
    barrier: number;
    dataSelection: MirrorBarrierSelection;
    onChangeDataSelection: (selection: MirrorBarrierSelection) => void;
}) => {
    const clamped = clampBarrier(barrier);
    const isCustom = dataSelection.direction !== prediction || dataSelection.barrier !== clamped;
    const accent = ouAccentFor(prediction);
    return (
        <span className='dtl__histogram-major-control'>
            <span className='dtl__histogram-major-prediction-row'>
                <span className='dtl__histogram-major-prediction' style={{ color: accent }}>
                    {`PREDICTING ${prediction.toUpperCase()} ${clamped}`}
                </span>
                <span
                    className={classNames('dtl__histogram-role-badge', 'dtl__histogram-role-badge--major')}
                    style={{ color: accent, borderColor: `${accent}66`, background: `${accent}1a` }}
                >
                    MAJOR
                </span>
            </span>
            <span className='dtl__histogram-major-data-row'>
                <span className='dtl__histogram-major-data-label'>Data</span>
                <BarrierSelect
                    value={dataSelection}
                    onChange={onChangeDataSelection}
                    wrapClassName='dtl__histogram-major-select-wrap'
                    selectClassName='dtl__histogram-major-select'
                    chevronClassName='dtl__histogram-major-select-chevron'
                    ariaLabel='Major data barrier'
                />
                {isCustom ? <span className='dtl__histogram-major-custom-chip'>CUSTOM</span> : null}
            </span>
        </span>
    );
};

// Subtitle suffix for a MAJOR side displaying custom data — the card
// header keeps the prediction identity first and notes the data barrier
// in brackets, e.g. "OVER 3 (data UNDER 5) vs UNDER 6 · 1000 of 1000 ticks".
const majorDataSuffix = (
    prediction: 'over' | 'under' | null | undefined,
    barrier: number,
    dataSelection: MirrorBarrierSelection | null | undefined
): string => {
    if (!prediction || !dataSelection) return '';
    const clamped = clampBarrier(barrier);
    if (dataSelection.direction === prediction && dataSelection.barrier === clamped) return '';
    return ` (data ${dataSelection.direction.toUpperCase()} ${dataSelection.barrier})`;
};

// Footer note for MAJOR vs MIRROR cards — reflects the LIVE mirror mode:
// the default mirror (9 − N rule), a custom dropdown selection, or the
// identical case where the mirror matches the prediction itself.
const mirrorFooterFor = (
    prediction: 'over' | 'under' | null | undefined,
    barrier: number,
    mirrorSelection: MirrorBarrierSelection | null
): React.ReactNode => {
    if (!prediction || !mirrorSelection) return null;
    if (sameMirrorSelection(mirrorSelection, { direction: prediction, barrier: clampBarrier(barrier) })) {
        return `Mirror = your prediction (${mirrorSelection.direction.toUpperCase()} ${mirrorSelection.barrier}): both sides are identical majors.`;
    }
    if (sameMirrorSelection(mirrorSelection, defaultMirrorOf(prediction, barrier))) {
        return OU_MIRROR_FOOTNOTE;
    }
    return `Mirror is custom-set to ${mirrorSelection.direction.toUpperCase()} ${mirrorSelection.barrier} — changing the prediction side or barrier restores the default mirror.`;
};

// Combined footer for the MAJOR vs MIRROR cards — reflects BOTH live
// dropdown modes: the MAJOR side's data barrier (default: the prediction
// itself; custom: any barrier picked from the major Data dropdown, with
// an explicit reminder that the bot always uses the configured
// prediction barrier) followed by the mirror note.
const ouPairFooterFor = (
    prediction: 'over' | 'under' | null | undefined,
    barrier: number,
    majorDataSelection: MirrorBarrierSelection | null | undefined,
    mirrorSelection: MirrorBarrierSelection | null
): React.ReactNode => {
    if (!prediction) return null;
    const clamped = clampBarrier(barrier);
    const majorNote =
        majorDataSelection && (majorDataSelection.direction !== prediction || majorDataSelection.barrier !== clamped)
            ? `Major data is custom (${majorDataSelection.direction.toUpperCase()} ${majorDataSelection.barrier}) — your prediction stays ${prediction.toUpperCase()} ${clamped}; the bot always uses your configured prediction barrier.`
            : `Major data = your prediction (${prediction.toUpperCase()} ${clamped}).`;
    const mirrorNote = mirrorFooterFor(prediction, barrier, mirrorSelection);
    return mirrorNote ? `${majorNote} ${mirrorNote}` : majorNote;
};

// Builds the MAJOR + MIRROR section pair for a single-barrier prediction.
// Default mirror rule: Over X mirrors Under 9 − X (Over 0 ↔ Under 9 …
// Over 8 ↔ Under 1); `mirrorSelection` overrides it with any barrier the
// user picked from the mirror dropdown. When no side has been chosen yet,
// the pair renders NEUTRALLY (no MAJOR/MIRROR emphasis) so the card never
// invents a prediction — a hint tells the user to pick Over or Under to
// highlight their major side.
export const buildOverUnderMirrorSections = (
    prediction: 'over' | 'under' | null | undefined,
    barrier: number,
    mirrorSelection?: MirrorBarrierSelection | null,
    majorDataSelection?: MirrorBarrierSelection | null
): OverUnderHistogramSection[] => {
    const clamped = clampBarrier(barrier);
    const mirror = 9 - clamped;
    if (prediction === 'over' || prediction === 'under') {
        const opposite = prediction === 'over' ? 'under' : 'over';
        const selection = mirrorSelection ?? { direction: opposite, barrier: mirror };
        // Mirroring the prediction itself (e.g. Over 3 vs Over 3): both
        // sides render IDENTICALLY as majors — same solid direction-
        // coloured box, same accent, full-strength bars on both sections.
        const identical = selection.direction === prediction && selection.barrier === clamped;
        // MAJOR data view — defaults to the prediction itself. A custom
        // selection swaps ONLY the displayed distribution (barrier +
        // win-side direction for the strength line); the prediction
        // identity (title, accent, MAJOR badge) always stays the user's
        // configured prediction — the bot never trades off the histogram.
        const data = majorDataSelection ?? { direction: prediction, barrier: clamped };
        const dataIsPrediction = data.direction === prediction && data.barrier === clamped;
        const dataTitle = `data ${data.direction.toUpperCase()} ${data.barrier}`;
        return [
            {
                key: 'major',
                label: prediction.toUpperCase(),
                title: `${prediction.toUpperCase()} ${clamped}`,
                barrier: data.barrier,
                direction: data.direction,
                role: 'major',
                accent: ouAccentFor(prediction),
                ...(dataIsPrediction ? {} : { strengthLabel: dataTitle, chartTitle: dataTitle }),
            },
            {
                key: 'mirror',
                label: selection.direction.toUpperCase(),
                title: `${selection.direction.toUpperCase()} ${selection.barrier}`,
                barrier: selection.barrier,
                direction: selection.direction,
                role: 'mirror',
                emphasis: identical ? 'major' : 'mirror',
                accent: ouAccentFor(selection.direction),
            },
        ];
    }
    return [
        { key: 'over-side', label: 'OVER', title: `OVER ${clamped}`, barrier: clamped, direction: 'over' },
        { key: 'under-side', label: 'UNDER', title: `UNDER ${mirror}`, barrier: mirror, direction: 'under' },
    ];
};

// Basic Over/Under contract — consumes the shared tick stream (same
// source as OverUnderPanel) and resolves the effective prediction
// barrier exactly like the trade logic: the manual barrier value, or
// the ranked digit resolved from the same tick window when the config
// is in Ranked Digit mode. The card is split into TWO EQUAL sections —
// the MAJOR side (the user's chosen Over/Under prediction from the
// Over/Under Trading panel) and its MIRROR (default: the opposite side
// at barrier 9 − N; configurable to ANY prediction barrier via the
// mirror dropdown, re-defaulting whenever the prediction changes) — so
// the user can measure the strength of their major side against any
// mirror side in real time. The MAJOR side's Data dropdown can
// additionally repoint ONLY the displayed distribution to any barrier
// (default: the prediction itself) — the actual prediction barrier the
// bot purchases with is never changed from the histogram.

export const OverUnderHistogramCard = ({
    tickCount,
    barrier,
    barrierMode,
    barrierRank,
    prediction,
    persistenceKey,
}: {
    tickCount: number;
    barrier: number;
    barrierMode: 'manual' | 'ranked';
    barrierRank: PercentageRank;
    prediction?: 'over' | 'under' | null;
    persistenceKey: string;
}) => {
    const { quotes, decimalPlaces, isLoading, error } = useDigitAnalysisContext();

    // Digit derivation + effective barrier — identical to the trade
    // logic (manual barrier, or the ranked digit resolved over the same
    // tick window). Kept separate from the section builder so the mirror
    // dropdown state can key off the EFFECTIVE barrier (ranked mode
    // resolves it live from the stream).
    const derived = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        // Same digit derivation as OverUnderPanel (q.toFixed(dp).slice(-1)).
        const digits = relevant.map(quote => Number(quote.toFixed(dp).slice(-1)));
        const counts = new Array(10).fill(0) as number[];
        let total = 0;
        digits.forEach(digit => {
            if (Number.isInteger(digit) && digit >= 0 && digit <= 9) {
                counts[digit] += 1;
                total += 1;
            }
        });
        if (!total) return null;
        // Effective barrier — manual value, or the ranked resolution used
        // by the trade logic (getRankedDigitsFromDigits over the same window).
        let effectiveBarrier = barrier;
        if (barrierMode === 'ranked') {
            try {
                const ranked = getRankedDigitsFromDigits(digits, tickCount, barrierRank);
                if (ranked && ranked.length > 0 && typeof ranked[0] === 'number') effectiveBarrier = ranked[0];
            } catch { /* fall through to the manual barrier value */ }
        }
        return { counts, total, effectiveBarrier };
    }, [quotes, decimalPlaces, tickCount, barrier, barrierMode, barrierRank]);

    const effectiveBarrier = derived?.effectiveBarrier ?? barrier;
    const { mirrorSelection, setMirrorSelection } = useMirrorBarrierSelection(prediction, effectiveBarrier);
    const { majorDataSelection, setMajorDataSelection } = useMajorDataSelection(prediction, effectiveBarrier);

    const prepared = useMemo(() => {
        if (!derived) return null;
        const sections = buildOverUnderMirrorSections(prediction, effectiveBarrier, mirrorSelection, majorDataSelection);
        const majorTitle = sections[0].title ?? `Barrier ${effectiveBarrier}`;
        const mirrorTitle = sections[1]?.title ?? '';
        return {
            distribution: { counts: derived.counts, percentages: [] as number[], sampleSize: derived.total },
            sections,
            subtitle: `${majorTitle}${majorDataSuffix(prediction, effectiveBarrier, majorDataSelection)} vs ${mirrorTitle} · ${derived.total} of ${tickCount} ticks`,
        };
    }, [derived, prediction, effectiveBarrier, mirrorSelection, majorDataSelection, tickCount]);

    const footer =
        ouPairFooterFor(prediction, effectiveBarrier, majorDataSelection, mirrorSelection) ??
        'Select Over or Under in the Over/Under Trading panel to highlight your major side.';

    const emptyMessage = isLoading ? 'Loading...' : (error ?? 'Waiting for data...');

    if (!prepared) {
        return (
            <CollapsibleCard
                title='Over/Under Histogram'
                subtitle={`0 of ${tickCount} ticks`}
                defaultOpen={false}
                persistenceKey={persistenceKey}
            >
                <HistogramEmptyState message={emptyMessage} />
            </CollapsibleCard>
        );
    }

    return (
        <OverUnderBarrierHistogramCard
            sections={prepared.sections}
            distribution={prepared.distribution}
            tickCount={tickCount}
            persistenceKey={persistenceKey}
            subtitle={prepared.subtitle}
            footer={footer}
            emptyMessage={emptyMessage}
            mirrorControl={
                prediction && mirrorSelection ? (
                    <BarrierSelect
                        value={mirrorSelection}
                        onChange={setMirrorSelection}
                        wrapClassName='dtl__histogram-mirror-select-wrap'
                        selectClassName='dtl__histogram-mirror-select'
                        chevronClassName='dtl__histogram-mirror-select-chevron'
                        ariaLabel='Mirror barrier'
                    />
                ) : undefined
            }
            majorControl={
                prediction && majorDataSelection ? (
                    <MajorDataControl
                        prediction={prediction}
                        barrier={effectiveBarrier}
                        dataSelection={majorDataSelection}
                        onChangeDataSelection={setMajorDataSelection}
                    />
                ) : undefined
            }
        />
    );
};

// Generic barrier histogram card driven by pre-resolved sections.
// One section renders a single full-width histogram; two sections split
// the card into TWO EQUAL columns (e.g. one for the Over barrier and one
// for the Under barrier), each with its own three O/U/E bars computed
// from the same real-time distribution of the current market.
// Sections carrying a MAJOR/MIRROR role get the emphasis treatment:
// the MAJOR side (user's chosen prediction) is boxed with its direction
// colour and a MAJOR badge, while the MIRROR side is dashed, dimmed and
// badged MIRROR — instantly differentiable at a glance. A mirror set to
// the prediction itself renders IDENTICALLY as a major instead. When a
// `mirrorControl` is provided (the mirror barrier dropdown), it replaces
// the MIRROR section's static title with the live dropdown; when a
// `majorControl` is provided (the prediction line + Data dropdown), it
// replaces the MAJOR section's static title — carrying its own MAJOR
// badge — so the actual prediction stays vivid while the Data dropdown
// switches only the displayed distribution.

type OverUnderBarsResult = ReturnType<typeof buildOverUnderBars>;

const sectionWinPercentage = (
    section: OverUnderHistogramSection,
    result: NonNullable<OverUnderBarsResult>
): number | null => {
    if (section.direction === 'over') return result.bars[0].percentage;
    if (section.direction === 'under') return result.bars[1].percentage;
    return null;
};

export const OverUnderBarrierHistogramCard = ({
    sections,
    distribution,
    tickCount,
    persistenceKey,
    subtitle,
    footer,
    emptyMessage = 'Waiting for data...',
    mirrorControl,
    majorControl,
}: {
    sections: OverUnderHistogramSection[];
    distribution: DistributionSnapshotLike;
    tickCount: number;
    persistenceKey: string;
    subtitle?: string;
    footer?: React.ReactNode;
    emptyMessage?: string;
    /** Live barrier dropdown rendered as the MIRROR section's title (configurable mirror). */
    mirrorControl?: React.ReactNode;
    /** Prediction line + Data dropdown rendered as the MAJOR section's title (analysis-only data view). */
    majorControl?: React.ReactNode;
}) => {
    const results = useMemo(
        () =>
            sections.map(section => ({
                section,
                result: distribution?.counts?.length ? buildOverUnderBars(distribution.counts, section.barrier) : null,
            })),
        [sections, distribution]
    );
    const sampleSize = results.length && results[0].result ? results[0].result.sampleSize : 0;
    const isDual = sections.length === 2;

    // Win-side strength line for MAJOR vs MIRROR cards: each side's
    // directional bar (the OVER bar for an Over prediction, the UNDER bar
    // for an Under prediction) is that side's winning percentage, so the
    // line reads the major side's strength directly against its mirror.
    const major = results.find(item => item.section.role === 'major');
    const mirror = results.find(item => item.section.role === 'mirror');
    const strengthLine =
        major?.result && mirror?.result ? (
            <div className='dtl__histogram-strength' role='status'>
                <span
                    className='dtl__histogram-strength-item'
                    style={major.section.accent ? { color: major.section.accent } : undefined}
                >
                    {`Major ${major.section.strengthLabel ?? major.section.title}: ${(sectionWinPercentage(major.section, major.result) ?? 0).toFixed(1)}%`}
                </span>
                <span className='dtl__histogram-strength-sep' aria-hidden='true'>
                    ·
                </span>
                <span
                    className='dtl__histogram-strength-item dtl__histogram-strength-item--mirror'
                    style={mirror.section.accent ? { color: mirror.section.accent } : undefined}
                >
                    {`Mirror ${mirror.section.title}: ${(sectionWinPercentage(mirror.section, mirror.result) ?? 0).toFixed(1)}%`}
                </span>
            </div>
        ) : null;

    return (
        <CollapsibleCard
            title='Over/Under Histogram'
            subtitle={subtitle ?? `${sampleSize} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {sampleSize > 0 ? (
                <>
                    <div className={classNames('dtl__histogram-dual', { 'dtl__histogram-dual--single': !isDual })}>
                        {results.map(({ section, result }) => {
                            // Visual treatment: normally the section's role, but a
                            // mirror set to the prediction itself renders
                            // IDENTICALLY as a major (emphasis override).
                            const emphasis = section.emphasis ?? section.role;
                            return (
                                <div
                                    key={section.key}
                                    className={classNames('dtl__histogram-dual-section', {
                                        [`dtl__histogram-dual-section--${emphasis}`]: emphasis,
                                    })}
                                    style={
                                        emphasis === 'major' && section.accent
                                            ? { borderColor: section.accent, background: `${section.accent}14` }
                                            : undefined
                                    }
                                >
                                    <div className='dtl__histogram-section-title'>
                                        {section.role === 'major' && majorControl ? (
                                            // The major control carries its own MAJOR badge
                                            // (prediction line + Data dropdown).
                                            majorControl
                                        ) : (
                                            <>
                                                {section.role === 'mirror' && mirrorControl
                                                    ? mirrorControl
                                                    : (section.title ?? `${section.label} · Barrier ${section.barrier}`)}
                                                {section.role ? (
                                                    <span
                                                        className={classNames(
                                                            'dtl__histogram-role-badge',
                                                            `dtl__histogram-role-badge--${section.role}`
                                                        )}
                                                        style={
                                                            emphasis === 'major' && section.accent
                                                                ? {
                                                                      color: section.accent,
                                                                      borderColor: `${section.accent}66`,
                                                                      background: `${section.accent}1a`,
                                                                  }
                                                                : undefined
                                                        }
                                                    >
                                                        {section.role === 'major' ? 'MAJOR' : 'MIRROR'}
                                                    </span>
                                                ) : null}
                                            </>
                                        )}
                                    </div>
                                    {result ? (
                                        <DistributionHistogram
                                            bars={result.bars}
                                            chartLabel={`${section.chartTitle ?? section.title ?? section.label} barrier ${section.barrier} over versus under versus equal distribution histogram`}
                                        />
                                    ) : (
                                        <HistogramEmptyState message='Waiting for data...' />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {strengthLine}
                    {footer ? <div className='dtl__histogram-mirror-footer'>{footer}</div> : null}
                </>
            ) : (
                <HistogramEmptyState message={emptyMessage} />
            )}
        </CollapsibleCard>
    );
};

// Over and Under Tool card — resolves its prediction barrier section(s)
// from the tool's live state:
//   • Manual mode: TWO EQUAL sections — the MAJOR side (the user's
//     manual prediction: Over/Under side + manual barrier) and its
//     MIRROR (default: the opposite side at barrier 9 − N; configurable
//     to ANY prediction barrier via the mirror dropdown, re-defaulting
//     whenever the manual prediction changes), exactly like the basic
//     Over/Under contract card. The MAJOR side's Data dropdown can
//     additionally repoint ONLY the displayed distribution to any
//     barrier (default: the prediction itself) — the actual prediction
//     the bot purchases with is never changed from the histogram.
//   • Automated-barriers mode: TWO EQUAL sections (Over / Under), one per
//     prediction side. Each side's barrier is resolved from the locked
//     (or scanner-selected) market's eligible barriers, falling back to
//     the user-enabled auto barriers, then to the base barriers. The
//     distribution is the tool's own snapshot of the current
//     selected/armed/locked market, so both sections update in real time.
//     Neither dropdown is available in this mode.

const OU_OVER_BARRIER_PREFERENCE = ['over_3', 'over_2', 'over_4'] as const;
const OU_UNDER_BARRIER_PREFERENCE = ['under_6', 'under_7', 'under_5'] as const;
const OU_OVER_BARRIER_DEFAULT = 3;
const OU_UNDER_BARRIER_DEFAULT = 6;

const pickOuSideBarrier = (
    preference: readonly string[],
    fallback: number,
    ...sources: Array<string[] | null | undefined>
): number => {
    for (const source of sources) {
        if (!source?.length) continue;
        for (const key of preference) {
            if (source.includes(key)) return Number(key.split('_')[1]);
        }
    }
    return fallback;
};

export const OverUnderToolHistogramCard = ({
    distribution,
    tickCount,
    autoPurchase,
    manualBarrier,
    manualPrediction,
    enabledAutoBarriers,
    lockedEligibleBarriers,
    persistenceKey,
}: {
    distribution: DistributionSnapshotLike;
    tickCount: number;
    autoPurchase: boolean;
    manualBarrier: number;
    manualPrediction?: 'over' | 'under' | null;
    enabledAutoBarriers: Record<string, boolean>;
    lockedEligibleBarriers: string[] | null | undefined;
    persistenceKey: string;
}) => {
    // Manual-mode barrier dropdowns — the mirror AND the major Data
    // selector live ONLY in manual mode; auto-purchase keeps its legacy
    // two-section layout untouched.
    const { mirrorSelection, setMirrorSelection } = useMirrorBarrierSelection(
        autoPurchase ? null : manualPrediction,
        manualBarrier
    );
    const { majorDataSelection, setMajorDataSelection } = useMajorDataSelection(
        autoPurchase ? null : manualPrediction,
        manualBarrier
    );

    const sections = useMemo<OverUnderHistogramSection[]>(() => {
        if (!autoPurchase) {
            // Manual mode — MAJOR + MIRROR pair around the user's manual
            // prediction (side + barrier); the mirror defaults to the
            // opposite side at 9 − N and re-defaults on every prediction
            // change, until the user picks a custom barrier from the
            // dropdown. The major's Data dropdown (analysis-only) can
            // point the displayed distribution at any other barrier.
            return buildOverUnderMirrorSections(manualPrediction, manualBarrier, mirrorSelection, majorDataSelection);
        }
        const enabledKeys = Object.entries(enabledAutoBarriers || {})
            .filter(([, enabled]) => enabled)
            .map(([key]) => key);
        const overBarrier = pickOuSideBarrier(OU_OVER_BARRIER_PREFERENCE, OU_OVER_BARRIER_DEFAULT, lockedEligibleBarriers, enabledKeys);
        const underBarrier = pickOuSideBarrier(OU_UNDER_BARRIER_PREFERENCE, OU_UNDER_BARRIER_DEFAULT, lockedEligibleBarriers, enabledKeys);
        return [
            { key: 'over', label: 'OVER', barrier: overBarrier },
            { key: 'under', label: 'UNDER', barrier: underBarrier },
        ];
    }, [autoPurchase, manualBarrier, manualPrediction, mirrorSelection, majorDataSelection, enabledAutoBarriers, lockedEligibleBarriers]);

    if (!autoPurchase) {
        const majorTitle = sections[0].title ?? `Barrier ${manualBarrier}`;
        const mirrorTitle = sections[1]?.title ?? '';
        const sampleSize = distribution?.sampleSize ?? 0;
        return (
            <OverUnderBarrierHistogramCard
                sections={sections}
                distribution={distribution}
                tickCount={tickCount}
                persistenceKey={persistenceKey}
                subtitle={`${majorTitle}${majorDataSuffix(manualPrediction, manualBarrier, majorDataSelection)} vs ${mirrorTitle} · ${sampleSize} of ${tickCount} ticks`}
                footer={
                    ouPairFooterFor(manualPrediction, manualBarrier, majorDataSelection, mirrorSelection) ??
                    'Select Over or Under under Manual Trading to highlight your major side.'
                }
                mirrorControl={
                    manualPrediction && mirrorSelection ? (
                        <BarrierSelect
                            value={mirrorSelection}
                            onChange={setMirrorSelection}
                            wrapClassName='dtl__histogram-mirror-select-wrap'
                            selectClassName='dtl__histogram-mirror-select'
                            chevronClassName='dtl__histogram-mirror-select-chevron'
                            ariaLabel='Mirror barrier'
                        />
                    ) : undefined
                }
                majorControl={
                    manualPrediction && majorDataSelection ? (
                        <MajorDataControl
                            prediction={manualPrediction}
                            barrier={manualBarrier}
                            dataSelection={majorDataSelection}
                            onChangeDataSelection={setMajorDataSelection}
                        />
                    ) : undefined
                }
            />
        );
    }

    return (
        <OverUnderBarrierHistogramCard
            sections={sections}
            distribution={distribution}
            tickCount={tickCount}
            persistenceKey={persistenceKey}
        />
    );
};

// ───────────── Context-based cards (basic contracts) ─────────────
// Consume the shared tick stream — identical source to Last10Digits
// and EvenOddPanel (no second subscription).

export const EvenOddHistogramCard = ({ tickCount, persistenceKey }: { tickCount: number; persistenceKey: string }) => {
    const { quotes, decimalPlaces, isLoading, error } = useDigitAnalysisContext();
    const { confirmationHistory, setConfirmationHistory } = useConfirmationHistory(persistenceKey);

    // PRIMARY — the existing Trading Lab tick-history window. The
    // calculation is byte-identical to the card's original single
    // histogram (same parity derivation as EvenOddPanel).
    const primary = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        let evenCount = 0;
        relevant.forEach(quote => {
            const digit = Number(quote.toFixed(dp).slice(-1));
            if (digit % 2 === 0) evenCount += 1;
        });
        const total = relevant.length;
        const oddCount = total - evenCount;
        if (!total) return null;
        return {
            sampleSize: total,
            bars: [
                { label: 'EVEN', percentage: (evenCount / total) * 100, color: EVEN_BAR_COLOR },
                { label: 'ODD', percentage: (oddCount / total) * 100, color: ODD_BAR_COLOR },
            ],
        };
    }, [quotes, decimalPlaces, tickCount]);

    // CONFIRMATION — the short-term window over the latest
    // `confirmationHistory` ticks. Completely independent of tickCount
    // (the primary history): changing either never changes the other.
    const confirmation = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-confirmationHistory);
        if (!relevant.length) return null;
        let evenCount = 0;
        relevant.forEach(quote => {
            const digit = Number(quote.toFixed(dp).slice(-1));
            if (digit % 2 === 0) evenCount += 1;
        });
        const total = relevant.length;
        const oddCount = total - evenCount;
        if (!total) return null;
        return {
            sampleSize: total,
            bars: [
                { label: 'EVEN', percentage: (evenCount / total) * 100, color: EVEN_BAR_COLOR },
                { label: 'ODD', percentage: (oddCount / total) * 100, color: ODD_BAR_COLOR },
            ],
        };
    }, [quotes, decimalPlaces, confirmationHistory]);

    if (error) {
        return (
            <CollapsibleCard
                title='Even/Odd Histogram'
                subtitle={`Primary ${primary?.sampleSize ?? 0} of ${tickCount} · Confirmation ${confirmation?.sampleSize ?? 0} of ${confirmationHistory} ticks`}
                defaultOpen={false}
                persistenceKey={persistenceKey}
            >
                <HistogramEmptyState message={error} />
            </CollapsibleCard>
        );
    }

    return (
        <CollapsibleCard
            title='Even/Odd Histogram'
            subtitle={`Primary ${primary?.sampleSize ?? 0} of ${tickCount} · Confirmation ${confirmation?.sampleSize ?? 0} of ${confirmationHistory} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            <div className='dtl__histogram-dual'>
                <div className='dtl__histogram-dual-section dtl__histogram-dual-section--primary'>
                    <HistogramSectionTitle title='PRIMARY / MAJOR DISTRIBUTION' badge='PRIMARY' />
                    {primary ? (
                        <DistributionHistogram bars={primary.bars} chartLabel='Even versus odd primary distribution histogram' />
                    ) : (
                        <HistogramEmptyState message={isLoading ? 'Loading...' : 'Waiting for data...'} />
                    )}
                </div>
                <div className='dtl__histogram-dual-section dtl__histogram-dual-section--confirmation'>
                    <HistogramSectionTitle title='CONFIRMATION DISTRIBUTION' badge='CONFIRMATION' />
                    <ConfirmationHistoryControl value={confirmationHistory} onChange={setConfirmationHistory} />
                    {confirmation ? (
                        <DistributionHistogram bars={confirmation.bars} chartLabel='Even versus odd confirmation distribution histogram' />
                    ) : (
                        <HistogramEmptyState
                            message={
                                confirmationHistory === 0
                                    ? 'Confirmation window is 0 ticks.'
                                    : isLoading
                                      ? 'Loading...'
                                      : 'Waiting for data...'
                            }
                        />
                    )}
                </div>
            </div>
            <div className='dtl__histogram-mirror-footer'>{CONFIRMATION_FOOTNOTE}</div>
        </CollapsibleCard>
    );
};

// ───────────── Quotes-based card (Rise/Fall) ─────────────
// Consumes the same quotes prop as RiseFallPanel and splits into TWO
// sections over the same real-time quote stream (no second pipeline):
//   • PRIMARY / MAJOR — the existing Trading Lab tick-history window
//     (tickCount ticks ⇒ tickCount tick-to-tick movements, so exactly
//     `tickCount` transitions are classified — never tickCount − 1, and
//     never fewer due to equal ticks being dropped). Every movement is
//     accounted for as RISE, FALL or EQUAL — the three percentages always
//     sum to exactly 100% and sampleSize always equals the number of
//     analysed ticks. Zero guessing.
//   • CONFIRMATION — a short-term window over the latest
//     `confirmationHistory` ticks (default 100, editable 0 – 20,000,
//     fully independent of the primary history).

export const RiseFallHistogramCard = ({
    quotes,
    tickCount,
    persistenceKey,
}: {
    quotes: number[];
    tickCount: number;
    persistenceKey: string;
}) => {
    const { confirmationHistory, setConfirmationHistory } = useConfirmationHistory(persistenceKey);

    // PRIMARY — the existing calculation, byte-identical to the card's
    // original single histogram.
    const primary = useMemo(() => {
        // tickCount movements require tickCount + 1 consecutive quotes.
        const relevant = quotes.slice(-(tickCount + 1));
        if (relevant.length < 2) return null;
        let riseCount = 0;
        let fallCount = 0;
        let equalCount = 0;
        for (let i = 1; i < relevant.length; i++) {
            if (relevant[i] > relevant[i - 1]) riseCount += 1;
            else if (relevant[i] < relevant[i - 1]) fallCount += 1;
            else equalCount += 1;
        }
        const total = riseCount + fallCount + equalCount;
        if (!total) return null;
        return {
            sampleSize: total,
            bars: [
                { label: 'RISE', percentage: (riseCount / total) * 100, color: RISE_BAR_COLOR },
                { label: 'FALL', percentage: (fallCount / total) * 100, color: FALL_BAR_COLOR },
                { label: 'EQUAL', percentage: (equalCount / total) * 100, color: EQUAL_BAR_COLOR },
            ],
        };
    }, [quotes, tickCount]);

    // CONFIRMATION — the same classification over the latest
    // `confirmationHistory` ticks. Completely independent of tickCount
    // (the primary history): changing either never changes the other.
    const confirmation = useMemo(() => {
        // confirmationHistory movements require confirmationHistory + 1
        // consecutive quotes.
        const relevant = quotes.slice(-(confirmationHistory + 1));
        if (relevant.length < 2) return null;
        let riseCount = 0;
        let fallCount = 0;
        let equalCount = 0;
        for (let i = 1; i < relevant.length; i++) {
            if (relevant[i] > relevant[i - 1]) riseCount += 1;
            else if (relevant[i] < relevant[i - 1]) fallCount += 1;
            else equalCount += 1;
        }
        const total = riseCount + fallCount + equalCount;
        if (!total) return null;
        return {
            sampleSize: total,
            bars: [
                { label: 'RISE', percentage: (riseCount / total) * 100, color: RISE_BAR_COLOR },
                { label: 'FALL', percentage: (fallCount / total) * 100, color: FALL_BAR_COLOR },
                { label: 'EQUAL', percentage: (equalCount / total) * 100, color: EQUAL_BAR_COLOR },
            ],
        };
    }, [quotes, confirmationHistory]);

    return (
        <CollapsibleCard
            title='Rise/Fall Histogram'
            subtitle={`Primary ${primary?.sampleSize ?? 0} of ${tickCount} · Confirmation ${confirmation?.sampleSize ?? 0} of ${confirmationHistory} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            <div className='dtl__histogram-dual'>
                <div className='dtl__histogram-dual-section dtl__histogram-dual-section--primary'>
                    <HistogramSectionTitle title='PRIMARY / MAJOR DISTRIBUTION' badge='PRIMARY' />
                    {primary ? (
                        <DistributionHistogram bars={primary.bars} chartLabel='Rise versus fall primary distribution histogram' />
                    ) : (
                        <HistogramEmptyState message='Waiting for data...' />
                    )}
                </div>
                <div className='dtl__histogram-dual-section dtl__histogram-dual-section--confirmation'>
                    <HistogramSectionTitle title='CONFIRMATION DISTRIBUTION' badge='CONFIRMATION' />
                    <ConfirmationHistoryControl value={confirmationHistory} onChange={setConfirmationHistory} />
                    {confirmation ? (
                        <DistributionHistogram bars={confirmation.bars} chartLabel='Rise versus fall confirmation distribution histogram' />
                    ) : (
                        <HistogramEmptyState
                            message={confirmationHistory === 0 ? 'Confirmation window is 0 ticks.' : 'Waiting for data...'}
                        />
                    )}
                </div>
            </div>
            <div className='dtl__histogram-mirror-footer'>{CONFIRMATION_FOOTNOTE}</div>
        </CollapsibleCard>
    );
};

// ───────────── Snapshot-based cards (tool workspaces) ─────────────
// Consume the exact distribution object rendered by the existing Live
// Digit Distribution circles (manual window or scanner snapshot).

export const SnapshotHistogramCard = ({
    variant,
    distribution,
    tickCount,
    persistenceKey,
}: {
    variant: 'digits' | 'even-odd';
    distribution: DistributionSnapshotLike;
    tickCount: number;
    persistenceKey: string;
}) => {
    const result = useMemo(() => {
        if (!distribution || distribution.sampleSize <= 0) return null;
        if (variant === 'even-odd') {
            // Same aggregation as EvenOddToolWorkspace's parity analysis.
            const counts = distribution.counts;
            const evenCount = counts[0] + counts[2] + counts[4] + counts[6] + counts[8];
            const oddCount = counts[1] + counts[3] + counts[5] + counts[7] + counts[9];
            const total = evenCount + oddCount;
            if (!total) return null;
            return {
                sampleSize: total,
                bars: [
                    { label: 'EVEN', percentage: (evenCount / total) * 100, color: EVEN_BAR_COLOR },
                    { label: 'ODD', percentage: (oddCount / total) * 100, color: ODD_BAR_COLOR },
                ],
            };
        }
        const percentages = distribution.percentages;
        if (!percentages?.length) return null;
        const ranks = rankDigits(percentages);
        return {
            sampleSize: distribution.sampleSize,
            bars: percentages.map((percentage, digit) => ({
                label: String(digit),
                percentage,
                rank: ranks.get(digit) ?? 10,
            })),
        };
    }, [distribution, variant]);

    return (
        <CollapsibleCard
            title={variant === 'even-odd' ? 'Even/Odd Histogram' : 'Digit Distribution Histogram'}
            subtitle={`${result?.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {result ? (
                <DistributionHistogram
                    bars={result.bars}
                    chartLabel={
                        variant === 'even-odd'
                            ? 'Even versus odd distribution histogram'
                            : 'Last digit distribution histogram'
                    }
                />
            ) : (
                <HistogramEmptyState message='Waiting for data...' />
            )}
        </CollapsibleCard>
    );
};

// ───────────── Match/Differs rank-comparison card ─────────────
// ONE card in the Over/Under dual format: the shared
// dtl__histogram-dual grid splits the card into TWO equal
// side-by-side halves (stacking below 600px) over the SAME configured
// tick history (the existing "Ticks to Analyse" window — there is NO
// primary/confirmation split inside Match/Differs):
//   • LEFT HALF — MOST-APPEARING DIGIT COMPARISON: two independent rank
//     dropdowns (1st … 10th Most Appearing; defaults 1st vs 2nd).
//   • RIGHT HALF — LEAST-APPEARING DIGIT COMPARISON: two independent rank
//     dropdowns (1st … 10th Least Appearing; defaults 1st vs 2nd).
// Both halves carry EQUAL visual weight — there is deliberately NO
// major/minor hierarchy (unlike Over/Under's MAJOR vs MIRROR); they are
// told apart by their titles + MOST/LEAST badges, in the same boxed
// dual-section format, each with its own precise data.
// Ranks are POSITIONS in the live frequency ranking, never permanent
// digits: every render resolves each selected rank to the digit that
// currently holds it, reusing the existing resolveMatchesRank convention
// (deterministic tie-handling: count descending/ascending, then digit
// ascending). Same-rank selections (e.g. 1st vs 1st) are fully supported
// and displayed exactly as configured — the user controls the
// comparison. Digit frequencies come from the same real-time tick
// stream as every other card (no second pipeline, no synthetic data),
// so new ticks update the rankings and both histograms live, and any
// selector change re-resolves immediately.

const MOST_RANK_OPTIONS = MATCHES_RANK_OPTIONS.filter(option => option.value.startsWith('most_'));
const LEAST_RANK_OPTIONS = MATCHES_RANK_OPTIONS.filter(option => option.value.startsWith('least_'));

// Positional comparison colours — the same left/right accent pair the
// lab already uses for two-sided comparisons (indigo vs amber).
const COMPARISON_LEFT_COLOR = '#818cf8';
const COMPARISON_RIGHT_COLOR = '#f59e0b';

// Compact rank dropdown — the same native select + chevron treatment as
// the mirror/major barrier selects, at section-title scale.
const RankSelect = ({
    value,
    options,
    onChange,
    ariaLabel,
}: {
    value: MatchesRank;
    options: Array<{ value: MatchesRank; label: string }>;
    onChange: (value: MatchesRank) => void;
    ariaLabel: string;
}) => (
    <span className='dtl__histogram-rank-select-wrap'>
        <select
            className='dtl__histogram-rank-select'
            value={value}
            aria-label={ariaLabel}
            onChange={event => onChange(event.target.value as MatchesRank)}
        >
            {options.map(option => (
                <option key={option.value} value={option.value}>
                    {option.label}
                </option>
            ))}
        </select>
        <Icon icon='IcChevronDown' className='dtl__histogram-rank-select-chevron' />
    </span>
);

// One half of the dual-split card: a boxed dtl__histogram-dual-section
// (the Over/Under dual format) holding the section title + badge, the
// two independent rank dropdowns with a VS between them, the resolved
// actual digits, and the two-bar comparison histogram of those digits'
// live frequencies.
const RankComparisonSection = ({
    title,
    badge,
    emphasis,
    options,
    leftRank,
    rightRank,
    onLeftRankChange,
    onRightRankChange,
    left,
    right,
    chartLabel,
}: {
    title: string;
    badge: string;
    emphasis: 'most' | 'least';
    options: Array<{ value: MatchesRank; label: string }>;
    leftRank: MatchesRank;
    rightRank: MatchesRank;
    onLeftRankChange: (value: MatchesRank) => void;
    onRightRankChange: (value: MatchesRank) => void;
    left: { digit: number; percentage: number } | null;
    right: { digit: number; percentage: number } | null;
    chartLabel: string;
}) => (
    <div className={classNames('dtl__histogram-dual-section', `dtl__histogram-dual-section--${emphasis}`)}>
        <HistogramSectionTitle title={title} badge={badge} />
        <div className='dtl__histogram-comparison-controls'>
            <RankSelect
                value={leftRank}
                options={options}
                onChange={onLeftRankChange}
                ariaLabel={`${title} first rank`}
            />
            <span className='dtl__histogram-comparison-vs' aria-hidden='true'>
                VS
            </span>
            <RankSelect
                value={rightRank}
                options={options}
                onChange={onRightRankChange}
                ariaLabel={`${title} second rank`}
            />
        </div>
        {left && right ? (
            <>
                <div className='dtl__histogram-comparison-actual' role='status'>
                    {`Actual: Digit ${left.digit} vs Digit ${right.digit}`}
                </div>
                <DistributionHistogram
                    bars={[
                        { label: `DIGIT ${left.digit}`, percentage: left.percentage, color: COMPARISON_LEFT_COLOR },
                        { label: `DIGIT ${right.digit}`, percentage: right.percentage, color: COMPARISON_RIGHT_COLOR },
                    ]}
                    chartLabel={chartLabel}
                />
            </>
        ) : (
            <HistogramEmptyState message='Waiting for data...' />
        )}
    </div>
);

export const MatchDiffersHistogramCard = ({ tickCount, persistenceKey }: { tickCount: number; persistenceKey: string }) => {
    const { quotes, decimalPlaces, isLoading, error } = useDigitAnalysisContext();

    // Four INDEPENDENT rank selections — the two dropdowns inside each
    // section are not linked (any combination, including the same rank on
    // both sides, is valid), and the two sections do not share selections.
    // State lives here, above CollapsibleCard's children, so it survives
    // card folds; it re-resolves against the live ranking on every tick.
    const [mostLeftRank, setMostLeftRank] = useState<MatchesRank>('most_1');
    const [mostRightRank, setMostRightRank] = useState<MatchesRank>('most_2');
    const [leastLeftRank, setLeastLeftRank] = useState<MatchesRank>('least_1');
    const [leastRightRank, setLeastRightRank] = useState<MatchesRank>('least_2');

    // ONE shared dataset: the existing configured tick history drives the
    // digit-frequency snapshot, and BOTH comparison sections resolve
    // their ranks against it (never separate windows).
    const analysis = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        // Same digit derivation as EvenOddHistogramCard / OverUnderHistogramCard.
        const digits = relevant.map(quote => Number(quote.toFixed(dp).slice(-1)));
        const snapshot = createMatchesDistribution(digits, tickCount);
        if (!snapshot.sampleSize) return null;
        return {
            snapshot,
            mostLeft: resolveMatchesRank(snapshot, mostLeftRank),
            mostRight: resolveMatchesRank(snapshot, mostRightRank),
            leastLeft: resolveMatchesRank(snapshot, leastLeftRank),
            leastRight: resolveMatchesRank(snapshot, leastRightRank),
        };
    }, [quotes, decimalPlaces, tickCount, mostLeftRank, mostRightRank, leastLeftRank, leastRightRank]);

    return (
        <CollapsibleCard
            title='Match/Differs Histogram'
            subtitle={`${analysis?.snapshot.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {error ? (
                <HistogramEmptyState message={error} />
            ) : analysis ? (
                <>
                    {/* The Over/Under one-card dual-split format: TWO equal
                        side-by-side halves (dtl__histogram-dual grid) —
                        MOST-APPEARING left, LEAST-APPEARING right, stacking
                        below 600px. No major/minor hierarchy. */}
                    <div className='dtl__histogram-dual'>
                        <RankComparisonSection
                            title='MOST-APPEARING DIGIT COMPARISON'
                            badge='MOST'
                            emphasis='most'
                            options={MOST_RANK_OPTIONS}
                            leftRank={mostLeftRank}
                            rightRank={mostRightRank}
                            onLeftRankChange={setMostLeftRank}
                            onRightRankChange={setMostRightRank}
                            left={analysis.mostLeft}
                            right={analysis.mostRight}
                            chartLabel='Most appearing digit rank comparison histogram'
                        />
                        <RankComparisonSection
                            title='LEAST-APPEARING DIGIT COMPARISON'
                            badge='LEAST'
                            emphasis='least'
                            options={LEAST_RANK_OPTIONS}
                            leftRank={leastLeftRank}
                            rightRank={leastRightRank}
                            onLeftRankChange={setLeastLeftRank}
                            onRightRankChange={setLeastRightRank}
                            left={analysis.leastLeft}
                            right={analysis.leastRight}
                            chartLabel='Least appearing digit rank comparison histogram'
                        />
                    </div>
                    <div className='dtl__histogram-mirror-footer'>
                        Both comparison halves analyse the same configured tick history — each selected rank resolves live to the digit currently holding it.
                    </div>
                </>
            ) : (
                <HistogramEmptyState message={isLoading ? 'Loading...' : 'Waiting for data...'} />
            )}
        </CollapsibleCard>
    );
};
