/**
 * Pure money-management policies for Super Intelligence virtual research.
 *
 * This module has no account, network, proposal, or purchase dependencies.
 * Every calculation uses only the supplied virtual equity, risk budget, and
 * immutable policy state.
 */

export const SANDBOX_MM_POLICY_KINDS = [
    'fixed-risk',
    'percentage-equity',
    'add-after-loss',
    'martingale-from-base',
    'compound-win',
    'compound-loss',
    'compound-recovery-reset',
] as const;

export type SandboxMmPolicyKind = (typeof SANDBOX_MM_POLICY_KINDS)[number];

interface BasePolicyConfig {
    /** Stable experiment identity, separate from the strategy hypothesis ID. */
    policyId: string;
    kind: SandboxMmPolicyKind;
    baseStake: number;
}

export interface FixedRiskPolicyConfig extends BasePolicyConfig {
    kind: 'fixed-risk';
}

export interface PercentageEquityPolicyConfig extends BasePolicyConfig {
    kind: 'percentage-equity';
    percentage: number;
}

export interface AddAfterLossPolicyConfig extends BasePolicyConfig {
    kind: 'add-after-loss';
    addAmount: number;
    maxLossSteps: number;
}

export interface MartingaleFromBasePolicyConfig extends BasePolicyConfig {
    kind: 'martingale-from-base';
    multiplier: number;
    maxLossSteps: number;
}

export interface CompoundWinPolicyConfig extends BasePolicyConfig {
    kind: 'compound-win';
    growthPercent: number;
    maxWinSteps: number;
}

export interface CompoundLossPolicyConfig extends BasePolicyConfig {
    kind: 'compound-loss';
    growthPercent: number;
    maxLossSteps: number;
}

export interface CompoundRecoveryResetPolicyConfig extends BasePolicyConfig {
    kind: 'compound-recovery-reset';
    winCompoundPercent: number;
    recoveryMultiplier: number;
    recoveryEscalationMultiplier: number;
    maxRecoverySteps: number;
}

export type SandboxMmPolicyConfig =
    | FixedRiskPolicyConfig
    | PercentageEquityPolicyConfig
    | AddAfterLossPolicyConfig
    | MartingaleFromBasePolicyConfig
    | CompoundWinPolicyConfig
    | CompoundLossPolicyConfig
    | CompoundRecoveryResetPolicyConfig;

export interface SandboxMmPolicyState {
    policyId: string;
    kind: SandboxMmPolicyKind;
    baseStake: number;
    currentStake: number;
    consecutiveWins: number;
    consecutiveLosses: number;
    totalWins: number;
    totalLosses: number;
    cyclePnl: number;
    cyclePeakPnl: number;
    cycleNumber: number;
    inRecovery: boolean;
    recoveryLosses: number;
    recoveryBaseStake: number;
    revision: number;
}

export interface SandboxMmStakeInput {
    virtualEquity: number;
    maxRisk: number;
    minStake: number;
}

export interface SandboxMmStakeDecision {
    allowed: boolean;
    stake: number;
    desiredStake: number;
    availableRisk: number;
    reason: 'ready' | 'insufficient-budget';
}

export interface SandboxMmSettlement {
    outcome: 'win' | 'loss';
    /** Exact virtual trade PnL, derived outside this policy from proposal economics. */
    pnl: number;
}

const roundCents = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const floorCents = (value: number): number => Math.floor((value + Number.EPSILON) * 100) / 100;
const boundedStep = (value: number, maximum: number): number => Math.min(Math.max(0, value), maximum);

const requireFinite = (name: string, value: number): void => {
    if (!Number.isFinite(value)) throw new Error(`${name} must be finite.`);
};

const requirePositive = (name: string, value: number): void => {
    requireFinite(name, value);
    if (value <= 0) throw new Error(`${name} must be greater than zero.`);
};

const requireNonNegative = (name: string, value: number): void => {
    requireFinite(name, value);
    if (value < 0) throw new Error(`${name} must not be negative.`);
};

const requireWholeNumber = (name: string, value: number): void => {
    requireNonNegative(name, value);
    if (!Number.isInteger(value)) throw new Error(`${name} must be a whole number.`);
};

