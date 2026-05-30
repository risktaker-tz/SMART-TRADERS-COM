import { localize } from '@deriv-com/translations';
import { config } from '../../../../constants/config';
import { modifyContextMenu } from '../../../utils';

/* eslint-disable */
const timeframeOptions = [[localize('Default'), 'default'], ...config().candleIntervals.slice(1)];

const applyToOptions = [
    [localize('Close'), 'close'],
    [localize('Open'), 'open'],
    [localize('High'), 'high'],
    [localize('Low'), 'low'],
];

const breakoutOptions = [
    [localize('Closed candle above upper band'), 'above_upper'],
    [localize('Closed candle below lower band'), 'below_lower'],
    [localize('Closed candle above middle band'), 'above_middle'],
    [localize('Closed candle below middle band'), 'below_middle'],
    [localize('Closed above upper band from below'), 'above_upper_from_below'],
    [localize('Closed below upper band from above'), 'below_upper_from_above'],
    [localize('Closed above middle band from below'), 'above_middle_from_below'],
    [localize('Closed below middle band from above'), 'below_middle_from_above'],
    [localize('Closed above lower band from below'), 'above_lower_from_below'],
    [localize('Closed below lower band from above'), 'below_lower_from_above'],
];

const conditionModeOptions = [
    [localize('None'), 'none'],
    [localize('AND'), 'and'],
    [localize('OR'), 'or'],
];

const directionOptions = [
    [localize('Both'), 'both'],
    [localize('Rise'), 'rise'],
    [localize('Fall'), 'fall'],
];

const numberCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

const bollingerConfigCode = block => `{
    direction: '${block.getFieldValue('DIRECTION') || 'both'}',
    breakoutRule: '${block.getFieldValue('BREAKOUT_RULE') || 'above_upper'}',
    conditionMode: '${block.getFieldValue('CONDITION_MODE') || 'none'}',
    extraBreakoutRule: '${block.getFieldValue('EXTRA_BREAKOUT_RULE') || 'above_middle'}',
    timeframe: '${block.getFieldValue('TIMEFRAME') || 'default'}',
    applyTo: '${block.getFieldValue('APPLY_TO') || 'close'}',
    period: ${numberCode(block, 'PERIOD', '10')},
    deviation: ${numberCode(block, 'DEVIATION', '0.9')},
    shift: ${numberCode(block, 'SHIFT', '0')},
    pullbackTicks: ${numberCode(block, 'PULLBACK_TICKS', '3')},
    entryDirection: '${block.getFieldValue('ENTRY_DIRECTION') || 'rise'}',
    recoveryTrades: ${numberCode(block, 'RECOVERY_TRADES', '1')},
    maxWinsThreshold: ${numberCode(block, 'MAX_WINS_THRESHOLD', '3')},
}`;

const bollingerRequiredValueInputs = () => ({
    PERIOD: null,
    DEVIATION: null,
    SHIFT: null,
    PULLBACK_TICKS: null,
    RECOVERY_TRADES: null,
    MAX_WINS_THRESHOLD: null,
});

