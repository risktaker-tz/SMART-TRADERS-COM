import dbot from '../dbot';
import ApiHelpers from '../../services/api/api-helpers';
import { readStrategies } from '../../utils/strategy-repository';
import { ACTIVE_WORKSPACE_SESSION_KEY } from '../../utils/workspace-selection';

jest.mock('../../services/api/api-base', () => ({ api_base: {} }));
jest.mock('../../services/api/api-helpers', () => ({ setInstance: jest.fn() }));
jest.mock('../../services/tradeEngine/utils/interpreter', () => jest.fn(() => ({ run: jest.fn() })));
jest.mock('../../utils', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../../utils/local-storage', () => ({ saveWorkspaceToRecent: jest.fn(), scheduleWorkspaceSave: jest.fn() }));
jest.mock('../../utils/strategy-repository', () => ({ readStrategies: jest.fn() }));
jest.mock('../../utils/workspace', () => ({ isDbotRTL: () => false }));
jest.mock('../../constants/config', () => ({ config: () => ({ default_file_name: 'Untitled Bot' }) }));
jest.mock('@/utils/protected-bot', () => ({ getProtectedBotRuntime: () => null }));
jest.mock('../dbot-store', () => ({ setInstance: jest.fn(), instance: { save_modal: { updateBotName: jest.fn() } } }));
jest.mock('../xml/main.xml', () => '<xml><block type="trade_definition"/></xml>');
jest.mock('../accumulators-proposal-handler', () => ({ forgetAccumulatorsProposalRequest: jest.fn() }));
jest.mock('../blockly', () => ({ loadBlockly: jest.fn() }));
jest.mock('../utils', () => ({}));

beforeEach(() => {
    ApiHelpers.instance = {};
    globalThis.__webpack_public_path__ = '';
    sessionStorage.clear();
    document.body.innerHTML = '<div><div id="scratch_div"></div></div>';
    const workspace = { addChangeListener: jest.fn(), getAllVariables: () => [], getVariableMap: () => ({}), cleanUp: jest.fn(), clearUndo: jest.fn() };
    window.Blockly = {
        Blocks: { trade_definition_tradetype: {} },
        inject: () => workspace, Themes: { zelos_renderer: {} }, Names: jest.fn(), JavaScript: {},
        getMainWorkspace: () => workspace, Events: { setGroup: jest.fn() },
        utils: { idGenerator: { genUid: () => 'new-session-bot' }, xml: { textToDom: xml => new DOMParser().parseFromString(xml, 'application/xml').documentElement } },
        Xml: { domToWorkspace: jest.fn(), variablesToDom: () => document.createElement('variables'), workspaceToDom: () => document.createElement('xml') },
    };
});
afterEach(() => { dbot.workspace = null; dbot.before_run_funcs = []; dbot.is_bot_running = false; dbot.is_bot_starting = false; });

it('restores the exact stable-ID strategy selected before refresh without starting it', async () => {
    const saved = { id: 'configured', xml: '<xml><block type="math_number"><field name="NUM">47</field></block></xml>', revision: 4 };
    sessionStorage.setItem(ACTIVE_WORKSPACE_SESSION_KEY, saved.id);
    readStrategies.mockResolvedValueOnce([saved]);
    const store = { load_modal: { loadStrategyToBuilder: jest.fn() } };
    await dbot.initWorkspace('/', store, {}, false, false);
    expect(store.load_modal.loadStrategyToBuilder).toHaveBeenCalledWith(saved);
    expect(dbot.interpreter.run).not.toHaveBeenCalled();
});

it('keeps a new browser session on the Advanced starter rather than choosing an unrelated saved bot', async () => {
    readStrategies.mockResolvedValueOnce([{ id: 'other', xml: '<xml/>', mode: 'deriv_default' }]);
    const store = { load_modal: { loadStrategyToBuilder: jest.fn() } };
    await dbot.initWorkspace('/', store, {}, false, false);
    expect(store.load_modal.loadStrategyToBuilder).not.toHaveBeenCalled();
    expect(dbot.workspace.current_strategy_id).toBe('new-session-bot');
    expect(window.Blockly.Events.setGroup).toHaveBeenLastCalledWith(false);
});

it('does not replace saved-data read failures with a generic starter or overwrite the prior editor', async () => {
    const previous = { current_strategy_id: 'configured' };
    dbot.workspace = previous;
    readStrategies.mockRejectedValueOnce(new Error('Stored strategies are corrupt.'));
    const inject = jest.spyOn(window.Blockly, 'inject');
    try {
        await expect(dbot.initWorkspace('/', {}, {}, false, false)).rejects.toThrow('corrupt');
        expect(inject).not.toHaveBeenCalled();
        expect(dbot.workspace).toBe(previous);
    } finally { inject.mockRestore(); }
});

it('does not let a read-only preview change the active builder market or accumulator preparation', async () => {
    readStrategies.mockResolvedValueOnce([]);
    await dbot.initWorkspace('/', { load_modal: {} }, {}, false, false);
    dbot.symbol = 'R_100';
    const preview = {
        workspace: { options: { readOnly: true }, isDragging: () => false },
        enforceLimitations: jest.fn(),
        getTopParent: () => ({ getChildByType: () => ({ getFieldValue: name => name === 'SYMBOL_LIST' ? 'R_50' : 'synthetic_index' }) }),
        getFieldValue: () => 'overunder',
    };
    window.Blockly.Events.BLOCK_CHANGE = 'change';
    expect(() => window.Blockly.Blocks.trade_definition_tradetype.onchange.call(preview, {
        type: 'change', name: 'SYMBOL_LIST',
    })).not.toThrow();
    expect(dbot.symbol).toBe('R_100');
});

it('retains unsupported saved formats without injecting a starter', async () => {
    sessionStorage.setItem(ACTIVE_WORKSPACE_SESSION_KEY, 'future');
    readStrategies.mockResolvedValueOnce([{ id: 'future', schemaVersion: 2, xml: '<xml/>' }]);
    const inject = jest.spyOn(window.Blockly, 'inject');
    await expect(dbot.initWorkspace('/', {}, {}, false, false)).rejects.toThrow('unsupported');
    expect(inject).not.toHaveBeenCalled();
});

it.each([null, '', '<xml>', '<xml/>', '<xml strategy_schema_version="2"><block type="math_number"/></xml>'])(
    'does not silently initialize a generic workspace when the selected source is invalid: %s', async xml => {
        sessionStorage.setItem(ACTIVE_WORKSPACE_SESSION_KEY, 'configured');
        readStrategies.mockResolvedValueOnce([{ id: 'configured', xml }]);
        const inject = jest.spyOn(window.Blockly, 'inject');
        await expect(dbot.initWorkspace('/', { load_modal: { loadStrategyToBuilder: jest.fn() } }, {}, false, false)).rejects.toThrow('retained');
        expect(inject).not.toHaveBeenCalled();
    }
);

const metadataFixture = async () => {
    readStrategies.mockResolvedValueOnce([]);
    await dbot.initWorkspace('/', { load_modal: {} }, {}, false, false);
    const selections = { SYMBOL_LIST: 'R_50', TRADETYPECAT_LIST: 'callput', TRADETYPE_LIST: 'CALL' };
    const fields = { TRADETYPECAT_LIST: { updateOptions: jest.fn() }, TRADETYPE_LIST: { updateOptions: jest.fn() } };
    const market = { getFieldValue: name => selections[name] ?? 'synthetic_index' };
    const root = { getChildByType: () => market };
    const block = {
        id: 'trade-type', workspace: { current_strategy_id: 'first', options: { readOnly: true }, isDragging: () => false },
        enforceLimitations: jest.fn(), getTopParent: () => root,
        getFieldValue: name => selections[name], getField: name => fields[name],
    };
    const requests = { categories: [], types: [] };
    ApiHelpers.instance = { contracts_for: {
        getTradeTypeCategories: () => new Promise(resolve => requests.categories.push(resolve)),
        getTradeTypes: () => new Promise(resolve => requests.types.push(resolve)),
    } };
    window.Blockly.Events.BLOCK_CHANGE = 'change';
    const emit = name => window.Blockly.Blocks.trade_definition_tradetype.onchange.call(block, {
        type: 'change', name, blockId: block.id, group: 'dbot-load-fixture',
    });
    const reply = async (kind, index, value) => { requests[kind][index](value); await Promise.resolve(); };
    return { selections, fields, block, emit, reply };
};

it('ignores an older market-category response arriving after the newly selected market response', async () => {
    const { selections, fields, emit, reply } = await metadataFixture();
    emit('SYMBOL_LIST');
    selections.SYMBOL_LIST = 'R_100';
    emit('SYMBOL_LIST');
    const latest = [['Digits', 'digits']];
    await reply('categories', 1, latest);
    await reply('categories', 0, [['Old category', 'old']]);
    expect(fields.TRADETYPECAT_LIST.updateOptions).toHaveBeenCalledTimes(1);
    expect(fields.TRADETYPECAT_LIST.updateOptions).toHaveBeenCalledWith(latest, expect.any(Object));
});

it('ignores trade-type metadata from a category the user has since replaced', async () => {
    const { selections, fields, emit, reply } = await metadataFixture();
    emit('TRADETYPECAT_LIST');
    selections.TRADETYPECAT_LIST = 'digits';
    emit('TRADETYPECAT_LIST');
    const latest = [['Over/Under', 'overunder']];
    await reply('types', 1, latest);
    await reply('types', 0, [['Rise/Fall', 'callput']]);
    expect(fields.TRADETYPE_LIST.updateOptions).toHaveBeenCalledTimes(1);
    expect(fields.TRADETYPE_LIST.updateOptions).toHaveBeenCalledWith(latest, expect.any(Object));
});

it.each([
    ['SYMBOL_LIST', 'categories', 'TRADETYPECAT_LIST', 'digits'],
    ['TRADETYPECAT_LIST', 'types', 'TRADETYPE_LIST', 'PUT'],
])('preserves the latest user selection when %s metadata is still pending', async (event, kind, field, value) => {
    const { selections, fields, emit, reply } = await metadataFixture();
    emit(event);
    selections[field] = value;
    await reply(kind, 0, [['Latest selection', value]]);
    expect(fields[field].updateOptions).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ default_value: value }));
});

