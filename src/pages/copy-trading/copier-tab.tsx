import React, { useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import Button from '@/components/shared_ui/button';
import Input from '@/components/shared_ui/input/input';
import Text from '@/components/shared_ui/text';
import {
    type CopyTradingOverview,
    getCopyTradingOverview,
    revokeCopySubscription,
    setCopySubscriptionEnabled,
    submitCopyRequest,
} from '@/services/copy-trading-service';
import { Localize, localize } from '@deriv-com/translations';
import CopyTradingGuidance from './copy-trading-guidance';

const CopierTab = observer(() => {
    const [overview, setOverview] = useState<CopyTradingOverview | null>(null);
    const [traderCode, setTraderCode] = useState('');
    const [copierToken, setCopierToken] = useState('');
    const [maxStake, setMaxStake] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [busyId, setBusyId] = useState('');
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');

    const refresh = useCallback(async () => {
        setError('');
        try {
            setOverview(await getCopyTradingOverview());
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Copy trading could not be loaded.'));
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        void refresh();
    }, [refresh]);

    const requestAccess = async () => {
        const parsedMaxStake = Number(maxStake);
        if (!traderCode.trim() || !copierToken.trim() || !Number.isFinite(parsedMaxStake) || parsedMaxStake <= 0) {
            setError(localize('Enter a trader code, a trade-enabled token, and a positive maximum stake.'));
            return;
        }
        setIsLoading(true);
        setError('');
        setNotice('');
        try {
            await submitCopyRequest({
                traderCode: traderCode.trim(),
                copierToken: copierToken.trim(),
                maxStake: parsedMaxStake,
            });
            setTraderCode('');
            setCopierToken('');
            setMaxStake('');
            setNotice(localize('Request sent. Copying starts only after the trader approves it.'));
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The copy request could not be sent.'));
            setIsLoading(false);
        }
    };

    const toggle = async (id: string, enabled: boolean) => {
        setBusyId(id);
        setError('');
        try {
            await setCopySubscriptionEnabled(id, enabled);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Copying could not be updated.'));
        } finally {
            setBusyId('');
        }
    };

    const revoke = async (id: string) => {
        setBusyId(id);
        setError('');
        try {
            await revokeCopySubscription(id);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Copy access could not be removed.'));
        } finally {
            setBusyId('');
        }
    };

    const subscriptions = overview?.copying || [];

    return (
        <div className='copy-trading__tab-content'>
            <CopyTradingGuidance
                title='How copying works'
                body='Enter the trader code, create a separate Deriv Personal Access Token with trade permission for your active account, and set the most you permit per copied trade. The token is encrypted on the server and is never shared with the trader.'
            />

            <section className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Request to copy a trader' />
                </Text>
                <div className='copy-trading__form'>
                    <div className='copy-trading__form-grid'>
                        <Input
                            type='text'
                            label={localize('Trader code')}
                            value={traderCode}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                                setTraderCode(event.target.value.toUpperCase())
                            }
                            placeholder={localize('Enter the trader code')}
                            className='copy-trading__input'
                        />
                        <Input
                            type='password'
                            label={localize('Your trade-enabled Deriv token')}
                            value={copierToken}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                                setCopierToken(event.target.value)
                            }
                            placeholder={localize('Token for the active account')}
                            className='copy-trading__input'
                        />
                        <Input
                            type='number'
                            label={localize('Maximum stake per copied trade')}
                            value={maxStake}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setMaxStake(event.target.value)}
                            placeholder={localize('Required safety limit')}
                            className='copy-trading__input'
                        />
                    </div>
                    {error && (
                        <Text as='p' size='xs' className='copy-trading__error'>
                            {error}
                        </Text>
                    )}
                    {notice && (
                        <Text as='p' size='xs' className='copy-trading__success'>
                            {notice}
                        </Text>
                    )}
                    <div className='copy-trading__form-actions'>
                        <Button
                            text={localize('Send copy request')}
                            onClick={requestAccess}
                            is_loading={isLoading}
                            is_disabled={isLoading}
                            primary
                        />
                    </div>
                </div>
            </section>

            <section className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Traders I copy' />
                </Text>
                {subscriptions.length === 0 ? (
                    <div className='copy-trading__empty'>
                        <Text as='p' size='xs' className='copy-trading__empty-text'>
                            <Localize i18n_default_text='You are not copying a trader yet.' />
                        </Text>
                    </div>
                ) : (
                    <div className='copy-trading__relationship-list'>
                        {subscriptions.map(subscription => {
                            const active = subscription.status === 'approved' && subscription.is_enabled;
                            return (
                                <div className='copy-trading__relationship' key={subscription.id}>
                                    <div>
                                        <Text as='strong' size='xs'>
                                            {subscription.trader_name || subscription.trader_code}
                                        </Text>
                                        <Text as='p' size='xs' className='copy-trading__muted'>
                                            {`${subscription.copier_account_type.toUpperCase()} · ${subscription.copier_currency} · ${localize('Maximum stake')} ${subscription.max_stake}`}
                                        </Text>
                                    </div>
                                    <div className='copy-trading__relationship-actions'>
                                        <span
                                            className={classNames('copy-trading__status-badge', {
                                                'copy-trading__status-badge--active': active,
                                                'copy-trading__status-badge--inactive': !active,
                                            })}
                                        >
                                            {active ? localize('Copying') : localize(subscription.status)}
                                        </span>
                                        {subscription.status === 'approved' && (
                                            <Button
                                                text={subscription.is_enabled ? localize('Pause') : localize('Resume')}
                                                onClick={() => toggle(subscription.id, !subscription.is_enabled)}
                                                is_loading={busyId === subscription.id}
                                                secondary={subscription.is_enabled}
                                                primary={!subscription.is_enabled}
                                            />
                                        )}
                                        {subscription.status !== 'revoked' && (
                                            <Button
                                                text={localize('Remove')}
                                                onClick={() => revoke(subscription.id)}
                                                is_disabled={busyId === subscription.id}
                                                secondary
                                            />
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>
        </div>
    );
});

export default CopierTab;
