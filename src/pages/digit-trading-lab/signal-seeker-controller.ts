// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER CONTROLLER (isolated trade sequencer)
//
// Orchestrates the Signal Seeker strategy through the lab's EXISTING
// trading services (master spec §8–§9). It owns NO WebSocket, NO purchase
// pipeline and NO money-management mathematics of its own: every side
// effect is injected —
//
//   • purchase            → the shared `purchaseDigitContract` pipeline
//   • settlement          → the shared `subscribeToContractSettlement`
//   • stake + MM          → the shared `calculateNextStake` /
//                           `processTradeResult` on the tool's OWN session
//   • limits              → the shared `evaluateSessionRiskStops` /
//                           `isPurchaseBlocked`
//   • sounds / journal /
//     drawer / errors     → the lab's existing emitters
//
// Hard rules enforced here (spec §4.2, §7, §8):
//   • ONE owned open contract / in-flight buy at a time; the next step
//     never starts before the previous contract's terminal outcome.
//   • `transitionSignalSeeker` runs EXACTLY ONCE per confirmed terminal
//     settlement — buy failures, disconnects and cancellations are never
//     transitions and never synthetic losses.
//   • Stake progression lives in the single tool session — a market or
//     contract switch NEVER resets it.
//   • Stop prevents every new purchase promptly; an already-accepted
//     contract is still tracked to its real settlement (drawer + journal)
//     with no next auto-buy.
//   • Risk limits are evaluated immediately before EVERY purchase.
// ═══════════════════════════════════════════════════════════════════════

import { appendOverUnderDigit } from './auto-market-monitor-engine';
import type {
    ContractTypeConfig,
    DigitContractPurchaseResult,
    DurationUnit,
    SessionState,
    TickSpeed,
} from './digit-trading-engine';
import {
    buildSignalSeekerQueue,
    type SignalSeekerMarketStatus,
    type SignalSeekerQueueEntry,
} from './signal-seeker-monitor';
import {
    createSignalSeekerRotation,
    currentSignalSeekerMarket,
    type SignalSeekerRotation,
} from './signal-seeker-rotation';
import {
    evaluateSignalSeekerQualification,
    normalizeSignalSeekerPredictionBarriers,
    normalizeSignalSeekerPredictionSides,
    SIGNAL_SEEKER_INITIAL_PHASE,
    SIGNAL_SEEKER_STAGE_EXECUTION,
    type SignalSeekerContract,
    signalSeekerContractForSide,
    type SignalSeekerPhase,
    type SignalSeekerQualification,
    type SignalSeekerSettledResult,
    signalSeekerStageForPhase,
    transitionSignalSeeker,
} from './signal-seeker-strategy';

// ───────────── Public types ─────────────

/** The config fields the sequencer reads (a pick of ContractTypeConfig). */
export type SignalSeekerTradeConfig = Pick<
    ContractTypeConfig,
    | 'baseStake'
    | 'stakeMode'
    | 'percentageStake'
    | 'mmType'
    | 'stakeList'
    | 'takeProfit'
    | 'stopLoss'
    | 'tradeLimit'
    | 'purchaseDuration'
    | 'durationUnit'
    | 'tickSpeed'
    | 'predictionBarriers'
    | 'predictionSides'
    | 'marketQualificationFilter'
>;

export type SignalSeekerPurchaseParams = {
    symbol: string;
    currency: string;
    stake: number;
    contractType: 'DIGITOVER' | 'DIGITUNDER';
    /** Numeric exclusive barrier (the engine's DigitContractPurchaseParams.barrier). */
    barrier: number;
    duration: number;
    durationUnit: DurationUnit;
};

export type SignalSeekerPurchaseControl = {
    shouldContinue?: () => boolean;
    signal?: AbortSignal;
};

export type SignalSeekerTradeRecord = {
    seq: number;
    symbol: string;
    displayName: string;
    displayLabel: string;
    contractType: string;
    barrier: string;
    stake: number;
    contractId: string;
    outcome: SignalSeekerSettledResult | null;
    profit: number | null;
    phaseBefore: SignalSeekerPhase;
    advanced: boolean | null;
    at: number;
};

export type SignalSeekerControllerSnapshot = {
    running: boolean;
    pausedReason: string | null;
    phase: SignalSeekerPhase;
    contract: SignalSeekerContract | null;
    marketSymbol: string | null;
    marketName: string | null;
    marketStatus: SignalSeekerMarketStatus;
    position: number;
    eligibleCount: number;
    nextMarket: { symbol: string; displayName: string } | null;
    waitingForSettlement: boolean;
    purchaseInFlight: boolean;
    lastResult: { symbol: string; displayLabel: string; outcome: SignalSeekerSettledResult; profit: number } | null;
    recent: SignalSeekerTradeRecord[];
    tickStatus: 'subscribed' | 'subscribing' | 'idle';
    lastDigit: number | null;
    /** Market Qualification Filter (master spec §2) — null when the
     * filter is OFF; otherwise the current market's gate state. */
    qualification: SignalSeekerQualification | null;
};

