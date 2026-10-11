import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Info, RefreshCw } from 'lucide-react';
import {
    getDcashStatusLabel,
    getDcashTransactionAmountLabel,
    getDcashTransactionStatus,
    getDcashTransactionType,
    isDcashHoneyCoinActionRequired,
    isDcashTransactionCompleted,
    isDcashTransactionFailed,
    TDCashTransaction,
    validateDcashOtp,
} from '@/utils/dcash';
import { localize } from '@deriv-com/translations';
import type { TDCashMonitorTransport } from './use-dcash-transaction-monitor';

type TDCashTransactionViewProps = {
    error?: string;
    isChecking: boolean;
    isResending: boolean;
    isSubmittingOtp: boolean;
    onCheckStatus: () => void;
    onNewTransaction: () => void;
    onResend: () => void;
    onSubmitOtp: (otp: string) => void;
    transport: TDCashMonitorTransport;
    transaction: TDCashTransaction;
};

const DEPOSIT_STAGES = ['initiated', 'payment', 'deriv', 'completed'] as const;
const WITHDRAWAL_STAGES = ['initiated', 'code', 'deriv', 'payout'] as const;

const getDepositStage = (status: string) => {
    if (['DEPOSIT_INITIATED'].includes(status)) return 0;
    if (
        [
            'DEPOSIT_STK_PENDING',
            'DEPOSIT_HONEYCOIN_PENDING',
            'DEPOSIT_HONEYCOIN_ACTION_REQUIRED',
            'DEPOSIT_PAYCLAVE_PENDING',
            'DEPOSIT_CALLBACK_RECEIVED',
        ].includes(status)
    )
        return 1;
    if (['DEPOSIT_CONFIRMED', 'DEPOSIT_DERIV_PENDING'].includes(status)) return 2;
    if (status === 'DEPOSIT_COMPLETED') return 3;
    return 1;
};

const getWithdrawalStage = (status: string) => {
    if (status === 'WITHDRAWAL_INITIATED') return 0;
    if (['WITHDRAWAL_EMAIL_SENT', 'WITHDRAWAL_DERIV_PENDING'].includes(status)) return 1;
    if (['WITHDRAWAL_DERIV_COMPLETED', 'WITHDRAWAL_B2C_PENDING', 'WITHDRAWAL_B2C_FAILED'].includes(status)) return 2;
    if (status === 'WITHDRAWAL_COMPLETED') return 3;
    return 1;
};

const getStageLabels = (type: 'DEPOSIT' | 'WITHDRAWAL') =>
    type === 'DEPOSIT'
        ? [localize('1. Initiated'), localize('2. Payment'), localize('3. To Deriv'), localize('4. Done')]
        : [localize('1. Requested'), localize('2. Code'), localize('3. Deriv'), localize('4. Payout')];

/** Reads the HoneyCoin customer-action fields the spec says to render. */
const getHoneyCoinMetadataEntries = (metadata?: Record<string, unknown>) =>
    Object.entries(metadata || {})
        .filter(([, value]) => value !== null && value !== undefined && `${value}`.trim() !== '')
        .map(([key, value]) => [key.replace(/_/g, ' '), `${value}`] as const);

const getSafeCheckoutUrl = (value: string) => {
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
    } catch {
        return '';
    }
};

