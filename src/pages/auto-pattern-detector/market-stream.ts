import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { getLastDigitForSymbol } from '../digit-trading-lab/digit-trading-engine';
import type { APDTick, DerivApi } from './apd-runtime';

/** Minimum spacing between governed socket operations (document S1). */
export const SOCKET_OP_SPACING_MS = 250;
/** Raw ticks buffered per symbol while pip sizes are unknown (document S3). */
const PIP_BUFFER_CAP = 200;
/** How often the pip-size flush watcher re-checks while buffers exist. */
const PIP_FLUSH_POLL_MS = 500;
/**
 * Safety window after a socket close: standalone resubscribes stay held for
 * at most this long even if nobody calls endReconnect() (document S4).
 */
const RECONNECT_HOLD_TIMEOUT_MS = 10_000;

interface StreamEntry {
    id: string | null;
    /** A subscribe request is in flight — further requests are suppressed. */
    pending: boolean;
    /** Bumped on every dispatch so superseded responses are discarded safely. */
    generation: number;
    listeners: Set<(tick: APDTick) => void>;
    /** Raw ticks held while this symbol's pip size is still unknown (S3). */
    pipBuffer: Array<{ epoch: number; quote: number }> | null;
}

/**
 * Standalone shared market-stream manager (continuous learning while the APD
 * trading session is stopped), implemented over the application's existing
 * WebSocket.
 *
 * Stabilization law (work orders S1–S4):
 *  - exactly ONE server subscription per symbol at any moment;
 *  - every subscribe/forget is executed through a serialized FIFO queue with
 *    minimum spacing — reconnect storms cannot burst requests;
 *  - subscribe requests are idempotent and race-safe: a superseded response's
 *    subscription id is forgotten immediately and never overwrites state;
 *  - multi-listener fan-out: any number of analytical consumers observe a
 *    symbol through that single subscription; release is IDENTITY-BASED and
 *    the last listener out tears the feed down;
 *  - digits are derived only once the symbol's pip size is known — unknown
 *    pip sizes buffer raw ticks (bounded) and flush them, in order, on load,
 *    so wrong-precision digits can never reach an analytical worker;
 *  - after a socket close, resubscribes hold (beginReconnect) until trading
 *    has re-warmed or a safety timeout elapses (endReconnect).
 */
