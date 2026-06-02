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

        const digitCounts = new Array(10).fill(0);
        digits.forEach(d => {
            digitCounts[d] += 1;
        });

        const rankedStats = buildDigitStats(digitCounts, digits.length);

        const mostAppearing = rankedStats.find(s => s.rankLabel === 'max');
        const secondMost = rankedStats.find(s => s.rankLabel === 'second');
        const leastAppearing = rankedStats.find(s => s.rankLabel === 'min');
        const secondLeast = rankedStats.find(s => s.rankLabel === 'secondMin');

        return {
            mostAppearing,
            secondMost,
            leastAppearing,
            secondLeast,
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
            </div>
        </div>
    );
};

export default DigitStatistics;

