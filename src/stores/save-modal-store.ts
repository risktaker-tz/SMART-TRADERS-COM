import { action, makeObservable, observable } from 'mobx';
import { DBOT_TABS } from '@/constants/bot-contents';
import { button_status } from '@/constants/button-status';
import {
    getSavedWorkspaces,
    observer as globalObserver,
    save,
    save_types,
    saveWorkspaceToRecent,
} from '@/external/bot-skeleton';
import { removeNextTag } from '@/external/bot-skeleton/utils/block-id-protection';
import { flushWorkspaceSave } from '@/external/bot-skeleton/utils/local-storage';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { getProtectedBotMessage, isProtectedBotWorkspace } from '@/utils/protected-bot';
import { localize } from '@deriv-com/translations';
import { TStrategy } from 'Types';
import RootStore from './root-store';

type IOnConfirmProps = {
    is_local: boolean;
    save_as_collection: boolean;
    bot_name: string;
};

interface ISaveModalStore {
    is_save_modal_open: boolean;
    button_status: { [key: string]: string } | string | number;
    bot_name: { [key: string]: string } | string;
    toggleSaveModal: () => void;
    validateBotName: (values: { bot_name: string }) => { [key: string]: string };
    onConfirmSave: ({ is_local, save_as_collection, bot_name }: IOnConfirmProps) => void;
    updateBotName: (bot_name: string) => void;
    setButtonStatus: (status: { [key: string]: string } | string | number) => void;
}



export default class SaveModalStore implements ISaveModalStore {
    root_store: RootStore;

    constructor(root_store: RootStore) {
        makeObservable(this, {
            is_save_modal_open: observable,
            button_status: observable,
            bot_name: observable,
            toggleSaveModal: action.bound,
            validateBotName: action.bound,
            onConfirmSave: action.bound,
            updateBotName: action.bound,
            onDriveConnect: action.bound,
            setButtonStatus: action.bound,
        });

        this.root_store = root_store;
    }
    is_save_modal_open = false;
    button_status: { [key: string]: string } | string | number = button_status.NORMAL;
    bot_name = '';

    toggleSaveModal = (): void => {
        if (!this.is_save_modal_open) {
            this.setButtonStatus(button_status.NORMAL);
        }

        this.is_save_modal_open = !this.is_save_modal_open;
    };

    validateBotName = (values: { bot_name: string }): { [key: string]: string } => {
        const errors: { [key: string]: string } = {};

        if (values.bot_name.trim() === '') {
            errors.bot_name = localize('Strategy name cannot be empty');
        }

        return errors;
    };

    addStrategyToWorkspace = async (
        workspace_id: string,
        is_local: boolean,
        save_as_collection: boolean,
        bot_name: string,
        xml: Element
    ) => {
        const type = save_as_collection ? save_types.UNSAVED : is_local ? save_types.LOCAL : save_types.GOOGLE_DRIVE;
        const selected = this.root_store.load_modal.selected_strategy;
        await saveWorkspaceToRecent(xml, type, {
            workspace_id, name: bot_name,
            expected_revision: selected?.id === workspace_id ? selected.revision ?? 0 : undefined,
        });
        this.root_store.dashboard.setStrategySaveType(type);
    };

    onConfirmSave = async ({ is_local, save_as_collection, bot_name }: IOnConfirmProps) => {
        const { load_modal, dashboard, google_drive } = this.root_store;
        const { selected_strategy } = load_modal;
        const { active_tab } = dashboard;
        const is_protected_dashboard_strategy =
            active_tab === DBOT_TABS.DASHBOARD && Boolean(selected_strategy?.smart_traders_protected_runtime);

        if (isProtectedBotWorkspace() || is_protected_dashboard_strategy) {
            this.setButtonStatus(button_status.NORMAL);
            botNotification(localize(getProtectedBotMessage()), undefined, {
                className: 'error-toast',
            });
            this.toggleSaveModal();
            return;
        }

        this.setButtonStatus(button_status.LOADING);
        try {
            await flushWorkspaceSave();
            const currentWorkspace = window.Blockly.derivWorkspace;
            const main_strategy = active_tab === DBOT_TABS.BOT_BUILDER ? null :
                (await getSavedWorkspaces()).find((strategy: TStrategy) => strategy.id === selected_strategy?.id);
            if (active_tab !== DBOT_TABS.BOT_BUILDER && !main_strategy) {
                throw new Error(localize('This strategy was deleted. Your current workspace has been retained.'));
            }
            const xml = main_strategy ? window.Blockly.utils.xml.textToDom(main_strategy.xml) :
                window.Blockly.Xml.workspaceToDom(currentWorkspace);
            xml.setAttribute('is_dbot', 'true');
            xml.setAttribute('collection', save_as_collection ? 'true' : 'false');

            await saveWorkspaceToRecent(xml, is_local ? save_types.LOCAL : save_types.GOOGLE_DRIVE, {
                name: bot_name,
                ...(main_strategy ? { workspace_id: main_strategy.id, expected_revision: main_strategy.revision ?? 0 } : {}),
            });

            const exported = xml.cloneNode(true) as Element;
            removeNextTag(exported);
            if (is_local) {
                save(bot_name, save_as_collection, exported);
            } else {
                await google_drive.saveFile({
                    name: bot_name,
                    content: window.Blockly.Xml.domToPrettyText(exported),
                    mimeType: 'application/xml',
                });
            }
            if (!main_strategy || main_strategy.id === currentWorkspace?.current_strategy_id) this.updateBotName(bot_name);
            this.root_store.dashboard.setStrategySaveType(is_local ? save_types.LOCAL : save_types.GOOGLE_DRIVE);
            this.setButtonStatus(button_status.COMPLETED);
            this.toggleSaveModal();
        } catch (error) {
            this.setButtonStatus(button_status.NORMAL);
            globalObserver.emit('ui.log.error', error instanceof Error ? error.message : String(error));
        }
    };

    updateBotName = (bot_name: string): void => {
        this.bot_name = bot_name;
    };

    onDriveConnect = async () => {
        const { google_drive } = this.root_store;

        if (google_drive.is_authorised) {
            google_drive.signOut();
        } else {
            google_drive.signIn();
        }
    };

    setButtonStatus = (status: { [key: string]: string } | string | number) => {
        this.button_status = status;
    };
}
