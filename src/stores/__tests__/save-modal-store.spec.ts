import { DBOT_TABS } from '@/constants/bot-contents';
import localForage from 'localforage';
import { getSavedWorkspaces, save, saveWorkspaceToRecent } from '@/external/bot-skeleton';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { isProtectedBotWorkspace } from '@/utils/protected-bot';
import type RootStore from '../root-store';
import SaveModalStore from '../save-modal-store';

jest.mock('localforage', () => ({
    __esModule: true,
    default: { setItem: jest.fn(() => Promise.resolve()), getItem: jest.fn(() => Promise.resolve(null)) },
}));

jest.mock('lz-string', () => ({
    __esModule: true,
    default: { compress: jest.fn((value: string) => value), decompress: jest.fn((value: string) => value) },
}));

jest.mock('@/external/bot-skeleton', () => ({
    __esModule: true,
    getSavedWorkspaces: jest.fn(),
    observer: { emit: jest.fn() },
    save: jest.fn(),
    save_types: { UNSAVED: 'unsaved', LOCAL: 'local', GOOGLE_DRIVE: 'google drive' },
    saveWorkspaceToRecent: jest.fn(),
}));

jest.mock('@/external/bot-skeleton/utils/block-id-protection', () => ({
    __esModule: true,
    removeNextTag: jest.fn(),
    restoreNextTag: jest.fn(),
}));

jest.mock('@/components/bot-notification/bot-notification', () => ({
    __esModule: true,
    botNotification: jest.fn(),
}));

jest.mock('@/utils/protected-bot', () => ({
    __esModule: true,
    getProtectedBotMessage: jest.fn(() => 'protected-message'),
    isProtectedBotWorkspace: jest.fn(() => false),
}));

const dom_for = (xml_text: string) => ({
    cloneNode: jest.fn(() => ({ setAttribute: jest.fn() })),
    setAttribute: jest.fn(),
    xml_text,
} as unknown as Element);

const makeRootStore = (overrides: Record<string, unknown> = {}) =>
    ({
        load_modal: {
            selected_strategy_id: '',
            selected_strategy: undefined,
            getSaveType: jest.fn(() => 'Local'),
            setRecentStrategies: jest.fn(),
            loadStrategyToBuilder: jest.fn(),
        },
        dashboard: {
            active_tab: DBOT_TABS.DASHBOARD,
            setStrategySaveType: jest.fn(),
        },
        google_drive: { saveFile: jest.fn() },
        ...overrides,
    } as unknown as RootStore);

const used_bot = {
    id: 'bot-1',
    name: 'My Bot',
    xml: '<xml id="bot-1"/>',
    save_type: 'unsaved',
    has_run: true,
    last_run_at: 42,
    strategy_signature: 'sig-1',
    smart_traders_protected_runtime: null,
};

