/**
 * Digit Trading Engine — self-contained trading + money management logic.
 * Zero dependency on Blockly bot engine or existing trade stores.
 * Uses direct api_base.api.send() for purchases and api_base.api.onMessage() for settlements.
 */
import { api_base } from '@/external/bot-skeleton/services/api/api-base';

// ───────────── Types ─────────────
export type DigitContractType = 'over_under' | 'even_odd' | 'matches_differs' | 'rise_fall' | 'only_ups_downs' | 'strategy_builder';
export type MmType = 'none' | 'martingale' | 'add' | 'percentage' | 'compound_win' | 'compound_loss' | 'compound_win_recovery';
export type CompoundWinRecoveryMode = 'none' | 'martingale' | 'add_fixed' | 'percentage_balance';
export type TickSpeed = 'normal' | 'medium' | 'fast';
export type ExecutionMode = 'conditions' | 'continuous' | 'continuous_recovery_analysis';
export type FixedEntryPointMode = 'manual' | 'smart';
export type FixedEntryPointSource = 'digits' | 'percentage' | 'movements' | 'candles';
export type FixedDigitTrigger =
    | 'exact'
    | 'even'
    | 'odd'
    | `most_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
    | `least_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
    | `top_${2 | 3 | 4 | 5}`
    | `bottom_${2 | 3 | 4 | 5}`;

export interface FixedEntryPointConfig {
    enabled: boolean;
    mode: FixedEntryPointMode;
    source: FixedEntryPointSource;
    digitTrigger: FixedDigitTrigger;
    digitValue: number;
    digitCount: number;
    lookback: number;
    movementDirection: 'rise' | 'fall';
    movementCount: number;
    candleDirection: 'bullish' | 'bearish';
    candleCount: number;
    candleTimeframe: number;
    candleTimeframeUnit: 's' | 'm' | 'h' | 'd';
    analysisWindowSeconds: number;
}
export type DurationUnit = 't' | 's' | 'm' | 'h' | 'd';
export type ActivationTrigger = 'loss' | 'win' | 'recovery_win' | 'drawdown' | 'total_trades' | 'profit_target';
export type ResetStakeTrigger = 'win' | 'loss' | 'profit_gte';
export type ResetStakeProfitMode = 'base_stake' | 'custom';
export type PredictionSide = 'over' | 'under' | 'even' | 'odd' | 'matches' | 'differs' | 'rise' | 'fall' | 'only_ups' | 'only_downs';
export type StakeMode = 'fixed' | 'percentage';
export type EntryCondition = 'none' | 'second_least_to_least';
export type EntryConditionMarket = string; // symbol like 'R_100' or '__auto__'
export type BarrierMode = 'manual' | 'ranked';

export interface DigitDistributionSnapshot {
    counts: number[];
    sampleSize: number;
    trackedDigit: number;
    trackedPercentage: number;
}

export interface ContractTypeConfig {
    baseStake: number;
    stakeMode: StakeMode;
    percentageStake: number; // 0.01 – 100, only used when stakeMode === 'percentage'
    takeProfit: number;
    stopLoss: number;
    tradeLimit: number; // 0 keeps the session unlimited
    purchaseDuration: number;   // ticks (1-10, default 1)
    durationUnit: DurationUnit;
    mmType: MmType;
    mmParam: number;
    activationTrigger: ActivationTrigger | null;
    activationCount: number;
    resetStakeEnabled: boolean;
    resetStakeTrigger: ResetStakeTrigger;
    resetStakeCount: number;
    resetStakeProfitMode: ResetStakeProfitMode; // 'base_stake' = use baseStake as threshold, 'custom' = use resetStakeProfitThreshold
    resetStakeProfitThreshold: number; // custom profit threshold when resetStakeProfitMode === 'custom'
    tickSpeed: TickSpeed;
    executionMode: ExecutionMode;
    prediction: PredictionSide | null;
    entryCondition: EntryCondition; // matches/differs only
    entryConditionMarket: EntryConditionMarket; // '__auto__' for all markets, or specific symbol
    strategyAutoMarkets: boolean; // strategy builder only
    stayOnWinningMarket: boolean; // lock to winning market, switch on loss
    entryPoint: FixedEntryPointConfig;
    compoundWinRecoveryMode: CompoundWinRecoveryMode; // recovery sub-strategy for compound_win_recovery
    compoundWinRecoveryParam: number; // parameter for the recovery sub-strategy
}

export interface StrategyMarketSupport {
    symbol: string;
    display_name: string;
    contractTypes: string[];
}

export interface SessionState {
    isRunning: boolean;
    currentStake: number;
    sessionPnl: number;
    consecutiveLosses: number;
    consecutiveWins: number;
    consecutiveWinProfit: number;
    isRecoveryMode: boolean;
    recoveryWins: number;
    recoveryCompleted: boolean; // true once a full recovery cycle succeeded — prevents re-entry until a NEW loss streak
    lossStreakAccumulatedLoss: number;
    totalTrades: number;
    wins: number;
    losses: number;
    lastProfit: number;
    isWaitingForSettlement: boolean;
    mmActiveTrades: number; // trades executed while MM activation condition is continuously true
    mmResetWins: number;
    mmResetLosses: number;
    mmCycleStartPnl: number;
    mmCycleStartTrades: number;
    cwrCompoundedStake: number; // tracks the compounded stake for compound_win_recovery during normal compounding phase
}

// ───────────── Defaults ─────────────
export const DEFAULT_ENTRY_POINT: FixedEntryPointConfig = {
    enabled: false,
    mode: 'manual',
    source: 'digits',
    digitTrigger: 'exact',
    digitValue: 5,
    digitCount: 1,
    lookback: 1000,
    movementDirection: 'rise',
    movementCount: 2,
    candleDirection: 'bullish',
    candleCount: 1,
    candleTimeframe: 1,
    candleTimeframeUnit: 'm',
    analysisWindowSeconds: 15,
};

export const DEFAULT_CONFIG: ContractTypeConfig = {
    baseStake: 0.35,
    stakeMode: 'fixed',
    percentageStake: 10,
    takeProfit: 10,
    stopLoss: 10,
    tradeLimit: 0,
    purchaseDuration: 1,
    mmType: 'none',
    mmParam: 2,
    activationTrigger: null,
    activationCount: 1,
    resetStakeEnabled: true,
    resetStakeTrigger: 'win',
    resetStakeCount: 1,
    resetStakeProfitMode: 'base_stake',
    resetStakeProfitThreshold: 0.35,
    tickSpeed: 'normal',
    executionMode: 'conditions',
    durationUnit: 't',
    prediction: null,
    entryCondition: 'none',
    entryConditionMarket: '__auto__',
    strategyAutoMarkets: false,
    stayOnWinningMarket: false,
    entryPoint: { ...DEFAULT_ENTRY_POINT },
    compoundWinRecoveryMode: 'none' as CompoundWinRecoveryMode,
    compoundWinRecoveryParam: 2,
};

export const DEFAULT_SESSION: SessionState = {
    isRunning: false,
    currentStake: DEFAULT_CONFIG.baseStake,
    sessionPnl: 0,
    consecutiveLosses: 0,
    consecutiveWins: 0,
    consecutiveWinProfit: 0,
    isRecoveryMode: false,
    recoveryWins: 0,
    recoveryCompleted: false,
    lossStreakAccumulatedLoss: 0,
    totalTrades: 0,
    wins: 0,
    losses: 0,
    lastProfit: 0,
    isWaitingForSettlement: false,
    mmActiveTrades: 0,
    mmResetWins: 0,
    mmResetLosses: 0,
    mmCycleStartPnl: 0,
    mmCycleStartTrades: 0,
    cwrCompoundedStake: 0,
};

// ───────────── Mapping: prediction → Deriv contract_type ─────────────
const PREDICTION_TO_CONTRACT: Record<PredictionSide, string> = {
    over: 'DIGITOVER',
    under: 'DIGITUNDER',
    even: 'DIGITEVEN',
    odd: 'DIGITODD',
    matches: 'DIGITMATCH',
    differs: 'DIGITDIFF',
    rise: 'CALL',
    fall: 'PUT',
    only_ups: 'RUNHIGH',
    only_downs: 'RUNLOW',
};