/** Trading services the sequencer consumes (all injected — no direct I/O). */
export type SignalSeekerEngineDeps = {
    generation: number;
    signal: AbortSignal;
    isRunActive(): boolean;
    getConfig(): SignalSeekerTradeConfig;
    getSession(): SessionState;
    commitSession(session: SessionState): void;
    getBalance(): number;
    getCurrency(): string;
    getTickWindow(): number;
    getEligibleMarkets(): { symbol: string; displayName: string }[];
    getMarketContractTypes(symbol: string): Promise<string[]>;
    openTickStream(symbol: string, onTick: (info: { digit: number | null; active: boolean }) => void): () => void;
    /** ONE bounded tick-history seed for the ACTIVE market's analysis
     * window (master spec §2 performance rules — no parallel history
     * calls, no duplicate subscriptions). */
    fetchRecentDigits(symbol: string, count: number): Promise<number[]>;
    calculateStake(config: SignalSeekerTradeConfig, session: SessionState, balance: number): number;
    processResult(
        profit: number,
        config: SignalSeekerTradeConfig,
        session: SessionState,
        balance: number
    ): {
        session: SessionState;
        shouldStop: boolean;
        stopReason: string | null;
        mmCycleJustReset: boolean;
    };
    evaluateStops(
        config: SignalSeekerTradeConfig,
        session: SessionState
    ): { shouldStop: boolean; stopReason: string | null };
    isPurchaseBlocked(isInFlight: boolean, speed: TickSpeed, isWaitingForSettlement: boolean): boolean;
    purchase(
        params: SignalSeekerPurchaseParams,
        control: SignalSeekerPurchaseControl
    ): Promise<DigitContractPurchaseResult>;
    waitForRetry(ms: number, control: SignalSeekerPurchaseControl): Promise<boolean>;
    shouldRetryPurchase(error: string): boolean;
    computeExpiry(buyTimeEpoch: number, duration: number, durationUnit: DurationUnit): number | null;
    subscribeSettlement(
        contractId: string,
        onSettled: (profit: number, settledContract: Record<string, unknown> | null) => void,
        pollInterval: number,
        onLiveUpdate?: (contract: Record<string, unknown>) => void,
        expectedSettleEpoch?: number | null,
        options?: Record<string, unknown>
    ): { unsubscribe: () => void };
};

/** Lab emitters the sequencer calls (all injected — no direct DOM/store access). */
export type SignalSeekerCallbacks = {
    setPurchaseInFlight(inFlight: boolean): void;
    markOpenContract(open: boolean): void;
    setActiveContract(expiryEpoch: number | null, isTicks: boolean, tickCount?: number): void;
    publishLiveContract(contract: Record<string, unknown>): void;
    publishSettledContract(contract: Record<string, unknown>): void;
    journalPurchase(payload: { longcode: string; transaction_id: string | number | undefined }): void;
    journalResult(profit: number): void;
    playSettlementSound(profit: number): void;
    reportError(message: string): void;
    notify(message: string, replaceKey?: string): void;
    requestStop(reason: string): void;
    onSnapshot(snapshot: SignalSeekerControllerSnapshot): void;
};

// ───────────── Constants ─────────────

const PURCHASE_MAX_ATTEMPTS = 5; // the lab's established retry burst
const PAUSE_BASE_DELAY_MS = 5_000; // bounded backoff while paused
const PAUSE_MAX_DELAY_MS = 60_000;
const SETTLEMENT_POLL_FAST_MS = 1_000;
const SETTLEMENT_POLL_MS = 3_000;
const RECENT_LIMIT = 30;

/**
 * Errors that must never be retried and never treated as a paused market
 * condition — the established definitive list (lab purchase loop). A
 * definitive error STOPS the run with a clear reason.
 */
export const isDefinitiveSignalSeekerPurchaseError = (message: string): boolean =>
    message.includes('InputValidationFailed') ||
    message.includes('InvalidContractProposal') ||
    message.includes('Insufficient funds') ||
    message.includes('MinMax') ||
    message.includes('Authorization required');

/**
 * A buy whose acceptance status is UNKNOWN (network drop after the buy
 * request left). Never retried, never a loss — the run stops so the user
 * can reconcile broker transactions (spec §8.2: never blindly rebuy).
 */
export const isAmbiguousBuyError = (message: string): boolean =>
    /^Buy failed:/.test(message) || message === 'No buy response: missing contract ID';

// ───────────── Controller ─────────────

export type SignalSeekerController = {
    id: string;
    start(): void;
    stop(): void;
    destroy(): void;
    getSnapshot(): SignalSeekerControllerSnapshot;
};

let controllerSequence = 0;

