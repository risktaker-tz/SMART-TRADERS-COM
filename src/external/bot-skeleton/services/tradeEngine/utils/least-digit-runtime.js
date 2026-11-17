import { createVolatilityRotationFeed } from './volatility-rotation-feed';

export function validateLeastDigitSettings({ ticks, over, under, advanced }) {
    if (!Number.isInteger(ticks) || ticks < 1 || ticks > 1000 ||
        !Number.isInteger(over) || over < 0 || over > 8 ||
        !Number.isInteger(under) || under < 1 || under > 9) {
        throw new RangeError('Check the analysis tick count and recovery barriers.');
    }
    return advanced === true ? { ticks, over, under, advanced } : { ticks, over, under };
}

export function getLeastDigit(counts) {
    return counts.reduce((least, count, digit) => count < counts[least] ? digit : least, 0);
}

export function getLeastDigitRecovery(digit, settings) {
    return digit <= 6
        ? { contractType: 'DIGITUNDER', barrier: settings.under }
        : { contractType: 'DIGITOVER', barrier: settings.over };
}

export function createLeastDigitRuntime({ symbols, initialSymbol, settings, getApi, getPrecision, isCurrent, notify, getSessionProfit }) {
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
    let rotateWithRecovery = false;
    const rotatingMarkets = new Set();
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
                    size: settings.ticks,
                    acceptExtraHistory: settings.advanced === true,
                    seed(history) {
                        const counts = Array(10).fill(0);
                        const digits = history.map(({ digit }) => {
                            counts[digit]++;
                            return digit;
                        });
                        markets.set(symbol, { counts, digits, index: 0, lastUpdate: 0 });
                    },
                    observe({ digit }) {
                        const market = markets.get(symbol);
                        if (!market) return;
                        market.counts[market.digits[market.index]]--;
                        market.digits[market.index] = digit;
                        market.counts[digit]++;
                        market.index = (market.index + 1) % settings.ticks;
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

    const ready = market => feedApi === getApi() && !!market?.lastUpdate && Date.now() - market.lastUpdate <= 5000;

    function rotatingRecovery(symbol, counts) {
        const ranked = counts.map((_, digit) => digit).sort((a, b) => counts[a] - counts[b] || a - b);
        const over = ranked[0] <= 4;
        return {
            symbol,
            contractType: over ? 'DIGITOVER' : 'DIGITUNDER',
            barrier: over ? 1 : 8,
            support: ranked.slice(0, 3).filter(digit => (digit <= 4) === over).length,
        };
    }

    function select() {
        if (!current() || !getApi() || cycle?.phase === 'pending' || cycle?.phase === 'active') return null;
        if (cycle?.phase === 'recovery') return { ...getLeastDigitRecovery(cycle.digit, settings), symbol: cycle.symbol };
        if (cycle?.phase === 'advancedRecovery') return cycle.nextOrder;

        const startIndex = lastMarket ? symbols.indexOf(lastMarket) + 1 : Math.max(0, marketIndex);
        let preferred;
        let preferredUnvisited;
        for (let offset = 0; offset < symbols.length; offset++) {
            const symbol = symbols[(startIndex + offset) % symbols.length];
            const market = markets.get(symbol);
            if ((symbol !== lastMarket || (settings.advanced && symbols.length === 1)) && ready(market)) {
                if (!rotateWithRecovery) return { symbol, contractType: 'DIGITDIFF', barrier: getLeastDigit(market.counts) };
                const candidate = rotatingRecovery(symbol, market.counts);
                if (!preferred || candidate.support > preferred.support) preferred = candidate;
                if (!rotatingMarkets.has(symbol) && (!preferredUnvisited || candidate.support > preferredUnvisited.support)) {
                    preferredUnvisited = candidate;
                }
            }
        }
        if (!preferred) return null;
        const { symbol, contractType, barrier } = preferredUnvisited ?? preferred;
        return { symbol, contractType, barrier };
    }

    function settleAdvanced(profit, outcome) {
        const { symbol, stage, contractType, digit } = cycle;
        const label = { primary: 'Differs', recovery: 'Recovery', repeat: 'Same-market recovery', rotating: 'Rotating recovery' }[stage];
        notify(symbol + ' | ' + label + ' ' + outcome);
        if (stage === 'rotating') {
            if (rotatingMarkets.has(symbol)) rotatingMarkets.clear();
            rotatingMarkets.add(symbol);
        }
        const recoveryOrder = (type, over, under) => ({
            symbol, contractType: type, barrier: type === 'DIGITOVER' ? over : under,
        });
        if (stage === 'primary' && profit < 0) {
            cycle.nextOrder = { symbol, ...getLeastDigitRecovery(digit, settings) };
        } else if (stage === 'rotating' && profit < 0) {
            cycle.nextOrder = recoveryOrder(contractType, settings.over, settings.under);
        } else if (stage === 'recovery' && profit < 0) {
            const opposite = contractType === 'DIGITOVER' ? 'DIGITUNDER' : 'DIGITOVER';
            cycle.nextOrder = recoveryOrder(opposite, 3, 6);
        } else if (stage === 'repeat' && profit <= 0) {
            cycle.nextOrder = recoveryOrder(contractType, 3, 6);
        } else {
            const pnl = getSessionProfit();
            if (rotateWithRecovery && pnl > 0) {
                rotateWithRecovery = false;
                rotatingMarkets.clear();
            }
            else if (stage === 'repeat' && pnl < 0) rotateWithRecovery = true;
            lastMarket = symbol;
            cycle = undefined;
            return;
        }
        cycle.stage = stage === 'recovery' || stage === 'repeat' ? 'repeat' : 'recovery';
        cycle.phase = 'advancedRecovery';
    }

    return {
        start,
        isCurrent: current,
        async next() {
            let order = select();
            if (order) return order;
            if (!current()) return null;
            if (!waiting && !cycle) {
                waiting = true;
                notify('Scanning | Waiting for a ready market');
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
            if (settings.advanced) {
                const stage = cycle?.stage ?? (rotateWithRecovery ? 'rotating' : 'primary');
                cycle = { ...cycle, ...order, id: ++sequence, stage, digit: order.barrier, phase: 'pending' };
                return { ...order, id: cycle.id };
            } else if (!cycle) {
                cycle = { id: ++sequence, symbol: order.symbol, digit: order.barrier, recovery: false };
                notify(order.symbol + ' | Least digit: ' + order.barrier);
            } else {
                cycle.recovery = true;
            }
            cycle.phase = 'pending';
            return { ...order, id: cycle.id };
        },
        canSubmit(order) {
            if (!current() || !getApi() || cycle?.id !== order.id || cycle.phase !== 'pending') return false;
            if (settings.advanced) {
                if (cycle.symbol !== order.symbol || cycle.contractType !== order.contractType || cycle.barrier !== order.barrier) return false;
                if (cycle.nextOrder) return true;
                const market = markets.get(order.symbol);
                if (!ready(market)) return false;
                return cycle.stage === 'rotating'
                    ? rotatingRecovery(order.symbol, market.counts).contractType === order.contractType
                    : getLeastDigit(market.counts) === order.barrier;
            }
            if (cycle.recovery) return true;
            const market = markets.get(order.symbol);
            return feedApi === getApi() && !!market?.lastUpdate && Date.now() - market.lastUpdate <= 5000 &&
                getLeastDigit(market.counts) === order.barrier;
        },
        releaseUnsubmitted(id) {
            if (cycle?.id !== id || cycle.phase !== 'pending') return;
            if (settings.advanced && cycle.nextOrder) cycle.phase = 'advancedRecovery';
            else if (cycle.recovery) cycle.phase = 'recovery';
            else cycle = undefined;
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
            if (settings.advanced) {
                settleAdvanced(profit, outcome);
                return true;
            }
            if (!cycle.recovery && profit < 0) {
                const recovery = getLeastDigitRecovery(cycle.digit, settings);
                const label = recovery.contractType === 'DIGITUNDER' ? 'Under ' : 'Over ';
                notify(cycle.symbol + ' | Differs LOSS | Recovery: ' + label + recovery.barrier);
                cycle.phase = 'recovery';
            } else {
                notify(cycle.symbol + ' | ' + (cycle.recovery ? 'Recovery ' : 'Differs ') + outcome + ' | Rotating');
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
