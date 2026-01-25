import { removeSessionToken } from '@/utils/session-token-utils';
import { clearAllCopyTradingData } from '@/services/copy-trading-service';

/**
 * Utility functions for authentication-related operations
 */

/**
 * Clears authentication data from local storage and reloads the page
 */
export const clearAuthData = () => {
    localStorage.removeItem('authToken');
    localStorage.removeItem('active_loginid');
    localStorage.removeItem('client.country');
    removeSessionToken();
    localStorage.removeItem('account_type'); // Clear account type when clearing auth data
    localStorage.removeItem('accountsList');
    localStorage.removeItem('clientAccounts');
    localStorage.removeItem('callback_token');
    // Clear copy trading data on logout (includes connection cleanup)
    // Don't await - cleanup happens in background
    clearAllCopyTradingData().catch(() => {
        // Silent failure
    });
};
