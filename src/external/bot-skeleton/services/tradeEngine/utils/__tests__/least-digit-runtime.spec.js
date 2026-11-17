import { createLeastDigitRuntime, getLeastDigit, getLeastDigitRecovery, validateLeastDigitSettings } from '../least-digit-runtime';

const createFixture = async (symbols = ['A', 'B', 'C'], advanced = false) => {
    const listeners = new Set();
    const pricesBySymbol = { A: [101, 102, 103, 104, 105, 106, 107, 108, 109],
        B: [100, 101, 102, 103, 104, 105, 106, 107, 108],
        C: [100, 101, 102, 103, 104, 105, 106, 107, 109] };
    const api = {
        connection: Object.assign(new EventTarget(), { readyState: 1 }),
        onMessage: () => ({ subscribe: callback => {
            listeners.add(callback);
            return { unsubscribe: () => listeners.delete(callback) };
        } }),
        send: jest.fn(async ({ ticks_history }) => ({
            echo_req: { ticks_history },
            subscription: { id: ticks_history },
            history: { times: Array.from({ length: 9 }, (_, i) => i + 1), prices: pricesBySymbol[ticks_history] },
        })),
        forget: jest.fn(async () => null),
    };
    const push = (symbol, digit, epoch = 10) => {
        for (const listener of listeners) listener({ data: {
            msg_type: 'tick', subscription: { id: symbol }, tick: { symbol, epoch, quote: 100 + digit, pip_size: 0 },
        } });
    };
    let sessionProfit = 0;
    const runtime = createLeastDigitRuntime({
        symbols, initialSymbol: 'B',
        settings: advanced ? { ticks: 9, over: 2, under: 7, advanced: true } : { ticks: 9, over: 3, under: 8 },
        getApi: () => api, getPrecision: () => 0, isCurrent: () => true, notify: jest.fn(),
        getSessionProfit: () => sessionProfit,
    });
    await runtime.start();
    return { runtime, api, push, reportProfit: value => { sessionProfit = value; } };
};

const settled = (contract_id, sell_price, is_sold = 1) => ({ contract_id, buy_price: 1, sell_price, is_sold });

it.each([0, 1])('keeps Advanced recoveries on their market and exits the series at P&L %i', async pnl => {
    const { runtime, push, reportProfit } = await createFixture(['A', 'B', 'C'], true);
    try {
        push('B', 0);
        push('C', 9);
        const execute = (symbol, type, barrier, payout, id) => {
            const order = runtime.reserve();
            expect(order).toMatchObject({ symbol, contractType: type, barrier });
            expect(runtime.canSubmit(order)).toBe(true);
            expect(runtime.reserve()).toBeNull();
            expect(runtime.confirm(order.id, id)).toBe(true);
            expect(runtime.settle(settled(id, payout))).toBe(true);
            expect(runtime.settle(settled(id, payout))).toBe(false);
        };
        execute('B', 'DIGITDIFF', 9, 0, 'differs');
        execute('B', 'DIGITOVER', 2, 0, 'initial');
        execute('B', 'DIGITUNDER', 6, 0, 'repeat-one');
        execute('B', 'DIGITUNDER', 6, 1, 'repeat-even');
        reportProfit(pnl);
        execute('B', 'DIGITUNDER', 6, 2, 'repeat-win');
        expect(runtime.reserve()).toMatchObject({ symbol: 'C', contractType: 'DIGITDIFF' });
    } finally {
        runtime.stop();
    }
});

it('rotates after a negative-P&L recovery win and resumes Differs only once positive', async () => {
    const { runtime, push, reportProfit } = await createFixture(['A', 'B', 'C'], true);
    try {
        push('A', 1);
        push('B', 1);
        push('C', 9);
        const execute = (symbol, type, barrier, payout, id) => {
            const order = runtime.reserve();
            expect(order).toMatchObject({ symbol, contractType: type, barrier });
            expect(runtime.confirm(order.id, id)).toBe(true);
            expect(runtime.settle(settled(id, payout))).toBe(true);
        };
        reportProfit(-1);
        execute('B', 'DIGITDIFF', 0, 0, 'differs');
        execute('B', 'DIGITUNDER', 7, 0, 'initial');
        execute('B', 'DIGITOVER', 3, 2, 'repeat-win');
        push('B', 0, 11);
        execute('A', 'DIGITOVER', 1, 0, 'rotating-loss');
        execute('A', 'DIGITOVER', 2, 0, 'recovery-loss');
        reportProfit(0);
        execute('A', 'DIGITUNDER', 6, 2, 'recovery-win');
        execute('C', 'DIGITOVER', 1, 2, 'rotating-break-even');
        reportProfit(1);
        execute('B', 'DIGITUNDER', 8, 2, 'rotating-win');
        expect(runtime.reserve()).toMatchObject({ symbol: 'C', contractType: 'DIGITDIFF' });
        runtime.stop();
        expect(runtime.reserve()).toBeNull();
    } finally {
        runtime.stop();
    }
});

