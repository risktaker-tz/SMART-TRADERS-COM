import { localize } from '@deriv-com/translations';
import { modifyContextMenu, runGroupedEvents } from '../../../utils';
import { minusIconDark, plusIconDark } from '../../images';

const valueCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

const rankOptions = [
    [localize('top'), 'top'],
    [localize('least'), 'least'],
];

const matchOptions = [
    [localize('are'), 'is'],
    [localize('are not'), 'is_not'],
];

const breakoutModeOptions = [
    [localize('any outside monitored'), 'any'],
    [localize('only if in list'), 'list'],
];

const MIN_DIGIT_LIST_ITEMS = 1;
const MAX_DIGIT_LIST_ITEMS = 10;

const appendDigitListInput = (block, index) => {
    block.appendValueInput(`DIGIT${index}`).appendField(index === 0 ? localize('digits') : localize('or'));
};

const appendDigitListControls = block => {
    if (block.getInput('DIGIT_LIST_CONTROLS')) {
        block.removeInput('DIGIT_LIST_CONTROLS');
    }

    const add_image = new window.Blockly.FieldImage(plusIconDark, 25, 25, '+', block.addDigitInput.bind(block));
    const remove_image = new window.Blockly.FieldImage(
        minusIconDark,
        25,
        25,
        '-',
        block.removeLastDigitInput.bind(block)
    );

    block
        .appendDummyInput('DIGIT_LIST_CONTROLS')
        .appendField(add_image)
        .appendField(remove_image)
        .appendField(localize('add/remove digit'));
};

