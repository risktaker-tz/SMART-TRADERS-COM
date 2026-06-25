import React from 'react';
import Button from '@/components/shared_ui/button';
import Input from '@/components/shared_ui/input';
import Text from '@/components/shared_ui/text';
import { api_base } from '@/external/bot-skeleton';
import { loadBotFromXmlString } from '@/utils/bot-loader';
import DBotStore from '@/external/bot-skeleton/scratch/dbot-store';
import './advanced-candle-master-filters.scss';

// ─────────────────────────────────────────────────────────────────────────────
// XML engine — reuse the same Candle Master execution bot
// ─────────────────────────────────────────────────────────────────────────────

const ACF_ENGINE_BOT_URL  = '/generated-bots/candle-master-scanner-execution-engine.xml?v=1781199500';
const ACF_ENGINE_BOT_NAME = 'CANDLE MASTER SCANNER EXECUTION ENGINE';
// The XML bot reads its locked candidates from this sessionStorage key
const ACF_HANDOFF_KEY     = 'smart-traders-candle-master-scanner';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type TScanPhase = 'idle' | 'scanning' | 'complete' | 'error';
type TSide = 'rise' | 'fall';
type TDurationUnit = 't' | 's' | 'm' | 'h' | 'd';

type TCandle = {
    open: number;
    high: number;
    low: number;
    close: number;
    epoch?: number;
};

type TMarketSymbol = {
    symbol: string;
    display_name: string;
    market?: string;
    submarket?: string;
    exchange_is_open?: boolean;
    is_trading_suspended?: boolean;
};

type TMarketGroup = {
    id: string;
    label: string;
    markets: TMarketSymbol[];
};

// EMA status per timeframe relative to the direction being evaluated
type TEmaStatus = 'confirmed' | 'neutral' | 'against';

type TTimeframeResult = {
    id: string;
    label: string;
    enabled: boolean;
    emaStatus: TEmaStatus;
    emaValue: number | null;
    upperBand: number | null;
    lowerBand: number | null;
    hasData: boolean;
};

// Candle Master BB-style result per timeframe (shown as second scoring row)
type TCmTimeframeResult = {
    id: string;
    label: string;
    enabled: boolean;
    bbStatus: 'confirmed' | 'neutral' | 'against';
    hasData: boolean;
};

type TFilterCandidate = {
    symbol: string;
    display_name: string;
    side: TSide;           // auto-detected dominant direction
    score: number;         // EMA weighted score (ACF)
    cmScore: number;       // Candle Master BB breakout score
    timeframes: TTimeframeResult[];
    cmTimeframes: TCmTimeframeResult[];  // BB-style per-tf chips
};

type TTimeframeDef = {
    id: string;
    label: string;
    granularity: number;   // seconds
    defaultEnabled: boolean;
    weight: number;        // higher = more influence on score
    candleCount: number;   // how many candles to fetch
};

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const ACF_GROUPS = [
    { id: 'random_index', label: 'Continuous Indices' },
    { id: 'random_daily', label: 'Daily Reset Indices' },
    { id: 'jump_index',   label: 'Jump Indices' },
    { id: 'step_index',   label: 'Step Indices' },
];

const DEFAULT_ENABLED_GROUPS = new Set(ACF_GROUPS.map(g => g.id));

const ACF_TIMEFRAMES: TTimeframeDef[] = [
    { id: 'MN', label: 'MN',  granularity: 2592000, defaultEnabled: false, weight: 10, candleCount: 80  },
    { id: 'W1', label: 'W1',  granularity: 604800,  defaultEnabled: false, weight: 8,  candleCount: 80  },
    { id: 'D1', label: 'D1',  granularity: 86400,   defaultEnabled: true,  weight: 6,  candleCount: 100 },
    { id: 'H4', label: 'H4',  granularity: 14400,   defaultEnabled: true,  weight: 4,  candleCount: 100 },
    { id: 'H1', label: 'H1',  granularity: 3600,    defaultEnabled: true,  weight: 3,  candleCount: 100 },
    { id: '30m', label: '30m', granularity: 1800,   defaultEnabled: false, weight: 2,  candleCount: 100 },
    { id: '15m', label: '15m', granularity: 900,    defaultEnabled: false, weight: 1.5, candleCount: 100 },
    { id: '5m',  label: '5m',  granularity: 300,    defaultEnabled: true,  weight: 1,  candleCount: 100 },
    { id: '1m',  label: '1m',  granularity: 60,     defaultEnabled: true,  weight: 0.5, candleCount: 100 },
];

// Default: D1, H4, H1, 5m, 1m enabled
const DEFAULT_ENABLED_TF_IDS = new Set(ACF_TIMEFRAMES.filter(tf => tf.defaultEnabled).map(tf => tf.id));

const ACF_SETTINGS_KEY = 'smart-traders-acf-settings-v1';

const DURATION_UNITS: Array<{ label: string; value: TDurationUnit }> = [
    { label: 'Ticks',   value: 't' },
    { label: 'Seconds', value: 's' },
    { label: 'Minutes', value: 'm' },
    { label: 'Hours',   value: 'h' },
    { label: 'Days',    value: 'd' },
];

const CANDLE_GRANULARITIES = [60, 120, 180, 300, 600, 900, 1200, 1800, 2700, 3600, 7200, 10800, 14400, 21600, 36000, 43200, 64800, 86400];

// Candle Master BB score weights per timeframe (mirrors Candle Master full-alignment weights)
const CM_TF_WEIGHTS: Record<string, number> = {
    MN: 10, W1: 8, D1: 6, H4: 4, H1: 3, '30m': 2, '15m': 1.5, '5m': 1, '1m': 0.5,
};

const BB_STATUS_LABEL: Record<'confirmed' | 'neutral' | 'against', string> = {
    confirmed: 'BB breakout confirmed',
    neutral:   'BB neutral / inside bands',
    against:   'BB breakout against direction',
};

const EMA_STATUS_LABEL: Record<TEmaStatus, string> = {
    confirmed: 'EMA confirmed',
    neutral:   'EMA neutral',
    against:   'EMA against',
};

// ─────────────────────────────────────────────────────────────────────────────
// Pure utility functions (self-contained, no import from Candle Master)
// ─────────────────────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

const toNumber = (value: unknown): number => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
};

const normalizeCandles = (raw: unknown): TCandle[] => {
    if (!Array.isArray(raw)) return [];
    return raw
        .map(item => {
            const r = item as Record<string, unknown>;
            return {
                open:  toNumber(r.open),
                high:  toNumber(r.high),
                low:   toNumber(r.low),
                close: toNumber(r.close),
                epoch: typeof r.epoch === 'number' ? r.epoch : undefined,
            };
        })
        .filter(c => c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0);
};

