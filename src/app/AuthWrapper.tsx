import React from 'react';
import Cookies from 'js-cookie';
import ErrorModal from '@/components/error-modal';
import PageError from '@/components/page-error';
import PersistentSplashScreen from '@/components/persistent-splash-screen';
import { InitializationProvider, useInitialization } from '@/contexts/initialization-context';
import { getAuthError, getDefaultError } from '@/components/shared/utils/constants/error';
import { api_base } from '@/external/bot-skeleton';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { TAuthData } from '@/types/api-types';
import { clearAuthData } from '@/utils/auth-utils';
import { localize } from '@deriv-com/translations';
import { URLUtils } from '@deriv-com/utils';
import App from './App';
import { upsertUserActivity, getCachedEmail, setCachedEmail } from '@/utils/supabase/userActivity';

const setLocalStorageToken = async (
    loginInfo: URLUtils.LoginInfo[],
    paramsToDelete: string[],
    setIsAuthComplete: React.Dispatch<React.SetStateAction<boolean>>,
    setTokenError: React.Dispatch<React.SetStateAction<string | null>>,
    setIsAuthError: React.Dispatch<React.SetStateAction<boolean>>
) => {
    // Helper function to check if account is a wallet account (VRW or CRW)
    // Wallet accounts cannot perform trading transactions via API
    const isWalletAccount = (account: string): boolean => {
        const upperAccount = account.toUpperCase();
        return upperAccount.startsWith('VRW') || upperAccount.startsWith('CRW');
    };

    // Extract token and account_type from URL params
    const urlParams = new URLSearchParams(window.location.search);
    const regularToken = urlParams.get('token');
    const accountType = urlParams.get('account_type');

    // Only save account_type when BOTH token and account_type are present
    if (regularToken && accountType) {
        localStorage.setItem('account_type', accountType);
    }
    // If no token or account_type, don't save anything - will fallback to demo server

    // Check for OAuth tokens (acct1, token1, cur1, etc.)
    const token = urlParams.get('token1');
    const account = urlParams.get('acct1');

    // Process OAuth tokens if present
    if (token && account) {
        try {
            // Parse ALL accounts from URL parameters as per Deriv docs
            const user_accounts: Array<{account: string, token: string, currency: string}> = [];
            let accountIndex = 1;
            
            while (urlParams.get(`acct${accountIndex}`) && urlParams.get(`token${accountIndex}`)) {
                const account = urlParams.get(`acct${accountIndex}`);
                const accountToken = urlParams.get(`token${accountIndex}`);
                const currency = urlParams.get(`cur${accountIndex}`);
                
                if (account && accountToken) {
                    // Filter out wallet accounts (VRW/CRW) as they cannot trade via API
                    if (!isWalletAccount(account)) {
                        user_accounts.push({
                            account,
                            token: accountToken,
                            currency: currency || 'USD'
                        });
                    }
                }
                accountIndex++;
            }
            
            if (user_accounts.length === 0) {
                throw new Error('No valid trading accounts found. All accounts are wallet accounts (VRW/CRW) which cannot perform trading transactions via API.');
            }
            
            // Initialize api_base if not already initialized
            if (!api_base?.api) {
                await api_base.init();
            }
            
            if (api_base?.api) {
                // Wait for WebSocket connection to be ready
                if (api_base.api.connection?.readyState !== WebSocket.OPEN) {
                    await new Promise((resolve) => {
                        const checkConnection = () => {
                            if (api_base.api?.connection?.readyState === WebSocket.OPEN) {
                                resolve(true);
                            } else {
                                setTimeout(checkConnection, 100);
                            }
                        };
                        checkConnection();
                    });
                }
                
                // Authorize ALL accounts to get their details
                const allAccountDetails: TAuthData[] = [];
                const allAccountList: any[] = [];
                const accountTokenMap: Record<string, string> = {}; // Store token mapping for account switching
                const accountListMap: Record<string, any> = {}; // Map to track unique accounts by loginid
                
                for (const account of user_accounts) {
                    try {
                        const { authorize, error } = await api_base.api.authorize(account.token);
                        
                        if (error) {
                            if (error.code === 'InvalidToken') {
                                continue;
                            }
                            // Continue with other accounts even if one fails
                            continue;
                        }
                        
                        // Store account details
                        allAccountDetails.push(authorize);
                        
                        // Store token mapping for account switching (temporary, in memory only)
                        accountTokenMap[authorize.loginid] = account.token;
                        
                        // Extract accounts from the account_list in authorize response
                        // Filter out wallet accounts (VRW/CRW) as they cannot trade via API
                        if (authorize.account_list && Array.isArray(authorize.account_list)) {
                            authorize.account_list.forEach((acc: any) => {
                                // Filter out wallet accounts and avoid duplicates
                                if (!isWalletAccount(acc.loginid) && !accountListMap[acc.loginid]) {
                                    accountListMap[acc.loginid] = {
                                        loginid: acc.loginid,
                                        currency: acc.currency || authorize.currency,
                                        is_virtual: acc.is_virtual || 0,
                                        account_type: acc.account_type,
                                        broker: acc.broker,
                                        landing_company_name: acc.landing_company_name,
                                        account_category: acc.account_category,
                                        // Note: balance will be fetched separately using balance API
                                        balance: 0,
                                    };
                                    allAccountList.push(accountListMap[acc.loginid]);
                                }
                            });
                        } else {
                            // Fallback: if no account_list, use the authorize object directly
                            // Filter out wallet accounts (VRW/CRW) as they cannot trade via API
                            if (!isWalletAccount(authorize.loginid) && !accountListMap[authorize.loginid]) {
                                const accountInfo = {
                                    loginid: authorize.loginid,
                                    currency: authorize.currency,
                                    is_virtual: authorize.is_virtual || 0,
                                    account_type: authorize.account_type,
                                    broker: authorize.broker,
                                    landing_company_name: authorize.landing_company_name,
                                    balance: 0,
                                };
                                accountListMap[authorize.loginid] = accountInfo;
                                allAccountList.push(accountInfo);
                            }
                        }
                        
                    } catch (error) {
                        // Continue with other accounts
                        continue;
                    }
                }
                
                if (allAccountDetails.length === 0) {
                    throw new Error('Failed to authorize any accounts');
                }
                
                // Use the first successfully authorized account as the active one
                const activeAccountDetails = allAccountDetails[0];
                
                // Store country info
                localStorage.setItem('client.country', activeAccountDetails.country);
                
                // Delegate ALL account management to ClientStore (single source of truth)
                const { default: ClientStore } = await import('@/stores/client-store');
                const clientStore = new ClientStore();
                const result = clientStore.initializeAccountsFromAuth(allAccountDetails, accountTokenMap);
                
                if (!result) {
                    throw new Error('Failed to initialize accounts in ClientStore');
                }
                
                // Emit api.authorize event for other components (ClientStore already set global state)
                globalObserver.emit('api.authorize', {
                    account_list: allAccountList,
                    current_account: {
                        loginid: activeAccountDetails.loginid,
                        currency: activeAccountDetails.currency,
                        is_virtual: activeAccountDetails.is_virtual,
                        balance: activeAccountDetails.balance,
                    },
                });
                
                // Mark that we've just completed first account selection (prevent App.tsx override)
                sessionStorage.setItem('first_account_selected', 'true');
                sessionStorage.setItem('first_account_loginid', activeAccountDetails.loginid);
                
                // Clear URL parameters after successful authorization
                URLUtils.filterSearchParams(paramsToDelete);
                
                // Capture and cache email once, then mark active in Supabase
                try {
                    let email = getCachedEmail();
                    if (!email) {
                        const resp = await api_base.api.send({ get_settings: 1 });
                        email = resp?.get_settings?.email ?? '';
                        if (email) setCachedEmail(email);
                    }
                    if (email) {
                        await upsertUserActivity(email, true);
                    }
                } catch (e) {
                    // Silently handle email/activity capture errors
                }

                // Set auth complete to proceed to main app
                setIsAuthComplete(true);
                setIsAuthError(false);
            } else {
                throw new Error('Failed to create API instance');
            }
        } catch (error) {
            setTokenError(getDefaultError().description);
            setIsAuthError(false);
        }
    } else if (loginInfo.length) {
        // Handle regular loginInfo (non-OAuth)
        URLUtils.filterSearchParams(paramsToDelete);

        try {
            // Initialize api_base if not already initialized
            if (!api_base?.api) {
                await api_base.init();
            }
            
            // Use existing API base instance
            if (api_base?.api) {
                const { authorize, error } = await api_base.api.authorize(loginInfo[0].token);
                if (error) {
                    // Check if the error is due to an invalid token
                    if (error.code === 'InvalidToken') {
                        // Set error message to show PageError for auth errors
                        setTokenError(getAuthError().description);
                        setIsAuthError(true);
                        setIsAuthComplete(true);

                        // Don't emit InvalidToken event to prevent automatic reloads from other handlers
                        // Only clear auth data if user is logged out
                        if (Cookies.get('logged_state') === 'false') {
                            // If the user is not logged out, we need to clear the local storage
                            clearAuthData();
                        }
                        return; // Don't proceed with token storage
                    } else {
                        // Handle other API errors - use existing modal behavior
                        setTokenError(getDefaultError().description);
                        setIsAuthError(false);
                        setIsAuthComplete(true);
                        return;
                    }
                } else {
                    // Store country info
                    localStorage.setItem('client.country', authorize.country);
                    
                    // Delegate to ClientStore
                    const { default: ClientStore } = await import('@/stores/client-store');
                    const clientStore = new ClientStore();
                    
                    // Build token map
                    const firstId = authorize?.account_list[0]?.loginid;
                    const filteredTokens = loginInfo.filter(token => token.loginid === firstId);
                    
                    if (filteredTokens.length) {
                        const token = filteredTokens[0].token;
                        const loginid = filteredTokens[0].loginid;
                        const accountTokenMap = { [loginid]: token };
                        
                        clientStore.initializeAccountsFromAuth([authorize], accountTokenMap);
                        // Capture and cache email once, then mark active in Supabase
                        try {
                            let email = getCachedEmail();
                            if (!email) {
                                const resp = await api_base.api.send({ get_settings: 1 });
                                email = resp?.get_settings?.email ?? '';
                                if (email) setCachedEmail(email);
                            }
                            if (email) {
                                await upsertUserActivity(email, true);
                            }
                        } catch (e) {
                            // Silently handle email/activity capture errors
                        }
                        return;
                    }
                }
            } else {
                // Fallback: No API available, store directly
                const token = loginInfo[0].token;
                const loginid = loginInfo[0].loginid;
                const accountTokenMap = { [loginid]: token };
                
                const { default: ClientStore } = await import('@/stores/client-store');
                const clientStore = new ClientStore();
                // Create minimal auth data
                const minimalAuthData = {
                    loginid,
                    token,
                    currency: 'USD',
                    balance: 0,
                    is_virtual: 0,
                    account_list: [{ loginid, currency: 'USD', is_virtual: 0 }],
                } as any;
                
                clientStore.initializeAccountsFromAuth([minimalAuthData], accountTokenMap);
            }
        } catch (error) {
            setTokenError(getDefaultError().description);
            setIsAuthError(false);
        }
    } else {
        // No tokens in URL, check if we have stored tokens from previous session
        const storedTokens = sessionStorage.getItem('account_token_map');
        
        if (storedTokens) {
            try {
                const accountTokenMap = JSON.parse(storedTokens);
                const accountsToReauthorize = Object.entries(accountTokenMap).map(([account, token]) => ({
                    account,
                    token,
                    currency: localStorage.getItem('currency') || 'USD'
                }));
                
                // Initialize api_base if needed
                if (!api_base?.api) {
                    await api_base.init();
                }
                
                if (api_base?.api) {
                    // Wait for WebSocket connection
                    if (api_base.api.connection?.readyState !== WebSocket.OPEN) {
                        await new Promise((resolve) => {
                            const checkConnection = () => {
                                if (api_base.api?.connection?.readyState === WebSocket.OPEN) {
                                    resolve(true);
                                } else {
                                    setTimeout(checkConnection, 100);
                                }
                            };
                            checkConnection();
                        });
                    }
                    
                    // Re-authorize ALL accounts
                    const allAccountDetails: TAuthData[] = [];
                    const allAccountList: any[] = [];
                    const accountListMap: Record<string, any> = {};
                    const accountTokenMap: Record<string, string> = {}; // Track tokens for re-authorization
                    
                    for (const { account, token } of accountsToReauthorize) {
                        try {
                            const { authorize, error } = await api_base.api.authorize(token);
                            
                            if (error) {
                                continue;
                            }
                            
                            allAccountDetails.push(authorize);
                            
                            // Store token mapping for account switching
                            accountTokenMap[authorize.loginid] = token as string;
                            
                            // Extract accounts from account_list
                            // Filter out wallet accounts (VRW/CRW) as they cannot trade via API
                            if (authorize.account_list && Array.isArray(authorize.account_list)) {
                                authorize.account_list.forEach((acc: any) => {
                                    // Filter out wallet accounts and avoid duplicates
                                    if (!isWalletAccount(acc.loginid) && !accountListMap[acc.loginid]) {
                                        accountListMap[acc.loginid] = {
                                            loginid: acc.loginid,
                                            currency: acc.currency || authorize.currency,
                                            is_virtual: acc.is_virtual || 0,
                                            account_type: acc.account_type,
                                            broker: acc.broker,
                                            landing_company_name: acc.landing_company_name,
                                            balance: 0,
                                        };
                                        allAccountList.push(accountListMap[acc.loginid]);
                                    }
                                });
                            }
                        } catch (error) {
                            continue;
                        }
                    }
                    
                    if (allAccountDetails.length > 0) {
                        const activeAccountDetails = allAccountDetails[0];
                        
                        // Store country info
                        localStorage.setItem('client.country', activeAccountDetails.country);
                        
                        // Delegate ALL account management to ClientStore (single source of truth)
                        const { default: ClientStore } = await import('@/stores/client-store');
                        const clientStore = new ClientStore();
                        const result = clientStore.initializeAccountsFromAuth(allAccountDetails, accountTokenMap);
                        
                        if (!result) {
                            // Fall through to unauthenticated state
                        } else {
                            // Emit api.authorize event for other components
                            globalObserver.emit('api.authorize', {
                                account_list: allAccountList,
                                current_account: {
                                    loginid: activeAccountDetails.loginid,
                                    currency: activeAccountDetails.currency,
                                    is_virtual: activeAccountDetails.is_virtual,
                                    balance: activeAccountDetails.balance,
                                },
                            });
                            
                            // Mark that we've just completed first account selection
                            sessionStorage.setItem('first_account_selected', 'true');
                            sessionStorage.setItem('first_account_loginid', activeAccountDetails.loginid);
                        }
                        setIsAuthComplete(true);
                        setIsAuthError(false);
                        return; // Success - exit
                    }
                }
            } catch (error) {
                // Fall through to normal auth flow below
            }
        }
        
        // No stored tokens or re-authorization failed - proceed without authentication
        setIsAuthComplete(true);
        setIsAuthError(false);
        
        // Set up listener for manual login to trigger re-authorization
        const { observer } = require('@/external/bot-skeleton/utils/observer');
        observer.register('manual_login_success', async () => {
            const { api_base } = require('@/external/bot-skeleton/services/api/api-base');
            if (api_base?.reauthorizeOnLogin) {
                await api_base.reauthorizeOnLogin();
            }
        });
    }
};

