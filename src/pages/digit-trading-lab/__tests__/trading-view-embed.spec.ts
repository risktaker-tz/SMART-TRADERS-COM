// Trading View embedding helpers — symbol mapping + embed URL. The mapping
// mirrors TradingView's own symbol search for exchange "Deriv", expressed in
// TradingView's canonical `<EXCHANGE>:<SYMBOL>` form (verified live: bare
// concatenated names render "This symbol doesn't exist").
import { buildTradingViewEmbedUrl, toTradingViewSymbol } from '../trading-view-embed';

describe('Trading View symbol mapping', () => {
    it.each([
        ['BOOM1000', 'DERIV:BOOM_1000_INDEX'],
        ['BOOM500', 'DERIV:BOOM_500_INDEX'],
        ['BOOM150N', 'DERIV:BOOM_150_INDEX'],
        ['BOOM100', 'DERIV:BOOM_100_INDEX'],
        ['BOOM99', 'DERIV:BOOM_99_INDEX'],
        ['CRASH600', 'DERIV:CRASH_600_INDEX'],
        ['CRASH150N', 'DERIV:CRASH_150_INDEX'],
        ['CRASH1000', 'DERIV:CRASH_1000_INDEX'],
        ['CRASH99', 'DERIV:CRASH_99_INDEX'],
        ['R_100', 'DERIV:VOLATILITY_100_INDEX'],
        ['R_25', 'DERIV:VOLATILITY_25_INDEX'],
        ['1HZ10V', 'DERIV:VOLATILITY_10_1S_INDEX'],
        ['1HZ100V', 'DERIV:VOLATILITY_100_1S_INDEX'],
        ['JD25', 'DERIV:JUMP_25_INDEX'],
        ['STEPIDX', 'DERIV:STEP_INDEX'],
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
    it('opens the selected market directly, in the canonical exchange form, with symbol change allowed', () => {
        const url = buildTradingViewEmbedUrl({ tvSymbol: 'DERIV:BOOM_600_INDEX', dark: true });
        expect(url).toContain('https://www.tradingview.com/widgetembed/?symbol=DERIV%3ABOOM_600_INDEX');
        expect(url).toContain('theme=dark');
        expect(url).toContain('allow_symbol_change=1');
        expect(url).not.toContain('interval='); // TradingView native behaviour
    });

    it('follows the app theme', () => {
        expect(buildTradingViewEmbedUrl({ tvSymbol: 'DERIV:VOLATILITY_100_INDEX', dark: false })).toContain(
            'theme=light'
        );
    });

    it('omits the symbol for markets TradingView does not carry — TradingView opens its own', () => {
        const url = buildTradingViewEmbedUrl({ tvSymbol: null, dark: true });
        expect(url).not.toContain('symbol=');
        expect(url).toContain('theme=dark');
        expect(url).toContain('allow_symbol_change=1');
    });
});
