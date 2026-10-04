/**
 * Tests for the Rise/Fall Trend Identifier — the single-market adapter
 * around the High/Low Tick Auto Market Trend Scanner's trend-identification
 * logic.
 *
 * Coverage mirrors the feature spec:
 *   - defaults must equal the Auto Market Trend Scanner defaults exactly
 *   - classification mapping: qualified bullish → UPTREND, qualified
 *     bearish → DOWNTREND, everything else → CONSOLIDATING
 *   - analysis touches exactly ONE symbol (the selected Rise/Fall market)
 *     with the scanner's own candle counts and granularities
 *   - data-unavailable detection (empty candle fetches)
 *   - persistence normalization through loadAllConfigs
 *   - isolation from the High/Low Tick scanner's own config fields
 */
jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import {
    DEFAULT_CONFIG,
    loadAllConfigs,
} from '../digit-trading-engine';
import {
    DEFAULT_SCANNER_CONFIG,
    qualifyMarket,
    type CandleData,
    type MarketQualificationResult,
} from '../trend-scanner-utils';
import {
    analyzeSelectedMarketTrend,
    buildRiseFallTrendConfig,
    classifyTrend,
} from '../rise-fall-trend-identifier';

// ── Helpers (same candle generators as the scanner spec) ──

const makeBullishCandles = (count: number): CandleData[] => {
    const candles: CandleData[] = [];
    let price = 100;
    for (let i = 0; i < count; i++) {
        candles.push({
            epoch: 1700000000 + i * 3600,
            open: price,
            high: price + 1.5,
            low: price - 0.3,
            close: price + 1, // close > open → bullish candle
        });
        price += 1; // rising trend
    }
    return candles;
};

const makeBearishCandles = (count: number): CandleData[] => {
    const candles: CandleData[] = [];
    let price = 100;
    for (let i = 0; i < count; i++) {
        candles.push({
            epoch: 1700000000 + i * 3600,
            open: price,
            high: price + 0.3,
            low: price - 1.5,
            close: price - 1, // close < open → bearish candle
        });
        price -= 1; // falling trend
    }
    return candles;
};

// Mock Deriv API that logs every request and answers per-granularity.
const makeApi = (
    responses: Record<number, { candles: CandleData[] } | undefined>,
    log: Record<string, unknown>[],
) => ({
    send: async (req: Record<string, unknown>) => {
        log.push(req);
        return responses[req.granularity as number] ?? { candles: [] };
    },
});

const qualifyResult = (overrides: Partial<MarketQualificationResult>): MarketQualificationResult => ({
    symbol: 'R_100',
    displayName: 'Volatility 100 Index',
    qualified: false,
    direction: null,
    emaState: null,
    bbState: null,
    candleConfirmation: null,
    candleCount: 0,
    strength: 0,
    reason: '',
    ...overrides,
});

// ── Defaults: must equal the Auto Market Trend Scanner defaults ──

describe('Rise/Fall Trend Identifier — defaults come from the High/Low Tick scanner', () => {
    it('engine defaults match the scanner defaults field by field', () => {
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierEnabled).toBe(DEFAULT_SCANNER_CONFIG.enabled);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierEnabled).toBe(false);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierTimeframe).toBe(DEFAULT_SCANNER_CONFIG.timeframe);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierTimeframe).toBe('1h');
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierDirection).toBe(DEFAULT_SCANNER_CONFIG.direction);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierDirection).toBe('both');
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierEMA).toBe(DEFAULT_SCANNER_CONFIG.emaEnabled);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierEMA).toBe(true);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierBB).toBe(DEFAULT_SCANNER_CONFIG.bbEnabled);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierBB).toBe(true);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierCandleConfirmation).toBe(DEFAULT_SCANNER_CONFIG.candleConfirmation);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierCandleConfirmation).toBe(true);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierConfirmationCount).toBe(DEFAULT_SCANNER_CONFIG.confirmationCount);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierConfirmationCount).toBe(3);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierConfirmationTimeframe).toBe(DEFAULT_SCANNER_CONFIG.confirmationTimeframe);
        expect(DEFAULT_CONFIG.riseFallTrendIdentifierConfirmationTimeframe).toBe('1m');
    });

    it('builds a scanner-shaped trend config with the scanner fixed indicator parameters', () => {
        const trendConfig = buildRiseFallTrendConfig(DEFAULT_CONFIG);
        expect(trendConfig).toEqual({
            enabled: false,
            timeframe: '1h',
            direction: 'both',
            emaEnabled: true,
            bbEnabled: true,
            candleConfirmation: true,
            confirmationCount: 3,
            confirmationTimeframe: '1m',
            emaPeriod: 14, // scanner-fixed, not configurable
            bbPeriod: 20, // scanner-fixed, not configurable
            bbDeviation: 2, // scanner-fixed, not configurable
        });
    });

    it('maps custom Rise/Fall settings through to the scanner config shape', () => {
        const trendConfig = buildRiseFallTrendConfig({
            riseFallTrendIdentifierEnabled: true,
            riseFallTrendIdentifierTimeframe: '15m',
            riseFallTrendIdentifierDirection: 'bullish',
            riseFallTrendIdentifierEMA: false,
            riseFallTrendIdentifierBB: true,
            riseFallTrendIdentifierCandleConfirmation: true,
            riseFallTrendIdentifierConfirmationCount: 5,
            riseFallTrendIdentifierConfirmationTimeframe: '5m',
        });
        expect(trendConfig.enabled).toBe(true);
        expect(trendConfig.timeframe).toBe('15m');
        expect(trendConfig.direction).toBe('bullish');
        expect(trendConfig.emaEnabled).toBe(false);
        expect(trendConfig.bbEnabled).toBe(true);
        expect(trendConfig.candleConfirmation).toBe(true);
        expect(trendConfig.confirmationCount).toBe(5);
        expect(trendConfig.confirmationTimeframe).toBe('5m');
    });
});

