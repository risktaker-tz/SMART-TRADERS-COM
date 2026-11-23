import * as Blockly from 'blockly';
import 'blockly/blocks';
import { verifyRestoredFields } from '../strategy-integrity';
beforeAll(() => { window.Blockly = Blockly; });

it('preserves nested conditions, variables, shadows, comments and disabled blocks through real Blockly XML', () => {
    const source = Blockly.utils.xml.textToDom('<xml><variables><variable id="stake">Stake</variable></variables><block type="controls_if" id="condition" x="24" y="36" collapsed="true"><mutation elseif="1" else="1"/><value name="IF0"><block type="logic_compare" id="compare"><field name="OP">GTE</field><value name="A"><block type="variables_get" id="var"><field name="VAR" id="stake">Stake</field></block></value><value name="B"><shadow type="math_number" id="limit"><field name="NUM">47.25</field></shadow></value></block></value><statement name="DO0"><block type="variables_set" id="set"><field name="VAR" id="stake">Stake</field><value name="VALUE"><block type="math_number" id="number"><field name="NUM">2.5</field></block></value></block></statement><comment>Preserve this strategy</comment></block><block type="text_print" id="disabled" disabled="true"><value name="TEXT"><shadow type="text" id="message"><field name="TEXT">Done</field></shadow></value></block></xml>');
    const before = new Blockly.Workspace();
    const after = new Blockly.Workspace();
    try {
        Blockly.Xml.domToWorkspace(source, before);
        const saved = Blockly.Xml.workspaceToDom(before);
        Blockly.Xml.domToWorkspace(saved, after);
        expect(() => verifyRestoredFields(saved, after)).not.toThrow();
        expect(Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(after))).toBe(Blockly.Xml.domToText(saved));
        after.getBlockById('limit').setFieldValue(1, 'NUM');
        expect(() => verifyRestoredFields(saved, after)).toThrow('math_number.NUM');
    } finally {
        before.dispose();
        after.dispose();
    }
});

it('rejects a missing dynamic field instead of silently accepting null', () => {
    const source = Blockly.utils.xml.textToDom('<xml><block type="math_number" id="a"><field name="LOST_SETTING">47</field></block></xml>');
    const workspace = new Blockly.Workspace();
    try {
        workspace.newBlock('math_number', 'a');
        expect(() => verifyRestoredFields(source, workspace)).toThrow('LOST_SETTING');
    } finally { workspace.dispose(); }
});

it('preserves an inactive shadow behind a user-connected value block', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="text_print" id="print"><value name="TEXT"><shadow type="text" id="fallback"><field name="TEXT">Stored shadow</field></shadow><block type="text" id="active"><field name="TEXT">User value</field></block></value></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(workspace.getBlockById('fallback')).toBeNull();
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
    } finally { workspace.dispose(); }
});

it('treats XML namespace declarations as serialization context while still checking mutation settings', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="controls_if" id="conditional"><mutation xmlns="http://www.w3.org/1999/xhtml" elseif="1" else="1"/></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
        source.querySelector('mutation').setAttribute('elseif', '2');
        expect(() => verifyRestoredFields(source, workspace)).toThrow('elseif');
    } finally { workspace.dispose(); }
});

it('rejects changed variable names even when their stable IDs still match', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><variables><variable id="stake">Stake</variable></variables><block type="variables_get" id="read"><field name="VAR" id="stake">Stake</field></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        workspace.renameVariableById('stake', 'Different name');
        expect(() => verifyRestoredFields(source, workspace)).toThrow('variable');
    } finally { workspace.dispose(); }
});

it('rejects changed procedure argument mutations instead of validating only root attributes', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="procedures_defnoreturn" id="procedure"><mutation><arg name="Amount" varid="amount"/></mutation><field name="NAME">Configured function</field></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
        source.querySelector('arg').setAttribute('name', 'Missing argument');
        expect(() => verifyRestoredFields(source, workspace)).toThrow('mutation');
    } finally { workspace.dispose(); }
});

it('rejects changed persisted block data used by procedure-call links', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="math_number" id="linked"><data>definition-id</data></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
        workspace.getBlockById('linked').data = 'wrong-definition-id';
        expect(() => verifyRestoredFields(source, workspace)).toThrow('data');
    } finally { workspace.dispose(); }
});

it('rejects rearranged persisted top-level coordinates', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="math_number" id="positioned" x="87" y="129"/></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
        workspace.getBlockById('positioned').moveBy(10, 0);
        expect(() => verifyRestoredFields(source, workspace)).toThrow('position');
    } finally { workspace.dispose(); }
});

it('rejects a shadow silently converted into an ordinary block', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="text_print" id="print"><value name="TEXT"><shadow type="text" id="shadow"><field name="TEXT">Configured shadow</field></shadow></value></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
        workspace.getBlockById('shadow').setShadow(false);
        expect(() => verifyRestoredFields(source, workspace)).toThrow('shadow');
    } finally { workspace.dispose(); }
});

it('accepts a legacy variable reference without an ID while still checking its configured name', () => {
    const workspace = new Blockly.Workspace();
    const source = Blockly.utils.xml.textToDom('<xml><block type="variables_get" id="legacy-read"><field name="VAR">Legacy stake</field></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(source, workspace);
        expect(() => verifyRestoredFields(source, workspace)).not.toThrow();
        const block = workspace.getBlockById('legacy-read');
        workspace.renameVariableById(block.getFieldValue('VAR'), 'Wrong variable name');
        expect(() => verifyRestoredFields(source, workspace)).toThrow('VAR');
    } finally { workspace.dispose(); }
});
