import React, { useMemo } from 'react';
import classNames from 'classnames';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';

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

// "Nice" Y-axis steps — all bars share ONE common scale (task requirement).
const NICE_STEPS = [0.5, 1, 2, 2.5, 5, 10, 15, 20, 25, 50];

const buildScale = (maxPercentage: number) => {
    const target = Math.max(maxPercentage, 1) / 4;
    const step = NICE_STEPS.find(candidate => candidate >= target) ?? 50;
    return { step, max: step * 4 };
};

const HistogramEmptyState = ({ message }: { message: string }) => (
    <div className='dtl__empty'>
        <Text size='xs' color='less-prominent'>{message}</Text>
    </div>
);

const DistributionHistogram = ({ bars, chartLabel }: { bars: HistogramBar[]; chartLabel: string }) => {
    const scale = useMemo(() => buildScale(Math.max(...bars.map(bar => bar.percentage), 0)), [bars]);
    const gridlineValues = useMemo(
        () => [4, 3, 2, 1, 0].map(interval => interval * scale.step),
        [scale]
    );
    const ariaSummary = `${chartLabel}. ${bars
        .map(bar => `${bar.label}: ${bar.percentage.toFixed(1)} percent`)
        .join(', ')}.`;

    return (
        <div className='dtl__histogram' role='img' aria-label={ariaSummary}>
            <div className='dtl__histogram-headroom' aria-hidden='true' />
            <div className='dtl__histogram-axis' aria-hidden='true'>
                {gridlineValues.map(value => (
                    <span
                        key={value}
                        className='dtl__histogram-axis-label'
                        style={{ bottom: `${(value / scale.max) * 100}%` }}
                    >
                        {value}%
                    </span>
                ))}
            </div>
            <div className='dtl__histogram-grid'>
                {gridlineValues.map(value => (
                    <span
                        key={value}
                        className={classNames('dtl__histogram-gridline', {
                            'dtl__histogram-gridline--baseline': value === 0,
                        })}
                        style={{ bottom: `${(value / scale.max) * 100}%` }}
                    />
                ))}
                <div className='dtl__histogram-bars'>
                    {bars.map((bar, index) => {
                        const height = Math.max(0, Math.min(100, (bar.percentage / scale.max) * 100));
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

// ───────────── Context-based cards (basic contracts) ─────────────
// Consume the shared tick stream — identical source to Last10Digits
// and EvenOddPanel (no second subscription).

export const LastDigitHistogramCard = ({ tickCount }: { tickCount: number }) => {
    const { quotes, decimalPlaces, isLoading, error } = useDigitAnalysisContext();

    const result = useMemo(() => {
        if (!quotes.length || decimalPlaces === null) return null;
        const dp = decimalPlaces ?? 2;
        const relevant = quotes.slice(-tickCount);
        if (!relevant.length) return null;
        // Same digit derivation as Last10Digits (q.toFixed(dp).slice(-1)).
        const digitCounts = new Array(10).fill(0) as number[];
        relevant.forEach(quote => {
            const digit = Number(quote.toFixed(dp).slice(-1));
            if (Number.isInteger(digit) && digit >= 0 && digit <= 9) digitCounts[digit] += 1;
        });
        const total = digitCounts.reduce((sum, count) => sum + count, 0);
        if (!total) return null;
        const percentages = digitCounts.map(count => (count * 100) / total);
        const ranks = rankDigits(percentages);
        return {
            sampleSize: total,
            bars: percentages.map((percentage, digit) => ({
                label: String(digit),
                percentage,
                rank: ranks.get(digit) ?? 10,
            })),
        };
    }, [quotes, decimalPlaces, tickCount]);

    return (
        <CollapsibleCard
            title='Digit Distribution Histogram'
            subtitle={`${result?.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
        >
            {isLoading ? (
                <HistogramEmptyState message='Loading...' />
            ) : error ? (
                <HistogramEmptyState message={error} />
            ) : result ? (
                <DistributionHistogram bars={result.bars} chartLabel='Last digit distribution histogram' />
            ) : (
                <HistogramEmptyState message='Waiting for data...' />
            )}
        </CollapsibleCard>
    );
};

export const EvenOddHistogramCard = ({ tickCount }: { tickCount: number }) => {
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
// Consumes the same quotes prop + tick window as RiseFallPanel.
// Equal ticks are neutral and excluded from the denominator,
// matching the existing Rise/Fall implementation exactly.

export const RiseFallHistogramCard = ({ quotes, tickCount }: { quotes: number[]; tickCount: number }) => {
    const result = useMemo(() => {
        const relevant = quotes.slice(-tickCount);
        if (relevant.length < 2) return null;
        let riseCount = 0;
        let fallCount = 0;
        for (let i = 1; i < relevant.length; i++) {
            if (relevant[i] > relevant[i - 1]) riseCount += 1;
            else if (relevant[i] < relevant[i - 1]) fallCount += 1;
        }
        const total = riseCount + fallCount;
        if (!total) return null;
        return {
            sampleSize: total,
            bars: [
                { label: 'RISE', percentage: (riseCount / total) * 100, color: RISE_BAR_COLOR },
                { label: 'FALL', percentage: (fallCount / total) * 100, color: FALL_BAR_COLOR },
            ],
        };
    }, [quotes, tickCount]);

    return (
        <CollapsibleCard
            title='Rise/Fall Histogram'
            subtitle={`${result?.sampleSize ?? 0} of ${tickCount} ticks`}
            defaultOpen={false}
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
}: {
    variant: 'digits' | 'even-odd';
    distribution: DistributionSnapshotLike;
    tickCount: number;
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
