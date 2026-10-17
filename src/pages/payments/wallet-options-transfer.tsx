import { useEffect, useRef, useState } from 'react';
import { TPaymentAccount } from '@/utils/payment-agents';
import {
    loadWalletOptions,
    reviewWalletOptionsTransfer,
    submitWalletOptionsTransfer,
    TransferReview,
    TransferSelection,
} from '@/utils/wallet-options-transfer';
import { localize } from '@deriv-com/translations';

export default function WalletOptionsTransfer({
    account,
    onReconnect,
    paymentPermissionActive = false,
}: {
    account: TPaymentAccount | null;
    onReconnect: () => void;
    paymentPermissionActive?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [options, setOptions] = useState<Awaited<ReturnType<typeof loadWalletOptions>> | null>(null);
    const [walletId, setWalletId] = useState('');
    const [optionsId, setOptionsId] = useState('');
    const [direction, setDirection] = useState<TransferSelection['direction']>('from_wallet');
    const [amount, setAmount] = useState('');
    const [review, setReview] = useState<TransferReview | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [pending, setPending] = useState('');
    const lock = useRef(false);
    const reviewedAt = useRef(0);
    const identity = useRef(account);
    identity.current = account;
    const isCurrentOwner = (owner: TPaymentAccount) =>
        identity.current?.loginid === owner.loginid && identity.current?.token === owner.token;
    const storageKey = account ? `wallet-options-transfer:${account.loginid}` : '';

    useEffect(() => {
        setReview(null);
        setOptions(null);
        setAmount('');
        setMessage('');
        setBusy(false);
        lock.current = false;
        try {
            setPending(storageKey ? sessionStorage.getItem(storageKey) || '' : '');
        } catch {
            setPending('');
        }
    }, [storageKey, account?.token]);

    const refresh = async () => {
        if (!account || lock.current) return;
        const owner = account;
        lock.current = true;
        setBusy(true);
        setReview(null);
        setMessage('');
        try {
            const result = await loadWalletOptions(owner.token);
            if (!isCurrentOwner(owner)) return;
            setOptions(result);
            setWalletId(result.wallets[0]?.wallet_id || '');
            setOptionsId(result.accounts[0]?.account_id || '');
        } catch {
            if (isCurrentOwner(owner)) setMessage('The balance response could not be processed. No transfer was sent.');
        } finally {
            if (isCurrentOwner(owner)) {
                lock.current = false;
                setBusy(false);
            }
        }
    };
    const selection = (): TransferSelection => {
        const wallet = options?.wallets.find(item => item.wallet_id === walletId);
        const selectedAccount = options?.accounts.find(item => item.account_id === optionsId);
        if (!wallet || !selectedAccount) throw new Error('Select your USD wallet and real USD Options account first.');
        return { wallet, account: selectedAccount, amount, direction };
    };
    const check = async () => {
        if (!account || lock.current || pending) return;
        const owner = account;
        lock.current = true;
        setBusy(true);
        setReview(null);
        setMessage('');
        try {
            const result = await reviewWalletOptionsTransfer(owner.token, selection());
            if (isCurrentOwner(owner)) {
                reviewedAt.current = Date.now();
                setReview(result);
            }
        } catch (error) {
            if (isCurrentOwner(owner)) setMessage(error instanceof Error ? error.message : 'Transfer review failed.');
        } finally {
            if (isCurrentOwner(owner)) {
                lock.current = false;
                setBusy(false);
            }
        }
    };
    const submit = async () => {
        if (!account || !review || lock.current || pending) return;
        if (Date.now() - reviewedAt.current > 60_000) {
            setReview(null);
            setMessage('This review has expired. Review the transfer again before confirming.');
            return;
        }
        const owner = account;
        const chosen = selection();
        const requestId = crypto.randomUUID();
        // A missing durable guard must fail before any financial request.
        try {
            sessionStorage.setItem(storageKey, requestId);
        } catch {
            setMessage('Enable session storage before transferring. No transfer was sent.');
            return;
        }
        lock.current = true;
        setBusy(true);
        setPending(requestId);
        setReview(null);
        try {
            const result = await submitWalletOptionsTransfer(owner.token, chosen, requestId);
            if (result?.request_id !== requestId || !result.status) throw new Error('Unconfirmed response');
            if (isCurrentOwner(owner))
                setMessage(
                    'Deriv acknowledged the transfer request. Check your updated balances and Deriv transaction history before making another transfer.'
                );
        } catch {
            if (isCurrentOwner(owner))
                setMessage(
                    'Transfer confirmation is uncertain or rejected. Do not repeat it. Check Deriv transaction history using the reference below.'
                );
        } finally {
            if (isCurrentOwner(owner)) {
                lock.current = false;
                setBusy(false);
            }
        }
    };

    return (
        <details
            className='payments-wallet-options'
            open={open}
            onToggle={event => {
                const expanded = event.currentTarget.open;
                setOpen(expanded);
                if (expanded && !options && !busy) void refresh();
            }}
        >
            <summary>{localize('USD Wallet ↔ Options transfer')}</summary>
            <p>
                {localize(
                    'Move funds only between your own USD wallet and real USD Options account. Demo funds cannot be transferred.'
                )}
            </p>
            {!account ? (
                <p>{localize('Log in to load your accounts.')}</p>
            ) : (
                <>
                    <button type='button' disabled={busy} onClick={refresh}>
                        {localize('Refresh balances')}
                    </button>
                    {!paymentPermissionActive && (
                        <button type='button' disabled={busy} onClick={onReconnect}>
                            {localize('Reconnect with payment permission')}
                        </button>
                    )}
                    {options && (
                        <>
                            <ul aria-label='Current transfer balances'>
                                {options.wallets.map((wallet, index) => (
                                    <li key={wallet.wallet_id}>
                                        USD wallet {index + 1}: {wallet.balances.USD.balance} USD
                                    </li>
                                ))}
                                {options.accounts.map(item => (
                                    <li key={item.account_id}>
                                        Options {item.account_id}: {item.balance} USD
                                    </li>
                                ))}
                            </ul>
                            {options.walletError && <p role='status'>{options.walletError}</p>}
                            {options.optionsError && <p role='status'>{options.optionsError}</p>}
                            {!options.walletError && !options.wallets.length && (
                                <p>{localize('No USD wallet was returned by Deriv.')}</p>
                            )}
                            {!options.optionsError && !options.accounts.length && (
                                <p>{localize('No real USD Options account was returned by Deriv.')}</p>
                            )}
                        </>
                    )}
                    {options && options.wallets.length > 0 && options.accounts.length > 0 && !pending && (
                        <fieldset disabled={busy} onChange={() => setReview(null)}>
                            <label>
                                {localize('USD wallet')}
                                <select value={walletId} onChange={event => setWalletId(event.target.value)}>
                                    {options.wallets.map((wallet, index) => (
                                        <option key={wallet.wallet_id} value={wallet.wallet_id}>
                                            USD wallet {index + 1} — {wallet.balances.USD.balance} USD
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                {localize('Options account')}
                                <select value={optionsId} onChange={event => setOptionsId(event.target.value)}>
                                    {options.accounts.map(item => (
                                        <option key={item.account_id} value={item.account_id}>
                                            {item.account_id} — {item.balance} USD
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                {localize('Direction')}
                                <select
                                    value={direction}
                                    onChange={event =>
                                        setDirection(event.target.value as TransferSelection['direction'])
                                    }
                                >
                                    <option value='from_wallet'>{localize('USD wallet to Options')}</option>
                                    <option value='to_wallet'>{localize('Options to USD wallet')}</option>
                                </select>
                            </label>
                            <label>
                                {localize('Amount (USD)')}
                                <input
                                    inputMode='decimal'
                                    value={amount}
                                    onChange={event => setAmount(event.target.value)}
                                />
                            </label>
                            <button type='button' onClick={check}>
                                {localize('Review transfer')}
                            </button>
                        </fieldset>
                    )}
                    {options &&
                        !options.walletError &&
                        !options.optionsError &&
                        (!options.wallets.length || !options.accounts.length) && (
                            <p>{localize('No eligible USD wallet and real USD Options account pair was found.')}</p>
                        )}
                    {review && (
                        <section aria-label='Transfer review'>
                            <p>
                                {direction === 'from_wallet' ? 'USD wallet → Options' : 'Options → USD wallet'}:{' '}
                                {amount} USD
                            </p>
                            <p>
                                Fee: {review.details.fee.amount} USD. Estimated destination amount:{' '}
                                {review.details.destination.amount} USD.
                            </p>
                            <button type='button' disabled={busy} onClick={submit}>
                                {localize('Confirm transfer')}
                            </button>
                            <button type='button' onClick={() => setReview(null)}>
                                {localize('Cancel')}
                            </button>
                        </section>
                    )}
                    {pending && (
                        <section>
                            <p>
                                {localize(
                                    'Check Deriv transaction history before clearing this reference. No automatic retries are made.'
                                )}
                            </p>
                            <p>Reference: {pending}</p>
                            <a href='https://home.deriv.com/' target='_blank' rel='noopener noreferrer'>
                                {localize('Open Deriv')}
                            </a>
                            <button
                                type='button'
                                disabled={busy}
                                onClick={() => {
                                    sessionStorage.removeItem(storageKey);
                                    setPending('');
                                    setReview(null);
                                    void refresh();
                                }}
                            >
                                {localize('I checked Deriv history — refresh balances')}
                            </button>
                        </section>
                    )}
                </>
            )}
            {message && <p role='status'>{message}</p>}
        </details>
    );
}
