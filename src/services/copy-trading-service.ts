import { V2GetActiveClientId, V2GetActiveToken } from '@/external/bot-skeleton/services/api/appId';

export type CopyTradingStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export interface CopyTradingProfile {
    id: string;
    public_code: string;
    display_name: string;
    is_enabled: boolean;
}

export interface CopyTradingCopierCredential {
    id: string;
    copier_loginid: string;
    copier_account_type: 'demo' | 'real';
    copier_currency: string;
    is_enabled: boolean;
    last_validated_at: string;
    updated_at: string;
}

export interface CopyTradingSubscription {
    id: string;
    trader_profile_id: string;
    trader_name: string;
    trader_code: string;
    trader_sharing_enabled: boolean | null;
    copier_loginid: string;
    copier_account_type: 'demo' | 'real';
    copier_currency: string;
    status: CopyTradingStatus;
    is_enabled: boolean;
    updated_at: string;
}

export interface CopyTradingBalance {
    credential_id: string;
    copier_loginid: string;
    /** 'ok' — the token allowed the balance read; otherwise a graceful state. */
    status: 'ok' | 'unavailable' | 'permission_unavailable';
    balance?: number;
    currency?: string;
}

export interface CopyTradingOverview {
    account: { loginid: string; account_type: 'demo' | 'real' };
    profile: CopyTradingProfile | null;
    copier_credentials: CopyTradingCopierCredential[];
    followers: CopyTradingSubscription[];
    copying: CopyTradingSubscription[];
}

const LEGACY_STORAGE_KEYS = ['copy_trading_tokens', 'copy_trading_enabled', 'trader_accounts_states'];
const SHARING_STORAGE_PREFIX = 'copy_trading_sharing:';
const notifiedTransactions = new Set<string>();
/** A cached "sharing off" marker is re-checked at most once per interval so
 * re-enabling sharing (even from another device) starts mirroring without a
 * page reload, while fast tick trading never spams the overview endpoint. */
const SHARING_RECHECK_INTERVAL_MS = 15_000;
let lastSharingRecheckAt = 0;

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

export const registerCopierToken = async (copierToken: string): Promise<CopyTradingCopierCredential[]> => {
    const { credentials } = await request<{ credentials: CopyTradingCopierCredential[] }>('register_copier_token', {
        copier_token: copierToken,
    });
    return credentials;
};

export const joinTraderByCode = async (
    traderCode: string,
    copierToken: string
): Promise<{
    credentials: CopyTradingCopierCredential[];
    trader: { display_name: string; public_code: string; is_enabled: boolean };
}> =>
    request<{
        credentials: CopyTradingCopierCredential[];
        trader: { display_name: string; public_code: string; is_enabled: boolean };
    }>('join_by_trader_code', {
        trader_code: traderCode,
        copier_token: copierToken,
    });

export const updateTraderCode = async (code = ''): Promise<CopyTradingProfile> => {
    const { profile } = await request<{ profile: CopyTradingProfile | null }>('update_trader_code', { code });
    return profile as CopyTradingProfile;
};

export const getCopierAccountBalances = async (): Promise<CopyTradingBalance[]> => {
    const { balances } = await request<{ balances: CopyTradingBalance[] }>('get_copier_account_balances');
    return balances || [];
};

export const removeCopierToken = async (credentialId: string) =>
    request<{ removed: boolean }>('remove_copier_token', { credential_id: credentialId });

export const setCopierCredentialEnabled = async (credentialId: string, enabled: boolean) =>
    request<{ credential: CopyTradingCopierCredential }>('set_copier_credential_enabled', {
        credential_id: credentialId,
        enabled,
    });

export const setCopySubscriptionEnabled = async (subscriptionId: string, enabled: boolean) =>
    request<{ subscription: CopyTradingSubscription }>('set_subscription_enabled', {
        subscription_id: subscriptionId,
        enabled,
    });

export const revokeCopySubscription = async (subscriptionId: string) =>
    request<{ revoked: boolean }>('revoke_subscription', { subscription_id: subscriptionId });

export interface CopyTradingExecution {
    id: string;
    status: 'processing' | 'completed' | 'partial' | 'failed' | 'skipped';
    source_transaction_id: string;
    contract_summary: { contract_type: string; symbol: string; amount: number; currency: string };
    result_summary: { reason?: string; requested?: number; copied?: number; failed?: number };
    created_at: string;
    completed_at: string | null;
}

/** Recent replication attempts for the signed-in trader — the operational
 * proof that accepted trades are mirroring (or the exact reason one did not). */
export const listRecentCopyExecutions = async (): Promise<CopyTradingExecution[]> => {
    const { executions } = await request<{ executions: CopyTradingExecution[] }>('list_executions');
    return executions || [];
};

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
        if (sharingEnabled !== 'true' && Date.now() - lastSharingRecheckAt >= SHARING_RECHECK_INTERVAL_MS) {
            lastSharingRecheckAt = Date.now();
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
};

/** Test hook — resets the sharing-marker recheck throttle. */
export const __resetSharingRecheckForTest = (): void => {
    lastSharingRecheckAt = 0;
};
