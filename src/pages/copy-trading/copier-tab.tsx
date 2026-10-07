import { useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import {
    type CopyTradingOverview,
    getCopyTradingOverview,
    revokeCopySubscription,
    setCopySubscriptionEnabled,
} from '@/services/copy-trading-service';
import { Localize, localize } from '@deriv-com/translations';
import CopyTradingGuidance from './copy-trading-guidance';

const CopierTab = observer(() => {
    const [overview, setOverview] = useState<CopyTradingOverview | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [busyId, setBusyId] = useState('');
    const [error, setError] = useState('');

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
                body='Privately share a trade-enabled Deriv token for your account with the trader — only with a trader you trust. Once the trader registers it, every trade they accept while their sharing is on is copied to your account automatically. You can pause or remove the connection here at any time.'
            />

            {error && (
                <Text as='p' size='xs' className='copy-trading__error'>
                    {error}
                </Text>
            )}

            <section className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Traders I copy' />
                </Text>
                {isLoading && subscriptions.length === 0 ? (
                    <div className='copy-trading__empty'>
                        <Text as='p' size='xs' className='copy-trading__empty-text'>
                            <Localize i18n_default_text='Loading your copy relationships…' />
                        </Text>
                    </div>
                ) : subscriptions.length === 0 ? (
                    <div className='copy-trading__empty'>
                        <Text as='p' size='xs' className='copy-trading__empty-text'>
                            <Localize i18n_default_text='You are not copying a trader yet. Share a trade-enabled Deriv token for your account with a trader to start copying them.' />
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
                                            {`${subscription.copier_account_type.toUpperCase()} · ${subscription.copier_currency}`}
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
