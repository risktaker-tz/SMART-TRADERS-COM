import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

const hedgeResultOptions = [
    [localize('win'), 'win'],
    [localize('loss'), 'loss'],
    [localize('break-even'), 'break_even'],
];

const afterPurchaseOnly = {
    onchange(event) {
        if (!this.workspace || window.Blockly.derivWorkspace.isFlyoutVisible || this.workspace.isDragging()) {
            return;
        }

        if (
            event.type === window.Blockly.Events.BLOCK_CREATE ||
            (event.type === window.Blockly.Events.BLOCK_DRAG && !event.isStart)
        ) {
            const top_parent = this.getTopParent();

            if (top_parent) {
                const is_illegal_root_block = top_parent.isMainBlock() && top_parent.type !== 'after_purchase';

                if (is_illegal_root_block) {
                    this.setDisabled(true);
                }
            }
        }
    },
    restricted_parents: ['after_purchase'],
};

window.Blockly.Blocks.hedge_result_is = {
    init() {
        this.jsonInit({
            message0: localize('Hedge result is %1'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'HEDGE_RESULT',
                    options: hedgeResultOptions,
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('True when the completed hedge pair combined result matches the selected value.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge result is'),
            description: localize('Checks the combined result of the latest completed hedge pair.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    ...afterPurchaseOnly,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_result_is = block => {
    const result = block.getFieldValue('HEDGE_RESULT');
    return [`Bot.isHedgeResult('${result}')`, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};

window.Blockly.Blocks.hedge_profit_loss = {
    init() {
        this.jsonInit({
            message0: localize('Hedge profit/loss'),
            output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the combined profit/loss of the latest completed hedge pair.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge profit/loss'),
            description: localize('Returns UNDER leg profit/loss plus OVER leg profit/loss.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    ...afterPurchaseOnly,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_profit_loss = () => [
    'Bot.getHedgeProfit()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.Blocks.hedge_completed = {
    init() {
        this.jsonInit({
            message0: localize('Hedge completed'),
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('True only after both hedge legs have closed.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge completed'),
            description: localize('Checks whether the latest hedge pair completed both legs.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    ...afterPurchaseOnly,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_completed = () => [
    'Bot.isHedgeCompleted()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.Blocks.hedge_partially_placed = {
    init() {
        this.jsonInit({
            message0: localize('Hedge partially placed'),
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('True if only one hedge leg was bought successfully.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge partially placed'),
            description: localize('Use this to stop or alert when one side of a hedge fails.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    ...afterPurchaseOnly,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_partially_placed = () => [
    'Bot.isHedgePartiallyPlaced()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.Blocks.hedge_reset_result = {
    init() {
        this.jsonInit({
            message0: localize('Reset hedge result'),
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Clears the saved hedge result before a new strategy phase.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Reset hedge result'),
            description: localize('Clears the last hedge result memory.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    restricted_parents: ['after_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_reset_result = () => 'Bot.resetHedgeResult();\n';
