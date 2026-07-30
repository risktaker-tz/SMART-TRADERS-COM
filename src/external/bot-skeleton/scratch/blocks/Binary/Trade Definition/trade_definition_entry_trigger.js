import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

window.Blockly.Blocks.trade_definition_entry_trigger = {
    init() {
        this.jsonInit({
            message0: localize('Entry trigger: %1'),
            message1: localize('Last digit equals %1'),
            message2: localize('Use last %1 ticks; %2 appearing digit rank %3'),
            message3: localize('Use last %1 ticks; %2 group size %3'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'MODE',
                    options: [
                        [localize('None'), 'none'],
                        [localize('Last digit equals X'), 'last_digit_equals'],
                        [localize('Most / least appearing digit'), 'distribution_rank'],
                        [localize('Ranked top / bottom group'), 'ranked_group'],
                    ],
                },
            ],
            args1: [{ type: 'field_number', name: 'DIGIT', value: 0, min: 0, max: 9, precision: 1 }],
            args2: [
                { type: 'field_number', name: 'RANK_LOOKBACK', value: 1000, min: 1, max: 20000, precision: 1 },
                {
                    type: 'field_dropdown',
                    name: 'RANK_ORDER',
                    options: [
                        [localize('Most'), 'most'],
                        [localize('Least'), 'least'],
                    ],
                },
                { type: 'field_number', name: 'RANK_INDEX', value: 1, min: 1, max: 10, precision: 1 },
            ],
            args3: [
                { type: 'field_number', name: 'GROUP_LOOKBACK', value: 1000, min: 1, max: 20000, precision: 1 },
                {
                    type: 'field_dropdown',
                    name: 'GROUP_ORDER',
                    options: [
                        [localize('Top'), 'top'],
                        [localize('Bottom'), 'bottom'],
                    ],
                },
                { type: 'field_number', name: 'GROUP_SIZE', value: 2, min: 2, max: 10, precision: 1 },
            ],
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Optional final entry gate shared by standard and synchronized hedge purchases.'),
            category: window.Blockly.Categories.Trade_Definition,
        });
        this.getField('MODE').setValidator(value => {
            this.updateVisibleFields(value);
            return value;
        });
        this.updateVisibleFields('none');
    },
    updateVisibleFields(mode) {
        this.getField('DIGIT')?.setVisible(mode === 'last_digit_equals');
        ['RANK_LOOKBACK', 'RANK_ORDER', 'RANK_INDEX'].forEach(name =>
            this.getField(name)?.setVisible(mode === 'distribution_rank')
        );
        ['GROUP_LOOKBACK', 'GROUP_ORDER', 'GROUP_SIZE'].forEach(name =>
            this.getField(name)?.setVisible(mode === 'ranked_group')
        );
        if (this.rendered) this.render();
    },
    onchange(event) {
        if (event.type === window.Blockly.Events.BLOCK_CREATE && event.ids?.includes(this.id)) {
            this.updateVisibleFields(this.getFieldValue('MODE'));
        }
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_entry_trigger = () => '';
