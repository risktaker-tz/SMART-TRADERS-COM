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

const getCopyTradingApi = async () => {
    const copy_trading_api = await import('@/external/bot-skeleton/services/api/copy-trading-api');

    if (!copy_trading_api.default?.api) {
        await copy_trading_api.default.init();
    }

    return copy_trading_api.default;
};

const getCopyTokenName = (loginid: string) => `smart_traders_copy_${loginid}`.slice(0, 32);

const extractTokenFromResponse = (response: any, tokenName: string): string => {
    const tokens = response?.api_token?.tokens || [];
    const matchingToken = tokens.find((token: any) => token?.display_name === tokenName && token?.token);
    return matchingToken?.token || '';
};

const createOrGetReadOnlyCopyToken = async (apiToken: string, loginid: string): Promise<string> => {
    const copyTradingApi = await getCopyTradingApi();
    const tokenName = getCopyTokenName(loginid);

    const listResponse = await copyTradingApi.sendWithAuth(apiToken, loginid, {
        api_token: 1,
        loginid,
    });

    if (listResponse?.error) {
        throw new Error(listResponse.error.message || 'Failed to read copy trading tokens.');
    }

    const existingToken = extractTokenFromResponse(listResponse, tokenName);
    if (existingToken) return existingToken;

    const createResponse = await copyTradingApi.sendWithAuth(apiToken, loginid, {
        api_token: 1,
        loginid,
        new_token: tokenName,
        new_token_scopes: ['read'],
        valid_for_current_ip_only: 0,
    });

    if (createResponse?.error) {
        throw new Error(createResponse.error.message || 'Failed to create a read-only copier token.');
    }

    const createdToken = extractTokenFromResponse(createResponse, tokenName);

    if (!createdToken) {
        throw new Error('Copy access was enabled, but Deriv did not return a copier token.');
    }

    return createdToken;
};

const getCopyTradingUnsupportedMessage = () =>
    'Deriv did not allow copy-sharing or copier-token generation from this session. Please enable copy trading from a supported real account and create a read-only API token in Deriv, then share that token with copiers.';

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

        const copyTradingApi = await getCopyTradingApi();
        
        // Authorize the account and call set_settings API to enable copying
        const response = await copyTradingApi.sendWithAuth(apiToken, loginid, {
            set_settings: 1,
            allow_copiers: 1,
            loginid: loginid,
        });
        
        if (response.error) {
            throw new Error(
                response.error.message === 'Unrecognised request'
                    ? getCopyTradingUnsupportedMessage()
                    : response.error.message || 'Failed to enable copying'
            );
        }

        const states = getTraderAccountStates();

        let copiersToken = '';
        try {
            copiersToken = await createOrGetReadOnlyCopyToken(apiToken, loginid);
        } catch (tokenError) {
            states[loginid] = {
                loginid,
                is_copying_enabled: true,
                copiers_token: '',
            };

            saveTraderAccountStates(states);

            const tokenErrorMessage = tokenError instanceof Error ? tokenError.message : '';
            throw new Error(
                tokenErrorMessage === 'Unrecognised request'
                    ? getCopyTradingUnsupportedMessage()
                    : tokenErrorMessage || 'Copy sharing was enabled, but a copier token could not be generated automatically.'
            );
        }

        states[loginid] = {
            loginid,
            is_copying_enabled: true,
            copiers_token: copiersToken,
        };
        
        saveTraderAccountStates(states);
        
        return copiersToken;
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

        const copyTradingApi = await getCopyTradingApi();
        
        // Authorize the account and call set_settings API to disable copying
        const response = await copyTradingApi.sendWithAuth(apiToken, loginid, {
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
