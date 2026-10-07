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

/** The provider's own registered execution token — safe metadata only; the
 * token material itself never leaves the server. Present only after the
 * one-time registration that lets the trader's own contract execute inside
 * the SAME official bulk-purchase request as their copiers. */
export interface CopyTradingExecutionToken {
    id: string;
    loginid: string;
    account_type: 'demo' | 'real';
    currency: string;
    is_enabled: boolean;
    last_validated_at: string;
    updated_at: string;
}

export interface CopyTradingOverview {
    account: { loginid: string; account_type: 'demo' | 'real' };
    profile: CopyTradingProfile | null;
    copier_credentials: CopyTradingCopierCredential[];
    followers: CopyTradingSubscription[];
    copying: CopyTradingSubscription[];
    execution_token?: CopyTradingExecutionToken | null;
}

const LEGACY_STORAGE_KEYS = ['copy_trading_tokens', 'copy_trading_enabled', 'trader_accounts_states'];
const SHARING_STORAGE_PREFIX = 'copy_trading_sharing:';
/** Provider dispatch marker: whether this account is ACTIVELY copying others
 * (sharing on AND at least one approved+enabled copier on the current
 * account type). Decides — before any purchase — whether the trader's own
 * buy is routed through the unified same-request execution. Stored in
 * session + local storage exactly like the sharing marker, so returning
 * sessions are accurate from the very first trade. */
const PROVIDER_MARKER_PREFIX = 'copy_trading_provider:';
const PROVIDER_RECHECK_INTERVAL_MS = 15_000;
const notifiedTransactions = new Set<string>();
/** A cached "sharing off" marker is re-checked at most once per interval so
 * re-enabling sharing (even from another device) starts mirroring without a
 * page reload, while fast tick trading never spams the overview endpoint. */
const SHARING_RECHECK_INTERVAL_MS = 15_000;
let lastSharingRecheckAt = 0;
let lastProviderRecheckAt = 0;
let providerRecheckInFlight: Promise<ProviderDispatchHint | null> | null = null;

export interface ProviderDispatchHint {
    sharingEnabled: boolean;
    /** Approved + enabled copiers matching the CURRENT account type. */
    activeCopiers: number;
    /** Whether the provider has registered their one-time trade-scoped
     * execution token — required for the unified same-request path (the
     * official bulk-purchase endpoint needs a per-account PAT for the
     * trader's own leg; OAuth tokens are not accepted there). */
    hasExecutionToken: boolean;
    updatedAt: number;
}

const writeProviderMarker = (loginid: string, hint: ProviderDispatchHint) => {
    try {
        const serialized = JSON.stringify(hint);
        sessionStorage.setItem(`${PROVIDER_MARKER_PREFIX}${loginid}`, serialized);
        localStorage.setItem(`${PROVIDER_MARKER_PREFIX}${loginid}`, serialized);
    } catch {
        // Storage is an optimization only. Server authorization remains authoritative.
    }
};

const readProviderMarker = (loginid: string): ProviderDispatchHint | null => {
    try {
        const raw = sessionStorage.getItem(`${PROVIDER_MARKER_PREFIX}${loginid}`);
        const persisted = raw === null ? localStorage.getItem(`${PROVIDER_MARKER_PREFIX}${loginid}`) : raw;
        if (!persisted) return null;
        const parsed = JSON.parse(persisted) as ProviderDispatchHint;
        if (!parsed || typeof parsed !== 'object') return null;
        return {
            sharingEnabled: parsed.sharingEnabled === true,
            activeCopiers: Number(parsed.activeCopiers) || 0,
            // Markers written before execution tokens existed never claim one.
            hasExecutionToken: parsed.hasExecutionToken === true,
            updatedAt: Number(parsed.updatedAt) || 0,
        };
    } catch {
        return null;
    }
};

