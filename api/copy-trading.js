/* eslint-disable @typescript-eslint/no-require-imports */
const { createClient } = require('@supabase/supabase-js');
const { createCipheriv, createDecipheriv, randomBytes } = require('crypto');
const {
    authorizeDerivToken,
    consumeRateLimit,
    getBearerToken,
    normalizeDerivLoginid,
    prepareCors,
    readJsonBody,
    sendJson,
} = require('./_security');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const DERIV_APP_ID = process.env.APP_ID || '33Iv4avyjrjcCHpv0zWZi';
const DERIV_REST_BASE_URL = process.env.DERIV_REST_BASE_URL || 'https://api.derivws.com';
const TOKEN_PATTERN = /^[A-Za-z0-9._~+\-/=]{10,4096}$/;
const CODE_PATTERN = /^[A-Z0-9]{8,16}$/;
const SOURCE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const ALLOWED_PARAMETER_KEYS = new Set([
    'amount',
    'app_markup_percentage',
    'barrier',
    'barrier2',
    'basis',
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
]);

const getEncryptionKey = () => {
    const raw = String(process.env.COPY_TRADING_ENCRYPTION_KEY || '').trim();
    if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
    const decoded = Buffer.from(raw, 'base64');
    return decoded.length === 32 ? decoded : null;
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
    const duration = Number(parameters.duration);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('A positive contract amount is required.');
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('A positive contract duration is required.');
    if (!/^[A-Z0-9_]{2,40}$/i.test(String(parameters.contract_type || ''))) throw new Error('Invalid contract type.');
    if (!/^[A-Z0-9_]{2,40}$/i.test(String(parameters.symbol || ''))) throw new Error('Invalid market symbol.');
    if (!/^[A-Z0-9]{2,16}$/i.test(String(parameters.currency || ''))) throw new Error('Invalid contract currency.');
    if (!/^[a-z]{1,8}$/i.test(String(parameters.duration_unit || ''))) throw new Error('Invalid duration unit.');
    parameters.amount = amount;
    parameters.duration = duration;
    parameters.currency = String(parameters.currency).toUpperCase();
    return parameters;
};

const publicProfile = profile =>
    profile && {
        id: profile.id,
        public_code: profile.public_code,
        display_name: profile.display_name,
        is_enabled: profile.is_enabled,
    };

const publicSubscription = row => ({
    id: row.id,
    trader_profile_id: row.trader_profile_id,
    trader_name: row.copy_trading_profiles?.display_name || '',
    trader_code: row.copy_trading_profiles?.public_code || '',
    copier_loginid: row.copier_loginid,
    copier_account_type: row.copier_account_type,
    copier_currency: row.copier_currency,
    max_stake: Number(row.max_stake),
    status: row.status,
    is_enabled: row.is_enabled,
    updated_at: row.updated_at,
});

