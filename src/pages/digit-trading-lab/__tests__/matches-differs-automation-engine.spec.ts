// Tests for the Matches/Differs Histogram Automation engine — the pure
// evaluation core (settings, equality qualification, rank comparison,
// ranking and the dynamic signal-definition key).
import {
    createDefaultMatchesDiffersAutomationSettings,
    describeMatchesDiffersAutomationSettings,
    evaluateMatchesDiffersMarket,
    isMatchesDiffersAutomationMarketEnabled,
    matchesDiffersSignalSettingsKey,
    normalizeMatchesDiffersAutomationSettings,
    rankMatchesDiffersMarkets,
    type TMatchesDiffersAutomationSettings,
    type TMatchesDiffersMarketRow,
} from '../matches-differs-automation-engine';
import { createMatchesDistributionFromCounts } from '../matches-tool-engine';

const buildSnapshot = (counts: number[], revision = 0) =>
    createMatchesDistributionFromCounts(
        counts,
        counts.reduce((total, count) => total + count, 0),
        revision
    );

const sampleTotal = (counts: number[]): number => counts.reduce((total, count) => total + count, 0);

const defaultSettings = (): TMatchesDiffersAutomationSettings => createDefaultMatchesDiffersAutomationSettings();

describe('Matches/Differs Histogram Automation — settings', () => {
    it('defaults to the documented example strategy: 1st vs 2nd highest at exact equality, monitor-only', () => {
        const settings = defaultSettings();
        expect(settings.enabled).toBe(false);
        expect(settings.autoExecute).toBe(false);
        expect(settings.rankA).toBe('most_1');
        expect(settings.rankB).toBe('most_2');
        expect(settings.gapTolerance).toBe(0);
        expect(settings.marketGroups.continuous_indices).toBe(true);
        expect(settings.marketGroups.include_1s_indices).toBe(true);
        expect(settings.marketGroups.daily_reset_indices).toBe(false);
        expect(settings.marketGroups.jump_indices).toBe(false);
        expect(settings.markets).toEqual({});
    });

    it('normalizes stored settings and keeps the category defaults for untouched groups', () => {
        const settings = normalizeMatchesDiffersAutomationSettings({
            enabled: true,
            autoExecute: true,
            rankA: 'least_3',
            rankB: 'most_10',
            gapTolerance: 0.4,
            marketGroups: { continuous_indices: false, jump_indices: true },
            markets: { R_100: false, 'BOOM500 ': true, 'bad symbol!': false },
        });
        expect(settings.enabled).toBe(true);
        expect(settings.autoExecute).toBe(true);
        expect(settings.rankA).toBe('least_3');
        expect(settings.rankB).toBe('most_10');
        expect(settings.gapTolerance).toBe(0.4);
        expect(settings.marketGroups).toEqual({
            continuous_indices: false,
            include_1s_indices: true,
            daily_reset_indices: false,
            jump_indices: true,
        });
        // The established market sanitizer keeps valid symbol keys only —
        // malformed entries ('BOOM500 ' with a trailing space, 'bad
        // symbol!') are dropped, never invented.
        expect(settings.markets).toEqual({ R_100: false });
    });

    it('falls back to defaults for junk values and clamps the tolerance', () => {
        expect(normalizeMatchesDiffersAutomationSettings(null)).toEqual(defaultSettings());
        expect(normalizeMatchesDiffersAutomationSettings(undefined)).toEqual(defaultSettings());
        expect(normalizeMatchesDiffersAutomationSettings('junk')).toEqual(defaultSettings());

        const clamped = normalizeMatchesDiffersAutomationSettings({
            rankA: 'nonsense',
            rankB: 42,
            gapTolerance: 99,
        });
        expect(clamped.rankA).toBe('most_1');
        expect(clamped.rankB).toBe('most_2');
        expect(clamped.gapTolerance).toBe(5);

        const negative = normalizeMatchesDiffersAutomationSettings({ gapTolerance: -3 });
        expect(negative.gapTolerance).toBe(0);
    });

    it('the signal-definition key changes only with rank/tolerance edits', () => {
        const settings = defaultSettings();
        const base = matchesDiffersSignalSettingsKey(settings);
        expect(matchesDiffersSignalSettingsKey({ ...settings, enabled: !settings.enabled })).toBe(base);
        expect(matchesDiffersSignalSettingsKey({ ...settings, autoExecute: true })).toBe(base);
        expect(matchesDiffersSignalSettingsKey({ ...settings, markets: { R_100: false } })).toBe(base);
        expect(matchesDiffersSignalSettingsKey({ ...settings, rankB: 'most_10' })).not.toBe(base);
        expect(matchesDiffersSignalSettingsKey({ ...settings, rankA: 'most_4' })).not.toBe(base);
        expect(matchesDiffersSignalSettingsKey({ ...settings, gapTolerance: 0.3 })).not.toBe(base);
    });

    it('describes the strategy in beginner-friendly language', () => {
        const description = describeMatchesDiffersAutomationSettings(defaultSettings());
        expect(description).toContain('1st Most Appearing vs 2nd Most Appearing within 0.00 pp');
        expect(description).toContain('exact equal distribution');
        expect(description).toContain('Auto-execute OFF');
        expect(describeMatchesDiffersAutomationSettings({ ...defaultSettings(), autoExecute: true })).toContain(
            'Auto-execute ON'
        );
    });
});