const NEEDS_BARRIER = new Set<string>(['DIGITOVER', 'DIGITUNDER', 'DIGITMATCH', 'DIGITDIFF']);

// ───────────── MM Label helpers ─────────────
export const MM_TYPE_OPTIONS: { value: MmType; label: string; description: string }[] = [
    { value: 'none', label: 'None', description: 'No money management — always use base stake' },
    { value: 'martingale', label: 'Martingale', description: 'Multiply the base stake by X at each activation level' },
    { value: 'add', label: 'Add Fixed', description: 'Add X to the base stake at each activation level' },
    { value: 'percentage', label: '% of Balance', description: 'Use X% of current account balance as next stake' },
    { value: 'compound_win', label: 'Compound Win+Stake', description: 'Add qualifying accumulated wins to the base stake' },
    { value: 'compound_loss', label: 'Compound Loss+Stake', description: 'Add the active loss streak to the base stake, then reset after a win' },
    { value: 'compound_win_recovery', label: 'Compound Win+Recovery Reset', description: 'Compound wins until a loss triggers recovery mode, then use base stake with a chosen recovery strategy to recover losses' },
];

export const COMPOUND_WIN_RECOVERY_OPTIONS: { value: CompoundWinRecoveryMode; label: string; description: string }[] = [
    { value: 'none', label: 'None', description: 'No recovery adjustment — pure compounding continues' },
    { value: 'martingale', label: 'Martingale', description: 'Multiply the base stake by X for recovery trades' },
    { value: 'add_fixed', label: 'Add Fixed', description: 'Add a fixed amount to the base stake for recovery trades' },
    { value: 'percentage_balance', label: '% of Balance', description: 'Use X% of available balance as recovery stake' },
];

export const ACTIVATION_OPTIONS: { value: ActivationTrigger; label: string }[] = [
    { value: 'loss', label: 'After Loss(es)' },
    { value: 'win', label: 'After Win(s)' },
    { value: 'recovery_win', label: 'After Recovery Win(s)' },
    { value: 'drawdown', label: 'After Drawdown' },
    { value: 'total_trades', label: 'After N Trades' },
    { value: 'profit_target', label: 'After Profit Target' },
];

export function getMmParamLabel(mmType: MmType): string {
    switch (mmType) {
        case 'martingale': return 'Multiplier (X)';
        case 'add': return 'Add Amount (X)';
        case 'percentage': return '% of Balance (X)';
        case 'compound_win': return 'Mode';
        case 'compound_loss': return 'Mode';
        case 'compound_win_recovery': return 'Mode';
        default: return 'Value';
    }
}

export function getCwrParamLabel(mode: CompoundWinRecoveryMode): string {
    switch (mode) {
        case 'martingale': return 'Recovery Multiplier (X)';
        case 'add_fixed': return 'Recovery Add Amount ($)';
        case 'percentage_balance': return 'Recovery % of Balance (%)';
        default: return 'Value';
    }
}

export function getCwrParamHint(mode: CompoundWinRecoveryMode): string {
    switch (mode) {
        case 'martingale': return 'e.g. 2 means double the base stake for recovery';
        case 'add_fixed': return 'e.g. 1 adds $1.00 to the base stake for recovery';
        case 'percentage_balance': return 'e.g. 0.1 uses 0.1% of balance as recovery stake';
        default: return '';
    }
}

export function getCwrParamMin(mode: CompoundWinRecoveryMode): number {
    switch (mode) {
        case 'martingale': return 1.01;
        case 'add_fixed': return 0.01;
        case 'percentage_balance': return 0.01;
        default: return 0.01;
    }
}

export function getCwrParamMax(mode: CompoundWinRecoveryMode): number | undefined {
    switch (mode) {
        case 'martingale': return undefined;
        case 'add_fixed': return undefined;
        case 'percentage_balance': return 100;
        default: return undefined;
    }
}

export function getCwrParamStep(mode: CompoundWinRecoveryMode): number {
    switch (mode) {
        case 'martingale': return 0.1;
        case 'add_fixed': return 0.1;
        case 'percentage_balance': return 0.01;
        default: return 0.1;
    }
}

export function getCwrDefaultParam(mode: CompoundWinRecoveryMode): number {
    switch (mode) {
        case 'martingale': return 2;
        case 'add_fixed': return 1;
        case 'percentage_balance': return 0.1;
        default: return 1;
    }
}

export function getMmParamHint(mmType: MmType): string {
    switch (mmType) {
        case 'martingale': return 'e.g. 2 means double the stake';
        case 'add': return 'e.g. 0.35 adds $0.35 to stake';
        case 'percentage': return 'e.g. 2 means 2% of balance';
        default: return '';
    }
}

export function getMmDescription(mmType: MmType): string {
    return MM_TYPE_OPTIONS.find(o => o.value === mmType)?.description || '';
}

export function getMmDefaultParam(mmType: MmType): number {
    switch (mmType) {
        case 'martingale': return 2;
        case 'add': return 1;
        case 'percentage': return 10;
        case 'compound_win_recovery': return 2;
        default: return 1;
    }
}

// ───────────── Tick Speed helpers ─────────────
export const TICK_SPEED_OPTIONS: { value: TickSpeed; label: string; description: string }[] = [
    { value: 'normal', label: 'Normal', description: 'Standard result-serial execution with a 1.2 second pause' },
    { value: 'medium', label: 'Medium', description: 'Controlled execution every 0.35 seconds while results settle in the background' },
    { value: 'fast', label: 'Fast Tick', description: 'One eligible execution on every fresh websocket tick' },
];

export function getTickDelay(speed: TickSpeed): number {
    switch (speed) {
        case 'fast': return 0;     // Fast mode is driven by websocket ticks.
        case 'medium': return 350;
        default: return 1200;
    }
}

export function getSettlementPollInterval(speed: TickSpeed): number {
    switch (speed) {
        case 'fast': return 200;   // Fast polling for fast tick mode
        case 'medium': return 300; // Faster polling for medium
        default: return 1500;
    }
}

export const DURATION_UNIT_OPTIONS: { value: DurationUnit; label: string; min: number; max: number }[] = [
    { value: 't', label: 'Ticks', min: 1, max: 10 },
    { value: 's', label: 'Seconds', min: 1, max: 15 },
    { value: 'm', label: 'Minutes', min: 1, max: 60 },
    { value: 'h', label: 'Hours', min: 1, max: 24 },
    { value: 'd', label: 'Days', min: 1, max: 365 },
];

export const STAKE_MODE_OPTIONS: { value: StakeMode; label: string; description: string }[] = [
    { value: 'fixed', label: 'Base Stake', description: 'Use a fixed amount per trade' },
    { value: 'percentage', label: '% of Balance', description: 'Use X% of account balance per trade' },
];

export const ENTRY_CONDITION_OPTIONS: { value: EntryCondition; label: string; description: string }[] = [
    { value: 'none', label: 'None (Immediate)', description: 'Trade every cycle without conditions' },
    { value: 'second_least_to_least', label: '2nd Least → Least Digit', description: 'Wait for the second-least digit to become least after a 2-point distribution drop' },
];

export function getDurationLimits(ct: DigitContractType, unit?: DurationUnit): { min: number; max: number } {
    if (ct === 'only_ups_downs') return { min: 2, max: 5 };
    if (ct === 'rise_fall' && unit) {
        const opt = DURATION_UNIT_OPTIONS.find(o => o.value === unit);
        return opt ? { min: opt.min, max: opt.max } : { min: 1, max: 10 };
    }
    return { min: 1, max: 10 };
}

/**
 * Compute the expiry epoch (seconds) given a buy_time epoch and duration config.
 * For tick-based contracts (durationUnit='t'), returns null — tick expiry is
 * determined server-side and not predictable from buy_time.
 */
export function computeExpiryEpoch(buyTimeEpoch: number, duration: number, durationUnit: DurationUnit): number | null {
    if (durationUnit === 't') return null; // ticks — server determines expiry
    const buyMoment = buyTimeEpoch;
    switch (durationUnit) {
        case 's': return buyMoment + duration;
        case 'm': return buyMoment + duration * 60;
        case 'h': return buyMoment + duration * 3600;
        case 'd': return buyMoment + duration * 86400;
        default: return null;
    }
}

/**
 * Format remaining seconds into a human-readable countdown string.
 * Returns '' when time is up or negative.
 */