const requireOwnedSubscription = async (supabase, id, loginid) => {
    const { data, error } = await supabase
        .from('copy_trading_subscriptions')
        .select('id,copier_loginid,status,is_enabled')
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
                    .select('*,copy_trading_profiles(display_name,public_code)')
                    .eq('copier_loginid', loginid)
                    .order('updated_at', { ascending: false }),
            ]);
            if (profileError || copyingError) throw profileError || copyingError;
            let followers = [];
            if (profile) {
                const { data, error } = await supabase
                    .from('copy_trading_subscriptions')
                    .select(
                        'id,copier_loginid,copier_account_type,copier_currency,max_stake,status,is_enabled,updated_at'
                    )
                    .eq('trader_profile_id', profile.id)
                    .order('updated_at', { ascending: false });
                if (error) throw error;
                followers = (data || []).map(publicSubscription);
            }
            return sendJson(response, 200, {
                account: { loginid, account_type: activeAccount.is_virtual ? 'demo' : 'real' },
                profile: publicProfile(profile),
                followers,
                copying: (copying || []).map(publicSubscription),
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

        if (action === 'request_copy') {
            const code = String(body.trader_code || '')
                .trim()
                .toUpperCase();
            const copierToken = String(body.copier_token || '').trim();
            const maxStake = Number(body.max_stake);
            if (!CODE_PATTERN.test(code)) throw new Error('Enter a valid trader code.');
            if (!TOKEN_PATTERN.test(copierToken)) throw new Error('Enter a valid Deriv trade token.');
            if (!Number.isFinite(maxStake) || maxStake <= 0 || maxStake > 1000000) {
                throw new Error('Maximum copied stake must be greater than zero.');
            }
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('*')
                .eq('public_code', code)
                .eq('is_enabled', true)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile)
                throw Object.assign(new Error('This trader code is not accepting copiers.'), { statusCode: 404 });
            if (profile.trader_loginid === loginid) throw new Error('You cannot copy your own account.');
            const tokenAccount = await authorizeDerivToken(copierToken, loginid);
            const encrypted = encryptToken(copierToken);
            const { data, error } = await supabase
                .from('copy_trading_subscriptions')
                .upsert(
                    {
                        trader_profile_id: profile.id,
                        copier_loginid: loginid,
                        copier_account_type: tokenAccount.is_virtual ? 'demo' : 'real',
                        copier_currency: String(tokenAccount.currency || '').toUpperCase(),
                        ...encrypted,
                        max_stake: maxStake,
                        status: 'pending',
                        is_enabled: true,
                        updated_at: new Date().toISOString(),
                    },
                    { onConflict: 'trader_profile_id,copier_loginid' }
                )
                .select('*,copy_trading_profiles(display_name,public_code)')
                .single();
            if (error) throw error;
            return sendJson(response, 200, { subscription: publicSubscription(data) });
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
            await requireOwnedSubscription(supabase, id, loginid);
            const { error } = await supabase
                .from('copy_trading_subscriptions')
                .update({
                    status: 'revoked',
                    is_enabled: false,
                    encrypted_token: '',
                    token_iv: '',
                    token_tag: '',
                    updated_at: new Date().toISOString(),
                })
                .eq('id', id)
                .eq('copier_loginid', loginid);
            if (error) throw error;
            return sendJson(response, 200, { revoked: true });
        }

        if (action === 'review_request') {
            const id = String(body.subscription_id || '');
            const status = body.approved === true ? 'approved' : 'rejected';
            const { data: profile, error: profileError } = await supabase
                .from('copy_trading_profiles')
                .select('id')
                .eq('trader_loginid', loginid)
                .maybeSingle();
            if (profileError) throw profileError;
            if (!profile) throw Object.assign(new Error('Trader profile was not found.'), { statusCode: 404 });
            const updates = { status, is_enabled: status === 'approved', updated_at: new Date().toISOString() };
            if (status === 'rejected') Object.assign(updates, { encrypted_token: '', token_iv: '', token_tag: '' });
            const { data, error } = await supabase
                .from('copy_trading_subscriptions')
                .update(updates)
                .eq('id', id)
                .eq('trader_profile_id', profile.id)
                .eq('status', 'pending')
                .select('id,copier_loginid,copier_account_type,copier_currency,max_stake,status,is_enabled,updated_at')
                .maybeSingle();
            if (error) throw error;
            if (!data) throw Object.assign(new Error('Copy request was not found.'), { statusCode: 404 });
            return sendJson(response, 200, { subscription: publicSubscription(data) });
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
                    .select('*')
                    .eq('trader_profile_id', profile.id)
                    .eq('status', 'approved')
                    .eq('is_enabled', true)
                    .eq('copier_account_type', accountType)
                    .eq('copier_currency', parameters.currency)
                    .gte('max_stake', parameters.amount)
                    .limit(100);
                if (subscriptionsError) throw subscriptionsError;

                const eligible = (subscriptions || []).filter(item => item.copier_loginid !== loginid);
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

                const accounts = eligible.map(item => ({ token: decryptToken(item), account_id: item.copier_loginid }));
                const derivResponse = await fetch(
                    `${DERIV_REST_BASE_URL}/trading/v1/options/contracts/bulk-purchase/${accountType}`,
                    {
                        method: 'POST',
                        headers: { 'Deriv-App-ID': DERIV_APP_ID, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ contract_parameters: parameters, accounts }),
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
                const failed = Math.max(0, eligible.length - copied);
                const status = !derivResponse.ok || copied === 0 ? 'failed' : failed > 0 ? 'partial' : 'completed';
                const summary = {
                    requested: eligible.length,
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
        return sendJson(response, error.statusCode || 500, { error: error.message || 'Copy trading request failed.' });
    }
};

module.exports.__test = {
    decryptToken,
    encryptToken,
    publicSubscription,
    validateContractParameters,
};
