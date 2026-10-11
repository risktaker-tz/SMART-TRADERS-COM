import { useEffect, useMemo, useRef, useState } from 'react';
import {
    AlertTriangle,
    Coins,
    Globe,
    History,
    Info,
    Link2,
    LogOut,
    RefreshCw,
    ShieldCheck,
    Smartphone,
    Wallet,
} from 'lucide-react';
import {
    createDcashIdempotencyKey,
    DcashApiError,
    dcashRequest,
    getDcashEstimatedLocal,
    getDcashEstimatedUsd,
    getDcashStatusLabel,
    getDcashTransactionAmountLabel,
    isDcashDepositUnavailable,
    isDcashReconnectError,
    isDcashTransactionTerminal,
    loadDcashPendingTransactions,
    normalizeDcashPhoneNumber,
    saveDcashPendingTransactions,
    TDCashBalance,
    TDCashCheckout,
    TDCashConnectionStatus,
    TDCashCorridor,
    TDCashPendingTransaction,
    TDCashRates,
    TDCashTransaction,
    upsertDcashPendingTransaction,
    validateDcashDepositAmount,
    validateDcashPhoneNumber,
    validateDcashWithdrawAmount,
} from '@/utils/dcash';
import { generateDerivOAuthUrl, setStoredOauthReturnPath } from '@/utils/deriv-oauth';
import { TPaymentAccount } from '@/utils/payment-agents';
import { localize } from '@deriv-com/translations';
import { DcashTransactionView } from './dcash-transaction-view';
import { fetchDcashTransactionOnce, useDcashTransactionMonitor } from './use-dcash-transaction-monitor';

type TDCashMode = 'deposit' | 'withdraw';
type TDCashDepositChannel = 'mobile' | 'crypto';
type TDCashPanelStatus = { tone: 'error' | 'info' | 'success'; text: string };

type TDCashPanelProps = {
    account: TPaymentAccount | null;
};

const OAUTH_RETURN_PATH = '/home#payments';
const MAX_PENDING_TRACKING = 20;

const getDcashErrorMessage = (error: unknown) => {
    if (error instanceof DcashApiError) {
        if (error.status === 401 || error.status === 403) {
            return localize('Your Deriv login could not be verified. Log in again.');
        }
        return error.message;
    }
    return localize('We could not complete the request. Please try again.');
};

const keepIdempotencyKeyForRetry = (error: unknown) =>
    !(error instanceof DcashApiError) || error.status === 0 || error.status === 429 || error.status >= 500;