/** Derive the provider dispatch hint from an overview payload. Only copiers
 * on the SAME account type as the active account can ever receive its
 * trades (demo→demo, real→real), so they are the only ones counted. */
const providerHintFromOverview = (overview: CopyTradingOverview): ProviderDispatchHint => ({
    sharingEnabled: Boolean(overview.profile?.is_enabled),
    activeCopiers: (overview.followers || []).filter(
        follower =>
            follower.status === 'approved' &&
            follower.is_enabled &&
            follower.copier_account_type === overview.account.account_type
    ).length,
    hasExecutionToken: Boolean(overview.execution_token && overview.execution_token.is_enabled),
    updatedAt: Date.now(),
});

/** Persist the dispatch hint alongside the sharing marker after an overview. */
const storeOverviewMarkers = (overview: CopyTradingOverview) => {
    setSharingMarker(overview.account.loginid, Boolean(overview.profile?.is_enabled));
    writeProviderMarker(overview.account.loginid, providerHintFromOverview(overview));
};

const fetchProviderHint = async (): Promise<ProviderDispatchHint | null> => {
    const overview = await request<CopyTradingOverview>('overview');
    storeOverviewMarkers(overview);
    return providerHintFromOverview(overview);
};

/** Refresh the provider dispatch hint (throttled; safe to call often). */
export const refreshProviderDispatchHint = async (force = false): Promise<ProviderDispatchHint | null> => {
    if (providerRecheckInFlight) return providerRecheckInFlight;
    if (!force && Date.now() - lastProviderRecheckAt < PROVIDER_RECHECK_INTERVAL_MS) return null;
    lastProviderRecheckAt = Date.now();
    providerRecheckInFlight = fetchProviderHint()
        .catch(() => null)
        .finally(() => {
            providerRecheckInFlight = null;
        });
    return providerRecheckInFlight;
};

/** Warm the dispatch hint in the background (e.g. when a purchase flow
 * starts) so the routing decision right before the buy is fresh. */
export const warmProviderDispatchHint = (): void => {
    void refreshProviderDispatchHint();
};

/** Resolve the routing hint for a purchase: last-known marker immediately,
 * with an OPTIONAL bounded wait while a refresh is in flight or the marker
 * is missing/stale. Never blocks a purchase for long — a stale hint only
 * means the trade mirrors through the legacy notify path (or executes solo
 * through the unified endpoint with zero copiers), both of which are safe. */
export const resolveProviderDispatchHint = async (waitMs = 0): Promise<ProviderDispatchHint | null> => {
    const loginid = V2GetActiveClientId?.() || '';
    const marker = loginid ? readProviderMarker(loginid) : null;
    const fresh = marker && Date.now() - marker.updatedAt < PROVIDER_RECHECK_INTERVAL_MS;
    if (fresh) return marker;
    const refresh = refreshProviderDispatchHint();
    if (waitMs > 0) {
        await Promise.race([refresh, new Promise(resolve => setTimeout(resolve, waitMs))]);
        const updated = loginid ? readProviderMarker(loginid) : null;
        if (updated && Date.now() - updated.updatedAt < PROVIDER_RECHECK_INTERVAL_MS) return updated;
    }
    return marker ||
        (loginid ? { sharingEnabled: shouldNotifySync(), activeCopiers: 0, hasExecutionToken: false, updatedAt: 0 } : null);
};

const shouldNotifySync = (): boolean => {
    try {
        const loginid = V2GetActiveClientId?.();
        return Boolean(loginid && sessionStorage.getItem(`${SHARING_STORAGE_PREFIX}${loginid}`) === 'true');
    } catch {
        return false;
    }
};

const getAuth = () => {
    const token = V2GetActiveToken?.();
    const loginid = V2GetActiveClientId?.();
    if (!token || !loginid) throw new Error('Sign in to a Deriv account to use copy trading.');
    return { token, loginid };
};

