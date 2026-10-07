/* eslint-disable @typescript-eslint/no-require-imports */
const { createClient } = require('@supabase/supabase-js');
const { createCipheriv, createDecipheriv, createHash, randomBytes } = require('crypto');
const {
    authorizeDerivToken,
    consumeRateLimit,
    getBearerToken,
    listDerivAccountsForToken,
    normalizeDerivLoginid,
    prepareCors,
    readJsonBody,
    sendJson,
} = require('./_security');

/**
 * Deployment fallbacks — the two environment variables the Vercel project
 * must configure (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY). They mirror the
 * browser client defaults in src/utils/supabase/client.ts so the deployed
 * copy trading API keeps working even before the dashboard environment
 * variables are set; explicit environment values always take precedence.
 */
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://dlqubqbeemtjrqdbrvag.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    'sb_secret_QiytDTDvvr8x_Brp2V0cgg_iF1f12Kv';
const DERIV_APP_ID = process.env.APP_ID || '33Iv4avyjrjcCHpv0zWZi';
const DERIV_REST_BASE_URL = process.env.DERIV_REST_BASE_URL || 'https://api.derivws.com';
const TOKEN_PATTERN = /^[A-Za-z0-9._~+\-/=]{10,4096}$/;
const SOURCE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const ALLOWED_PARAMETER_KEYS = new Set([
    'amount',
    'app_markup_percentage',
    'barrier',
    'barrier2',
    'basis',
    'cancellation',
    'cancellation_duration',
    'contract_type',
    'currency',
    'date_expiry',
    'date_start',
    'duration',
    'duration_unit',
    'limit_order',
    'multiplier',
    'product_type',
    'selected_tick',
    'symbol',
    'underlying_symbol',
]);

const getEncryptionKey = () => {
    const raw = String(process.env.COPY_TRADING_ENCRYPTION_KEY || '').trim();
    if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    let decoded = Buffer.alloc(0);
    try {
        decoded = Buffer.from(raw, 'base64');
    } catch {
        decoded = Buffer.alloc(0);
    }
    if (decoded.length === 32) return decoded;
    // Fallback: derive a stable server-only key from the Supabase service
    // secret so registration keeps working when the dedicated COPY_TRADING_
    // ENCRYPTION_KEY environment variable has not been configured yet.
    const secret = String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '').trim();
    if (!secret) return null;
    return createHash('sha256').update(`copy-trading:${secret}`).digest();
};

const encryptToken = token => {
    const key = getEncryptionKey();
    if (!key) throw Object.assign(new Error('Copy trading encryption is not configured.'), { statusCode: 503 });
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return {
        encrypted_token: encrypted.toString('base64'),
        token_iv: iv.toString('base64'),
        token_tag: cipher.getAuthTag().toString('base64'),
    };
};

const decryptToken = row => {
    const key = getEncryptionKey();
    if (!key) throw Object.assign(new Error('Copy trading encryption is not configured.'), { statusCode: 503 });
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(row.token_iv, 'base64'));
    decipher.setAuthTag(Buffer.from(row.token_tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(row.encrypted_token, 'base64')), decipher.final()]).toString(
        'utf8'
    );
};

