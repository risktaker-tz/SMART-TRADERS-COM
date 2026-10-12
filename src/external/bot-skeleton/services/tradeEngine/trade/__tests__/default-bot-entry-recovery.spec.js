import TradeEngine from '../index';
import { PREDICTION_HEDGE_EXECUTION_STATES } from '../../utils/prediction-hedge-recovery-state';

jest.mock('../../utils/broadcast', () => ({
    contract: jest.fn(),
    contractStatus: jest.fn(),
    info: jest.fn(),
    log: jest.fn(),
    notify: jest.fn(),
}));

const createEngine = () => {
    const engine = Object.create(TradeEngine.prototype);
    engine.observer = { emit: jest.fn() };
    engine.$scope = { stopped: false };
    engine.store = {
        dispatch: jest.fn(),
        getState: jest.fn(() => ({ scope: 'before_purchase' })),
    };
    engine.options = { symbol: 'R_10' };
    engine.symbol = 'R_10';
    engine.tradeOptions = { amount: 1, symbol: 'R_10' };
    engine.runtimeSessionId = 1;
    engine.runtimeMonitorsStopped = false;
    engine.runtimePlan = {};
    engine.data = { contract: {}, proposals: [] };
    engine.defaultBotStrategyStates = new Map();
    engine.logDefaultBotRuntime = jest.fn();
    return engine;
};

describe('default bot execution configuration per trading mode', () => {
    it('keeps Normal Trade without entry triggers outside the execution controller', () => {
        const engine = createEngine();

        engine.configureDefaultBotExecution({
            enabled: false,
            predictionMode: 'normal',
            entryTrigger: { mode: 'none' },
            strategy: {},
        });

        expect(engine.defaultBotExecutionConfig.predictionMode).toBe('normal');
        expect(engine.predictionHedgeRecoveryController.enabled).toBe(false);
        expect(engine.getPredictionHedgeRecoveryState('R_10')).toBeNull();
    });

    it('enables the controller for the four target modes with preserved defaults', () => {
        const cases = [
            { predictionMode: 'hedging', checkEachTrade: true, recoverFirst: false },
            { predictionMode: 'synchronized', checkEachTrade: true, recoverFirst: false },
            { predictionMode: 'strategy_builder', checkEachTrade: false, recoverFirst: true },
            { predictionMode: 'advanced_synchronized', checkEachTrade: false, recoverFirst: false },
        ];

        cases.forEach(({ predictionMode, checkEachTrade, recoverFirst }) => {
            const engine = createEngine();
            engine.configureDefaultBotExecution({
                enabled: true,
                predictionMode,
                entryTrigger: {
                    mode: predictionMode === 'hedging' ? 'last_digit_equals' : 'default_strategy',
                    checkEachTrade,
                    recoverFirstBeforeRecheckingEntry: recoverFirst,
                },
                strategy: { enabled: predictionMode === 'strategy_builder' },
            });

            expect(engine.predictionHedgeRecoveryController.enabled).toBe(true);
            expect(engine.predictionHedgeRecoveryController.checkEachTrade).toBe(checkEachTrade);
            expect(engine.predictionHedgeRecoveryController.recoverFirst).toBe(recoverFirst);
        });
    });

    it('does not enable recovery-first when the user left the option disabled', () => {
        const engine = createEngine();
        engine.configureDefaultBotExecution({
            enabled: true,
            predictionMode: 'strategy_builder',
            entryTrigger: { mode: 'default_strategy', checkEachTrade: true },
            strategy: { enabled: true },
        });

        expect(engine.predictionHedgeRecoveryController.recoverFirst).toBe(false);
    });

    it('collects strategy contracts and keeps the auto-market plan mode aware', () => {
        const engine = createEngine();
        engine.configureDefaultBotExecution({
            enabled: true,
            predictionMode: 'strategy_builder',
            autoMarketMonitor: true,
            entryTrigger: { mode: 'default_strategy', checkEachTrade: true },
            strategy: {
                enabled: true,
                paths: [
                    {
                        id: 'path-1',
                        chainMode: 'sequential',
                        conditions: [{ id: 'c1', source: 'moves', confirmation: { mode: 'none' } }],
                        actions: [{ id: 'a1', contract: 'DIGITODD' }],
                    },
                ],
            },
        });

        expect(engine.defaultBotExecutionConfig.contracts).toEqual(['DIGITODD']);
        expect(engine.runtimePlan.defaultStrategy).toBe(true);
        expect(engine.runtimePlan.defaultAutoMarket).toBe(true);
    });
});

