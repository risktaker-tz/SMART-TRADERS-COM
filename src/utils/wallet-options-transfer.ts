import { PaymentAgentApiError, paymentAgentRequest } from './payment-agents';

export type Wallet = { wallet_id: string; type: string; balances: Record<string, { balance: string }> };
export type OptionsAccount = {
    account_id: string;
    currency: string;
    balance: number;
    account_type: string;
    status: string;
};
export type TransferSelection = {
    wallet: Wallet;
    account: OptionsAccount;
    amount: string;
    direction: 'from_wallet' | 'to_wallet';
};
export type TransferReview = {
    is_valid: boolean;
    details: {
        source: { id: string; currency: string; amount: string };
        destination: { id: string; currency: string; amount: string };
        fee: { amount: string; currency: string };
    };
};

export const loadWalletOptions = async (token: string) => {
    const readList = async <T>(path: string): Promise<T[]> => {
        const value = await paymentAgentRequest<unknown>(path, { token });
        if (!Array.isArray(value)) {
            const shape = value === null ? 'null' : typeof value;
            // Structural field names only: never include response values, tokens or account data.
            const fields =
                value && typeof value === 'object'
                    ? Object.keys(value)
                          .filter(key => /^[a-z_]{1,32}$/i.test(key) && !/token|secret|auth|email/i.test(key))
                          .slice(0, 8)
                          .join(', ')
                    : '';
            throw new Error(`Unsupported Deriv account-list response (${shape}${fields ? `: ${fields}` : ''}).`);
        }
        return value.filter(item => item && typeof item === 'object') as T[];
    };
    const [wallets, accounts] = await Promise.allSettled([
        readList<Wallet>('/wallet/v1/wallets'),
        readList<OptionsAccount>('/trading/v1/options/accounts'),
    ]);
    const failure = (result: PromiseSettledResult<unknown>, label: string) => {
        if (result.status === 'fulfilled') return '';
        const error = result.reason;
        if (error instanceof PaymentAgentApiError && error.status === 401)
            return `${label}: your Deriv session needs reconnecting. No balance is assumed.`;
        if (error instanceof PaymentAgentApiError && error.status === 403)
            return `${label}: Deriv denied this request. This does not establish that payment permission is missing. No balance is assumed.`;
        if (error instanceof Error && error.message.startsWith('Unsupported Deriv account-list response ('))
            return `${label}: ${error.message} No balance is assumed.`;
        return `${label}: temporarily unavailable. Try Refresh balances. No balance is assumed.`;
    };
    return {
        wallets:
            wallets.status === 'fulfilled'
                ? wallets.value.filter(wallet => wallet.type === 'main' && wallet.balances?.USD)
                : [],
        accounts:
            accounts.status === 'fulfilled'
                ? accounts.value.filter(
                      account =>
                          account.account_type === 'real' && account.currency === 'USD' && account.status === 'active'
                  )
                : [],
        walletError: failure(wallets, 'USD wallet'),
        optionsError: failure(accounts, 'Options accounts'),
    };
};

export const getTransferBody = (selection: TransferSelection, requestId: string) => {
    const { wallet, account, amount, direction } = selection;
    const balance = direction === 'from_wallet' ? wallet.balances?.USD?.balance : account.balance;
    if (
        wallet.type !== 'main' ||
        !wallet.balances?.USD ||
        account.account_type !== 'real' ||
        account.currency !== 'USD' ||
        account.status !== 'active' ||
        !['from_wallet', 'to_wallet'].includes(direction) ||
        !/^\d+(\.\d{1,2})?$/.test(amount) ||
        !Number.isFinite(Number(amount)) ||
        Number(amount) <= 0 ||
        !Number.isFinite(Number(balance)) ||
        Number(amount) > Number(balance)
    )
        throw new Error(
            'Choose your USD wallet and real USD Options account, and an amount within the available balance.'
        );
    return {
        wallet_id: wallet.wallet_id,
        platform_account_id: account.account_id,
        platform_name: 'options',
        direction,
        amount,
        currency: 'USD',
        request_id: requestId,
    };
};

export const reviewWalletOptionsTransfer = async (token: string, selection: TransferSelection) => {
    const body = getTransferBody(selection, crypto.randomUUID());
    const fromWallet = selection.direction === 'from_wallet';
    const result = await paymentAgentRequest<TransferReview>('/wallet/v1/transfers/validate', {
        token,
        method: 'POST',
        body: {
            source_type: fromWallet ? 'main' : 'platform',
            destination_type: fromWallet ? 'platform' : 'main',
            source_id: fromWallet ? body.wallet_id : body.platform_account_id,
            destination_id: fromWallet ? body.platform_account_id : body.wallet_id,
            amount: body.amount,
            balance: String(fromWallet ? selection.wallet.balances.USD.balance : selection.account.balance),
            source_currency: 'USD',
            destination_currency: 'USD',
            ...(fromWallet ? { destination_platform_name: 'options' } : { source_platform_name: 'options' }),
        },
    });
    if (
        !result?.is_valid ||
        result.details?.source?.currency !== 'USD' ||
        result.details?.destination?.currency !== 'USD' ||
        result.details.source.id !== (fromWallet ? body.wallet_id : body.platform_account_id) ||
        result.details.destination.id !== (fromWallet ? body.platform_account_id : body.wallet_id) ||
        Number(result.details.source.amount) !== Number(body.amount) ||
        result.details.fee?.currency !== 'USD'
    )
        throw new Error('Deriv did not return a matching transfer review. No transfer was sent.');
    return result;
};

// One explicit submission, never an automatic retry. The caller retains this
// idempotency reference if the response is uncertain.
export const submitWalletOptionsTransfer = (token: string, selection: TransferSelection, requestId: string) =>
    paymentAgentRequest<{ request_id: string; status: Record<string, unknown> }>('/wallet/v1/transfers/platforms', {
        token,
        method: 'POST',
        body: getTransferBody(selection, requestId),
    });