const makePublicCode = () => randomBytes(6).toString('hex').toUpperCase();
const cleanDisplayName = value =>
    String(value || '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 60);

const validateContractParameters = raw => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Contract parameters are required.');
    const parameters = {};
    for (const [key, value] of Object.entries(raw)) {
        if (ALLOWED_PARAMETER_KEYS.has(key) && value !== undefined && value !== null) parameters[key] = value;
    }
    const amount = Number(parameters.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('A positive contract amount is required.');
    // Duration is optional (multiplier contracts are open-ended); when
    // present it must be a usable non-negative number.
    if (parameters.duration !== undefined) {
        const duration = Number(parameters.duration);
        if (!Number.isFinite(duration) || duration < 0) throw new Error('Contract duration must be a non-negative number.');
        parameters.duration = duration;
    }
    if (!/^[A-Z0-9_]{2,40}$/i.test(String(parameters.contract_type || ''))) throw new Error('Invalid contract type.');
    const symbol = String(parameters.underlying_symbol || parameters.symbol || '');
    if (!/^[A-Z0-9_]{2,40}$/i.test(symbol)) throw new Error('Invalid market symbol.');
    if (!/^[A-Z0-9]{2,16}$/i.test(String(parameters.currency || ''))) throw new Error('Invalid contract currency.');
    if (parameters.duration_unit !== undefined && !/^[a-z]{1,8}$/i.test(String(parameters.duration_unit)))
        throw new Error('Invalid duration unit.');
    parameters.amount = amount;
    parameters.currency = String(parameters.currency).toUpperCase();
    return parameters;
};

/**
 * The v1 options REST API expects `underlying_symbol`; the app's internal
 * trade parameters use the classic `symbol` field. Normalise before the
 * bulk-purchase call (and never send both).
 */
const toBulkPurchaseParameters = parameters => {
    const payload = { ...parameters };
    if (payload.underlying_symbol === undefined && payload.symbol !== undefined)
        payload.underlying_symbol = payload.symbol;
    delete payload.symbol;
    return payload;
};

const publicProfile = profile =>
    profile && {
        id: profile.id,
        public_code: profile.public_code,
        display_name: profile.display_name,
        is_enabled: profile.is_enabled,
    };

const publicCredential = row => ({
    id: row.id,
    copier_loginid: row.copier_loginid,
    copier_account_type: row.copier_account_type,
    copier_currency: row.copier_currency,
    is_enabled: row.is_enabled,
    last_validated_at: row.last_validated_at,
    updated_at: row.updated_at,
});

const publicSubscription = row => ({
    id: row.id,
    trader_profile_id: row.trader_profile_id,
    trader_name: row.copy_trading_profiles?.display_name || '',
    trader_code: row.copy_trading_profiles?.public_code || '',
    // Whether the trader currently has sharing switched on — lets the
    // copier see why approved copying may not be mirroring yet.
    trader_sharing_enabled: row.copy_trading_profiles ? row.copy_trading_profiles.is_enabled !== false : null,
    copier_loginid: row.copier_loginid,
    copier_account_type: row.copier_account_type,
    copier_currency: row.copier_currency,
    status: row.status,
    is_enabled: row.is_enabled,
    updated_at: row.updated_at,
});

/**
 * Token-only flow: registering a copier's trade token IS the consent, so
 * the mirrored relationship is created approved and enabled immediately —
 * no copier-side request or trader-side approval step exists.
 */
const buildApprovedSubscriptionRecord = (profile, credential, now) => ({
    trader_profile_id: profile.id,
    credential_id: credential.id,
    copier_loginid: credential.copier_loginid,
    copier_account_type: credential.copier_account_type,
    copier_currency: credential.copier_currency,
    max_stake: null,
    status: 'approved',
    is_enabled: true,
    updated_at: now,
});

const buildCredentialRecords = (profileId, accounts, token, now) =>
    accounts.map(account => ({
        trader_profile_id: profileId,
        copier_loginid: account.loginid,
        copier_account_type: account.is_virtual ? 'demo' : 'real',
        copier_currency: String(account.currency || '').toUpperCase(),
        ...encryptToken(token),
        is_enabled: true,
        last_validated_at: now,
        updated_at: now,
    }));

const buildBulkAccounts = (eligible, credentialRows) => {
    const credentialsById = new Map((credentialRows || []).map(item => [item.id, item]));
    return eligible
        .map(item => {
            const credential = credentialsById.get(item.credential_id);
            if (!credential || credential.copier_loginid !== item.copier_loginid) return null;
            try {
                return { token: decryptToken(credential), account_id: item.copier_loginid };
            } catch {
                // A credential that can no longer be decrypted (e.g. the server
                // encryption key was rotated) must never fail the whole fan-out.
                return null;
            }
        })
        .filter(Boolean);
};

/**
 * Deriv's bulk-purchase endpoint executes each copy trade with the copier's
 * own PAT and requires that PAT to own the paired account (trade scope).
 * Proving tradability through the official OTP endpoint (the same permission
 * bulk-purchase needs) keeps unusable (token, account) pairs out of storage:
 * a token created on the demo account can never silently hold a real-account
 * credential, and joining again with a second token can never overwrite a
 * working credential with one that cannot trade that account. Definitive
 * rejections (400/401/403) drop the account; transient unknowns (network
 * errors, 5xx) keep it so a momentary blip can never block registration.
 */
const filterTradableAccounts = async (token, accounts) => {
    const checks = await Promise.all(
        (accounts || []).map(async account => {
            try {
                const response = await fetch(
                    `${DERIV_REST_BASE_URL}/trading/v1/options/accounts/${encodeURIComponent(account.loginid)}/otp`,
                    {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${token}`,
                            'Deriv-App-ID': DERIV_APP_ID,
                            'Content-Type': 'application/json',
                        },
                    }
                );
                if (response.ok) return account;
                if ([400, 401, 403].includes(response.status)) return null;
                return account;
            } catch {
                return account;
            }
        })
    );
    return checks.filter(Boolean);
};

const requireOwnedSubscription = async (supabase, id, loginid) => {
    const { data, error } = await supabase
        .from('copy_trading_subscriptions')
        .select('id,trader_profile_id,credential_id,copier_loginid,status,is_enabled')
        .eq('id', id)
        .eq('copier_loginid', loginid)
        .maybeSingle();
    if (error) throw error;
    if (!data) throw Object.assign(new Error('Copy relationship was not found.'), { statusCode: 404 });
    return data;
};

module.exports = async (request, response) => {
    const cors = prepareCors(request, response);
    if (cors.handled) return;
    if (request.headers.origin && !cors.allowed)
        return sendJson(response, 403, { error: 'Unsupported request origin' });
    if (request.method !== 'POST') return sendJson(response, 405, { error: 'Method not allowed' });
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        return sendJson(response, 503, { error: 'Copy trading service is unavailable.' });
    }

    const rate = consumeRateLimit(request, 'copy-trading', 180, 60 * 1000);
    if (!rate.allowed) {
        response.setHeader('Retry-After', String(rate.retryAfterSeconds));
        return sendJson(response, 429, { error: 'Too many copy trading requests. Please wait and try again.' });
    }

    try {
        const bearerToken = getBearerToken(request);
        if (!bearerToken) return sendJson(response, 401, { error: 'A signed-in Deriv account is required.' });
        const body = await readJsonBody(request, 96 * 1024);
        const action = String(body.action || '');
        const expectedLoginid = normalizeDerivLoginid(body.loginid);
        const activeAccount = await authorizeDerivToken(bearerToken, expectedLoginid);
        const loginid = activeAccount.loginid;
        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

        if (action === 'overview') {
            const [{ data: profile, error: profileError }, { data: copying, error: copyingError }] = await Promise.all([
                supabase.from('copy_trading_profiles').select('*').eq('trader_loginid', loginid).maybeSingle(),
                supabase
                    .from('copy_trading_subscriptions')
                    .select('*,copy_trading_profiles(display_name,public_code,is_enabled)')
                    .eq('copier_loginid', loginid)
                    .order('updated_at', { ascending: false }),
            ]);
            if (profileError || copyingError) throw profileError || copyingError;
            let followers = [];
            let copierCredentials = [];
            if (profile) {
                const [{ data: followerRows, error: followerError }, { data: credentialRows, error: credentialError }] =
                    await Promise.all([
                        supabase
                            .from('copy_trading_subscriptions')
                            .select(
                                'id,trader_profile_id,copier_loginid,copier_account_type,copier_currency,status,is_enabled,updated_at'
                            )
                            .eq('trader_profile_id', profile.id)
                            .order('updated_at', { ascending: false }),
                        supabase
                            .from('copy_trading_copier_credentials')
                            .select(
                                'id,copier_loginid,copier_account_type,copier_currency,is_enabled,last_validated_at,updated_at'
                            )
                            .eq('trader_profile_id', profile.id)
                            .order('created_at', { ascending: true }),
                    ]);
                if (followerError || credentialError) throw followerError || credentialError;
                followers = (followerRows || []).filter(row => row.status !== 'revoked').map(publicSubscription);
                copierCredentials = (credentialRows || []).map(publicCredential);
            }
            return sendJson(response, 200, {
                account: { loginid, account_type: activeAccount.is_virtual ? 'demo' : 'real' },
                profile: publicProfile(profile),
                copier_credentials: copierCredentials,
                followers,
                // Revoked relationships are obsolete records — they never
                // belong in the active Copy Trading UI. Removal deletes the
                // row entirely, and any legacy revoked rows are filtered here.
                copying: (copying || []).filter(row => row.status !== 'revoked').map(publicSubscription),
            });
        }

        if (action === 'create_profile') {
            const displayName = cleanDisplayName(body.display_name) || `Trader ${loginid.slice(-4)}`;
            const { data: existing, error: existingError } = await supabase
                .from('copy_trading_profiles')
                .select('*')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (existingError) throw existingError;
            if (existing) {
                const { data, error } = await supabase
                    .from('copy_trading_profiles')
                    .update({ display_name: displayName, is_enabled: true, updated_at: new Date().toISOString() })
                    .eq('id', existing.id)
                    .select('*')
                    .single();
                if (error) throw error;
                return sendJson(response, 200, { profile: publicProfile(data) });
            }
            let result;
            for (let attempt = 0; attempt < 4; attempt += 1) {
                const { data, error } = await supabase
                    .from('copy_trading_profiles')
                    .upsert(
                        {
                            trader_loginid: loginid,
                            public_code: makePublicCode(),
                            display_name: displayName,
                            is_enabled: true,
                            updated_at: new Date().toISOString(),
                        },
                        { onConflict: 'trader_loginid', ignoreDuplicates: false }
                    )
                    .select('*')
                    .single();
                if (!error) {
                    result = data;
                    break;
                }
                if (error.code !== '23505') throw error;
            }
            if (!result) throw new Error('Could not create a unique trader code.');
            return sendJson(response, 200, { profile: publicProfile(result) });
        }

        if (action === 'set_profile_enabled') {
            const { data, error } = await supabase
                .from('copy_trading_profiles')
                .update({ is_enabled: body.enabled === true, updated_at: new Date().toISOString() })
                .eq('trader_loginid', loginid)
                .select('*')
                .maybeSingle();
            if (error) throw error;
            return sendJson(response, 200, { profile: publicProfile(data) });
        }

        if (action === 'update_trader_code') {
            // Revoke/change support for the trader code: pass an explicit
            // code to switch to it, or an empty one to auto-generate. The
            // previous code stops working for new copiers immediately, while
            // existing copy relationships are untouched.
            const requestedCode = String(body.code || '').trim().toUpperCase();
            if (requestedCode && !/^[A-Z0-9]{8,16}$/.test(requestedCode))
                throw new Error('Trader codes use 8 to 16 letters and numbers.');
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id,public_code')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) throw Object.assign(new Error('Trader profile was not found.'), { statusCode: 404 });
            if (requestedCode && requestedCode !== profile.public_code) {
                const { data: clash, error: clashError } = await supabase
                    .from('copy_trading_profiles')
                    .select('id')
                    .eq('public_code', requestedCode)
                    .maybeSingle();
                if (clashError) throw clashError;
                if (clash)
                    throw Object.assign(new Error('That trader code is already taken. Try another.'), {
                        statusCode: 409,
                    });
            }
            // An explicit code switches to it; an empty one generates a fresh code.
            const nextCode = requestedCode || makePublicCode();
            const { data, error } = await supabase
                .from('copy_trading_profiles')
                .update({ public_code: nextCode, updated_at: new Date().toISOString() })
                .eq('id', profile.id)
                .select('*')
                .single();
            if (error) {
                if (error.code === '23505')
                    throw Object.assign(new Error('That trader code is already taken. Try another.'), {
                        statusCode: 409,
                    });
                throw error;
            }
            return sendJson(response, 200, { profile: publicProfile(data) });
        }

        if (action === 'register_copier_token') {
            const copierToken = String(body.copier_token || '').trim();
            if (!TOKEN_PATTERN.test(copierToken)) throw new Error('Enter a valid Deriv trade token.');
            const now = new Date().toISOString();
            // Resolve (or silently create) the trader profile — the profile
            // is only an anchor for credentials, so it must never block a
            // copier token from being registered.
            let { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) {
                const created = { trader_loginid: loginid, public_code: makePublicCode(), display_name: `Trader ${loginid.slice(-4)}`, is_enabled: true, updated_at: now };
                const { data: upserted, error: upsertError } = await supabase
                    .from('copy_trading_profiles')
                    .upsert(created, { onConflict: 'trader_loginid', ignoreDuplicates: false })
                    .select('id')
                    .single();
                if (upsertError) throw upsertError;
                profile = upserted;
            }

            const copierAccounts = await filterTradableAccounts(
                copierToken,
                (await listDerivAccountsForToken(copierToken)).filter(account => account.loginid !== loginid)
            );
            if (!copierAccounts.length)
                throw Object.assign(
                    new Error(
                        'This token cannot place trades for any of your Deriv accounts. Create a trade-enabled token for the account you want to copy with and try again.'
                    ),
                    { statusCode: 400 }
                );
            const { data, error } = await supabase
                .from('copy_trading_copier_credentials')
                .upsert(
                    buildCredentialRecords(profile.id, copierAccounts, copierToken, now),
                    { onConflict: 'trader_profile_id,copier_loginid' }
                )
                .select('id,copier_loginid,copier_account_type,copier_currency,is_enabled,last_validated_at,updated_at')
                .order('copier_loginid');
            if (error) throw error;
            // Activate copying immediately for every registered account.
            const relationshipResults = await Promise.all(
                (data || []).map(credential =>
                    supabase
                        .from('copy_trading_subscriptions')
                        .upsert(buildApprovedSubscriptionRecord(profile, credential, now), {
                            onConflict: 'trader_profile_id,copier_loginid',
                            ignoreDuplicates: false,
                        })
                        .select('id')
                        .single()
                )
            );
            const relationshipError = relationshipResults.find(result => result.error)?.error;
            if (relationshipError) throw relationshipError;
            return sendJson(response, 200, { credentials: (data || []).map(publicCredential) });
        }

        if (action === 'join_by_trader_code') {
            // Copier-side self-service: the copier enters the trader's code
            // plus their own trade-enabled Deriv token. A valid trader code
            // is required before any copying is authorized; the token is
            // validated against Deriv and stored encrypted — it is never
            // exposed to anyone, including the trader.
            const traderCode = String(body.trader_code || '').trim().toUpperCase();
            if (!/^[A-Z0-9]{8,16}$/.test(traderCode)) throw new Error('Enter the trader code you want to copy.');
            const copierToken = String(body.copier_token || '').trim();
            if (!TOKEN_PATTERN.test(copierToken)) throw new Error('Enter your trade-enabled Deriv token.');
            const now = new Date().toISOString();
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id,trader_loginid,display_name,public_code,is_enabled')
                .eq('public_code', traderCode)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) throw Object.assign(new Error('No trader was found for that code.'), { statusCode: 404 });
            if (profile.trader_loginid === loginid)
                throw new Error('You cannot copy your own trades with your own trader code.');

            const copierAccounts = await filterTradableAccounts(
                copierToken,
                (await listDerivAccountsForToken(copierToken)).filter(account => account.loginid !== profile.trader_loginid)
            );
            if (!copierAccounts.length)
                throw Object.assign(
                    new Error(
                        'This token cannot place trades for any of your Deriv accounts. Create a trade-enabled token for the account you want to copy with and try again.'
                    ),
                    { statusCode: 400 }
                );
            const { data, error } = await supabase
                .from('copy_trading_copier_credentials')
                .upsert(buildCredentialRecords(profile.id, copierAccounts, copierToken, now), {
                    onConflict: 'trader_profile_id,copier_loginid',
                })
                .select('id,copier_loginid,copier_account_type,copier_currency,is_enabled,last_validated_at,updated_at')
                .order('copier_loginid');
            if (error) throw error;
            // Authorize and (re)activate copying immediately. Upserting over
            // the (trader, copier) key also revives any stale relationship
            // left behind by an earlier add/remove cycle — re-adding after a
            // removal never gets blocked by stale state.
            const relationshipResults = await Promise.all(
                (data || []).map(credential =>
                    supabase
                        .from('copy_trading_subscriptions')
                        .upsert(buildApprovedSubscriptionRecord(profile, credential, now), {
                            onConflict: 'trader_profile_id,copier_loginid',
                            ignoreDuplicates: false,
                        })
                        .select('id')
                        .single()
                )
            );
            const relationshipError = relationshipResults.find(result => result.error)?.error;
            if (relationshipError) throw relationshipError;
            return sendJson(response, 200, {
                credentials: (data || []).map(publicCredential),
                trader: {
                    display_name: profile.display_name,
                    public_code: profile.public_code,
                    is_enabled: profile.is_enabled !== false,
                },
            });
        }

        if (action === 'get_copier_account_balances') {
            // Trader-side balance display for authorized copy accounts. Each
            // stored copier token is decrypted server-side only for this
            // lookup; the raw token material never leaves this function and
            // only balance metadata is returned. When a token lacks the
            // permission (the accounts endpoint requires the trade scope) or
            // cannot be read, the account gets a graceful unavailable state
            // instead of breaking Copy Trading.
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) return sendJson(response, 200, { balances: [] });
            const { data: credentialRows, error: credentialError } = await supabase
                .from('copy_trading_copier_credentials')
                .select('id,copier_loginid,copier_currency,encrypted_token,token_iv,token_tag')
                .eq('trader_profile_id', profile.id)
                .order('created_at', { ascending: true });
            if (credentialError) throw credentialError;
            const balances = await Promise.all(
                (credentialRows || []).map(async credential => {
                    try {
                        const token = decryptToken(credential);
                        const accounts = await listDerivAccountsForToken(token);
                        const account = accounts.find(item => item.loginid === credential.copier_loginid);
                        const balance = Number(account?.balance);
                        if (!account || !Number.isFinite(balance))
                            return {
                                credential_id: credential.id,
                                copier_loginid: credential.copier_loginid,
                                status: 'unavailable',
                            };
                        return {
                            credential_id: credential.id,
                            copier_loginid: credential.copier_loginid,
                            status: 'ok',
                            balance,
                            currency: String(account.currency || credential.copier_currency).toUpperCase(),
                        };
                    } catch (balanceError) {
                        const statusCode = Number(balanceError?.statusCode) || 0;
                        return {
                            credential_id: credential.id,
                            copier_loginid: credential.copier_loginid,
                            status: statusCode === 401 || statusCode === 403 ? 'permission_unavailable' : 'unavailable',
                        };
                    }
                })
            );
            return sendJson(response, 200, { balances });
        }

        if (action === 'list_executions') {
            // Recent replication attempts for the signed-in trader: the
            // operational proof that accepted trades mirror to copiers, with
            // the exact reason recorded whenever one did not (no eligible
            // copiers, sharing paused, upstream per-account errors, …). Only
            // safe metadata is returned — never token or parameter secrets.
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) return sendJson(response, 200, { executions: [] });
            const { data: executions, error: executionsError } = await supabase
                .from('copy_trading_executions')
                .select('id,status,source_transaction_id,contract_parameters,result_summary,created_at,completed_at')
                .eq('trader_profile_id', profile.id)
                .order('created_at', { ascending: false })
                .limit(15);
            if (executionsError) throw executionsError;
            return sendJson(response, 200, {
                executions: (executions || []).map(row => ({
                    id: row.id,
                    status: row.status,
                    source_transaction_id: row.source_transaction_id,
                    contract_summary: {
                        contract_type: String(row.contract_parameters?.contract_type || ''),
                        symbol: String(row.contract_parameters?.underlying_symbol || row.contract_parameters?.symbol || ''),
                        amount: Number(row.contract_parameters?.amount) || 0,
                        currency: String(row.contract_parameters?.currency || ''),
                    },
                    result_summary: row.result_summary || {},
                    created_at: row.created_at,
                    completed_at: row.completed_at,
                })),
            });
        }

        if (action === 'remove_copier_token') {
            const credentialId = String(body.credential_id || '');
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) throw Object.assign(new Error('Trader profile was not found.'), { statusCode: 404 });
            const { data: credential, error: credentialError } = await supabase
                .from('copy_trading_copier_credentials')
                .select('id,copier_loginid')
                .eq('id', credentialId)
                .eq('trader_profile_id', profile.id)
                .maybeSingle();
            if (credentialError) throw credentialError;
            if (!credential) throw Object.assign(new Error('Copier access was not found.'), { statusCode: 404 });

            // Full teardown scoped to THIS copy account only: the mirrored
            // relationships are deleted (not just flagged revoked) so no
            // obsolete entry can stay stuck in either side's UI. Other copy
            // accounts are unaffected — every relationship is independent.
            const { error: subscriptionError } = await supabase
                .from('copy_trading_subscriptions')
                .delete()
                .eq('trader_profile_id', profile.id)
                .eq('copier_loginid', credential.copier_loginid);
            if (subscriptionError) throw subscriptionError;
            const { error } = await supabase
                .from('copy_trading_copier_credentials')
                .delete()
                .eq('id', credential.id)
                .eq('trader_profile_id', profile.id);
            if (error) throw error;
            return sendJson(response, 200, { removed: true });
        }

        if (action === 'set_copier_credential_enabled') {
            // Trader-side pause/resume for one registered copier account.
            // The credential and its mirrored subscription are kept in sync
            // so the execution gate stays unambiguous.
            const credentialId = String(body.credential_id || '');
            const enabled = body.enabled === true;
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) throw Object.assign(new Error('Trader profile was not found.'), { statusCode: 404 });
            const now = new Date().toISOString();
            const { data: credential, error: credentialError } = await supabase
                .from('copy_trading_copier_credentials')
                .update({ is_enabled: enabled, last_validated_at: now, updated_at: now })
                .eq('id', credentialId)
                .eq('trader_profile_id', profile.id)
                .select('id,copier_loginid,copier_account_type,copier_currency,is_enabled,last_validated_at,updated_at')
                .maybeSingle();
            if (credentialError) throw credentialError;
            if (!credential) throw Object.assign(new Error('Copier access was not found.'), { statusCode: 404 });
            const { error: subscriptionError } = await supabase
                .from('copy_trading_subscriptions')
                .update({ is_enabled: enabled, updated_at: now })
                .eq('credential_id', credential.id);
            if (subscriptionError) throw subscriptionError;
            return sendJson(response, 200, { credential: publicCredential(credential) });
        }
        if (action === 'set_subscription_enabled') {
            const id = String(body.subscription_id || '');
            await requireOwnedSubscription(supabase, id, loginid);
            const { data, error } = await supabase
                .from('copy_trading_subscriptions')
                .update({ is_enabled: body.enabled === true, updated_at: new Date().toISOString() })
                .eq('id', id)
                .eq('copier_loginid', loginid)
                .select('*,copy_trading_profiles(display_name,public_code)')
                .single();
            if (error) throw error;
            return sendJson(response, 200, { subscription: publicSubscription(data) });
        }

        if (action === 'revoke_subscription') {
            const id = String(body.subscription_id || '');
            const owned = await requireOwnedSubscription(supabase, id, loginid);
            // Full removal scoped to THIS relationship only: the stored
            // credential and every subscription row for this (trader, copier)
            // pair are deleted, so nothing revoked lingers in the operational
            // flow and the trader can be re-added cleanly later.
            if (owned.credential_id) {
                const { error: credentialError } = await supabase
                    .from('copy_trading_copier_credentials')
                    .delete()
                    .eq('id', owned.credential_id)
                    .eq('copier_loginid', loginid);
                if (credentialError) throw credentialError;
            }
            const { error: subscriptionError } = await supabase
                .from('copy_trading_subscriptions')
                .delete()
                .eq('trader_profile_id', owned.trader_profile_id)
                .eq('copier_loginid', loginid);
            if (subscriptionError) throw subscriptionError;
            return sendJson(response, 200, { revoked: true });
        }

                if (action === 'execute') {
            const sourceTransactionId = String(body.source_transaction_id || '').trim();
            if (!SOURCE_ID_PATTERN.test(sourceTransactionId))
                throw new Error('A valid source transaction is required.');
            const parameters = validateContractParameters(body.contract_parameters);
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('*')
                .eq('trader_loginid', loginid)
                .eq('is_enabled', true)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) return sendJson(response, 200, { copied: 0, skipped: true, reason: 'sharing_disabled' });

            const { data: execution, error: insertError } = await supabase
                .from('copy_trading_executions')
                .insert({
                    trader_profile_id: profile.id,
                    master_loginid: loginid,
                    source_transaction_id: sourceTransactionId,
                    contract_parameters: parameters,
                    status: 'processing',
                })
                .select('id')
                .maybeSingle();
            if (insertError?.code === '23505')
                return sendJson(response, 200, { copied: 0, skipped: true, reason: 'duplicate' });
            if (insertError) throw insertError;

            try {
                const accountType = activeAccount.is_virtual ? 'demo' : 'real';
                const { data: subscriptions, error: subscriptionsError } = await supabase
                    .from('copy_trading_subscriptions')
                    .select('id,credential_id,copier_loginid,copier_account_type,copier_currency')
                    .eq('trader_profile_id', profile.id)
                    .eq('status', 'approved')
                    .eq('is_enabled', true)
                    .eq('copier_account_type', accountType)
                    .eq('copier_currency', parameters.currency)
                    .limit(100);
                if (subscriptionsError) throw subscriptionsError;

                const eligible = (subscriptions || []).filter(
                    item => item.credential_id && item.copier_loginid !== loginid
                );
                if (!eligible.length) {
                    await supabase
                        .from('copy_trading_executions')
                        .update({
                            status: 'skipped',
                            completed_at: new Date().toISOString(),
                            result_summary: { reason: 'no_eligible_copiers' },
                        })
                        .eq('id', execution.id);
                    return sendJson(response, 200, { copied: 0, skipped: true, reason: 'no_eligible_copiers' });
                }

                const credentialIds = eligible.map(item => item.credential_id).filter(Boolean);
                const { data: credentialRows, error: credentialError } = await supabase
                    .from('copy_trading_copier_credentials')
                    .select('id,copier_loginid,encrypted_token,token_iv,token_tag')
                    .in('id', credentialIds)
                    .eq('is_enabled', true);
                if (credentialError) throw credentialError;
                const accounts = buildBulkAccounts(eligible, credentialRows);
                if (!accounts.length) {
                    await supabase
                        .from('copy_trading_executions')
                        .update({
                            status: 'skipped',
                            completed_at: new Date().toISOString(),
                            result_summary: { reason: 'no_active_credentials' },
                        })
                        .eq('id', execution.id);
                    return sendJson(response, 200, { copied: 0, skipped: true, reason: 'no_active_credentials' });
                }
                const derivResponse = await fetch(
                    `${DERIV_REST_BASE_URL}/trading/v1/options/contracts/bulk-purchase/${accountType}`,
                    {
                        method: 'POST',
                        headers: { 'Deriv-App-ID': DERIV_APP_ID, 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            contract_parameters: toBulkPurchaseParameters(parameters),
                            accounts,
                        }),
                    }
                );
                const payload = await derivResponse.json().catch(() => ({}));
                const results = Array.isArray(payload?.data?.transactions)
                    ? payload.data.transactions
                    : Array.isArray(payload?.results)
                      ? payload.results
                      : [];
                const copied = results.filter(
                    item => !item?.error && (item?.contract_id || item?.transaction_id || item?.buy)
                ).length;
                const failed = Math.max(0, accounts.length - copied);
                const status = !derivResponse.ok || copied === 0 ? 'failed' : failed > 0 ? 'partial' : 'completed';
                const summary = {
                    requested: accounts.length,
                    copied,
                    failed,
                    upstream_status: derivResponse.status,
                    errors: results
                        .filter(item => item?.error)
                        .map(item => ({
                            account_id: item.account_id,
                            code: item.error.code,
                            message: item.error.message,
                        }))
                        .slice(0, 100),
                };
                await supabase
                    .from('copy_trading_executions')
                    .update({ status, completed_at: new Date().toISOString(), result_summary: summary })
                    .eq('id', execution.id);
                return sendJson(response, derivResponse.ok ? 200 : 502, summary);
            } catch (executionError) {
                await supabase
                    .from('copy_trading_executions')
                    .update({
                        status: 'failed',
                        completed_at: new Date().toISOString(),
                        result_summary: { reason: 'execution_error' },
                    })
                    .eq('id', execution.id);
                throw executionError;
            }
        }

        return sendJson(response, 400, { error: 'Unsupported copy trading action.' });
    } catch (error) {
        const statusCode = Number(error?.statusCode) || 500;
        return sendJson(response, statusCode, {
            error: statusCode >= 500 ? 'Copy trading request failed.' : error.message || 'Copy trading request failed.',
        });
    }
};

module.exports.__test = {
    buildBulkAccounts,
    buildCredentialRecords,
    buildApprovedSubscriptionRecord,
    toBulkPurchaseParameters,
    decryptToken,
    encryptToken,
    publicCredential,
    publicSubscription,
    validateContractParameters,
};
