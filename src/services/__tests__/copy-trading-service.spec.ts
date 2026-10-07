jest.mock('@/external/bot-skeleton/services/api/appId', () => ({
    V2GetActiveClientId: () => 'VRTC1234',
    V2GetActiveToken: () => 'active-account-token',
}));

import {
    __resetSharingRecheckForTest,
    getCopierAccountBalances,
    joinTraderByCode,
    notifyCopyTradingPurchase,
    registerCopierToken,
    setCopierCredentialEnabled,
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
        // the API route both normalize it to uppercase.
        const body = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(body).toEqual({
            action: 'join_by_trader_code',
            loginid: 'VRTC1234',
            trader_code: 'abc12345',
            copier_token: 'copier-trade-token',
        });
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
