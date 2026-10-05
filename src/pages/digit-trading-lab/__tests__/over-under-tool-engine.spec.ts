import {
    advanceOverUnderAutomation,
    appendOverUnderDigit,
    buildOverUnderNearResults,
    buildOverUnderScannerResults,
    canExecuteOverUnderDecision,
    clearInvalidOverUnderOverride,
    createOverUnderAutomationState,
    createOverUnderDistribution,
    createOverUnderDistributionFromCounts,
    DEFAULT_OVER_UNDER_AUTO_DURATIONS,
    DEFAULT_OVER_UNDER_BARRIERS,
    evaluateOverUnderQualification,
    getOverUnderAutoDuration,
    getOverUnderMarketGroup,
    getOverUnderResultKey,
    isOverUnderCycleBoundary,
    isOverUnderScannerMarketEnabled,
    labelOverUnderScannerResults,
    lockOverUnderOpportunity,
    normalizeOverUnderAutoDurations,
    normalizeOverUnderBarrierSelection,
    normalizeOverUnderMarketSelections,
    resetOverUnderCycleSession,
    resolveOverUnderDisplayResult,
    sortOverUnderScannerResults,
    toggleOverUnderOverride,
    validateOverUnderDecision,
} from '../over-under-tool-engine';

const snapshotFromCounts = (counts: number[], revision = 1) =>
    createOverUnderDistributionFromCounts(counts, 1000, 1000, revision, revision * 100, true);

const overSnapshot = (revision = 1) => snapshotFromCounts([90, 91, 92, 93, 94, 108, 108, 108, 108, 108], revision);
const underSnapshot = (revision = 1) => snapshotFromCounts([107, 107, 107, 107, 107, 94, 90, 91, 92, 98], revision);
const qualifyingUnderSnapshot = (revision = 1) =>
    snapshotFromCounts([109, 107, 107, 107, 107, 94, 90, 91, 92, 96], revision);

