/**
 * Tick-stream stabilization gates (work orders S1–S4 / tests T1–T5):
 * governed socket ops, race-safe idempotent subscribe, identity-based
 * release, pip-size safety, reconnect hold.
 *
 * The api_base mock is created once; every test CLEARS its captured state
 * (sends/listener registries) so manager closures never see stale entries,
 * while each manager instance keeps its own isolated subscription map.
 */
import { getLastDigitForSymbol } from '../../digit-trading-lab/digit-trading-engine';
import { createMarketStreamManager, SOCKET_OP_SPACING_MS } from '../market-stream';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => {
    const sends = [];
    const messageListeners = new Set();
    const openListeners = new Set();
    const closeListeners = new Set();
    const api_base = {
        api: {
            send: jest.fn(request => new Promise(resolve => {
                sends.push({ request, resolve });
            })),
            onMessage: () => ({
                subscribe: cb => {
                    messageListeners.add(cb);
                    return { unsubscribe: () => messageListeners.delete(cb) };
                },
            }),
            connection: {
                addEventListener: (event, cb) => {
                    if (event === 'open') openListeners.add(cb);
                    if (event === 'close') closeListeners.add(cb);
                },
                removeEventListener: () => undefined,
            },
        },
        pip_sizes: {},
    };
    return { api_base, __test: { sends, messageListeners, openListeners, closeListeners } };
});

import * as apiModule from '@/external/bot-skeleton/services/api/api-base';

const testHarness = (apiModule as unknown as {
    __test: {
        sends: Array<{ request: Record<string, unknown>; resolve: (v: unknown) => void }>;
        messageListeners: Set<(m: unknown) => void>;
        openListeners: Set<() => void>;
        closeListeners: Set<() => void>;
    };
}).__test;

const apiBase = (apiModule as unknown as {
    api_base: { pip_sizes: Record<string, number> };
}).api_base;

let idSeq = 0;

const flushMicrotasks = async (): Promise<void> => {
    for (let hop = 0; hop < 4; hop += 1) await Promise.resolve();
};

/** Resolve every outstanding tick-subscribe with a unique id, then flush. */
const settle = async (): Promise<void> => {
    testHarness.sends.forEach(entry => {
        if ('ticks' in entry.request && !(entry.request as { __done?: boolean }).__done) {
            (entry.request as { __done: boolean }).__done = true;
            idSeq += 1;
            entry.resolve({ subscription: { id: `sub-${idSeq}` } });
        }
    });
    await flushMicrotasks();
};

const tickSendCount = (): number => testHarness.sends.filter(entry => 'ticks' in entry.request).length;
const forgetCount = (): number => testHarness.sends.filter(entry => 'forget' in entry.request).length;
const deliverTick = (symbol: string, quote: number, epoch: number): void => {
    testHarness.messageListeners.forEach(handler =>
        handler({ data: { msg_type: 'tick', tick: { symbol, quote, epoch } } })
    );
};