it('uses all digits, breaks ties by digit order and maps every recovery digit', () => {
    expect(getLeastDigit([1, 1, 3, 3, 1, 1, 3, 3, 1, 3])).toBe(0);
    expect(getLeastDigit([2, 2, 2, 2, 2, 2, 2, 2, 2, 1])).toBe(9);
    const settings = validateLeastDigitSettings({ ticks: 1000, over: 2, under: 7 });
    for (let digit = 0; digit <= 9; digit++) {
        expect(getLeastDigitRecovery(digit, settings)).toEqual(
            digit < 7 ? { contractType: 'DIGITUNDER', barrier: 7 } : { contractType: 'DIGITOVER', barrier: 2 }
        );
    }
    expect(() => validateLeastDigitSettings({ ticks: 1000, over: 9, under: 7 })).toThrow(RangeError);
    expect(() => validateLeastDigitSettings({ ticks: 1000, over: 2, under: 0 })).toThrow(RangeError);
    expect(() => validateLeastDigitSettings({ ticks: 1.5, over: 2, under: 7 })).toThrow(RangeError);
});

it.each([0, 2])('uses the original prediction for one recovery and rotates after settlement at payout %i', async payout => {
    const { runtime, api, push } = await createFixture();
    try {
        expect(runtime.reserve()).toBeNull();
        push('A', 1);
        push('B', 0);
        push('C', 0);
        const primary = runtime.reserve();
        expect(primary).toMatchObject({ symbol: 'B', contractType: 'DIGITDIFF', barrier: 9 });
        expect(runtime.reserve()).toBeNull();
        expect(runtime.confirm(primary.id, 'primary')).toBe(true);
        push('B', 9, 11);
        expect(runtime.settle(settled('unrelated', 0))).toBe(false);
        expect(runtime.settle(settled('primary', 0, 0))).toBe(false);
        expect(runtime.settle(settled('primary', 0))).toBe(true);
        expect(runtime.settle(settled('primary', 0))).toBe(false);
        const recovery = runtime.reserve();
        expect(recovery).toEqual({ id: primary.id, symbol: 'B', contractType: 'DIGITOVER', barrier: 3 });
        expect(runtime.reserve()).toBeNull();
        expect(runtime.confirm(recovery.id, 'recovery')).toBe(true);
        expect(runtime.settle(settled('recovery', payout))).toBe(true);
        expect(runtime.settle(settled('recovery', payout))).toBe(false);
        const next = runtime.reserve();
        expect(next).toMatchObject({ symbol: 'C', contractType: 'DIGITDIFF', barrier: 8 });
        expect(next.id).not.toBe(primary.id);
        expect(api.send).toHaveBeenCalledTimes(3);
    } finally {
        runtime.stop();
    }
});

it('rotates immediately after a win and waits when only the previous market is selected', async () => {
    const { runtime, push, api } = await createFixture(['A']);
    try {
        push('A', 1);
        const primary = runtime.reserve();
        expect(primary).toMatchObject({ symbol: 'A', contractType: 'DIGITDIFF', barrier: 0 });
        expect(runtime.confirm(primary.id, 'primary')).toBe(true);
        expect(runtime.settle(settled('primary', 2))).toBe(true);
        expect(runtime.reserve()).toBeNull();
        expect(api.send).toHaveBeenCalledTimes(1);
    } finally {
        runtime.stop();
    }
    expect(api.forget).toHaveBeenCalledWith('A');
    expect(runtime.reserve()).toBeNull();
});

it('rejects a pending proposal when the least digit changes and refreshes the prediction', async () => {
    const { runtime, push } = await createFixture();
    try {
        push('B', 0);
        const original = runtime.reserve();
        expect(runtime.canSubmit(original)).toBe(true);
        push('B', 9, 11);
        expect(runtime.canSubmit(original)).toBe(false);
        runtime.releaseUnsubmitted(original.id);
        const refreshed = runtime.reserve();
        expect(refreshed).toMatchObject({ symbol: 'B', barrier: 1, contractType: 'DIGITDIFF' });
        expect(runtime.canSubmit(refreshed)).toBe(true);
        runtime.stop();
        expect(runtime.canSubmit(refreshed)).toBe(false);
    } finally {
        runtime.stop();
    }
});
