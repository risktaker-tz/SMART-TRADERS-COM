import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

const numberCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

const makeMoneyMeta =
    (displayName, description, keyWords = '') =>
    () => ({
        display_name: localize(displayName),
        description: localize(description),
        key_words: localize(keyWords),
    });

const moneyBlockColours = {
    colour: window.Blockly.Colours.Special2.colour,
    colourSecondary: window.Blockly.Colours.Special2.colourSecondary,
    colourTertiary: window.Blockly.Colours.Special2.colourTertiary,
};

window.Blockly.Blocks.money_set_base_stake = {
    init() {
        this.jsonInit({
            message0: localize('Set base stake to %1'),
            args0: [{ type: 'input_value', name: 'AMOUNT', check: 'Number' }],
            previousStatement: null,
            nextStatement: null,
            ...moneyBlockColours,
            tooltip: localize('Sets the normal stake used by later money-management and purchase blocks.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'Set base stake',
        'Sets the starting stake for money-management logic. Use a number or a variable.',
        'money, stake, base'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return { AMOUNT: null };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_set_base_stake = block =>
    `Bot.setManagedBaseStake(${numberCode(block, 'AMOUNT', '0.35')});\n`;

window.Blockly.Blocks.money_apply_martingale = {
    init() {
        this.jsonInit({
            message0: localize('Apply martingale factor %1'),
            args0: [{ type: 'input_value', name: 'FACTOR', check: 'Number' }],
            previousStatement: null,
            nextStatement: null,
            ...moneyBlockColours,
            tooltip: localize('Multiplies the current stake by the factor. Default is 2.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'Apply martingale',
        'Multiplies the current stake after a loss. The factor can be a number or variable.',
        'money, martingale, loss, factor'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return { FACTOR: null };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_apply_martingale = block =>
    `Bot.applyManagedMartingale(${numberCode(block, 'FACTOR', '2')});\n`;

window.Blockly.Blocks.money_stake_from_balance_percent = {
    init() {
        this.jsonInit({
            message0: localize('Set stake from balance % %1'),
            args0: [{ type: 'input_value', name: 'PERCENT', check: 'Number' }],
            previousStatement: null,
            nextStatement: null,
            ...moneyBlockColours,
            tooltip: localize('Sets stake from account balance percentage. Example: 10 means 10% of balance.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'Stake from balance percent',
        'Calculates stake from account balance. The percent can be a number or variable.',
        'money, balance, percent, stake'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return { PERCENT: null };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_stake_from_balance_percent = block =>
    `Bot.setManagedStakeFromBalancePercent(${numberCode(block, 'PERCENT', '10')});\n`;

window.Blockly.Blocks.money_reset_stake_to_base = {
    init() {
        this.jsonInit({
            message0: localize('Reset stake to base'),
            previousStatement: null,
            nextStatement: null,
            ...moneyBlockColours,
            tooltip: localize('Returns current stake to the base stake after recovery or target logic.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'Reset stake to base',
        'Resets the current managed stake to the saved base stake.',
        'money, reset, stake, base'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_reset_stake_to_base = () => 'Bot.resetManagedStake();\n';

window.Blockly.Blocks.money_limit_max_stake = {
    init() {
        this.jsonInit({
            message0: localize('Limit max stake to %1'),
            args0: [{ type: 'input_value', name: 'MAX_STAKE', check: 'Number' }],
            previousStatement: null,
            nextStatement: null,
            ...moneyBlockColours,
            tooltip: localize('Caps the current stake and future managed stake calculations.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'Limit max stake',
        'Sets the maximum stake allowed by money-management blocks.',
        'money, max, cap, stake'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return { MAX_STAKE: null };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_limit_max_stake = block =>
    `Bot.limitManagedStake(${numberCode(block, 'MAX_STAKE', '10')});\n`;

window.Blockly.Blocks.money_current_stake = {
    init() {
        this.jsonInit({
            message0: localize('current managed stake'),
            output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            ...moneyBlockColours,
            tooltip: localize('Returns the current stake after money-management rules.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'Current managed stake',
        'Use this value in purchase or hedge stake inputs.',
        'money, current, stake, variable'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_current_stake = () => [
    'Bot.getManagedStake()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.Blocks.money_session_profit_check = {
    init() {
        this.jsonInit({
            message0: localize('session P/L is %1 %2'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'MODE',
                    options: [
                        [localize('at or above profit'), 'take_profit'],
                        [localize('at or below loss'), 'stop_loss'],
                    ],
                },
                { type: 'input_value', name: 'AMOUNT', check: 'Number' },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_HEXAGONAL,
            ...moneyBlockColours,
            tooltip: localize('Use in if blocks to check take-profit or stop-loss style session P/L thresholds.'),
            category: window.Blockly.Categories.Advanced_Market,
        });
    },
    meta: makeMoneyMeta(
        'If session profit/loss reached',
        'Boolean condition for take-profit and stop-loss style logic.',
        'money, profit, loss, take profit, stop loss'
    ),
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return { AMOUNT: null };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.money_session_profit_check = block => {
    const mode = block.getFieldValue('MODE') || 'take_profit';
    const amount = numberCode(block, 'AMOUNT', '10');

    return [
        `Bot.isSessionProfitTargetReached('${mode}', ${amount})`,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
    ];
};
