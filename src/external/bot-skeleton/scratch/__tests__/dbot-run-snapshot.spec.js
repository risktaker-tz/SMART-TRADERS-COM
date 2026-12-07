import dbot from '../dbot';
import Interpreter from '../../services/tradeEngine/utils/interpreter';
import { api_base } from '../../services/api/api-base';
import { captureRunSnapshot } from '../../utils/strategy-repository';
import { observer } from '../../utils';

jest.mock('../../services/api/api-base', () => ({ api_base: { setIsRunning: jest.fn() } }));
jest.mock('../../services/api/api-helpers', () => ({}));
jest.mock('../../services/tradeEngine/utils/interpreter', () => jest.fn(() => ({
    canReuseForRun: () => true, run: jest.fn().mockResolvedValue(), stop: jest.fn().mockResolvedValue(),
    bot: { tradeEngine: { watchTicks: jest.fn().mockResolvedValue() } },
})));
jest.mock('../../utils', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../../utils/local-storage', () => ({ flushWorkspaceSave: jest.fn().mockResolvedValue() }));
jest.mock('../../utils/strategy-repository', () => ({ captureRunSnapshot: jest.fn() }));
jest.mock('@/utils/protected-bot', () => ({ getProtectedBotRuntime: () => null }));
jest.mock('../dbot-store', () => ({ instance: { save_modal: { bot_name: 'Configured' } } }));
jest.mock('../xml/main.xml', () => '');
jest.mock('../accumulators-proposal-handler', () => ({ forgetAccumulatorsProposalRequest: jest.fn() }));
jest.mock('../blockly', () => ({}));
jest.mock('../utils', () => ({}));

let prepared;
let value;
beforeEach(() => {
    value = 47;
    dbot.workspace = { current_strategy_id: 'one', current_strategy_revision: 4, builder_mode: 'advanced', getAllBlocks: () => [] };
    prepared = Interpreter();
    dbot.interpreter = prepared;
    dbot.pendingRun = null;
    dbot.runSnapshot = null;
    dbot.is_bot_running = false;
    dbot.is_bot_starting = false;
    Object.assign(api_base, { api: {}, account_id: 'demo', token: 'fixture-token', is_authorized: true, is_stopping: false });
    window.Blockly = {
        derivWorkspace: dbot.workspace,
        utils: { idGenerator: { genUid: () => 'run-one' } },
        Xml: {
            workspaceToDom: () => new DOMParser().parseFromString(`<xml><block type="math_number"><field name="NUM">${value}</field></block></xml>`, 'application/xml').documentElement,
            domToText: source => new XMLSerializer().serializeToString(source),
        },
    };
    jest.spyOn(dbot, 'generateCode').mockReturnValue('captured-code');
});
afterEach(() => {
    jest.restoreAllMocks(); dbot.workspace = null; dbot.interpreter = null; dbot.pendingRun = null; dbot.is_bot_running = false;
});

const delayedCapture = () => {
    let finish;
    captureRunSnapshot.mockImplementationOnce(source => new Promise(resolve => {
        finish = () => resolve({ snapshot: Object.freeze({ ...source, revision: 5 }), currentRevision: 4 });
    }));
    return () => finish();
};

it('starts exactly once after durable source capture, using the clicked Run source despite later edits', async () => {
    const finish = delayedCapture();
    const starting = dbot.runBot();
    dbot.runBot();
    value = 89;
    await Promise.resolve();
    expect(prepared.run).not.toHaveBeenCalled();
    expect(captureRunSnapshot).toHaveBeenCalledTimes(1);
    finish();
    await starting;
    expect(prepared.run).toHaveBeenCalledWith('captured-code');
    expect(prepared.run).toHaveBeenCalledTimes(1);
    expect(dbot.runSnapshot.xml).toContain('>47<');
    expect(dbot.runSnapshot.xml).not.toContain('>89<');
    expect(dbot.runSnapshot.revision).toBe(5);
    expect(Object.isFrozen(dbot.runSnapshot)).toBe(true);
});

it('manual STOP cancels startup while the source write is still pending', async () => {
    const finish = delayedCapture();
    const starting = dbot.runBot();
    await Promise.resolve();
    await dbot.stopBot();
    finish();
    await starting;
    expect(prepared.run).not.toHaveBeenCalled();
    expect(dbot.is_bot_running).toBe(false);
});

it('does not start after account changes or after a snapshot storage failure', async () => {
    const finish = delayedCapture();
    const starting = dbot.runBot();
    await Promise.resolve();
    api_base.account_id = 'different-demo';
    finish();
    await starting;
    expect(prepared.run).not.toHaveBeenCalled();
    expect(observer.emit).toHaveBeenCalledWith('bot.click_stop');

    captureRunSnapshot.mockRejectedValueOnce(new Error('Quota exceeded'));
    await dbot.runBot();
    expect(prepared.run).not.toHaveBeenCalled();
    expect(observer.emit).toHaveBeenCalledWith('ui.log.error', 'Quota exceeded');
    expect(dbot.workspace.current_strategy_id).toBe('one');
});

it('cannot start while a saved strategy or mode is being loaded', () => {
    dbot.workspace.strategy_load_pending = 1;
    dbot.runBot();
    expect(prepared.run).not.toHaveBeenCalled();
    expect(dbot.generateCode).not.toHaveBeenCalled();
    expect(captureRunSnapshot).not.toHaveBeenCalled();
});
