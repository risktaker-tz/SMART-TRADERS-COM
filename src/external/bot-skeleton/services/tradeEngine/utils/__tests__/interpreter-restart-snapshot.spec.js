import { prepareBuilderInterpreterInterface } from '../../../../utils/builder-interpreter-interface';
import { observer } from '../../../../utils/observer';
import { api_base } from '../../../api/api-base';
import Interface from '../../Interface';
import { createScope } from '../cliTools';
import Interpreter from '../interpreter';

jest.mock('@/components/shared', () => ({ isMultiplierContract: () => false, getRoundedNumber: value => value }));
jest.mock('../../../api/api-base', () => ({ api_base: {
    account_info: { loginid: 'demo' }, clearSubscriptions: jest.fn(),
} }));
jest.mock('../../../../constants/messages', () => ({ unrecoverable_errors: ['UnrecoverableFixture'] }));
jest.mock('../../../../utils/observer', () => ({ observer: {
    emit: jest.fn(), getState: () => ({}), setState: jest.fn(),
} }));
jest.mock('../broadcast', () => ({ contract: jest.fn(), contractStatus: jest.fn(), notify: jest.fn() }));
jest.mock('@deriv/js-interpreter/lib/js-interpreter.js', () => ({
    __esModule: true,
    default: class { run() { return true; } },
}));
jest.mock('../cliTools', () => ({ createScope: jest.fn(() => ({
    observer: {
        handlers: {},
        register(name, handler) { this.handlers[name] = handler; },
    },
    ticksService: { unsubscribeFromTicksService: jest.fn().mockResolvedValue() },
})) }));
jest.mock('../../Interface', () => ({ __esModule: true, default: jest.fn(() => {
    const OpenContract = jest.requireActual('../../trade/OpenContract').default;
    const Engine = OpenContract(class {});
    const tradeEngine = new Engine();
    Object.assign(tradeEngine, {
        options: { shouldRestartOnError: true }, tradeOptions: { amount: 2.75 },
        initArgs: ['original-init'], resetRuntimeMonitors: jest.fn(),
        init: jest.fn(function () { this.sourceAtInit = this.strategyRunSnapshot; }),
        start: jest.fn(function () { this.sourceAtStart = this.strategyRunSnapshot; }),
    });
    const raw = { console: { log: jest.fn() } };
    return { tradeEngine, getInterface: () => raw };
}) }));

const engines = () => Interface.mock.results.map(result => result.value.tradeEngine);
const scope = () => createScope.mock.results.at(-1).value;
const error = { code: 'RecoverableFixture', message: 'Recoverable fixture' };
const setup = mode => {
    const interpreter = Interpreter();
    const snapshot = Object.freeze({
        id: 'original-run', strategyId: 'saved-bot', revision: 5, mode, accountId: 'demo',
    });
    interpreter.bot.tradeEngine.strategyRunSnapshot = snapshot;
    const running = interpreter.run('controlled-interpreter-no-purchases');
    return { interpreter, snapshot, running };
};

beforeEach(() => {
    jest.clearAllMocks();
    api_base.account_info.loginid = 'demo';
    api_base.is_stopping = false;
});

it.each(['advanced', 'deriv_default'])('retains the same %s run source before replacement-engine init/start', mode => {
    const { interpreter, snapshot } = setup(mode);
    const original = interpreter.bot.tradeEngine;
    scope().observer.handlers.Error(error);
    const [first, restarted] = engines();
    expect(first).toBe(original);
    expect(engines()).toHaveLength(2);
    expect(restarted.strategyRunSnapshot).toBe(snapshot);
    expect(Object.isFrozen(restarted.strategyRunSnapshot)).toBe(true);
    expect(restarted.sourceAtInit).toBe(snapshot);
    expect(restarted.sourceAtStart).toBe(snapshot);
    expect(restarted.init).toHaveBeenCalledWith(...original.initArgs);
    expect(restarted.start).toHaveBeenCalledWith(original.tradeOptions);
    expect(restarted.init.mock.invocationCallOrder[0]).toBeLessThan(restarted.start.mock.invocationCallOrder[0]);
    // The existing public bot reference is outside this source-transfer change.
    expect(interpreter.bot.tradeEngine).toBe(original);

    restarted.contractId = 'owned';
    expect(restarted.getContractSourceMetadata('owned')).toEqual({
        strategy_id: snapshot.strategyId, strategy_revision: snapshot.revision, run_snapshot_id: snapshot.id,
    });
    expect(restarted.getContractSourceMetadata('unowned')).toEqual({});
    api_base.account_info.loginid = 'other-demo';
    expect(restarted.getContractSourceMetadata('owned')).toEqual({});
    expect(restarted.strategyRunSnapshot.accountId).toBe('demo');

    const raw = Interface.mock.results[1].value.getInterface();
    const prepared = prepareBuilderInterpreterInterface(raw, restarted);
    expect(prepared.globalConsole).toBe(raw.console);
    if (mode === 'advanced') expect(prepared.botInterface).toBe(raw);
    else expect(typeof prepared.botInterface.console).toBe('function');
});

it.each(['disabled', 'unrecoverable'])('does not replace the engine when restart is %s', async state => {
    const { running, snapshot } = setup('deriv_default');
    if (state === 'disabled') engines()[0].options.shouldRestartOnError = false;
    const failure = state === 'unrecoverable' ? { ...error, code: 'UnrecoverableFixture' } : error;
    const rejected = expect(running).rejects.toBe(failure);
    scope().observer.handlers.Error(failure);
    await rejected;
    expect(engines()).toHaveLength(1);
    expect(engines()[0].strategyRunSnapshot).toBe(snapshot);
});

it('does not restart a stopped run when a late recoverable error arrives', async () => {
    const { interpreter, snapshot } = setup('deriv_default');
    const originalScope = scope();
    await interpreter.stop();
    expect(originalScope.stopped).toBe(true);
    originalScope.observer.handlers.Error(error);
    expect(engines()).toHaveLength(1);
    expect(engines()[0].strategyRunSnapshot).toBe(snapshot);
});

it.each(['InvalidToken', 'SellNotAvailableCustom'])('preserves the existing %s error/Stop branch', code => {
    setup('deriv_default');
    scope().observer.handlers.Error({ ...error, code });
    expect(engines()).toHaveLength(1);
    expect(observer.emit).toHaveBeenCalledWith(code === 'InvalidToken' ? 'client.invalid_token' : 'bot.click_stop');
});