const request = async <T>(
    action: string,
    args: Record<string, unknown> = {},
    options: { keepalive?: boolean } = {}
): Promise<T> => {
    const { token, loginid } = getAuth();
    const response = await fetch('/api/copy-trading', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, loginid, ...args }),
        // Replication dispatches must survive an immediate tab close or
        // navigation right after a purchase — the browser guarantees delivery
        // of small keepalive POSTs, while an aborted fetch would silently
        // drop the whole fan-out.
        keepalive: Boolean(options.keepalive),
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
        localStorage.setItem(`${SHARING_STORAGE_PREFIX}${loginid}`, String(enabled));
    } catch {
        // Storage is an optimization only. Server authorization remains authoritative.
    }
};

export const getCopyTradingOverview = async (): Promise<CopyTradingOverview> => {
    const overview = await request<CopyTradingOverview>('overview');
    storeOverviewMarkers(overview);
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

/** Registers the provider's OWN trade-scoped execution token (one-time,
 * encrypted server-side, never displayed again). This is what enables the
 * unified same-request execution: identical entry/exit for the trader and
 * every copier. */
export const registerTraderToken = async (executionToken: string): Promise<CopyTradingExecutionToken> => {
    const { execution_token: token } = await request<{ execution_token: CopyTradingExecutionToken }>(
        'register_trader_token',
        { execution_token: executionToken }
    );
    // Refresh the dispatch hint so the very next purchase routes through the
    // unified path without waiting for the next throttled overview.
    await refreshProviderDispatchHint(true).catch(() => null);
    return token;
};

/** Removes ONLY the provider's execution token — purchases revert to the
 * direct path and mirror via the legacy notify fan-out. */
export const removeTraderToken = async (): Promise<void> => {
    await request<{ removed: boolean }>('remove_trader_token');
    await refreshProviderDispatchHint(true).catch(() => null);
};

// ───────────── Activity journal (signal provider) ─────────────

export interface CopyTradingJournalAggregate {
    currency: string;
    account_type?: 'demo' | 'real';
    copier_loginid?: string;
    contract_type?: string;
    /** Present on copier-side aggregates (by_trader rows). */
    trader_profile_id?: string;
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
    /** True only while the journal schema update (migration 027) has not
     * been applied to the database yet — replication itself is unaffected. */
    unavailable?: boolean;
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

/** Fan-out result — informational only. `remaining > 0` means the audience
 * exceeded the single-invocation processing budget; the server-side resume
 * endpoint (resume_execution_id, exact keyset continuation) is the ONLY way
 * that tail completes, and this client never re-fires it: a browser-driven
 * retry loop can only ever risk duplicated copier purchases. */
interface CopyExecutionResult {
    copied?: number;
    requested?: number;
    failed?: number;
    remaining?: number;
    execution_id?: string;
    skipped?: boolean;
}

/** One fire-and-forget mirror dispatch per accepted trade — the server does
 * the whole replication; this client never retries it. */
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
            // Fresh browser session: seed the marker from the persisted one so
            // the FIRST trade of a session never waits on an overview round
            // trip before the fan-out starts. The server re-checks
            // authorization on every execute — a stale marker can never copy
            // anything, it can only trigger one harmless skipped request.
            try {
                sharingEnabled = localStorage.getItem(markerKey);
                if (sharingEnabled !== null) sessionStorage.setItem(markerKey, sharingEnabled);
            } catch {
                sharingEnabled = null;
            }
        }
        if (sharingEnabled !== 'true' && Date.now() - lastSharingRecheckAt >= SHARING_RECHECK_INTERVAL_MS) {
            lastSharingRecheckAt = Date.now();
            const overview = await request<CopyTradingOverview>('overview');
            sharingEnabled = String(Boolean(overview.profile?.is_enabled));
            sessionStorage.setItem(markerKey, sharingEnabled);
        }
        if (sharingEnabled !== 'true') return;
        // Exactly ONE execute call per accepted trade — never a retry loop.
        // The server drains the whole copy audience inside that single
        // invocation (official bulk-purchase, 100-account pages, exact keyset
        // continuation), so the trade mirrors uniformly from the trader's one
        // dispatch. If this request itself fails, the mirror is intentionally
        // NOT re-attempted here: a browser-driven retry is a duplicated-
        // purchase risk, while the server-side unique (trader, source
        // transaction) constraint already makes an accidental re-fire of the
        // same trade a harmless `duplicate` no-op. The dispatch is keepalive
        // so closing or navigating the tab right after a purchase can never
        // silently drop the fan-out.
        await request<CopyExecutionResult>(
            'execute',
            {
                contract_parameters: contractParameters,
                source_transaction_id: String(sourceTransactionId),
            },
            { keepalive: true }
        );
    } catch (error) {
        console.warn('Copy trading could not mirror this accepted trade.', error);
    }
};