export function formatCountdown(remainingSeconds: number): string {
    if (remainingSeconds <= 0) return '';
    if (remainingSeconds < 60) return `${Math.ceil(remainingSeconds)}s`;
    const mins = Math.floor(remainingSeconds / 60);
    const secs = Math.ceil(remainingSeconds % 60);
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

// ───────────── Core: Calculate next stake ─────────────
export function calculateNextStake(
    config: ContractTypeConfig,
    session: SessionState,
    currentBalance: number,
): number {
    const { mmType, mmParam, activationTrigger, activationCount, baseStake, stakeMode, percentageStake,
            compoundWinRecoveryMode, compoundWinRecoveryParam } = config;
    const {
        consecutiveLosses, consecutiveWins, consecutiveWinProfit,
        isRecoveryMode, recoveryWins, lossStreakAccumulatedLoss,
        cwrCompoundedStake,
    } = session;

    // Compute the effective base stake (before MM)
    const effectiveBase = stakeMode === 'percentage'
        ? Math.max(0.35, (currentBalance * Math.min(100, Math.max(0.01, percentageStake))) / 100)
        : baseStake;

    // ── compound_win_recovery: self-contained two-phase logic ──
    if (mmType === 'compound_win_recovery') {
        return calculateCwrNextStake(
            config,
            session,
            effectiveBase,
            currentBalance,
            cwrCompoundedStake,
        );
    }

    // Check activation: only apply MM if activation condition is met
    const activationLevel = getActivationLevel(
        activationTrigger, activationCount,
        consecutiveLosses, consecutiveWins,
        isRecoveryMode, recoveryWins,
        session.sessionPnl - (session.mmCycleStartPnl ?? 0),
        session.totalTrades - (session.mmCycleStartTrades ?? 0),
        session.mmActiveTrades,
    );

    if (activationLevel === 0 || mmType === 'none') return roundStake(effectiveBase);

    // In recovery mode, apply MM formula using effectiveBase as the starting point
    // and scale up by recovery level (how many recovery trades have passed)
    const nextStake = isRecoveryMode
        ? applyMmFromBase(
            mmType,
            mmParam,
            effectiveBase,
            currentBalance,
            consecutiveWinProfit,
            lossStreakAccumulatedLoss,
            activationLevel,
        )
        : applyMmFormula(
            mmType,
            mmParam,
            effectiveBase,
            currentBalance,
            consecutiveWinProfit,
            lossStreakAccumulatedLoss,
            activationLevel,
        );

    return roundStake(Math.max(0.35, nextStake));
}

/**
 * Compound Win Plus Recovery Reset — standalone stake calculator.
 *
 * Phase 1 (Normal Compounding): Each win adds its profit to the running compounded
 * stake. Losses during this phase just don't compound — the stake stays where it is.
 *
 * Phase 2 (Recovery): Triggered by the configured activation condition (e.g. after N
 * consecutive losses). The stake is computed from the ORIGINAL base stake (not the
 * compounded amount) using the selected recovery sub-strategy:
 *   - none:        stays at effectiveBase (pure compounding — no recovery adjustment)
 *   - martingale:  effectiveBase * recoveryParam ^ recoveryLevel
 *   - add_fixed:    effectiveBase + recoveryParam * recoveryLevel
 *   - percentage_balance: balance * recoveryParam / 100
 *
 * After successful recovery (per user's reset rule), all counters reset and Phase 1
 * starts fresh from base stake.
 */
function calculateCwrNextStake(
    config: ContractTypeConfig,
    session: SessionState,
    effectiveBase: number,
    currentBalance: number,
    cwrCompoundedStake: number,
): number {
    const { activationTrigger, activationCount, compoundWinRecoveryMode, compoundWinRecoveryParam } = config;

    // In recovery mode, compute stake from base using recovery sub-strategy
    if (session.isRecoveryMode) {
        const recoveryLevel = Math.max(1, session.recoveryWins);

        switch (compoundWinRecoveryMode) {
            case 'none':
                // No recovery adjustment — just use effective base stake
                return roundStake(Math.max(0.35, effectiveBase));

            case 'martingale':
                // Base stake * multiplier ^ recoveryLevel
                return roundStake(Math.max(0.35, effectiveBase * Math.pow(Math.max(1.01, compoundWinRecoveryParam), recoveryLevel)));

            case 'add_fixed':
                // Base stake + fixed amount * recoveryLevel
                return roundStake(Math.max(0.35, effectiveBase + Math.max(0.01, compoundWinRecoveryParam) * recoveryLevel));

            case 'percentage_balance': {
                // Balance * percent / 100, minimum 0.35
                const pctStake = (currentBalance * Math.min(100, Math.max(0.01, compoundWinRecoveryParam))) / 100;
                return roundStake(Math.max(0.35, pctStake));
            }

            default:
                return roundStake(Math.max(0.35, effectiveBase));
        }
    }

    // ── Post-recovery fresh start: skip activation check but allow normal compounding ──
    // After recovery completes, cwrCompoundedStake is reset to 0 by processTradeResult.
    // The first trade uses effectiveBase. On subsequent wins, processTradeResult updates
    // cwrCompoundedStake (base + winnings), so this guard naturally progresses into
    // normal compounding. The key purpose is to skip re-activation, NOT to block compounding.
    if (session.recoveryCompleted && !session.isRecoveryMode) {
        return roundStake(Math.max(0.35, cwrCompoundedStake > 0 ? cwrCompoundedStake : effectiveBase));
    }

    // Not yet in recovery mode — check if activation condition triggers recovery
    // Use CYCLE-RELATIVE PnL and trade counts (consistent with processTradeResult's
    // wasMoneyManagementActive check). Using raw sessionPnl/totalTrades breaks in
    // cycle 2+ because raw values include prior-cycle results.
    const cyclePnl = session.sessionPnl - (session.mmCycleStartPnl ?? 0);
    const cycleTrades = session.totalTrades - (session.mmCycleStartTrades ?? 0);
    const activationLevel = getActivationLevel(
        activationTrigger,
        activationCount,
        session.consecutiveLosses,
        session.consecutiveWins,
        session.isRecoveryMode,
        session.recoveryWins,
        cyclePnl,
        cycleTrades,
        session.mmActiveTrades,
    );

    if (activationLevel > 0) {
        // Activation condition is met but isRecoveryMode is not yet true.
        // This can happen transiently when processTradeResult hasn't set the flag yet,
        // OR when recoveryCompleted prevents recovery entry (Bug A, now fixed).
        // In either case, do NOT apply the recovery formula here — that would corrupt
        // the stake by mixing recovery math with normal compounding.
        // processTradeResult will set isRecoveryMode=true on the next qualifying trade,
        // and the isRecoveryMode branch above will handle the recovery formula.
        // For now, continue normal compounding.
        return roundStake(Math.max(0.35, cwrCompoundedStake > 0 ? cwrCompoundedStake : effectiveBase));
    }

    // Normal compounding phase: use the compounded stake directly.
    // cwrCompoundedStake is maintained by processTradeResult which adds win profits
    // to the running total. Do NOT add lastProfit here — it is already included.
    return roundStake(Math.max(0.35, cwrCompoundedStake > 0 ? cwrCompoundedStake : effectiveBase));
}

/**
 * Only result-independent fixed-stake trades may safely overlap settlement.
 * Result-dependent stake modes stay serial so every next stake uses the latest
 * settled outcome; medium and fast resume at their selected pace afterwards.
 */
export function canOpenBeforeSettlement(speed: TickSpeed, mmType: MmType): boolean {
    return speed !== 'normal' && mmType === 'none';
}

function getActivationLevel(
    trigger: ActivationTrigger | null,
    count: number,
    consecutiveLosses: number,
    consecutiveWins: number,
    isRecoveryMode: boolean,
    recoveryWins: number,
    sessionPnl: number,
    totalTrades: number,
    mmActiveTrades: number,
): number {
    if (!trigger) return 0;

    switch (trigger) {
        case 'drawdown': {
            const threshold = Math.max(0.01, Math.abs(count || 1));
            return sessionPnl <= -threshold ? mmActiveTrades : 0;
        }
        case 'profit_target': {
            const threshold = Math.max(0.01, Math.abs(count || 1));
            return sessionPnl >= threshold ? mmActiveTrades : 0;
        }
        case 'total_trades': {
            const threshold = Math.max(1, Math.floor(count || 1));
            return totalTrades < threshold ? 0 : totalTrades - threshold + 1;
        }
        default: {
            const threshold = Math.max(1, Math.floor(count || 1));
            const qualifyingRuns = trigger === 'loss'
                ? consecutiveLosses
                : trigger === 'win'
                    ? consecutiveWins
                    : isRecoveryMode ? recoveryWins : 0;
            return qualifyingRuns < threshold ? 0 : qualifyingRuns - threshold + 1;
        }
    }
}

/**
 * Apply MM formula starting from baseStake, leveling up step-by-step
 * for each recovery win that has occurred. This ensures no stake jumping —
 * each step builds on the previous one from base.
 */
function applyMmFromBase(
    mmType: MmType,
    mmParam: number,
    baseStake: number,
    currentBalance: number,
    lastProfit: number,
    accumulatedLoss: number,
    recoveryLevel: number,
): number {
    // recoveryLevel is the number of completed recovery wins.
    // The NEXT stake is computed by applying MM (recoveryLevel) times from base.
    // This gives a clean progression: base → base*M → base*M*M → ...
    return applyMmFormula(
        mmType,
        mmParam,
        baseStake,
        currentBalance,
        lastProfit,
        accumulatedLoss,
        recoveryLevel,
    );
}

function applyMmFormula(
    mmType: MmType,
    mmParam: number,
    currentStake: number,
    currentBalance: number,
    lastProfit: number,
    accumulatedLoss: number,
    activationLevel: number,
): number {
    switch (mmType) {
        case 'martingale':
            return currentStake * Math.pow(Math.max(1, mmParam), activationLevel);
        case 'add':
            return currentStake + Math.max(0, mmParam) * activationLevel;
        case 'percentage':
            return (currentBalance * Math.min(100, Math.max(0.01, mmParam))) / 100;
        case 'compound_win':
            return Math.max(currentStake + lastProfit, 0.35);
        case 'compound_loss':
            return Math.max(currentStake + accumulatedLoss, 0.35);
        case 'compound_win_recovery':
            // In compound_win_recovery mode, the applyMmFormula is NOT called directly.
            // Instead, calculateNextStake handles this type specially before calling applyMmFormula.
            // This case is a safety fallback.
            return currentStake;
        default:
            return currentStake;
    }
}

// ───────────── Core: Process trade result → update session ─────────────
export function processTradeResult(
    profit: number,
    config: ContractTypeConfig,
    session: SessionState,
): { session: SessionState; shouldStop: boolean; stopReason: string | null; nextStake: number; mmCycleJustReset: boolean } {
    const newSession = { ...session };
    let mmCycleJustReset = false;
    const isWin = profit > 0;
    const wasMoneyManagementActive = config.mmType !== 'none' && getActivationLevel(
        config.activationTrigger,
        config.activationCount,
        session.consecutiveLosses,
        session.consecutiveWins,
        session.isRecoveryMode,
        session.recoveryWins,
        session.sessionPnl - (session.mmCycleStartPnl ?? 0),
        session.totalTrades - (session.mmCycleStartTrades ?? 0),
        session.mmActiveTrades,
    ) > 0;

    newSession.totalTrades += 1;
    newSession.sessionPnl = Math.round((newSession.sessionPnl + profit) * 100) / 100;
    newSession.lastProfit = profit;
    newSession.isWaitingForSettlement = false;

    if (isWin) {
        newSession.wins += 1;
        newSession.consecutiveWins += 1;
        newSession.consecutiveWinProfit = roundStake(newSession.consecutiveWinProfit + profit);
        newSession.consecutiveLosses = 0;

        // Track whether we just entered recovery this trade
        let justEnteredRecovery = false;

        if (newSession.isRecoveryMode) {
            newSession.recoveryWins += 1;
        }

        // ── compound_win_recovery: update compounded stake during Phase 1 ──
        if (config.mmType === 'compound_win_recovery' && !newSession.isRecoveryMode) {
            // Normal compounding phase: add win profit to compounded stake
            newSession.cwrCompoundedStake = roundStake(
                Math.max(0.35, (newSession.cwrCompoundedStake || newSession.currentStake) + profit)
            );
        }

        // Enter recovery mode: after any loss streak, the FIRST win triggers recovery.
        // MM MUST be applied at least once regardless of whether PnL is already positive.
        // BUT: do NOT re-enter if recovery already completed for this loss cycle.
        if (
            !newSession.isRecoveryMode &&
            !newSession.recoveryCompleted &&
            config.activationTrigger === 'recovery_win' &&
            newSession.consecutiveLosses === 0 &&
            (newSession.losses > 0) // only if there was at least one loss previously in session
        ) {
            newSession.isRecoveryMode = true;
            newSession.recoveryWins = 1;
            justEnteredRecovery = true;
        }

        // ── compound_win_recovery: enter recovery on activation trigger (e.g. after N consecutive losses) ──
        if (
            config.mmType === 'compound_win_recovery' &&
            !newSession.isRecoveryMode &&
            !newSession.recoveryCompleted &&
            config.activationTrigger && config.activationTrigger !== 'recovery_win'
        ) {
            const cwrCyclePnl = newSession.sessionPnl - (newSession.mmCycleStartPnl ?? 0);
            const cwrCycleTrades = newSession.totalTrades - (newSession.mmCycleStartTrades ?? 0);
            const cwrActivationLevel = getActivationLevel(
                config.activationTrigger,
                config.activationCount,
                newSession.consecutiveLosses,
                newSession.consecutiveWins,
                newSession.isRecoveryMode,
                newSession.recoveryWins,
                cwrCyclePnl,
                cwrCycleTrades,
                newSession.mmActiveTrades,
            );
            // Enter recovery on win when activation is met (for non-loss triggers
            // like drawdown, total_trades, profit_target). Loss-based triggers won't
            // fire here because consecutiveLosses is 0 after a win.
            // Also set justEnteredRecovery so recovery completion is skipped on this trade.
            if (cwrActivationLevel > 0) {
                newSession.isRecoveryMode = true;
                newSession.recoveryWins = 1; // This win counts as the first recovery win
                justEnteredRecovery = true;
            }
        }

        // Recovery complete: CYCLE-RELATIVE PnL turned positive → full reset to base.
        // CRITICAL: use cycle-relative PnL (sessionPnl - mmCycleStartPnl), NOT raw sessionPnl.
        // Raw sessionPnl > 0 can be true from prior-cycle profits even when the current
        // cycle is still in deficit. Using raw PnL causes premature recovery completion
        // in cycle 3+, corrupting the state machine and producing unpredictable stakes.
        // Cycle-relative PnL ensures recovery only completes when THIS cycle's losses
        // are fully recovered — making every cycle behave identically to cycle 1.
        // BUT: skip this check on the activation trade itself — MM must apply at least once.
        // On subsequent recovery trades, if cycle PnL is positive, recovery is done.
        // Use newSession.recoveryWins (post-update) to check if at least one recovery
        // win has occurred. The old code incorrectly compared pre-update recoveryWins
        // against activationCount (the loss threshold), which prevented recovery from
        // ever completing when activationCount > 1.
        const recoveryMmWasActive = session.isRecoveryMode && newSession.recoveryWins >= 1;
        const recoveryCyclePnl = newSession.sessionPnl - (newSession.mmCycleStartPnl ?? 0);
        if (newSession.isRecoveryMode && !justEnteredRecovery && recoveryMmWasActive && recoveryCyclePnl > 0) {
            newSession.isRecoveryMode = false;
            newSession.recoveryWins = 0;
            newSession.recoveryCompleted = true; // Mark cycle done — won't re-enter until a NEW loss streak
            newSession.lossStreakAccumulatedLoss = 0;
            newSession.consecutiveLosses = 0;
            newSession.consecutiveWins = 0;
            newSession.consecutiveWinProfit = 0;
            // ── compound_win_recovery: reset compounded stake back to base on recovery complete ──
            if (config.mmType === 'compound_win_recovery') {
                newSession.cwrCompoundedStake = 0;
            }
            // Zero lastProfit so it cannot leak into the next cycle's stake calculation
            newSession.lastProfit = 0;
            // Reset cycle PnL tracking so the new cycle starts from scratch
            newSession.mmCycleStartPnl = newSession.sessionPnl;
            newSession.mmCycleStartTrades = newSession.totalTrades;
            // Reset mmActiveTrades so the new cycle's drawdown/profit_target
            // tracking starts from zero (cyclePnl is now 0 after the mmCycleStartPnl update,
            // so this is effectively already reset, but explicit is safer).
            newSession.mmActiveTrades = 0;
            // Reset mmReset counters so the new cycle's reachedReset tracking
            // starts from zero. Without this, stale recovery-phase counters leak
            // into the new cycle, causing premature reachedReset firing.
            newSession.mmResetWins = 0;
            newSession.mmResetLosses = 0;
            // Signal cycle reset for continuous_recovery_analysis mode.
            // Set here as well as in reachedReset below — recovery completion IS a
            // cycle reset. This ensures the signal fires even when wasMoneyManagementActive
            // is false (e.g., second recovery win for loss triggers where pre-state
            // consecutiveLosses was already reset to 0 by the previous win).
            mmCycleJustReset = true;
        }

        if (config.mmType === 'compound_loss' && config.activationTrigger !== 'recovery_win') {
            newSession.lossStreakAccumulatedLoss = 0;
        }
    } else {
        newSession.losses += 1;
        newSession.consecutiveLosses += 1;
        newSession.consecutiveWins = 0;
        newSession.consecutiveWinProfit = 0;
        newSession.lossStreakAccumulatedLoss = Math.round((newSession.lossStreakAccumulatedLoss + Math.abs(profit)) * 100) / 100;

        // CRITICAL: Clear recoveryCompleted BEFORE the CWR activation check below.
        // The old code cleared it AFTER the check, which meant the first loss after
        // recovery completion had recoveryCompleted=true, causing the activation
        // check to skip. That loss was wasted — it didn't count toward the activation
        // threshold. Moving the clear before the check ensures every loss counts.
        // This must happen ONLY on losses (not wins), because recoveryCompleted
        // prevents re-entering recovery on a win right after recovery completed.
        if (newSession.recoveryCompleted) {
            newSession.recoveryCompleted = false;
        }

        // ── compound_win_recovery: enter recovery on activation trigger (loss-based) ──
        if (
            config.mmType === 'compound_win_recovery' &&
            !newSession.isRecoveryMode &&
            !newSession.recoveryCompleted &&
            config.activationTrigger && config.activationTrigger !== 'recovery_win'
        ) {
            const cwrCyclePnl = newSession.sessionPnl - (newSession.mmCycleStartPnl ?? 0);
            const cwrCycleTrades = newSession.totalTrades - (newSession.mmCycleStartTrades ?? 0);
            const cwrActivationLevel = getActivationLevel(
                config.activationTrigger,
                config.activationCount,
                newSession.consecutiveLosses,
                newSession.consecutiveWins,
                newSession.isRecoveryMode,
                newSession.recoveryWins,
                cwrCyclePnl,
                cwrCycleTrades,
                newSession.mmActiveTrades,
            );
            if (cwrActivationLevel > 0) {
                newSession.isRecoveryMode = true;
                newSession.recoveryWins = 0; // No wins yet in recovery
            }
        }

        if (newSession.isRecoveryMode) {
            // Loss during recovery: reset recovery win count but stay in recovery mode
            // MM will restart from base stake on next activation
            newSession.recoveryWins = 0;
        }
    }

    // Check TP/SL
    if (config.takeProfit > 0 && newSession.sessionPnl >= config.takeProfit) {
        return { session: newSession, shouldStop: true, stopReason: 'Take Profit reached', nextStake: config.baseStake };
    }
    if (config.stopLoss > 0 && newSession.sessionPnl <= -config.stopLoss) {
        return { session: newSession, shouldStop: true, stopReason: 'Stop Loss reached', nextStake: config.baseStake };
    }
    if (config.tradeLimit > 0 && newSession.totalTrades >= config.tradeLimit) {
        return { session: newSession, shouldStop: true, stopReason: 'Trade limit reached', nextStake: config.baseStake };
    }

    // Update mmActiveTrades: increment if activation condition is met, reset if not.
    // This drives evolving MM levels for drawdown/profit_target triggers.
    const cyclePnl = newSession.sessionPnl - (newSession.mmCycleStartPnl ?? 0);
    if (config.activationTrigger === 'drawdown') {
        const threshold = Math.max(0.01, Math.abs(config.activationCount || 1));
        newSession.mmActiveTrades = cyclePnl <= -threshold
            ? newSession.mmActiveTrades + 1
            : 0;
    } else if (config.activationTrigger === 'profit_target') {
        const threshold = Math.max(0.01, Math.abs(config.activationCount || 1));
        newSession.mmActiveTrades = cyclePnl >= threshold
            ? newSession.mmActiveTrades + 1
            : 0;
    } else {
        // For consecutive-based triggers, mmActiveTrades is unused — keep at 0
        newSession.mmActiveTrades = 0;
    }

    if (config.resetStakeEnabled && wasMoneyManagementActive) {
        if (isWin) {
            newSession.mmResetWins = (newSession.mmResetWins ?? 0) + 1;
            newSession.mmResetLosses = 0;
        } else {
            newSession.mmResetLosses = (newSession.mmResetLosses ?? 0) + 1;
            newSession.mmResetWins = 0;
        }

        const resetCount = Math.max(1, Math.floor(config.resetStakeCount || 1));
        const reachedReset = config.resetStakeTrigger === 'loss'
            ? newSession.mmResetLosses >= resetCount
            : newSession.mmResetWins >= resetCount;
        if (reachedReset) {
            // CRITICAL: do NOT fire reachedReset during active recovery.
            // Recovery completion (above) handles its own cycle reset. If we reset here
            // during recovery, we abort the recovery mid-way, causing:
            //   - isRecoveryMode cleared prematurely → next trade skips recovery formula
            //   - recoveryWins reset to 0 → recovery can never complete
            //   - cwrCompoundedStake reset to 0 → next cycle starts from scratch incorrectly
            //   - recoveryCompleted cleared → breaks the lifecycle flag
            // Only allow reachedReset to fire when NOT in active recovery mode.
            // Note: newSession.isRecoveryMode here reflects post-recovery-completion state
            // (recovery completion sets it to false), so this guard also correctly allows
            // reachedReset when recovery just completed in this same trade.
            if (!newSession.isRecoveryMode) {
                newSession.consecutiveLosses = 0;
                newSession.consecutiveWins = 0;
                newSession.consecutiveWinProfit = 0;
                newSession.recoveryWins = 0;
                // Do NOT clear recoveryCompleted here — it is a lifecycle flag managed
                // exclusively by recovery completion (line above) and new loss (line 835).
                // Clearing it here caused cycle 2+ to re-enter recovery prematurely.
                newSession.lossStreakAccumulatedLoss = 0;
                newSession.mmActiveTrades = 0;
                newSession.mmResetWins = 0;
                newSession.mmResetLosses = 0;
                newSession.mmCycleStartPnl = newSession.sessionPnl;
                newSession.mmCycleStartTrades = newSession.totalTrades;
                // ── compound_win_recovery: also reset compounded stake on MM cycle reset ──
                if (config.mmType === 'compound_win_recovery') {
                    newSession.cwrCompoundedStake = 0;
                }
                newSession.lastProfit = 0;
                mmCycleJustReset = true; // Set directly — reliable for any resetStakeCount
            }
        }
    } else if (!wasMoneyManagementActive) {
        newSession.mmResetWins = 0;
        newSession.mmResetLosses = 0;
    }

    // ── profit_gte reset: completely separate from win/loss counting above ──
    // This handles the "Profit ≥ X" reset trigger. It checks cycle-relative PnL
    // INDEPENDENTLY of wasMoneyManagementActive — so it works during CWR Phase 1
    // compounding (before activation) and during any MM state. The threshold is
    // either the user's base stake (default) or a custom value they set.
    // The recovery guard (!newSession.isRecoveryMode) still applies — we never
    // reset mid-recovery. This block does NOT touch the existing win/loss logic.
    if (config.resetStakeEnabled && config.resetStakeTrigger === 'profit_gte' && !newSession.isRecoveryMode) {
        const profitThreshold = config.resetStakeProfitMode === 'custom'
            ? Math.max(0.01, Math.abs(config.resetStakeProfitThreshold || 0.35))
            : Math.max(0.01, config.baseStake);
        const resetCyclePnl = newSession.sessionPnl - (newSession.mmCycleStartPnl ?? 0);
        if (resetCyclePnl >= profitThreshold && !mmCycleJustReset) {
            newSession.consecutiveLosses = 0;
            newSession.consecutiveWins = 0;
            newSession.consecutiveWinProfit = 0;
            newSession.recoveryWins = 0;
            newSession.lossStreakAccumulatedLoss = 0;
            newSession.mmActiveTrades = 0;
            newSession.mmResetWins = 0;
            newSession.mmResetLosses = 0;
            newSession.mmCycleStartPnl = newSession.sessionPnl;
            newSession.mmCycleStartTrades = newSession.totalTrades;
            if (config.mmType === 'compound_win_recovery') {
                newSession.cwrCompoundedStake = 0;
            }
            newSession.lastProfit = 0;
            mmCycleJustReset = true;
        }
    }

    const nextStake = calculateNextStake(config, newSession, 0); // balance passed from caller
    newSession.currentStake = nextStake;

    return { session: newSession, shouldStop: false, stopReason: null, nextStake, mmCycleJustReset };
}

// ───────────── Entry Condition: Digit Distribution Analysis ─────────────

/**
 * Compute digit counts (0–9) from the last N digits.
 * Returns array of 10 counts.
 */
export function computeDigitCounts(digits: number[], windowSize: number): number[] {
    const counts = new Array(10).fill(0) as number[];
    const relevant = digits.slice(-windowSize);
    for (const d of relevant) {
        if (d >= 0 && d <= 9) counts[d]++;
    }
    return counts;
}

/**
 * Sort digits by count ascending, return [{digit, count}, ...] least-first.
 */
function rankDigitsByCount(counts: number[]): { digit: number; count: number }[] {
    const ranked = counts.map((count, digit) => ({ digit, count }));
    ranked.sort((a, b) => a.count - b.count || a.digit - b.digit);
    return ranked;
}

/**
 * Check "second least → least" condition.
 *
 * Tracks the previous second-least digit and its baseline percentage. The
 * condition fires once that same digit becomes least and its share of the
 * rolling distribution has fallen by at least two percentage points.
 *
 * Returns the trigger state, barrier digit, and next tracking snapshot.
 */
export function checkSecondLeastToLeastCondition(
    digits: number[],
    windowSize: number,
    prevSnapshot: DigitDistributionSnapshot | null,
): { triggered: boolean; barrier: number; newSnapshot: DigitDistributionSnapshot } {
    const counts = computeDigitCounts(digits, windowSize);
    const ranked = rankDigitsByCount(counts);
    const sampleSize = Math.min(Math.max(0, windowSize), digits.length);

    const makeSnapshot = (trackedDigit: number, trackedPercentage: number): DigitDistributionSnapshot => ({
        counts,
        sampleSize,
        trackedDigit,
        trackedPercentage,
    });

    if (ranked.length < 2 || sampleSize === 0) {
        return { triggered: false, barrier: 0, newSnapshot: makeSnapshot(0, 0) };
    }

    const secondLeast = ranked[1];
    const secondLeastPercentage = (secondLeast.count / sampleSize) * 100;

    if (!prevSnapshot || prevSnapshot.sampleSize === 0) {
        return {
            triggered: false,
            barrier: 0,
            newSnapshot: makeSnapshot(secondLeast.digit, secondLeastPercentage),
        };
    }

    const trackedDigit = prevSnapshot.trackedDigit;
    const trackedCount = counts[trackedDigit] ?? 0;
    const trackedPercentage = (trackedCount / sampleSize) * 100;
    const minimumCount = ranked[0].count;
    const isNowLeast = trackedCount === minimumCount;
    const percentageDrop = prevSnapshot.trackedPercentage - trackedPercentage;

    if (isNowLeast && percentageDrop >= 2) {
        return {
            triggered: true,
            barrier: trackedDigit,
            newSnapshot: makeSnapshot(secondLeast.digit, secondLeastPercentage),
        };
    }

    const trackedRank = ranked.findIndex(item => item.digit === trackedDigit);
    if (trackedRank > 1) {
        return {
            triggered: false,
            barrier: 0,
            newSnapshot: makeSnapshot(secondLeast.digit, secondLeastPercentage),
        };
    }

    return {
        triggered: false,
        barrier: 0,
        newSnapshot: makeSnapshot(trackedDigit, prevSnapshot.trackedPercentage),
    };
}

export function isPurchaseBlocked(isInFlight: boolean, speed: TickSpeed, isWaitingForSettlement: boolean): boolean {
    return isInFlight || (speed !== 'fast' && isWaitingForSettlement);
}

export function shouldRetryPurchaseAttempt(error: string): boolean {
    return error.startsWith('Proposal failed:') ||
        error.startsWith('Proposal rejected:') ||
        error === 'No proposal response' ||
        error === 'No proposal ID received';
}

/**
 * Return open synthetic-market candidates. Exact Matches/Differs support is
 * verified asynchronously by discoverDigitMarkets() using contracts_for.
 */
function filterDigitMarketCandidates(symbols: Array<Record<string, unknown>>): { symbol: string; display_name: string }[] {
    return symbols
        .filter((s: any) =>
            s.symbol &&
            typeof s.symbol === 'string' &&
            (s.market === 'synthetic_index' || s.market_display_name === 'Derived') &&
            s.exchange_is_open !== 0
        )
        .map((s: any) => ({
            symbol: s.symbol,
            display_name: s.display_name || s.symbol,
        }));
}

export function getDigitMarkets(): { symbol: string; display_name: string }[] {
    const symbols = (api_base?.active_symbols as Array<Record<string, unknown>>) || [];
    return filterDigitMarketCandidates(symbols);
}

let digitMarketsCacheKey = '';
let digitMarketsCache: { symbol: string; display_name: string }[] = [];
let digitMarketsPromise: Promise<{ symbol: string; display_name: string }[]> | null = null;
const marketContractTypesCache = new Map<string, string[]>();
const marketContractTypesPromises = new Map<string, Promise<string[]>>();

async function getMarketContractTypes(symbol: string): Promise<string[]> {
    const cached = marketContractTypesCache.get(symbol);
    if (cached) return cached;
    const pending = marketContractTypesPromises.get(symbol);
    if (pending) return pending;

    const request = (async () => {
        try {
            const response: any = await api_base.api?.send({ contracts_for: symbol });
            const contractTypes = Array.from(new Set<string>(
                (response?.contracts_for?.available ?? [])
                    .map((contract: any) => String(contract?.contract_type || ''))
                    .filter(Boolean),
            ));
            marketContractTypesCache.set(symbol, contractTypes);
            return contractTypes;
        } catch {
            return [];
        } finally {
            marketContractTypesPromises.delete(symbol);
        }
    })();

    marketContractTypesPromises.set(symbol, request);
    return request;
}

async function resolveMarketCandidates(): Promise<{ symbol: string; display_name: string }[]> {
    if (!api_base?.api) return getDigitMarkets();
    if (!api_base.active_symbols?.length && api_base.active_symbols_promise) {
        try { await api_base.active_symbols_promise; } catch { /* use any available symbols */ }
    }

    let candidates = getDigitMarkets();
    if (!candidates.length) {
        try {
            const response: any = await api_base.api.send({ active_symbols: 'brief' });
            candidates = filterDigitMarketCandidates(response?.active_symbols ?? []);
        } catch { /* return an empty supported-market list */ }
    }
    return candidates;
}

export async function discoverDigitMarkets(): Promise<{ symbol: string; display_name: string }[]> {
    const candidates = await resolveMarketCandidates();
    const cacheKey = candidates.map(market => market.symbol).sort().join('|');
    if (cacheKey === digitMarketsCacheKey && digitMarketsCache.length) return digitMarketsCache;
    if (digitMarketsPromise && cacheKey === digitMarketsCacheKey) return digitMarketsPromise;

    digitMarketsCacheKey = cacheKey;
    digitMarketsPromise = (async () => {
        const supported: { symbol: string; display_name: string }[] = [];
        const concurrency = 6;

        for (let index = 0; index < candidates.length; index += concurrency) {
            const batch = candidates.slice(index, index + concurrency);
            const results = await Promise.all(batch.map(async market => {
                const types = new Set(await getMarketContractTypes(market.symbol));
                return types.has('DIGITMATCH') && types.has('DIGITDIFF') ? market : null;
            }));
            supported.push(...results.filter((market): market is { symbol: string; display_name: string } => Boolean(market)));
        }

        digitMarketsCache = supported;
        return supported;
    })();

    try {
        return await digitMarketsPromise;
    } finally {
        digitMarketsPromise = null;
    }
}

const roundStake = (stake: number): number => Math.round((stake + Number.EPSILON) * 100) / 100;

export async function discoverStrategyMarkets(actions: PredictionSide[]): Promise<StrategyMarketSupport[]> {
    const requiredTypes = new Set(actions.map(getDerivContractType));
    if (!requiredTypes.size) return [];
    const candidates = await resolveMarketCandidates();
    const supported: StrategyMarketSupport[] = [];
    const concurrency = 4;

    for (let index = 0; index < candidates.length; index += concurrency) {
        const batch = candidates.slice(index, index + concurrency);
        const results = await Promise.all(batch.map(async market => {
            const contractTypes = await getMarketContractTypes(market.symbol);
            return contractTypes.some(contractType => requiredTypes.has(contractType))
                ? { ...market, contractTypes }
                : null;
        }));
        supported.push(...results.filter((market): market is StrategyMarketSupport => Boolean(market)));
    }

    return supported;
}

export function getLastDigitForSymbol(quote: number | string, symbol: string): number | null {
    const numericQuote = Number(quote);
    if (!Number.isFinite(numericQuote)) return null;
    const decimalPlaces = Number((api_base?.pip_sizes as Record<string, number>)?.[symbol]);
    const precision = Number.isInteger(decimalPlaces) && decimalPlaces >= 0 ? decimalPlaces : 2;
    const digit = Number(numericQuote.toFixed(precision).slice(-1));
    return Number.isInteger(digit) ? digit : null;
}

// ───────────── Core: Purchase a digit contract ─────────────
// Uses the standard proposal → buy flow (same as normal bots) for reliability.
// Direct parameter buying can fail for certain contract_type + duration combos.
export interface DigitContractPurchaseParams {
    symbol: string;
    currency: string;
    stake: number;
    contractType: string;
    barrier?: number;
    duration: number;
    durationUnit?: DurationUnit;
}

export interface DigitContractPurchaseResult {
    contract_id: string;
    buy_price: number;
    payout: number;
    balance_after: number;
    buy_time?: number;
    transaction_ids?: { buy: number };
    error?: string;
}

export interface PurchaseExecutionControl {
    shouldContinue?: () => boolean;
}

export async function purchaseDigitContract(
    params: DigitContractPurchaseParams,
    control: PurchaseExecutionControl = {},
): Promise<DigitContractPurchaseResult | null> {
    if (!api_base?.api) return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'API not connected' };

    const durationUnit = params.durationUnit || 't';

    // ── Step 1: Get a proposal (validates availability + gets price) ──
    const proposalReq: Record<string, unknown> = {
        proposal: 1,
        amount: params.stake,
        basis: 'stake',
        contract_type: params.contractType,
        currency: params.currency,
        duration: params.duration,
        duration_unit: durationUnit,
        symbol: params.symbol,
    };

    if (NEEDS_BARRIER.has(params.contractType) && params.barrier !== undefined) {
        proposalReq.barrier = String(params.barrier);
    }

    let proposalId: string | undefined;
    let askPrice: number = params.stake;

    try {
        const proposalResp: any = await api_base.api.send(proposalReq);
        if (proposalResp?.error) {
            const errMsg = proposalResp.error.message || proposalResp.error.code || 'Proposal rejected';
            return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: `Proposal rejected: ${String(errMsg)}` };
        }
        if (proposalResp?.proposal) {
            proposalId = proposalResp.proposal.id;
            askPrice = parseFloat(proposalResp.proposal.ask_price) || params.stake;
        } else {
            return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'No proposal response' };
        }
    } catch (e: unknown) {
        // Extract error message from various shapes: Error, DOM Event, API error object, etc.
        let details = 'Network error';
        if (e instanceof Error) {
            details = e.message || details;
        } else if (e && typeof e === 'object') {
            const obj = e as Record<string, unknown>;
            details = (obj.message as string) || (obj.code as string) || (typeof obj.error === 'object' ? ((obj.error as Record<string, unknown>)?.message as string) : undefined) || (obj.error as string) || details;
        } else if (typeof e === 'string') {
            details = e;
        }
        console.error('[DigitLab] Proposal error:', e);
        return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: `Proposal failed: ${details}` };
    }

    if (!proposalId) {
        return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'No proposal ID received' };
    }

    if (control.shouldContinue && !control.shouldContinue()) {
        return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'Purchase cancelled before buy' };
    }

    // ── Step 2: Buy using the proposal ID ──
    const buyRequest = {
        buy: proposalId,
        price: askPrice,
    };

    try {
        const response: any = await api_base.api.send(buyRequest);
        if (response?.error) {
            const errMsg = response.error.message || response.error.code || 'Purchase failed';
            return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: `Buy rejected: ${String(errMsg)}` };
        }
        if (response?.buy) {
            return {
                contract_id: response.buy.contract_id,
                buy_price: parseFloat(response.buy.buy_price) || params.stake,
                payout: parseFloat(response.buy.payout) || 0,
                balance_after: parseFloat(response.buy.balance_after) || 0,
                buy_time: response.buy.buy_time,
                transaction_ids: response.buy.transaction_ids ? { buy: parseInt(response.buy.transaction_ids.buy) } : undefined,
            };
        }
        return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'No buy response' };
    } catch (e: unknown) {
        let details = 'Network error';
        if (e instanceof Error) {
            details = e.message || details;
        } else if (e && typeof e === 'object') {
            const obj = e as Record<string, unknown>;
            details = (obj.message as string) || (obj.code as string) || (typeof obj.error === 'object' ? ((obj.error as Record<string, unknown>)?.message as string) : undefined) || (obj.error as string) || details;
        } else if (typeof e === 'string') {
            details = e;
        }
        console.error('[DigitLab] Buy error:', e);
        return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: `Buy failed: ${details}` };
    }
}

