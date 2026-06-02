import React, { useMemo, useState, useEffect, useRef } from 'react';
import classNames from 'classnames';
import Text from '@/components/shared_ui/text';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import './rise-fall-summary.scss';

type RiseFallSummaryProps = {
    tickCount: number;
};

const RiseFallSummary = ({ tickCount }: RiseFallSummaryProps) => {
    const { quotes, isLoading, error } = useDigitAnalysisContext();
    const [consecutiveCount, setConsecutiveCount] = useState(0);
    const [currentType, setCurrentType] = useState<'rise' | 'fall' | null>(null);
    const lastProcessedQuoteRef = useRef<number | null>(null);
    const currentTypeRef = useRef<'rise' | 'fall' | null>(null);

    const { risePercentage, fallPercentage, isRiseHigher } = useMemo(() => {
        if (quotes.length < 2) {
            return { risePercentage: 0, fallPercentage: 0, isRiseHigher: false };
        }

        const relevantQuotes = quotes.slice(-tickCount - 1);
        let riseCount = 0;
        let fallCount = 0;

        for (let i = 1; i < relevantQuotes.length; i += 1) {
            const diff = relevantQuotes[i] - relevantQuotes[i - 1];
            if (diff > 0) riseCount += 1;
            else if (diff < 0) fallCount += 1;
        }

        const totalMoves = riseCount + fallCount || 1;
        const risePercentage = (riseCount / totalMoves) * 100;
        const fallPercentage = (fallCount / totalMoves) * 100;

        return {
            risePercentage,
            fallPercentage,
            isRiseHigher: risePercentage > fallPercentage,
        };
    }, [quotes, tickCount]);

    // Track consecutive occurrences
    useEffect(() => {
        if (quotes.length < 2) {
            currentTypeRef.current = null;
            lastProcessedQuoteRef.current = null;
            setConsecutiveCount(0);
            setCurrentType(null);
            return;
        }

        const lastQuote = quotes[quotes.length - 1];
        const prevQuote = quotes[quotes.length - 2];
        if (!lastQuote || !prevQuote) return;

        // Only process if this is a new quote (different from last processed)
        if (lastProcessedQuoteRef.current === lastQuote) return;
        lastProcessedQuoteRef.current = lastQuote;

        const diff = lastQuote - prevQuote;
        let newType: 'rise' | 'fall' | null = null;

        if (diff > 0) {
            newType = 'rise';
        } else if (diff < 0) {
            newType = 'fall';
        }

        if (newType && newType === currentTypeRef.current) {
            setConsecutiveCount(prev => prev + 1);
        } else if (newType) {
            currentTypeRef.current = newType;
            setCurrentType(newType);
            setConsecutiveCount(1);
        }
    }, [quotes]);

    if (isLoading) {
        return (
            <div className='rise-fall-summary'>
                <div className='rise-fall-summary__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Rise and Fall Summary
                    </Text>
                </div>
                <div className='rise-fall-summary__loading'>
                    <Text size='xs' color='less-prominent'>Loading...</Text>
                </div>
            </div>
        );
    }

    if (error) {
        return (
            <div className='rise-fall-summary'>
                <div className='rise-fall-summary__header'>
                    <Text size='m' weight='bold' color='prominent'>
                        Rise and Fall Summary
                    </Text>
                </div>
                <div className='rise-fall-summary__error'>
                    <Text size='xs' color='loss-danger'>{error}</Text>
                </div>
            </div>
        );
    }

    const dominantType = isRiseHigher ? 'rise' : 'fall';
    const dominantPercentage = isRiseHigher ? risePercentage : fallPercentage;
    const showCounter = consecutiveCount > 0 && currentType !== null;

    return (
        <div className='rise-fall-summary'>
            <div className='rise-fall-summary__header'>
                <Text size='m' weight='bold' color='prominent'>
                    Rise and Fall Summary
                </Text>
                {showCounter && (
                    <div
                        className={classNames('rise-fall-summary__counter', {
                            'rise-fall-summary__counter--rise': currentType === 'rise',
                            'rise-fall-summary__counter--fall': currentType === 'fall',
                        })}
                    >
                        <Text size='xs' weight='bold' color='prominent'>
                            {consecutiveCount}x {currentType === 'rise' ? 'Rise' : 'Fall'}
                        </Text>
                    </div>
                )}
            </div>
            <div className='rise-fall-summary__content'>
                {isRiseHigher ? (
                    <div className='rise-fall-summary__item rise-fall-summary__item--active rise-fall-summary__item--rise'>
                        <Text size='s' weight='bold' color='prominent'>
                            Rise
                        </Text>
                        <Text size='l' weight='bold' color='prominent'>
                            {risePercentage.toFixed(1)}%
                        </Text>
                    </div>
                ) : (
                    <div className='rise-fall-summary__item rise-fall-summary__item--active rise-fall-summary__item--fall'>
                        <Text size='s' weight='bold' color='prominent'>
                            Fall
                        </Text>
                        <Text size='l' weight='bold' color='prominent'>
                            {fallPercentage.toFixed(1)}%
                        </Text>
                    </div>
                )}
            </div>
        </div>
    );
};

export default RiseFallSummary;

