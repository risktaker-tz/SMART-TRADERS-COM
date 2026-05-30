const toNumber = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const eventTitles = {
    analysis: 'Analysing candle breakout conditions',
    breakout: 'Breakout confirmed, monitoring entry pattern',
    entry: 'Entry signal confirmed',
    invalidated: 'Breakout invalidated, back to analysis',
    recovery: 'Loss detected, recovery trade active',
    reset: 'Recovery/win cycle completed, back to analysis',
};

const setLastEvent = (tradeEngine, state, event, uniqueSuffix = '') => {
    const eventKey = `${event}:${uniqueSuffix}`;
    if (state.lastEventKey === eventKey) return;

    state.lastEventKey = eventKey;
    const eventData = {
        event,
        key: state.stateKey,
        latestTicks: state.latestTickPattern || '',
        title: eventTitles[event] || event,
    };
    tradeEngine._bollingerCustomLastEvent = eventData;
    tradeEngine._bollingerCustomLatestEventData = eventData;
};

const getAppliedValue = (candle, field) => {
    const key = ['open', 'high', 'low', 'close'].includes(field) ? field : 'close';
    return Number(candle?.[key]);
};

const calculateBandsAt = (candles, config, targetIndex) => {
    const period = Math.max(1, Math.floor(toNumber(config.period, 20)));
    const deviation = toNumber(config.deviation, 2);
    const field = config.applyTo || 'close';
    const startIndex = targetIndex - period + 1;

    if (targetIndex < 0 || startIndex < 0) return null;

    const windowCandles = candles.slice(startIndex, targetIndex + 1);
    const values = windowCandles.map(candle => getAppliedValue(candle, field));

    if (values.some(value => !Number.isFinite(value))) return null;

    const middle = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - middle) ** 2, 0) / values.length;
    const stdDev = Math.sqrt(variance);
    const targetCandle = candles[targetIndex];
    const price = getAppliedValue(targetCandle, field);

    return {
        lower: middle - deviation * stdDev,
        middle,
        price,
        targetCandle,
        upper: middle + deviation * stdDev,
    };
};

const calculateBands = (candles, config) => {
    const shift = Math.max(0, Math.floor(toNumber(config.shift, 0)));
    const targetIndex = candles.length - 2 - shift;
    const current = calculateBandsAt(candles, config, targetIndex);
    const previous = calculateBandsAt(candles, config, targetIndex - 1);

    if (!current) return null;
    return { ...current, previous };
};

const getRuleSide = breakoutRule => (String(breakoutRule).startsWith('below') ? 'fall' : 'rise');

const getRuleLevel = breakoutRule => {
    if (String(breakoutRule).includes('lower')) return 'lower';
    if (String(breakoutRule).includes('middle')) return 'middle';
    return 'upper';
};

const getBreakoutValue = (bands, breakoutRule) => {
    const level = getRuleLevel(breakoutRule);
    const previous = bands.previous;
    const previousValue = previous?.price;
    const previousLevel = previous?.[level];

    switch (breakoutRule) {
        case 'below_lower':
            return bands.price < bands.lower;
        case 'below_lower_from_above':
            return (
                bands.price < bands.lower &&
                Number.isFinite(previousValue) &&
                Number.isFinite(previousLevel) &&
                previousValue >= previousLevel
            );
        case 'above_middle':
            return bands.price > bands.middle;
        case 'above_middle_from_below':
            return (
                bands.price > bands.middle &&
                Number.isFinite(previousValue) &&
                Number.isFinite(previousLevel) &&
                previousValue <= previousLevel
            );
        case 'below_middle':
            return bands.price < bands.middle;
        case 'below_middle_from_above':
            return (
                bands.price < bands.middle &&
                Number.isFinite(previousValue) &&
                Number.isFinite(previousLevel) &&
                previousValue >= previousLevel
            );
        case 'above_upper_from_below':
            return (
                bands.price > bands.upper &&
                Number.isFinite(previousValue) &&
                Number.isFinite(previousLevel) &&
                previousValue <= previousLevel
            );
        case 'below_upper_from_above':
            return (
                bands.price < bands.upper &&
                Number.isFinite(previousValue) &&
                Number.isFinite(previousLevel) &&
                previousValue >= previousLevel
            );
        case 'above_lower_from_below':
            return (
                bands.price > bands.lower &&
                Number.isFinite(previousValue) &&
                Number.isFinite(previousLevel) &&
                previousValue <= previousLevel
            );
        case 'above_upper':
        default:
            return bands.price > bands.upper;
    }
};

