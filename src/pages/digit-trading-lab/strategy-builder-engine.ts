import { DurationUnit, PredictionSide } from './digit-trading-engine';

export type StrategyConditionSource = 'digits' | 'moves' | 'candles';
export type DigitMoveCondition =
    | 'even'
    | 'odd'
    | 'over'
    | 'under'
    | 'equal'
    | 'rise'
    | 'fall'
    | 'only_ups'
    | 'only_downs';
export type CandleDirection = 'bullish' | 'bearish';
export type CandleTimeframeUnit = 's' | 'm' | 'h' | 'd';

export interface StrategyRule {
    id: string;
    enabled: boolean;
    source: StrategyConditionSource;
    lookback: number;
    condition: DigitMoveCondition;
    conditionValue: number;
    candleCount: number;
    candleTimeframe: number;
    candleTimeframeUnit: CandleTimeframeUnit;
    candleDirection: CandleDirection;
    action: PredictionSide;
    actionValue: number;
    actionDuration: number;
    actionDurationUnit: DurationUnit;
}

export type StrategyDraft = Omit<StrategyRule, 'id' | 'enabled'>;
export type StrategyRuleInput = Omit<Partial<StrategyRule>, 'source'> & {
    source?: StrategyConditionSource | 'digits_moves';
};

export interface StrategyCandle {
    epoch: number;
    open: number;
    close: number;
    high?: number;
    low?: number;
}

export interface StrategySignal {
    matched: boolean;
    signalKey: string;
}

export interface StrategySignalCandidate {
    strategy: StrategyRule;
    signal: StrategySignal;
}

export const DIGIT_CONDITION_OPTIONS: { value: DigitMoveCondition; label: string }[] = [
    { value: 'even', label: 'Even' },
    { value: 'odd', label: 'Odd' },
    { value: 'over', label: 'Over' },
    { value: 'under', label: 'Under' },
    { value: 'equal', label: 'Equal To' },
];

export const MOVE_CONDITION_OPTIONS: { value: DigitMoveCondition; label: string }[] = [
    { value: 'rise', label: 'Rise' },
    { value: 'fall', label: 'Fall' },
    { value: 'only_ups', label: 'Only Ups' },
    { value: 'only_downs', label: 'Only Downs' },
];

export const STRATEGY_CONDITION_OPTIONS = [...DIGIT_CONDITION_OPTIONS, ...MOVE_CONDITION_OPTIONS];

export const STRATEGY_ACTION_OPTIONS: { value: PredictionSide; label: string }[] = [
    { value: 'over', label: 'Over' },
    { value: 'under', label: 'Under' },
    { value: 'even', label: 'Even' },
    { value: 'odd', label: 'Odd' },
    { value: 'matches', label: 'Matches' },
    { value: 'differs', label: 'Differs' },
    { value: 'rise', label: 'Rise' },
    { value: 'fall', label: 'Fall' },
    { value: 'only_ups', label: 'Only Ups' },
    { value: 'only_downs', label: 'Only Downs' },
];

export const DEFAULT_STRATEGY_DRAFT: StrategyDraft = {
    source: 'digits',
    lookback: 2,
    condition: 'even',
    conditionValue: 5,
    candleCount: 2,
    candleTimeframe: 1,
    candleTimeframeUnit: 'm',
    candleDirection: 'bullish',
    action: 'even',
    actionValue: 5,
    actionDuration: 1,
    actionDurationUnit: 't',
};

const STRATEGY_STORAGE_KEY = 'digit_trading_lab_strategies';
const DIGIT_VALUE_CONDITIONS = new Set<DigitMoveCondition>(['over', 'under', 'equal']);
const DIGIT_CONDITIONS = new Set<DigitMoveCondition>(['even', 'odd', 'over', 'under', 'equal']);
const MOVE_CONDITIONS = new Set<DigitMoveCondition>(['rise', 'fall', 'only_ups', 'only_downs']);
const BARRIER_ACTIONS = new Set<PredictionSide>(['over', 'under', 'matches', 'differs']);

const clampInteger = (value: unknown, min: number, max: number, fallback: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.round(parsed)));
};

export function conditionRequiresValue(condition: DigitMoveCondition): boolean {
    return DIGIT_VALUE_CONDITIONS.has(condition);
}

export function actionRequiresBarrier(action: PredictionSide): boolean {
    return BARRIER_ACTIONS.has(action);
}

export function getCandleTimeframeSeconds(value: number, unit: CandleTimeframeUnit): number {
    const amount = Math.max(1, Math.round(Number(value) || 1));
    switch (unit) {
        case 'm': return amount * 60;
        case 'h': return amount * 3600;
        case 'd': return amount * 86400;
        default: return amount;
    }
}

