import { createQualifiedDigitRuntime } from '../qualified-digit-runtime';

it('consumes an entry once, rotates between markets, and rejects canceled feeds', async () => {
    const listeners = new Set();
    const api = {
        connection: Object.assign(new EventTarget(), { readyState: 1 }),
        forget: jest.fn(async () => null),
        onMessage: () => ({ subscribe(fn) {
            listeners.add(fn);
            return { unsubscribe: () => listeners.delete(fn) };
        } }),
        send: jest.fn(async ({ ticks_history: symbol }) => ({
            echo_req: { ticks_history: symbol },
            subscription: { id: symbol },
            history: { times: Array.from({ length: 1000 }, (_, i) => i + 1), prices: [...Array(995).fill(109), 105, 105, 105, 102, 103] },
        })),
    };
    const push = (symbol, epoch, digit) => {
        const data = { msg_type: 'tick', subscription: { id: symbol }, tick: { symbol, epoch, quote: 100 + digit, pip_size: 0 } };
        for (const listener of listeners) listener({ data });
    };
    const runtime = createQualifiedDigitRuntime({
        api, symbols: ['A', 'B'], size: 5, threshold: 30, getPrecision: () => 0, isCurrent: () => true,
    });
    await runtime.start();
    expect(api.send.mock.calls.map(([request]) => [request.ticks_history, request.count, request.subscribe]))
        .toEqual([['A', 1000, 1], ['B', 1000, 1]]);
    push('A', 1001, 1);
    push('A', 1002, 4);
    const first = await runtime.next();
    expect(first).toMatchObject({ symbol: 'A', side: 'over', epoch: 1002 });
    expect(runtime.consume(first)).toBe(true);
    expect(runtime.consume(first)).toBe(false);
    runtime.complete('A');
    push('B', 1001, 1);
    push('B', 1002, 4);
    const second = await runtime.next();
    expect(second).toMatchObject({ symbol: 'B', side: 'over' });
    runtime.stop();
    expect(runtime.consume(second)).toBe(false);
    expect(api.forget).toHaveBeenCalledTimes(2);
});

it('shows scan readiness while retrying market history silently', async () => {
    jest.useFakeTimers();
    const notify = jest.fn();
    const api = {
        connection: Object.assign(new EventTarget(), { readyState: 1 }),
        forget: jest.fn(async () => null),
        onMessage: () => ({ subscribe: () => ({ unsubscribe: jest.fn() }) }),
        send: jest.fn()
            .mockResolvedValueOnce({ error: { code: 'Unavailable' } })
            .mockResolvedValueOnce({
                echo_req: { ticks_history: 'R_50' },
                subscription: { id: 'r50-restored' },
                history: {
                    times: Array.from({ length: 1000 }, (_, index) => index + 1),
                    prices: Array(1000).fill(105),
                },
            }),
    };
    const runtime = createQualifiedDigitRuntime({
        api, symbols: ['R_50'], size: 1000, threshold: 9.8, getPrecision: () => 0,
        isCurrent: () => true, notify,
    });
    try {
        await runtime.start();
        expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('Loading market history'), 'qualified-digit:scan');
        await jest.advanceTimersByTimeAsync(5000);
        expect(notify).toHaveBeenLastCalledWith(
            expect.stringMatching(/Scanning 1\/1 markets.*Waiting for qualification/),
            'qualified-digit:scan'
        );
        expect(notify.mock.calls.every(([message]) => !message.includes('retrying'))).toBe(true);
    } finally {
        runtime.stop();
        jest.useRealTimers();
    }
});
