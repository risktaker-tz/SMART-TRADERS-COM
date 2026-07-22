import {
    calculateNextStake,
    ContractTypeConfig,
    DEFAULT_SESSION,
    processTradeResult,
    SessionState,
} from './digit-trading-engine';
import { StrategyRule } from './strategy-builder-engine';

export type StrategyPortfolioMode = 'disabled' | 'hedging' | 'multiple';

export interface StrategyExecutionSettings {
    mode: StrategyPortfolioMode;
    selectedStrategyIds: string[];
}

export interface HedgeBatchUpdate {
    cyclePnl: number;
    legSessions: Record<string, SessionState>;
}

const STORAGE_KEY = 'digit_trading_lab_strategy_execution';

export const DEFAULT_STRATEGY_EXECUTION_SETTINGS: StrategyExecutionSettings = {
    mode: 'disabled',
    selectedStrategyIds: [],
};

const roundPnl = (value: number) => Math.round(value * 100) / 100;

export function loadStrategyExecutionSettings(): StrategyExecutionSettings {
    try {
        const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        const mode: StrategyPortfolioMode = parsed.mode === 'hedging' || parsed.mode === 'multiple'
            ? parsed.mode
            : 'disabled';
        return {
            mode,
            selectedStrategyIds: Array.isArray(parsed.selectedStrategyIds)
                ? parsed.selectedStrategyIds.filter((id: unknown): id is string => typeof id === 'string')
                : [],
        };
    } catch {
        return { ...DEFAULT_STRATEGY_EXECUTION_SETTINGS };
    }
}

export function saveStrategyExecutionSettings(settings: StrategyExecutionSettings): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Local persistence is optional; runtime behavior remains available.
    }
}

export function getSelectedExecutionStrategies(
    strategies: StrategyRule[],
    settings: StrategyExecutionSettings,
): StrategyRule[] {
    const enabled = strategies.filter(strategy => strategy.enabled);
    if (settings.mode === 'disabled') return enabled;
    const selected = new Set(settings.selectedStrategyIds);
    return enabled.filter(strategy => selected.has(strategy.id));
}

export interface StrategySignalLatchResult {
    accepted: boolean;
    latched: boolean;
}

/**
 * A setup is edge-triggered: staying true cannot create another trade. The
 * branch must first become false and later complete a fresh signal path.
 */
export function resolveStrategySignalLatch(
    isLatched: boolean,
    setupIsActive: boolean,
    signalMatched: boolean,
): StrategySignalLatchResult {
    if (!setupIsActive) return { accepted: false, latched: false };
    if (!signalMatched || isLatched) return { accepted: false, latched: isLatched };
    return { accepted: true, latched: true };
}

export function shouldResetPrimaryStrategyAnalysis(
    previousActionIndex: number,
    nextActionIndex: number,
    executionMode: ContractTypeConfig['executionMode'],
): boolean {
    return previousActionIndex > 0 && nextActionIndex === 0 && executionMode === 'conditions';
}

const getHedgeAction = (strategy: StrategyRule) => {
    const group = strategy.conditionGroups[0];
    const action = group?.tradeActions?.[0] || group?.actionOverride;
    return {
        action: action?.action || strategy.action,
        actionValue: action?.actionValue ?? strategy.actionValue,
        actionDuration: action?.actionDuration || strategy.actionDuration,
        actionDurationUnit: action?.actionDurationUnit || strategy.actionDurationUnit,
    };
};

const setupFingerprint = (strategy: StrategyRule): string => {
    const group = strategy.conditionGroups[0];
    const conditions = group?.conditions || strategy.conditions;
    const blockIndexes = new Map(conditions.map((condition, index) => [condition.id, index]));
    const setupChain = group?.setupChain;
    const action = getHedgeAction(strategy);

    return JSON.stringify({
        logic: strategy.logic,
        conditions: conditions.map(({ id, ...condition }) => {
            void id;
            return condition;
        }),
        chain: setupChain ? {
            mode: setupChain.mode,
            startBlock: blockIndexes.get(setupChain.startBlockId) ?? 0,
            routes: setupChain.routes.map(route => ({
                fromBlock: blockIndexes.get(route.fromBlockId) ?? 0,
                event: route.event,
                to: typeof route.to === 'string' && blockIndexes.has(route.to)
                    ? blockIndexes.get(route.to)
                    : route.to,
            })),
        } : undefined,
        actionDuration: action.actionDuration,
        actionDurationUnit: action.actionDurationUnit,
    });
};

