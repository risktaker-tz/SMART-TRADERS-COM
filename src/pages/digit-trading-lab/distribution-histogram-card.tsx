import React, { useId, useMemo, useState } from 'react';
import classNames from 'classnames';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import Icon from '@/components/shared_ui/icon/icon';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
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
//   • MAJOR  — the user's chosen prediction, e.g. OVER 3.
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

// The mirror-side barrier dropdown — every prediction barrier in one
// menu: Over 0 … Over 8 and Under 9 … Under 1 (plus the degenerate
// Over 9 / Under 0, listed only while they are the active default of an
// edge prediction). It always shows the LIVE mirror barrier — default or
// custom — so it doubles as the mirror section's title.
const MirrorBarrierSelect = ({
    value,
    onChange,
}: {
    value: MirrorBarrierSelection;
    onChange: (selection: MirrorBarrierSelection) => void;
}) => {
    const selectId = useId();
    const overBarriers =
        value.direction === 'over' && value.barrier === 9 ? [...MIRROR_OVER_BARRIERS, 9] : MIRROR_OVER_BARRIERS;
    const underBarriers =
        value.direction === 'under' && value.barrier === 0 ? [...MIRROR_UNDER_BARRIERS, 0] : MIRROR_UNDER_BARRIERS;
    return (
        <span className='dtl__histogram-mirror-select-wrap'>
            <select
                id={selectId}
                className='dtl__histogram-mirror-select'
                value={mirrorOptionKey(value.direction, value.barrier)}
                aria-label='Mirror barrier'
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
            <Icon icon='IcChevronDown' className='dtl__histogram-mirror-select-chevron' />
        </span>
    );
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
    mirrorSelection?: MirrorBarrierSelection | null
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
        return [
            {
                key: 'major',
                label: prediction.toUpperCase(),
                title: `${prediction.toUpperCase()} ${clamped}`,
                barrier: clamped,
                direction: prediction,
                role: 'major',
                accent: ouAccentFor(prediction),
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
// mirror side in real time.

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

    const prepared = useMemo(() => {
        if (!derived) return null;
        const sections = buildOverUnderMirrorSections(prediction, effectiveBarrier, mirrorSelection);
        const majorTitle = sections[0].title ?? `Barrier ${effectiveBarrier}`;
        const mirrorTitle = sections[1]?.title ?? '';
        return {
            distribution: { counts: derived.counts, percentages: [] as number[], sampleSize: derived.total },
            sections,
            subtitle: `${majorTitle} vs ${mirrorTitle} · ${derived.total} of ${tickCount} ticks`,
        };
    }, [derived, prediction, effectiveBarrier, mirrorSelection, tickCount]);

    const footer =
        mirrorFooterFor(prediction, effectiveBarrier, mirrorSelection) ??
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
                    <MirrorBarrierSelect value={mirrorSelection} onChange={setMirrorSelection} />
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
// the MIRROR section's static title with the live dropdown.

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
                    {`Major ${major.section.title}: ${(sectionWinPercentage(major.section, major.result) ?? 0).toFixed(1)}%`}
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
                                    </div>
                                    {result ? (
                                        <DistributionHistogram
                                            bars={result.bars}
                                            chartLabel={`${section.title ?? section.label} barrier ${section.barrier} over versus under versus equal distribution histogram`}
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
//     Over/Under contract card.
//   • Automated-barriers mode: TWO EQUAL sections (Over / Under), one per
//     prediction side. Each side's barrier is resolved from the locked
//     (or scanner-selected) market's eligible barriers, falling back to
//     the user-enabled auto barriers, then to the base barriers. The
//     distribution is the tool's own snapshot of the current
//     selected/armed/locked market, so both sections update in real time.
//     The mirror dropdown is NOT available in this mode.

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
    // Manual-mode mirror barrier — the dropdown lives ONLY in manual mode;
    // auto-purchase keeps its legacy two-section layout untouched.
    const { mirrorSelection, setMirrorSelection } = useMirrorBarrierSelection(
        autoPurchase ? null : manualPrediction,
        manualBarrier
    );

    const sections = useMemo<OverUnderHistogramSection[]>(() => {
        if (!autoPurchase) {
            // Manual mode — MAJOR + MIRROR pair around the user's manual
            // prediction (side + barrier); the mirror defaults to the
            // opposite side at 9 − N and re-defaults on every prediction
            // change, until the user picks a custom barrier from the
            // dropdown.
            return buildOverUnderMirrorSections(manualPrediction, manualBarrier, mirrorSelection);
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
    }, [autoPurchase, manualBarrier, manualPrediction, mirrorSelection, enabledAutoBarriers, lockedEligibleBarriers]);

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
                subtitle={`${majorTitle} vs ${mirrorTitle} · ${sampleSize} of ${tickCount} ticks`}
                footer={
                    mirrorFooterFor(manualPrediction, manualBarrier, mirrorSelection) ??
                    'Select Over or Under under Manual Trading to highlight your major side.'
                }
                mirrorControl={
                    manualPrediction && mirrorSelection ? (
                        <MirrorBarrierSelect value={mirrorSelection} onChange={setMirrorSelection} />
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

    const result = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        // Same parity derivation as EvenOddPanel (digits from toFixed slice).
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

    return (
        <CollapsibleCard
            title='Even/Odd Histogram'
            subtitle={`${result?.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {isLoading ? (
                <HistogramEmptyState message='Loading...' />
            ) : error ? (
                <HistogramEmptyState message={error} />
            ) : result ? (
                <DistributionHistogram bars={result.bars} chartLabel='Even versus odd distribution histogram' />
            ) : (
                <HistogramEmptyState message='Waiting for data...' />
            )}
        </CollapsibleCard>
    );
};

// ───────────── Quotes-based card (Rise/Fall) ─────────────
// Consumes the same quotes prop as RiseFallPanel, but analyses the FULL
// configured tick window: tickCount ticks ⇒ tickCount tick-to-tick
// movements, so exactly `tickCount` transitions are classified (never
// tickCount − 1, and never fewer due to equal ticks being dropped).
// Every movement is accounted for as RISE, FALL or EQUAL — the three
// percentages always sum to exactly 100% and sampleSize always equals
// the number of analysed ticks. Zero guessing.

export const RiseFallHistogramCard = ({
    quotes,
    tickCount,
    persistenceKey,
}: {
    quotes: number[];
    tickCount: number;
    persistenceKey: string;
}) => {
    const result = useMemo(() => {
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

    return (
        <CollapsibleCard
            title='Rise/Fall Histogram'
            subtitle={`${result?.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {result ? (
                <DistributionHistogram bars={result.bars} chartLabel='Rise versus fall distribution histogram' />
            ) : (
                <HistogramEmptyState message='Waiting for data...' />
            )}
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
