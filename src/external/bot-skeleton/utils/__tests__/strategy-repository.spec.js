import LZString from 'lz-string';
import localForage from 'localforage';
import { readStrategies, writeStrategy, deleteStrategies, recordStrategyRun, readRunSnapshot, captureRunSnapshot, readStrategyStorageBackup } from '../strategy-repository';

jest.mock('localforage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
// Repository tests use an atomic storage model; the real IndexedDB transaction
// (including competing connections and rollback) is exercised in the browser fixture.
let mockAtomicCommit = Promise.resolve();
jest.mock('../strategy-storage-commit', () => ({
    STRATEGY_STORAGE_KEY: 'saved_workspaces',
    STRATEGY_BACKUP_KEY: 'saved_workspaces:previous_valid',
    commitStrategyStorage: ({ original, next, backup, snapshots = [] }) => {
        const storage = jest.requireMock('localforage');
        const commit = async () => {
            if ((await storage.getItem('saved_workspaces')) !== original) {
                throw new Error('Saved strategies changed in another editor.');
            }
            for (const snapshot of snapshots) {
                const existing = await storage.getItem(snapshot.key);
                if (existing && snapshot.requireNew) throw new Error('This run identity is already in use.');
                if (existing && JSON.stringify(existing) !== JSON.stringify(snapshot.value)) {
                    throw new Error('This run snapshot already exists and cannot be overwritten.');
                }
            }
            await storage.setItem('saved_workspaces:previous_valid', backup);
            await storage.setItem('saved_workspaces', next);
            for (const snapshot of snapshots) await storage.setItem(snapshot.key, snapshot.value);
        };
        const result = mockAtomicCommit.then(commit, commit);
        mockAtomicCommit = result.catch(() => {});
        return result;
    },
}));
let stored;
const xml = value => '<xml><block type="math_number"><field name="NUM">' + value + '</field></block></xml>';
beforeEach(() => {
    mockAtomicCommit = Promise.resolve();
    stored = null;
    const snapshots = new Map();
    localForage.getItem.mockImplementation(async key => key === 'saved_workspaces' ? stored : snapshots.get(key));
    localForage.setItem.mockImplementation(async (key, value) => {
        if (key === 'saved_workspaces') stored = value;
        else snapshots.set(key, value);
    });
});

it('round-trips complete payloads, revisions and a recoverable previous valid revision', async () => {
    const source = { id: 'one', name: 'Strategy', xml: xml(47), has_run: true };
    await writeStrategy(source, 0);
    expect((await readStrategies())[0]).toMatchObject({ ...source, revision: 1, mode: 'advanced' });
    await writeStrategy({ ...source, xml: xml(89) }, 1);
    expect((await readStrategies())[0]).toMatchObject({ xml: xml(89), revision: 2, previousValid: { xml: xml(47), revision: 1 } });
});

it('serializes delayed writes for different strategies without losing either record', async () => {
    await Promise.all([writeStrategy({ id: 'one', xml: xml(1) }, 0), writeStrategy({ id: 'two', xml: xml(2) }, 0)]);
    expect((await readStrategies()).map(record => record.id).sort()).toEqual(['one', 'two']);
});

it('rejects stale writes and stale editors after a deletion', async () => {
    await writeStrategy({ id: 'one', xml: xml(1) }, 0);
    await expect(writeStrategy({ id: 'one', xml: xml(2) }, 0)).rejects.toThrow('another editor');
    expect((await readStrategies())[0].xml).toBe(xml(1));
    await deleteStrategies(['one']);
    await expect(writeStrategy({ id: 'one', xml: xml(3) }, 1)).rejects.toThrow('deleted');
    expect(await readStrategies()).toEqual([]);
});

it('prevents a legacy revision-zero editor from resurrecting a deleted bot', async () => {
    stored = LZString.compress(JSON.stringify([{ id: 'legacy', xml: xml(1) }]));
    await deleteStrategies(['legacy']);
    await expect(writeStrategy({ id: 'legacy', xml: xml(2) }, 0)).rejects.toThrow('deleted');
    expect(await readStrategies()).toEqual([]);
    expect(JSON.parse(LZString.decompress(stored))[0]).not.toHaveProperty('xml');
});

it('retains corrupt storage and rejects invalid new snapshots without overwriting valid data', async () => {
    stored = 'corrupt';
    await expect(writeStrategy({ id: 'one', xml: xml(1) }, 0)).rejects.toThrow();
    expect(stored).toBe('corrupt');
    stored = LZString.compress('[]');
    await writeStrategy({ id: 'one', xml: xml(1) }, 0);
    const valid = stored;
    await expect(writeStrategy({ id: 'one', xml: '<xml>' }, 1)).rejects.toThrow();
    expect(stored).toBe(valid);
});

it('propagates quota and storage errors instead of reporting a successful save', async () => {
    localForage.setItem.mockRejectedValueOnce(new Error('Quota exceeded'));
    await expect(writeStrategy({ id: 'one', xml: xml(1) }, 0)).rejects.toThrow('Quota exceeded');
    expect(await readStrategies()).toEqual([]);
});

it.each([5, {}])('rejects a non-string strategy identity without corrupting the readable container: %p', async id => {
    await writeStrategy({ id: 'valid', name: 'Existing', xml: xml(47) }, 0);
    await expect(writeStrategy({ id, name: 'Invalid identity', xml: xml(1) }, 0)).rejects.toThrow('identity');
    expect(await readStrategies()).toEqual([expect.objectContaining({ id: 'valid', xml: xml(47), revision: 1 })]);
});

it.each(['id', 'strategyId'])('rejects a non-string immutable run %s before changing stored records', async key => {
    await writeStrategy({ id: 'valid', name: 'Existing', xml: xml(47) }, 0);
    const source = { id: 'run', strategyId: 'valid', mode: 'advanced', xml: xml(1), [key]: 5 };
    await expect(captureRunSnapshot(source, key === 'strategyId' ? 0 : 1)).rejects.toThrow('identity');
    expect(await readStrategies()).toEqual([expect.objectContaining({ id: 'valid', xml: xml(47), revision: 1 })]);
    expect(await readRunSnapshot('run')).toBeUndefined();
});

it('rejects an invalid deletion identity without corrupting or removing existing strategies', async () => {
    await writeStrategy({ id: 'valid', name: 'Existing', xml: xml(47) }, 0);
    await expect(deleteStrategies([5])).rejects.toThrow('identity');
    expect(await readStrategies()).toEqual([expect.objectContaining({ id: 'valid', xml: xml(47), revision: 1 })]);
});

it('keeps late runtime updates separate from the latest editable strategy', async () => {
    await writeStrategy({ id: 'one', name: 'Named', xml: xml(1) }, 0);
    const run = { id: 'run-one', strategyId: 'one', revision: 1, xml: xml(1) };
    await writeStrategy({ id: 'one', name: 'Named', xml: xml(2) }, 1);
    await recordStrategyRun(run);
    await recordStrategyRun({ ...run, id: 'run-two', revision: 2, xml: xml(2) });
    expect(await readRunSnapshot('run-one')).toEqual(run);
    await expect(recordStrategyRun({ ...run, xml: xml(3) })).rejects.toThrow('cannot be overwritten');
    expect((await readStrategies())[0]).toMatchObject({ xml: xml(2), revision: 2, has_run: true });
    await deleteStrategies(['one']);
    await recordStrategyRun(run);
    expect(await readStrategies()).toEqual([]);
});

it('durably captures a new run source before it has ever purchased a contract', async () => {
    const source = { id: 'run-one', strategyId: 'one', mode: 'advanced', name: 'Configured', xml: xml(47) };
    const captured = await captureRunSnapshot(source, 0);
    expect(captured.snapshot).toMatchObject({ ...source, revision: 1 });
    expect(Object.isFrozen(captured.snapshot)).toBe(true);
    expect(await readRunSnapshot(source.id)).toEqual(captured.snapshot);
    expect((await readStrategies())[0]).toMatchObject({ id: 'one', revision: 1, xml: xml(47) });
    expect((await readStrategies())[0].has_run).not.toBe(true);
});

it('reserves a run version without replacing later editor settings and keeps subsequent saves monotonic', async () => {
    await writeStrategy({ id: 'one', name: 'Configured', xml: xml(1) }, 0);
    const captured = await captureRunSnapshot({ id: 'run-one', strategyId: 'one', mode: 'advanced', xml: xml(2) }, 1);
    expect(captured.snapshot.revision).toBe(2);
    expect((await readStrategies())[0]).toMatchObject({ xml: xml(1), revision: 1, revisionCounter: 2 });
    await writeStrategy({ id: 'one', xml: xml(3) }, 1);
    await recordStrategyRun(captured.snapshot);
    expect((await readStrategies())[0]).toMatchObject({ xml: xml(3), revision: 3 });
    expect((await readRunSnapshot('run-one')).xml).toBe(xml(2));
});

it('rejects run capture on storage failure, stale revisions, deleted bots and reused run identities', async () => {
    const source = { id: 'run-one', strategyId: 'one', mode: 'advanced', xml: xml(2) };
    await writeStrategy({ id: 'one', xml: xml(1) }, 0);
    await expect(captureRunSnapshot(source, 0)).rejects.toThrow('another editor');
    const previous = stored;
    localForage.setItem.mockRejectedValueOnce(new Error('Quota exceeded'));
    await expect(captureRunSnapshot(source, 1)).rejects.toThrow('Quota exceeded');
    expect(stored).toBe(previous);
    await captureRunSnapshot(source, 1);
    await expect(captureRunSnapshot({ ...source, xml: xml(3) }, 1)).rejects.toThrow('already in use');
    expect((await readRunSnapshot('run-one')).xml).toBe(xml(2));
    await deleteStrategies(['one']);
    await expect(captureRunSnapshot({ ...source, id: 'run-two' }, 1)).rejects.toThrow('deleted');
});

it('keeps a separately readable last valid container when the primary is corrupt, and removes deleted sources from recovery', async () => {
    await writeStrategy({ id: 'one', xml: xml(1) }, 0);
    await writeStrategy({ id: 'one', xml: xml(2) }, 1);
    const current = stored;
    stored = 'corrupt';
    await expect(readStrategies()).rejects.toThrow();
    expect((await readStrategyStorageBackup())[0].xml).toBe(xml(1));
    expect(stored).toBe('corrupt');
    stored = current;
    await deleteStrategies(['one']);
    expect((await readStrategyStorageBackup())[0]).toMatchObject({ id: 'one', deleted: true });
    expect((await readStrategyStorageBackup())[0]).not.toHaveProperty('xml');
});

it('rejects corrupt revision metadata without replacing the original payload', async () => {
    stored = LZString.compress(JSON.stringify([{ id: 'one', xml: xml(1), revision: 1, revisionCounter: 'invalid' }]));
    const original = stored;
    await expect(writeStrategy({ id: 'one', xml: xml(2) }, 1)).rejects.toThrow('retained');
    expect(stored).toBe(original);
});

it('rejects future XML formats and inconsistent modes before changing saved or run data', async () => {
    await writeStrategy({ id: 'one', xml: xml(1) }, 0);
    const previous = stored;
    const future = xml(2).replace('<xml>', '<xml strategy_schema_version="2">');
    const wrongMode = xml(2).replace('<xml>', '<xml builder_mode="deriv_default">');
    await expect(writeStrategy({ id: 'one', xml: future }, 1)).rejects.toThrow('unsupported');
    await expect(writeStrategy({ id: 'one', xml: wrongMode, mode: 'advanced' }, 1)).rejects.toThrow('inconsistent');
    await expect(captureRunSnapshot({ id: 'run-one', strategyId: 'one', mode: 'advanced', xml: future }, 1)).rejects.toThrow('unsupported');
    expect(stored).toBe(previous);
    expect(await readRunSnapshot('run-one')).toBeUndefined();
});

it('uses one exclusive origin lock for separate editor instances and rejects their stale revisions', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
    let lock = Promise.resolve();
    const request = jest.fn((_name, operation) => {
        const next = lock.then(operation, operation);
        lock = next.catch(() => {});
        return next;
    });
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    const getItem = localForage.getItem.getMockImplementation();
    const setItem = localForage.setItem.getMockImplementation();
    let second;
    jest.isolateModules(() => {
        const storage = require('localforage');
        storage.getItem.mockImplementation(getItem);
        storage.setItem.mockImplementation(setItem);
        second = require('../strategy-repository');
    });
    try {
        await Promise.all([
            writeStrategy({ id: 'one', xml: xml(1) }, 0),
            second.writeStrategy({ id: 'two', xml: xml(2) }, 0),
        ]);
        expect((await readStrategies()).map(record => record.id).sort()).toEqual(['one', 'two']);
        const changes = await Promise.allSettled([
            writeStrategy({ id: 'one', xml: xml(47) }, 1),
            second.writeStrategy({ id: 'one', xml: xml(89) }, 1),
        ]);
        expect(changes.map(change => change.status)).toEqual(['fulfilled', 'rejected']);
        expect((await readStrategies()).find(record => record.id === 'one').xml).toBe(xml(47));
        expect(request.mock.calls.map(([name]) => name)).toEqual(Array(4).fill('dbot-strategies'));
    } finally {
        if (descriptor) Object.defineProperty(navigator, 'locks', descriptor);
        else delete navigator.locks;
    }
});

