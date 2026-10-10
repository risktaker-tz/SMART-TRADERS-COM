// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — MATCHES/DIFFERS HISTOGRAM AUTOMATION ENGINE (pure core)
//
// A self-contained automation layer for the Matches/Differs contract view.
// It evaluates the SAME live digit-distribution histogram the existing
// Matches/Differs cards display — computed from the SAME shared tick
// stream, the SAME window and the SAME rank formulas (matches-tool-engine)
// — and reports genuinely qualified markets so trades execute through the
// EXISTING Trading Lab pipeline (startTrading → fireTrade → the existing
// DIGITMATCH/DIGITDIFF purchase with the user's own prediction and
// barrier). It never purchases anything itself, never opens a WebSocket
// and never substitutes data.
//
// COMPARISON STRATEGY (fully user-configurable):
//   The user picks TWO ranked histogram entries — Rank A and Rank B, each
//   any of the 1st…10th most/least appearing digit — and a maximum gap in
//   percentage points. A market QUALIFIES only while
//       |percentage(Rank A) − percentage(Rank B)| ≤ gapTolerance.
//   The DEFAULT example strategy is Rank A = 1st-highest, Rank B =
//   2nd-highest with gapTolerance 0 — i.e. the user's Matches/Differs
//   prediction executes ONLY when the two highest digit percentages become
//   EQUALLY DISTRIBUTED with exactly 0 gap. Tolerance 0 is exact equality;
//   any value above 0 widens the accepted band (e.g. 1st vs 10th within
//   0.30 pp). Qualification is a live STATE, recomputed on every new tick
//   from actual data — never synthetic, never cached from stale signals.
//
// AUTO MARKET MONITOR (optional, disabled by default):
//   When enabled, every selected Matches/Differs market is monitored
//   INDEPENDENTLY — its own digit buffer, its own tick subscription on the
//   SHARED api_base WebSocket — and markets are ranked: qualified first
//   (tightest gap first), then the closest near-misses, exactly like the
//   existing Matches Tool scanner ranking. Monitoring NEVER trades by
//   itself; a separate AUTO EXECUTE toggle arms execution.
//
// MARKET CATEGORIES: exactly the four existing lab groups — Continuous
//   Indices and One-Second Indices enabled by default; Daily Reset Indices
//   and Jump Indices disabled by default. Individual markets inside every
//   category can be toggled independently and every selection is respected
//   during monitoring, ranking and execution.
//
// EXECUTION: the user's EXISTING Matches/Differs prediction (Matches or
//   Differs, chosen on the Trading card) and the existing barrier setup
//   (manual digit, or ranked mode resolved per-market from that market's
//   live distribution) are reused untouched. The lab REVALIDATES every
//   armed signal immediately before purchasing — an unqualified or stale
//   signal never executes. After settlement monitoring resumes and the
//   highest-ranked valid candidate is selected next — no overlapping
//   trades, application-wide money management and session TP/SL untouched.
// ═══════════════════════════════════════════════════════════════════════

import {
    buildMatchesScannerResult,
    MATCHES_RANK_OPTIONS,
    type MatchesDistributionSnapshot,
    type MatchesRank,
    type MatchesScannerResult,
    normalizeMatchesScannerMarkets,
    sortMatchesScannerResults,
} from './matches-tool-engine';

// ─── Settings ───────────────────────────────────────────────────────────

/** The four lab market groups supported by Matches/Differs contracts.
 * Continuous + One-Second are enabled by default; Daily Reset + Jump
 * start disabled (the user opts in). */
export type TMatchesDiffersAutomationMarketGroup =
    | 'continuous_indices'
    | 'include_1s_indices'
    | 'daily_reset_indices'
    | 'jump_indices';

export const MATCHES_DIFFERS_AUTOMATION_MARKET_GROUP_OPTIONS: Array<{
    value: TMatchesDiffersAutomationMarketGroup;
    label: string;
}> = [
    { value: 'continuous_indices', label: 'Continuous indices' },
    { value: 'include_1s_indices', label: '1-second indices' },
    { value: 'daily_reset_indices', label: 'Daily reset indices' },
    { value: 'jump_indices', label: 'Jump indices' },
];

