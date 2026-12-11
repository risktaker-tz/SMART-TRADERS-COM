import * as Blockly from 'blockly';
import { javascriptGenerator } from 'blockly/javascript';
import { builderRegistryContext } from '../utils/builder-registry-context';
import { applyBuilderRegistry, bindWorkspaceRegistry } from './registry';

jest.mock('./register', () => ({ registerOfficialDefinitions: jest.fn() }));

const restore = (target, saved) => {
    for (const key of Object.keys(target)) if (!Object.hasOwn(saved, key)) delete target[key];
    Object.assign(target, saved);
};

it.each([['advanced', 'deriv_default'], ['deriv_default', 'advanced']])(
    'isolates a real %s SVG preview and delayed block creation from the %s editor', async (previewMode, editorMode) => {
        window.Blockly = Blockly;
        window.Blockly.JavaScript = { javascriptGenerator };
        const originalBlocks = { ...Blockly.Blocks };
        const originalGenerators = { ...javascriptGenerator.forBlock };
        const originalActive = builderRegistryContext.active;
        const makeRegistry = mode => ({
            blocks: {
                [`${mode}_fixture`]: { init() { this.appendDummyInput().appendField(mode); } },
                [`${mode}_child`]: { init() { this.appendDummyInput().appendField('Child'); } },
                shared_fixture: { init() { this.appendDummyInput().appendField(mode, 'MODE'); } },
            },
            generators: {},
        });
        const editorRegistry = makeRegistry(editorMode);
        const previewRegistry = makeRegistry(previewMode);
        const editor = new Blockly.Workspace();
        const container = document.createElement('div');
        document.body.appendChild(container);
        const preview = Blockly.inject(container, { renderer: 'geras' });
        Blockly.Events.disable();
        try {
            applyBuilderRegistry(editorRegistry, editor);
            bindWorkspaceRegistry(preview, previewRegistry);
            const block = preview.newBlock(`${previewMode}_fixture`);
            expect(block).toBeInstanceOf(Blockly.BlockSvg);
            expect(preview.newBlock('shared_fixture').getFieldValue('MODE')).toBe(previewMode);
            await Promise.resolve().then(() => preview.newBlock(`${previewMode}_child`));
            expect(preview.getAllBlocks(false).map(item => item.type).sort()).toEqual([
                `${previewMode}_child`, `${previewMode}_fixture`, 'shared_fixture',
            ].sort());
            expect(() => preview.newBlock('unavailable_fixture')).toThrow('Invalid block definition');
            expect(Object.keys(Blockly.Blocks).sort()).toEqual(Object.keys(editorRegistry.blocks).sort());
            expect(Blockly.Blocks.shared_fixture).toBe(editorRegistry.blocks.shared_fixture);
            expect(builderRegistryContext.active).toBe(editorRegistry);
            expect(editor.newBlock('shared_fixture').getFieldValue('MODE')).toBe(editorMode);
        } finally {
            preview.dispose();
            editor.dispose();
            container.remove();
            restore(Blockly.Blocks, originalBlocks);
            restore(javascriptGenerator.forBlock, originalGenerators);
            builderRegistryContext.active = originalActive;
            Blockly.Events.enable();
        }
    }
);
