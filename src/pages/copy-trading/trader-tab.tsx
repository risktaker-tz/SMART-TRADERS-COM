import React, { useState, useEffect, useMemo } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { useApiBase } from '@/hooks/useApiBase';
import { useStore } from '@/hooks/useStore';
import { CurrencyIcon } from '@/components/currency/currency-icon';
import { formatMoney, getCurrencyDisplayCode } from '@/components/shared';
import Button from '@/components/shared_ui/button';
import Text from '@/components/shared_ui/text';
import {
    getTraderAccountStates,
    enableCopyingForAccount,
    disableCopyingForAccount,
    copyToClipboard,
    type TraderAccount,
    type TraderAccountState,
} from '@/services/trader-copy-trading-service';
import { LabelPairedCopySmRegularIcon } from '@deriv/quill-icons/LabelPaired';
import { Localize, localize } from '@deriv-com/translations';
import CopyTradingGuidance from './copy-trading-guidance';

const TraderTab = observer(() => {
    const { accountList } = useApiBase();
    const { client } = useStore() ?? {};
    const [accountStates, setAccountStates] = useState<Record<string, TraderAccountState>>({});
    const [isLoading, setIsLoading] = useState<Record<string, boolean>>({});
    const [copyFeedback, setCopyFeedback] = useState<Record<string, boolean>>({});
    const [error, setError] = useState<string>('');

    // Helper function to merge accountList with client.accounts for reactive balances
    // This follows the same pattern as account-switcher.tsx
    const getSortedAccountList = (account_list: any[], accounts: any) => {
        return account_list
            .map(account => ({
                ...account,
                ...accounts[account.loginid], // Merge with reactive balance data
            }))
            .filter(account => account && !account.is_disabled);
    };

    // Initialize account states from localStorage on mount
    useEffect(() => {
        const states = getTraderAccountStates();
        setAccountStates(states);
    }, []);

    // Fetch initial balances for all accounts on mount
    useEffect(() => {
        const fetchBalances = async () => {
            if (client?.fetchAllBalances) {
                try {
                    await client.fetchAllBalances();
                } catch (error) {
                    console.error('Error fetching balances:', error);
                }
            }
        };
        
        fetchBalances();
    }, [client]);

    // Compute trader accounts reactively using useMemo
    // This ensures balances update automatically when client.accounts changes
    // Since component is wrapped with observer(), MobX will track client.accounts accesses
    const traderAccounts = useMemo(() => {
        if (!accountList || accountList.length === 0 || !client) {
            return [];
        }

        // Merge accountList with client.accounts to get reactive balances
        // MobX observer() will track accesses to client.accounts and trigger re-renders
        const mergedAccounts = getSortedAccountList(accountList, client.accounts);
        
        return mergedAccounts.map(account => {
            const state = accountStates[account.loginid] || {
                loginid: account.loginid,
                is_copying_enabled: false,
                copiers_token: '',
            };
            
            return {
                loginid: account.loginid,
                currency: (account.currency || 'USD').toUpperCase(),
                balance: account.balance || 0,
                is_virtual: account.is_virtual || 0,
                is_copying_enabled: state.is_copying_enabled,
                copiers_token: state.copiers_token,
            };
        });
    }, [accountList, client, accountStates]);

    // Handle enable/disable copying for an account
    const handleToggleCopying = async (loginid: string, currentlyEnabled: boolean) => {
        setIsLoading(prev => ({ ...prev, [loginid]: true }));
        setError('');
        
        try {
            if (currentlyEnabled) {
                // Disable copying
                await disableCopyingForAccount(loginid);
            } else {
                // Enable copying
                await enableCopyingForAccount(loginid);
            }
            
            // Refresh account states from localStorage
            // This will cause traderAccounts to recompute via useMemo
            const newStates = getTraderAccountStates();
            setAccountStates(newStates);
            
        } catch (error) {
            console.error('Error toggling copying:', error);
            const newStates = getTraderAccountStates();
            setAccountStates(newStates);
            setError(
                error instanceof Error
                    ? error.message
                    : localize('Copy trading could not be updated. Please check your account permissions and try again.')
            );
        } finally {
            setIsLoading(prev => ({ ...prev, [loginid]: false }));
        }
    };
    
    // Handle copying token to clipboard
    const handleCopyToken = async (token: string, loginid: string) => {
        if (!token) return;
        
        const success = await copyToClipboard(token);
        if (success) {
            setCopyFeedback(prev => ({ ...prev, [loginid]: true }));
            setTimeout(() => {
                setCopyFeedback(prev => ({ ...prev, [loginid]: false }));
            }, 2000);
        }
    };

    // Get account type display (currency code)
    const getAccountTypeDisplay = (currency: string, isVirtual: number): string => {
        return isVirtual ? `${currency} (Demo)` : currency;
    };

    // Format balance for display
    const formatBalance = (currency: string, balance: number): string => {
        return formatMoney(currency, balance, true, 0, 0);
    };

    return (
        <div className='copy-trading__tab-content'>
            <CopyTradingGuidance
                title='How sharing works'
                body='Enable copy access on the account you want others to follow, then share the generated token with your copiers. Copiers use that token in their Copy Traders section, and trades from the enabled account can be copied into their accounts.'
            />

            <div className='copy-trading__section'>
                <Text as='h3' size='m' weight='bold' className='copy-trading__section-title'>
                    <Localize i18n_default_text='Accounts Available for Copying' />
                </Text>
                {error && (
                    <Text as='p' size='xs' className='copy-trading__error copy-trading__error--panel'>
                        {error}
                    </Text>
                )}
                {traderAccounts.length === 0 ? (
                    <div className='copy-trading__empty'>
                        <Text as='p' size='xs' className='copy-trading__empty-text'>
                            <Localize i18n_default_text='No accounts available. Please ensure you are logged in.' />
                        </Text>
                    </div>
                ) : (
                    <div className='copy-trading__table-wrapper'>
                        <table className='copy-trading__table'>
                            <thead>
                                <tr>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Account Type' />
                                        </Text>
                                    </th>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Copiers Token' />
                                        </Text>
                                    </th>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Balance' />
                                        </Text>
                                    </th>
                                    <th>
                                        <Text as='span' size='xs' weight='bold'>
                                            <Localize i18n_default_text='Action' />
                                        </Text>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {traderAccounts.map(account => {
                                    const isAccountLoading = isLoading[account.loginid] || false;
                                    const showCopyFeedback = copyFeedback[account.loginid] || false;
                                    
                                    return (
                                        <tr key={account.loginid} className='copy-trading__table-row'>
                                            <td>
                                                <Text as='span' size='xs'>
                                                    {getAccountTypeDisplay(account.currency, account.is_virtual)}
                                                </Text>
                                            </td>
                                            <td>
                                                <div className='copy-trading__token-container'>
                                                    {account.copiers_token ? (
                                                        <>
                                                            <Text as='span' size='xs' className='copy-trading__token'>
                                                                {`${account.copiers_token.substring(0, 4)}*********`}
                                                            </Text>
                                                            <button
                                                                className={classNames('copy-trading__copy-btn', {
                                                                    'copy-trading__copy-btn--copied': showCopyFeedback,
                                                                })}
                                                                onClick={() => handleCopyToken(account.copiers_token, account.loginid)}
                                                                aria-label={localize('Copy token')}
                                                                title={showCopyFeedback ? localize('Copied!') : localize('Copy token')}
                                                            >
                                                                <LabelPairedCopySmRegularIcon
                                                                    fill={showCopyFeedback ? 'var(--status-success)' : 'var(--text-general)'}
                                                                    width={16}
                                                                    height={16}
                                                                />
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <Text as='span' size='xs' className='copy-trading__token-empty'>
                                                            {localize('Token not generated')}
                                                        </Text>
                                                    )}
                                                </div>
                                            </td>
                                            <td>
                                                <div className='copy-trading__balance'>
                                                    <CurrencyIcon
                                                        currency={account.currency?.toLowerCase()}
                                                        isVirtual={Boolean(account.is_virtual)}
                                                    />
                                                    <Text as='span' size='xs' className='copy-trading__balance-text'>
                                                        {formatBalance(account.currency, account.balance)}{' '}
                                                        {getCurrencyDisplayCode(account.currency)}
                                                    </Text>
                                                </div>
                                            </td>
                                            <td>
                                                <span
                                                    className={classNames('copy-trading__status-badge', {
                                                        'copy-trading__status-badge--active': account.is_copying_enabled,
                                                        'copy-trading__status-badge--inactive': !account.is_copying_enabled,
                                                    })}
                                                >
                                                    {account.is_copying_enabled
                                                        ? localize('Available')
                                                        : localize('Not sharing')}
                                                </span>
                                                <Button
                                                    text={
                                                        account.is_copying_enabled
                                                            ? localize('Disable sharing')
                                                            : localize('Enable sharing')
                                                    }
                                                    onClick={() => handleToggleCopying(account.loginid, account.is_copying_enabled)}
                                                    is_loading={isAccountLoading}
                                                    is_disabled={isAccountLoading}
                                                    className={classNames('copy-trading__action-btn', {
                                                        'copy-trading__action-btn--disable': account.is_copying_enabled,
                                                        'copy-trading__action-btn--enable': !account.is_copying_enabled,
                                                    })}
                                                    secondary={account.is_copying_enabled}
                                                    primary={!account.is_copying_enabled}
                                                />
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

export default TraderTab;
