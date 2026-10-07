/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Tests for the copy trading activity journal reconciliation helper:
 * profit-table matching (win/loss/P/L), graceful degradation when a copier
 * token cannot be used, and the cooldown marker behaviour.
 */

const socketInstances = [];
let socketHandler = null;

class MockWebSocket {
    constructor(url) {
        this.url = url;
        this.sent = [];
        this.handlers = {};
        socketInstances.push(this);
        socketHandler?.(this);
    }
    on(event, handler) {
        this.handlers[event] = handler;
    }
    send(message) {
        this.sent.push(message);
    }
    close() {
        this.closed = true;
    }
    terminate() {
        this.terminated = true;
    }
    emit(event, payload) {
        this.handlers[event]?.(payload);
    }
    // Test helper: emulate the gateway answering.
    receive(payload) {
        this.emit('message', JSON.stringify(payload));
    }
}

jest.mock('ws', () => MockWebSocket);

jest.mock('../_security', () => ({}));

const { fetchProfitTable, reconcileJournal, settleRowsFromProfitTable, shouldReconcile } = require('../_copy_journal');

const createSupabase = results => {
    const calls = [];
    const queue = [...results];
    const from = jest.fn(table => {
        const state = { table, operation: 'select', filters: [] };
        let consumed;
        const consume = () => {
            if (!consumed) {
                calls.push(state);
                consumed = Promise.resolve(queue.shift() || { data: null, error: null, count: null });
            }
            return consumed;
        };
        const builder = {
            select: (_columns, options) => {
                state.columns = _columns;
                state.options = options;
                return builder;
            },
            update: payload => {
                state.operation = 'update';
                state.payload = payload;
                return builder;
            },
            eq: (column, value) => {
                state.filters.push(['eq', column, value]);
                return builder;
            },
            gte: (column, value) => {
                state.filters.push(['gte', column, value]);
                return builder;
            },
            order: () => builder,
            limit: () => builder,
            maybeSingle: consume,
            then: (resolve, reject) => consume().then(resolve, reject),
        };
        return builder;
    });
    return { client: { from }, calls, remaining: () => queue.length };
};