export type TMatchesDiffersAutomationSettings = {
    /** Master switch — MONITOR-ONLY. Starts/stops the per-market
     * monitoring and live ranking. Never trades by itself. Default OFF. */
    enabled: boolean;
    /** AUTO EXECUTE — an armed signal executes through the existing
     * pipeline only when this is ALSO on (trades require both toggles
     * plus a genuinely qualified market). Default OFF. */
    autoExecute: boolean;
    /** First compared histogram entry. Default 'most_1' — the 1st-highest
     * digit percentage. */
    rankA: MatchesRank;
    /** Second compared histogram entry. Default 'most_2' — the 2nd-highest
     * digit percentage. */
    rankB: MatchesRank;
    /** Maximum accepted |A − B| gap in percentage points. 0 = exact
     * equality (the default example strategy). Default 0. */
    gapTolerance: number;
    /** The four supported market categories (symbol group → enabled?). */
    marketGroups: Record<TMatchesDiffersAutomationMarketGroup, boolean>;
    /** Individual market selection (symbol → monitored?). A market is
     * monitored when its category is enabled AND the market is not
     * explicitly disabled. */
    markets: Record<string, boolean>;
};

export const MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MAX = 5;
export const MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MIN = 0;
export const MATCHES_DIFFERS_AUTOMATION_TOLERANCE_STEP = 0.05;

export const createDefaultMatchesDiffersMarketGroups = (): Record<TMatchesDiffersAutomationMarketGroup, boolean> => ({
    continuous_indices: true,
    include_1s_indices: true,
    daily_reset_indices: false,
    jump_indices: false,
});

export const createDefaultMatchesDiffersAutomationSettings = (): TMatchesDiffersAutomationSettings => ({
    enabled: false,
    autoExecute: false,
    rankA: 'most_1',
    rankB: 'most_2',
    gapTolerance: 0,
    marketGroups: createDefaultMatchesDiffersMarketGroups(),
    markets: {},
});

// ─── Sanitization (used by the config persistence layer) ────────────────

const sanitizeGapTolerance = (value: unknown): number => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric < 0) return 0;
    return Math.min(MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MAX, Math.round(numeric * 100) / 100);
};

export const normalizeMatchesDiffersAutomationSettings = (stored: unknown): TMatchesDiffersAutomationSettings => {
    const defaults = createDefaultMatchesDiffersAutomationSettings();
    if (!stored || typeof stored !== 'object') return defaults;
    const source = stored as Record<string, unknown>;
    const marketGroups = createDefaultMatchesDiffersMarketGroups();
    if (source.marketGroups && typeof source.marketGroups === 'object') {
        const storedGroups = source.marketGroups as Record<string, unknown>;
        MATCHES_DIFFERS_AUTOMATION_MARKET_GROUP_OPTIONS.forEach(option => {
            // Unset groups keep the DOCUMENTED category default (Continuous
            // + One-Second on, Daily Reset + Jump off) — a missing entry
            // never silently enables a category that defaults to off.
            const stored = storedGroups[option.value];
            marketGroups[option.value] = stored === undefined ? marketGroups[option.value] : stored !== false;
        });
    }
    return {
        enabled: source.enabled === true,
        // Monitor-only default: execution requires an explicit opt-in.
        autoExecute: source.autoExecute === true,
        rankA: MATCHES_RANK_OPTIONS.some(option => option.value === source.rankA)
            ? (source.rankA as MatchesRank)
            : defaults.rankA,
        rankB: MATCHES_RANK_OPTIONS.some(option => option.value === source.rankB)
            ? (source.rankB as MatchesRank)
            : defaults.rankB,
        gapTolerance: sanitizeGapTolerance(source.gapTolerance),
        marketGroups,
        markets: normalizeMatchesScannerMarkets(source.markets),
    };
};