describe('Stabilization gates', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        testHarness.sends.length = 0;
        testHarness.messageListeners.clear();
        testHarness.openListeners.clear();
        testHarness.closeListeners.clear();
    });
    afterEach(() => jest.useRealTimers());

    // ── S2 ──

    it('S2: releasing consumer B removes ONLY B; A keeps receiving; last out tears down', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        const a = jest.fn();
        const b = jest.fn();

        manager.subscribe('R_10', a);
        manager.subscribe('R_10', b);
        await settle();

        expect(tickSendCount()).toBe(1); // ONE socket for two consumers

        manager.unsubscribe('R_10', b);
        jest.advanceTimersByTime(20);
        expect(manager.listenerCount('R_10')).toBe(1);
        expect(forgetCount()).toBe(0); // feed still needed

        deliverTick('R_10', 1044.44, 1000);
        expect(a).toHaveBeenCalledTimes(1);
        expect(b).not.toHaveBeenCalled();

        manager.unsubscribe('R_10', a);
        jest.advanceTimersByTime(20);
        await flushMicrotasks();
        expect(manager.listenerCount('R_10')).toBe(0);
        expect(forgetCount()).toBe(1); // last-out teardown
    });

    it('S2: AMI-style hand-off can never starve SI on a shared symbol (F2 regression)', async () => {
        apiBase.pip_sizes = { R_25: 3 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        const siListener = jest.fn();
        const amiListener = jest.fn();

        manager.subscribe('R_25', siListener); // SI enabled first
        manager.subscribe('R_25', amiListener);
        await settle();

        manager.unsubscribe('R_25', amiListener); // AMI passes its OWN handler
        jest.advanceTimersByTime(20);

        deliverTick('R_25', 2048.88, 1000);
        expect(siListener).toHaveBeenCalledTimes(1); // survives — no starvation
        expect(amiListener).not.toHaveBeenCalled();
    });

    // ── S1 ──

    it('T1 (S1): double-open cannot orphan or duplicate a subscription (PRODUCTION default 250 ms)', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        // DEFAULT options — this test runs the exact production spacing.
        const manager = createMarketStreamManager();
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await settle();
        const initialSubs = tickSendCount();
        expect(initialSubs).toBe(1);

        // Deriv's notorious double-emit of 'open'.
        testHarness.openListeners.forEach(cb => cb());
        testHarness.openListeners.forEach(cb => cb());

        let resubscribes = 0;
        for (let step = 0; step < 6 && resubscribes < 1; step += 1) {
            jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
            await settle();
            resubscribes = tickSendCount() - initialSubs;
        }

        expect(resubscribes).toBe(1); // exactly ONE resubscribe despite two opens
        expect(forgetCount()).toBeGreaterThanOrEqual(1); // stale id forgotten

        deliverTick('R_10', 1044.44, 2000);
        expect(listener).toHaveBeenCalledTimes(1); // exactly one live delivery
    });

    it('T2 (S1): 20-symbol reopen stays serialized at the PRODUCTION spacing — zero burst', async () => {
        apiBase.pip_sizes = Object.fromEntries(
            Array.from({ length: 20 }, (_, index) => [`SYM_${index}`, 2])
        );
        // DEFAULT options — production spacing constant under test.
        const manager = createMarketStreamManager();
        const symbols = Array.from({ length: 20 }, (_, index) => `SYM_${index}`);
        symbols.forEach(symbol => manager.subscribe(symbol, jest.fn()));
        for (let warm = 0; warm < 25 && tickSendCount() < 20; warm += 1) {
            jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
            await settle();
        }
        const initialSubs = tickSendCount();
        expect(initialSubs).toBe(20);

        testHarness.openListeners.forEach(cb => cb()); // ONE reopen event

        const stamps: number[] = [];
        let seenSends = tickSendCount();
        for (let step = 0; step < 25 && !(forgetCount() >= 20 && tickSendCount() - initialSubs >= 20); step += 1) {
            jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
            await flushMicrotasks();
            const nowSends = tickSendCount();
            for (let k = seenSends; k < nowSends; k += 1) stamps.push(Date.now());
            seenSends = nowSends;
            await settle();
        }
        await settle();

        expect(tickSendCount() - initialSubs).toBe(20); // all resubscribed once
        expect(forgetCount()).toBe(20); // every stale id forgotten exactly once (zero orphans)
        for (let index = 1; index < stamps.length; index += 1) {
            expect(stamps[index] - stamps[index - 1]).toBeGreaterThanOrEqual(SOCKET_OP_SPACING_MS);
        }
    });

    // ── S3 ──

    it('T4 (S3): unknown pip sizes buffer raw ticks; correct digits flow after load, in order', async () => {
        delete apiBase.pip_sizes.R_10; // precision unknown at feed start
        const manager = createMarketStreamManager({ spacingMs: 5 });
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await settle();

        deliverTick('R_10', 1044.446, 1000);
        deliverTick('R_10', 1044.457, 1001);
        expect(listener).not.toHaveBeenCalled(); // ZERO wrong digits reach workers

        apiBase.pip_sizes = { R_10: 2 }; // sizes arrive → watcher flushes
        jest.advanceTimersByTime(500);
        await flushMicrotasks();

        expect(listener).toHaveBeenCalledTimes(2);
        expect(listener.mock.calls[0][0]).toEqual({
            epoch: 1000,
            price: 1044.446,
            digit: getLastDigitForSymbol(1044.446, 'R_10'),
        });
        expect(listener.mock.calls[1][0].epoch).toBe(1001); // ordered

        // Live ticks flow immediately afterwards.
        deliverTick('R_10', 1044.469, 1002);
        expect(listener).toHaveBeenCalledTimes(3);
        expect(listener.mock.calls[2][0].digit).toBe(getLastDigitForSymbol(1044.469, 'R_10'));
    });

    // ── S4 ──

    it('T5 (S4): drop+open holds standalone resubscribes until endReconnect, then drains governed', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        manager.subscribe('R_10', jest.fn());
        await settle();
        const initialSubs = tickSendCount();

        testHarness.closeListeners.forEach(cb => cb());
        expect(manager.isReconnectHold()).toBe(true);
        testHarness.openListeners.forEach(cb => cb());

        jest.advanceTimersByTime(2000);
        expect(tickSendCount() - initialSubs).toBe(0); // HELD
        expect(manager.queuedOpCount()).toBeGreaterThan(0);

        manager.endReconnect();
        jest.advanceTimersByTime(10);
        await settle();
        expect(tickSendCount() - initialSubs).toBe(1); // drained after release
        expect(manager.isReconnectHold()).toBe(false);
    });

    it('S4: safety timeout releases the hold even without host cooperation', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        manager.subscribe('R_10', jest.fn());
        await settle();
        const initialSubs = tickSendCount();

        testHarness.closeListeners.forEach(cb => cb());
        testHarness.openListeners.forEach(cb => cb());
        jest.advanceTimersByTime(9000);
        expect(tickSendCount() - initialSubs).toBe(0); // still held at 9s

        jest.advanceTimersByTime(1500); // past the 10s safety window
        expect(manager.isReconnectHold()).toBe(false);
        jest.advanceTimersByTime(10);
        await settle();
        expect(tickSendCount() - initialSubs).toBe(1); // drained after release
    });

    it('S4: repeated close events cannot stack hold timers — one deterministic release', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        manager.subscribe('R_10', jest.fn());
        await settle();
        const initialSubs = tickSendCount();

        testHarness.closeListeners.forEach(cb => cb());
        jest.advanceTimersByTime(4000);
        testHarness.closeListeners.forEach(cb => cb()); // second close RE-ARMS the window
        jest.advanceTimersByTime(4000);
        // A stacked/first-close timer would have released by 8s if buggy.
        expect(manager.isReconnectHold()).toBe(true);

        harnessOpen(testHarness); // reopen while still held — must wait

        jest.advanceTimersByTime(6500); // past 10s measured from the SECOND close
        expect(manager.isReconnectHold()).toBe(false); // released exactly once
        jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
        await settle();
        expect(tickSendCount() - initialSubs).toBe(1); // single resubscribe, no storm
    });

    it('S2: THREE consumers on one symbol removed in non-registration order — only named listeners leave', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        const first = jest.fn();
        const second = jest.fn();
        const third = jest.fn();
        manager.subscribe('R_10', first);
        manager.subscribe('R_10', second);
        manager.subscribe('R_10', third);
        await settle();

        manager.unsubscribe('R_10', second); // middle out first
        deliverTick('R_10', 1000.11, 1);
        expect(first).toHaveBeenCalledTimes(1);
        expect(third).toHaveBeenCalledTimes(1);
        expect(second).not.toHaveBeenCalled();

        manager.unsubscribe('R_10', first); // oldest out
        deliverTick('R_10', 1000.12, 2);
        expect(third).toHaveBeenCalledTimes(2);
        expect(first).toHaveBeenCalledTimes(1);

        manager.unsubscribe('R_10', third); // last out → teardown
        jest.advanceTimersByTime(20);
        await flushMicrotasks();
        expect(forgetCount()).toBeGreaterThanOrEqual(1);
    });

    it('S1 race C: unsubscribe while subscribe pending — late response cannot resurrect', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: 5 });
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await flushMicrotasks(); // send dispatched but NOT resolved yet (pending)
        manager.unsubscribe('R_10', listener); // leaves while request in flight

        jest.advanceTimersByTime(20); // teardown forget executes
        await settle(); // LATE response for the original request arrives here

        expect(manager.listenerCount('R_10')).toBe(0);
        // Late response must NOT set a canonical id on a dead entry: the only
        // sends are the initial subscribe and exactly ONE teardown forget.
        expect(tickSendCount()).toBe(1);
        expect(forgetCount()).toBe(1);

        // Re-subscribing later starts clean with its own fresh subscription.
        manager.subscribe('R_10', listener);
        await settle();
        jest.advanceTimersByTime(20);
        deliverTick('R_10', 1044.44, 3000);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('S1 race E: disconnect + reconnect while a subscribe is pending stays deterministic', async () => {
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager({ spacingMs: SOCKET_OP_SPACING_MS });
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await flushMicrotasks(); // pending, unresolved

        harnessClose(testHarness); // drop mid-request → hold armed
        harnessOpen(testHarness); // reopen enqueues governed task (held)
        manager.endReconnect();
        await settle(); // original pending response resolves post-hold
        jest.advanceTimersByTime(SOCKET_OP_SPACING_MS * 2);
        await settle();

        deliverTick('R_10', 1044.44, 4000);
        expect(listener).toHaveBeenCalledTimes(1); // single live delivery
    });

    function harnessOpen(h: typeof testHarness): void {
        h.openListeners.forEach(cb => cb());
    }
    function harnessClose(h: typeof testHarness): void {
        h.closeListeners.forEach(cb => cb());
    }
});