// ───────────── Core: Subscribe to contract settlement ─────────────
// Uses BOTH onMessage subscription AND polling fallback (same pattern as useAIBotTrading.ts)
// onSettled now receives (profit, contractData) so the caller can emit bot.contract events.
export function subscribeToContractSettlement(
    contractId: string,
    onSettled: (profit: number, contractData: Record<string, unknown> | null) => void,
    pollInterval: number = 1500,
    onLiveUpdate?: (contractData: Record<string, unknown>) => void,
): { unsubscribe: () => void } {
    let active = true;
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const resolve = (profit: number, contractData: Record<string, unknown> | null) => {
        if (!active || settled) return;
        settled = true;
        cleanup();
        onSettled(profit, contractData);
    };

    const cleanup = () => {
        active = false;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        msgSub?.unsubscribe?.();
    };

    // ── Method 1: onMessage subscription (real-time push) ──
    // The onMessage callback wraps data in { data: ... } — access via msg.data
    const msgSub = api_base?.api?.onMessage()?.subscribe((msg: any) => {
        if (!active || settled) return;

        // Handle both msg.data.proposal_open_contract and msg.proposal_open_contract
        const data = msg?.data || msg;
        const contract = data?.proposal_open_contract;
        if (!contract) return;
        if (contract.contract_id !== contractId) return;

        // Forward live updates (tick progress, indicative price) to summary card
        if (onLiveUpdate && !contract.is_sold && !contract.is_expired) {
            onLiveUpdate(contract);
        }

        // Contract is settled when sold or expired
        if (contract.is_sold || contract.is_expired || contract.status === 'sold' || contract.status === 'lost' || contract.status === 'won') {
            const profit = parseFloat(contract.profit) || 0;
            resolve(profit, contract);
        }
    });

    // ── Method 2: Subscribe + Polling fallback (same pattern as working useAIBotTrading.ts) ──
    // Send subscription request
    const doSubscribe = async () => {
        if (!api_base?.api || !active) return;
        try {
            await api_base.api.send({
                proposal_open_contract: 1,
                contract_id: contractId,
                subscribe: 1,
            });
        } catch {
            // Subscription request failed — polling will still work
        }
    };

    doSubscribe();

    // Start polling as fallback — interval varies by tick speed
    // This catches cases where the onMessage push is missed or late
    pollTimer = setInterval(async () => {
        if (!active || settled) return;
        try {
            const resp: any = await api_base?.api?.send({
                proposal_open_contract: 1,
                contract_id: contractId,
            });
            if (!resp?.proposal_open_contract) return;
            const c = resp.proposal_open_contract;
            if (c.contract_id !== contractId) return;

            // Forward live updates from polling too
            if (onLiveUpdate && !c.is_sold && !c.is_expired) {
                onLiveUpdate(c);
            }

            if (c.is_sold || c.is_expired || c.status === 'sold' || c.status === 'lost' || c.status === 'won') {
                const profit = parseFloat(c.profit) || 0;
                resolve(profit, c);
            }
        } catch {
            // Polling error — continue trying
        }
    }, pollInterval);

    // Safety timeout: 60 seconds max wait (tick contracts should settle in seconds)
    const safetyTimer = setTimeout(() => {
        if (active && !settled) {
            resolve(0, null); // Treat as no-profit settlement
        }
    }, 60000);

    // Wrap unsubscribe to also clear safety timer
    const originalCleanup = cleanup;
    return {
        unsubscribe: () => {
            clearTimeout(safetyTimer);
            originalCleanup();
        },
    };
}

