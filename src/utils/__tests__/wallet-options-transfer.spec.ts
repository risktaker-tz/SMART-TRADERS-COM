import { PaymentAgentApiError, paymentAgentRequest } from '../payment-agents';
import {
    getTransferBody,
    loadWalletOptions,
    reviewWalletOptionsTransfer,
    submitWalletOptionsTransfer,
    TransferSelection,
} from '../wallet-options-transfer';
jest.mock('../payment-agents', () => ({ ...jest.requireActual('../payment-agents'), paymentAgentRequest: jest.fn() }));
const request = paymentAgentRequest as jest.Mock;
const selection = (): TransferSelection => ({
    wallet: { wallet_id: 'wallet', type: 'main', balances: { USD: { balance: '20.00' } } },
    account: { account_id: 'DOT1', account_type: 'real', currency: 'USD', status: 'active', balance: 10 },
    amount: '1.25',
    direction: 'from_wallet',
});
beforeEach(() => {
    request.mockReset();
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => 'test-request-id' });
});
it('loads owned accounts and excludes demo, non-USD and non-main wallets', async () => {
    request.mockResolvedValueOnce([selection().wallet, { ...selection().wallet, type: 'p2p' }]);
    request.mockResolvedValueOnce([
        selection().account,
        { ...selection().account, account_type: 'demo' },
        { ...selection().account, currency: 'EUR' },
    ]);
    expect(await loadWalletOptions('token')).toEqual({
        wallets: [selection().wallet],
        accounts: [selection().account],
        walletError: '',
        optionsError: '',
    });
});
it('preserves a real zero Options balance when wallet access is denied', async () => {
    request.mockRejectedValueOnce(new PaymentAgentApiError('denied', 403));
    request.mockResolvedValueOnce([{ ...selection().account, balance: 0 }]);
    const result = await loadWalletOptions('token');
    expect(result.accounts[0].balance).toBe(0);
    expect(result.wallets).toEqual([]);
    expect(result.walletError).toContain('Deriv denied this request');
    expect(result.optionsError).toBe('');
});
it('isolates an unexpected wallet response without hiding a valid Options balance or exposing values', async () => {
    request.mockResolvedValueOnce({ wallets: [], secret: 'must-not-leak' });
    request.mockResolvedValueOnce([{ ...selection().account, balance: 0 }]);
    const result = await loadWalletOptions('token');
    expect(result.accounts[0].balance).toBe(0);
    expect(result.walletError).toContain('object: wallets');
    expect(result.walletError).not.toContain('must-not-leak');
    expect(result.walletError).not.toContain('secret');
});
it('preserves a zero USD wallet when the Options request fails', async () => {
    request.mockResolvedValueOnce([{ ...selection().wallet, balances: { USD: { balance: '0.00' } } }]);
    request.mockRejectedValueOnce(new Error('network'));
    const result = await loadWalletOptions('token');
    expect(result.wallets[0].balances.USD.balance).toBe('0.00');
    expect(result.walletError).toBe('');
    expect(result.optionsError).toContain('temporarily unavailable');
});
it.each(['from_wallet', 'to_wallet'] as const)(
    'uses the official %s direction and strict platform body',
    async direction => {
        const chosen = { ...selection(), direction };
        request.mockResolvedValue({ request_id: 'same-reference', status: {} });
        await submitWalletOptionsTransfer('token', chosen, 'same-reference');
        expect(request).toHaveBeenCalledTimes(1);
        expect(request).toHaveBeenCalledWith('/wallet/v1/transfers/platforms', {
            token: 'token',
            method: 'POST',
            body: {
                wallet_id: 'wallet',
                platform_account_id: 'DOT1',
                platform_name: 'options',
                direction,
                amount: '1.25',
                currency: 'USD',
                request_id: 'same-reference',
            },
        });
    }
);
it.each(['0', '-1', '1e2', '1.001', 'NaN', '21'])(
    'rejects unsafe or unavailable amount %s before submitting',
    amount => {
        expect(() => getTransferBody({ ...selection(), amount }, 'id')).toThrow();
        expect(request).not.toHaveBeenCalled();
    }
);
it('validates the reverse transfer balance and demo exclusion locally', () => {
    expect(() => getTransferBody({ ...selection(), direction: 'to_wallet', amount: '11' }, 'id')).toThrow();
    expect(() =>
        getTransferBody({ ...selection(), account: { ...selection().account, account_type: 'demo' } }, 'id')
    ).toThrow();
});
it('accepts a zero-fee review, never invents a fee or submits money during review', async () => {
    const review = {
        is_valid: true,
        details: {
            source: { id: 'wallet', currency: 'USD', amount: '1.25' },
            destination: { id: 'DOT1', currency: 'USD', amount: '1.25' },
            fee: { currency: 'USD', amount: '0.00' },
        },
    };
    request.mockResolvedValue(review);
    expect(await reviewWalletOptionsTransfer('token', selection())).toEqual(review);
    expect(request.mock.calls[0][0]).toBe('/wallet/v1/transfers/validate');
    expect(request).toHaveBeenCalledTimes(1);
});
it('rejects a mismatched broker review and never retries a submission timeout', async () => {
    request.mockResolvedValueOnce({ is_valid: true, details: { source: { currency: 'EUR' } } });
    await expect(reviewWalletOptionsTransfer('token', selection())).rejects.toThrow();
    request.mockReset().mockRejectedValue(new Error('timeout'));
    await expect(submitWalletOptionsTransfer('token', selection(), 'same-id')).rejects.toThrow('timeout');
    expect(request).toHaveBeenCalledTimes(1);
});
