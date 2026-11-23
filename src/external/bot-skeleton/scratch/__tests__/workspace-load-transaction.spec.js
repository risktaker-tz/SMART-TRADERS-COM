import * as Blockly from 'blockly';
import 'blockly/blocks';
import { load, loadWorkspace, updateWorkspaceName } from '../utils';
import DBotStore from '../dbot-store';

jest.mock('@/components/bot-notification/bot-notification', () => ({ botNotification: jest.fn() }));
jest.mock('@/components/bot-notification/bot-notification-utils', () => ({ notification_message: () => ({}) }));
jest.mock('@/components/shared', () => ({ getCurrencyDisplayCode: value => value }));
jest.mock('@/utils/protected-bot', () => ({ clearProtectedBotRuntime: jest.fn() }));
jest.mock('../../constants/config', () => ({ config: () => ({ mainBlocks: [], workspaces: {} }) }));
jest.mock('../../constants/messages', () => ({ LogTypes: {} }));
jest.mock('../../utils/error-config', () => ({ error_message_map: () => ({}) }));
jest.mock('../../utils/observer', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../../utils/workspace', () => ({ removeLimitedBlocks: jest.fn() }));
jest.mock('../../utils/local-storage', () => ({ flushWorkspaceSave: jest.fn() }));
jest.mock('../backward-compatibility', () => jest.fn().mockImplementation(() => ({
    workspace: { dispose: jest.fn() }, convertStrategy: xml => xml,
})));
jest.mock('../dbot-store', () => ({ instance: {
    setLoading: jest.fn(),
    load_modal: { setOpenButtonDisabled: jest.fn(), setLoadedLocalFile: jest.fn() },
    save_modal: { updateBotName: jest.fn() },
} }));
jest.mock('../shared', () => ({ saveAs: jest.fn() }));

beforeAll(() => { window.Blockly = Blockly; });

it('names the editor tab from its stable ID rather than the newest Dashboard card', () => {
    const oldWorkspace = Blockly.derivWorkspace;
    const oldTitle = document.title;
    const oldRecords = DBotStore.instance.load_modal.dashboard_strategies;
    try {
        Blockly.derivWorkspace = { current_strategy_id: 'editing' };
        DBotStore.instance.load_modal.dashboard_strategies = [
            { id: 'newest', name: 'Unrelated newest bot' },
            { id: 'editing', name: 'Configured strategy' },
        ];
        document.title = 'Smart Traders - Previous';
        updateWorkspaceName();
        expect(document.title).toBe('Smart Traders - Configured strategy');
    } finally {
        Blockly.derivWorkspace = oldWorkspace;
        document.title = oldTitle;
        DBotStore.instance.load_modal.dashboard_strategies = oldRecords;
    }
});

it('retains the previous complete workspace after a saved dynamic field cannot be restored', async () => {
    const workspace = new Blockly.Workspace();
    workspace.asyncClear = async () => workspace.clear();
    workspace.setResizesEnabled = () => {};
    const original = Blockly.utils.xml.textToDom('<xml><block type="math_number" id="original"><field name="NUM">47.25</field></block></xml>');
    const invalid = Blockly.utils.xml.textToDom('<xml><block type="math_number" id="broken"><field name="LOST_SETTING">2</field></block></xml>');
    try {
        Blockly.Xml.domToWorkspace(original, workspace);
        await expect(loadWorkspace(invalid, 'dbot-load-test', workspace)).rejects.toThrow('LOST_SETTING');
        expect(workspace.getBlockById('original').getFieldValue('NUM')).toBe(47.25);
        expect(workspace.getBlockById('broken')).toBeNull();
        expect(workspace.strategy_is_loading).toBe(false);
        expect(Blockly.Events.isEnabled()).toBe(true);
    } finally { workspace.dispose(); }
});

it('finishes hydration before allowing saves and retains configured coordinates', async () => {
    const workspace = new Blockly.Workspace();
    workspace.asyncClear = async () => workspace.clear();
    workspace.setResizesEnabled = () => {};
    const source = Blockly.utils.xml.textToDom('<xml><block type="math_number" id="number" x="87" y="129"><field name="NUM">5.5</field></block></xml>');
    try {
        const loading = loadWorkspace(source, 'dbot-load-test', workspace);
        expect(workspace.strategy_is_loading).toBe(true);
        await loading;
        expect(workspace.strategy_is_loading).toBe(false);
        expect(workspace.getBlockById('number').getFieldValue('NUM')).toBe(5.5);
        expect(workspace.getBlockById('number').getRelativeToSurfaceXY()).toMatchObject({ x: 87, y: 129 });
    } finally { workspace.dispose(); }
});

it('serializes overlapping open requests so the last selected strategy owns the complete editor', async () => {
    const workspace = new Blockly.Workspace();
    workspace.asyncClear = async () => workspace.clear();
    workspace.setResizesEnabled = () => {};
    Blockly.derivWorkspace = workspace;
    const xml = (id, value) => `<xml><block type="math_number" id="${id}"><field name="NUM">${value}</field></block></xml>`;
    try {
        const first = load({ workspace, block_string: xml('first', 47), strategy_id: 'first', show_snackbar: false });
        const second = load({ workspace, block_string: xml('second', 89), strategy_id: 'second', show_snackbar: false });
        expect(workspace.strategy_load_pending).toBe(2);
        await Promise.all([first, second]);
        expect(workspace.getAllBlocks(false)).toHaveLength(1);
        expect(workspace.getBlockById('second').getFieldValue('NUM')).toBe(89);
        expect(workspace.current_strategy_id).toBe('second');
        expect(workspace.strategy_load_pending).toBe(0);
        expect(workspace.strategy_is_loading).toBe(false);
    } finally { workspace.dispose(); Blockly.derivWorkspace = null; }
});

it('rejects inconsistent builder metadata without replacing the current valid strategy', async () => {
    const workspace = new Blockly.Workspace();
    workspace.asyncClear = async () => workspace.clear();
    workspace.setResizesEnabled = () => {};
    Blockly.derivWorkspace = workspace;
    try {
        Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom('<xml><block type="math_number" id="original"><field name="NUM">47</field></block></xml>'), workspace);
        const result = await load({
            workspace, builder_mode: 'deriv_default', show_snackbar: false,
            block_string: '<xml builder_mode="advanced"><block type="math_number"/></xml>',
        });
        expect(result.error).toContain('inconsistent builder-mode');
        expect(workspace.getBlockById('original').getFieldValue('NUM')).toBe(47);
        expect(workspace.strategy_load_pending).toBe(0);
    } finally { workspace.dispose(); Blockly.derivWorkspace = null; }
});

it('keeps preview hydration from replacing the active editor import context', async () => {
    const preview = new Blockly.Workspace();
    preview.asyncClear = async () => preview.clear();
    preview.setResizesEnabled = () => {};
    const editorContext = { strategy_id: 'editing', file_name: 'Editing', convertedDom: document.createElement('xml') };
    Blockly.xmlValues = editorContext;
    try {
        await load({ workspace: preview, strategy_id: 'preview', file_name: 'Preview', show_snackbar: false,
            block_string: '<xml><block type="math_number"><field name="NUM">89</field></block></xml>' });
        expect(preview.getAllBlocks(false)[0].getFieldValue('NUM')).toBe(89);
        expect(Blockly.xmlValues).toBe(editorContext);
    } finally { preview.dispose(); }
});
