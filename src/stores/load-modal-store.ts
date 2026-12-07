import React from 'react';
import { action, computed, makeObservable, observable, reaction } from 'mobx';
import { v4 as uuidv4 } from 'uuid';
import {
    getSavedWorkspaces,
    load,
    save_types,
    saveWorkspaceToRecent,
} from '@/external/bot-skeleton';
import { DBOT_TABS } from '@/constants/bot-contents';
import { config } from '@/external/bot-skeleton/constants/config';
import { inject_workspace_options, updateXmlValues } from '@/external/bot-skeleton/scratch/utils';
import { restoreNextTag } from '@/external/bot-skeleton/utils/block-id-protection';
import { setSessionWorkspaceId } from '@/external/bot-skeleton/utils/workspace-selection';
import { resolveImportedBuilderMode } from '@/external/bot-skeleton/utils/builder-mode-loading';
import { isDbotRTL } from '@/external/bot-skeleton/utils/workspace';
import { clearProtectedBotRuntime, markWorkspaceAsProtectedBot } from '@/utils/protected-bot';
import { localize } from '@deriv-com/translations';
import { TStrategy } from 'Types';
import type { BlocklyBlock, BlocklyWorkspace, BlocklyXml } from '@/types/blockly.types';
import { tabs_title } from '../constants/load-modal';
import { waitForDomElement } from '../utils/dom-observer';
import RootStore from './root-store';

// Runtime-only Blockly members that are not part of the static type shims.
type TBlocklyBlockRuntime = BlocklyBlock & {
    getRelativeToSurfaceXY: () => { x: number; y: number };
};

type TBlocklyWorkspaceRuntime = BlocklyWorkspace & {
    getMetrics: () => { contentLeft: number; contentTop: number };
    scale?: number;
};

type TBlocklyXmlRuntime = BlocklyXml & {
    domToText: (dom: Element) => string;
};

const revealLoadedWorkspace = (workspace: BlocklyWorkspace) => {
    const reveal = () => {
        if (!workspace || !window.Blockly) return;

        window.Blockly.svgResize(workspace);

        window.requestAnimationFrame(() => {
            const top_blocks = workspace.getTopBlocks(true);
            const first_block = top_blocks?.[0];
            if (!first_block || !workspace.scrollbar) return;

            const xy = (first_block as TBlocklyBlockRuntime).getRelativeToSurfaceXY();
            const metrics = (workspace as TBlocklyWorkspaceRuntime).getMetrics();
            const scale = (workspace as TBlocklyWorkspaceRuntime).scale || 1;
            const margin = 24;
            const scroll_x = Math.max(0, xy.x * scale - metrics.contentLeft - margin);
            const scroll_y = Math.max(0, xy.y * scale - metrics.contentTop - margin);

            workspace.scrollbar.set(scroll_x, scroll_y);
            window.Blockly.svgResize(workspace);
        });
    };

    window.requestAnimationFrame(() => window.requestAnimationFrame(reveal));
};

const restoreProtectedStrategyRuntime = (strategy?: TStrategy) => {
    if (strategy?.smart_traders_protected_runtime) {
        markWorkspaceAsProtectedBot(strategy.smart_traders_protected_runtime);
    } else {
        clearProtectedBotRuntime();
    }
};

export default class LoadModalStore {
    root_store: RootStore;
    core: any;
    imported_strategy_type = 'pending';

