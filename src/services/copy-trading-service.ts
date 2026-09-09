import { V2GetActiveClientId, V2GetActiveToken } from '@/external/bot-skeleton/services/api/appId';

export type CopyTradingStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export interface CopyTradingToken {
    id: string;
    username: string;
    token: string;
    balance: number;
    currency: string;
    account_type: string;
    loginid: string;
    is_virtual?: boolean;
    is_enabled?: boolean;
}

export interface CopyTradingProfile {
    id: string;
    public_code: string;
    display_name: string;
    is_enabled: boolean;
}

export interface CopyTradingSubscription {
    id: string;
    trader_profile_id: string;
    trader_name: string;
    trader_code: string;
    copier_loginid: string;
    copier_account_type: 'demo' | 'real';
    copier_currency: string;
    max_stake: number;
    status: CopyTradingStatus;
    is_enabled: boolean;
    updated_at: string;
}

export interface CopyTradingOverview {
    account: { loginid: string; account_type: 'demo' | 'real' };
    profile: CopyTradingProfile | null;
    followers: CopyTradingSubscription[];
    copying: CopyTradingSubscription[];
}

const LEGACY_STORAGE_KEYS = ['copy_trading_tokens', 'copy_trading_enabled', 'trader_accounts_states'];
const SHARING_STORAGE_PREFIX = 'copy_trading_sharing:';
const notifiedTransactions = new Set<string>();

const getAuth = () => {
    const token = V2GetActiveToken?.();
    const loginid = V2GetActiveClientId?.();
    if (!token || !loginid) throw new Error('Sign in to a Deriv account to use copy trading.');
    return { token, loginid };
};

const request = async <T>(action: string, args: Record<string, unknown> = {}): Promise<T> => {
    const { token, loginid } = getAuth();
    const response = await fetch('/api/copy-trading', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, loginid, ...args }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Copy trading request failed.');
    return payload as T;
};

const setSharingMarker = (loginid: string, enabled: boolean) => {
    try {
        sessionStorage.setItem(`${SHARING_STORAGE_PREFIX}${loginid}`, String(enabled));
    } catch {
        // Storage is an optimization only. Server authorization remains authoritative.
    }
};

export const getCopyTradingOverview = async (): Promise<CopyTradingOverview> => {
    const overview = await request<CopyTradingOverview>('overview');
    setSharingMarker(overview.account.loginid, Boolean(overview.profile?.is_enabled));
    return overview;
};

export const createTraderProfile = async (displayName: string): Promise<CopyTradingProfile> => {
    const { profile } = await request<{ profile: CopyTradingProfile }>('create_profile', { display_name: displayName });
    const { loginid } = getAuth();
    setSharingMarker(loginid, profile.is_enabled);
    return profile;
};

export const setTraderSharingEnabled = async (enabled: boolean): Promise<CopyTradingProfile | null> => {
    const { profile } = await request<{ profile: CopyTradingProfile | null }>('set_profile_enabled', { enabled });
    const { loginid } = getAuth();
    setSharingMarker(loginid, Boolean(profile?.is_enabled));
    return profile;
};

export const submitCopyRequest = async (args: {
    traderCode: string;
    copierToken: string;
    maxStake: number;
}): Promise<CopyTradingSubscription> => {
    const { subscription } = await request<{ subscription: CopyTradingSubscription }>('request_copy', {
        trader_code: args.traderCode,
        copier_token: args.copierToken,
        max_stake: args.maxStake,
    });
    return subscription;
};

export const reviewCopyRequest = async (subscriptionId: string, approved: boolean) =>
    request<{ subscription: CopyTradingSubscription }>('review_request', {
        subscription_id: subscriptionId,
        approved,
    });

export const setCopySubscriptionEnabled = async (subscriptionId: string, enabled: boolean) =>
    request<{ subscription: CopyTradingSubscription }>('set_subscription_enabled', {
        subscription_id: subscriptionId,
        enabled,
    });

export const revokeCopySubscription = async (subscriptionId: string) =>
    request<{ revoked: boolean }>('revoke_subscription', { subscription_id: subscriptionId });

export const shouldNotifyCopyTrading = (): boolean => {
    try {
        const loginid = V2GetActiveClientId?.();
        return Boolean(loginid && sessionStorage.getItem(`${SHARING_STORAGE_PREFIX}${loginid}`) === 'true');
    } catch {
        return false;
    }
};

export const notifyCopyTradingPurchase = async (
    contractParameters: Record<string, unknown>,
    sourceTransactionId: string | number
): Promise<void> => {
    if (!contractParameters || !sourceTransactionId) return;
    const transactionKey = `${V2GetActiveClientId?.() || ''}:${sourceTransactionId}`;
    if (notifiedTransactions.has(transactionKey)) return;
    notifiedTransactions.add(transactionKey);
    if (notifiedTransactions.size > 500) {
        notifiedTransactions.delete(notifiedTransactions.values().next().value as string);
    }
    try {
        const { loginid } = getAuth();
        const markerKey = `${SHARING_STORAGE_PREFIX}${loginid}`;
        let sharingEnabled = sessionStorage.getItem(markerKey);
        if (sharingEnabled === null) {
            const overview = await request<CopyTradingOverview>('overview');
            sharingEnabled = String(Boolean(overview.profile?.is_enabled));
            sessionStorage.setItem(markerKey, sharingEnabled);
        }
        if (sharingEnabled !== 'true') return;
        await request('execute', {
            contract_parameters: contractParameters,
            source_transaction_id: String(sourceTransactionId),
        });
    } catch (error) {
        console.warn('Copy trading could not mirror this accepted trade.', error);
    }
};

export const clearAllCopyTradingData = async (): Promise<void> => {
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key);
    const loginid = V2GetActiveClientId?.();
    if (loginid) sessionStorage.removeItem(`${SHARING_STORAGE_PREFIX}${loginid}`);
    try {
        const manager = (await import('@/services/copy-trading-connection-manager')).default;
        manager.cleanupAll();
    } catch {
        // Legacy connections may not exist in a new session.
    }
};
