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

// Status for a single indicator in one timeframe
type TIndicatorStatus = 'confirmed' | 'neutral' | 'against';

// Combined agreement between EMA and BB for one timeframe
// both    — both confirmed in same direction → strongest
// partial — one confirmed, other neutral → moderate
// disagree — they point opposite ways → weakest / skip
// nodata   — insufficient candle data
type TCombinedStatus = 'both' | 'partial' | 'disagree' | 'nodata';

// Unified per-timeframe result (single array used for all three chip rows)
// Both EMA and BB rows share the same user-configured Bollinger Bands.
// EMA row: is the EMA value outside the bands in the trend direction?
// BB  row: did the last-closed candle close break outside the same bands?
type TTimeframeResult = {
    id: string;
    label: string;
    enabled: boolean;
    // EMA vs user BB bands
    emaStatus: TIndicatorStatus;
    emaValue: number | null;
    upperBand: number | null;  // user BB upper (period=bbPeriod, dev=bbDeviation)
    lowerBand: number | null;  // user BB lower
    // Last-closed candle close vs same user BB bands
    bbStatus: TIndicatorStatus;
    lastClose: number | null;
    // Combined EMA + BB agreement
    combinedStatus: TCombinedStatus;
    hasData: boolean;
};

type TFilterCandidate = {
    symbol: string;
    display_name: string;
    side: TSide;
    score: number;     // combined weighted score (drives ranking)
    emaScore: number;  // EMA-only component
    bbScore: number;   // BB breakout component
    timeframes: TTimeframeResult[];
};

type TTimeframeDef = {
    id: string;
    label: string;
    granularity: number;
    defaultEnabled: boolean;
    weight: number;
    candleCount: number;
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
    { id: 'MN',  label: 'MN',  granularity: 2592000, defaultEnabled: false, weight: 10,  candleCount: 80  },
    { id: 'W1',  label: 'W1',  granularity: 604800,  defaultEnabled: false, weight: 8,   candleCount: 80  },
    { id: 'D1',  label: 'D1',  granularity: 86400,   defaultEnabled: true,  weight: 6,   candleCount: 100 },
    { id: 'H4',  label: 'H4',  granularity: 14400,   defaultEnabled: true,  weight: 4,   candleCount: 100 },
    { id: 'H1',  label: 'H1',  granularity: 3600,    defaultEnabled: true,  weight: 3,   candleCount: 100 },
    { id: '30m', label: '30m', granularity: 1800,    defaultEnabled: false, weight: 2,   candleCount: 100 },
    { id: '15m', label: '15m', granularity: 900,     defaultEnabled: false, weight: 1.5, candleCount: 100 },
    { id: '5m',  label: '5m',  granularity: 300,     defaultEnabled: true,  weight: 1,   candleCount: 100 },
    { id: '1m',  label: '1m',  granularity: 60,      defaultEnabled: true,  weight: 0.5, candleCount: 100 },
];

const DEFAULT_ENABLED_TF_IDS = new Set(ACF_TIMEFRAMES.filter(tf => tf.defaultEnabled).map(tf => tf.id));

const ACF_SETTINGS_KEY = 'smart-traders-acf-settings-v1';

const DURATION_UNITS: Array<{ label: string; value: TDurationUnit }> = [
    { label: 'Ticks',   value: 't' },
    { label: 'Seconds', value: 's' },
    { label: 'Minutes', value: 'm' },
    { label: 'Hours',   value: 'h' },
    { label: 'Days',    value: 'd' },
];

const CANDLE_GRANULARITIES = [60,120,180,300,600,900,1200,1800,2700,3600,7200,10800,14400,21600,36000,43200,64800,86400];

// Status label tooltips
const EMA_STATUS_LABEL: Record<TIndicatorStatus, string> = {
    confirmed: 'EMA confirmed — EMA is beyond the Bollinger Band in the trend direction',
    neutral:   'EMA neutral — EMA is between the Bollinger Bands',
    against:   'EMA against — EMA is beyond the band opposite to trend direction',
};