describe('Trading Lab Over and Under Tool', () => {
    it('requires an exact complete window and a fresh live tick before qualification', () => {
        expect(createOverUnderDistribution(Array(999).fill(1), 1000, 1, 100, true).ready).toBe(false);
        expect(createOverUnderDistribution(Array(1000).fill(1), 1000, 1, 100, false).ready).toBe(false);
        expect(overSnapshot().ready).toBe(true);
    });

    it('applies the base and optional qualification ceilings exactly', () => {
        const over = evaluateOverUnderQualification(overSnapshot());
        expect(over).toMatchObject({ baseOver: true, over4: true, baseUnder: false });
        expect(over?.baseOverTrigger).toBe(1);
        expect(over?.over4Trigger).toBe(5);

        const under = evaluateOverUnderQualification(underSnapshot());
        expect(under).toMatchObject({ baseUnder: false, under5: false });

        expect(evaluateOverUnderQualification(qualifyingUnderSnapshot())).toMatchObject({
            baseUnder: true,
            under5: true,
        });
    });

    it('removes only the affected qualification when a watched digit exceeds its exact ceiling', () => {
        const baseOverFails = snapshotFromCounts([97, 91, 92, 93, 94, 107, 107, 107, 107, 105]);
        expect(evaluateOverUnderQualification(baseOverFails)).toMatchObject({ baseOver: false, over4: false });

        const optionalOverFails = snapshotFromCounts([90, 91, 92, 93, 95, 108, 108, 108, 108, 107]);
        expect(evaluateOverUnderQualification(optionalOverFails)).toMatchObject({ baseOver: true, over4: false });

        const optionalUnderFails = snapshotFromCounts([109, 107, 107, 107, 106, 95, 90, 91, 92, 96]);
        expect(evaluateOverUnderQualification(optionalUnderFails)).toMatchObject({ baseUnder: true, under5: false });
    });

    it('uses lower average score, then lower maximum, then stable symbol and side tie-breaks', () => {
        const a = buildOverUnderScannerResults('R_50', 'R 50', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0];
        const b = { ...a, symbol: 'R_25', displayName: 'R 25' };
        const c = { ...a, symbol: 'R_10', displayName: 'R 10', score: a.score - 0.1 };
        expect(sortOverUnderScannerResults([a, b, c]).map(result => [result.rank, result.symbol])).toEqual([
            [1, 'R_10'],
            [2, 'R_25'],
            [3, 'R_50'],
        ]);
    });

    it('honors scanner scope and enabled barrier eligibility', () => {
        expect(
            buildOverUnderScannerResults('R_100', 'R 100', overSnapshot(), 'under', DEFAULT_OVER_UNDER_BARRIERS)
        ).toEqual([]);
        const barriers = { ...DEFAULT_OVER_UNDER_BARRIERS, over_2: false, over_3: false, over_4: true };
        expect(buildOverUnderScannerResults('R_100', 'R 100', overSnapshot(), 'both', barriers)[0]).toMatchObject({
            side: 'over',
            eligibleBarriers: ['over_4'],
            watchedDigits: [0, 1, 2, 3, 4],
        });
    });

    it('splits regular and one-second volatility groups and keeps market choices isolated', () => {
        const regular = { symbol: 'R_100', submarket: 'random_index' };
        const oneSecond = { symbol: '1HZ100V', submarket: 'random_index' };
        expect(getOverUnderMarketGroup(regular)).toBe('continuous_indices');
        expect(getOverUnderMarketGroup(oneSecond)).toBe('include_1s_indices');
        expect(isOverUnderScannerMarketEnabled(regular, { continuous_indices: false }, {})).toBe(false);
        expect(isOverUnderScannerMarketEnabled(oneSecond, { include_1s_indices: true }, {})).toBe(true);
        expect(normalizeOverUnderMarketSelections({ R_100: false, R_50: true, __proto__: false })).toEqual({
            R_100: false,
            R_50: true,
        });
    });

    it('uses editable group-specific automatic durations without changing defaults', () => {
        expect(DEFAULT_OVER_UNDER_AUTO_DURATIONS).toMatchObject({
            continuous_indices: 1,
            include_1s_indices: 2,
            jump_indices: 2,
        });
        const durations = normalizeOverUnderAutoDurations({
            continuous_indices: 6,
            include_1s_indices: 4,
            future_group: 9,
        });
        expect(getOverUnderAutoDuration({ symbol: 'R_50', submarket: 'random_index' }, durations)).toBe(6);
        expect(getOverUnderAutoDuration({ symbol: '1HZ50V', submarket: 'random_index' }, durations)).toBe(4);
        expect(getOverUnderAutoDuration({}, durations)).toBeNull();
        expect(durations.future_group).toBe(9);
        expect(normalizeOverUnderAutoDurations({ jump_indices: 99, continuous_indices: 0 })).toMatchObject({
            jump_indices: 10,
            continuous_indices: 1,
        });
    });

    it('maintains bounded counts incrementally', () => {
        const digits = [0, 1, 2];
        const counts = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
        appendOverUnderDigit(digits, counts, 3, 3);
        expect(digits).toEqual([1, 2, 3]);
        expect(counts.slice(0, 4)).toEqual([0, 1, 1, 1]);
    });

    it('keeps independent rolling histories and scanner scores isolated by market', () => {
        const marketADigits = [0, 1, 2];
        const marketACounts = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
        const marketBDigits = [7, 8, 9];
        const marketBCounts = [0, 0, 0, 0, 0, 0, 0, 1, 1, 1];
        appendOverUnderDigit(marketADigits, marketACounts, 3, 3);
        expect(marketADigits).toEqual([1, 2, 3]);
        expect(marketBDigits).toEqual([7, 8, 9]);
        expect(marketBCounts).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);

        const marketA = buildOverUnderScannerResults('A', 'A', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0];
        const marketB = buildOverUnderScannerResults(
            'B',
            'B',
            qualifyingUnderSnapshot(),
            'under',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        expect(marketA.side).toBe('over');
        expect(marketB.side).toBe('under');
        expect(marketA.watchedPercentages).not.toEqual(marketB.watchedPercentages);
    });

    it('refreshes the least-distributed trigger from the current snapshot before arming', () => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const state = lockOverUnderOpportunity(result);
        const refreshed = snapshotFromCounts([90, 93, 91, 92, 94, 108, 108, 108, 108, 108], 2);
        expect(advanceOverUnderAutomation(state, 1, refreshed, DEFAULT_OVER_UNDER_BARRIERS).state.phase).toBe(
            'WAITING_FOR_TRIGGER'
        );
        expect(advanceOverUnderAutomation(state, 2, refreshed, DEFAULT_OVER_UNDER_BARRIERS).state).toMatchObject({
            phase: 'ARMED',
            triggerDigit: 2,
            armedPaths: ['base'],
        });
    });

    it.each([
        [4, 3],
        [5, 3],
        [6, 3],
        [7, 2],
        [8, 2],
    ])('maps an Over base confirmation digit %s to barrier %s', (gate, barrier) => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const armed = advanceOverUnderAutomation(
            lockOverUnderOpportunity(result),
            1,
            overSnapshot(2),
            DEFAULT_OVER_UNDER_BARRIERS
        ).state;
        const outcome = advanceOverUnderAutomation(armed, gate, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS);
        expect(outcome.decision).toMatchObject({ prediction: 'over', barrier });
    });

    it.each([
        [1, 7],
        [2, 7],
        [3, 6],
        [4, 6],
        [5, 6],
    ])('maps an Under base confirmation digit %s to barrier %s', (gate, barrier) => {
        const counts = [109, 107, 107, 107, 107, 94, 90, 91, 92, 96];
        const snapshot = snapshotFromCounts(counts);
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            snapshot,
            'under',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const armed = advanceOverUnderAutomation(
            lockOverUnderOpportunity(result),
            6,
            snapshotFromCounts(counts, 2),
            DEFAULT_OVER_UNDER_BARRIERS
        ).state;
        const outcome = advanceOverUnderAutomation(
            armed,
            gate,
            snapshotFromCounts(counts, 3),
            DEFAULT_OVER_UNDER_BARRIERS
        );
        expect(outcome.decision).toMatchObject({ prediction: 'under', barrier });
    });

    it('permits exactly one intermediate base tick, then requires the final gate', () => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const armed = advanceOverUnderAutomation(
            lockOverUnderOpportunity(result),
            1,
            overSnapshot(2),
            DEFAULT_OVER_UNDER_BARRIERS
        ).state;
        const intermediate = advanceOverUnderAutomation(armed, 2, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS);
        expect(intermediate.state.phase).toBe('WAITING_FOR_FINAL_GATE');
        expect(
            advanceOverUnderAutomation(intermediate.state, 7, overSnapshot(4), DEFAULT_OVER_UNDER_BARRIERS).decision
                ?.barrier
        ).toBe(2);
        expect(
            advanceOverUnderAutomation(intermediate.state, 3, overSnapshot(4), DEFAULT_OVER_UNDER_BARRIERS).state.phase
        ).toBe('WAITING_FOR_TRIGGER');
    });

    it('resets on forbidden or expired confirmation sequences without purchasing', () => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const armed = advanceOverUnderAutomation(
            lockOverUnderOpportunity(result),
            1,
            overSnapshot(2),
            DEFAULT_OVER_UNDER_BARRIERS
        ).state;
        expect(advanceOverUnderAutomation(armed, 0, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS)).toMatchObject({
            state: { phase: 'WAITING_FOR_TRIGGER' },
            decision: null,
        });
        expect(advanceOverUnderAutomation(armed, 9, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS)).toMatchObject({
            state: { phase: 'WAITING_FOR_TRIGGER' },
            decision: null,
        });
    });

    it('gives optional barriers priority on their exact gates and never emits two purchases', () => {
        const barriers = normalizeOverUnderBarrierSelection({
            ...DEFAULT_OVER_UNDER_BARRIERS,
            over_4: true,
            under_5: true,
        });
        const result = buildOverUnderScannerResults('R_100', 'R 100', overSnapshot(), 'over', barriers)[0];
        const armed = advanceOverUnderAutomation(lockOverUnderOpportunity(result), 5, overSnapshot(2), barriers).state;
        const outcome = advanceOverUnderAutomation(armed, 5, overSnapshot(3), barriers);
        expect(outcome.decision).toMatchObject({ barrier: 4, prediction: 'over' });
        expect(outcome.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(advanceOverUnderAutomation(outcome.state, 5, overSnapshot(4), barriers).decision).toBeNull();
    });

    it('allows no alternative confirmation gate to purchase an optional barrier', () => {
        const barriers = normalizeOverUnderBarrierSelection({
            ...DEFAULT_OVER_UNDER_BARRIERS,
            over_4: true,
            under_5: true,
        });
        const overResult = buildOverUnderScannerResults('R_100', 'R 100', overSnapshot(), 'over', barriers)[0];
        const overOptional = advanceOverUnderAutomation(
            lockOverUnderOpportunity(overResult),
            5,
            overSnapshot(2),
            barriers
        ).state;
        expect(advanceOverUnderAutomation(overOptional, 4, overSnapshot(3), barriers).decision).toBeNull();

        const underResult = buildOverUnderScannerResults(
            'R_50',
            'R 50',
            qualifyingUnderSnapshot(),
            'under',
            barriers
        )[0];
        const underOptional = advanceOverUnderAutomation(
            lockOverUnderOpportunity(underResult),
            6,
            qualifyingUnderSnapshot(2),
            barriers
        ).state;
        expect(underOptional.armedPaths).toContain('optional');
        expect(
            advanceOverUnderAutomation(underOptional, 5, qualifyingUnderSnapshot(3), barriers).decision?.barrier
        ).not.toBe(5);
        expect(
            advanceOverUnderAutomation(underOptional, 4, qualifyingUnderSnapshot(3), barriers).decision?.barrier
        ).toBe(5);
    });

    it('revalidates the locked market and chosen barrier immediately before purchase', () => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const armed = advanceOverUnderAutomation(
            lockOverUnderOpportunity(result),
            1,
            overSnapshot(2),
            DEFAULT_OVER_UNDER_BARRIERS
        ).state;
        const outcome = advanceOverUnderAutomation(armed, 7, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS);
        expect(
            outcome.decision &&
                validateOverUnderDecision(outcome.decision, outcome.state, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS)
        ).toBe(true);
        expect(
            outcome.decision &&
                validateOverUnderDecision(outcome.decision, outcome.state, overSnapshot(3), {
                    ...DEFAULT_OVER_UNDER_BARRIERS,
                    over_2: false,
                })
        ).toBe(false);
    });

    it('requires every live execution guard and blocks Auto Scan-only, stopped, stale, or in-flight execution', () => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const armed = advanceOverUnderAutomation(
            lockOverUnderOpportunity(result),
            1,
            overSnapshot(2),
            DEFAULT_OVER_UNDER_BARRIERS
        ).state;
        const outcome = advanceOverUnderAutomation(armed, 7, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS);
        expect(outcome.decision).not.toBeNull();
        const context = {
            autoScan: true,
            autoPurchase: true,
            startActive: true,
            cycleOpen: true,
            feedCurrent: true,
            orderInFlight: false,
            lockedSymbol: 'R_100',
            lockedSide: 'over' as const,
        };
        const permitted = (patch: Partial<typeof context> = {}) =>
            outcome.decision
                ? canExecuteOverUnderDecision(
                      outcome.decision,
                      outcome.state,
                      overSnapshot(3),
                      DEFAULT_OVER_UNDER_BARRIERS,
                      { ...context, ...patch }
                  )
                : false;
        expect(permitted()).toBe(true);
        expect(permitted({ autoPurchase: false })).toBe(false);
        expect(permitted({ startActive: false })).toBe(false);
        expect(permitted({ cycleOpen: false })).toBe(false);
        expect(permitted({ feedCurrent: false })).toBe(false);
        expect(permitted({ orderInFlight: true })).toBe(false);
        expect(permitted({ lockedSymbol: 'R_50' })).toBe(false);
    });

    it('selects the strongest result by default and implements assisted-mode Override exactly', () => {
        const results = sortOverUnderScannerResults([
            buildOverUnderScannerResults('R_50', 'R 50', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0],
            {
                ...buildOverUnderScannerResults('R_10', 'R 10', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0],
                score: 8,
            },
        ]);
        expect(resolveOverUnderDisplayResult(results, null, null)?.symbol).toBe('R_10');
        const override = toggleOverUnderOverride(null, results[1], false);
        expect(override).toBe(getOverUnderResultKey(results[1]));
        expect(resolveOverUnderDisplayResult(results, override, null)?.symbol).toBe(results[1].symbol);
        expect(toggleOverUnderOverride(override, results[1], false)).toBeNull();
        expect(toggleOverUnderOverride(override, results[0], true)).toBe(override);
        expect(clearInvalidOverUnderOverride(results, override)).toBe(override);
        expect(clearInvalidOverUnderOverride([results[0]], override)).toBeNull();
    });

    it('keeps a healthy market lock stable even when another result becomes stronger', () => {
        const locked = buildOverUnderScannerResults(
            'R_50',
            'R 50',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const stronger = { ...locked, symbol: 'R_10', displayName: 'R 10', score: locked.score - 1 };
        const ranked = sortOverUnderScannerResults([locked, stronger]);
        expect(ranked[0].symbol).toBe('R_10');
        expect(resolveOverUnderDisplayResult(ranked, null, locked)?.symbol).toBe('R_50');
    });

    it('invalidates a locked opportunity as soon as its distribution disqualifies', () => {
        const result = buildOverUnderScannerResults(
            'R_100',
            'R 100',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const disqualified = snapshotFromCounts([97, 91, 92, 93, 94, 107, 107, 107, 107, 105], 2);
        expect(
            advanceOverUnderAutomation(lockOverUnderOpportunity(result), 1, disqualified, DEFAULT_OVER_UNDER_BARRIERS)
        ).toMatchObject({
            state: { phase: 'INVALIDATED' },
            decision: null,
        });
    });

    it('treats Take Profit and Stop Loss as fresh-cycle boundaries and clears prior cycle state', () => {
        expect(isOverUnderCycleBoundary(true, true, 'Take Profit reached')).toBe(true);
        expect(isOverUnderCycleBoundary(true, true, 'Stop Loss reached')).toBe(true);
        expect(isOverUnderCycleBoundary(false, true, 'Take Profit reached')).toBe(false);
        expect(isOverUnderCycleBoundary(true, true, 'Trade limit reached')).toBe(false);
        const reset = resetOverUnderCycleSession(
            {
                sessionPnl: 3.4,
                currentStake: 5,
                totalTrades: 12,
                consecutiveLosses: 2,
                consecutiveWins: 1,
                consecutiveWinProfit: 2,
                isRecoveryMode: true,
                recoveryWins: 2,
                recoveryCompleted: true,
                lossStreakAccumulatedLoss: 5,
                mmActiveTrades: 4,
                mmResetWins: 2,
                mmResetLosses: 3,
                mmCycleStartPnl: -2,
                mmCycleStartTrades: 3,
                cwrCompoundedStake: 8,
                cwrRecoveryLevel: 2,
            },
            1
        );
        expect(reset).toMatchObject({
            sessionPnl: 0,
            currentStake: 1,
            totalTrades: 12,
            consecutiveLosses: 0,
            consecutiveWins: 0,
            isRecoveryMode: false,
            mmCycleStartPnl: 0,
            mmCycleStartTrades: 12,
        });
    });

    it('starts with scanner and purchase disabled and all required base barriers enabled', () => {
        expect(createOverUnderAutomationState()).toMatchObject({ phase: 'IDLE', symbol: null, side: null });
        expect(DEFAULT_OVER_UNDER_BARRIERS).toEqual({
            over_2: true,
            over_3: true,
            over_4: false,
            under_7: true,
            under_6: true,
            under_5: false,
        });
    });

    it('marks qualified results as isNear=false', () => {
        const results = buildOverUnderScannerResults('R_100', 'R 100', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS);
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.isNear === false)).toBe(true);
    });

    it('builds near-qualifying results for markets that do not fully qualify', () => {
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const qualified = buildOverUnderScannerResults('R_100', 'R 100', unqualified, 'both', DEFAULT_OVER_UNDER_BARRIERS);
        expect(qualified).toEqual([]);
        const near = buildOverUnderNearResults('R_100', 'R 100', unqualified, 'both');
        expect(near.length).toBe(2);
        expect(near[0]).toMatchObject({ side: 'over', isNear: true, eligibleBarriers: [], triggerDigits: [] });
        expect(near[1]).toMatchObject({ side: 'under', isNear: true, eligibleBarriers: [], triggerDigits: [] });
    });

    it('ranks qualified results before near results', () => {
        const qualifiedResult = buildOverUnderScannerResults('R_50', 'R 50', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0];
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const nearResults = buildOverUnderNearResults('R_100', 'R 100', unqualified, 'over');
        const sorted = sortOverUnderScannerResults([nearResults[0], qualifiedResult]);
        expect(sorted[0].isNear).toBe(false);
        expect(sorted[0].symbol).toBe('R_50');
        expect(sorted[1].isNear).toBe(true);
        expect(sorted[1].symbol).toBe('R_100');
    });

    it('shows one entry per market and records both legitimately qualified directions', () => {
        const over = buildOverUnderScannerResults(
            'R_BOTH',
            'R Both',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const under = {
            ...over,
            side: 'under' as const,
            score: over.score + 0.5,
            highestWatchedPercentage: over.highestWatchedPercentage + 0.5,
        };
        const sorted = sortOverUnderScannerResults([under, over]);
        expect(sorted).toHaveLength(1);
        expect(sorted[0]).toMatchObject({ symbol: 'R_BOTH', side: 'over', qualifiedSides: ['over', 'under'] });
    });

    it('lets a qualified direction replace a lower-state duplicate for the same market', () => {
        const qualified = buildOverUnderScannerResults(
            'R_SAME',
            'R Same',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const near = { ...qualified, side: 'under' as const, isNear: true, label: 'Monitoring' as const };
        const sorted = sortOverUnderScannerResults([near, qualified]);
        expect(sorted).toHaveLength(1);
        expect(sorted[0]).toMatchObject({ symbol: 'R_SAME', side: 'over', label: 'Qualified' });
    });

    it('keeps one market row when the stronger direction changes between live ranking frames', () => {
        const base = buildOverUnderScannerResults(
            'R_FLIP',
            'R Flip',
            overSnapshot(),
            'over',
            DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const over = { ...base, side: 'over' as const, score: 8.5 };
        const under = { ...base, side: 'under' as const, score: 9.5 };
        const firstFrame = sortOverUnderScannerResults([under, over]);
        const secondFrame = sortOverUnderScannerResults([
            { ...under, score: 7.5 },
            { ...over, score: 8.5 },
        ]);
        expect(firstFrame).toHaveLength(1);
        expect(secondFrame).toHaveLength(1);
        expect(firstFrame[0]).toMatchObject({ side: 'over', qualifiedSides: ['over', 'under'] });
        expect(secondFrame[0]).toMatchObject({ side: 'under', qualifiedSides: ['under', 'over'] });
    });

    it('resolveOverUnderDisplayResult skips near results for auto-routing', () => {
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const near = buildOverUnderNearResults('R_100', 'R 100', unqualified, 'over');
        const sorted = sortOverUnderScannerResults(near);
        expect(resolveOverUnderDisplayResult(sorted, null, null)).toBeNull();
    });

    it('resolveOverUnderDisplayResult routes to qualified #1 when mixed with near results', () => {
        const qualifiedResult = buildOverUnderScannerResults('R_50', 'R 50', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0];
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const nearResults = buildOverUnderNearResults('R_100', 'R 100', unqualified, 'over');
        const sorted = sortOverUnderScannerResults([nearResults[0], qualifiedResult]);
        const display = resolveOverUnderDisplayResult(sorted, null, null);
        expect(display).not.toBeNull();
        expect(display!.isNear).toBe(false);
        expect(display!.symbol).toBe('R_50');
    });

    it('assigns Qualified label to all qualified results', () => {
        const results = buildOverUnderScannerResults('R_100', 'R 100', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS);
        expect(results.length).toBeGreaterThan(0);
        expect(results.every(r => r.label === 'Qualified')).toBe(true);
    });

    it('assigns Near Qualifying to the first 3 non-qualified and Monitoring to the rest', () => {
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const nearA = buildOverUnderNearResults('A', 'A', unqualified, 'over')[0];
        const nearB = buildOverUnderNearResults('B', 'B', unqualified, 'over')[0];
        const nearC = buildOverUnderNearResults('C', 'C', unqualified, 'over')[0];
        const nearD = buildOverUnderNearResults('D', 'D', unqualified, 'over')[0];
        const nearE = buildOverUnderNearResults('E', 'E', unqualified, 'over')[0];
        const sorted = sortOverUnderScannerResults([nearA, nearB, nearC, nearD, nearE]);
        expect(sorted.filter(r => r.label === 'Near Qualifying').length).toBe(3);
        expect(sorted.filter(r => r.label === 'Monitoring').length).toBe(2);
    });

    it('assigns all near results as Near Qualifying when fewer than 3', () => {
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const nearA = buildOverUnderNearResults('A', 'A', unqualified, 'over')[0];
        const nearB = buildOverUnderNearResults('B', 'B', unqualified, 'over')[0];
        const sorted = sortOverUnderScannerResults([nearA, nearB]);
        expect(sorted.every(r => r.label === 'Near Qualifying')).toBe(true);
    });

    it('assigns correct labels when qualified and near results are mixed', () => {
        const qualifiedResult = buildOverUnderScannerResults('R_50', 'R 50', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS)[0];
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const nearA = buildOverUnderNearResults('A', 'A', unqualified, 'over')[0];
        const nearB = buildOverUnderNearResults('B', 'B', unqualified, 'over')[0];
        const nearC = buildOverUnderNearResults('C', 'C', unqualified, 'over')[0];
        const nearD = buildOverUnderNearResults('D', 'D', unqualified, 'over')[0];
        const sorted = sortOverUnderScannerResults([nearA, nearB, nearC, nearD, qualifiedResult]);
        expect(sorted[0].label).toBe('Qualified');
        expect(sorted[0].symbol).toBe('R_50');
        expect(sorted[1].label).toBe('Near Qualifying');
        expect(sorted[2].label).toBe('Near Qualifying');
        expect(sorted[3].label).toBe('Near Qualifying');
        expect(sorted[4].label).toBe('Monitoring');
    });

    it('labelOverUnderScannerResults is a pure function that does not mutate input', () => {
        const unqualified = snapshotFromCounts([110, 100, 100, 100, 90, 100, 100, 100, 100, 100]);
        const nearA = buildOverUnderNearResults('A', 'A', unqualified, 'over')[0];
        const nearB = buildOverUnderNearResults('B', 'B', unqualified, 'over')[0];
        const nearC = buildOverUnderNearResults('C', 'C', unqualified, 'over')[0];
        const original = [nearA, nearB, nearC].map(r => ({ ...r }));
        const labeled = labelOverUnderScannerResults([nearA, nearB, nearC]);
        expect(labeled).not.toBe(original);
        original.forEach((r, _i) => {
            expect(r.label).toBe(nearA.label);
        });
    });

    it('protects committed phases from tick-driven invalidation', () => {
        const result = buildOverUnderScannerResults(
            'R_100', 'R 100', overSnapshot(), 'over', DEFAULT_OVER_UNDER_BARRIERS
        )[0];
        const locked = lockOverUnderOpportunity(result);
        // Trigger digit 1 arms the automation, gate digit 8 confirms → ORDER_IN_FLIGHT
        const armed = advanceOverUnderAutomation(locked, 1, overSnapshot(2), DEFAULT_OVER_UNDER_BARRIERS).state;
        expect(armed.phase).toBe('ARMED');
        const outcome = advanceOverUnderAutomation(armed, 8, overSnapshot(3), DEFAULT_OVER_UNDER_BARRIERS);
        expect(outcome.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(outcome.decision).toBeTruthy();

        // A subsequent tick with a disqualified snapshot must NOT invalidate
        // the committed ORDER_IN_FLIGHT phase — the pre-purchase revalidation
        // in fireTrade is the proper gate, not the state machine tick handler.
        const disqualified = snapshotFromCounts([97, 91, 92, 93, 94, 107, 107, 107, 107, 105], 4);
        const afterDisqualified = advanceOverUnderAutomation(
            outcome.state, 5, disqualified, DEFAULT_OVER_UNDER_BARRIERS
        );
        expect(afterDisqualified.state.phase).toBe('ORDER_IN_FLIGHT');
        expect(afterDisqualified.decision).toBeNull();

        // WAITING_FOR_RESULT is also protected
        const waitingForResult = { ...outcome.state, phase: 'WAITING_FOR_RESULT' as const };
        const afterSettlement = advanceOverUnderAutomation(
            waitingForResult, 5, disqualified, DEFAULT_OVER_UNDER_BARRIERS
        );
        expect(afterSettlement.state.phase).toBe('WAITING_FOR_RESULT');
        expect(afterSettlement.decision).toBeNull();
    });
});
