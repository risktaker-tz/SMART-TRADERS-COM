import {
    getAutoMarketGroup,
    isOneSecondContinuousIndex,
    normalizeAutoMarketGroups,
} from '@/external/bot-skeleton/services/tradeEngine/utils/auto-market-groups';

// ───────────── Types ─────────────

export type EvenOddToolSide = 'even' | 'odd';
export type EvenOddToolScope = EvenOddToolSide | 'both';

export type EvenOddStrengthTier = 'E5' | 'E4' | 'E3' | 'O5' | 'O4' | 'O3';

export type EvenOddAutomationPhase =
    | 'IDLE'
    | 'SCANNING'
    | 'MARKET_LOCKED'
    | 'WAITING_FOR_TRIGGER'
    | 'ARMED'
    | 'WAITING_FOR_CONFIRMATION_1'
    | 'WAITING_FOR_CONFIRMATION_2'
    | 'ORDER_IN_FLIGHT'
    | 'WAITING_FOR_RESULT'
    | 'INVALIDATED'
    | 'STOPPED';

export type EvenOddDistributionSnapshot = {
    counts: number[];
    percentages: number[];
    sampleSize: number;
    requiredSampleSize: number;
    revision: number;
    updatedAt: number;
    ready: boolean;
};

export type EvenOddQualification = {
    /** Strength tier or null if not qualified */
    tier: EvenOddStrengthTier | null;
    /** Ranked digits from most to least appearing */
    rankedDigits: number[];
    /** Top 3 most appearing digits */
    top3: number[];
    /** Top 4 most appearing digits */
    top4: number[];
    /** Top 5 most appearing digits */
    top5: number[];
    /** Least appearing digit */
    least: number;
    /** Top 3 score (average % of top 3 digits) */
    top3Score: number;
    /** Top 4 score (average % of top 4 digits) */
    top4Score: number;
    /** Top 5 score (average % of top 5 digits) */
    top5Score: number;
    /** Highest percentage among top digits */
    highestPercentage: number;
    /** Even qualified: at minimum top 3 even + least odd, AND ranking + opposite-side gates pass */
    evenQualified: boolean;
    /** Odd qualified: at minimum top 3 odd + least even, AND ranking + opposite-side gates pass */
    oddQualified: boolean;
    /** Even tier meets auto gate (E4+ required) */
    evenAutoEligible: boolean;
    /** Odd tier meets auto gate (O4+ required) */
    oddAutoEligible: boolean;
    /** Least appearing digit that is Odd (trigger for Even entry) */
    leastOdd: number | null;
    /** Least appearing digit that is Even (trigger for Odd entry) */
    leastEven: number | null;
    /** Percentage of the 2nd most appearing digit (ranked[1]) */
    secondMostPct: number;
    /** Percentage of the 3rd most appearing digit (ranked[2]) */
    thirdMostPct: number;
    /** Percentage of the 4th most appearing digit (ranked[3]) */
    fourthMostPct: number;
    /** Ranking gates passed: 2nd >= 10.7%, 3rd >= 10.5%, 4th > 10.1% */
    rankingGatesPassed: boolean;
    /** Each odd digit (1, 3, 5, 7, 9) is <= 9.7% individually (required for Even qualification) */
    oddDigitsWithinLimit: boolean;
    /** Each even digit (0, 2, 4, 6, 8) is <= 9.7% individually (required for Odd qualification) */
    evenDigitsWithinLimit: boolean;
};

export type EvenOddScannerLabel = 'Qualified' | 'Near Qualifying' | 'Monitoring';

export type EvenOddScannerResult = {
    symbol: string;
    displayName: string;
    side: EvenOddToolSide;
    tier: EvenOddStrengthTier;
    watchedDigits: number[];
    watchedPercentages: number[];
    top3: number[];
    least: number;
    score: number;
    highestPercentage: number;
    eligibleForAuto: boolean;
    triggerDigit: number;
    revision: number;
    updatedAt: number;
    rank: number;
    isNear: boolean;
    label: EvenOddScannerLabel;
};

