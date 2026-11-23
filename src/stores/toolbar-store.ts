import { action, makeObservable, observable } from 'mobx';
import { config, load, saveWorkspaceToRecent } from '@/external/bot-skeleton';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { loadWorkspace } from '@/external/bot-skeleton/scratch/utils';
import { BuilderModeSession } from '@/external/bot-skeleton/utils/builder-mode-session';
import { arrangeBuilderStarter } from '@/external/bot-skeleton/utils/builder-starter-layout';
import { getBuilderModeDrafts, rememberBuilderModeDraft, setSessionWorkspaceId } from '@/external/bot-skeleton/utils/workspace-selection';
import { readStrategies } from '@/external/bot-skeleton/utils/strategy-repository';
import { clearProtectedBotRuntime, getProtectedBotRuntime, markWorkspaceAsProtectedBot } from '@/utils/protected-bot';
import { flushWorkspaceSave } from '@/external/bot-skeleton/utils/local-storage';
import RootStore from './root-store';

interface IToolbarStore {
    is_animation_info_modal_open: boolean;
    is_dialog_open: boolean;
    file_name: string;
    has_undo_stack: boolean;
    has_redo_stack: boolean;
    is_reset_button_clicked: boolean;
    onResetClick: () => void;
    closeResetDialog: () => void;
    onResetOkButtonClick: () => void;
    onSortClick: () => void;
    onUndoClick: (is_redo: boolean) => void;
    onZoomInOutClick: (is_zoom_in: boolean) => void;
    resetDefaultStrategy: () => void;
    setHasUndoStack: () => void;
    setHasRedoStack: () => void;
}

export default class ToolbarStore implements IToolbarStore {
    root_store: RootStore;

    constructor(root_store: RootStore) {
        makeObservable(this, {
            is_animation_info_modal_open: observable,
            is_dialog_open: observable,
            file_name: observable,
            has_undo_stack: observable,
            has_redo_stack: observable,
            is_reset_button_clicked: observable,
            builder_mode: observable,
            is_mode_switching: observable,
            setBuilderMode: action.bound,
            setModeSwitching: action.bound,
            onResetClick: action.bound,
            closeResetDialog: action.bound,
            onResetOkButtonClick: action.bound,
            onUndoClick: action.bound,
            resetDefaultStrategy: action.bound,
            setHasUndoStack: action.bound,
            setHasRedoStack: action.bound,
        });

        this.root_store = root_store;
    }

    is_animation_info_modal_open = false;
    is_dialog_open = false;
    file_name = config().default_file_name;
    has_undo_stack = false;
    has_redo_stack = false;
    is_reset_button_clicked = false;
    builder_mode: 'advanced' | 'deriv_default' = 'advanced';
    is_mode_switching = false;
    default_toolbox_xml = '';
    mode_session: BuilderModeSession | undefined;
    registry_module: typeof import('@/external/bot-skeleton/deriv-default/registry') | undefined;
    preparing_modes: Promise<void> | undefined;

    setBuilderMode = (mode: 'advanced' | 'deriv_default') => {
        this.builder_mode = mode;
        this.root_store.flyout.setVisibility(false);
        setSessionWorkspaceId(window.Blockly.derivWorkspace?.current_strategy_id);
        this.setHasUndoStack();
        this.setHasRedoStack();
    };

    setModeSwitching = (switching: boolean) => { this.is_mode_switching = switching; };

    canSwitchBuilder = () => !this.root_store.run_panel.is_running &&
        !this.root_store.run_panel.has_open_contract &&
        !(this.root_store.dbot as { is_bot_running?: boolean }).is_bot_running && !api_base.is_stopping;

    readBuilderAppState = () => ({
        name: this.root_store.save_modal.bot_name,
        current_workspace_id: this.root_store.load_modal.current_workspace_id,
        selected_strategy_id: this.root_store.load_modal.selected_strategy_id,
        save_type: this.root_store.dashboard.strategy_save_type,
        protectedRuntime: getProtectedBotRuntime(),
        xmlValues: window.Blockly.xmlValues ? { ...window.Blockly.xmlValues } : undefined,
    });

    restoreBuilderAppState = (state: ReturnType<ToolbarStore['readBuilderAppState']>) => {
        this.root_store.save_modal.updateBotName(state.name);
        this.root_store.load_modal.current_workspace_id = state.current_workspace_id;
        this.root_store.load_modal.setSelectedStrategyId(state.selected_strategy_id);
        this.root_store.dashboard.setStrategySaveType(state.save_type);
        clearProtectedBotRuntime();
        window.Blockly.xmlValues = state.xmlValues ? { ...state.xmlValues } : undefined;
        if (state.protectedRuntime) markWorkspaceAsProtectedBot(state.protectedRuntime);
    };

