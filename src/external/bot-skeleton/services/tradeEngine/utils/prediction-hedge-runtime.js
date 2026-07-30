const HEDGE_MONEY_MANAGEMENT_SYSTEMS = ['martingale', 'percentage', 'add', 'compound_win', 'compound_loss', 'cwr'];
const SELECTED_TICK_CONTRACTS = new Set(['TICKHIGH', 'TICKLOW']);
const DIGIT_PREDICTION_CONTRACTS = new Set(['DIGITOVER', 'DIGITUNDER', 'DIGITMATCH', 'DIGITDIFF']);
const TICK_DURATION_CONTRACTS = new Set(['TICKHIGH', 'TICKLOW', 'RUNHIGH', 'RUNLOW']);
const SINGLE_BARRIER_CONTRACTS = new Set(['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);
const DOUBLE_BARRIER_CONTRACTS = new Set(['EXPIRYRANGE', 'EXPIRYMISS', 'RANGE', 'UPORDOWN']);

const normalizeBarrier = value => {
    const barrier = String(value ?? '');
    return /^[+-]?\d+(?:\.\d+)?$/.test(barrier) ? barrier : undefined;
};

export const applyCustomHedgeLegTradeOptions = (baseOptions, contractType, legOptions = {}, prediction) => {
    const contract = String(contractType || '').toUpperCase();
    const options = { ...baseOptions };

    options.prediction =
        DIGIT_PREDICTION_CONTRACTS.has(contract) || SELECTED_TICK_CONTRACTS.has(contract)
            ? prediction
            : undefined;
    if (TICK_DURATION_CONTRACTS.has(contract)) {
        options.duration = Math.max(1, Math.min(10, Math.floor(Number(legOptions.duration) || 2)));
        options.duration_unit = 't';
    }
    if (SINGLE_BARRIER_CONTRACTS.has(contract)) {
        options.barrierOffset = normalizeBarrier(legOptions.barrierOffset);
        options.secondBarrierOffset = undefined;
    } else if (DOUBLE_BARRIER_CONTRACTS.has(contract)) {
        options.barrierOffset = normalizeBarrier(legOptions.barrierOffset);
        options.secondBarrierOffset = normalizeBarrier(legOptions.secondBarrierOffset);
    } else {
        options.barrierOffset = undefined;
        options.secondBarrierOffset = undefined;
    }
    return options;
};

export const normalizePredictionHedgeConfig = (config = {}) => {
    const contracts = Array.isArray(config.contracts)
        ? config.contracts
              .map(value => String(value || '').toUpperCase())
              .filter(Boolean)
              .slice(0, 10)
        : [];
    const predictions = Array.isArray(config.predictions)
        ? config.predictions.slice(0, 10).map((value, index) =>
              SELECTED_TICK_CONTRACTS.has(contracts[index])
                  ? Math.max(1, Math.min(10, Math.floor(Number(value) || 1)))
                  : Math.max(0, Math.min(9, Math.floor(Number(value) || 0)))
          )
        : [];
    const legTradeOptions = Array.isArray(config.legTradeOptions)
        ? config.legTradeOptions.slice(0, 10).map(item => ({
              duration: Math.max(1, Math.min(10, Math.floor(Number(item?.duration) || 2))),
              duration_unit: 't',
              barrierOffset: normalizeBarrier(item?.barrierOffset),
              secondBarrierOffset: normalizeBarrier(item?.secondBarrierOffset),
          }))
        : [];
    const legConfigs = Array.isArray(config.legConfigs)
        ? config.legConfigs.slice(0, 10).map(item => ({
              system: HEDGE_MONEY_MANAGEMENT_SYSTEMS.includes(item?.system) ? item.system : 'martingale',
              parameter: ['compound_win', 'compound_loss'].includes(item?.system)
                  ? 1
                  : Math.max(0.01, Number(item?.parameter) || 2),
              recoveryMode: ['martingale', 'add', 'percentage'].includes(item?.recoveryMode)
                  ? item.recoveryMode
                  : 'martingale',
          }))
        : [];
    const enabled = Boolean(config.enabled && contracts.length >= 2);

    return {
        enabled,
        mode:
            enabled && ['standard', 'mirror', 'custom'].includes(config.mode)
                ? config.mode
                : enabled
                  ? 'mirror'
                  : 'none',
        contracts,
        predictions,
        legTradeOptions,
        legConfigs,
        checkConditionsEachTrade: config.checkConditionsEachTrade !== false,
        entryTrigger: config.entryTrigger || { mode: 'none' },
    };
};

export const syncPredictionHedgeContractTypes = (tradeEngine, contracts, enabled) => {
    if (!tradeEngine?.options) return;

    const wasEnabled = Boolean(tradeEngine.predictionHedgeConfig?.enabled);

    if (enabled && !wasEnabled) {
        tradeEngine.predictionHedgeOriginalContractTypes = Array.isArray(tradeEngine.options.contractTypes)
            ? [...tradeEngine.options.contractTypes]
            : [];
    }

    const restoredContractTypes = Array.isArray(tradeEngine.predictionHedgeOriginalContractTypes)
        ? [...tradeEngine.predictionHedgeOriginalContractTypes]
        : Array.isArray(tradeEngine.options.contractTypes)
          ? [...tradeEngine.options.contractTypes]
          : [];

    tradeEngine.options.contractTypes = enabled ? [...contracts] : restoredContractTypes;
    window.BinaryBotPrivateContractTypes = [...tradeEngine.options.contractTypes];
};
