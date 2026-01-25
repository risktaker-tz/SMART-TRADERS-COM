import { localize } from '@deriv-com/translations';
import { excludeOptionFromContextMenu, modifyContextMenu, runIrreversibleEvents } from '../../../utils';

window.Blockly.Blocks.trade_definition_marketcycling = {
    init() {
        this.jsonInit({
            message0: localize('Cycle through markets: {{ checkbox }}', {
                checkbox: '%1',
            }),
            args0: [
                {
                    type: 'field_checkbox',
                    name: 'MARKET_CYCLING_ENABLED',
                    checked: false,
                    class: 'blocklyCheckbox',
                },
            ],
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            previousStatement: null,
            nextStatement: null,
            tooltip: localize(
                'When enabled, the bot will automatically cycle through all available symbols in the selected submarket after each trade restart.'
            ),
            category: window.Blockly.Categories.Trade_Definition,
        });

        this.setNextStatement(false);
        this.setMovable(false);
        this.setDeletable(false);
    },
    meta() {
        return {
            display_name: localize('Cycle through markets'),
            description: localize(
                'When enabled, the bot will automatically cycle through all available symbols in the selected submarket. After each trade restart, the bot switches to the next symbol in the list.'
            ),
        };
    },
    onchange(/* event */) {
        if (!this.workspace || window.Blockly.derivWorkspace.isFlyoutVisible || this.workspace.isDragging()) {
            return;
        }

        this.enforceLimitations();
    },
    customContextMenu(menu) {
        const menu_items = [localize('Enable Block'), localize('Disable Block')];
        excludeOptionFromContextMenu(menu, menu_items);
        modifyContextMenu(menu);
    },
    enforceLimitations() {
        runIrreversibleEvents(() => {
            if (!this.isDescendantOf('trade_definition')) {
                this.unplug(false);

                const top_blocks = this.workspace.getTopBlocks();
                const trade_definition_block = top_blocks.find(block => block.type === 'trade_definition');

                if (trade_definition_block) {
                    const connection = trade_definition_block.getLastConnectionInStatement('TRADE_OPTIONS');
                    if (connection) {
                        connection.connect(this.previousConnection);
                    }
                } else {
                    this.dispose();
                }
            } else if (this.disabled) {
                this.setDisabled(false);
            }
        });
    },
    required_inputs: ['MARKET_CYCLING_ENABLED'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_marketcycling = () => {};
