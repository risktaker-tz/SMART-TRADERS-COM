import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { getLastDigitForSymbol } from '../digit-trading-lab/digit-trading-engine';
import type { APDTick, DerivApi } from './apd-runtime';
import { globalSocketScheduler, SOCKET_OP_SPACING_MS } from './socket-scheduler';

/** Raw ticks buffered per symbol while pip sizes are unknown (document S3). */
const PIP_BUFFER_CAP = 200;
/** How often the pip-size flush watcher re-checks while buffers exist. */
const PIP_FLUSH_POLL_MS = 500;
/**
 * Safety window after a socket close: standalone resubscribes stay held for
 * at most this long even if nobody calls endReconnect() (document S4).
 * Shortened from the original 10 s: trading reconnects are released early
 * by the host effect anyway, and idle learning should not starve.
 */
export const RECONNECT_HOLD_TIMEOUT_MS = 4_000;

interface StreamEntry {
    id: string | null;
    /** A subscribe request is in flight — further requests are suppressed. */
    pending: boolean;
    pendingRequest: Promise<void> | null;
    /** Bumped on every dispatch so superseded responses are discarded safely. */
    generation: number;
    listeners: Set<(tick: APDTick) => void>;
    /** Raw ticks held while this symbol's pip size is still unknown (S3). */
    pipBuffer: Array<{ epoch: number; quote: number }> | null;
    /** One-shot pip fallback requested for this symbol. */
    pipFallbackRequested: boolean;
}

export interface MarketStreamManagerOptions {
    /**
     * Bounded pip fallback (P4): invoked once per symbol when buffering
     * starts. The host wires this to the existing cached active-symbols
     * refresher — never a new request pattern.
     */
    ensurePipSizes?: () => void;
}

/**
 * Standalone shared market-stream manager (continuous learning while the APD
 * trading session is stopped), implemented over the application's existing
 * WebSocket.
 *
 * Stabilization law:
 *  - exactly ONE server subscription per symbol at any moment;
 *  - every subscribe/forget is dispatched through the GLOBAL governed
 *    scheduler (socket-scheduler.ts) shared with the APD runtime's own warm
 *    traffic — no layer can burst the connection;
 *  - subscribe requests are idempotent and race-safe (pending + generation);
 *  - multi-listener fan-out; release is IDENTITY-BASED; last out tears down;
 *  - digits derive only under known pip size (buffered otherwise);
 *  - after a socket close, standalone ops hold until the host releases or
 *    the safety timeout elapses.
 */