const AuthWrapperContent = () => {
    const [isAuthComplete, setIsAuthComplete] = React.useState(false);
    const [tokenError, setTokenError] = React.useState<string | null>(null);
    const [isAuthError, setIsAuthError] = React.useState(false);
    const { loginInfo, paramsToDelete } = URLUtils.getLoginInfoFromURL();
    const hasInitialized = React.useRef(false);
    const { setAuthComplete: setAuthCompleteInContext } = useInitialization();

    // Sync auth state to initialization context
    React.useEffect(() => {
        setAuthCompleteInContext(isAuthComplete);
    }, [isAuthComplete, setAuthCompleteInContext]);

    React.useEffect(() => {
        const initializeAuth = async () => {
            if (hasInitialized.current) return; // Prevent multiple calls
            hasInitialized.current = true;
            
            await setLocalStorageToken(loginInfo, paramsToDelete, setIsAuthComplete, setTokenError, setIsAuthError);
            URLUtils.filterSearchParams(['lang']);
            setIsAuthComplete(true);
        };

        initializeAuth();
    }, []); // Empty dependency array - only run once

    // Listen for InvalidToken events from URL parameter token exchange
    React.useEffect(() => {
        const handleInvalidToken = () => {
            // Show error page for invalid URL parameter tokens
            setTokenError(getAuthError().description);
            setIsAuthError(true);
            setIsAuthComplete(true);
        };

        globalObserver.register('InvalidToken', handleInvalidToken);

        return () => {
            globalObserver.unregister('InvalidToken', handleInvalidToken);
        };
    }, [setAuthCompleteInContext]);

    // Show error page if there's an authentication error
    if (tokenError && isAuthError) {
        const authError = getAuthError();
        return (
            <PageError
                header={authError.header}
                messages={[authError.description]}
                redirect_labels={[authError.cta_label]}
                redirect_urls={[window.location.origin]}
                should_redirect={false}
                buttonOnClick={() => {
                    // Clear auth data and redirect to login only when user clicks the button
                    clearAuthData();
                    window.location.href = window.location.origin;
                }}
            />
        );
    }

    // Show error modal for other types of errors (keep existing behavior for non-auth errors)
    if (tokenError) {
        return <ErrorModal messages={[tokenError]} />;
    }

    if (!isAuthComplete) {
        return null; // Persistent splash screen will be shown
    }

    // Check if user is not logged in early to show landing page immediately
    // This prevents white page flash
    const accountsList = typeof window !== 'undefined' ? localStorage.getItem('accountsList') : null;
    const hasAccounts = accountsList && Object.keys(JSON.parse(accountsList || '{}')).length > 0;
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    const isCallbackPage = pathname === '/callback';
    const isEndpointPage = pathname.includes('endpoint');
    const isAdminPage = pathname.startsWith('/admin_001');
    
    // If no accounts and not on special routes, render App which will show landing page
    // The Layout component will handle showing landing page
    return <App />;
};

export const AuthWrapper = () => {
    return (
        <InitializationProvider>
            <PersistentSplashScreen />
            <AuthWrapperContent />
        </InitializationProvider>
    );
};
