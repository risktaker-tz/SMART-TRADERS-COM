const HEDGE_MONEY_MANAGEMENT_SYSTEMS = ['martingale', 'percentage', 'add', 'compound_win', 'compound_loss', 'cwr'];
const SELECTED_TICK_CONTRACTS = new Set(['TICKHIGH', 'TICKLOW']);
const DIGIT_PREDICTION_CONTRACTS = new Set(['DIGITOVER', 'DIGITUNDER', 'DIGITMATCH', 'DIGITDIFF']);
const TICK_DURATION_CONTRACTS = new Set(['TICKHIGH', 'TICKLOW', 'RUNHIGH', 'RUNLOW']);
const ONLY_RUNS_CONTRACTS = new Set(['RUNHIGH', 'RUNLOW']);
const SINGLE_BARRIER_CONTRACTS = new Set(['HIGHER', 'LOWER', 'ONETOUCH', 'NOTOUCH']);
const DOUBLE_BARRIER_CONTRACTS = new Set(['EXPIRYRANGE', 'EXPIRYMISS', 'RANGE', 'UPORDOWN']);

const normalizeBarrier = value => {
    const barrier = String(value ?? '');
    return /^[+-]?\d+(?:\.\d+)?$/.test(barrier) ? barrier : undefined;
};

export const resolveRankedDigitMatch = (digits, target = 'custom', groupSize = 2, customDigit = 0) => {
    if (target === 'custom') {
        return [String(Math.max(0, Math.min(9, Math.floor(Number(customDigit) || 0))))];
    }

    const normalizedDigits = Array.isArray(digits) ? digits.map(String) : [];
    const frequency = Array.from({ length: 10 }, (_, digit) => ({
        digit: String(digit),
        count: normalizedDigits.filter(item => item === String(digit)).length,
    }));
    const leastFirst = target.startsWith('least_') || target === 'bottom_group';
    const ranked = frequency.sort((left, right) => {
        const countSort = leastFirst ? left.count - right.count : right.count - left.count;
        return countSort || Number(left.digit) - Number(right.digit);
    });

    if (target === 'top_group' || target === 'bottom_group') {
        const size = Math.max(1, Math.min(10, Math.floor(Number(groupSize) || 2)));
        return ranked.slice(0, size).map(item => item.digit);
    }

    const rankMatch = /^(?:most|least)_(10|[1-9])$/.exec(String(target));
    const rank = rankMatch ? Number(rankMatch[1]) : 1;
    return ranked[rank - 1] ? [ranked[rank - 1].digit] : [];
};

export const matchesPredictionHedgeLandingRule = (rule = {}, digits = []) => {
    const normalizedDigits = Array.isArray(digits) ? digits.map(String) : [];
    const currentDigit = Number(normalizedDigits[normalizedDigits.length - 1]);
    if (!Number.isInteger(currentDigit)) return false;

    const type = String(rule.type || 'any');
    const value = Math.max(0, Math.min(9, Math.floor(Number(rule.value) || 0)));
    if (type === 'any') return true;
    if (type === 'even') return currentDigit % 2 === 0;
    if (type === 'odd') return currentDigit % 2 !== 0;
    if (type === 'over') return currentDigit > value;
    if (type === 'under') return currentDigit < value;
    if (type === 'differs') return currentDigit !== value;
    if (type === 'ranked') {
        const lookback = Math.max(10, Math.min(20000, Math.floor(Number(rule.lookback) || 1000)));
        return resolveRankedDigitMatch(
            normalizedDigits.slice(-lookback),
            rule.rank || 'most_1',
            rule.groupSize,
            value
        ).includes(String(currentDigit));
    }
    return currentDigit === value;
};

