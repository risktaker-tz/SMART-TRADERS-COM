import localForage from 'localforage';
import { resolveBuilderMode } from './builder-mode-loading';
import LZString from 'lz-string';
import { getWorkspaceStrategySignature } from './workspace-selection';
import { commitStrategyStorage, STRATEGY_STORAGE_KEY as STORAGE_KEY, STRATEGY_BACKUP_KEY as BACKUP_KEY } from './strategy-storage-commit';
let pending = Promise.resolve();
const validIdentity = value => typeof value === 'string' && value.trim().length > 0;

const decodeStrategies = raw => {
    if (raw == null) return [];
    let records;
    try { records = JSON.parse(LZString.decompress(raw)); }
    catch { throw new Error('Saved strategies could not be read. Your stored data has been retained.'); }
    if (!Array.isArray(records) || records.some(record => !record || !validIdentity(record.id) ||
        (record.schemaVersion !== undefined && (!Number.isInteger(record.schemaVersion) || record.schemaVersion < 1)) ||
        ['revision', 'revisionCounter'].some(key => record[key] !== undefined &&
            (!Number.isInteger(record[key]) || record[key] < 0)))) {
        throw new Error('Saved strategies could not be read. Your stored data has been retained.');
    }
    return records;
};
const readStoredStrategies = async () => decodeStrategies(await localForage.getItem(STORAGE_KEY));
export const readStrategies = async () => (await readStoredStrategies()).filter(record => record.deleted !== true);
export const readStrategyStorageBackup = async () => decodeStrategies(await localForage.getItem(BACKUP_KEY));

// All writes share one transaction, including explicit Save, autosave and delete.
// Web Locks serializes tabs on the same origin before the read/modify/write.
const transact = (change, { deleting = false } = {}) => {
    const execute = async () => {
        const original = await localForage.getItem(STORAGE_KEY);
        const records = decodeStrategies(original);
        const snapshots = [];
        const updated = await change(records, snapshots);
        const next = LZString.compress(JSON.stringify(updated));
        // Confirm a recoverable container before replacing its primary copy.
        // Delete backs up the sanitized result so recovery cannot resurrect it.
        await commitStrategyStorage({
            original, next, backup: deleting ? next : original ?? LZString.compress('[]'), snapshots,
        });
        return updated.filter(record => record.deleted !== true);
    };
    const task = () => typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('dbot-strategies', execute)
        : execute();
    const result = pending.then(task, task);
    pending = result.catch(() => {});
    return result;
};

export const writeStrategy = (record, expectedRevision) => transact(records => {
    if (!validIdentity(record?.id)) throw new Error('The strategy identity is incomplete.');
    if (typeof record.xml !== 'string' || !record.xml.trim()) {
        throw new Error('Cannot save an empty strategy.');
    }
    const document = new DOMParser().parseFromString(record.xml, 'application/xml');
    if (document.querySelector('parsererror') || document.documentElement.nodeName !== 'xml' ||
        !document.querySelector('block')) {
        throw new Error('Cannot save an invalid strategy. The previous revision has been retained.');
    }
    const index = records.findIndex(item => item.id === record.id);
    const previous = records[index];
    if (previous?.deleted) throw new Error('This strategy was deleted. Save a new strategy instead of overwriting it.');
    const mode = record.mode ?? previous?.mode ?? 'advanced';
    resolveBuilderMode(document.documentElement, mode);
    if (!['advanced', 'deriv_default'].includes(mode) || (previous?.schemaVersion ?? 1) > 1 ||
        (record.schemaVersion !== undefined && record.schemaVersion !== 1)) {
        throw new Error('This saved strategy format is unsupported. Its original data has been retained.');
    }
    const revision = previous?.revision ?? 0;
    if ((previous && expectedRevision === undefined) ||
        (expectedRevision !== undefined && expectedRevision !== revision)) {
        throw new Error('This strategy changed in another editor. Reopen its latest saved revision before saving.');
    }
    const timestamp = Date.now();
    const next = {
        ...previous, ...record,
        mode,
        schemaVersion: 1,
        revision: Math.max(revision, previous?.revisionCounter ?? 0) + 1,
        save_type: record.save_type === 'unsaved' && previous?.save_type ? previous.save_type : record.save_type,
        timestamp,
        createdAt: previous?.createdAt ?? timestamp,
        lastValidSavedAt: timestamp,
        previousValid: previous ? {
            xml: previous.xml, revision, mode: previous.mode ?? 'advanced',
            name: previous.name, timestamp: previous.timestamp,
        } : undefined,
    };
    if (index < 0) records.push(next);
    else records[index] = next;
    return records.sort((a, b) => Number(b.timestamp ?? 0) - Number(a.timestamp ?? 0));
});