const BB_STATUS_LABEL: Record<TIndicatorStatus, string> = {
    confirmed: 'BB confirmed — last candle closed beyond the band in the trend direction',
    neutral:   'BB neutral — last candle closed inside the bands',
    against:   'BB against — last candle closed beyond the band opposite to trend direction',
};

const COMBINED_STATUS_LABEL: Record<TCombinedStatus, string> = {
    both:    'Both EMA & BB confirmed in the same direction — strongest signal',
    partial: 'Partial — one indicator confirmed, the other is neutral',
    disagree:'EMA and BB disagree — opposing signals, avoid this timeframe',
    nodata:  'No data available for this timeframe',
};

// ─────────────────────────────────────────────────────────────────────────────
// Pure utility functions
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
                exchange_is_open:     r.exchange_is_open !== false,
                is_trading_suspended: r.is_trading_suspended === true,
            };
        })
        .filter(m => m.symbol && m.exchange_is_open && !m.is_trading_suspended);

// Standard EMA (k = 2/(period+1), seeded with SMA)
const calculateEMA = (candles: TCandle[], period: number): number | null => {
    if (candles.length < period) return null;
    const k = 2 / (period + 1);
    let ema = candles.slice(0, period).reduce((sum, c) => sum + c.close, 0) / period;
    for (let i = period; i < candles.length; i++) {
        ema = candles[i].close * k + ema * (1 - k);
    }
    return ema;
};

// Bollinger Bands (SMA ± deviation * stddev on last `period` closes, anchored at last-closed candle)
const calculateBands = (
    candles: TCandle[],
    period: number,
    deviation: number,
): { upper: number; middle: number; lower: number } | null => {
    if (candles.length < period + 2) return null;
    const closedIndex = Math.max(0, candles.length - 2); // last-closed bar (not current forming)
    const window = candles.slice(closedIndex - period + 1, closedIndex + 1);
    if (window.length < period) return null;
    const values = window.map(c => c.close);
    const mean = values.reduce((s, v) => s + v, 0) / values.length;
    const variance = values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / values.length;
    const std = Math.sqrt(variance);
    return { upper: mean + deviation * std, middle: mean, lower: mean - deviation * std };
};

