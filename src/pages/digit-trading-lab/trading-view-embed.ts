// Trading View embedding for the Trading Lab — symbol mapping + embed URL.
//
// Research record (verified live on 2026-11-25):
//  • charts.deriv.com (the app's existing Trading View iframe) CANNOT be
//    deep-linked to a market: its `?symbol=` / `?market=` URL parameters are
//    ignored, and the chart restores its own origin's localStorage
//    (`tradingview.chartproperties`), always opening on the market the user
//    last viewed there. Cross-origin, the lab cannot write that storage.
//  • TradingView's hosted advanced chart (widgetembed) DOES accept a
//    `symbol` parameter, and TradingView carries every Deriv synthetic
//    index on exchange "Deriv" (symbol-search API): BOOM/CRASH incl. the
//    99/100 one-minute variants and the N variants, VOLATILITY (+ 1S),
//    JUMP and STEP_INDEX. Opening it therefore lands the user directly on
//    the lab's selected market, while TradingView itself keeps remembering
//    the user's drawings, indicators and layout on its own origin.

/** TradingView's hosted full advanced chart (left toolbar + range bar). */
export const TRADINGVIEW_EMBED_BASE = 'https://www.tradingview.com/widgetembed/';

/**
 * Maps a Deriv market symbol (the lab's `active_symbols` code) to the
 * TradingView symbol of exchange "Deriv". Returns null when TradingView
 * does not carry the market — the "Open Trading View" action stays hidden
 * then and the SmartCharts card remains the analysis surface.
 */
export const toTradingViewSymbol = (symbol: string): string | null => {
    if (!symbol) return null;
    // BOOM1000 / CRASH600 / BOOM150N (the N variant trades the same index).
    const boomCrash = /^(BOOM|CRASH)(\d+)N?$/.exec(symbol);
    if (boomCrash) return `DERIV${boomCrash[1]}_${boomCrash[2]}_INDEX`;
    // R_100 → Volatility 100 Index (2-second tick).
    const volatility = /^R_(\d+)$/.exec(symbol);
    if (volatility) return `DERIVVOLATILITY_${volatility[1]}_INDEX`;
    // 1HZ100V → Volatility 100 (1s) Index.
    const oneSecond = /^1HZ(\d+)V$/.exec(symbol);
    if (oneSecond) return `DERIVVOLATILITY_${oneSecond[1]}_1S_INDEX`;
    // JD25 → Jump 25 Index.
    const jump = /^JD(\d+)$/.exec(symbol);
    if (jump) return `DERIVJUMP_${jump[1]}_INDEX`;
    // STEPIDX → Step Index.
    if (symbol === 'STEPIDX') return 'DERIVSTEP_INDEX';
    return null;
};

export interface TradingViewEmbedSettings {
    tvSymbol: string;
    interval: string;
    dark: boolean;
}

/** Builds the widgetembed URL: full chart, drawing tools, symbol change
 * allowed (the user can also switch markets inside the view). */
export const buildTradingViewEmbedUrl = (settings: TradingViewEmbedSettings): string =>
    `${TRADINGVIEW_EMBED_BASE}?symbol=${encodeURIComponent(settings.tvSymbol)}` +
    `&interval=${encodeURIComponent(settings.interval)}` +
    `&theme=${settings.dark ? 'dark' : 'light'}` +
    '&style=1&timezone=Etc%2FUTC&withdateranges=1&hide_side_toolbar=0' +
    '&allow_symbol_change=1&hide_volume=1&save_image=0&locale=en';

/** Quick intervals mirrored from the charting conventions (TradingView codes). */
export const TRADINGVIEW_INTERVALS: { value: string; label: string }[] = [
    { value: '1', label: '1m' },
    { value: '5', label: '5m' },
    { value: '15', label: '15m' },
    { value: '30', label: '30m' },
    { value: '60', label: '1h' },
    { value: '240', label: '4h' },
    { value: 'D', label: '1D' },
];

export const TRADINGVIEW_DEFAULT_INTERVAL = '60';
export const TRADINGVIEW_INTERVAL_STORAGE_KEY = 'digit_trading_lab_tradingview_interval';

/** The user's last interval choice — remembered across sessions. */
export const readTradingViewInterval = (): string => {
    try {
        const stored = window.localStorage.getItem(TRADINGVIEW_INTERVAL_STORAGE_KEY);
        return stored && TRADINGVIEW_INTERVALS.some(entry => entry.value === stored)
            ? stored
            : TRADINGVIEW_DEFAULT_INTERVAL;
    } catch {
        return TRADINGVIEW_DEFAULT_INTERVAL;
    }
};

export const writeTradingViewInterval = (interval: string): void => {
    try {
        window.localStorage.setItem(TRADINGVIEW_INTERVAL_STORAGE_KEY, interval);
    } catch {
        /* best-effort — the chart still opens with the current interval */
    }
};
