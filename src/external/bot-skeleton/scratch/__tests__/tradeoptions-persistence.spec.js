import * as Blockly from 'blockly';
import 'blockly/blocks';
import { verifyRestoredFields } from '../../utils/strategy-integrity';
import ApiHelpers from '../../services/api/api-helpers';

jest.mock('@/components/shared', () => ({ getCurrencyDisplayCode: value => value, getDecimalPlaces: () => 2 }));
jest.mock('../../services/api/observables/connection-status-stream', () => ({ isAuthorizing$: {} }));
jest.mock('../../constants/config', () => ({ config: () => ({ lists: { CURRENCY: ['USD'] }, BARRIER_TYPES: [['Relative', '+'], ['Absolute', '']], opposites: { CALLPUT: [{ CALL: 'Rise' }, { PUT: 'Fall' }], OVERUNDER: [{ DIGITOVER: 'Over' }, { DIGITUNDER: 'Under' }] } }) }));
jest.mock('../../services/api/api-helpers', () => ({ instance: {} }));
jest.mock('../dbot-store', () => ({}));
jest.mock('../utils', () => ({
    runIrreversibleEvents: fn => fn(),
    runGroupedEvents: (_undo, fn) => fn(),
}));
jest.mock('../blocks/images', () => ({ minusIconDark: 'fixture-image', plusIconDark: 'fixture-image' }));
jest.mock('../blocks/Binary/Trade Definition/trade_definition_entry_trigger', () => ({ serializeNormalEntryTrigger: () => ({}) }));
jest.mock('../blocks/Binary/Trade Definition/trade_definition_strategy_builder', () => ({
    ensureDefaultStrategyTree: jest.fn(),
    serializeStrategyPaths: jest.fn(() => []),
}));

let productionOnChange;
beforeAll(() => {
    window.Blockly = Blockly;
    Blockly.JavaScript = { javascriptGenerator: { forBlock: {} } };
    jest.isolateModules(() => require('../blocks/Binary/Trade Definition/trade_definition_tradeoptions'));
    // Keep real Blockly XML deserialization and the production mutator. UI-only
    // rendering is replaced because these are headless workspaces.
    const definition = Blockly.Blocks.trade_definition_tradeoptions;
    productionOnChange = definition.onchange;
    jest.isolateModules(() => require('../blocks/Binary/Trade Definition/trade_definition_market'));
    definition.init = function () {
        this.appendValueInput('DURATION');
        this.appendValueInput('AMOUNT');
    };
    definition.onchange = () => {};
    Blockly.inputs.Input.prototype.setVisible = function (visible) {
        this.visible_ = visible;
        return [];
    };
    Blockly.FieldDropdown.prototype.updateOptions = function (values, options = {}) {
        this.menuGenerator_ = values;
        this.setValue(options.default_value ?? this.getValue() ?? values[0][1]);
    };
});