// EMA status relative to user-configured Bollinger Bands
// Rise: EMA < lower → confirmed (price extended below oversold — bounce expected)
// Fall: EMA > upper → confirmed (price extended above overbought — reversal expected)
const getEmaStatus = (emaValue: number, upper: number, lower: number, side: TSide): TIndicatorStatus => {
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

// BB (Candle Master style) breakout status: last-closed candle close vs CM bands
// Rise: close < lower → confirmed (candle broke below lower — extreme oversold, bounce)
// Fall: close > upper → confirmed (candle broke above upper — extreme overbought, reversal)
const getBbStatus = (lastClose: number, upper: number, lower: number, side: TSide): TIndicatorStatus => {
    if (side === 'rise') {
        if (lastClose < lower) return 'confirmed';
        if (lastClose > upper) return 'against';
        return 'neutral';
    } else {
        if (lastClose > upper) return 'confirmed';
        if (lastClose < lower) return 'against';
        return 'neutral';
    }
};

// Combined agreement between EMA and BB for one timeframe
const getCombinedStatus = (ema: TIndicatorStatus, bb: TIndicatorStatus): TCombinedStatus => {
    if (ema === 'confirmed' && bb === 'confirmed') return 'both';
    if (ema === 'against'   || bb === 'against') {
        // If one is confirmed and the other is against → disagree
        if (ema === 'confirmed' || bb === 'confirmed') return 'disagree';
        // Both against or one neutral + one against → disagree
        return 'disagree';
    }
    // At least one confirmed, none against → partial
    if (ema === 'confirmed' || bb === 'confirmed') return 'partial';
    // Both neutral
    return 'partial';
};

// Weighted score for a given side across enabled timeframes.
// Both EMA and BB rows use the same user-configured Bollinger Bands (bbPeriod, bbDeviation).
// EMA contribution: confirmed=+weight, neutral=0, against=-weight*0.5
// BB  contribution: confirmed=+weight, neutral=0, against=-weight*0.5
// Alignment bonus: if both EMA & BB confirmed → extra +weight*0.5
const scoreForSide = (
    tfResults: Array<{ id: string; emaValue: number | null; upperBand: number | null; lowerBand: number | null; lastClose: number | null; enabled: boolean; hasData: boolean }>,
    tfDefs: TTimeframeDef[],
    side: TSide,
): { total: number; emaOnly: number; bbOnly: number } => {
    let total = 0, emaOnly = 0, bbOnly = 0;
    tfResults.forEach(tf => {
        if (!tf.enabled || !tf.hasData) return;
        const def = tfDefs.find(d => d.id === tf.id);
        if (!def) return;
        const w = def.weight;

        // EMA score: is EMA outside the user BB bands in trend direction?
        let emaScore = 0;
        if (tf.emaValue !== null && tf.upperBand !== null && tf.lowerBand !== null) {
            const es = getEmaStatus(tf.emaValue, tf.upperBand, tf.lowerBand, side);
            if (es === 'confirmed') emaScore = w;
            else if (es === 'against') emaScore = -w * 0.5;
        }

        // BB score: did last-closed candle close break outside the same user BB bands?
        let bbScore = 0;
        if (tf.lastClose !== null && tf.upperBand !== null && tf.lowerBand !== null) {
            const bs = getBbStatus(tf.lastClose, tf.upperBand, tf.lowerBand, side);
            if (bs === 'confirmed') bbScore = w;
            else if (bs === 'against') bbScore = -w * 0.5;
        }

        // Alignment bonus when both confirm simultaneously
        const alignBonus = (emaScore > 0 && bbScore > 0) ? w * 0.5 : 0;

        emaOnly += emaScore;
        bbOnly  += bbScore;
        total   += emaScore + bbScore + alignBonus;
    });
    return { total, emaOnly, bbOnly };
};

// ─────────────────────────────────────────────────────────────────────────────
// Timing helpers — identical to Candle Master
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
    bbPeriod:       '10',
    bbDeviation:    '0.900',
    enabledTfIds:   Array.from(DEFAULT_ENABLED_TF_IDS),
    selectedGroupIds: Array.from(DEFAULT_ENABLED_GROUPS),
    expandedGroupId:  '',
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
// Market fetching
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
// XML DOM helpers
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

    // Trading execution settings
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

    // Persist settings on every change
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

    // Load markets on mount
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

    const marketGroups    = React.useMemo(() => groupMarkets(availableMarkets), [availableMarkets]);
    const selectedMarkets = React.useMemo(
        () => getMarketsForGroups(availableMarkets, selectedGroupIds),
        [availableMarkets, selectedGroupIds]
    );

    const appendLog = React.useCallback((msg: string) => {
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLogs(prev => [`${time} — ${msg}`, ...prev].slice(0, 60));
    }, []);

    const toggleArmedCandidate = React.useCallback((symbol: string) => {
        setArmedCandidates(prev => {
            const next = new Set(prev);
            if (next.has(symbol)) next.delete(symbol); else next.add(symbol);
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
                return next.length ? next : current;
            }
            return [...current, tfId];
        });
    }, []);

    // Candle fetch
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
        // BB period and deviation are fully user-controlled — default matches Candle Master (10, 0.9)
        const bbP  = Math.max(2, Math.round(Number(bbPeriod)  || 10));
        const bbD  = Math.max(0.1, Number(bbDeviation) || 0.9);

        const activeTfDefs = ACF_TIMEFRAMES.filter(tf => enabledTfIds.includes(tf.id));
        if (!activeTfDefs.length) return null;

        // Fetch enough candles for EMA warmup and BB calculation
        const minCount = Math.max(emaP, bbP + 2) + 10;

        const settled = await Promise.allSettled(
            activeTfDefs.map(tf => fetchCandles(market.symbol, tf.granularity, Math.max(tf.candleCount, minCount)))
        );
        const candlesByTf = settled.map(r => r.status === 'fulfilled' ? r.value : []);

        // Build raw per-timeframe data using the single user-configured BB (period + deviation)
        // Both EMA row and BB row use these same bands — EMA row: is EMA outside bands?
        // BB row: is last-closed candle close outside bands?
        type TRaw = {
            id: string;
            emaValue: number | null;
            upperBand: number | null;  // user BB upper
            lowerBand: number | null;  // user BB lower
            lastClose: number | null;  // last-closed candle close (for BB row)
            enabled: boolean;
            hasData: boolean;
        };

        const rawResults: TRaw[] = activeTfDefs.map((tf, idx) => {
            const candles          = candlesByTf[idx];
            const emaValue         = candles.length >= emaP      ? calculateEMA(candles, emaP) : null;
            const userBands        = candles.length >= bbP + 2   ? calculateBands(candles, bbP, bbD) : null;
            const lastClosedCandle = candles.length >= 2 ? candles[candles.length - 2] : (candles.length === 1 ? candles[0] : null);

            return {
                id:        tf.id,
                emaValue,
                upperBand: userBands ? userBands.upper : null,
                lowerBand: userBands ? userBands.lower : null,
                lastClose: lastClosedCandle ? lastClosedCandle.close : null,
                enabled:   true,
                hasData:   emaValue !== null && userBands !== null && lastClosedCandle !== null,
            };
        });

        // Determine dominant direction
        const riseScores = scoreForSide(rawResults, ACF_TIMEFRAMES, 'rise');
        const fallScores = scoreForSide(rawResults, ACF_TIMEFRAMES, 'fall');
        const dominantSide: TSide = fallScores.total >= riseScores.total ? 'fall' : 'rise';
        const winningScores = dominantSide === 'rise' ? riseScores : fallScores;

        // Build unified per-TF results for all timeframes (disabled ones included as placeholders)
        const allTfResults: TTimeframeResult[] = ACF_TIMEFRAMES.map(tf => {
            const raw = rawResults.find(r => r.id === tf.id);
            if (!raw) {
                // Disabled timeframe — placeholder
                return {
                    id: tf.id, label: tf.label, enabled: false, hasData: false,
                    emaStatus: 'neutral' as TIndicatorStatus, emaValue: null, upperBand: null, lowerBand: null,
                    bbStatus: 'neutral' as TIndicatorStatus, lastClose: null,
                    combinedStatus: 'nodata' as TCombinedStatus,
                };
            }

            // EMA row: is EMA outside user BB bands in trend direction?
            const emaStatus: TIndicatorStatus =
                raw.hasData && raw.emaValue !== null && raw.upperBand !== null && raw.lowerBand !== null
                    ? getEmaStatus(raw.emaValue, raw.upperBand, raw.lowerBand, dominantSide)
                    : 'neutral';

            // BB row: did last-closed candle close break outside same user BB bands?
            const bbStatus: TIndicatorStatus =
                raw.hasData && raw.lastClose !== null && raw.upperBand !== null && raw.lowerBand !== null
                    ? getBbStatus(raw.lastClose, raw.upperBand, raw.lowerBand, dominantSide)
                    : 'neutral';

            const combinedStatus: TCombinedStatus = raw.hasData
                ? getCombinedStatus(emaStatus, bbStatus)
                : 'nodata';

            return {
                id:           tf.id,
                label:        tf.label,
                enabled:      raw.enabled,
                hasData:      raw.hasData,
                emaStatus,
                emaValue:     raw.emaValue,
                upperBand:    raw.upperBand,
                lowerBand:    raw.lowerBand,
                bbStatus,
                lastClose:    raw.lastClose,
                combinedStatus,
            };
        });

        return {
            symbol:       market.symbol,
            display_name: market.display_name,
            side:         dominantSide,
            score:        Math.round(winningScores.total * 100) / 100,
            emaScore:     Math.round(winningScores.emaOnly * 100) / 100,
            bbScore:      Math.round(winningScores.bbOnly * 100) / 100,
            timeframes:   allTfResults,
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
            const BATCH = 2;
            for (let i = 0; i < markets.length; i += BATCH) {
                if (stopRequestedRef.current) break;
                const batch = markets.slice(i, i + BATCH);
                const results = await Promise.allSettled(batch.map(m => scoreMarket(m)));
                results.forEach(r => {
                    if (r.status === 'fulfilled' && r.value) ranked.push(r.value);
                });
                // Live sort by combined score descending
                const sorted = ranked.slice().sort((a, b) => b.score - a.score);
                setCandidates(sorted);
                setStatus(`Scanning ${Math.min(i + batch.length, markets.length)} / ${markets.length} markets…`);
                await sleep(400);
            }

            const sorted = ranked.slice().sort((a, b) => b.score - a.score);
            setCandidates(sorted);
            setPhase('complete');
            setStatus(`Scan complete. ${sorted.length} market(s) ranked by combined EMA + BB strength.`);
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

    // ── Build configured XML ──────────────────────────────────────────────────
    const buildConfiguredXml = React.useCallback(async () => {
        const response = await fetch(ACF_ENGINE_BOT_URL, { cache: 'no-store' });
        if (!response.ok) throw new Error('XML execution bot could not be loaded.');
        const xmlText = await response.text();
        const xmlDoc  = new DOMParser().parseFromString(xmlText, 'application/xml');
        if (xmlDoc.querySelector('parsererror')) throw new Error('XML execution bot is not valid XML.');

        let finalCandidates: TFilterCandidate[];
        if (armedCandidates.size > 0) {
            finalCandidates = candidates.filter(c => armedCandidates.has(c.symbol));
        } else {
            finalCandidates = candidates.slice(0, 1);
        }
        if (!finalCandidates.length) throw new Error('No candidates selected for execution.');

        const marketCount = finalCandidates.length;
        const selectedSide = finalCandidates[0].side;

        const defaultCandleSeconds = getNearestCandleGranularity(entryCandleTime, entryCandleUnit);
        const entrySeconds         = getDurationSeconds(entryCandleTime, entryCandleUnit);
        const bbSeconds            = getNearestCandleGranularity(bbTime, bbTimeUnit);
        const entryTimeframeMode   = getCandleTimeframeMode(entryCandleTime, entryCandleUnit);

        setNumberShadow(xmlDoc, 'default_candle_master_base_stake',          stake);
        setNumberShadow(xmlDoc, 'default_candle_master_current_stake',       stake);
        setNumberShadow(xmlDoc, 'default_candle_master_martingale_factor',   martingale);
        setNumberShadow(xmlDoc, 'default_candle_master_profit_cycle_target', profitCycles);
        setNumberShadow(xmlDoc, 'default_candle_master_market_count',        `${marketCount}`);
        setNumberShadow(xmlDoc, 'duration_candle_master_basic',              purchaseDuration);
        setNumberShadow(xmlDoc, 'custom_interval_candle_master_basic',       `${entrySeconds}`);

        setField(xmlDoc, 'candle_interval_candle_master_basic',                 'CANDLEINTERVAL_LIST', `${defaultCandleSeconds}`);
        setField(xmlDoc, 'trade_options_candle_master_basic',                   'DURATIONTYPE_LIST',   getXmlDurationUnit(purchaseDurationUnit));
        setField(xmlDoc, 'purchase_persistent_candle_open_candle_master_basic', 'DIRECTION',           selectedSide === 'fall' ? 'PUT' : 'CALL');
        setField(xmlDoc, 'purchase_persistent_candle_open_candle_master_basic', 'TIMEFRAME_MODE',      entryTimeframeMode);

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
                    reasons: [
                        `EMA score ${c.emaScore.toFixed(1)}`,
                        `BB score ${c.bbScore.toFixed(1)}`,
                        `Combined score ${c.score.toFixed(1)}`,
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

    // ── Run XML engine ────────────────────────────────────────────────────────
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

            {/* Advanced timing settings — open by default so user sees them immediately */}
            <details className='acf-panel__timing' open>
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
                        Enabled timeframes are included in EMA + BB scoring. Higher timeframes carry more weight.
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
                <Button primary onClick={runXmlEngine} is_disabled={!canRunEngine}>Run XML Engine</Button>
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
                                const enabledTfs = candidate.timeframes.filter(tf => tf.enabled);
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

                                        {/* Header row: rank · name · scores */}
                                        <div className='acf-panel__candidate-header'>
                                            <div className='acf-panel__candidate-rank'>#{rank + 1}</div>
                                            <div className='acf-panel__candidate-name'>
                                                <Text size='xs' weight='bold'>{candidate.display_name}</Text>
                                                <span className={`acf-panel__side-badge acf-panel__side-badge--${candidate.side}`}>
                                                    {candidate.side === 'rise' ? '↑ Rise' : '↓ Fall'}
                                                </span>
                                            </div>
                                            {/* Dual score display: EMA | BB | Combined */}
                                            <div className='acf-panel__candidate-scores'>
                                                <div className='acf-panel__candidate-score'>
                                                    <Text size='xs' weight='bold' color='prominent'>{candidate.emaScore.toFixed(1)}</Text>
                                                    <Text size='xxs' color='less-prominent'>EMA</Text>
                                                </div>
                                                <div className='acf-panel__candidate-score'>
                                                    <Text size='xs' weight='bold' color='prominent'>{candidate.bbScore.toFixed(1)}</Text>
                                                    <Text size='xxs' color='less-prominent'>BB</Text>
                                                </div>
                                                <div className='acf-panel__candidate-score acf-panel__candidate-score--total'>
                                                    <Text size='xs' weight='bold' color='prominent'>{candidate.score.toFixed(1)}</Text>
                                                    <Text size='xxs' color='less-prominent'>Total</Text>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Row 1: EMA status per timeframe */}
                                        <div className='acf-panel__tf-row-label'>
                                            <Text size='xxs' color='less-prominent'>EMA</Text>
                                        </div>
                                        <div className='acf-panel__tf-row'>
                                            {enabledTfs.map(tf => (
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

                                        {/* Row 2: BB (Candle Master style) breakout status per timeframe */}
                                        <div className='acf-panel__tf-row-label'>
                                            <Text size='xxs' color='less-prominent'>BB</Text>
                                        </div>
                                        <div className='acf-panel__tf-row'>
                                            {enabledTfs.map(tf => (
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

                                        {/* Row 3: Combined EMA + BB agreement per timeframe */}
                                        <div className='acf-panel__tf-row-label'>
                                            <Text size='xxs' color='less-prominent'>EMA+BB</Text>
                                        </div>
                                        <div className='acf-panel__tf-row'>
                                            {enabledTfs.map(tf => (
                                                <div
                                                    key={tf.id}
                                                    className={`acf-panel__tf-chip acf-panel__tf-chip--combined-${tf.combinedStatus}`}
                                                    title={COMBINED_STATUS_LABEL[tf.combinedStatus]}
                                                >
                                                    <span className='acf-panel__tf-chip-label'>{tf.label}</span>
                                                    <span className='acf-panel__tf-chip-icon'>
                                                        {tf.combinedStatus === 'both'    ? '✓' :
                                                         tf.combinedStatus === 'partial' ? '·' :
                                                         tf.combinedStatus === 'disagree'? '✗' : '—'}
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
