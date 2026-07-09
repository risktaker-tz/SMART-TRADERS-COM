import React, { useMemo } from 'react';
import Text from '@/components/shared_ui/text';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { buildDigitStats } from '@/utils/digit-stats';
import './digit-statistics.scss';

type DigitStatisticsProps = {
    tickCount: number;
};

const DigitStatistics = ({ tickCount }: DigitStatisticsProps) => {
    const { quotes, decimalPlaces: streamDecimalPlaces, isLoading, error } = useDigitAnalysisContext();

    const stats = useMemo(() => {
        if (!quotes.length || streamDecimalPlaces === null) {
            return null;
        }

        const decimalPlaces = streamDecimalPlaces ?? 2;
        const relevantQuotes = quotes.slice(-tickCount);
        const digits = relevantQuotes.map(q => {
            const formatted = q.toFixed(decimalPlaces);
            return Number(formatted.slice(-1));
        });

        const digitCounts = new Array(10).fill(0) as number[];
        digits.forEach(d => {
            digitCounts[d] += 1;
        });

        const rankedStats = buildDigitStats(digitCounts, digits.length);

        const mostAppearing = rankedStats.find(s => s.rankLabel === 'max');
        const secondMost = rankedStats.find(s => s.rankLabel === 'second');
        const leastAppearing = rankedStats.find(s => s.rankLabel === 'min');
        const secondLeast = rankedStats.find(s => s.rankLabel === 'secondMin');

        // --- Consistently Gaining: compare recent half vs older half ---
        let gainingDigit: { digit: number; recentPct: number; olderPct: number; delta: number } | null = null;
        if (digits.length >= 20) {
            const mid = Math.floor(digits.length / 2);
            const olderHalf = digits.slice(0, mid);
            const recentHalf = digits.slice(mid);

            const olderCounts = new Array(10).fill(0) as number[];
            const recentCounts = new Array(10).fill(0) as number[];
            olderHalf.forEach(d => (olderCounts[d] += 1));
            recentHalf.forEach(d => (recentCounts[d] += 1));

            let bestDelta = -Infinity;
            for (let d = 0; d <= 9; d++) {
                const olderPct = olderCounts[d] / olderHalf.length;
                const recentPct = recentCounts[d] / recentHalf.length;
                const delta = recentPct - olderPct;
                if (delta > bestDelta) {
                    bestDelta = delta;
                    gainingDigit = {
                        digit: d,
                        recentPct: recentPct * 100,
                        olderPct: olderPct * 100,
                        delta: delta * 100,
                    };
                }
            }
        }

        // --- Most Stable Distribution: digit closest to ideal 10% ---
        let stableDigit: { digit: number; percentage: number; deviation: number } | null = null;
        if (digits.length >= 10) {
            let minDev = Infinity;
            rankedStats.forEach(s => {
                const dev = Math.abs(s.percentage - 10);
                if (dev < minDev) {
                    minDev = dev;
                    stableDigit = { digit: s.digit, percentage: s.percentage, deviation: dev };
                }
            });
        }

        return {
            mostAppearing,
            secondMost,
            leastAppearing,
            secondLeast,
            gainingDigit,
            stableDigit,
        };
    }, [quotes, streamDecimalPlaces, tickCount]);

    if (isLoading) {
        return (
            <div className='digit-statistics'>
                <div className='digit-statistics__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        0-9 Statistics
                    </Text>
                </div>
                <div className='digit-statistics__loading'>
                    <Text size='xs' color='less-prominent'>Loading...</Text>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className='digit-statistics'>
                <div className='digit-statistics__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        0-9 Statistics
                    </Text>
                </div>
                <div className='digit-statistics__error'>
                    <Text size='xs' color='loss-danger'>{error}</Text>
                </div>
            </div>
        );
    }

    if (!stats) {
        return (
            <div className='digit-statistics'>
                <div className='digit-statistics__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        0-9 Statistics
                    </Text>
                </div>
                <div className='digit-statistics__empty'>
                    <Text size='xs' color='less-prominent'>No data available</Text>
                </div>
            </div>
        );
    }

    return (
        <div className='digit-statistics'>
            <div className='digit-statistics__header'>
                <Text size='m' weight='bold' color='prominent'>
                    0-9 Statistics
                </Text>
            </div>
            <div className='digit-statistics__content'>
                <div className='digit-statistics__items'>
                    {stats.mostAppearing && (
                        <div className='digit-statistics__item digit-statistics__item--most'>
                            <Text size='xxs' weight='bold' color='less-prominent' className='digit-statistics__label'>
                                Most Appearing
                            </Text>
                            <Text size='l' weight='bold' color='prominent'>
                                {stats.mostAppearing.digit}
                            </Text>
                            <Text size='xs' color='less-prominent'>
                                {stats.mostAppearing.percentage.toFixed(1)}%
                            </Text>
                        </div>
                    )}
                    {stats.secondMost && (
                        <div className='digit-statistics__item digit-statistics__item--second-most'>
                            <Text size='xxs' weight='bold' color='less-prominent' className='digit-statistics__label'>
                                Second Most
                            </Text>
                            <Text size='l' weight='bold' color='prominent'>
                                {stats.secondMost.digit}
                            </Text>
                            <Text size='xs' color='less-prominent'>
                                {stats.secondMost.percentage.toFixed(1)}%
                            </Text>
                        </div>
                    )}
                    {stats.secondLeast && (
                        <div className='digit-statistics__item digit-statistics__item--second-least'>
                            <Text size='xxs' weight='bold' color='less-prominent' className='digit-statistics__label'>
                                Second Least
                            </Text>
                            <Text size='l' weight='bold' color='prominent'>
                                {stats.secondLeast.digit}
                            </Text>
                            <Text size='xs' color='less-prominent'>
                                {stats.secondLeast.percentage.toFixed(1)}%
                            </Text>
                        </div>
                    )}
                    {stats.leastAppearing && (
                        <div className='digit-statistics__item digit-statistics__item--least'>
                            <Text size='xxs' weight='bold' color='less-prominent' className='digit-statistics__label'>
                                Least Appearing
                            </Text>
                            <Text size='l' weight='bold' color='prominent'>
                                {stats.leastAppearing.digit}
                            </Text>
                            <Text size='xs' color='less-prominent'>
                                {stats.leastAppearing.percentage.toFixed(1)}%
                            </Text>
                        </div>
                    )}
                </div>

                {/* Insight boxes */}
                <div className='digit-statistics__insights'>
                    {stats.gainingDigit && (
                        <div className='digit-statistics__insight digit-statistics__insight--gaining'>
                            <div className='digit-statistics__insight-label'>
                                <Text size='xxs' weight='bold' color='less-prominent'>
                                    Consistently Gaining
                                </Text>
                            </div>
                            <div className='digit-statistics__insight-body'>
                                <span className='digit-statistics__insight-digit'>{stats.gainingDigit.digit}</span>
                                <span className='digit-statistics__insight-arrow'>
                                    {stats.gainingDigit.delta >= 0 ? '\u2191' : '\u2193'}
                                </span>
                            </div>
                            <div className='digit-statistics__insight-detail'>
                                <Text size='xxs' color='less-prominent'>
                                    {stats.gainingDigit.olderPct.toFixed(1)}% &rarr; {stats.gainingDigit.recentPct.toFixed(1)}%
                                    <span className='digit-statistics__insight-delta'>
                                        {' '}({stats.gainingDigit.delta >= 0 ? '+' : ''}{stats.gainingDigit.delta.toFixed(1)}%)
                                    </span>
                                </Text>
                            </div>
                        </div>
                    )}
                    {stats.stableDigit && (
                        <div className='digit-statistics__insight digit-statistics__insight--stable'>
                            <div className='digit-statistics__insight-label'>
                                <Text size='xxs' weight='bold' color='less-prominent'>
                                    Most Stable Distribution
                                </Text>
                            </div>
                            <div className='digit-statistics__insight-body'>
                                <span className='digit-statistics__insight-digit'>{stats.stableDigit.digit}</span>
                                <span className='digit-statistics__insight-eq'>~</span>
                            </div>
                            <div className='digit-statistics__insight-detail'>
                                <Text size='xxs' color='less-prominent'>
                                    {stats.stableDigit.percentage.toFixed(1)}% of ticks
                                    <span className='digit-statistics__insight-dev'>
                                        {' '}(off by {stats.stableDigit.deviation.toFixed(1)}%)
                                    </span>
                                </Text>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default DigitStatistics;