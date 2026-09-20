import {
    getAutoMarketGroup,
    isOneSecondContinuousIndex,
    normalizeAutoMarketGroups,
} from '@/external/bot-skeleton/services/tradeEngine/utils/auto-market-groups';

export type OverUnderToolSide = 'over' | 'under';
export type OverUnderToolScope = OverUnderToolSide | 'both';
export type OverUnderAutoBarrier = 'over_2' | 'over_3' | 'over_4' | 'under_7' | 'under_6' | 'under_5';
export type OverUnderAutomationPhase =
    | 'IDLE'
    | 'SCANNING'
    | 'MARKET_LOCKED'
    | 'WAITING_FOR_TRIGGER'
    | 'ARMED'
    | 'WAITING_FOR_FINAL_GATE'
    | 'ORDER_IN_FLIGHT'
    | 'WAITING_FOR_RESULT'
    | 'INVALIDATED'
    | 'STOPPED';

export type OverUnderBarrierSelection = Record<OverUnderAutoBarrier, boolean>;

export type OverUnderDistributionSnapshot = {
    counts: number[];
    percentages: number[];
    sampleSize: number;
    requiredSampleSize: number;
    revision: number;
    updatedAt: number;
    ready: boolean;
};

export type OverUnderQualification = {
    baseOver: boolean;
    over4: boolean;
    baseUnder: boolean;
    under5: boolean;
    overBaseScore: number;
    over4Score: number;
    underBaseScore: number;
    under5Score: number;
    overHighestPercentage: number;
    over4HighestPercentage: number;
    underHighestPercentage: number;
    under5HighestPercentage: number;
    baseOverTrigger: number;
    over4Trigger: number;
    baseUnderTrigger: number;
    under5Trigger: number;
};

export type OverUnderScannerLabel = 'Qualified' | 'Near Qualifying' | 'Monitoring';

export type OverUnderScannerResult = {
    symbol: string;
    displayName: string;
    side: OverUnderToolSide;
    watchedDigits: number[];
    watchedPercentages: number[];
    score: number;
    highestWatchedPercentage: number;
    eligibleBarriers: OverUnderAutoBarrier[];
    triggerDigits: number[];
    revision: number;
    updatedAt: number;
    rank: number;
    isNear: boolean;
    label: OverUnderScannerLabel;
    qualifiedSides?: OverUnderToolSide[];
};

export type OverUnderExecutionDecision = {
    symbol: string;
    side: OverUnderToolSide;
    barrier: 2 | 3 | 4 | 5 | 6 | 7;
    prediction: OverUnderToolSide;
    triggerDigit: number;
    confirmationDigit: number;
    revision: number;
};

export type OverUnderExecutionContext = {
    autoScan: boolean;
    autoPurchase: boolean;
    startActive: boolean;
    cycleOpen: boolean;
    feedCurrent: boolean;
    orderInFlight: boolean;
    lockedSymbol: string | null;
    lockedSide: OverUnderToolSide | null;
};

export type OverUnderCycleSession = {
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

export type OverUnderAutomationState = {
    phase: OverUnderAutomationPhase;
    symbol: string | null;
    side: OverUnderToolSide | null;
    triggerDigit: number | null;
    armedPaths: Array<'base' | 'optional'>;
    confirmationTicks: number;
    lastProcessedRevision: number;
};

export const DEFAULT_OVER_UNDER_BARRIERS: OverUnderBarrierSelection = {
    over_2: true,
    over_3: true,
    over_4: false,
    under_7: true,
    under_6: true,
    under_5: false,
};

export const DEFAULT_OVER_UNDER_AUTO_DURATIONS: Record<string, number> = {
    continuous_indices: 1,
    include_1s_indices: 2,
    jump_indices: 2,
    daily_reset_indices: 1,
    crash_boom: 1,
    range_break_indices: 1,
    step_indices: 1,
    forex_basket: 1,
    commodity_basket: 1,
};

const BASE_CEILING = 9.6;
const OPTIONAL_CEILING = 9.4;
const EPSILON = 1e-9;

const average = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const highest = (values: number[]): number => Math.max(...values);
const insideCeiling = (percentages: number[], digits: number[], ceiling: number): boolean =>
    digits.every(digit => percentages[digit] <= ceiling + EPSILON);

export const getOverUnderMarketGroup = (market: Record<string, unknown>): string => {
    const group = getAutoMarketGroup(market);
    return group === 'continuous_indices' && isOneSecondContinuousIndex(market) ? 'include_1s_indices' : group;
};

export const normalizeOverUnderMarketSelections = (value: unknown): Record<string, boolean> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .filter(([symbol]) => /^[A-Za-z0-9_.:-]{1,64}$/.test(symbol))
            .map(([symbol, enabled]) => [symbol, enabled !== false])
    );
};

