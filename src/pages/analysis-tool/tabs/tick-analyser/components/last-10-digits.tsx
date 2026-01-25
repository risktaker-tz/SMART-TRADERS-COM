import React, { useMemo } from 'react';
import classNames from 'classnames';
import Text from '@/components/shared_ui/text';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { buildDigitStats } from '@/utils/digit-stats';
import './last-10-digits.scss';

type Last10DigitsProps = {
    tickCount: number;
};

const Last10Digits = ({ tickCount }: Last10DigitsProps) => {
    const { quotes, decimalPlaces: streamDecimalPlaces, isLoading, error } = useDigitAnalysisContext();

    const { last10Digits, mostAppearing, leastAppearing } = useMemo(() => {
        if (!quotes.length || streamDecimalPlaces === null) {
            return { last10Digits: [], mostAppearing: null, leastAppearing: null };
        }

        const decimalPlaces = streamDecimalPlaces ?? 2;
        const relevantQuotes = quotes.slice(-tickCount);
        const digits = relevantQuotes.map(q => {
            const formatted = q.toFixed(decimalPlaces);
            return Number(formatted.slice(-1));
        });

        // Get last 10 digits
        const last10 = digits.slice(-10);

        // Calculate most and least appearing from the configured tick count range
        const digitCounts = new Array(10).fill(0);
        digits.forEach(d => {
            digitCounts[d] += 1;
        });

        const stats = buildDigitStats(digitCounts, digits.length);
        const maxStat = stats.find(s => s.rankLabel === 'max');
        const minStat = stats.find(s => s.rankLabel === 'min');

        return {
            last10Digits: last10,
            mostAppearing: maxStat?.digit ?? null,
            leastAppearing: minStat?.digit ?? null,
        };
    }, [quotes, streamDecimalPlaces, tickCount]);

    if (isLoading) {
        return (
            <div className='last-10-digits'>
                <div className='last-10-digits__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Last 10 Digits
                    </Text>
                </div>
                <div className='last-10-digits__loading'>
                    <Text size='xs' color='less-prominent'>Loading...</Text>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className='last-10-digits'>
                <div className='last-10-digits__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Last 10 Digits
                    </Text>
                </div>
                <div className='last-10-digits__error'>
                    <Text size='xs' color='loss-danger'>{error}</Text>
                </div>
            </div>
        );
    }

    return (
        <div className='last-10-digits'>
            <div className='last-10-digits__header'>
                <Text size='m' weight='bold' color='prominent'>
                    Last 10 Digits
                </Text>
            </div>
            <div className='last-10-digits__container'>
                {last10Digits.length > 0 ? (
                    last10Digits.map((digit, index) => {
                        const isMost = digit === mostAppearing;
                        const isLeast = digit === leastAppearing;

                        const boxClass = classNames('last-10-digits__box', {
                            'last-10-digits__box--most': isMost,
                            'last-10-digits__box--least': isLeast,
                        });

                        return (
                            <div key={index} className={boxClass}>
                                <Text size='l' weight='bold' color='prominent'>
                                    {digit}
                                </Text>
                            </div>
                        );
                    })
                ) : (
                    <Text size='xs' color='less-prominent'>No data available</Text>
                )}
            </div>
        </div>
    );
};

export default Last10Digits;