export type EvenOddExecutionDecision = {
    symbol: string;
    side: EvenOddToolSide;
    prediction: EvenOddToolSide;
    triggerDigit: number;
    confirmation1: number;
    confirmation2: number;
    tier: EvenOddStrengthTier;
    revision: number;
};

export type EvenOddExecutionContext = {
    autoScan: boolean;
    autoPurchase: boolean;
    startActive: boolean;
    cycleOpen: boolean;
    feedCurrent: boolean;
    orderInFlight: boolean;
    lockedSymbol: string | null;
    lockedSide: EvenOddToolSide | null;
};

export type EvenOddCycleSession = {
    sessionPnl: number;
    currentStake: number;
    totalTrades: number;
    consecutiveLosses: number;
    consecutiveWins: number;
    consecutiveWinProfit: number;
    isRecoveryMode: boolean;
    recoveryWins: number;
    recoveryCompleted: boolean;
    lossStreakAccumulatedLoss: number;
    mmActiveTrades: number;
    mmResetWins: number;
    mmResetLosses: number;
    mmCycleStartPnl: number;
    mmCycleStartTrades: number;
    cwrCompoundedStake: number;
    cwrRecoveryLevel: number;
};

export type EvenOddAutomationState = {
    phase: EvenOddAutomationPhase;
    symbol: string | null;
    side: EvenOddToolSide | null;
    triggerDigit: number | null;
    confirmation1: number | null;
    confirmationTicks: number;
    lastProcessedRevision: number;
};

// ───────────── Constants ─────────────

export const DEFAULT_EVEN_ODD_AUTO_DURATIONS: Record<string, number> = {
    continuous_indices: 1,
    include_1s_indices: 2,
    jump_indices: 2,
    daily_reset_index: 1,
    crash_boom: 1,
    range_break_indices: 1,
    step_indices: 1,
    forex_basket: 1,
    commodity_basket: 1,
};

const NEAR_QUALIFYING_MAX = 3;

// Qualification hardening gates (apply only to qualification + ranking, not execution)
const SECOND_MOST_MIN_PERCENT = 10.7; // 2nd most appearing digit must be >= 10.7%
const THIRD_MOST_MIN_PERCENT = 10.5; // 3rd most appearing digit must be >= 10.5%
const FOURTH_MOST_MIN_PERCENT = 10.1; // 4th most appearing digit must be > 10.1% (strict)
const OPPOSITE_SIDE_MAX_PERCENT = 9.7; // Each opposite-side digit must be <= 9.7% individually

const ODD_DIGITS = [1, 3, 5, 7, 9];
const EVEN_DIGITS = [0, 2, 4, 6, 8];

const isEven = (digit: number): boolean => digit % 2 === 0;
const isOdd = (digit: number): boolean => digit % 2 !== 0;

// ───────────── Market Group / Normalization ─────────────

export const getEvenOddMarketGroup = (market: Record<string, unknown>): string => {
    const group = getAutoMarketGroup(market);
    return group === 'continuous_indices' && isOneSecondContinuousIndex(market) ? 'include_1s_indices' : group;
};

export const normalizeEvenOddMarketSelections = (value: unknown): Record<string, boolean> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .filter(([symbol]) => /^[A-Za-z0-9_.:-]{1,64}$/.test(symbol))
            .map(([symbol, enabled]) => [symbol, enabled !== false])
    );
};

export const normalizeEvenOddAutoDurations = (value: unknown): Record<string, number> => {
    const source =
        value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const groupKeys = new Set([
        ...Object.keys(normalizeAutoMarketGroups()),
        ...Object.keys(DEFAULT_EVEN_ODD_AUTO_DURATIONS),
        ...Object.keys(source),
    ]);
    return Object.fromEntries(
        Array.from(groupKeys).map(group => {
            const defaultDuration = DEFAULT_EVEN_ODD_AUTO_DURATIONS[group] ?? 1;
            const numeric = Number(source[group]);
            return [group, Number.isFinite(numeric) ? Math.min(10, Math.max(1, Math.round(numeric))) : defaultDuration];
        })
    );
};