it('treats delayed market-list refreshes as hydration, preserving restored trade values', () => {
    const options = {
        id: 'options',
        getFieldValue: () => 't',
        updateBarrierInputs: jest.fn(), updateDurationInput: jest.fn(), updatePredictionInput: jest.fn(),
        updateAmountLimits: jest.fn(), enforceSingleBarrierType: jest.fn(),
    };
    const market = { getFieldValue: name => name === 'SYMBOL_LIST' ? 'R_50' : 'synthetic_index' };
    const tradeType = { getFieldValue: () => 'overunder' };
    options.workspace = {
        isDragging: () => false,
        getBlockById: () => null,
        getAllBlocks: () => [{ type: 'trade_definition', getChildByType: type => type === 'trade_definition_market' ? market : tradeType }],
    };
    Blockly.derivWorkspace = { isFlyoutVisible: false };
    const fields = Object.fromEntries(['MARKET_LIST', 'SUBMARKET_LIST', 'SYMBOL_LIST'].map(name => [name, {
        getValue: () => market.getFieldValue(name),
        updateOptions: (_values, settings) => productionOnChange.call(options, {
            type: Blockly.Events.BLOCK_CHANGE, blockId: 'market', name, group: settings.event_group,
        }),
    }]));
    ApiHelpers.instance.active_symbols = {
        getMarketDropdownOptions: () => [['Synthetic', 'synthetic_index']],
        getSubmarketDropdownOptions: () => [['Continuous', 'random_index']],
        getSymbolDropdownOptions: () => [['Volatility 50', 'R_50']],
        getSymbolDropdownOptionMeta: () => ({}),
    };
    Blockly.Blocks.trade_definition_market.refreshMarketDropdowns.call({ getField: name => fields[name] });
    expect(options.updatePredictionInput).not.toHaveBeenCalledWith(true);
    expect(options.updateDurationInput).not.toHaveBeenCalledWith(true, true);
    expect(options.updateBarrierInputs).not.toHaveBeenCalledWith(true, true);
    // An actual user-selected symbol must retain the existing default-update behavior.
    productionOnChange.call(options, { type: Blockly.Events.BLOCK_CHANGE, blockId: 'market', name: 'SYMBOL_LIST' });
    expect(options.updatePredictionInput).toHaveBeenCalledWith(true);
});

it('round-trips production custom hedge legs and chained entry settings without a digit prediction input', () => {
    const workspace = new Blockly.Workspace();
    const reopened = new Blockly.Workspace();
    const xml = Blockly.utils.xml.textToDom('<xml><block type="trade_definition_tradeoptions" id="options"><mutation has_prediction="false" has_first_barrier="false" has_second_barrier="false" prediction_mode="hedging" hedge_mode="custom" custom_hedge_legs="3" hedge_entry_conditions="2"/><field name="PREDICTION_MODE">hedging</field><field name="HEDGE_MODE">custom</field><field name="HEDGE_LEG_A_PREDICTION">3</field><field name="HEDGE_LEG_A_MM_VALUE">2.75</field><field name="HEDGE_LEG_2_PREDICTION">7</field><field name="HEDGE_LEG_2_MM_VALUE">4.25</field><field name="HEDGE_ENTRY_EXTRA_1_COUNT">5</field><field name="HEDGE_CHECK_CONDITIONS_EACH_TRADE">FALSE</field><field name="HEDGE_AUTO_MARKET_GROUP_CRASH_BOOM">FALSE</field></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(xml, workspace);
        verifyRestoredFields(xml, workspace);
        const saved = Blockly.Xml.workspaceToDom(workspace);
        Blockly.Xml.domToWorkspace(saved, reopened);
        verifyRestoredFields(saved, reopened);
        expect(reopened.getBlockById('options').getFieldValue('HEDGE_LEG_2_MM_VALUE')).toBe(4.25);
        expect(reopened.getBlockById('options').customHedgeLegCount_).toBe(3);
        expect(reopened.getBlockById('options').predictionHedgeConditionCount_).toBe(2);
    } finally {
        workspace.dispose();
        reopened.dispose();
    }
});

it('hydrates Advanced fields before restoring a no-prediction Rise/Fall strategy', () => {
    const workspace = new Blockly.Workspace();
    const xml = Blockly.utils.xml.textToDom('<xml><block type="trade_definition_tradeoptions"><mutation has_prediction="false" has_first_barrier="false" has_second_barrier="false" prediction_mode="synchronized" hedge_mode="standard"/><field name="PREDICTION_MODE">synchronized</field><field name="SYNCHRONIZED_ENTRY_CUSTOM_SECONDS">47</field></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(xml, workspace);
        const block = workspace.getAllBlocks()[0];
        expect(block.getFieldValue('PREDICTION_MODE')).toBe('synchronized');
        expect(block.getFieldValue('SYNCHRONIZED_ENTRY_CUSTOM_SECONDS')).toBe(47);
        const saved = Blockly.Xml.workspaceToDom(workspace);
        const reopened = new Blockly.Workspace();
        try {
            Blockly.Xml.domToWorkspace(saved, reopened);
            expect(reopened.getAllBlocks()[0].getFieldValue('SYNCHRONIZED_ENTRY_CUSTOM_SECONDS')).toBe(47);
        } finally { reopened.dispose(); }
    } finally { workspace.dispose(); }
});