it('does not apply pending category metadata to a different strategy using the same preview workspace', async () => {
    const { fields, block, emit, reply } = await metadataFixture();
    emit('SYMBOL_LIST');
    block.workspace.current_strategy_id = 'second';
    await reply('categories', 0, [['Old category', 'old']]);
    expect(fields.TRADETYPECAT_LIST.updateOptions).not.toHaveBeenCalled();
});

const feedBindingFixture = async () => {
    const fixture = await metadataFixture();
    const workspace = window.Blockly.derivWorkspace;
    workspace.options = {};
    workspace.isDragging = () => false;
    fixture.block.workspace = workspace;
    const releases = [];
    const interpreter = {
        bot: { tradeEngine: { symbol: 'R_10', watchTicks: jest.fn(async () => {}) } },
        unsubscribeFromTicksService: jest.fn(() => new Promise(resolve => releases.push(resolve))),
    };
    dbot.interpreter = interpreter;
    const release = async index => { releases[index](); await Promise.resolve(); };
    return { ...fixture, interpreter, release };
};

it('binds the current selected market when its stopped-editor unsubscribe finishes', async () => {
    const { interpreter, emit, release } = await feedBindingFixture();
    emit('SYMBOL_LIST');
    await release(0);
    expect(interpreter.bot.tradeEngine.watchTicks).toHaveBeenCalledTimes(1);
    expect(interpreter.bot.tradeEngine.watchTicks).toHaveBeenCalledWith('R_50');
});