describe('copy trading journal reconciliation', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        socketInstances.length = 0;
        socketHandler = null;
        global.fetch = jest.fn();
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });

    describe('fetchProfitTable', () => {
        it('opens one short-lived OTP websocket and resolves the settled transactions', async () => {
            global.fetch.mockResolvedValue({
                ok: true,
                json: async () => ({ data: { url: 'wss://gateway/ws/demo?otp=abc' } }),
            });
            socketHandler = socket => {
                setTimeout(() => {
                    socket.emit('open');
                    socket.receive({
                        msg_type: 'profit_table',
                        profit_table: {
                            transactions: [
                                {
                                    contract_id: 4867502908,
                                    transaction_id: 10867502908,
                                    buy_price: 2,
                                    sell_price: 4,
                                    payout: 4,
                                    sell_time: 1700000000,
                                },
                            ],
                        },
                    });
                }, 0);
            };

            const transactions = await fetchProfitTable('copier-token', 'CRFOLLOW1', { dateFrom: 1699990000000 });

            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('/accounts/CRFOLLOW1/otp'),
                expect.objectContaining({
                    method: 'POST',
                    headers: expect.objectContaining({ Authorization: 'Bearer copier-token' }),
                })
            );
            expect(socketInstances).toHaveLength(1);
            expect(JSON.parse(socketInstances[0].sent[0])).toEqual(
                expect.objectContaining({ profit_table: 1, date_from: 1699990000, sort: 'DESC' })
            );
            expect(transactions).toHaveLength(1);
            expect(socketInstances[0].closed).toBe(true);
        });

        it('rejects gracefully when the OTP endpoint denies the token', async () => {
            global.fetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) });

            await expect(fetchProfitTable('copier-token', 'CRFOLLOW1', {})).rejects.toMatchObject({
                statusCode: 403,
            });
            expect(socketInstances).toHaveLength(0);
        });

        it('rejects with the gateway error when the socket reports one', async () => {
            global.fetch.mockResolvedValue({
                ok: true,
                json: async () => ({ data: { url: 'wss://gateway/ws/demo?otp=abc' } }),
            });
            socketHandler = socket => {
                setTimeout(() => {
                    socket.emit('open');
                    socket.receive({ error: { code: 'PermissionDenied', message: 'No access' } });
                }, 0);
            };

            await expect(fetchProfitTable('copier-token', 'CRFOLLOW1', {})).rejects.toMatchObject({
                statusCode: 403,
            });
        });
    });

    describe('settleRowsFromProfitTable', () => {
        const openRows = [
            { id: 'row-1', contract_id: '4867502908', transaction_id: '10867502908' },
            { id: 'row-2', contract_id: '', transaction_id: '10867502909' },
            { id: 'row-3', contract_id: '999', transaction_id: '000' },
        ];

        it('computes win/loss and P/L from sell_price − buy_price', () => {
            const updates = settleRowsFromProfitTable(openRows, [
                { contract_id: 4867502908, transaction_id: 10867502908, buy_price: 2, sell_price: 4, payout: 4, sell_time: 1700000000 },
                { contract_id: 777, transaction_id: 10867502909, buy_price: 5, sell_price: 0, payout: 0, sell_time: 1700000100 },
            ]);

            expect(updates).toEqual([
                expect.objectContaining({ id: 'row-1', outcome: 'won', profit: 2, payout: 4 }),
                expect.objectContaining({ id: 'row-2', outcome: 'lost', profit: -5 }),
            ]);
        });

        it('skips rows the profit table does not report yet', () => {
            const updates = settleRowsFromProfitTable(openRows, []);
            expect(updates).toEqual([]);
        });
    });

    describe('reconcileJournal', () => {
        const openRow = {
            id: 'row-1',
            copier_loginid: 'CRFOLLOW1',
            contract_id: '4867502908',
            transaction_id: '10867502908',
            created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
        };
        const credentialRow = {
            id: 'credential-1',
            copier_loginid: 'CRFOLLOW1',
            encrypted_token: 'enc',
            token_iv: 'iv',
            token_tag: 'tag',
        };

        it('settles open rows and records the cooldown marker', async () => {
            global.fetch.mockResolvedValue({
                ok: true,
                json: async () => ({ data: { url: 'wss://gateway/ws/demo?otp=abc' } }),
            });
            socketHandler = socket => {
                setTimeout(() => {
                    socket.emit('open');
                    socket.receive({
                        msg_type: 'profit_table',
                        profit_table: {
                            transactions: [
                                {
                                    contract_id: 4867502908,
                                    transaction_id: 10867502908,
                                    buy_price: 2,
                                    sell_price: 4.5,
                                    payout: 4,
                                    sell_time: 1700000000,
                                },
                            ],
                        },
                    });
                }, 0);
            };
            const supabase = createSupabase([
                { data: [openRow], error: null },
                { data: credentialRow, error: null },
                { count: 0 },
                { data: null, error: null },
            ]);
            const decryptToken = jest.fn(() => 'copier-token');

            const result = await reconcileJournal(supabase.client, decryptToken, 'profile-1');

            expect(result).toEqual({ settled: 1, pending: 0 });
            expect(decryptToken).toHaveBeenCalledWith(credentialRow);
            const journalUpdate = supabase.calls.find(
                call => call.table === 'copy_trading_journal' && call.operation === 'update'
            );
            expect(journalUpdate.payload).toEqual(
                expect.objectContaining({ outcome: 'won', profit: 2.5 })
            );
            const profileUpdate = supabase.calls.find(
                call => call.table === 'copy_trading_profiles' && call.operation === 'update'
            );
            expect(profileUpdate).toBeDefined();
        });

        it('leaves rows open and still marks the journal synced when the token is unusable', async () => {
            global.fetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({}) });
            const supabase = createSupabase([
                { data: [openRow], error: null },
                { data: credentialRow, error: null },
                { count: 1 },
                { data: null, error: null },
            ]);
            const decryptToken = jest.fn(() => 'copier-token');

            const result = await reconcileJournal(supabase.client, decryptToken, 'profile-1');

            expect(result).toEqual({ settled: 0, pending: 1 });
            const journalUpdate = supabase.calls.find(
                call => call.table === 'copy_trading_journal' && call.operation === 'update'
            );
            expect(journalUpdate).toBeUndefined();
            const profileUpdate = supabase.calls.find(
                call => call.table === 'copy_trading_profiles' && call.operation === 'update'
            );
            expect(profileUpdate).toBeDefined();
        });

        it('short-circuits when there is nothing open to settle', async () => {
            const supabase = createSupabase([{ data: [], error: null }, { data: null, error: null }]);

            const result = await reconcileJournal(supabase.client, jest.fn(), 'profile-1');

            expect(result).toEqual({ settled: 0, pending: 0 });
            expect(global.fetch).not.toHaveBeenCalled();
        });
    });

    describe('shouldReconcile', () => {
        it('is true without a marker and false inside the cooldown window', () => {
            expect(shouldReconcile(null)).toBe(true);
            expect(shouldReconcile({})).toBe(true);
            expect(shouldReconcile({ journal_synced_at: new Date().toISOString() })).toBe(false);
            expect(
                shouldReconcile({ journal_synced_at: new Date(Date.now() - 60 * 1000).toISOString() })
            ).toBe(true);
        });
    });
});