export function getStrategyDurationLimits(action: PredictionSide, unit: DurationUnit): { min: number; max: number } {
    if (action === 'only_ups' || action === 'only_downs') return { min: 2, max: 5 };
    if (action === 'rise' || action === 'fall') {
        switch (unit) {
            case 's': return { min: 1, max: 15 };
            case 'm': return { min: 1, max: 60 };
            case 'h': return { min: 1, max: 24 };
            case 'd': return { min: 1, max: 365 };
            default: return { min: 1, max: 10 };
        }
    }
    return { min: 1, max: 10 };
}

export function normalizeStrategyRule(rule: StrategyRuleInput, fallbackId?: string): StrategyRule {
    const requestedCondition = STRATEGY_CONDITION_OPTIONS.some(option => option.value === rule.condition)
        ? rule.condition as DigitMoveCondition
        : DEFAULT_STRATEGY_DRAFT.condition;
    const storedSource = String(rule.source || '');
    const source: StrategyConditionSource = storedSource === 'candles'
        ? 'candles'
        : storedSource === 'moves' || (storedSource === 'digits_moves' && MOVE_CONDITIONS.has(requestedCondition))
            ? 'moves'
            : 'digits';
    const condition = source === 'moves'
        ? (MOVE_CONDITIONS.has(requestedCondition) ? requestedCondition : 'rise')
        : (DIGIT_CONDITIONS.has(requestedCondition) ? requestedCondition : 'even');
    const action = STRATEGY_ACTION_OPTIONS.some(option => option.value === rule.action)
        ? rule.action as PredictionSide
        : DEFAULT_STRATEGY_DRAFT.action;
    const candleTimeframeUnit = ['s', 'm', 'h', 'd'].includes(String(rule.candleTimeframeUnit))
        ? rule.candleTimeframeUnit as CandleTimeframeUnit
        : DEFAULT_STRATEGY_DRAFT.candleTimeframeUnit;
    const requestedUnit = ['t', 's', 'm', 'h', 'd'].includes(String(rule.actionDurationUnit))
        ? rule.actionDurationUnit as DurationUnit
        : DEFAULT_STRATEGY_DRAFT.actionDurationUnit;
    const actionDurationUnit = action === 'rise' || action === 'fall' ? requestedUnit : 't';
    const durationLimits = getStrategyDurationLimits(action, actionDurationUnit);

    return {
        id: String(rule.id || fallbackId || `strategy-${Date.now()}`),
        enabled: rule.enabled !== false,
        source,
        lookback: clampInteger(rule.lookback, 1, 1000, DEFAULT_STRATEGY_DRAFT.lookback),
        condition,
        conditionValue: clampInteger(rule.conditionValue, 0, 9, DEFAULT_STRATEGY_DRAFT.conditionValue),
        candleCount: clampInteger(rule.candleCount, 1, 1000, DEFAULT_STRATEGY_DRAFT.candleCount),
        candleTimeframe: clampInteger(rule.candleTimeframe, 1, 9999, DEFAULT_STRATEGY_DRAFT.candleTimeframe),
        candleTimeframeUnit,
        candleDirection: rule.candleDirection === 'bearish' ? 'bearish' : 'bullish',
        action,
        actionValue: clampInteger(rule.actionValue, 0, 9, DEFAULT_STRATEGY_DRAFT.actionValue),
        actionDuration: clampInteger(rule.actionDuration, durationLimits.min, durationLimits.max, durationLimits.min),
        actionDurationUnit,
    };
}

export function createStrategyRule(draft: StrategyDraft): StrategyRule {
    const suffix = Math.random().toString(36).slice(2, 8);
    return normalizeStrategyRule({ ...draft, id: `strategy-${Date.now()}-${suffix}`, enabled: true });
}

export function loadStrategies(): StrategyRule[] {
    try {
        const parsed = JSON.parse(localStorage.getItem(STRATEGY_STORAGE_KEY) || '[]');
        if (!Array.isArray(parsed)) return [];
        return parsed.map((rule, index) => normalizeStrategyRule(rule, `strategy-saved-${index}`));
    } catch {
        return [];
    }
}

export function saveStrategies(strategies: StrategyRule[]): void {
    try {
        localStorage.setItem(STRATEGY_STORAGE_KEY, JSON.stringify(strategies.map(rule => normalizeStrategyRule(rule))));
    } catch {
        // Strategy persistence is helpful but must never interrupt trading.
    }
}

const getLastDigit = (quote: number, decimalPlaces: number) => {
    const digit = Number(quote.toFixed(Math.max(0, decimalPlaces)).slice(-1));
    return Number.isInteger(digit) ? digit : null;
};