// ───────────── Helpers ─────────────
export function getDerivContractType(prediction: PredictionSide): string {
    return PREDICTION_TO_CONTRACT[prediction];
}

// ───────────── LocalStorage helpers ─────────────
const STORAGE_KEY = 'digit_trading_lab_config';

interface StoredConfig {
    [key: string]: ContractTypeConfig;
}

const mergeStoredConfig = (
    stored?: Partial<ContractTypeConfig>,
    defaults: Partial<ContractTypeConfig> = {},
): ContractTypeConfig => ({
    ...DEFAULT_CONFIG,
    ...defaults,
    ...stored,
    entryPoint: { ...DEFAULT_ENTRY_POINT, ...stored?.entryPoint },
});

export function loadAllConfigs(): Record<DigitContractType, ContractTypeConfig> {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {
            over_under: mergeStoredConfig(),
            even_odd: mergeStoredConfig(),
            matches_differs: mergeStoredConfig(),
            rise_fall: mergeStoredConfig(undefined, { purchaseDuration: 3 }),
            only_ups_downs: mergeStoredConfig(undefined, { purchaseDuration: 2 }),
            strategy_builder: mergeStoredConfig(),
        };
        const parsed = JSON.parse(raw) as StoredConfig;
        return {
            over_under: mergeStoredConfig(parsed.over_under),
            even_odd: mergeStoredConfig(parsed.even_odd),
            matches_differs: mergeStoredConfig(parsed.matches_differs),
            rise_fall: mergeStoredConfig(parsed.rise_fall, { purchaseDuration: 3 }),
            only_ups_downs: mergeStoredConfig(parsed.only_ups_downs, { purchaseDuration: 2 }),
            strategy_builder: mergeStoredConfig(parsed.strategy_builder),
        };
    } catch {
        return {
            over_under: mergeStoredConfig(),
            even_odd: mergeStoredConfig(),
            matches_differs: mergeStoredConfig(),
            rise_fall: mergeStoredConfig(undefined, { purchaseDuration: 3 }),
            only_ups_downs: mergeStoredConfig(undefined, { purchaseDuration: 2 }),
            strategy_builder: mergeStoredConfig(),
        };
    }
}

