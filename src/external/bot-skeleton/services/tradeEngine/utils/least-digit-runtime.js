import { createVolatilityRotationFeed } from './volatility-rotation-feed';

export function validateLeastDigitSettings({ ticks, over, under, finalRecovery }) {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 1000 ||
        !Number.isInteger(over) || over < 0 || over > 8 ||
        !Number.isInteger(under) || under < 1 || under > 9) {
        throw new RangeError('Check the analysis tick count and recovery barriers.');
    }
    return finalRecovery ? { ticks, over, under, finalRecovery: validateLeastDigitSettings(finalRecovery) } : { ticks, over, under };
}

export function getLeastDigit(counts) {
    return counts.reduce((least, count, digit) => count < counts[least] ? digit : least, 0);
}

export function getLeastDigitRecovery(digit, settings) {
    return digit <= 6
        ? { contractType: 'DIGITUNDER', barrier: settings.under }
        : { contractType: 'DIGITOVER', barrier: settings.over };
}

export function createLeastDigitRuntime({ symbols, initialSymbol, settings, getApi, getPrecision, isCurrent, notify }) {
    const final = settings.finalRecovery;
    const historySize = Math.max(settings.ticks, final?.ticks ?? 0);
    const feeds = new Map();
    const markets = new Map();
    let active = true;
    let feedApi;
    let starting = false;
    let retry;
    let wake;
    let sequence = 0;
    let cycle;
    let waiting = false;
    let lastMarket;
    const current = () => active && isCurrent();
    const marketIndex = symbols.indexOf(initialSymbol);

    async function start() {
        if (starting || !current()) return;
        starting = true;
        try {
            const api = getApi();
            if (feedApi !== api) {
                for (const feed of feeds.values()) feed.stop();
                feedApi = api;
            }
            if (!api) return;

            const feedCurrent = () => current() && getApi() === api;
            for (const symbol of symbols) {
                if (!feedCurrent()) return;
                if (feeds.has(symbol)) continue;
                const feed = createVolatilityRotationFeed(api, symbol, () => getPrecision(symbol), feedCurrent, {
                    size: historySize,
                    startupTimeoutMs: 5000,
                    acceptExtraHistory: true,
                    seed(history) {
                        const counts = Array(10).fill(0);
                        const digits = history.map(({ digit }) => {
                            counts[digit]++;
                            return digit;
                        });
                        if (historySize > settings.ticks) {
                            for (const digit of digits.slice(0, historySize - settings.ticks)) counts[digit]--;
                        }
                        markets.set(symbol, { counts, digits, index: 0, lastUpdate: 0 });
                    },
                    observe({ digit }) {
                        const market = markets.get(symbol);
                        if (!market) return;
                        market.counts[market.digits[(market.index + historySize - settings.ticks) % historySize]]--;
                        market.digits[market.index] = digit;
                        market.counts[digit]++;
                        market.index = (market.index + 1) % historySize;
                        market.lastUpdate = Date.now();
                        wake?.();
                    },
                    invalidate() {
                        if (feeds.get(symbol) !== feed) return;
                        feeds.delete(symbol);
                        markets.delete(symbol);
                    },
                });
                feeds.set(symbol, feed);
                await feed.start();
            }
        } finally {
            starting = false;
            if (current()) retry = setTimeout(start, 5000);
        }
    }

    function freshMarket(symbol) {
        const market = markets.get(symbol);
        return feedApi === getApi() && market?.lastUpdate && Date.now() - market.lastUpdate <= 5000 ? market : null;
    }

    function finalOrder(symbol, market) {
        const counts = Array(10).fill(0);
        for (let offset = 0; offset < final.ticks; offset++) {
            const index = (market.index + historySize - 1 - offset) % historySize;
            counts[market.digits[index]]++;
        }
        const digit = getLeastDigit(counts);
        if (digit === 4 || digit === 5) return null;
        counts[digit] = Infinity;
        const second = getLeastDigit(counts);
        const over = digit <= 3;
        return { symbol, digit, preferred: over ? second <= 3 : second >= 6,
            contractType: over ? 'DIGITOVER' : 'DIGITUNDER', barrier: over ? final.over : final.under };
    }

    function select() {
        if (!current() || !getApi() || cycle?.phase === 'pending' || cycle?.phase === 'active') return null;
        if (cycle?.phase === 'recovery') return { ...getLeastDigitRecovery(cycle.digit, settings), symbol: cycle.symbol };

        const startIndex = lastMarket ? symbols.indexOf(lastMarket) + 1 : Math.max(0, marketIndex);
        const secondRecovery = cycle?.phase === 'final';
        let eligible;
        for (let offset = 0; offset < symbols.length; offset++) {
            const symbol = symbols[(startIndex + offset) % symbols.length];
            if (symbol === lastMarket) continue;
            const market = freshMarket(symbol);
            if (!market) continue;
            if (!secondRecovery) return { symbol, contractType: 'DIGITDIFF', barrier: getLeastDigit(market.counts) };
            const order = finalOrder(symbol, market);
            if (order?.preferred) return order;
            eligible ??= order;
        }
        return eligible ?? null;
    }

    return {
        start,
        isCurrent: current,
        async next() {
            let order = select();
            if (order) return order;
            if (!current()) return null;
            if (!waiting && (!cycle || cycle.phase === 'final')) {
                waiting = true;
                notify(cycle ? 'Second recovery | Waiting for an eligible market' : 'Scanning | Waiting for a ready market');
            }
            await new Promise(resolve => {
                const timer = setTimeout(() => wake?.(), 500);
                wake = () => {
                    clearTimeout(timer);
                    wake = undefined;
                    resolve();
                };
            });
            order = select();
            return order;
        },
        reserve() {
            const order = select();
            if (!order) return null;
            waiting = false;
            if (!cycle) {
                cycle = { id: ++sequence, symbol: order.symbol, digit: order.barrier, stage: 'primary' };
                notify(order.symbol + ' | Least digit: ' + order.barrier);
            } else {
                cycle.stage = cycle.phase;
                cycle.symbol = order.symbol;
                if (cycle.stage === 'final') notify(order.symbol + ' | Second recovery | Least digit: ' + order.digit);
            }
            cycle.phase = 'pending';
            return { ...order, id: cycle.id };
        },
        canSubmit(order) {
            if (!current() || !getApi() || cycle?.id !== order.id || cycle.phase !== 'pending') return false;
            if (cycle.stage === 'recovery') return true;
            const market = freshMarket(order.symbol);
            if (!market) return false;
            return cycle.stage === 'final' ? finalOrder(order.symbol, market)?.digit === order.digit :
                getLeastDigit(market.counts) === order.barrier;
        },
        releaseUnsubmitted(id) {
            if (cycle?.id !== id || cycle.phase !== 'pending') return;
            if (cycle.stage === 'primary') cycle = undefined;
            else cycle.phase = cycle.stage;
        },
        confirm(id, contractId) {
            if (cycle?.id !== id || cycle.phase !== 'pending' || !contractId) return false;
            cycle = { ...cycle, phase: 'active', contractId: String(contractId) };
            return true;
        },
        settle(contract) {
            if (cycle?.phase !== 'active' || String(contract?.contract_id) !== cycle.contractId ||
                !(contract.is_sold || contract.status === 'sold' || (contract.is_expired && contract.sell_price != null))) return false;
            if (contract.sell_price == null || contract.buy_price == null) return false;
            const profit = Number(contract.sell_price) - Number(contract.buy_price);
            if (!Number.isFinite(profit)) return false;
            const outcome = profit < 0 ? 'LOSS' : profit > 0 ? 'WIN' : 'BREAK EVEN';
            if (cycle.stage === 'primary' && profit < 0) {
                const recovery = getLeastDigitRecovery(cycle.digit, settings);
                const label = recovery.contractType === 'DIGITUNDER' ? 'Under ' : 'Over ';
                notify(cycle.symbol + ' | Differs LOSS | Recovery: ' + label + recovery.barrier);
                cycle.phase = 'recovery';
            } else if (final && ((cycle.stage === 'recovery' && profit < 0) || (cycle.stage === 'final' && profit <= 0))) {
                const label = cycle.stage === 'final' ? 'Second recovery ' : 'Recovery ';
                notify(cycle.symbol + ' | ' + label + outcome + ' | Rotating for second recovery');
                lastMarket = cycle.symbol;
                cycle.phase = 'final';
            } else {
                const label = { primary: 'Differs ', recovery: 'Recovery ', final: 'Second recovery ' }[cycle.stage];
                notify(cycle.symbol + ' | ' + label + outcome + ' | Rotating');
                lastMarket = cycle.symbol;
                cycle = undefined;
            }
            return true;
        },
        stop() {
            active = false;
            clearTimeout(retry);
            wake?.();
            for (const feed of feeds.values()) feed.stop();
            feeds.clear();
            markets.clear();
        },
    };
}
