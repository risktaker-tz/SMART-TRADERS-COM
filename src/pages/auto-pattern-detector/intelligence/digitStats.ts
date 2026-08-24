import type { DigitMinuteStats } from './types';

/**
 * Mathematically justified digit-behaviour metrics for one completed minute.
 * Nothing here is contract-specific and no barrier is invented: a
 * barrier-relative summary is produced ONLY when the caller supplies an
 * applicable configured APD barrier.
 */

const SKEW_THRESHOLD = 0.15;
const CONCENTRATED_TOP_SHARE = 0.45;
const DISPERSED_TOP_SHARE = 0.3;
const NOTABLE_REPEAT_RUN = 4;

export interface MinuteDigitInput {
    counts: number[];
    totalTicks: number;
    /** Applicable configured APD barrier, when one exists for observed signals. */
    barrier?: number | null;
}

export const analyzeMinuteDigits = ({ counts, totalTicks, barrier }: MinuteDigitInput): DigitMinuteStats => {
    const safeTotal = Math.max(0, totalTicks);
    const counts10 = Array.from({ length: 10 }, (_, digit) => Math.max(0, counts[digit] ?? 0));
    const upperHalf = counts10.slice(5).reduce((total, value) => total + value, 0);
    const upperHalfShare = safeTotal > 0 ? upperHalf / safeTotal : 0.5;
    const skewDeviation = upperHalfShare - 0.5;
    const skew: DigitMinuteStats['skew'] =
        skewDeviation > SKEW_THRESHOLD
            ? 'higher_skewed'
            : skewDeviation < -SKEW_THRESHOLD
              ? 'lower_skewed'
              : 'balanced';

    // Balance: total-variation distance of the empirical distribution from the
    // uniform 1/10 distribution. Small distance ⇒ balanced minute.
    let tvd = 0;
    if (safeTotal > 0) {
        counts10.forEach(count => {
            tvd += Math.abs(count / safeTotal - 0.1);
        });
        tvd /= 2;
    }
    const balance: DigitMinuteStats['balance'] = tvd > 0.12 ? 'notable_imbalance' : 'balanced';

    const sortedCounts = [...counts10].sort((left, right) => right - left);
    const topThreeShare = safeTotal > 0 ? (sortedCounts[0] + sortedCounts[1] + sortedCounts[2]) / safeTotal : 0;
    const concentration: DigitMinuteStats['concentration'] =
        topThreeShare >= CONCENTRATED_TOP_SHARE
            ? 'concentrated'
            : topThreeShare <= DISPERSED_TOP_SHARE
              ? 'dispersed'
              : 'normal_spread';

    let maxRepeatRun = 0;
    let runDigit = -1;
    let runLength = 0;
    counts10.forEach((count, digit) => {
        if (count > runLength) {
            runLength = count;
            runDigit = digit;
        }
    });
    maxRepeatRun = runLength;
    const mostRepeatedDigit = runLength > 0 ? runDigit : null;

    const barrierRelative =
        barrier !== undefined && barrier !== null && Number.isFinite(barrier)
            ? (() => {
                  let above = 0;
                  let below = 0;
                  let equal = 0;
                  counts10.forEach((count, digit) => {
                      if (digit > barrier!) above += count;
                      else if (digit < barrier!) below += count;
                      else equal += count;
                  });
                  return {
                      barrier,
                      above,
                      below,
                      equal,
                      leaning:
                          above > below
                              ? ('above_barrier' as const)
                              : below > above
                                ? ('below_barrier' as const)
                                : ('even' as const),
                  };
              })()
            : undefined;

    const notable =
        Math.abs(skewDeviation) > SKEW_THRESHOLD ||
        balance === 'notable_imbalance' ||
        concentration === 'concentrated' ||
        maxRepeatRun >= NOTABLE_REPEAT_RUN;

    return {
        totalTicks: safeTotal,
        counts: counts10,
        upperHalfShare,
        skew,
        balance,
        concentration,
        topThreeShare,
        maxRepeatRun,
        mostRepeatedDigit,
        ...(barrierRelative ? { barrierRelative } : {}),
        notable,
    };
};