describe('Matches/Differs Histogram Automation — qualification', () => {
    it('qualifies the default strategy ONLY on exact equal distribution (0 gap)', () => {
        const settings = defaultSettings();
        // Every digit equally distributed: the 1st and 2nd highest
        // percentages are identical (ties break by digit ascending, so the
        // pair is digits 0 and 1) — gap exactly 0.
        const equal = buildSnapshot(new Array(10).fill(10));
        const result = evaluateMatchesDiffersMarket('R_100', 'Volatility 100 Index', equal, settings, 100);
        expect(result).not.toBeNull();
        expect(result!.qualifies).toBe(true);
        expect(result!.rankADigit).toBe(0);
        expect(result!.rankBDigit).toBe(1);
        expect(result!.rankAPercentage).toBeCloseTo(result!.rankBPercentage, 10);
        expect(result!.gap).toBe(0);
    });

    it('rejects any gap at tolerance 0 and accepts it once the tolerance covers it', () => {
        const settings = defaultSettings();
        // 1st: digit 7 (20 of 110), 2nd: digit 3 (19 of 110) — a real,
        // nonzero gap. Tolerance 0 (exact equality) must reject it.
        const counts = [10, 10, 10, 19, 10, 10, 10, 20, 10, 1];
        const total = sampleTotal(counts);
        const expectedGap = Math.abs(((20 - 19) * 100) / total);
        const gapped = buildSnapshot(counts);
        const rejected = evaluateMatchesDiffersMarket('R_100', 'Volatility 100 Index', gapped, settings, total);
        expect(rejected).not.toBeNull();
        expect(rejected!.qualifies).toBe(false);
        expect(rejected!.gap).toBeCloseTo(expectedGap, 10);
        expect(rejected!.gap).toBeGreaterThan(0);

        const widened = evaluateMatchesDiffersMarket(
            'R_100',
            'Volatility 100 Index',
            gapped,
            { ...settings, gapTolerance: 1 },
            total
        );
        expect(widened!.qualifies).toBe(true);
    });

    it('supports any ranked pair — 1st vs 10th highest and 4th vs 7th', () => {
        // counts: digit 0 most appearing … digit 9 least appearing.
        const counts = [30, 26, 22, 18, 14, 11, 9, 7, 5, 3];
        const total = sampleTotal(counts);
        const snapshot = buildSnapshot(counts);
        const settings = defaultSettings();

        // most_10 is the 10th-highest = the least appearing digit (9).
        const firstVsTenth = evaluateMatchesDiffersMarket(
            'R_100',
            'Volatility 100 Index',
            snapshot,
            { ...settings, rankA: 'most_1', rankB: 'most_10' },
            total
        );
        expect(firstVsTenth).not.toBeNull();
        expect(firstVsTenth!.rankADigit).toBe(0);
        expect(firstVsTenth!.rankBDigit).toBe(9);
        expect(firstVsTenth!.gap).toBeCloseTo(((30 - 3) * 100) / total, 6);
        expect(firstVsTenth!.qualifies).toBe(false);

        const fourthVsSeventh = evaluateMatchesDiffersMarket(
            'R_100',
            'Volatility 100 Index',
            snapshot,
            { ...settings, rankA: 'most_4', rankB: 'most_7' },
            total
        );
        expect(fourthVsSeventh).not.toBeNull();
        expect(fourthVsSeventh!.rankADigit).toBe(3);
        expect(fourthVsSeventh!.rankBDigit).toBe(6);
        expect(fourthVsSeventh!.qualifies).toBe(false);
        // 18 vs 9 of 145 — wider than the exact-equality band.
        expect(fourthVsSeventh!.gap).toBeCloseTo(((18 - 9) * 100) / total, 6);
    });

    it('returns null while the sample is still filling — a market is never qualified on partial data', () => {
        const settings = defaultSettings();
        const partial = buildSnapshot(new Array(10).fill(10)); // 100 samples
        expect(evaluateMatchesDiffersMarket('R_100', 'Volatility 100 Index', partial, settings, 1000)).toBeNull();
    });
});

