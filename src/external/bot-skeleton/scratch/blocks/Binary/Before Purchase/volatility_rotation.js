const Blockly = window.Blockly;
const generator = Blockly.JavaScript.javascriptGenerator;

Blockly.Blocks.volatility_rotation_entry = {
    init() {
        this.jsonInit({
            message0: 'Trade Volatility breakout rotation',
            previousStatement: 'Purchase',
            category: Blockly.Categories.Hedging,
            colour: Blockly.Colours.Special1.colour,
        });
    },
};

Blockly.Blocks.volatility_rotation_settlement = {
    init() {
        this.jsonInit({
            message0: 'Advance Volatility rotation on settlement',
            previousStatement: null,
            category: Blockly.Categories.After_Purchase,
            colour: Blockly.Colours.Special1.colour,
        });
    },
};

generator.forBlock.volatility_rotation_entry = () => `
if (typeof window.BinaryBotVolatilityRotation === 'undefined' || !window.BinaryBotVolatilityRotation) {
    var rotationSymbols = JSON.parse(Bot.getVolatilityRotationSymbols());
    var rotationStart = rotationSymbols.indexOf(window.BinaryBotPrivateOriginalSymbol);
    if (rotationStart < 0) {
        Bot.notify({message: 'Select an available Volatility starting market.', sound: 'silent'});
        throw new Error('Volatility rotation needs an available starting market.');
    }
    window.BinaryBotVolatilityRotation = {
        symbols: window.BinaryBotPrivateMarketCyclingEnabled
            ? rotationSymbols.slice(rotationStart).concat(rotationSymbols.slice(0, rotationStart))
            : [rotationSymbols[rotationStart]],
        index: 0, under: false, phase: 1, streak: 0, epoch: 0, announced: '', bound: '', placed: false
    };
}
var rotation = window.BinaryBotVolatilityRotation;
var market = rotation.symbols[rotation.index];
var over = rotation.phase === 3 ? rotation.under : !rotation.under;
var barrier = rotation.phase === 1 ? (over ? 2 : 7) : rotation.phase === 2 ? (over ? 3 : 6) : (over ? 4 : 5);
var label = market + ' | P' + rotation.phase + ' ' + (over ? 'Over ' : 'Under ') + barrier;
if (rotation.bound !== market) {
    if (!Bot.switchVolatilityRotationMarket(market)) throw new Error('Could not bind Volatility market.');
    rotation.bound = market;
    rotation.epoch = 0;
}
if (rotation.phase < 3) {
    var tick = JSON.parse(Bot.getVolatilityRotationTick());
    var pair = tick.symbol === market && tick.pair ? tick.pair.join(' · ') : '';
    var qualified = rotation.streak >= 2;
    if (rotation.announced !== label || (tick.symbol === market && tick.epoch > rotation.epoch)) {
        var inZone = over ? tick.digit < barrier : tick.digit > barrier;
        var pairQualified = tick.symbol === market && tick.epoch > rotation.epoch && rotation.streak >= 1 && inZone;
        Bot.notify({message: label + ' | Last two: ' + (pair || 'Waiting for ticks') +
            (pairQualified ? ' | Qualified' : ''),
            className: pairQualified ? 'journal__text--success journal__text--live-chain' : 'journal__text--live-chain',
            sound: 'silent', replace_key: 'volatility-rotation:scan'});
        rotation.announced = label;
    }
    if (tick.symbol !== market || tick.epoch <= rotation.epoch || typeof tick.digit !== 'number') {
        if (!Bot.waitForVolatilityRotationTick(rotation.epoch)) {
            throw new Error('Volatility rotation lost its live market feed.');
        }
        return;
    }
    rotation.epoch = tick.epoch;
    if (over ? tick.digit < barrier : tick.digit > barrier) {
        rotation.streak++;
        return;
    }
    var ready = qualified && (over ? tick.digit > barrier && tick.digit < 9 : tick.digit < barrier && tick.digit > 0);
    rotation.streak = 0;
    if (!ready) return;
}
Bot.notify({message: label + (rotation.phase === 3 ? ' | Final recovery' : ' | Breakout ' + tick.digit), sound: 'silent'});
Bot.purchaseDigitOverUnder({contractType: over ? 'DIGITOVER' : 'DIGITUNDER', barrier: barrier, stake: Bot.getManagedStake()});
rotation.placed = Bot.getHedgePairEventStatus() === 'success';
Bot.consumeHedgePairEvent();
if (!rotation.placed) throw new Error('Volatility rotation purchase was not confirmed. Check Transactions before restarting.');
`;

generator.forBlock.volatility_rotation_settlement = block => {
    const tp = generator.valueToCode(block, 'TP', generator.ORDER_NONE) || '0';
    const sl = generator.valueToCode(block, 'SL', generator.ORDER_NONE) || '0';
    return `
if (typeof window.BinaryBotVolatilityRotation === 'undefined' || !window.BinaryBotVolatilityRotation || !window.BinaryBotVolatilityRotation.placed) return false;
var rotation = window.BinaryBotVolatilityRotation;
rotation.placed = false;
var total = Number(Bot.getTotalProfit(false));
var takeProfit = typeof Bot.take_profit_threshold === 'number' ? Bot.take_profit_threshold : ${tp};
var stopLoss = typeof Bot.stop_loss_threshold === 'number' ? Bot.stop_loss_threshold : ${sl};
if ((takeProfit > 0 && total >= takeProfit) || (stopLoss > 0 && total <= -stopLoss)) {
    Bot.notify({message: 'Volatility rotation | ' + (total >= 0 ? 'Take profit' : 'Stop loss') + ' reached', sound: 'silent'});
    Bot.isTradeAgain(false);
    return false;
}
var lost = Bot.isResult('loss');
if (lost && rotation.phase === 2) {
    rotation.phase = 3;
} else {
    var next = (rotation.index + 1) % rotation.symbols.length;
    if (lost && rotation.phase === 1) {
        rotation.phase = 2;
        rotation.wrapPending = next === 0;
    } else {
        rotation.phase = 1;
        if (next === 0 || rotation.wrapPending) rotation.under = !rotation.under;
        rotation.wrapPending = false;
    }
    rotation.index = next;
}
rotation.streak = 0;
rotation.announced = '';
Bot.isTradeAgain(true);
return true;
`;
};
