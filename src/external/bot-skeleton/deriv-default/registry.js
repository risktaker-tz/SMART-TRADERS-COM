import manifest from './source-manifest.json';
import { registerOfficialDefinitions } from './register';
import { builderRegistryContext } from '../utils/builder-registry-context';

const workspaceRegistries = new WeakMap();

const restoreMap = (target, snapshot) => {
    for (const key of Object.keys(target)) if (!Object.hasOwn(snapshot, key)) delete target[key];
    Object.assign(target, snapshot);
};

/** Build the native registry synchronously, restoring Advanced even on failure. */
export const createOfficialRegistry = () => {
    const { Blocks, JavaScript } = window.Blockly;
    const generators = JavaScript.javascriptGenerator.forBlock;
    const advancedBlocks = { ...Blocks };
    const advancedGenerators = { ...generators };
    try {
        registerOfficialDefinitions();
        /** @type {Record<string, { [member: string]: unknown }>} */
        const blocks = {};
        const nativeGenerators = {};
        for (const type of manifest.blockTypes) {
            if (!Blocks[type]) throw new Error('Official block registration is incomplete: ' + type);
            blocks[type] = Blocks[type];
        }
        for (const type of manifest.generatorTypes) {
            if (typeof generators[type] !== 'function') throw new Error('Official generator is missing: ' + type);
            nativeGenerators[type] = generators[type];
        }
        return { blocks, generators: nativeGenerators };
    } finally {
        restoreMap(Blocks, advancedBlocks);
        restoreMap(generators, advancedGenerators);
    }
};

/** Switching is admitted only after the previous workspace has been snapshotted and cleared. */
export const applyBuilderRegistry = (registry, workspace) => {
    if (!workspace || workspace.getAllBlocks(false).length) {
        throw new Error('Preserve and clear the current workspace before changing its block registry.');
    }
    restoreMap(window.Blockly.Blocks, registry.blocks);
    restoreMap(window.Blockly.JavaScript.javascriptGenerator.forBlock, registry.generators);
    builderRegistryContext.active = registry;
};

// Preview workspaces may belong to a different mode from the visible editor.
// Scope synchronous construction, events and code generation to their own
// dictionaries; async callbacks that create blocks re-enter through newBlock.
export const withBuilderRegistry = (registry, operation) => {
    if (!registry || registry === builderRegistryContext.active) return operation();
    const previous = {
        blocks: { ...window.Blockly.Blocks },
        generators: { ...window.Blockly.JavaScript.javascriptGenerator.forBlock },
    };
    const previousActive = builderRegistryContext.active;
    restoreMap(window.Blockly.Blocks, registry.blocks);
    restoreMap(window.Blockly.JavaScript.javascriptGenerator.forBlock, registry.generators);
    builderRegistryContext.active = registry;
    try { return operation(); }
    finally {
        restoreMap(window.Blockly.Blocks, previous.blocks);
        restoreMap(window.Blockly.JavaScript.javascriptGenerator.forBlock, previous.generators);
        builderRegistryContext.active = previousActive;
    }
};

export const bindWorkspaceRegistry = (workspace, registry) => {
    const blockly = window.Blockly;
    // Rendered workspaces own a separate factory; an inherited marker on the
    // headless prototype must not leave SVG previews using the editor registry.
    for (const prototype of [blockly.Workspace.prototype, blockly.WorkspaceSvg.prototype]) {
        if (Object.hasOwn(prototype, 'builderRegistryFactory_')) continue;
        const newBlock = prototype.newBlock;
        prototype.newBlock = function (...args) {
            const ownRegistry = workspaceRegistries.get(this);
            return withBuilderRegistry(ownRegistry, () => {
                const block = newBlock.apply(this, args);
                if (ownRegistry && typeof block.onchange === 'function') {
                    const onChange = block.onchange;
                    block.setOnChange(function (...events) {
                        return withBuilderRegistry(ownRegistry, () => onChange.apply(this, events));
                    });
                }
                return block;
            });
        };
        prototype.builderRegistryFactory_ = true;
    }
    const generator = blockly.JavaScript.javascriptGenerator;
    if (!generator.builderRegistryCodegen_ && typeof generator.workspaceToCode === 'function') {
        const workspaceToCode = generator.workspaceToCode;
        generator.workspaceToCode = function (target) {
            return withBuilderRegistry(workspaceRegistries.get(target), () => workspaceToCode.call(this, target));
        };
        generator.builderRegistryCodegen_ = true;
    }
    workspaceRegistries.set(workspace, registry);
};
