// Actual production menu, toolbar and flyout components in a mock application
// shell. This verifies rendering/interaction, not authentication or trading.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { action, observable } from 'mobx';
import { StoreProvider } from '../../src/hooks/useStore';
import Toolbox from '../../src/pages/bot-builder/toolbox';
import Toolbar from '../../src/pages/bot-builder/toolbar';
import Flyout from '../../src/components/flyout';
import ToolboxStore from '../../src/stores/toolbox-store';
import FlyoutStore from '../../src/stores/flyout-store';
import DBotStore from '../../src/external/bot-skeleton/scratch/dbot-store';
import '../../src/styles/index.scss';
import '../../src/pages/bot-builder/toolbar/toolbar.scss';

const noop = () => {};
export const attachBuilderUi = (workspace, nativeToolboxXml, switchMode) => {
    const root = {
        ...DBotStore.singleton,
        load_modal: { is_load_modal_open: false, toggleLoadModal: noop },
        save_modal: { bot_name: 'SVG fixture', toggleSaveModal: noop },
        dashboard: { setBotBuilderSymbol: noop, setPreviewOnPopup: noop, setChartModalVisibility: noop, setTradingViewModalVisibility: noop },
        run_panel: observable({ is_running: false, has_open_contract: false }),
        blockly_store: observable({ is_loading: false }),
        quick_strategy: { setFormVisibility: noop },
        flyout_help: { active_helper: '', initFlyoutHelp: noop, setHelpContent: noop },
    };
    root.toolbar = observable({
        builder_mode: 'advanced', default_toolbox_xml: nativeToolboxXml, is_mode_switching: false,
        has_undo_stack: true, has_redo_stack: true,
        is_dialog_open: false, closeResetDialog: noop, onResetOkButtonClick: noop,
        onResetClick: noop, onSortClick: noop, onUndoClick: redo => workspace.undo(redo),
        onZoomInOutClick: zoomIn => {
            const metrics = workspace.getMetrics();
            workspace.zoom(metrics.viewWidth / 2, metrics.viewHeight / 2, zoomIn ? 1 : -1);
        },
        toggleBuilderMode: switchMode,
        setHasUndoStack: action(() => { root.toolbar.has_undo_stack = workspace.undoStack_.length > 0; }),
        setHasRedoStack: action(() => { root.toolbar.has_redo_stack = workspace.redoStack_.length > 0; }),
    });
    root.flyout = new FlyoutStore(root);
    root.toolbox = new ToolboxStore(root, { ui: { is_mobile: window.innerWidth < 768 } });
    DBotStore.singleton = root;
    const host = document.createElement('div');
    host.id = 'actual-builder-ui';
    host.style.cssText = 'position:absolute;inset:48px 0 0;pointer-events:none';
    document.body.appendChild(host);
    const style = document.createElement('style');
    style.textContent = '#actual-builder-ui .db-toolbox,#actual-builder-ui .toolbar,#actual-builder-ui .toolbar__wrapper,#actual-builder-ui .flyout{pointer-events:auto}';
    document.head.appendChild(style);
    createRoot(host).render(
        <StoreProvider mockStore={root}>
            <Toolbox />
            <Toolbar />
            <Flyout />
        </StoreProvider>
    );
    return { root, setMode: action(mode => { root.toolbar.builder_mode = mode; root.flyout.setVisibility(false); }) };
};
