import React, { useEffect, useMemo, useState } from 'react';
import {
    BadgeDollarSign,
    Camera,
    CheckCircle2,
    Copy,
    Download,
    Info,
    Mail,
    RefreshCw,
    Search,
    ShieldCheck,
    WalletCards,
} from 'lucide-react';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { useStore } from '@/hooks/useStore';
import { generateDerivOAuthUrl, getOAuthScopes } from '@/utils/deriv-oauth';
import {
    fetchPaymentAgentDetails,
    fetchPaymentAgents,
    fetchPaymentAgentClientSettings,
    fetchPaymentAgentStatistics,
    fetchWithdrawalStatus,
    getActivePaymentAccount,
    getAgentAmountBounds,
    PaymentAgentApiError,
    requestWithdrawalVerificationCode,
    submitPaymentAgentWithdrawal,
    TPaymentAccount,
    TPaymentAgent,
    TPaymentAgentStatistics,
    validatePaymentAmount,
} from '@/utils/payment-agents';
import { localize } from '@deriv-com/translations';
import './payments.scss';

type TOperationStatus = {
    tone: 'error' | 'info' | 'success';
    text: string;
};

type TWithdrawalReceipt = {
    requestId: string;
    status?: string;
    transactionId?: string;
};

const getErrorMessage = (error: unknown) => {
    if (error instanceof PaymentAgentApiError) {
        if (error.status === 401 || error.status === 403) {
            return localize('Your Deriv login needs payment permission. Please log out and log in again.');
        }
        return error.message;
    }

    return localize('We could not complete the request. Please try again.');
};

const getAgentName = (agent: TPaymentAgent) => agent.name || agent.summary || `Agent ${agent.id}`;

