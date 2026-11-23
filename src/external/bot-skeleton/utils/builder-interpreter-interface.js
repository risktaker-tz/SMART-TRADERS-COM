import getMiscInterface from '../services/tradeEngine/Interface/MiscInterface';

export const prepareBuilderInterpreterInterface = (botInterface, tradeEngine) => {
    const globalConsole = botInterface.console;
    if (tradeEngine.strategyRunSnapshot?.mode !== 'deriv_default') return { botInterface, globalConsole };
    // The native Console block calls Bot.console(...), while the interpreter's
    // global console needs its existing console.log object. Keep those separate.
    return {
        botInterface: { ...botInterface, console: getMiscInterface(tradeEngine).console },
        globalConsole,
    };
};
