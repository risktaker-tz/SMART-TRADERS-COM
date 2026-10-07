jest.mock('@/external/bot-skeleton/services/api/appId', () => ({
    V2GetActiveClientId: () => 'VRTC1234',
    V2GetActiveToken: () => 'active-account-token',
}));

import {
    __resetSharingRecheckForTest,
    deleteCopyTradingJournal,
    exportCopyTradingJournal,
    getCopierAccountBalances,
    getCopierJournalSummary,
    getCopyTradingJournalSummary,
    joinTraderByCode,
    listCopierJournalEntries,
    listCopyTradingJournalEntries,
    notifyCopyTradingPurchase,
    registerCopierToken,
    registerTraderToken,
    removeTraderToken,
    requestUnifiedCopyPurchase,
    resolveProviderDispatchHint,
    setCopierCredentialEnabled,
    setCopierTraderName,
    updateTraderCode,
} from '../copy-trading-service';

const parameters = {
    amount: 1,
    basis: 'stake',
    contract_type: 'DIGITOVER',
    currency: 'USD',
    duration: 1,
    duration_unit: 't',
    symbol: 'R_100',
};

describe('copy trading purchase notification', () => {
    beforeEach(() => {
        sessionStorage.clear();
        localStorage.clear();
        global.fetch = jest.fn();
    });

    it('does no copy work after the server reports sharing disabled', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ account: { loginid: 'VRTC1234', account_type: 'demo' }, profile: null }),
        });

        __resetSharingRecheckForTest();
        await notifyCopyTradingPurchase(parameters, 101);
        await notifyCopyTradingPurchase(parameters, 102);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual(
            expect.objectContaining({ action: 'overview', loginid: 'VRTC1234' })
        );
    });

    it('re-checks a cached off marker so re-enabled sharing starts mirroring without a reload', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                account: { loginid: 'VRTC1234', account_type: 'demo' },
                profile: { id: 'profile-1', public_code: 'TRADER01', display_name: 'T', is_enabled: true },
            }),
        });

        __resetSharingRecheckForTest();
        // Cached 'false' marker (e.g. sharing was paused in this tab) — the
        // recheck fetches the overview once and updates the marker to 'true',
        // then the same accepted trade is dispatched for execution.
        sessionStorage.setItem('copy_trading_sharing:VRTC1234', 'false');
        await notifyCopyTradingPurchase(parameters, 401);

        expect(global.fetch).toHaveBeenCalledTimes(2);
        const secondAction = JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body).action;
        expect(secondAction).toBe('execute');
        expect(sessionStorage.getItem('copy_trading_sharing:VRTC1234')).toBe('true');

        // The throttle prevents another overview fetch on the very next trade.
        (global.fetch as jest.Mock).mockClear();
        (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ copied: 1 }) });
        await notifyCopyTradingPurchase(parameters, 402);
        expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('dispatches the accepted transaction once sharing is active', async () => {
        sessionStorage.setItem('copy_trading_sharing:VRTC1234', 'true');
        (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ copied: 1 }) });

        await notifyCopyTradingPurchase(parameters, 202);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
            action: 'execute',
            loginid: 'VRTC1234',
            contract_parameters: parameters,
            source_transaction_id: '202',
        });
        // The dispatch is keepalive so closing or navigating the tab right
        // after a purchase can never silently drop the replication fan-out.
        expect((global.fetch as jest.Mock).mock.calls[0][1].keepalive).toBe(true);
    });

    it('seeds the sharing marker across sessions so the first trade skips the overview wait', async () => {
        // A previous session persisted the marker; the fresh session has an
        // empty sessionStorage. The first accepted trade must dispatch
        // IMMEDIATELY — no overview round trip in front of the fan-out.
        localStorage.setItem('copy_trading_sharing:VRTC1234', 'true');
        (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ copied: 1 }) });

        await notifyCopyTradingPurchase(parameters, 909);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).action).toBe('execute');
        expect((global.fetch as jest.Mock).mock.calls[0][1].keepalive).toBe(true);
        expect(sessionStorage.getItem('copy_trading_sharing:VRTC1234')).toBe('true');
    });

    it('does not dispatch the same accepted transaction twice', async () => {
        sessionStorage.setItem('copy_trading_sharing:VRTC1234', 'true');
        (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ copied: 1 }) });

        await Promise.all([notifyCopyTradingPurchase(parameters, 303), notifyCopyTradingPurchase(parameters, 303)]);

        expect(global.fetch).toHaveBeenCalledTimes(1);
    });
});

