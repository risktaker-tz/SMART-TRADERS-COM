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

type InsightData = {
    gainingDigit: number | null;
    gainingDetail: string;
    stableDigit: number | null;
    stableDetail: string;
};

/**
 * Analyse digit percentages across the tick window.
 * - "Consistently gaining": digit with the largest positive % difference
 *   from the older half to the newer half.
 * - "Maintaining distribution": digit with the LOWEST variance in
 *   percentage across multiple sub-windows — i.e. the digit whose % is
 *   most stable, neither dropping nor gaining much over time.
 */
const computeInsights = (
    quotes: number[],
    tickCount: number,
    decimalPlaces: number,
): InsightData => {
    const defaultInsight: InsightData = {
        gainingDigit: null,
        gainingDetail: 'Waiting for data...',
        stableDigit: null,
        stableDetail: 'Waiting for data...',
    };

    if (quotes.length < 20 || decimalPlaces === null) return defaultInsight;

    const relevantQuotes = quotes.slice(-tickCount);
    if (relevantQuotes.length < 20) return defaultInsight;

    const extractDigits = (arr: number[]) =>
        arr.map(q => {
            const formatted = q.toFixed(decimalPlaces);
            return Number(formatted.slice(-1));
        });

    const allDigits = extractDigits(relevantQuotes);

    // ---- Consistently Gaining (split into two halves) ----
    const mid = Math.floor(relevantQuotes.length / 2);
    const olderDigits = extractDigits(relevantQuotes.slice(0, mid));
    const newerDigits = extractDigits(relevantQuotes.slice(mid));

    const olderCounts = new Array(10).fill(0) as number[];
    const newerCounts = new Array(10).fill(0) as number[];

    olderDigits.forEach(d => { olderCounts[d] += 1; });
    newerDigits.forEach(d => { newerCounts[d] += 1; });

    const olderTotal = olderDigits.length || 1;
    const newerTotal = newerDigits.length || 1;

    let maxGain = -Infinity;
    let gainingDigit: number | null = null;

    for (let d = 0; d < 10; d++) {
        const olderPct = (olderCounts[d] / olderTotal) * 100;
        const newerPct = (newerCounts[d] / newerTotal) * 100;
        const gain = newerPct - olderPct;
        if (gain > maxGain) {
            maxGain = gain;
            gainingDigit = d;
        }
    }

    // ---- Maintaining Distribution (lowest variance across sub-windows) ----
    // Split into NUM_WINDOWS sub-windows and compute per-digit % in each.
    // The digit with the smallest variance (most stable %) is the maintainer.
    const NUM_WINDOWS = 8;
    const windowSize = Math.floor(allDigits.length / NUM_WINDOWS);
    if (windowSize < 2) return { ...defaultInsight, gainingDigit, gainingDetail: gainingDigit !== null
        ? `${maxGain > 0 ? '+' : ''}${maxGain.toFixed(1)}% shift · now ${((newerCounts[gainingDigit!] / newerTotal) * 100).toFixed(1)}%`
        : defaultInsight.gainingDetail };

    // Collect per-digit percentages in each sub-window
    const digitPctByWindow: number[][] = Array.from({ length: 10 }, () => []);

    for (let w = 0; w < NUM_WINDOWS; w++) {
        const start = w * windowSize;
        const end = w === NUM_WINDOWS - 1 ? allDigits.length : start + windowSize;
        const windowDigits = allDigits.slice(start, end);
        const wCounts = new Array(10).fill(0) as number[];
        windowDigits.forEach(d => { wCounts[d] += 1; });
        const wTotal = windowDigits.length || 1;

        for (let d = 0; d < 10; d++) {
            digitPctByWindow[d].push((wCounts[d] / wTotal) * 100);
        }
    }

    // Compute variance for each digit
    let minVariance = Infinity;
    let stableDigit: number | null = null;

    for (let d = 0; d < 10; d++) {
        const pcts = digitPctByWindow[d];
        const mean = pcts.reduce((a, b) => a + b, 0) / pcts.length;
        const variance = pcts.reduce((sum, p) => sum + (p - mean) ** 2, 0) / pcts.length;
        if (variance < minVariance) {
            minVariance = variance;
            stableDigit = d;
        }
    }

    const gainingPct = gainingDigit !== null
        ? ((newerCounts[gainingDigit] / newerTotal) * 100).toFixed(1)
        : null;

    const stableMean = stableDigit !== null
        ? digitPctByWindow[stableDigit].reduce((a, b) => a + b, 0) / digitPctByWindow[stableDigit].length
        : null;

    return {
        gainingDigit,
        gainingDetail: gainingPct !== null
            ? `${maxGain > 0 ? '+' : ''}${maxGain.toFixed(1)}% shift · now ${gainingPct}%`
            : defaultInsight.gainingDetail,
        stableDigit,
        stableDetail: stableMean !== null
            ? `avg ${stableMean.toFixed(1)}% · variance ${minVariance.toFixed(2)}`
            : defaultInsight.stableDetail,
    };
};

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

const InsightBoxes = ({ insights }: { insights: InsightData }) => (
    <div className='digit-cycle__insights'>
        <div className='digit-cycle__insight-box digit-cycle__insight-box--gaining'>
            <span className='digit-cycle__insight-box-label'>Consistently Gaining</span>
            <span className='digit-cycle__insight-box-digit'>
                {insights.gainingDigit !== null ? insights.gainingDigit : '–'}
            </span>
            <span className='digit-cycle__insight-box-detail'>{insights.gainingDetail}</span>
        </div>
        <div className='digit-cycle__insight-box digit-cycle__insight-box--stable'>
            <span className='digit-cycle__insight-box-label'>Maintaining Distribution</span>
            <span className='digit-cycle__insight-box-digit'>
                {insights.stableDigit !== null ? insights.stableDigit : '–'}
            </span>
            <span className='digit-cycle__insight-box-detail'>{insights.stableDetail}</span>
        </div>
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

    const insights = useMemo(() => {
        return computeInsights(quotes, tickCount, streamDecimalPlaces ?? 2);
    }, [quotes, tickCount, streamDecimalPlaces]);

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
            <InsightBoxes insights={insights} />
        </div>
    );
};

export default Last10Digits;