export const deleteStrategies = ids => transact(records => {
    if (!Array.isArray(ids) || ids.some(id => !validIdentity(id))) {
        throw new Error('A strategy deletion identity is incomplete.');
    }
    for (const id of ids) {
        const index = records.findIndex(record => record.id === id);
        // Retain only an ID/revision tombstone, never the deleted strategy XML.
        const tombstone = { id, deleted: true, revision: (records[index]?.revision ?? 0) + 1 };
        if (index < 0) records.push(tombstone);
        else records[index] = tombstone;
    }
    return records;
}, { deleting: true });

export const recordStrategyRun = snapshot => transact((records, snapshots) => {
    if (!validIdentity(snapshot?.id) || !validIdentity(snapshot?.strategyId) || typeof snapshot.xml !== 'string' ||
        !Number.isInteger(snapshot.revision) || snapshot.revision < 0) {
        throw new Error('The run source snapshot is incomplete.');
    }
    const key = 'dbot_run_snapshot:' + snapshot.id;
    snapshots.push({ key, value: snapshot, requireNew: false });
    const record = records.find(item => item.id === snapshot.strategyId && !item.deleted);
    // A late purchase acknowledgement must never resurrect a deleted strategy.
    if (record) {
        record.has_run = true;
        record.last_run_at = Date.now();
        record.lastRunSnapshotId = snapshot.id;
    }
    return records;
});

export const readRunSnapshot = id => localForage.getItem('dbot_run_snapshot:' + id);

// Reserve a version for an immutable run source without replacing a newer editor
// draft. A run-only version may be newer than the last explicitly saved source;
// subsequent editor saves advance beyond that reserved version.
export const captureRunSnapshot = async (source, expectedRevision) => {
    let captured;
    let currentRevision;
    await transact((records, snapshots) => {
        if (!validIdentity(source?.id) || !validIdentity(source?.strategyId) || !['advanced', 'deriv_default'].includes(source.mode)) {
            throw new Error('The run source identity is incomplete.');
        }
        const document = new DOMParser().parseFromString(source.xml, 'application/xml');
        if (document.querySelector('parsererror') || document.documentElement.nodeName !== 'xml' || !document.querySelector('block')) {
            throw new Error('The run source is invalid. The bot was not started.');
        }
        resolveBuilderMode(document.documentElement, source.mode);
        let record = records.find(item => item.id === source.strategyId);
        if (record?.deleted) throw new Error('This strategy was deleted. The bot was not started.');
        if ((record?.revision ?? 0) !== expectedRevision || (record?.schemaVersion ?? 1) > 1) {
            throw new Error('The saved strategy changed in another editor. Reopen it before running.');
        }
        if (!record) {
            const now = Date.now();
            record = {
                id: source.strategyId, name: source.name, mode: source.mode, xml: source.xml,
                schemaVersion: 1, revision: 1, save_type: 'unsaved', timestamp: now,
                createdAt: now, lastValidSavedAt: now,
                smart_traders_protected_runtime: source.protectedRuntime ?? null,
            };
            records.push(record);
        }
        const sameSource = record.mode === source.mode &&
            getWorkspaceStrategySignature(record.xml) === getWorkspaceStrategySignature(source.xml);
        const revision = sameSource ? record.revision : Math.max(record.revision, record.revisionCounter ?? 0) + 1;
        if (!sameSource) record.revisionCounter = revision;
        captured = { ...source, revision };
        const key = 'dbot_run_snapshot:' + source.id;
        snapshots.push({ key, value: captured, requireNew: true });
        currentRevision = record.revision;
        return records;
    });
    return { snapshot: Object.freeze(captured), currentRevision };
};
