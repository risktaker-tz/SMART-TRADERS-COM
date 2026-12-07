import localForage from 'localforage';

export const STRATEGY_STORAGE_KEY = 'saved_workspaces';
export const STRATEGY_BACKUP_KEY = 'saved_workspaces:previous_valid';

// Use the existing localForage database/store. A native read/write transaction
// makes the revision check, backup and immutable run records one atomic commit,
// including in browsers without Web Locks. Never silently use an unsafe driver.
export const commitStrategyStorage = async ({ original, next, backup, snapshots = [] }) => {
    await localForage.ready();
    if (localForage.driver() !== localForage.INDEXEDDB || typeof indexedDB === 'undefined') {
        throw new Error('Safe strategy storage is unavailable. Your workspace has been retained.');
    }
    const { name, storeName } = localForage.config();
    return new Promise((resolve, reject) => {
        let database;
        let settled = false;
        let failure;
        const finish = error => {
            if (settled) return;
            settled = true;
            database?.close();
            if (error) reject(error);
            else resolve();
        };
        const request = indexedDB.open(name);
        request.onerror = () => finish(failure ?? request.error ?? new Error('Strategy storage could not be opened.'));
        request.onblocked = () => finish(new Error('Strategy storage is busy. Your workspace has been retained.'));
        request.onupgradeneeded = () => {
            failure = new Error('Strategy storage changed in another editor. Your workspace has been retained.');
            request.transaction.abort();
        };
        request.onsuccess = () => {
            database = request.result;
            if (settled) { database.close(); return; }
            let transaction;
            try { transaction = database.transaction(storeName, 'readwrite'); }
            catch (error) { finish(error); return; }
            const abort = error => {
                failure = error;
                try { transaction.abort(); }
                catch { finish(error); }
            };
            transaction.oncomplete = () => finish(failure);
            transaction.onabort = () => finish(failure ?? transaction.error ?? new Error('Strategy storage was not committed.'));
            transaction.onerror = () => { failure ??= transaction.error; };
            const store = transaction.objectStore(storeName);
            let remaining = snapshots.length + 1;
            const ready = () => {
                if (--remaining || failure) return;
                try {
                    store.put(backup, STRATEGY_BACKUP_KEY);
                    store.put(next, STRATEGY_STORAGE_KEY);
                    snapshots.forEach(snapshot => store.put(snapshot.value, snapshot.key));
                } catch (error) { abort(error); }
            };
            const current = store.get(STRATEGY_STORAGE_KEY);
            current.onsuccess = () => {
                if ((current.result ?? null) !== original) {
                    abort(new Error('Saved strategies changed in another editor. Your workspace has been retained.'));
                    return;
                }
                ready();
            };
            snapshots.forEach(snapshot => {
                // A stored null/undefined value still reserves its identity.
                const existing = store.openCursor(snapshot.key);
                existing.onsuccess = () => {
                    try {
                        if (existing.result && snapshot.requireNew) {
                            abort(new Error('This run identity is already in use.'));
                        } else if (existing.result && JSON.stringify(existing.result.value) !== JSON.stringify(snapshot.value)) {
                            abort(new Error('This run snapshot already exists and cannot be overwritten.'));
                        } else ready();
                    } catch (error) { abort(error); }
                };
            });
        };
    });
};