export const isEvenOddScannerMarketEnabled = (
    market: Record<string, unknown>,
    marketGroups: Record<string, boolean>,
    marketSelections: Record<string, boolean>
): boolean => {
    const group = getEvenOddMarketGroup(market);
    const groups = normalizeAutoMarketGroups(marketGroups);
    const symbol = String(market.underlying_symbol || market.symbol || market.symbol_code || '');
    return Boolean(group && groups[group] !== false && symbol && marketSelections[symbol] !== false);
};

// ───────────── Distribution ─────────────

export const createEvenOddDistributionFromCounts = (
    countsInput: number[],
    sampleSizeInput: number,
    requiredSampleSizeInput: number,
    revision = 0,
    updatedAt = Date.now(),
    hasFreshLiveTick = false
): EvenOddDistributionSnapshot => {
    const counts = Array.from({ length: 10 }, (_, digit) => Math.max(0, Math.round(Number(countsInput[digit]) || 0)));
    const sampleSize = Math.max(0, Math.round(Number(sampleSizeInput) || 0));
    const requiredSampleSize = Math.max(1, Math.round(Number(requiredSampleSizeInput) || 1));
    const percentages = counts.map(count => (sampleSize > 0 ? (count * 100) / sampleSize : 0));
    return {
        counts,
        percentages,
        sampleSize,
        requiredSampleSize,
        revision,
        updatedAt,
        ready:
            hasFreshLiveTick &&
            sampleSize === requiredSampleSize &&
            counts.reduce((sum, count) => sum + count, 0) === sampleSize,
    };
};

export const createEvenOddDistribution = (
    digits: number[],
    requiredSampleSize: number,
    revision = 0,
    updatedAt = Date.now(),
    hasFreshLiveTick = true
): EvenOddDistributionSnapshot => {
    const windowSize = Math.max(1, Math.round(requiredSampleSize));
    const window = digits.slice(-windowSize).filter(digit => Number.isInteger(digit) && digit >= 0 && digit <= 9);
    const counts = new Array(10).fill(0) as number[];
    window.forEach(digit => { counts[digit] += 1; });
    return createEvenOddDistributionFromCounts(
        counts,
        window.length,
        windowSize,
        revision,
        updatedAt,
        hasFreshLiveTick
    );
};

export const appendEvenOddDigit = (
    digits: number[],
    counts: number[],
    digit: number,
    requiredSampleSize: number
): void => {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9) return;
    digits.push(digit);
    counts[digit] += 1;
    while (digits.length > requiredSampleSize) {
        const removed = digits.shift();
        if (removed !== undefined) counts[removed] = Math.max(0, counts[removed] - 1);
    }
};

// ───────────── Qualification ─────────────

const average = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

const rankDigitsByCount = (counts: number[]): number[] => {
    // Sort digits 0-9 by count descending (most appearing first), break ties by digit ascending
    return Array.from({ length: 10 }, (_, i) => i)
        .sort((a, b) => counts[b] - counts[a] || a - b);
};

