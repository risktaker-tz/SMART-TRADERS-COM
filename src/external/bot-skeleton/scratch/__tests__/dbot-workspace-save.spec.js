import dbot from '../dbot';
import DBotStore from '../dbot-store';
import { saveWorkspaceToRecent } from '../../utils/local-storage';
import { readStrategies, recordStrategyRun } from '../../utils/strategy-repository';

jest.mock('../../services/api/api-base', () => ({ api_base: {} }));
jest.mock('../../services/api/api-helpers', () => ({}));
jest.mock('../../services/tradeEngine/utils/interpreter', () => jest.fn());
jest.mock('../../utils', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../../utils/local-storage', () => ({
    getSavedWorkspaces: jest.fn(), saveWorkspaceToRecent: jest.fn(), scheduleWorkspaceSave: jest.fn(),
}));
jest.mock('../../utils/strategy-repository', () => ({ readStrategies: jest.fn(), recordStrategyRun: jest.fn() }));
jest.mock('@/utils/protected-bot', () => ({ getProtectedBotRuntime: () => null }));
jest.mock('../dbot-store', () => ({ instance: { save_modal: { bot_name: 'First bot' }, load_modal: { updateListStrategies: jest.fn() } } }));
jest.mock('../xml/main.xml', () => '');
jest.mock('../accumulators-proposal-handler', () => ({}));
jest.mock('../blockly', () => ({}));
jest.mock('../utils', () => ({}));

const xml = value => {
    const root = document.createElement('xml');
    root.setAttribute('fixture', value);
    return root;
};

beforeEach(() => {
    dbot.workspace = { current_strategy_id: 'one', current_strategy_revision: 4 };
    dbot.workspaceSaveSequences = new Map();
    window.Blockly = { Xml: { workspaceToDom: jest.fn(() => xml('first')) } };
    DBotStore.instance.save_modal.bot_name = 'First bot';
    dbot.runSnapshot = null;
});
afterEach(() => { dbot.workspace = null; });

it('keeps the original strategy ID, name and revision if the editor switches while a read is pending', async () => {
    let release;
    readStrategies.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const save = dbot.saveRecentWorkspace({ force: true });
    dbot.workspace.current_strategy_id = 'two';
    DBotStore.instance.save_modal.bot_name = 'Second bot';
    release([]);
    await save;
    expect(saveWorkspaceToRecent).toHaveBeenCalledWith(expect.any(Element), 'unsaved', expect.objectContaining({
        workspace_id: 'one', name: 'First bot', expected_revision: 4,
    }));
});

it('rejects an older asynchronous draft before it can overwrite a newer save', async () => {
    let releaseOld;
    readStrategies.mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve; }));
    readStrategies.mockResolvedValueOnce([]);
    const older = dbot.saveRecentWorkspace({ force: true });
    const latestXml = xml('latest');
    window.Blockly.Xml.workspaceToDom.mockReturnValue(latestXml);
    await dbot.saveRecentWorkspace({ force: true });
    releaseOld([]);
    await older;
    expect(saveWorkspaceToRecent).toHaveBeenCalledTimes(1);
    expect(saveWorkspaceToRecent.mock.calls[0][0]).toBe(latestXml);
});

it('does not serialize or overwrite a workspace during hydration', async () => {
    dbot.workspace.strategy_is_loading = true;
    await dbot.saveRecentWorkspace({ force: true });
    expect(saveWorkspaceToRecent).not.toHaveBeenCalled();
    expect(window.Blockly.Xml.workspaceToDom).not.toHaveBeenCalled();
});

it('records a successful run independently while another editable strategy is hydrating', async () => {
    dbot.workspace.strategy_is_loading = true;
    const snapshot = { id: 'run-one', strategyId: 'original-running', revision: 7, xml: '<xml/>' };
    dbot.runSnapshot = snapshot;
    dbot.runSavePromise = Promise.resolve(snapshot);
    recordStrategyRun.mockResolvedValueOnce([]);
    await dbot.saveRecentWorkspace({ mark_as_used: true });
    expect(recordStrategyRun).toHaveBeenCalledWith(snapshot);
    expect(saveWorkspaceToRecent).not.toHaveBeenCalled();
});
