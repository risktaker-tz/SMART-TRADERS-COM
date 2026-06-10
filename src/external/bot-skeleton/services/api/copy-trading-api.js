import { generateDerivApiInstance } from './appId';

class CopyTradingAPI {
    api;
    time_interval = null;
    current_token = null;
    current_loginid = null;

    onsocketclose() {
        this.reconnectIfNotConnected();
    }

    init = async (force_create_connection = false, token = null, loginid = null) => {
        if (!this.api || force_create_connection) {
            if (this.api?.connection) {
                this.api.disconnect();
                this.api.connection.removeEventListener('close', this.onsocketclose.bind(this));
            }
            this.api = await generateDerivApiInstance({ token, accountId: loginid });
            this.api?.connection.addEventListener('close', this.onsocketclose.bind(this));

            // Keep connection alive with periodic time requests
            this.getTime();
        }
        this.getTime();
    };

    getTime() {
        if (!this.time_interval && this.api) {
            this.time_interval = setInterval(() => {
                if (this.api) {
                    this.api.send({ time: 1 });
                }
            }, 30000);
        }
    }

    reconnectIfNotConnected = () => {
        if (this.api?.connection?.readyState && this.api?.connection?.readyState > 1) {
            this.init(true);
        }
    };

    /**
     * Authorize the API connection with a specific account token
     * This ensures the account is authorized before performing copy trading operations
     */
    authorizeAccount = async (token: string, loginid: string) => {
        try {
            // Ensure API is initialized
            if (!this.api || this.current_loginid !== loginid) {
                await this.init(true, token, loginid);
            }

            // Wait for connection to be open
            if (this.api?.connection?.readyState !== WebSocket.OPEN) {
                await new Promise((resolve, reject) => {
                    const timeout = setTimeout(() => {
                        reject(new Error('WebSocket connection timeout'));
                    }, 10000); // 10 second timeout

                    const checkConnection = () => {
                        if (this.api?.connection?.readyState === WebSocket.OPEN) {
                            clearTimeout(timeout);
                            resolve(true);
                        } else if (this.api?.connection?.readyState === WebSocket.CLOSED || this.api?.connection?.readyState === WebSocket.CLOSING) {
                            clearTimeout(timeout);
                            reject(new Error('WebSocket connection failed'));
                        } else {
                            setTimeout(checkConnection, 100);
                        }
                    };
                    checkConnection();
                });
            }

            // If already authorized with this token and loginid, skip re-authorization
            if (this.current_token === token && this.current_loginid === loginid) {
                return { already_authorized: true };
            }

            // Authorize with the token
            const { authorize, error } = await this.api.authorize(token);

            if (error) {
                throw new Error(error.message || 'Failed to authorize account');
            }

            // Store current authorization info
            this.current_token = token;
            this.current_loginid = loginid;

            return authorize;
        } catch (error) {
            console.error('Error authorizing account in copy trading API:', error);
            // Reset authorization state on error
            this.current_token = null;
            this.current_loginid = null;
            throw error;
        }
    };

    /**
     * Send a request after ensuring the account is authorized
     */
    sendWithAuth = async (token: string, loginid: string, request: any) => {
        // First authorize the account
        await this.authorizeAccount(token, loginid);

        // Then send the request
        return await this.api.send(request);
    };
}

const copy_trading_api = new CopyTradingAPI();

export default copy_trading_api;