describe('normal trade latch protection', () => {
    const prepareTriggerEngine = (checkEachTrade, enabledHedge) => {
        const engine = createEngine();
        engine.predictionHedgeRecoveryController = {
            enabled: true,
            checkEachTrade,
            recoverFirst: false,
            activeSymbol: '',
            postRecoveryRequalificationMarket: '',
            executionSequence: 0,
            marketStates: new Map(),
            strategyExecutions: new Map(),
        };
        engine.predictionHedgeConfig = { enabled: enabledHedge, entryTriggerSatisfied: false };
        engine.getCachedLastDigitList = jest.fn(() => ['4', '7']);
        engine.getPipSize = jest.fn(() => 2);
        return engine;
    };

    it('does not latch the entry trigger when per-trade checking stays enabled', () => {
        const engine = prepareTriggerEngine(true, true);

        expect(engine.isUniversalEntryTrigger({ mode: 'last_digit_equals', digit: 7, checkEachTrade: true })).toBe(
            true
        );
        expect(engine.predictionHedgeConfig.entryTriggerSatisfied).toBe(false);
    });

    it('latches the satisfied trigger only when per-trade checking is disabled', () => {
        const engine = prepareTriggerEngine(false, true);

        expect(engine.isUniversalEntryTrigger({ mode: 'last_digit_equals', digit: 7, checkEachTrade: false })).toBe(
            true
        );
        expect(engine.predictionHedgeConfig.entryTriggerSatisfied).toBe(true);
    });

    it('never latches outside hedging even when the per-trade option is disabled', () => {
        const engine = prepareTriggerEngine(false, false);

        expect(engine.isUniversalEntryTrigger({ mode: 'last_digit_equals', digit: 7, checkEachTrade: false })).toBe(
            true
        );
        expect(engine.predictionHedgeConfig.entryTriggerSatisfied).toBe(false);
    });

    it('uses the inspected market quotes for rise/fall streak evaluation during monitor scans', () => {
        const engine = prepareTriggerEngine(true, false);
        engine.getCachedTickQuotes = jest.fn(() => [9, 9, 9]);

        // The workspace market falls, but the scanned market rose three times.
        expect(
            engine.isUniversalEntryTrigger(
                { mode: 'rise_fall_streak', riseFallDirection: 'rise', riseFallCount: 3 },
                { quotes: [1, 2, 3, 4], remember: false }
            )
        ).toBe(true);
        expect(engine.getCachedTickQuotes).not.toHaveBeenCalled();
        expect(
            engine.isUniversalEntryTrigger(
                { mode: 'rise_fall_streak', riseFallDirection: 'fall', riseFallCount: 3 },
                {
                    quotes: [1, 2, 3, 4],
                    remember: false,
                }
            )
        ).toBe(false);
    });

    it('reports no-condition triggers without locking during internal monitor evaluation', () => {
        const engine = prepareTriggerEngine(true, false);
        engine.acceptPredictionHedgeEntrySignal = jest.fn();

        expect(engine.isUniversalEntryTrigger({ mode: 'none' }, { remember: false })).toBe(true);
        expect(engine.acceptPredictionHedgeEntrySignal).not.toHaveBeenCalled();

        expect(engine.isUniversalEntryTrigger({ mode: 'none' }, {})).toBe(true);
        expect(engine.acceptPredictionHedgeEntrySignal).toHaveBeenCalledTimes(1);
    });

    it('resolves enabled strategies without actionable paths as no-condition entries', () => {
        const engine = prepareTriggerEngine(true, false);
        engine.acceptPredictionHedgeEntrySignal = jest.fn();
        engine.evaluateDefaultBotStrategyEntry = jest.fn();

        expect(
            engine.isUniversalEntryTrigger(
                {
                    mode: 'default_strategy',
                    strategyConfig: { enabled: true, paths: [{ id: 'p1', conditions: [], actions: [] }] },
                },
                {}
            )
        ).toBe(true);
        expect(engine.evaluateDefaultBotStrategyEntry).not.toHaveBeenCalled();
        expect(engine.acceptPredictionHedgeEntrySignal).toHaveBeenCalledTimes(1);
    });
});

