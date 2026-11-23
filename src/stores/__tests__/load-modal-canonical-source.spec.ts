import LoadModalStore from '../load-modal-store';
import { getSavedWorkspaces, load, saveWorkspaceToRecent } from '@/external/bot-skeleton';

jest.mock('@/external/bot-skeleton', () => ({
    getSavedWorkspaces: jest.fn(), load: jest.fn(), saveWorkspaceToRecent: jest.fn(),
    save_types: { UNSAVED: 'unsaved', LOCAL: 'local', GOOGLE_DRIVE: 'google drive' },
}));
jest.mock('@/external/bot-skeleton/constants/config', () => ({ config: () => ({ default_file_name: 'Untitled' }) }));
jest.mock('@/external/bot-skeleton/scratch/utils', () => ({ updateXmlValues: jest.fn(), inject_workspace_options: {} }));
jest.mock('@/external/bot-skeleton/utils/block-id-protection', () => ({ restoreNextTag: jest.fn() }));
jest.mock('@/external/bot-skeleton/utils/workspace', () => ({ isDbotRTL: () => false }));
jest.mock('@/utils/protected-bot', () => ({ clearProtectedBotRuntime: jest.fn(), markWorkspaceAsProtectedBot: jest.fn() }));
jest.mock('../../utils/dom-observer', () => ({ waitForDomElement: async () => globalThis.document.getElementById('load-strategy__blockly-container') }));

const source = (value: number) => `<xml><block type="math_number" x="87" y="129"><field name="NUM">${value}</field></block></xml>`;
const create = () => new LoadModalStore({ run_panel: { showErrorMessage: jest.fn() } } as never, { ui: { is_mobile: false } });
beforeEach(() => {
    window.Blockly = {
        derivWorkspace: { current_strategy_id: 'editing', current_strategy_revision: 3, cleanUp: jest.fn(), clearUndo: jest.fn() },
        xmlValues: { strategy_id: 'selected', convertedDom: new DOMParser().parseFromString(source(1), 'application/xml').documentElement },
    } as never;
    (load as jest.Mock).mockResolvedValue(undefined);
});

it('opens the latest canonical source through the Recent action, preserving layout and revision', async () => {
    const store = create();
    store.dashboard_strategies = [{ id: 'selected', name: 'Selected', xml: source(1) }] as never;
    store.selected_strategy_id = 'selected';
    (getSavedWorkspaces as jest.Mock).mockResolvedValueOnce([{ id: 'selected', name: 'Latest', xml: source(47), revision: 7, mode: 'advanced' }]);
    await store.loadFileFromRecent();
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ strategy_id: 'selected', block_string: source(47), builder_mode: 'advanced' }));
    expect(window.Blockly.derivWorkspace!.current_strategy_revision).toBe(7);
    expect(window.Blockly.derivWorkspace!.cleanUp).not.toHaveBeenCalled();
});

it('does not substitute the first card when the selected strategy was removed', async () => {
    const store = create();
    store.dashboard_strategies = [{ id: 'other', name: 'Other', xml: source(89) }] as never;
    store.selected_strategy_id = 'deleted';
    (getSavedWorkspaces as jest.Mock).mockResolvedValueOnce([{ id: 'other', xml: source(89) }]);
    await expect(store.loadFileFromRecent()).rejects.toThrow('Select a saved strategy');
    expect(load).not.toHaveBeenCalled();
    expect(window.Blockly.derivWorkspace!.current_strategy_id).toBe('editing');
    expect(store.is_open_button_loading).toBe(false);
});

type ReaderFixture = {
    onload: null | ((event: { target: { result: string } }) => Promise<void>);
    readAsText: jest.Mock;
};
const prepareFileReads = () => {
    document.body.innerHTML = '<div id="load-strategy__blockly-container"></div>';
    window.Blockly.inject = jest.fn(() => ({ dispose: jest.fn() })) as never;
    const readers: ReaderFixture[] = [];
    const spy = jest.spyOn(window, 'FileReader').mockImplementation(() => {
        const reader: ReaderFixture = { onload: null, readAsText: jest.fn() };
        readers.push(reader);
        return reader as unknown as FileReader;
    });
    const store = create();
    store.active_index = 1;
    return { store, readers, spy };
};

it.each(['advanced', 'deriv_default'])('routes an untagged external basic import to the selected %s mode', async mode => {
    const { store, readers, spy } = prepareFileReads();
    try {
        window.Blockly.derivWorkspace!.builder_mode = mode as 'advanced' | 'deriv_default';
        const file = new File([source(47)], 'Basic.xml');
        store.setLoadedLocalFile(file);
        store.readFile(true, {} as DragEvent, file);
        await readers[0].onload!({ target: { result: source(47) } });
        expect(load).toHaveBeenCalledWith(expect.objectContaining({ builder_mode: mode, block_string: source(47) }));
    } finally { spy.mockRestore(); }
});

it('honors an explicitly tagged external strategy rather than reinterpreting it in the selected mode', async () => {
    const { store, readers, spy } = prepareFileReads();
    try {
        window.Blockly.derivWorkspace!.builder_mode = 'deriv_default';
        const tagged = source(47).replace('<xml>', '<xml builder_mode="advanced">');
        const file = new File([tagged], 'Advanced.xml');
        store.setLoadedLocalFile(file);
        store.readFile(true, {} as DragEvent, file);
        await readers[0].onload!({ target: { result: tagged } });
        expect(load).toHaveBeenCalledWith(expect.objectContaining({ builder_mode: 'advanced', block_string: tagged }));
    } finally { spy.mockRestore(); }
});