const normalizeActiveSymbols = (activeSymbols: unknown[]): TMarketSymbol[] =>
    activeSymbols
        .map(item => {
            const r = item as Record<string, unknown>;
            const symbol = `${r.underlying_symbol || r.symbol || ''}`;
            return {
                symbol,
                display_name: `${r.display_name || symbol}`,
                market:    `${r.market    || ''}`,
                submarket: `${r.submarket || ''}`,
                exchange_is_open:      r.exchange_is_open !== false,
                is_trading_suspended:  r.is_trading_suspended === true,
            };
        })
        .filter(m => m.symbol && m.exchange_is_open && !m.is_trading_suspended);

// Standard EMA: k = 2 / (period + 1), shift = 0, applied to close prices.
// Needs at least `period` candles for a meaningful result.
// Returns null when insufficient data.
const calculateEMA = (candles: TCandle[], period: number): number | null => {
    if (candles.length < period) return null;
    const k = 2 / (period + 1);
    // Seed with SMA of the first `period` closes
    let ema = candles.slice(0, period).reduce((sum, c) => sum + c.close, 0) / period;
    for (let i = period; i < candles.length; i++) {
        ema = candles[i].close * k + ema * (1 - k);
    }
    return ema;
};

// Bollinger Bands (same formula as Candle Master — SMA ± deviation * stddev on close)
const calculateBands = (
    candles: TCandle[],
    period: number,
    deviation: number,
): { upper: number; middle: number; lower: number } | null => {
    // Use the last closed candle (index length-2) as the reference bar
    if (candles.length < period + 2) return null;
    const closedIndex = Math.max(0, candles.length - 2);
    const window = candles.slice(closedIndex - period + 1, closedIndex + 1);
    if (window.length < period) return null;
    const values = window.map(c => c.close);
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / values.length;
    const std = Math.sqrt(variance);
    return { upper: mean + deviation * std, middle: mean, lower: mean - deviation * std };
};

// Determine EMA directional status vs Bollinger Bands.
// For a Rise candidate:
//   EMA < lower band  → confirmed (bullish — EMA pulled below oversold band)
//   EMA > upper band  → against   (bearish pressure contradicts Rise)
//   otherwise         → neutral
// For a Fall candidate: mirrored logic.
const getEmaStatus = (emaValue: number, upper: number, lower: number, side: TSide): TEmaStatus => {
    if (side === 'rise') {
        if (emaValue < lower) return 'confirmed';
        if (emaValue > upper) return 'against';
        return 'neutral';
    } else {
        if (emaValue > upper) return 'confirmed';
        if (emaValue < lower) return 'against';
        return 'neutral';
    }
};

// Weighted directional score for one side across all enabled timeframes.
// confirmed = +weight, neutral = 0, against = -weight * 0.5 (penalised but not as much as confirmed gains)
const scoreForSide = (timeframeResults: TTimeframeResult[], tfDefs: TTimeframeDef[], side: TSide): number => {
    let total = 0;
    timeframeResults.forEach(tf => {
        if (!tf.enabled || !tf.hasData) return;
        const def = tfDefs.find(d => d.id === tf.id);
        if (!def) return;
        // The status stored in the candidate is computed for the WINNING side later;
        // here we compute a hypothetical score for the given side argument.
        // Re-derive from raw values:
        if (tf.emaValue === null || tf.upperBand === null || tf.lowerBand === null) return;
        const status = getEmaStatus(tf.emaValue, tf.upperBand, tf.lowerBand, side);
        if (status === 'confirmed') total += def.weight;
        if (status === 'against')   total -= def.weight * 0.5;
    });
    return total;
};

// ─────────────────────────────────────────────────────────────────────────────
// Timing helpers — ported from Candle Master (identical logic)
// ─────────────────────────────────────────────────────────────────────────────

const durationUnitValues = new Set<TDurationUnit>(['t', 's', 'm', 'h', 'd']);
const normalizeDurationUnit = (value: unknown, fallback: TDurationUnit): TDurationUnit =>
    durationUnitValues.has(value as TDurationUnit) ? (value as TDurationUnit) : fallback;

const getDurationSeconds = (duration: string, unit: TDurationUnit): number => {
    const n = Math.max(1, Math.round(Number(duration) || 1));
    if (unit === 's') return n;
    if (unit === 'm') return n * 60;
    if (unit === 'h') return n * 3600;
    if (unit === 'd') return n * 86400;
    return 900; // ticks → default 15m
};

const getNearestCandleGranularity = (duration: string, unit: TDurationUnit): number => {
    const seconds = getDurationSeconds(duration, unit);
    if (unit === 't') return 900;
    return CANDLE_GRANULARITIES.reduce((closest, candidate) =>
        Math.abs(candidate - seconds) < Math.abs(closest - seconds) ? candidate : closest
    );
};

const CANDLE_TIMEFRAME_MODES = new Set([
    '60','120','180','300','600','900','1200','1800','2700','3600',
    '7200','10800','14400','21600','36000','43200','64800','86400',
    '604800','2592000',
]);
const getCandleTimeframeMode = (duration: string, unit: TDurationUnit): string => {
    const seconds = `${getDurationSeconds(duration, unit)}`;
    return CANDLE_TIMEFRAME_MODES.has(seconds) ? seconds : 'custom';
};

const getXmlDurationUnit = (unit: TDurationUnit): string => {
    if (unit === 't') return 't';
    if (unit === 's') return 's';
    if (unit === 'h') return 'h';
    if (unit === 'd') return 'd';
    return 'm';
};

const safeStorage = (type: 'localStorage' | 'sessionStorage'): Storage | null => {
    if (typeof window === 'undefined') return null;
    try {
        const s = window[type];
        const k = '__acf_test__';
        s.setItem(k, '1');
        s.removeItem(k);
        return s;
    } catch {
        return null;
    }
};

// ─────────────────────────────────────────────────────────────────────────────
// Settings persistence
// ─────────────────────────────────────────────────────────────────────────────

type TSettings = {
    emaPeriod: string;
    bbPeriod: string;
    bbDeviation: string;
    enabledTfIds: string[];
    selectedGroupIds: string[];
    expandedGroupId: string;
    // Trading execution settings (mirrors Candle Master)
    stake: string;
    martingale: string;
    profitCycles: string;
    bbTime: string;
    bbTimeUnit: TDurationUnit;
    entryCandleTime: string;
    entryCandleUnit: TDurationUnit;
    purchaseDuration: string;
    purchaseDurationUnit: TDurationUnit;
};

const DEFAULT_SETTINGS: TSettings = {
    emaPeriod:      '50',
    bbPeriod:       '20',
    bbDeviation:    '2',
    enabledTfIds:   Array.from(DEFAULT_ENABLED_TF_IDS),
    selectedGroupIds: Array.from(DEFAULT_ENABLED_GROUPS),
    expandedGroupId:  '',
    // Trading execution defaults — same as Candle Master
    stake:               '1',
    martingale:          '2',
    profitCycles:        '1',
    bbTime:              '15',
    bbTimeUnit:          'm',
    entryCandleTime:     '15',
    entryCandleUnit:     'm',
    purchaseDuration:    '14',
    purchaseDurationUnit: 'm',
};