export const evaluateEvenOddQualification = (
    snapshot: EvenOddDistributionSnapshot
): EvenOddQualification | null => {
    if (!snapshot.ready || snapshot.percentages.length !== 10) return null;

    const ranked = rankDigitsByCount(snapshot.counts);
    const top3 = ranked.slice(0, 3);
    const top4 = ranked.slice(0, 4);
    const top5 = ranked.slice(0, 5);
    const least = ranked[9]; // 10th position = least appearing

    // Qualification hardening: ranking gates on 2nd, 3rd, 4th most appearing digits.
    // These thresholds apply to the side being evaluated (both Even and Odd).
    const secondMostPct = snapshot.percentages[ranked[1]];
    const thirdMostPct = snapshot.percentages[ranked[2]];
    const fourthMostPct = snapshot.percentages[ranked[3]];
    const rankingGatesPassed =
        secondMostPct >= SECOND_MOST_MIN_PERCENT &&
        thirdMostPct >= THIRD_MOST_MIN_PERCENT &&
        fourthMostPct > FOURTH_MOST_MIN_PERCENT; // strict > for 4th most

    // Qualification hardening: opposite-side digit ceilings.
    // For an Even signal, each odd digit (1, 3, 5, 7, 9) must be <= 9.7% individually.
    // For an Odd signal, each even digit (0, 2, 4, 6, 8) must be <= 9.7% individually.
    // No averages, no compensation.
    const oddDigitsWithinLimit = ODD_DIGITS.every(d => snapshot.percentages[d] <= OPPOSITE_SIDE_MAX_PERCENT);
    const evenDigitsWithinLimit = EVEN_DIGITS.every(d => snapshot.percentages[d] <= OPPOSITE_SIDE_MAX_PERCENT);

    // Even qualification checks
    const top3AllEven = top3.every(isEven);
    const top4AllEven = top4.every(isEven);
    const top5AllEven = top5.every(isEven);
    const leastIsOdd = isOdd(least);

    // Odd qualification checks
    const top3AllOdd = top3.every(isOdd);
    const top4AllOdd = top4.every(isOdd);
    const top5AllOdd = top5.every(isOdd);
    const leastIsEven = isEven(least);

    // Determine tier — only when parity structure AND hardening gates pass.
    // Under the new gates, E3/O3 are practically unreachable because the 4th most
    // must be > 10.1% while opposite-side digits must be <= 9.7%, forcing the 4th
    // most to be on the same side as the signal (i.e., top 4 same parity = E4/O4 minimum).
    let tier: EvenOddStrengthTier | null = null;
    if (rankingGatesPassed && oddDigitsWithinLimit && top5AllEven && leastIsOdd) tier = 'E5';
    else if (rankingGatesPassed && oddDigitsWithinLimit && top4AllEven && leastIsOdd) tier = 'E4';
    else if (rankingGatesPassed && oddDigitsWithinLimit && top3AllEven && leastIsOdd) tier = 'E3';
    else if (rankingGatesPassed && evenDigitsWithinLimit && top5AllOdd && leastIsEven) tier = 'O5';
    else if (rankingGatesPassed && evenDigitsWithinLimit && top4AllOdd && leastIsEven) tier = 'O4';
    else if (rankingGatesPassed && evenDigitsWithinLimit && top3AllOdd && leastIsEven) tier = 'O3';

    const evenQualified = top3AllEven && leastIsOdd && rankingGatesPassed && oddDigitsWithinLimit;
    const oddQualified = top3AllOdd && leastIsEven && rankingGatesPassed && evenDigitsWithinLimit;

    // Auto purchase gate: E4+ for Even, O4+ for Odd
    const evenAutoEligible = (tier === 'E4' || tier === 'E5');
    const oddAutoEligible = (tier === 'O4' || tier === 'O5');

    // Trigger digits
    // For Even entry: least appearing Odd digit
    const oddDigits = ranked.filter(isOdd);
    const leastOdd = oddDigits.length > 0 ? oddDigits[oddDigits.length - 1] : null;

    // For Odd entry: least appearing Even digit
    const evenDigits = ranked.filter(isEven);
    const leastEven = evenDigits.length > 0 ? evenDigits[evenDigits.length - 1] : null;

    const top3Score = average(top3.map(d => snapshot.percentages[d]));
    const top4Score = average(top4.map(d => snapshot.percentages[d]));
    const top5Score = average(top5.map(d => snapshot.percentages[d]));
    const highestPercentage = Math.max(...top5.map(d => snapshot.percentages[d]));

    return {
        tier,
        rankedDigits: ranked,
        top3, top4, top5, least,
        top3Score, top4Score, top5Score,
        highestPercentage,
        evenQualified, oddQualified,
        evenAutoEligible, oddAutoEligible,
        leastOdd, leastEven,
        secondMostPct, thirdMostPct, fourthMostPct,
        rankingGatesPassed,
        oddDigitsWithinLimit, evenDigitsWithinLimit,
    };
};

