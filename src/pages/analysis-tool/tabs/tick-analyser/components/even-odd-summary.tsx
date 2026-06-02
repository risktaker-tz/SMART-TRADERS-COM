import React, { useMemo, useState, useEffect, useRef } from 'react';
import classNames from 'classnames';
import Text from '@/components/shared_ui/text';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import './even-odd-summary.scss';

type EvenOddSummaryProps = {
    tickCount: number;
};

const EVEN_DIGITS = [0, 2, 4, 6, 8];
const ODD_DIGITS = [1, 3, 5, 7, 9];

const EvenOddSummary = ({ tickCount }: EvenOddSummaryProps) => {
    const { quotes, decimalPlaces: streamDecimalPlaces, isLoading, error } = useDigitAnalysisContext();
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'even' | 'odd' | null>(null);
    const lastProcessedQuoteRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'even' | 'odd' | null>(null);

    const { evenPercentage, oddPercentage, isEvenHigher } = useMemo(() => {
        if (!quotes.length || streamDecimalPlaces === null) {
            return { evenPercentage: 0, oddPercentage: 0, isEvenHigher: false };
        }

        const decimalPlaces = streamDecimalPlaces ?? 2;
        const relevantQuotes = quotes.slice(-tickCount);
        const digits = relevantQuotes.map(q => {
            const formatted = q.toFixed(decimalPlaces);
            return Number(formatted.slice(-1));
        });

        let evenCount = 0;
        digits.forEach(d => {
            if (EVEN_DIGITS.includes(d)) evenCount += 1;
        });

        const oddCount = digits.length - evenCount;
        const total = digits.length || 1;
        const evenPercentage = (evenCount / total) * 100;
        const oddPercentage = (oddCount / total) * 100;

        return {
            evenPercentage,
            oddPercentage,
            isEvenHigher: evenPercentage > oddPercentage,
        };
    }, [quotes, streamDecimalPlaces, tickCount]);

    // Track consecutive occurrences
    useEffect(() => {
        if (!quotes.length || streamDecimalPlaces === null) {
            currentTypeRef.current = null;
            lastProcessedQuoteRef.current = null;
            setConsecutiveCount(0);
            setCurrentType(null);
            return;
        }

        const decimalPlaces = streamDecimalPlaces ?? 2;
        const lastQuote = quotes[quotes.length - 1];
        if (!lastQuote) return;

        // Only process if this is a new quote (different from last processed)
        if (lastProcessedQuoteRef.current === lastQuote) return;
        lastProcessedQuoteRef.current = lastQuote;

        const formatted = lastQuote.toFixed(decimalPlaces);
        const lastDigit = Number(formatted.slice(-1));
        const isEven = EVEN_DIGITS.includes(lastDigit);
        const newType = isEven ? 'even' : 'odd';

        if (newType === currentTypeRef.current) {
            setConsecutiveCount(prev => prev + 1);
        } else {
            currentTypeRef.current = newType;
            setCurrentType(newType);
            setConsecutiveCount(1);
        }
    }, [quotes, streamDecimalPlaces]);

    if (isLoading) {
        return (
            <div className='even-odd-summary'>
                <div className='even-odd-summary__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Even Odd Summary
                    </Text>
                </div>
                <div className='even-odd-summary__loading'>
                    <Text size='xs' color='less-prominent'>Loading...</Text>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className='even-odd-summary'>
                <div className='even-odd-summary__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Even Odd Summary
                    </Text>
                </div>
                <div className='even-odd-summary__error'>
                    <Text size='xs' color='loss-danger'>{error}</Text>
                </div>
            </div>
        );
    }

    const dominantType = isEvenHigher ? 'even' : 'odd';
    const dominantPercentage = isEvenHigher ? evenPercentage : oddPercentage;
    const showCounter = consecutiveCount > 0 && currentType !== null;

    return (
        <div className='even-odd-summary'>
            <div className='even-odd-summary__header'>
                <Text size='m' weight='bold' color='prominent'>
                    Even Odd Summary
                </Text>
                {showCounter && (
                    <div
                        className={classNames('even-odd-summary__counter', {
                            'even-odd-summary__counter--even': currentType === 'even',
                            'even-odd-summary__counter--odd': currentType === 'odd',
                        })}
                    >
                        <Text size='xs' weight='bold' color='prominent'>
                            {consecutiveCount}x {currentType === 'even' ? 'Even' : 'Odd'}
                        </Text>
                    </div>
                )}
            </div>
            <div className='even-odd-summary__content'>
                {isEvenHigher ? (
                    <div className='even-odd-summary__item even-odd-summary__item--active even-odd-summary__item--even'>
                        <Text size='s' weight='bold' color='prominent'>
                            Even
                        </Text>
                        <Text size='l' weight='bold' color='prominent'>
                            {evenPercentage.toFixed(1)}%
                        </Text>
                    </div>
                ) : (
                    <div className='even-odd-summary__item even-odd-summary__item--active even-odd-summary__item--odd'>
                        <Text size='s' weight='bold' color='prominent'>
                            Odd
                        </Text>
                        <Text size='l' weight='bold' color='prominent'>
                            {oddPercentage.toFixed(1)}%
                        </Text>
                    </div>
                )}
            </div>
        </div>
    );
};

export default EvenOddSummary;