it('does not rebind an older selected market after the new market has already been bound', async () => {
    const { selections, interpreter, emit, release } = await feedBindingFixture();
    emit('SYMBOL_LIST');
    selections.SYMBOL_LIST = 'R_100';
    emit('SYMBOL_LIST');
    await release(1);
    await release(0);
    expect(interpreter.bot.tradeEngine.watchTicks).toHaveBeenCalledTimes(1);
    expect(interpreter.bot.tradeEngine.watchTicks).toHaveBeenCalledWith('R_100');
});

it.each(['is_bot_running', 'is_bot_starting'])('does not warm a different feed after %s becomes true', async state => {
    const { interpreter, emit, release } = await feedBindingFixture();
    emit('SYMBOL_LIST');
    dbot[state] = true;
    await release(0);
    expect(interpreter.bot.tradeEngine.watchTicks).not.toHaveBeenCalled();
});

it('does not apply an old editor feed callback to a replacement runtime', async () => {
    const { interpreter, emit, release } = await feedBindingFixture();
    emit('SYMBOL_LIST');
    const replacement = { bot: { tradeEngine: { watchTicks: jest.fn() } } };
    dbot.interpreter = replacement;
    await release(0);
    expect(interpreter.bot.tradeEngine.watchTicks).not.toHaveBeenCalled();
    expect(replacement.bot.tradeEngine.watchTicks).not.toHaveBeenCalled();
});
