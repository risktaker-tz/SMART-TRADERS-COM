import { flushWorkspaceSave } from './local-storage';

export const BUILDER_MODES = ['advanced', 'deriv_default'];
/** @returns {Promise<{revision?: number} | undefined>} */
const skipDraftPersistence = async _draft => undefined;
const keepStarterLayout = (_workspace, _mode) => {};

// Editor state only. This controller never starts, stops or alters a trading engine.
export class BuilderModeSession {
    constructor({ workspace, registries, starters, hydrate, canSwitch, readAppState, restoreAppState, onModeChanged, applyRegistry, bindRegistry, persistDraft = skipDraftPersistence, arrangeStarter = keepStarterLayout }) {
        this.workspace = workspace;
        this.registries = registries;
        this.starters = starters;
        this.hydrate = hydrate;
        this.canSwitch = canSwitch;
        this.readAppState = readAppState;
        this.restoreAppState = restoreAppState;
        this.onModeChanged = onModeChanged;
        this.applyRegistry = applyRegistry;
        this.bindRegistry = bindRegistry;
        this.persistDraft = persistDraft;
        this.arrangeStarter = arrangeStarter;
        this.drafts = new Map();
    }

    snapshot() {
        const workspace = this.workspace;
        const mode = workspace.builder_mode ?? 'advanced';
        const xml = window.Blockly.Xml.workspaceToDom(workspace);
        xml.setAttribute('builder_mode', mode);
        return {
            mode, xml: window.Blockly.Xml.domToText(xml),
            id: workspace.current_strategy_id, revision: workspace.current_strategy_revision ?? 0,
            undo: [...workspace.undoStack_ || []], redo: [...workspace.redoStack_ || []],
            scale: workspace.scale, scrollX: workspace.scrollX, scrollY: workspace.scrollY,
            appState: this.readAppState(),
        };
    }

    async restore(draft) {
        const workspace = this.workspace;
        await workspace.asyncClear();
        this.applyRegistry(this.registries[draft.mode], workspace);
        this.bindRegistry(workspace, this.registries[draft.mode]);
        workspace.builder_mode = draft.mode;
        workspace.current_strategy_id = draft.id;
        workspace.current_strategy_revision = draft.revision;
        workspace.cached_xml = { ...workspace.cached_xml, main: this.starters[draft.mode] };
        this.restoreAppState(draft.appState);
        await this.hydrate(window.Blockly.utils.xml.textToDom(draft.xml), 'dbot-load-mode-switch', workspace);
        workspace.strategy_to_load = draft.xml;
        workspace.undoStack_ = [...draft.undo];
        workspace.redoStack_ = [...draft.redo];
        if (Number.isFinite(draft.scale)) workspace.setScale?.(draft.scale);
        if (Number.isFinite(draft.scrollX) && Number.isFinite(draft.scrollY)) workspace.scroll?.(draft.scrollX, draft.scrollY);
        this.onModeChanged(draft.mode);
    }

    async switchTo(mode, initialAppState, { persistTarget = true } = {}) {
        const workspace = this.workspace;
        if (!BUILDER_MODES.includes(mode)) throw new Error('This builder mode is unsupported.');
        if (mode === (workspace.builder_mode ?? 'advanced')) return;
        if (workspace.mode_is_switching || workspace.strategy_is_loading || !this.canSwitch()) {
            throw new Error('Stop the bot and wait for loading to finish before switching builders.');
        }
        workspace.mode_is_switching = true;
        let previous;
        let changed = false;
        try {
            await flushWorkspaceSave();
            if (!this.canSwitch()) throw new Error('Stop the bot before switching builders.');
            previous = this.snapshot();
            const persisted = await this.persistDraft(previous);
            previous.revision = persisted?.revision ?? workspace.current_strategy_revision ?? previous.revision;
            this.drafts.set(previous.mode, previous);
            const existingTarget = this.drafts.get(mode);
            const target = existingTarget ?? {
                mode, xml: this.starters[mode], id: window.Blockly.utils.idGenerator.genUid(), revision: 0,
                undo: [], redo: [], scale: previous.scale, appState: initialAppState,
            };
            changed = true;
            await this.restore(target);
            if (!existingTarget && persistTarget) await this.arrangeStarter(workspace, mode);
            if (persistTarget) {
                const restored = this.snapshot();
                const saved = await this.persistDraft(restored);
                workspace.current_strategy_revision = saved?.revision ?? restored.revision;
                restored.revision = workspace.current_strategy_revision;
                this.drafts.set(mode, restored);
            }
        } catch (error) {
            if (previous && changed) await this.restore(previous);
            throw error;
        } finally {
            workspace.mode_is_switching = false;
        }
    }
}

export const installBuilderModeSerialization = () => {
    const xml = window.Blockly.Xml;
    if (xml.workspaceToDom.builderModeSerialization_) return;
    const serialize = xml.workspaceToDom;
    const withMode = function (workspace, ...options) {
        const source = serialize.call(this, workspace, ...options);
        // Blockly 10's workspace serializer includes only variables referenced
        // by blocks. Preserve the full declared variable map through its XML API.
        const variables = xml.variablesToDom(workspace.getAllVariables());
        const previous = Array.from(source.children).find(node => node.localName === 'variables');
        if (previous) source.replaceChild(variables, previous);
        else if (variables.hasChildNodes()) source.insertBefore(variables, source.firstChild);
        source.setAttribute('builder_mode', workspace.builder_mode ?? 'advanced');
        source.setAttribute('strategy_schema_version', '1');
        return source;
    };
    withMode.builderModeSerialization_ = true;
    xml.workspaceToDom = withMode;
};
