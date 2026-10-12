/**
 * @jest-environment jsdom
 */
/**
 * Proves the load-orchestration reconciliation: loading a saved strategy must never end up
 * with MORE strategy paths than the source XML contains. This is the orchestration-level
 * guard against the domToMutation → ensureDefaultStrategyTree stray-path injection (the
 * displaced default path is re-attached AFTER the loaded chain during XML loads of
 * Strategy Builder / Advanced Synchronized bots).
 *
 * Block logic files are intentionally NOT imported here (they must never be modified for
 * this fix). Minimal stand-in block types with the same connection shape exercise the
 * real Blockly connection/disposal behaviour.
 */
import * as blocklyModule from 'blockly/core';
import { reconcileLoadedStrategyTree } from '../index';

const Blockly = blocklyModule.default || blocklyModule;

const SOURCE_WITH_TWO_PATHS = [
    '<xml xmlns="https://developers.google.com/blockly/xml">',
    '  <block type="trade_definition_tradeoptions" id="to-1">',
    '    <statement name="DEFAULT_STRATEGY_PATHS">',
    '      <block type="default_bot_strategy_path" id="p1">',
    '        <next><block type="default_bot_strategy_path" id="p2"/></next>',
    '      </block>',
    '    </statement>',
    '  </block>',
    '</xml>',
].join('\n');

const sourceDom = xml => Blockly.utils.xml.textToDom(xml);

const chainOfBlock = (tradeoptions, input_name) => {
    const chain = [];
    let current = tradeoptions?.getInput(input_name)?.connection?.targetBlock();

    while (current) {
        chain.push(current);
        current = current.getNextBlock();
    }

    return chain.map(block => block.id);
};

const chainOf = (workspace, input_name) => {
    const tradeoptions = workspace.getAllBlocks(false).find(block => block.type === 'trade_definition_tradeoptions');

    return chainOfBlock(tradeoptions, input_name);
};

const appendStrayPath = (workspace, stray_id) => {
    const chain = chainOf(workspace, 'DEFAULT_STRATEGY_PATHS');
    const stray_xml = Blockly.utils.xml.textToDom(
        `<xml xmlns="https://developers.google.com/blockly/xml"><block type="default_bot_strategy_path" id="${stray_id}"/></xml>`
    );
    Blockly.Xml.domToWorkspace(stray_xml, workspace);
    const stray = workspace.getBlockById(stray_id);
    const last = workspace.getBlockById(chain[chain.length - 1]);

    last.nextConnection.connect(stray.previousConnection);

    return stray;
};

beforeAll(() => {
    Blockly.Blocks.trade_definition_tradeoptions = {
        init() {
            this.appendDummyInput().appendField('trade options');
            this.appendStatementInput('DEFAULT_STRATEGY_PATHS');
            this.appendStatementInput('ADVANCED_SYNCHRONIZED_PATHS');
            this.setPreviousStatement(true, null);
            this.setNextStatement(true, null);
        },
    };
    Blockly.Blocks.default_bot_strategy_path = {
        init() {
            this.appendDummyInput().appendField('path');
            this.appendStatementInput('CONDITIONS');
            this.appendStatementInput('ACTIONS');
            this.setPreviousStatement(true, null);
            this.setNextStatement(true, null);
        },
    };
    window.Blockly = Blockly;
});

let workspace;

beforeEach(() => {
    workspace = new Blockly.Workspace();
});

afterEach(() => {
    workspace.dispose();
});