const normalizeDirection = direction => (['both', 'rise', 'fall'].includes(direction) ? direction : 'both');

const directionFromContractTypes = contractTypes => {
    const types = Array.isArray(contractTypes) ? contractTypes : [];
    const riseContracts = ['CALL', 'MULTUP', 'TICKHIGH', 'DIGITOVER'];
    const fallContracts = ['PUT', 'MULTDOWN', 'TICKLOW', 'DIGITUNDER'];
    const hasRise = types.some(type => riseContracts.includes(type));
    const hasFall = types.some(type => fallContracts.includes(type));

    if (hasRise && !hasFall) return 'rise';
    if (hasFall && !hasRise) return 'fall';
    return 'both';
};

const getEffectiveDirectionMode = (tradeEngine, config) => {
    if (config.direction !== 'both') return config.direction;
    return directionFromContractTypes(tradeEngine?.tradeOptions?.contractTypes || tradeEngine?.options?.contractTypes);
};

const ruleAllowedForDirection = (rule, direction) => direction === 'both' || getRuleSide(rule) === direction;

const evaluateCombinedBreakout = (bands, config, effectiveDirection) => {
    const primaryRule = config.breakoutRule;
    const extraRule = config.extraBreakoutRule;
    const conditionMode = config.conditionMode;
    const primaryAllowed = ruleAllowedForDirection(primaryRule, effectiveDirection);
    const extraAllowed = ruleAllowedForDirection(extraRule, effectiveDirection);
    const primary = primaryAllowed && getBreakoutValue(bands, primaryRule);
    const extra = extraAllowed && getBreakoutValue(bands, extraRule);

    if (conditionMode === 'and') {
        return {
            confirmed: primary && extra,
            direction: effectiveDirection === 'both' ? getRuleSide(primaryRule) : effectiveDirection,
        };
    }

    if (conditionMode === 'or') {
        if (primary) return { confirmed: true, direction: effectiveDirection === 'both' ? getRuleSide(primaryRule) : effectiveDirection };
        if (extra) return { confirmed: true, direction: effectiveDirection === 'both' ? getRuleSide(extraRule) : effectiveDirection };
        return { confirmed: false, direction: effectiveDirection === 'both' ? getRuleSide(primaryRule) : effectiveDirection };
    }

    return {
        confirmed: primary,
        direction: effectiveDirection === 'both' ? getRuleSide(primaryRule) : effectiveDirection,
    };
};

const getTickDirection = ticks => {
    if (!Array.isArray(ticks) || ticks.length < 2) return '';
    const previous = Number(ticks[ticks.length - 2]);
    const latest = Number(ticks[ticks.length - 1]);
    if (!Number.isFinite(previous) || !Number.isFinite(latest)) return '';
    if (latest > previous) return 'rise';
    if (latest < previous) return 'fall';
    return '';
};

const getTickDirectionPattern = (ticks, limit = 20) => {
    if (!Array.isArray(ticks) || ticks.length < 2) return '';

    const directions = [];
    for (let i = 1; i < ticks.length; i += 1) {
        const previous = Number(ticks[i - 1]);
        const latest = Number(ticks[i]);
        if (!Number.isFinite(previous) || !Number.isFinite(latest)) continue;
        if (latest > previous) directions.push('R');
        else if (latest < previous) directions.push('F');
        else directions.push('-');
    }

    return directions.slice(-limit).join(' ');
};

