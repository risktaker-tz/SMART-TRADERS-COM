import { getCurrencyDisplayCode } from '@/components/shared';
import { localize } from '@deriv-com/translations';
import { DURATIONS } from '../../../../../../components/shared/utils/common-data';
import { config } from '../../../../constants/config';
import { excludeOptionFromContextMenu, modifyContextMenu, runIrreversibleEvents, setCurrency } from '../../../utils';

const stableDurationOptions = () => DURATIONS.map(duration => [localize(duration.display), duration.unit]);

window.Blockly.Blocks.trade_definition_stable_tradeoptions = {
    durations: DURATIONS,
    init() {
        this.jsonInit(this.definition());
        this.setInputsInline(true);
        this.setNextStatement(false);
    },
    definition() {
        return {
            message0: localize('Stable duration: {{ duration_unit }} {{ duration_value }}', {
                duration_unit: '%1',
                duration_value: '%2',
            }),
            message1: `${localize('Stable stake')}: %1 %2 %3`,
            args0: [
                {
                    type: 'field_dropdown',
                    name: 'DURATIONTYPE_LIST',
                    options: stableDurationOptions(),
                },
                {
                    type: 'input_value',
                    name: 'DURATION',
                    check: 'Number',
                },
            ],
            args1: [
                {
                    type: 'field_label',
                    name: 'CURRENCY_LIST',
                    text: getCurrencyDisplayCode(config().lists.CURRENCY[0]),
                },
                {
                    type: 'input_value',
                    name: 'AMOUNT',
                    check: 'Number',
                },
                {
                    type: 'field_label',
                    name: 'AMOUNT_LIMITS',
                    text: '',
                },
            ],
            colour: window.Blockly.Colours.Special1.colour,
            colourSecondary: window.Blockly.Colours.Special1.colourSecondary,
            colourTertiary: window.Blockly.Colours.Special1.colourTertiary,
            previousStatement: null,
            nextStatement: null,
            tooltip: localize('Define duration and stake without automatic market-change resets.'),
            category: window.Blockly.Categories.Advanced_Market,
        };
    },
    meta() {
        return {
            display_name: localize('Stable trade options'),
            description: localize(
                'Define duration and stake that stay fixed when the market, refresh, or trade type changes.'
            ),
            key_words: localize('stable, trade options, duration, stake, seconds, ticks'),
        };
    },
    customContextMenu(menu) {
        const menu_items = [localize('Enable Block'), localize('Disable Block')];
        excludeOptionFromContextMenu(menu, menu_items);
        modifyContextMenu(menu);
    },
    onchange(event) {
        if (event.type === 'change') {
            const selected_block = this.workspace.getBlockById(event.blockId);
            selected_block?.parentBlock_?.inputList
                .filter(item => ['DURATION', 'AMOUNT'].includes(item.name))
                .forEach(input => {
                    const input_target = input.connection.targetBlock();
                    const value = input_target?.getFieldValue('NUM')?.toString();
                    if (value?.startsWith('0')) {
                        const new_value = value.includes('.') ? parseFloat(`${value}`) : parseInt(`${value}`);
                        input_target.setFieldValue(new_value.toString(), 'NUM');
                    }
                });
        }

        if (!this.workspace || this.workspace.isDragging() || window.Blockly.derivWorkspace.isFlyoutVisible) {
            return;
        }

        this.durations = DURATIONS;
        this.selected_duration = this.getFieldValue('DURATIONTYPE_LIST');

        const trade_definition_block = this.workspace
            .getAllBlocks(true)
            .find(block => block.type === 'trade_definition');
        const market_block = trade_definition_block?.getChildByType('trade_definition_market');
        const trade_type_block = trade_definition_block?.getChildByType('trade_definition_tradetype');

        this.selected_market = market_block?.getFieldValue('MARKET_LIST');
        this.selected_trade_type = trade_type_block?.getFieldValue('TRADETYPE_LIST');

        if (
            (event.type === window.Blockly.Events.BLOCK_CREATE && event.ids.includes(this.id)) ||
            (event.type === window.Blockly.Events.BLOCK_DRAG && !event.isStart && event.blockId === this.id)
        ) {
            setCurrency(this);
            this.updateAmountLimits?.();
        }
    },
    createPredictionInput: window.Blockly.Blocks.trade_definition_tradeoptions.createPredictionInput,
    createBarrierInputs: window.Blockly.Blocks.trade_definition_tradeoptions.createBarrierInputs,
    updateAmountLimits: window.Blockly.Blocks.trade_definition_tradeoptions.updateAmountLimits,
    enforceSingleBarrierType: window.Blockly.Blocks.trade_definition_tradeoptions.enforceSingleBarrierType,
    domToMutation: window.Blockly.Blocks.trade_definition_tradeoptions.domToMutation,
    mutationToDom: window.Blockly.Blocks.trade_definition_tradeoptions.mutationToDom,
    restricted_parents: ['trade_definition'],
    getRequiredValueInputs() {
        return {
            AMOUNT: input => {
                const input_number = Number(input);
                const max_payout = this.amount_limits?.max_payout;
                const min_stake = this.amount_limits?.min_stake;
                if (min_stake && input_number < min_stake) {
                    this.error_message = localize("Please enter a stake amount that's at least {{min_stake}}.", {
                        min_stake,
                    });
                    return input_number < min_stake;
                }
                if (max_payout && input_number > max_payout) {
                    this.error_message = localize("Please enter a payout amount that's lower than {{max_payout}}.", {
                        max_payout,
                    });
                    return input_number > max_payout;
                }
                this.error_message = localize('Amount must be a positive number.');
                return !isNaN(input_number) && input_number <= 0;
            },
            DURATION: input => {
                const input_number = Number(input);
                const duration = DURATIONS.find(d => d.unit === this.getFieldValue('DURATIONTYPE_LIST'));

                if (isNaN(input_number) || !duration) {
                    this.error_message = localize('Duration must be a positive number.');
                    return true;
                }

                const { min, max } = duration;
                const is_valid_duration = input_number >= min && input_number <= max;

                this.error_message =
                    min === max
                        ? localize('Duration value is not allowed. To run the bot, please enter {{min}}.', { min })
                        : localize(
                              'Duration value is not allowed. To run the bot, please enter a value between {{min}} to {{max}}.',
                              { min, max }
                          );

                return !is_valid_duration;
            },
        };
    },
};

window.Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_stable_tradeoptions =
    window.Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_tradeoptions;
