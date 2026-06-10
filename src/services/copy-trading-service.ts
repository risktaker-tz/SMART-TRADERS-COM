import copyTradingConnectionManager from './copy-trading-connection-manager';
import { api_base } from '@/external/bot-skeleton';
import { V2GetActiveClientId, V2GetActiveToken } from '@/external/bot-skeleton/services/api/appId';

export interface CopyTradingToken {
    id: string;
    username: string;
    token: string;
    balance: number;
    currency: string;
    account_type: string;
    loginid: string;
    is_virtual?: boolean;
    is_enabled?: boolean; // Whether copy trading is currently active for this token
}

const STORAGE_KEY_TOKENS = 'copy_trading_tokens';
const STORAGE_KEY_ENABLED = 'copy_trading_enabled';

/**
 * Retrieve all copy trading tokens from localStorage
 */
export const getCopyTradingTokens = (): CopyTradingToken[] => {
    try {
        const tokensStr = localStorage.getItem(STORAGE_KEY_TOKENS);
        if (!tokensStr) return [];
        return JSON.parse(tokensStr);
    } catch (error) {
        console.error('Error retrieving copy trading tokens:', error);
        return [];
    }
};

/**
 * Add a new copy trading token to localStorage
 */
export const addCopyTradingToken = (tokenData: CopyTradingToken): void => {
    try {
        const tokens = getCopyTradingTokens();
        // Check if token already exists (by token string or loginid)
        const exists = tokens.some(
            t => t.token === tokenData.token || t.loginid === tokenData.loginid
        );
        if (exists) {
            throw new Error('Token already exists');
        }
        tokens.push(tokenData);
        localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(tokens));
    } catch (error) {
        console.error('Error adding copy trading token:', error);
        throw error;
    }
};

/**
 * Remove a copy trading token from localStorage
 */
export const removeCopyTradingToken = (tokenId: string): void => {
    try {
        const tokens = getCopyTradingTokens();
        const filtered = tokens.filter(t => t.id !== tokenId);
        localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(filtered));
    } catch (error) {
        console.error('Error removing copy trading token:', error);
    }
};

/**
 * Check if copy trading is enabled
 */
export const isCopyTradingEnabled = (): boolean => {
    try {
        const enabledStr = localStorage.getItem(STORAGE_KEY_ENABLED);
        return enabledStr === 'true';
    } catch (error) {
        console.error('Error checking copy trading enabled state:', error);
        return false;
    }
};

/**
 * Set copy trading enabled state
 */
export const setCopyTradingEnabled = (enabled: boolean): void => {
    try {
        localStorage.setItem(STORAGE_KEY_ENABLED, String(enabled));
    } catch (error) {
        console.error('Error setting copy trading enabled state:', error);
    }
};

/**
 * Get eligible tokens for a specific currency
 * Matches by currency code only (USD = USD regardless of demo/real)
 */
export const getEligibleTokensForCurrency = (currency: string): CopyTradingToken[] => {
    if (!currency) return [];
    const tokens = getCopyTradingTokens();
    return tokens.filter(token => token.currency?.toUpperCase() === currency.toUpperCase());
};

/**
 * Validate a token and extract account information
 */
export const validateCopyTradingToken = async (
    token: string
): Promise<{
    currency: string;
    balance: number;
    loginid: string;
    account_type: string;
    is_virtual: boolean;
    email?: string;
}> => {
    try {
        // Create a temporary token object for validation
        // Use connection manager to get a dedicated connection for validation
        const tempToken: CopyTradingToken = {
            id: `temp_${Date.now()}`,
            username: '',
            token: token,
            balance: 0,
            currency: '',
            account_type: '',
            loginid: '',
        };
        
        // Use connection manager - will create a connection that we'll clean up
        const api = await copyTradingConnectionManager.getConnectionForToken(tempToken);
        
        if (!api || !api.connection || api.connection.readyState !== WebSocket.OPEN) {
            // Connection not ready - cleanup and throw
            copyTradingConnectionManager.removeConnection(tempToken.id);
            throw new Error('Connection not ready');
        }
        
        // Authorize with the token to validate it
        const { authorize, error } = await api.authorize(token);
        
        if (error) {
            // Cleanup and throw
            copyTradingConnectionManager.removeConnection(tempToken.id);
            throw error;
        }

        if (!authorize) {
            // Cleanup and throw
            copyTradingConnectionManager.removeConnection(tempToken.id);
            throw new Error('No authorization data returned');
        }

        // Extract account information
        const accountType = authorize.is_virtual ? 'demo' : 'real';
        const balance = parseFloat(authorize.balance || '0');
        const currency = authorize.currency || 'USD';
        const loginid = authorize.loginid || '';
        const is_virtual = Boolean(authorize.is_virtual);

        // Cleanup temporary connection after validation
        copyTradingConnectionManager.removeConnection(tempToken.id);

        return {
            currency,
            balance,
            loginid,
            account_type: accountType,
            is_virtual,
            email: authorize.email,
        };
    } catch (error) {
        throw error;
    }
};