export const createMarketStreamManager = (options: MarketStreamManagerOptions = {}) => {
    const subscriptions = new Map<string, StreamEntry>();
    let nextGeneration = 0;
    let messageHandler: ((message: unknown) => void) | null = null;
    let openHandler: (() => void) | null = null;
    let closeHandler: (() => void) | null = null;

    // ── S4/P2: reconnect coordination (hold gates ONLY standalone ops) ──
    let reconnectSafetyTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectHoldActive = false;

    const beginReconnect = (): void => {
        globalSocketScheduler.noteSocketClose();
        globalSocketScheduler.setStandaloneHold(true);
        reconnectHoldActive = true;
        if (reconnectSafetyTimer) clearTimeout(reconnectSafetyTimer);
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
        reconnectHoldActive = false;
        globalSocketScheduler.setStandaloneHold(false);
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
            const entry = subscriptions.get(symbol);
            if (!entry) return;
            if (!entry.pipBuffer) entry.pipBuffer = [];
            entry.pipBuffer.push({ epoch, quote });
            while (entry.pipBuffer.length > PIP_BUFFER_CAP) entry.pipBuffer.shift();
            if (!entry.pipFallbackRequested) {
                entry.pipFallbackRequested = true;
                try {
                    options.ensurePipSizes?.();
                } catch {
                    /* fallback is best-effort; watcher keeps buffering regardless */
                }
            }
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

    const sendForget = (subscriptionId: string): void => {
        try {
            void Promise.resolve(api_base.api.send({ forget: subscriptionId }));
        } catch {
            /* best-effort */
        }
    };

    const subscribeInternal = (symbol: string): void => {
        const api = api_base.api as unknown as DerivApi | undefined;
        const entry = subscriptions.get(symbol);
        if (!entry || entry.pending || !api) return;
        entry.pending = true;
        const dispatchedGeneration = ++nextGeneration;
        entry.generation = dispatchedGeneration;
        const pendingRequest = Promise.resolve(api.send({ ticks: symbol, subscribe: 1 }))
            .then((response: unknown) => {
                const current = subscriptions.get(symbol);
                if (!current || current.generation !== dispatchedGeneration) {
                    const subId = (response as { subscription?: { id?: string | number } })?.subscription?.id;
                    if (subId !== undefined) sendForget(String(subId));
                    return;
                }
                current.pending = false;
                current.pendingRequest = null;
                const subId = (response as { subscription?: { id?: string | number } })?.subscription?.id;
                current.id = subId !== undefined ? String(subId) : null;
            })
            .catch(() => {
                const current = subscriptions.get(symbol);
                if (current && current.generation === dispatchedGeneration) {
                    current.pending = false;
                    current.pendingRequest = null;
                }
            });
        entry.pendingRequest = pendingRequest;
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
            // ONE governed task per managed symbol — never a burst.
            Array.from(subscriptions.keys()).forEach(symbol => {
                globalSocketScheduler.enqueueStandalone(() => {
                    const entry = subscriptions.get(symbol);
                    if (!entry) return;
                    if (entry.id) {
                        sendForget(entry.id);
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
        queuedOpCount: (): number => globalSocketScheduler.pendingCount(),
        /** Test/ops visibility: whether resubscribes are currently held. */
        isReconnectHold: (): boolean => reconnectHoldActive,
        isPipWatchActive: (): boolean => pipFlushTimer !== null,
        endReconnect,
        beginReconnect,
        subscribe: (symbol: string, onTick: (tick: APDTick) => void) => {
            let entry = subscriptions.get(symbol);
            if (entry) {
                entry.listeners.add(onTick);
                return;
            }
            entry = {
                id: null,
                pending: false,
                pendingRequest: null,
                generation: 0,
                listeners: new Set([onTick]),
                pipBuffer: pipKnown(symbol) ? null : [],
                pipFallbackRequested: false,
            };
            subscriptions.set(symbol, entry);
            ensureListener();
            globalSocketScheduler.enqueueStandalone(() => subscribeInternal(symbol));
            if (!pipKnown(symbol)) ensurePipFlushWatcher();
        },
        unsubscribe: (symbol: string, onTick: (tick: APDTick) => void) => {
            const entry = subscriptions.get(symbol);
            if (!entry) return;
            entry.listeners.delete(onTick);
            if (entry.listeners.size) return;
            globalSocketScheduler.enqueueStandalone(() => {
                const current = subscriptions.get(symbol);
                if (!current || current.listeners.size) return; // re-subscribed meanwhile
                if (current.id) sendForget(current.id);
                subscriptions.delete(symbol);
            });
        },
        unsubscribeForRuntime: async (symbol: string, onTick: (tick: APDTick) => void): Promise<void> => {
            const entry = subscriptions.get(symbol);
            if (!entry) return;
            entry.listeners.delete(onTick);
            if (entry.listeners.size) return;

            // Runtime ownership is authoritative. Invalidate and detach the
            // standalone entry immediately so an old in-flight subscribe can
            // never hold APD startup or attach itself to a later entry.
            entry.generation = ++nextGeneration;
            const subscriptionId = entry.id;
            entry.id = null;
            subscriptions.delete(symbol);

            await globalSocketScheduler.enqueuePriority(async () => {
                if (!subscriptionId) return;
                // Runtime hand-off only needs the forget request dispatched
                // before the APD becomes stream owner. Waiting for a remote
                // acknowledgement can deadlock startup on a slow socket.
                sendForget(subscriptionId);
            });
        },
    };
};

export type MarketStreamManager = ReturnType<typeof createMarketStreamManager>;
export { SOCKET_OP_SPACING_MS };