const Payments = () => {
    const { client } = useStore();
    const [account, setAccount] = useState<TPaymentAccount | null>(null);
    const [agents, setAgents] = useState<TPaymentAgent[]>([]);
    const [statistics, setStatistics] = useState<TPaymentAgentStatistics | null>(null);
    const [selectedAgentId, setSelectedAgentId] = useState<string>('');
    const [selectedAgentDetails, setSelectedAgentDetails] = useState<TPaymentAgent | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshingAgent, setIsRefreshingAgent] = useState(false);
    const [status, setStatus] = useState<TOperationStatus | null>(null);
    const [withdrawAmount, setWithdrawAmount] = useState('');
    const [withdrawCode, setWithdrawCode] = useState('');
    const [withdrawReceipt, setWithdrawReceipt] = useState<TWithdrawalReceipt | null>(null);
    const [isRequestingCode, setIsRequestingCode] = useState(false);
    const [isSubmittingWithdrawal, setIsSubmittingWithdrawal] = useState(false);
    const [isCheckingWithdrawal, setIsCheckingWithdrawal] = useState(false);
    const [needsPaymentReconnect, setNeedsPaymentReconnect] = useState(false);
    const [hasRequestedWithdrawCode, setHasRequestedWithdrawCode] = useState(false);

    const activeAgent = useMemo(
        () => agents.find(agent => `${agent.id}` === selectedAgentId) || selectedAgentDetails,
        [agents, selectedAgentDetails, selectedAgentId]
    );

    const filteredAgents = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        if (!term) return agents;

        return agents.filter(agent =>
            [agent.name, agent.summary, agent.email, ...(agent.payment_methods || [])]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .includes(term)
        );
    }, [agents, searchTerm]);

    const agentBounds = getAgentAmountBounds(activeAgent);

    const refreshAgents = async () => {
        const activeAccount = getActivePaymentAccount();
        setAccount(activeAccount);

        if (!activeAccount?.token) {
            setAgents([]);
            setStatus({
                tone: 'info',
                text: localize('Log in with your Deriv account to view payment agents.'),
            });
            setIsLoading(false);
            return;
        }

        if (activeAccount.isVirtual) {
            setAgents([]);
            setStatus({
                tone: 'error',
                text: localize('Payment agent deposits and withdrawals are available for real accounts only.'),
            });
            setIsLoading(false);
            return;
        }

        setIsLoading(true);
        setStatus(null);
        setNeedsPaymentReconnect(false);
        try {
            await fetchPaymentAgentClientSettings(activeAccount.token);
            const stats = await fetchPaymentAgentStatistics(activeAccount.token).catch(() => null);
            const agentList = await fetchPaymentAgents(activeAccount, stats);
            setAgents(agentList);
            setStatistics(stats);
            setSelectedAgentId(current => (current && agentList.some(agent => `${agent.id}` === current) ? current : `${agentList[0]?.id || ''}`));
            if (!agentList.length) {
                setStatus({
                    tone: 'info',
                    text: localize(
                        'No payment agents are available for this currency right now. Try another real account currency or check again later.'
                    ),
                });
            }
        } catch (error) {
            setAgents([]);
            setNeedsPaymentReconnect(error instanceof PaymentAgentApiError && [401, 403].includes(error.status));
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsLoading(false);
        }
    };

    const reconnectWithPaymentPermission = async () => {
        const oauthUrl = await generateDerivOAuthUrl(getOAuthScopes());
        window.location.assign(oauthUrl);
    };

    useEffect(() => {
        refreshAgents();
    }, [client.loginid, client.currency]);

    useEffect(() => {
        if (!account?.token || !selectedAgentId) {
            setSelectedAgentDetails(null);
            return;
        }

        let isMounted = true;
        setIsRefreshingAgent(true);
        fetchPaymentAgentDetails(selectedAgentId, account.token)
            .then(details => {
                if (isMounted) setSelectedAgentDetails(details);
            })
            .catch(() => {
                if (isMounted) setSelectedAgentDetails(null);
            })
            .finally(() => {
                if (isMounted) setIsRefreshingAgent(false);
            });

        return () => {
            isMounted = false;
        };
    }, [account?.token, selectedAgentId]);

    const copyAccountId = async () => {
        if (!account?.loginid) return;
        try {
            await navigator.clipboard.writeText(account.loginid);
            botNotification(localize('Account number copied.'), undefined, { type: 'success' });
        } catch {
            setStatus({ tone: 'info', text: localize('Copy is blocked by the browser. Please copy it manually.') });
        }
    };

    const requestCode = async () => {
        if (!account || !activeAgent) return;
        const amountError = validatePaymentAmount(withdrawAmount, activeAgent);
        if (amountError) {
            setStatus({ tone: 'error', text: amountError });
            return;
        }

        setIsRequestingCode(true);
        setStatus(null);
        setWithdrawReceipt(null);
        try {
            await requestWithdrawalVerificationCode(account, activeAgent.id, withdrawAmount);
            setHasRequestedWithdrawCode(true);
            setStatus({
                tone: 'success',
                text: localize('Verification code sent by Deriv. Enter the 6-digit code to confirm your withdrawal.'),
            });
        } catch (error) {
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsRequestingCode(false);
        }
    };

    const submitWithdrawal = async () => {
        if (!account || !activeAgent) return;
        const amountError = validatePaymentAmount(withdrawAmount, activeAgent);
        if (amountError) {
            setStatus({ tone: 'error', text: amountError });
            return;
        }

        if (!/^\d{6}$/.test(withdrawCode.trim())) {
            setStatus({ tone: 'error', text: localize('Enter the 6-digit verification code from Deriv.') });
            return;
        }

        setIsSubmittingWithdrawal(true);
        setStatus(null);
        try {
            const response = await submitPaymentAgentWithdrawal(
                account,
                activeAgent.id,
                withdrawAmount,
                withdrawCode.trim(),
                'Payment agent withdrawal'
            );
            setWithdrawReceipt({
                requestId: response.request_id || '',
                status: response.status,
                transactionId: response.transaction_id,
            });
            setStatus({
                tone: 'success',
                text: response.transaction_id
                    ? `${localize('Withdrawal submitted. Transaction ID')}: ${response.transaction_id}`
                    : localize('Withdrawal submitted. Your receipt is ready below.'),
            });
        } catch (error) {
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsSubmittingWithdrawal(false);
        }
    };

    const checkWithdrawal = async () => {
        if (!account || !withdrawReceipt?.requestId) return;
        setIsCheckingWithdrawal(true);
        setStatus(null);
        try {
            const response = await fetchWithdrawalStatus(account, withdrawReceipt.requestId);
            setWithdrawReceipt(current =>
                current
                    ? {
                          ...current,
                          status: response.status,
                          transactionId: response.transaction_id || current.transactionId,
                      }
                    : current
            );
            setStatus({
                tone: 'info',
                text: `${localize('Withdrawal status')}: ${response.status || localize('Pending')}${
                    response.transaction_id ? ` (${response.transaction_id})` : ''
                }`,
            });
        } catch (error) {
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsCheckingWithdrawal(false);
        }
    };

    const downloadWithdrawalScreenshot = () => {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        if (!context) return;

        const rows = [
            ['Account', account?.loginid || 'Not available'],
            ['Agent', activeAgent ? getAgentName(activeAgent) : 'Not selected'],
            ['Amount', `${withdrawAmount || '0'} ${account?.currency || ''}`.trim()],
            ['Request ID', withdrawReceipt?.requestId || 'Pending'],
            ['Status', withdrawReceipt?.status || 'Submitted'],
            ['Generated', new Date().toLocaleString()],
        ];

        canvas.width = 960;
        canvas.height = 560;
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#101722';
        context.fillRect(0, 0, canvas.width, 120);
        context.fillStyle = '#ffffff';
        context.font = '700 34px Arial';
        context.fillText('SMART TRADERS', 48, 52);
        context.font = '600 22px Arial';
        context.fillText('Withdrawal Screenshot', 48, 88);
        context.fillStyle = '#111722';
        context.font = '700 24px Arial';
        context.fillText('Payment Agent Withdrawal', 48, 170);
        context.font = '16px Arial';
        context.fillStyle = '#687385';
        context.fillText('Use this screenshot as your in-app withdrawal reference.', 48, 198);

        rows.forEach(([label, value], index) => {
            const top = 245 + index * 52;
            context.fillStyle = '#f8fbff';
            context.fillRect(48, top - 28, 864, 42);
            context.fillStyle = '#687385';
            context.font = '700 15px Arial';
            context.fillText(label, 70, top);
            context.fillStyle = '#111722';
            context.font = '700 16px Arial';
            context.fillText(value, 260, top);
        });

        const link = document.createElement('a');
        link.href = canvas.toDataURL('image/png');
        link.download = `smart-traders-withdrawal-${account?.loginid || 'account'}-${Date.now()}.png`;
        link.click();
    };

    const renderAgentList = () => (
        <div className='payments-agent-browser'>
            <div className='payments-agent-browser__header'>
                <div>
                    <h2>{localize('Payment Agents')}</h2>
                    <p>{localize('Available Deriv payment agents for your account country and currency.')}</p>
                </div>
                <Search size={20} />
            </div>
            <input
                className='payments-input'
                type='search'
                value={searchTerm}
                placeholder={localize('Search by name, method, or email')}
                onChange={event => setSearchTerm(event.target.value)}
            />
            {isLoading ? (
                <div className='payments-empty'>{localize('Loading payment agents...')}</div>
            ) : (
                <div className='payments-agent-list'>
                    {filteredAgents.map(agent => (
                        <button
                            className={`payments-agent-card${
                                `${agent.id}` === selectedAgentId ? ' payments-agent-card--active' : ''
                            }`}
                            key={agent.id}
                            type='button'
                            onClick={() => setSelectedAgentId(`${agent.id}`)}
                        >
                            <strong>{getAgentName(agent)}</strong>
                            <span>{(agent.payment_methods || []).join(', ') || localize('Local payment methods')}</span>
                        </button>
                    ))}
                    {!filteredAgents.length && <div className='payments-empty'>{localize('No matching agents found.')}</div>}
                </div>
            )}
        </div>
    );

    const renderAgentDetails = () => (
        <div className='payments-agent-details'>
            <div className='payments-panel__header'>
                <div>
                    <h2>{activeAgent ? getAgentName(activeAgent) : localize('Agent details')}</h2>
                    <p>{isRefreshingAgent ? localize('Refreshing details...') : localize('Confirm the agent details before continuing.')}</p>
                </div>
                <BadgeDollarSign size={22} />
            </div>
            {activeAgent ? (
                <div className='payments-details'>
                    <div>
                        <span>{localize('Limits')}</span>
                        <strong>
                            {agentBounds.min || agentBounds.max
                                ? `${agentBounds.min || 0} - ${agentBounds.max || localize('No max')} ${account?.currency || ''}`
                                : localize('Not provided')}
                        </strong>
                    </div>
                    <div>
                        <span>{localize('Email')}</span>
                        <strong>{activeAgent.email || localize('Not provided')}</strong>
                    </div>
                    <div>
                        <span>{localize('Phone')}</span>
                        <strong>{(activeAgent.phone_numbers || []).join(', ') || localize('Not provided')}</strong>
                    </div>
                    <div>
                        <span>{localize('Methods')}</span>
                        <strong>{(activeAgent.payment_methods || []).join(', ') || localize('Local transfer')}</strong>
                    </div>
                    {activeAgent.further_information && <p className='payments-details__note'>{activeAgent.further_information}</p>}
                </div>
            ) : (
                <div className='payments-empty'>{localize('Select a payment agent to continue.')}</div>
            )}
        </div>
    );

    return (
        <section className='payments-page' aria-label={localize('Payments')}>
            <div className='payments-shell'>
                <div className='payments-hero'>
                    <div>
                        <span className='payments-hero__badge'>
                            <ShieldCheck size={16} />
                            {localize('Deriv Payment Agents')}
                        </span>
                        <h1>{localize('Deposit and Withdraw')}</h1>
                        <p>{localize('Choose Deposit or Withdraw, select a payment agent, and complete the action from one clean workspace.')}</p>
                    </div>
                    <div className='payments-hero__account'>
                        <span>{localize('Active account')}</span>
                        <strong>{account?.loginid || localize('Not logged in')}</strong>
                        <small>{`${account?.currency || client.currency || 'USD'} ${account?.country ? `- ${account.country.toUpperCase()}` : ''}`}</small>
                        <button type='button' onClick={refreshAgents}>
                            <RefreshCw size={16} />
                            {localize('Refresh')}
                        </button>
                    </div>
                </div>

                <input
                    className='payments-mode-input'
                    defaultChecked
                    id='payments-mode-deposit'
                    name='payments-mode'
                    type='radio'
                />
                <input
                    className='payments-mode-input'
                    id='payments-mode-withdraw'
                    name='payments-mode'
                    type='radio'
                />
                <div className='payments-mode-tabs' role='tablist' aria-label={localize('Payment action')}>
                    <label htmlFor='payments-mode-deposit' role='tab'>
                        <WalletCards size={18} />
                        {localize('Deposit')}
                    </label>
                    <label htmlFor='payments-mode-withdraw' role='tab'>
                        <CheckCircle2 size={18} />
                        {localize('Withdraw')}
                    </label>
                </div>

                {status && (
                    <div className={`payments-status payments-status--${status.tone}`}>
                        <span>{status.text}</span>
                        {needsPaymentReconnect && (
                            <button type='button' onClick={reconnectWithPaymentPermission}>
                                {localize('Reconnect with payment permission')}
                            </button>
                        )}
                    </div>
                )}

                <div className='payments-mode-content payments-mode-content--deposit'>
                    <div className='payments-flow-card payments-flow-card--deposit'>
                        <div className='payments-flow-main'>
                            {renderAgentList()}
                            {renderAgentDetails()}
                        </div>
                        <aside className='payments-action-panel'>
                            <div className='payments-panel__header'>
                                <div>
                                    <h2>{localize('Deposit')}</h2>
                                    <p>{localize('Give your account number to the selected agent.')}</p>
                                </div>
                                <WalletCards size={22} />
                            </div>
                            <div className='payments-account-copy'>
                                <span>{localize('Your account number')}</span>
                                <strong>{account?.loginid || localize('Not available')}</strong>
                                <button type='button' onClick={copyAccountId} disabled={!account?.loginid}>
                                    <Copy size={16} />
                                    {localize('Copy')}
                                </button>
                            </div>
                            <div className='payments-note'>
                                <Info size={18} />
                                <span>
                                    {localize(
                                        'Contact the selected agent, agree on the local payment method, and share your account number. Deposits are completed by approved payment-agent accounts.'
                                    )}
                                </span>
                            </div>
                        </aside>
                    </div>
                </div>

                <div className='payments-mode-content payments-mode-content--withdraw'>
                    <div className='payments-flow-card payments-flow-card--withdraw'>
                        <div className='payments-flow-main'>
                            {renderAgentList()}
                            {renderAgentDetails()}
                        </div>
                        <aside className='payments-action-panel'>
                            <div className='payments-panel__header'>
                                <div>
                                    <h2>{localize('Withdraw')}</h2>
                                    <p>{localize('Choose an agent, enter the amount, verify, and confirm.')}</p>
                                </div>
                                <Mail size={22} />
                            </div>
                            <div className='payments-withdraw-steps' aria-label={localize('Withdrawal steps')}>
                                <span className='payments-withdraw-steps__item payments-withdraw-steps__item--active'>
                                    {localize('1. Amount')}
                                </span>
                                <span
                                    className={`payments-withdraw-steps__item${
                                        hasRequestedWithdrawCode ? ' payments-withdraw-steps__item--active' : ''
                                    }`}
                                >
                                    {localize('2. Code')}
                                </span>
                                <span
                                    className={`payments-withdraw-steps__item${
                                        withdrawReceipt ? ' payments-withdraw-steps__item--active' : ''
                                    }`}
                                >
                                    {localize('3. Done')}
                                </span>
                            </div>
                            <div className='payments-selected-agent'>
                                <span>{localize('Selected agent')}</span>
                                <strong>{activeAgent ? getAgentName(activeAgent) : localize('Choose an agent')}</strong>
                                {agentBounds.min || agentBounds.max ? (
                                    <small>
                                        {localize('Limits')}: {agentBounds.min || 0} - {agentBounds.max || localize('No max')}{' '}
                                        {account?.currency || ''}
                                    </small>
                                ) : null}
                            </div>
                            <input
                                className='payments-input'
                                inputMode='decimal'
                                value={withdrawAmount}
                                placeholder={`${localize('Amount')} ${account?.currency || ''}`.trim()}
                                onChange={event => {
                                    setWithdrawAmount(event.target.value);
                                    setHasRequestedWithdrawCode(false);
                                    setWithdrawReceipt(null);
                                }}
                            />
                            <button
                                className='payments-secondary-button'
                                type='button'
                                disabled={!account || !activeAgent || isRequestingCode}
                                onClick={requestCode}
                            >
                                {isRequestingCode ? localize('Requesting...') : localize('Request verification code')}
                            </button>
                            <input
                                className='payments-input'
                                inputMode='numeric'
                                maxLength={6}
                                value={withdrawCode}
                                placeholder={localize('6-digit verification code')}
                                onChange={event => setWithdrawCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                            />
                            <button
                                className='payments-primary-button'
                                type='button'
                                disabled={!account || !activeAgent || !hasRequestedWithdrawCode || isSubmittingWithdrawal}
                                onClick={submitWithdrawal}
                            >
                                {isSubmittingWithdrawal ? localize('Submitting...') : localize('Confirm withdrawal')}
                            </button>
                            {withdrawReceipt && (
                                <div className='payments-receipt'>
                                    <div>
                                        <span>{localize('Withdrawal receipt')}</span>
                                        <strong>
                                            {withdrawReceipt.transactionId
                                                ? `${localize('Transaction')}: ${withdrawReceipt.transactionId}`
                                                : withdrawReceipt.status || localize('Submitted')}
                                        </strong>
                                    </div>
                                    <button
                                        className='payments-secondary-button'
                                        type='button'
                                        disabled={!account || isCheckingWithdrawal}
                                        onClick={checkWithdrawal}
                                    >
                                        {isCheckingWithdrawal ? localize('Checking...') : localize('Check status')}
                                    </button>
                                    <button
                                        className='payments-screenshot-button'
                                        type='button'
                                        disabled={!account || !activeAgent || !withdrawAmount}
                                        onClick={downloadWithdrawalScreenshot}
                                    >
                                        <Camera size={16} />
                                        <Download size={16} />
                                        {localize('Download screenshot')}
                                    </button>
                                </div>
                            )}
                        </aside>
                    </div>
                </div>

                {statistics && (
                    <div className='payments-footer-note'>
                        {localize('Agent directory refreshed from Deriv. Available currencies and countries depend on Deriv availability.')}
                    </div>
                )}
            </div>
        </section>
    );
};

export default Payments;
