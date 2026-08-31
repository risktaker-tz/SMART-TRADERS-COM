/**
 * Tick-stream stabilization gates (work orders S1–S4 + P1–P5):
 * governed GLOBAL socket ops (shared with the runtime), race-safe idempotent
 * subscribe, identity-based release, pip-size buffering + bounded fallback,
 * reconnect hold with shortened idle safety window.
 *
 * The api_base mock is created once; every test CLEARS its captured state.
 * Tests that need fast cycles lower the SHARED scheduler base spacing and
 * restore it afterwards; T1/T2 deliberately run at the untouched production
 * constant.
 */
import { getLastDigitForSymbol } from '../../digit-trading-lab/digit-trading-engine';
import { createMarketStreamManager, RECONNECT_HOLD_TIMEOUT_MS,SOCKET_OP_SPACING_MS } from '../market-stream';
import { globalSocketScheduler } from '../socket-scheduler';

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
        getActiveSymbols: jest.fn(async () => []),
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
    api_base: {
        pip_sizes: Record<string, number>;
        getActiveSymbols: jest.Mock;
    };
}).api_base;

let idSeq = 0;

const flushMicrotasks = async (): Promise<void> => {
    for (let hop = 0; hop < 4; hop += 1) await Promise.resolve();
};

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
        globalSocketScheduler.resetForTests();
        testHarness.sends.length = 0;
        testHarness.messageListeners.clear();
        testHarness.openListeners.clear();
        testHarness.closeListeners.clear();
    });
    afterEach(() => {
        globalSocketScheduler.configureBaseSpacingForTests(SOCKET_OP_SPACING_MS);
        globalSocketScheduler.setStandaloneHold(false);
        jest.useRealTimers();
    });

    // ── S2 ──

    it('S2: releasing consumer B removes ONLY B; A keeps receiving; last out tears down', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        const a = jest.fn();
        const b = jest.fn();

        manager.subscribe('R_10', a);
        manager.subscribe('R_10', b);
        await settle();

        expect(tickSendCount()).toBe(1); // ONE socket for two consumers

        manager.unsubscribe('R_10', b);
        jest.advanceTimersByTime(20);
        expect(manager.listenerCount('R_10')).toBe(1);
        expect(forgetCount()).toBe(0);

        deliverTick('R_10', 1044.44, 1000);
        expect(a).toHaveBeenCalledTimes(1);
        expect(b).not.toHaveBeenCalled();

        manager.unsubscribe('R_10', a);
        jest.advanceTimersByTime(20);
        await flushMicrotasks();
        expect(manager.listenerCount('R_10')).toBe(0);
        expect(forgetCount()).toBe(1);
    });

    it('S2: AMI-style hand-off can never starve SI on a shared symbol (F2 regression)', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_25: 3 };
        const manager = createMarketStreamManager();
        const siListener = jest.fn();
        const amiListener = jest.fn();

        manager.subscribe('R_25', siListener);
        manager.subscribe('R_25', amiListener);
        await settle();

        manager.unsubscribe('R_25', amiListener);
        jest.advanceTimersByTime(20);

        deliverTick('R_25', 2048.88, 1000);
        expect(siListener).toHaveBeenCalledTimes(1);
        expect(amiListener).not.toHaveBeenCalled();
    });

    it('S2: runtime hand-off waits for the final standalone subscription to be forgotten', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_50: 4 };
        const manager = createMarketStreamManager();
        const amiListener = jest.fn();
        const siListener = jest.fn();

        manager.subscribe('R_50', amiListener);
        manager.subscribe('R_50', siListener);
        await settle();
        expect(tickSendCount()).toBe(1);

        await manager.unsubscribeForRuntime('R_50', amiListener);
        expect(forgetCount()).toBe(0);

        const finalHandoff = manager.unsubscribeForRuntime('R_50', siListener);
        jest.advanceTimersByTime(10);
        await finalHandoff;

        expect(manager.listenerCount('R_50')).toBe(0);
        expect(forgetCount()).toBe(1);
    });

    it('S2: runtime hand-off cannot be blocked by an unresolved standalone subscribe', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_75: 4 };
        const manager = createMarketStreamManager();
        const listener = jest.fn();

        manager.subscribe('R_75', listener);
        jest.advanceTimersByTime(10);
        await flushMicrotasks();
        expect(tickSendCount()).toBe(1);

        const handoff = manager.unsubscribeForRuntime('R_75', listener);
        jest.advanceTimersByTime(10);
        await expect(handoff).resolves.toBeUndefined();
        expect(manager.listenerCount('R_75')).toBe(0);

        // A later standalone consumer receives a distinct generation. The
        // old response is forgotten instead of attaching to the new entry.
        const replacement = jest.fn();
        manager.subscribe('R_75', replacement);
        jest.advanceTimersByTime(10);
        await flushMicrotasks();
        expect(tickSendCount()).toBe(2);

        const first = testHarness.sends.find(entry => 'ticks' in entry.request);
        first?.resolve({ subscription: { id: 'stale-subscription' } });
        await flushMicrotasks();
        expect(forgetCount()).toBe(1);
        expect(manager.listenerCount('R_75')).toBe(1);
    });

    // ── S1 / P1 / P2 ──

    it('T1 (S1): double-open cannot orphan or duplicate a subscription (production 250 ms)', async () => {
        // Deliberately NO base override — production constant under test.
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await settle();
        const initialSubs = tickSendCount();
        expect(initialSubs).toBe(1);

        testHarness.openListeners.forEach(cb => cb());
        testHarness.openListeners.forEach(cb => cb());

        let resubscribes = 0;
        for (let step = 0; step < 6 && resubscribes < 1; step += 1) {
            jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
            await settle();
            resubscribes = tickSendCount() - initialSubs;
        }

        expect(resubscribes).toBe(1);
        expect(forgetCount()).toBeGreaterThanOrEqual(1);

        deliverTick('R_10', 1044.44, 2000);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('T2/P2 (S1): 20-symbol reopen stays serialized at production spacing; chaos escalates on closes', async () => {
        apiBase.pip_sizes = Object.fromEntries(
            Array.from({ length: 20 }, (_, index) => [`SYM_${index}`, 2])
        );
        const manager = createMarketStreamManager();
        const symbols = Array.from({ length: 20 }, (_, index) => `SYM_${index}`);
        symbols.forEach(symbol => manager.subscribe(symbol, jest.fn()));
        for (let warm = 0; warm < 25 && tickSendCount() < 20; warm += 1) {
            jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
            await settle();
        }
        const initialSubs = tickSendCount();
        expect(initialSubs).toBe(20);

        // Three closes spaced beyond the dedupe window inside the chaos
        // window ⇒ backoff ×4.
        harnessClose();
        jest.advanceTimersByTime(60);
        harnessClose();
        jest.advanceTimersByTime(60);
        harnessClose();
        expect(globalSocketScheduler.chaosFactorNow()).toBe(4);

        testHarness.openListeners.forEach(cb => cb()); // ONE reopen event

        const stamps: number[] = [];
        let seenSends = tickSendCount();
        for (let step = 0; step < 120 && !(forgetCount() >= 20 && tickSendCount() - initialSubs >= 20); step += 1) {
            jest.advanceTimersByTime(SOCKET_OP_SPACING_MS);
            await flushMicrotasks();
            const nowSends = tickSendCount();
            for (let k = seenSends; k < nowSends; k += 1) stamps.push(Date.now());
            seenSends = nowSends;
            await settle();
        }
        await settle();

        expect(tickSendCount() - initialSubs).toBe(20);
        expect(forgetCount()).toBe(20); // zero orphans
        // Spacing ≥ production base × current chaos factor — the loop breaker.
        const expectedGap = SOCKET_OP_SPACING_MS * globalSocketScheduler.chaosFactorNow();
        for (let index = 1; index < stamps.length; index += 1) {
            expect(stamps[index] - stamps[index - 1]).toBeGreaterThanOrEqual(expectedGap);
        }
    });

    // ── S2 three-consumer ──

    it('S2: THREE consumers removed in non-registration order — only named listeners leave', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        const first = jest.fn();
        const second = jest.fn();
        const third = jest.fn();
        manager.subscribe('R_10', first);
        manager.subscribe('R_10', second);
        manager.subscribe('R_10', third);
        await settle();

        manager.unsubscribe('R_10', second);
        deliverTick('R_10', 1000.11, 1);
        expect(first).toHaveBeenCalledTimes(1);
        expect(third).toHaveBeenCalledTimes(1);
        expect(second).not.toHaveBeenCalled();

        manager.unsubscribe('R_10', first);
        deliverTick('R_10', 1000.12, 2);
        expect(third).toHaveBeenCalledTimes(2);
        expect(first).toHaveBeenCalledTimes(1);

        manager.unsubscribe('R_10', third);
        jest.advanceTimersByTime(20);
        await flushMicrotasks();
        expect(forgetCount()).toBeGreaterThanOrEqual(1);
    });

    // ── S1 races ──

    it('S1 race C: unsubscribe while subscribe pending — late response cannot resurrect', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await flushMicrotasks(); // dispatched, unresolved
        manager.unsubscribe('R_10', listener);

        jest.advanceTimersByTime(20);
        await settle();

        expect(manager.listenerCount('R_10')).toBe(0);
        expect(tickSendCount()).toBe(1);
        expect(forgetCount()).toBe(1);

        manager.subscribe('R_10', listener);
        await settle();
        jest.advanceTimersByTime(20);
        deliverTick('R_10', 1044.44, 3000);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('S1 race E: disconnect + reconnect while a subscribe is pending stays deterministic', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await flushMicrotasks();

        testHarness.closeListeners.forEach(cb => cb());
        testHarness.openListeners.forEach(cb => cb());
        manager.endReconnect();
        await settle();
        jest.advanceTimersByTime(20);
        await settle();

        deliverTick('R_10', 1044.44, 4000);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    // ── S4 ──

    it('T5 (S4): drop+open holds standalone resubscribes until endReconnect, then drains governed', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        manager.subscribe('R_10', jest.fn());
        await settle();
        const initialSubs = tickSendCount();

        testHarness.closeListeners.forEach(cb => cb());
        expect(manager.isReconnectHold()).toBe(true);
        testHarness.openListeners.forEach(cb => cb());

        jest.advanceTimersByTime(RECONNECT_HOLD_TIMEOUT_MS - 1000);
        expect(tickSendCount() - initialSubs).toBe(0); // HELD
        expect(manager.queuedOpCount()).toBeGreaterThan(0);

        manager.endReconnect();
        jest.advanceTimersByTime(10);
        await settle();
        expect(tickSendCount() - initialSubs).toBe(1);
        expect(manager.isReconnectHold()).toBe(false);
    });

    it('S4: safety timeout releases the hold without host cooperation', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        manager.subscribe('R_10', jest.fn());
        await settle();
        const initialSubs = tickSendCount();

        testHarness.closeListeners.forEach(cb => cb());
        testHarness.openListeners.forEach(cb => cb());
        jest.advanceTimersByTime(RECONNECT_HOLD_TIMEOUT_MS - 1000);
        expect(tickSendCount() - initialSubs).toBe(0); // still held before window ends

        jest.advanceTimersByTime(1100); // past the safety window
        expect(manager.isReconnectHold()).toBe(false);
        jest.advanceTimersByTime(10);
        await settle();
        expect(tickSendCount() - initialSubs).toBe(1);
    });

    it('S4: repeated close events re-arm the window — one deterministic release, no storm', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        apiBase.pip_sizes = { R_10: 2 };
        const manager = createMarketStreamManager();
        manager.subscribe('R_10', jest.fn());
        await settle();
        const initialSubs = tickSendCount();

        testHarness.closeListeners.forEach(cb => cb());
        jest.advanceTimersByTime(RECONNECT_HOLD_TIMEOUT_MS - 1000);
        testHarness.closeListeners.forEach(cb => cb()); // second close re-arms
        jest.advanceTimersByTime(RECONNECT_HOLD_TIMEOUT_MS - 1000);
        expect(manager.isReconnectHold()).toBe(true); // stacked timers would have released

        harnessOpen(testHarness);
        jest.advanceTimersByTime(1100);
        expect(manager.isReconnectHold()).toBe(false);
        jest.advanceTimersByTime(10);
        await settle();
        expect(tickSendCount() - initialSubs).toBe(1);
    });

    // ── S3 ──

    it('T4 (S3): unknown pip sizes buffer raw ticks; correct digits flow after load, in order', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        delete apiBase.pip_sizes.R_10;
        const manager = createMarketStreamManager();
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await settle();

        deliverTick('R_10', 1044.446, 1000);
        deliverTick('R_10', 1044.457, 1001);
        expect(listener).not.toHaveBeenCalled();

        apiBase.pip_sizes = { R_10: 2 };
        jest.advanceTimersByTime(500);
        await flushMicrotasks();

        expect(listener).toHaveBeenCalledTimes(2);
        expect(listener.mock.calls[0][0]).toEqual({
            epoch: 1000,
            price: 1044.446,
            digit: getLastDigitForSymbol(1044.446, 'R_10'),
        });
        expect(listener.mock.calls[1][0].epoch).toBe(1001);

        deliverTick('R_10', 1044.469, 1002);
        expect(listener).toHaveBeenCalledTimes(3);
        expect(listener.mock.calls[2][0].digit).toBe(getLastDigitForSymbol(1044.469, 'R_10'));
    });

    it('P4: buffered symbols request pip sizes EXACTLY ONCE via the bounded fallback hook', async () => {
        globalSocketScheduler.configureBaseSpacingForTests(5);
        delete apiBase.pip_sizes.R_10;
        const ensurePipSizes = jest.fn();
        const manager = createMarketStreamManager({ ensurePipSizes });
        const listener = jest.fn();

        manager.subscribe('R_10', listener);
        await settle();

        deliverTick('R_10', 1044.446, 1000);
        deliverTick('R_10', 1044.457, 1001);
        deliverTick('R_10', 1044.468, 1002);
        expect(ensurePipSizes).toHaveBeenCalledTimes(1); // one-shot per symbol

        apiBase.pip_sizes = { R_10: 2 };
        jest.advanceTimersByTime(500);
        await flushMicrotasks();
        expect(listener).toHaveBeenCalledTimes(3); // every buffered tick transformed exactly once
    });

    function harnessClose(): void {
        testHarness.closeListeners.forEach(cb => cb());
    }
    function harnessOpen(h: typeof testHarness): void {
        h.openListeners.forEach(cb => cb());
    }
});