it('keeps duration-list hydration events from resetting saved duration and barriers', async () => {
    ApiHelpers.instance.contracts_for = { getDurations: () => Promise.resolve([{ display: 'Ticks', unit: 't', min: 1 }]) };
    const dropdown = { getValue: () => 't', updateOptions: jest.fn() };
    const options = {
        workspace: {}, selected_symbol: 'R_50', selected_trade_type: 'overunder',
        getField: () => dropdown, getInput: () => null,
    };
    Blockly.Blocks.trade_definition_tradeoptions.updateDurationInput.call(options, false, false);
    await Promise.resolve();
    expect(dropdown.updateOptions).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({
        default_value: 't', event_group: expect.stringMatching(/^dbot-load/),
    }));
});

it('ignores a prediction-range response for a market that is no longer selected', async () => {
    let resolve;
    ApiHelpers.instance.contracts_for = { getPredictionRange: () => new Promise(done => { resolve = done; }) };
    const options = {
        workspace: {}, selected_symbol: 'R_50', selected_trade_type: 'overunder',
        createPredictionInput: jest.fn(), getInput: () => null,
    };
    Blockly.Blocks.trade_definition_tradeoptions.updatePredictionInput.call(options, true);
    options.selected_symbol = 'R_100';
    resolve([0, 9]);
    await Promise.resolve();
    expect(options.createPredictionInput).not.toHaveBeenCalled();
});

it('ignores older duration responses and retains the latest broker metadata', async () => {
    const replies = [];
    ApiHelpers.instance.contracts_for = { getDurations: () => new Promise(resolve => replies.push(resolve)) };
    const dropdown = { getValue: () => 't', updateOptions: jest.fn() };
    const options = {
        workspace: {}, selected_symbol: 'R_50', selected_trade_type: 'overunder',
        getField: () => dropdown, getInput: () => null,
    };
    const update = Blockly.Blocks.trade_definition_tradeoptions.updateDurationInput;
    update.call(options, false, false);
    update.call(options, false, false);
    const latest = [{ display: 'Ticks', unit: 't', min: 5 }];
    replies[1](latest);
    await Promise.resolve();
    replies[0]([{ display: 'Ticks', unit: 't', min: 1 }]);
    await Promise.resolve();
    expect(options.durations).toBe(latest);
    expect(dropdown.updateOptions).toHaveBeenCalledTimes(1);
});

it('ignores barrier responses after the requesting strategy has changed', async () => {
    let resolve;
    ApiHelpers.instance.contracts_for = { getBarriers: () => new Promise(done => { resolve = done; }) };
    const options = {
        workspace: { current_strategy_id: 'first' }, selected_symbol: 'R_50', selected_trade_type: 'callput',
        selected_duration: 't', selected_barrier_types: [], createBarrierInputs: jest.fn(),
    };
    Blockly.Blocks.trade_definition_tradeoptions.updateBarrierInputs.call(options, false, false);
    options.workspace.current_strategy_id = 'second';
    resolve({ values: [] });
    await Promise.resolve();
    expect(options.createBarrierInputs).not.toHaveBeenCalled();
});