describe('copy trading enrollment flow', () => {
    beforeEach(() => {
        global.fetch = jest.fn();
    });

    it('sends copier token material only through the trader registration action', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ credentials: [{ id: 'credential-id' }] }),
        });

        await registerCopierToken('trade-enabled-copier-token');

        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
            action: 'register_copier_token',
            loginid: 'VRTC1234',
            copier_token: 'trade-enabled-copier-token',
        });
    });

    it('lets the trader pause and resume a registered copier account', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ credential: { id: 'credential-id', is_enabled: false } }),
        });

        await setCopierCredentialEnabled('credential-id', false);

        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body).toEqual({
            action: 'set_copier_credential_enabled',
            loginid: 'VRTC1234',
            credential_id: 'credential-id',
            enabled: false,
        });
        expect(body).not.toHaveProperty('copier_token');
    });

    it('sends the trader code plus the copier token through the join action', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                credentials: [{ id: 'credential-id' }],
                trader: { display_name: 'Trader', public_code: 'ABC12345', is_enabled: true },
            }),
        });

        await joinTraderByCode('abc12345', 'copier-trade-token');

        // The service passes the code through verbatim — the copier UI and
        // the API route both normalize it to uppercase. The trader name is
        // optional; omitting it sends an empty label.
        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body).toEqual({
            action: 'join_by_trader_code',
            loginid: 'VRTC1234',
            trader_code: 'abc12345',
            copier_token: 'copier-trade-token',
            trader_name: '',
        });

        await joinTraderByCode('abc12345', 'copier-trade-token', ' My Copier Label ');

        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body)).toEqual(
            expect.objectContaining({ trader_name: ' My Copier Label ' })
        );
    });

    it('sends an explicit or auto-generated code through the update action', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ profile: { id: 'profile-id', public_code: 'MYCODE99' } }),
        });

        await updateTraderCode('mycode99');

        // Pass-through: the trader tab uppercases before calling; the API
        // normalizes again server-side.
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
            action: 'update_trader_code',
            loginid: 'VRTC1234',
            code: 'mycode99',
        });

        await updateTraderCode();

        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body)).toEqual({
            action: 'update_trader_code',
            loginid: 'VRTC1234',
            code: '',
        });
    });

    it('requests balances without sending or returning any token material', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                balances: [{ credential_id: 'credential-id', copier_loginid: 'VRTC1234', status: 'ok', balance: 10 }],
            }),
        });

        const balances = await getCopierAccountBalances();

        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body).toEqual(expect.objectContaining({ action: 'get_copier_account_balances' }));
        expect(body).not.toHaveProperty('copier_token');
        expect(balances).toEqual([
            { credential_id: 'credential-id', copier_loginid: 'VRTC1234', status: 'ok', balance: 10 },
        ]);
    });
});

describe('copy trading activity journal', () => {
    beforeEach(() => {
        global.fetch = jest.fn();
    });

    it('edits only the trader label for one copy relationship', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ subscriptions: [{ id: 'subscription-1', trader_name: 'Renamed' }] }),
        });

        await setCopierTraderName('subscription-1', 'Renamed');

        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body).toEqual({
            action: 'set_copier_trader_name',
            loginid: 'VRTC1234',
            subscription_id: 'subscription-1',
            trader_name: 'Renamed',
        });
        expect(body).not.toHaveProperty('copier_token');
    });

    it('loads aggregates, pages entries, and exports through dedicated actions', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                summary: { overall: [], by_account: [], by_contract_type: [] },
                synced_at: null,
                settled: 0,
                pending: 0,
                entries: [],
                exported_at: '2026-01-01T00:00:00.000Z',
                days: 90,
            }),
        });

        await getCopyTradingJournalSummary({ account_type: 'demo' });
        const summaryBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(summaryBody).toEqual(
            expect.objectContaining({ action: 'journal_summary', days: 90, account_type: 'demo' })
        );

        await listCopyTradingJournalEntries({ copier_loginid: 'CRFOLLOW1' }, 20, 40);
        const entriesBody = JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body);
        expect(entriesBody).toEqual(
            expect.objectContaining({
                action: 'journal_entries',
                limit: 20,
                offset: 40,
                copier_loginid: 'CRFOLLOW1',
            })
        );

        await exportCopyTradingJournal({ copier_loginid: 'CRFOLLOW1', account_type: 'real' });
        const exportBody = JSON.parse((global.fetch as jest.Mock).mock.calls[2][1].body);
        expect(exportBody).toEqual(
            expect.objectContaining({
                action: 'export_journal',
                days: 90,
                copier_loginid: 'CRFOLLOW1',
                account_type: 'real',
            })
        );
    });

    it('scopes journal deletion to historical records only', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ deleted: true }) });

        await deleteCopyTradingJournal({ copier_loginid: 'CRFOLLOW1' });

        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual({
            action: 'delete_journal',
            loginid: 'VRTC1234',
            scope: 'copy_account',
            copier_loginid: 'CRFOLLOW1',
        });

        await deleteCopyTradingJournal();

        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body)).toEqual({
            action: 'delete_journal',
            loginid: 'VRTC1234',
            scope: 'all',
        });
    });

    it('dispatches exactly ONE execute call even when the server reports a remaining tail', async () => {
        sessionStorage.setItem('copy_trading_sharing:VRTC1234', 'true');
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ copied: 40, requested: 40, failed: 0, remaining: 61, execution_id: 'execution-1' }),
        });

        await notifyCopyTradingPurchase(parameters, 505);

        // The server drains the audience inside the single invocation (and its
        // own exact keyset continuation owns any budget tail). The browser
        // NEVER loops or re-fires: a client-driven retry is a duplicated-
        // purchase risk.
        expect(global.fetch).toHaveBeenCalledTimes(1);
        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body.action).toBe('execute');
        expect(body.source_transaction_id).toBe('505');
        expect(body).not.toHaveProperty('resume_execution_id');
    });

    it('never re-fires or resumes after a failed execute — no browser-side retries', async () => {
        sessionStorage.setItem('copy_trading_sharing:VRTC1234', 'true');
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            // The fan-out died mid-way — the server preserves the execution and
            // reports its id, but the client must NOT retry: only the
            // server-side exact continuation may ever finish that tail.
            ok: false,
            status: 500,
            json: async () => ({
                error: 'Copy trading request failed.',
                execution_id: 'execution-9',
                summary: { requested: 40, copied: 40, failed: 0, processed: 40 },
            }),
        });
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        await notifyCopyTradingPurchase(parameters, 606);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body.action).toBe('execute');
        expect(body.source_transaction_id).toBe('606');
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it('gives up without resuming when a failure carries no execution id', async () => {
        sessionStorage.setItem('copy_trading_sharing:VRTC1234', 'true');
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: false,
            status: 500,
            json: async () => ({ error: 'Copy trading request failed.' }),
        });
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        await notifyCopyTradingPurchase(parameters, 707);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});

