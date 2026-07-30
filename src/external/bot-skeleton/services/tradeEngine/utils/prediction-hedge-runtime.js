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