    constructor(root_store: RootStore, core: any) {
        makeObservable(this, {
            active_index: observable,
            is_load_modal_open: observable,
            is_explanation_expand: observable,
            is_strategy_loaded: observable,
            is_delete_modal_open: observable,
            is_strategy_removed: observable,
            loaded_local_file: observable,
            recent_strategies: observable,
            dashboard_strategies: observable,
            selected_strategy_id: observable,
            current_workspace_id: observable,
            upload_id: observable,
            preview_workspace: computed,
            selected_strategy: computed,
            tab_name: computed,
            is_open_button_disabled: observable,
            setOpenButtonDisabled: action.bound,
            getSelectedStrategyID: action.bound,
            refreshStrategies: action.bound,
            loadStrategyToBuilder: action.bound,
            refreshStrategiesTheme: action.bound,
            handleFileChange: action.bound,
            loadFileFromRecent: action.bound,
            loadFileFromLocal: action.bound,
            imported_strategy_type: observable,
            onActiveIndexChange: action.bound,
            onDriveOpen: action.bound,
            onEntered: action.bound,
            onLoadModalClose: action.bound,
            onZoomInOutClick: action.bound,
            setActiveTabIndex: action.bound,
            setLoadedLocalFile: action.bound,
            setRecentStrategies: action.bound,
            setSelectedStrategyId: action.bound,
            toggleExplanationExpand: action.bound,
            toggleLoadModal: action.bound,
            toggleTourLoadModal: action.bound,
            readFile: action.bound,
            resetBotBuilderStrategy: action.bound,
            setDashboardStrategies: action.bound,
            updateListStrategies: action.bound,
            onToggleDeleteDialog: action,
            loadStrategyOnModalRecentPreview: action,
            loadStrategyOnBotBuilder: action,
            saveStrategyToLocalStorage: action,
            updateXmlValuesOnStrategySelection: action,
        });

        this.root_store = root_store;
        this.core = core;

        reaction(
            () => this.active_index,
            () => this.onActiveIndexChange()
        );
        reaction(
            () => this.is_load_modal_open,
            async is_load_modal_open => {
                if (is_load_modal_open) {
                    const saved_workspaces = await getSavedWorkspaces();
                    if (!saved_workspaces) return;
                    this.setRecentStrategies(saved_workspaces);
                    if (saved_workspaces.length > 0 && !this.selected_strategy_id) {
                        this.setSelectedStrategyId(saved_workspaces[0].id);
                    }
                } else {
                    this.onLoadModalClose();
                }
            }
        );
    }

    recent_workspace: BlocklyWorkspace | null = null;
    local_workspace: BlocklyWorkspace | null = null;
    private local_preview_generation = 0;
    private local_preview_ready_generation: number | null = null;

    active_index = 0;
    is_load_modal_open = false;
    is_explanation_expand = false;
    is_open_button_loading = false;
    is_open_button_disabled = false;
    loaded_local_file: File | null = null;
    recent_strategies: Array<TStrategy> = [];
    dashboard_strategies: Array<TStrategy> | [] = [];
    selected_strategy_id = '';
    // Read by dashboard/bot-list/recent-workspace for row highlighting; not
    // persisted by this store at runtime (type-level only).
    previewed_strategy_id?: string;
    is_strategy_loaded = false;
    is_delete_modal_open = false;
    is_strategy_removed = false;
    current_workspace_id = '';
    upload_id = '';

    get preview_workspace(): BlocklyWorkspace | null {
        if (this.tab_name === tabs_title.TAB_LOCAL) return this.local_workspace;
        if (this.tab_name === tabs_title.TAB_RECENT) return this.recent_workspace;
        return null;
    }

    get selected_strategy(): TStrategy {
        return (
            this.dashboard_strategies.find((ws: { id: string }) => ws.id === this.selected_strategy_id) ??
            this.dashboard_strategies[0]
        );
    }

    get tab_name(): string {
        if (this.core.ui.is_mobile) {
            if (this.active_index === 0) return tabs_title.TAB_LOCAL;
            if (this.active_index === 1) return tabs_title.TAB_GOOGLE;
        }
        if (this.active_index === 0) return tabs_title.TAB_RECENT;
        if (this.active_index === 1) return tabs_title.TAB_LOCAL;
        if (this.active_index === 2) return tabs_title.TAB_GOOGLE;
        return '';
    }

    setOpenButtonDisabled = (is_open_button_disabled: boolean) => {
        this.is_open_button_disabled = is_open_button_disabled;
    };

    getSelectedStrategyID = (current_workspace_id: string) => {
        this.current_workspace_id = current_workspace_id;
    };

    setDashboardStrategies = (strategies: Array<TStrategy>) => {
        this.dashboard_strategies = strategies;
        if (!strategies.length) {
            this.selected_strategy_id = '';
        }
    };

    getDashboardStrategies = async () => {
        const recent_strategies = await getSavedWorkspaces();
        this.setDashboardStrategies(recent_strategies);
    };

