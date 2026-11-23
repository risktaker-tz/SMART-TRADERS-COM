import { getProtectedBotRuntime } from '../../../utils/protected-bot';
import { config } from '../constants';
import { save_types } from '../constants/save-type';
import DBotStore from '../scratch/dbot-store';
import { getWorkspaceStrategySignature } from './workspace-selection';
import { readStrategies, writeStrategy, deleteStrategies } from './strategy-repository';
import { observer } from './observer';

let saves = Promise.resolve();
let draftTimer;
let draftSave;
let activeDraft;

export const scheduleWorkspaceSave = save => {
    clearTimeout(draftTimer);
    draftSave = save;
    draftTimer = setTimeout(() => { void flushWorkspaceSave().catch(error => {
        observer.emit('ui.log.error', error.message);
    }); }, 300);
};

export const flushWorkspaceSave = async () => {
    clearTimeout(draftTimer);
    const save = draftSave;
    draftSave = undefined;
    if (save) {
        const previous = activeDraft ?? Promise.resolve();
        const task = previous.catch(() => {}).then(save);
        activeDraft = task;
        try { await task; }
        finally { if (activeDraft === task) activeDraft = undefined; }
    } else if (activeDraft) {
        await activeDraft;
    }
    await saves;
};

/** @param {Element} xml @param {string} save_type */
export const saveWorkspaceToRecent = (xml, save_type = save_types.UNSAVED, options = {}) => {
    if (!xml) return Promise.reject(new Error('There is no valid workspace to save.'));
    const workspace = window.Blockly.derivWorkspace;
    if (workspace?.strategy_is_loading) return Promise.reject(new Error('Wait for the strategy to finish loading before saving.'));
    const xml_dom = convertStrategyToIsDbot(xml.cloneNode(true));
    const current_xml = window.Blockly.Xml.domToText(xml_dom);
    const workspace_id = options.workspace_id || workspace.current_strategy_id || window.Blockly.utils.idGenerator.genUid();
    if (!options.workspace_id) workspace.current_strategy_id = workspace_id;
    const { load_modal, save_modal } = DBotStore.instance;
    const captured = {
        id: workspace_id,
        xml: current_xml,
        mode: xml_dom.getAttribute('builder_mode') || 'advanced',
        name: options.name ?? (save_modal.bot_name || config().default_file_name),
        save_type,
        strategy_signature: getWorkspaceStrategySignature(current_xml),
        smart_traders_protected_runtime: (options.protected_runtime === undefined
            ? getProtectedBotRuntime() : options.protected_runtime) || null,
        ...(options.mark_as_used ? { has_run: true, last_run_at: Date.now() } : {}),
    };
    const persist = async () => {
        const expected = options.expected_revision ?? (
            workspace.current_strategy_id === workspace_id ? workspace.current_strategy_revision ?? 0 : undefined
        );
        const records = await writeStrategy(captured, expected);
        const saved = records.find(record => record.id === workspace_id);
        if (workspace.current_strategy_id === workspace_id) workspace.current_strategy_revision = saved.revision;
        load_modal.updateListStrategies(records);
        return saved;
    };
    const result = saves.then(persist, persist);
    saves = result.catch(() => {});
    return result;
};

export const getSavedWorkspaces = async () => {
    await flushWorkspaceSave();
    return readStrategies();
};
export const removeExistingWorkspace = workspace_id => deleteStrategies([workspace_id]);

export const convertStrategyToIsDbot = xml_dom => {
    if (!xml_dom) return;
    xml_dom.setAttribute('is_dbot', 'true');
    return xml_dom;
};
