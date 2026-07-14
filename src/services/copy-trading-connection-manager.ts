import { generateDerivApiInstance } from '@/external/bot-skeleton/services/api/appId';
import type { CopyTradingToken } from './copy-trading-service';

/**
 * Connection pool manager for copy trading
 * Each token gets its own connection to avoid authorization conflicts
 * Similar to bulk trading where all trades execute simultaneously
 */
class CopyTradingConnectionManager {
    private connections: Map<string, any> = new Map(); // tokenId -> api instance
    private keepAliveTimers: Map<string, NodeJS.Timeout> = new Map();

    /**
     * Get or create a connection for a specific token
     * Keeps connections warm and ready for instant trades
     * OPTIMIZED: Handle connection failures gracefully without showing errors
     */
    async getConnectionForToken(token: CopyTradingToken): Promise<any> {
        const connectionKey = token.id;
        
        // Return existing connection if it's still valid
        if (this.connections.has(connectionKey)) {
            const existingApi = this.connections.get(connectionKey);
            if (existingApi?.connection?.readyState === WebSocket.OPEN) {
                return existingApi;
            }
            // Connection is closed - clean up and create new one
            this.cleanupConnection(connectionKey);
        }

        // Create new connection for this token
        // Use try-catch to handle connection creation failures silently
        let api;
        try {
            api = generateDerivApiInstance();
        } catch (error) {
            // Connection creation failed - return null to skip this token
            return null;
        }

        if (!api || !api.connection) {
            return null;
        }

        this.connections.set(connectionKey, api);

        // Wait for connection to open with proper error handling
        try {
            if (api.connection.readyState === WebSocket.OPEN) {
                this.startKeepAlive(connectionKey, api);
                return api;
            } else if (api.connection.readyState === WebSocket.CONNECTING) {
                await new Promise((resolve, reject) => {
                    let timeoutId: NodeJS.Timeout | null = null;
                    let isResolved = false;

                    const cleanup = () => {
                        if (timeoutId) {
                            clearTimeout(timeoutId);
                            timeoutId = null;
                        }
                    };

                    const checkConnection = () => {
                        if (isResolved) return;
                        
                        if (api.connection.readyState === WebSocket.OPEN) {
                            isResolved = true;
                            cleanup();
                            resolve(true);
                        } else if (
                            api.connection.readyState === WebSocket.CLOSED ||
                            api.connection.readyState === WebSocket.CLOSING
                        ) {
                            isResolved = true;
                            cleanup();
                            // Silent failure - don't reject, just remove connection
                            this.cleanupConnection(connectionKey);
                            resolve(null);
                        } else {
                            setTimeout(checkConnection, 5); // Fast polling
                        }
                    };
                    
                    checkConnection();
                    
                    timeoutId = setTimeout(() => {
                        if (!isResolved) {
                            isResolved = true;
                            cleanup();
                            // Silent failure - don't reject, just remove connection
                            this.cleanupConnection(connectionKey);
                            resolve(null);
                        }
                    }, 2000);
                });
            } else {
                // Connection not started - wait for open event
                await new Promise((resolve, reject) => {
                    let timeoutId: NodeJS.Timeout | null = null;
                    let isResolved = false;

                    const cleanup = () => {
                        if (timeoutId) {
                            clearTimeout(timeoutId);
                            timeoutId = null;
                        }
                    };

                    const onOpen = () => {
                        if (isResolved) return;
                        isResolved = true;
                        api.connection.removeEventListener('open', onOpen);
                        cleanup();
                        resolve(true);
                    };
                    
                    const onError = () => {
                        if (isResolved) return;
                        isResolved = true;
                        api.connection.removeEventListener('open', onOpen);
                        api.connection.removeEventListener('error', onError);
                        cleanup();
                        // Silent failure - don't reject, just remove connection
                        this.cleanupConnection(connectionKey);
                        resolve(null);
                    };

                    api.connection.addEventListener('open', onOpen);
                    api.connection.addEventListener('error', onError);
                    
                    timeoutId = setTimeout(() => {
                        if (!isResolved) {
                            isResolved = true;
                            api.connection.removeEventListener('open', onOpen);
                            api.connection.removeEventListener('error', onError);
                            cleanup();
                            // Silent failure - don't reject, just remove connection
                            this.cleanupConnection(connectionKey);
                            resolve(null);
                        }
                    }, 2000);
                });
            }

            // Check if connection is still valid after waiting
            if (api?.connection?.readyState === WebSocket.OPEN) {
                this.startKeepAlive(connectionKey, api);
                return api;
            } else {
                // Connection failed - cleanup and return null
                this.cleanupConnection(connectionKey);
                return null;
            }
        } catch (error) {
            // Silent failure - cleanup and return null
            this.cleanupConnection(connectionKey);
            return null;
        }
    }

    /**
     * Start keep-alive timer for a connection
     */
    private startKeepAlive(tokenId: string, api: any): void {
        if (this.keepAliveTimers.has(tokenId)) {
            return;
        }

        const timer = setInterval(() => {
            if (api?.connection?.readyState === WebSocket.OPEN) {
                api.send({ time: 1 });
            }
        }, 30000);

        this.keepAliveTimers.set(tokenId, timer);
    }

    /**
     * Cleanup connection for a token
     */
    private cleanupConnection(tokenId: string): void {
        const api = this.connections.get(tokenId);
        if (api) {
            try {
                api.disconnect();
            } catch (e) {
                // Silent cleanup error
            }
            this.connections.delete(tokenId);
        }

        const timer = this.keepAliveTimers.get(tokenId);
        if (timer) {
            clearInterval(timer);
            this.keepAliveTimers.delete(tokenId);
        }
    }

    /**
     * Remove connection for a token (when token is deleted)
     */
    removeConnection(tokenId: string): void {
        this.cleanupConnection(tokenId);
    }

    /**
     * Cleanup all connections
     */
    cleanupAll(): void {
        this.connections.forEach((_, tokenId) => {
            this.cleanupConnection(tokenId);
        });
    }
}

const copyTradingConnectionManager = new CopyTradingConnectionManager();

export default copyTradingConnectionManager;

