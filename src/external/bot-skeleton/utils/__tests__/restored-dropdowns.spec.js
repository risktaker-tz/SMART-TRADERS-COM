import * as Blockly from 'blockly';
import { validateWorkspaceDropdowns } from '../strategy-dropdowns';

jest.mock('@deriv-com/translations', () => ({
    localize: (message, values = {}) => message.replace(/{{\s*(\w+)\s*}}/g, (_match, key) => values[key] ?? _match),
}));

jest.mock('../../scratch/utils', () => ({ runInvisibleEvents: fn => {
    globalThis.window.Blockly.Events.disable();
    try { return fn(); } finally { globalThis.window.Blockly.Events.enable(); }
} }));

let workspace;
let block;
beforeAll(() => {
    window.Blockly = Blockly;
    jest.isolateModules(() => require('../../scratch/hooks/field'));
    Blockly.Blocks.dropdown_persistence_fixture = { init() {
        this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Volatility 50', 'R_50']]), 'SYMBOL_LIST');
    } };
});
beforeEach(() => {
    workspace = new Blockly.Workspace();
    block = workspace.newBlock('dropdown_persistence_fixture');
    block.setWarningText = jest.fn();
});
afterEach(() => workspace.dispose());

it('retains an unavailable saved market value during broker-list hydration instead of substituting another market', () => {
    const field = block.getField('SYMBOL_LIST');
    field.updateOptions([['Volatility 100', 'R_100']], {
        default_value: 'R_50', should_pretend_empty: true, event_group: 'dbot-load-market-refresh',
    });
    expect(field.getValue()).toBe('R_50');
    expect(block.setWarningText).toHaveBeenCalled();
    expect(() => validateWorkspaceDropdowns(workspace)).toThrow('unavailable');
    expect(() => validateWorkspaceDropdowns(workspace, { allowPending: true })).not.toThrow();
});

it('preserves normal user-directed market changes and accepts a restored choice when the broker supports it again', () => {
    const field = block.getField('SYMBOL_LIST');
    field.updateOptions([['Volatility 100', 'R_100']], { default_value: 'R_50' });
    expect(field.getValue()).toBe('R_100');
    field.updateOptions([['Volatility 50', 'R_50']], { default_value: 'R_50', event_group: 'dbot-load-market-refresh' });
    expect(field.getValue()).toBe('R_50');
    expect(() => validateWorkspaceDropdowns(workspace)).not.toThrow();
});

it('blocks required placeholder selections without losing the editable workspace', () => {
    block.getField('SYMBOL_LIST').updateOptions([['', '']], { default_value: '', event_group: 'dbot-load-test' });
    expect(() => validateWorkspaceDropdowns(workspace)).toThrow('still loading');
    expect(workspace.getAllBlocks(false)).toHaveLength(1);
    expect(() => validateWorkspaceDropdowns(workspace, { allowPending: true })).not.toThrow();
});

it('keeps an unavailable saved label stable across repeated metadata refreshes and clears it on recovery', () => {
    const field = block.getField('SYMBOL_LIST');
    const refresh = () => field.updateOptions([['Volatility 100', 'R_100']], {
        default_value: 'R_50', event_group: 'dbot-load-market-refresh',
    });
    refresh();
    const firstLabel = field.getOptions(false).find(option => option[1] === 'R_50')[0];
    refresh();
    refresh();
    expect(field.getOptions(false).find(option => option[1] === 'R_50')[0]).toBe(firstLabel);
    expect(field.getValue()).toBe('R_50');
    expect(() => validateWorkspaceDropdowns(workspace)).toThrow('unavailable');
    field.updateOptions([['Volatility 50 restored', 'R_50']], {
        default_value: 'R_50', event_group: 'dbot-load-market-refresh',
    });
    expect(field.getOptions(false)).toEqual([['Volatility 50 restored', 'R_50']]);
    expect(() => validateWorkspaceDropdowns(workspace)).not.toThrow();
    refresh();
    expect(field.getOptions(false).find(option => option[1] === 'R_50')[0]).toContain('Volatility 50 restored');
});