const validateConfig = (config: SandboxMmPolicyConfig): void => {
    if (!config.policyId.trim()) throw new Error('policyId is required.');
    requirePositive('baseStake', config.baseStake);

    switch (config.kind) {
        case 'fixed-risk':
            return;
        case 'percentage-equity':
            requirePositive('percentage', config.percentage);
            if (config.percentage > 100) throw new Error('percentage must not exceed 100.');
            return;
        case 'add-after-loss':
            requireNonNegative('addAmount', config.addAmount);
            requireWholeNumber('maxLossSteps', config.maxLossSteps);
            return;
        case 'martingale-from-base':
            requireFinite('multiplier', config.multiplier);
            if (config.multiplier < 1) throw new Error('multiplier must be at least one.');
            requireWholeNumber('maxLossSteps', config.maxLossSteps);
            return;
        case 'compound-win':
            requireNonNegative('growthPercent', config.growthPercent);
            requireWholeNumber('maxWinSteps', config.maxWinSteps);
            return;
        case 'compound-loss':
            requireNonNegative('growthPercent', config.growthPercent);
            requireWholeNumber('maxLossSteps', config.maxLossSteps);
            return;
        case 'compound-recovery-reset':
            requireNonNegative('winCompoundPercent', config.winCompoundPercent);
            requireFinite('recoveryMultiplier', config.recoveryMultiplier);
            if (config.recoveryMultiplier < 1) throw new Error('recoveryMultiplier must be at least one.');
            requireFinite('recoveryEscalationMultiplier', config.recoveryEscalationMultiplier);
            if (config.recoveryEscalationMultiplier < 1) {
                throw new Error('recoveryEscalationMultiplier must be at least one.');
            }
            requireWholeNumber('maxRecoverySteps', config.maxRecoverySteps);
    }
};

const assertMatchingState = (config: SandboxMmPolicyConfig, state: SandboxMmPolicyState): void => {
    validateConfig(config);
    if (state.policyId !== config.policyId || state.kind !== config.kind) {
        throw new Error('Policy state does not belong to this policy configuration.');
    }

    if (!state.policyId.trim()) throw new Error('Policy state policyId is required.');
    requirePositive('state.baseStake', state.baseStake);
    requireNonNegative('state.currentStake', state.currentStake);
    requireWholeNumber('state.consecutiveWins', state.consecutiveWins);
    requireWholeNumber('state.consecutiveLosses', state.consecutiveLosses);
    requireWholeNumber('state.totalWins', state.totalWins);
    requireWholeNumber('state.totalLosses', state.totalLosses);
    requireFinite('state.cyclePnl', state.cyclePnl);
    requireFinite('state.cyclePeakPnl', state.cyclePeakPnl);
    requireWholeNumber('state.cycleNumber', state.cycleNumber);
    requireWholeNumber('state.recoveryLosses', state.recoveryLosses);
    requirePositive('state.recoveryBaseStake', state.recoveryBaseStake);
    requireWholeNumber('state.revision', state.revision);

    if (state.cycleNumber < 1) throw new Error('state.cycleNumber must be at least one.');
    if (state.baseStake !== roundCents(config.baseStake)) {
        throw new Error('Policy state baseStake does not match its policy configuration.');
    }
    if (state.totalWins < state.consecutiveWins || state.totalLosses < state.consecutiveLosses) {
        throw new Error('Policy state consecutive counters exceed their totals.');
    }
    if (state.cyclePeakPnl < state.cyclePnl) {
        throw new Error('Policy state cycle peak is below current cycle PnL.');
    }
    if (typeof state.inRecovery !== 'boolean') throw new Error('state.inRecovery must be boolean.');
    if (config.kind !== 'compound-recovery-reset' && (state.inRecovery || state.recoveryLosses !== 0)) {
        throw new Error('Recovery state belongs only to compound recovery reset.');
    }
    if (!state.inRecovery && state.recoveryLosses !== 0) {
        throw new Error('Recovery loss count requires active recovery state.');
    }
    if (state.inRecovery && config.kind === 'compound-recovery-reset' && state.currentStake <= 0) {
        throw new Error('Active recovery requires a positive current stake.');
    }
};

export const createSandboxMmPolicyState = (config: SandboxMmPolicyConfig): SandboxMmPolicyState => {
    validateConfig(config);
    const baseStake = roundCents(config.baseStake);
    return {
        policyId: config.policyId,
        kind: config.kind,
        baseStake,
        currentStake: baseStake,
        consecutiveWins: 0,
        consecutiveLosses: 0,
        totalWins: 0,
        totalLosses: 0,
        cyclePnl: 0,
        cyclePeakPnl: 0,
        cycleNumber: 1,
        inRecovery: false,
        recoveryLosses: 0,
        recoveryBaseStake: baseStake,
        revision: 0,
    };
};

