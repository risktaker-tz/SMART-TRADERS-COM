import React, { useMemo } from 'react';
import classNames from 'classnames';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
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

export type OverUnderHistogramSection = {
    key: string;
    label: string;
    barrier: number;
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

// Basic Over/Under contract — consumes the shared tick stream (same
// source as OverUnderPanel) and resolves the effective prediction
// barrier exactly like the trade logic: the manual barrier value, or
// the ranked digit resolved from the same tick window when the config
// is in Ranked Digit mode.

export const OverUnderHistogramCard = ({
    tickCount,
    barrier,
    barrierMode,
    barrierRank,
    persistenceKey,
}: {
    tickCount: number;
    barrier: number;
    barrierMode: 'manual' | 'ranked';
    barrierRank: PercentageRank;
    persistenceKey: string;
}) => {
    const { quotes, decimalPlaces, isLoading, error } = useDigitAnalysisContext();

    const result = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        // Same digit derivation as OverUnderPanel (q.toFixed(dp).slice(-1)).
        const digits = relevant.map(quote => Number(quote.toFixed(dp).slice(-1)));
        const counts = new Array(10).fill(0) as number[];
        digits.forEach(digit => {
            if (Number.isInteger(digit) && digit >= 0 && digit <= 9) counts[digit] += 1;
        });
        // Effective barrier — manual value, or the ranked resolution used
        // by the trade logic (getRankedDigitsFromDigits over the same window).
        let effectiveBarrier = barrier;
        if (barrierMode === 'ranked') {
            try {
                const ranked = getRankedDigitsFromDigits(digits, tickCount, barrierRank);
                if (ranked && ranked.length > 0 && typeof ranked[0] === 'number') effectiveBarrier = ranked[0];
            } catch { /* fall through to the manual barrier value */ }
        }
        const bars = buildOverUnderBars(counts, effectiveBarrier);
        if (!bars) return null;
        return { effectiveBarrier, ...bars };
    }, [quotes, decimalPlaces, tickCount, barrier, barrierMode, barrierRank]);

    return (
        <CollapsibleCard
            title='Over/Under Histogram'
            subtitle={`Barrier ${result?.effectiveBarrier ?? barrier} · ${result?.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {isLoading ? (
                <HistogramEmptyState message='Loading...' />
            ) : error ? (
                <HistogramEmptyState message={error} />
            ) : result ? (
                <DistributionHistogram bars={result.bars} chartLabel='Over versus under versus equal distribution histogram' />
            ) : (
                <HistogramEmptyState message='Waiting for data...' />
            )}
        </CollapsibleCard>
    );
};

// Generic barrier histogram card driven by pre-resolved sections.
// One section renders a single full-width histogram; two sections split
// the card into TWO EQUAL columns (e.g. one for the Over barrier and one
// for the Under barrier), each with its own three O/U/E bars computed
// from the same real-time distribution of the current market.

export const OverUnderBarrierHistogramCard = ({
    sections,
    distribution,
    tickCount,
    persistenceKey,
}: {
    sections: OverUnderHistogramSection[];
    distribution: DistributionSnapshotLike;
    tickCount: number;
    persistenceKey: string;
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

    return (
        <CollapsibleCard
            title='Over/Under Histogram'
            subtitle={`${sampleSize} of ${tickCount} ticks`}
            defaultOpen={false}
            persistenceKey={persistenceKey}
        >
            {sampleSize > 0 ? (
                <div className={classNames('dtl__histogram-dual', { 'dtl__histogram-dual--single': !isDual })}>
                    {results.map(({ section, result }) => (
                        <div key={section.key} className='dtl__histogram-dual-section'>
                            <div className='dtl__histogram-section-title'>
                                {section.label} · Barrier {section.barrier}
                            </div>
                            {result ? (
                                <DistributionHistogram
                                    bars={result.bars}
                                    chartLabel={`${section.label} barrier ${section.barrier} over versus under versus equal distribution histogram`}
                                />
                            ) : (
                                <HistogramEmptyState message='Waiting for data...' />
                            )}
                        </div>
                    ))}
                </div>
            ) : (
                <HistogramEmptyState message='Waiting for data...' />
            )}
        </CollapsibleCard>
    );
};

// Over and Under Tool card — resolves its prediction barrier section(s)
// from the tool's live state:
//   • Manual mode: ONE section against the user's manual barrier.
//   • Automated-barriers mode: TWO EQUAL sections (Over / Under), one per
//     prediction side. Each side's barrier is resolved from the locked
//     (or scanner-selected) market's eligible barriers, falling back to
//     the user-enabled auto barriers, then to the base barriers. The
//     distribution is the tool's own snapshot of the current
//     selected/armed/locked market, so both sections update in real time.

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
    enabledAutoBarriers,
    lockedEligibleBarriers,
    persistenceKey,
}: {
    distribution: DistributionSnapshotLike;
    tickCount: number;
    autoPurchase: boolean;
    manualBarrier: number;
    enabledAutoBarriers: Record<string, boolean>;
    lockedEligibleBarriers: string[] | null | undefined;
    persistenceKey: string;
}) => {
    const sections = useMemo<OverUnderHistogramSection[]>(() => {
        if (!autoPurchase) {
            return [{ key: 'ou', label: 'BARRIER', barrier: manualBarrier }];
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
    }, [autoPurchase, manualBarrier, enabledAutoBarriers, lockedEligibleBarriers]);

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