export const clearAllCopyTradingData = async (): Promise<void> => {
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key);
    const loginid = V2GetActiveClientId?.();
    if (loginid) {
        sessionStorage.removeItem(`${SHARING_STORAGE_PREFIX}${loginid}`);
        localStorage.removeItem(`${SHARING_STORAGE_PREFIX}${loginid}`);
        sessionStorage.removeItem(`${PROVIDER_MARKER_PREFIX}${loginid}`);
        localStorage.removeItem(`${PROVIDER_MARKER_PREFIX}${loginid}`);
    }
};

/** Test hook — resets the sharing/provider recheck throttles. */
export const __resetSharingRecheckForTest = (): void => {
    lastSharingRecheckAt = 0;
    lastProviderRecheckAt = 0;
    providerRecheckInFlight = null;
};

// ───────────── Unified same-request execution ─────────────

export interface UnifiedTraderBuy {
    contract_id: string;
    transaction_id: string;
    buy_price: number | null;
}

export interface UnifiedPurchaseExecuted {
    status: 'executed';
    traderBuy: UnifiedTraderBuy;
    copied: number;
    requested: number;
    failed: number;
    remaining?: number;
    partial?: boolean;
    executionId: string;
}

export interface UnifiedPurchaseNotExecuted {
    status: 'not-executed';
    /** true — the server DEFINITIVELY bought nothing; the caller may run its
     * normal direct purchase instead. false — outcome ambiguous or already
     * dispatched: a second attempt is FORBIDDEN (at-most-once). */
    fallbackAllowed: boolean;
    reason: string;
    error?: string;
}

export type UnifiedPurchaseResult = UnifiedPurchaseExecuted | UnifiedPurchaseNotExecuted;

const makeUnifiedSourceTransactionId = (): string => {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
            return crypto.randomUUID();
    } catch {
        // fall through to the manual generator
    }
    return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

/**
 * Route the trader's OWN purchase through the unified execution: the server
 * buys the trader's account and every eligible copier's account inside the
 * SAME official bulk-purchase request — one processing window at Deriv, so
 * every entry (and every exit) lands on the same ticks.
 *
 * Exactly ONE request is sent per intended trade. The response decides:
 *  - executed        → the trader's contract exists; its identifiers come
 *                      back in traderBuy. NEVER buy again locally.
 *  - not-executed
 *    + fallbackAllowed:true  → the server definitively bought nothing
 *      (validation, sharing off, audience unavailable…) — the caller may
 *      run its normal direct purchase (which then mirrors via notify).
 *    + fallbackAllowed:false → the outcome is unknown or already dispatched
 *      (timeout, 5xx, duplicate…) — a second attempt is FORBIDDEN; the
 *      caller surfaces the error and the trader decides what to do next.
 * No timeout-retry, no automatic re-dispatch, ever.
 */
