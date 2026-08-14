import {
    acceptPredictionHedgeSignal,
    applyPredictionHedgeExecutionResult,
    createPredictionHedgeExecutionState,
    PREDICTION_HEDGE_EXECUTION_STATES,
    shouldBypassPredictionHedgeSignal,
    shouldEvaluatePredictionHedgeSignal,
    shouldPreservePredictionHedgeExecutionController,
    shouldStopPredictionHedgeAutoMarketMonitor,
} from '../prediction-hedge-recovery-state';

describe('prediction hedge recover-first execution state', () => {
    it('keeps the existing normal behavior when the feature is disabled', () => {
        const state = createPredictionHedgeExecutionState({ enabled: false, checkEachTrade: false });

        expect(state.phase).toBe(PREDICTION_HEDGE_EXECUTION_STATES.NORMAL);
        expect(shouldEvaluatePredictionHedgeSignal(state)).toBe(true);
        expect(shouldBypassPredictionHedgeSignal(state)).toBe(false);
    });

    it('checks every normal trade, bypasses conditions during recovery, then resumes checking', () => {
        let state = createPredictionHedgeExecutionState({ enabled: true, checkEachTrade: true });
        expect(shouldEvaluatePredictionHedgeSignal(state)).toBe(true);

        state = acceptPredictionHedgeSignal(state);
        state = applyPredictionHedgeExecutionResult(state, -1).state;
        expect(state).toMatchObject({ phase: PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY, cyclePnl: -1 });
        expect(shouldBypassPredictionHedgeSignal(state)).toBe(true);

        state = applyPredictionHedgeExecutionResult(state, 0.4).state;
        expect(state).toMatchObject({ phase: PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY, cyclePnl: -0.6 });

        const recovered = applyPredictionHedgeExecutionResult(state, 0.7);
        expect(recovered.recovered).toBe(true);
        expect(recovered.state).toMatchObject({ phase: PREDICTION_HEDGE_EXECUTION_STATES.NORMAL, cyclePnl: 0 });
        expect(shouldEvaluatePredictionHedgeSignal(recovered.state)).toBe(true);
    });

    it('waits for a first signal, runs back-to-back, and waits again after recovery', () => {
        let state = createPredictionHedgeExecutionState({ enabled: true, checkEachTrade: false });
        expect(state.phase).toBe(PREDICTION_HEDGE_EXECUTION_STATES.WAITING);
        expect(shouldEvaluatePredictionHedgeSignal(state)).toBe(true);

        state = acceptPredictionHedgeSignal(state);
        expect(shouldBypassPredictionHedgeSignal(state)).toBe(true);

        state = applyPredictionHedgeExecutionResult(state, -0.8).state;
        const recovered = applyPredictionHedgeExecutionResult(state, 0.81);
        expect(recovered.recovered).toBe(true);
        expect(recovered.state.phase).toBe(PREDICTION_HEDGE_EXECUTION_STATES.WAITING);
        expect(shouldBypassPredictionHedgeSignal(recovered.state)).toBe(false);
    });

    it('keeps back-to-back execution active when condition rechecks are off but recover-first is off', () => {
        let state = createPredictionHedgeExecutionState({
            enabled: true,
            checkEachTrade: false,
            recoverFirst: false,
        });

        expect(state.phase).toBe(PREDICTION_HEDGE_EXECUTION_STATES.WAITING);
        state = acceptPredictionHedgeSignal(state);
        state = applyPredictionHedgeExecutionResult(state, -1).state;

        expect(state.phase).toBe(PREDICTION_HEDGE_EXECUTION_STATES.NORMAL);
        expect(shouldBypassPredictionHedgeSignal(state)).toBe(true);
    });

    it('does not enter recovery for a positive or break-even net hedge result', () => {
        const state = createPredictionHedgeExecutionState({ enabled: true, checkEachTrade: true });

        expect(applyPredictionHedgeExecutionResult(state, 0.25).state.phase).toBe(
            PREDICTION_HEDGE_EXECUTION_STATES.NORMAL
        );
        expect(applyPredictionHedgeExecutionResult(state, 0).state.phase).toBe(
            PREDICTION_HEDGE_EXECUTION_STATES.NORMAL
        );
    });

    it('preserves a conditional-mode controller while the inactive hedge config is generated first', () => {
        expect(
            shouldPreservePredictionHedgeExecutionController({
                currentOwner: 'default-execution',
                requestedOwner: 'prediction-hedge',
                requestedEnabled: false,
            })
        ).toBe(true);
        expect(
            shouldPreservePredictionHedgeExecutionController({
                currentOwner: 'default-execution',
                requestedOwner: 'prediction-hedge',
                requestedEnabled: true,
            })
        ).toBe(false);
    });

    it('allows only the owning configuration to stop an Auto-Market monitor', () => {
        expect(
            shouldStopPredictionHedgeAutoMarketMonitor({
                currentOwner: 'default-bot',
                requestedOwner: 'prediction-hedge',
            })
        ).toBe(false);
        expect(
            shouldStopPredictionHedgeAutoMarketMonitor({
                currentOwner: 'default-bot',
                requestedOwner: 'default-bot',
            })
        ).toBe(true);
    });
});
