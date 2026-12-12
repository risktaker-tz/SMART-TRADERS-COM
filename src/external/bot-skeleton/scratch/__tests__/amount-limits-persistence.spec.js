import * as Blockly from 'blockly';
import ApiHelpers from '../../services/api/api-helpers';
import 'blockly/blocks';

jest.mock('@/components/shared', () => ({ getCurrencyDisplayCode: value => value, getDecimalPlaces: () => 2 }));
jest.mock('../../services/api/observables/connection-status-stream', () => ({ isAuthorizing$: { getValue: () => false } }));
jest.mock('../../services/api/api-helpers', () => ({ instance: {} }));
jest.mock('../dbot-store', () => ({ instance: { client: { currency: 'USD' } } }));
jest.mock('../utils', () => ({ runIrreversibleEvents: fn => fn() }));
jest.mock('../blocks/images', () => ({}));
jest.mock('../blocks/Binary/Trade Definition/trade_definition_entry_trigger', () => ({}));
jest.mock('../blocks/Binary/Trade Definition/trade_definition_strategy_builder', () => ({}));
jest.mock('../../deriv-default/backend-error-messages', () => ({}));

const definitions = {};
beforeAll(async () => {
    window.Blockly = Blockly;
    window.Blockly.JavaScript = { javascriptGenerator: { forBlock: {} } };
    await import('../blocks/Binary/Trade Definition/trade_definition_tradeoptions');
    definitions.advanced = Blockly.Blocks.trade_definition_tradeoptions;
    (await import('../../deriv-default/blocks/Binary/Trade Definition/trade_definition_tradeoptions')).default();
    definitions.deriv_default = Blockly.Blocks.trade_definition_tradeoptions;
}, 60_000);

describe.each(['advanced', 'deriv_default'])('%s amount limit metadata', mode => {
    let workspace;
    let block;
    let amount;
    let resolveLimits;
    beforeEach(() => {
        Blockly.Events.disable();
        // Use real fields, input connections and child order; invoke the actual
        // production limit handler, independent of SVG and other metadata calls.
        Blockly.Blocks.amount_limits_fixture = {
            init() {
                this.appendValueInput('DURATION');
                this.appendValueInput('AMOUNT').appendField(new Blockly.FieldLabel('USD'), 'CURRENCY_LIST');
                this.appendDummyInput().appendField(new Blockly.FieldLabel(''), 'AMOUNT_LIMITS');
            },
        };
        workspace = new Blockly.Workspace();
        workspace.current_strategy_id = 'saved-strategy';
        workspace.strategy_is_loading = true;
        block = workspace.newBlock('amount_limits_fixture');
        for (const [input, value] of [['DURATION', '5'], ['AMOUNT', '2.75']]) {
            const child = workspace.newBlock('math_number');
            child.setFieldValue(value, 'NUM');
            child.outputConnection.connect(block.getInput(input).connection);
        }
        amount = block.getInputTargetBlock('AMOUNT');
        block.selected_trade_type = 'risefall';
        block.selected_symbol = 'R_50';
        block.selected_market = 'synthetic_index';
        ApiHelpers.instance.account_limits = {
            getStakePayoutLimits: () => new Promise(resolve => { resolveLimits = resolve; }),
        };
    });
    afterEach(() => {
        workspace.dispose();
        Blockly.Events.enable();
        delete Blockly.Blocks.amount_limits_fixture;
    });

    it.each(['2.75', '0.1', '0'])('preserves configured stake %s when limits arrive during hydration', async stake => {
        amount.setFieldValue(stake, 'NUM');
        definitions[mode].updateAmountLimits.call(block);
        resolveLimits({ min_stake: 0.35, max_payout: 50000 });
        await Promise.resolve();
        expect(amount.getFieldValue('NUM')).toBe(Number(stake));
        expect(block.amount_limits).toEqual({ min_stake: 0.35, max_payout: 50000 });
        expect(block.getFieldValue('AMOUNT_LIMITS')).not.toBe('');
    });

    it('preserves a stake edited while its limit request was pending', async () => {
        definitions[mode].updateAmountLimits.call(block);
        amount.setFieldValue('7.25', 'NUM');
        workspace.strategy_is_loading = false;
        resolveLimits({ min_stake: 0.35, max_payout: 50000 });
        await Promise.resolve();
        expect(amount.getFieldValue('NUM')).toBe(7.25);
    });
});