// ───────────── Scanner Results ─────────────

export const buildEvenOddScannerResults = (
    symbol: string,
    displayName: string,
    snapshot: EvenOddDistributionSnapshot,
    scope: EvenOddToolScope
): EvenOddScannerResult[] => {
    const qualification = evaluateEvenOddQualification(snapshot);
    if (!qualification) return [];
    const results: EvenOddScannerResult[] = [];

    // Even qualified results
    if ((scope === 'even' || scope === 'both') && qualification.evenQualified && qualification.tier) {
        const tier = qualification.tier as EvenOddStrengthTier;
        results.push({
            symbol,
            displayName,
            side: 'even',
            tier,
            watchedDigits: qualification.top5,
            watchedPercentages: qualification.top5.map(d => snapshot.percentages[d]),
            top3: qualification.top3,
            least: qualification.least,
            score: qualification.top3Score,
            highestPercentage: qualification.highestPercentage,
            eligibleForAuto: qualification.evenAutoEligible,
            triggerDigit: qualification.leastOdd ?? qualification.least,
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: false,
            label: 'Qualified',
        });
    }

    // Odd qualified results
    if ((scope === 'odd' || scope === 'both') && qualification.oddQualified && qualification.tier) {
        const tier = qualification.tier as EvenOddStrengthTier;
        // If the market qualified for both (shouldn't happen but defensive), we already pushed even
        // Actually a market can only be one tier at a time since top3 can't be both all-even and all-odd
        results.push({
            symbol,
            displayName,
            side: 'odd',
            tier,
            watchedDigits: qualification.top5,
            watchedPercentages: qualification.top5.map(d => snapshot.percentages[d]),
            top3: qualification.top3,
            least: qualification.least,
            score: qualification.top3Score,
            highestPercentage: qualification.highestPercentage,
            eligibleForAuto: qualification.oddAutoEligible,
            triggerDigit: qualification.leastEven ?? qualification.least,
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: false,
            label: 'Qualified',
        });
    }

    return results;
};

export const buildEvenOddNearResults = (
    symbol: string,
    displayName: string,
    snapshot: EvenOddDistributionSnapshot,
    scope: EvenOddToolScope
): EvenOddScannerResult[] => {
    if (!snapshot.ready || snapshot.percentages.length !== 10) return [];
    const results: EvenOddScannerResult[] = [];

    const ranked = rankDigitsByCount(snapshot.counts);
    const top3 = ranked.slice(0, 3);
    const top5 = ranked.slice(0, 5);
    const least = ranked[9];
    const top3Score = average(top3.map(d => snapshot.percentages[d]));
    const highestPercentage = Math.max(...top5.map(d => snapshot.percentages[d]));

    if (scope === 'even' || scope === 'both') {
        results.push({
            symbol,
            displayName,
            side: 'even',
            tier: 'E3', // placeholder, not actually qualified
            watchedDigits: top5,
            watchedPercentages: top5.map(d => snapshot.percentages[d]),
            top3,
            least,
            score: top3Score,
            highestPercentage,
            eligibleForAuto: false,
            triggerDigit: least,
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: true,
            label: 'Monitoring',
        });
    }

    if (scope === 'odd' || scope === 'both') {
        results.push({
            symbol,
            displayName,
            side: 'odd',
            tier: 'O3', // placeholder
            watchedDigits: top5,
            watchedPercentages: top5.map(d => snapshot.percentages[d]),
            top3,
            least,
            score: top3Score,
            highestPercentage,
            eligibleForAuto: false,
            triggerDigit: least,
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: true,
            label: 'Monitoring',
        });
    }

    return results;
};

