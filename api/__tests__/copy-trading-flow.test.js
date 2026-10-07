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

    it('revokes a copier relationship before deleting its stored credential', async () => {
        mockAuthorizeDerivToken.mockResolvedValue({ loginid: 'CRFOLLOW1', account_type: 'real', currency: 'USD' });
        const { calls, response } = await invoke(
            { action: 'revoke_subscription', loginid: 'CRFOLLOW1', subscription_id: 'subscription-1' },
            [
                { data: { id: 'subscription-1' } },
                { data: { credential_id: 'credential-1' } },
                { data: null },
            ]
        );

        expect(calls.map(call => [call.table, call.operation])).toEqual([
            ['copy_trading_subscriptions', 'select'],
            ['copy_trading_subscriptions', 'update'],
            ['copy_trading_copier_credentials', 'delete'],
        ]);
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

    it('removes copier access only after revoking its linked relationship', async () => {
        const { calls, response } = await invoke(
            { action: 'remove_copier_token', credential_id: 'credential-1' },
            [{ data: { id: 'profile-1' } }, { data: { id: 'credential-1' } }, { data: null }, { data: null }]
        );

        expect(calls.map(call => [call.table, call.operation])).toEqual([
            ['copy_trading_profiles', 'select'],
            ['copy_trading_copier_credentials', 'select'],
            ['copy_trading_subscriptions', 'update'],
            ['copy_trading_copier_credentials', 'delete'],
        ]);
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
