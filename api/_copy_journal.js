/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Copy Trading activity journal reconciliation.
 *
 * Replication records are written at fan-out time with outcome 'open' — the
 * copied contract has only been bought. Wins/losses/P/L become known when the
 * contract settles on the copier's own Deriv account, so this module settles
 * those rows lazily: ONLY when the signal provider actually opens (or exports)
 * the journal, ONLY for accounts that still have unsettled rows, and at most
 * once per cooldown window. There is no polling loop, no subscription, and no
 * per-copier connection kept alive — one short-lived OTP WebSocket per account
 * per pass, bounded in count, reading the official profit_table endpoint.
 */
const WebSocket = require('ws');

const DERIV_REST_BASE_URL = process.env.DERIV_REST_BASE_URL || 'https://api.derivws.com';
const DERIV_APP_ID = process.env.APP_ID || '33Iv4avyjrjcCHpv0zWZi';

const RECONCILE_COOLDOWN_MS = 45 * 1000;
const RECONCILE_WINDOW_DAYS = 30;
const RECONCILE_MAX_ACCOUNTS = 8;
const RECONCILE_MAX_ROW_UPDATES = 240;
const PROFIT_TABLE_LIMIT = 250;
const OTP_TIMEOUT_MS = 8000;
const SOCKET_TIMEOUT_MS = 12000;

// Node 18+ provides AbortSignal.timeout; fall back gracefully in runtimes
// (and test environments) that do not — the socket timer still bounds work.
const otpTimeoutSignal = () => {
    try {
        return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(OTP_TIMEOUT_MS)
            : undefined;
    } catch {
        return undefined;
    }
};

const statusError = (message, statusCode) => Object.assign(new Error(message), { statusCode });

/**
 * Fetch the settled-contract profit table for one copier account through the
 * official OTP + WebSocket surface (the same PAT that executes copies — it
 * already carries the trade scope profit_table requires). The socket is closed
 * before resolving; nothing is kept open between requests.
 */
