import { localize } from '@deriv-com/translations';
import { modifyContextMenu } from '../../../utils';

const variableName = (block, fieldName) =>
    window.Blockly.JavaScript.variableDB_.getName(
        block.getFieldValue(fieldName),
        window.Blockly.Variables.CATEGORY_NAME
    );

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

const hedgeLegOptions = [
    [localize('Rise'), 'rise'],
    [localize('Fall'), 'fall'],
];

window.Blockly.Blocks.hedge_leg_result_is = {
    init() {
        this.jsonInit({
            message0: localize('Hedge leg %1 result is %2'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'HEDGE_LEG',
                    options: hedgeLegOptions,
                },
                {
                    type: 'field_dropdown',
                    name: 'HEDGE_RESULT',
                    options: hedgeResultOptions,
                },
            ],
            output: 'Boolean',
            outputShape: window.Blockly.OUTPUT_SHAPE_HEXAGONAL,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('True when the selected hedge leg result matches the selected value.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge leg result is'),
            description: localize('Checks Rise or Fall leg independently after a completed hedge pair.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    ...afterPurchaseOnly,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_leg_result_is = block => {
    const leg = block.getFieldValue('HEDGE_LEG') || 'rise';
    const result = block.getFieldValue('HEDGE_RESULT') || 'win';
    return [`Bot.isHedgeLegResult('${leg}', '${result}')`, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};

window.Blockly.Blocks.hedge_leg_profit_loss = {
    init() {
        this.jsonInit({
            message0: localize('Hedge leg %1 profit/loss'),
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'HEDGE_LEG',
                    options: hedgeLegOptions,
                },
            ],
            output: 'Number',
            outputShape: window.Blockly.OUTPUT_SHAPE_ROUND,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the profit/loss of the selected Rise or Fall hedge leg.'),
            category: window.Blockly.Categories.After_Purchase,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge leg profit/loss'),
            description: localize('Returns one side of a completed independent hedge pair.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    ...afterPurchaseOnly,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_leg_profit_loss = block => {
    const leg = block.getFieldValue('HEDGE_LEG') || 'rise';
    return [`Bot.getHedgeLegProfit('${leg}')`, window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC];
};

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

window.Blockly.Blocks.independent_rise_fall_recovery_startup = {
    init() {
        this.jsonInit({
            message0: localize('Independent Rise/Fall startup inputs'),
            message1: localize('Money mode %1 Base stake %2 Balance stake % %3'),
            message2: localize('Martingale multiplier %1 Max steps %2 Smart recovery %3 Limit action %4'),
            message3: localize('MA fast %1 slow %2'),
            message4: localize('Uptrend durations Rise %1 Fall %2 Downtrend durations Fall %3 Rise %4'),
            message5: localize('TP amount %1 SL amount %2 TP % %3 SL % %4 Risk mode %5 Profit cycle target %6'),
            args1: [
                {
                    type: 'field_dropdown',
                    name: 'MONEY_MODE_DEFAULT',
                    options: [
                        [localize('MARTINGALE_MODE'), 'MARTINGALE_MODE'],
                        [localize('PERCENTAGE_STAKE_MODE'), 'PERCENTAGE_STAKE_MODE'],
                    ],
                },
                { type: 'field_number', name: 'BASE_STAKE_DEFAULT', value: 1, min: 0.35 },
                { type: 'field_number', name: 'BALANCE_STAKE_PERCENT_DEFAULT', value: 10, min: 0 },
            ],
            args2: [
                { type: 'field_number', name: 'MULTIPLIER_DEFAULT', value: 2, min: 1 },
                { type: 'field_number', name: 'MAX_STEPS_DEFAULT', value: 5, min: 1, precision: 1 },
                {
                    type: 'field_dropdown',
                    name: 'SMART_RECOVERY_DEFAULT',
                    options: [
                        [localize('FALSE'), 'FALSE'],
                        [localize('TRUE'), 'TRUE'],
                    ],
                },
                {
                    type: 'field_dropdown',
                    name: 'LIMIT_ACTION_DEFAULT',
                    options: [
                        [localize('RESET_SIDE'), 'RESET_SIDE'],
                        [localize('STOP_BOT'), 'STOP_BOT'],
                    ],
                },
            ],
            args3: [
                { type: 'field_number', name: 'FAST_MA_DEFAULT', value: 14, min: 1, precision: 1 },
                { type: 'field_number', name: 'SLOW_MA_DEFAULT', value: 50, min: 1, precision: 1 },
            ],
            args4: [
                { type: 'field_number', name: 'RISE_UP_DEFAULT', value: 1, min: 1, precision: 1 },
                { type: 'field_number', name: 'FALL_UP_DEFAULT', value: 2, min: 1, precision: 1 },
                { type: 'field_number', name: 'FALL_DOWN_DEFAULT', value: 1, min: 1, precision: 1 },
                { type: 'field_number', name: 'RISE_DOWN_DEFAULT', value: 2, min: 1, precision: 1 },
            ],
            args5: [
                { type: 'field_number', name: 'TP_AMOUNT_DEFAULT', value: 20 },
                { type: 'field_number', name: 'SL_AMOUNT_DEFAULT', value: 150 },
                { type: 'field_number', name: 'TP_PERCENT_DEFAULT', value: 10 },
                { type: 'field_number', name: 'SL_PERCENT_DEFAULT', value: 5 },
                {
                    type: 'field_dropdown',
                    name: 'RISK_MODE_DEFAULT',
                    options: [
                        [localize('ACCOUNT_MODE'), 'ACCOUNT_MODE'],
                        [localize('PERCENTAGE_MODE'), 'PERCENTAGE_MODE'],
                    ],
                },
                { type: 'field_number', name: 'CYCLE_TARGET_DEFAULT', value: 1, min: 1, precision: 1 },
            ],
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special2.colour,
            colourSecondary: window.Blockly.Colours.Special2.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special2.colourTertiary,
            tooltip: localize('Editable startup settings for the Independent Dual-Hedge Rise/Fall Recovery System.'),
            category: window.Blockly.Categories.After_Purchase,
        });
        this.setInputsInline(false);
    },
    meta() {
        return {
            display_name: localize('Independent Rise/Fall startup inputs'),
            description: localize('Initializes all editable strategy inputs and state variables.'),
            key_words: localize('startup, inputs, hedge, rise, fall'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.independent_rise_fall_recovery_startup = block => {
    const values = Object.fromEntries(
        [
            'MONEY_MODE_DEFAULT',
            'BASE_STAKE_DEFAULT',
            'BALANCE_STAKE_PERCENT_DEFAULT',
            'MULTIPLIER_DEFAULT',
            'MAX_STEPS_DEFAULT',
            'SMART_RECOVERY_DEFAULT',
            'LIMIT_ACTION_DEFAULT',
            'FAST_MA_DEFAULT',
            'SLOW_MA_DEFAULT',
            'RISE_UP_DEFAULT',
            'FALL_UP_DEFAULT',
            'FALL_DOWN_DEFAULT',
            'RISE_DOWN_DEFAULT',
            'TP_AMOUNT_DEFAULT',
            'SL_AMOUNT_DEFAULT',
            'TP_PERCENT_DEFAULT',
            'SL_PERCENT_DEFAULT',
            'RISK_MODE_DEFAULT',
            'CYCLE_TARGET_DEFAULT',
        ].map(name => [name, block.getFieldValue(name)])
    );

    return `
Money_Management_Mode = '${values.MONEY_MODE_DEFAULT || 'MARTINGALE_MODE'}';
Base_Stake = ${Number(values.BASE_STAKE_DEFAULT) || 1};
Balance_Stake_Percentage = ${Number(values.BALANCE_STAKE_PERCENT_DEFAULT) || 10};
Martingale_Multiplier = ${Number(values.MULTIPLIER_DEFAULT) || 2};
Maximum_Martingale_Steps = ${Number(values.MAX_STEPS_DEFAULT) || 5};
Fast_MA_Period = ${Number(values.FAST_MA_DEFAULT) || 14};
Slow_MA_Period = ${Number(values.SLOW_MA_DEFAULT) || 50};
Rise_Duration_Uptrend = ${Number(values.RISE_UP_DEFAULT) || 1};
Fall_Duration_Uptrend = ${Number(values.FALL_UP_DEFAULT) || 2};
Fall_Duration_Downtrend = ${Number(values.FALL_DOWN_DEFAULT) || 1};
Rise_Duration_Downtrend = ${Number(values.RISE_DOWN_DEFAULT) || 2};
Take_Profit_Amount = ${Number(values.TP_AMOUNT_DEFAULT) || 20};
Stop_Loss_Amount = ${Number(values.SL_AMOUNT_DEFAULT) || 150};
Take_Profit_Percentage = ${Number(values.TP_PERCENT_DEFAULT) || 10};
Stop_Loss_Percentage = ${Number(values.SL_PERCENT_DEFAULT) || 5};
Risk_Mode = '${values.RISK_MODE_DEFAULT || 'ACCOUNT_MODE'}';
Profit_Cycle_Target = ${Number(values.CYCLE_TARGET_DEFAULT) || 1};
Martingale_Limit_Action = '${values.LIMIT_ACTION_DEFAULT || 'RESET_SIDE'}';
Use_Smart_Recovery = '${values.SMART_RECOVERY_DEFAULT || 'FALSE'}';
var independentStartupStake = String(Money_Management_Mode).toUpperCase() === 'PERCENTAGE_STAKE_MODE'
    ? Math.max(0.35, Number((Number(Bot.getBalance('NUM') || 0) * Number(Balance_Stake_Percentage || 10) / 100).toFixed(2)))
    : Math.max(0.35, Base_Stake);
rise_current_stake = independentStartupStake;
fall_current_stake = independentStartupStake;
rise_loss_count = 0;
rise_martingale_step = 0;
fall_loss_count = 0;
fall_martingale_step = 0;
Starting_Balance = Number(Bot.getBalance('NUM') || 0);
Running_Profit = 0;
Running_Drawdown = 0;
profit_cycle_counter = 0;
`;
};

window.Blockly.Blocks.independent_rise_fall_recovery_accounting = {
    init() {
        this.jsonInit({
            message0: localize('Independent Rise/Fall recovery accounting'),
            message1: localize('stakes Rise %1 Fall %2 Base %3 Multiplier %4 Max steps %5'),
            message2: localize('steps Rise %1 Fall %2 loss counters Rise %3 Fall %4'),
            message3: localize('session P/L %1 drawdown %2 start balance %3 profit cycles %4'),
            message4: localize('risk mode %1 TP amount %2 SL amount %3 TP % %4 SL % %5 cycle target %6'),
            message5: localize('money mode %1 balance stake % %2 martingale limit action %3 smart recovery %4'),
            args1: [
                { type: 'field_variable', name: 'RISE_STAKE', variable: 'rise_current_stake' },
                { type: 'field_variable', name: 'FALL_STAKE', variable: 'fall_current_stake' },
                { type: 'field_variable', name: 'BASE_STAKE', variable: 'Base Stake' },
                { type: 'field_variable', name: 'MARTINGALE_MULTIPLIER', variable: 'Martingale Multiplier' },
                { type: 'field_variable', name: 'MAX_STEPS', variable: 'Maximum Martingale Steps' },
            ],
            args2: [
                { type: 'field_variable', name: 'RISE_STEP', variable: 'rise_martingale_step' },
                { type: 'field_variable', name: 'FALL_STEP', variable: 'fall_martingale_step' },
                { type: 'field_variable', name: 'RISE_LOSS_COUNT', variable: 'rise_loss_count' },
                { type: 'field_variable', name: 'FALL_LOSS_COUNT', variable: 'fall_loss_count' },
            ],
            args3: [
                { type: 'field_variable', name: 'SESSION_PL', variable: 'Running Profit' },
                { type: 'field_variable', name: 'DRAWDOWN', variable: 'Running Drawdown' },
                { type: 'field_variable', name: 'START_BALANCE', variable: 'Starting Balance' },
                { type: 'field_variable', name: 'PROFIT_CYCLES', variable: 'profit_cycle_counter' },
            ],
            args4: [
                { type: 'field_variable', name: 'RISK_MODE', variable: 'Risk Mode' },
                { type: 'field_variable', name: 'TP_AMOUNT', variable: 'Take Profit Amount' },
                { type: 'field_variable', name: 'SL_AMOUNT', variable: 'Stop Loss Amount' },
                { type: 'field_variable', name: 'TP_PERCENT', variable: 'Take Profit Percentage' },
                { type: 'field_variable', name: 'SL_PERCENT', variable: 'Stop Loss Percentage' },
                { type: 'field_variable', name: 'CYCLE_TARGET', variable: 'Profit Cycle Target' },
            ],
            args5: [
                { type: 'field_variable', name: 'MONEY_MODE', variable: 'Money Management Mode' },
                { type: 'field_variable', name: 'BALANCE_STAKE_PERCENT', variable: 'Balance Stake Percentage' },
                { type: 'field_variable', name: 'LIMIT_ACTION', variable: 'Martingale Limit Action' },
                { type: 'field_variable', name: 'SMART_RECOVERY', variable: 'Use Smart Recovery' },
            ],
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Updates independent Rise/Fall martingale engines, hedge accounting, account/percentage risk controls, and profit-cycle stopping after both hedge legs settle.'
            ),
            category: window.Blockly.Categories.After_Purchase,
        });
        this.setInputsInline(false);
    },
    meta() {
        return {
            display_name: localize('Independent Rise/Fall recovery accounting'),
            description: localize(
                'Production accounting block for independent Rise/Fall hedge recovery. Rise wins/losses only change Rise stake; Fall wins/losses only change Fall stake.'
            ),
            key_words: localize('hedge, recovery, martingale, rise, fall, accounting'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    restricted_parents: ['after_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.independent_rise_fall_recovery_accounting = block => {
    const riseStake = variableName(block, 'RISE_STAKE');
    const fallStake = variableName(block, 'FALL_STAKE');
    const baseStake = variableName(block, 'BASE_STAKE');
    const multiplier = variableName(block, 'MARTINGALE_MULTIPLIER');
    const maxSteps = variableName(block, 'MAX_STEPS');
    const riseStep = variableName(block, 'RISE_STEP');
    const fallStep = variableName(block, 'FALL_STEP');
    const riseLossCount = variableName(block, 'RISE_LOSS_COUNT');
    const fallLossCount = variableName(block, 'FALL_LOSS_COUNT');
    const sessionPl = variableName(block, 'SESSION_PL');
    const drawdown = variableName(block, 'DRAWDOWN');
    const startBalance = variableName(block, 'START_BALANCE');
    const profitCycles = variableName(block, 'PROFIT_CYCLES');
    const riskMode = variableName(block, 'RISK_MODE');
    const tpAmount = variableName(block, 'TP_AMOUNT');
    const slAmount = variableName(block, 'SL_AMOUNT');
    const tpPercent = variableName(block, 'TP_PERCENT');
    const slPercent = variableName(block, 'SL_PERCENT');
    const cycleTarget = variableName(block, 'CYCLE_TARGET');
    const moneyMode = variableName(block, 'MONEY_MODE');
    const balanceStakePercent = variableName(block, 'BALANCE_STAKE_PERCENT');
    const limitAction = variableName(block, 'LIMIT_ACTION');
    const smartRecovery = variableName(block, 'SMART_RECOVERY');

    return `
if (Bot.isHedgeCompleted()) {
    var hedgeProfitLoss = Number(Bot.getHedgeProfit() || 0);
    var riseProfitLoss = Number(Bot.getHedgeLegProfit('rise') || 0);
    var fallProfitLoss = Number(Bot.getHedgeLegProfit('fall') || 0);
    ${sessionPl} = Number((${sessionPl} || 0)) + hedgeProfitLoss;
    ${drawdown} = Math.max(0, -Number(${sessionPl} || 0));

    var notifyIndependentHedge = function(type, message) {
        Bot.notify({ className: 'journal__text--' + type, message: message, sound: 'silent', block_id: '${block.id}' });
    };
    var usePercentageStakeMode = String(${moneyMode}).toUpperCase() === 'PERCENTAGE_STAKE_MODE';
    var getPercentageStake = function() {
        var currentBalance = Number(Bot.getBalance('NUM') || 0);
        var percent = Number(${balanceStakePercent} || 10);
        return Number(Math.max(0.35, currentBalance * percent / 100).toFixed(2));
    };
    var estimateRecoveryStake = function(lossCounter, targetProfit, fallbackStake) {
        var payoutRate = 0.95;
        try {
            var ask = Number(Bot.getAskPrice('CALL') || 0);
            var payout = Number(Bot.getPayout('CALL') || 0);
            if (ask > 0 && payout > ask) {
                payoutRate = Math.max(0.01, (payout - ask) / ask);
            }
        } catch (error) {}
        return Number(Math.max(0.35, (Math.abs(Number(lossCounter || 0)) + Number(targetProfit || 0)) / payoutRate).toFixed(2));
    };

    if (riseProfitLoss > 0) {
        ${riseStake} = usePercentageStakeMode ? getPercentageStake() : Math.max(0.35, Number(${baseStake} || 1));
        ${riseStep} = 0;
        ${riseLossCount} = 0;
        notifyIndependentHedge('success', 'Rise Win: Rise stake reset by active money mode.');
    } else if (riseProfitLoss < 0) {
        ${riseLossCount} = Number(${riseLossCount} || 0) + 1;
        if (usePercentageStakeMode) {
            ${riseStep} = 0;
            ${riseStake} = getPercentageStake();
            notifyIndependentHedge('warn', 'Rise Loss: percentage stake mode active, martingale idle. Next Rise stake ' + ${riseStake});
        } else if (String(${smartRecovery}).toUpperCase() === 'TRUE') {
            ${riseStep} = Number(${riseStep} || 0) + 1;
            ${riseStake} = estimateRecoveryStake(${riseLossCount} * Math.max(0.35, Number(${baseStake} || 1)), Number(${baseStake} || 1), ${riseStake});
            notifyIndependentHedge('warn', 'Rise Loss: smart recovery step ' + ${riseStep} + ', next Rise stake ' + ${riseStake});
        } else {
            ${riseStep} = Number(${riseStep} || 0) + 1;
            ${riseStake} = Number(Math.max(0.35, Number(${riseStake} || ${baseStake} || 1) * Number(${multiplier} || 2)).toFixed(2));
            notifyIndependentHedge('warn', 'Rise Loss: Rise martingale step ' + ${riseStep} + ', next Rise stake ' + ${riseStake});
        }
    }

    if (fallProfitLoss > 0) {
        ${fallStake} = usePercentageStakeMode ? getPercentageStake() : Math.max(0.35, Number(${baseStake} || 1));
        ${fallStep} = 0;
        ${fallLossCount} = 0;
        notifyIndependentHedge('success', 'Fall Win: Fall stake reset by active money mode.');
    } else if (fallProfitLoss < 0) {
        ${fallLossCount} = Number(${fallLossCount} || 0) + 1;
        if (usePercentageStakeMode) {
            ${fallStep} = 0;
            ${fallStake} = getPercentageStake();
            notifyIndependentHedge('warn', 'Fall Loss: percentage stake mode active, martingale idle. Next Fall stake ' + ${fallStake});
        } else if (String(${smartRecovery}).toUpperCase() === 'TRUE') {
            ${fallStep} = Number(${fallStep} || 0) + 1;
            ${fallStake} = estimateRecoveryStake(${fallLossCount} * Math.max(0.35, Number(${baseStake} || 1)), Number(${baseStake} || 1), ${fallStake});
            notifyIndependentHedge('warn', 'Fall Loss: smart recovery step ' + ${fallStep} + ', next Fall stake ' + ${fallStake});
        } else {
            ${fallStep} = Number(${fallStep} || 0) + 1;
            ${fallStake} = Number(Math.max(0.35, Number(${fallStake} || ${baseStake} || 1) * Number(${multiplier} || 2)).toFixed(2));
            notifyIndependentHedge('warn', 'Fall Loss: Fall martingale step ' + ${fallStep} + ', next Fall stake ' + ${fallStake});
        }
    }

    var stopBotNow = false;
    if (!usePercentageStakeMode && Number(${riseStep} || 0) >= Number(${maxSteps} || 5)) {
        notifyIndependentHedge('error', 'Maximum Martingale Reached on Rise.');
        if (String(${limitAction}).toUpperCase() === 'STOP_BOT') {
            stopBotNow = true;
        } else {
            ${riseStake} = Math.max(0.35, Number(${baseStake} || 1));
            ${riseStep} = 0;
        }
    }
    if (!usePercentageStakeMode && Number(${fallStep} || 0) >= Number(${maxSteps} || 5)) {
        notifyIndependentHedge('error', 'Maximum Martingale Reached on Fall.');
        if (String(${limitAction}).toUpperCase() === 'STOP_BOT') {
            stopBotNow = true;
        } else {
            ${fallStake} = Math.max(0.35, Number(${baseStake} || 1));
            ${fallStep} = 0;
        }
    }

    if (hedgeProfitLoss > 0) {
        ${profitCycles} = Number(${profitCycles} || 0) + 1;
        notifyIndependentHedge('success', 'Hedge cycle closed in profit.');
    } else if (hedgeProfitLoss < 0) {
        notifyIndependentHedge('error', 'Hedge cycle closed in loss.');
    } else {
        notifyIndependentHedge('info', 'Hedge cycle closed with mixed result.');
    }

    var startBal = Math.max(0.01, Number(${startBalance} || Bot.getBalance('NUM') || 0.01));
    var gainPercent = (Number(${sessionPl} || 0) / startBal) * 100;
    var lossPercent = (${drawdown} / startBal) * 100;

    if (Number(${profitCycles} || 0) >= Number(${cycleTarget} || 1)) {
        notifyIndependentHedge('success', 'Profit cycle target achieved.');
        stopBotNow = true;
    }
    if (String(${riskMode}).toUpperCase() === 'PERCENTAGE_MODE') {
        if (gainPercent >= Number(${tpPercent} || 10)) {
            notifyIndependentHedge('success', 'Percentage Take Profit reached.');
            stopBotNow = true;
        }
        if (lossPercent >= Number(${slPercent} || 5)) {
            notifyIndependentHedge('error', 'Percentage Stop Loss reached.');
            stopBotNow = true;
        }
    } else {
        if (Number(${sessionPl} || 0) >= Number(${tpAmount} || 20)) {
            notifyIndependentHedge('success', 'Take Profit reached.');
            stopBotNow = true;
        }
        if (${drawdown} >= Number(${slAmount} || 150)) {
            notifyIndependentHedge('error', 'Stop Loss reached.');
            stopBotNow = true;
        }
    }

    Bot.resetHedgeResult();

    if (stopBotNow) {
        notifyIndependentHedge('error', 'Bot Stopped.');
        Bot.isTradeAgain(false);
        return false;
    }

    Bot.isTradeAgain(true);
    return true;
}
`;
};
