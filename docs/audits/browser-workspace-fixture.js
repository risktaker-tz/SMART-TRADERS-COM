// Real Blockly SVG/mode-controller fixture with mock app state and no trading.
// This file is served only by the temporary audit configuration, never production.
import localForage from 'localforage';
import { initializeI18n } from '@deriv-com/translations';
import { loadBlockly } from '../../src/external/bot-skeleton/scratch/blockly';
import DBotStore from '../../src/external/bot-skeleton/scratch/dbot-store';
import { loadWorkspace } from '../../src/external/bot-skeleton/scratch/utils';
import { BuilderModeSession, installBuilderModeSerialization } from '../../src/external/bot-skeleton/utils/builder-mode-session';
import { arrangeBuilderStarter } from '../../src/external/bot-skeleton/utils/builder-starter-layout';
import { readStrategies, writeStrategy } from '../../src/external/bot-skeleton/utils/strategy-repository';
import advancedStarter from '../../src/external/bot-skeleton/scratch/xml/main.xml';
import nativeStarter from '../../src/external/bot-skeleton/deriv-default/starter.xml';
import { ToolboxItems as nativeToolbox } from '../../src/external/bot-skeleton/deriv-default/toolbox-items';
import * as registry from '../../src/external/bot-skeleton/deriv-default/registry';
import { attachBuilderUi } from './browser-builder-ui';
import '../../src/external/bot-skeleton/scratch/index.scss';
import '../../src/pages/bot-builder/workspace.scss';

const noop = () => {};
localForage.config({ name: 'dbot-dual-mode-svg-audit-20261122', storeName: 'strategies' });
DBotStore.singleton = {
    setLoading: noop,
    client: { currency: 'USD' },
    toolbar: { setHasRedoStack: noop, setHasUndoStack: noop },
    dashboard: { setBotBuilderSymbol: noop },
    flyout: { setVisibility: noop },
    load_modal: { updateListStrategies: noop },
    save_modal: { bot_name: 'SVG fixture' },
};

(async () => {
    document.body.className = 'theme--light';
    document.body.innerHTML = '<header style="height:48px"><strong>Isolated SVG fixture — mock app state; no broker</strong> <button id="switch">Default Deriv</button><output id="status">Loading</output></header><div id="editor" style="position:absolute;inset:48px 0 0"></div>';
    const translations = initializeI18n({ cdnUrl: '/audit-translations', useSuspense: false });
    await translations.init({ lng: 'EN', fallbackLng: 'EN', resources: { EN: { translation: {} } }, initImmediate: false, interpolation: { escapeValue: false } });
    await loadBlockly(false);
    installBuilderModeSerialization();
    const blockly = window.Blockly;
    const advanced = { blocks: { ...blockly.Blocks }, generators: { ...blockly.JavaScript.javascriptGenerator.forBlock } };
    const native = registry.createOfficialRegistry();
    const workspace = blockly.inject(document.getElementById('editor'), {
        renderer: 'zelos', theme: blockly.Themes.zelos_renderer, scrollbars: true, zoom: { startScale: 0.7 },
    });
    blockly.derivWorkspace = workspace;
    workspace.builder_mode = 'advanced';
    workspace.current_strategy_id = 'svg-advanced-' + Date.now();
    workspace.current_strategy_revision = 0;
    workspace.cached_xml = { main: advancedStarter };
    await loadWorkspace(blockly.utils.xml.textToDom(advancedStarter), 'dbot-load-audit-svg', workspace);
    const session = new BuilderModeSession({
        workspace, registries: { advanced, deriv_default: native },
        starters: { advanced: advancedStarter, deriv_default: nativeStarter },
        hydrate: loadWorkspace, applyRegistry: registry.applyBuilderRegistry, bindRegistry: registry.bindWorkspaceRegistry,
        canSwitch: () => true, readAppState: () => ({ name: 'SVG fixture' }), restoreAppState: noop,
        onModeChanged: mode => {
            window.auditBuilderUi?.setMode(mode);
            document.getElementById('switch').textContent = mode === 'advanced' ? 'Default Deriv' : 'Advanced';
        },
        arrangeStarter: arrangeBuilderStarter,
        persistDraft: async draft => {
            const records = await writeStrategy({ id: draft.id, name: 'SVG fixture', mode: draft.mode, xml: draft.xml }, draft.revision);
            return records.find(record => record.id === draft.id);
        },
    });
    registry.bindWorkspaceRegistry(workspace, advanced);
    document.getElementById('switch').onclick = async () => {
        try {
            await session.switchTo(workspace.builder_mode === 'advanced' ? 'deriv_default' : 'advanced', { name: 'SVG fixture' });
            document.getElementById('status').textContent = workspace.builder_mode;
        } catch (error) { document.getElementById('status').textContent = error.message; }
    };
    window.auditEditor = { workspace, session, readStrategies, loadBlockly };
    window.auditBuilderUi = attachBuilderUi(workspace, nativeToolbox(), () => document.getElementById('switch').onclick());
    document.getElementById('switch').style.display = 'none';
    document.getElementById('status').textContent = 'advanced';
})().catch(error => { document.getElementById('status').textContent = error.message; console.error(error); });
