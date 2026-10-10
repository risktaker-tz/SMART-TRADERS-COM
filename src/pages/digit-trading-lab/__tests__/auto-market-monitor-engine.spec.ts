import {
    AUTO_MARKET_MONITOR_MARKET_GROUP_OPTIONS,
    AUTO_MARKET_MONITOR_THRESHOLD_DEFAULT,
    AutoMarketMonitorRow,
    describeAutoMarketMonitorSettings,
    evaluateAutoMarketMonitorMarket,
    normalizeAutoMarketMonitorSelection,
    normalizeAutoMarketMonitorThreshold,
    rankAutoMarketMonitorMarkets,
} from '../auto-market-monitor-engine';
import { createOverUnderDistributionFromCounts } from '../over-under-tool-engine';

// Fixtures use integer counts on a 10,000-tick sample (0.01% granularity),
// so every requested two-decimal percentage is EXACT and the strict
// threshold comparisons are exact. Digit percentages always sum to 100.
const SAMPLE_TOTAL = 10000;

const snapshotFromPercentages = (
    percentagesByDigit: Record<number, number>,
    opts: { ready?: boolean; revision?: number } = {}
) => {
    const counts = new Array(10).fill(0) as number[];
    Object.entries(percentagesByDigit).forEach(([digit, percentage]) => {
        counts[Number(digit)] = Math.round((percentage / 100) * SAMPLE_TOTAL);
    });
    return createOverUnderDistributionFromCounts(
        counts,
        SAMPLE_TOTAL,
        SAMPLE_TOTAL,
        opts.revision ?? 1,
        (opts.revision ?? 1) * 100,
        opts.ready ?? true
    );
};

// Strong Over only: digits 0–3 strictly below 9.9, digit 4 above (no
// additional indicator), digits 6–9 NOT all below (10.5 blockers).
const OVER_ONLY = { 0: 9.8, 1: 9.8, 2: 9.8, 3: 9.8, 4: 12, 5: 10.7, 6: 10.5, 7: 10.5, 8: 10.5, 9: 6.6 };

// Digit 0 sits exactly ON the threshold — strictness must reject Over.
const OVER_ON_THRESHOLD = { 0: 9.9, 1: 9.8, 2: 9.8, 3: 9.8, 4: 12, 5: 10.8, 6: 10.5, 7: 10.5, 8: 10.5, 9: 6.4 };

// Strong Under only: digits 6–9 strictly below 9.9, digit 5 above (no
// additional indicator), digits 0–3 NOT all below (10.5 blockers).
const UNDER_ONLY = { 0: 10.5, 1: 10.5, 2: 10.5, 3: 10.3, 4: 10, 5: 10, 6: 9.7, 7: 9.6, 8: 9.5, 9: 9.4 };

// Both sides qualified with the Over additional digit 4 also below the
// threshold (digit 5 absorbs the remainder — a Both market can carry at
// most one additional indicator at a 9.9% threshold).
const BOTH_WITH_OVER_EXTRA = {
    0: 9.8,
    1: 9.8,
    2: 9.8,
    3: 9.8,
    4: 9.8,
    5: 11.8,
    6: 9.8,
    7: 9.8,
    8: 9.8,
    9: 9.8,
};

const evaluateRow = (
    percentagesByDigit: Record<number, number>,
    threshold = 9.9,
    opts: { ready?: boolean; symbol?: string; group?: string } = {}
): AutoMarketMonitorRow =>
    evaluateAutoMarketMonitorMarket(
        opts.symbol ?? 'R_100',
        opts.symbol ?? 'Volatility 100 Index',
        opts.group ?? 'continuous_indices',
        snapshotFromPercentages(percentagesByDigit, opts),
        threshold,
        true
    );

describe('Auto Market Monitor engine — settings normalization', () => {
    it('defaults the threshold to 9.9% and clamps edits to the 1–25 band', () => {
        expect(AUTO_MARKET_MONITOR_THRESHOLD_DEFAULT).toBe(9.9);
        expect(normalizeAutoMarketMonitorThreshold(undefined)).toBe(9.9);
        expect(normalizeAutoMarketMonitorThreshold('not-a-number')).toBe(9.9);
        expect(normalizeAutoMarketMonitorThreshold(0.5)).toBe(1);
        expect(normalizeAutoMarketMonitorThreshold(40)).toBe(25);
        expect(normalizeAutoMarketMonitorThreshold(12.345)).toBe(12.35);
        expect(normalizeAutoMarketMonitorThreshold(9.9)).toBe(9.9);
    });

    it('normalizes market selections with absent = enabled (all selected by default)', () => {
        expect(normalizeAutoMarketMonitorSelection(undefined)).toEqual({});
        expect(normalizeAutoMarketMonitorSelection('junk')).toEqual({});
        // Keys outside the symbol alphabet are dropped entirely.
        expect(
            normalizeAutoMarketMonitorSelection({ R_10: false, R_25: true, R_50: undefined, 'bad symbol!': false })
        ).toEqual({ R_10: false, R_25: true, R_50: true });
    });

    it('offers exactly the Over/Under market groups (the tool\'s own four)', () => {
        expect(AUTO_MARKET_MONITOR_MARKET_GROUP_OPTIONS.map(option => option.value)).toEqual([
            'continuous_indices',
            'include_1s_indices',
            'daily_reset_indices',
            'jump_indices',
        ]);
    });
});

