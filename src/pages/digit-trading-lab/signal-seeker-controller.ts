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
    withSignalSeekerIndex,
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
    type SignalSeekerSeries,
    signalSeekerSeriesDefaults,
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
    | 'predictionBarriersB'
    | 'predictionSidesB'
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
    /** The recovery cycle's active series (dual-series spec §3) — null
     * only while a filter-ON fresh Stage 1 awaits its first qualifying
     * signal (§10). The series is locked for the whole cycle. */
    series: SignalSeekerSeries | null;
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
    // The recovery cycle's ACTIVE series (dual-series spec §3): chosen at
    // each fresh Stage 1 — randomly with the filter OFF (§8.1), or by the
    // first qualifying Stage-1 signal with the filter ON (§10) — and then
    // LOCKED for the whole cycle (never hopping mid-cycle).
    let series: SignalSeekerSeries | null = null;
    // §9 rotation record — the most recently successfully PURCHASED trade.
    // Reset only by a new run (§9.3: a run's first purchase is
    // unrestricted); never by settlement, win/loss, series change, stage
    // change or cycle completion.
    let lastPurchase: { market: string; direction: 'over' | 'under'; barrier: string; tradeId: string } | null = null;
    // §6.1 signal consumption — PER MARKET: the pointer pair that
    // triggered an execution on a market is identified by the monotonic
    // LIVE-tick counter (never reset by window reseeds, so a reseeded
    // window can never mistake old data for the consumed event). A pair
    // whose last tick is still THAT event can never re-trigger; any later
    // tick forms a genuinely fresh pair.
    const consumedSignals = new Map<string, number>();
    let liveTickCount = 0;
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

    // ── Purchase-time barrier resolution (dual-series spec §2) ─────────
    // The stage identity is the PHASE — the transition table is keyed by
    // phase and NEVER compares barrier digits — while the side + digit are
    // read from the LATEST committed per-series settings on every call.
    // The purchase payload and the displayed contract therefore stay in
    // lockstep, and an edit can only influence future matching-stage
    // purchases (the open contract and its settlement record are already
    // fixed at buy time). Each series sanitizes against ITS OWN defaults.
    const seriesSettings = (config: SignalSeekerTradeConfig, activeSeries: SignalSeekerSeries) => {
        const defaults = signalSeekerSeriesDefaults(activeSeries);
        const sides = normalizeSignalSeekerPredictionSides(
            activeSeries === 'B' ? config?.predictionSidesB : config?.predictionSides,
            defaults.sides
        );
        const barriers = normalizeSignalSeekerPredictionBarriers(
            activeSeries === 'B' ? config?.predictionBarriersB : config?.predictionBarriers,
            sides,
            defaults.barriers
        );
        return { sides, barriers };
    };

    const contractForSeriesStage = (
        config: SignalSeekerTradeConfig,
        activeSeries: SignalSeekerSeries,
        currentPhase: SignalSeekerPhase
    ): SignalSeekerContract => {
        const stageKey = signalSeekerStageForPhase(currentPhase);
        const { sides, barriers } = seriesSettings(config, activeSeries);
        return signalSeekerContractForSide(sides[stageKey], barriers[stageKey]);
    };

    /** Fresh Stage 1 = a NEW recovery cycle (dual-series spec §3/§8.1/
     * §10): with the filter OFF the series is a fresh random selection
     * (the same series may legitimately repeat); with the filter ON it
     * stays unlocked (null) until the first qualifying Stage-1 signal
     * locks it. */
    const selectSeriesForFreshCycle = (filterOn: boolean): void => {
        series = filterOn ? null : Math.random() < 0.5 ? 'A' : 'B';
    };

    const buildSnapshot = (): SignalSeekerControllerSnapshot => {
        const markets = rotation?.markets ?? [];
        const currentIndex = rotation?.currentIndex ?? 0;
        // The displayed contract ALWAYS reflects the user's currently
        // committed per-series, per-stage prediction setting (dual-series
        // spec §2) — read live, never a hard-coded default. Null while a
        // filter-ON fresh Stage 1 has not yet locked its series.
        const contract = series ? contractForSeriesStage(engine.getConfig(), series, phase) : null;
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
            series,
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
                liveTickCount += 1; // monotonic — reseeds never rewind it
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
     * Re-sync the rotation to the CURRENT eligible selection (the user may
     * add or remove markets mid-run — dual-series spec §14.8 requires an
     * automatic resume when an alternative becomes eligible). The current
     * market keeps its position when still eligible; otherwise the first
     * eligible market takes over. Returns false when nothing is eligible.
     */
    const refreshRotationFromSelection = (): boolean => {
        const eligible = engine.getEligibleMarkets().map(entry => entry.symbol);
        if (!eligible.length) {
            rotation = null;
            return false;
        }
        const current = rotation ? currentSignalSeekerMarket(rotation) : null;
        const keepIndex = current ? eligible.indexOf(current) : -1;
        rotation = createSignalSeekerRotation(eligible);
        if (keepIndex >= 0) rotation = withSignalSeekerIndex(rotation, keepIndex);
        return true;
    };

    /**
     * Advance the rotation to the next AVAILABLE market (skipping
     * unavailable symbols without trades or losses — spec §5.2). Returns
     * null + reason when no distinct eligible market is available. The
     * user's CURRENT selection is re-synced before giving up, so a market
     * added mid-wait resumes the run automatically (§14.8).
     */
    const advanceToNextAvailable = async (): Promise<string | null> => {
        if (!rotation && !refreshRotationFromSelection()) return 'No eligible markets selected';
        const seek = async (source: SignalSeekerRotation): Promise<string | null> => {
            for (let step = 1; step <= source.markets.length; step += 1) {
                const index = (source.currentIndex + step) % source.markets.length;
                if (index === source.currentIndex) break; // only one market exists
                if (await isMarketAvailable(source.markets[index])) {
                    rotation = { ...source, currentIndex: index };
                    return null;
                }
            }
            return source.markets.length > 1
                ? 'No next eligible market: all other selected markets are unavailable'
                : 'No next eligible market: only one market is selected';
        };
        const first = await seek(rotation!);
        if (first === null) return null;
        // The selection may have changed since the rotation was built —
        // re-sync once and retry before pausing (§14.8). When nothing
        // changed the retry is cheap (availability is cached) and returns
        // the same explicit reason.
        if (!refreshRotationFromSelection() || !rotation) return 'No eligible markets selected';
        return seek(rotation!);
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

            // Purchase-time contract resolution (dual-series spec §2): the
            // stage comes from the state machine; the side + digit are read
            // from the LATEST committed settings of the ACTIVE series —
            // never a stale closure or default. At a fresh Stage 1 with the
            // filter ON the series is not locked yet (null): the gate below
            // assesses BOTH series' Stage 1 contracts and the first ready
            // signal locks the series for the whole recovery cycle (§10).
            let contract: SignalSeekerContract | null = series ? contractForSeriesStage(config, series, phase) : null;

            // 4.5 Market Qualification Filter (master spec §2 + dual-series
            //     spec §5–§7, §9–§10): with the filter ON, the ACTUAL
            //     market intended for this purchase must qualify on ITS
            //     OWN analysis-window percentages (§5 — every required
            //     digit <= 9.8% inclusive, never averaged) — and for the
            //     SIGNAL-SEEKING stages (1 and 3) ALSO on the contract's
            //     required consecutive digit transition (§6). The
            //     IMMEDIATE RECOVERY stages (2 and 4) execute the moment
            //     percentages qualify — no pointer requirement (§7). Each
            //     candidate is also checked against the §9 rotation
            //     record: the same market may serve the OPPOSITE direction
            //     only, and a consumed pointer pair can never re-trigger
            //     (§6.1). When the current market fails, the rotation
            //     searches the user's other selected markets — never
            //     executing blind. With the filter OFF this block is
            //     skipped entirely.
            qualificationState = null;
            if (config.marketQualificationFilter) {
                const executionMode = SIGNAL_SEEKER_STAGE_EXECUTION[signalSeekerStageForPhase(phase)];
                const sampleSize = filterDigits.length;
                const requiredSample = Math.max(1, Math.round(engine.getTickWindow() || 1000));
                const percentages = filterCounts.map(count => (sampleSize > 0 ? (count * 100) / sampleSize : 0));
                const candidates: { seriesOf: SignalSeekerSeries; contractOf: SignalSeekerContract }[] =
                    series !== null
                        ? [{ seriesOf: series, contractOf: contract! }]
                        : (['A', 'B'] as SignalSeekerSeries[]).map(seriesOf => ({
                              seriesOf,
                              contractOf: contractForSeriesStage(config, seriesOf, phase),
                          }));
                let ready: { seriesOf: SignalSeekerSeries; contractOf: SignalSeekerContract } | null = null;
                let blockedState: SignalSeekerQualification | null = null;
                let waitingState: SignalSeekerQualification | null = null;
                for (const candidate of candidates) {
                    const evaluation = evaluateSignalSeekerQualification(
                        candidate.contractOf.contractType === 'DIGITUNDER' ? 'under' : 'over',
                        Number(candidate.contractOf.barrier),
                        percentages,
                        sampleSize,
                        requiredSample,
                        prevDigit,
                        lastDigit,
                        executionMode
                    );
                    if (evaluation.state !== 'ready') {
                        if (evaluation.state === 'blocked' && !blockedState) blockedState = evaluation;
                        if (evaluation.state === 'waiting' && !waitingState) waitingState = evaluation;
                        continue;
                    }
                    // §6.1: each pointer pair can trigger at most ONE
                    // purchase — after any execution a fresh, LATER pair is
                    // required (never a previously consumed event).
                    if (
                        executionMode === 'signal' &&
                        consumedSignals.has(symbol) &&
                        consumedSignals.get(symbol) === liveTickCount
                    ) {
                        if (!waitingState)
                            waitingState = { state: 'waiting', reason: 'Waiting for a fresh breakout pair' };
                        continue;
                    }
                    // §9.1: the same market may serve the OPPOSITE
                    // direction only — same market + same direction as the
                    // last purchase is rejected even if the barrier differs.
                    const direction = candidate.contractOf.contractType === 'DIGITUNDER' ? 'under' : 'over';
                    if (lastPurchase && lastPurchase.market === symbol && lastPurchase.direction === direction) {
                        if (!blockedState)
                            blockedState = {
                                state: 'blocked',
                                reason: 'Same market and direction as the last purchase',
                            };
                        continue;
                    }
                    // The first ready signal wins — deterministic Series A
                    // priority at a fresh Stage 1 (§10).
                    ready = candidate;
                    break;
                }
                if (!ready) {
                    qualificationState = blockedState ?? waitingState ?? { state: 'waiting', reason: 'Waiting' };
                    if (qualificationState.state === 'blocked') {
                        // This market fails THIS stage's requirements —
                        // search the user's other selected markets (one
                        // advance per pass, one full cycle per stage, then
                        // a periodic rescan so data stays current).
                        // Waiting states stay put: the window is still
                        // seeding, or a signal stage is already watching a
                        // qualified market's pointer.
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
                // A candidate is ready — lock its series (a no-op once the
                // series is already locked mid-cycle) and execute it.
                series = ready.seriesOf;
                contract = ready.contractOf;
                gateScanStage = null;
                gateScanCount = 0;
                qualificationState = { state: 'ready', reason: '' };
            }
            if (!contract) {
                // Unreachable: the filter-OFF path always has a locked
                // series and the filter-ON path locks one before falling
                // through. Kept total for the type system.
                pause('No active series contract — retrying', myRun);
                return;
            }

            // 4.6 §9 rotation — enforced at PURCHASE TIME so every path
            // (fresh passes, post-settlement, pause retries) obeys it:
            //   Filter OFF (§9.2): a purchase may never repeat the most
            //   recently purchased market — a single selected market waits
            //   running until another becomes eligible (§14.8).
            //   Filter ON (§9.1): the same market may serve the OPPOSITE
            //   direction only (the gate already skips blocked candidates).
            const purchaseDirection = contract.contractType === 'DIGITUNDER' ? 'under' : 'over';
            const rotationBlocked =
                lastPurchase !== null &&
                symbol === lastPurchase.market &&
                (!config.marketQualificationFilter || purchaseDirection === lastPurchase.direction);
            if (rotationBlocked) {
                const skipReason = await advanceToNextAvailable();
                if (!loopActive()) return;
                if (skipReason) {
                    pause(skipReason, myRun);
                    return;
                }
                ensureTickStream(currentSignalSeekerMarket(rotation!) ?? '');
                emit();
                continue; // re-enter on the new market — full safeguards re-run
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
                    rememberPurchaseRecord(symbol, contract, result.contract_id);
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
            rememberPurchaseRecord(symbol, contract, result.contract_id);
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
            phase = action.nextPhase;
            // A fresh Stage 1 is a NEW recovery cycle (dual-series spec
            // §3): pick the series per mode — filter OFF: a fresh random
            // selection each cycle (the same series may legitimately
            // repeat, §8.1/§14.6); filter ON: unlocked until the first
            // qualifying Stage-1 signal locks it (§10).
            if (phase === SIGNAL_SEEKER_INITIAL_PHASE) {
                selectSeriesForFreshCycle(settleConfig.marketQualificationFilter);
            }
            // §9 rotation — the IMMEDIATE next purchase is evaluated
            // against the last-purchase record (never reset by settlement,
            // win/loss, series change, stage change or cycle completion):
            //   Filter OFF (§9.2): EVERY consecutive trade needs a
            //   DIFFERENT market — even when the direction or barrier
            //   switches; a single selected market waits running.
            //   Filter ON (§9.1): the same market may serve the OPPOSITE
            //   direction only; the same direction moves on even if the
            //   barrier differs.
            const nextStageSides = series ? seriesSettings(settleConfig, series).sides : null;
            const nextDirection = nextStageSides ? nextStageSides[signalSeekerStageForPhase(phase)] : null;
            const intendedMarket = currentSignalSeekerMarket(rotation!) ?? '';
            const rotationForcesMove =
                lastPurchase !== null &&
                (settleConfig.marketQualificationFilter
                    ? !action.advanceMarket &&
                      intendedMarket === lastPurchase.market &&
                      nextDirection === lastPurchase.direction
                    : true);
            const marketMoved = action.advanceMarket || (!action.advanceMarket && rotationForcesMove);
            record.advanced = marketMoved;
            if (marketMoved) {
                const advanceError = await advanceToNextAvailable();
                if (!loopActive()) return;
                if (advanceError) {
                    emit();
                    pause(advanceError, myRun);
                    return;
                }
            } else if (!(await isMarketAvailable(intendedMarket))) {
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

    /** §9.3 + §6.1 — remember a broker-ACCEPTED purchase: the rotation
     * record (the most recent successful purchase, evaluated by the
     * IMMEDIATE next purchase) and the consumed pointer pair (that exact
     * pair can never trigger another entry). */
    const rememberPurchaseRecord = (
        purchasedSymbol: string,
        purchased: SignalSeekerContract,
        contractId: string
    ): void => {
        lastPurchase = {
            market: purchasedSymbol,
            direction: purchased.contractType === 'DIGITUNDER' ? 'under' : 'over',
            barrier: purchased.barrier,
            tradeId: contractId,
        };
        consumedSignals.set(purchasedSymbol, liveTickCount);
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
        // §9.3 — a run's FIRST purchase carries no previous-market
        // restriction: the rotation record is scoped to the run.
        lastPurchase = null;
        selectSeriesForFreshCycle(engine.getConfig().marketQualificationFilter);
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
