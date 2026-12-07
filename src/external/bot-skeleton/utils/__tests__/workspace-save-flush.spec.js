import { flushWorkspaceSave, scheduleWorkspaceSave } from '../local-storage';

jest.mock('@/utils/protected-bot', () => ({ getProtectedBotRuntime: () => null }));
jest.mock('../../constants', () => ({ config: () => ({ default_file_name: 'Untitled Bot' }) }));
jest.mock('../../scratch/dbot-store', () => ({}));
jest.mock('../observer', () => ({ observer: { emit: jest.fn() } }));
jest.mock('../strategy-repository', () => ({ readStrategies: jest.fn(), writeStrategy: jest.fn(), deleteStrategies: jest.fn() }));

afterEach(() => jest.useRealTimers());

it('waits for an autosave already started by the debounce timer before allowing a load or explicit Save', async () => {
    jest.useFakeTimers();
    let release;
    const write = jest.fn(() => new Promise(resolve => { release = resolve; }));
    scheduleWorkspaceSave(write);
    jest.advanceTimersByTime(300);
    await Promise.resolve();
    let complete = false;
    const flush = flushWorkspaceSave().then(() => { complete = true; });
    await Promise.resolve();
    expect(complete).toBe(false);
    expect(write).toHaveBeenCalledTimes(1);
    release();
    await flush;
    expect(complete).toBe(true);
});

it('flushes the latest pending draft once and does not run a canceled older draft', async () => {
    jest.useFakeTimers();
    const older = jest.fn();
    const latest = jest.fn();
    scheduleWorkspaceSave(older);
    scheduleWorkspaceSave(latest);
    await flushWorkspaceSave();
    jest.runOnlyPendingTimers();
    expect(older).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
});
