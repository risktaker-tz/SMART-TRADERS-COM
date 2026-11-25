// Trading View embedding helpers — symbol mapping, embed URL, interval
// persistence. The mapping table mirrors TradingView's own symbol search
// for exchange "Deriv" (verified 2026-11-25).
import {
    buildTradingViewEmbedUrl,
    readTradingViewInterval,
    toTradingViewSymbol,
    TRADINGVIEW_DEFAULT_INTERVAL,
    writeTradingViewInterval,
} from '../trading-view-embed';

describe('Trading View symbol mapping', () => {
    it.each([
        ['BOOM1000', 'DERIVBOOM_1000_INDEX'],
        ['BOOM500', 'DERIVBOOM_500_INDEX'],
        ['BOOM150N', 'DERIVBOOM_150_INDEX'],
        ['BOOM100', 'DERIVBOOM_100_INDEX'],
        ['BOOM99', 'DERIVBOOM_99_INDEX'],
        ['CRASH600', 'DERIVCRASH_600_INDEX'],
        ['CRASH150N', 'DERIVCRASH_150_INDEX'],
        ['CRASH1000', 'DERIVCRASH_1000_INDEX'],
        ['CRASH99', 'DERIVCRASH_99_INDEX'],
        ['R_100', 'DERIVVOLATILITY_100_INDEX'],
        ['R_25', 'DERIVVOLATILITY_25_INDEX'],
        ['1HZ10V', 'DERIVVOLATILITY_10_1S_INDEX'],
        ['1HZ100V', 'DERIVVOLATILITY_100_1S_INDEX'],
        ['JD25', 'DERIVJUMP_25_INDEX'],
        ['STEPIDX', 'DERIVSTEP_INDEX'],
    ])('maps %s to %s', (deriv, tradingView) => {
        expect(toTradingViewSymbol(deriv)).toBe(tradingView);
    });

    it('returns null for markets TradingView does not carry', () => {
        expect(toTradingViewSymbol('')).toBeNull();
        expect(toTradingViewSymbol('MIX')).toBeNull();
        expect(toTradingViewSymbol('boom1000')).toBeNull(); // exact codes only
    });
});

describe('Trading View embed URL', () => {
    it('opens the selected market directly, with drawing tools and symbol change allowed', () => {
        const url = buildTradingViewEmbedUrl({ tvSymbol: 'DERIVBOOM_600_INDEX', interval: '15', dark: true });
        expect(url).toContain('https://www.tradingview.com/widgetembed/?symbol=DERIVBOOM_600_INDEX');
        expect(url).toContain('interval=15');
        expect(url).toContain('theme=dark');
        expect(url).toContain('allow_symbol_change=1');
        expect(url).toContain('hide_side_toolbar=0');
        expect(url).toContain('withdateranges=1');
    });

    it('follows the app theme', () => {
        expect(
            buildTradingViewEmbedUrl({ tvSymbol: 'DERIVVOLATILITY_100_INDEX', interval: '60', dark: false })
        ).toContain('theme=light');
    });
});

describe('Trading View interval persistence', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('falls back to the default and remembers the user choice', () => {
        expect(readTradingViewInterval()).toBe(TRADINGVIEW_DEFAULT_INTERVAL);
        writeTradingViewInterval('240');
        expect(readTradingViewInterval()).toBe('240');
    });

    it('ignores unknown stored intervals', () => {
        window.localStorage.setItem('digit_trading_lab_tradingview_interval', '777');
        expect(readTradingViewInterval()).toBe(TRADINGVIEW_DEFAULT_INTERVAL);
    });
});
