import { localize } from '@deriv-com/translations';
import { modifyContextMenu, runGroupedEvents } from '../../../utils';

const numberCode = (block, inputName, fallback) =>
    window.Blockly.JavaScript.javascriptGenerator.valueToCode(
        block,
        inputName,
        window.Blockly.JavaScript.javascriptGenerator.ORDER_ATOMIC
    ) || fallback;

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

window.Blockly.Blocks.purchase_over_under_hedge = {
    init() {
        this.jsonInit({
            message0: localize('Purchase hedge pair UNDER %1 and OVER %2'),
            message1: localize('Total hedge stake: %1'),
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
                'Places UNDER and OVER digit contracts together as one hedge pair. The total stake is split equally between both legs.'
            ),
            category: window.Blockly.Categories.Before_Purchase,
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

                const blockNode = window.Blockly.utils.xml.textToDom(blockXml).firstChild;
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

window.Blockly.Blocks.hedge_pair_event_title = {
    init() {
        this.jsonInit({
            message0: localize('hedge pair event title'),
            output: 'String',
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            tooltip: localize('Returns the latest hedge pair event title for custom notifications.'),
            category: window.Blockly.Categories.Before_Purchase,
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
            category: window.Blockly.Categories.Before_Purchase,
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