describe('S3 watcher lifecycle', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('pip watcher arms on first unknown-pip tick, disarms after drain or symbol removal', async () => {
        delete apiBase.pip_sizes.R_10;
        const manager = createMarketStreamManager({ spacingMs: 5 });
        const listener = jest.fn();
        manager.subscribe('R_10', listener);
        await settle();

        deliverTick('R_10', 1044.446, 1000);
        expect(manager.isPipWatchActive()).toBe(true); // armed by buffered tick

        // Symbol removed while ticks still buffered → entry dies with buffer;
        // watcher disarms instead of polling forever.
        manager.unsubscribe('R_10', listener);
        jest.advanceTimersByTime(20);
        await flushMicrotasks();
        jest.advanceTimersByTime(500);
        await flushMicrotasks();
        expect(listener).not.toHaveBeenCalled();
        expect(manager.isPipWatchActive()).toBe(false);

        // Normal drain path also disarms.
        manager.subscribe('R_10', listener);
        await settle();
        deliverTick('R_10', 1044.447, 1100);
        expect(manager.isPipWatchActive()).toBe(true);
        apiBase.pip_sizes = { R_10: 2 };
        jest.advanceTimersByTime(500);
        await flushMicrotasks();
        expect(listener).toHaveBeenCalledTimes(1);
        jest.advanceTimersByTime(500);
        await flushMicrotasks();
        expect(manager.isPipWatchActive()).toBe(false);
    });
});