export function evaluateDigitMoveStrategy(
    strategy: StrategyRule,
    quotes: Array<number | string>,
    decimalPlaces: number | null,
): StrategySignal {
    const numericQuotes = quotes.map(Number).filter(Number.isFinite);
    const lookback = Math.max(1, strategy.lookback);
    const precision = Number.isInteger(decimalPlaces) && Number(decimalPlaces) >= 0 ? Number(decimalPlaces) : 2;

    if (strategy.source === 'digits') {
        if (numericQuotes.length < lookback) return { matched: false, signalKey: '' };
        const window = numericQuotes.slice(-lookback);
        const digits = window.map(quote => getLastDigit(quote, precision));
        if (digits.some(digit => digit === null)) return { matched: false, signalKey: '' };
        const values = digits as number[];
        const target = strategy.conditionValue;
        const matched = values.every(digit => {
            switch (strategy.condition) {
                case 'even': return digit % 2 === 0;
                case 'odd': return digit % 2 !== 0;
                case 'over': return digit > target;
                case 'under': return digit < target;
                case 'equal': return digit === target;
                default: return false;
            }
        });
        return { matched, signalKey: `digits:${strategy.id}:${values.join(',')}:${window.join(',')}` };
    }

    if (strategy.source !== 'moves' || numericQuotes.length < lookback + 1) return { matched: false, signalKey: '' };
    const window = numericQuotes.slice(-(lookback + 1));
    const moves = window.slice(1).map((quote, index) => quote - window[index]);
    let matched = false;
    switch (strategy.condition) {
        case 'rise': matched = window[window.length - 1] > window[0]; break;
        case 'fall': matched = window[window.length - 1] < window[0]; break;
        case 'only_ups': matched = moves.every(move => move > 0); break;
        case 'only_downs': matched = moves.every(move => move < 0); break;
        default: break;
    }
    return { matched, signalKey: `moves:${strategy.id}:${window.join(',')}` };
}

export function getClosedCandles(candles: StrategyCandle[], granularity: number, nowEpoch: number): StrategyCandle[] {
    const seconds = Math.max(1, Math.round(granularity));
    return candles
        .filter(candle => Number.isFinite(candle.epoch) && Number.isFinite(candle.open) && Number.isFinite(candle.close))
        .filter(candle => candle.epoch + seconds <= nowEpoch)
        .sort((left, right) => left.epoch - right.epoch);
}

export function evaluateCandleStrategy(
    strategy: StrategyRule,
    candles: StrategyCandle[],
    nowEpoch: number,
): StrategySignal {
    const granularity = getCandleTimeframeSeconds(strategy.candleTimeframe, strategy.candleTimeframeUnit);
    const closed = getClosedCandles(candles, granularity, nowEpoch);
    if (closed.length < strategy.candleCount) return { matched: false, signalKey: '' };
    const window = closed.slice(-strategy.candleCount);
    const matched = window.every(candle => strategy.candleDirection === 'bullish'
        ? candle.close > candle.open
        : candle.close < candle.open);
    return {
        matched,
        signalKey: `candles:${strategy.id}:${granularity}:${window.map(candle => candle.epoch).join(',')}`,
    };
}

export function resolveFreshStrategySignals(
    candidates: StrategySignalCandidate[],
    consumedSignals: Record<string, string>,
): { triggered: StrategySignalCandidate | null; consumedSignals: Record<string, string> } {
    const nextConsumed = { ...consumedSignals };
    let triggered: StrategySignalCandidate | null = null;

    for (const candidate of candidates) {
        const { strategy, signal } = candidate;
        if (!signal.matched || !signal.signalKey) continue;
        if (nextConsumed[strategy.id] === signal.signalKey) continue;
        nextConsumed[strategy.id] = signal.signalKey;
        if (!triggered) triggered = candidate;
    }

    return { triggered, consumedSignals: nextConsumed };
}

const pluralize = (value: number, singular: string) => `${value} ${singular}${value === 1 ? '' : 's'}`;
const title = (value: string) => value.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

export function describeStrategy(strategy: StrategyRule): string {
    const conditionValue = conditionRequiresValue(strategy.condition) ? ` ${strategy.conditionValue}` : '';
    const condition = strategy.source === 'candles'
        ? `last ${pluralize(strategy.candleCount, 'closed candle')} on ${strategy.candleTimeframe}${strategy.candleTimeframeUnit} are ${strategy.candleDirection}`
        : `last ${strategy.lookback} ${strategy.source} are ${title(strategy.condition)}${conditionValue}`;
    const barrier = actionRequiresBarrier(strategy.action) ? ` ${strategy.actionValue}` : '';
    const durationUnit = strategy.actionDurationUnit === 't'
        ? 'tick'
        : strategy.actionDurationUnit === 's'
            ? 'second'
            : strategy.actionDurationUnit === 'm'
                ? 'minute'
                : strategy.actionDurationUnit === 'h' ? 'hour' : 'day';
    return `IF ${condition}, THEN trade ${title(strategy.action)}${barrier} for ${pluralize(strategy.actionDuration, durationUnit)}`;
}
