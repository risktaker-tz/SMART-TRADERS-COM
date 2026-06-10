import React, { useState, useEffect } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import Input from '@/components/shared_ui/input/input';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import {
    getCopyTradingTokens,
    addCopyTradingToken,
    removeCopyTradingToken,
    validateCopyTradingToken,
    maskToken,
    startCopyTrading,
    stopCopyTrading,
    updateTokenEnabledState,
    type CopyTradingToken,
} from '@/services/copy-trading-service';
import { LabelPairedTrashSmRegularIcon } from '@deriv/quill-icons/LabelPaired';
import { Localize, localize } from '@deriv-com/translations';
import CopyTradingGuidance from './copy-trading-guidance';

const CopierTab = observer(() => {
    const [tokens, setTokens] = useState<CopyTradingToken[]>([]);
    const [username, setUsername] = useState<string>('');
    const [tokenInput, setTokenInput] = useState<string>('');
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [error, setError] = useState<string>('');
    const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

    useEffect(() => {
        // Initialize from localStorage
        setTokens(getCopyTradingTokens());
    }, []);

    const handleStartCopying = async () => {
        if (!username.trim() || !tokenInput.trim()) {
            setError(localize('Please enter both trader name and trader token'));
            return;
        }

        setIsLoading(true);
        setError('');

        try {
            // Validate token
            const accountInfo = await validateCopyTradingToken(tokenInput.trim());
            
            // Start copy trading using Deriv API
            await startCopyTrading(tokenInput.trim());
            
            // Create token object with enabled state
            const newToken: CopyTradingToken = {
                id: `token_${Date.now()}_${Math.random().toString(36).substring(7)}`,
                username: username.trim(),
                token: tokenInput.trim(),
                balance: accountInfo.balance,
                currency: accountInfo.currency.toUpperCase(),
                account_type: accountInfo.account_type,
                loginid: accountInfo.loginid,
                is_virtual: accountInfo.is_virtual,
                is_enabled: true, // Token is enabled after successful copy_start
            };

            // Add to localStorage
            addCopyTradingToken(newToken);
            
            // Update state
            setTokens(getCopyTradingTokens());
            setUsername('');
            setTokenInput('');
            setError('');
        } catch (err: any) {
            console.error('Error starting copy trading:', err);
            setError(
                err?.message || err?.error?.message || localize('Failed to start copy trading. Please check your trader token and try again.')
            );
        } finally {
            setIsLoading(false);
        }
    };

    const handleToggleToken = async (token: CopyTradingToken) => {
        setActionLoading(prev => ({ ...prev, [token.id]: true }));
        
        try {
            if (token.is_enabled) {
                // Disable copy trading
                await stopCopyTrading(token.token);
                updateTokenEnabledState(token.id, false);
            } else {
                // Enable copy trading
                await startCopyTrading(token.token);
                updateTokenEnabledState(token.id, true);
            }
            
            // Refresh tokens from localStorage
            setTokens(getCopyTradingTokens());
        } catch (err: any) {
            console.error('Error toggling copy trading:', err);
            setError(
                err?.message || err?.error?.message || localize('Failed to toggle copy trading. Please try again.')
            );
        } finally {
            setActionLoading(prev => ({ ...prev, [token.id]: false }));
        }
    };

    const handleDeleteToken = async (token: CopyTradingToken) => {
        setActionLoading(prev => ({ ...prev, [token.id]: true }));
        
        try {
            // Stop copy trading if enabled before deleting
            if (token.is_enabled) {
                await stopCopyTrading(token.token);
            }
            
            // Remove token from localStorage
            removeCopyTradingToken(token.id);
            
            // Update state
            setTokens(getCopyTradingTokens());
        } catch (err: any) {
            console.error('Error deleting token:', err);
            setError(
                err?.message || err?.error?.message || localize('Failed to delete token. Please try again.')
            );
        } finally {
            setActionLoading(prev => ({ ...prev, [token.id]: false }));
        }
    };

    return (
        <div className='copy-trading__tab-content'>
            <CopyTradingGuidance
                title='How copying works'
                body='Add a trader token to copy trades from that trader into the account you are currently using. Each account type has its own token, so a USD demo account and a USD real account must be managed separately. Only enabled trader tokens can copy trades into your account.'
            />

            <div className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Add Trader Token' />
                </Text>
                <div className='copy-trading__form'>
                    <div className='copy-trading__form-row'>
                        <Input
                            type='text'
                            label={localize('Trader name')}
                            value={username}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUsername(e.target.value)}
                            placeholder={localize('Enter trader name')}
                            className='copy-trading__input'
                        />
                    </div>
                    <div className='copy-trading__form-row'>
                        <Input
                            type='password'
                            label={localize('Trader Token')}
                            value={tokenInput}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTokenInput(e.target.value)}
                            placeholder={localize('Enter trader token')}
                            className='copy-trading__input'
                        />
                    </div>
                    {error && (
                        <Text as='p' size='xs' className='copy-trading__error'>
                            {error}
                        </Text>
                    )}
                    <div className='copy-trading__form-actions'>
                        <Button
                            text={localize('Start copying')}
                            onClick={handleStartCopying}
                            is_loading={isLoading}
                            is_disabled={isLoading || !username.trim() || !tokenInput.trim()}
                            primary
                        />
                    </div>
                </div>
            </div>

            <div className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Copied Traders' />
                </Text>
                {tokens.length === 0 ? (
                    <div className='copy-trading__empty'>
                        <Text as='p' size='xs' className='copy-trading__empty-text'>
                            <Localize i18n_default_text='No traders added yet. Add a trader token to start copying trades.' />
                        </Text>
                    </div>
                ) : (
                    <div className='copy-trading__table-wrapper'>
                        <table className='copy-trading__table'>
                            <thead>
                                <tr>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Username' />
                                        </Text>
                                    </th>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Traders Token' />
                                        </Text>
                                    </th>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Actions' />
                                        </Text>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {tokens.map(token => {
                                    const isTokenLoading = actionLoading[token.id] || false;
                                    return (
                                        <tr key={token.id} className='copy-trading__table-row'>
                                            <td>
                                                <Text as='span' size='xs'>
                                                    {token.username}
                                                </Text>
                                            </td>
                                            <td>
                                                <Text as='span' size='xs' className='copy-trading__token-masked'>
                                                    {maskToken(token.token)}
                                                </Text>
                                            </td>
                                            <td>
                                                <span
                                                    className={classNames('copy-trading__status-badge', {
                                                        'copy-trading__status-badge--active': token.is_enabled,
                                                        'copy-trading__status-badge--inactive': !token.is_enabled,
                                                    })}
                                                >
                                                    {token.is_enabled ? localize('Active') : localize('Paused')}
                                                </span>
                                                <div className='copy-trading__actions'>
                                                    <Button
                                                        text={token.is_enabled ? localize('Stop copying') : localize('Resume copying')}
                                                        onClick={() => handleToggleToken(token)}
                                                        is_loading={isTokenLoading}
                                                        is_disabled={isTokenLoading}
                                                        className={classNames('copy-trading__action-btn', {
                                                            'copy-trading__action-btn--disable': token.is_enabled,
                                                            'copy-trading__action-btn--enable': !token.is_enabled,
                                                        })}
                                                        secondary={token.is_enabled}
                                                        primary={!token.is_enabled}
                                                    />
                                                    <button
                                                        className='copy-trading__delete-btn'
                                                        onClick={() => handleDeleteToken(token)}
                                                        aria-label={localize('Delete token')}
                                                        disabled={isTokenLoading}
                                                    >
                                                        <LabelPairedTrashSmRegularIcon
                                                            fill='var(--text-general)'
                                                            width={16}
                                                            height={16}
                                                        />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
});

export default CopierTab;
