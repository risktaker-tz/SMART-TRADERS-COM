/* global Proxy */
import * as Blockly from 'blockly';
import fs from 'fs';
import path from 'path';
import { createOfficialRegistry, applyBuilderRegistry, bindWorkspaceRegistry, withBuilderRegistry } from './registry';
import manifest from './source-manifest.json';
import { verifyRestoredFields } from '../utils/strategy-integrity';
import ApiHelpers from '../services/api/api-helpers';

jest.mock('@deriv-com/translations', () => ({
    localize: (text, values = {}) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => values[key] ?? match),
}));

jest.mock('@/components/shared', () => ({ getCurrencyDisplayCode: value => value, getDecimalPlaces: () => 2 }));
jest.mock('@/external/bot-skeleton/services/api/observables/connection-status-stream', () => ({}));
jest.mock('@/external/bot-skeleton/services/api/api-helpers', () => ({ instance: {} }));
jest.mock('@/external/bot-skeleton/scratch/dbot-store', () => ({ instance: { client: { currency: 'USD' } } }));
jest.mock('@/external/bot-skeleton/scratch/shared', () => ({ getContractTypeOptions: () => [] }));
jest.mock('@/external/bot-skeleton/scratch/utils', () => ({}));
jest.mock('@/external/bot-skeleton/utils', () => ({}));
jest.mock('@/external/bot-skeleton/scratch/blocks/images', () => new Proxy({}, {
    get: (_target, key) => key === '__esModule' ? false : 'fixture-image',
}));

let originalBlocks;
let originalGenerators;
beforeEach(() => {
    window.Blockly = Blockly;
    originalBlocks = { ...Blockly.Blocks };
    window.Blockly.JavaScript = { javascriptGenerator: { forBlock: {}, valueToCode: (_block, name) => name === 'AMOUNT' ? '2.75' : '7' } };
    originalGenerators = { ...Blockly.JavaScript.javascriptGenerator.forBlock };
});
afterEach(() => {
    for (const type of Object.keys(Blockly.Blocks)) delete Blockly.Blocks[type];
    Object.assign(Blockly.Blocks, originalBlocks);
    Blockly.JavaScript.javascriptGenerator.forBlock = originalGenerators;
});

it('registers every pinned native definition without changing the Advanced registry', () => {
    const advanced = { init: jest.fn() };
    const generator = jest.fn();
    Blockly.Blocks.trade_definition_tradeoptions = advanced;
    Blockly.Blocks.advanced_only_fixture = { init: jest.fn() };
    Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_tradeoptions = generator;
    const native = createOfficialRegistry();
    expect(Object.keys(native.blocks).sort()).toEqual(manifest.blockTypes);
    expect(Object.keys(native.generators).sort()).toEqual(manifest.generatorTypes);
    expect(native.blocks).not.toHaveProperty('advanced_only_fixture');
    expect(native.blocks.trade_definition_tradeoptions).not.toBe(advanced);
    expect(Blockly.Blocks.trade_definition_tradeoptions).toBe(advanced);
    expect(Blockly.JavaScript.javascriptGenerator.forBlock.trade_definition_tradeoptions).toBe(generator);
});

it('generates real native purchase and trade options with configured stake/duration', () => {
    const native = createOfficialRegistry();
    expect(native.generators.purchase({ getFieldValue: () => 'DIGITOVER' })).toBe("Bot.purchase('DIGITOVER');\n");
    const code = native.generators.trade_definition_tradeoptions({
        type: 'trade_definition_tradeoptions', getFieldValue: () => 't', getInput: () => null,
    });
    expect(code).toContain('Bot.start({');
    expect(code).toContain('duration           : 7');
    expect(code).toContain('Number(2.75).toFixed(2)');
    expect(code).toContain("basis              : 'stake'");
    expect(code).not.toMatch(/hedg|recovery|marketCycl/i);
});

it('rejects registry replacement while a workspace still holds its current strategy', () => {
    const native = createOfficialRegistry();
    expect(() => applyBuilderRegistry(native, { getAllBlocks: () => [{}] })).toThrow('Preserve and clear');
    expect(() => applyBuilderRegistry(native, { getAllBlocks: () => [] })).not.toThrow();
    expect(Object.keys(Blockly.Blocks).sort()).toEqual(manifest.blockTypes);
});