export function getHedgeCompatibilityError(strategies: StrategyRule[]): string | null {
    if (strategies.length < 2) return 'Select at least two enabled saved strategies for hedging.';
    if (strategies.some(strategy => strategy.conditionGroups.length !== 1)) {
        return 'Hedging requires one IF path per selected strategy. Use separate saved strategies for alternate hedge legs.';
    }
    if (strategies.some(strategy => (strategy.conditionGroups[0]?.tradeActions?.length || 1) !== 1)) {
        return 'Hedging requires exactly one trade action per selected strategy. Use the + Trade Action control outside Hedging mode.';
    }
    const referenceSetup = setupFingerprint(strategies[0]);
    if (strategies.some(strategy => setupFingerprint(strategy) !== referenceSetup)) {
        return 'Hedging requires identical setup conditions, confirmations, and duration for every selected strategy.';
    }
    const barrierActions = new Set(['over', 'under', 'matches', 'differs']);
    const predictions = new Set(strategies.map(strategy => {
        const action = getHedgeAction(strategy);
        return barrierActions.has(action.action)
            ? `${action.action}:${action.actionValue}`
            : action.action;
    }));
    if (predictions.size < 2) {
        return 'Hedging requires at least two different trade predictions.';
    }
    return null;
}

export function createStrategyLegSessions(
    strategies: StrategyRule[],
    config: ContractTypeConfig,
    currentBalance: number,
): Record<string, SessionState> {
    return strategies.reduce<Record<string, SessionState>>((sessions, strategy) => {
        sessions[strategy.id] = {
            ...DEFAULT_SESSION,
            isRunning: true,
            currentStake: calculateNextStake(config, DEFAULT_SESSION, currentBalance),
        };
        return sessions;
    }, {});
}

export function applyIndependentStrategyResult(
    profit: number,
    config: ContractTypeConfig,
    previousSession: SessionState,
    currentBalance: number,
): SessionState {
    const processed = processTradeResult(profit, config, previousSession);
    const next = processed.session;
    next.isRunning = !processed.shouldStop;
    next.isWaitingForSettlement = false;
    next.currentStake = calculateNextStake(config, next, currentBalance);
    return next;
}

export function applyHedgeBatchResults(
    profits: Record<string, number>,
    config: ContractTypeConfig,
    previousLegSessions: Record<string, SessionState>,
    previousCyclePnl: number,
    currentBalance: number,
): HedgeBatchUpdate {
    const rawCyclePnl = previousCyclePnl + Object.values(profits).reduce((total, profit) => total + profit, 0);
    const cyclePnl = roundPnl(rawCyclePnl);
    const strategyIds = Object.keys(profits);

    if (rawCyclePnl > 0) {
        const resetSessions = strategyIds.reduce<Record<string, SessionState>>((sessions, strategyId) => {
            sessions[strategyId] = {
                ...DEFAULT_SESSION,
                isRunning: true,
                currentStake: calculateNextStake(config, DEFAULT_SESSION, currentBalance),
            };
            return sessions;
        }, {});
        return { cyclePnl: 0, legSessions: resetSessions };
    }

    const legSessions = strategyIds.reduce<Record<string, SessionState>>((sessions, strategyId) => {
        const previous = previousLegSessions[strategyId] || DEFAULT_SESSION;
        const profit = profits[strategyId];
        if (profit < 0) {
            sessions[strategyId] = applyIndependentStrategyResult(profit, config, previous, currentBalance);
        } else {
            sessions[strategyId] = {
                ...DEFAULT_SESSION,
                isRunning: true,
                currentStake: calculateNextStake(config, DEFAULT_SESSION, currentBalance),
            };
        }
        return sessions;
    }, {});

    return { cyclePnl, legSessions };
}