export const createMarketStreamManager = (options?: { spacingMs?: number }) => {
    const spacingMs = options?.spacingMs ?? SOCKET_OP_SPACING_MS;
    const subscriptions = new Map<string, StreamEntry>();
    let messageHandler: ((message: unknown) => void) | null = null;
    let openHandler: (() => void) | null = null;
    let closeHandler: (() => void) | null = null;

    // ── S1: governed operation queue ──
    const opQueue: Array<() => void> = [];
    let opInFlight = false;

    const drainQueue = (): void => {
        if (opInFlight || reconnectHold) return;
        const operation = opQueue.shift();
        if (!operation) return;
        opInFlight = true;
        try {
            operation();
        } catch {
            /* a failed socket op must never break the queue */
        }
        setTimeout(() => {
            opInFlight = false;
            drainQueue();
        }, spacingMs);
    };

    const enqueueSocketOp = (operation: () => void): void => {
        opQueue.push(operation);
        drainQueue();
    };

    // ── S4: reconnect coordination ──
    let reconnectHold = false;
    let reconnectSafetyTimer: ReturnType<typeof setTimeout> | null = null;

    const beginReconnect = (): void => {
        reconnectHold = true;
        if (reconnectSafetyTimer) clearTimeout(reconnectSafetyTimer);
        // Safety net: even if nobody announces warm-up completion, resume the
        // governed queue so standalone learning can never stall forever.
        reconnectSafetyTimer = setTimeout(() => {
            reconnectSafetyTimer = null;
            endReconnect();
        }, RECONNECT_HOLD_TIMEOUT_MS);
    };

    const endReconnect = (): void => {
        if (reconnectSafetyTimer) {
            clearTimeout(reconnectSafetyTimer);
            reconnectSafetyTimer = null;
        }
        if (!reconnectHold) return;
        reconnectHold = false;
        drainQueue();
    };

    // ── S3: pip-size gate ──
    const pipSizes = (): Record<string, number> | undefined =>
        (api_base as unknown as { pip_sizes?: Record<string, number> }).pip_sizes;
    const pipKnown = (symbol: string): boolean => {
        const sizes = pipSizes();
        return Boolean(sizes && Object.prototype.hasOwnProperty.call(sizes, symbol));
    };

    let pipFlushTimer: ReturnType<typeof setInterval> | null = null;

    const dispatchTick = (symbol: string, tick: APDTick): void => {
        subscriptions.get(symbol)?.listeners.forEach(listener => {
            try {
                listener(tick);
            } catch {
                /* one failing consumer never starves the others */
            }
        });
    };

    const ensurePipFlushWatcher = (): void => {
        if (pipFlushTimer) return;
        pipFlushTimer = setInterval(() => {
            let bufferedAny = false;
            subscriptions.forEach((entry, symbol) => {
                if (!entry.pipBuffer?.length) return;
                if (!pipKnown(symbol)) {
                    bufferedAny = true;
                    return;
                }
                const buffered = entry.pipBuffer;
                entry.pipBuffer = null;
                buffered.forEach(raw => {
                    const digit = getLastDigitForSymbol(raw.quote, symbol);
                    if (digit === null || !Number.isFinite(raw.epoch)) return;
                    dispatchTick(symbol, { epoch: raw.epoch, price: raw.quote, digit });
                });
            });
            if (!bufferedAny) {
                clearInterval(pipFlushTimer);
                pipFlushTimer = null;
            }
        }, PIP_FLUSH_POLL_MS);
    };

    const handleParsedTick = (symbol: string, epoch: number, quote: number): void => {
        if (!pipKnown(symbol)) {
            // S3: never guess precision. Buffer raw data until pip sizes load.
            const entry = subscriptions.get(symbol);
            if (!entry) return;
            if (!entry.pipBuffer) entry.pipBuffer = [];
            entry.pipBuffer.push({ epoch, quote });
            while (entry.pipBuffer.length > PIP_BUFFER_CAP) entry.pipBuffer.shift();
            ensurePipFlushWatcher();
            return;
        }
        const digit = getLastDigitForSymbol(quote, symbol);
        if (digit === null || !Number.isFinite(epoch)) return;
        dispatchTick(symbol, { epoch, price: quote, digit });
    };

    // ── Socket plumbing ──

    const extract = (message: unknown): { symbol: string; epoch: number; quote: number } | null => {
        const data = (message as { data?: Record<string, unknown> })?.data ?? (message as Record<string, unknown>);
        if ((data as { msg_type?: string })?.msg_type !== 'tick') return null;
        const tick = data?.tick as { symbol?: string; epoch?: number | string; quote?: number | string } | undefined;
        if (!tick?.symbol) return null;
        return { symbol: tick.symbol, epoch: Number(tick.epoch), quote: Number(tick.quote) };
    };

    const subscribeInternal = (symbol: string): void => {
        const api = api_base.api as unknown as DerivApi | undefined;
        const entry = subscriptions.get(symbol);
        if (!entry || entry.pending || !api) return;
        entry.pending = true;
        const dispatchedGeneration = ++entry.generation;
        void Promise.resolve(api.send({ ticks: symbol, subscribe: 1 }))
            .then((response: unknown) => {
                // The symbol may have been released or superseded meanwhile.
                const current = subscriptions.get(symbol);
                if (!current || current.generation !== dispatchedGeneration) {
                    const subId = (response as { subscription?: { id?: string | number } })?.subscription?.id;
                    if (subId !== undefined) {
                        try {
                            void Promise.resolve(api.send({ forget: String(subId) }));
                        } catch {
                            /* best-effort orphan cleanup */
                        }
                    }
                    return;
                }
                current.pending = false;
                const subId = (response as { subscription?: { id?: string | number } })?.subscription?.id;
                current.id = subId !== undefined ? String(subId) : null;
            })
            .catch(() => {
                const current = subscriptions.get(symbol);
                if (current && current.generation === dispatchedGeneration) current.pending = false;
                /* bounded single attempt; reconnect handler retries */
            });
    };

    const ensureListener = () => {
        if (messageHandler) return;
        const api = api_base.api as unknown as DerivApi | undefined;
        messageHandler = message => {
            const parsed = extract(message);
            if (!parsed) return;
            const subscription = subscriptions.get(parsed.symbol);
            if (!subscription?.id || !subscription.listeners.size) return;
            handleParsedTick(parsed.symbol, parsed.epoch, parsed.quote);
        };
        api?.onMessage?.()?.subscribe(messageHandler as never);
        openHandler = () => {
            // S1: ONE governed task per managed symbol — never a burst.
            Array.from(subscriptions.keys()).forEach(symbol => {
                enqueueSocketOp(() => {
                    const entry = subscriptions.get(symbol);
                    if (!entry) return;
                    if (entry.id) {
                        try {
                            void Promise.resolve(api_base.api.send({ forget: entry.id }));
                        } catch {
                            /* best-effort */
                        }
                        entry.id = null;
                    }
                    subscribeInternal(symbol);
                });
            });
        };
        api?.connection?.addEventListener?.('open', openHandler as never);
        closeHandler = () => beginReconnect();
        api?.connection?.addEventListener?.('close', closeHandler as never);
    };

    return {
        /** Test/ops visibility: how many consumers share this symbol's feed. */
        listenerCount: (symbol: string): number => subscriptions.get(symbol)?.listeners.size ?? 0,
        /** Test/ops visibility: governed ops awaiting execution. */
        queuedOpCount: (): number => opQueue.length,
        /** Test/ops visibility: whether resubscribes are currently held. */
        isReconnectHold: (): boolean => reconnectHold,
        /** Test/ops visibility: whether the pip-flush watcher interval is armed. */
        isPipWatchActive: (): boolean => pipFlushTimer !== null,
        /** S4: called by the host when trading has finished re-warming. */
        endReconnect,
        /** S4: armed automatically on socket close; exposed for tests. */
        beginReconnect,
        subscribe: (symbol: string, onTick: (tick: APDTick) => void) => {
            let entry = subscriptions.get(symbol);
            if (entry) {
                // Socket already managed for this symbol — just attach.
                entry.listeners.add(onTick);
                return;
            }
            entry = {
                id: null,
                pending: false,
                generation: 0,
                listeners: new Set([onTick]),
                pipBuffer: pipKnown(symbol) ? null : [],
            };
            subscriptions.set(symbol, entry);
            ensureListener();
            enqueueSocketOp(() => subscribeInternal(symbol));
            if (entry.pipBuffer?.length === 0 && !pipKnown(symbol)) ensurePipFlushWatcher();
        },
        /**
         * Identity-based release (document S2): a consumer leaves with ONLY
         * its own listener; the feed stays live for everyone else and the
         * socket is torn down when the LAST listener departs.
         */
        unsubscribe: (symbol: string, onTick: (tick: APDTick) => void) => {
            const entry = subscriptions.get(symbol);
            if (!entry) return;
            entry.listeners.delete(onTick);
            if (entry.listeners.size) return;
            const teardown = () => {
                const current = subscriptions.get(symbol);
                if (!current || current.listeners.size) return; // re-subscribed meanwhile
                if (current.id) {
                    try {
                        void Promise.resolve(api_base.api.send({ forget: current.id }));
                    } catch {
                        /* best-effort */
                    }
                }
                subscriptions.delete(symbol);
            };
            enqueueSocketOp(teardown);
        },
    };
};

export type MarketStreamManager = ReturnType<typeof createMarketStreamManager>;
