import React, { useCallback, useEffect, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import Button from '@/components/shared_ui/button';
import Input from '@/components/shared_ui/input/input';
import Text from '@/components/shared_ui/text';
import {
    type CopyTradingOverview,
    createTraderProfile,
    getCopyTradingOverview,
    registerCopierToken,
    removeCopierToken,
    reviewCopyRequest,
    setTraderSharingEnabled,
} from '@/services/copy-trading-service';
import { LabelPairedCopySmRegularIcon } from '@deriv/quill-icons/LabelPaired';
import { Localize, localize } from '@deriv-com/translations';
import CopyTradingGuidance from './copy-trading-guidance';

const TraderTab = observer(() => {
    const [overview, setOverview] = useState<CopyTradingOverview | null>(null);
    const [displayName, setDisplayName] = useState('');
    const [copierToken, setCopierToken] = useState('');
    const [isLoading, setIsLoading] = useState(true);
    const [busyId, setBusyId] = useState('');
    const [error, setError] = useState('');
    const [copied, setCopied] = useState(false);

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

    const createProfile = async () => {
        setIsLoading(true);
        setError('');
        try {
            await createTraderProfile(displayName);
            setDisplayName('');
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Sharing could not be enabled.'));
            setIsLoading(false);
        }
    };

    const toggleSharing = async () => {
        if (!overview?.profile) return;
        setIsLoading(true);
        setError('');
        try {
            await setTraderSharingEnabled(!overview.profile.is_enabled);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Sharing could not be updated.'));
            setIsLoading(false);
        }
    };

    const review = async (id: string, approved: boolean) => {
        setBusyId(id);
        setError('');
        try {
            await reviewCopyRequest(id, approved);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('The copier request could not be updated.'));
        } finally {
            setBusyId('');
        }
    };

    const registerToken = async () => {
        if (!copierToken.trim()) {
            setError(localize("Enter the copier's trade-enabled Deriv token."));
            return;
        }
        setIsLoading(true);
        setError('');
        try {
            await registerCopierToken(copierToken.trim());
            setCopierToken('');
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Copier access could not be registered.'));
            setIsLoading(false);
        }
    };

    const removeToken = async (id: string) => {
        if (!window.confirm(localize('Remove this copier access and stop its copy relationship?'))) return;
        setBusyId(id);
        setError('');
        try {
            await removeCopierToken(id);
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : localize('Copier access could not be removed.'));
        } finally {
            setBusyId('');
        }
    };

    const copyCode = async () => {
        if (!overview?.profile?.public_code) return;
        await navigator.clipboard.writeText(overview.profile.public_code);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
    };

    const followers = overview?.followers || [];

    return (
        <div className='copy-trading__tab-content'>
            <CopyTradingGuidance
                title='How sharing works'
                body='Create your public trader profile and share its code. Each copier privately gives you a separate trade-enabled Deriv token. Register it here before they request to copy you. Tokens are encrypted immediately and are never displayed again.'
            />

            <section className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Share my trades' />
                </Text>
                {error && (
                    <Text as='p' size='xs' className='copy-trading__error copy-trading__error--panel'>
                        {error}
                    </Text>
                )}
                {!overview?.profile ? (
                    <div className='copy-trading__form'>
                        <div className='copy-trading__form-row'>
                            <Input
                                type='text'
                                label={localize('Public trader name')}
                                value={displayName}
                                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                                    setDisplayName(event.target.value)
                                }
                                placeholder={localize('The name copiers will see')}
                                className='copy-trading__input'
                            />
                            <Text as='p' size='xs' className='copy-trading__muted'>
                                <Localize i18n_default_text='This is your public copy-trading name, not your Deriv login.' />
                            </Text>
                        </div>
                        <div className='copy-trading__form-actions'>
                            <Button
                                text={localize('Create trader code and start sharing')}
                                onClick={createProfile}
                                is_loading={isLoading}
                                primary
                            />
                        </div>
                    </div>
                ) : (
                    <div className='copy-trading__access-panel'>
                        <div>
                            <Text as='span' size='xs' className='copy-trading__muted'>
                                <Localize i18n_default_text='Your trader code — share this with copiers' />
                            </Text>
                            <div className='copy-trading__code-row'>
                                <Text as='strong' size='m' className='copy-trading__code'>
                                    {overview.profile.public_code}
                                </Text>
                                <button
                                    className='copy-trading__copy-btn'
                                    onClick={copyCode}
                                    aria-label={localize('Copy trader code')}
                                    title={localize('Copy trader code')}
                                >
                                    <LabelPairedCopySmRegularIcon fill='var(--text-general)' width={18} height={18} />
                                </button>
                                {copied && (
                                    <Text as='span' size='xs'>
                                        <Localize i18n_default_text='Copied' />
                                    </Text>
                                )}
                            </div>
                        </div>
                        <div className='copy-trading__access-actions'>
                            <span
                                className={classNames('copy-trading__status-badge', {
                                    'copy-trading__status-badge--active': overview.profile.is_enabled,
                                    'copy-trading__status-badge--inactive': !overview.profile.is_enabled,
                                })}
                            >
                                {overview.profile.is_enabled ? localize('Accepting copies') : localize('Paused')}
                            </span>
                            <Button
                                text={
                                    overview.profile.is_enabled ? localize('Pause sharing') : localize('Resume sharing')
                                }
                                onClick={toggleSharing}
                                is_loading={isLoading}
                                secondary={overview.profile.is_enabled}
                                primary={!overview.profile.is_enabled}
                            />
                        </div>
                    </div>
                )}
            </section>

            {overview?.profile && (
                <section className='copy-trading__section'>
                    <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                        <Localize i18n_default_text='Register copier access' />
                    </Text>
                    <div className='copy-trading__form'>
                        <div className='copy-trading__form-row'>
                            <Input
                                type='password'
                                autoComplete='new-password'
                                label={localize("Copier's trade-enabled Deriv token")}
                                value={copierToken}
                                onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                                    setCopierToken(event.target.value)
                                }
                                placeholder={localize('Paste once to register securely')}
                                className='copy-trading__input'
                            />
                            <Text as='p' size='xs' className='copy-trading__muted'>
                                <Localize i18n_default_text="The token identifies the copier's account, is encrypted on the server, and is cleared from this form after registration." />
                            </Text>
                        </div>
                        <div className='copy-trading__form-actions'>
                            <Button
                                text={localize('Register copier access')}
                                onClick={registerToken}
                                is_loading={isLoading}
                                is_disabled={isLoading}
                                primary
                            />
                        </div>
                    </div>

                    {overview.copier_credentials.length === 0 ? (
                        <div className='copy-trading__empty'>
                            <Text as='p' size='xs' className='copy-trading__empty-text'>
                                <Localize i18n_default_text='No copier access has been registered yet.' />
                            </Text>
                        </div>
                    ) : (
                        <div className='copy-trading__relationship-list'>
                            {overview.copier_credentials.map(credential => (
                                <div className='copy-trading__relationship' key={credential.id}>
                                    <div>
                                        <Text as='strong' size='xs'>
                                            {credential.copier_loginid}
                                        </Text>
                                        <Text as='p' size='xs' className='copy-trading__muted'>
                                            {`${credential.copier_account_type.toUpperCase()} · ${credential.copier_currency}`}
                                        </Text>
                                    </div>
                                    <div className='copy-trading__relationship-actions'>
                                        <span className='copy-trading__status-badge copy-trading__status-badge--active'>
                                            {localize('Stored securely')}
                                        </span>
                                        <Button
                                            text={localize('Remove access')}
                                            onClick={() => removeToken(credential.id)}
                                            is_loading={busyId === credential.id}
                                            secondary
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            )}

            <section className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Copier requests' />
                </Text>
                {followers.length === 0 ? (
                    <div className='copy-trading__empty'>
                        <Text as='p' size='xs' className='copy-trading__empty-text'>
                            <Localize i18n_default_text='No copier requests yet.' />
                        </Text>
                    </div>
                ) : (
                    <div className='copy-trading__relationship-list'>
                        {followers.map(follower => (
                            <div className='copy-trading__relationship' key={follower.id}>
                                <div>
                                    <Text as='strong' size='xs'>
                                        {follower.copier_loginid}
                                    </Text>
                                    <Text as='p' size='xs' className='copy-trading__muted'>
                                        {`${follower.copier_account_type.toUpperCase()} · ${follower.copier_currency}`}
                                    </Text>
                                </div>
                                <div className='copy-trading__relationship-actions'>
                                    <span
                                        className={classNames('copy-trading__status-badge', {
                                            'copy-trading__status-badge--active':
                                                follower.status === 'approved' && follower.is_enabled,
                                            'copy-trading__status-badge--inactive':
                                                follower.status !== 'approved' || !follower.is_enabled,
                                        })}
                                    >
                                        {localize(follower.status)}
                                    </span>
                                    {follower.status === 'pending' && (
                                        <>
                                            <Button
                                                text={localize('Approve')}
                                                onClick={() => review(follower.id, true)}
                                                is_loading={busyId === follower.id}
                                                primary
                                            />
                                            <Button
                                                text={localize('Reject')}
                                                onClick={() => review(follower.id, false)}
                                                is_disabled={busyId === follower.id}
                                                secondary
                                            />
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>
        </div>
    );
});

export default TraderTab;
