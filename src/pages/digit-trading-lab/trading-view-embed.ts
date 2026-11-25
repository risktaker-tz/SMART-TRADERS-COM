// Trading View embedding for the Trading Lab — symbol mapping + embed URL.
//
// Research record (verified live on 2026-11-25):
//  • charts.deriv.com (the app's existing Trading View iframe) CANNOT be
//    deep-linked to a market: its `?symbol=` / `?market=` URL parameters are
//    ignored, and the chart restores its own origin's localStorage
//    (`tradingview.chartproperties`), always opening on the market the user
//    last viewed there. Cross-origin, the lab cannot write that storage.
//  • TradingView's hosted advanced chart (widgetembed) accepts a `symbol`
//    parameter in TradingView's CANONICAL `<EXCHANGE>:<SYMBOL>` form. A bare
//    concatenated name (e.g. `DERIVBOOM_150_INDEX`) resolves the search but
//    renders "This symbol doesn't exist"; `DERIV:BOOM_150_INDEX` loads live
//    candles (verified with a real screenshot).
//  • TradingView carries every Deriv synthetic index on exchange "Deriv"
//    (symbol-search API): BOOM/CRASH incl. the 99/100 one-minute variants
//    and the N variants, VOLATILITY (+ 1S), JUMP and STEP_INDEX.
//
// The embed URL stays deliberately minimal (symbol, theme, symbol change
// allowed): everything else — interval, indicators, drawings, layout — is
// TradingView native behaviour, remembered by TradingView on its own origin.

/** TradingView's hosted full advanced chart (left toolbar + range bar). */
export const TRADINGVIEW_EMBED_BASE = 'https://www.tradingview.com/widgetembed/';

/**
 * Maps a Deriv market symbol (the lab's `active_symbols` code) to
 * TradingView's canonical symbol on exchange "Deriv" (`DERIV:<SYMBOL>`).
 * Returns null when TradingView does not carry the market — the view then
 * opens on TradingView's own last symbol instead of forcing one.
 */
export const toTradingViewSymbol = (symbol: string): string | null => {
    if (!symbol) return null;
    // BOOM1000 / CRASH600 / BOOM150N (the N variant trades the same index).
    const boomCrash = /^(BOOM|CRASH)(\d+)N?$/.exec(symbol);
    if (boomCrash) return `DERIV:${boomCrash[1]}_${boomCrash[2]}_INDEX`;
    // R_100 → Volatility 100 Index (2-second tick).
    const volatility = /^R_(\d+)$/.exec(symbol);
    if (volatility) return `DERIV:VOLATILITY_${volatility[1]}_INDEX`;
    // 1HZ100V → Volatility 100 (1s) Index.
    const oneSecond = /^1HZ(\d+)V$/.exec(symbol);
    if (oneSecond) return `DERIV:VOLATILITY_${oneSecond[1]}_1S_INDEX`;
    // JD25 → Jump 25 Index.
    const jump = /^JD(\d+)$/.exec(symbol);
    if (jump) return `DERIV:JUMP_${jump[1]}_INDEX`;
    // STEPIDX → Step Index.
    if (symbol === 'STEPIDX') return 'DERIV:STEP_INDEX';
    return null;
};

export interface TradingViewEmbedSettings {
    /** The mapped TradingView symbol, or null to let TradingView open its
     * own last/default symbol (any market can then be picked inside). */
    tvSymbol: string | null;
    /** Follows the app theme, like the SmartCharts card does. */
    dark: boolean;
}

/** Builds the widgetembed URL — minimal and native: the selected market (when
 * TradingView carries it), the app theme, and symbol change allowed so the
 * user can load ANY market TradingView offers, as it has always been. */
export const buildTradingViewEmbedUrl = (settings: TradingViewEmbedSettings): string =>
    `${TRADINGVIEW_EMBED_BASE}?` +
    (settings.tvSymbol ? `symbol=${encodeURIComponent(settings.tvSymbol)}&` : '') +
    `theme=${settings.dark ? 'dark' : 'light'}&allow_symbol_change=1`;