const DcashPanel = ({ account }: TDCashPanelProps) => {
    const token = account?.token || '';
    const loginid = account?.loginid || '';

    const [statusState, setStatusState] = useState<'loading' | 'ready'>('loading');
    const [connection, setConnection] = useState<TDCashConnectionStatus | null>(null);
    const [panelStatus, setPanelStatus] = useState<TDCashPanelStatus | null>(null);
    const [needsReconnect, setNeedsReconnect] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const [isDisconnecting, setIsDisconnecting] = useState(false);

    const [corridors, setCorridors] = useState<TDCashCorridor[]>([]);
    const [isCorridorsLoading, setIsCorridorsLoading] = useState(false);
    const [ratesByCountry, setRatesByCountry] = useState<Record<string, TDCashRates>>({});

    const [dcashMode, setDcashMode] = useState<TDCashMode>('deposit');
    const [depositChannel, setDepositChannel] = useState<TDCashDepositChannel>('mobile');
    const [depositCountry, setDepositCountry] = useState('');
    const [depositOperator, setDepositOperator] = useState('');
    const [depositPhone, setDepositPhone] = useState('');
    const [depositAmount, setDepositAmount] = useState('');
    const [depositFormError, setDepositFormError] = useState('');
    const [isDepositing, setIsDepositing] = useState(false);
    const [activeDepositTx, setActiveDepositTx] = useState<TDCashTransaction | null>(null);
    const [checkout, setCheckout] = useState<TDCashCheckout | null>(null);

    const [withdrawCountry, setWithdrawCountry] = useState('');
    const [withdrawOperator, setWithdrawOperator] = useState('');
    const [withdrawPhone, setWithdrawPhone] = useState('');
    const [withdrawAmount, setWithdrawAmount] = useState('');
    const [withdrawFormError, setWithdrawFormError] = useState('');
    const [withdrawCode, setWithdrawCode] = useState('');
    const [withdrawTx, setWithdrawTx] = useState<TDCashTransaction | null>(null);
    const [isRequestingCode, setIsRequestingCode] = useState(false);
    const [isCompletingWithdrawal, setIsCompletingWithdrawal] = useState(false);
    const [isResending, setIsResending] = useState(false);
    const [balance, setBalance] = useState<TDCashBalance | null>(null);
    const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);

    const [history, setHistory] = useState<TDCashTransaction[]>([]);
    const [isHistoryLoading, setIsHistoryLoading] = useState(false);
    const [pendingList, setPendingList] = useState<TDCashPendingTransaction[]>([]);

    const [isCheckingStatus, setIsCheckingStatus] = useState(false);
    const [isSubmittingOtp, setIsSubmittingOtp] = useState(false);
    const [viewError, setViewError] = useState('');
    const [defaultPhoneNumber, setDefaultPhoneNumber] = useState('');

    const depositIdempotencyRef = useRef('');
    const withdrawIdempotencyRef = useRef('');
    const autoConnectAttemptedRef = useRef(false);
    const depositPhonePrefilledRef = useRef(false);
    const withdrawPhonePrefilledRef = useRef(false);
    const pendingListRef = useRef<TDCashPendingTransaction[]>([]);
    pendingListRef.current = pendingList;

    const connected = Boolean(connection?.connected);
    const configured = connection?.configured !== false;
    const reconnectRequired = needsReconnect || connection?.authorization_status === 'reconnect_required';

    const depositCorridor = useMemo(
        () => corridors.find(item => item.country === depositCountry) || null,
        [corridors, depositCountry]
    );
    const withdrawCorridor = useMemo(
        () => corridors.find(item => item.country === withdrawCountry) || null,
        [corridors, withdrawCountry]
    );
    const depositRates = depositCountry ? ratesByCountry[depositCountry] || null : null;
    const withdrawRates = withdrawCountry ? ratesByCountry[withdrawCountry] || null : null;

    const depositUnavailable = useMemo(() => {
        // While the market's rates are still loading the form stays enabled;
        // the unavailability rule only applies to a real rates payload.
        const hasRates = Boolean(depositRates && (depositRates.currency || depositRates.minDeposit !== undefined));
        return hasRates && isDcashDepositUnavailable(depositRates);
    }, [depositRates]);
    const activeTransaction = activeDepositTx || withdrawTx;
    const withdrawCodeStage =
        Boolean(withdrawTx) &&
        ['WITHDRAWAL_INITIATED', 'WITHDRAWAL_EMAIL_SENT'].includes(`${withdrawTx?.status || ''}`.trim().toUpperCase());

    const { transport, checkNow } = useDcashTransactionMonitor({
        enabled: Boolean(connected && activeTransaction && !isDcashTransactionTerminal(activeTransaction)),
        onStatus: handleMonitorStatus,
        token,
        transactionId: activeTransaction?.id,
    });

    // ------------------------------------------------------------- storage

    /** Single mutation point: updates state AND the persisted pending store
     * (transaction IDs only — never connection ids or token material). */
    const updatePendingList = (next: TDCashPendingTransaction[]) => {
        setPendingList(next);
        if (loginid) saveDcashPendingTransactions(loginid, next);
    };

    const addPendingTransaction = (transaction: TDCashTransaction, idempotencyKey?: string) => {
        if (!loginid || !transaction?.id) return;
        const entry: TDCashPendingTransaction = {
            createdAt: transaction.createdAt ? Date.parse(transaction.createdAt) || Date.now() : Date.now(),
            idempotencyKey,
            status: transaction.status,
            transactionId: transaction.id,
            type: `${transaction.type || ''}`.includes('WITHDRAWAL') ? 'WITHDRAWAL' : 'DEPOSIT',
            updatedAt: Date.now(),
        };
        updatePendingList(upsertDcashPendingTransaction(pendingListRef.current, entry).slice(0, MAX_PENDING_TRACKING));
    };

    const prunePendingTransaction = (transactionId: string) => {
        updatePendingList(pendingListRef.current.filter(item => item.transactionId !== transactionId));
    };

    // ------------------------------------------------------------- loaders

    const loadHistory = async () => {
        if (!token || !connected) return;
        setIsHistoryLoading(true);
        try {
            const list = await dcashRequest<TDCashTransaction[]>('transactions', { token });
            setHistory(Array.isArray(list) ? list : []);
        } catch {
            setHistory([]);
        } finally {
            setIsHistoryLoading(false);
        }
    };

    const loadConnection = async () => {
        if (!token) {
            setStatusState('ready');
            setConnection(null);
            return;
        }
        setStatusState('loading');
        try {
            const status = await dcashRequest<TDCashConnectionStatus>('status', { token });
            setConnection(status);
            setNeedsReconnect(false);
            setDefaultPhoneNumber(status.default_phone_number || '');
            if (status.connected) {
                loadHistory();
            }
        } catch (error) {
            if (isDcashReconnectError(error)) {
                setNeedsReconnect(true);
            } else {
                setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
            }
        } finally {
            setStatusState('ready');
        }
    };

    const loadCorridors = async (attempt = 0) => {
        if (!token) return;
        setIsCorridorsLoading(true);
        try {
            const data = await dcashRequest<TDCashCorridor[] | { corridors?: TDCashCorridor[] }>('corridors', {
                token,
            });
            const list = Array.isArray(data) ? data : data?.corridors || [];
            setCorridors(list);
        } catch (error) {
            if (isDcashReconnectError(error)) return;
            // The market list must never blank the workspace on a transient
            // provider hiccup: network failures, rate limits and server errors
            // get two quiet automatic retries before the user is told.
            const status = error instanceof DcashApiError ? error.status : 0;
            const transient = status === 0 || status === 429 || status >= 500;
            if (transient && attempt < 2) {
                await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 800 : 2000));
                await loadCorridors(attempt + 1);
                return;
            }
            setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
        } finally {
            setIsCorridorsLoading(false);
        }
    };

    const loadRates = async (country: string) => {
        if (!token || !country || ratesByCountry[country]) return;
        setRatesByCountry(current => ({ ...current, [country]: current[country] ?? ({} as TDCashRates) }));
        try {
            const data = await dcashRequest<TDCashRates>('rates', { token, query: { country } });
            setRatesByCountry(current => ({ ...current, [country]: data }));
        } catch {
            setRatesByCountry(current => {
                const next = { ...current };
                delete next[country];
                return next;
            });
        }
    };

    const loadBalance = async () => {
        if (!token || !connected) return;
        setIsRefreshingBalance(true);
        try {
            const data = await dcashRequest<TDCashBalance>('balance', { token });
            setBalance(data);
        } catch (error) {
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
        } finally {
            setIsRefreshingBalance(false);
        }
    };

    // --------------------------------------------------------------- OAuth

    const redirectDerivOAuth = async () => {
        // The D-Cash grant must carry trade + account_manage + payment (spec).
        setStoredOauthReturnPath(OAUTH_RETURN_PATH);
        const oauthUrl = await generateDerivOAuthUrl('trade account_manage payment');
        window.location.assign(oauthUrl);
    };

    const authorizeConnection = async () => {
        if (!token) return;
        setIsConnecting(true);
        setPanelStatus(null);
        try {
            const data = await dcashRequest<TDCashConnectionStatus>('connect', {
                method: 'POST',
                token,
                body: {
                    preferred_account_id: account?.isVirtual ? '' : loginid,
                },
            });
            setConnection(data);
            setNeedsReconnect(false);
            loadHistory();
        } catch (error) {
            if (isDcashReconnectError(error)) {
                setNeedsReconnect(true);
            } else {
                setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
            }
        } finally {
            setIsConnecting(false);
        }
    };

    const disconnectConnection = async () => {
        if (!token) return;
        setIsDisconnecting(true);
        try {
            await dcashRequest('disconnect', { method: 'POST', token });
            setConnection(null);
            setActiveDepositTx(null);
            setWithdrawTx(null);
            setCheckout(null);
            setHistory([]);
            setBalance(null);
            setPendingList([]);
        } catch (error) {
            setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
        } finally {
            setIsDisconnecting(false);
        }
    };

    // -------------------------------------------------------------- deposits

    const submitMobileDeposit = async () => {
        if (!token || !connected) return;
        const phoneError = validateDcashPhoneNumber(depositPhone, depositCorridor);
        const amountError = validateDcashDepositAmount(depositAmount, depositRates);
        setDepositFormError(phoneError || amountError);
        if (phoneError || amountError) return;

        const country = depositCorridor?.country || '';
        const isKenya = !country || country === 'KE';
        const idempotencyKey = depositIdempotencyRef.current || createDcashIdempotencyKey('dep', loginid || 'account');
        depositIdempotencyRef.current = idempotencyKey;

        setIsDepositing(true);
        setPanelStatus(null);
        try {
            const transaction = await dcashRequest<TDCashTransaction>('deposit', {
                method: 'POST',
                token,
                body: {
                    idempotency_key: idempotencyKey,
                    phone_number: depositPhone.trim(),
                    ...(isKenya ? {} : { country }),
                    ...(isKenya ? { amount_kes: depositAmount.trim() } : { amount: depositAmount.trim() }),
                    ...(depositOperator ? { operator: depositOperator } : {}),
                    ...(loginid && !account?.isVirtual ? { account_login_id: loginid } : {}),
                },
            });
            depositIdempotencyRef.current = '';
            setActiveDepositTx(transaction);
            setCheckout(null);
            addPendingTransaction(transaction, idempotencyKey);
            setDepositAmount('');
            loadHistory();
        } catch (error) {
            if (!keepIdempotencyKeyForRetry(error)) depositIdempotencyRef.current = '';
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
        } finally {
            setIsDepositing(false);
        }
    };

    const submitCryptoDeposit = async () => {
        if (!token || !connected) return;
        const amountError = validateDcashDepositAmount(depositAmount, depositRates);
        setDepositFormError(amountError);
        if (amountError) return;

        const idempotencyKey =
            depositIdempotencyRef.current || createDcashIdempotencyKey('crypto', loginid || 'account');
        depositIdempotencyRef.current = idempotencyKey;

        setIsDepositing(true);
        setPanelStatus(null);
        try {
            const data = await dcashRequest<TDCashCheckout>('crypto-deposit', {
                method: 'POST',
                token,
                body: {
                    idempotency_key: idempotencyKey,
                    amount_kes: depositAmount.trim(),
                    ...(loginid && !account?.isVirtual ? { account_login_id: loginid } : {}),
                },
            });
            depositIdempotencyRef.current = '';
            setCheckout(data);
            if (data.transaction) {
                setActiveDepositTx(data.transaction);
                addPendingTransaction(data.transaction, idempotencyKey);
            }
            setDepositAmount('');
            loadHistory();
        } catch (error) {
            if (!keepIdempotencyKeyForRetry(error)) depositIdempotencyRef.current = '';
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
        } finally {
            setIsDepositing(false);
        }
    };

    const submitDepositOtp = async (otp: string) => {
        if (!activeDepositTx?.id) return;
        setIsSubmittingOtp(true);
        setViewError('');
        try {
            const transaction = await dcashRequest<TDCashTransaction>('otp', {
                method: 'POST',
                token,
                body: { transaction_id: activeDepositTx.id, otp },
            });
            if (transaction) handleMonitorStatus(transaction);
        } catch (error) {
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setViewError(getDcashErrorMessage(error));
        } finally {
            setIsSubmittingOtp(false);
        }
    };

    const openCheckout = () => {
        if (!checkout?.checkoutUrl) return;
        window.open(checkout.checkoutUrl, '_blank', 'noopener,noreferrer');
    };

    // ----------------------------------------------------------- withdrawals

    const requestWithdrawalCode = async () => {
        if (!token || !connected || !withdrawCorridor) return;
        const phoneError = validateDcashPhoneNumber(withdrawPhone, withdrawCorridor);
        const amountError = validateDcashWithdrawAmount(
            withdrawAmount,
            withdrawRates,
            typeof balance?.balance === 'number' ? balance.balance : null
        );
        setWithdrawFormError(phoneError || amountError);
        if (phoneError || amountError) return;

        const country = withdrawCorridor.country;
        const isKenya = country === 'KE';
        const idempotencyKey = withdrawIdempotencyRef.current || createDcashIdempotencyKey('wd', loginid || 'account');
        withdrawIdempotencyRef.current = idempotencyKey;

        setIsRequestingCode(true);
        setPanelStatus(null);
        try {
            const transaction = await dcashRequest<TDCashTransaction>('withdraw-verify', {
                method: 'POST',
                token,
                body: {
                    idempotency_key: idempotencyKey,
                    phone_number: withdrawPhone.trim(),
                    amount_usd: withdrawAmount.trim(),
                    ...(isKenya ? {} : { country }),
                    ...(withdrawOperator ? { operator: withdrawOperator } : {}),
                    ...(loginid && !account?.isVirtual ? { account_login_id: loginid } : {}),
                },
            });
            withdrawIdempotencyRef.current = '';
            setWithdrawTx(transaction);
            setActiveDepositTx(null);
            addPendingTransaction(transaction, idempotencyKey);
            setWithdrawCode('');
        } catch (error) {
            if (!keepIdempotencyKeyForRetry(error)) withdrawIdempotencyRef.current = '';
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
        } finally {
            setIsRequestingCode(false);
        }
    };

    const resendWithdrawalCode = async () => {
        if (!withdrawTx?.id) return;
        setIsResending(true);
        setViewError('');
        try {
            const transaction = await dcashRequest<TDCashTransaction>('withdraw-resend', {
                method: 'POST',
                token,
                body: { transaction_id: withdrawTx.id },
            });
            if (transaction) handleMonitorStatus(transaction);
        } catch (error) {
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setViewError(getDcashErrorMessage(error));
        } finally {
            setIsResending(false);
        }
    };

    const completeWithdrawal = async () => {
        if (!withdrawTx?.id || !/^\d{6}$/.test(withdrawCode.trim())) {
            setWithdrawFormError(localize('Enter the 6-digit verification code from Deriv.'));
            return;
        }
        setIsCompletingWithdrawal(true);
        setPanelStatus(null);
        try {
            const transaction = await dcashRequest<TDCashTransaction>('withdraw', {
                method: 'POST',
                token,
                body: { transaction_id: withdrawTx.id, verification_code: withdrawCode.trim() },
            });
            if (transaction) handleMonitorStatus(transaction);
            setWithdrawCode('');
            loadHistory();
        } catch (error) {
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setPanelStatus({ tone: 'error', text: getDcashErrorMessage(error) });
        } finally {
            setIsCompletingWithdrawal(false);
        }
    };

    // --------------------------------------------------------------- monitor

    function handleMonitorStatus(transaction: TDCashTransaction) {
        if (!transaction?.id) return;
        setActiveDepositTx(current => (current?.id === transaction.id ? transaction : current));
        setWithdrawTx(current => (current?.id === transaction.id ? transaction : current));
        const existing = pendingListRef.current.find(item => item.transactionId === transaction.id);
        if (!existing) return;
        if (isDcashTransactionTerminal(transaction)) {
            prunePendingTransaction(transaction.id);
        } else {
            updatePendingList(
                upsertDcashPendingTransaction(pendingListRef.current, {
                    ...existing,
                    status: transaction.status,
                    updatedAt: Date.now(),
                })
            );
        }
    }

    const checkTransactionStatus = async () => {
        if (!activeTransaction?.id) return;
        setIsCheckingStatus(true);
        setViewError('');
        try {
            await checkNow();
        } catch (error) {
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setViewError(getDcashErrorMessage(error));
        } finally {
            setIsCheckingStatus(false);
        }
    };

    const trackPendingTransaction = async (entry: TDCashPendingTransaction) => {
        if (!token) return;
        setViewError('');
        try {
            const transaction = await fetchDcashTransactionOnce(token, entry.transactionId);
            if (!transaction) {
                prunePendingTransaction(entry.transactionId);
                return;
            }
            if (entry.type === 'WITHDRAWAL') {
                setWithdrawTx(transaction);
                setActiveDepositTx(null);
            } else {
                setActiveDepositTx(transaction);
                setWithdrawTx(null);
            }
            handleMonitorStatus(transaction);
        } catch (error) {
            if (isDcashReconnectError(error)) setNeedsReconnect(true);
            setViewError(getDcashErrorMessage(error));
        }
    };

    // --------------------------------------------------------------- effects

    useEffect(() => {
        setPanelStatus(null);
        setConnection(null);
        setNeedsReconnect(false);
        setCorridors([]);
        setRatesByCountry({});
        setActiveDepositTx(null);
        setWithdrawTx(null);
        setCheckout(null);
        setHistory([]);
        setBalance(null);
        setDepositPhone('');
        setWithdrawPhone('');
        setDepositAmount('');
        setWithdrawAmount('');
        setWithdrawCode('');
        autoConnectAttemptedRef.current = false;
        depositIdempotencyRef.current = '';
        withdrawIdempotencyRef.current = '';
        depositPhonePrefilledRef.current = false;
        withdrawPhonePrefilledRef.current = false;
        setDefaultPhoneNumber('');
        setPendingList(loginid ? loadDcashPendingTransactions(loginid) : []);
        setStatusState('ready');
        if (token) {
            loadConnection();
            loadCorridors();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loginid, token]);

    useEffect(() => {
        if (!corridors.length) return;
        const accountCountry = (account?.country || '').toUpperCase();
        const fallback =
            corridors.find(item => item.country === accountCountry)?.country ||
            corridors.find(item => item.country === 'KE')?.country ||
            corridors[0].country;
        setDepositCountry(current => current || fallback);
        setWithdrawCountry(current => current || fallback);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [corridors]);

    useEffect(() => {
        if (depositCountry) loadRates(depositCountry);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depositCountry]);

    useEffect(() => {
        if (withdrawCountry) loadRates(withdrawCountry);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [withdrawCountry]);

    useEffect(() => {
        const corridor = depositCorridor;
        if (!corridor) return;
        const requiresOperator = Boolean(corridor.requiresOperator) && (corridor.operators?.length || 0) > 1;
        if (!requiresOperator) {
            setDepositOperator('');
            return;
        }
        setDepositOperator(current =>
            corridor.operators?.some(item => item.code === current) ? current : corridor.operators?.[0]?.code || ''
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [depositCorridor]);

    useEffect(() => {
        const corridor = withdrawCorridor;
        if (!corridor) return;
        const requiresOperator = Boolean(corridor.requiresOperator) && (corridor.operators?.length || 0) > 1;
        if (!requiresOperator) {
            setWithdrawOperator('');
            return;
        }
        setWithdrawOperator(current =>
            corridor.operators?.some(item => item.code === current) ? current : corridor.operators?.[0]?.code || ''
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [withdrawCorridor]);

    useEffect(() => {
        if (dcashMode === 'withdraw' && connected) loadBalance();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dcashMode, connected]);

    // The stored default phone arrives in international form and may belong to
    // any supported market — convert it against the SELECTED corridor (its
    // dialing code and national length), never a hardcoded country. Prefilled
    // once per connection so a deliberate edit is never overwritten.
    useEffect(() => {
        if (!defaultPhoneNumber || !depositCorridor) return;
        if (depositPhonePrefilledRef.current) return;
        const { national } = normalizeDcashPhoneNumber(defaultPhoneNumber, depositCorridor);
        if (national) {
            depositPhonePrefilledRef.current = true;
            setDepositPhone(current => current || national);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [defaultPhoneNumber, depositCorridor]);

    useEffect(() => {
        if (!defaultPhoneNumber || !withdrawCorridor) return;
        if (withdrawPhonePrefilledRef.current) return;
        const { national } = normalizeDcashPhoneNumber(defaultPhoneNumber, withdrawCorridor);
        if (national) {
            withdrawPhonePrefilledRef.current = true;
            setWithdrawPhone(current => current || national);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [defaultPhoneNumber, withdrawCorridor]);

    // After an OAuth return (fresh token) the connection is completed
    // automatically once per mount — the token is already on this device.
    useEffect(() => {
        if (
            autoConnectAttemptedRef.current ||
            statusState !== 'ready' ||
            connected ||
            !token ||
            account?.isVirtual ||
            !configured ||
            reconnectRequired
        ) {
            return;
        }
        autoConnectAttemptedRef.current = true;
        authorizeConnection();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [statusState, connected, token, configured, reconnectRequired]);

    // Reconcile persisted pending transactions once per mount (their IDs are
    // the only thing stored client-side; Deripay's status read reconciles).
    const pendingReconciledRef = useRef(false);
    useEffect(() => {
        if (pendingReconciledRef.current || !token || !connected || statusState !== 'ready') return;
        pendingReconciledRef.current = true;
        const reconcile = async () => {
            const entries = pendingListRef.current.slice(0, 5);
            let newestTransaction: TDCashTransaction | null = null;
            let newestType: 'DEPOSIT' | 'WITHDRAWAL' = 'DEPOSIT';
            for (const entry of entries) {
                try {
                    const transaction = await fetchDcashTransactionOnce(token, entry.transactionId);
                    if (!transaction || isDcashTransactionTerminal(transaction)) {
                        prunePendingTransaction(entry.transactionId);
                        continue;
                    }
                    handleMonitorStatus(transaction);
                    if (!newestTransaction) {
                        newestTransaction = transaction;
                        newestType = entry.type;
                    }
                } catch {
                    // Keep the entry; the next visit reconciles again.
                }
            }
            if (newestTransaction) {
                if (newestType === 'WITHDRAWAL') {
                    setWithdrawTx(newestTransaction);
                    setActiveDepositTx(null);
                } else {
                    setActiveDepositTx(newestTransaction);
                    setWithdrawTx(null);
                }
            }
        };
        reconcile();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [token, connected, statusState]);

    const renderConnectionArea = () => {
        if (statusState === 'loading') {
            return <div className='payments-empty'>{localize('Checking your Mobile Services connection...')}</div>;
        }

        if (!token) {
            return (
                <div className='payments-note'>
                    <Info aria-hidden='true' size={18} />
                    <span>{localize('Log in with your Deriv account to use Mobile Services (D-Cash).')}</span>
                </div>
            );
        }

        if (account?.isVirtual) {
            return (
                <div className='payments-status payments-status--error'>
                    <AlertTriangle aria-hidden='true' size={18} />
                    <span>
                        {localize('Mobile Services deposits and withdrawals are available for real accounts only.')}
                    </span>
                </div>
            );
        }

        if (!configured) {
            return (
                <div className='payments-note'>
                    <Info aria-hidden='true' size={18} />
                    <span>
                        {localize('Mobile Services (D-Cash) is temporarily unavailable. Please check back later.')}
                    </span>
                </div>
            );
        }

        if (reconnectRequired) {
            return (
                <div className='payments-status payments-status--error'>
                    <AlertTriangle aria-hidden='true' size={18} />
                    <span>{localize('Deriv needs you to reconnect before Mobile Services can continue.')}</span>
                    <button type='button' onClick={redirectDerivOAuth}>
                        {localize('Reconnect Deriv')}
                    </button>
                </div>
            );
        }

        if (!connected) {
            return (
                <div className='payments-dcash__connect'>
                    <ShieldCheck aria-hidden='true' size={22} />
                    <div>
                        <h3>{localize('Link your Deriv account')}</h3>
                        <p>
                            {localize(
                                'One secure Deriv authorization lets D-Cash move mobile money deposits into your Deriv wallet and pay withdrawals out to your phone. Your Deriv password is never shared.'
                            )}
                        </p>
                    </div>
                    <button
                        className='payments-primary-button'
                        disabled={isConnecting}
                        type='button'
                        onClick={redirectDerivOAuth}
                    >
                        {isConnecting ? localize('Connecting...') : localize('Connect Deriv')}
                    </button>
                </div>
            );
        }

        // While connected the header itself carries the connection chip and
        // the disconnect control, so nothing renders here.
        return null;
    };

    // The market list is the provider's live corridor catalogue — every market
    // Deripay serves appears here for both deposits and withdrawals, and the
    // pick below drives the active mode's market.
    const renderMarketPicker = () => {
        const selectedCountry = dcashMode === 'deposit' ? depositCountry : withdrawCountry;
        const selectMarket = (country: string) => {
            setDepositFormError('');
            setWithdrawFormError('');
            if (dcashMode === 'deposit') setDepositCountry(country);
            else setWithdrawCountry(country);
        };

        return (
            <section aria-label={localize('Supported markets')} className='payments-dcash__section'>
                <div className='payments-dcash__section-head'>
                    <h3>
                        <Globe aria-hidden='true' size={17} />
                        {dcashMode === 'deposit' ? localize('Deposit market') : localize('Payout market')}
                    </h3>
                    <span>
                        {corridors.length}{' '}
                        {corridors.length === 1 ? localize('market available') : localize('markets available')}
                    </span>
                </div>
                <div
                    className='payments-dcash__markets'
                    role='radiogroup'
                    aria-label={dcashMode === 'deposit' ? localize('Deposit market') : localize('Payout market')}
                >
                    {corridors.map(corridor => (
                        <button
                            aria-checked={selectedCountry === corridor.country}
                            className={`payments-dcash__market${
                                selectedCountry === corridor.country ? ' payments-dcash__market--active' : ''
                            }`}
                            key={corridor.country}
                            role='radio'
                            type='button'
                            onClick={() => selectMarket(corridor.country)}
                        >
                            <span className='payments-dcash__market-name'>{corridor.name}</span>
                            <span className='payments-dcash__market-meta'>
                                {corridor.currency} · +{corridor.dialingCode}
                            </span>
                        </button>
                    ))}
                </div>
            </section>
        );
    };

    // Side-rail facts for the ACTIVE mode's market: live provider rate and the
    // market's real limits, so the page's right side carries the numbers the
    // form is validated against instead of leaving the space empty.
    const renderRatesCard = () => {
        const rates = dcashMode === 'deposit' ? depositRates : withdrawRates;
        const corridor = dcashMode === 'deposit' ? depositCorridor : withdrawCorridor;
        const isDeposit = dcashMode === 'deposit';
        const rate = Number(isDeposit ? rates?.depositRate : rates?.withdrawRate) || 0;
        const min = Number(isDeposit ? rates?.minDeposit : rates?.minWithdrawUsd) || 0;
        const max = Number(isDeposit ? rates?.maxDeposit : rates?.maxWithdrawUsd) || 0;
        const currency = rates?.currency || corridor?.currency || '';

        return (
            <section aria-label={localize('Rates and limits')} className='payments-dcash__section'>
                <div className='payments-dcash__section-head'>
                    <h3>
                        <Coins aria-hidden='true' size={17} />
                        {localize('Rates and limits')}
                    </h3>
                </div>
                {corridor ? (
                    <dl className='payments-dcash__facts'>
                        <div>
                            <dt>{localize('Market')}</dt>
                            <dd>
                                {corridor.name} ({corridor.currency})
                            </dd>
                        </div>
                        {rate > 0 && (
                            <div>
                                <dt>{isDeposit ? localize('Deposit rate') : localize('Withdrawal rate')}</dt>
                                <dd>
                                    1 USD ≈ {rate} {currency}
                                </dd>
                            </div>
                        )}
                        {isDeposit && min > 0 && max >= min && (
                            <div>
                                <dt>{localize('Deposit limits')}</dt>
                                <dd>
                                    {min} – {max} {currency}
                                </dd>
                            </div>
                        )}
                        {!isDeposit && (min > 0 || max > 0) && (
                            <div>
                                <dt>{localize('Withdrawal limits')}</dt>
                                <dd>
                                    {min} – {max > 0 ? max : localize('No max')} USD
                                </dd>
                            </div>
                        )}
                        {isDeposit && (
                            <div>
                                <dt>{localize('Amount type')}</dt>
                                <dd>{localize('Whole units, no decimals')}</dd>
                            </div>
                        )}
                    </dl>
                ) : (
                    <p className='payments-dcash__rail-note'>
                        {localize('Choose a market to see its live rate and limits.')}
                    </p>
                )}
            </section>
        );
    };

    const renderBalanceCard = () => {
        const mainBalance = typeof balance?.balance === 'number' ? balance.balance : null;
        if (dcashMode !== 'withdraw' || mainBalance === null) return null;
        return (
            <section aria-label={localize('Main wallet balance')} className='payments-dcash__section'>
                <div className='payments-dcash__section-head'>
                    <h3>
                        <Wallet aria-hidden='true' size={17} />
                        {localize('Main wallet balance')}
                    </h3>
                    <button
                        aria-label={localize('Refresh balance')}
                        className='payments-dcash__refresh'
                        type='button'
                        onClick={loadBalance}
                    >
                        <RefreshCw aria-hidden='true' size={14} />
                    </button>
                </div>
                <p className='payments-dcash__balance-value'>
                    {mainBalance} USD
                    {isRefreshingBalance ? <span> {localize('Refreshing...')}</span> : null}
                </p>
                <p className='payments-dcash__rail-note'>
                    {localize('Withdrawals are requested in USD and paid out in the market’s local currency.')}
                </p>
            </section>
        );
    };

    const renderHowItWorksCard = () => (
        <section aria-label={localize('How Mobile Services works')} className='payments-dcash__section'>
            <div className='payments-dcash__section-head'>
                <h3>
                    <Info aria-hidden='true' size={17} />
                    {localize('How it works')}
                </h3>
            </div>
            <ol className='payments-dcash__steps-list'>
                <li>
                    <Link2 aria-hidden='true' size={15} />
                    <span>{localize('Connect your Deriv account once — the authorization is managed by Deriv.')}</span>
                </li>
                <li>
                    <Smartphone aria-hidden='true' size={15} />
                    <span>
                        {dcashMode === 'deposit'
                            ? localize(
                                  'Pick your market, confirm the mobile money push, and the funds land in your Deriv wallet.'
                              )
                            : localize(
                                  'Request the code, confirm it, and the payout leaves for your phone in local currency.'
                              )}
                    </span>
                </li>
                <li>
                    <ShieldCheck aria-hidden='true' size={15} />
                    <span>{localize('Every transaction is tracked live by reference until it completes.')}</span>
                </li>
            </ol>
        </section>
    );

    const renderDepositForm = () => {
        if (activeDepositTx) {
            return (
                <>
                    {checkout?.checkoutUrl && renderCheckout()}
                    <DcashTransactionView
                        error={viewError}
                        isChecking={isCheckingStatus}
                        isResending={false}
                        isSubmittingOtp={isSubmittingOtp}
                        onCheckStatus={checkTransactionStatus}
                        onNewTransaction={() => {
                            setActiveDepositTx(null);
                            setCheckout(null);
                            setViewError('');
                        }}
                        onResend={() => undefined}
                        onSubmitOtp={submitDepositOtp}
                        transport={transport}
                        transaction={activeDepositTx}
                    />
                </>
            );
        }

        const isKenya = !depositCorridor || depositCorridor.country === 'KE';
        const showCrypto = isKenya;
        const operators = depositCorridor?.operators || [];
        const requiresOperator = Boolean(depositCorridor?.requiresOperator) && operators.length > 1;

        return (
            <div className='payments-dcash__form'>
                {showCrypto && (
                    <div
                        className='payments-dcash__channels'
                        role='radiogroup'
                        aria-label={localize('Deposit channel')}
                    >
                        <button
                            aria-checked={depositChannel === 'mobile'}
                            className={depositChannel === 'mobile' ? 'payments-dcash__channel--active' : ''}
                            role='radio'
                            type='button'
                            onClick={() => setDepositChannel('mobile')}
                        >
                            <Smartphone aria-hidden='true' size={18} />
                            {localize('Mobile money')}
                        </button>
                        <button
                            aria-checked={depositChannel === 'crypto'}
                            className={depositChannel === 'crypto' ? 'payments-dcash__channel--active' : ''}
                            role='radio'
                            type='button'
                            onClick={() => setDepositChannel('crypto')}
                        >
                            <Coins aria-hidden='true' size={18} />
                            {localize('Crypto (USDT)')}
                        </button>
                    </div>
                )}

                {depositChannel === 'mobile' ? (
                    <>
                        {requiresOperator && (
                            <div>
                                <label className='payments-dcash__label' htmlFor='dcash-deposit-operator'>
                                    {localize('Mobile network')}
                                </label>
                                <select
                                    className='payments-input'
                                    id='dcash-deposit-operator'
                                    value={depositOperator}
                                    onChange={event => setDepositOperator(event.target.value)}
                                >
                                    {operators.map(operator => (
                                        <option key={operator.code} value={operator.code}>
                                            {operator.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                        <div>
                            <label className='payments-dcash__label' htmlFor='dcash-deposit-phone'>
                                {localize('Mobile money number')}
                            </label>
                            <input
                                className='payments-input'
                                id='dcash-deposit-phone'
                                inputMode='tel'
                                placeholder={`${depositCorridor?.name || ''} number`.trim()}
                                value={depositPhone}
                                onChange={event => {
                                    setDepositPhone(event.target.value);
                                    setDepositFormError('');
                                }}
                            />
                        </div>
                    </>
                ) : null}

                <div>
                    <label className='payments-dcash__label' htmlFor='dcash-deposit-amount'>
                        {depositChannel === 'mobile'
                            ? `${localize('Amount')} (${depositRates?.currency || depositCorridor?.currency || ''})`
                            : localize('Amount (KES)')}
                    </label>
                    <input
                        className='payments-input'
                        id='dcash-deposit-amount'
                        inputMode='numeric'
                        placeholder={localize('Whole amount, no decimals')}
                        value={depositAmount}
                        onChange={event => {
                            setDepositAmount(event.target.value);
                            setDepositFormError('');
                        }}
                    />
                    {getDcashEstimatedUsd(depositAmount, depositRates) && (
                        <p className='payments-dcash__estimate'>
                            ≈ {getDcashEstimatedUsd(depositAmount, depositRates)} USD{' '}
                            {localize('credited to your Deriv wallet')}
                        </p>
                    )}
                </div>

                {depositUnavailable && (
                    <div className='payments-note'>
                        <Info aria-hidden='true' size={18} />
                        <span>
                            {localize(
                                'Deposits are temporarily unavailable for this market. Please check again later.'
                            )}
                        </span>
                    </div>
                )}

                {depositFormError && (
                    <p className='payments-field-error' role='alert'>
                        {depositFormError}
                    </p>
                )}

                <button
                    className='payments-primary-button'
                    disabled={
                        isDepositing ||
                        depositUnavailable ||
                        !depositAmount.trim() ||
                        (depositChannel === 'mobile' && !depositPhone.trim())
                    }
                    type='button'
                    onClick={depositChannel === 'mobile' ? submitMobileDeposit : submitCryptoDeposit}
                >
                    {isDepositing
                        ? localize('Starting...')
                        : depositChannel === 'mobile'
                          ? localize('Deposit to my Deriv wallet')
                          : localize('Open crypto checkout')}
                </button>
                <small className='payments-dcash__footnote'>
                    {depositChannel === 'mobile'
                        ? localize(
                              'You will confirm the payment on your phone. The deposit appears in your Deriv wallet once the payment and the wallet transfer are both confirmed.'
                          )
                        : localize(
                              'A secure provider checkout opens in a new tab. Keep this page open — it tracks the same transaction until the funds reach your Deriv wallet.'
                          )}
                </small>
            </div>
        );
    };

    const renderCheckout = () => {
        if (!checkout?.checkoutUrl) return null;
        return (
            <div className='payments-dcash__checkout'>
                <h4>{localize('Crypto checkout ready')}</h4>
                <div>
                    <span>{localize('Amount due')}</span>
                    <strong>
                        {checkout.amountDue} {checkout.currencyCode}
                    </strong>
                </div>
                {checkout.invoiceNumber && (
                    <div>
                        <span>{localize('Invoice')}</span>
                        <strong>{checkout.invoiceNumber}</strong>
                    </div>
                )}
                {checkout.expiresAt && (
                    <div>
                        <span>{localize('Expires')}</span>
                        <strong>{new Date(checkout.expiresAt).toLocaleString()}</strong>
                    </div>
                )}
                <button className='payments-primary-button' type='button' onClick={openCheckout}>
                    {localize('Open secure checkout')}
                </button>
                <small className='payments-dcash__footnote'>
                    {localize(
                        'Pay the exact amount shown before the checkout expires. This screen keeps tracking the deposit until it completes.'
                    )}
                </small>
            </div>
        );
    };

    const renderWithdrawForm = () => {
        const operators = withdrawCorridor?.operators || [];
        const requiresOperator = Boolean(withdrawCorridor?.requiresOperator) && operators.length > 1;

        return (
            <div className='payments-dcash__form'>
                {requiresOperator && (
                    <div>
                        <label className='payments-dcash__label' htmlFor='dcash-withdraw-operator'>
                            {localize('Mobile network')}
                        </label>
                        <select
                            className='payments-input'
                            id='dcash-withdraw-operator'
                            value={withdrawOperator}
                            onChange={event => setWithdrawOperator(event.target.value)}
                        >
                            {operators.map(operator => (
                                <option key={operator.code} value={operator.code}>
                                    {operator.name}
                                </option>
                            ))}
                        </select>
                    </div>
                )}

                <div>
                    <label className='payments-dcash__label' htmlFor='dcash-withdraw-phone'>
                        {localize('Payout number')}
                    </label>
                    <input
                        className='payments-input'
                        id='dcash-withdraw-phone'
                        inputMode='tel'
                        placeholder={`${withdrawCorridor?.name || ''} number`.trim()}
                        value={withdrawPhone}
                        onChange={event => {
                            setWithdrawPhone(event.target.value);
                            setWithdrawFormError('');
                        }}
                    />
                </div>

                <div>
                    <label className='payments-dcash__label' htmlFor='dcash-withdraw-amount'>
                        {localize('Amount (USD)')}
                    </label>
                    <input
                        className='payments-input'
                        id='dcash-withdraw-amount'
                        inputMode='decimal'
                        placeholder={localize('e.g. 10 or 10.50')}
                        value={withdrawAmount}
                        onChange={event => {
                            setWithdrawAmount(event.target.value);
                            setWithdrawFormError('');
                        }}
                    />
                    {getDcashEstimatedLocal(withdrawAmount, withdrawRates) && (
                        <p className='payments-dcash__estimate'>
                            ≈ {getDcashEstimatedLocal(withdrawAmount, withdrawRates)} {localize('to your phone')}
                        </p>
                    )}
                </div>

                {withdrawFormError && (
                    <p className='payments-field-error' role='alert'>
                        {withdrawFormError}
                    </p>
                )}

                <button
                    className='payments-primary-button'
                    disabled={isRequestingCode || !withdrawAmount.trim() || !withdrawPhone.trim()}
                    type='button'
                    onClick={requestWithdrawalCode}
                >
                    {isRequestingCode ? localize('Requesting...') : localize('Request verification code')}
                </button>
                <small className='payments-dcash__footnote'>
                    {localize(
                        'Deriv sends a 6-digit code to your registered Deriv contact. Confirm the payout number carefully — most markets cannot check the recipient name before the money is sent.'
                    )}
                </small>
            </div>
        );
    };

    const renderWithdrawCodeStep = () => {
        if (!withdrawTx || !withdrawCodeStage) return null;
        return (
            <div className='payments-dcash__code-step'>
                <div className='payments-dcash__summary'>
                    <div>
                        <span>{localize('Withdrawal')}</span>
                        <strong>{getDcashTransactionAmountLabel(withdrawTx) || `${withdrawAmount || ''} USD`}</strong>
                    </div>
                    <div>
                        <span>{localize('Payout number')}</span>
                        <strong>{withdrawPhone}</strong>
                    </div>
                </div>
                <p>
                    {getDcashStatusLabel(withdrawTx)} — {localize('enter the 6-digit code Deriv sent to finish it.')}
                </p>
                <input
                    aria-label={localize('Withdrawal verification code')}
                    className='payments-input'
                    inputMode='numeric'
                    maxLength={6}
                    placeholder={localize('6-digit code')}
                    value={withdrawCode}
                    onChange={event => {
                        setWithdrawCode(event.target.value.replace(/\D/g, '').slice(0, 6));
                        setWithdrawFormError('');
                    }}
                />
                {withdrawFormError && (
                    <p className='payments-field-error' role='alert'>
                        {withdrawFormError}
                    </p>
                )}
                <button
                    className='payments-primary-button'
                    disabled={isCompletingWithdrawal || withdrawCode.length !== 6}
                    type='button'
                    onClick={completeWithdrawal}
                >
                    {isCompletingWithdrawal ? localize('Submitting...') : localize('Complete withdrawal')}
                </button>
                <button
                    className='payments-secondary-button'
                    disabled={isResending}
                    type='button'
                    onClick={resendWithdrawalCode}
                >
                    {isResending ? localize('Sending...') : localize('Resend code')}
                </button>
                <button
                    className='payments-secondary-button'
                    type='button'
                    onClick={() => {
                        setWithdrawTx(null);
                        setWithdrawCode('');
                    }}
                >
                    {localize('Back to withdrawal form')}
                </button>
                <small className='payments-dcash__footnote'>
                    {localize(
                        'The code applies only to this withdrawal and stays valid for it — find it again under Recent transactions. Only start a new withdrawal once this one fails.'
                    )}
                </small>
            </div>
        );
    };

    const renderHistory = () => (
        <section
            aria-label={localize('Recent transactions')}
            className='payments-dcash__section payments-dcash__history'
        >
            <div className='payments-dcash__section-head'>
                <h3>
                    <History aria-hidden='true' size={18} />
                    {localize('Recent transactions')}
                </h3>
                <button
                    className='payments-dcash__refresh'
                    aria-label={localize('Refresh transactions')}
                    disabled={isHistoryLoading || !connected}
                    type='button'
                    onClick={loadHistory}
                >
                    <RefreshCw aria-hidden='true' size={16} />
                </button>
            </div>
            {isHistoryLoading ? (
                <div className='payments-empty'>{localize('Loading transactions...')}</div>
            ) : history.length ? (
                <ul className='payments-dcash__history-list'>
                    {history.map(transaction => {
                        const isPending = !isDcashTransactionTerminal(transaction);
                        const pendingEntry = pendingList.find(item => item.transactionId === transaction.id);
                        return (
                            <li key={transaction.id}>
                                <div>
                                    <strong>
                                        {transaction.type === 'WITHDRAWAL'
                                            ? localize('Withdrawal')
                                            : localize('Deposit')}
                                    </strong>
                                    <span>{getDcashStatusLabel(transaction)}</span>
                                </div>
                                <div>
                                    <span>{new Date(transaction.createdAt || '').toLocaleString()}</span>
                                    {isPending && (
                                        <button
                                            className='payments-secondary-button'
                                            type='button'
                                            onClick={() =>
                                                trackPendingTransaction(
                                                    pendingEntry || {
                                                        createdAt: 0,
                                                        transactionId: transaction.id,
                                                        type:
                                                            transaction.type === 'WITHDRAWAL'
                                                                ? 'WITHDRAWAL'
                                                                : 'DEPOSIT',
                                                        updatedAt: 0,
                                                    }
                                                )
                                            }
                                        >
                                            {localize('Track')}
                                        </button>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <div className='payments-empty'>{localize('No D-Cash transactions yet.')}</div>
            )}
        </section>
    );

    return (
        <div className='payments-dcash' data-testid='dcash-panel'>
            <div className='payments-dcash__header'>
                <div className='payments-dcash__title'>
                    <h2>{localize('Mobile Services — D-Cash')}</h2>
                    <p>
                        {localize(
                            'Mobile money deposits straight into your Deriv wallet and withdrawals paid out to your phone.'
                        )}
                    </p>
                </div>
                {connected && (
                    <div className='payments-dcash__header-actions'>
                        <span className='payments-dcash__chip'>
                            <ShieldCheck aria-hidden='true' size={14} />
                            {localize('Connected')}
                        </span>
                        <button
                            className='payments-secondary-button'
                            disabled={isDisconnecting}
                            type='button'
                            onClick={disconnectConnection}
                        >
                            <LogOut aria-hidden='true' size={16} />
                            {isDisconnecting ? localize('Disconnecting...') : localize('Disconnect')}
                        </button>
                    </div>
                )}
            </div>

            {renderConnectionArea()}

            {panelStatus && (
                <div className={`payments-status payments-status--${panelStatus.tone}`}>
                    <span>{panelStatus.text}</span>
                </div>
            )}

            {connected &&
                configured &&
                !reconnectRequired &&
                (isCorridorsLoading || !corridors.length ? (
                    // Without the provider's corridor list there is no honest
                    // market to submit against — never fall back to a default
                    // country silently. The retry control keeps a transient
                    // failure actionable instead of a dead end.
                    <div className='payments-note payments-dcash__markets-note'>
                        <Info aria-hidden='true' size={18} />
                        <span>
                            {isCorridorsLoading
                                ? localize('Loading the available markets...')
                                : localize(
                                      'The supported markets are temporarily unavailable. Please check again later.'
                                  )}
                        </span>
                        {!isCorridorsLoading && (
                            <button
                                className='payments-secondary-button payments-dcash__markets-retry'
                                type='button'
                                onClick={() => loadCorridors()}
                            >
                                {localize('Retry')}
                            </button>
                        )}
                    </div>
                ) : (
                    <div className='payments-dcash__workspace'>
                        <div className='payments-dcash__main'>
                            {renderMarketPicker()}

                            <div
                                className='payments-mode-tabs'
                                role='tablist'
                                aria-label={localize('Mobile Services action')}
                            >
                                <button
                                    aria-controls='dcash-panel-deposit'
                                    aria-selected={dcashMode === 'deposit'}
                                    className={dcashMode === 'deposit' ? 'payments-mode-tabs__active' : ''}
                                    id='dcash-tab-deposit'
                                    role='tab'
                                    type='button'
                                    onClick={() => setDcashMode('deposit')}
                                >
                                    <Smartphone aria-hidden='true' size={18} />
                                    {localize('Deposit')}
                                </button>
                                <button
                                    aria-controls='dcash-panel-withdraw'
                                    aria-selected={dcashMode === 'withdraw'}
                                    className={dcashMode === 'withdraw' ? 'payments-mode-tabs__active' : ''}
                                    id='dcash-tab-withdraw'
                                    role='tab'
                                    type='button'
                                    onClick={() => setDcashMode('withdraw')}
                                >
                                    <Coins aria-hidden='true' size={18} />
                                    {localize('Withdraw')}
                                </button>
                            </div>

                            {dcashMode === 'deposit' ? (
                                <div
                                    aria-labelledby='dcash-tab-deposit'
                                    id='dcash-panel-deposit'
                                    role='tabpanel'
                                    className='payments-dcash__panel'
                                >
                                    {renderDepositForm()}
                                </div>
                            ) : (
                                <div
                                    aria-labelledby='dcash-tab-withdraw'
                                    id='dcash-panel-withdraw'
                                    role='tabpanel'
                                    className='payments-dcash__panel'
                                >
                                    {withdrawTx && !withdrawCodeStage ? (
                                        <DcashTransactionView
                                            error={viewError}
                                            isChecking={isCheckingStatus}
                                            isResending={isResending}
                                            isSubmittingOtp={false}
                                            onCheckStatus={checkTransactionStatus}
                                            onNewTransaction={() => {
                                                setWithdrawTx(null);
                                                setWithdrawCode('');
                                                setViewError('');
                                            }}
                                            onResend={resendWithdrawalCode}
                                            onSubmitOtp={() => undefined}
                                            transport={transport}
                                            transaction={withdrawTx}
                                        />
                                    ) : (
                                        <>
                                            {renderWithdrawForm()}
                                            {renderWithdrawCodeStep()}
                                        </>
                                    )}
                                </div>
                            )}
                        </div>

                        <aside className='payments-dcash__rail' aria-label={localize('Mobile Services details')}>
                            {renderRatesCard()}
                            {renderBalanceCard()}
                            {renderHowItWorksCard()}
                            {renderHistory()}
                        </aside>
                    </div>
                ))}
        </div>
    );
};

export default DcashPanel;