    onDriveOpen = async () => {
        const selected_mode = window.Blockly.derivWorkspace?.builder_mode ?? 'advanced';
        const { google_drive } = this.root_store;
        const { verifyGoogleDriveAccessToken } = google_drive;
        const result = await verifyGoogleDriveAccessToken();
        if (result === 'not_verified') return;

        if (google_drive) {
            google_drive.upload_id = uuidv4();
        }

        const { loadFile } = this.root_store.google_drive;
        const load_file = await loadFile();
        if (!load_file) return;
        const xml_doc = load_file?.xml_doc;
        const file_name = load_file?.file_name;
        await load({
            block_string: xml_doc,
            builder_mode: resolveImportedBuilderMode(xml_doc, selected_mode),
            file_name,
            workspace: window.Blockly.derivWorkspace,
            from: save_types.GOOGLE_DRIVE,
            drop_event: null,
            strategy_id: null,
            showIncompatibleStrategyDialog: null,
        });

        const { active_tab } = this.root_store.dashboard;
        if (active_tab === DBOT_TABS.BOT_BUILDER) this.toggleLoadModal();

        this.root_store.dashboard.is_dialog_open = false;
    };

    onEntered = (): void => {
        if (this.recent_strategies.length === 0 || this.tab_name !== tabs_title.TAB_RECENT) return;
        this.setOpenButtonDisabled(true);
        const { blockly_store } = this.root_store;
        const { setLoading } = blockly_store;
        setLoading(true);
        this.loadStrategyOnModalRecentPreview(this.selected_strategy_id);
        this.updateXmlValuesOnStrategySelection();
        this.setOpenButtonDisabled(false);
    };

    onLoadModalClose = (): void => {
        if (this.local_workspace) {
            this.local_workspace = null;
        }
        this.setActiveTabIndex(0); // Reset to first tab.
        this.setLoadedLocalFile(null);
    };

    onZoomInOutClick = (is_zoom_in: string): void => {
        if (this.preview_workspace) {
            this.preview_workspace.zoomCenter(is_zoom_in ? 1 : -1);
        }
    };

    setActiveTabIndex = (index: number): void => {
        this.active_index = index;
    };

    setLoadedLocalFile = (loaded_local_file: File | null): void => {
        this.local_preview_generation++;
        this.local_preview_ready_generation = null;
        this.loaded_local_file = loaded_local_file;
        this.setOpenButtonDisabled(true);
    };

    setRecentStrategies = (recent_strategies: TStrategy[]): void => {
        this.recent_strategies = recent_strategies;
    };

    refreshStrategies = (): void => {
        this.setRecentStrategies(this.recent_strategies);
    };

    setSelectedStrategyId = (selected_strategy_id: string): void => {
        this.selected_strategy_id = selected_strategy_id;
    };

    toggleExplanationExpand = (): void => {
        this.is_explanation_expand = !this.is_explanation_expand;
    };

    toggleLoadModal = (): void => {
        this.is_load_modal_open = !this.is_load_modal_open;
        this.recent_workspace?.dispose();
        this.recent_workspace = null;
        this.setLoadedLocalFile(null);
    };

    toggleTourLoadModal = (toggle = !this.is_load_modal_open) => {
        this.is_load_modal_open = toggle;
    };

    updateListStrategies = (workspaces: Array<TStrategy>): void => {
        if (workspaces) {
            this.setDashboardStrategies(workspaces);
            // Also sync to recent_strategies so both arrays stay in sync
            this.setRecentStrategies(workspaces);
        }
    };

    getSaveType = (save_type: { [key: string]: string } | string): string => {
        switch (save_type) {
            case save_types.UNSAVED:
                return localize('Unsaved');
            case save_types.LOCAL:
                return localize('Local');
            case save_types.GOOGLE_DRIVE:
                return localize('Google Drive');
            default:
                return localize('Unsaved');
        }
    };

    onToggleDeleteDialog = (is_delete_modal_open: boolean): void => {
        this.is_delete_modal_open = is_delete_modal_open;
    };

    resetBotBuilderStrategy = async () => {
        const workspace = window.Blockly.derivWorkspace;
        if (workspace && workspace.cached_xml) {
            const strategy_id = window.Blockly.utils.idGenerator.genUid();
            const result = await load({
                block_string: workspace.cached_xml.main,
                builder_mode: workspace.builder_mode ?? 'advanced',
                file_name: config().default_file_name,
                strategy_id,
                workspace, drop_event: {}, from: null, showIncompatibleStrategyDialog: false,
            });
            if (result?.error) throw new Error(result.error);
            workspace.strategy_to_load = workspace.cached_xml.main;
            this.selected_strategy_id = '';
            this.current_workspace_id = workspace.current_strategy_id ?? strategy_id;
        }
    };