export function saveConfig(contractType: DigitContractType, config: ContractTypeConfig): void {
    try {
        const all = loadAllConfigs();
        all[contractType] = config;
        const existingRaw = localStorage.getItem(STORAGE_KEY);
        let existing: Record<string, unknown> = {};
        try { existing = JSON.parse(existingRaw || '{}'); } catch { /* empty */ }
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...existing, ...all }));
    } catch { /* silent */ }
}

export function saveAnalysisPrefs(data: { contractType: DigitContractType; tickCount: number; barrier: number; barrierMode?: BarrierMode; barrierRank?: string }): void {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        let existing: Record<string, unknown> = {};
        try { existing = JSON.parse(raw || '{}'); } catch { /* empty */ }
        localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...existing, ...data }));
    } catch { /* silent */ }
}

// Validate every hedge leg before sending all buy requests together. This
// prevents a known-invalid leg from leaving the user with a partial hedge.
export async function purchaseDigitContractsBatch(
    params: DigitContractPurchaseParams[],
    control: PurchaseExecutionControl = {},
): Promise<DigitContractPurchaseResult[]> {
    if (!params.length) return [];
    if (!api_base?.api) {
        return params.map(() => ({ contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'API not connected' }));
    }

    const reference = params[0];
    const hasMixedTiming = params.some(item =>
        item.symbol !== reference.symbol ||
        item.currency !== reference.currency ||
        item.duration !== reference.duration ||
        (item.durationUnit || 't') !== (reference.durationUnit || 't'));
    if (hasMixedTiming) {
        return params.map(() => ({
            contract_id: '',
            buy_price: 0,
            payout: 0,
            balance_after: 0,
            error: 'Hedge batch requires one market, currency, duration, and duration unit.',
        }));
    }

    const proposals = await Promise.all(params.map(async item => {
        const request: Record<string, unknown> = {
            proposal: 1,
            amount: item.stake,
            basis: 'stake',
            contract_type: item.contractType,
            currency: item.currency,
            duration: item.duration,
            duration_unit: item.durationUnit || 't',
            symbol: item.symbol,
        };
        if (NEEDS_BARRIER.has(item.contractType) && item.barrier !== undefined) {
            request.barrier = String(item.barrier);
        }
        try {
            const response: any = await api_base.api.send(request);
            if (response?.error || !response?.proposal?.id) {
                return { error: String(response?.error?.message || response?.error?.code || 'No proposal response') };
            }
            return {
                proposalId: String(response.proposal.id),
                askPrice: parseFloat(response.proposal.ask_price) || item.stake,
            };
        } catch (error: unknown) {
            return { error: error instanceof Error ? error.message : 'Proposal network error' };
        }
    }));

    const invalidProposal = proposals.find(proposal => 'error' in proposal);
    if (invalidProposal && 'error' in invalidProposal) {
        return params.map(() => ({
            contract_id: '',
            buy_price: 0,
            payout: 0,
            balance_after: 0,
            error: `Hedge proposal failed: ${invalidProposal.error}`,
        }));
    }

    if (control.shouldContinue && !control.shouldContinue()) {
        return params.map(() => ({
            contract_id: '',
            buy_price: 0,
            payout: 0,
            balance_after: 0,
            error: 'Hedge purchase cancelled before buy',
        }));
    }

    return Promise.all(proposals.map(async (proposal, index) => {
        if (!('proposalId' in proposal)) {
            return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'Hedge proposal unavailable' };
        }
        if (control.shouldContinue && !control.shouldContinue()) {
            return { contract_id: '', buy_price: 0, payout: 0, balance_after: 0, error: 'Hedge purchase cancelled before buy' };
        }
        try {
            const response: any = await api_base.api.send({ buy: proposal.proposalId, price: proposal.askPrice });
            if (response?.error || !response?.buy || !response.buy.contract_id) {
                return {
                    contract_id: '',
                    buy_price: 0,
                    payout: 0,
                    balance_after: 0,
                    error: `Hedge buy failed: ${String(response?.error?.message || response?.error?.code || 'No buy response')}`,
                };
            }
            return {
                contract_id: String(response.buy.contract_id),
                buy_price: parseFloat(response.buy.buy_price) || params[index].stake,
                payout: parseFloat(response.buy.payout) || 0,
                balance_after: parseFloat(response.buy.balance_after) || 0,
                buy_time: response.buy.buy_time,
                transaction_ids: response.buy.transaction_ids
                    ? { buy: parseInt(response.buy.transaction_ids.buy) }
                    : undefined,
            };
        } catch (error: unknown) {
            return {
                contract_id: '',
                buy_price: 0,
                payout: 0,
                balance_after: 0,
                error: `Hedge buy failed: ${error instanceof Error ? error.message : 'Network error'}`,
            };
        }
    }));
}