it('uses the selected environment for an untagged basic Google Drive import too', async () => {
    const store = create();
    window.Blockly.derivWorkspace!.builder_mode = 'deriv_default';
    const root = (store as any).root_store;
    root.dashboard = { active_tab: -1, is_dialog_open: true };
    root.google_drive = {
        verifyGoogleDriveAccessToken: jest.fn().mockResolvedValue('verified'),
        loadFile: jest.fn().mockResolvedValue({ xml_doc: source(47), file_name: 'Basic Drive' }),
    };
    await store.onDriveOpen();
    expect(load).toHaveBeenCalledWith(expect.objectContaining({
        builder_mode: 'deriv_default', block_string: source(47), file_name: 'Basic Drive',
    }));
});

it('ignores an older file reader that finishes after the latest selected import', async () => {
    const { store, readers, spy } = prepareFileReads();
    try {
        const first = new File([source(1)], 'First.xml');
        const second = new File([source(89)], 'Second.xml');
        store.setLoadedLocalFile(first);
        store.readFile(true, {} as DragEvent, first);
        store.setLoadedLocalFile(second);
        store.readFile(true, {} as DragEvent, second);
        await readers[1].onload!({ target: { result: source(89) } });
        await readers[0].onload!({ target: { result: source(1) } });
        expect(load).toHaveBeenCalledTimes(1);
        expect(load).toHaveBeenCalledWith(expect.objectContaining({ file_name: 'Second', block_string: source(89) }));
        expect(store.loaded_local_file).toBe(second);
    } finally { spy.mockRestore(); }
});

it('does not hydrate a cancelled import when its file reader finishes later', async () => {
    const { store, readers, spy } = prepareFileReads();
    try {
        const file = new File([source(47)], 'Cancelled.xml');
        store.setLoadedLocalFile(file);
        store.readFile(true, {} as DragEvent, file);
        store.setLoadedLocalFile(null);
        await readers[0].onload!({ target: { result: source(47) } });
        expect(load).not.toHaveBeenCalled();
        expect(window.Blockly.derivWorkspace!.current_strategy_id).toBe('editing');
    } finally { spy.mockRestore(); }
});

it('keeps Open disabled when the selected local preview is invalid', async () => {
    const { store, readers, spy } = prepareFileReads();
    try {
        (load as jest.Mock).mockResolvedValueOnce({ error: 'Invalid XML' });
        const file = new File(['<broken'], 'Broken.xml');
        store.setLoadedLocalFile(file);
        store.readFile(true, {} as DragEvent, file);
        await readers[0].onload!({ target: { result: '<broken' } });
        expect(store.is_open_button_disabled).toBe(true);
        expect(window.Blockly.derivWorkspace!.current_strategy_id).toBe('editing');
    } finally { spy.mockRestore(); }
});

it('loads a direct workspace drop without requiring a modal preview and awaits its durable save', async () => {
    const { store, readers, spy } = prepareFileReads();
    try {
        document.body.innerHTML = '';
        const imported = new DOMParser().parseFromString(source(89), 'application/xml').documentElement;
        window.Blockly.Xml = { workspaceToDom: jest.fn(() => imported) } as never;
        const file = new File([source(89)], 'Dropped.xml');
        store.readFile(false, {} as DragEvent, file);
        await readers[0].onload!({ target: { result: source(89) } });
        expect(load).toHaveBeenCalledWith(expect.objectContaining({
            workspace: window.Blockly.derivWorkspace, file_name: 'Dropped', block_string: source(89),
        }));
        expect(window.Blockly.inject).not.toHaveBeenCalled();
        expect(saveWorkspaceToRecent).toHaveBeenCalledWith(imported, 'local', expect.objectContaining({ name: 'Dropped' }));
    } finally { spy.mockRestore(); }
});

it('does not save a direct workspace drop rejected by the lossless loader', async () => {
    const { store, readers, spy } = prepareFileReads();
    try {
        document.body.innerHTML = '';
        (load as jest.Mock).mockResolvedValueOnce({ error: 'Unsupported strategy' });
        const file = new File(['<broken'], 'Broken.xml');
        store.readFile(false, {} as DragEvent, file);
        await readers[0].onload!({ target: { result: '<broken' } });
        expect(load).toHaveBeenCalledTimes(1);
        expect(saveWorkspaceToRecent).not.toHaveBeenCalled();
        expect((store as any).root_store.run_panel.showErrorMessage).toHaveBeenCalledWith('Unsupported strategy');
    } finally { spy.mockRestore(); }
});

it('reveals an imported workspace without sorting away the configured block coordinates', async () => {
    const { store, readers, spy } = prepareFileReads();
    const frames: FrameRequestCallback[] = [];
    const animation = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
        frames.push(callback);
        return frames.length;
    });
    try {
        const file = new File([source(47)], 'Positioned.xml');
        store.setLoadedLocalFile(file);
        store.readFile(true, {} as DragEvent, file);
        await readers[0].onload!({ target: { result: source(47) } });
        window.Blockly.Xml = { domToText: (node: Element) => new XMLSerializer().serializeToString(node) } as never;
        window.Blockly.utils = { idGenerator: { genUid: () => 'imported' } } as never;
        window.Blockly.svgResize = jest.fn();
        window.Blockly.derivWorkspace!.getTopBlocks = jest.fn(() => []);
        await store.loadStrategyOnBotBuilder();
        while (frames.length) frames.shift()!(0);
        expect(window.Blockly.derivWorkspace!.cleanUp).not.toHaveBeenCalled();
        expect(load).toHaveBeenLastCalledWith(expect.objectContaining({
            workspace: window.Blockly.derivWorkspace,
            block_string: expect.stringContaining('x="87" y="129"'),
        }));
    } finally { animation.mockRestore(); spy.mockRestore(); }
});