it('does not report both independent saves successful while losing a record without Web Locks', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    const originalGet = localForage.getItem.getMockImplementation();
    const originalSet = localForage.setItem.getMockImplementation();
    const readers = [];
    let released = false;
    const concurrentGet = key => {
        if (key !== 'saved_workspaces' || released) return originalGet(key);
        return new Promise(resolve => {
            readers.push(resolve);
            if (readers.length === 2) {
                released = true;
                const sameRevision = stored;
                readers.forEach(reader => reader(sameRevision));
            }
        });
    };
    localForage.getItem.mockImplementation(concurrentGet);
    let second;
    jest.isolateModules(() => {
        const storage = jest.requireMock('localforage');
        storage.getItem.mockImplementation(concurrentGet);
        storage.setItem.mockImplementation(originalSet);
        second = jest.requireActual('../strategy-repository');
    });
    try {
        const changes = await Promise.allSettled([
            writeStrategy({ id: 'one', xml: xml(47) }, 0),
            second.writeStrategy({ id: 'two', xml: xml(89) }, 0),
        ]);
        const records = await readStrategies();
        if (changes.every(change => change.status === 'fulfilled')) {
            expect(records.map(record => record.id).sort()).toEqual(['one', 'two']);
        } else {
            expect(changes.filter(change => change.status === 'fulfilled')).toHaveLength(1);
            expect(records).toHaveLength(1);
            expect(records[0].id).toBe(changes[0].status === 'fulfilled' ? 'one' : 'two');
            expect(changes.find(change => change.status === 'rejected').reason.message).toContain('another editor');
        }
    } finally {
        if (descriptor) Object.defineProperty(navigator, 'locks', descriptor);
        else delete navigator.locks;
    }
});

it('does not leave an immutable run record behind when committing its strategy fails', async () => {
    await writeStrategy({ id: 'one', name: 'Configured', xml: xml(47) }, 0);
    const previous = stored;
    const setItem = localForage.setItem.getMockImplementation();
    localForage.setItem.mockImplementation(async (key, value) => {
        if (key === 'saved_workspaces') throw new Error('Quota exceeded during commit');
        return setItem(key, value);
    });
    await expect(captureRunSnapshot({ id: 'failed-run', strategyId: 'one', mode: 'advanced', xml: xml(47) }, 1))
        .rejects.toThrow('Quota exceeded');
    expect(stored).toBe(previous);
    expect(await readRunSnapshot('failed-run')).toBeUndefined();
});