export const normalizeOverUnderBarrierSelection = (value: unknown): OverUnderBarrierSelection => {
    const source =
        value && typeof value === 'object' && !Array.isArray(value)
            ? (value as Partial<Record<OverUnderAutoBarrier, unknown>>)
            : {};
    return Object.fromEntries(
        Object.entries(DEFAULT_OVER_UNDER_BARRIERS).map(([barrier, enabled]) => [
            barrier,
            source[barrier as OverUnderAutoBarrier] === undefined
                ? enabled
                : source[barrier as OverUnderAutoBarrier] === true,
        ])
    ) as OverUnderBarrierSelection;
};

export const normalizeOverUnderAutoDurations = (value: unknown): Record<string, number> => {
    const source =
        value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const groupKeys = new Set([
        ...Object.keys(normalizeAutoMarketGroups()),
        ...Object.keys(DEFAULT_OVER_UNDER_AUTO_DURATIONS),
        ...Object.keys(source),
    ]);
    return Object.fromEntries(
        Array.from(groupKeys).map(group => {
            const defaultDuration = DEFAULT_OVER_UNDER_AUTO_DURATIONS[group] ?? 1;
            const numeric = Number(source[group]);
            return [group, Number.isFinite(numeric) ? Math.min(10, Math.max(1, Math.round(numeric))) : defaultDuration];
        })
    );
};

export const isOverUnderScannerMarketEnabled = (
    market: Record<string, unknown>,
    marketGroups: Record<string, boolean>,
    marketSelections: Record<string, boolean>
): boolean => {
    const group = getOverUnderMarketGroup(market);
    const groups = normalizeAutoMarketGroups(marketGroups);
    const symbol = String(market.underlying_symbol || market.symbol || market.symbol_code || '');
    return Boolean(group && groups[group] !== false && symbol && marketSelections[symbol] !== false);
};

