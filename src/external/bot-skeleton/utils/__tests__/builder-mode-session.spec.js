import * as Blockly from 'blockly';
import 'blockly/blocks';
import { BuilderModeSession, installBuilderModeSerialization } from '../builder-mode-session';
import { loadWorkspace } from '../../scratch/utils';

jest.mock('@/components/bot-notification/bot-notification', () => ({ botNotification: jest.fn() }));
jest.mock('@/components/bot-notification/bot-notification-utils', () => ({ notification_message: () => ({}) }));
jest.mock('@/components/shared', () => ({ getCurrencyDisplayCode: value => value }));
jest.mock('@/utils/protected-bot', () => ({ clearProtectedBotRuntime: jest.fn() }));
jest.mock('../../constants/config', () => ({ config: () => ({ mainBlocks: [], workspaces: {} }) }));
jest.mock('../../constants/messages', () => ({ LogTypes: {} }));
jest.mock('../error-config', () => ({ error_message_map: () => ({}) }));
jest.mock('../observer', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../workspace', () => ({ removeLimitedBlocks: jest.fn() }));
jest.mock('../local-storage', () => ({ flushWorkspaceSave: jest.fn() }));
jest.mock('../../scratch/backward-compatibility', () => jest.fn());
jest.mock('../../scratch/dbot-store', () => ({ instance: {} }));
jest.mock('../../scratch/shared', () => ({ saveAs: jest.fn() }));

const source = (id, value) => `<xml><block type="math_number" id="${id}" x="87" y="129"><field name="NUM">${value}</field></block></xml>`;
const setup = async () => {
    window.Blockly = Blockly;
    installBuilderModeSerialization();
    const workspace = new Blockly.Workspace();
    workspace.asyncClear = async () => workspace.clear();
    workspace.setResizesEnabled = () => {};
    workspace.builder_mode = 'advanced';
    workspace.current_strategy_id = 'saved-advanced';
    workspace.current_strategy_revision = 4;
    await loadWorkspace(Blockly.utils.xml.textToDom(source('advanced', 47)), 'dbot-load-test', workspace);
    let app = { name: 'Advanced configured', protectedRuntime: { fixture: true } };
    const canSwitch = jest.fn(() => true);
    const applyRegistry = jest.fn();
    const session = new BuilderModeSession({
        workspace, canSwitch, applyRegistry, bindRegistry: jest.fn(),
        registries: { advanced: {}, deriv_default: {} },
        starters: { advanced: source('advanced-starter', 1), deriv_default: source('native-starter', 1) },
        hydrate: loadWorkspace, readAppState: () => app,
        restoreAppState: state => { app = state; }, onModeChanged: jest.fn(),
    });
    return { workspace, session, canSwitch, applyRegistry, readApp: () => app, editApp: state => { app = state; } };
};

it('restores both unsaved mode drafts, stable identities, revisions, layout and undo/redo stacks', async () => {
    const { workspace, session, readApp, editApp } = await setup();
    const undo = new Blockly.Events.BlockChange(workspace.getBlockById('advanced'), 'field', 'NUM', 46, 47);
    workspace.undoStack_ = [undo];
    workspace.redoStack_ = [];
    try {
        await session.switchTo('deriv_default', { name: 'Native draft' });
        const nativeId = workspace.current_strategy_id;
        workspace.getBlockById('native-starter').setFieldValue(9, 'NUM');
        editApp({ name: 'Native edited' });
        await session.switchTo('advanced');
        expect(workspace.current_strategy_id).toBe('saved-advanced');
        expect(workspace.current_strategy_revision).toBe(4);
        expect(workspace.getBlockById('advanced').getFieldValue('NUM')).toBe(47);
        expect(workspace.getBlockById('advanced').getRelativeToSurfaceXY()).toMatchObject({ x: 87, y: 129 });
        expect(workspace.undoStack_).toEqual([undo]);
        expect(readApp()).toEqual({ name: 'Advanced configured', protectedRuntime: { fixture: true } });
        await session.switchTo('deriv_default');
        expect(workspace.current_strategy_id).toBe(nativeId);
        expect(workspace.getBlockById('native-starter').getFieldValue('NUM')).toBe(9);
        expect(readApp().name).toBe('Native edited');
        expect(Blockly.Xml.workspaceToDom(workspace).getAttribute('builder_mode')).toBe('deriv_default');
    } finally { workspace.dispose(); }
});

it('blocks switching during execution without clearing the source or changing its registry', async () => {
    const { workspace, session, canSwitch, applyRegistry } = await setup();
    canSwitch.mockReturnValue(false);
    try {
        await expect(session.switchTo('deriv_default')).rejects.toThrow('Stop the bot');
        expect(workspace.getBlockById('advanced').getFieldValue('NUM')).toBe(47);
        expect(applyRegistry).not.toHaveBeenCalled();
    } finally { workspace.dispose(); }
});

it('rolls back mode, identity and configured fields when the target workspace cannot hydrate', async () => {
    const { workspace, session } = await setup();
    session.starters.deriv_default = '<xml><block type="math_number"><field name="LOST_SETTING">5</field></block></xml>';
    try {
        await expect(session.switchTo('deriv_default', { name: 'Native' })).rejects.toThrow('LOST_SETTING');
        expect(workspace.builder_mode).toBe('advanced');
        expect(workspace.current_strategy_id).toBe('saved-advanced');
        expect(workspace.getBlockById('advanced').getFieldValue('NUM')).toBe(47);
        expect(workspace.mode_is_switching).toBe(false);
    } finally { workspace.dispose(); }
});

it('does not clear the editor or switch registries when the outgoing draft cannot be durably saved', async () => {
    const { workspace, session, applyRegistry } = await setup();
    session.persistDraft = jest.fn().mockRejectedValue(new Error('Quota exceeded'));
    try {
        await expect(session.switchTo('deriv_default')).rejects.toThrow('Quota exceeded');
        expect(workspace.getBlockById('advanced').getFieldValue('NUM')).toBe(47);
        expect(workspace.current_strategy_id).toBe('saved-advanced');
        expect(applyRegistry).not.toHaveBeenCalled();
        expect(workspace.mode_is_switching).toBe(false);
    } finally { workspace.dispose(); }
});

it('preserves declared unused variables through serialization and both mode drafts', async () => {
    const { workspace, session } = await setup();
    workspace.createVariable('Unused configured variable', 'Number', 'unused-configured');
    try {
        const saved = Blockly.Xml.workspaceToDom(workspace);
        const unused = saved.querySelector('variable[id="unused-configured"]');
        expect(unused?.textContent).toBe('Unused configured variable');
        expect(unused?.getAttribute('type')).toBe('Number');
        await session.switchTo('deriv_default', { name: 'Native' });
        await session.switchTo('advanced');
        expect(workspace.getVariableById('unused-configured')?.name).toBe('Unused configured variable');
    } finally { workspace.dispose(); }
});

it('arranges only a newly opened starter, preserving existing mode layouts on subsequent switches', async () => {
    const { workspace, session } = await setup();
    const arrange = jest.fn(target => target.getTopBlocks(false).forEach(block => block.moveBy(0, 56)));
    session.arrangeStarter = arrange;
    try {
        await session.switchTo('deriv_default', { name: 'Native' });
        expect(arrange).toHaveBeenCalledTimes(1);
        expect(workspace.getBlockById('native-starter').getRelativeToSurfaceXY()).toMatchObject({ x: 87, y: 185 });
        await session.switchTo('advanced');
        expect(workspace.getBlockById('advanced').getRelativeToSurfaceXY()).toMatchObject({ x: 87, y: 129 });
        await session.switchTo('deriv_default');
        expect(arrange).toHaveBeenCalledTimes(1);
        expect(workspace.getBlockById('native-starter').getRelativeToSurfaceXY()).toMatchObject({ x: 87, y: 185 });
    } finally { workspace.dispose(); }
});
