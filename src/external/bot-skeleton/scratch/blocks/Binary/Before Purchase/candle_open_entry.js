import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

const numberCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

window.Blockly.Blocks.purchase_candle_open_rise_fall = {
    init() {
        this.jsonInit(this.definition());
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('At every new candle open buy %1'),
            message1: localize('timeframe %1 custom seconds %2'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'DIRECTION',
                    options: [
                        [localize('Rise'), 'CALL'],
                        [localize('Fall'), 'PUT'],
                    ],
                },
            ],
            args1: [
                {
                    type: 'field_dropdown',
                    name: 'TIMEFRAME_MODE',
                    options: [
                        [localize('Use default candle interval'), 'DEFAULT'],
                        [localize('Use custom candle seconds'), 'CUSTOM'],
                    ],
                },
                {
                    type: 'input_value',
                    name: 'CUSTOM_INTERVAL',
                    check: 'Number',
                },
            ],
            previousStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Waits for the first live tick of a new candle and then buys the selected Rise/Fall contract once for that candle.'
            ),
            category: window.Blockly.Categories.Before_Purchase,
        };
    },
    meta() {
        return {
            display_name: localize('Candle open Rise/Fall entry'),
            description: localize(
                'Buys Rise or Fall once at the start of each new candle. It can follow the default candle interval or use a custom candle interval in seconds.'
            ),
            key_words: localize('candle open, new candle, rise, fall, timed entry'),
        };
    },
    onchange(event) {
        if (!this.workspace || window.Blockly.derivWorkspace.isFlyoutVisible || this.workspace.isDragging()) {
            return;
        }

        if (event.type === window.Blockly.Events.BLOCK_CREATE && event.ids.includes(this.id)) {
            this.ensureShadowBlock();
        } else if (event.type === window.Blockly.Events.BLOCK_DRAG && !event.isStart && event.blockId === this.id) {
            this.ensureShadowBlock();
        }
    },
    ensureShadowBlock() {
        const input = this.getInput('CUSTOM_INTERVAL');
        if (input && !input.connection.targetConnection && this.workspace) {
            const shadowBlock = this.workspace.newBlock('math_number_positive');
            shadowBlock.setShadow(true);
            shadowBlock.setFieldValue('60', 'NUM');
            shadowBlock.outputConnection.connect(input.connection);
            shadowBlock.initSvg();
            shadowBlock.render();
        }
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.purchase_candle_open_rise_fall = block => {
    const direction = block.getFieldValue('DIRECTION') || 'CALL';
    const mode = block.getFieldValue('TIMEFRAME_MODE') || 'DEFAULT';
    const customInterval = numberCode(block, 'CUSTOM_INTERVAL', '60');

    return `
if (Bot.isCandleOpenEntry({
    direction: '${direction}',
    mode: '${mode}',
    customInterval: ${customInterval},
    blockId: '${block.id}'
})) {
    if (window.BinaryBotPurchaseAllConfiguredContracts) {
        Bot.purchaseConfiguredContracts('${direction}');
    } else {
        Bot.purchase('${direction}');
    }
}
`;
};
