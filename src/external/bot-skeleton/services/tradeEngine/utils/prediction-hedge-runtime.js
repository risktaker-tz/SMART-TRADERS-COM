const HEDGE_MONEY_MANAGEMENT_SYSTEMS = ['martingale', 'percentage', 'add', 'compound_win', 'compound_loss', 'cwr'];

export const normalizePredictionHedgeConfig = (config = {}) => {
    const contracts = Array.isArray(config.contracts)
        ? config.contracts
              .map(value => String(value || '').toUpperCase())
              .filter(Boolean)
              .slice(0, 10)
        : [];
    const predictions = Array.isArray(config.predictions)
        ? config.predictions.slice(0, 10).map(value => Math.max(0, Math.min(9, Math.floor(Number(value) || 0))))
        : [];
    const legConfigs = Array.isArray(config.legConfigs)
        ? config.legConfigs.slice(0, 10).map(item => ({
              system: HEDGE_MONEY_MANAGEMENT_SYSTEMS.includes(item?.system) ? item.system : 'martingale',
              parameter: Math.max(0.01, Number(item?.parameter) || 2),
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