const getStateKey = (symbol, config) =>
    [
        symbol,
        config.direction,
        config.breakoutRule,
        config.conditionMode,
        config.extraBreakoutRule,
        config.period,
        config.deviation,
        config.shift,
        config.applyTo,
        config.timeframe,
    ].join('|');

const getInitialState = () => ({
    consecutivePullbackTicks: 0,
    entryArmed: false,
    lastBreakoutCandleEpoch: null,
    lastContractId: null,
    latestTickPattern: '',
    recoveryTradesUsed: 0,
    state: 'waiting_breakout',
    winningStreak: 0,
});

const resetToFreshAnalysis = state => {
    state.state = 'waiting_breakout';
    state.recoveryTradesUsed = 0;
    state.consecutivePullbackTicks = 0;
    state.entryArmed = false;
    state.lastBreakoutCandleEpoch = null;
    state.signalDirection = null;
    state.winningStreak = 0;
};

const invalidateBreakout = (tradeEngine, state, uniqueSuffix = '') => {
    resetToFreshAnalysis(state);
    setLastEvent(tradeEngine, state, 'invalidated', uniqueSuffix);
};

const updateTradeResultState = (tradeEngine, state, config) => {
    const contract = tradeEngine?.data?.contract;
    const contractId = contract?.contract_id;

    if (!contractId || contractId === state.lastContractId || !contract.is_sold) return;

    state.lastContractId = contractId;

    const profit = Number(contract.profit ?? contract.sell_price - contract.buy_price);

    if (profit >= 0) {
        if (state.state === 'recovery') {
            resetToFreshAnalysis(state);
            setLastEvent(tradeEngine, state, 'reset', contractId);
            return;
        }

        state.winningStreak += 1;
        if (state.winningStreak >= config.maxWinsThreshold) {
            resetToFreshAnalysis(state);
            setLastEvent(tradeEngine, state, 'reset', `${contractId}:max-wins`);
            return;
        }

        state.state = 'trading_wins';
        state.recoveryTradesUsed = 0;
        return;
    }

    state.state = 'recovery';
    state.recoveryTradesUsed += 1;
    state.winningStreak = 0;
    setLastEvent(tradeEngine, state, 'recovery', `${contractId}:${state.recoveryTradesUsed}`);
};