it('removes market readiness listeners and timers when an editor or preview block is disposed', () => {
    jest.useFakeTimers();
    Blockly.Colours = { Special1: { colour: '#eeeeee', colourSecondary: '#ffffff', colourTertiary: '#777777' } };
    const remove = jest.spyOn(window, 'removeEventListener');
    const originalDispose = jest.fn();
    const block = {
        workspace: {}, jsonInit: jest.fn(), setMovable: jest.fn(), setDeletable: jest.fn(),
        refreshMarketDropdowns: jest.fn(), dispose: originalDispose,
    };
    try {
        Blockly.Blocks.trade_definition_market.init.call(block);
        block.dispose();
        expect(originalDispose).toHaveBeenCalledTimes(1);
        expect(remove).toHaveBeenCalledWith('bot.active_symbols.ready', block.refresh_market_dropdowns);
        expect(jest.getTimerCount()).toBe(0);
        window.dispatchEvent(new Event('bot.active_symbols.ready'));
        expect(block.refreshMarketDropdowns).not.toHaveBeenCalled();
    } finally {
        window.removeEventListener('bot.active_symbols.ready', block.refresh_market_dropdowns);
        remove.mockRestore(); jest.clearAllTimers(); jest.useRealTimers();
    }
});

it('restores the real structured strategy graph without adding a default path or changing recovery actions', () => {
    jest.useFakeTimers();
    const helpers = jest.requireActual('../blocks/Binary/Trade Definition/trade_definition_strategy_builder');
    const mocked = require('../blocks/Binary/Trade Definition/trade_definition_strategy_builder');
    mocked.ensureDefaultStrategyTree.mockImplementation(helpers.ensureDefaultStrategyTree);
    Blockly.Block.prototype.initSvg = () => {};
    Blockly.Block.prototype.renderEfficiently = () => {};
    const workspace = new Blockly.Workspace();
    const reopened = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom(`<xml><block type="trade_definition_tradeoptions" id="options">
      <mutation has_prediction="false" has_first_barrier="false" has_second_barrier="false" prediction_mode="strategy_builder" hedge_mode="standard"/>
      <field name="PREDICTION_MODE">strategy_builder</field>
      <statement name="DEFAULT_STRATEGY_PATHS"><block type="default_bot_strategy_path" id="path">
        <field name="CHAIN_MODE">custom</field>
        <statement name="CONDITIONS"><block type="default_bot_strategy_condition" id="condition">
          <field name="SOURCE">moves</field><field name="LOOKBACK">7</field><field name="MOVEMENT">fall</field>
        </block></statement>
        <statement name="ACTIONS"><block type="default_bot_strategy_action" id="primary">
          <field name="CONTRACT">DIGITOVER</field><field name="PREDICTION_VALUE">4</field>
          <field name="ON_LOSS_ROUTE">stay</field>
          <next><block type="default_bot_strategy_action" id="recovery">
            <field name="CONTRACT">DIGITUNDER</field><field name="PREDICTION_VALUE">6</field>
            <field name="ACTIVATE_AFTER_ACTION">1</field><field name="ACTIVATE_ON_RESULT">loss</field>
            <field name="ACTIVATE_ON_COUNT">2</field><field name="ACTION_EXECUTION_MODE">conditional</field>
          </block></next>
        </block></statement>
      </block></statement>
    </block></xml>`);
    Blockly.Events.disable();
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        jest.runOnlyPendingTimers();
        verifyRestoredFields(source, workspace);
        expect(workspace.getAllBlocks(false)).toHaveLength(5);
        const saved = Blockly.Xml.workspaceToDom(workspace);
        Blockly.Xml.domToWorkspace(saved, reopened);
        jest.runOnlyPendingTimers();
        verifyRestoredFields(saved, reopened);
        expect(reopened.getAllBlocks(false)).toHaveLength(5);
        expect(reopened.getBlockById('condition').getFieldValue('LOOKBACK')).toBe(7);
        expect(reopened.getBlockById('primary').getFieldValue('PREDICTION_VALUE')).toBe(4);
        expect(reopened.getBlockById('recovery').getFieldValue('PREDICTION_VALUE')).toBe(6);
        expect(reopened.getBlockById('recovery').getFieldValue('ACTIVATE_ON_COUNT')).toBe(2);
    } finally {
        workspace.dispose(); reopened.dispose(); Blockly.Events.enable();
        mocked.ensureDefaultStrategyTree.mockReset();
        jest.clearAllTimers(); jest.useRealTimers();
    }
});