describe('Auto Market Monitor engine — qualification', () => {
    it('qualifies Strong Over only when digits 0–3 are EACH strictly below the threshold', () => {
        const row = evaluateRow(OVER_ONLY);
        expect(row.qualifies).toBe(true);
        expect(row.side).toBe('over');
        expect(row.overAdditional).toBe(false);
        expect(row.underAdditional).toBe(false);
        expect(row.overPercentages).toEqual([9.8, 9.8, 9.8, 9.8]);
        expect(row.groupName).toBe('Continuous indices');
    });

    it('treats a digit sitting exactly ON the threshold as NOT qualified (strict)', () => {
        const row = evaluateRow(OVER_ON_THRESHOLD);
        expect(row.qualifies).toBe(false);
        expect(row.side).toBeNull();
    });

    it('qualifies Strong Under only when digits 6–9 are EACH strictly below the threshold', () => {
        const row = evaluateRow(UNDER_ONLY);
        expect(row.qualifies).toBe(true);
        expect(row.side).toBe('under');
        expect(row.underPercentages).toEqual([9.7, 9.6, 9.5, 9.4]);
    });

    it('qualifies Both when both mandatory conditions hold', () => {
        const row = evaluateRow(BOTH_WITH_OVER_EXTRA);
        expect(row.qualifies).toBe(true);
        expect(row.side).toBe('both');
    });

    it('adds digit 4 as an Over strength indicator without weakening the mandatory rule', () => {
        // Digit 4 below threshold but digit 3 above → NOT qualified (the
        // additional indicator can never qualify a market on its own).
        const rejected = evaluateRow({ 0: 9.5, 1: 9.5, 2: 9.5, 3: 10.5, 4: 9, 5: 11.5, 6: 10.5, 7: 10.5, 8: 10.5, 9: 9 });
        expect(rejected.qualifies).toBe(false);
        expect(rejected.overAdditional).toBe(false);

        // Both sides below AND digit 4 below → Both with the Over indicator.
        const accepted = evaluateRow(BOTH_WITH_OVER_EXTRA);
        expect(accepted.qualifies).toBe(true);
        expect(accepted.side).toBe('both');
        expect(accepted.overAdditional).toBe(true);
        expect(accepted.underAdditional).toBe(false);
        expect(accepted.additionalSide).toBe('over');
        expect(accepted.over4Percentage).toBe(9.8);
    });

    it('adds digit 5 as an Under strength indicator without weakening the mandatory rule', () => {
        // Digit 5 below threshold but digit 9 above → NOT qualified.
        const rejected = evaluateRow({ 0: 10.5, 1: 10.5, 2: 10.5, 3: 10.3, 4: 11, 5: 9, 6: 9.5, 7: 9.5, 8: 9.5, 9: 10.2 });
        expect(rejected.qualifies).toBe(false);
        expect(rejected.underAdditional).toBe(false);

        // Under qualified AND digit 5 below → Under + indicator (digits 0–3
        // blocked at 10.2, digits 6–9 all strictly below the threshold).
        // Sum: 4×10.2 + 11 + 9 + 4×9.8 = 100.
        const accepted = evaluateRow({ 0: 10.2, 1: 10.2, 2: 10.2, 3: 10.2, 4: 11, 5: 9, 6: 9.8, 7: 9.8, 8: 9.8, 9: 9.8 });
        expect(accepted.qualifies).toBe(true);
        expect(accepted.side).toBe('under');
        expect(accepted.underAdditional).toBe(true);
        expect(accepted.additionalSide).toBe('under');
        expect(accepted.under5Percentage).toBe(9);
    });

    it('never qualifies an incomplete or non-live sample', () => {
        const row = evaluateRow(OVER_ONLY, 9.9, { ready: false });
        expect(row.qualifies).toBe(false);
        expect(row.side).toBeNull();
        // Honest live percentages are still displayed.
        expect(row.overPercentages).toEqual([9.8, 9.8, 9.8, 9.8]);
        expect(row.underPercentages).toEqual([10.5, 10.5, 10.5, 6.6]);
    });

    it('honors the configured threshold instead of a hard-coded ceiling', () => {
        // At a 10.5% threshold the same distribution that failed 9.9% now
        // qualifies; at 9.0% nothing qualifies.
        expect(evaluateRow(OVER_ONLY, 10.5).qualifies).toBe(true);
        expect(evaluateRow(OVER_ONLY, 9.0).qualifies).toBe(false);
    });
});