export const applyCustomHedgeLegTradeOptions = (baseOptions, contractType, legOptions = {}, prediction) => {
    const contract = String(contractType || '').toUpperCase();
    const options = { ...baseOptions };

    options.prediction =
        DIGIT_PREDICTION_CONTRACTS.has(contract) || SELECTED_TICK_CONTRACTS.has(contract) ? prediction : undefined;
    if (TICK_DURATION_CONTRACTS.has(contract)) {
        const minimumDuration = ONLY_RUNS_CONTRACTS.has(contract) ? 2 : 1;
        const maximumDuration = ONLY_RUNS_CONTRACTS.has(contract) ? 5 : 10;
        options.duration = Math.max(
            minimumDuration,
            Math.min(maximumDuration, Math.floor(Number(legOptions.duration) || 2))
        );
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

export const resolveLosingHedgeDirectionChange = (config = {}, hedgeResult = {}, getOppositeContractType) => {
    const contracts = Array.isArray(config.contracts) ? [...config.contracts] : [];
    const predictions = Array.isArray(config.predictions) ? [...config.predictions] : [];
    const predictionSources = Array.isArray(config.predictionSources)
        ? config.predictionSources.map(source => ({ ...source }))
        : [];
    const settledLegs = Object.values(hedgeResult?.legs || {});
    const losingLegs = settledLegs
        .map((leg, index) => ({ ...leg, index, profit: Number(leg?.profit || 0) }))
        .filter(leg => leg.result === 'loss' || leg.profit < 0);

    if (!hedgeResult?.completed || !losingLegs.length || typeof getOppositeContractType !== 'function') {
        return null;
    }

    const changes = losingLegs.reduce((resolvedChanges, losingLeg) => {
        if (losingLeg.index >= contracts.length) {
            return resolvedChanges;
        }

        const currentContract = String(contracts[losingLeg.index] || '').toUpperCase();
        const oppositeContract = getOppositeContractType(currentContract);
        if (!oppositeContract || oppositeContract === currentContract) {
            return resolvedChanges;
        }

        contracts[losingLeg.index] = oppositeContract;
        const usesManualBarrier =
            !predictionSources[losingLeg.index] || predictionSources[losingLeg.index].target === 'custom';
        if (usesManualBarrier && (currentContract === 'DIGITOVER' || currentContract === 'DIGITUNDER')) {
            const currentPrediction = Math.max(0, Math.min(9, Math.floor(Number(predictions[losingLeg.index]) || 0)));
            predictions[losingLeg.index] = 9 - currentPrediction;
        }
        resolvedChanges.push({
            index: losingLeg.index,
            from: currentContract,
            to: oppositeContract,
            profit: losingLeg.profit,
            prediction: predictions[losingLeg.index],
            mirroredBarrier: usesManualBarrier && (currentContract === 'DIGITOVER' || currentContract === 'DIGITUNDER'),
        });
        return resolvedChanges;
    }, []);

    if (!changes.length) {
        return null;
    }

    return {
        contracts,
        predictions,
        predictionSources,
        changes,
    };
};

export const normalizePredictionHedgeConfig = (config = {}) => {
    const rawContracts = Array.isArray(config.contracts)
        ? config.contracts.map(value => String(value || '').toUpperCase())
        : [];
    const activeLegIndexes = rawContracts
        .map((value, index) => ({ value, index }))
        .filter(item => Boolean(item.value) && item.value !== 'NONE')
        .slice(0, 10)
        .map(item => item.index);
    const contracts = activeLegIndexes.map(index => rawContracts[index]);
    const predictions = Array.isArray(config.predictions)
        ? activeLegIndexes.map((sourceIndex, index) =>
              SELECTED_TICK_CONTRACTS.has(contracts[index])
                  ? Math.max(1, Math.min(10, Math.floor(Number(config.predictions[sourceIndex]) || 1)))
                  : Math.max(0, Math.min(9, Math.floor(Number(config.predictions[sourceIndex]) || 0)))
          )
        : [];
    const predictionSources = Array.isArray(config.predictionSources)
        ? activeLegIndexes
              .map(sourceIndex => config.predictionSources[sourceIndex])
              .map(item => ({
                  target: /^(?:custom|most_(?:10|[1-9])|least_(?:10|[1-9]))$/.test(String(item?.target))
                      ? String(item.target)
                      : 'custom',
                  lookback: Math.max(10, Math.min(20000, Math.floor(Number(item?.lookback) || 1000))),
              }))
        : [];
    const legTradeOptions = Array.isArray(config.legTradeOptions)
        ? activeLegIndexes
              .map(sourceIndex => config.legTradeOptions[sourceIndex])
              .map(item => ({
                  duration: Math.max(1, Math.min(10, Math.floor(Number(item?.duration) || 2))),
                  duration_unit: 't',
                  barrierOffset: normalizeBarrier(item?.barrierOffset),
                  secondBarrierOffset: normalizeBarrier(item?.secondBarrierOffset),
              }))
        : [];
    const legConfigs = Array.isArray(config.legConfigs)
        ? activeLegIndexes
              .map(sourceIndex => config.legConfigs[sourceIndex])
              .map(item => ({
                  system: HEDGE_MONEY_MANAGEMENT_SYSTEMS.includes(item?.system) ? item.system : 'martingale',
                  parameter: ['compound_win', 'compound_loss'].includes(item?.system)
                      ? 1
                      : Math.max(0.01, Number(item?.parameter) || 2),
                  recoveryMode:
                      item?.system === 'cwr' && ['martingale', 'add', 'percentage'].includes(item?.recoveryMode)
                          ? item.recoveryMode
                          : 'martingale',
              }))
        : [];
    const enabled = Boolean(config.enabled && contracts.length >= 1);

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
        predictionSources,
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