it('round-trips the actual official starter through real Blockly without replacing configured values', () => {
    // Keep native init/mutations and real XML/fields/connections; suppress only
    // SVG work, which a headless Workspace does not provide.
    Blockly.Block.prototype.initSvg = () => {};
    Blockly.Block.prototype.queueRender = () => {};
    Blockly.Block.prototype.renderEfficiently = () => {};
    window.Blockly.Colours = new Proxy({}, { get: () => ({ colour: '#eeeeee', colourSecondary: '#ffffff', colourTertiary: '#777777' }) });
    window.Blockly.Categories = {};
    const workspace = new Blockly.Workspace();
    const reopened = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom(fs.readFileSync(path.join(__dirname, 'starter.xml'), 'utf8'));
    Blockly.Events.disable();
    try {
        applyBuilderRegistry(createOfficialRegistry(), workspace);
        Blockly.Xml.domToWorkspace(source, workspace);
        verifyRestoredFields(source, workspace);
        const getDuration = ws => ws.getAllBlocks(false)
            .find(block => block.type === 'trade_definition_tradeoptions')
            .getInputTargetBlock('DURATION');
        const duration = getDuration(workspace);
        expect(duration.getFieldValue('NUM')).toBe(1);
        const field = duration.getField('NUM');
        expect(duration.isEditable()).toBe(true);
        field.setValue(3);
        expect(duration.getFieldValue('NUM')).toBe(3);
        const saved = Blockly.Xml.workspaceToDom(workspace);
        Blockly.Xml.domToWorkspace(saved, reopened);
        verifyRestoredFields(saved, reopened);
        expect(reopened.getTopBlocks(false)).toHaveLength(4);
        expect(getDuration(reopened).getFieldValue('NUM')).toBe(3);
    } finally {
        workspace.dispose();
        reopened.dispose();
        Blockly.Events.enable();
    }
});

it('retains native duration hydration and ignores metadata from a previous market', async () => {
    const native = createOfficialRegistry();
    const dropdown = { getValue: () => 't', updateOptions: jest.fn() };
    const options = {
        workspace: {}, selected_symbol: 'R_50', selected_trade_type: 'overunder',
        getField: () => dropdown, getInput: () => null, createPredictionInput: jest.fn(),
    };
    let reply;
    ApiHelpers.instance.contracts_for = {
        getDurations: () => Promise.resolve([{ display: 'Ticks', unit: 't', min: 1 }]),
        getPredictionRange: () => new Promise(resolve => { reply = resolve; }),
    };
    jest.useFakeTimers();
    try {
        native.blocks.trade_definition_tradeoptions.updateDurationInput.call(options, false, false);
        await Promise.resolve();
        expect(dropdown.updateOptions).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({
            default_value: 't', event_group: expect.stringMatching(/^dbot-load/),
        }));
        native.blocks.trade_definition_tradeoptions.updatePredictionInput.call(options, true);
        options.selected_symbol = 'R_100';
        reply([0, 9]);
        await Promise.resolve();
        expect(options.createPredictionInput).not.toHaveBeenCalled();
    } finally { jest.clearAllTimers(); jest.useRealTimers(); }
});

it('keeps a newly edited tick duration when contract metadata resolves', async () => {
    const native = createOfficialRegistry();
    const dropdown = { getValue: () => 't', updateOptions: jest.fn() };
    let value = 1;
    const duration = { isShadow: () => true, getFieldValue: () => value, setFieldValue: jest.fn() };
    const options = {
        workspace: {}, selected_symbol: 'R_50', selected_trade_type: 'overunder', selected_duration: 't',
        getField: () => dropdown, getInput: () => ({ connection: { targetBlock: () => duration } }),
    };
    let resolveDuration;
    ApiHelpers.instance.contracts_for = { getDurations: () => new Promise(resolve => { resolveDuration = resolve; }) };
    jest.useFakeTimers();
    try {
        native.blocks.trade_definition_tradeoptions.updateDurationInput.call(options, false, true);
        value = 3;
        resolveDuration([{ display: 'Ticks', unit: 't', min: 1, max: 10 }]);
        await Promise.resolve();
        expect(dropdown.updateOptions).toHaveBeenCalled();
        expect(duration.setFieldValue).not.toHaveBeenCalled();
    } finally { jest.clearAllTimers(); jest.useRealTimers(); }
});

it('keeps an Advanced preview and its delayed block creation isolated while the native registry is visible', async () => {
    const preview = new Blockly.Workspace();
    const main = new Blockly.Workspace();
    const advanced = { blocks: { ...Blockly.Blocks }, generators: { ...Blockly.JavaScript.javascriptGenerator.forBlock } };
    advanced.blocks.advanced_only_fixture = {
        init() { this.appendDummyInput().appendField('Advanced'); },
        onchange() {
            if (!this.childPromise) this.childPromise = Promise.resolve().then(() => this.workspace.newBlock('advanced_child_fixture'));
        },
    };
    advanced.blocks.advanced_child_fixture = { init() { this.appendDummyInput().appendField('Advanced child'); } };
    const native = createOfficialRegistry();
    Blockly.Events.disable();
    try {
        applyBuilderRegistry(native, main);
        bindWorkspaceRegistry(preview, advanced);
        const block = preview.newBlock('advanced_only_fixture');
        block.onchange({});
        await block.childPromise;
        expect(preview.getAllBlocks(false).map(block => block.type).sort()).toEqual(['advanced_child_fixture', 'advanced_only_fixture']);
        expect(Blockly.Blocks).not.toHaveProperty('advanced_only_fixture');
        expect(Object.keys(Blockly.Blocks).sort()).toEqual(manifest.blockTypes);
    } finally { preview.dispose(); main.dispose(); Blockly.Events.enable(); }
});

it('restores the current dictionaries even if a scoped preview operation fails', () => {
    const before = { ...Blockly.Blocks };
    expect(() => withBuilderRegistry({ blocks: {}, generators: {} }, () => { throw new Error('Malformed preview'); }))
        .toThrow('Malformed preview');
    expect(Blockly.Blocks).toEqual(before);
});
