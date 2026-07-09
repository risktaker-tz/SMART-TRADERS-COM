import React, { useMemo } from 'react';
import Text from '@/components/shared_ui/text';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { buildDigitStats } from '@/utils/digit-stats';
import './last-10-digits.scss';

type Last10DigitsProps = {
    tickCount: number;
};

const UPPER_DIGITS = [0, 1, 2, 3, 4] as const;
const LOWER_DIGITS = [5, 6, 7, 8, 9] as const;

const DigitCell = ({
    digit,
    percentage,
    isActive,
    rankLabel,
}: {
    digit: number;
    percentage: number;
    isActive: boolean;
    rankLabel?: string;
}) => {
    const rankClass =
        rankLabel === 'max'
            ? 'digit-cycle__cell--max'
            : rankLabel === 'second'
            ? 'digit-cycle__cell--second'
            : rankLabel === 'third'
            ? 'digit-cycle__cell--third'
            : rankLabel === 'min'
            ? 'digit-cycle__cell--min'
            : rankLabel === 'secondMin'
            ? 'digit-cycle__cell--second-min'
            : '';

    return (
        <div className={`digit-cycle__cell ${rankClass} ${isActive ? 'digit-cycle__cell--active' : ''}`}>
            <span className='digit-cycle__digit'>{digit}</span>
            <span className='digit-cycle__percent'>{percentage.toFixed(1)}%</span>
            {isActive && <div className='digit-cycle__arrow' />}
        </div>
    );
};

const DigitRow = ({
    digits,
    statsMap,
    latestDigit,
}: {
    digits: readonly number[];
    statsMap: Map<number, { percentage: number; rankLabel?: string }>;
    latestDigit: number | null;
}) => (
    <div className='digit-cycle__row'>
        {digits.map(d => {
            const stat = statsMap.get(d);
            return (
                <DigitCell
                    key={d}
                    digit={d}
                    percentage={stat?.percentage ?? 0}
                    isActive={latestDigit === d}
                    rankLabel={stat?.rankLabel}
                />
            );
        })}
    </div>
);

const Last10Digits = ({ tickCount }: Last10DigitsProps) => {
    const { quotes, latestDigit, decimalPlaces: streamDecimalPlaces, isLoading, error } =
        useDigitAnalysisContext();

    const statsMap = useMemo(() => {
        if (!quotes.length || streamDecimalPlaces === null) {
            return new Map<number, { percentage: number; rankLabel?: string }>();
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

        const map = new Map<number, { percentage: number; rankLabel?: string }>();
        rankedStats.forEach(stat => {
            map.set(stat.digit, {
                percentage: stat.percentage,
                rankLabel: stat.rankLabel,
            });
        });

        return map;
    }, [quotes, streamDecimalPlaces, tickCount]);

    if (isLoading) {
        return (
            <div className='digit-cycle'>
                <div className='digit-cycle__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Live Digit Distribution
                    </Text>
                </div>
                <div className='digit-cycle__loading'>
                    <Text size='xs' color='less-prominent'>Loading...</Text>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className='digit-cycle'>
                <div className='digit-cycle__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Live Digit Distribution
                    </Text>
                </div>
                <div className='digit-cycle__error'>
                    <Text size='xs' color='loss-danger'>{error}</Text>
                </div>
            </div>
        );
    }

    return (
        <div className='digit-cycle'>
            <div className='digit-cycle__header'>
                <Text size='m' weight='bold' color='prominent'>
                    Live Digit Distribution
                </Text>
            </div>
            <div className='digit-cycle__wheel'>
                <DigitRow digits={UPPER_DIGITS} statsMap={statsMap} latestDigit={latestDigit} />
                <div className='digit-cycle__divider' />
                <DigitRow digits={LOWER_DIGITS} statsMap={statsMap} latestDigit={latestDigit} />
            </div>
        </div>
    );
};

export default Last10Digits;