    loadStrategyToBuilder = async (strategy: TStrategy) => {
        if (strategy?.id) {
            const latest = (await getSavedWorkspaces()).find((record: TStrategy) => record.id === strategy.id);
            if (!latest) throw new Error(localize('This strategy was deleted. Your current workspace has been retained.'));
            strategy = latest;
            if ((strategy.schemaVersion ?? 1) > 1) throw new Error(localize('This strategy format is unsupported. Its original source has been retained.'));
            const result = await load({
                block_string: strategy.xml,
                strategy_id: strategy.id,
                builder_mode: strategy.mode,
                file_name: strategy.name,
                workspace: window.Blockly?.derivWorkspace,
                from: strategy.save_type,
                drop_event: {},
                showIncompatibleStrategyDialog: false,
            });
            if (result?.error) throw new Error(result.error);
            restoreProtectedStrategyRuntime(strategy);
            if (window.Blockly.derivWorkspace) {
                (window.Blockly.derivWorkspace as any).current_strategy_revision = (strategy as any).revision ?? 0;
                window.Blockly.derivWorkspace.strategy_to_load = strategy.xml;
            }
        }
    };

    refreshStrategiesTheme = async () => {
        if (this.recent_workspace) {
            (this.recent_workspace as any).RTL = isDbotRTL();
        }
        await load({
            block_string: this.selected_strategy?.xml,
            builder_mode: this.selected_strategy?.mode,
            drop_event: {},
            workspace: this.recent_workspace,
            file_name: this.selected_strategy?.name,
            strategy_id: this.selected_strategy?.id,
            from: this.selected_strategy?.save_type,
            showIncompatibleStrategyDialog: false,
        });
    };

    loadFileFromRecent = async () => {
        this.is_open_button_loading = true;
        try {
            const selected = [...this.dashboard_strategies, ...this.recent_strategies]
                .find(strategy => strategy.id === this.selected_strategy_id);
            if (!selected) {
                throw new Error(localize('Select a saved strategy to open. Your current workspace has been retained.'));
            }
            await this.loadStrategyToBuilder(selected);
        } finally {
            this.is_open_button_loading = false;
        }
    };

    loadFileFromLocal = (): void => {
        this.is_open_button_loading = true;
        if (this.loaded_local_file) {
            this.readFile(false, {} as DragEvent, this.loaded_local_file);
        }
    };

    onActiveIndexChange = (): void => {
        this.setOpenButtonDisabled(true);
        if (this.tab_name === tabs_title.TAB_RECENT) {
            this.loadStrategyOnModalRecentPreview(this.selected_strategy_id);
            this.updateXmlValuesOnStrategySelection();
        } else if (this.recent_workspace) {
            const previous = this.recent_workspace;
            this.recent_workspace = null;
            setTimeout(() => {
                // Dispose of recent workspace when switching away from Recent tab.
                // Process in next cycle so user doesn't have to wait.
                previous.dispose();
            });
        }

        // The Local-tab dropzone is handled by the React onDrop handler in
        // components/load-modal/local.tsx. The imperative listener that used to live
        // here was dead code — its tag selector never matched the dropzone's class,
        // and its removeEventListener received a fresh anonymous function (a no-op).
        // Removed wholesale rather than "fixed" so drops are not processed twice
        // (audit PERF-004).

        // Dispose of local workspace when switching away from Local tab.
        if (this.tab_name !== tabs_title.TAB_LOCAL) {
            const previous = this.local_workspace;
            this.local_workspace = null;
            this.setLoadedLocalFile(null);
            setTimeout(() => {
                previous?.dispose();
            }, 0);
        }

        this.setOpenButtonDisabled(false);
    };

