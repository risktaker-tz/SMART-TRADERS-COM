import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

const groupOptions = [
    [localize('Continuous Indices'), 'continuous_indices'],
    [localize('Daily Reset Indices'), 'daily_reset_indices'],
    [localize('Crash/Boom'), 'crash_boom'],
    [localize('Jump Indices'), 'jump_indices'],
    [localize('Range Index'), 'range_index'],
    [localize('Step Indices'), 'step_indices'],
    [localize('Forex Basket'), 'forex_basket'],
    [localize('Commodity Basket'), 'commodity_basket'],
];

const numberCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

const valueCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

window.Blockly.Blocks.advanced_market_group = {
    init() {
        this.jsonInit({
            message0: localize('market group %1'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'GROUP',
                    options: groupOptions,
                },
            ],
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Selects a Deriv market group for advanced scanning. Closed markets are ignored.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta() {
        return {
            display_name: localize('Market group'),
            description: localize('Outputs a Deriv market group such as Continuous Indices, Jump Indices, or Crash/Boom.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_scan_markets = {
    init() {
        this.jsonInit({
            message0: localize('scan %1'),
            message1: localize('max markets %1'),
            message2: localize('history per market %1 ticks'),
            args0: [
                {
                    type: 'input_value',
                    name: 'GROUP',
                    check: 'String',
                },
            ],
            args1: [
                {
                    type: 'input_value',
                    name: 'MAX_MARKETS',
                    check: 'Number',
                },
            ],
            args2: [
                {
                    type: 'input_value',
                    name: 'HISTORY_COUNT',
                    check: 'Number',
                },
            ],
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Scans each open market in the chosen group with independent tick and digit history. Increase limits carefully to protect API speed.'
            ),
            category: window.Blockly.Categories.Advanced_Market,
        });
        this.setInputsInline(false);
    },
    meta() {
        return {
            display_name: localize('Scan market group'),
            description: localize(
                'Builds an independent market snapshot for each market in a Deriv group. Later blocks can read the best scanned market, latest R/F ticks, and latest digits.'
            ),
            key_words: localize('advanced, scan, markets, auto switch, monitor'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_best_market_symbol = {
    init() {
        this.jsonInit({
            message0: localize('best scanned market symbol'),
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the symbol of the current best market from the latest advanced scan.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_best_market_name = {
    init() {
        this.jsonInit({
            message0: localize('best scanned market name'),
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the display name of the current best market from the latest advanced scan.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_scan_summary = {
    init() {
        this.jsonInit({
            message0: localize('advanced scan summary'),
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns a short readable summary of the latest advanced market scan.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_latest_rf_ticks = {
    init() {
        this.jsonInit({
            message0: localize('latest %1 R/F ticks of scanned market %2'),
            args0: [
                {
                    type: 'input_value',
                    name: 'COUNT',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'SYMBOL',
                    check: 'String',
                },
            ],
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize(
                'Shows the latest user-defined number of Rise/Fall tick movements for a scanned market. Use a variable if you want the count from run once at start.'
            ),
            category: window.Blockly.Categories.Advanced_Market,
        });
        this.setInputsInline(true);
    },
    meta() {
        return {
            display_name: localize('Latest R/F ticks of scanned market'),
            description: localize('Returns R/F tick movement history from a scanned market with an editable count.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_latest_digits = {
    init() {
        this.jsonInit({
            message0: localize('latest %1 digits of scanned market %2'),
            args0: [
                {
                    type: 'input_value',
                    name: 'COUNT',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'SYMBOL',
                    check: 'String',
                },
            ],
            output: 'String',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize(
                'Shows the latest user-defined number of last digits for a scanned market. Use a variable if you want the count from run once at start.'
            ),
            category: window.Blockly.Categories.Advanced_Market,
        });
        this.setInputsInline(true);
    },
    meta() {
        return {
            display_name: localize('Latest digits of scanned market'),
            description: localize('Returns digit history from a scanned market with an editable count.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.Blocks.advanced_switch_to_best_market = {
    init() {
        this.jsonInit({
            message0: localize('lock bot on best scanned market'),
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Switches the running bot to the best market from the latest advanced scan. Use this after scan/filter blocks, before entry logic.'
            ),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta() {
        return {
            display_name: localize('Lock on best scanned market'),
            description: localize('Changes the active bot market to the current best scanned market.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_market_group = block => [
    `'${block.getFieldValue('GROUP')}'`,
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_scan_markets = block => {
    const group = valueCode(block, 'GROUP', "'continuous_indices'");
    const maxMarkets = numberCode(block, 'MAX_MARKETS', '8');
    const historyCount = numberCode(block, 'HISTORY_COUNT', '80');

    return `Bot.highlightBlock('${block.id}');
Bot.advancedScanMarkets({
    group: ${group},
    maxMarkets: ${maxMarkets},
    historyCount: ${historyCount}
});
`;
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_best_market_symbol = () => [
    'Bot.getAdvancedBestMarketSymbol()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_best_market_name = () => [
    'Bot.getAdvancedBestMarketName()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_scan_summary = () => [
    'Bot.getAdvancedScanSummary()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_latest_rf_ticks = block => {
    const count = numberCode(block, 'COUNT', '20');
    const symbol = valueCode(block, 'SYMBOL', 'Bot.getAdvancedBestMarketSymbol()');

    return [
        `Bot.getAdvancedLatestRfTicks(${count}, ${symbol})`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_latest_digits = block => {
    const count = numberCode(block, 'COUNT', '20');
    const symbol = valueCode(block, 'SYMBOL', 'Bot.getAdvancedBestMarketSymbol()');

    return [
        `Bot.getAdvancedLatestDigits(${count}, ${symbol})`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.advanced_switch_to_best_market = block => `Bot.highlightBlock('${block.id}');
Bot.switchToAdvancedBestMarket();
`;
