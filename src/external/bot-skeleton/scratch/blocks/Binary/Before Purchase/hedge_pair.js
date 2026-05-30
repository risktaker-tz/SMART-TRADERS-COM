import { localize } from '@deriv-com/translations';
import { modifyContextMenu, runGroupedEvents } from '../../../utils';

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

const getBlockNodeFromXml = blockXml => {
    const dom = window.Blockly.utils.xml.textToDom(blockXml);
    return dom.nodeName === 'block' ? dom : dom.querySelector?.('block') || dom.firstElementChild || dom.firstChild;
};

const hedgeNotificationXml = {
    ON_REQUEST: `
        <block type="notify">
            <field name="NOTIFICATION_TYPE">info</field>
            <field name="NOTIFICATION_SOUND">silent</field>
            <value name="MESSAGE">
                <shadow type="text">
                    <field name="TEXT">Hedge pair: sending UNDER + OVER together</field>
                </shadow>
            </value>
        </block>`,
    ON_SUCCESS: `
        <block type="notify">
            <field name="NOTIFICATION_TYPE">success</field>
            <field name="NOTIFICATION_SOUND">silent</field>
            <value name="MESSAGE">
                <block type="hedge_pair_event_title" />
            </value>
        </block>`,
    ON_PARTIAL: `
        <block type="notify">
            <field name="NOTIFICATION_TYPE">warn</field>
            <field name="NOTIFICATION_SOUND">silent</field>
            <value name="MESSAGE">
                <block type="hedge_pair_event_title" />
            </value>
        </block>`,
    ON_ERROR: `
        <block type="notify">
            <field name="NOTIFICATION_TYPE">error</field>
            <field name="NOTIFICATION_SOUND">silent</field>
            <value name="MESSAGE">
                <block type="hedge_pair_event_title" />
            </value>
        </block>`,
};

const runsHedgeNotificationXml = {
    ON_REQUEST: `
        <block type="notify">
            <field name="NOTIFICATION_TYPE">info</field>
            <field name="NOTIFICATION_SOUND">silent</field>
            <value name="MESSAGE">
                <shadow type="text">
                    <field name="TEXT">Only Ups/Downs hedge: sending both legs together</field>
                </shadow>
            </value>
        </block>`,
    ON_SUCCESS: hedgeNotificationXml.ON_SUCCESS,
    ON_PARTIAL: hedgeNotificationXml.ON_PARTIAL,
    ON_ERROR: hedgeNotificationXml.ON_ERROR,
};