export const DcashTransactionView = ({
    error,
    isChecking,
    isResending,
    isSubmittingOtp,
    onCheckStatus,
    onNewTransaction,
    onResend,
    onSubmitOtp,
    transport,
    transaction,
}: TDCashTransactionViewProps) => {
    const [otp, setOtp] = useState('');
    const [otpError, setOtpError] = useState('');

    const type = getDcashTransactionType(transaction);
    const status = getDcashTransactionStatus(transaction);
    const stages = type === 'DEPOSIT' ? DEPOSIT_STAGES : WITHDRAWAL_STAGES;
    const activeStage = type === 'DEPOSIT' ? getDepositStage(status) : getWithdrawalStage(status);
    const stageLabels = getStageLabels(type);
    const isFailed = isDcashTransactionFailed(transaction);
    const isCompleted = isDcashTransactionCompleted(transaction);
    const isTerminal = isFailed || isCompleted;
    const amountLabel = getDcashTransactionAmountLabel(transaction);
    const transportLabel =
        transport === 'streaming'
            ? localize('Live')
            : transport === 'polling' || transport === 'reconnecting'
              ? localize('Tracking')
              : localize('Idle');

    const honeyCoinStep = isDcashHoneyCoinActionRequired(transaction) ? transaction.honeycoin?.stepRequired : '';
    const honeyCoinRedirectUrl =
        honeyCoinStep === 'redirect' ? getSafeCheckoutUrl(transaction.honeycoin?.redirectUrl || '') : '';
    const honeyCoinMetadata = getHoneyCoinMetadataEntries(transaction.honeycoin?.stepMetadata);
    const canResend = type === 'WITHDRAWAL' && status === 'WITHDRAWAL_EMAIL_SENT';

    const submitOtp = () => {
        const validationError = validateDcashOtp(otp);
        setOtpError(validationError);
        if (validationError) return;
        onSubmitOtp(otp.trim());
    };

    return (
        <div className='payments-dcash__monitor' data-testid='dcash-transaction-view'>
            <div className='payments-dcash__monitor-header'>
                <div>
                    <h3>{type === 'DEPOSIT' ? localize('Deposit tracking') : localize('Withdrawal tracking')}</h3>
                    <p>{getDcashStatusLabel(transaction)}</p>
                </div>
                <span className={`payments-dcash__live${transport === 'streaming' ? ' payments-dcash__live--on' : ''}`}>
                    {transportLabel}
                </span>
            </div>

            <div className='payments-withdraw-steps' aria-label={localize('Transaction progress')}>
                {stages.map((stage, index) => (
                    <span
                        className={`payments-withdraw-steps__item${
                            index <= activeStage && !isFailed ? ' payments-withdraw-steps__item--active' : ''
                        }`}
                        key={stage}
                    >
                        {stageLabels[index]}
                    </span>
                ))}
            </div>

            <div
                className={`payments-dcash__summary${isFailed ? ' payments-dcash__summary--failed' : ''}${isCompleted ? ' payments-dcash__summary--done' : ''}`}
            >
                <div>
                    <span>{type === 'DEPOSIT' ? localize('Deposit') : localize('Withdrawal')}</span>
                    <strong>{amountLabel || localize('Amount pending')}</strong>
                </div>
                <div>
                    <span>{localize('Reference')}</span>
                    <strong>{transaction.id}</strong>
                </div>
                {transaction.operator && (
                    <div>
                        <span>{localize('Channel')}</span>
                        <strong>{transaction.operator}</strong>
                    </div>
                )}
            </div>

            {isFailed && transaction.statusMessage && (
                <div className='payments-status payments-status--error'>
                    <AlertTriangle aria-hidden='true' size={18} />
                    <span>{transaction.statusMessage}</span>
                </div>
            )}
            {isCompleted && (
                <div className='payments-status payments-status--success'>
                    <CheckCircle2 aria-hidden='true' size={18} />
                    <span>
                        {type === 'DEPOSIT'
                            ? localize('The deposit reached your Deriv wallet.')
                            : localize('The withdrawal is complete.')}
                    </span>
                </div>
            )}

            {honeyCoinStep === 'otp' && (
                <div className='payments-dcash__action-box'>
                    <h4>{localize('Your network sent you a code')}</h4>
                    <p>
                        {localize(
                            'Enter the code your mobile money network sent to finish this payment. Nothing is charged until the network confirms it.'
                        )}
                    </p>
                    <input
                        aria-label={localize('Network code')}
                        className='payments-input'
                        maxLength={12}
                        value={otp}
                        onChange={event => {
                            setOtp(event.target.value);
                            setOtpError('');
                        }}
                    />
                    {otpError && (
                        <p className='payments-field-error' role='alert'>
                            {otpError}
                        </p>
                    )}
                    <button
                        className='payments-primary-button'
                        disabled={isSubmittingOtp || !otp.trim()}
                        type='button'
                        onClick={submitOtp}
                    >
                        {isSubmittingOtp ? localize('Submitting...') : localize('Submit code')}
                    </button>
                </div>
            )}

            {honeyCoinStep === 'redirect' && (
                <div className='payments-dcash__action-box'>
                    <h4>{localize('Finish the payment with your network')}</h4>
                    <p>
                        {localize(
                            'Open the provider page, approve the payment there, and keep this page open. This screen keeps tracking the same transaction.'
                        )}
                    </p>
                    {honeyCoinRedirectUrl && (
                        <a
                            className='payments-secondary-button payments-dcash__link-button'
                            href={honeyCoinRedirectUrl}
                            rel='noopener noreferrer'
                            target='_blank'
                        >
                            <ExternalLink aria-hidden='true' size={16} />
                            {localize('Open provider page')}
                        </a>
                    )}
                </div>
            )}

            {honeyCoinStep === 'ussd' && (
                <div className='payments-dcash__action-box'>
                    <h4>{localize('Finish the payment on your phone')}</h4>
                    {honeyCoinMetadata.map(([label, value]) => (
                        <p key={label}>
                            <strong>{label}:</strong> {value}
                        </p>
                    ))}
                    <p>{localize('Keep this page open — it keeps tracking the same transaction.')}</p>
                </div>
            )}

            {honeyCoinStep && !['otp', 'redirect', 'ussd'].includes(honeyCoinStep) && (
                <div className='payments-note'>
                    <Info aria-hidden='true' size={18} />
                    <span>
                        {transaction.statusMessage ||
                            localize(
                                'Your provider asked for an extra step. Follow its instructions, then contact support if this screen does not move forward.'
                            )}
                    </span>
                </div>
            )}

            {error && (
                <div className='payments-status payments-status--error'>
                    <span>{error}</span>
                </div>
            )}

            <div className='payments-dcash__monitor-actions'>
                {!isTerminal && canResend && (
                    <button
                        className='payments-secondary-button'
                        disabled={isResending}
                        type='button'
                        onClick={onResend}
                    >
                        {isResending ? localize('Sending...') : localize('Resend verification code')}
                    </button>
                )}
                {!isTerminal && (
                    <button
                        className='payments-secondary-button'
                        disabled={isChecking}
                        type='button'
                        onClick={onCheckStatus}
                    >
                        <RefreshCw aria-hidden='true' size={16} />
                        {isChecking ? localize('Checking...') : localize('Check status')}
                    </button>
                )}
                <button className='payments-secondary-button' type='button' onClick={onNewTransaction}>
                    {isTerminal ? localize('Start a new transaction') : localize('Track later')}
                </button>
            </div>

            {!isTerminal && (
                <small className='payments-dcash__footnote'>
                    {localize(
                        'Do not start the same payment again while this one is still running. This screen keeps the reference so you can come back to it.'
                    )}
                </small>
            )}
        </div>
    );
};

export default DcashTransactionView;