// ── Classification mapping ──

describe('Rise/Fall Trend Identifier — trend classification', () => {
    it('classifies a qualified bullish market as UPTREND', () => {
        expect(classifyTrend(qualifyResult({ qualified: true, direction: 'bullish' }))).toBe('UPTREND');
    });

    it('classifies a qualified bearish market as DOWNTREND', () => {
        expect(classifyTrend(qualifyResult({ qualified: true, direction: 'bearish' }))).toBe('DOWNTREND');
    });

    it('classifies every non-qualified outcome as CONSOLIDATING', () => {
        // EMA neutral, BB neutral, EMA/BB conflict, direction filtered,
        // candle-confirmation failure — the scanner's own reasons.
        expect(classifyTrend(qualifyResult({ reason: 'EMA neutral' }))).toBe('CONSOLIDATING');
        expect(classifyTrend(qualifyResult({ reason: 'BB neutral' }))).toBe('CONSOLIDATING');
        expect(classifyTrend(qualifyResult({ reason: 'EMA/BB conflict' }))).toBe('CONSOLIDATING');
        expect(classifyTrend(qualifyResult({ reason: 'Filtered: not bullish' }))).toBe('CONSOLIDATING');
        expect(classifyTrend(qualifyResult({ reason: 'Candle confirmation failed (2/3)' }))).toBe('CONSOLIDATING');
        expect(classifyTrend(qualifyResult({ reason: 'Lower timeframe does not align with higher timeframe' }))).toBe('CONSOLIDATING');
        expect(classifyTrend(qualifyResult({ reason: 'No trend direction' }))).toBe('CONSOLIDATING');
    });

    it('classifies a market with both EMA and BB disabled as CONSOLIDATING (no trend engine)', () => {
        const higherTimeframeCandles = makeBullishCandles(25);
        const lowerTimeframeCandles = makeBullishCandles(5);
        const result = qualifyMarket('R_100', 'Volatility 100 Index', higherTimeframeCandles, lowerTimeframeCandles, {
            ...buildRiseFallTrendConfig(DEFAULT_CONFIG),
            enabled: true,
            emaEnabled: false,
            bbEnabled: false,
        });
        expect(result.qualified).toBe(false);
        expect(result.reason).toBe('No trend direction');
        expect(classifyTrend(result)).toBe('CONSOLIDATING');
    });

    it('returns null for a null result (nothing identified yet)', () => {
        expect(classifyTrend(null)).toBeNull();
    });
});

// ── Single-market analysis ──

