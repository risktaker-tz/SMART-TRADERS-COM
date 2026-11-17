const Blockly = window.Blockly;
const generator = Blockly.JavaScript.javascriptGenerator;

const createSettingsBlock = label => ({
    init() {
        this.jsonInit({
            message0: label + 'Analysis ticks %1 | Over recovery prediction %2 | Under recovery prediction %3',
            args0: [
                { type: 'field_number', name: 'TICKS', value: 1000, min: 1, max: 1000, precision: 1 },
                { type: 'field_number', name: 'OVER', value: 2, min: 0, max: 8, precision: 1 },
                { type: 'field_number', name: 'UNDER', value: 7, min: 1, max: 9, precision: 1 },
            ],
            previousStatement: null,
            nextStatement: null,
            colour: Blockly.Colours.Base.colour,
        });
    },
    restricted_parents: ['trade_definition'],
});

Blockly.Blocks.least_digit_settings = createSettingsBlock('');
Blockly.Blocks.least_digit_advanced_settings = createSettingsBlock('Advanced | ');

Blockly.Blocks.least_digit_purchase = {
    init() {
        this.jsonInit({ message0: 'Trade least digit or recovery', previousStatement: 'Purchase', colour: Blockly.Colours.Base.colour });
    },
};

Blockly.Blocks.least_digit_settlement = {
    init() {
        this.jsonInit({ message0: 'Settle least digit cycle', previousStatement: null, colour: Blockly.Colours.Base.colour });
    },
};

const generateSettings = (block, advanced) => {
    const settings = {
        ticks: Number(block.getFieldValue('TICKS')),
        over: Number(block.getFieldValue('OVER')),
        under: Number(block.getFieldValue('UNDER')),
        ...(advanced ? { advanced: true } : {}),
    };
    return 'window.leastDigitSettings = ' + JSON.stringify(settings) + ';\n';
};

generator.forBlock.least_digit_settings = block => generateSettings(block, false);
generator.forBlock.least_digit_advanced_settings = block => generateSettings(block, true);

generator.forBlock.least_digit_purchase = () => `
if (!window.leastDigitMonitorStarted) {
    var initialSymbol = window.BinaryBotPrivateOriginalSymbol;
    var symbols = window.BinaryBotPrivateMarketCyclingEnabled ? window.BinaryBotPrivateMarketList : [initialSymbol];
    if (!Bot.startLeastDigitMonitor(window.leastDigitSettings, symbols, initialSymbol)) {
        throw new Error('Select a market that supports digit contracts.');
    }
    window.leastDigitMonitorStarted = true;
}
Bot.purchaseLeastDigit();
`;

generator.forBlock.least_digit_settlement = () => `
if (!Bot.settleLeastDigit()) return false;
var profit = Number(Bot.getTotalProfit(false));
var hitLimit = (Bot.take_profit_threshold > 0 && profit >= Bot.take_profit_threshold) ||
    (Bot.stop_loss_threshold > 0 && profit <= -Bot.stop_loss_threshold);
Bot.isTradeAgain(!hitLimit);
return !hitLimit;
`;
