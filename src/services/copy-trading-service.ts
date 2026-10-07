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
    /** The copier's own optional label — editable, isolated from credentials. */
    copier_trader_name?: string;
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
    if (!response.ok) {
        const requestError = new Error(payload.error || 'Copy trading request failed.') as Error & {
            payload?: Record<string, unknown>;
        };
        // Execute failures carry the failed execution's id (and preserved
        // counts) so the fan-out can be resumed exactly where it stopped.
        requestError.payload = payload;
        throw requestError;
    }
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
    copierToken: string,
    traderName = ''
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
        trader_name: traderName,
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

/** Edits the copier's own label for a copied trader — nothing else changes. */
export const setCopierTraderName = async (subscriptionId: string, traderName: string) =>
    request<{ subscriptions: CopyTradingSubscription[] }>('set_copier_trader_name', {
        subscription_id: subscriptionId,
        trader_name: traderName,
    });

export interface CopyTradingExecution {
    id: string;
    status: 'processing' | 'completed' | 'partial' | 'failed' | 'skipped';
    source_transaction_id: string;
    contract_summary: { contract_type: string; symbol: string; amount: number; currency: string };
    result_summary: {
        reason?: string;
        requested?: number;
        copied?: number;
        failed?: number;
        remaining?: number;
        processed?: number;
    };
    created_at: string;
    completed_at: string | null;
}

/** Recent replication attempts for the signed-in trader — the operational
 * proof that accepted trades are mirroring (or the exact reason one did not). */
export const listRecentCopyExecutions = async (): Promise<CopyTradingExecution[]> => {
    const { executions } = await request<{ executions: CopyTradingExecution[] }>('list_executions');
    return executions || [];
};

// ───────────── Activity journal (signal provider) ─────────────

export interface CopyTradingJournalAggregate {
    currency: string;
    account_type?: 'demo' | 'real';
    copier_loginid?: string;
    contract_type?: string;
    copied: number | string;
    failed: number | string;
    won: number | string;
    lost: number | string;
    profit: number | string | null;
}

export interface CopyTradingJournalSummary {
    overall: CopyTradingJournalAggregate[];
    by_account: CopyTradingJournalAggregate[];
    by_contract_type: CopyTradingJournalAggregate[];
}

export interface CopyTradingJournalEntry {
    id: string;
    copier_loginid: string;
    copier_account_type: 'demo' | 'real';
    copier_currency: string;
    source_transaction_id: string;
    contract_type: string;
    symbol: string;
    stake: number | null;
    buy_price: number | null;
    currency: string;
    status: 'copied' | 'failed';
    outcome: 'open' | 'won' | 'lost';
    profit: number | null;
    payout: number | null;
    contract_id: string;
    transaction_id: string;
    error_code: string;
    error_message: string;
    settled_at: string | null;
    created_at: string;
}

export interface CopyTradingJournalSummaryResponse {
    summary: CopyTradingJournalSummary;
    synced_at: string | null;
    settled: number;
    pending: number;
    days?: number;
}

export interface CopyTradingJournalScope {
    /** Copy account filter — a single account's independent journal. */
    copier_loginid?: string;
    /** Demo/real context filter. */
    account_type?: 'demo' | 'real';
}

const toScopeArgs = (scope: CopyTradingJournalScope = {}) => ({
    ...(scope.copier_loginid ? { copier_loginid: scope.copier_loginid } : {}),
    ...(scope.account_type ? { account_type: scope.account_type } : {}),
});

/** Aggregated wins/losses/win rate/P/L per copy account, per contract type,
 * and overall — one request; aggregation happens in the database. */
export const getCopyTradingJournalSummary = (scope: CopyTradingJournalScope = {}, days = 90) =>
    request<CopyTradingJournalSummaryResponse>('journal_summary', { days, ...toScopeArgs(scope) });

/** One page of journal entries (most recent first). */
export const listCopyTradingJournalEntries = (
    scope: CopyTradingJournalScope = {},
    limit = 20,
    offset = 0
) =>
    request<{ entries: CopyTradingJournalEntry[] }>('journal_entries', {
        limit,
        offset,
        ...toScopeArgs(scope),
    });

/** Bounded server read; the CSV is built client-side — no storage overhead. */
export const exportCopyTradingJournal = (scope: CopyTradingJournalScope = {}, days = 90) =>
    request<{ entries: CopyTradingJournalEntry[]; exported_at: string; days: number }>('export_journal', {
        days,
        ...toScopeArgs(scope),
    });

/** Deletes ONLY the selected historical journal rows — never authorization,
 * credentials, trader relationships, or trading configuration. */
export const deleteCopyTradingJournal = (scope: CopyTradingJournalScope = {}) => {
    if (scope.copier_loginid) return request<{ deleted: boolean }>('delete_journal', { scope: 'copy_account', ...scope });
    return request<{ deleted: boolean }>('delete_journal', { scope: 'all' });
};

export const shouldNotifyCopyTrading = (): boolean => {
    try {
        const loginid = V2GetActiveClientId?.();
        return Boolean(loginid && sessionStorage.getItem(`${SHARING_STORAGE_PREFIX}${loginid}`) === 'true');
    } catch {
        return false;
    }
};

/** Fan-out result — `remaining > 0` means the audience was larger than one
 * invocation budget and the server will resume where it stopped. */
interface CopyExecutionResult {
    copied?: number;
    requested?: number;
    failed?: number;
    remaining?: number;
    execution_id?: string;
    skipped?: boolean;
}

/** Upper bound for continuation round-trips — far beyond thousands of
 * copy accounts, and only ever runs while the trader's session is open. */
const EXECUTE_CONTINUATION_LIMIT = 60;
const EXECUTE_CONTINUATION_DELAY_MS = 400;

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
        let result: CopyExecutionResult;
        try {
            result = await request<CopyExecutionResult>('execute', {
                contract_parameters: contractParameters,
                source_transaction_id: String(sourceTransactionId),
            });
        } catch (error) {
            // A transient failure that interrupted the fan-out keeps the
            // execution (and its processed counts) server-side — resuming the
            // SAME execution continues from the same offset, so copiers already
            // served are never purchased twice.
            const payload = (error as Error & { payload?: CopyExecutionResult })?.payload;
            if (!payload?.execution_id) throw error;
            result = { ...payload, remaining: 1 };
        }
        // Drain audiences that exceed a single server-side processing budget.
        // Still strictly fire-and-forget for trading: this loop lives inside
        // the same background promise and can never delay a purchase.
        let continuations = 0;
        while (
            Number(result?.remaining) > 0 &&
            result?.execution_id &&
            continuations < EXECUTE_CONTINUATION_LIMIT
        ) {
            continuations += 1;
            await new Promise(resolve => setTimeout(resolve, EXECUTE_CONTINUATION_DELAY_MS));
            result = await request<CopyExecutionResult>('execute', {
                resume_execution_id: result.execution_id,
            });
        }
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