describe('Rise/Fall Trend Identifier — selected-market-only analysis', () => {
    it('analyzes exactly the selected market with the scanner granularities and candle counts', async () => {
        const log: Record<string, unknown>[] = [];
        const api = makeApi({
            3600: { candles: makeBullishCandles(50) }, // 1h trend timeframe
            60: { candles: makeBullishCandles(10) },   // 1m confirmation timeframe
        }, log);
        const trendConfig = buildRiseFallTrendConfig(DEFAULT_CONFIG);
        const analysis = await analyzeSelectedMarketTrend(api, 'R_100', 'Volatility 100 Index', trendConfig);

        // Exactly two candle requests — both for the SAME selected symbol.
        expect(log.length).toBe(2);
        expect(log.every(req => req.ticks_history === 'R_100')).toBe(true);
        const granularities = log.map(req => req.granularity).sort((a, b) => a - b);
        expect(granularities).toEqual([60, 3600]);
        expect(log.every(req => req.style === 'candles')).toBe(true);
        expect(log.find(req => req.granularity === 3600)?.count).toBe(100);
        expect(log.find(req => req.granularity === 60)?.count).toBe(50);

        // Scanner pipeline result for the selected market.
        expect(analysis.dataAvailable).toBe(true);
        expect(analysis.result.qualified).toBe(true);
        expect(analysis.result.direction).toBe('bullish');
        expect(analysis.result.symbol).toBe('R_100');
        expect(classifyTrend(analysis.result)).toBe('UPTREND');
    });

    it('identifies a DOWNTREND for a strongly bearish selected market', async () => {
        const log: Record<string, unknown>[] = [];
        const api = makeApi({
            3600: { candles: makeBearishCandles(50) },
            60: { candles: makeBearishCandles(10) },
        }, log);
        const analysis = await analyzeSelectedMarketTrend(api, '1HZ50V', 'Volatility 50 (1s) Index', buildRiseFallTrendConfig(DEFAULT_CONFIG));
        expect(analysis.result.qualified).toBe(true);
        expect(analysis.result.direction).toBe('bearish');
        expect(classifyTrend(analysis.result)).toBe('DOWNTREND');
        expect(log.every(req => req.ticks_history === '1HZ50V')).toBe(true);
    });

    it('reports data unavailable when both candle fetches come back empty', async () => {
        const api = makeApi({}, []);
        const analysis = await analyzeSelectedMarketTrend(api, 'R_100', 'Volatility 100 Index', buildRiseFallTrendConfig(DEFAULT_CONFIG));
        expect(analysis.dataAvailable).toBe(false);
    });

    it('swallows API errors into a data-unavailable outcome (never a fake trend)', async () => {
        const api = {
            send: async () => { throw new Error('connection closed'); },
        };
        const analysis = await analyzeSelectedMarketTrend(api, 'R_100', 'Volatility 100 Index', buildRiseFallTrendConfig(DEFAULT_CONFIG));
        expect(analysis.dataAvailable).toBe(false);
    });

    it('uses the configured timeframes when they differ from the defaults', async () => {
        const log: Record<string, unknown>[] = [];
        const api = makeApi({
            900: { candles: makeBullishCandles(50) },  // 15m trend timeframe
            300: { candles: makeBullishCandles(10) },  // 5m confirmation timeframe
        }, log);
        const trendConfig = buildRiseFallTrendConfig({
            riseFallTrendIdentifierEnabled: true,
            riseFallTrendIdentifierTimeframe: '15m',
            riseFallTrendIdentifierDirection: 'both',
            riseFallTrendIdentifierEMA: true,
            riseFallTrendIdentifierBB: true,
            riseFallTrendIdentifierCandleConfirmation: true,
            riseFallTrendIdentifierConfirmationCount: 3,
            riseFallTrendIdentifierConfirmationTimeframe: '5m',
        });
        const analysis = await analyzeSelectedMarketTrend(api, 'R_100', 'Volatility 100 Index', trendConfig);
        const granularities = log.map(req => req.granularity).sort((a, b) => a - b);
        expect(granularities).toEqual([300, 900]);
        expect(analysis.dataAvailable).toBe(true);
        expect(classifyTrend(analysis.result)).toBe('UPTREND');
    });
});

// ── Persistence ──

describe('Rise/Fall Trend Identifier — persistence', () => {
    it('persists explicitly enabled settings and normalizes malformed values', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        all.rise_fall = {
            ...all.rise_fall,
            riseFallTrendIdentifierEnabled: true,
            riseFallTrendIdentifierTimeframe: '15m',
            riseFallTrendIdentifierDirection: 'bearish',
            riseFallTrendIdentifierConfirmationCount: 5,
            riseFallTrendIdentifierConfirmationTimeframe: '5m',
        };
        localStorage.setItem('digit_trading_lab_config', JSON.stringify(all));
        const reloaded = loadAllConfigs().rise_fall;
        expect(reloaded.riseFallTrendIdentifierEnabled).toBe(true);
        expect(reloaded.riseFallTrendIdentifierTimeframe).toBe('15m');
        expect(reloaded.riseFallTrendIdentifierDirection).toBe('bearish');
        expect(reloaded.riseFallTrendIdentifierConfirmationCount).toBe(5);
        expect(reloaded.riseFallTrendIdentifierConfirmationTimeframe).toBe('5m');
    });

    it('resolves missing, falsy or malformed stored values to the scanner defaults', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        localStorage.setItem('digit_trading_lab_config', JSON.stringify({
            ...all,
            rise_fall: {
                ...all.rise_fall,
                riseFallTrendIdentifierEnabled: 'yes',
                riseFallTrendIdentifierTimeframe: '2h',
                riseFallTrendIdentifierDirection: 'sideways',
                riseFallTrendIdentifierEMA: false,
                riseFallTrendIdentifierBB: false,
                riseFallTrendIdentifierCandleConfirmation: false,
                riseFallTrendIdentifierConfirmationCount: -4,
                riseFallTrendIdentifierConfirmationTimeframe: 7,
            },
        }));
        const reloaded = loadAllConfigs().rise_fall;
        expect(reloaded.riseFallTrendIdentifierEnabled).toBe(false);
        expect(reloaded.riseFallTrendIdentifierTimeframe).toBe('1h');
        expect(reloaded.riseFallTrendIdentifierDirection).toBe('both');
        expect(reloaded.riseFallTrendIdentifierEMA).toBe(false); // explicit false survives
        expect(reloaded.riseFallTrendIdentifierBB).toBe(false); // explicit false survives
        expect(reloaded.riseFallTrendIdentifierCandleConfirmation).toBe(false); // explicit false survives
        expect(reloaded.riseFallTrendIdentifierConfirmationCount).toBe(1); // clamped to minimum
        expect(reloaded.riseFallTrendIdentifierConfirmationTimeframe).toBe('1m');
    });

    it('is OFF by default for a fresh install', () => {
        localStorage.clear();
        expect(loadAllConfigs().rise_fall.riseFallTrendIdentifierEnabled).toBe(false);
    });
});