window.Blockly.Blocks.hedge_digit_list = {
    init() {
        this.itemCount_ = 2;
        this.jsonInit({
            message0: localize('digit list'),
            output: 'Array',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Creates a digit list from numbers, variables, prompts, or calculated values.'),
            category: window.Blockly.Categories.Hedging,
        });

        for (let i = 0; i < this.itemCount_; i++) {
            appendDigitListInput(this, i);
        }
        appendDigitListControls(this);
    },
    mutationToDom() {
        const container = document.createElement('mutation');
        container.setAttribute('items', this.itemCount_);
        return container;
    },
    domToMutation(xmlElement) {
        const items = Math.min(
            MAX_DIGIT_LIST_ITEMS,
            Math.max(MIN_DIGIT_LIST_ITEMS, Number(xmlElement.getAttribute('items')) || 2)
        );

        if (this.getInput('DIGIT_LIST_CONTROLS')) {
            this.removeInput('DIGIT_LIST_CONTROLS');
        }
        for (let i = 0; this.getInput(`DIGIT${i}`); i++) {
            this.removeInput(`DIGIT${i}`);
        }

        this.itemCount_ = items;
        for (let i = 0; i < this.itemCount_; i++) {
            appendDigitListInput(this, i);
        }
        appendDigitListControls(this);
    },
    addDigitInput() {
        if (this.workspace.options.readOnly || window.Blockly.derivWorkspace.isFlyoutVisible) {
            return;
        }
        if (this.itemCount_ >= MAX_DIGIT_LIST_ITEMS) {
            return;
        }

        runGroupedEvents(false, () => {
            if (this.getInput('DIGIT_LIST_CONTROLS')) {
                this.removeInput('DIGIT_LIST_CONTROLS');
            }
            appendDigitListInput(this, this.itemCount_);
            this.itemCount_ += 1;
            appendDigitListControls(this);
            this.renderEfficiently();
        });
    },
    removeLastDigitInput() {
        if (this.workspace.options.readOnly || window.Blockly.derivWorkspace.isFlyoutVisible) {
            return;
        }
        if (this.itemCount_ <= MIN_DIGIT_LIST_ITEMS) {
            return;
        }

        runGroupedEvents(false, () => {
            if (this.getInput('DIGIT_LIST_CONTROLS')) {
                this.removeInput('DIGIT_LIST_CONTROLS');
            }
            this.itemCount_ -= 1;
            this.removeInput(`DIGIT${this.itemCount_}`);
            appendDigitListControls(this);
            this.renderEfficiently();
        });
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    meta() {
        return {
            display_name: localize('Digit list'),
            description: localize('Builds a reusable digit list from direct numbers or variables.'),
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_digit_list = block => {
    const digits = [];

    for (let i = 0; i < block.itemCount_; i++) {
        digits.push(valueCode(block, `DIGIT${i}`, '0'));
    }

    return [`[${digits.join(', ')}]`, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};

window.Blockly.Blocks.hedge_last_digits_in_list = {
    init() {
        this.jsonInit({
            message0: localize('last %1 digit(s) are in %2'),
            args0: [
                {
                    type: 'input_value',
                    name: 'COUNT',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'DIGITS',
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Checks whether the latest X digits all belong to the selected digit list.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Last digits are in list'),
            description: localize('Useful for detecting repeated or mixed digit streams from a configurable digit list.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return {
            COUNT: null,
            DIGITS: null,
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_last_digits_in_list = block => {
    const count = valueCode(block, 'COUNT', '2');
    const digits = valueCode(block, 'DIGITS', '[4, 5]');

    return [`Bot.areLastDigitsInList(${count}, ${digits})`, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};

window.Blockly.Blocks.hedge_digit_breakout_from_list = {
    init() {
        this.jsonInit({
            message0: localize('breakout after last %1 digit(s) in %2 mode %3 breakout digits %4'),
            args0: [
                {
                    type: 'input_value',
                    name: 'COUNT',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'WATCHED_DIGITS',
                },
                {
                    type: 'field_dropdown',
                    name: 'BREAKOUT_MODE',
                    options: breakoutModeOptions,
                },
                {
                    type: 'input_value',
                    name: 'BREAKOUT_DIGITS',
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize(
                'Arms when the latest X digits are in the watched list, then returns true when a breakout digit appears.'
            ),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Digit breakout from list'),
            description: localize('Waits for the first digit outside the monitored list before allowing a hedge entry.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return {
            COUNT: null,
            WATCHED_DIGITS: null,
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_digit_breakout_from_list = block => {
    const count = valueCode(block, 'COUNT', '2');
    const watchedDigits = valueCode(block, 'WATCHED_DIGITS', '[4, 5]');
    const breakoutDigits =
        block.getFieldValue('BREAKOUT_MODE') === 'list' ? valueCode(block, 'BREAKOUT_DIGITS', '[3, 6]') : '[]';

    return [
        `Bot.isDigitBreakoutFromList(${count}, ${watchedDigits}, ${breakoutDigits})`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};

window.Blockly.Blocks.hedge_breakout_digit_in_list = {
    init() {
        this.jsonInit({
            message0: localize('breakout digit is in %1'),
            args0: [
                {
                    type: 'input_value',
                    name: 'DIGITS',
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Checks the latest confirmed breakout digit against a custom digit list.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Breakout digit is in list'),
            description: localize('Use after the breakout block when only selected breakout digits should be traded.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_breakout_digit_in_list = block => {
    const digits = valueCode(block, 'DIGITS', '[3, 6]');

    return [
        `Bot.isLastDigitBreakoutInList(${digits})`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};

window.Blockly.Blocks.hedge_digits_in_distribution_rank = {
    init() {
        this.jsonInit({
            message0: localize('digits %1 %2 in %3 %4 distribution'),
            args0: [
                {
                    type: 'input_value',
                    name: 'DIGITS',
                },
                {
                    type: 'field_dropdown',
                    name: 'MATCH_MODE',
                    options: matchOptions,
                },
                {
                    type: 'field_dropdown',
                    name: 'RANK_MODE',
                    options: rankOptions,
                },
                {
                    type: 'input_value',
                    name: 'RANK_COUNT',
                    check: 'Number',
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Checks whether any selected digit is inside the top or least X digit distribution.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Digits in top/least distribution'),
            description: localize('Use with a NOT block to ignore signals when watched digits are too common or too rare.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_digits_in_distribution_rank = block => {
    const digits = valueCode(block, 'DIGITS', '[4, 5]');
    const count = valueCode(block, 'RANK_COUNT', '3');
    const mode = block.getFieldValue('RANK_MODE');
    const isNot = block.getFieldValue('MATCH_MODE') === 'is_not';

    return [
        `${isNot ? '!' : ''}Bot.areDigitsInDistributionRank(${digits}, ${count}, '${mode}')`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};

window.Blockly.Blocks.hedge_breakout_in_distribution_rank = {
    init() {
        this.jsonInit({
            message0: localize('breakout digit %1 in %2 %3 distribution'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'MATCH_MODE',
                    options: matchOptions,
                },
                {
                    type: 'field_dropdown',
                    name: 'RANK_MODE',
                    options: rankOptions,
                },
                {
                    type: 'input_value',
                    name: 'RANK_COUNT',
                    check: 'Number',
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Checks whether the confirmed breakout digit is inside the top or least X digits.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Breakout digit in top/least distribution'),
            description: localize('Filters a breakout by where its digit ranks in the recent digit distribution.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_breakout_in_distribution_rank = block => {
    const count = valueCode(block, 'RANK_COUNT', '3');
    const mode = block.getFieldValue('RANK_MODE');
    const isNot = block.getFieldValue('MATCH_MODE') === 'is_not';

    return [
        `${isNot ? '!' : ''}Bot.isLastDigitBreakoutInDistributionRank(${count}, '${mode}')`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};

window.Blockly.Blocks.hedge_reset_digit_breakout = {
    init() {
        this.jsonInit({
            message0: localize('reset digit breakout state'),
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Clears the armed digit breakout memory before a fresh analysis cycle.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Reset digit breakout state'),
            description: localize('Clears the saved digit breakout state.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_reset_digit_breakout = () =>
    'Bot.resetDigitBreakoutState();\n';