describe('auto-market monitor market locking', () => {
    const prepareController = (engine, { checkEachTrade = true, recoverFirst = true } = {}) => {
        engine.predictionHedgeRecoveryController = {
            enabled: true,
            checkEachTrade,
            recoverFirst,
            activeSymbol: '',
            postRecoveryRequalificationMarket: '',
            executionSequence: 0,
            marketStates: new Map(),
            strategyExecutions: new Map(),
        };
        return engine.predictionHedgeRecoveryController;
    };

    it('blocks evaluation on every market while a recovery sequence is active', () => {
        const engine = createEngine();
        const controller = prepareController(engine);
        engine.predictionHedgeConfig = null;

        engine.getPredictionHedgeRecoveryState('R_10');
        controller.activeSymbol = 'R_10';
        controller.marketStates.set('R_10', {
            enabled: true,
            checkEachTrade: true,
            recoverFirst: true,
            phase: PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY,
            cyclePnl: -5,
            executionToken: '',
            resumePhase: '',
        });

        expect(engine.canEvaluatePredictionHedgeSignal('R_25')).toBe(false);
        expect(engine.canEvaluatePredictionHedgeSignal('R_10')).toBe(false);
        expect(engine.shouldBypassPredictionHedgeEntry('R_10')).toBe(true);
    });

    it('keeps the monitor on the recovery market until it requalifies after recovery', () => {
        const engine = createEngine();
        const controller = prepareController(engine, { checkEachTrade: false, recoverFirst: true });
        engine.predictionHedgeConfig = null;
        engine.predictionHedgeAutoMarketMonitor = {
            active: true,
            marketStatesBySymbol: new Map([
                ['R_10', {}],
                ['R_25', {}],
            ]),
        };

        engine.getPredictionHedgeRecoveryState('R_10');
        controller.activeSymbol = 'R_10';
        controller.marketStates.set('R_10', {
            enabled: true,
            checkEachTrade: false,
            recoverFirst: true,
            phase: PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY,
            cyclePnl: -5,
            executionToken: '',
            resumePhase: '',
        });

        // The winning recovery trade completes the cycle.
        const transition = engine.recordPredictionHedgeRecoveryResult(10, { symbol: 'R_10' });
        expect(transition.recovered).toBe(true);
        expect(controller.activeSymbol).toBe('');
        expect(controller.postRecoveryRequalificationMarket).toBe('R_10');

        // Other markets may not be scanned; the locked market may requalify.
        expect(engine.canEvaluatePredictionHedgeSignal('R_25')).toBe(false);
        expect(engine.canEvaluatePredictionHedgeSignal('R_10')).toBe(true);

        // Requalifying on the locked market releases the post-recovery gate and
        // locks the sequence on that market (other markets stay blocked by the
        // active sequence itself).
        engine.acceptPredictionHedgeEntrySignal('R_10');
        expect(controller.postRecoveryRequalificationMarket).toBe('');
        expect(engine.shouldBypassPredictionHedgeEntry('R_10')).toBe(true);
    });

    it('does not retain a post-recovery lock when the monitor is inactive or per-trade checking is on', () => {
        const engine = createEngine();
        const controller = prepareController(engine, { checkEachTrade: true, recoverFirst: true });
        engine.predictionHedgeConfig = null;
        engine.predictionHedgeAutoMarketMonitor = {
            active: true,
            marketStatesBySymbol: new Map([['R_10', {}]]),
        };
        engine.getPredictionHedgeRecoveryState('R_10');
        controller.marketStates.set('R_10', {
            enabled: true,
            checkEachTrade: true,
            recoverFirst: true,
            phase: PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY,
            cyclePnl: -5,
            executionToken: '',
            resumePhase: '',
        });

        const perTradeTransition = engine.recordPredictionHedgeRecoveryResult(10, { symbol: 'R_10' });
        expect(perTradeTransition.recovered).toBe(true);
        expect(controller.postRecoveryRequalificationMarket).toBe('');

        const manualEngine = createEngine();
        const manualController = prepareController(manualEngine, { checkEachTrade: false, recoverFirst: true });
        manualEngine.predictionHedgeConfig = null;
        manualEngine.predictionHedgeAutoMarketMonitor = null;
        manualEngine.getPredictionHedgeRecoveryState('R_10');
        manualController.marketStates.set('R_10', {
            enabled: true,
            checkEachTrade: false,
            recoverFirst: true,
            phase: PREDICTION_HEDGE_EXECUTION_STATES.RECOVERY,
            cyclePnl: -5,
            executionToken: '',
            resumePhase: '',
        });
        const manualTransition = manualEngine.recordPredictionHedgeRecoveryResult(10, { symbol: 'R_10' });
        expect(manualTransition.recovered).toBe(true);
        expect(manualController.postRecoveryRequalificationMarket).toBe('');
    });

    it('clears the post-recovery lock when the runtime session restarts', () => {
        const engine = createEngine();
        const controller = prepareController(engine, { checkEachTrade: false, recoverFirst: true });
        controller.postRecoveryRequalificationMarket = 'R_10';

        engine.beginRuntimeSession('test-restart');

        expect(controller.postRecoveryRequalificationMarket).toBe('');
    });
});

