// Trader-focused copy trading service

export interface TraderAccount {
    loginid: string;
    currency: string;
    balance: number;
    is_virtual: number;
    is_copying_enabled: boolean;
    copiers_token: string;
}

export interface TraderAccountState {
    loginid: string;
    is_copying_enabled: boolean;
    copiers_token: string;
}

const STORAGE_KEY_TRADER_ACCOUNTS = 'trader_accounts_states';

/**
 * Get trader account states from localStorage
 */
export const getTraderAccountStates = (): Record<string, TraderAccountState> => {
    try {
        const statesStr = localStorage.getItem(STORAGE_KEY_TRADER_ACCOUNTS);
        if (!statesStr) return {};
        return JSON.parse(statesStr);
    } catch (error) {
        console.error('Error retrieving trader account states:', error);
        return {};
    }
};

/**
 * Save trader account states to localStorage
 */
export const saveTraderAccountStates = (states: Record<string, TraderAccountState>): void => {
    try {
        localStorage.setItem(STORAGE_KEY_TRADER_ACCOUNTS, JSON.stringify(states));
    } catch (error) {
        console.error('Error saving trader account states:', error);
    }
};

export const validateTokenFormat = (token: string): boolean => {
    if (!token || typeof token !== 'string') {
        return false;
    }

    const trimmedToken = token.trim();
    const tokenRegex = /^[A-Za-z0-9._~+\-/=\s-]{10,4096}$/;
    
    if (trimmedToken.length < 10 || trimmedToken.length > 4096) {
        return false;
    }

    return tokenRegex.test(token);
};

/**
 * Get API token for an account from localStorage
 */
export const getAccountToken = (loginid: string): string | null => {
    try {
        const candidates: Array<string | null | undefined> = [];

        try {
            const accountTokenMap = JSON.parse(sessionStorage.getItem('account_token_map') || '{}');
            candidates.push(accountTokenMap?.[loginid]);
        } catch (error) {
            // Continue to the next storage location.
        }

        const accountsListStr = localStorage.getItem('accountsList');
        if (accountsListStr) {
            try {
                const accountsList = JSON.parse(accountsListStr);
                candidates.push(accountsList?.[loginid]);
            } catch (error) {
                // Continue to the next storage location.
            }
        }

        try {
            const clientAccounts = JSON.parse(localStorage.getItem('clientAccounts') || '{}');
            candidates.push(clientAccounts?.[loginid]?.token);
        } catch (error) {
            // Continue to the next storage location.
        }

        if (localStorage.getItem('auth.api_mode') === 'deriv_v1' || localStorage.getItem('active_loginid') === loginid) {
            candidates.push(localStorage.getItem('session_token'));
            candidates.push(localStorage.getItem('authToken'));
        }

        const token = candidates.find(candidate => {
            if (!candidate || typeof candidate !== 'string') return false;
            const trimmedCandidate = candidate.trim();
            return trimmedCandidate !== loginid && validateTokenFormat(trimmedCandidate);
        });

        return token?.trim() || null;
    } catch (error) {
        console.error('Error retrieving account token:', error);
        return null;
    }
};

/**
 * Enable copying for a trader account
 */
export const enableCopyingForAccount = async (loginid: string): Promise<string> => {
    try {
        // Retrieve the actual API token from localStorage
        const apiToken = getAccountToken(loginid);
        
        if (!apiToken) {
            throw new Error(`API token not found for account ${loginid}. Please ensure you are logged in.`);
        }
        
        if (!validateTokenFormat(apiToken) || apiToken === loginid) {
            throw new Error(`A valid Deriv copy trading token was not found for account ${loginid}. Please switch to this account or log in again.`);
        }

        // Import copy trading API (dedicated connection for copy trading operations)
        const copy_trading_api = await import('@/external/bot-skeleton/services/api/copy-trading-api');
        
        // Ensure API is initialized
        if (!copy_trading_api.default?.api) {
            await copy_trading_api.default.init();
        }
        
        // Authorize the account and call set_settings API to enable copying
        const response = await copy_trading_api.default.sendWithAuth(apiToken, loginid, {
            set_settings: 1,
            allow_copiers: 1,
            loginid: loginid,
        });
        
        if (response.error) {
            throw new Error(response.error.message || 'Failed to enable copying');
        }
        
        const states = getTraderAccountStates();
        
        states[loginid] = {
            loginid,
            is_copying_enabled: true,
            copiers_token: apiToken,
        };
        
        saveTraderAccountStates(states);
        
        return apiToken;
    } catch (error) {
        console.error('Error enabling copying for account:', error);
        throw error;
    }
};

/**
 * Disable copying for a trader account
 */
export const disableCopyingForAccount = async (loginid: string): Promise<void> => {
    try {
        // Retrieve the actual API token from localStorage
        const apiToken = getAccountToken(loginid);
        
        if (!apiToken) {
            throw new Error(`API token not found for account ${loginid}. Please ensure you are logged in.`);
        }

        // Import copy trading API (dedicated connection for copy trading operations)
        const copy_trading_api = await import('@/external/bot-skeleton/services/api/copy-trading-api');
        
        // Ensure API is initialized
        if (!copy_trading_api.default?.api) {
            await copy_trading_api.default.init();
        }
        
        // Authorize the account and call set_settings API to disable copying
        const response = await copy_trading_api.default.sendWithAuth(apiToken, loginid, {
            set_settings: 1,
            allow_copiers: 0,
            loginid: loginid,
        });
        
        if (response.error) {
            throw new Error(response.error.message || 'Failed to disable copying');
        }
        
        const states = getTraderAccountStates();
        
        states[loginid] = {
            loginid,
            is_copying_enabled: false,
            copiers_token: '',
        };
        
        saveTraderAccountStates(states);
    } catch (error) {
        console.error('Error disabling copying for account:', error);
        throw error;
    }
};

/**
 * Clear all trader data (called on logout)
 */
export const clearAllTraderData = async (): Promise<void> => {
    try {
        // Get all enabled accounts and disable them
        const states = getTraderAccountStates();
        
        // For each enabled account, call API to set allow_copiers: 0
        const disablePromises = Object.keys(states).map(async (loginid) => {
            if (states[loginid].is_copying_enabled) {
                try {
                    await disableCopyingForAccount(loginid);
                } catch (error) {
                    console.error(`Error disabling copying for ${loginid}:`, error);
                }
            }
        });
        
        // Wait for all disable operations to complete
        await Promise.allSettled(disablePromises);
        
        // Clear localStorage
        localStorage.removeItem(STORAGE_KEY_TRADER_ACCOUNTS);
    } catch (error) {
        console.error('Error clearing trader data:', error);
    }
};

/**
 * Copy text to clipboard
 */
export const copyToClipboard = async (text: string): Promise<boolean> => {
    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        } else {
            // Fallback for older browsers
            const textArea = document.createElement('textarea');
            textArea.value = text;
            document.body.appendChild(textArea);
            textArea.select();
            const success = document.execCommand('copy');
            document.body.removeChild(textArea);
            return success;
        }
    } catch (error) {
        console.error('Error copying to clipboard:', error);
        return false;
    }
};
