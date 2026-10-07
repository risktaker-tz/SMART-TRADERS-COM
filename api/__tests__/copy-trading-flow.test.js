/* eslint-disable @typescript-eslint/no-require-imports */
const mockCreateClient = jest.fn();
const mockAuthorizeDerivToken = jest.fn();
const mockListDerivAccountsForToken = jest.fn();
let mockBody = {};

jest.mock('@supabase/supabase-js', () => ({ createClient: (...args) => mockCreateClient(...args) }));
jest.mock('../_security', () => ({
    authorizeDerivToken: (...args) => mockAuthorizeDerivToken(...args),
    consumeRateLimit: () => ({ allowed: true, remaining: 100, retryAfterSeconds: 1 }),
    getBearerToken: () => 'signed-in-account-token',
    listDerivAccountsForToken: (...args) => mockListDerivAccountsForToken(...args),
    normalizeDerivLoginid: value => String(value || '').trim().toUpperCase(),
    prepareCors: () => ({ handled: false, allowed: true }),
    readJsonBody: async () => mockBody,
    sendJson: (response, statusCode, payload) => {
        response.statusCode = statusCode;
        response.payload = payload;
        return payload;
    },
}));

const createSupabase = results => {
    const calls = [];
    const queue = [...results];
    const from = jest.fn(table => {
        const state = { table, operation: 'select', filters: [] };
        let consumed;
        const consume = () => {
            if (!consumed) {
                calls.push(state);
                consumed = Promise.resolve(queue.shift() || { data: null, error: null });
            }
            return consumed;
        };
        const builder = {
            select: columns => {
                state.columns = columns;
                return builder;
            },
            insert: payload => {
                state.operation = 'insert';
                state.payload = payload;
                return builder;
            },
            upsert: (payload, options) => {
                state.operation = 'upsert';
                state.payload = payload;
                state.options = options;
                return builder;
            },
            update: payload => {
                state.operation = 'update';
                state.payload = payload;
                return builder;
            },
            delete: () => {
                state.operation = 'delete';
                return builder;
            },
            eq: (column, value) => {
                state.filters.push(['eq', column, value]);
                return builder;
            },
            in: (column, value) => {
                state.filters.push(['in', column, value]);
                return builder;
            },
            order: () => builder,
            limit: () => builder,
            single: consume,
            maybeSingle: consume,
            then: (resolve, reject) => consume().then(resolve, reject),
        };
        return builder;
    });
    return { client: { from }, calls, remaining: () => queue.length };
};

