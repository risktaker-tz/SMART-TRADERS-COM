jest.mock('@/external/bot-skeleton/services/api/appId', () => ({
    V2GetActiveClientId: () => 'VRTC1234',
    V2GetActiveToken: () => 'active-account-token',
}));

import { notifyCopyTradingPurchase } from '../copy-trading-service';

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

        await notifyCopyTradingPurchase(parameters, 101);
        await notifyCopyTradingPurchase(parameters, 102);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)).toEqual(
            expect.objectContaining({ action: 'overview', loginid: 'VRTC1234' })
        );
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
