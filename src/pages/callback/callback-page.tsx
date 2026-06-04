import { useEffect, useState } from 'react';
import { generateDerivApiInstance } from '@/external/bot-skeleton/services/api/appId';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { clearAuthData } from '@/utils/auth-utils';
import {
    clearStoredOauthState,
    getDerivRedirectUri,
    getOAuthClientId,
    getStoredOauthCodeVerifier,
    getStoredOauthState,
} from '@/utils/deriv-oauth';
import { clearInvalidTokenParams } from '@/utils/url-utils';
import { Button } from '@deriv-com/ui';
import { Localize } from '@deriv-com/translations';
import Cookies from 'js-cookie';

const CallbackPage = () => {
    const [isProcessing, setIsProcessing] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const isWalletAccount = (account: string): boolean => {
            const upperAccount = account.toUpperCase();
            return upperAccount.startsWith('VRW') || upperAccount.startsWith('CRW');
        };

        const getAccountLoginId = (account: Record<string, any>) =>
            account.loginid || account.login_id || account.account_id || account.id;

        const getAccountCurrency = (account: Record<string, any>) => account.currency || account.currency_code || 'USD';

        const storeUserAccounts = (
            user_accounts: Array<{ account: string; token: string; currency: string }>,
            api_mode: 'deriv_v1' | 'legacy_ws' = 'legacy_ws'
        ) => {
            localStorage.setItem(
                'accountsList',
                JSON.stringify(
                    user_accounts.reduce((acc, account) => {
                        acc[account.account] = account.token;
                        return acc;
                    }, {} as Record<string, string>)
                )
            );

            localStorage.setItem(
                'clientAccounts',
                JSON.stringify(
                    user_accounts.reduce((acc, account) => {
                        acc[account.account] = {
                            loginid: account.account,
                            token: account.token,
                            currency: account.currency,
                            is_virtual: account.account.toUpperCase().startsWith('VR') ? 1 : 0,
                            balance: 0,
                        };
                        return acc;
                    }, {} as Record<string, any>)
                )
            );

            localStorage.setItem(
                'client_account_details',
                JSON.stringify(
                    user_accounts.map(account => ({
                        loginid: account.account,
                        token: account.token,
                        currency: account.currency,
                        is_virtual: account.account.toUpperCase().startsWith('VR') ? 1 : 0,
                        balance: 0,
                    }))
                )
            );
            localStorage.setItem(
                'client.accounts',
                JSON.stringify(
                    user_accounts.map(account => ({
                        loginid: account.account,
                        token: account.token,
                        currency: account.currency,
                        is_virtual: account.account.toUpperCase().startsWith('VR') ? 1 : 0,
                        balance: 0,
                    }))
                )
            );
            localStorage.setItem('callback_token', user_accounts[0].token);
            localStorage.setItem('authToken', user_accounts[0].token);
            localStorage.setItem('session_token', user_accounts[0].token);
            localStorage.setItem('currency', user_accounts[0].currency);
            localStorage.setItem('active_loginid', user_accounts[0].account);
            localStorage.setItem('auth.api_mode', api_mode);
            Cookies.set('logged_state', 'true', { domain: window.location.hostname });
            Cookies.set('logged_state', 'true');
            sessionStorage.setItem(
                'account_token_map',
                JSON.stringify(
                    user_accounts.reduce((acc, account) => {
                        acc[account.account] = account.token;
                        return acc;
                    }, {} as Record<string, string>)
                )
            );
        };

        const redirectToHome = (currency = 'USD') => {
            window.location.replace(window.location.origin + `/home?account=${currency}`);
        };

        const exchangeAuthorizationCode = async (urlParams: URLSearchParams) => {
            const returnedState = urlParams.get('state');
            const storedState = getStoredOauthState();
            const codeVerifier = getStoredOauthCodeVerifier();
            const code = urlParams.get('code');
            const clientId = getOAuthClientId();

            if (!code || !returnedState || !storedState || returnedState !== storedState) {
                throw new Error('OAuth state mismatch. Please try logging in again.');
            }

            if (!codeVerifier || !clientId) {
                throw new Error('OAuth login session expired. Please try logging in again.');
            }

            const response = await fetch('/api/deriv-token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    code,
                    code_verifier: codeVerifier,
                    redirect_uri: getDerivRedirectUri(),
                    client_id: clientId,
                }),
            });

            const tokenPayload = await response.json().catch(() => ({}));
            if (!response.ok || !tokenPayload.access_token) {
                throw new Error(tokenPayload.error_description || tokenPayload.error || 'Deriv token exchange failed.');
            }

            clearStoredOauthState();

            const api = await generateDerivApiInstance();
            if (!api) {
                throw new Error('Failed to create API instance');
            }

            const { authorize, error } = await api.authorize(tokenPayload.access_token);
            api.disconnect();

            if (error) {
                throw new Error(`Authorization failed: ${error.message}`);
            }

            const rawAccounts = Array.isArray(authorize?.account_list) ? authorize.account_list : [authorize];
            const user_accounts = rawAccounts
                .map(account => ({
                    account: getAccountLoginId(account),
                    token: tokenPayload.access_token,
                    currency: getAccountCurrency(account),
                }))
                .filter(account => account.account && !isWalletAccount(account.account));

            if (user_accounts.length === 0) {
                throw new Error(
                    'No valid trading accounts found. Wallet accounts cannot perform trading transactions via API.'
                );
            }

            storeUserAccounts(user_accounts, 'deriv_v1');
            redirectToHome(user_accounts[0].currency);
        };

        const processOAuthTokens = async () => {
            try {
                // Extract OAuth tokens from URL parameters
                const urlParams = new URLSearchParams(window.location.search);
                const tokens: Record<string, string> = {};

                const oauthError = urlParams.get('error_description') || urlParams.get('error');
                if (oauthError) {
                    throw new Error(oauthError);
                }

                if (urlParams.get('code')) {
                    await exchangeAuthorizationCode(urlParams);
                    return;
                }
                
                // Parse all URL parameters
                for (const [key, value] of urlParams.entries()) {
                    tokens[key] = value;
                }

                // Check if we have OAuth tokens
                if (!tokens.acct1 || !tokens.token1) {
                    throw new Error('No OAuth tokens found in URL');
                }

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

                storeUserAccounts(user_accounts, 'legacy_ws');
                redirectToHome(user_accounts[0].currency || 'USD');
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
