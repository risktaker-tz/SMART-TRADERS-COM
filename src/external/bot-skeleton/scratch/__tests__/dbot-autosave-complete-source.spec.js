import * as Blockly from 'blockly';
import { installBuilderModeSerialization } from '../../utils/builder-mode-session';
import { flushWorkspaceSave,scheduleWorkspaceSave } from '../../utils/local-storage';
import { readStrategies, writeStrategy } from '../../utils/strategy-repository';
import dbot from '../dbot';
import 'blockly/blocks';

jest.mock('../../services/api/api-base', () => ({ api_base: {} }));
jest.mock('../../services/api/api-helpers', () => ({}));
jest.mock('../../services/tradeEngine/utils/interpreter', () => jest.fn());
jest.mock('../../utils', () => ({
    ...jest.requireActual('../../utils/strategy-helper'),
    observer: { emit: jest.fn() },
}));
jest.mock('../../constants', () => ({
    config: () => ({ default_file_name: 'Configured' }),
    save_types: jest.requireActual('../../constants/save-type').save_types,
}));
jest.mock('../../utils/observer', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../../utils/strategy-repository', () => ({ readStrategies: jest.fn(), writeStrategy: jest.fn() }));
jest.mock('@/utils/protected-bot', () => ({ getProtectedBotRuntime: () => null }));
jest.mock('../dbot-store', () => ({ instance: {
    save_modal: { bot_name: 'Configured' }, load_modal: { updateListStrategies: jest.fn() },
} }));
jest.mock('../xml/main.xml', () => '');
jest.mock('../accumulators-proposal-handler', () => ({}));
jest.mock('../blockly', () => ({}));
jest.mock('../utils', () => ({}));

let stored;
let workspace;
const serialize = target => Blockly.Xml.domToText(Blockly.Xml.workspaceToDom(target));
const source = '<xml><block type="controls_if" id="condition" x="24" y="36"/><block type="text_print" id="first" x="70" y="90"/><block type="text_print" id="second" x="70" y="130"/></xml>';

beforeAll(() => {
    window.Blockly = Blockly;
    installBuilderModeSerialization();
});

beforeEach(() => {
    jest.useFakeTimers();
    workspace = new Blockly.Workspace();
    Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(source), workspace);
    Object.assign(workspace, { current_strategy_id: 'configured', current_strategy_revision: 1, builder_mode: 'advanced' });
    window.Blockly.derivWorkspace = workspace;
    dbot.workspace = workspace;
    dbot.runSnapshot = null;
    dbot.workspaceSaveSequences = new Map();
    stored = { id: 'configured', revision: 1, mode: 'advanced', xml: serialize(workspace), name: 'Configured' };
    readStrategies.mockImplementation(async () => [{ ...stored }]);
    writeStrategy.mockImplementation(async (record, expectedRevision) => {
        if (expectedRevision !== stored.revision) throw new Error('Stale revision');
        stored = { ...stored, ...record, revision: stored.revision + 1 };
        return [{ ...stored }];
    });
    writeStrategy.mockClear();
});

afterEach(async () => {
    await flushWorkspaceSave();
    workspace.dispose();
    dbot.workspace = null;
    window.Blockly.derivWorkspace = null;
    jest.useRealTimers();
});

const cases = [
    ['move', target => target.getBlockById('condition').moveBy(103, 57)],
    ['disabled state', target => target.getBlockById('condition').setEnabled(false)],
    ['collapsed state', target => target.getBlockById('condition').setCollapsed(true)],
    ['comment', target => target.getBlockById('condition').setCommentText('Keep this instruction')],
    ['unused variable', target => target.createVariable('Reserved stake', '', 'reserved-stake')],
    ['mutation', target => target.getBlockById('condition').domToMutation(Blockly.utils.xml.textToDom('<mutation elseif="1" else="1"/>'))],
    ['statement connection', target => target.getBlockById('first').nextConnection.connect(target.getBlockById('second').previousConnection)],
    ['custom block data', target => { target.getBlockById('condition').data = 'user metadata'; }],
];

it.each(cases)('autosaves %s through debounce/flush and reopens the complete latest source', async (_name, change) => {
    const previous = stored.xml;
    change(workspace);
    const expected = serialize(workspace);
    expect(expected).not.toBe(previous);
    // The production listener supplies this exact callback, without force.
    scheduleWorkspaceSave(() => dbot.saveRecentWorkspace());
    jest.advanceTimersByTime(300);
    await flushWorkspaceSave();
    const persisted = Blockly.utils.xml.textToDom(stored.xml);
    // The existing persistence adapter stamps its format marker on a clone.
    persisted.removeAttribute('is_dbot');
    expect(Blockly.Xml.domToText(persisted)).toBe(expected);
    const reopened = new Blockly.Workspace();
    try {
        Blockly.Xml.domToWorkspace(Blockly.utils.xml.textToDom(stored.xml), reopened);
        expect(serialize(reopened)).toBe(expected);
        expect(writeStrategy).toHaveBeenCalledTimes(1);
        scheduleWorkspaceSave(() => dbot.saveRecentWorkspace());
        await flushWorkspaceSave();
        expect(writeStrategy).toHaveBeenCalledTimes(1);
    } finally { reopened.dispose(); }
});

it('deduplicates an unchanged complete source through the same autosave path', async () => {
    const original = stored.xml;
    scheduleWorkspaceSave(() => dbot.saveRecentWorkspace());
    await flushWorkspaceSave();
    expect(stored.xml).toBe(original);
    expect(writeStrategy).not.toHaveBeenCalled();
});