const desiredStakeFor = (config: SandboxMmPolicyConfig, state: SandboxMmPolicyState, equity: number): number => {
    switch (config.kind) {
        case 'fixed-risk':
            return state.baseStake;
        case 'percentage-equity':
            return equity * (config.percentage / 100);
        case 'add-after-loss':
            return state.baseStake + config.addAmount * boundedStep(state.consecutiveLosses, config.maxLossSteps);
        case 'martingale-from-base':
            return state.baseStake * config.multiplier ** boundedStep(state.consecutiveLosses, config.maxLossSteps);
        case 'compound-win':
            return (
                state.baseStake *
                (1 + config.growthPercent / 100) ** boundedStep(state.consecutiveWins, config.maxWinSteps)
            );
        case 'compound-loss':
            return (
                state.baseStake *
                (1 + config.growthPercent / 100) ** boundedStep(state.consecutiveLosses, config.maxLossSteps)
            );
        case 'compound-recovery-reset':
            return state.currentStake;
    }
};

/**
 * Select the next virtual stake. The risk budget is authoritative: a minimum
 * stake never permits the policy to exceed virtual equity or maxRisk.
 */
export const calculateSandboxMmStake = (
    config: SandboxMmPolicyConfig,
    state: SandboxMmPolicyState,
    input: SandboxMmStakeInput
): SandboxMmStakeDecision => {
    assertMatchingState(config, state);
    requireNonNegative('virtualEquity', input.virtualEquity);
    requireNonNegative('maxRisk', input.maxRisk);
    requirePositive('minStake', input.minStake);

    const equity = floorCents(input.virtualEquity);
    const availableRisk = Math.max(0, floorCents(Math.min(equity, input.maxRisk)));
    const minimum = roundCents(input.minStake);
    const desiredStake = Math.max(0, roundCents(desiredStakeFor(config, state, equity)));

    if (availableRisk < minimum) {
        return { allowed: false, stake: 0, desiredStake, availableRisk, reason: 'insufficient-budget' };
    }

    const stake = Math.min(Math.max(minimum, desiredStake), availableRisk);
    return { allowed: true, stake: roundCents(stake), desiredStake, availableRisk, reason: 'ready' };
};

const resetRecoveryCycle = (state: SandboxMmPolicyState): SandboxMmPolicyState => ({
    ...state,
    currentStake: state.baseStake,
    consecutiveWins: 0,
    consecutiveLosses: 0,
    cyclePnl: 0,
    cyclePeakPnl: 0,
    cycleNumber: state.cycleNumber + 1,
    inRecovery: false,
    recoveryLosses: 0,
    recoveryBaseStake: state.baseStake,
});

/** Return a new policy state after one exact virtual settlement. */
export const settleSandboxMmPolicy = (
    config: SandboxMmPolicyConfig,
    state: SandboxMmPolicyState,
    settlement: SandboxMmSettlement
): SandboxMmPolicyState => {
    assertMatchingState(config, state);
    requireFinite('pnl', settlement.pnl);
    if (settlement.outcome === 'win' && settlement.pnl < 0) throw new Error('A win cannot have negative PnL.');
    if (settlement.outcome === 'loss' && settlement.pnl > 0) throw new Error('A loss cannot have positive PnL.');

    const won = settlement.outcome === 'win';
    const cyclePnl = roundCents(state.cyclePnl + settlement.pnl);
    const next: SandboxMmPolicyState = {
        ...state,
        consecutiveWins: won ? state.consecutiveWins + 1 : 0,
        consecutiveLosses: won ? 0 : state.consecutiveLosses + 1,
        totalWins: state.totalWins + (won ? 1 : 0),
        totalLosses: state.totalLosses + (won ? 0 : 1),
        cyclePnl,
        cyclePeakPnl: Math.max(state.cyclePeakPnl, cyclePnl),
        revision: state.revision + 1,
    };

    if (config.kind !== 'compound-recovery-reset') {
        next.currentStake = roundCents(desiredStakeFor(config, next, 0));
        return next;
    }

    if (state.inRecovery) {
        if (won && cyclePnl >= 0) return resetRecoveryCycle(next);
        if (!won) {
            next.recoveryLosses = state.recoveryLosses + 1;
            const step = boundedStep(next.recoveryLosses, config.maxRecoverySteps);
            next.currentStake = roundCents(state.recoveryBaseStake * config.recoveryEscalationMultiplier ** step);
        }
        return next;
    }

    if (won) {
        next.currentStake = roundCents(state.currentStake + state.baseStake * (config.winCompoundPercent / 100));
        return next;
    }

    next.inRecovery = true;
    next.recoveryLosses = 0;
    next.recoveryBaseStake = roundCents(Math.max(state.baseStake, state.cyclePeakPnl * config.recoveryMultiplier));
    next.currentStake = next.recoveryBaseStake;
    return next;
};