describe('reconcileLoadedStrategyTree', () => {
    it('removes a path that XML loading injected beyond the saved chain', () => {
        Blockly.Xml.domToWorkspace(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);
        const stray = appendStrayPath(workspace, 'stray-1');

        expect(chainOf(workspace, 'DEFAULT_STRATEGY_PATHS')).toEqual(['p1', 'p2', 'stray-1']);

        const removed = reconcileLoadedStrategyTree(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);

        expect(removed).toBe(true);
        expect(chainOf(workspace, 'DEFAULT_STRATEGY_PATHS')).toEqual(['p1', 'p2']);
        expect(workspace.getBlockById('stray-1')).toBeNull();
        expect(stray.disposed).toBe(true);
    });

    it('leaves a genuinely treeless save with its restored default path untouched', () => {
        const treeless = sourceDom(
            '<xml xmlns="https://developers.google.com/blockly/xml"><block type="trade_definition_tradeoptions" id="to-1"/></xml>'
        );
        Blockly.Xml.domToWorkspace(treeless, workspace);
        const restored = workspace.getBlockById('to-1');
        const injected = workspace.newBlock('default_bot_strategy_path', 'default-restore');

        restored.getInput('DEFAULT_STRATEGY_PATHS').connection.connect(injected.previousConnection);

        const removed = reconcileLoadedStrategyTree(treeless, workspace);

        expect(removed).toBe(false);
        expect(chainOf(workspace, 'DEFAULT_STRATEGY_PATHS')).toEqual(['default-restore']);
    });

    it('is a no-op when the workspace already matches the saved chain exactly', () => {
        Blockly.Xml.domToWorkspace(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);

        const removed = reconcileLoadedStrategyTree(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);

        expect(removed).toBe(false);
        expect(chainOf(workspace, 'DEFAULT_STRATEGY_PATHS')).toEqual(['p1', 'p2']);
    });

    it('accepts the raw saved text form used by the load fallbacks', () => {
        Blockly.Xml.domToWorkspace(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);
        appendStrayPath(workspace, 'stray-2');

        const removed = reconcileLoadedStrategyTree(SOURCE_WITH_TWO_PATHS, workspace);

        expect(removed).toBe(true);
        expect(chainOf(workspace, 'DEFAULT_STRATEGY_PATHS')).toEqual(['p1', 'p2']);
    });

    it('reconciles the advanced synchronized input the same way', () => {
        const source = sourceDom(
            [
                '<xml xmlns="https://developers.google.com/blockly/xml">',
                '  <block type="trade_definition_tradeoptions" id="to-adv">',
                '    <statement name="ADVANCED_SYNCHRONIZED_PATHS">',
                '      <block type="default_bot_strategy_path" id="a1"/>',
                '    </statement>',
                '  </block>',
                '</xml>',
            ].join('\n')
        );
        Blockly.Xml.domToWorkspace(source, workspace);
        const a1 = workspace.getBlockById('a1');
        const stray = workspace.newBlock('default_bot_strategy_path', 'adv-stray');

        a1.nextConnection.connect(stray.previousConnection);

        reconcileLoadedStrategyTree(source, workspace);

        expect(chainOf(workspace, 'ADVANCED_SYNCHRONIZED_PATHS')).toEqual(['a1']);
        expect(workspace.getBlockById('adv-stray')).toBeNull();
    });

    it('never touches workspace blocks that the source does not describe', () => {
        const pre_existing = sourceDom(
            [
                '<xml xmlns="https://developers.google.com/blockly/xml">',
                '  <block type="trade_definition_tradeoptions" id="to-old">',
                '    <statement name="DEFAULT_STRATEGY_PATHS">',
                '      <block type="default_bot_strategy_path" id="old-p1"/>',
                '    </statement>',
                '  </block>',
                '</xml>',
            ].join('\n')
        );
        Blockly.Xml.domToWorkspace(pre_existing, workspace);
        // Simulate a collection drop adding a SECOND, source-described bot next to it.
        Blockly.Xml.domToWorkspace(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);

        reconcileLoadedStrategyTree(sourceDom(SOURCE_WITH_TWO_PATHS), workspace);

        // The source-described bot was reconciled to exactly the saved chain...
        expect(chainOfBlock(workspace.getBlockById('to-1'), 'DEFAULT_STRATEGY_PATHS')).toEqual(['p1', 'p2']);
        // ...while the pre-existing bot (old-p1) is untouched.
        expect(workspace.getBlockById('to-old')).not.toBeNull();
        expect(chainOfBlock(workspace.getBlockById('to-old'), 'DEFAULT_STRATEGY_PATHS')).toEqual(['old-p1']);
    });

    it('ignores sources without a trade options block', () => {
        const removed = reconcileLoadedStrategyTree(
            sourceDom('<xml xmlns="https://developers.google.com/blockly/xml"><block type="trade_definition" id="t1"/></xml>'),
            workspace
        );

        expect(removed).toBe(false);
    });

    it('returns false for empty or unparseable input instead of throwing', () => {
        expect(reconcileLoadedStrategyTree('', workspace)).toBe(false);
        expect(reconcileLoadedStrategyTree(null, workspace)).toBe(false);
        expect(reconcileLoadedStrategyTree('<not-a-dom', workspace)).toBe(false);
        expect(reconcileLoadedStrategyTree(SOURCE_WITH_TWO_PATHS, null)).toBe(false);
    });
});