    prepareBuilderModes = () => {
        if (this.mode_session?.workspace === window.Blockly.derivWorkspace) return Promise.resolve();
        if (this.preparing_modes) return this.preparing_modes;
        const prepare = this.initializeBuilderModes();
        this.preparing_modes = prepare;
        void prepare.finally(() => { if (this.preparing_modes === prepare) this.preparing_modes = undefined; }).catch(() => {});
        return prepare;
    };

    initializeBuilderModes = async () => {
        const workspace = window.Blockly.derivWorkspace;
        if (!workspace) throw new Error('Wait for Bot Builder to finish loading.');
        if (this.mode_session?.workspace === workspace) return;
        const [registry, toolbox, starter] = await Promise.all([
            import('@/external/bot-skeleton/deriv-default/registry'),
            import('@/external/bot-skeleton/deriv-default/toolbox-items'),
            import('@/external/bot-skeleton/deriv-default/starter.xml'),
        ]);
        if (window.Blockly.derivWorkspace !== workspace) throw new Error('The editor changed while its builder mode was loading.');
        const advanced = {
            blocks: { ...window.Blockly.Blocks },
            generators: { ...window.Blockly.JavaScript.javascriptGenerator.forBlock },
        };
        const native = registry.createOfficialRegistry();
        // Native selectors use the application's authenticated market/API adapter.
        native.blocks.trade_definition_tradetype = {
            ...native.blocks.trade_definition_tradetype,
            onchange: advanced.blocks.trade_definition_tradetype.onchange,
        };
        const mode_session = new BuilderModeSession({
            workspace,
            registries: { advanced, deriv_default: native },
            starters: { advanced: workspace.cached_xml!.main, deriv_default: starter.default },
            hydrate: loadWorkspace,
            applyRegistry: registry.applyBuilderRegistry,
            bindRegistry: registry.bindWorkspaceRegistry,
            canSwitch: this.canSwitchBuilder,
            readAppState: this.readBuilderAppState,
            restoreAppState: this.restoreBuilderAppState,
            onModeChanged: this.setBuilderMode,
            arrangeStarter: arrangeBuilderStarter,
            persistDraft: async (draft: { mode: string; xml: string; id: string; revision: number; appState: ReturnType<ToolbarStore['readBuilderAppState']> }) => {
                const saved = await saveWorkspaceToRecent(window.Blockly.utils.xml.textToDom(draft.xml), 'unsaved', {
                    workspace_id: draft.id, expected_revision: draft.revision, name: draft.appState.name,
                    protected_runtime: draft.appState.protectedRuntime,
                });
                rememberBuilderModeDraft(draft.mode, draft.id);
                return saved;
            },
        });
        const records = getBuilderModeDrafts(await readStrategies());
        if (window.Blockly.derivWorkspace !== workspace) throw new Error('The editor changed while its builder mode was loading.');
        for (const record of records) {
            mode_session.drafts.set(record.mode ?? 'advanced', {
                mode: record.mode ?? 'advanced', xml: record.xml, id: record.id, revision: record.revision ?? 0,
                undo: [], redo: [],
                appState: {
                    name: record.name, current_workspace_id: record.id, selected_strategy_id: record.id,
                    save_type: record.save_type, protectedRuntime: record.smart_traders_protected_runtime ?? null,
                    xmlValues: { strategy_id: record.id, file_name: record.name, from: record.save_type,
                        convertedDom: window.Blockly.utils.xml.textToDom(record.xml) },
                },
            });
        }
        registry.bindWorkspaceRegistry(workspace, advanced);
        this.registry_module = registry;
        this.default_toolbox_xml = toolbox.ToolboxItems();
        this.mode_session = mode_session;
    };

