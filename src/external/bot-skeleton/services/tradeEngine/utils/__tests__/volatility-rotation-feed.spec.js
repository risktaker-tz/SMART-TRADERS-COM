import { createVolatilityRotationFeed } from '../volatility-rotation-feed';

const marketTick = (symbol, id, epoch, quote = 100.01) => ({
    msg_type: 'tick',
    subscription: { id },
    tick: { symbol, epoch, quote, pip_size: 2 },
});

const createApi = () => {
    const listeners = new Set();
    return {
        connection: Object.assign(new EventTarget(), { readyState: 1 }),
        onMessage: () => ({
            subscribe: listener => {
                listeners.add(listener);
                return { unsubscribe: () => listeners.delete(listener) };
            },
        }),
        send: jest.fn(async ({ ticks }) => marketTick(ticks, 'stream-' + ticks, 100)),
        forget: jest.fn(async () => null),
        push: data => listeners.forEach(listener => listener({ data })),
    };
};

it('starts a clean live pair on the new market and ignores old, duplicate and out-of-order ticks', async () => {
    const api = createApi();
    const feed1 = createVolatilityRotationFeed(api, '1HZ10V', () => 2, () => true);
    expect(await feed1.start()).toBe(true);
    api.push(marketTick('1HZ10V', 'stream-1HZ10V', 101));
    expect(feed1.read().pair).toEqual([1]);
    feed1.stop();
    expect(api.forget).toHaveBeenCalledWith('stream-1HZ10V');

    const feed2 = createVolatilityRotationFeed(api, 'R_10', () => 2, () => true);
    expect(await feed2.start()).toBe(true);
    const waiting = feed2.wait(0);
    api.push(marketTick('1HZ10V', 'stream-1HZ10V', 102));
    api.push(marketTick('R_10', 'stale-R_10', 102));
    expect(feed2.read().pair).toEqual([]);
    api.push(marketTick('R_10', 'stream-R_10', 102, 100.1));
    await expect(waiting).resolves.toBe(true);
    api.push(marketTick('R_10', 'stream-R_10', 102));
    api.push(marketTick('R_10', 'stream-R_10', 101));
    api.push(marketTick('R_10', 'stream-R_10', 103));
    expect(feed2.read()).toEqual({ symbol: 'R_10', epoch: 103, digit: 1, pair: [0, 1] });
    feed2.stop();
});

it('cancels a pending tick wait when the feed is stopped', async () => {
    const api = createApi();
    const feed = createVolatilityRotationFeed(api, 'R_10', () => 2, () => true);
    await feed.start();
    const pending = feed.wait(0);
    feed.stop();
    await expect(pending).resolves.toBe(false);
    expect(feed.read().pair).toEqual([]);
});

it('ranks only current-market ticks and evicts digits outside the 100-tick window', async () => {
    const api = createApi();
    const feed = createVolatilityRotationFeed(api, 'R_10', () => 2, () => true, true);
    await feed.start();
    const push = (digit, index) => api.push(marketTick('R_10', 'stream-R_10', 101 + index, 100 + digit / 100));
    [9, 9, 1, 2, 2, 2].forEach(push);
    expect(feed.read().mostFrequent).toEqual([2, 9, 1]);
    for (let index = 6; index < 106; index++) push(4 + index % 3, index);
    expect(feed.read().mostFrequent).toEqual([4, 5, 6]);
    feed.stop();
});
