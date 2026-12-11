/* global globalThis */
import * as Blockly from 'blockly';
import fs from 'fs';
import path from 'path';
import { config } from '../../constants/config';
import { validateWorkspaceDropdowns } from '../../utils/strategy-dropdowns';
import BlockConversion from '../backward-compatibility';

jest.mock('../../services/api/api-helpers', () => ({}));
jest.mock('../../utils', () => ({ convertStrategyToIsDbot: xml => xml }));
jest.mock('../utils', () => ({ runInvisibleEvents: operation => {
    globalThis.window.Blockly.Events.disable();
    try { return operation(); } finally { globalThis.window.Blockly.Events.enable(); }
} }));

beforeAll(async () => {
    window.Blockly = Blockly;
    await import('../hooks/field');
    Blockly.Blocks.trade_type_selection_fixture = { init() {
        this.appendDummyInput().appendField(new Blockly.FieldDropdown([['', '']]), 'TRADETYPE_LIST');
    } };
});

it('starts Advanced with the supported Rise/Fall identifier without changing the template structure', () => {
    const source = fs.readFileSync(path.join(__dirname, '../xml/main.xml'), 'utf8');
    const xml = Blockly.utils.xml.textToDom(source);
    const category = xml.querySelector('field[name="TRADETYPECAT_LIST"]').textContent;
    const tradeType = xml.querySelector('field[name="TRADETYPE_LIST"]').textContent;
    expect(category).toBe('callput');
    expect(config().TRADE_TYPE_CATEGORIES[category]).toContain(tradeType);
    expect(tradeType).toBe('callput');
});

it.each([['risefall', 'callput'], ['risefallequals', 'callputequal']])(
    'converts the documented legacy XML selection %s to %s before dropdown hydration', (saved, current) => {
        const xml = Blockly.utils.xml.textToDom(`<xml is_dbot="true"><block type="trade_definition_tradetype" id="preserve" x="17" y="29"><field name="TRADETYPECAT_LIST">callput</field><field name="TRADETYPE_LIST">${saved}</field><comment>keep me</comment></block></xml>`);
        const converter = Object.create(BlockConversion.prototype);
        const result = converter.convertStrategy(xml);
        expect(result.querySelector('field[name="TRADETYPE_LIST"]').textContent).toBe(current);
        expect(result.querySelector('block').getAttribute('id')).toBe('preserve');
        expect(result.querySelector('block').getAttribute('x')).toBe('17');
        expect(result.querySelector('comment').textContent).toBe('keep me');
        expect(Blockly.Events.isEnabled()).toBe(true);
    }
);

it.each(Object.values(config().TRADE_TYPE_CATEGORIES).flat())(
    'preserves the current trade-type identifier %s during compatibility conversion', tradeType => {
        const xml = Blockly.utils.xml.textToDom(`<xml is_dbot="true"><block type="trade_definition_tradetype"><field name="TRADETYPE_LIST">${tradeType}</field></block></xml>`);
        const before = Blockly.Xml.domToText(xml);
        expect(Blockly.Xml.domToText(Object.create(BlockConversion.prototype).convertStrategy(xml))).toBe(before);
    }
);

it.each(Object.entries(config().TRADE_TYPE_CATEGORIES).flatMap(([category, types]) =>
    types.map(tradeType => [category, tradeType]))) (
    'retains supported %s / %s through dropdown hydration and authorization validation', (category, tradeType) => {
        const workspace = new Blockly.Workspace();
        try {
            const block = workspace.newBlock('trade_type_selection_fixture');
            block.setWarningText = jest.fn();
            const field = block.getField('TRADETYPE_LIST');
            const choices = config().TRADE_TYPE_CATEGORIES[category].map(value => [value, value]);
            field.updateOptions(choices, { default_value: tradeType, event_group: 'dbot-load-trade-types' });
            expect(field.getValue()).toBe(tradeType);
            expect(field.__strategyUnavailableValue).toBeUndefined();
            expect(() => validateWorkspaceDropdowns(workspace)).not.toThrow();
            expect(block.setWarningText).toHaveBeenLastCalledWith(null, 'strategy-dropdown-TRADETYPE_LIST');
        } finally { workspace.dispose(); }
    }
);

it('keeps a different open dropdown available while options refresh', () => {
    const workspace = new Blockly.Workspace();
    const originalBlockly = window.Blockly;
    try {
        const openField = workspace.newBlock('trade_type_selection_fixture').getField('TRADETYPE_LIST');
        const refreshedField = workspace.newBlock('trade_type_selection_fixture').getField('TRADETYPE_LIST');
        let owner = openField;
        const hideIfOwner = jest.fn(field => {
            if (owner === field) owner = null;
        });
        window.Blockly = { ...originalBlockly, DropDownDiv: { hideIfOwner } };

        refreshedField.updateOptions([['Rise/Fall', 'callput']], { default_value: 'callput' });
        expect(hideIfOwner).toHaveBeenCalledWith(refreshedField, true);
        expect(owner).toBe(openField);
        expect(refreshedField.getValue()).toBe('callput');

        openField.updateOptions([['Rise/Fall', 'callput']], { default_value: 'callput' });
        expect(owner).toBeNull();
    } finally {
        window.Blockly = originalBlockly;
        workspace.dispose();
    }
});
