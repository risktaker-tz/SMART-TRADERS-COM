import { loadBlockly } from '../blockly';
import { builderRegistryContext } from '../../utils/builder-registry-context';

jest.mock('../hooks/colours.js', () => ({ setColors: jest.fn() }));
jest.mock('../hooks/index.js', () => ({}));
jest.mock('../blocks', () => {
    const blockly = jest.requireActual('blockly');
    const generator = jest.requireActual('blockly/javascript').javascriptGenerator;
    blockly.Blocks.audit_advanced = { init() {} };
    generator.forBlock.audit_advanced = () => 'advanced';
    return {};
});

it('restores Advanced definitions and generators when an editor initializes again after native mode', async () => {
    await loadBlockly(false);
    const advanced = window.Blockly.Blocks.audit_advanced;
    const generator = window.Blockly.JavaScript.javascriptGenerator.forBlock.audit_advanced;
    delete window.Blockly.Blocks.audit_advanced;
    delete window.Blockly.JavaScript.javascriptGenerator.forBlock.audit_advanced;
    window.Blockly.Blocks.audit_native_only = { init() {} };
    window.Blockly.JavaScript.javascriptGenerator.forBlock.audit_native_only = () => 'native';
    builderRegistryContext.active = { fixture: 'previous native session' };
    await loadBlockly(false);
    expect(window.Blockly.Blocks.audit_advanced).toBe(advanced);
    expect(window.Blockly.JavaScript.javascriptGenerator.forBlock.audit_advanced).toBe(generator);
    expect(window.Blockly.Blocks).not.toHaveProperty('audit_native_only');
    expect(window.Blockly.JavaScript.javascriptGenerator.forBlock).not.toHaveProperty('audit_native_only');
    expect(builderRegistryContext.active).toBeUndefined();
});