export const labelEvenOddScannerResults = (results: EvenOddScannerResult[]): EvenOddScannerResult[] => {
    let nearCount = 0;
    return results.map(result => {
        if (!result.isNear) return { ...result, label: 'Qualified' as EvenOddScannerLabel };
        nearCount += 1;
        return {
            ...result,
            label: nearCount <= NEAR_QUALIFYING_MAX
                ? ('Near Qualifying' as EvenOddScannerLabel)
                : ('Monitoring' as EvenOddScannerLabel),
        };
    });
};

// Tier priority: E5=5, E4=4, E3=3, O5=5, O4=4, O3=3
const tierPriority = (tier: EvenOddStrengthTier): number => {
    switch (tier) {
        case 'E5': case 'O5': return 5;
        case 'E4': case 'O4': return 4;
        case 'E3': case 'O3': return 3;
        default: return 0;
    }
};

export const sortEvenOddScannerResults = (results: EvenOddScannerResult[]): EvenOddScannerResult[] =>
    labelEvenOddScannerResults(
        [...results]
            .sort(
                (left, right) =>
                    Number(left.isNear) - Number(right.isNear) ||
                    tierPriority(right.tier) - tierPriority(left.tier) ||
                    left.score - right.score ||
                    left.highestPercentage - right.highestPercentage ||
                    left.symbol.localeCompare(right.symbol) ||
                    left.side.localeCompare(right.side)
            )
            .map((result, index) => ({ ...result, rank: index + 1 }))
    );

export const getEvenOddResultKey = (result: Pick<EvenOddScannerResult, 'symbol' | 'side'>): string =>
    `${result.symbol}:${result.side}`;

export const resolveEvenOddDisplayResult = (
    results: EvenOddScannerResult[],
    overrideKey: string | null,
    lockedResult: EvenOddScannerResult | null
): EvenOddScannerResult | null => {
    if (lockedResult && !lockedResult.isNear) return lockedResult;
    const override = overrideKey ? results.find(result => getEvenOddResultKey(result) === overrideKey) : null;
    if (override) return override;
    const firstQualified = results.find(result => !result.isNear);
    return firstQualified || null;
};

export const toggleEvenOddOverride = (
    currentKey: string | null,
    result: EvenOddScannerResult,
    autoPurchase: boolean
): string | null =>
    autoPurchase ? currentKey : currentKey === getEvenOddResultKey(result) ? null : getEvenOddResultKey(result);

export const clearInvalidEvenOddOverride = (
    results: EvenOddScannerResult[],
    overrideKey: string | null
): string | null =>
    overrideKey && results.some(result => getEvenOddResultKey(result) === overrideKey) ? overrideKey : null;

// ───────────── Automation State Machine ─────────────

export const createEvenOddAutomationState = (phase: EvenOddAutomationPhase = 'IDLE'): EvenOddAutomationState => ({
    phase,
    symbol: null,
    side: null,
    triggerDigit: null,
    confirmation1: null,
    confirmationTicks: 0,
    lastProcessedRevision: -1,
});

export const lockEvenOddOpportunity = (result: EvenOddScannerResult): EvenOddAutomationState => ({
    ...createEvenOddAutomationState('WAITING_FOR_TRIGGER'),
    symbol: result.symbol,
    side: result.side,
    lastProcessedRevision: result.revision,
});

export const invalidateEvenOddAutomation = (state: EvenOddAutomationState): EvenOddAutomationState => ({
    ...createEvenOddAutomationState('INVALIDATED'),
    lastProcessedRevision: state.lastProcessedRevision,
});

/**
 * Advance the Even/Odd automation state machine with each incoming digit tick.
 *
 * Entry pattern for Even: least-appearing Odd digit → Even → Even
 * Entry pattern for Odd:  least-appearing Even digit → Odd → Odd
 *
 * Auto purchase gate: Even requires E4+ (top 4 even), Odd requires O4+ (top 4 odd).
 * This gate is enforced via eligibleForAuto on the scanner result.
 */