    handleFileChange = (
        event: React.MouseEvent | React.FormEvent<HTMLFormElement> | DragEvent,
        is_body = true
    ): boolean => {
        this.imported_strategy_type = 'pending';
        this.upload_id = uuidv4();
        let files;
        if (event.type === 'drop') {
            event.stopPropagation();
            event.preventDefault();
            ({ files } = (event as any).dataTransfer);
        } else {
            ({ files } = (event.target as any));
        }

        const [file] = files;

        if (!is_body) {
            if (file.name.includes('xml')) {
                this.setLoadedLocalFile(file);
                this.getDashboardStrategies();
            } else {
                return false;
            }
        }
        this.readFile(!is_body, event as DragEvent, file);
        (event.target as HTMLInputElement).value = '';
        return true;
    };

    readFile = (is_preview: boolean, drop_event: DragEvent, file: File): void => {
        const generation = ++this.local_preview_generation;
        this.local_preview_ready_generation = null;
        this.setOpenButtonDisabled(true);
        const reader = new FileReader();
        const file_name = file?.name.replace(/\.[^/.]+$/, '') || '';
        const selected_mode = window.Blockly.derivWorkspace?.builder_mode ?? 'advanced';

        reader.onload = action(async e => {
            if (generation !== this.local_preview_generation) return;
            const load_options = {
                block_string: e?.target?.result,
                drop_event,
                from: save_types.LOCAL,
                workspace: null as BlocklyWorkspace | null,
                file_name,
                strategy_id: '',
                showIncompatibleStrategyDialog: false,
                builder_mode: undefined as string | undefined,
            };
            try {
                load_options.builder_mode = resolveImportedBuilderMode(load_options.block_string, selected_mode);
                if (is_preview) {
                    await this.loadStrategyOnModalLocalPreview(load_options, generation);
                } else {
                    const workspace = window.Blockly.derivWorkspace;
                    if (!workspace) throw new Error(localize('Wait for Bot Builder to finish loading.'));
                    const result = await load({ ...load_options, workspace });
                    if (result?.error) throw new Error(result.error);
                    if (generation !== this.local_preview_generation || window.Blockly.derivWorkspace !== workspace) return;
                    await saveWorkspaceToRecent(window.Blockly.Xml.workspaceToDom(workspace), save_types.LOCAL, { name: file_name });
                }
            } catch (error) {
                if (generation === this.local_preview_generation) {
                    this.setOpenButtonDisabled(true);
                    this.root_store.run_panel.showErrorMessage(error instanceof Error ? error.message : String(error));
                }
            }
        });
        reader.onerror = () => {
            if (generation !== this.local_preview_generation) return;
            this.setOpenButtonDisabled(true);
            this.root_store.run_panel.showErrorMessage(localize('The selected file could not be read. Your current strategy has been retained.'));
        };

        reader.readAsText(file);
    };

    saveStrategyToLocalStorage = async () => {
        const { save_modal } = this.root_store;
        const { updateBotName } = save_modal;
        const xmlValues = window.Blockly.xmlValues;
        if (!xmlValues) return;
        const { convertedDom, from, file_name } = xmlValues;
        updateBotName(file_name || '');
        const saved = await saveWorkspaceToRecent(convertedDom, from);
        this.setSelectedStrategyId(saved.id);
    };

    loadStrategyOnBotBuilder = async () => {
        if (this.tab_name === tabs_title.TAB_LOCAL && this.local_preview_ready_generation !== this.local_preview_generation) {
            throw new Error(localize('Wait for a valid preview of the selected file before opening it. Your current strategy has been retained.'));
        }
        const xmlValues = window.Blockly.xmlValues;
        if (!xmlValues) return;
        
        const {
            strategy_id = window.Blockly.utils.idGenerator.genUid(),
            convertedDom,
        } = xmlValues;
        const derivWorkspace = window.Blockly.derivWorkspace;
        const resolved_strategy_id = strategy_id || window.Blockly.utils.idGenerator.genUid();
        
        if (!derivWorkspace) return;

        const result = await load({
            block_string: (window.Blockly.Xml as TBlocklyXmlRuntime).domToText(convertedDom),
            builder_mode: xmlValues.builder_mode,
            workspace: derivWorkspace,
            strategy_id: resolved_strategy_id,
            file_name: xmlValues.file_name,
            from: xmlValues.from,
            show_snackbar: false,
            drop_event: {},
            showIncompatibleStrategyDialog: false,
        });
        if (result?.error) throw new Error(result.error);
        revealLoadedWorkspace(derivWorkspace);
        derivWorkspace.clearUndo();
        derivWorkspace.current_strategy_id = resolved_strategy_id;
        derivWorkspace.strategy_to_load = (window.Blockly.Xml as TBlocklyXmlRuntime).domToText(convertedDom);
        setSessionWorkspaceId(resolved_strategy_id);
    };

