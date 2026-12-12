import * as Blockly from 'blockly';

jest.mock('../../utils', () => ({ modifyContextMenu: jest.fn() }));

let workspace;
let block;
let serialize;

beforeAll(async () => {
    window.Blockly = Blockly;
    window.Blockly.JavaScript = { javascriptGenerator: { forBlock: {} } };
    window.Blockly.Colours = { Special1: { colour: '#ff444f' } };
    window.Blockly.Categories = { Trade_Definition: 'Trade Definition' };
    ({ serializeNormalEntryTrigger: serialize } = await import('../blocks/Binary/Trade Definition/trade_definition_entry_trigger'));
});

const drainRankUpdates = () => {
    // A bounded deterministic check detects reciprocal scheduling without
    // allowing the unfixed implementation to create an endless test run.
    for (let batch = 0; batch < 8 && jest.getTimerCount(); batch++) {
        jest.runOnlyPendingTimers();
    }
    expect(jest.getTimerCount()).toBe(0);
};

beforeEach(() => {
    jest.useFakeTimers();
    Blockly.Events.disable();
    workspace = new Blockly.Workspace();
    block = workspace.newBlock('trade_definition_entry_trigger');
});

afterEach(() => {
    workspace.dispose();
    jest.clearAllTimers();
    Blockly.Events.enable();
    jest.useRealTimers();
});

it('settles rank synchronization even when the entry trigger is disabled', () => {
    drainRankUpdates();
    expect(block.getFieldValue('MODE')).toBe('none');
    expect(block.getFieldValue('RANK_TARGET')).toBe('most_1');
    expect(serialize(block)).toMatchObject({ mode: 'none', order: 'most', rank: 1 });
});

it('preserves legacy rank edits without creating reciprocal timer chains', () => {
    drainRankUpdates();
    block.setFieldValue('distribution_rank', 'MODE');
    block.setFieldValue('least', 'RANK_ORDER');
    block.setFieldValue(7, 'RANK_INDEX');
    drainRankUpdates();
    expect(block.getFieldValue('RANK_TARGET')).toBe('least_7');
    expect(serialize(block)).toMatchObject({ mode: 'distribution_rank', order: 'least', rank: 7 });
});

it('preserves current rank edits and hidden legacy values without timer churn', () => {
    drainRankUpdates();
    block.setFieldValue('distribution_rank', 'MODE');
    block.setFieldValue('least_10', 'RANK_TARGET');
    drainRankUpdates();
    expect(block.getFieldValue('RANK_ORDER')).toBe('least');
    expect(Number(block.getFieldValue('RANK_INDEX'))).toBe(10);
    expect(serialize(block)).toMatchObject({ mode: 'distribution_rank', order: 'least', rank: 10 });
    const saved = Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace));
    block.setFieldValue('least_10', 'RANK_TARGET');
    drainRankUpdates();
    expect(Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(workspace))).toBe(saved);
});

it('hydrates a saved custom rank and entry settings without leaving recurring callbacks', () => {
    workspace.clear();
    Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(`<xml>
        <block type="trade_definition_entry_trigger" id="saved-rank">
            <field name="MODE">distribution_rank</field>
            <field name="RANK_TARGET">least_7</field>
            <field name="RANK_ORDER">least</field>
            <field name="RANK_INDEX">7</field>
            <field name="CHECK_EACH_TRADE">FALSE</field>
        </block>
    </xml>`), workspace);
    block = workspace.getBlockById('saved-rank');
    drainRankUpdates();
    expect(serialize(block)).toMatchObject({
        mode: 'distribution_rank', order: 'least', rank: 7, checkEachTrade: false,
    });
});