describe('Matches/Differs Histogram Automation — ranking + market selection', () => {
    const row = (overrides: Partial<TMatchesDiffersMarketRow>): TMatchesDiffersMarketRow => ({
        symbol: 'R_100',
        displayName: 'Volatility 100 Index',
        rankADigit: 1,
        rankAPercentage: 10,
        rankBDigit: 2,
        rankBPercentage: 10,
        gap: 0,
        qualifies: true,
        revision: 0,
        sampleSize: 100,
        subscribed: true,
        ...overrides,
    });

    it('ranks qualified markets first (tightest gap first), then near-misses, symbol as tiebreak', () => {
        const ranked = rankMatchesDiffersMarkets([
            row({ symbol: 'R_100', gap: 0.4, qualifies: false }),
            row({ symbol: 'R_50', gap: 0.2, qualifies: true }),
            row({ symbol: 'R_25', gap: 0.3, qualifies: true }),
            row({ symbol: 'R_10', gap: 0.1, qualifies: true }),
            row({ symbol: 'R_75', gap: 0.1, qualifies: false }),
        ]);
        expect(ranked.map(entry => entry.symbol)).toEqual(['R_10', 'R_50', 'R_25', 'R_75', 'R_100']);
    });

    it('respects category toggles AND individual market selections', () => {
        const settings = normalizeMatchesDiffersAutomationSettings({
            marketGroups: { continuous_indices: true, jump_indices: true },
            markets: { R_100: false, JD10: true },
        });
        // Continuous category on, R_100 explicitly disabled → not monitored.
        expect(isMatchesDiffersAutomationMarketEnabled('continuous_indices', settings, 'R_100')).toBe(false);
        expect(isMatchesDiffersAutomationMarketEnabled('continuous_indices', settings, 'R_50')).toBe(true);
        // Jump category on, JD10 enabled → monitored.
        expect(isMatchesDiffersAutomationMarketEnabled('jump_indices', settings, 'JD10')).toBe(true);
        expect(isMatchesDiffersAutomationMarketEnabled('jump_indices', settings, 'JD5')).toBe(true);
        // Disabled categories never monitor, whatever the market says.
        expect(isMatchesDiffersAutomationMarketEnabled('daily_reset_indices', settings, 'RDBEAR')).toBe(false);
        // No group (unsupported category) → never monitored.
        expect(isMatchesDiffersAutomationMarketEnabled(null, settings, 'BOOM500')).toBe(false);
    });
});