describe('Auto Market Monitor engine — deterministic ranking', () => {
    const row = (symbol: string, overrides: Partial<AutoMarketMonitorRow>): AutoMarketMonitorRow => ({
        symbol,
        displayName: symbol,
        group: 'continuous_indices',
        groupName: 'Continuous indices',
        qualifies: false,
        side: null,
        additionalSide: null,
        overPercentages: [10, 10, 10, 10],
        underPercentages: [10, 10, 10, 10],
        over4Percentage: 10,
        under5Percentage: 10,
        overAdditional: false,
        underAdditional: false,
        rankBasisWorst: 10,
        rankBasisAverage: 10,
        rankBasisAdditional: 10,
        rank: 0,
        sampleSize: SAMPLE_TOTAL,
        requiredSampleSize: SAMPLE_TOTAL,
        revision: 1,
        updatedAt: 1,
        subscribed: true,
        ...overrides,
    });

    it('ranks lower qualifying percentages as stronger candidates', () => {
        const ranked = rankAutoMarketMonitorMarkets([
            row('B', { qualifies: true, side: 'over', rankBasisWorst: 9.5 }),
            row('A', { qualifies: true, side: 'over', rankBasisWorst: 9.1 }),
            row('C', { qualifies: true, side: 'under', rankBasisWorst: 9.3 }),
        ]);
        expect(ranked.map(item => item.symbol)).toEqual(['A', 'C', 'B']);
        expect(ranked.map(item => item.rank)).toEqual([1, 2, 3]);
    });

    it('breaks worst-percentage ties by average, then additional digit, then name', () => {
        const ranked = rankAutoMarketMonitorMarkets([
            row('delta', { qualifies: true, side: 'over', rankBasisWorst: 9.1, rankBasisAverage: 9.0, rankBasisAdditional: 9.0 }),
            row('charlie', { qualifies: true, side: 'over', rankBasisWorst: 9.1, rankBasisAverage: 8.8, rankBasisAdditional: 9.5 }),
            row('bravo', { qualifies: true, side: 'over', rankBasisWorst: 9.1, rankBasisAverage: 8.8, rankBasisAdditional: 8.9 }),
            row('alpha', { qualifies: true, side: 'over', rankBasisWorst: 9.1, rankBasisAverage: 8.8, rankBasisAdditional: 8.9 }),
        ]);
        expect(ranked.map(item => item.symbol)).toEqual(['alpha', 'bravo', 'charlie', 'delta']);
    });

    it('places qualified markets before non-qualified ones and is deterministic', () => {
        const input = [
            row('watching', { qualifies: false, rankBasisWorst: 1 }),
            row('qualified', { qualifies: true, side: 'over', rankBasisWorst: 9.9 }),
            row('watching2', { qualifies: false, rankBasisWorst: 2 }),
        ];
        const first = rankAutoMarketMonitorMarkets(input);
        const second = rankAutoMarketMonitorMarkets([...input].reverse());
        expect(first.map(item => item.symbol)).toEqual(['qualified', 'watching', 'watching2']);
        expect(second.map(item => item.symbol)).toEqual(first.map(item => item.symbol));
    });

    it('ranks a Both market on its stronger side', () => {
        const bothStrongerOver = row('both1', {
            qualifies: true,
            side: 'both',
            // Over worst 9.0 / Under worst 9.7 → ranked on Over.
            rankBasisWorst: 9.0,
        });
        const under = row('under1', { qualifies: true, side: 'under', rankBasisWorst: 9.3 });
        const ranked = rankAutoMarketMonitorMarkets([under, bothStrongerOver]);
        expect(ranked.map(item => item.symbol)).toEqual(['both1', 'under1']);
    });

    it('ranks real evaluated rows by their worst qualifying percentage', () => {
        // Stronger Over (worst 9.8 vs 9.9-adjacent distribution with a 9.8
        // worst) — build two Over-qualified distributions differing only in
        // their worst mandatory digit.
        const stronger = evaluateRow({ 0: 9.5, 1: 9.6, 2: 9.7, 3: 9.8, 4: 12, 5: 10.7, 6: 10.4, 7: 10.4, 8: 10.4, 9: 7.5 });
        const weaker = evaluateRow({ 0: 9.8, 1: 9.8, 2: 9.8, 3: 9.8, 4: 12, 5: 10.7, 6: 10.5, 7: 10.5, 8: 10.5, 9: 6.6 }, 9.9, {
            symbol: 'weaker',
        });
        expect(stronger.qualifies).toBe(true);
        expect(weaker.qualifies).toBe(true);
        const ranked = rankAutoMarketMonitorMarkets([weaker, stronger]);
        expect(ranked.map(item => item.symbol)).toEqual(['R_100', 'weaker']);
        expect(ranked[0].rankBasisWorst).toBe(9.8);
        expect(ranked[1].rankBasisWorst).toBe(9.8);
        // Same worst → the average decides (9.65 vs 9.8).
        expect(ranked[0].rankBasisAverage).toBeCloseTo(9.65, 10);
    });
});

describe('Auto Market Monitor engine — description', () => {
    it('documents the strict rule, the additional digits and the monitor-only guarantee', () => {
        const text = describeAutoMarketMonitorSettings({
            enabled: true,
            threshold: 9.9,
            marketGroups: {},
            markets: {},
        });
        expect(text).toContain('strictly below 9.90%');
        expect(text).toContain('Digit 4');
        expect(text).toContain('digit 5');
        expect(text).toContain('never executes');
    });
});
