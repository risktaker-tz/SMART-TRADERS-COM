import {
    loadWalletOptions,
    reviewWalletOptionsTransfer,
    submitWalletOptionsTransfer,
} from '@/utils/wallet-options-transfer';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WalletOptionsTransfer from '../wallet-options-transfer';
jest.mock('@/utils/wallet-options-transfer', () => ({
    loadWalletOptions: jest.fn(),
    reviewWalletOptionsTransfer: jest.fn(),
    submitWalletOptionsTransfer: jest.fn(),
}));
const account = { loginid: 'DOT1', token: 'private-token', currency: 'USD', country: 'tz', isVirtual: false };
beforeEach(() => {
    sessionStorage.clear();
    jest.clearAllMocks();
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: () => 'reference-id' });
    (loadWalletOptions as jest.Mock).mockResolvedValue({
        wallets: [{ wallet_id: 'wallet', type: 'main', balances: { USD: { balance: '20' } } }],
        accounts: [{ account_id: 'DOT1', currency: 'USD', account_type: 'real', status: 'active', balance: 10 }],
    });
    (reviewWalletOptionsTransfer as jest.Mock).mockResolvedValue({
        is_valid: true,
        details: { fee: { amount: '0.00' }, destination: { amount: '2.00' } },
    });
});
const open = async () => {
    const view = render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} />);
    const details = screen.getByText('USD Wallet ↔ Options transfer').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await screen.findByLabelText('Amount (USD)');
    return view;
};
it('does no background loading while collapsed', () => {
    render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} />);
    expect(loadWalletOptions).not.toHaveBeenCalled();
    expect(submitWalletOptionsTransfer).not.toHaveBeenCalled();
});
it('does not ask for payment permission when the connected session already has it', () => {
    render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} paymentPermissionActive />);
    expect(screen.queryByText('Reconnect with payment permission')).toBeNull();
});
it('shows both zero balances and keeps the editable transfer form', async () => {
    (loadWalletOptions as jest.Mock).mockResolvedValueOnce({
        wallets: [{ wallet_id: 'wallet', type: 'main', balances: { USD: { balance: '0.00' } } }],
        accounts: [{ account_id: 'DOT1', currency: 'USD', account_type: 'real', status: 'active', balance: 0 }],
        walletError: '',
        optionsError: '',
    });
    await open();
    expect(screen.getByText('USD wallet 1: 0.00 USD')).toBeTruthy();
    expect(screen.getByText('Options DOT1: 0 USD')).toBeTruthy();
    expect(screen.queryByText(/Unable to load accounts/)).toBeNull();
});
it('shows the available zero Options balance when the wallet request fails without offering a transfer', async () => {
    (loadWalletOptions as jest.Mock).mockResolvedValueOnce({
        wallets: [],
        accounts: [{ account_id: 'DOT1', currency: 'USD', account_type: 'real', status: 'active', balance: 0 }],
        walletError: 'USD wallet: Deriv denied access. Reconnect with payment permission. No balance is assumed.',
        optionsError: '',
    });
    render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} />);
    const details = screen.getByText('USD Wallet ↔ Options transfer').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(await screen.findByText('Options DOT1: 0 USD')).toBeTruthy();
    expect(screen.getByText(/USD wallet: Deriv denied access/)).toBeTruthy();
    expect(screen.queryByText('Review transfer')).toBeNull();
});
it('finishes a pending load when the parent refresh replaces the same account object', async () => {
    let finish: (value: unknown) => void = () => undefined;
    const loaded = {
        wallets: [{ wallet_id: 'wallet', type: 'main', balances: { USD: { balance: '20' } } }],
        accounts: [],
    };
    (loadWalletOptions as jest.Mock).mockReturnValueOnce(
        new Promise(resolve => {
            finish = resolve;
        })
    );
    const view = render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} />);
    const details = screen.getByText('USD Wallet ↔ Options transfer').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(loadWalletOptions).toHaveBeenCalledTimes(1));
    view.rerender(<WalletOptionsTransfer account={{ ...account }} onReconnect={jest.fn()} />);
    finish(loaded);
    await waitFor(() => expect((screen.getByText('Refresh balances') as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText('USD wallet 1: 20 USD')).toBeTruthy();
});
it('ignores a previous account load after the account really changes', async () => {
    let finish: (value: unknown) => void = () => undefined;
    (loadWalletOptions as jest.Mock).mockReturnValueOnce(
        new Promise(resolve => {
            finish = resolve;
        })
    );
    const view = render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} />);
    const details = screen.getByText('USD Wallet ↔ Options transfer').closest('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    await waitFor(() => expect(loadWalletOptions).toHaveBeenCalledTimes(1));
    view.rerender(
        <WalletOptionsTransfer
            account={{ ...account, loginid: 'DOT2', token: 'other-token' }}
            onReconnect={jest.fn()}
        />
    );
    finish({ wallets: [{ wallet_id: 'old-wallet', balances: { USD: { balance: '999' } } }], accounts: [] });
    await waitFor(() => expect((screen.getByText('Refresh balances') as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/999 USD/)).toBeNull();
});
it('allows custom amounts, reviews zero fee and guards uncertain transfers across remounts', async () => {
    const user = userEvent.setup();
    const view = await open();
    await user.type(screen.getByLabelText('Amount (USD)'), '2.00');
    await user.click(screen.getByText('Review transfer'));
    await screen.findByText('Fee: 0.00 USD. Estimated destination amount: 2.00 USD.');
    expect(submitWalletOptionsTransfer).not.toHaveBeenCalled();
    (submitWalletOptionsTransfer as jest.Mock).mockRejectedValue(new Error('timeout'));
    await user.dblClick(screen.getByText('Confirm transfer'));
    await waitFor(() => expect(submitWalletOptionsTransfer).toHaveBeenCalledTimes(1));
    expect(sessionStorage.getItem('wallet-options-transfer:DOT1')).toBe('reference-id');
    expect(await screen.findByText(/Transfer confirmation is uncertain/)).toBeTruthy();
    expect(screen.queryByText('Confirm transfer')).toBeNull();
    view.unmount();
    render(<WalletOptionsTransfer account={account} onReconnect={jest.fn()} />);
    expect(await screen.findByText('Reference: reference-id')).toBeTruthy();
    expect(screen.queryByText('Review transfer')).toBeNull();
});
it('invalidates the review when an amount changes', async () => {
    const user = userEvent.setup();
    await open();
    await user.type(screen.getByLabelText('Amount (USD)'), '2');
    await user.click(screen.getByText('Review transfer'));
    await screen.findByText('Confirm transfer');
    await user.type(screen.getByLabelText('Amount (USD)'), '0');
    expect(screen.queryByText('Confirm transfer')).toBeNull();
});
it('requires a fresh review after it expires without sending a transfer', async () => {
    const user = userEvent.setup();
    await open();
    await user.type(screen.getByLabelText('Amount (USD)'), '2');
    await user.click(screen.getByText('Review transfer'));
    await screen.findByText('Confirm transfer');
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    try {
        await user.click(screen.getByText('Confirm transfer'));
    } finally {
        now.mockRestore();
    }
    expect(submitWalletOptionsTransfer).not.toHaveBeenCalled();
    expect(screen.getByText(/This review has expired/)).toBeTruthy();
});
