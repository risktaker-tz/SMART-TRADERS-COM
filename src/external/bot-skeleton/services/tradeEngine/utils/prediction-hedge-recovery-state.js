export const PREDICTION_HEDGE_EXECUTION_STATES = Object.freeze({
    NORMAL: 'normal',
    RECOVERY: 'recovery',
    WAITING: 'waiting_for_fresh_signal',
});

export const createPredictionHedgeExecutionState = ({
    enabled = false,
    checkEachTrade = true,
    recoverFirst = enabled,
} = {}) => ({
    enabled: enabled === true,
    checkEachTrade: checkEachTrade !== false,
    recoverFirst: recoverFirst === true,
    phase:
        enabled === true && checkEachTrade === false
            ? PREDICTION_HEDGE_EXECUTION_STATES.WAITING
            : PREDICTION_HEDGE_EXECUTION_STATES.NORMAL,
    cyclePnl: 0,
});

export const acceptPredictionHedgeSignal = state => ({
    ...state,
    phase: PREDICTION_HEDGE_EXECUTION_STATES.NORMAL,
    cyclePnl: 0,
});

export const shouldEvaluatePredictionHedgeSignal = state => {
    if (!state?.enabled) return true;
    return (
        state.phase === PREDICTION_HEDGE_EXECUTION_STATES.WAITING ||
        (state.checkEachTrade && state.phase === PREDICTION_HEDGE_EXECUTION_STATES.NORMAL)
    );
};

export const shouldBypassPredictionHedgeSignal = state =>
    Boolean(
        state?.enabled &&
            (state.phase === PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY ||
                (!state.checkEachTrade && state.phase === PREDICTION_HEDGE_EXECUTION_STATES.NORMAL))
    );

export const shouldPreservePredictionHedgeExecutionController = ({
    currentOwner = '',
    requestedOwner = '',
    requestedEnabled = false,
} = {}) => requestedEnabled !== true && requestedOwner === 'prediction-hedge' && currentOwner === 'default-execution';

export const shouldStopPredictionHedgeAutoMarketMonitor = ({ currentOwner = '', requestedOwner = '' } = {}) =>
    !currentOwner || currentOwner === requestedOwner;

export const applyPredictionHedgeExecutionResult = (previousState, profit) => {
    const state = { ...previousState };
    const numericProfit = Number(profit) || 0;
    const previousPhase = state.phase;
    let recovered = false;

    if (!state.enabled) {
        return { state, previousPhase, recovered };
    }

    if (!state.recoverFirst) {
        return { state, previousPhase, recovered };
    }

    if (state.phase === PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY) {
        state.cyclePnl = Number((Number(state.cyclePnl || 0) + numericProfit).toFixed(2));
        if (state.cyclePnl > 0) {
            recovered = true;
            state.phase = state.checkEachTrade
                ? PREDICTION_HEDGE_EXECUTION_STATES.NORMAL
                : PREDICTION_HEDGE_EXECUTION_STATES.WAITING;
            state.cyclePnl = 0;
        }
    } else if (numericProfit < 0) {
        state.phase = PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY;
        state.cyclePnl = Number(numericProfit.toFixed(2));
    }

    return { state, previousPhase, recovered };
};
