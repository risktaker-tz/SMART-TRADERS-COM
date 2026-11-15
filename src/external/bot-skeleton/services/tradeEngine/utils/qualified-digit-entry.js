const rules = {
    over: { mandatory: [0, 1, 2, 3], touch: [1, 2, 3], breakout: [4, 5, 6, 7, 8] },
    under: { mandatory: [6, 7, 8, 9], touch: [6, 7, 8], breakout: [1, 2, 3, 4, 5] },
};

export function evaluateQualifiedDigitEntry({ counts, size, requiredSize, threshold, side, previous, tick }) {
    const rule = rules[side];
    if (!rule || size !== requiredSize || !Number.isInteger(size) || size < 1 ||
        !Number.isFinite(threshold) || threshold <= 0 || threshold > 100 ||
        !Number.isInteger(tick?.digit) || tick.digit < 0 || tick.digit > 9 ||
        !Number.isFinite(tick.epoch)) return null;

    if (previous && tick.epoch <= previous.epoch) return { ...previous, signal: false };
    if (rule.mandatory.some(digit => !Number.isFinite(counts[digit]) || counts[digit] * 100 >= threshold * size)) {
        return null;
    }

    const entryDigit = rule.touch.reduce((best, digit) => counts[digit] < counts[best] ? digit : best);
    const signal = previous?.entryDigit === entryDigit && previous.touched && rule.breakout.includes(tick.digit);
    return { entryDigit, touched: tick.digit === entryDigit, signal: Boolean(signal), epoch: tick.epoch };
}


export const qualifiedDigitBotDefaults = Object.freeze({
    threshold: 9.8,
    ticksToAnalyze: 1000,
    maxNormalTrades: 2,
    baseStake: 1,
    takeProfit: 10,
    stopLoss: 100,
    moneyManagement: Object.freeze({ system: 'martingale', trigger: 'loss', triggerCount: 1, parameter: 2 }),
});

export function nextQualifiedDigitCycleAction({ phase, normalTrades, maxNormalTrades, result }) {
    if (result !== 'win' && result !== 'loss') return 'wait';
    if (phase === 'recovery') return 'rotate';
    if (result === 'loss') return 'recovery';
    return normalTrades >= maxNormalTrades ? 'rotate' : 'continue';
}

/**
 * Tracks independent market windows for a single Builder run. The caller must
 * supply ordered broker ticks and discard a market when its stream is lost.
 */
export function createQualifiedDigitMonitor({ size, threshold, onTransition }) {
    if (!Number.isInteger(size) || size < 1 || size > 1000 ||
        !Number.isFinite(threshold) || threshold <= 0 || threshold > 100) {
        throw new RangeError('Invalid digit analysis settings.');
    }

    const markets = new Map();
    function record(symbol, tick, evaluate) {
        if (!symbol || !Number.isInteger(tick?.digit) || tick.digit < 0 || tick.digit > 9 ||
            !Number.isFinite(tick.epoch)) return [];
        if (!markets.has(symbol)) {
            markets.set(symbol, { digits: [], counts: Array(10).fill(0), epoch: -Infinity, entries: {} });
        }
        const market = markets.get(symbol);
        if (tick.epoch <= market.epoch) return [];

        market.epoch = tick.epoch;
        market.digits.push(tick.digit);
        market.counts[tick.digit]++;
        if (market.digits.length > size) market.counts[market.digits.shift()]--;
        if (!evaluate) return [];

        const signals = [];
        for (const side of ['over', 'under']) {
            const entry = evaluateQualifiedDigitEntry({
                counts: market.counts,
                size: market.digits.length,
                requiredSize: size,
                threshold,
                side,
                previous: market.entries[side],
                tick,
            });
            const previous = market.entries[side];
            market.entries[side] = entry;
            if (Boolean(entry) !== Boolean(previous) || entry?.entryDigit !== previous?.entryDigit ||
                Boolean(entry?.touched) !== Boolean(previous?.touched) || entry?.signal) {
                onTransition?.({ symbol, side, previous, entry });
            }
            if (entry?.signal) signals.push({ symbol, side, epoch: tick.epoch });
        }
        return signals;
    }

    return {
        seed(symbol, history) {
            markets.delete(symbol);
            for (const tick of history) record(symbol, tick, false);
        },
        observe(symbol, tick) {
            return record(symbol, tick, true);
        },
        clearEntries() {
            for (const market of markets.values()) market.entries = {};
        },
        invalidate(symbol) {
            markets.delete(symbol);
        },
        isCurrent({ symbol, side, epoch }) {
            const market = markets.get(symbol);
            return Boolean(market?.epoch === epoch && market.entries[side]?.signal);
        },
    };
}