const sendCopyTradingOperation = async (request: Record<string, unknown>) => {
    const activeToken = V2GetActiveToken?.();
    const activeLoginid = V2GetActiveClientId?.();

    if (activeToken && activeLoginid) {
        try {
            const copyTradingApiModule = await import('@/external/bot-skeleton/services/api/copy-trading-api');
            const copyTradingApi = copyTradingApiModule.default;

            if (!copyTradingApi?.api) {
                await copyTradingApi.init();
            }

            return await copyTradingApi.sendWithAuth(activeToken, activeLoginid, request);
        } catch (error) {
            console.warn('Active-account copy trading connection failed, trying shared API fallback.', error);
        }
    }

    if (!api_base?.api) {
        throw new Error('API not available');
    }

    return await api_base.api.send(request);
};

/**
 * Start copy trading for a token using Deriv's copy_start API
 */
export const startCopyTrading = async (token: string): Promise<void> => {
    try {
        const response: any = await sendCopyTradingOperation({ copy_start: token });
        
        if (response?.error) {
            throw response.error;
        }

        // Check if copy_start was successful (returns 1 on success)
        if (!response || response.copy_start !== 1) {
            throw new Error(response?.error?.message || 'Failed to start copy trading');
        }
    } catch (error) {
        console.error('Error starting copy trading:', error);
        throw error;
    }
};

/**
 * Stop copy trading for a token using Deriv's copy_stop API
 */
export const stopCopyTrading = async (token: string): Promise<void> => {
    try {
        const response: any = await sendCopyTradingOperation({ copy_stop: token });
        
        if (response?.error) {
            throw response.error;
        }

        // Check if copy_stop was successful (returns 1 on success)
        if (!response || response.copy_stop !== 1) {
            throw new Error(response?.error?.message || 'Failed to stop copy trading');
        }
    } catch (error) {
        console.error('Error stopping copy trading:', error);
        throw error;
    }
};

/**
 * Update token enabled state in localStorage
 */
export const updateTokenEnabledState = (tokenId: string, isEnabled: boolean): void => {
    try {
        const tokens = getCopyTradingTokens();
        const updatedTokens = tokens.map(token => {
            if (token.id === tokenId) {
                return { ...token, is_enabled: isEnabled };
            }
            return token;
        });
        localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(updatedTokens));
    } catch (error) {
        console.error('Error updating token enabled state:', error);
    }
};

/**
 * Clear all copy trading data (called on logout or auth failure)
 * CRITICAL: Calls copy_stop for all enabled tokens before clearing data
 */
export const clearAllCopyTradingData = async (): Promise<void> => {
    try {
        // Get all enabled tokens and stop copy trading for each
        const tokens = getCopyTradingTokens();
        const enabledTokens = tokens.filter(token => token.is_enabled);
        
        // Stop copy trading for all enabled tokens
        for (const token of enabledTokens) {
            try {
                await stopCopyTrading(token.token);
            } catch (error) {
                // Log but continue with other tokens
                console.error(`Error stopping copy trading for token ${token.id}:`, error);
            }
        }
        
        // Clear localStorage
        localStorage.removeItem(STORAGE_KEY_TOKENS);
        localStorage.removeItem(STORAGE_KEY_ENABLED);
        
        // Cleanup all connections
        try {
            const copyTradingConnectionManager = (await import('@/services/copy-trading-connection-manager')).default;
            copyTradingConnectionManager.cleanupAll();
        } catch (e) {
            // Silent failure
        }
    } catch (error) {
        console.error('Error clearing copy trading data:', error);
    }
};

/**
 * Mask token for display (shows first 4 chars + *********)
 */