export const requestUnifiedCopyPurchase = async (
    contractParameters: Record<string, unknown>
): Promise<UnifiedPurchaseResult | null> => {
    if (!contractParameters || !Object.keys(contractParameters).length) return null;
    let payload: Record<string, unknown>;
    try {
        payload = await request<Record<string, unknown>>(
            'unified_purchase',
            {
                contract_parameters: contractParameters,
                source_transaction_id: makeUnifiedSourceTransactionId(),
            },
            { keepalive: true }
        );
    } catch (reason) {
        // HTTP 5xx / transport failure: the request may or may not have been
        // processed by Deriv. That ambiguity must NEVER allow a second
        // attempt — the caller surfaces the outcome and the trader decides.
        return {
            status: 'not-executed',
            fallbackAllowed: false,
            reason: 'unconfirmed_response',
            ...(reason instanceof Error && reason.message ? { error: reason.message } : {}),
        };
    }
    if (payload?.executed === true) {
        const traderBuy = (payload.trader_buy || {}) as Record<string, unknown>;
        return {
            status: 'executed',
            traderBuy: {
                contract_id: String(traderBuy.contract_id || ''),
                transaction_id: String(traderBuy.transaction_id || ''),
                buy_price: traderBuy.buy_price === null || traderBuy.buy_price === undefined ? null : Number(traderBuy.buy_price),
            },
            copied: Number(payload.copied) || 0,
            requested: Number(payload.requested) || 0,
            failed: Number(payload.failed) || 0,
            ...(payload.remaining ? { remaining: Number(payload.remaining) } : {}),
            ...(payload.partial === true ? { partial: true } : {}),
            executionId: String(payload.execution_id || ''),
        };
    }
    if (payload?.executed === false) {
        return {
            status: 'not-executed',
            fallbackAllowed: payload.fallback_allowed === true,
            reason: String(payload.reason || 'not_executed'),
            ...(payload.error ? { error: String(payload.error) } : {}),
        };
    }
    // A 4xx/5xx response with no `executed` field or an unparseable body is
    // treated exactly like an ambiguous outcome: no fallback, no re-dispatch.
    return {
        status: 'not-executed',
        fallbackAllowed: false,
        reason: 'unconfirmed_response',
        error: 'The unified purchase response could not be confirmed.',
    };
};

// ───────────── Copier-side activity journal ─────────────

export interface CopierJournalSummaryResponse {
    summary: {
        overall: CopyTradingJournalAggregate[];
        by_contract_type: CopyTradingJournalAggregate[];
        by_trader: CopyTradingJournalAggregate[];
    };
    days: number;
    aggregate_rows?: number;
    aggregate_complete?: boolean;
    unavailable?: boolean;
}

/** The copier's OWN aggregate across every trader they copy — computed
 * server-side over one bounded, indexed read. */
export const getCopierJournalSummary = (days = 90, accountType?: 'demo' | 'real') =>
    request<CopierJournalSummaryResponse>('copier_journal_summary', {
        days,
        ...(accountType ? { account_type: accountType } : {}),
    });

/** One page of the copier's OWN journal rows, optionally scoped to one
 * copied trader. */
export const listCopierJournalEntries = (
    limit = 20,
    offset = 0,
    options: { accountType?: 'demo' | 'real'; traderProfileId?: string } = {}
) =>
    request<{ entries: CopyTradingJournalEntry[] }>('copier_journal_entries', {
        limit,
        offset,
        ...(options.accountType ? { account_type: options.accountType } : {}),
        ...(options.traderProfileId ? { trader_profile_id: options.traderProfileId } : {}),
    });

/** The copier's own bounded CSV download (hard-capped + rate-limited server-side). */
export const exportCopierJournal = (
    days = 90,
    options: { accountType?: 'demo' | 'real'; traderProfileId?: string } = {}
) =>
    request<{ entries: CopyTradingJournalEntry[]; exported_at: string; days: number }>('copier_export_journal', {
        days,
        ...(options.accountType ? { account_type: options.accountType } : {}),
        ...(options.traderProfileId ? { trader_profile_id: options.traderProfileId } : {}),
    });