    switchBuilderMode = async (mode: 'advanced' | 'deriv_default', fromLoad = false) => {
        if (mode === this.builder_mode) return;
        if (this.is_mode_switching || !this.canSwitchBuilder()) {
            throw new Error('Stop the bot before switching builders.');
        }
        const workspace = window.Blockly.derivWorkspace;
        if (!workspace) throw new Error('Wait for Bot Builder to finish loading.');
        if (!fromLoad && workspace.strategy_load_pending) throw new Error('Wait for the strategy to finish loading before switching builders.');
        this.setModeSwitching(true);
        workspace.mode_is_preparing = true;
        this.root_store.blockly_store.setLoading(true);
        try {
            await this.prepareBuilderModes();
            await this.mode_session!.switchTo(mode, {
                name: config().default_file_name, current_workspace_id: '', selected_strategy_id: '',
                save_type: 'unsaved', protectedRuntime: null, xmlValues: undefined,
            }, { persistTarget: !fromLoad });
        } finally {
            workspace.mode_is_preparing = false;
            this.setModeSwitching(false);
            this.root_store.blockly_store.setLoading(false);
        }
    };

    toggleBuilderMode = async () => {
        try {
            await this.switchBuilderMode(this.builder_mode === 'advanced' ? 'deriv_default' : 'advanced');
        } catch (error) {
            this.root_store.run_panel.showErrorMessage(error instanceof Error ? error.message : String(error));
        }
    };

    rollbackBuilderMode = async (mode: 'advanced' | 'deriv_default') => {
        const draft = this.mode_session?.drafts.get(mode);
        const workspace = window.Blockly.derivWorkspace;
        if (!draft || !workspace || !this.canSwitchBuilder()) throw new Error('The previous editor snapshot is unavailable.');
        workspace.mode_is_switching = true;
        this.setModeSwitching(true);
        try { await this.mode_session!.restore(draft); }
        finally { workspace.mode_is_switching = false; this.setModeSwitching(false); }
    };

    setResetButtonState = (is_reset_button_clicked: boolean): void => {
        this.is_reset_button_clicked = is_reset_button_clicked;
    };

    onResetClick = (): void => {
        this.is_dialog_open = true;
    };

    closeResetDialog = (): void => {
        this.is_dialog_open = false;
    };

    onResetOkButtonClick = async () => {
        this.setResetButtonState(true);
        try {
            await this.resetDefaultStrategy();
            this.is_dialog_open = false;
        } catch (error) {
            this.root_store.run_panel.showErrorMessage(error instanceof Error ? error.message : String(error));
        } finally {
            this.setResetButtonState(false);
        }
    };

    resetDefaultStrategy = async () => {
        const workspace = window.Blockly.derivWorkspace!;
        await flushWorkspaceSave();
        const strategy_id = window.Blockly.utils.idGenerator.genUid();
        const result = await load({
            block_string: workspace.cached_xml!.main,
            builder_mode: workspace.builder_mode ?? 'advanced',
            file_name: config().default_file_name,
            workspace,
            drop_event: null,
            strategy_id,
            from: null,
            showIncompatibleStrategyDialog: null,
        });
        if (result?.error) throw new Error(result.error);
        clearProtectedBotRuntime();
        const saved = await saveWorkspaceToRecent(window.Blockly.Xml.workspaceToDom(workspace), 'unsaved', {
            name: config().default_file_name, protected_runtime: null, expected_revision: 0,
        });
        workspace.strategy_to_load = saved.xml;
        setSessionWorkspaceId(workspace.current_strategy_id);
        rememberBuilderModeDraft(workspace.builder_mode ?? 'advanced', saved.id);
        this.setResetButtonState(false);
    };

    onSortClick = () => {
        const {
            workspaces: {
                indentWorkspace: { x, y },
            },
        } = config();
        window.Blockly.derivWorkspace!.cleanUp(x, y);
    };

    onUndoClick = (is_redo: boolean): void => {
        window.Blockly.Events.setGroup('undo_clicked');
        window.Blockly.derivWorkspace!.undo(is_redo);
        window.Blockly.svgResize(window.Blockly.derivWorkspace!); // Called for CommentDelete event.
        this.setHasRedoStack();
        this.setHasUndoStack();
        window.Blockly.Events.setGroup(false);
    };

    onZoomInOutClick = (is_zoom_in: boolean): void => {
        const workspace = window.Blockly.derivWorkspace!;
        const metrics = workspace.getMetrics();
        const addition = is_zoom_in ? 1 : -1;

        workspace.zoom(metrics.viewWidth / 2, metrics.viewHeight / 2, addition);
    };

    setHasUndoStack = (): void => {
        this.has_undo_stack = (window.Blockly.derivWorkspace?.undoStack_?.length as number) > 0;
    };

    setHasRedoStack = (): void => {
        this.has_redo_stack = (window.Blockly.derivWorkspace?.redoStack_?.length as number) > 0;
    };
}
