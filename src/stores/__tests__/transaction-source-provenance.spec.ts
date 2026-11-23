import TransactionsStore from '../transactions-store';

jest.mock('@/external/bot-skeleton', () => ({ LogTypes: {} }));
jest.mock('@/components/shared', () => ({
    formatDate: (value: unknown) => String(value ?? ''),
    isEnded: (contract: { is_sold?: number }) => Boolean(contract.is_sold),
}));
jest.mock('@/utils/session-storage', () => ({
    getStoredItemsByUser: () => ({}), getStoredItemsByKey: () => ({}), setStoredItemsByKey: jest.fn(),
}));

const source = { id: 'snapshot-one', strategyId: 'configured', revision: 5, accountId: 'demo', xml: '<xml/>' };
const createStore = () => {
    const root = { run_panel: {
        run_id: 'ui-run-one', dbot: { runSnapshot: source, interpreter: { bot: { tradeEngine: { contractId: 'first' } } } },
    } };
    const store = new TransactionsStore(root as never, { client: { loginid: 'demo' } } as never);
    return { root, store };
};
const contract = (id: string, extra = {}) => ({ contract_id: id, accountID: 'demo', is_sold: 0, profit: 0, ...extra });
const rows = (store: TransactionsStore) => store.transactions.filter(row => typeof row.data === 'object').map(row => row.data! as Record<string, unknown>);

beforeEach(() => jest.spyOn(TransactionsStore.prototype, 'recoverPendingContracts').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

it('keeps settled trades linked to the original source after later edits and later runs', () => {
    const { root, store } = createStore();
    try {
        store.pushTransaction(contract('first') as never);
        root.run_panel.run_id = 'ui-run-two';
        root.run_panel.dbot.runSnapshot = { ...source, id: 'snapshot-two', revision: 9 };
        root.run_panel.dbot.interpreter.bot.tradeEngine.contractId = 'second';
        store.pushTransaction(contract('first', { is_sold: 1, profit: 1.25 }) as never);
        store.pushTransaction(contract('first', { is_sold: 1, profit: 1.25, run_snapshot_id: 'wrong' }) as never);
        expect(rows(store)).toHaveLength(1);
        expect(rows(store)[0]).toMatchObject({
            run_id: 'ui-run-one', run_snapshot_id: 'snapshot-one', strategy_id: 'configured', strategy_revision: 5, profit: 1.25,
        });
        expect(store.statistics.total_profit).toBe(1.25);
    } finally { store.disposeReactionsFn(); }
});

it('accepts owned bulk-leg provenance and does not borrow current source data for recovered or other-account contracts', () => {
    const { store } = createStore();
    try {
        store.pushTransaction(contract('hedge-leg', { run_snapshot_id: source.id, strategy_id: source.strategyId, strategy_revision: 5 }) as never);
        expect(rows(store)[0]).toMatchObject({ run_snapshot_id: 'snapshot-one', strategy_revision: 5 });
        store.pushTransaction(contract('recovered') as never);
        expect(rows(store)[0]).not.toHaveProperty('run_snapshot_id');
        store.pushTransaction(contract('first', { accountID: 'different-demo' }) as never);
        const foreign = store.elements['different-demo'].find(row => typeof row.data === 'object')!.data as Record<string, unknown>;
        expect(foreign).not.toHaveProperty('run_snapshot_id');
    } finally { store.disposeReactionsFn(); }
});