const fetchProfitTable = (token, loginid, { dateFrom, limit = PROFIT_TABLE_LIMIT }) =>
    new Promise((resolve, reject) => {
        let settled = false;
        let socket;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            try {
                socket?.terminate();
            } catch {
                // ignore
            }
            reject(statusError('profit_table timeout', 504));
        }, SOCKET_TIMEOUT_MS);

        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try {
                socket?.close();
            } catch {
                // ignore
            }
            fn(value);
        };

        (async () => {
            try {
                const otpResponse = await fetch(
                    `${DERIV_REST_BASE_URL}/trading/v1/options/accounts/${encodeURIComponent(loginid)}/otp`,
                    {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${token}`,
                            'Deriv-App-ID': DERIV_APP_ID,
                            'Content-Type': 'application/json',
                        },
                        signal: otpTimeoutSignal(),
                    }
                );
                if (!otpResponse.ok) {
                    const error = statusError('profit_table authorization failed', otpResponse.status);
                    return finish(reject, error);
                }
                const otpPayload = await otpResponse.json().catch(() => ({}));
                const socketUrl = otpPayload?.data?.url;
                if (!socketUrl) {
                    const error = statusError('profit_table websocket url missing', 502);
                    return finish(reject, error);
                }

                socket = new WebSocket(socketUrl);
                socket.on('open', () => {
                    socket.send(
                        JSON.stringify({
                            profit_table: 1,
                            description: 1,
                            limit,
                            sort: 'DESC',
                            ...(dateFrom ? { date_from: Math.floor(dateFrom / 1000) } : {}),
                        })
                    );
                });
                socket.on('message', raw => {
                    let message;
                    try {
                        message = JSON.parse(String(raw));
                    } catch {
                        return;
                    }
                    if (message?.msg_type === 'profit_table') {
                        const transactions = Array.isArray(message.profit_table?.transactions)
                            ? message.profit_table.transactions
                            : [];
                        return finish(resolve, transactions);
                    }
                    if (message?.error) {
                        const error = statusError(
                            String(message.error.message || 'profit_table error'),
                            message.error.code === 'PermissionDenied' ? 403 : 502
                        );
                        return finish(reject, error);
                    }
                });
                socket.on('error', error => finish(reject, error));
                socket.on('close', () => finish(reject, statusError('profit_table socket closed early', 502)));
            } catch (error) {
                finish(reject, error);
            }
        })();
    });

const toEpochMillis = value => {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Settle journal rows for one account: profit_table rows are matched by
 * contract_id (fallback buy transaction id). P/L = sell_price − buy_price per
 * the official response schema (no separate profit field on this gateway).
 */
const settleRowsFromProfitTable = (openRows, transactions) => {
    const byContractId = new Map();
    const byTransactionId = new Map();
    for (const row of transactions || []) {
        if (row?.contract_id !== undefined && row?.contract_id !== null)
            byContractId.set(String(row.contract_id), row);
        if (row?.transaction_id !== undefined && row?.transaction_id !== null)
            byTransactionId.set(String(row.transaction_id), row);
    }
    const updates = [];
    for (const row of openRows) {
        const match = byContractId.get(String(row.contract_id)) || byTransactionId.get(String(row.transaction_id));
        if (!match) continue;
        const buyPrice = Number(match.buy_price);
        const sellPrice = Number(match.sell_price);
        if (!Number.isFinite(buyPrice) || !Number.isFinite(sellPrice)) continue;
        const profit = sellPrice - buyPrice;
        const settledAt = toEpochMillis(match.sell_time);
        updates.push({
            id: row.id,
            outcome: profit >= 0 ? 'won' : 'lost',
            profit,
            payout: Number.isFinite(Number(match.payout)) ? Number(match.payout) : null,
            settled_at: settledAt ? new Date(settledAt).toISOString() : null,
        });
    }
    return updates;
};

/**
 * One bounded reconciliation pass for a trader profile. Returns how many rows
 * were settled and how many open rows remain (so the UI can decide whether a
 * later pass is worth requesting — never a background loop).
 */
const reconcileJournal = async (supabase, decryptToken, profileId, { now = Date.now() } = {}) => {
    const cutoff = new Date(now - RECONCILE_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

    const { data: openRows, error: openError } = await supabase
        .from('copy_trading_journal')
        .select('id,copier_loginid,contract_id,transaction_id,created_at')
        .eq('trader_profile_id', profileId)
        .eq('status', 'copied')
        .eq('outcome', 'open')
        .gte('created_at', cutoff)
        .order('created_at', { ascending: true })
        .limit(500);
    if (openError) throw openError;
    const rows = openRows || [];
    if (!rows.length) {
        await supabase
            .from('copy_trading_profiles')
            .update({ journal_synced_at: new Date(now).toISOString() })
            .eq('id', profileId);
        return { settled: 0, pending: 0 };
    }

    // Oldest first, bounded number of accounts per pass.
    const accounts = [];
    const seen = new Set();
    for (const row of rows) {
        if (!seen.has(row.copier_loginid)) {
            seen.add(row.copier_loginid);
            accounts.push(row.copier_loginid);
            if (accounts.length >= RECONCILE_MAX_ACCOUNTS) break;
        }
    }

    const credentials = await Promise.all(
        accounts.map(async loginid => {
            try {
                const { data, error } = await supabase
                    .from('copy_trading_copier_credentials')
                    .select('id,copier_loginid,encrypted_token,token_iv,token_tag')
                    .eq('trader_profile_id', profileId)
                    .eq('copier_loginid', loginid)
                    .maybeSingle();
                if (error || !data) return null;
                return data;
            } catch {
                return null;
            }
        })
    );

    let remainingBudget = RECONCILE_MAX_ROW_UPDATES;
    const settlementBatches = await Promise.all(
        credentials.map(async credential => {
            if (!credential) return [];
            const accountRows = rows.filter(row => row.copier_loginid === credential.copier_loginid);
            if (!accountRows.length || remainingBudget <= 0) return [];
            try {
                const token = decryptToken(credential);
                const oldest = Math.min(
                    ...accountRows.map(row => toEpochMillis(row.created_at) ?? now)
                );
                const transactions = await fetchProfitTable(token, credential.copier_loginid, {
                    dateFrom: oldest - 36 * 60 * 60 * 1000,
                });
                const updates = settleRowsFromProfitTable(accountRows, transactions);
                return updates.slice(0, Math.max(0, remainingBudget));
            } catch {
                // Permission problems, closed accounts, transient socket errors —
                // degrade gracefully: those rows simply stay 'open'.
                return [];
            }
        })
    );
    const settlements = settlementBatches.flat();
    remainingBudget -= settlements.length;

    let settled = 0;
    for (const settlement of settlements) {
        const { error } = await supabase
            .from('copy_trading_journal')
            .update({
                outcome: settlement.outcome,
                profit: settlement.profit,
                payout: settlement.payout,
                settled_at: settlement.settled_at,
                updated_at: new Date(now).toISOString(),
            })
            .eq('id', settlement.id)
            .eq('outcome', 'open');
        if (!error) settled += 1;
    }

    const { count } = await supabase
        .from('copy_trading_journal')
        .select('id', { count: 'exact', head: true })
        .eq('trader_profile_id', profileId)
        .eq('status', 'copied')
        .eq('outcome', 'open')
        .gte('created_at', cutoff);

    await supabase
        .from('copy_trading_profiles')
        .update({ journal_synced_at: new Date(now).toISOString() })
        .eq('id', profileId);

    return { settled, pending: Number(count) || 0 };
};

const shouldReconcile = (profile, { now = Date.now() } = {}) => {
    const lastSynced = toEpochMillis(profile?.journal_synced_at);
    return !lastSynced || now - lastSynced >= RECONCILE_COOLDOWN_MS;
};

module.exports = {
    PROFIT_TABLE_LIMIT,
    RECONCILE_COOLDOWN_MS,
    RECONCILE_MAX_ROW_UPDATES,
    RECONCILE_WINDOW_DAYS,
    fetchProfitTable,
    reconcileJournal,
    settleRowsFromProfitTable,
    shouldReconcile,
};