export const advanceEvenOddAutomation = (
    state: EvenOddAutomationState,
    digit: number,
    snapshot: EvenOddDistributionSnapshot
): { state: EvenOddAutomationState; decision: EvenOddExecutionDecision | null } => {
    if (!Number.isInteger(digit) || digit < 0 || digit > 9 || snapshot.revision <= state.lastProcessedRevision) {
        return { state, decision: null };
    }
    const nextBase = { ...state, lastProcessedRevision: snapshot.revision };

    // Committed phases: ORDER_IN_FLIGHT, WAITING_FOR_RESULT, STOPPED
    if (
        state.phase === 'ORDER_IN_FLIGHT'
        || state.phase === 'WAITING_FOR_RESULT'
        || state.phase === 'STOPPED'
    ) {
        return { state: nextBase, decision: null };
    }

    // Re-qualify the locked market
    const qualification = evaluateEvenOddQualification(snapshot);
    if (!qualification) {
        return { state: invalidateEvenOddAutomation(nextBase), decision: null };
    }

    // Check if still qualified for the locked side
    if (state.side === 'even' && !qualification.evenQualified) {
        return { state: invalidateEvenOddAutomation(nextBase), decision: null };
    }
    if (state.side === 'odd' && !qualification.oddQualified) {
        return { state: invalidateEvenOddAutomation(nextBase), decision: null };
    }

    // WAITING_FOR_TRIGGER / MARKET_LOCKED
    if (state.phase === 'WAITING_FOR_TRIGGER' || state.phase === 'MARKET_LOCKED') {
        // Determine current trigger digit based on current distribution
        const triggerDigit = state.side === 'even' ? qualification.leastOdd : qualification.leastEven;
        if (triggerDigit === null || digit !== triggerDigit) {
            return { state: nextBase, decision: null };
        }
        // Trigger digit hit — arm the entry
        return {
            state: {
                ...nextBase,
                phase: 'ARMED',
                triggerDigit: digit,
                confirmation1: null,
                confirmationTicks: 0,
            },
            decision: null,
        };
    }

    // ARMED: waiting for first confirmation tick
    if (state.phase === 'ARMED') {
        const expectedParity = state.side; // 'even' → digit must be even, 'odd' → digit must be odd
        const digitMatches = expectedParity === 'even' ? isEven(digit) : isOdd(digit);
        if (digitMatches) {
            return {
                state: {
                    ...nextBase,
                    phase: 'WAITING_FOR_CONFIRMATION_2',
                    triggerDigit: state.triggerDigit,
                    confirmation1: digit,
                    confirmationTicks: 1,
                },
                decision: null,
            };
        }
        // Wrong parity — reset to trigger hunting
        return {
            state: {
                ...nextBase,
                phase: 'WAITING_FOR_TRIGGER',
                triggerDigit: null,
                confirmation1: null,
                confirmationTicks: 0,
            },
            decision: null,
        };
    }

    // WAITING_FOR_CONFIRMATION_1 (same as ARMED for this pattern since trigger already consumed)
    if (state.phase === 'WAITING_FOR_CONFIRMATION_1') {
        const expectedParity = state.side;
        const digitMatches = expectedParity === 'even' ? isEven(digit) : isOdd(digit);
        if (digitMatches) {
            return {
                state: {
                    ...nextBase,
                    phase: 'WAITING_FOR_CONFIRMATION_2',
                    confirmation1: digit,
                    confirmationTicks: 1,
                },
                decision: null,
            };
        }
        return {
            state: {
                ...nextBase,
                phase: 'WAITING_FOR_TRIGGER',
                triggerDigit: null,
                confirmation1: null,
                confirmationTicks: 0,
            },
            decision: null,
        };
    }

    // WAITING_FOR_CONFIRMATION_2: second confirmation tick
    if (state.phase === 'WAITING_FOR_CONFIRMATION_2') {
        const expectedParity = state.side;
        const digitMatches = expectedParity === 'even' ? isEven(digit) : isOdd(digit);
        if (digitMatches && state.confirmation1 !== null) {
            // Pattern complete! Return execution decision.
            // Determine tier for decision
            const tier = qualification.tier ?? (state.side === 'even' ? 'E3' : 'O3');
            return {
                state: { ...nextBase, phase: 'ORDER_IN_FLIGHT', confirmationTicks: 2 },
                decision: {
                    symbol: state.symbol!,
                    side: state.side!,
                    prediction: state.side!,
                    triggerDigit: state.triggerDigit!,
                    confirmation1: state.confirmation1,
                    confirmation2: digit,
                    tier: tier as EvenOddStrengthTier,
                    revision: snapshot.revision,
                },
            };
        }
        // Wrong parity on second confirmation — reset
        return {
            state: {
                ...nextBase,
                phase: 'WAITING_FOR_TRIGGER',
                triggerDigit: null,
                confirmation1: null,
                confirmationTicks: 0,
            },
            decision: null,
        };
    }

    return { state: nextBase, decision: null };
};