export const bollingerBreakoutRecoverySignal = async (tradeEngine, rawConfig = {}) => {
    const config = {
        applyTo: rawConfig.applyTo || 'close',
        breakoutRule: rawConfig.breakoutRule || (rawConfig.direction === 'fall' ? 'below_lower' : 'above_upper'),
        conditionMode: ['and', 'or'].includes(rawConfig.conditionMode) ? rawConfig.conditionMode : 'none',
        deviation: toNumber(rawConfig.deviation, 2),
        direction: normalizeDirection(rawConfig.direction || 'both'),
        entryDirection: normalizeDirection(rawConfig.entryDirection || rawConfig.direction || 'both'),
        extraBreakoutRule: rawConfig.extraBreakoutRule || 'above_middle',
        period: Math.max(1, Math.floor(toNumber(rawConfig.period, 20))),
        pullbackTicks: Math.max(1, Math.floor(toNumber(rawConfig.pullbackTicks, 3))),
        recoveryTrades: Math.max(0, Math.floor(toNumber(rawConfig.recoveryTrades, 1))),
        maxWinsThreshold: Math.max(1, Math.floor(toNumber(rawConfig.maxWinsThreshold, 3))),
        shift: Math.max(0, Math.floor(toNumber(rawConfig.shift, 0))),
        timeframe: rawConfig.timeframe || 'default',
    };

    const granularity = config.timeframe === 'default' ? tradeEngine.options?.candleInterval || 60 : config.timeframe;
    const stateKey = getStateKey(tradeEngine.symbol, config);

    tradeEngine._bollingerCustomStates = tradeEngine._bollingerCustomStates || {};
    const state = tradeEngine._bollingerCustomStates[stateKey] || getInitialState();
    tradeEngine._bollingerCustomStates[stateKey] = state;
    state.stateKey = stateKey;

    updateTradeResultState(tradeEngine, state, config);

    if (state.state === 'recovery') {
        return true;
    }

    setLastEvent(tradeEngine, state, 'analysis', stateKey);

    const candles = await tradeEngine.getOhlc({ granularity });
    const bands = calculateBands(candles, config);
    if (!bands) return false;

    const effectiveDirection = getEffectiveDirectionMode(tradeEngine, config);
    const breakout = evaluateCombinedBreakout(bands, config, effectiveDirection);
    const signalDirection = state.signalDirection || breakout.direction;
    const breakoutConfirmed = breakout.confirmed;
    const conditionStillValid =
        state.state === 'trading_wins' || state.state === 'looking_entry'
            ? evaluateCombinedBreakout(bands, config, signalDirection).confirmed
            : breakoutConfirmed;

    if (!conditionStillValid) {
        if (state.state === 'trading_wins' || state.state === 'looking_entry') {
            invalidateBreakout(tradeEngine, state, bands.targetCandle.epoch);
        }
        return false;
    }

    if (state.state === 'trading_wins') return true;

    if (breakoutConfirmed) {
        if (state.lastBreakoutCandleEpoch !== bands.targetCandle.epoch) {
            state.consecutivePullbackTicks = 0;
            state.entryArmed = false;
            state.lastBreakoutCandleEpoch = bands.targetCandle.epoch;
        }
        state.signalDirection = breakout.direction;
        state.state = 'looking_entry';
    }

    if (state.state !== 'looking_entry') return false;

    const [ticks, lastTick] = await Promise.all([tradeEngine.getTicks(), tradeEngine.getLastTick(true)]);
    state.latestTickPattern = getTickDirectionPattern(ticks);
    setLastEvent(tradeEngine, state, 'breakout', `${bands.targetCandle.epoch}:${state.latestTickPattern}`);

    if (!lastTick || state.lastProcessedTickEpoch === lastTick.epoch) return false;

    state.lastProcessedTickEpoch = lastTick.epoch;

    const tickDirection = getTickDirection(ticks);
    const activeDirection = state.signalDirection || signalDirection;
    const pullbackDirection = activeDirection === 'rise' ? 'fall' : 'rise';
    const entryDirection = config.entryDirection === 'both' ? activeDirection : config.entryDirection;

    if (tickDirection === pullbackDirection) {
        state.consecutivePullbackTicks += 1;
        if (state.consecutivePullbackTicks >= config.pullbackTicks) {
            state.entryArmed = true;
        }
        return false;
    }

    if (state.entryArmed && tickDirection === entryDirection) {
        state.state = 'trading_wins';
        state.consecutivePullbackTicks = 0;
        state.entryArmed = false;
        state.recoveryTradesUsed = 0;
        state.winningStreak = 0;
        setLastEvent(tradeEngine, state, 'entry', lastTick.epoch);
        return true;
    }

    if (tickDirection) {
        state.consecutivePullbackTicks = 0;
        state.entryArmed = false;
    }

    return false;
};

export const resetBollingerBreakoutRecovery = tradeEngine => {
    tradeEngine._bollingerCustomStates = {};
    tradeEngine._bollingerCustomLastEvent = null;
    tradeEngine._bollingerCustomLatestEventData = null;
    tradeEngine._bollingerCustomConsumedEventData = null;
    return true;
};

export const consumeBollingerBreakoutRecoveryEvent = tradeEngine => {
    const eventData = tradeEngine._bollingerCustomLastEvent || null;
    if (eventData) tradeEngine._bollingerCustomConsumedEventData = eventData;
    const event = eventData?.event || '';
    tradeEngine._bollingerCustomLastEvent = null;
    return event;
};

const getBollingerEventData = tradeEngine =>
    tradeEngine._bollingerCustomConsumedEventData || tradeEngine._bollingerCustomLatestEventData || {};

export const getBollingerBreakoutRecoveryEventTitle = tradeEngine => getBollingerEventData(tradeEngine).title || '';

export const getBollingerBreakoutRecoveryLatestTicks = tradeEngine => getBollingerEventData(tradeEngine).latestTicks || '';
