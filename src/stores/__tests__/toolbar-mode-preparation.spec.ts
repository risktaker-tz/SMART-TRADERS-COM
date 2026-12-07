import ToolbarStore from '../toolbar-store';
import { readStrategies } from '@/external/bot-skeleton/utils/strategy-repository';
import { bindWorkspaceRegistry } from '@/external/bot-skeleton/deriv-default/registry';
import { load, saveWorkspaceToRecent } from '@/external/bot-skeleton';

jest.mock('@/external/bot-skeleton', () => ({ config: () => ({ default_file_name: 'Untitled' }), load: jest.fn(), saveWorkspaceToRecent: jest.fn() }));
jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));
jest.mock('@/external/bot-skeleton/scratch/utils', () => ({ loadWorkspace: jest.fn() }));
jest.mock('@/external/bot-skeleton/utils/local-storage', () => ({ flushWorkspaceSave: jest.fn() }));
jest.mock('@/external/bot-skeleton/utils/strategy-repository', () => ({ readStrategies: jest.fn() }));
jest.mock('@/external/bot-skeleton/deriv-default/registry', () => ({
    createOfficialRegistry: () => ({ blocks: { trade_definition_tradetype: {} }, generators: {} }),
    bindWorkspaceRegistry: jest.fn(), applyBuilderRegistry: jest.fn(),
}));
jest.mock('@/external/bot-skeleton/deriv-default/toolbox-items', () => ({ ToolboxItems: () => '<xml/>' }));
jest.mock('@/external/bot-skeleton/deriv-default/starter.xml', () => '<xml/>', { virtual: true });
jest.mock('@/utils/protected-bot', () => ({ clearProtectedBotRuntime: jest.fn() }));

const prepare = async () => {
    const workspace = { cached_xml: { main: '<xml/>' } };
    window.Blockly = {
        derivWorkspace: workspace, Blocks: { trade_definition_tradetype: { onchange: jest.fn() } },
        JavaScript: { javascriptGenerator: { forBlock: {} } },
    } as never;
    let release!: (records: unknown[]) => void;
    (readStrategies as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const store = new ToolbarStore({} as never);
    const pending = store.prepareBuilderModes();
    for (let turn = 0; turn < 20 && !release; turn++) await Promise.resolve();
    expect(release).toBeDefined();
    return { workspace, store, pending, release };
};

beforeEach(() => { sessionStorage.clear(); });

it('keeps concurrent preparation callers waiting until saved drafts have been read', async () => {
    const { store, pending, release } = await prepare();
    const second = store.prepareBuilderModes();
    expect(second).toBe(pending);
    expect(store.mode_session).toBeUndefined();
    release([]);
    await pending;
    expect(store.mode_session).toBeDefined();
    expect(bindWorkspaceRegistry).toHaveBeenCalledTimes(1);
});

it('does not publish or bind a session when the editor changes during the storage read', async () => {
    const { store, pending, release } = await prepare();
    window.Blockly.derivWorkspace = {} as never;
    release([]);
    await expect(pending).rejects.toThrow('editor changed');
    expect(store.mode_session).toBeUndefined();
    expect(bindWorkspaceRegistry).not.toHaveBeenCalled();
});

it.each(['advanced', 'deriv_default'] as const)('resets only the selected %s mode using its own starter', async mode => {
    const serialized = new DOMParser().parseFromString(`<xml builder_mode="${mode}"/>`, 'application/xml').documentElement;
    window.Blockly = {
        derivWorkspace: { builder_mode: mode, cached_xml: { main: '<xml/>' }, current_strategy_id: 'current' },
        utils: { idGenerator: { genUid: () => 'reset-draft' } },
        Xml: { workspaceToDom: jest.fn(() => serialized) },
    } as never;
    (load as jest.Mock).mockImplementationOnce(async () => {
        window.Blockly.derivWorkspace!.current_strategy_id = 'reset-draft';
        window.Blockly.derivWorkspace!.current_strategy_revision = 0;
    });
    (saveWorkspaceToRecent as jest.Mock).mockResolvedValueOnce({ id: 'reset-draft', xml: `<xml builder_mode="${mode}"/>`, revision: 1 });
    const store = new ToolbarStore({} as never);
    const untouched = { xml: '<xml><block type="math_number"/></xml>', id: 'other-mode' };
    const session = { drafts: new Map([[mode === 'advanced' ? 'deriv_default' : 'advanced', untouched]]) };
    store.mode_session = session as unknown as NonNullable<ToolbarStore['mode_session']>;
    await store.resetDefaultStrategy();
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ builder_mode: mode, block_string: '<xml/>', strategy_id: 'reset-draft' }));
    expect(saveWorkspaceToRecent).toHaveBeenCalledWith(serialized, 'unsaved', expect.objectContaining({ name: 'Untitled', protected_runtime: null, expected_revision: 0 }));
    expect(window.Blockly.derivWorkspace!.strategy_to_load).toBe(`<xml builder_mode="${mode}"/>`);
    expect([...session.drafts.values()]).toEqual([untouched]);
});
