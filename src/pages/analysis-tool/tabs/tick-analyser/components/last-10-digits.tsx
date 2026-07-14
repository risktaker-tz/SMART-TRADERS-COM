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
 * - "Consistently gaining": digit whose percentage NEVER drops across
 *   sub-windows (monotonically non-decreasing) AND has the largest
 *   overall gain from first window to last window.
 *   Shows "from X% → Y%" (starting % to current %).
 * - "Most stable": digit with the LOWEST variance in percentage across
 *   sub-windows — i.e. the digit whose % is most flat, neither gaining
 *   nor losing meaningfully over time.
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

    // Split into sub-windows for both analyses
    const NUM_WINDOWS = 8;
    const windowSize = Math.floor(allDigits.length / NUM_WINDOWS);
    if (windowSize < 2) return defaultInsight;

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

    // ---- Consistently Gaining ----
    // Must be monotonically non-decreasing across all sub-windows.
    // Among qualifying digits, pick the one with the biggest gain
    // from first window % to last window %.
    let gainingDigit: number | null = null;
    let maxTotalGain = -Infinity;
    let gainingFrom = 0;
    let gainingTo = 0;

    for (let d = 0; d < 10; d++) {
        const pcts = digitPctByWindow[d];
        // Check monotonic non-decrease: each window >= previous
        let isNonDecreasing = true;
        for (let i = 1; i < pcts.length; i++) {
            if (pcts[i] < pcts[i - 1] - 0.05) {
                // Allow tiny floating-point tolerance of 0.05%
                isNonDecreasing = false;
                break;
            }
        }
        if (!isNonDecreasing) continue;

        const totalGain = pcts[pcts.length - 1] - pcts[0];
        if (totalGain > maxTotalGain && totalGain > 0) {
            maxTotalGain = totalGain;
            gainingDigit = d;
            gainingFrom = pcts[0];
            gainingTo = pcts[pcts.length - 1];
        }
    }

    // ---- Most Stable (lowest variance) ----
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

    const stableMean = stableDigit !== null
        ? digitPctByWindow[stableDigit].reduce((a, b) => a + b, 0) / digitPctByWindow[stableDigit].length
        : null;

    return {
        gainingDigit,
        gainingDetail: gainingDigit !== null
            ? `${gainingFrom.toFixed(1)}% → ${gainingTo.toFixed(1)}%`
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