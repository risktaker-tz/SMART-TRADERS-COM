export function createVolatilityRotationFeed(api, symbol, getPrecision, isCurrent, rankDigits = false) {
    let subscriptionId;
    let active = true;
    let sample = { symbol, epoch: 0, pair: [] };
    let waiter;
    const digits = [];
    const counts = Array(10).fill(0);
    const socket = api.connection;

    const forget = id => {
        if (id && socket.readyState === 1) void api.forget(id).catch(() => {});
    };
    const stop = () => {
        if (!active) return;
        active = false;
        listener.unsubscribe();
        socket.removeEventListener('close', stop);
        waiter?.(false);
        forget(subscriptionId);
    };
    const accept = data => {
        if (!active || !isCurrent() || data?.msg_type !== 'tick' || !subscriptionId) return;
        const tick = data.tick;
        if (tick?.symbol !== symbol || (data.subscription?.id || tick.id) !== subscriptionId) return;
        const epoch = Number(tick.epoch);
        const quote = Number(tick.quote);
        const precision = tick.pip_size ?? getPrecision();
        if (
            !Number.isFinite(epoch) ||
            epoch <= sample.epoch ||
            tick.quote == null ||
            !Number.isFinite(quote) ||
            !Number.isInteger(precision) ||
            precision < 0 ||
            precision > 20
        ) return;

        const digit = Number(quote.toFixed(precision).slice(-1));
        sample = { symbol, epoch, digit, pair: [...sample.pair.slice(-1), digit] };
        if (rankDigits) {
            digits.push(digit);
            counts[digit]++;
            if (digits.length > 100) counts[digits.shift()]--;
            sample.mostFrequent = counts
                .map((count, value) => ({ count, value }))
                .filter(item => item.count > 0)
                .sort((a, b) => b.count - a.count || a.value - b.value)
                .slice(0, 3)
                .map(item => item.value);
        }
        waiter?.(true);
    };
    const listener = api.onMessage().subscribe(({ data }) => accept(data));
    socket.addEventListener('close', stop);

    return {
        async start() {
            try {
                const data = await api.send({ ticks: symbol, subscribe: 1 });
                const id = data?.subscription?.id || data?.tick?.id;
                if (!active || !isCurrent()) {
                    forget(id);
                    stop();
                    return false;
                }
                subscriptionId = id;
                if (data?.error || !id || data?.tick?.symbol !== symbol) {
                    stop();
                    return false;
                }
                // The acknowledgement establishes ownership, but only subsequent
                // live events participate in the breakout.
                return true;
            } catch {
                stop();
                return false;
            }
        },
        read: () => active && isCurrent() ? sample : { symbol, epoch: 0, pair: [] },
        wait(epoch) {
            if (!active || !isCurrent()) return Promise.resolve(false);
            if (sample.epoch > epoch) return Promise.resolve(true);
            return new Promise(resolve => {
                const timer = setTimeout(stop, 15000);
                waiter = ready => {
                    clearTimeout(timer);
                    waiter = undefined;
                    resolve(ready);
                };
            });
        },
        stop,
    };
}