    updateXmlValuesOnStrategySelection = () => {
        // Check both recent_strategies and dashboard_strategies since dashboard uses dashboard_strategies
        const has_strategies = this.recent_strategies.length > 0 || this.dashboard_strategies.length > 0;
        if (!has_strategies || !this.selected_strategy?.xml) return;
        try {
            const xmlDom = window.Blockly.utils.xml.textToDom(this.selected_strategy.xml);
            // Restore missing <next> tag if it was removed (for compatibility)
            restoreNextTag(xmlDom);
            updateXmlValues({
                strategy_id: this.selected_strategy_id,
                convertedDom: xmlDom,
                file_name: this.selected_strategy?.name,
                from: this.selected_strategy?.save_type || save_types.UNSAVED,
                builder_mode: this.selected_strategy?.mode,
                smart_traders_protected_runtime: this.selected_strategy?.smart_traders_protected_runtime || null,
            });
        } catch (error) {
            console.error('Error parsing strategy XML:', error);
            // Don't break the UI, just skip this strategy
        }
    };

    loadStrategyOnModalRecentPreview = async (workspace_id: any) => {
        this.setOpenButtonDisabled(true);
        if (this.recent_strategies.length === 0 || this.tab_name !== tabs_title.TAB_RECENT) return;

        const { blockly_store } = this.root_store;
        const { setLoading } = blockly_store;

        const inject_options = { ...inject_workspace_options, theme: window.Blockly.Themes?.zelos_renderer };

        this.setLoadedLocalFile(null);
        this.setSelectedStrategyId(workspace_id);

        await waitForDomElement('#load-strategy__blockly-container');
        const ref_preview = document.getElementById('load-strategy__blockly-container');

        if (this.tab_name !== tabs_title.TAB_RECENT || this.selected_strategy_id !== workspace_id) return;

        if (ref_preview && this.selected_strategy?.xml) {
            if (!this.recent_workspace) {
                this.recent_workspace = window.Blockly.inject(ref_preview, inject_options);
            }
            if (this.recent_workspace) {
                this.recent_workspace.RTL = isDbotRTL();

                if (this.selected_strategy_id !== workspace_id) return;
                const selected = this.selected_strategy;
                await load({
                    block_string: selected.xml, builder_mode: selected.mode,
                    workspace: this.recent_workspace, strategy_id: selected.id, file_name: selected.name,
                    from: selected.save_type, drop_event: {}, show_snackbar: false,
                    showIncompatibleStrategyDialog: false,
                });
            }
        }
        setLoading(false);
        this.setOpenButtonDisabled(false);
    };

    loadStrategyOnModalLocalPreview = async (load_options: any, generation = this.local_preview_generation) => {
        if (generation !== this.local_preview_generation) return false;
        this.setOpenButtonDisabled(true);
        const injectWorkspace = { ...inject_workspace_options, theme: window.Blockly.Themes?.zelos_renderer };

        await waitForDomElement('#load-strategy__blockly-container');
        if (generation !== this.local_preview_generation) return false;
        const ref_preview = document.getElementById('load-strategy__blockly-container');
        // waitForDomElement resolves null if the container never renders (bounded
        // wait — audit PERF-004); degrade gracefully instead of injecting null.
        if (ref_preview && !this.local_workspace)
            this.local_workspace = window.Blockly.inject(ref_preview, injectWorkspace);

        load_options.workspace = this.local_workspace;
        if (!load_options.workspace) return false;

        if (load_options.workspace) {
            (load_options.workspace as any).RTL = isDbotRTL();
        }

        const result = await load({ ...load_options, show_snackbar: false });
        if (generation !== this.local_preview_generation || load_options.workspace !== this.local_workspace) {
            if (this.tab_name === tabs_title.TAB_LOCAL && this.local_preview_ready_generation !== this.local_preview_generation) {
                this.setOpenButtonDisabled(true);
            }
            return false;
        }
        this.local_preview_ready_generation = result?.error ? null : generation;
        this.setOpenButtonDisabled(!!result?.error);
        return !result?.error;
    };
}