describe('strategy chain continuation', () => {
    it('adopts the earliest ready signal when staging an immediate continuation', () => {
        const engine = createEngine();
        engine.defaultBotExecutionRuntimeSignature = '';
        engine.configureDefaultBotExecution({
            enabled: true,
            predictionMode: 'strategy_builder',
            entryTrigger: { mode: 'default_strategy', checkEachTrade: false },
            strategy: {
                enabled: true,
                paths: [
                    {
                        id: 'path-early',
                        chainMode: 'sequential',
                        conditions: [{ id: 'c1', source: 'moves', lookback: 2, countMode: 'exact', movement: 'rise' }],
                        actions: [{ id: 'a1', contract: 'CALL' }],
                    },
                    {
                        id: 'path-late',
                        chainMode: 'sequential',
                        conditions: [{ id: 'c2', source: 'moves', lookback: 2, countMode: 'exact', movement: 'fall' }],
                        actions: [{ id: 'a2', contract: 'PUT' }],
                    },
                ],
            },
        });
        const { createDefaultBotStrategyMarketState, seedDefaultBotStrategyTicks } = jest.requireActual(
            '../../utils/default-bot-strategy'
        );
        const state = createDefaultBotStrategyMarketState({ symbol: 'R_10', decimalPlaces: 2 });
        seedDefaultBotStrategyTicks(state, [3, 2, 1], [100, 101, 102]);
        engine.defaultBotStrategyStates.set('R_10', state);
        // A stranded immediate stage for the rise path must not block the ready
        // fall path: the stage adopts the earliest ready signal instead of
        // rejecting it over a path-id mismatch.
        engine.defaultBotStrategyImmediateExecution = { pathId: 'path-early', symbol: 'R_10', actionIndex: 0 };

        expect(engine.stageDefaultBotStrategyImmediateExecution()).toBe(true);
        expect(engine.defaultBotStrategyPendingExecution).toMatchObject({
            pathId: 'path-late',
            symbol: 'R_10',
        });
    });
});

describe('hedging leg recovery progression', () => {
    const legConfigs = [
        { system: 'martingale', parameter: 2, recoveryMode: 'martingale' },
        { system: 'martingale', parameter: 2, recoveryMode: 'martingale' },
    ];

    it('survives per-cycle reconfiguration while the managed stake moves', () => {
        const engine = createEngine();
        engine.configureConfiguredHedgeLegRecovery({
            enabled: true,
            baseStake: 1,
            factor: 2,
            recoverWinningLeg: false,
            legConfigs,
        });

        engine.updateConfiguredHedgeLegRecovery({
            completed: true,
            result: 'loss',
            legs: {
                rise: { profit: -1, result: 'loss' },
                fall: { profit: -1, result: 'loss' },
            },
        });
        expect(engine.configuredHedgeLegRecovery.legStakes.rise).toBe(2);

        // The engine reconfigures the leg recovery every cycle with the stable
        // configured base; the in-flight progression must survive it.
        engine.configureConfiguredHedgeLegRecovery({
            enabled: true,
            baseStake: 1,
            factor: 2,
            recoverWinningLeg: false,
            legConfigs,
        });
        expect(engine.configuredHedgeLegRecovery.legStakes.rise).toBe(2);
        expect(engine.configuredHedgeLegRecovery.lossCounts.rise).toBe(1);

        // A genuine configuration change still resets the progression.
        engine.configureConfiguredHedgeLegRecovery({
            enabled: true,
            baseStake: 1,
            factor: 3,
            recoverWinningLeg: false,
            legConfigs,
        });
        expect(engine.configuredHedgeLegRecovery.legStakes.rise).toBeUndefined();
    });
});