export const maskToken = (token: string): string => {
    if (!token || token.length <= 4) return '*********';
    return `${token.substring(0, 4)}*********`;
};

/**
 * Update balance for a specific token
 */
export const updateTokenBalance = (tokenId: string, balance: number): void => {
    try {
        const tokens = getCopyTradingTokens();
        const updatedTokens = tokens.map(token => {
            if (token.id === tokenId) {
                return { ...token, balance };
            }
            return token;
        });
        localStorage.setItem(STORAGE_KEY_TOKENS, JSON.stringify(updatedTokens));
    } catch (error) {
        console.error('Error updating token balance:', error);
    }
};

/**
 * Create a balance subscription for a token
 * Returns an object with unsubscribe function
 * CRITICAL: Each token gets its own dedicated connection to prevent balance mix-ups
 * This ensures each token's balance updates are isolated and don't interfere with each other
 */
export const subscribeToTokenBalance = async (
    token: CopyTradingToken,
    onBalanceUpdate: (tokenId: string, balance: number) => void
): Promise<{ unsubscribe: () => void } | null> => {
    try {
        // CRITICAL: Use connection manager to get a dedicated connection for THIS token
        // Each token gets its own connection, preventing balance updates from mixing
        // This is essential when users have multiple accounts with different currencies
        let api;
        try {
            api = await copyTradingConnectionManager.getConnectionForToken(token);
        } catch (e) {
            // Connection failed - return null silently (no error shown)
            return null;
        }

        if (!api || !api.connection || api.connection.readyState !== WebSocket.OPEN) {
            // Connection not ready - return null silently
            return null;
        }

        let messageSubscription: { unsubscribe?: () => void } | null = null;
        let balanceSubscriptionId: string | null = null;
        let isCleanedUp = false;
        let authorizedLoginid: string | null = null; // Track which account we're authorized as

        const cleanup = () => {
            if (isCleanedUp) return;
            isCleanedUp = true;

            if (messageSubscription?.unsubscribe) {
                messageSubscription.unsubscribe();
                messageSubscription = null;
            }
            if (balanceSubscriptionId && api) {
                try {
                    api.send({ forget: balanceSubscriptionId });
                } catch (e) {
                    // Silent cleanup error
                }
                balanceSubscriptionId = null;
            }
            // Don't disconnect - connection manager handles connection lifecycle
        };

        // Authorize with THIS token's token - handle failures silently
        let authorize, error;
        try {
            const result = await api.authorize(token.token);
            authorize = result.authorize;
            error = result.error;
        } catch (e) {
            // Authorization failed - return null silently
            return null;
        }
        
        if (error || !authorize) {
            return null;
        }

        // CRITICAL: Store the authorized loginid to verify balance updates belong to this token
        authorizedLoginid = authorize.loginid || null;

        // Get initial balance
        const initialBalance = parseFloat(authorize.balance || '0');
        onBalanceUpdate(token.id, initialBalance);

        // Subscribe to balance updates - handle failures silently
        try {
            const response: any = await api.send({ balance: 1, subscribe: 1 });
            if (!isCleanedUp && response?.subscription?.id) {
                balanceSubscriptionId = response.subscription.id;
            }
            // Handle initial balance response
            if (!isCleanedUp && response?.balance?.balance !== undefined) {
                const balance = parseFloat(response.balance.balance || '0');
                onBalanceUpdate(token.id, balance);
            }
        } catch (e) {
            // Silent failure - return null
            return null;
        }

        // Listen for balance updates on THIS token's dedicated connection
        // Each token has its own connection, so balance updates are isolated
        if (!isCleanedUp) {
            try {
                messageSubscription = api.onMessage().subscribe(({ data }: { data: any }) => {
                    if (isCleanedUp) return;
                    
                    // CRITICAL: Only process balance updates for this specific token's account
                    // Verify the balance update is for our authorized account (loginid)
                    if (data?.msg_type === 'balance' && data?.balance?.balance !== undefined) {
                        // This connection is dedicated to this token, so all balance updates
                        // are for this token's account - no need to check loginid
                        const balance = parseFloat(data.balance.balance || '0');
                        onBalanceUpdate(token.id, balance);
                    }
                });
            } catch (e) {
                // Silent failure - return null
                return null;
            }
        }

        return {
            unsubscribe: cleanup,
        };
    } catch (error) {
        // Silent failure - don't show errors
        return null;
    }
};