describe('SaveModalStore persistence integrity', () => {
    beforeEach(() => {
        (window as unknown as { Blockly: unknown }).Blockly = {
            Xml: { domToText: jest.fn(() => '<xml-text/>'), workspaceToDom: jest.fn(() => dom_for('<builder-xml/>')) },
            utils: { xml: { textToDom: jest.fn((text: string) => dom_for(text)) }, genUid: jest.fn(() => 'gen-1') },
        };
        (getSavedWorkspaces as jest.Mock).mockReset();
        (save as jest.Mock).mockReset();
        (botNotification as jest.Mock).mockReset();
        (isProtectedBotWorkspace as jest.Mock).mockReturnValue(false);
    });

    it('preserves run-state and protection metadata when re-saving an existing bot', async () => {
        (getSavedWorkspaces as jest.Mock).mockResolvedValue([{ ...used_bot }]);
        const root_store = makeRootStore();
        const store = new SaveModalStore(root_store);

        await store.addStrategyToWorkspace('bot-1', true, false, 'Renamed Bot', dom_for('<xml id="bot-1"/>'));

        expect(localForage.setItem).toHaveBeenCalledWith('saved_workspaces', expect.any(String));
        const persisted = JSON.parse((localForage.setItem as jest.Mock).mock.calls[0][1]);
        expect(persisted).toHaveLength(1);
        expect(persisted[0]).toMatchObject({
            id: 'bot-1',
            name: 'Renamed Bot',
            xml: '<xml-text/>',
            save_type: 'local',
            // The fields whose loss made saved bots vanish from the dashboard:
            has_run: true,
            last_run_at: 42,
            strategy_signature: 'sig-1',
        });
        expect(root_store.load_modal.setRecentStrategies).toHaveBeenCalled();
    });

    it('saves the selected dashboard bot to the device without reloading the builder', async () => {
        (getSavedWorkspaces as jest.Mock).mockResolvedValue([{ ...used_bot }]);
        const root_store = makeRootStore({
            load_modal: {
                selected_strategy_id: 'bot-1',
                selected_strategy: used_bot,
                getSaveType: jest.fn(() => 'Local'),
                setRecentStrategies: jest.fn(),
                loadStrategyToBuilder: jest.fn(),
            },
        });
        const store = new SaveModalStore(root_store);

        await store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'My Bot' });

        expect(save).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenCalledWith('My Bot', false, expect.anything());
        // A dashboard save must never force the bot into the builder.
        expect(root_store.load_modal.loadStrategyToBuilder).not.toHaveBeenCalled();
        expect(localForage.setItem).toHaveBeenCalledWith('saved_workspaces', expect.any(String));
        expect(store.is_save_modal_open).toBe(true);
    });

    it('refuses to save when the selection no longer matches a stored bot', async () => {
        (getSavedWorkspaces as jest.Mock).mockResolvedValue([{ ...used_bot }]);
        const root_store = makeRootStore({
            load_modal: {
                selected_strategy_id: 'ghost-id',
                selected_strategy: used_bot,
                getSaveType: jest.fn(() => 'Local'),
                setRecentStrategies: jest.fn(),
                loadStrategyToBuilder: jest.fn(),
            },
        });
        const store = new SaveModalStore(root_store);

        await store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'Whatever' });

        expect(save).not.toHaveBeenCalled();
        expect(localForage.setItem).not.toHaveBeenCalled();
        expect(botNotification).toHaveBeenCalledWith(expect.stringContaining("couldn't find the selected bot"), undefined, {
            className: 'error-toast',
        });
        expect(store.is_save_modal_open).toBe(false);
    });

    it('blocks saving a dashboard bot that carries protected runtime state', async () => {
        const protected_bot = { ...used_bot, smart_traders_protected_runtime: { source: 'smart-traders-protected' } };
        (getSavedWorkspaces as jest.Mock).mockResolvedValue([protected_bot]);
        const root_store = makeRootStore({
            load_modal: {
                selected_strategy_id: 'bot-1',
                selected_strategy: protected_bot,
                getSaveType: jest.fn(() => 'Local'),
                setRecentStrategies: jest.fn(),
                loadStrategyToBuilder: jest.fn(),
            },
        });
        const store = new SaveModalStore(root_store);

        await store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'My Bot' });

        expect(save).not.toHaveBeenCalled();
        expect(botNotification).toHaveBeenCalledWith('protected-message', undefined, { className: 'error-toast' });
    });

    it('still routes builder-tab saves through the recent-workspace auto-save', async () => {
        const root_store = makeRootStore({
            dashboard: { active_tab: DBOT_TABS.BOT_BUILDER, setStrategySaveType: jest.fn() },
            load_modal: {
                selected_strategy_id: '',
                selected_strategy: undefined,
                getSaveType: jest.fn(() => 'Local'),
                setRecentStrategies: jest.fn(),
                loadStrategyToBuilder: jest.fn(),
            },
        });
        const store = new SaveModalStore(root_store);

        await store.onConfirmSave({ is_local: true, save_as_collection: false, bot_name: 'Builder Bot' });

        expect(save).toHaveBeenCalledTimes(1);
        expect(saveWorkspaceToRecent).toHaveBeenCalledTimes(1);
        expect(root_store.load_modal.loadStrategyToBuilder).not.toHaveBeenCalled();
    });
});