export const createOverUnderDistributionFromCounts = (
    countsInput: number[],
    sampleSizeInput: number,
    requiredSampleSizeInput: number,
    revision = 0,
    updatedAt = Date.now(),
    hasFreshLiveTick = false
): OverUnderDistributionSnapshot => {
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

export const createOverUnderDistribution = (
    digits: number[],
    requiredSampleSize: number,
    revision = 0,
    updatedAt = Date.now(),
    hasFreshLiveTick = true
): OverUnderDistributionSnapshot => {
    const windowSize = Math.max(1, Math.round(requiredSampleSize));
    const window = digits.slice(-windowSize).filter(digit => Number.isInteger(digit) && digit >= 0 && digit <= 9);
    const counts = new Array(10).fill(0) as number[];
    window.forEach(digit => {
        counts[digit] += 1;
    });
    return createOverUnderDistributionFromCounts(
        counts,
        window.length,
        windowSize,
        revision,
        updatedAt,
        hasFreshLiveTick
    );
};

export const appendOverUnderDigit = (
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

const leastDistributedDigit = (percentages: number[], candidates: number[]): number =>
    [...candidates].sort((left, right) => percentages[left] - percentages[right] || left - right)[0];

export const evaluateOverUnderQualification = (
    snapshot: OverUnderDistributionSnapshot
): OverUnderQualification | null => {
    if (!snapshot.ready || snapshot.percentages.length !== 10) return null;
    const overBaseValues = [0, 1, 2, 3].map(digit => snapshot.percentages[digit]);
    const over4Values = [0, 1, 2, 3, 4].map(digit => snapshot.percentages[digit]);
    const underBaseValues = [6, 7, 8, 9].map(digit => snapshot.percentages[digit]);
    const under5Values = [5, 6, 7, 8, 9].map(digit => snapshot.percentages[digit]);
    const baseOver = insideCeiling(snapshot.percentages, [0, 1, 2, 3], BASE_CEILING);
    const baseUnder = insideCeiling(snapshot.percentages, [6, 7, 8, 9], BASE_CEILING);
    return {
        baseOver,
        over4: baseOver && snapshot.percentages[4] <= OPTIONAL_CEILING + EPSILON,
        baseUnder,
        under5: baseUnder && snapshot.percentages[5] <= OPTIONAL_CEILING + EPSILON,
        overBaseScore: average(overBaseValues),
        over4Score: average(over4Values),
        underBaseScore: average(underBaseValues),
        under5Score: average(under5Values),
        overHighestPercentage: highest(overBaseValues),
        over4HighestPercentage: highest(over4Values),
        underHighestPercentage: highest(underBaseValues),
        under5HighestPercentage: highest(under5Values),
        baseOverTrigger: leastDistributedDigit(snapshot.percentages, [1, 2, 3]),
        over4Trigger: leastDistributedDigit(snapshot.percentages, [5, 6, 7, 8]),
        baseUnderTrigger: leastDistributedDigit(snapshot.percentages, [6, 7, 8]),
        under5Trigger: leastDistributedDigit(snapshot.percentages, [5, 6, 7, 8]),
    };
};

const enabledBaseOver = (barriers: OverUnderBarrierSelection): boolean => barriers.over_2 || barriers.over_3;
const enabledBaseUnder = (barriers: OverUnderBarrierSelection): boolean => barriers.under_7 || barriers.under_6;

export const buildOverUnderScannerResults = (
    symbol: string,
    displayName: string,
    snapshot: OverUnderDistributionSnapshot,
    scope: OverUnderToolScope,
    barriersInput: OverUnderBarrierSelection
): OverUnderScannerResult[] => {
    const qualification = evaluateOverUnderQualification(snapshot);
    if (!qualification) return [];
    const barriers = normalizeOverUnderBarrierSelection(barriersInput);
    const results: OverUnderScannerResult[] = [];
    const overBaseEligible = qualification.baseOver && enabledBaseOver(barriers);
    const over4Eligible = qualification.over4 && barriers.over_4;
    if ((scope === 'over' || scope === 'both') && (overBaseEligible || over4Eligible)) {
        const useOptionalProfile = over4Eligible;
        const eligibleBarriers: OverUnderAutoBarrier[] = [
            ...(overBaseEligible && barriers.over_2 ? ['over_2' as const] : []),
            ...(overBaseEligible && barriers.over_3 ? ['over_3' as const] : []),
            ...(over4Eligible ? ['over_4' as const] : []),
        ];
        results.push({
            symbol,
            displayName,
            side: 'over',
            watchedDigits: useOptionalProfile ? [0, 1, 2, 3, 4] : [0, 1, 2, 3],
            watchedPercentages: (useOptionalProfile ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]).map(
                digit => snapshot.percentages[digit]
            ),
            score: useOptionalProfile ? qualification.over4Score : qualification.overBaseScore,
            highestWatchedPercentage: useOptionalProfile
                ? qualification.over4HighestPercentage
                : qualification.overHighestPercentage,
            eligibleBarriers,
            triggerDigits: [
                ...(overBaseEligible ? [qualification.baseOverTrigger] : []),
                ...(over4Eligible ? [qualification.over4Trigger] : []),
            ].filter((digit, index, all) => all.indexOf(digit) === index),
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: false,
            label: 'Qualified',
        });
    }
    const underBaseEligible = qualification.baseUnder && enabledBaseUnder(barriers);
    const under5Eligible = qualification.under5 && barriers.under_5;
    if ((scope === 'under' || scope === 'both') && (underBaseEligible || under5Eligible)) {
        const useOptionalProfile = under5Eligible;
        const eligibleBarriers: OverUnderAutoBarrier[] = [
            ...(underBaseEligible && barriers.under_7 ? ['under_7' as const] : []),
            ...(underBaseEligible && barriers.under_6 ? ['under_6' as const] : []),
            ...(under5Eligible ? ['under_5' as const] : []),
        ];
        results.push({
            symbol,
            displayName,
            side: 'under',
            watchedDigits: useOptionalProfile ? [5, 6, 7, 8, 9] : [6, 7, 8, 9],
            watchedPercentages: (useOptionalProfile ? [5, 6, 7, 8, 9] : [6, 7, 8, 9]).map(
                digit => snapshot.percentages[digit]
            ),
            score: useOptionalProfile ? qualification.under5Score : qualification.underBaseScore,
            highestWatchedPercentage: useOptionalProfile
                ? qualification.under5HighestPercentage
                : qualification.underHighestPercentage,
            eligibleBarriers,
            triggerDigits: [
                ...(underBaseEligible ? [qualification.baseUnderTrigger] : []),
                ...(under5Eligible ? [qualification.under5Trigger] : []),
            ].filter((digit, index, all) => all.indexOf(digit) === index),
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: false,
            label: 'Qualified',
        });
    }
    return results;
};

const maxOverPercentage = (percentages: number[], digits: number[]): number =>
    Math.max(...digits.map(d => percentages[d]));

export const buildOverUnderNearResults = (
    symbol: string,
    displayName: string,
    snapshot: OverUnderDistributionSnapshot,
    scope: OverUnderToolScope
): OverUnderScannerResult[] => {
    if (!snapshot.ready || snapshot.percentages.length !== 10) return [];
    const results: OverUnderScannerResult[] = [];
    if (scope === 'over' || scope === 'both') {
        const overDigits = [0, 1, 2, 3];
        const overScore = average(overDigits.map(d => snapshot.percentages[d]));
        results.push({
            symbol,
            displayName,
            side: 'over',
            watchedDigits: overDigits,
            watchedPercentages: overDigits.map(d => snapshot.percentages[d]),
            score: overScore,
            highestWatchedPercentage: maxOverPercentage(snapshot.percentages, overDigits),
            eligibleBarriers: [],
            triggerDigits: [],
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: true,
            label: 'Monitoring',
        });
    }
    if (scope === 'under' || scope === 'both') {
        const underDigits = [6, 7, 8, 9];
        const underScore = average(underDigits.map(d => snapshot.percentages[d]));
        results.push({
            symbol,
            displayName,
            side: 'under',
            watchedDigits: underDigits,
            watchedPercentages: underDigits.map(d => snapshot.percentages[d]),
            score: underScore,
            highestWatchedPercentage: maxOverPercentage(snapshot.percentages, underDigits),
            eligibleBarriers: [],
            triggerDigits: [],
            revision: snapshot.revision,
            updatedAt: snapshot.updatedAt,
            rank: 0,
            isNear: true,
            label: 'Monitoring',
        });
    }
    return results;
};

const NEAR_QUALIFYING_MAX = 3;

export const labelOverUnderScannerResults = (results: OverUnderScannerResult[]): OverUnderScannerResult[] => {
    let nearCount = 0;
    return results.map(result => {
        if (!result.isNear) return { ...result, label: 'Qualified' as OverUnderScannerLabel };
        nearCount += 1;
        return {
            ...result,
            label: nearCount <= NEAR_QUALIFYING_MAX
                ? ('Near Qualifying' as OverUnderScannerLabel)
                : ('Monitoring' as OverUnderScannerLabel),
        };
    });
};

const compareOverUnderScannerResults = (left: OverUnderScannerResult, right: OverUnderScannerResult): number =>
    Number(left.isNear) - Number(right.isNear) ||
    left.score - right.score ||
    left.highestWatchedPercentage - right.highestWatchedPercentage ||
    left.symbol.localeCompare(right.symbol) ||
    left.side.localeCompare(right.side);

export const sortOverUnderScannerResults = (results: OverUnderScannerResult[]): OverUnderScannerResult[] => {
    const uniqueBySymbol = new Map<string, OverUnderScannerResult>();
    [...results].sort(compareOverUnderScannerResults).forEach(result => {
        const existing = uniqueBySymbol.get(result.symbol);
        if (!existing) {
            uniqueBySymbol.set(result.symbol, {
                ...result,
                qualifiedSides: result.isNear ? undefined : [result.side],
            });
            return;
        }
        if (existing.isNear && !result.isNear) {
            uniqueBySymbol.set(result.symbol, { ...result, qualifiedSides: [result.side] });
            return;
        }
        if (!existing.isNear && !result.isNear && existing.side !== result.side) {
            existing.qualifiedSides = Array.from(new Set([...(existing.qualifiedSides || [existing.side]), result.side]));
        }
    });
    return labelOverUnderScannerResults(Array.from(uniqueBySymbol.values()))
        .map((result, index) => ({ ...result, rank: index + 1 }));
};

export const getOverUnderResultKey = (result: Pick<OverUnderScannerResult, 'symbol' | 'side'>): string =>
    `${result.symbol}:${result.side}`;

export const resolveOverUnderDisplayResult = (
    results: OverUnderScannerResult[],
    overrideKey: string | null,
    lockedResult: OverUnderScannerResult | null
): OverUnderScannerResult | null => {
    if (lockedResult && !lockedResult.isNear) return lockedResult;
    const override = overrideKey ? results.find(result => getOverUnderResultKey(result) === overrideKey) : null;
    if (override) return override;
    const firstQualified = results.find(result => !result.isNear);
    return firstQualified || null;
};

export const toggleOverUnderOverride = (
    currentKey: string | null,
    result: OverUnderScannerResult,
    autoPurchase: boolean
): string | null =>
    autoPurchase ? currentKey : currentKey === getOverUnderResultKey(result) ? null : getOverUnderResultKey(result);

export const clearInvalidOverUnderOverride = (
    results: OverUnderScannerResult[],
    overrideKey: string | null
): string | null =>
    overrideKey && results.some(result => getOverUnderResultKey(result) === overrideKey) ? overrideKey : null;

export const createOverUnderAutomationState = (phase: OverUnderAutomationPhase = 'IDLE'): OverUnderAutomationState => ({
    phase,
    symbol: null,
    side: null,
    triggerDigit: null,
    armedPaths: [],
    confirmationTicks: 0,
    lastProcessedRevision: -1,
});

export const lockOverUnderOpportunity = (result: OverUnderScannerResult): OverUnderAutomationState => ({
    ...createOverUnderAutomationState('WAITING_FOR_TRIGGER'),
    symbol: result.symbol,
    side: result.side,
    lastProcessedRevision: result.revision,
});

export const invalidateOverUnderAutomation = (state: OverUnderAutomationState): OverUnderAutomationState => ({
    ...createOverUnderAutomationState('INVALIDATED'),
    lastProcessedRevision: state.lastProcessedRevision,
});

const resultForLockedSide = (
    state: OverUnderAutomationState,
    snapshot: OverUnderDistributionSnapshot,
    barriers: OverUnderBarrierSelection
): OverUnderScannerResult | null => {
    if (!state.symbol || !state.side) return null;
    return buildOverUnderScannerResults(state.symbol, state.symbol, snapshot, state.side, barriers)[0] || null;
};

const resolveGateDecision = (
    state: OverUnderAutomationState,
    digit: number,
    result: OverUnderScannerResult,
    barriers: OverUnderBarrierSelection,
    revision: number
): OverUnderExecutionDecision | null => {
    if (!state.symbol || !state.side || state.triggerDigit === null) return null;
    const hasBase = state.armedPaths.includes('base');
    const hasOptional = state.armedPaths.includes('optional');
    if (state.side === 'over') {
        if (hasOptional && digit === 5 && result.eligibleBarriers.includes('over_4') && barriers.over_4) {
            return {
                symbol: state.symbol,
                side: 'over',
                prediction: 'over',
                barrier: 4,
                triggerDigit: state.triggerDigit,
                confirmationDigit: digit,
                revision,
            };
        }
        if (hasBase && [4, 5, 6].includes(digit) && result.eligibleBarriers.includes('over_3') && barriers.over_3) {
            return {
                symbol: state.symbol,
                side: 'over',
                prediction: 'over',
                barrier: 3,
                triggerDigit: state.triggerDigit,
                confirmationDigit: digit,
                revision,
            };
        }
        if (hasBase && [7, 8].includes(digit) && result.eligibleBarriers.includes('over_2') && barriers.over_2) {
            return {
                symbol: state.symbol,
                side: 'over',
                prediction: 'over',
                barrier: 2,
                triggerDigit: state.triggerDigit,
                confirmationDigit: digit,
                revision,
            };
        }
        return null;
    }
    if (hasOptional && digit === 4 && result.eligibleBarriers.includes('under_5') && barriers.under_5) {
        return {
            symbol: state.symbol,
            side: 'under',
            prediction: 'under',
            barrier: 5,
            triggerDigit: state.triggerDigit,
            confirmationDigit: digit,
            revision,
        };
    }
    if (hasBase && [1, 2].includes(digit) && result.eligibleBarriers.includes('under_7') && barriers.under_7) {
        return {
            symbol: state.symbol,
            side: 'under',
            prediction: 'under',
            barrier: 7,
            triggerDigit: state.triggerDigit,
            confirmationDigit: digit,
            revision,
        };
    }
    if (hasBase && [3, 4, 5].includes(digit) && result.eligibleBarriers.includes('under_6') && barriers.under_6) {
        return {
            symbol: state.symbol,
            side: 'under',
            prediction: 'under',
            barrier: 6,
            triggerDigit: state.triggerDigit,
            confirmationDigit: digit,
            revision,
        };
    }
    return null;
};

export const advanceOverUnderAutomation = (
    state: OverUnderAutomationState,
    digit: number,
    snapshot: OverUnderDistributionSnapshot,
    barriersInput: OverUnderBarrierSelection
): { state: OverUnderAutomationState; decision: OverUnderExecutionDecision | null } => {
    const barriers = normalizeOverUnderBarrierSelection(barriersInput);
    if (!Number.isInteger(digit) || digit < 0 || digit > 9 || snapshot.revision <= state.lastProcessedRevision) {
        return { state, decision: null };
    }
    const nextBase = { ...state, lastProcessedRevision: snapshot.revision };

    // Committed phases: ORDER_IN_FLIGHT, WAITING_FOR_RESULT, STOPPED
    // A decision has already been committed or the purchase is in progress.
    // Subsequent ticks must NOT invalidate the automation — the proper gate
    // is the pre-purchase revalidation in fireTrade via canExecuteOverUnderDecision.
    // Just advance the revision and return without changing phase.
    if (
        state.phase === 'ORDER_IN_FLIGHT'
        || state.phase === 'WAITING_FOR_RESULT'
        || state.phase === 'STOPPED'
    ) {
        return { state: nextBase, decision: null };
    }

    const result = resultForLockedSide(state, snapshot, barriers);
    if (!result) {
        return {
            state: invalidateOverUnderAutomation(nextBase),
            decision: null,
        };
    }
    if (state.phase === 'WAITING_FOR_TRIGGER' || state.phase === 'MARKET_LOCKED') {
        const qualification = evaluateOverUnderQualification(snapshot);
        if (!qualification) return { state: invalidateOverUnderAutomation(nextBase), decision: null };
        const paths: Array<'base' | 'optional'> = [];
        if (state.side === 'over') {
            if (enabledBaseOver(barriers) && qualification.baseOverTrigger === digit) paths.push('base');
            if (barriers.over_4 && qualification.over4 && qualification.over4Trigger === digit) paths.push('optional');
        } else {
            if (enabledBaseUnder(barriers) && qualification.baseUnderTrigger === digit) paths.push('base');
            if (barriers.under_5 && qualification.under5 && qualification.under5Trigger === digit)
                paths.push('optional');
        }
        if (!paths.length) return { state: nextBase, decision: null };
        return {
            state: {
                ...nextBase,
                phase: 'ARMED',
                triggerDigit: digit,
                armedPaths: paths,
                confirmationTicks: 0,
            },
            decision: null,
        };
    }
    if (state.phase !== 'ARMED' && state.phase !== 'WAITING_FOR_FINAL_GATE') {
        return { state: nextBase, decision: null };
    }
    const decision = resolveGateDecision(state, digit, result, barriers, snapshot.revision);
    if (decision) {
        return {
            state: { ...nextBase, phase: 'ORDER_IN_FLIGHT', confirmationTicks: state.confirmationTicks + 1 },
            decision,
        };
    }
    const intermediateDigits = state.side === 'over' ? [1, 2, 3] : [6, 7, 8];
    const canUseIntermediate =
        state.phase === 'ARMED' && state.armedPaths.includes('base') && intermediateDigits.includes(digit);
    if (canUseIntermediate) {
        return {
            state: {
                ...nextBase,
                phase: 'WAITING_FOR_FINAL_GATE',
                armedPaths: ['base'],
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
            armedPaths: [],
            confirmationTicks: 0,
        },
        decision: null,
    };
};

export const validateOverUnderDecision = (
    decision: OverUnderExecutionDecision,
    state: OverUnderAutomationState,
    snapshot: OverUnderDistributionSnapshot,
    barriersInput: OverUnderBarrierSelection
): boolean => {
    if (state.phase !== 'ORDER_IN_FLIGHT' || state.symbol !== decision.symbol || state.side !== decision.side)
        return false;
    if (!snapshot.ready || snapshot.revision < decision.revision) return false;
    const barriers = normalizeOverUnderBarrierSelection(barriersInput);
    const qualification = evaluateOverUnderQualification(snapshot);
    if (!qualification) return false;
    switch (`${decision.side}_${decision.barrier}` as OverUnderAutoBarrier) {
        case 'over_2':
            return barriers.over_2 && qualification.baseOver;
        case 'over_3':
            return barriers.over_3 && qualification.baseOver;
        case 'over_4':
            return barriers.over_4 && qualification.over4;
        case 'under_7':
            return barriers.under_7 && qualification.baseUnder;
        case 'under_6':
            return barriers.under_6 && qualification.baseUnder;
        case 'under_5':
            return barriers.under_5 && qualification.under5;
        default:
            return false;
    }
};

export const canExecuteOverUnderDecision = (
    decision: OverUnderExecutionDecision,
    state: OverUnderAutomationState,
    snapshot: OverUnderDistributionSnapshot,
    barriers: OverUnderBarrierSelection,
    context: OverUnderExecutionContext
): boolean =>
    context.autoScan &&
    context.autoPurchase &&
    context.startActive &&
    context.cycleOpen &&
    context.feedCurrent &&
    !context.orderInFlight &&
    context.lockedSymbol === decision.symbol &&
    context.lockedSide === decision.side &&
    validateOverUnderDecision(decision, state, snapshot, barriers);

export const isOverUnderCycleBoundary = (
    autoPurchase: boolean,
    shouldStop: boolean,
    stopReason: string | null
): boolean =>
    autoPurchase && shouldStop && (stopReason === 'Take Profit reached' || stopReason === 'Stop Loss reached');

export const resetOverUnderCycleSession = <T extends OverUnderCycleSession>(session: T, baseStake: number): T => ({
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

export const getOverUnderAutoDuration = (
    market: Record<string, unknown>,
    durations: Record<string, number>
): number | null => {
    const group = getOverUnderMarketGroup(market);
    if (!group) return null;
    return normalizeOverUnderAutoDurations(durations)[group] ?? 1;
};