const readSettings = (): TSettings => {
    try {
        const raw = safeStorage('sessionStorage')?.getItem(ACF_SETTINGS_KEY);
        if (!raw) return DEFAULT_SETTINGS;
        const parsed = JSON.parse(raw) as Partial<TSettings>;
        return {
            emaPeriod:    typeof parsed.emaPeriod   === 'string' ? parsed.emaPeriod   : DEFAULT_SETTINGS.emaPeriod,
            bbPeriod:     typeof parsed.bbPeriod    === 'string' ? parsed.bbPeriod    : DEFAULT_SETTINGS.bbPeriod,
            bbDeviation:  typeof parsed.bbDeviation === 'string' ? parsed.bbDeviation : DEFAULT_SETTINGS.bbDeviation,
            enabledTfIds:
                Array.isArray(parsed.enabledTfIds) && parsed.enabledTfIds.length
                    ? parsed.enabledTfIds.filter(id => typeof id === 'string')
                    : DEFAULT_SETTINGS.enabledTfIds,
            selectedGroupIds:
                Array.isArray(parsed.selectedGroupIds) && parsed.selectedGroupIds.length
                    ? parsed.selectedGroupIds.filter(id => typeof id === 'string')
                    : DEFAULT_SETTINGS.selectedGroupIds,
            expandedGroupId:
                typeof parsed.expandedGroupId === 'string' ? parsed.expandedGroupId : DEFAULT_SETTINGS.expandedGroupId,
            stake:               typeof parsed.stake               === 'string' ? parsed.stake               : DEFAULT_SETTINGS.stake,
            martingale:          typeof parsed.martingale          === 'string' ? parsed.martingale          : DEFAULT_SETTINGS.martingale,
            profitCycles:        typeof parsed.profitCycles        === 'string' ? parsed.profitCycles        : DEFAULT_SETTINGS.profitCycles,
            bbTime:              typeof parsed.bbTime              === 'string' ? parsed.bbTime              : DEFAULT_SETTINGS.bbTime,
            bbTimeUnit:          normalizeDurationUnit(parsed.bbTimeUnit,          DEFAULT_SETTINGS.bbTimeUnit),
            entryCandleTime:     typeof parsed.entryCandleTime     === 'string' ? parsed.entryCandleTime     : DEFAULT_SETTINGS.entryCandleTime,
            entryCandleUnit:     normalizeDurationUnit(parsed.entryCandleUnit,     DEFAULT_SETTINGS.entryCandleUnit),
            purchaseDuration:    typeof parsed.purchaseDuration    === 'string' ? parsed.purchaseDuration    : DEFAULT_SETTINGS.purchaseDuration,
            purchaseDurationUnit: normalizeDurationUnit(parsed.purchaseDurationUnit, DEFAULT_SETTINGS.purchaseDurationUnit),
        };
    } catch {
        return DEFAULT_SETTINGS;
    }
};

const writeSettings = (s: TSettings) => {
    try {
        safeStorage('sessionStorage')?.setItem(ACF_SETTINGS_KEY, JSON.stringify(s));
    } catch { /* storage failures must never block UI */ }
};

// ─────────────────────────────────────────────────────────────────────────────
// Market fetching (self-contained copy — no import from Candle Master)
// ─────────────────────────────────────────────────────────────────────────────

const fetchAllMarkets = async (): Promise<TMarketSymbol[]> => {
    let activeSymbols = Array.isArray(api_base.active_symbols) ? api_base.active_symbols : [];
    if (!activeSymbols.length && api_base.active_symbols_promise) {
        await (api_base.active_symbols_promise as Promise<unknown>).catch(() => undefined);
        activeSymbols = Array.isArray(api_base.active_symbols) ? api_base.active_symbols : [];
    }
    if (!activeSymbols.length && api_base.api) {
        const response = await api_base.api.send({ active_symbols: 'brief' });
        const symbols = (response as { active_symbols?: unknown[] }).active_symbols;
        activeSymbols = Array.isArray(symbols) ? symbols : [];
        if (activeSymbols.length) api_base.active_symbols = activeSymbols;
    }
    return normalizeActiveSymbols(activeSymbols as unknown[]).filter(m =>
        DEFAULT_ENABLED_GROUPS.has(m.submarket || m.market || 'other')
    );
};

const groupMarkets = (markets: TMarketSymbol[]): TMarketGroup[] => {
    const grouped = new Map<string, TMarketGroup>();
    ACF_GROUPS.forEach(g => grouped.set(g.id, { ...g, markets: [] }));
    markets.forEach(m => {
        const id = m.submarket || m.market || 'other';
        const existing = grouped.get(id);
        if (existing) existing.markets.push(m);
    });
    return ACF_GROUPS.map(g => grouped.get(g.id)).filter((g): g is TMarketGroup => Boolean(g));
};

const getMarketsForGroups = (markets: TMarketSymbol[], selectedGroupIds: string[]): TMarketSymbol[] => {
    const selected = new Set(selectedGroupIds);
    return markets.filter(m => selected.has(m.submarket || m.market || 'other'));
};

// ─────────────────────────────────────────────────────────────────────────────
// XML DOM helpers (same pattern as Candle Master — mutate the bot in-memory)
// ─────────────────────────────────────────────────────────────────────────────

const setNumberShadow = (xmlDoc: XMLDocument, shadowId: string, value: string) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return;
    const field = xmlDoc.querySelector(`shadow#${shadowId} > field[name="NUM"]`);
    if (field) field.textContent = `${numeric}`;
};

const setField = (xmlDoc: XMLDocument, blockId: string, fieldName: string, value: string) => {
    const field = xmlDoc.querySelector(`block#${blockId} > field[name="${fieldName}"]`);
    if (field) field.textContent = value;
};

const autoStartLoadedBot = async () => {
    await sleep(900);
    const runPanel = DBotStore?.instance?.run_panel;
    if (!runPanel || runPanel.is_running) return;
    await runPanel.onRunButtonClick();
};

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