export const createSignalSeekerController = (
    engine: SignalSeekerEngineDeps,
    callbacks: SignalSeekerCallbacks
): SignalSeekerController => {
    const id = `signal_seeker:${engine.generation}:${++controllerSequence}`;

    // ── Mutable sequencer state ──
    let active = false;
    let destroyed = false;
    // Bumped on EVERY start: in-flight awaits of a stopped run carry their
    // own token, so a stop→restart can never resume the OLD loop (the
    // classic double-loop race) nor block the new one (continuous
    // execution, spec §4/§5).
    let runId = 0;
    let phase: SignalSeekerPhase = SIGNAL_SEEKER_INITIAL_PHASE;
    let rotation: SignalSeekerRotation | null = null;
    let pausedReason: string | null = null;
    let pauseAttempts = 0;
    let pauseTimer: ReturnType<typeof setTimeout> | null = null;
    let marketStatus: SignalSeekerMarketStatus = 'queued';
    let waitingForSettlement = false;
    let purchaseInFlight = false;
    let lastDigit: number | null = null;
    let tickActive = false;
    // ── Market Qualification Filter window (the ACTIVE market ONLY) ──
    // The same rolling-window bookkeeping the shared scanners use: one
    // bounded ticks_history seed at stream-open, then every owned tick
    // appends. Never shared across markets — the window is reset each
    // time the stream moves (master spec test 10).
    let prevDigit: number | null = null;
    let filterDigits: number[] = [];
    let filterCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    let filterWindowSymbol = '';
    let qualificationState: SignalSeekerQualification | null = null;
    let lastEmittedQualification = '';
    // Stage-specific market SEARCH bookkeeping (execution correction):
    // when the current market fails the active stage's percentage
    // requirement, the rotation advances through the user's selected
    // markets — one advance per pass, one full cycle per stage, then a
    // periodic rescan (elsewhere percentages drift too; data must be
    // CURRENT before execution). Never a tight rotation: each pass is
    // paced by the loop's 250 ms wait.
    const SIGNAL_SEEKER_GATE_RESCAN_MS = 1000;
    let gateScanStage: SignalSeekerPhase | null = null;
    let gateScanCount = 0;
    let gateLastScanAt = 0;
    let seq = 0;
    let lastResult: SignalSeekerControllerSnapshot['lastResult'] = null;
    const recent: SignalSeekerTradeRecord[] = [];
    const availabilityCache = new Map<string, boolean>();
    const settlementUnsubs = new Set<() => void>();
    let closeTickStream: (() => void) | null = null;
    let tickEmitTimer: ReturnType<typeof setTimeout> | null = null;
    let tickDirty = false;

    const canDispatch = (): boolean => active && !destroyed && !engine.signal.aborted && engine.isRunActive();

    // ── Snapshot ──
    const displayNameFor = (symbol: string): string => {
        const market = engine.getEligibleMarkets().find(entry => entry.symbol === symbol);
        return market?.displayName || symbol;
    };

    // ── Purchase-time barrier resolution (enhancement spec §2) ─────────
    // The stage identity is the PHASE — the transition table is keyed by
    // phase and NEVER compares barrier digits — while the digit is read
    // from the LATEST committed per-stage setting on every call. The
    // purchase payload and the displayed contract therefore stay in
    // lockstep, and an edit can only influence future matching-stage
    // purchases (the open contract and its settlement record are already
    // fixed at buy time).
    const contractForPhase = (
        config: SignalSeekerTradeConfig,
        currentPhase: SignalSeekerPhase
    ): SignalSeekerContract => {
        const stageKey = signalSeekerStageForPhase(currentPhase);
        const sides = normalizeSignalSeekerPredictionSides(config?.predictionSides);
        const barriers = normalizeSignalSeekerPredictionBarriers(config?.predictionBarriers, sides);
        return signalSeekerContractForSide(sides[stageKey], barriers[stageKey]);
    };

    const buildSnapshot = (): SignalSeekerControllerSnapshot => {
        const markets = rotation?.markets ?? [];
        const currentIndex = rotation?.currentIndex ?? 0;
        // The displayed contract ALWAYS reflects the user's currently
        // committed per-stage prediction barrier (enhancement spec §1/§2.3
        // BR-10) — read live, never a hard-coded default.
        const contract = contractForPhase(engine.getConfig(), phase);
        const queue: SignalSeekerQueueEntry[] = markets.length
            ? buildSignalSeekerQueue(markets, currentIndex, displayNameFor, symbol => {
                  if (symbol === currentSignalSeekerMarket(rotation!)) return marketStatus;
                  if (availabilityCache.get(symbol) === false) return 'unavailable';
                  return 'queued';
              })
            : [];
        const activeStatuses = [
            'active_subscribed',
            'active_subscribing',
            'active_trading',
            'active_settlement',
            'active_paused',
            'error',
        ];
        const nextEntry = queue.find(entry => !activeStatuses.includes(entry.status));
        return {
            running: active,
            pausedReason,
            phase,
            contract,
            marketSymbol: rotation ? currentSignalSeekerMarket(rotation) : null,
            marketName: rotation ? displayNameFor(currentSignalSeekerMarket(rotation) ?? '') : null,
            marketStatus,
            position: markets.length ? currentIndex + 1 : 0,
            eligibleCount: markets.length,
            nextMarket: nextEntry ? { symbol: nextEntry.symbol, displayName: nextEntry.displayName } : null,
            waitingForSettlement,
            purchaseInFlight,
            lastResult,
            recent: [...recent],
            tickStatus: tickActive ? 'subscribed' : markets.length && active ? 'subscribing' : 'idle',
            lastDigit,
            qualification: qualificationState,
        };
    };

    const emit = (): void => {
        if (destroyed) return;
        callbacks.onSnapshot(buildSnapshot());
    };

    const emitTickThrottled = (): void => {
        tickDirty = true;
        if (tickEmitTimer) return;
        tickEmitTimer = setTimeout(() => {
            tickEmitTimer = null;
            if (!tickDirty) return;
            tickDirty = false;
            emit();
        }, 500);
    };

    // ── Owned tick stream (the ACTIVE market only — never one per row) ──
    const resetQualificationWindow = (symbol: string): void => {
        filterDigits = [];
        filterCounts = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        prevDigit = null;
        filterWindowSymbol = symbol;
        lastEmittedQualification = '';
    };

    const ensureTickStream = (symbol: string): void => {
        closeTickStream?.();
        closeTickStream = null;
        tickActive = false;
        lastDigit = null;
        resetQualificationWindow(symbol);
        if (!symbol || !canDispatch()) {
            emit();
            return;
        }
        marketStatus = 'active_subscribing';
        emit();
        // ONE bounded history seed for the filter window (no parallel
        // calls, no extra subscriptions — the live appends ride the
        // stream this controller already owns). Stale seeds are dropped.
        if (engine.getConfig().marketQualificationFilter) {
            const window = Math.max(1, Math.round(engine.getTickWindow() || 1000));
            void engine
                .fetchRecentDigits(symbol, window)
                .then(digits => {
                    if (destroyed || !canDispatch() || filterWindowSymbol !== symbol) return;
                    for (const digit of digits.slice(-window)) {
                        if (digit !== null) appendOverUnderDigit(filterDigits, filterCounts, digit, window);
                    }
                    emitTickThrottled();
                })
                .catch(() => undefined);
        }
        closeTickStream = engine.openTickStream(symbol, ({ digit, active: streamActive }) => {
            if (streamActive && !tickActive) {
                tickActive = true;
                if (marketStatus === 'active_subscribing') marketStatus = 'active_subscribed';
                emit();
            } else if (!streamActive && tickActive) {
                tickActive = false;
                emit();
            }
            if (digit !== null) {
                prevDigit = lastDigit;
                lastDigit = digit;
                if (engine.getConfig().marketQualificationFilter) {
                    appendOverUnderDigit(
                        filterDigits,
                        filterCounts,
                        digit,
                        Math.max(1, Math.round(engine.getTickWindow() || 1000))
                    );
                }
                emitTickThrottled();
            }
        });
    };

    const closeOwnedStreams = (): void => {
        closeTickStream?.();
        closeTickStream = null;
        tickActive = false;
        if (tickEmitTimer) {
            clearTimeout(tickEmitTimer);
            tickEmitTimer = null;
        }
    };

    // ── Availability (per-run cache; the engine's contracts_for cache backs it) ──
    const isMarketAvailable = async (symbol: string): Promise<boolean> => {
        const cached = availabilityCache.get(symbol);
        if (cached !== undefined) return cached;
        let available = false;
        try {
            const types = await engine.getMarketContractTypes(symbol);
            available = types.includes('DIGITOVER') && types.includes('DIGITUNDER');
        } catch {
            available = false;
        }
        availabilityCache.set(symbol, available);
        return available;
    };

    /**
     * Advance the rotation to the next AVAILABLE market (skipping
     * unavailable symbols without trades or losses — spec §5.2). Returns
     * null + reason when no distinct eligible market is available.
     */
    const advanceToNextAvailable = async (): Promise<string | null> => {
        if (!rotation) return 'No eligible markets selected';
        const { markets, currentIndex } = rotation;
        for (let step = 1; step <= markets.length; step += 1) {
            const index = (currentIndex + step) % markets.length;
            if (index === currentIndex) break; // only one market exists
            if (await isMarketAvailable(markets[index])) {
                rotation = { ...rotation, currentIndex: index };
                return null;
            }
        }
        return markets.length > 1
            ? 'No next eligible market: all other selected markets are unavailable'
            : 'No next eligible market: only one market is selected';
    };

    // ── Pause (bounded backoff; never spins, never a synthetic loss) ──
    const pause = (reason: string, run: number): void => {
        if (!canDispatch()) return;
        pausedReason = reason;
        marketStatus = 'active_paused';
        // Surface the reason once (replace_key keeps repeated pauses calm)
        // — the run stays alive and retries with a bounded backoff.
        callbacks.notify(
            `Signal Seeker paused — ${reason}. The session keeps running and retries with a bounded backoff; it never trades while paused.`,
            'signal_seeker_paused'
        );
        emit();
        const delay = Math.min(PAUSE_MAX_DELAY_MS, PAUSE_BASE_DELAY_MS * 2 ** Math.min(pauseAttempts, 5));
        pauseAttempts += 1;
        pauseTimer = setTimeout(() => {
            pauseTimer = null;
            if (!canDispatch() || runId !== run) return;
            pausedReason = null;
            void runLoop();
        }, delay);
    };

    /** Stake selection — the EXISTING lab semantics, byte-identical. */
    const stakeForTrade = (config: SignalSeekerTradeConfig, session: SessionState, balance: number): number =>
        config.stakeMode === 'percentage' && config.mmType === 'none'
            ? engine.calculateStake(config, session, balance)
            : session.currentStake;

    // ── Settlement of one owned contract ──
    const awaitSettlement = (
        purchase: DigitContractPurchaseResult,
        contract: SignalSeekerContract
    ): Promise<{ profit: number; settledContract: Record<string, unknown> | null }> =>
        new Promise(resolve => {
            let settled = false;
            const finish = (profit: number, settledContractData: Record<string, unknown> | null) => {
                if (settled) return;
                settled = true; // first-wins — duplicate events are ignored (spec test 11)
                settlementUnsubs.delete(unsubscribe);
                resolve({ profit, settledContract: settledContractData });
            };
            const expiryEpoch = purchase.buy_time
                ? engine.computeExpiry(
                      purchase.buy_time,
                      engine.getConfig().purchaseDuration,
                      engine.getConfig().durationUnit
                  )
                : null;
            const { unsubscribe } = engine.subscribeSettlement(
                purchase.contract_id,
                (profit, settledContract) => {
                    settlementUnsubs.delete(unsubscribe);
                    finish(profit, settledContract);
                },
                engine.getConfig().durationUnit === 't' ? SETTLEMENT_POLL_FAST_MS : SETTLEMENT_POLL_MS,
                liveContract => {
                    // Live updates reach the drawer only while the run owns
                    // the contract — a stopped run never re-attaches.
                    if (canDispatch())
                        callbacks.publishLiveContract({
                            ...liveContract,
                            id: (liveContract as Record<string, unknown>).contract_id || purchase.contract_id,
                            contract_type: contract.contractType,
                            shortcode: contract.contractType,
                        });
                },
                expiryEpoch,
                { completeOnExpiry: true, refreshOnExpiry: true }
            );
            settlementUnsubs.add(unsubscribe);
        });

    // ── The sequencer loop ──
    const runLoop = async (): Promise<void> => {
        // Run-scoped liveness: every await in this loop re-checks ITS OWN
        // generation. A stopped-then-restarted session therefore cannot
        // resume the old loop's awaits (duplicate trades) and cannot be
        // blocked by them either.
        const myRun = runId;
        const loopActive = (): boolean => canDispatch() && myRun === runId;
        while (loopActive()) {
            const config = engine.getConfig();

            // 1. Risk limits immediately before EVERY purchase (spec §7).
            const stops = engine.evaluateStops(config, engine.getSession());
            if (stops.shouldStop) {
                callbacks.notify(`Signal Seeker stopped — ${stops.stopReason}.`);
                callbacks.requestStop(stops.stopReason ?? 'risk limit');
                return;
            }

            // 2. Serialize: never while a purchase is in flight or a
            //    settlement is still owed — INCLUDING one tracked by a
            //    PREVIOUS run of this session after a stop→restart. A
            //    completed trade always triggers the next execution, but
            //    overlapping purchases are forbidden (spec §2/§5).
            if (
                purchaseInFlight ||
                waitingForSettlement ||
                engine.isPurchaseBlocked(purchaseInFlight, config.tickSpeed, engine.getSession().isWaitingForSettlement)
            ) {
                await new Promise(resolve => setTimeout(resolve, 250));
                continue;
            }

            // 3. Rotation bootstrap (first eligible selected market).
            if (!rotation) {
                const eligible = engine.getEligibleMarkets();
                if (!eligible.length) {
                    pause('No eligible markets selected — choose markets in the Auto Market Monitor', myRun);
                    return;
                }
                rotation = createSignalSeekerRotation(eligible.map(entry => entry.symbol));
                ensureTickStream(currentSignalSeekerMarket(rotation) ?? '');
                continue; // re-enter with the tick status resolved
            }

            const symbol = currentSignalSeekerMarket(rotation);
            if (!symbol) {
                pause('No eligible markets selected', myRun);
                return;
            }
            marketStatus = purchaseInFlight ? marketStatus : 'active_subscribed';

            // 4. Verify the market supports the exact digit contracts before
            //    attempting purchase (spec §5.1) — skip unavailable markets
            //    WITHOUT a loss or a phase change (spec test 13).
            if (!(await isMarketAvailable(symbol))) {
                if (!loopActive()) return;
                const skipReason = await advanceToNextAvailable();
                if (!loopActive()) return;
                if (skipReason) {
                    pause(skipReason, myRun);
                    return;
                }
                ensureTickStream(currentSignalSeekerMarket(rotation!) ?? '');
                emit();
                continue;
            }

            // Purchase-time barrier resolution (enhancement spec §2.4): the
            // stage comes from the state machine; the DIGIT is read from
            // the LATEST committed config for that stage — never a stale
            // closure or default. An edit while a contract is open only
            // affects future matching-stage purchases.
            const contract = contractForPhase(config, phase);

            // 4.5 Market Qualification Filter (master spec §2 + execution
            //     correction): with the filter ON, the ACTUAL market
            //     intended for this purchase must qualify on ITS OWN
            //     analysis-window percentages — and for the SIGNAL-SEEKING
            //     stages (1 and 3) ALSO on the contract's required
            //     consecutive digit transition. The IMMEDIATE RECOVERY
            //     stages (2 and 4) execute the moment percentages qualify —
            //     no pointer requirement, no wait for any last digit. The
            //     execution mode comes from the STAGE identity, never from
            //     the contract, so customizing a barrier can never convert
            //     a recovery stage into a breakout-dependent one. When the
            //     current market FAILS the stage's percentage requirement
            //     ('blocked'), the rotation searches the user's other
            //     selected markets — never executing blind. Waiting here
            //     re-runs every existing safeguard each pass (stops,
            //     deselection, availability). With the filter OFF this
            //     block is skipped entirely — exact legacy flow.
            qualificationState = null;
            if (config.marketQualificationFilter) {
                const executionMode = SIGNAL_SEEKER_STAGE_EXECUTION[signalSeekerStageForPhase(phase)];
                const sampleSize = filterDigits.length;
                const percentages = filterCounts.map(count => (sampleSize > 0 ? (count * 100) / sampleSize : 0));
                qualificationState = evaluateSignalSeekerQualification(
                    contract.contractType === 'DIGITUNDER' ? 'under' : 'over',
                    Number(contract.barrier),
                    percentages,
                    sampleSize,
                    Math.max(1, Math.round(engine.getTickWindow() || 1000)),
                    prevDigit,
                    lastDigit,
                    executionMode
                );
                if (qualificationState.state !== 'ready') {
                    if (qualificationState.state === 'blocked') {
                        // This market fails THIS stage's percentage
                        // requirement — search the user's other selected
                        // markets (one advance per pass, one full cycle
                        // per stage, then a periodic rescan so data stays
                        // current). Waiting states stay put: the window is
                        // still seeding, or a signal stage is already
                        // watching a qualified market's pointer.
                        if (gateScanStage !== phase) {
                            gateScanStage = phase;
                            gateScanCount = 0;
                        }
                        const eligibleCount = engine.getEligibleMarkets().length;
                        const rescanDue = Date.now() - gateLastScanAt > SIGNAL_SEEKER_GATE_RESCAN_MS;
                        if (gateScanCount < eligibleCount || rescanDue) {
                            if (gateScanCount >= eligibleCount) gateScanCount = 0;
                            const skipReason = await advanceToNextAvailable();
                            if (!loopActive()) return;
                            gateLastScanAt = Date.now();
                            if (!skipReason) {
                                gateScanCount += 1;
                                ensureTickStream(currentSignalSeekerMarket(rotation!) ?? '');
                                emit();
                            }
                            // No distinct other market — wait here and keep
                            // monitoring rather than pausing the run; the
                            // stage stays active until something qualifies.
                        }
                    }
                    const key = `${qualificationState.state}:${qualificationState.reason}`;
                    if (key !== lastEmittedQualification) {
                        lastEmittedQualification = key;
                        emit();
                    }
                    await new Promise(resolve => setTimeout(resolve, 250));
                    continue;
                }
                gateScanStage = null;
                gateScanCount = 0;
            }

            // 5. Stake from the shared MM engine on the ONE tool session.
            const session = engine.getSession();
            const balance = engine.getBalance();
            const stake = stakeForTrade(config, session, balance);
            if (!(stake > 0)) {
                callbacks.reportError(
                    'Signal Seeker stopped — the computed stake is not a positive amount. Check Trade Settings.'
                );
                callbacks.requestStop('invalid stake');
                return;
            }
            const currency = engine.getCurrency();
            const displayName = displayNameFor(symbol);

            // 6. Purchase exactly once (retry burst per the engine's policy).
            purchaseInFlight = true;
            marketStatus = 'active_trading';
            emit();
            callbacks.setPurchaseInFlight(true);
            const control: SignalSeekerPurchaseControl = { shouldContinue: loopActive, signal: engine.signal };
            const record: SignalSeekerTradeRecord = {
                seq: ++seq,
                symbol,
                displayName,
                displayLabel: contract.displayLabel,
                contractType: contract.contractType,
                barrier: contract.barrier,
                stake,
                contractId: '',
                outcome: null,
                profit: null,
                phaseBefore: phase,
                advanced: null,
                at: Date.now(),
            };
            let result: DigitContractPurchaseResult | null = null;
            let lastError = '';
            for (let attempt = 1; attempt <= PURCHASE_MAX_ATTEMPTS; attempt += 1) {
                if (!loopActive()) break;
                result = await engine.purchase(
                    {
                        symbol,
                        currency,
                        stake,
                        contractType: contract.contractType,
                        barrier: Number(contract.barrier),
                        duration: config.purchaseDuration,
                        durationUnit: config.durationUnit,
                    },
                    control
                );
                if (result && !result.error) break;
                lastError = result?.error || 'Unknown error';
                if (isDefinitiveSignalSeekerPurchaseError(lastError)) break;
                if (isAmbiguousBuyError(lastError)) break; // never rebuy an ambiguous buy (spec §8.2)
                if (!engine.shouldRetryPurchase(lastError) || attempt === PURCHASE_MAX_ATTEMPTS) break;
                const mayRetry = await engine.waitForRetry(1000 * 2 ** (attempt - 1), control);
                if (!mayRetry) break;
            }
            purchaseInFlight = false;
            callbacks.setPurchaseInFlight(false);
            if (!loopActive()) {
                // Stopped mid-flight. An ACCEPTED contract is still real:
                // track its settlement with no next auto-buy (spec §8.2).
                // The loop also OWNS a settlement from here on, so a later
                // restart waits for it instead of overlapping purchases.
                if (result && !result.error) {
                    record.contractId = result.contract_id;
                    rememberRecord(record);
                    marketStatus = 'active_settlement';
                    waitingForSettlement = true;
                    emit();
                    const { profit, settledContract } = await awaitSettlement(result, contract);
                    if (destroyed) return;
                    waitingForSettlement = false;
                    callbacks.publishSettledContract({
                        ...(settledContract ?? buildFallbackSettled(result, profit)),
                        id: result.contract_id,
                        contract_type: contract.contractType,
                        shortcode: contract.contractType,
                        underlying_symbol: symbol,
                        display_name: displayName,
                        is_sold: true,
                        is_completed: true,
                        buy_price: result.buy_price,
                        payout: result.payout,
                        profit,
                    });
                    callbacks.journalResult(profit);
                    marketStatus = 'queued';
                    emit();
                }
                return;
            }
            if (!result || result.error || !result.contract_id) {
                if (isAmbiguousBuyError(lastError) || (result && !result.error && !result.contract_id)) {
                    // Reconciliation before any retry — never blindly rebuy.
                    callbacks.reportError(
                        'Signal Seeker stopped — purchase status unknown. Verify broker transactions before starting a new session.'
                    );
                    callbacks.requestStop('purchase status unknown');
                    return;
                }
                if (isDefinitiveSignalSeekerPurchaseError(lastError)) {
                    callbacks.reportError(`Signal Seeker stopped — purchase rejected: ${lastError}`);
                    callbacks.requestStop(lastError);
                    return;
                }
                // Technical fault (not a loss, no rotation): bounded backoff,
                // then retry the SAME step (spec §8.2).
                pause(`purchase error — ${lastError}; retrying`, myRun);
                return;
            }

            // 7. Accepted — attach the canonical settlement tracking.
            record.contractId = result.contract_id;
            rememberRecord(record);
            callbacks.markOpenContract(true);
            callbacks.journalPurchase({
                longcode: describePurchasedContract(
                    contract,
                    symbol,
                    stake,
                    config.durationUnit,
                    config.purchaseDuration
                ),
                transaction_id: result.transaction_ids?.buy,
            });
            const expiryEpoch = result.buy_time
                ? engine.computeExpiry(result.buy_time, config.purchaseDuration, config.durationUnit)
                : null;
            callbacks.setActiveContract(
                expiryEpoch,
                config.durationUnit === 't',
                config.durationUnit === 't' ? config.purchaseDuration : undefined
            );
            // Initial open-contract snapshot for the Summary drawer (the
            // same first-emit the shared pipeline makes; live updates follow
            // through the settlement stream's onLiveUpdate).
            callbacks.publishLiveContract({
                contract_id: result.contract_id,
                id: result.contract_id,
                contract_type: contract.contractType,
                shortcode: contract.contractType,
                longcode: describePurchasedContract(
                    contract,
                    symbol,
                    stake,
                    config.durationUnit,
                    config.purchaseDuration
                ),
                underlying_symbol: symbol,
                display_name: displayName,
                purchase_time: result.buy_time,
                date_start: result.buy_time,
                date_expiry: expiryEpoch,
                tick_count: config.durationUnit === 't' ? config.purchaseDuration : undefined,
                tick_passed: 0,
                is_sold: 0,
                is_expired: 0,
                status: 'open',
                buy_price: result.buy_price,
                payout: result.payout,
                bid_price: result.buy_price,
                profit: 0,
                sell_price: 0,
                transaction_ids: result.transaction_ids ? { ...result.transaction_ids } : undefined,
            });
            waitingForSettlement = true;
            marketStatus = 'active_settlement';
            engine.commitSession({ ...engine.getSession(), isWaitingForSettlement: true });
            emit();

            const { profit, settledContract } = await awaitSettlement(result, contract);
            if (destroyed) return;
            callbacks.markOpenContract(false);
            callbacks.setActiveContract(null, true);
            waitingForSettlement = false;

            // ── Canonical settled record → drawer (correction spec §4) ──
            // The engine deliberately forwards only NON-terminal updates to
            // onLiveUpdate; the standard tools emit the settled contract to
            // the drawer from their onSettled (lab settlement path). Signal
            // Seeker MUST do the same on EVERY path, or Transactions keeps
            // the row open (is_completed false → profit 0) — the reported
            // shadow records. The settled broker payload carries the entry/
            // exit spots, sell time and terminal status the drawer renders.
            const publishSettled = (): void => {
                callbacks.publishSettledContract({
                    ...(settledContract ?? buildFallbackSettled(result, profit)),
                    id: result.contract_id,
                    contract_type: contract.contractType,
                    shortcode: contract.contractType,
                    underlying_symbol: symbol,
                    display_name: displayName,
                    is_sold: true,
                    is_completed: true,
                    buy_price: result.buy_price,
                    payout: result.payout,
                    profit,
                    transaction_ids: {
                        ...((settledContract as Record<string, unknown> | null)?.transaction_ids ?? {}),
                        ...(result.transaction_ids ?? {}),
                    },
                });
            };

            // Stopped while the contract was open — or settled under a run
            // that a stop→restart already superseded: track truthfully, no
            // sound, no MM, no transition, no next auto-buy from THIS loop
            // (spec §8.2). The session's settlement lock is RELEASED either
            // way — a stale lock would leave the next start visually active
            // yet silently blocked from every purchase (spec §4).
            if (!loopActive()) {
                publishSettled();
                callbacks.journalResult(profit);
                waitingForSettlement = false;
                engine.commitSession({ ...engine.getSession(), isWaitingForSettlement: false });
                marketStatus = 'queued';
                emit();
                return;
            }

            // 8. Settlement processing FIRST (MM/TP/SL), then the sequencer
            //    transition (spec §8.1 #6).
            callbacks.playSettlementSound(profit);
            callbacks.journalResult(profit);
            publishSettled();
            const settleBalance = engine.getBalance();
            const settleConfig = engine.getConfig();
            const processed = engine.processResult(profit, settleConfig, engine.getSession(), settleBalance);
            const newSession = processed.session;
            newSession.isWaitingForSettlement = false;
            engine.commitSession(newSession);
            record.profit = profit; // the REAL realized amount — never a 0.00 placeholder
            record.outcome = profit > 0 ? 'WIN' : 'LOSS';
            lastResult = { symbol, displayLabel: contract.displayLabel, outcome: record.outcome, profit };
            pauseAttempts = 0; // a full cycle completed — reset the backoff

            if (processed.shouldStop) {
                callbacks.notify(`Signal Seeker stopped — ${processed.stopReason}.`);
                callbacks.requestStop(processed.stopReason ?? 'risk limit');
                emit();
                return;
            }

            // 9. Apply the transition table EXACTLY ONCE (spec §4.2).
            const action = transitionSignalSeeker(phase, record.outcome!);
            record.advanced = action.advanceMarket;
            phase = action.nextPhase;
            if (action.advanceMarket) {
                const advanceError = await advanceToNextAvailable();
                if (!loopActive()) return;
                if (advanceError) {
                    emit();
                    pause(advanceError, myRun);
                    return;
                }
            } else if (!(await isMarketAvailable(currentSignalSeekerMarket(rotation!) ?? ''))) {
                // The same-market target vanished (rare): skip it without a
                // loss or phase change, exactly like the pre-purchase check.
                if (!loopActive()) return;
                const advanceError = await advanceToNextAvailable();
                if (!loopActive()) return;
                if (advanceError) {
                    emit();
                    pause(advanceError, myRun);
                    return;
                }
            }
            marketStatus = 'active_subscribed';
            ensureTickStream(currentSignalSeekerMarket(rotation!) ?? '');
            emit();
            // Loop continues — back-to-back as soon as permitted after
            // settlement (no artificial delay, one contract at a time).
        }
    };

    const rememberRecord = (record: SignalSeekerTradeRecord): void => {
        recent.unshift(record);
        if (recent.length > RECENT_LIMIT) recent.length = RECENT_LIMIT;
    };

    const describePurchasedContract = (
        contract: SignalSeekerContract,
        symbol: string,
        stake: number,
        unit: DurationUnit,
        duration: number
    ): string =>
        `${contract.displayLabel} — final digit ${contract.contractType === 'DIGITOVER' ? 'above' : 'below'} ${contract.barrier} on ${symbol}, ${duration}${unit} @ ${stake.toFixed(2)} ${engine.getCurrency()}`;

    const buildFallbackSettled = (purchase: DigitContractPurchaseResult, profit: number): Record<string, unknown> => ({
        contract_id: purchase.contract_id,
        id: purchase.contract_id,
        buy_price: purchase.buy_price,
        payout: purchase.payout,
        profit,
        is_sold: true,
        is_completed: true,
    });

    // ── Public controls ──
    const start = (): void => {
        if (destroyed || active) return;
        // A start with NO live settlement tracking must never inherit a
        // stale isWaitingForSettlement lock (left by a destroyed run or a
        // killed connection) — it would silently block every purchase and
        // look "running" while never trading (spec §4). When a settlement
        // IS still being tracked (stop→restart while a contract was open),
        // the lock stays: the serialization guard holds the new loop until
        // that settlement resolves — never an overlapping purchase.
        if (engine.getSession().isWaitingForSettlement && settlementUnsubs.size === 0 && !waitingForSettlement) {
            engine.commitSession({ ...engine.getSession(), isWaitingForSettlement: false });
        }
        runId += 1;
        active = true;
        emit();
        void runLoop();
    };

    const stop = (): void => {
        // Stop prevents every NEW purchase promptly; an owned open contract
        // keeps its settlement subscription (self-completes, no next buy).
        active = false;
        if (pauseTimer) {
            clearTimeout(pauseTimer);
            pauseTimer = null;
        }
        pausedReason = null;
        qualificationState = null;
        lastEmittedQualification = '';
        gateScanStage = null;
        gateScanCount = 0;
        closeOwnedStreams();
        marketStatus = 'queued';
        emit();
    };

    const destroy = (): void => {
        stop();
        destroyed = true;
        settlementUnsubs.forEach(unsubscribe => unsubscribe());
        settlementUnsubs.clear();
    };

    return { id, start, stop, destroy, getSnapshot: buildSnapshot };
};
