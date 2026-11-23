// Actual repository/native IndexedDB integration; test database only, no broker.
import localForage from 'localforage';
import LZString from 'lz-string';
import * as repository from '../../src/external/bot-skeleton/utils/strategy-repository';
import * as second from '../../src/external/bot-skeleton/utils/strategy-repository.js?independent-client';
import { commitStrategyStorage } from '../../src/external/bot-skeleton/utils/strategy-storage-commit';

localForage.config({ name: 'dbot-dual-mode-audit-20261122', storeName: 'strategies' });
window.auditRepository = repository;
document.body.innerHTML = '<main><h1>Strategy storage test fixture</h1><p>Isolated test database only. No account, user drafts or broker.</p><button id="run-atomic">Run atomic storage checks without Web Locks</button><p id="ready">Ready</p><pre id="results"></pre></main>';
const xml = value => `<xml><block type="math_number"><field name="NUM">${value}</field></block></xml>`;
const key = 'saved_workspaces';
const backupKey = 'saved_workspaces:previous_valid';

async function simultaneous(operations) {
    const getItem = localForage.getItem;
    const readers = [];
    let released = false;
    localForage.getItem = async function (name) {
        const value = await getItem.call(localForage, name);
        if (name !== key || released) return value;
        return new Promise(resolve => {
            readers.push(() => resolve(value));
            if (readers.length === 2) { released = true; readers.forEach(reader => reader()); }
        });
    };
    try { return await Promise.allSettled(operations.map(operation => operation())); }
    finally { localForage.getItem = getItem; }
}

document.getElementById('run-atomic').onclick = async () => {
    const button = document.getElementById('run-atomic');
    button.disabled = true;
    const checks = [];
    const assert = (name, passed) => { checks.push({ name, passed }); if (!passed) throw new Error(name); };
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
    try {
        document.getElementById('ready').textContent = 'Running actual IndexedDB transactions';
        await localForage.clear(); // Only the dedicated fixture database above.
        Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
        await repository.writeStrategy({ id: 'shared', name: 'Fixture', xml: xml(1) }, 0);
        const saves = await simultaneous([
            () => repository.writeStrategy({ id: 'shared', xml: xml(47) }, 1),
            () => second.writeStrategy({ id: 'shared', xml: xml(89) }, 1),
        ]);
        assert('Exactly one competing revision is committed', saves.filter(result => result.status === 'fulfilled').length === 1);
        assert('The competing writer receives a conflict', saves.filter(result => result.status === 'rejected' && /another editor/.test(result.reason.message)).length === 1);
        const records = await repository.readStrategies();
        const winningXml = saves[0].status === 'fulfilled' ? xml(47) : xml(89);
        assert('Saved content matches the acknowledged writer', records.length === 1 && records[0].xml === winningXml && records[0].revision === 2);
        assert('The last valid revision is backed up', (await repository.readStrategyStorageBackup())[0].xml === xml(1));

        const source = { id: 'shared-run', strategyId: 'shared', mode: 'advanced', xml: winningXml };
        const runs = await simultaneous([
            () => repository.captureRunSnapshot(source, 2),
            () => second.captureRunSnapshot(source, 2),
        ]);
        assert('A reused run identity authorizes only one capture', runs.filter(result => result.status === 'fulfilled').length === 1 && runs.filter(result => result.status === 'rejected').length === 1);
        assert('The immutable snapshot matches the successful capture', JSON.stringify(await repository.readRunSnapshot(source.id)) === JSON.stringify(runs.find(result => result.status === 'fulfilled').value.snapshot));
        assert('Capturing a run does not replace editor settings', (await repository.readStrategies())[0].xml === winningXml);

        const original = await localForage.getItem(key);
        const previousBackup = await localForage.getItem(backupKey);
        let cloneFailure;
        try {
            await commitStrategyStorage({ original, next: LZString.compress('[]'), backup: original,
                snapshots: [{ key: 'dbot_run_snapshot:invalid-clone', value: { unsupported: () => 1 }, requireNew: true }] });
        } catch (error) { cloneFailure = error; }
        assert('Unsupported snapshot data rejects the commit', Boolean(cloneFailure));
        assert('Failure rolls back strategy and backup together', await localForage.getItem(key) === original && await localForage.getItem(backupKey) === previousBackup);
        assert('Failure leaves no partial immutable run record', (await localForage.getItem('dbot_run_snapshot:invalid-clone')) === null);

        await repository.writeStrategy({ id: 'shared', xml: xml(98) }, 2);
        const latest = await localForage.getItem(key);
        let staleFailure;
        try { await commitStrategyStorage({ original, next: original, backup: original }); }
        catch (error) { staleFailure = error; }
        assert('A stale container cannot overwrite a newer save', Boolean(staleFailure) && await localForage.getItem(key) === latest);

        await localForage.setItem('dbot_run_snapshot:corrupt-run', null);
        let corruptFailure;
        try { await repository.captureRunSnapshot({ ...source, id: 'corrupt-run', xml: xml(98) }, 3); }
        catch (error) { corruptFailure = error; }
        assert('A corrupt existing run identity is retained, never overwritten', Boolean(corruptFailure) && (await localForage.getItem('dbot_run_snapshot:corrupt-run')) === null);
        const immutable = await repository.readRunSnapshot(source.id);
        await repository.recordStrategyRun(immutable);
        await repository.recordStrategyRun(immutable);
        assert('Repeated acknowledgements retain the exact immutable run', JSON.stringify(await repository.readRunSnapshot(source.id)) === JSON.stringify(immutable));
        const afterAcknowledgements = (await repository.readStrategies())[0];
        assert('Late acknowledgements preserve the newer edited source', afterAcknowledgements.xml === xml(98) && afterAcknowledgements.revision === 3 && afterAcknowledgements.has_run);

        const beforeUnsupportedDriver = await localForage.getItem(key);
        const beforeUnsupportedBackup = await localForage.getItem(backupKey);
        const driver = localForage.driver;
        let unsupportedFailure;
        try {
            localForage.driver = () => localForage.LOCALSTORAGE;
            await commitStrategyStorage({ original: beforeUnsupportedDriver, next: LZString.compress('[]'), backup: beforeUnsupportedDriver });
        } catch (error) { unsupportedFailure = error; }
        finally { localForage.driver = driver; }
        assert('An unsafe storage driver blocks writes and retains both valid copies', Boolean(unsupportedFailure) && /unavailable/.test(unsupportedFailure.message) && await localForage.getItem(key) === beforeUnsupportedDriver && await localForage.getItem(backupKey) === beforeUnsupportedBackup);
        document.getElementById('ready').textContent = `PASS — ${checks.length} actual IndexedDB assertions`;
    } catch (error) {
        document.getElementById('ready').textContent = 'FAIL — ' + error.message;
    } finally {
        if (descriptor) Object.defineProperty(navigator, 'locks', descriptor);
        else delete navigator.locks;
        document.getElementById('results').textContent = JSON.stringify(checks, null, 2);
        button.disabled = false;
    }
};