/** Stable signature of the settings that DEFINE a qualifying market. Any
 * change (rank pair or tolerance) invalidates every armed signal and
 * re-ranks every market live — qualification, ranking and execution
 * eligibility all follow the new definition immediately. */
export const matchesDiffersSignalSettingsKey = (settings: TMatchesDiffersAutomationSettings): string =>
    `${settings.rankA}|${settings.rankB}|${settings.gapTolerance}`;

// ─── Qualification (reuses the established Matches Tool scanner core) ───

/** Human-readable comparison label, e.g. "1st Most Appearing vs 2nd Most
 * Appearing within 0.00 pp" — used by the card status line. */
export const describeMatchesDiffersComparison = (
    settings: Pick<TMatchesDiffersAutomationSettings, 'rankA' | 'rankB' | 'gapTolerance'>
): string => {
    const labelOf = (rank: MatchesRank): string =>
        MATCHES_RANK_OPTIONS.find(option => option.value === rank)?.label ?? rank;
    return `${labelOf(settings.rankA)} vs ${labelOf(settings.rankB)} within ${settings.gapTolerance.toFixed(2)} pp`;
};

/** Beginner-friendly self-description used by the card status line. */
export const describeMatchesDiffersAutomationSettings = (settings: TMatchesDiffersAutomationSettings): string =>
    `${describeMatchesDiffersComparison(settings)} · ${
        settings.gapTolerance === 0
            ? 'executes only on exact equal distribution (0 gap)'
            : `executes when the gap is ≤ ${settings.gapTolerance.toFixed(2)} pp`
    } · ${settings.autoExecute ? 'Auto-execute ON' : 'Auto-execute OFF (monitor only)'}`;

/** A monitored market's live row — the Matches Tool scanner result plus
 * the monitor's own liveness fields. */
export type TMatchesDiffersMarketRow = MatchesScannerResult & {
    sampleSize: number;
    /** True while the market holds a live tick subscription. */
    subscribed: boolean;
};

/** Evaluate ONE market's live distribution against the configured rank
 * comparison. Returns null while the sample is still filling (the monitor
 * shows the market as SAMPLING — never as qualified). Qualification is
 * computed with `buildMatchesScannerResult` — the exact implementation the
 * Matches Tool scanner uses — with the tolerance band collapsed onto
 * [0, gapTolerance], so tolerance 0 means EXACT equality. */
export const evaluateMatchesDiffersMarket = (
    symbol: string,
    displayName: string,
    snapshot: MatchesDistributionSnapshot,
    settings: Pick<TMatchesDiffersAutomationSettings, 'rankA' | 'rankB' | 'gapTolerance'>,
    requiredSampleSize: number
): MatchesScannerResult | null =>
    buildMatchesScannerResult(
        symbol,
        displayName,
        snapshot,
        settings.rankA,
        settings.rankB,
        settings.gapTolerance,
        requiredSampleSize,
        0
    );

/** Rank markets: genuinely qualified first (tightest gap = closest to
 * equality), then the closest near-misses — the exact ordering the
 * existing Matches Tool scanner publishes (`sortMatchesScannerResults`),
 * so both monitors rank identical data identically. */
export const rankMatchesDiffersMarkets = (rows: TMatchesDiffersMarketRow[]): TMatchesDiffersMarketRow[] =>
    sortMatchesScannerResults(rows) as TMatchesDiffersMarketRow[];

/** Is a market monitorable? Its category must be enabled AND the market
 * must not be explicitly disabled (per-symbol selections are respected on
 * top of the category toggles). */
export const isMatchesDiffersAutomationMarketEnabled = (
    group: TMatchesDiffersAutomationMarketGroup | null,
    settings: Pick<TMatchesDiffersAutomationSettings, 'marketGroups' | 'markets'>,
    symbol: string
): boolean => Boolean(group && settings.marketGroups[group] !== false && settings.markets[symbol] !== false);
