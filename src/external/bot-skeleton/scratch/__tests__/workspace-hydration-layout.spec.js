import * as Blockly from 'blockly';
import { deferBlockLayoutUpdate, withPreservedBlockLayout } from '../../utils/block-layout';

jest.mock('../dbot-store', () => ({ instance: {} }));
jest.mock('../utils', () => ({ runInvisibleEvents: callback => callback() }));

beforeAll(async () => {
    window.Blockly = Blockly;
    await import('../hooks/block_svg');
    await import('../hooks/constant');
    await import('../hooks/field');
});

it.each([
    ['advanced', 'hydration'], ['deriv_default', 'hydration'],
    ['advanced', 'metadata refresh'], ['deriv_default', 'metadata refresh'],
    ['advanced', 'deferred metadata shape'], ['deriv_default', 'deferred metadata shape'],
])(
    'retains saved %s positions during %s without disabling later neighbour spacing', (mode, phase) => {
        jest.useFakeTimers();
        const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            measureText: text => ({ width: text.length * 8 }),
        });
        const type = 'hydration_layout_fixture';
        Blockly.Blocks[type] = { init() {
            this.appendDummyInput().appendField(new Blockly.FieldDropdown([['Original', 'saved']]), 'SAVED');
            this.setPreviousStatement(true);
            this.setNextStatement(true);
        } };
        const container = document.createElement('div');
        document.body.appendChild(container);
        const workspace = Blockly.inject(container, { renderer: 'geras' });
        const previousWorkspace = window.Blockly.derivWorkspace;
        window.Blockly.derivWorkspace = workspace;
        workspace.builder_mode = mode;
        Blockly.Events.disable();
        try {
            workspace.strategy_is_loading = phase === 'hydration';
            const first = workspace.newBlock(type);
            const second = workspace.newBlock(type);
            for (const block of [first, second]) { block.initSvg(); block.render(); }
            const before = [first, second].map(block => ({ ...block.getRelativeToSurfaceXY() }));
            if (phase === 'hydration') first.bumpNeighbours();
            else if (phase === 'deferred metadata shape') {
                withPreservedBlockLayout(first, true, () => {
                    deferBlockLayoutUpdate(first, () => first.setInputsInline(true));
                });
                jest.runOnlyPendingTimers();
                expect(first.preservingStrategyLayout_).toBeUndefined();
            }
            else {
                first.getField('SAVED').updateOptions([['Updated market name', 'saved']], {
                    default_value: 'saved', event_group: 'dbot-load-market-refresh',
                });
                expect(first.getFieldValue('SAVED')).toBe('saved');
                expect(first.restoringStrategy_).toBeUndefined();
            }
            // A request made by field rendering during hydration must not escape
            // into the editable session when its deferred callback runs later.
            workspace.strategy_is_loading = false;
            jest.runOnlyPendingTimers();
            expect([first, second].map(block => ({ ...block.getRelativeToSurfaceXY() }))).toEqual(before);

            first.bumpNeighbours();
            jest.runOnlyPendingTimers();
            expect([first, second].map(block => ({ ...block.getRelativeToSurfaceXY() }))).not.toEqual(before);
        } finally {
            workspace.dispose();
            window.Blockly.derivWorkspace = previousWorkspace;
            container.remove();
            delete Blockly.Blocks[type];
            Blockly.Events.enable();
            jest.clearAllTimers();
            jest.useRealTimers();
            canvas.mockRestore();
        }
    }
);

it('restores the prior layout scope after a failed or nested render', () => {
    const block = { preservingStrategyLayout_: 'outer' };
    expect(() => withPreservedBlockLayout(block, true, () => {
        withPreservedBlockLayout(block, false, () => { throw new Error('render failed'); });
    })).toThrow('render failed');
    expect(block.preservingStrategyLayout_).toBe('outer');
});
