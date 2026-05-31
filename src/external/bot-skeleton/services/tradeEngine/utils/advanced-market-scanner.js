import { api_base } from '../../api/api-base';

const DEFAULT_SCAN_LIMIT = 8;
const DEFAULT_HISTORY_COUNT = 80;
const DEFAULT_QUALITY_HISTORY_COUNT = 1000;
const DEFAULT_SCAN_BATCH_SIZE = 4;
const MAX_SCAN_LIMIT = 64;
const MAX_HISTORY_COUNT = 1000;
const DEFAULT_CANDLE_COUNT = 120;

export const ADVANCED_MARKET_GROUPS = {
    continuous_indices: 'Continuous Indices',
    daily_reset_indices: 'Daily Reset Indices',
    crash_boom: 'Crash/Boom',
    jump_indices: 'Jump Indices',
    range_index: 'Range Index',
    step_indices: 'Step Indices',
    forex_basket: 'Forex Basket',
    commodity_basket: 'Commodity Basket',
};

const normalizePositiveInt = (value, fallback, max = Number.MAX_SAFE_INTEGER) => {
    const numeric = Number(value);

    if (!Number.isFinite(numeric) || numeric <= 0) {
        return fallback;
    }

    return Math.min(Math.max(1, Math.floor(numeric)), max);
};

const getSymbolCode = symbol => symbol?.underlying_symbol || symbol?.symbol || symbol?.symbol_code || '';