const upgradeBreakoutNotificationCode = code =>
    code
        .replace(
            /message:\s*(['"])Bollinger: breakout confirmed, waiting for entry ticks\1/g,
            "message: [Bot.getBollingerBreakoutRecoveryEventTitle(), '\\nLatest 20 ticks:', Bot.getBollingerBreakoutRecoveryLatestTicks()].join(' ')"
        )
        .replace(
            /Bot\.notify\(\{([^}]*block_id:\s*'([^']+)'[^}]*)\}\);/g,
            "Bot.notify({$1, replace_key: 'bollinger-breakout:$2' });"
        );

window.Blockly.Blocks.custom_bollinger_breakout_statement = {
    init() {
        this.jsonInit({
            message0: localize('set {{ variable }} to CUSTOM BOLLINGER BAND signal', {
                variable: '%1',
            }),
            message1: localize('Direction mode: %1'),
            message2: localize('Primary candle condition: %1'),
            message3: localize('Extra condition: %1 %2'),
            message4: localize('Timeframe: %1 Apply to: %2'),
            message5: localize('Period: %1 Deviation: %2 Shift: %3'),
            message6: localize('Pullback ticks or more: %1 Entry tick: %2 Recovery trades: %3 Max wins threshold: %4'),
            message7: localize('when analysing market %1'),
            message8: localize('when breakout is confirmed %1'),
            message9: localize('when entry signal is confirmed %1'),
            message10: localize('when recovery starts after loss %1'),
            message11: localize('when recovery wins and resets %1'),
            message12: localize('if signal is true then %1'),
            args0: [
                {
                    type: 'field_variable',
                    name: 'VARIABLE',
                    variable: 'bollinger_signal',
                },
            ],
            args1: [
                {
                    type: 'field_dropdown',
                    name: 'DIRECTION',
                    options: directionOptions,
                },
            ],
            args2: [
                {
                    type: 'field_dropdown',
                    name: 'BREAKOUT_RULE',
                    options: breakoutOptions,
                },
            ],
            args3: [
                {
                    type: 'field_dropdown',
                    name: 'CONDITION_MODE',
                    options: conditionModeOptions,
                },
                {
                    type: 'field_dropdown',
                    name: 'EXTRA_BREAKOUT_RULE',
                    options: breakoutOptions,
                },
            ],
            args4: [
                {
                    type: 'field_dropdown',
                    name: 'TIMEFRAME',
                    options: timeframeOptions,
                },
                {
                    type: 'field_dropdown',
                    name: 'APPLY_TO',
                    options: applyToOptions,
                },
            ],
            args5: [
                {
                    type: 'input_value',
                    name: 'PERIOD',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'DEVIATION',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'SHIFT',
                    check: 'Number',
                },
            ],
            args6: [
                {
                    type: 'input_value',
                    name: 'PULLBACK_TICKS',
                    check: 'Number',
                },
                {
                    type: 'field_dropdown',
                    name: 'ENTRY_DIRECTION',
                    options: directionOptions,
                },
                {
                    type: 'input_value',
                    name: 'RECOVERY_TRADES',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'MAX_WINS_THRESHOLD',
                    check: 'Number',
                },
            ],
            args7: [
                {
                    type: 'input_statement',
                    name: 'ON_ANALYSIS',
                },
            ],
            args8: [
                {
                    type: 'input_statement',
                    name: 'ON_BREAKOUT',
                },
            ],
            args9: [
                {
                    type: 'input_statement',
                    name: 'ON_ENTRY',
                },
            ],
            args10: [
                {
                    type: 'input_statement',
                    name: 'ON_RECOVERY',
                },
            ],
            args11: [
                {
                    type: 'input_statement',
                    name: 'ON_RESET',
                },
            ],
            args12: [
                {
                    type: 'input_statement',
                    name: 'DO',
                },
            ],
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize(
                'Calculates the custom Bollinger breakout recovery signal, stores true or false in a variable, and can run nested blocks when the signal is true.'
            ),
            category: window.Blockly.Categories.Indicators,
        });
        this.setInputsInline(false);
    },
    meta() {
        return {
            display_name: localize('CUSTOM BOLLINGER BAND'),
            description: localize(
                'Self-contained Bollinger breakout and recovery indicator with editable event sub-blocks for notifications, variables, logic, purchase, and restart actions.'
            ),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs: bollingerRequiredValueInputs,
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.custom_bollinger_breakout_statement = block => {
    // eslint-disable-next-line no-underscore-dangle
    const varName = window.Blockly.JavaScript.variableDB_.getName(
        block.getFieldValue('VARIABLE'),
        window.Blockly.Variables.CATEGORY_NAME
    );
    const configVar = `bollinger_config_${block.id.replace(/[^a-zA-Z0-9_$]/g, '_')}`;
    const eventVar = `bollinger_event_${block.id.replace(/[^a-zA-Z0-9_$]/g, '_')}`;
    const analysisCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_ANALYSIS');
    const breakoutCode = upgradeBreakoutNotificationCode(
        window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_BREAKOUT')
    );
    const entryCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_ENTRY');
    const recoveryCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_RECOVERY');
    const resetCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_RESET');
    const nestedCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'DO');

    return `var ${configVar} = ${bollingerConfigCode(block)};
${varName} = Bot.bollingerBreakoutRecoverySignal(${configVar});
var ${eventVar} = Bot.consumeBollingerBreakoutRecoveryEvent();
if (${eventVar} === 'analysis') {
${analysisCode}}
if (${eventVar} === 'breakout') {
${breakoutCode}}
if (${eventVar} === 'entry') {
${entryCode}}
if (${eventVar} === 'recovery') {
${recoveryCode}}
if (${eventVar} === 'reset') {
${resetCode}}
if (${varName}) {
${nestedCode}}\n`;
};

window.Blockly.Blocks.custom_bollinger_reset = {
    init() {
        this.jsonInit({
            message0: localize('Reset custom Bollinger cycle'),
            previousStatement: null,
            nextStatement: null,
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Clears the saved state of the custom Bollinger breakout recovery signal.'),
            category: window.Blockly.Categories.Indicators,
        });
    },
    meta() {
        return {
            display_name: localize('Reset custom Bollinger cycle'),
            description: localize('Clears the custom Bollinger signal state.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.custom_bollinger_reset = () =>
    'Bot.resetBollingerBreakoutRecovery();\n';

window.Blockly.Blocks.custom_bollinger_event_title = {
    init() {
        this.jsonInit({
            message0: localize('CUSTOM BOLLINGER BAND event title'),
            output: 'String',
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the latest editable CUSTOM BOLLINGER BAND event title for notifications.'),
            category: window.Blockly.Categories.Indicators,
        });
    },
    meta() {
        return {
            display_name: localize('CUSTOM BOLLINGER BAND event title'),
            description: localize('Use inside text or notification blocks to show the current Bollinger event title.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.custom_bollinger_event_title = () => [
    'Bot.getBollingerBreakoutRecoveryEventTitle()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.Blocks.custom_bollinger_latest_ticks = {
    init() {
        this.jsonInit({
            message0: localize('CUSTOM BOLLINGER BAND latest 20 R/F ticks'),
            output: 'String',
            colour: window.Blockly.Colours.Base.colour,
            colourSecondary: window.Blockly.Colours.Base.colourSecondary,
            colourTertiary: window.Blockly.Colours.Base.colourTertiary,
            tooltip: localize('Returns the latest 20 Rise/Fall tick directions as R and F.'),
            category: window.Blockly.Categories.Indicators,
        });
    },
    meta() {
        return {
            display_name: localize('CUSTOM BOLLINGER BAND latest 20 R/F ticks'),
            description: localize('Use inside text or notification blocks to show the live latest 20 R/F ticks.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.custom_bollinger_latest_ticks = () => [
    'Bot.getBollingerBreakoutRecoveryLatestTicks()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];
