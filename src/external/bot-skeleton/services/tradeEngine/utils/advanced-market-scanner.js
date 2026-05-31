import { api_base } from '../../api/api-base';

const DEFAULT_SCAN_LIMIT = 8;
const DEFAULT_HISTORY_COUNT = 80;
const MAX_SCAN_LIMIT = 24;
const MAX_HISTORY_COUNT = 1000;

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
            scannedAt: null,
            markets: {},
            errors: [],
        };
    }

    return tradeEngine.advancedMarketScanner;
};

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

const getMarketState = (tradeEngine, symbol) => {
    const state = ensureScannerState(tradeEngine);
    const marketSymbol = symbol || state.bestSymbol;
    return marketSymbol ? state.markets[marketSymbol] : null;
};

export const getAdvancedBestMarketSymbol = tradeEngine => ensureScannerState(tradeEngine).bestSymbol || '';

export const getAdvancedBestMarketName = tradeEngine => ensureScannerState(tradeEngine).bestDisplayName || '';

export const getAdvancedScanSummary = tradeEngine => {
    const state = ensureScannerState(tradeEngine);
    const marketCount = Object.keys(state.markets || {}).length;
    const groupName = ADVANCED_MARKET_GROUPS[state.lastGroup] || state.lastGroup || 'Markets';

    if (!marketCount) {
        return `${groupName}: no scanned markets yet`;
    }

    return `${groupName}: scanned ${marketCount}, best ${state.bestDisplayName || state.bestSymbol || 'none'}`;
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
