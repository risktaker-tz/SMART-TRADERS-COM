import { useEffect, useState } from 'react';
import { generateDerivApiInstance } from '@/external/bot-skeleton/services/api/appId';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { clearAuthData } from '@/utils/auth-utils';
import { clearInvalidTokenParams } from '@/utils/url-utils';
import { Button } from '@deriv-com/ui';
import { Localize } from '@deriv-com/translations';

const CallbackPage = () => {
    const [isProcessing, setIsProcessing] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const processOAuthTokens = async () => {
            try {
                // Extract OAuth tokens from URL parameters
                const urlParams = new URLSearchParams(window.location.search);
                const tokens: Record<string, string> = {};
                
                // Parse all URL parameters
                for (const [key, value] of urlParams.entries()) {
                    tokens[key] = value;
                }

                // Check if we have OAuth tokens
                if (!tokens.acct1 || !tokens.token1) {
                    throw new Error('No OAuth tokens found in URL');
                }

                // Helper function to check if account is a wallet account (VRW or CRW)
                // Wallet accounts cannot perform trading transactions via API
                const isWalletAccount = (account: string): boolean => {
                    const upperAccount = account.toUpperCase();
                    return upperAccount.startsWith('VRW') || upperAccount.startsWith('CRW');
                };

                // Convert tokens to user accounts array as per Deriv docs
                const user_accounts = [];
                let accountIndex = 1;
                
                while (tokens[`acct${accountIndex}`] && tokens[`token${accountIndex}`]) {
                    const account = tokens[`acct${accountIndex}`];
                    const accountToken = tokens[`token${accountIndex}`];
                    const currency = tokens[`cur${accountIndex}`] || 'USD';
                    
                    // Filter out wallet accounts (VRW/CRW) as they cannot trade via API
                    if (!isWalletAccount(account)) {
                        user_accounts.push({
                            account,
                            token: accountToken,
                            currency
                        });
                    }
                    accountIndex++;
                }

                // Check if we have any valid trading accounts after filtering
                if (user_accounts.length === 0) {
                    throw new Error('No valid trading accounts found. All accounts are wallet accounts (VRW/CRW) which cannot perform trading transactions via API.');
                }

                // Store accounts in localStorage
                localStorage.setItem('accountsList', JSON.stringify(
                    user_accounts.reduce((acc, account) => {
                        acc[account.account] = account.token;
                        return acc;
                    }, {} as Record<string, string>)
                ));

                localStorage.setItem('clientAccounts', JSON.stringify(
                    user_accounts.reduce((acc, account) => {
                        acc[account.account] = {
                            loginid: account.account,
                            token: account.token,
                            currency: account.currency
                        };
                        return acc;
                    }, {} as Record<string, any>)
                ));

                // Call authorize API with the first token from filtered accounts
                const api = await generateDerivApiInstance();
                if (api) {
                    const { authorize, error } = await api.authorize(user_accounts[0].token);
                    api.disconnect();
                    
                    if (error) {
                        if (error.code === 'InvalidToken') {
                            clearInvalidTokenParams();
                            globalObserver.emit('InvalidToken', { error });
                        }
                        throw new Error(`Authorization failed: ${error.message}`);
                    }

                    // Store authentication data
                    localStorage.setItem('callback_token', authorize.toString());
                    localStorage.setItem('authToken', user_accounts[0].token);
                    localStorage.setItem('active_loginid', user_accounts[0].account);
                    
                    // Redirect to main page (new /home route)
                    const selected_currency = user_accounts[0].currency || 'USD';
                    window.location.replace(window.location.origin + `/home?account=${selected_currency}`);
                } else {
                    throw new Error('Failed to create API instance');
                }
            } catch (err) {
                setError(err instanceof Error ? err.message : 'Unknown error');
                setIsProcessing(false);
            }
        };

        processOAuthTokens();
    }, []);

    if (error) {
        return (
            <div style={{ padding: '20px', textAlign: 'center' }}>
                <h2>Authentication Error</h2>
                <p>{error}</p>
                <Button
                    onClick={() => {
                        clearAuthData();
                        window.location.href = '/home';
                    }}
                >
                    <Localize i18n_default_text="Return to Bot" />
                </Button>
            </div>
        );
    }

    if (isProcessing) {
        return (
            <div style={{ padding: '20px', textAlign: 'center' }}>
                <h2>Processing Authentication...</h2>
                <p>Please wait while we complete your login.</p>
            </div>
        );
    }

    return null;
};

export default CallbackPage;