const AdvancedCandleMasterFilters: React.FC = () => {
    const saved = React.useMemo(() => readSettings(), []);

    const [emaPeriod,      setEmaPeriod]      = React.useState(saved.emaPeriod);
    const [bbPeriod,       setBbPeriod]       = React.useState(saved.bbPeriod);
    const [bbDeviation,    setBbDeviation]    = React.useState(saved.bbDeviation);
    const [enabledTfIds,   setEnabledTfIds]   = React.useState<string[]>(saved.enabledTfIds);
    const [selectedGroupIds, setSelectedGroupIds] = React.useState<string[]>(saved.selectedGroupIds);
    const [expandedGroupId,  setExpandedGroupId]  = React.useState(saved.expandedGroupId);

    // ── Trading execution settings (same as Candle Master) ────────────────────
    const [stake,               setStake]               = React.useState(saved.stake);
    const [martingale,          setMartingale]          = React.useState(saved.martingale);
    const [profitCycles,        setProfitCycles]        = React.useState(saved.profitCycles);
    const [bbTime,              setBbTime]              = React.useState(saved.bbTime);
    const [bbTimeUnit,          setBbTimeUnit]          = React.useState<TDurationUnit>(saved.bbTimeUnit);
    const [entryCandleTime,     setEntryCandleTime]     = React.useState(saved.entryCandleTime);
    const [entryCandleUnit,     setEntryCandleUnit]     = React.useState<TDurationUnit>(saved.entryCandleUnit);
    const [purchaseDuration,    setPurchaseDuration]    = React.useState(saved.purchaseDuration);
    const [purchaseDurationUnit, setPurchaseDurationUnit] = React.useState<TDurationUnit>(saved.purchaseDurationUnit);

    const [availableMarkets, setAvailableMarkets] = React.useState<TMarketSymbol[]>([]);
    const [candidates,       setCandidates]        = React.useState<TFilterCandidate[]>([]);
    const [armedCandidates,  setArmedCandidates]   = React.useState<Set<string>>(new Set());
    const [phase,            setPhase]             = React.useState<TScanPhase>('idle');
    const [status,           setStatus]            = React.useState('Ready. Select groups and timeframes, then scan.');
    const [logs,             setLogs]              = React.useState<string[]>(['Advanced Candle Master Filters ready.']);

    const stopRequestedRef = React.useRef(false);

    // ── Persist settings on every change ──────────────────────────────────────
    React.useEffect(() => {
        writeSettings({
            emaPeriod, bbPeriod, bbDeviation, enabledTfIds, selectedGroupIds, expandedGroupId,
            stake, martingale, profitCycles,
            bbTime, bbTimeUnit, entryCandleTime, entryCandleUnit,
            purchaseDuration, purchaseDurationUnit,
        });
    }, [
        emaPeriod, bbPeriod, bbDeviation, enabledTfIds, selectedGroupIds, expandedGroupId,
        stake, martingale, profitCycles,
        bbTime, bbTimeUnit, entryCandleTime, entryCandleUnit,
        purchaseDuration, purchaseDurationUnit,
    ]);

    // ── Load markets on mount ──────────────────────────────────────────────────
    React.useEffect(() => {
        let mounted = true;
        const load = async () => {
            if (!api_base.api) await api_base.init().catch(() => undefined);
            const markets = await fetchAllMarkets().catch(() => [] as TMarketSymbol[]);
            if (!mounted) return;
            setAvailableMarkets(markets);
            const groups = groupMarkets(markets);
            setSelectedGroupIds(current => {
                const available = new Set(groups.map(g => g.id));
                const valid = current.filter(id => available.has(id));
                if (valid.length) return valid;
                return groups.map(g => g.id).filter(id => DEFAULT_ENABLED_GROUPS.has(id));
            });
        };
        load();
        return () => { mounted = false; };
    }, []);

    const marketGroups  = React.useMemo(() => groupMarkets(availableMarkets), [availableMarkets]);
    const selectedMarkets = React.useMemo(
        () => getMarketsForGroups(availableMarkets, selectedGroupIds),
        [availableMarkets, selectedGroupIds]
    );

    const appendLog = React.useCallback((msg: string) => {
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLogs(prev => [`${time} — ${msg}`, ...prev].slice(0, 60));
    }, []);

    // ── Armed candidate toggle (user checks/unchecks a ranked market) ─────────
    const toggleArmedCandidate = React.useCallback((symbol: string) => {
        setArmedCandidates(prev => {
            const next = new Set(prev);
            if (next.has(symbol)) {
                next.delete(symbol);
            } else {
                next.add(symbol);
            }
            return next;
        });
    }, []);

    const toggleGroup = React.useCallback((groupId: string) => {
        setSelectedGroupIds(current => {
            if (current.includes(groupId)) {
                const next = current.filter(id => id !== groupId);
                return next.length ? next : current;
            }
            return [...current, groupId];
        });
        setCandidates([]);
        setArmedCandidates(new Set());
        setPhase('idle');
        setStatus('Market groups updated. Run a fresh scan.');
    }, []);

    const toggleTimeframe = React.useCallback((tfId: string) => {
        setEnabledTfIds(current => {
            if (current.includes(tfId)) {
                const next = current.filter(id => id !== tfId);
                // Always keep at least one timeframe enabled
                return next.length ? next : current;
            }
            return [...current, tfId];
        });
    }, []);

    // ── Candle fetch (identical mechanism to Candle Master) ───────────────────
    const fetchCandles = React.useCallback(async (symbol: string, granularity: number, count: number): Promise<TCandle[]> => {
        if (!api_base.api) throw new Error('Deriv connection not ready.');
        const response = await api_base.api.send({
            ticks_history: symbol,
            adjust_start_time: 1,
            count,
            end: 'latest',
            granularity,
            style: 'candles',
        });
        return normalizeCandles((response as { candles?: unknown }).candles);
    }, []);

    // ── Score a single market ─────────────────────────────────────────────────
    const scoreMarket = React.useCallback(async (market: TMarketSymbol): Promise<TFilterCandidate | null> => {
        const emaP = Math.max(2, Math.round(Number(emaPeriod) || 50));
        const bbP  = Math.max(2, Math.round(Number(bbPeriod)  || 20));
        const bbD  = Math.max(0.1, Number(bbDeviation) || 2);

        // Only fetch enabled timeframes — no wasted API calls for disabled ones
        const activeTfDefs = ACF_TIMEFRAMES.filter(tf => enabledTfIds.includes(tf.id));
        if (!activeTfDefs.length) return null;

        // We need enough candles for both EMA warmup and BB window.
        // EMA needs `emaPeriod` candles; BB needs `bbPeriod + 2`.
        // Fetch the larger of the two, plus a buffer.
        const minCount = Math.max(emaP, bbP + 2) + 10;

        // Fetch all enabled timeframes in parallel (Promise.allSettled — failures → empty arrays)
        const settled = await Promise.allSettled(
            activeTfDefs.map(tf => fetchCandles(market.symbol, tf.granularity, Math.max(tf.candleCount, minCount)))
        );
        const candlesByTf = settled.map(r => r.status === 'fulfilled' ? r.value : []);

        // Build raw per-timeframe results (store ema + band values for side re-evaluation)
        const rawResults: TTimeframeResult[] = activeTfDefs.map((tf, idx) => {
            const candles = candlesByTf[idx];
            const emaValue = candles.length >= emaP ? calculateEMA(candles, emaP) : null;
            const bands    = candles.length >= bbP + 2 ? calculateBands(candles, bbP, bbD) : null;

            return {
                id:         tf.id,
                label:      tf.label,
                enabled:    true,
                emaValue,
                upperBand:  bands ? bands.upper : null,
                lowerBand:  bands ? bands.lower : null,
                hasData:    emaValue !== null && bands !== null,
                // Temporary placeholder — will be set after dominant side is determined
                emaStatus: 'neutral' as TEmaStatus,
            };
        });

        // Also include disabled timeframes as placeholders in the result (for display completeness)
        const allTfResults: TTimeframeResult[] = ACF_TIMEFRAMES.map(tf => {
            const found = rawResults.find(r => r.id === tf.id);
            if (found) return found;
            return {
                id: tf.id, label: tf.label, enabled: false,
                emaValue: null, upperBand: null, lowerBand: null,
                hasData: false, emaStatus: 'neutral' as TEmaStatus,
            };
        });

        // Determine dominant direction: compare weighted scores for rise vs fall
        const riseScore = scoreForSide(rawResults, ACF_TIMEFRAMES, 'rise');
        const fallScore = scoreForSide(rawResults, ACF_TIMEFRAMES, 'fall');
        const dominantSide: TSide = fallScore > riseScore ? 'fall' : 'rise';
        const finalScore = Math.max(riseScore, fallScore);

        // Now set the emaStatus fields for the dominant side
        allTfResults.forEach(tf => {
            if (!tf.enabled || !tf.hasData || tf.emaValue === null || tf.upperBand === null || tf.lowerBand === null) return;
            tf.emaStatus = getEmaStatus(tf.emaValue, tf.upperBand, tf.lowerBand, dominantSide);
        });

        // ── Candle Master BB-style score (second scoring dimension) ──────────
        // For each enabled timeframe, use the last-closed candle vs BB bands
        // to compute a breakout status exactly as Candle Master does.
        // BB uses period=10, deviation=0.9 (Candle Master's values).
        const CM_BB_PERIOD    = 10;
        const CM_BB_DEVIATION = 0.9;
        let cmRiseScore = 0;
        let cmFallScore = 0;

        const cmRawResults: Array<{ id: string; label: string; enabled: boolean; hasData: boolean; bands: ReturnType<typeof calculateBands>; lastClose: number | null }> =
            activeTfDefs.map((tf, idx) => {
                const candles = candlesByTf[idx];
                const bands   = candles.length >= CM_BB_PERIOD + 2 ? calculateBands(candles, CM_BB_PERIOD, CM_BB_DEVIATION) : null;
                const lastClosed = candles.length >= 2 ? candles[candles.length - 2] : (candles.length === 1 ? candles[0] : null);
                return { id: tf.id, label: tf.label, enabled: true, hasData: bands !== null && lastClosed !== null, bands, lastClose: lastClosed ? lastClosed.close : null };
            });

        cmRawResults.forEach(r => {
            if (!r.hasData || !r.bands || r.lastClose === null) return;
            const weight = CM_TF_WEIGHTS[r.id] ?? 1;
            const closeAboveUpper = r.lastClose > r.bands.upper;
            const closeBelowLower = r.lastClose < r.bands.lower;
            if (closeAboveUpper) cmFallScore += weight; // close above upper → fall candidate confirmed
            else if (closeBelowLower) cmRiseScore += weight; // close below lower → rise candidate confirmed
        });

        // CM score for the dominant ACF side
        const cmScore = dominantSide === 'rise' ? cmRiseScore : cmFallScore;

        // Build per-TF CM chips for display
        const allCmTimeframes: TCmTimeframeResult[] = ACF_TIMEFRAMES.map(tf => {
            const raw = cmRawResults.find(r => r.id === tf.id);
            if (!raw) {
                return { id: tf.id, label: tf.label, enabled: false, bbStatus: 'neutral' as const, hasData: false };
            }
            let bbStatus: 'confirmed' | 'neutral' | 'against' = 'neutral';
            if (raw.hasData && raw.bands && raw.lastClose !== null) {
                const closeAboveUpper = raw.lastClose > raw.bands.upper;
                const closeBelowLower = raw.lastClose < raw.bands.lower;
                if (dominantSide === 'rise') {
                    bbStatus = closeBelowLower ? 'confirmed' : closeAboveUpper ? 'against' : 'neutral';
                } else {
                    bbStatus = closeAboveUpper ? 'confirmed' : closeBelowLower ? 'against' : 'neutral';
                }
            }
            return {
                id:       tf.id,
                label:    tf.label,
                enabled:  raw.enabled,
                bbStatus,
                hasData:  raw.hasData,
            };
        });

        return {
            symbol:       market.symbol,
            display_name: market.display_name,
            side:         dominantSide,
            score:        Math.round(finalScore * 100) / 100,
            cmScore:      Math.round(cmScore * 100) / 100,
            timeframes:   allTfResults,
            cmTimeframes: allCmTimeframes,
        };
    }, [emaPeriod, bbPeriod, bbDeviation, enabledTfIds, fetchCandles]);

    // ── Scan ─────────────────────────────────────────────────────────────────
    const runScan = React.useCallback(async () => {
        if (phase === 'scanning') return;
        stopRequestedRef.current = false;
        setCandidates([]);
        setArmedCandidates(new Set());
        setPhase('scanning');

        try {
            if (!api_base.api) await api_base.init();
            const freshMarkets = await fetchAllMarkets();
            setAvailableMarkets(freshMarkets);
            const markets = getMarketsForGroups(freshMarkets, selectedGroupIds);

            if (!markets.length) {
                setPhase('idle');
                setStatus('No active markets found in selected groups.');
                appendLog('Scan aborted: no markets available in selected groups.');
                return;
            }

            appendLog(`Scanning ${markets.length} market(s) across ${enabledTfIds.length} enabled timeframe(s).`);
            setStatus(`Scanning 0 / ${markets.length} markets…`);

            const ranked: TFilterCandidate[] = [];

            // Batch size 2 — each market fires one concurrent request per enabled timeframe.
            // Keeping batches small prevents Deriv API rate-limit rejections.
            const BATCH = 2;
            for (let i = 0; i < markets.length; i += BATCH) {
                if (stopRequestedRef.current) break;
                const batch = markets.slice(i, i + BATCH);
                const results = await Promise.allSettled(batch.map(m => scoreMarket(m)));
                results.forEach(r => {
                    if (r.status === 'fulfilled' && r.value) ranked.push(r.value);
                });
                // Sort descending by score and show live results
                const sorted = ranked.slice().sort((a, b) => b.score - a.score);
                setCandidates(sorted);
                setStatus(`Scanning ${Math.min(i + batch.length, markets.length)} / ${markets.length} markets…`);
                await sleep(400);
            }

            const sorted = ranked.slice().sort((a, b) => b.score - a.score);
            setCandidates(sorted);
            setPhase('complete');
            setStatus(`Scan complete. ${sorted.length} market(s) ranked by EMA directional strength.`);
            appendLog(`Scan complete. ${sorted.length} market(s) ranked.`);
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'Scan failed.';
            setPhase('error');
            setStatus(msg);
            appendLog(`Error: ${msg}`);
        }
    }, [phase, selectedGroupIds, enabledTfIds, scoreMarket, appendLog]);

    const stopScan = React.useCallback(() => {
        stopRequestedRef.current = true;
        setStatus('Stopping…');
    }, []);

    const clearResults = React.useCallback(() => {
        setCandidates([]);
        setArmedCandidates(new Set());
        setPhase('idle');
        setStatus('Results cleared. Settings retained.');
        setLogs(['Advanced Candle Master Filters ready.']);
    }, []);

    const resetSettings = React.useCallback(() => {
        stopRequestedRef.current = true;
        setEmaPeriod(DEFAULT_SETTINGS.emaPeriod);
        setBbPeriod(DEFAULT_SETTINGS.bbPeriod);
        setBbDeviation(DEFAULT_SETTINGS.bbDeviation);
        setEnabledTfIds(DEFAULT_SETTINGS.enabledTfIds);
        setSelectedGroupIds(DEFAULT_SETTINGS.selectedGroupIds);
        setExpandedGroupId(DEFAULT_SETTINGS.expandedGroupId);
        setStake(DEFAULT_SETTINGS.stake);
        setMartingale(DEFAULT_SETTINGS.martingale);
        setProfitCycles(DEFAULT_SETTINGS.profitCycles);
        setBbTime(DEFAULT_SETTINGS.bbTime);
        setBbTimeUnit(DEFAULT_SETTINGS.bbTimeUnit);
        setEntryCandleTime(DEFAULT_SETTINGS.entryCandleTime);
        setEntryCandleUnit(DEFAULT_SETTINGS.entryCandleUnit);
        setPurchaseDuration(DEFAULT_SETTINGS.purchaseDuration);
        setPurchaseDurationUnit(DEFAULT_SETTINGS.purchaseDurationUnit);
        setCandidates([]);
        setArmedCandidates(new Set());
        setPhase('idle');
        setStatus('Settings reset to defaults.');
        setLogs(['Settings reset to defaults.']);
        writeSettings(DEFAULT_SETTINGS);
    }, []);

    // ── Build configured XML + write handoff to sessionStorage ────────────────
    // Reuses the Candle Master XML bot verbatim.
    // The ACF candidates are mapped into the same locked_candidates format
    // so the advanced_scanner_locked_execution block in the XML bot can read them.
    const buildConfiguredXml = React.useCallback(async () => {
        const response = await fetch(ACF_ENGINE_BOT_URL, { cache: 'no-store' });
        if (!response.ok) throw new Error('XML execution bot could not be loaded.');
        const xmlText = await response.text();
        const xmlDoc  = new DOMParser().parseFromString(xmlText, 'application/xml');
        if (xmlDoc.querySelector('parsererror')) throw new Error('XML execution bot is not valid XML.');

        // Decide which candidates to arm:
        // If the user manually checked any → use those; otherwise fall back to top-ranked.
        let finalCandidates: TFilterCandidate[];
        if (armedCandidates.size > 0) {
            finalCandidates = candidates.filter(c => armedCandidates.has(c.symbol));
        } else {
            finalCandidates = candidates.slice(0, 1);
        }

        if (!finalCandidates.length) throw new Error('No candidates selected for execution.');

        const marketCount = finalCandidates.length;
        const selectedSide = finalCandidates[0].side;

        // Compute real timing values — identical logic to Candle Master
        const defaultCandleSeconds = getNearestCandleGranularity(entryCandleTime, entryCandleUnit);
        const entrySeconds         = getDurationSeconds(entryCandleTime, entryCandleUnit);
        const bbSeconds            = getNearestCandleGranularity(bbTime, bbTimeUnit);
        const entryTimeframeMode   = getCandleTimeframeMode(entryCandleTime, entryCandleUnit);

        // Patch XML numeric shadows and fields — now using real user-configured values
        setNumberShadow(xmlDoc, 'default_candle_master_base_stake',          stake);
        setNumberShadow(xmlDoc, 'default_candle_master_current_stake',       stake);
        setNumberShadow(xmlDoc, 'default_candle_master_martingale_factor',   martingale);
        setNumberShadow(xmlDoc, 'default_candle_master_profit_cycle_target', profitCycles);
        setNumberShadow(xmlDoc, 'default_candle_master_market_count',        `${marketCount}`);
        setNumberShadow(xmlDoc, 'duration_candle_master_basic',              purchaseDuration);
        setNumberShadow(xmlDoc, 'custom_interval_candle_master_basic',       `${entrySeconds}`);

        setField(xmlDoc, 'candle_interval_candle_master_basic',                  'CANDLEINTERVAL_LIST', `${defaultCandleSeconds}`);
        setField(xmlDoc, 'trade_options_candle_master_basic',                    'DURATIONTYPE_LIST',   getXmlDurationUnit(purchaseDurationUnit));
        setField(xmlDoc, 'purchase_persistent_candle_open_candle_master_basic',  'DIRECTION',           selectedSide === 'fall' ? 'PUT' : 'CALL');
        setField(xmlDoc, 'purchase_persistent_candle_open_candle_master_basic',  'TIMEFRAME_MODE',      entryTimeframeMode);

        // Write the handoff payload — same key the XML bot reads
        safeStorage('sessionStorage')?.setItem(
            ACF_HANDOFF_KEY,
            JSON.stringify({
                created_at: new Date().toISOString(),
                direction: 'auto',
                selected_side: selectedSide,
                allow_mixed_directions: false,
                use_recommended_count: false,
                quality_threshold: 0,
                bb_time: bbTime,
                bb_time_unit: bbTimeUnit,
                bb_seconds: bbSeconds,
                entry_candle_time: entryCandleTime,
                entry_candle_unit: entryCandleUnit,
                entry_seconds: entrySeconds,
                default_candle_seconds: defaultCandleSeconds,
                purchase_duration: purchaseDuration,
                purchase_duration_unit: purchaseDurationUnit,
                market_count: marketCount,
                selected_groups: selectedGroupIds,
                locked_candidates: finalCandidates.map(c => ({
                    symbol:       c.symbol,
                    display_name: c.display_name,
                    side:         c.side,
                    score:        c.score,
                    reasons:      [
                        `EMA score ${c.score.toFixed(1)}`,
                        `BB score ${c.cmScore.toFixed(1)}`,
                    ],
                })),
                top_down_enabled: false,
                quality_timeframe_enabled: false,
                m1_filter_enabled: false,
                continuous_scan_enabled: false,
                full_timeframe_alignment_enabled: false,
                source: 'acf',
            })
        );

        return new XMLSerializer().serializeToString(xmlDoc);
    }, [
        armedCandidates, candidates, selectedGroupIds,
        stake, martingale, profitCycles,
        bbTime, bbTimeUnit, entryCandleTime, entryCandleUnit,
        purchaseDuration, purchaseDurationUnit,
    ]);

    // ── Run the XML engine ────────────────────────────────────────────────────
    const runXmlEngine = React.useCallback(async () => {
        if (phase === 'scanning' || !candidates.length) return;
        setStatus('Opening XML execution bot in Bot Builder…');
        appendLog('ACF: opening XML execution bot with selected candidates.');
        try {
            const configuredXml = await buildConfiguredXml();
            await loadBotFromXmlString(configuredXml, ACF_ENGINE_BOT_NAME, undefined, {
                protected_bot: true,
                bot_id: 'candle-master-scanner-engine',
            });
            setStatus('XML bot loaded. Starting execution automatically.');
            appendLog('XML bot loaded from ACF selection. Auto-starting.');
            await autoStartLoadedBot();
            setStatus('XML bot is running from Bot Builder.');
            appendLog('XML bot started from Advanced Candle Master Filters selection.');
        } catch (error) {
            const msg = error instanceof Error ? error.message : 'XML bot could not be opened.';
            setStatus(msg);
            appendLog(`Error: ${msg}`);
        }
    }, [appendLog, buildConfiguredXml, candidates.length, phase]);

    const isScanning   = phase === 'scanning';
    const canRunEngine = candidates.length > 0 && !isScanning;

    // Per-group candidate count for group headers
    const candidateCountByGroup = React.useMemo(() => {
        const counts = new Map<string, number>();
        candidates.forEach(c => {
            const market = availableMarkets.find(m => m.symbol === c.symbol);
            if (!market) return;
            const groupId = market.submarket || market.market || 'other';
            counts.set(groupId, (counts.get(groupId) ?? 0) + 1);
        });
        return counts;
    }, [candidates, availableMarkets]);

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <div className='acf-panel'>
            {/* Header */}
            <div className='acf-panel__hero'>
                <div>
                    <Text size='xs' weight='bold' color='less-prominent'>Indicator filter panel</Text>
                    <Text as='h2' size='m' weight='bold' color='prominent'>Advanced Candle Master Filters</Text>
                    <Text size='xs' color='less-prominent'>
                        EMA vs Bollinger Bands directional strength across selected timeframes. Markets auto-ranked by confirmed bias.
                    </Text>
                </div>
                <div className={`acf-panel__phase acf-panel__phase--${phase}`}>{phase.toUpperCase()}</div>
            </div>

            {/* EMA + BB indicator settings */}
            <div className='acf-panel__settings-grid'>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>EMA Period</Text>
                    <Input type='text' value={emaPeriod} onChange={e => setEmaPeriod(e.target.value)} inputMode='numeric' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>BB Period</Text>
                    <Input type='text' value={bbPeriod} onChange={e => setBbPeriod(e.target.value)} inputMode='numeric' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>BB Deviation</Text>
                    <Input type='text' value={bbDeviation} onChange={e => setBbDeviation(e.target.value)} inputMode='decimal' />
                </label>
            </div>

            {/* Trading execution settings */}
            <div className='acf-panel__settings-grid'>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Stake</Text>
                    <Input type='text' value={stake} onChange={e => setStake(e.target.value)} inputMode='decimal' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Martingale</Text>
                    <Input type='text' value={martingale} onChange={e => setMartingale(e.target.value)} inputMode='decimal' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Profit Cycles</Text>
                    <Input type='text' value={profitCycles} onChange={e => setProfitCycles(e.target.value)} inputMode='numeric' />
                </label>
            </div>

            {/* Advanced timing settings */}
            <details className='acf-panel__timing'>
                <summary>
                    <Text as='span' size='xs' weight='bold' color='prominent'>Advanced timing settings</Text>
                    <Text as='span' size='xxs' color='less-prominent'>BB &amp; EMA analysis candle · Entry candle · Purchase duration</Text>
                </summary>
                <div className='acf-panel__settings-grid acf-panel__settings-grid--compact'>
                    <label>
                        <Text size='xxs' weight='bold' color='less-prominent'>BB &amp; EMA Time</Text>
                        <Input type='text' value={bbTime} onChange={e => setBbTime(e.target.value)} inputMode='numeric' />
                    </label>
                    <label>
                        <Text size='xxs' weight='bold' color='less-prominent'>BB &amp; EMA Unit</Text>
                        <select value={bbTimeUnit} onChange={e => setBbTimeUnit(e.target.value as TDurationUnit)}>
                            {DURATION_UNITS.filter(u => u.value !== 't').map(u => (
                                <option key={u.value} value={u.value}>{u.label}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        <Text size='xxs' weight='bold' color='less-prominent'>Entry Candle Time</Text>
                        <Input type='text' value={entryCandleTime} onChange={e => setEntryCandleTime(e.target.value)} inputMode='numeric' />
                    </label>
                    <label>
                        <Text size='xxs' weight='bold' color='less-prominent'>Entry Unit</Text>
                        <select value={entryCandleUnit} onChange={e => setEntryCandleUnit(e.target.value as TDurationUnit)}>
                            {DURATION_UNITS.filter(u => u.value !== 't').map(u => (
                                <option key={u.value} value={u.value}>{u.label}</option>
                            ))}
                        </select>
                    </label>
                    <label>
                        <Text size='xxs' weight='bold' color='less-prominent'>Purchase Duration</Text>
                        <Input type='text' value={purchaseDuration} onChange={e => setPurchaseDuration(e.target.value)} inputMode='numeric' />
                    </label>
                    <label>
                        <Text size='xxs' weight='bold' color='less-prominent'>Purchase Unit</Text>
                        <select value={purchaseDurationUnit} onChange={e => setPurchaseDurationUnit(e.target.value as TDurationUnit)}>
                            {DURATION_UNITS.map(u => (
                                <option key={u.value} value={u.value}>{u.label}</option>
                            ))}
                        </select>
                    </label>
                </div>
                <details className='acf-panel__hint'>
                    <summary>Timing guide</summary>
                    <p>BB &amp; EMA Time — the candle size used for both Bollinger Band and EMA calculations during market scoring.</p>
                    <p>Entry Candle Time — the timeframe the XML execution bot waits for before entering a trade.</p>
                    <p>Purchase Duration — how long each Deriv contract stays active after entry.</p>
                </details>
            </details>

            {/* Timeframe selector */}
            <div className='acf-panel__section'>
                <div className='acf-panel__section-header'>
                    <Text as='h3' size='s' weight='bold' color='prominent'>Timeframes to evaluate</Text>
                    <Text size='xxs' color='less-prominent'>
                        Enabled timeframes are included in EMA scoring. Higher timeframes carry more weight.
                    </Text>
                </div>
                <div className='acf-panel__tf-list'>
                    {ACF_TIMEFRAMES.map(tf => {
                        const isEnabled = enabledTfIds.includes(tf.id);
                        return (
                            <label key={tf.id} className={`acf-panel__tf-toggle ${isEnabled ? 'acf-panel__tf-toggle--on' : ''}`}>
                                <input
                                    type='checkbox'
                                    checked={isEnabled}
                                    onChange={() => toggleTimeframe(tf.id)}
                                />
                                <span className='acf-panel__tf-label'>{tf.label}</span>
                                <span className='acf-panel__tf-weight'>w{tf.weight}</span>
                            </label>
                        );
                    })}
                </div>
            </div>

            {/* Market groups */}
            <div className='acf-panel__section'>
                <div className='acf-panel__section-header'>
                    <div>
                        <Text as='h3' size='s' weight='bold' color='prominent'>Market groups</Text>
                        <Text size='xxs' color='less-prominent'>
                            {selectedGroupIds.length} group(s) selected · {selectedMarkets.length} market(s) available
                        </Text>
                    </div>
                </div>
                <div className='acf-panel__group-list'>
                    {marketGroups.map(group => {
                        const isChecked  = selectedGroupIds.includes(group.id);
                        const isExpanded = expandedGroupId === group.id;
                        const found      = candidateCountByGroup.get(group.id) ?? 0;
                        return (
                            <div key={group.id} className={`acf-panel__group ${isChecked ? 'acf-panel__group--checked' : ''}`}>
                                <div className='acf-panel__group-row'>
                                    <label className='acf-panel__toggle'>
                                        <input type='checkbox' checked={isChecked} onChange={() => toggleGroup(group.id)} />
                                        <span>{group.label}</span>
                                    </label>
                                    <button
                                        type='button'
                                        className='acf-panel__link-btn'
                                        onClick={() => setExpandedGroupId(isExpanded ? '' : group.id)}
                                    >
                                        {isExpanded
                                            ? 'Hide markets'
                                            : found > 0
                                                ? `${found} found / ${group.markets.length} markets`
                                                : `${group.markets.length} markets`}
                                    </button>
                                </div>
                                {isExpanded && (
                                    <select className='acf-panel__market-dropdown' value='' onChange={() => undefined}>
                                        <option value=''>
                                            {group.markets.length
                                                ? `Markets in ${group.label}`
                                                : `No active markets in ${group.label}`}
                                        </option>
                                        {group.markets.map(m => (
                                            <option key={m.symbol} value={m.symbol}>{m.display_name}</option>
                                        ))}
                                    </select>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Actions */}
            <div className='acf-panel__actions'>
                <Button primary onClick={runScan} is_disabled={isScanning}>Scan</Button>
                <Button primary onClick={runXmlEngine} is_disabled={!canRunEngine}>
                    Run XML Engine
                </Button>
                <Button secondary onClick={stopScan} is_disabled={!isScanning}>Stop</Button>
                <Button secondary onClick={clearResults} is_disabled={isScanning}>Clear</Button>
                <Button secondary onClick={resetSettings} is_disabled={isScanning}>Reset settings</Button>
                <Text size='xs' color='less-prominent'>{status}</Text>
            </div>

            {/* Results */}
            <div className='acf-panel__columns'>
                {/* Ranked candidates */}
                <section>
                    <Text as='h3' size='s' weight='bold' color='prominent'>
                        Ranked markets
                        {candidates.length > 0 && (
                            <Text as='span' size='xxs' color='less-prominent'>
                                {' '}— {candidates.length} market(s)
                                {armedCandidates.size > 0 && `, ${armedCandidates.size} armed`}
                            </Text>
                        )}
                    </Text>
                    <div className='acf-panel__list'>
                        {candidates.length ? (
                            candidates.map((candidate, rank) => {
                                const isArmed = armedCandidates.has(candidate.symbol);
                                return (
                                    <label
                                        key={candidate.symbol}
                                        className={`acf-panel__candidate${isArmed ? ' acf-panel__candidate--armed' : ''}`}
                                    >
                                        <input
                                            type='checkbox'
                                            className='acf-panel__candidate-check'
                                            checked={isArmed}
                                            onChange={() => toggleArmedCandidate(candidate.symbol)}
                                        />
                                        <div className='acf-panel__candidate-header'>
                                            <div className='acf-panel__candidate-rank'>#{rank + 1}</div>
                                            <div className='acf-panel__candidate-name'>
                                                <Text size='xs' weight='bold'>{candidate.display_name}</Text>
                                                <span className={`acf-panel__side-badge acf-panel__side-badge--${candidate.side}`}>
                                                    {candidate.side === 'rise' ? '↑ Rise' : '↓ Fall'}
                                                </span>
                                            </div>
                                            <div className='acf-panel__candidate-scores'>
                                                <div className='acf-panel__candidate-score'>
                                                    <Text size='xs' weight='bold' color='prominent'>{candidate.score.toFixed(1)}</Text>
                                                    <Text size='xxs' color='less-prominent'>EMA score</Text>
                                                </div>
                                                <div className='acf-panel__candidate-score acf-panel__candidate-score--cm'>
                                                    <Text size='xs' weight='bold' color='prominent'>{candidate.cmScore.toFixed(1)}</Text>
                                                    <Text size='xxs' color='less-prominent'>CM score</Text>
                                                </div>
                                            </div>
                                        </div>
                                        {/* Per-timeframe EMA status row (ACF — EMA vs BB) */}
                                        <div className='acf-panel__tf-row-label'>
                                            <Text size='xxs' color='less-prominent'>EMA</Text>
                                        </div>
                                        <div className='acf-panel__tf-row'>
                                            {candidate.timeframes
                                                .filter(tf => tf.enabled)
                                                .map(tf => (
                                                    <div
                                                        key={tf.id}
                                                        className={`acf-panel__tf-chip acf-panel__tf-chip--${tf.hasData ? tf.emaStatus : 'nodata'}`}
                                                        title={tf.hasData ? EMA_STATUS_LABEL[tf.emaStatus] : 'No data available for this timeframe'}
                                                    >
                                                        <span className='acf-panel__tf-chip-label'>{tf.label}</span>
                                                        <span className='acf-panel__tf-chip-icon'>
                                                            {!tf.hasData ? '—' : tf.emaStatus === 'confirmed' ? '✓' : tf.emaStatus === 'against' ? '✗' : '·'}
                                                        </span>
                                                    </div>
                                                ))}
                                        </div>
                                        {/* Per-timeframe Candle Master BB status row (mirrors CM ranking chips) */}
                                        <div className='acf-panel__tf-row-label'>
                                            <Text size='xxs' color='less-prominent'>CM BB</Text>
                                        </div>
                                        <div className='acf-panel__tf-row'>
                                            {candidate.cmTimeframes
                                                .filter(tf => tf.enabled)
                                                .map(tf => (
                                                    <div
                                                        key={tf.id}
                                                        className={`acf-panel__tf-chip acf-panel__tf-chip--${tf.hasData ? tf.bbStatus : 'nodata'}`}
                                                        title={tf.hasData ? BB_STATUS_LABEL[tf.bbStatus] : 'No data available for this timeframe'}
                                                    >
                                                        <span className='acf-panel__tf-chip-label'>{tf.label}</span>
                                                        <span className='acf-panel__tf-chip-icon'>
                                                            {!tf.hasData ? '—' : tf.bbStatus === 'confirmed' ? '✓' : tf.bbStatus === 'against' ? '✗' : '·'}
                                                        </span>
                                                    </div>
                                                ))}
                                        </div>
                                    </label>
                                );
                            })
                        ) : (
                            <Text size='xs' color='less-prominent'>
                                {isScanning ? 'Scanning markets…' : 'No results yet. Run a scan to see ranked markets.'}
                            </Text>
                        )}
                    </div>
                </section>

                {/* Log */}
                <section>
                    <Text as='h3' size='s' weight='bold' color='prominent'>Scan log</Text>
                    <div className='acf-panel__journal'>
                        {logs.map((log, i) => (
                            <div key={i}>{log}</div>
                        ))}
                    </div>
                </section>
            </div>
        </div>
    );
};

export default AdvancedCandleMasterFilters;