// ───────────── Decision Validation ─────────────

export const validateEvenOddDecision = (
    decision: EvenOddExecutionDecision,
    state: EvenOddAutomationState,
    snapshot: EvenOddDistributionSnapshot
): boolean => {
    if (state.phase !== 'ORDER_IN_FLIGHT' || state.symbol !== decision.symbol || state.side !== decision.side)
        return false;
    if (!snapshot.ready || snapshot.revision < decision.revision) return false;
    const qualification = evaluateEvenOddQualification(snapshot);
    if (!qualification) return false;
    // Must still be qualified for the side
    if (decision.side === 'even' && !qualification.evenQualified) return false;
    if (decision.side === 'odd' && !qualification.oddQualified) return false;
    // Auto purchase gate: Even requires E4+, Odd requires O4+
    if (decision.side === 'even' && !qualification.evenAutoEligible) return false;
    if (decision.side === 'odd' && !qualification.oddAutoEligible) return false;
    return true;
};

export const canExecuteEvenOddDecision = (
    decision: EvenOddExecutionDecision,
    state: EvenOddAutomationState,
    snapshot: EvenOddDistributionSnapshot,
    context: EvenOddExecutionContext
): boolean =>
    context.autoScan &&
    context.autoPurchase &&
    context.startActive &&
    context.cycleOpen &&
    context.feedCurrent &&
    !context.orderInFlight &&
    context.lockedSymbol === decision.symbol &&
    context.lockedSide === decision.side &&
    validateEvenOddDecision(decision, state, snapshot);

// ───────────── Cycle Boundary ─────────────

export const isEvenOddCycleBoundary = (
    autoPurchase: boolean,
    shouldStop: boolean,
    stopReason: string | null
): boolean =>
    autoPurchase && shouldStop && (stopReason === 'Take Profit reached' || stopReason === 'Stop Loss reached');

export const resetEvenOddCycleSession = <T extends EvenOddCycleSession>(session: T, baseStake: number): T => ({
    ...session,
    sessionPnl: 0,
    currentStake: baseStake,
    consecutiveLosses: 0,
    consecutiveWins: 0,
    consecutiveWinProfit: 0,
    isRecoveryMode: false,
    recoveryWins: 0,
    recoveryCompleted: false,
    lossStreakAccumulatedLoss: 0,
    mmActiveTrades: 0,
    mmResetWins: 0,
    mmResetLosses: 0,
    mmCycleStartPnl: 0,
    mmCycleStartTrades: session.totalTrades,
    cwrCompoundedStake: 0,
    cwrRecoveryLevel: 0,
});

// ───────────── Auto Duration ─────────────

export const getEvenOddAutoDuration = (
    market: Record<string, unknown>,
    durations: Record<string, number>
): number | null => {
    const group = getEvenOddMarketGroup(market);
    if (!group) return null;
    return normalizeEvenOddAutoDurations(durations)[group] ?? 1;
};