const normalizeSymbolText = symbol =>
    [
        symbol?.market,
        symbol?.market_display_name,
        symbol?.submarket,
        symbol?.submarket_display_name,
        symbol?.display_name,
        symbol?.symbol,
        symbol?.underlying_symbol,
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

const isSymbolOpen = symbol => symbol?.exchange_is_open !== 0 && symbol?.exchange_is_open !== false;

const groupMatches = (symbol, group) => {
    const text = normalizeSymbolText(symbol);

    switch (group) {
        case 'continuous_indices':
            return (
                text.includes('continuous') ||
                text.includes('random_index') ||
                text.includes('volatility') ||
                /^r_\d+/i.test(getSymbolCode(symbol)) ||
                /^1hz\d+v$/i.test(getSymbolCode(symbol))
            );
        case 'daily_reset_indices':
            return text.includes('daily') || text.includes('reset_index') || text.includes('daily_reset');
        case 'crash_boom':
            return text.includes('crash') || text.includes('boom');
        case 'jump_indices':
            return text.includes('jump');
        case 'range_index':
            return text.includes('range');
        case 'step_indices':
            return text.includes('step');
        case 'forex_basket':
            return text.includes('forex') && text.includes('basket');
        case 'commodity_basket':
            return text.includes('commodity') && text.includes('basket');
        default:
            return true;
    }
};

const getActiveSymbols = async () => {
    if (Array.isArray(api_base.active_symbols) && api_base.active_symbols.length) {
        return api_base.active_symbols;
    }

    if (api_base.active_symbols_promise) {
        await api_base.active_symbols_promise.catch(() => undefined);
    }

    if (Array.isArray(api_base.active_symbols) && api_base.active_symbols.length) {
        return api_base.active_symbols;
    }

    const response = await api_base.api?.send?.({ active_symbols: 'brief' });
    return response?.active_symbols || [];
};

export const getAdvancedMarketGroupSymbols = async group => {
    const activeSymbols = await getActiveSymbols();
    return activeSymbols.filter(symbol => isSymbolOpen(symbol) && groupMatches(symbol, group)).map(symbol => ({
        symbol: getSymbolCode(symbol),
        displayName: symbol.display_name || symbol.symbol_display_name || getSymbolCode(symbol),
        market: symbol.market_display_name || symbol.market || '',
        submarket: symbol.submarket_display_name || symbol.submarket || '',
        pipSize: Number(symbol.pip_size ?? symbol.pip ?? 2),
    }));
};

const getLastDigit = (quote, pipSize = 2) => {
    const decimals = Number.isFinite(Number(pipSize)) ? Number(pipSize) : 2;
    return String(Number(quote).toFixed(decimals)).slice(-1);
};

const toRfTicks = prices =>
    prices.slice(1).map((price, index) => {
        const previous = Number(prices[index]);
        const current = Number(price);

        if (current > previous) return 'R';
        if (current < previous) return 'F';
        return '=';
    });

const getMovementScore = prices => {
    if (!Array.isArray(prices) || prices.length < 2) {
        return 0;
    }

    let movement = 0;

    for (let index = 1; index < prices.length; index += 1) {
        movement += Math.abs(Number(prices[index]) - Number(prices[index - 1]));
    }

    return movement / Math.max(1, prices.length - 1);
};

const ensureScannerState = tradeEngine => {
    if (!tradeEngine.advancedMarketScanner) {
        tradeEngine.advancedMarketScanner = {
            lastGroup: '',
            bestSymbol: '',
            bestDisplayName: '',
            bestReason: '',
            bestScore: 0,
            cyclePhase: 'idle',
            matchedCount: 0,
            lockedAt: null,
            lockedDisplayName: '',
            lockedReason: '',
            lockedScore: 0,
            lockedSymbol: '',
            scannedAt: null,
            markets: {},
            errors: [],
        };
    }

    return tradeEngine.advancedMarketScanner;
};

const hasActiveBollingerCycle = tradeEngine => {
    const states = Object.values(tradeEngine?._bollingerCustomStates || {});

    return states.some(state => ['looking_entry', 'trading_wins', 'recovery'].includes(state?.state));
};

const getLatestBollingerEvent = tradeEngine => tradeEngine?._bollingerCustomLatestEventData?.event || '';

const shouldReleaseScannerLock = tradeEngine => ['invalidated', 'reset'].includes(getLatestBollingerEvent(tradeEngine));

const isScannerLockStale = (tradeEngine, state) => {
    if (!state.lockedSymbol || hasActiveBollingerCycle(tradeEngine)) {
        return false;
    }

    const latestEvent = getLatestBollingerEvent(tradeEngine);
    const lockAge = Date.now() - Number(state.lockedAt || 0);

    return latestEvent === 'analysis' && lockAge > 15000;
};

const lockBestMarket = (state, best) => {
    if (!best?.symbol) return;

    state.bestSymbol = best.symbol;
    state.bestDisplayName = best.displayName || best.symbol;
    state.bestReason = best.qualityReason || '';
    state.bestScore = Number(best.qualityScore) || 0;
    state.bestStrategy = best.quality || '';
    state.cyclePhase = 'locked';
    state.lockedAt = Date.now();
    state.lockedDisplayName = state.bestDisplayName;
    state.lockedReason = state.bestReason;
    state.lockedScore = state.bestScore;
    state.lockedSymbol = state.bestSymbol;
};

const releaseScannerLock = state => {
    state.cyclePhase = 'scanning';
    state.lockedAt = null;
    state.lockedDisplayName = '';
    state.lockedReason = '';
    state.lockedScore = 0;
    state.lockedSymbol = '';
    state.bestSymbol = '';
    state.bestDisplayName = '';
    state.bestReason = '';
    state.bestScore = 0;
    state.bestStrategy = '';
};

const getLockedScanResult = state => ({
    scanned: 0,
    matched: state.matchedCount || 0,
    bestSymbol: state.bestSymbol,
    bestDisplayName: state.bestDisplayName,
    bestReason: state.bestReason,
    bestScore: state.bestScore,
    errors: 0,
    locked: true,
    sleeping: true,
});

const fetchTickHistory = async ({ symbol, count }) => {
    const response = await api_base.api?.send?.({
        ticks_history: symbol,
        end: 'latest',
        start: 1,
        style: 'ticks',
        count,
        adjust_start_time: 1,
    });

    return response?.history || {};
};

const fetchCandleHistory = async ({ symbol, count, granularity }) => {
    const response = await api_base.api?.send?.({
        ticks_history: symbol,
        end: 'latest',
        start: 1,
        style: 'candles',
        count,
        granularity,
        adjust_start_time: 1,
    });

    return response?.candles || [];
};

const runInBatches = async (items, batchSize, worker) => {
    const results = [];
    const safeBatchSize = normalizePositiveInt(batchSize, DEFAULT_SCAN_BATCH_SIZE, 10);

    for (let index = 0; index < items.length; index += safeBatchSize) {
        const batch = items.slice(index, index + safeBatchSize);
        const batchResults = await Promise.all(batch.map(worker));
        results.push(...batchResults);
    }

    return results;
};

const candleValue = (candle, applyTo = 'close') => {
    const key = ['open', 'high', 'low', 'close'].includes(applyTo) ? applyTo : 'close';
    return Number(candle?.[key]);
};

const calculateBollingerAt = (candles, config) => {
    const period = normalizePositiveInt(config.period, 10, 200);
    const deviation = Number.isFinite(Number(config.deviation)) ? Number(config.deviation) : 0.9;
    const shift = Math.max(0, Math.floor(Number(config.shift) || 0));
    const targetIndex = candles.length - 2 - shift;
    const start = targetIndex - period + 1;

    if (targetIndex < 0 || start < 0) {
        return null;
    }

    const values = candles.slice(start, targetIndex + 1).map(candle => candleValue(candle, config.applyTo));

    if (values.length !== period || values.some(value => !Number.isFinite(value))) {
        return null;
    }

    const middle = values.reduce((total, value) => total + value, 0) / period;
    const variance = values.reduce((total, value) => total + (value - middle) ** 2, 0) / period;
    const standardDeviation = Math.sqrt(variance);
    const upper = middle + standardDeviation * deviation;
    const lower = middle - standardDeviation * deviation;
    const price = values[values.length - 1];
    const targetCandle = candles[targetIndex];

    return {
        lower,
        middle,
        price,
        targetCandle,
        upper,
    };
};

const scanOneMarket = async (market, historyCount) => {
    const history = await fetchTickHistory({ symbol: market.symbol, count: historyCount });
    const prices = (history.prices || []).map(Number).filter(Number.isFinite);
    const times = history.times || [];
    const digits = prices.map(price => getLastDigit(price, market.pipSize));
    const rfTicks = toRfTicks(prices);

    return {
        ...market,
        prices,
        digits,
        rfTicks,
        lastEpoch: Number(times[times.length - 1]) || 0,
        movementScore: getMovementScore(prices),
        historyCount: prices.length,
    };
};

const scoreDigitBalance = digits => {
    if (!digits.length) {
        return 0;
    }

    const counts = Array.from({ length: 10 }, (_, digit) => digits.filter(value => Number(value) === digit).length);
    const ideal = digits.length / 10;
    const distance = counts.reduce((total, count) => total + Math.abs(count - ideal), 0);

    return Math.max(0, 100 - distance);
};

const scoreQualityMarket = async (market, rawConfig, historyCount, granularity) => {
    const quality = rawConfig.quality || 'strongest_movement';
    const entry = await scanOneMarket(market, historyCount);
    const period = normalizePositiveInt(rawConfig.period, 10, 200);
    const deviation = Number.isFinite(Number(rawConfig.deviation)) ? Number(rawConfig.deviation) : 0.9;
    const shift = Math.max(0, Math.floor(Number(rawConfig.shift) || 0));
    const candleCount = Math.max(DEFAULT_CANDLE_COUNT, period + shift + 10);
    let score = entry.movementScore;
    let matched = entry.historyCount > 1;
    let reason = `${entry.displayName}: movement score ${score.toFixed(5)}`;

    if (quality === 'digit_balance') {
        score = scoreDigitBalance(entry.digits);
        matched = entry.historyCount > 1;
        reason = `${entry.displayName}: digit balance score ${score.toFixed(2)} from ${entry.historyCount} ticks`;
    }

    if (quality === 'bollinger_rise_breakout' || quality === 'bollinger_fall_breakout') {
        const candles = await fetchCandleHistory({
            symbol: market.symbol,
            count: candleCount,
            granularity,
        });
        const bands = calculateBollingerAt(candles, {
            applyTo: rawConfig.applyTo || 'close',
            deviation,
            period,
            shift,
        });
        const isRise = quality === 'bollinger_rise_breakout';
        const breakoutConfirmed = Boolean(bands && (isRise ? bands.price > bands.upper : bands.price < bands.lower));
        const breakoutDistance = breakoutConfirmed
            ? Math.abs(bands.price - (isRise ? bands.upper : bands.lower))
            : 0;
        const priorClose = Number(candles[candles.length - 3 - shift]?.close);
        const momentumScore =
            breakoutConfirmed && Number.isFinite(priorClose)
                ? Math.max(0, isRise ? bands.price - priorClose : priorClose - bands.price)
                : 0;

        score = breakoutDistance + momentumScore + entry.movementScore;
        matched = breakoutConfirmed;
        reason = breakoutConfirmed
            ? `${entry.displayName}: ${isRise ? 'closed above upper' : 'closed below lower'} Bollinger Band, score ${score.toFixed(5)}`
            : `${entry.displayName}: no confirmed ${isRise ? 'Rise' : 'Fall'} Bollinger breakout`;

        return {
            ...entry,
            candles,
            bollingerRiseConfirmed: isRise ? breakoutConfirmed : false,
            bollingerFallConfirmed: isRise ? false : breakoutConfirmed,
            breakoutDistance,
            lastEpoch: Number(bands?.targetCandle?.epoch) || entry.lastEpoch,
            matched,
            movementScore: score,
            quality,
            qualityReason: reason,
            qualityScore: score,
        };
    }

    return {
        ...entry,
        matched,
        quality,
        qualityReason: reason,
        qualityScore: score,
    };
};

export const advancedScanMarket = async (tradeEngine, rawConfig = {}) => {
    const requestedSymbol = rawConfig.symbol || tradeEngine.options?.symbol || tradeEngine.symbol;
    const historyCount = normalizePositiveInt(rawConfig.historyCount, DEFAULT_HISTORY_COUNT, MAX_HISTORY_COUNT);
    const state = ensureScannerState(tradeEngine);

    if (!requestedSymbol) {
        state.errors = ['No market symbol selected'];
        return {
            scanned: 0,
            bestSymbol: state.bestSymbol || '',
            bestDisplayName: state.bestDisplayName || '',
            errors: 1,
        };
    }

    const activeSymbols = await getActiveSymbols();
    const activeSymbol = activeSymbols.find(symbol => getSymbolCode(symbol) === requestedSymbol) || {};
    const market = {
        symbol: requestedSymbol,
        displayName: activeSymbol.display_name || activeSymbol.symbol_display_name || requestedSymbol,
        market: activeSymbol.market_display_name || activeSymbol.market || '',
        submarket: activeSymbol.submarket_display_name || activeSymbol.submarket || '',
        pipSize: Number(activeSymbol.pip_size ?? activeSymbol.pip ?? 2),
    };

    state.scannedAt = Date.now();
    state.errors = [];

    try {
        const entry = await scanOneMarket(market, historyCount);
        state.markets = {
            ...state.markets,
            [entry.symbol]: entry,
        };
        state.bestSymbol = entry.symbol;
        state.bestDisplayName = entry.displayName;

        return {
            scanned: 1,
            bestSymbol: state.bestSymbol,
            bestDisplayName: state.bestDisplayName,
            errors: 0,
        };
    } catch (error) {
        state.errors = [`${requestedSymbol}: ${error?.message || 'history unavailable'}`];

        return {
            scanned: 0,
            bestSymbol: state.bestSymbol || '',
            bestDisplayName: state.bestDisplayName || '',
            errors: 1,
        };
    }
};

export const advancedScanMarkets = async (tradeEngine, rawConfig = {}) => {
    const group = rawConfig.group || 'continuous_indices';
    const maxMarkets = normalizePositiveInt(rawConfig.maxMarkets, DEFAULT_SCAN_LIMIT, MAX_SCAN_LIMIT);
    const historyCount = normalizePositiveInt(rawConfig.historyCount, DEFAULT_HISTORY_COUNT, MAX_HISTORY_COUNT);
    const state = ensureScannerState(tradeEngine);
    const symbols = (await getAdvancedMarketGroupSymbols(group)).slice(0, maxMarkets);

    state.lastGroup = group;
    state.scannedAt = Date.now();
    state.errors = [];

    const marketEntries = await Promise.all(
        symbols.map(async market => {
            try {
                return await scanOneMarket(market, historyCount);
            } catch (error) {
                state.errors.push(`${market.symbol}: ${error?.message || 'history unavailable'}`);
                return {
                    ...market,
                    prices: [],
                    digits: [],
                    rfTicks: [],
                    lastEpoch: 0,
                    movementScore: 0,
                    historyCount: 0,
                };
            }
        })
    );

    state.markets = marketEntries.reduce((accumulator, market) => {
        accumulator[market.symbol] = market;
        return accumulator;
    }, {});

    const best = marketEntries
        .filter(market => market.historyCount > 1)
        .sort((first, second) => {
            if (second.movementScore !== first.movementScore) {
                return second.movementScore - first.movementScore;
            }

            return second.lastEpoch - first.lastEpoch;
        })[0];

    state.bestSymbol = best?.symbol || '';
    state.bestDisplayName = best?.displayName || state.bestSymbol;

    return {
        scanned: marketEntries.length,
        bestSymbol: state.bestSymbol,
        bestDisplayName: state.bestDisplayName,
        errors: state.errors.length,
    };
};

export const advancedScanMarketGroupQuality = async (tradeEngine, rawConfig = {}) => {
    const group = rawConfig.group || 'continuous_indices';
    const maxMarkets = normalizePositiveInt(rawConfig.maxMarkets, MAX_SCAN_LIMIT, MAX_SCAN_LIMIT);
    const historyCount = normalizePositiveInt(rawConfig.historyCount, DEFAULT_QUALITY_HISTORY_COUNT, MAX_HISTORY_COUNT);
    const batchSize = normalizePositiveInt(rawConfig.batchSize, DEFAULT_SCAN_BATCH_SIZE, 10);
    const timeframe = rawConfig.timeframe || 'default';
    const granularity = timeframe === 'default' ? tradeEngine.options?.candleInterval || 60 : timeframe;
    const state = ensureScannerState(tradeEngine);

    if (shouldReleaseScannerLock(tradeEngine) || isScannerLockStale(tradeEngine, state)) {
        releaseScannerLock(state);
    } else if (state.lockedSymbol && rawConfig.sleepDuringTrade !== false) {
        return getLockedScanResult(state);
    } else if (hasActiveBollingerCycle(tradeEngine) && state.bestSymbol && rawConfig.sleepDuringTrade !== false) {
        state.cyclePhase = 'trading';
        return getLockedScanResult(state);
    }

    const symbols = (await getAdvancedMarketGroupSymbols(group)).slice(0, maxMarkets);

    state.cyclePhase = 'scanning';
    state.lastGroup = group;
    state.lastQuality = rawConfig.quality || 'strongest_movement';
    state.scannedAt = Date.now();
    state.errors = [];

    const marketEntries = await runInBatches(symbols, batchSize, async market => {
        try {
            return await scoreQualityMarket(market, rawConfig, historyCount, granularity);
        } catch (error) {
            const reason = `${market.symbol}: ${error?.message || 'quality scan unavailable'}`;
            state.errors.push(reason);
            return {
                ...market,
                prices: [],
                digits: [],
                rfTicks: [],
                lastEpoch: 0,
                matched: false,
                movementScore: 0,
                quality: rawConfig.quality || 'strongest_movement',
                qualityReason: reason,
                qualityScore: 0,
                historyCount: 0,
            };
        }
    });

    state.markets = {
        ...(state.markets || {}),
        ...marketEntries.reduce((accumulator, market) => {
            accumulator[market.symbol] = {
                ...(state.markets?.[market.symbol] || {}),
                ...market,
            };
            return accumulator;
        }, {}),
    };

    const matchedMarkets = marketEntries.filter(market => market.matched && market.historyCount > 1);
    const best = matchedMarkets.sort((first, second) => {
        if (second.qualityScore !== first.qualityScore) {
            return second.qualityScore - first.qualityScore;
        }

        return second.lastEpoch - first.lastEpoch;
    })[0];

    state.matchedCount = matchedMarkets.length;

    if (best) {
        lockBestMarket(state, best);
    } else {
        state.bestSymbol = '';
        state.bestDisplayName = '';
        state.bestReason = `${ADVANCED_MARKET_GROUPS[group] || group}: no market matched the selected quality`;
        state.bestScore = 0;
        state.bestStrategy = '';
        state.cyclePhase = 'scanning';
    }

    return {
        scanned: marketEntries.length,
        matched: matchedMarkets.length,
        bestSymbol: state.bestSymbol,
        bestDisplayName: state.bestDisplayName,
        bestReason: state.bestReason,
        bestScore: state.bestScore,
        errors: state.errors.length,
    };
};

const advancedScanBollingerBreakoutMarkets = async (tradeEngine, rawConfig = {}, direction = 'rise') => {
    const group = rawConfig.group || 'continuous_indices';
    const maxMarkets = normalizePositiveInt(rawConfig.maxMarkets, DEFAULT_SCAN_LIMIT, MAX_SCAN_LIMIT);
    const period = normalizePositiveInt(rawConfig.period, 10, 200);
    const deviation = Number.isFinite(Number(rawConfig.deviation)) ? Number(rawConfig.deviation) : 0.9;
    const shift = Math.max(0, Math.floor(Number(rawConfig.shift) || 0));
    const timeframe = rawConfig.timeframe || 'default';
    const granularity = timeframe === 'default' ? tradeEngine.options?.candleInterval || 60 : timeframe;
    const candleCount = Math.max(DEFAULT_CANDLE_COUNT, period + shift + 10);
    const state = ensureScannerState(tradeEngine);
    const isRise = direction !== 'fall';
    const strategyName = isRise ? 'bollinger_rise_breakout' : 'bollinger_fall_breakout';

    if (hasActiveBollingerCycle(tradeEngine) && state.bestSymbol) {
        return {
            scanned: 0,
            matched: state.bestStrategy === strategyName ? 1 : 0,
            bestSymbol: state.bestSymbol,
            bestDisplayName: state.bestDisplayName,
            errors: 0,
            sleeping: true,
        };
    }

    const symbols = (await getAdvancedMarketGroupSymbols(group)).slice(0, maxMarkets);

    state.lastGroup = group;
    state.scannedAt = Date.now();
    state.errors = [];

    const marketEntries = await Promise.all(
        symbols.map(async market => {
            try {
                const candles = await fetchCandleHistory({
                    symbol: market.symbol,
                    count: candleCount,
                    granularity,
                });
                const bands = calculateBollingerAt(candles, {
                    applyTo: rawConfig.applyTo || 'close',
                    deviation,
                    period,
                    shift,
                });
                const breakoutConfirmed = Boolean(bands && (isRise ? bands.price > bands.upper : bands.price < bands.lower));
                const breakoutDistance = breakoutConfirmed
                    ? Math.abs(bands.price - (isRise ? bands.upper : bands.lower))
                    : 0;
                const priorClose = Number(candles[candles.length - 3 - shift]?.close);
                const momentumScore =
                    breakoutConfirmed && Number.isFinite(priorClose)
                        ? Math.max(0, isRise ? bands.price - priorClose : priorClose - bands.price)
                        : 0;

                return {
                    ...market,
                    candles,
                    historyCount: candles.length,
                    bollingerRiseConfirmed: isRise ? breakoutConfirmed : false,
                    bollingerFallConfirmed: isRise ? false : breakoutConfirmed,
                    breakoutDistance,
                    movementScore: breakoutDistance + momentumScore,
                    lastEpoch: Number(bands?.targetCandle?.epoch) || 0,
                };
            } catch (error) {
                state.errors.push(`${market.symbol}: ${error?.message || 'candle history unavailable'}`);
                return {
                    ...market,
                    candles: [],
                    historyCount: 0,
                    bollingerRiseConfirmed: false,
                    bollingerFallConfirmed: false,
                    breakoutDistance: 0,
                    movementScore: 0,
                    lastEpoch: 0,
                };
            }
        })
    );

    state.markets = {
        ...(state.markets || {}),
        ...marketEntries.reduce((accumulator, market) => {
            accumulator[market.symbol] = {
                ...(state.markets?.[market.symbol] || {}),
                ...market,
            };
            return accumulator;
        }, {}),
    };

    const best = marketEntries
        .filter(market => (isRise ? market.bollingerRiseConfirmed : market.bollingerFallConfirmed))
        .sort((first, second) => {
            if (second.movementScore !== first.movementScore) {
                return second.movementScore - first.movementScore;
            }

            return second.lastEpoch - first.lastEpoch;
        })[0];

    state.bestSymbol = best?.symbol || '';
    state.bestDisplayName = best?.displayName || state.bestSymbol;
    state.bestStrategy = best ? strategyName : '';

    return {
        scanned: marketEntries.length,
        matched: marketEntries.filter(market => (isRise ? market.bollingerRiseConfirmed : market.bollingerFallConfirmed)).length,
        bestSymbol: state.bestSymbol,
        bestDisplayName: state.bestDisplayName,
        errors: state.errors.length,
    };
};

export const advancedScanBollingerRiseMarkets = (tradeEngine, rawConfig = {}) =>
    advancedScanBollingerBreakoutMarkets(tradeEngine, rawConfig, 'rise');

export const advancedScanBollingerFallMarkets = (tradeEngine, rawConfig = {}) =>
    advancedScanBollingerBreakoutMarkets(tradeEngine, rawConfig, 'fall');

const getMarketState = (tradeEngine, symbol) => {
    const state = ensureScannerState(tradeEngine);
    const marketSymbol = symbol || state.bestSymbol;
    return marketSymbol ? state.markets[marketSymbol] : null;
};

export const getAdvancedBestMarketSymbol = tradeEngine => ensureScannerState(tradeEngine).bestSymbol || '';

export const getAdvancedBestMarketName = tradeEngine => ensureScannerState(tradeEngine).bestDisplayName || '';

export const getAdvancedBestMarketFound = tradeEngine => Boolean(ensureScannerState(tradeEngine).bestSymbol);

export const getAdvancedBestMarketScore = tradeEngine => ensureScannerState(tradeEngine).bestScore || 0;

export const getAdvancedBestMarketReason = tradeEngine => ensureScannerState(tradeEngine).bestReason || '';

export const getAdvancedScanSummary = tradeEngine => {
    const state = ensureScannerState(tradeEngine);
    const marketCount = Object.keys(state.markets || {}).length;
    const groupName = ADVANCED_MARKET_GROUPS[state.lastGroup] || state.lastGroup || 'Markets';

    if (state.lockedSymbol) {
        return `${groupName}: locked ${state.lockedDisplayName || state.lockedSymbol}, scanner sleeping`;
    }

    if (!marketCount) {
        return `${groupName}: no scanned markets yet`;
    }

    return `${groupName}: scanned ${marketCount}, matched ${state.matchedCount || 0}, best ${
        state.bestDisplayName || state.bestSymbol || 'none'
    }`;
};

export const getAdvancedQualityScanDetails = tradeEngine => {
    const state = ensureScannerState(tradeEngine);
    const summary = getAdvancedScanSummary(tradeEngine);
    const reason = state.bestReason || 'No quality reason yet';

    return `${summary}. ${reason}`;
};

export const getAdvancedLatestRfTicks = (tradeEngine, count, symbol = '') => {
    const limit = normalizePositiveInt(count, 20, MAX_HISTORY_COUNT);
    const market = getMarketState(tradeEngine, symbol);

    return (market?.rfTicks || []).slice(-limit).join(' ');
};

export const getAdvancedLatestDigits = (tradeEngine, count, symbol = '') => {
    const limit = normalizePositiveInt(count, 20, MAX_HISTORY_COUNT);
    const market = getMarketState(tradeEngine, symbol);

    return (market?.digits || []).slice(-limit).join(' ');
};

export const switchToAdvancedMarket = (tradeEngine, symbol) => {
    const marketSymbol = symbol || getAdvancedBestMarketSymbol(tradeEngine);

    if (!marketSymbol) {
        return false;
    }

    tradeEngine.init(api_base.token, {
        ...tradeEngine.options,
        symbol: marketSymbol,
        contractTypes: tradeEngine.options?.contractTypes || window.BinaryBotPrivateContractTypes || [],
        candleInterval: tradeEngine.options?.candleInterval || window.BinaryBotPrivateCandleInterval || 'FALSE',
        shouldRestartOnError:
            tradeEngine.options?.shouldRestartOnError || window.BinaryBotPrivateRestartOnError || false,
        timeMachineEnabled: tradeEngine.options?.timeMachineEnabled || window.BinaryBotPrivateTimeMachine || false,
        fastTickExecutionEnabled:
            tradeEngine.options?.fastTickExecutionEnabled || window.BinaryBotPrivateFastTickExecutionEnabled || false,
    });

    return true;
};

export const switchToAdvancedBestMarket = tradeEngine => switchToAdvancedMarket(tradeEngine, getAdvancedBestMarketSymbol(tradeEngine));
