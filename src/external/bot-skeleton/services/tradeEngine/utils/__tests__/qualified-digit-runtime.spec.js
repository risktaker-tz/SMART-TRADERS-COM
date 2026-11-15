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
        send: async ({ ticks_history: symbol }) => ({
            echo_req: { ticks_history: symbol },
            subscription: { id: symbol },
            history: { times: [1, 2, 3, 4, 5], prices: [105, 105, 105, 102, 103] },
        }),
    };
    const push = (symbol, epoch, digit) => {
        const data = { msg_type: 'tick', subscription: { id: symbol }, tick: { symbol, epoch, quote: 100 + digit, pip_size: 0 } };
        for (const listener of listeners) listener({ data });
    };
    const runtime = createQualifiedDigitRuntime({
        api, symbols: ['A', 'B'], size: 5, threshold: 30, getPrecision: () => 0, isCurrent: () => true,
    });
    await runtime.start();
    push('A', 6, 1);
    push('A', 7, 4);
    const first = await runtime.next();
    expect(first).toMatchObject({ symbol: 'A', side: 'over', epoch: 7 });
    expect(runtime.consume(first)).toBe(true);
    expect(runtime.consume(first)).toBe(false);
    runtime.complete('A');
    push('B', 6, 1);
    push('B', 7, 4);
    const second = await runtime.next();
    expect(second).toMatchObject({ symbol: 'B', side: 'over' });
    runtime.stop();
    expect(runtime.consume(second)).toBe(false);
    expect(api.forget).toHaveBeenCalledTimes(2);
});
