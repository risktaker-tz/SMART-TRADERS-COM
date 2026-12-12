import { DBOT_TABS } from '@/constants/bot-contents';
import { getSavedWorkspaces, observer, save, saveWorkspaceToRecent } from '@/external/bot-skeleton';
import SaveModalStore from '../save-modal-store';

jest.mock('@/external/bot-skeleton', () => ({
    getSavedWorkspaces: jest.fn(), observer: { emit: jest.fn() }, save: jest.fn(),
    saveWorkspaceToRecent: jest.fn(), save_types: { LOCAL: 'local', GOOGLE_DRIVE: 'google_drive', UNSAVED: 'unsaved' },
}));
jest.mock('@/external/bot-skeleton/utils/local-storage', () => ({ flushWorkspaceSave: jest.fn() }));
jest.mock('@/external/bot-skeleton/utils/block-id-protection', () => ({ removeNextTag: jest.fn() }));
jest.mock('@/components/bot-notification/bot-notification', () => ({ botNotification: jest.fn() }));
jest.mock('@/utils/protected-bot', () => ({ isProtectedBotWorkspace: () => false, getProtectedBotMessage: () => '' }));

const source = '<xml><block type="math_number"><field name="NUM">47</field></block></xml>';
const createStore = (active_tab = DBOT_TABS.BOT_BUILDER) => {
    const root = {
        load_modal: { selected_strategy: { id: 'other', revision: 2 } },
        dashboard: { active_tab, setStrategySaveType: jest.fn() }, google_drive: { saveFile: jest.fn() },
    };
    return new SaveModalStore(root as never);
};
beforeEach(() => {
    window.Blockly = {
        derivWorkspace: { current_strategy_id: 'editing' },
        utils: { xml: { textToDom: (xml: string) => new DOMParser().parseFromString(xml, 'application/xml').documentElement } },
        Xml: { workspaceToDom: () => new DOMParser().parseFromString(source, 'application/xml').documentElement },
    } as never;
});

it('does not export or report completion until the canonical write succeeds', async () => {
    let release!: () => void;
    (saveWorkspaceToRecent as jest.Mock).mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const store = createStore();
    store.is_save_modal_open = true;
    const saving = store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'Configured' });
    await Promise.resolve();
    expect(save).not.toHaveBeenCalled();
    expect(store.is_save_modal_open).toBe(true);
    release();
    await saving;
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.is_save_modal_open).toBe(false);
});

it('keeps the save dialog open on storage failure and never reports a successful export', async () => {
    (saveWorkspaceToRecent as jest.Mock).mockRejectedValueOnce(new Error('Quota exceeded'));
    const store = createStore();
    store.is_save_modal_open = true;
    await store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'Configured' });
    expect(save).not.toHaveBeenCalled();
    expect(store.is_save_modal_open).toBe(true);
    expect(observer.emit).toHaveBeenCalledWith('ui.log.error', 'Quota exceeded');
    expect(observer.emit).not.toHaveBeenCalledWith('Error', expect.anything());
});

it('renames the selected Dashboard source without renaming the unrelated editor draft', async () => {
    (getSavedWorkspaces as jest.Mock).mockResolvedValueOnce([{ id: 'other', xml: source, revision: 2 }]);
    const store = createStore(DBOT_TABS.DASHBOARD);
    store.bot_name = 'Editor draft';
    await store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'Other renamed' });
    expect(saveWorkspaceToRecent).toHaveBeenCalledWith(expect.any(Element), 'local', expect.objectContaining({
        workspace_id: 'other', expected_revision: 2, name: 'Other renamed',
    }));
    expect(store.bot_name).toBe('Editor draft');
});