describe('copy trading endpoint flow', () => {
    let handler;
    const originalFetch = global.fetch;

    beforeAll(() => {
        process.env.SUPABASE_URL = 'https://example.supabase.co';
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
        process.env.COPY_TRADING_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
        handler = require('../copy-trading');
    });

    beforeEach(() => {
        jest.clearAllMocks();
        global.fetch = jest.fn();
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRTRADER1', account_type: 'real', currency: 'USD' });
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });

    const invoke = async (body, results) => {
        mockBody = { loginid: 'CRTRADER1', ...body };
        const supabase = createSupabase(results);
        mockCreateClient.mockReturnValue(supabase.client);
        const response = { setHeader: jest.fn(), end: jest.fn() };
        await handler({ method: 'POST', headers: {} }, response);
        expect(supabase.remaining()).toBe(0);
        return { response, calls: supabase.calls };
    };

    it('returns only safe credential metadata in a trader overview', async () => {
        const credential = {
            id: 'credential-1',
            copier_loginid: 'CRFOLLOW1',
            copier_account_type: 'real',
            copier_currency: 'USD',
            encrypted_token: 'hidden',
            token_iv: 'hidden',
            token_tag: 'hidden',
            is_enabled: true,
        };
        const { response } = await invoke(
            { action: 'overview' },
            [
                { data: { id: 'profile-1', public_code: 'TRADER01', display_name: 'Trader', is_enabled: true } },
                { data: [] },
                { data: [] },
                { data: [credential] },
            ]
        );

        expect(response.statusCode).toBe(200);
        expect(response.payload.copier_credentials[0]).not.toHaveProperty('encrypted_token');
    });

    it('never returns revoked relationships in the active copier list', async () => {
        const { response } = await invoke(
            { action: 'overview' },
            [
                { data: null },
                {
                    data: [
                        { id: 'sub-1', status: 'approved', copy_trading_profiles: { display_name: 'T', public_code: 'TRADER01', is_enabled: true } },
                        { id: 'sub-2', status: 'revoked', copy_trading_profiles: { display_name: 'T', public_code: 'TRADER01', is_enabled: true } },
                    ],
                },
            ]
        );

        expect(response.statusCode).toBe(200);
        expect(response.payload.copying).toHaveLength(1);
        expect(response.payload.copying[0].id).toBe('sub-1');
        expect(response.payload.copying[0].trader_sharing_enabled).toBe(true);
    });

    it('registers every eligible account returned by one copier token', async () => {
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'VRTCFOLLOW', account_type: 'demo', currency: 'USD', is_virtual: 1 },
            { loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD', is_virtual: 0 },
        ]);
        const stored = [
            { id: 'credential-1', copier_loginid: 'CRFOLLOW1', copier_account_type: 'real', copier_currency: 'USD' },
            { id: 'credential-2', copier_loginid: 'VRTCFOLLOW', copier_account_type: 'demo', copier_currency: 'USD' },
        ];
        const { response, calls } = await invoke(
            { action: 'register_copier_token', copier_token: 'trade-enabled-copier-token' },
            [{ data: { id: 'profile-1' } }, { data: stored }, { data: null }, { data: null }]
        );

        const upsert = calls.find(call => call.table === 'copy_trading_copier_credentials');
        expect(upsert.payload).toHaveLength(2);
        expect(upsert.payload.every(row => row.encrypted_token !== 'trade-enabled-copier-token')).toBe(true);
        expect(response.payload.credentials).toHaveLength(2);
        expect(response.payload.credentials[0]).not.toHaveProperty('encrypted_token');
    });

    it('drops accounts the copier token cannot trade and keeps the tradable ones', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'VRTCCOPIER', account_type: 'demo', currency: 'USD', is_virtual: 1 },
            { loginid: 'CRFOLLOW2', account_type: 'real', currency: 'USD', is_virtual: 0 },
        ]);
        // Deriv rejects the OTP tradability probe for the demo account
        // (the token does not own it) and accepts the real account.
        global.fetch = jest.fn(async url =>
            String(url).includes('VRTCCOPIER') ? { ok: false, status: 403 } : { ok: true, status: 200 }
        );
        const stored = [
            { id: 'credential-1', copier_loginid: 'CRFOLLOW2', copier_account_type: 'real', copier_currency: 'USD' },
        ];
        const { calls, response } = await invoke(
            { action: 'join_by_trader_code', loginid: 'CRFOLLOW1', trader_code: 'abc12345', copier_token: 'copier-trade-token' },
            [
                { data: { id: 'profile-1', trader_loginid: 'CRTRADER1', display_name: 'Trader', public_code: 'ABC12345', is_enabled: true } },
                { data: stored },
                { data: { id: 'subscription-1' } },
            ]
        );

        expect(response.statusCode).toBe(200);
        const credentialUpsert = calls.find(call => call.table === 'copy_trading_copier_credentials');
        expect(credentialUpsert.payload).toHaveLength(1);
        expect(credentialUpsert.payload[0].copier_loginid).toBe('CRFOLLOW2');
        const subscriptionUpsert = calls.find(call => call.table === 'copy_trading_subscriptions');
        expect(subscriptionUpsert.payload.copier_loginid).toBe('CRFOLLOW2');
    });

    it('rejects joining when the token cannot trade any of the accounts', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'VRTCCOPIER', account_type: 'demo', currency: 'USD', is_virtual: 1 },
        ]);
        global.fetch = jest.fn(async () => ({ ok: false, status: 401 }));
        const { response } = await invoke(
            { action: 'join_by_trader_code', loginid: 'CRFOLLOW1', trader_code: 'abc12345', copier_token: 'copier-trade-token' },
            [
                { data: { id: 'profile-1', trader_loginid: 'CRTRADER1', display_name: 'Trader', public_code: 'ABC12345', is_enabled: true } },
            ]
        );

        expect(response.statusCode).toBe(400);
        expect(response.payload.error).toMatch(/cannot place trades/i);
    });

    it('keeps registration working when the tradability probe is transiently unavailable', async () => {
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD', is_virtual: 0 },
        ]);
        // Network failure while probing — a momentary blip must never block
        // registration; the account is kept and bulk-purchase stays the
        // authoritative gate.
        global.fetch = jest.fn(async () => {
            throw new Error('network blip');
        });
        const stored = [
            { id: 'credential-1', copier_loginid: 'CRFOLLOW1', copier_account_type: 'real', copier_currency: 'USD' },
        ];
        const { response } = await invoke(
            { action: 'register_copier_token', copier_token: 'trade-enabled-copier-token' },
            [{ data: { id: 'profile-1' } }, { data: stored }, { data: { id: 'subscription-1' } }]
        );

        expect(response.statusCode).toBe(200);
        expect(response.payload.credentials).toHaveLength(1);
    });

    it('lists recent replication activity with safe metadata only', async () => {
        const { calls, response } = await invoke({ action: 'list_executions' }, [
            { data: { id: 'profile-1' } },
            {
                data: [
                    {
                        id: 'execution-1',
                        status: 'completed',
                        source_transaction_id: '501',
                        contract_parameters: { contract_type: 'CALL', underlying_symbol: 'R_100', amount: 1, currency: 'USD' },
                        result_summary: { requested: 1, copied: 1, failed: 0 },
                        created_at: '2026-01-01T00:00:00Z',
                        completed_at: '2026-01-01T00:00:01Z',
                    },
                ],
            },
        ]);

        expect(response.statusCode).toBe(200);
        const executionsSelect = calls.find(
            call => call.table === 'copy_trading_executions' && call.operation === 'select'
        );
        expect(executionsSelect.filters).toEqual([['eq', 'trader_profile_id', 'profile-1']]);
        expect(response.payload.executions).toEqual([
            expect.objectContaining({
                id: 'execution-1',
                status: 'completed',
                source_transaction_id: '501',
                contract_summary: { contract_type: 'CALL', symbol: 'R_100', amount: 1, currency: 'USD' },
                result_summary: { requested: 1, copied: 1, failed: 0 },
            }),
        ]);
        expect(JSON.stringify(response.payload)).not.toContain('encrypted_token');
    });

    it('activates copying immediately when a copier token is registered', async () => {
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD', is_virtual: 0 },
        ]);
        const stored = [
            { id: 'credential-1', copier_loginid: 'CRFOLLOW1', copier_account_type: 'real', copier_currency: 'USD' },
        ];
        const { response, calls } = await invoke(
            { action: 'register_copier_token', copier_token: 'trade-enabled-copier-token' },
            [{ data: { id: 'profile-1' } }, { data: stored }, { data: { id: 'subscription-1' } }]
        );

        expect(response.statusCode).toBe(200);
        const subscriptionUpsert = calls.find(call => call.table === 'copy_trading_subscriptions');
        expect(subscriptionUpsert.operation).toBe('upsert');
        expect(subscriptionUpsert.payload).toEqual(
            expect.objectContaining({
                trader_profile_id: 'profile-1',
                credential_id: 'credential-1',
                copier_loginid: 'CRFOLLOW1',
                status: 'approved',
                is_enabled: true,
            })
        );
        expect(subscriptionUpsert.options).toEqual(
            expect.objectContaining({ onConflict: 'trader_profile_id,copier_loginid' })
        );
    });

    it('creates the trader profile automatically when the first copier token is registered', async () => {
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD', is_virtual: 0 },
        ]);
        const stored = [
            { id: 'credential-1', copier_loginid: 'CRFOLLOW1', copier_account_type: 'real', copier_currency: 'USD' },
        ];
        const { response, calls } = await invoke(
            { action: 'register_copier_token', copier_token: 'trade-enabled-copier-token' },
            [
                { data: null },
                { data: { id: 'profile-new' } },
                { data: stored },
                { data: { id: 'subscription-1' } },
            ]
        );

        expect(response.statusCode).toBe(200);
        const profileUpsert = calls.find(
            call => call.table === 'copy_trading_profiles' && call.operation === 'upsert'
        );
        expect(profileUpsert.payload.trader_loginid).toBe('CRTRADER1');
        expect(profileUpsert.payload.is_enabled).toBe(true);
        expect(profileUpsert.payload.public_code).toMatch(/^[A-Z0-9]+$/);
    });

    it('lets the trader pause and resume a registered copier account', async () => {
        const paused = {
            id: 'credential-1',
            copier_loginid: 'CRFOLLOW1',
            copier_account_type: 'real',
            copier_currency: 'USD',
            is_enabled: false,
        };
        const { response, calls } = await invoke(
            { action: 'set_copier_credential_enabled', credential_id: 'credential-1', enabled: false },
            [{ data: { id: 'profile-1' } }, { data: paused }, { data: null }]
        );

        expect(response.statusCode).toBe(200);
        expect(response.payload.credential).toEqual(expect.objectContaining({ is_enabled: false }));
        const credentialUpdate = calls.find(call => call.table === 'copy_trading_copier_credentials');
        expect(credentialUpdate.payload).toEqual(expect.objectContaining({ is_enabled: false }));
        const subscriptionUpdate = calls.find(call => call.table === 'copy_trading_subscriptions');
        expect(subscriptionUpdate.payload).toEqual(expect.objectContaining({ is_enabled: false }));
    });

    it('rejects copy-request actions now that copying is token-activated', async () => {
        const { response } = await invoke(
            { action: 'request_copy', trader_code: 'TRADER01' },
            []
        );

        expect(response.statusCode).toBe(400);
        expect(response.payload.error).toMatch(/unsupported copy trading action/i);
    });

    it('authorizes a copier who joins with a valid trader code and their own trade token', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'VRTCCOPIER', account_type: 'demo', currency: 'USD', is_virtual: 1 },
        ]);
        const stored = [
            { id: 'credential-1', copier_loginid: 'VRTCCOPIER', copier_account_type: 'demo', copier_currency: 'USD' },
        ];
        const { calls, response } = await invoke(
            { action: 'join_by_trader_code', loginid: 'CRFOLLOW1', trader_code: 'abc12345', copier_token: 'copier-trade-token' },
            [
                { data: { id: 'profile-1', trader_loginid: 'CRTRADER1', display_name: 'Trader', public_code: 'ABC12345', is_enabled: true } },
                { data: stored },
                { data: { id: 'subscription-1' } },
            ]
        );

        expect(response.statusCode).toBe(200);
        const credentialUpsert = calls.find(call => call.table === 'copy_trading_copier_credentials');
        expect(credentialUpsert.operation).toBe('upsert');
        expect(credentialUpsert.payload.every(row => row.encrypted_token !== 'copier-trade-token')).toBe(true);
        const subscriptionUpsert = calls.find(call => call.table === 'copy_trading_subscriptions');
        expect(subscriptionUpsert.payload).toEqual(
            expect.objectContaining({
                trader_profile_id: 'profile-1',
                credential_id: 'credential-1',
                copier_loginid: 'VRTCCOPIER',
                status: 'approved',
                is_enabled: true,
            })
        );
        expect(response.payload.trader).toEqual(
            expect.objectContaining({ public_code: 'ABC12345', is_enabled: true })
        );
        expect(JSON.stringify(response.payload)).not.toContain('copier-trade-token');
    });

    it('rejects joining with an unknown trader code', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        const { response } = await invoke(
            { action: 'join_by_trader_code', loginid: 'CRFOLLOW1', trader_code: 'ZZZZ9999', copier_token: 'copier-trade-token' },
            [{ data: null }]
        );

        expect(response.statusCode).toBe(404);
        expect(response.payload.error).toMatch(/no trader was found/i);
    });

    it('lets the trader switch to a custom code and reports taken codes', async () => {
        const { calls, response } = await invoke(
            { action: 'update_trader_code', code: 'MYCODE99' },
            [
                { data: { id: 'profile-1', public_code: 'OLDCODE1' } },
                { data: null },
                { data: { id: 'profile-1', public_code: 'MYCODE99', display_name: 'Trader', is_enabled: true } },
            ]
        );

        expect(response.statusCode).toBe(200);
        const update = calls.find(call => call.table === 'copy_trading_profiles' && call.operation === 'update');
        expect(update.payload.public_code).toBe('MYCODE99');
        expect(response.payload.profile.public_code).toBe('MYCODE99');
    });

    it('rejects switching to a trader code another profile already owns', async () => {
        const { response } = await invoke(
            { action: 'update_trader_code', code: 'TAKEN123' },
            [
                { data: { id: 'profile-1', public_code: 'OLDCODE1' } },
                { data: { id: 'profile-other' } },
            ]
        );

        expect(response.statusCode).toBe(409);
        expect(response.payload.error).toMatch(/already taken/i);
    });

    it('returns copy-account balances without exposing token material', async () => {
        const encrypted = handler.__test.encryptToken('copier-trade-token');
        mockListDerivAccountsForToken.mockResolvedValue([
            { loginid: 'CRFOLLOW1', account_type: 'real', currency: 'usd', is_virtual: 0, balance: 1234.56 },
        ]);
        const { response } = await invoke(
            { action: 'get_copier_account_balances' },
            [
                { data: { id: 'profile-1' } },
                { data: [{ id: 'credential-1', copier_loginid: 'CRFOLLOW1', copier_currency: 'USD', ...encrypted }] },
            ]
        );

        expect(response.statusCode).toBe(200);
        expect(response.payload.balances).toEqual([
            { credential_id: 'credential-1', copier_loginid: 'CRFOLLOW1', status: 'ok', balance: 1234.56, currency: 'USD' },
        ]);
        expect(JSON.stringify(response.payload)).not.toContain('copier-trade-token');
    });

    it('reports a graceful permission state when a copier token cannot be authorized', async () => {
        const encrypted = handler.__test.encryptToken('revoked-copier-token');
        mockListDerivAccountsForToken.mockRejectedValue(
            Object.assign(new Error('Deriv authorization failed'), { statusCode: 403 })
        );
        const { response } = await invoke(
            { action: 'get_copier_account_balances' },
            [
                { data: { id: 'profile-1' } },
                { data: [{ id: 'credential-1', copier_loginid: 'CRFOLLOW1', copier_currency: 'USD', ...encrypted }] },
            ]
        );

        expect(response.statusCode).toBe(200);
        expect(response.payload.balances).toEqual([
            { credential_id: 'credential-1', copier_loginid: 'CRFOLLOW1', status: 'permission_unavailable' },
        ]);
    });

    it('removes a copier relationship and its stored credential completely', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        const { calls, response } = await invoke(
            { action: 'revoke_subscription', loginid: 'CRFOLLOW1', subscription_id: 'subscription-1' },
            [
                { data: { id: 'subscription-1', trader_profile_id: 'profile-1', credential_id: 'credential-1', copier_loginid: 'CRFOLLOW1' } },
                { data: null },
                { data: null },
            ]
        );

        expect(calls.map(call => [call.table, call.operation])).toEqual([
            ['copy_trading_subscriptions', 'select'],
            ['copy_trading_copier_credentials', 'delete'],
            ['copy_trading_subscriptions', 'delete'],
        ]);
        // The relationship delete is scoped to THIS trader + copier pair so
        // nothing revoked is left behind and other relationships stay intact.
        const relationshipDelete = calls.find(
            call => call.table === 'copy_trading_subscriptions' && call.operation === 'delete'
        );
        expect(relationshipDelete.filters).toEqual(
            expect.arrayContaining([
                ['eq', 'trader_profile_id', 'profile-1'],
                ['eq', 'copier_loginid', 'CRFOLLOW1'],
            ])
        );
        expect(response.payload).toEqual({ revoked: true });
    });

    it('fans an accepted trader purchase out only to matching active credentials', async () => {
        const encrypted = handler.__test.encryptToken('trade-enabled-copier-token');
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ data: { transactions: [{ account_id: 'CRFOLLOW1', contract_id: 123 }] } }),
        });
        const { response } = await invoke(
            {
                action: 'execute',
                source_transaction_id: 'tx-1',
                contract_parameters: {
                    amount: 1,
                    basis: 'stake',
                    contract_type: 'CALL',
                    currency: 'USD',
                    duration: 1,
                    duration_unit: 't',
                    symbol: 'R_100',
                },
            },
            [
                { data: { id: 'profile-1', is_enabled: true } },
                { data: { id: 'execution-1' } },
                {
                    data: [
                        {
                            id: 'subscription-1',
                            credential_id: 'credential-1',
                            copier_loginid: 'CRFOLLOW1',
                            copier_account_type: 'real',
                            copier_currency: 'USD',
                        },
                    ],
                },
                { data: [{ id: 'credential-1', copier_loginid: 'CRFOLLOW1', ...encrypted }] },
                { data: null },
            ]
        );

        const sentBody = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(sentBody.accounts).toEqual([{ token: 'trade-enabled-copier-token', account_id: 'CRFOLLOW1' }]);
        // The v1 options REST API requires `underlying_symbol` — the legacy
        // `symbol` field must be normalised before the bulk purchase.
        expect(sentBody.contract_parameters.underlying_symbol).toBe('R_100');
        expect(sentBody.contract_parameters.symbol).toBeUndefined();
        expect(response.payload).toEqual(expect.objectContaining({ requested: 1, copied: 1, failed: 0 }));
    });

    it('mirrors open-ended multiplier contracts without a duration', async () => {
        const encrypted = handler.__test.encryptToken('trade-enabled-copier-token');
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({ data: { transactions: [{ account_id: 'CRFOLLOW1', contract_id: 456 }] } }),
        });
        const { response } = await invoke(
            {
                action: 'execute',
                source_transaction_id: 'tx-mult',
                contract_parameters: {
                    amount: 10,
                    basis: 'stake',
                    contract_type: 'MULTUP',
                    currency: 'USD',
                    multiplier: 100,
                    symbol: 'R_100',
                },
            },
            [
                { data: { id: 'profile-1', is_enabled: true } },
                { data: { id: 'execution-1' } },
                {
                    data: [
                        {
                            id: 'subscription-1',
                            credential_id: 'credential-1',
                            copier_loginid: 'CRFOLLOW1',
                            copier_account_type: 'real',
                            copier_currency: 'USD',
                        },
                    ],
                },
                { data: [{ id: 'credential-1', copier_loginid: 'CRFOLLOW1', ...encrypted }] },
                { data: null },
            ]
        );

        const sentBody = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(sentBody.contract_parameters).toEqual(
            expect.objectContaining({ contract_type: 'MULTUP', multiplier: 100, underlying_symbol: 'R_100' })
        );
        expect(sentBody.contract_parameters.duration).toBeUndefined();
        expect(response.payload).toEqual(expect.objectContaining({ copied: 1 }));
    });

    it('updates an existing trader profile without replacing its public code', async () => {
        const updated = { id: 'profile-1', public_code: 'TRADER01', display_name: 'Updated', is_enabled: true };
        const { calls, response } = await invoke(
            { action: 'create_profile', display_name: ' Updated ' },
            [{ data: { id: 'profile-1' } }, { data: updated }]
        );

        const update = calls.find(call => call.operation === 'update');
        expect(update.payload).toEqual(expect.objectContaining({ display_name: 'Updated', is_enabled: true }));
        expect(response.payload.profile.public_code).toBe('TRADER01');
    });

    it('removes copier access together with every mirrored relationship', async () => {
        const { calls, response } = await invoke(
            { action: 'remove_copier_token', credential_id: 'credential-1' },
            [
                { data: { id: 'profile-1' } },
                { data: { id: 'credential-1', copier_loginid: 'CRFOLLOW1' } },
                { data: null },
                { data: null },
            ]
        );

        expect(calls.map(call => [call.table, call.operation])).toEqual([
            ['copy_trading_profiles', 'select'],
            ['copy_trading_copier_credentials', 'select'],
            ['copy_trading_subscriptions', 'delete'],
            ['copy_trading_copier_credentials', 'delete'],
        ]);
        const relationshipDelete = calls.find(
            call => call.table === 'copy_trading_subscriptions' && call.operation === 'delete'
        );
        expect(relationshipDelete.filters).toEqual(
            expect.arrayContaining([
                ['eq', 'trader_profile_id', 'profile-1'],
                ['eq', 'copier_loginid', 'CRFOLLOW1'],
            ])
        );
        expect(response.payload).toEqual({ removed: true });
    });

    it('lets the copier pause an owned relationship', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        const paused = {
            id: 'subscription-1',
            trader_profile_id: 'profile-1',
            copier_loginid: 'CRFOLLOW1',
            copier_account_type: 'real',
            copier_currency: 'USD',
            status: 'approved',
            is_enabled: false,
        };
        const { response } = await invoke(
            { action: 'set_subscription_enabled', loginid: 'CRFOLLOW1', subscription_id: 'subscription-1', enabled: false },
            [{ data: { id: 'subscription-1' } }, { data: paused }]
        );

        expect(response.payload.subscription.is_enabled).toBe(false);
    });

    it('skips execution when sharing is disabled', async () => {
        const { response } = await invoke(
            {
                action: 'execute',
                source_transaction_id: 'tx-disabled',
                contract_parameters: {
                    amount: 1,
                    contract_type: 'CALL',
                    currency: 'USD',
                    duration: 1,
                    duration_unit: 't',
                    symbol: 'R_100',
                },
            },
            [{ data: null }]
        );

        expect(response.payload).toEqual({ copied: 0, skipped: true, reason: 'sharing_disabled' });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('deduplicates a repeated source transaction before fan-out', async () => {
        const { response } = await invoke(
            {
                action: 'execute',
                source_transaction_id: 'tx-duplicate',
                contract_parameters: {
                    amount: 1,
                    contract_type: 'CALL',
                    currency: 'USD',
                    duration: 1,
                    duration_unit: 't',
                    symbol: 'R_100',
                },
            },
            [{ data: { id: 'profile-1', is_enabled: true } }, { data: null, error: { code: '23505' } }]
        );

        expect(response.payload).toEqual({ copied: 0, skipped: true, reason: 'duplicate' });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('records a skipped execution when there are no eligible approved copiers', async () => {
        const { calls, response } = await invoke(
            {
                action: 'execute',
                source_transaction_id: 'tx-empty',
                contract_parameters: {
                    amount: 1,
                    contract_type: 'CALL',
                    currency: 'USD',
                    duration: 1,
                    duration_unit: 't',
                    symbol: 'R_100',
                },
            },
            [
                { data: { id: 'profile-1', is_enabled: true } },
                { data: { id: 'execution-1' } },
                { data: [] },
                { data: null },
            ]
        );

        expect(calls.at(-1).payload.result_summary).toEqual({ reason: 'no_eligible_copiers' });
        expect(response.payload.reason).toBe('no_eligible_copiers');
        expect(global.fetch).not.toHaveBeenCalled();
    });
});