describe('unified same-request execution dispatch', () => {
    beforeEach(() => {
        sessionStorage.clear();
        localStorage.clear();
        global.fetch = jest.fn();
        __resetSharingRecheckForTest();
    });

    it('dispatches ONE unified request with a fresh source id and maps the executed result', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                executed: true,
                fallback_allowed: false,
                trader_buy: { contract_id: '999', transaction_id: '42', buy_price: 1 },
                copied: 2,
                requested: 2,
                failed: 0,
                execution_id: 'execution-1',
            }),
        });

        const result = await requestUnifiedCopyPurchase(parameters);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body.action).toBe('unified_purchase');
        expect(body.loginid).toBe('VRTC1234');
        expect(body.contract_parameters).toEqual(parameters);
        // A fresh, unique source transaction id — dedupe intact per attempt.
        expect(body.source_transaction_id).toMatch(/^[A-Za-z0-9._:-]{1,128}$/);
        expect((global.fetch as jest.Mock).mock.calls[0][1].keepalive).toBe(true);

        expect(result).toEqual({
            status: 'executed',
            traderBuy: { contract_id: '999', transaction_id: '42', buy_price: 1 },
            copied: 2,
            requested: 2,
            failed: 0,
            executionId: 'execution-1',
        });
    });

    it('maps a definitive not-executed response with fallback allowed', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({ executed: false, fallback_allowed: true, reason: 'sharing_disabled' }),
        });

        const result = await requestUnifiedCopyPurchase(parameters);

        expect(result).toEqual({
            status: 'not-executed',
            fallbackAllowed: true,
            reason: 'sharing_disabled',
        });
    });

    it('forbids the fallback on ambiguous or already-dispatched outcomes', async () => {
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: true,
            json: async () => ({ executed: false, fallback_allowed: false, reason: 'duplicate' }),
        });
        expect(await requestUnifiedCopyPurchase(parameters)).toEqual(
            expect.objectContaining({ status: 'not-executed', fallbackAllowed: false })
        );

        // An error response with no `executed` field is treated as ambiguous.
        (global.fetch as jest.Mock).mockResolvedValueOnce({
            ok: false,
            status: 500,
            json: async () => ({ error: 'Copy trading request failed.' }),
        });
        expect(await requestUnifiedCopyPurchase(parameters)).toEqual(
            expect.objectContaining({
                status: 'not-executed',
                fallbackAllowed: false,
                reason: 'unconfirmed_response',
            })
        );

        // A transport failure (request may have reached Deriv) never allows
        // a second attempt — and never throws past the caller.
        (global.fetch as jest.Mock).mockRejectedValueOnce(new TypeError('Failed to fetch'));
        expect(await requestUnifiedCopyPurchase(parameters)).toEqual(
            expect.objectContaining({ status: 'not-executed', fallbackAllowed: false })
        );
    });

    it('resolves the provider dispatch hint from a fresh marker without any request', async () => {
        sessionStorage.setItem(
            'copy_trading_provider:VRTC1234',
            JSON.stringify({ sharingEnabled: true, activeCopiers: 3, hasExecutionToken: true, updatedAt: Date.now() })
        );

        const hint = await resolveProviderDispatchHint(0);

        expect(hint).toEqual({
            sharingEnabled: true,
            activeCopiers: 3,
            hasExecutionToken: true,
            updatedAt: expect.any(Number),
        });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('never claims an execution token from markers written before registration existed', async () => {
        sessionStorage.setItem(
            'copy_trading_provider:VRTC1234',
            JSON.stringify({ sharingEnabled: true, activeCopiers: 3, updatedAt: Date.now() })
        );

        const hint = await resolveProviderDispatchHint(0);

        expect(hint).toEqual(
            expect.objectContaining({ sharingEnabled: true, activeCopiers: 3, hasExecutionToken: false })
        );
    });

    it('seeds the provider marker from an overview and counts matching active copiers only', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                account: { loginid: 'VRTC1234', account_type: 'demo' },
                profile: { id: 'profile-1', public_code: 'TRADER01', display_name: 'T', is_enabled: true },
                followers: [
                    { id: 's1', status: 'approved', is_enabled: true, copier_account_type: 'demo' },
                    { id: 's2', status: 'approved', is_enabled: true, copier_account_type: 'real' }, // type mismatch
                    { id: 's3', status: 'approved', is_enabled: false, copier_account_type: 'demo' }, // paused
                ],
                copying: [],
            }),
        });

        const hint = await resolveProviderDispatchHint(250);

        expect(hint).toEqual({
            sharingEnabled: true,
            activeCopiers: 1,
            hasExecutionToken: false,
            updatedAt: expect.any(Number),
        });
        expect(JSON.parse(sessionStorage.getItem('copy_trading_provider:VRTC1234') || '{}')).toEqual(
            expect.objectContaining({ sharingEnabled: true, activeCopiers: 1 })
        );
        // The sharing marker stays in sync for the legacy notify path.
        expect(sessionStorage.getItem('copy_trading_sharing:VRTC1234')).toBe('true');
    });

    it('marks the dispatch hint ready for unified execution once the execution token is registered', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                account: { loginid: 'VRTC1234', account_type: 'demo' },
                profile: { id: 'profile-1', public_code: 'TRADER01', display_name: 'T', is_enabled: true },
                followers: [{ id: 's1', status: 'approved', is_enabled: true, copier_account_type: 'demo' }],
                copying: [],
                execution_token: {
                    id: 'tc-1',
                    loginid: 'VRTC1234',
                    account_type: 'demo',
                    currency: 'USD',
                    is_enabled: true,
                    last_validated_at: 'now',
                    updated_at: 'now',
                },
            }),
        });

        const hint = await resolveProviderDispatchHint(250);

        expect(hint).toEqual(
            expect.objectContaining({
                sharingEnabled: true,
                activeCopiers: 1,
                hasExecutionToken: true,
            })
        );
    });

    it('registers and removes the execution token through dedicated actions', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                execution_token: { id: 'tc-1', loginid: 'VRTC1234', account_type: 'demo', is_enabled: true },
                removed: true,
            }),
        });

        const token = await registerTraderToken('trade-scoped-token-material');
        expect(token).toEqual(expect.objectContaining({ id: 'tc-1' }));
        const registerBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(registerBody).toEqual(
            expect.objectContaining({ action: 'register_trader_token', execution_token: 'trade-scoped-token-material' })
        );
        // Registration refreshes the dispatch hint so the next purchase routes
        // through the unified path immediately (second call = forced overview).
        const refreshBody = JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body);
        expect(refreshBody.action).toBe('overview');

        await removeTraderToken();
        const removeBody = JSON.parse((global.fetch as jest.Mock).mock.calls[2][1].body);
        expect(removeBody).toEqual(expect.objectContaining({ action: 'remove_trader_token' }));
    });

    it('routes the copier-side journal through dedicated actions', async () => {
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            json: async () => ({
                summary: { overall: [], by_contract_type: [], by_trader: [] },
                entries: [],
                exported_at: '2026-01-01T00:00:00.000Z',
                days: 90,
            }),
        });

        await getCopierJournalSummary(30, 'demo');
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual(
            expect.objectContaining({ action: 'copier_journal_summary', days: 30, account_type: 'demo' })
        );

        await listCopierJournalEntries(20, 40, { traderProfileId: 'profile-9' });
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[1][1].body)).toEqual(
            expect.objectContaining({
                action: 'copier_journal_entries',
                limit: 20,
                offset: 40,
                trader_profile_id: 'profile-9',
            })
        );
    });
});