// ── Isolation from the High/Low Tick scanner ──

describe('Rise/Fall Trend Identifier — isolation from the High/Low Tick scanner', () => {
    it('does not touch the High/Low Tick scanner fields when persisted', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        const scannerBefore = { ...all.high_low_tick };
        all.rise_fall = {
            ...all.rise_fall,
            riseFallTrendIdentifierEnabled: true,
            riseFallTrendIdentifierTimeframe: '4h',
            riseFallTrendIdentifierDirection: 'bullish',
        };
        localStorage.setItem('digit_trading_lab_config', JSON.stringify(all));
        const reloaded = loadAllConfigs();
        expect(reloaded.rise_fall.riseFallTrendIdentifierEnabled).toBe(true);
        expect(reloaded.rise_fall.riseFallTrendIdentifierTimeframe).toBe('4h');
        // Scanner fields byte-identical to their defaults.
        expect(reloaded.high_low_tick.trendScannerEnabled).toBe(scannerBefore.trendScannerEnabled);
        expect(reloaded.high_low_tick.trendScannerTimeframe).toBe(scannerBefore.trendScannerTimeframe);
        expect(reloaded.high_low_tick.trendScannerDirection).toBe(scannerBefore.trendScannerDirection);
        expect(reloaded.high_low_tick.trendScannerAutoExecute).toBe(scannerBefore.trendScannerAutoExecute);
    });

    it('does not read the High/Low Tick scanner fields when building its trend config', () => {
        const trendConfig = buildRiseFallTrendConfig({
            // Scanner fields set to non-defaults — must be ignored.
            ...({
                trendScannerEnabled: true,
                trendScannerTimeframe: '4h',
                trendScannerDirection: 'bearish',
                trendScannerEMA: false,
                trendScannerBB: false,
                trendScannerCandleConfirmation: false,
                trendScannerConfirmationCount: 9,
                trendScannerConfirmationTimeframe: '30m',
            } as never),
            riseFallTrendIdentifierEnabled: false,
            riseFallTrendIdentifierTimeframe: '1h',
            riseFallTrendIdentifierDirection: 'both',
            riseFallTrendIdentifierEMA: true,
            riseFallTrendIdentifierBB: true,
            riseFallTrendIdentifierCandleConfirmation: true,
            riseFallTrendIdentifierConfirmationCount: 3,
            riseFallTrendIdentifierConfirmationTimeframe: '1m',
        });
        expect(trendConfig.enabled).toBe(false);
        expect(trendConfig.timeframe).toBe('1h');
        expect(trendConfig.direction).toBe('both');
        expect(trendConfig.emaEnabled).toBe(true);
        expect(trendConfig.bbEnabled).toBe(true);
        expect(trendConfig.candleConfirmation).toBe(true);
        expect(trendConfig.confirmationCount).toBe(3);
        expect(trendConfig.confirmationTimeframe).toBe('1m');
    });

    it('never affects trade-execution prediction requirements (informational only)', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        all.rise_fall = { ...all.rise_fall, riseFallTrendIdentifierEnabled: true };
        localStorage.setItem('digit_trading_lab_config', JSON.stringify(all));
        const reloaded = loadAllConfigs().rise_fall;
        // The Trend Identifier is an analysis layer: enabling it must not
        // change hedging, prediction or any execution-facing field.
        expect(reloaded.riseFallHedging).toBe(false);
        expect(reloaded.prediction).toBeNull();
        expect(reloaded.baseStake).toBe(DEFAULT_CONFIG.baseStake);
        expect(reloaded.mmType).toBe(DEFAULT_CONFIG.mmType);
    });
});