window.Blockly.Blocks.purchase_over_under_hedge = {
    init() {
        this.jsonInit({
            message0: localize('Purchase hedge pair UNDER %1 and OVER %2'),
            message1: localize('Total hedge stake, auto minimum 0.35 each leg: %1'),
            message2: localize('before hedge request %1'),
            message3: localize('when hedge pair is placed %1'),
            message4: localize('when hedge is partial %1'),
            message5: localize('when hedge is blocked or failed %1'),
            args0: [
                {
                    type: 'input_value',
                    name: 'UNDER_BARRIER',
                    check: 'Number',
                },
                {
                    type: 'input_value',
                    name: 'OVER_BARRIER',
                    check: 'Number',
                },
            ],
            args1: [
                {
                    type: 'input_value',
                    name: 'TOTAL_STAKE',
                    check: 'Number',
                },
            ],
            args2: [
                {
                    type: 'input_statement',
                    name: 'ON_REQUEST',
                },
            ],
            args3: [
                {
                    type: 'input_statement',
                    name: 'ON_SUCCESS',
                },
            ],
            args4: [
                {
                    type: 'input_statement',
                    name: 'ON_PARTIAL',
                },
            ],
            args5: [
                {
                    type: 'input_statement',
                    name: 'ON_ERROR',
                },
            ],
            previousStatement: 'Purchase',
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Places UNDER and OVER digit contracts together as one hedge pair. The total stake is split equally, and each leg uses at least 0.35.'
            ),
            category: window.Blockly.Categories.Hedging,
        });
        this.setNextStatement(false);
        this.setInputsInline(false);
        this.has_loaded_default_notifications = false;
    },
    meta() {
        return {
            display_name: localize('Purchase hedge pair'),
            description: localize(
                'Buys DIGITUNDER and DIGITOVER at the same signal moment with editable barriers and editable notifications.'
            ),
            key_words: localize('hedge, over, under, pair, digit'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    onchange(event) {
        if (
            !this.workspace ||
            this.workspace.options.readOnly ||
            window.Blockly.derivWorkspace.isFlyoutVisible ||
            this.has_loaded_default_notifications
        ) {
            return;
        }

        if (event.type !== window.Blockly.Events.BLOCK_CREATE || !event.ids?.includes(this.id)) {
            return;
        }

        this.has_loaded_default_notifications = true;
        window.setTimeout(() => this.loadDefaultNotifications(), 0);
    },
    loadDefaultNotifications() {
        if (!this.workspace || this.isDisposed?.()) {
            return;
        }

        runGroupedEvents(false, () => {
            Object.entries(hedgeNotificationXml).forEach(([inputName, blockXml]) => {
                const input = this.getInput(inputName);

                if (!input?.connection || input.connection.targetBlock()) {
                    return;
                }

                const blockNode = getBlockNodeFromXml(blockXml);
                const block = window.Blockly.Xml.domToBlock(blockNode, this.workspace);

                input.connection.connect(block.previousConnection);
                block.initSvg();
                block.renderEfficiently();
            });
        });
    },
    getRequiredValueInputs() {
        return {
            UNDER_BARRIER: null,
            OVER_BARRIER: null,
            TOTAL_STAKE: null,
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.purchase_over_under_hedge = block => {
    const underBarrier = numberCode(block, 'UNDER_BARRIER', '4');
    const overBarrier = numberCode(block, 'OVER_BARRIER', '5');
    const totalStake = numberCode(block, 'TOTAL_STAKE', 'Bot.getHedgePairDefaultStake()');
    const requestCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_REQUEST');
    const successCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_SUCCESS');
    const partialCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_PARTIAL');
    const errorCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_ERROR');
    const statusVar = `hedge_status_${block.id.replace(/[^a-zA-Z0-9_$]/g, '_')}`;

    return `Bot.highlightBlock('${block.id}');
${requestCode}
Bot.purchaseOverUnderHedge({
    underBarrier: ${underBarrier},
    overBarrier: ${overBarrier},
    totalStake: ${totalStake}
});
var ${statusVar} = Bot.getHedgePairEventStatus();
if (${statusVar} === 'success') {
${successCode}}
if (${statusVar} === 'partial') {
${partialCode}}
if (${statusVar} === 'blocked' || ${statusVar} === 'error') {
${errorCode}}
Bot.consumeHedgePairEvent();\n`;
};

window.Blockly.Blocks.purchase_only_runs_hedge = {
    init() {
        this.jsonInit({
            message0: localize('Purchase Only Ups/Only Downs hedge'),
            message1: localize('Duration ticks: %1'),
            message2: localize('Total hedge stake, auto minimum 0.35 each leg: %1'),
            message3: localize('before hedge request %1'),
            message4: localize('when hedge pair is placed %1'),
            message5: localize('when hedge is partial %1'),
            message6: localize('when hedge is blocked or failed %1'),
            args0: [],
            args1: [{ type: 'input_value', name: 'DURATION_TICKS', check: 'Number' }],
            args2: [{ type: 'input_value', name: 'TOTAL_STAKE', check: 'Number' }],
            args3: [{ type: 'input_statement', name: 'ON_REQUEST' }],
            args4: [{ type: 'input_statement', name: 'ON_SUCCESS' }],
            args5: [{ type: 'input_statement', name: 'ON_PARTIAL' }],
            args6: [{ type: 'input_statement', name: 'ON_ERROR' }],
            previousStatement: 'Purchase',
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Places Only Ups and Only Downs together as one hedge pair. Duration defaults to 2 ticks, the total stake is split equally, and each leg uses at least 0.35.'
            ),
            category: window.Blockly.Categories.Hedging,
        });
        this.setNextStatement(false);
        this.setInputsInline(false);
        this.has_loaded_default_notifications = false;
    },
    meta() {
        return {
            display_name: localize('Purchase Only Ups/Downs hedge'),
            description: localize(
                'Buys RUNHIGH and RUNLOW together at one signal moment with editable duration, stake, and notifications.'
            ),
            key_words: localize('hedge, only ups, only downs, runhigh, runlow'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    onchange(event) {
        if (
            !this.workspace ||
            this.workspace.options.readOnly ||
            window.Blockly.derivWorkspace.isFlyoutVisible ||
            this.has_loaded_default_notifications
        ) {
            return;
        }

        if (event.type !== window.Blockly.Events.BLOCK_CREATE || !event.ids?.includes(this.id)) {
            return;
        }

        this.has_loaded_default_notifications = true;
        window.setTimeout(() => this.loadDefaultNotifications(), 0);
    },
    loadDefaultNotifications() {
        if (!this.workspace || this.isDisposed?.()) return;

        runGroupedEvents(false, () => {
            Object.entries(runsHedgeNotificationXml).forEach(([inputName, blockXml]) => {
                const input = this.getInput(inputName);
                if (!input?.connection || input.connection.targetBlock()) return;

                const blockNode = getBlockNodeFromXml(blockXml);
                const block = window.Blockly.Xml.domToBlock(blockNode, this.workspace);
                input.connection.connect(block.previousConnection);
                block.initSvg();
                block.renderEfficiently();
            });
        });
    },
    getRequiredValueInputs() {
        return {
            DURATION_TICKS: null,
            TOTAL_STAKE: null,
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.purchase_only_runs_hedge = block => {
    const durationTicks = numberCode(block, 'DURATION_TICKS', '2');
    const totalStake = numberCode(block, 'TOTAL_STAKE', 'Bot.getHedgePairDefaultStake()');
    const requestCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_REQUEST');
    const successCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_SUCCESS');
    const partialCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_PARTIAL');
    const errorCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_ERROR');
    const statusVar = `runs_hedge_status_${block.id.replace(/[^a-zA-Z0-9_$]/g, '_')}`;

    return `Bot.highlightBlock('${block.id}');
${requestCode}
Bot.purchaseOnlyRunsHedge({
    durationTicks: ${durationTicks},
    totalStake: ${totalStake}
});
var ${statusVar} = Bot.getHedgePairEventStatus();
if (${statusVar} === 'success') {
${successCode}}
if (${statusVar} === 'partial') {
${partialCode}}
if (${statusVar} === 'blocked' || ${statusVar} === 'error') {
${errorCode}}
Bot.consumeHedgePairEvent();\n`;
};

window.Blockly.Blocks.purchase_digit_zone_hedge_strategy = {
    init() {
        this.jsonInit({
            message0: localize('Digit-zone hedge after last %1 digit(s) inside %2'),
            message1: localize('breakout %1 %2'),
            message2: localize('ignore when watched digits are in top %1 distribution'),
            message3: localize('buy UNDER %1 and OVER %2'),
            message4: localize('total hedge stake %1'),
            message5: localize('while monitoring %1'),
            message6: localize('when zone is armed %1'),
            message7: localize('when breakout is confirmed %1'),
            message8: localize('when breakout is ignored %1'),
            message9: localize('before hedge request %1'),
            message10: localize('when hedge pair is placed %1'),
            message11: localize('when hedge is partial %1'),
            message12: localize('when hedge is blocked or failed %1'),
            args0: [
                { type: 'input_value', name: 'COUNT', check: 'Number' },
                { type: 'input_value', name: 'WATCHED_DIGITS' },
            ],
            args1: [
                {
                    type: 'field_dropdown',
                    name: 'BREAKOUT_MODE',
                    options: [
                        [localize('any outside watched'), 'any'],
                        [localize('only into list'), 'list'],
                    ],
                },
                { type: 'input_value', name: 'BREAKOUT_DIGITS' },
            ],
            args2: [{ type: 'input_value', name: 'RANK_COUNT', check: 'Number' }],
            args3: [
                { type: 'input_value', name: 'UNDER_BARRIER', check: 'Number' },
                { type: 'input_value', name: 'OVER_BARRIER', check: 'Number' },
            ],
            args4: [{ type: 'input_value', name: 'TOTAL_STAKE', check: 'Number' }],
            args5: [{ type: 'input_statement', name: 'ON_MONITORING' }],
            args6: [{ type: 'input_statement', name: 'ON_ARMED' }],
            args7: [{ type: 'input_statement', name: 'ON_BREAKOUT' }],
            args8: [{ type: 'input_statement', name: 'ON_IGNORED' }],
            args9: [{ type: 'input_statement', name: 'ON_REQUEST' }],
            args10: [{ type: 'input_statement', name: 'ON_SUCCESS' }],
            args11: [{ type: 'input_statement', name: 'ON_PARTIAL' }],
            args12: [{ type: 'input_statement', name: 'ON_ERROR' }],
            previousStatement: 'Purchase',
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize(
                'Monitors a repeated digit zone, reports live Journal updates, filters distribution quality, then places one UNDER/OVER hedge pair on breakout.'
            ),
            category: window.Blockly.Categories.Hedging,
        });
        this.setNextStatement(false);
        this.setInputsInline(false);
    },
    meta() {
        return {
            display_name: localize('Digit-zone hedge strategy'),
            description: localize(
                'A complete editable purchase-condition block for repeated digit-zone breakout hedging.'
            ),
            key_words: localize('digit, zone, breakout, hedge, under, over'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
    getRequiredValueInputs() {
        return {
            COUNT: null,
            WATCHED_DIGITS: null,
            RANK_COUNT: null,
            UNDER_BARRIER: null,
            OVER_BARRIER: null,
            TOTAL_STAKE: null,
        };
    },
    restricted_parents: ['before_purchase'],
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.purchase_digit_zone_hedge_strategy = block => {
    const count = valueCode(block, 'COUNT', '2');
    const watchedDigits = valueCode(block, 'WATCHED_DIGITS', '[4, 5]');
    const breakoutDigits =
        block.getFieldValue('BREAKOUT_MODE') === 'list' ? valueCode(block, 'BREAKOUT_DIGITS', '[3, 6]') : '[]';
    const rankCount = valueCode(block, 'RANK_COUNT', '3');
    const underBarrier = numberCode(block, 'UNDER_BARRIER', '4');
    const overBarrier = numberCode(block, 'OVER_BARRIER', '5');
    const totalStake = numberCode(block, 'TOTAL_STAKE', '1');
    const monitoringCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_MONITORING');
    const armedCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_ARMED');
    const breakoutCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_BREAKOUT');
    const ignoredCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_IGNORED');
    const requestCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_REQUEST');
    const successCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_SUCCESS');
    const partialCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_PARTIAL');
    const errorCode = window.Blockly.JavaScript.javascriptGenerator.statementToCode(block, 'ON_ERROR');
    const id = block.id.replace(/[^a-zA-Z0-9_$]/g, '_');

    return `Bot.highlightBlock('${block.id}');
var digit_zone_ready_${id} = Bot.isDigitBreakoutFromList(${count}, ${watchedDigits}, ${breakoutDigits});
var digit_zone_event_${id} = Bot.consumeDigitZoneEvent();
if (digit_zone_event_${id} === 'monitoring') {
${monitoringCode}}
if (digit_zone_event_${id} === 'armed') {
${armedCode}}
if (digit_zone_event_${id} === 'breakout') {
${breakoutCode}}
if (digit_zone_event_${id} === 'ignored') {
${ignoredCode}}
if (digit_zone_ready_${id}) {
    if (Bot.areDigitsInDistributionRank(${watchedDigits}, ${rankCount}, 'top')) {
        Bot.notify({ className: 'journal__text--warn', message: 'Signal ignored: watched digits are in top ' + ${rankCount} + ' distribution.', sound: 'silent', block_id: '${block.id}', replace_key: 'digit-zone:rank-filter:${block.id}' });
    } else {
${requestCode}
        Bot.purchaseOverUnderHedge({
            underBarrier: ${underBarrier},
            overBarrier: ${overBarrier},
            totalStake: ${totalStake}
        });
        var hedge_status_${id} = Bot.getHedgePairEventStatus();
        if (hedge_status_${id} === 'success') {
${successCode}        }
        if (hedge_status_${id} === 'partial') {
${partialCode}        }
        if (hedge_status_${id} === 'blocked' || hedge_status_${id} === 'error') {
${errorCode}        }
        Bot.consumeHedgePairEvent();
    }
}\n`;
};

window.Blockly.Blocks.hedge_pair_event_title = {
    init() {
        this.jsonInit({
            message0: localize('hedge pair event title'),
            output: 'String',
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Returns the latest hedge pair event title for custom notifications.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge pair event title'),
            description: localize('Use inside notification or text blocks to show the current hedge pair event title.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_pair_event_title = () => [
    'Bot.getHedgePairEventTitle()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];

window.Blockly.Blocks.hedge_pair_event_details = {
    init() {
        this.jsonInit({
            message0: localize('hedge pair event details'),
            output: 'String',
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Returns the latest hedge pair event details for custom notifications.'),
            category: window.Blockly.Categories.Hedging,
        });
    },
    meta() {
        return {
            display_name: localize('Hedge pair event details'),
            description: localize('Use inside notification or text blocks to show hedge leg and failure details.'),
        };
    },
    customContextMenu(menu) {
        modifyContextMenu(menu);
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.hedge_pair_event_details = () => [
    'Bot.getHedgePairEventDetails()',
    window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC,
];
