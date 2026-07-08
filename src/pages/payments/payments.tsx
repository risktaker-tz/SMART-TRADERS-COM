import React, { useEffect, useMemo, useState } from 'react';
import {
    BadgeDollarSign,
    CheckCircle2,
    Copy,
    Info,
    RefreshCw,
    Search,
    ShieldCheck,
    WalletCards,
} from 'lucide-react';
import { botNotification } from '@/components/bot-notification/bot-notification';
import { useStore } from '@/hooks/useStore';
import {
    fetchPaymentAgentDetails,
    fetchPaymentAgents,
    fetchPaymentAgentStatistics,
    fetchWithdrawalStatus,
    getActivePaymentAccount,
    getAgentAmountBounds,
    PaymentAgentApiError,
    requestWithdrawalVerificationCode,
    submitPaymentAgentTransfer,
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

const getErrorMessage = (error: unknown) => {
    if (error instanceof PaymentAgentApiError) {
        if (error.status === 401 || error.status === 403) {
            return localize('Your Deriv login needs Payments permission. Please log out and log in again.');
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
    const [withdrawNotes, setWithdrawNotes] = useState('');
    const [withdrawRequestId, setWithdrawRequestId] = useState('');
    const [isRequestingCode, setIsRequestingCode] = useState(false);
    const [isSubmittingWithdrawal, setIsSubmittingWithdrawal] = useState(false);
    const [isCheckingWithdrawal, setIsCheckingWithdrawal] = useState(false);
    const [transferNickname, setTransferNickname] = useState('');
    const [transferAmount, setTransferAmount] = useState('');
    const [transferNotes, setTransferNotes] = useState('');
    const [isSubmittingTransfer, setIsSubmittingTransfer] = useState(false);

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
        try {
            const [agentList, stats] = await Promise.all([
                fetchPaymentAgents(activeAccount),
                fetchPaymentAgentStatistics(activeAccount.token).catch(() => null),
            ]);
            setAgents(agentList);
            setStatistics(stats);
            setSelectedAgentId(current => current || `${agentList[0]?.id || ''}`);
            if (!agentList.length) {
                setStatus({
                    tone: 'info',
                    text: localize('No payment agents are available for this account country and currency yet.'),
                });
            }
        } catch (error) {
            setAgents([]);
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsLoading(false);
        }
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
        try {
            await requestWithdrawalVerificationCode(account, activeAgent.id, withdrawAmount);
            setStatus({
                tone: 'success',
                text: localize('Verification code requested. Check your Deriv registered email or phone.'),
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
                withdrawNotes.trim()
            );
            setWithdrawRequestId(response.request_id || '');
            setStatus({
                tone: 'success',
                text: response.transaction_id
                    ? `${localize('Withdrawal submitted. Transaction ID')}: ${response.transaction_id}`
                    : localize('Withdrawal submitted. You can check the status below.'),
            });
        } catch (error) {
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsSubmittingWithdrawal(false);
        }
    };

    const checkWithdrawal = async () => {
        if (!account || !withdrawRequestId.trim()) return;
        setIsCheckingWithdrawal(true);
        setStatus(null);
        try {
            const response = await fetchWithdrawalStatus(account, withdrawRequestId.trim());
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

    const submitTransfer = async () => {
        if (!account) return;
        const amountError = validatePaymentAmount(transferAmount);
        if (amountError) {
            setStatus({ tone: 'error', text: amountError });
            return;
        }

        if (!transferNickname.trim()) {
            setStatus({ tone: 'error', text: localize('Enter the client nickname or payment-agent nickname.') });
            return;
        }

        setIsSubmittingTransfer(true);
        setStatus(null);
        try {
            const response = await submitPaymentAgentTransfer(
                account,
                transferNickname.trim(),
                transferAmount,
                transferNotes.trim()
            );
            setStatus({
                tone: 'success',
                text: response.transaction_id
                    ? `${localize('Transfer submitted. Transaction ID')}: ${response.transaction_id}`
                    : localize('Transfer submitted.'),
            });
        } catch (error) {
            setStatus({ tone: 'error', text: getErrorMessage(error) });
        } finally {
            setIsSubmittingTransfer(false);
        }
    };

    return (
        <section className='payments-page' aria-label={localize('Payments')}>
            <div className='payments-hero'>
                <div>
                    <span className='payments-hero__badge'>
                        <ShieldCheck size={16} />
                        {localize('Deriv Payment Agents')}
                    </span>
                    <h1>{localize('Deposit and Withdraw')}</h1>
                    <p>
                        {localize(
                            'Find available payment agents for your account, prepare deposits, and submit verified withdrawal requests from one secure workspace.'
                        )}
                    </p>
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

            {status && <div className={`payments-status payments-status--${status.tone}`}>{status.text}</div>}

            <div className='payments-grid'>
                <div className='payments-panel payments-panel--agents'>
                    <div className='payments-panel__header'>
                        <div>
                            <h2>{localize('Payment Agents')}</h2>
                            <p>{localize('Choose an agent that supports your account currency and country.')}</p>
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

                <div className='payments-panel payments-panel--details'>
                    <div className='payments-panel__header'>
                        <div>
                            <h2>{activeAgent ? getAgentName(activeAgent) : localize('Agent details')}</h2>
                            <p>{isRefreshingAgent ? localize('Refreshing details...') : localize('Use these details before sending funds.')}</p>
                        </div>
                        <BadgeDollarSign size={22} />
                    </div>
                    {activeAgent ? (
                        <div className='payments-details'>
                            <div>
                                <span>{localize('Limits')}</span>
                                <strong>
                                    {agentBounds.min || agentBounds.max
                                        ? `${agentBounds.min || 0} - ${agentBounds.max || localize('No max')} ${
                                              account?.currency || ''
                                          }`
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
                            {activeAgent.further_information && (
                                <p className='payments-details__note'>{activeAgent.further_information}</p>
                            )}
                        </div>
                    ) : (
                        <div className='payments-empty'>{localize('Select a payment agent to continue.')}</div>
                    )}
                </div>

                <div className='payments-panel'>
                    <div className='payments-panel__header'>
                        <div>
                            <h2>{localize('Deposit')}</h2>
                            <p>{localize('Contact the selected agent and give them your account number.')}</p>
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
                                'Deposits are completed when an approved payment agent transfers funds to your account after you agree on the local payment method.'
                            )}
                        </span>
                    </div>
                    <div className='payments-divider' />
                    <h3>{localize('Approved agent transfer')}</h3>
                    <p className='payments-muted'>
                        {localize('Use this only from an account that Deriv has approved as a payment agent.')}
                    </p>
                    <input
                        className='payments-input'
                        value={transferNickname}
                        placeholder={localize('Client nickname')}
                        onChange={event => setTransferNickname(event.target.value)}
                    />
                    <input
                        className='payments-input'
                        inputMode='decimal'
                        value={transferAmount}
                        placeholder={`${localize('Amount')} ${account?.currency || ''}`.trim()}
                        onChange={event => setTransferAmount(event.target.value)}
                    />
                    <textarea
                        className='payments-textarea'
                        value={transferNotes}
                        placeholder={localize('Transfer notes')}
                        onChange={event => setTransferNotes(event.target.value)}
                    />
                    <button
                        className='payments-primary-button'
                        type='button'
                        disabled={!account || isSubmittingTransfer}
                        onClick={submitTransfer}
                    >
                        {isSubmittingTransfer ? localize('Submitting...') : localize('Submit Transfer')}
                    </button>
                </div>

                <div className='payments-panel'>
                    <div className='payments-panel__header'>
                        <div>
                            <h2>{localize('Withdraw')}</h2>
                            <p>{localize('Request a verification code, then submit the withdrawal to the selected agent.')}</p>
                        </div>
                        <CheckCircle2 size={22} />
                    </div>
                    <input
                        className='payments-input'
                        inputMode='decimal'
                        value={withdrawAmount}
                        placeholder={`${localize('Amount')} ${account?.currency || ''}`.trim()}
                        onChange={event => setWithdrawAmount(event.target.value)}
                    />
                    <button
                        className='payments-secondary-button'
                        type='button'
                        disabled={!account || !activeAgent || isRequestingCode}
                        onClick={requestCode}
                    >
                        {isRequestingCode ? localize('Requesting...') : localize('Request Verification Code')}
                    </button>
                    <input
                        className='payments-input'
                        inputMode='numeric'
                        maxLength={6}
                        value={withdrawCode}
                        placeholder={localize('6-digit verification code')}
                        onChange={event => setWithdrawCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                    />
                    <textarea
                        className='payments-textarea'
                        value={withdrawNotes}
                        placeholder={localize('Withdrawal notes')}
                        onChange={event => setWithdrawNotes(event.target.value)}
                    />
                    <button
                        className='payments-primary-button'
                        type='button'
                        disabled={!account || !activeAgent || isSubmittingWithdrawal}
                        onClick={submitWithdrawal}
                    >
                        {isSubmittingWithdrawal ? localize('Submitting...') : localize('Submit Withdrawal')}
                    </button>
                    <div className='payments-divider' />
                    <input
                        className='payments-input'
                        value={withdrawRequestId}
                        placeholder={localize('Withdrawal request ID')}
                        onChange={event => setWithdrawRequestId(event.target.value)}
                    />
                    <button
                        className='payments-secondary-button'
                        type='button'
                        disabled={!account || !withdrawRequestId.trim() || isCheckingWithdrawal}
                        onClick={checkWithdrawal}
                    >
                        {isCheckingWithdrawal ? localize('Checking...') : localize('Check Status')}
                    </button>
                </div>
            </div>

            {statistics && (
                <div className='payments-footer-note'>
                    {localize('Agent directory refreshed from Deriv. Available currencies and countries depend on Deriv availability.')}
                </div>
            )}
        </section>
    );
};

export default Payments;
