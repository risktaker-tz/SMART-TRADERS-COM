// A broker metadata response belongs only to the requesting block/configuration.
export const captureOptionsRequest = (block, key) => {
    const token = {};
    block[key] = token;
    const workspace = block.workspace;
    const strategyId = workspace?.current_strategy_id;
    const duringHydration = workspace?.strategy_is_loading;
    const hydrationEpoch = workspace?.strategy_hydration_epoch;
    const symbol = block.selected_symbol;
    const tradeType = block.selected_trade_type;
    return () => block[key] === token && block.workspace === workspace &&
        (duringHydration ? workspace?.strategy_hydration_epoch === hydrationEpoch : workspace?.current_strategy_id === strategyId) &&
        block.selected_symbol === symbol && block.selected_trade_type === tradeType;
};
