import { removeSessionToken } from '@/utils/session-token-utils';
import { clearStoredOauthState } from '@/utils/deriv-oauth';
import { clearAllCopyTradingData } from '@/services/copy-trading-service';
import Cookies from 'js-cookie';

/**
 * Utility functions for authentication-related operations
 */

export const setLoggedInCookie = () => {
    const rootDomain = `.${window.location.hostname.split('.').slice(-2).join('.')}`;

    Cookies.remove('logged_state');
    Cookies.remove('logged_state', { domain: window.location.hostname });
    Cookies.remove('logged_state', { domain: rootDomain });
    Cookies.set('logged_state', 'true', { domain: window.location.hostname });
    Cookies.set('logged_state', 'true', { domain: rootDomain });
    Cookies.set('logged_state', 'true');
};

/**
 * Clears authentication data from local storage and reloads the page
 */
export const clearAuthData = () => {
    clearStoredOauthState();
    localStorage.removeItem('authToken');
    localStorage.removeItem('active_loginid');
    localStorage.removeItem('client.country');
    removeSessionToken();
    localStorage.removeItem('account_type'); // Clear account type when clearing auth data
    localStorage.removeItem('accountsList');
    localStorage.removeItem('clientAccounts');
    localStorage.removeItem('client_account_details');
    localStorage.removeItem('client.accounts');
    localStorage.removeItem('callback_token');
    localStorage.removeItem('session_token');
    localStorage.removeItem('currency');
    localStorage.removeItem('auth.api_mode');
    sessionStorage.removeItem('account_token_map');
    sessionStorage.removeItem('active_loginid');
    sessionStorage.removeItem('first_account_selected');
    sessionStorage.removeItem('first_account_loginid');
    sessionStorage.removeItem('query_param_currency');
    Cookies.remove('logged_state');
    Cookies.remove('logged_state', { domain: window.location.hostname });
    Cookies.remove('logged_state', { domain: `.${window.location.hostname.split('.').slice(-2).join('.')}` });
    Cookies.set('logged_state', 'false');
    // Clear copy trading data on logout (includes connection cleanup)
    // Don't await - cleanup happens in background
    clearAllCopyTradingData().catch(() => {
        // Silent failure
    });
};
