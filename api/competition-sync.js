const { createClient } = require('@supabase/supabase-js');

const DERIV_WS_URL = `wss://ws.derivws.com/websockets/v3?app_id=${process.env.APP_ID || '33o1AwXxVY6L5Bj5WDP1y'}`;
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://syjtwagdbnohhiwufdax.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const MAX_BODY_BYTES = 24 * 1024;
const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{10,4096}$/;

const sendJson = (response, statusCode, payload) => {
    response.statusCode = statusCode;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.end(JSON.stringify(payload));
};

const isOriginAllowed = (requestOrigin, requestHost) => {
    if (!requestOrigin) return true;
    try {
        const originUrl = new URL(requestOrigin);
        if (!['https:', 'http:'].includes(originUrl.protocol)) return false;
        if (requestHost && originUrl.hostname === requestHost.split(':')[0]) return true;
        if (originUrl.hostname.endsWith('.vercel.app')) return true;
        return originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1';
    } catch {
        return false;
    }
};

const readBody = async request => {
    let body = '';
    for await (const chunk of request) {
        if (body.length + chunk.length > MAX_BODY_BYTES) throw new Error('Request body too large');
        body += chunk;
    }
    return JSON.parse(body || '{}');
};

const openDerivSocket = () =>
    new Promise((resolve, reject) => {
        const socket = new WebSocket(DERIV_WS_URL);
        const timer = setTimeout(() => {
            socket.close();
            reject(new Error('Deriv connection timed out'));
        }, 10000);

        socket.addEventListener('open', () => {
            clearTimeout(timer);
            resolve(socket);
        });
        socket.addEventListener('error', () => {
            clearTimeout(timer);
            reject(new Error('Deriv connection failed'));
        });
    });

const sendDeriv = (socket, payload) =>
    new Promise((resolve, reject) => {
        const reqId = Math.floor(Math.random() * 1e9);
        const timer = setTimeout(() => {
            socket.removeEventListener('message', handleMessage);
            reject(new Error('Deriv request timed out'));
        }, 12000);

        const handleMessage = event => {
            let response;
            try {
                response = JSON.parse(event.data);
            } catch {
                return;
            }
            if (response.req_id !== reqId) return;
            clearTimeout(timer);
            socket.removeEventListener('message', handleMessage);
            if (response.error) {
                reject(new Error(response.error.message || 'Deriv request failed'));
                return;
            }
            resolve(response);
        };

        socket.addEventListener('message', handleMessage);
        socket.send(JSON.stringify({ ...payload, req_id: reqId }));
    });

const toNumber = value => {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const buildParticipantSnapshot = participant => {
    if (!participant) return null;

    const status = participant.status || 'not_joined';
    const reason = participant.disqualification_reason || '';
    const labels = {
        pending_start_balance: 'Joined',
        active: 'Competing',
        disqualified: 'Disqualified',
        closed: 'Completed',
        withdrawn: 'Withdrawn',
    };
    const messages = {
        pending_start_balance:
            'You have joined. Your starting balance will lock on your first qualifying real-account trade.',
        active: 'You are competing. Your ranking is based on percentage growth from your locked starting balance.',
        disqualified: reason ? `You have been disqualified: ${reason}` : 'You have been disqualified from this competition.',
        closed: 'Your competition entry is complete.',
        withdrawn: 'Your competition entry has been withdrawn.',
    };

    return {
        id: participant.id,
        status,
        status_label: labels[status] || status,
        message: messages[status] || 'Competition status is available.',
        disqualification_reason: participant.disqualification_reason,
        growth_percent: Number(participant.growth_percent || 0),
        deposits_after_lock: Number(participant.deposits_after_lock || 0),
        withdrawals_after_lock: Number(participant.withdrawals_after_lock || 0),
        starting_balance: participant.starting_balance,
        current_balance: participant.current_balance,
        account_currency: participant.account_currency,
        joined_at: participant.joined_at,
        starting_balance_locked_at: participant.starting_balance_locked_at,
        last_synced_at: participant.last_synced_at,
    };
};

const fetchParticipantStatus = async ({ supabase, loginid }) => {
    const { data, error } = await supabase
        .from('competition_participants')
        .select(
            'id,status,disqualification_reason,growth_percent,deposits_after_lock,withdrawals_after_lock,starting_balance,current_balance,account_currency,joined_at,starting_balance_locked_at,last_synced_at'
        )
        .eq('deriv_loginid', loginid.toUpperCase())
        .order('joined_at', { ascending: false })
        .limit(1)
        .maybeSingle();

    if (error) return null;
    return buildParticipantSnapshot(data);
};

const syncStatement = async ({ supabase, token, loginid }) => {
    const socket = await openDerivSocket();
    try {
        const authResponse = await sendDeriv(socket, { authorize: token });
        const authorize = authResponse.authorize || {};
        const authorizedLoginid = String(authorize.loginid || '').toUpperCase();

        if (!authorizedLoginid || authorizedLoginid !== loginid.toUpperCase()) {
            return { success: false, statusCode: 403, message: 'Deriv token does not match the active account.' };
        }

        if (authorizedLoginid.startsWith('VR') || authorize.is_virtual === 1 || authorize.is_virtual === true) {
            return { success: false, statusCode: 403, message: 'Competitions are strictly for real Deriv accounts.' };
        }

        const balanceResponse = await sendDeriv(socket, { balance: 1 });
        const balance = toNumber(balanceResponse.balance?.balance);
        const currency = balanceResponse.balance?.currency || authorize.currency || 'USD';

        const statementResponse = await sendDeriv(socket, {
            statement: 1,
            description: 1,
            limit: 100,
        });
        const transactions = (statementResponse.statement?.transactions || []).slice().reverse();

        let recorded = 0;
        for (const transaction of transactions) {
            const actionType = String(transaction.action_type || transaction.action || '').toLowerCase();
            const amount = Math.abs(Number(transaction.amount || 0));
            const balanceAfter = toNumber(transaction.balance_after);
            const basePayload = {
                deriv_loginid: authorizedLoginid,
                account_type: 'real',
                account_currency: currency,
                transaction_id: String(transaction.transaction_id || ''),
                contract_id: transaction.contract_id ? String(transaction.contract_id) : null,
                balance_after: balanceAfter,
                raw_transaction_time: transaction.transaction_time || transaction.purchase_time || null,
            };

            if (actionType === 'buy' || actionType === 'sell') {
                const profit = actionType === 'sell' ? toNumber(transaction.amount) : null;
                const stake = actionType === 'buy' ? amount : 0;
                const balanceBefore = actionType === 'buy' && balanceAfter !== null ? balanceAfter + stake : null;
                const { error } = await supabase.rpc('competition_record_trade_event', {
                    p_payload: {
                        ...basePayload,
                        event_type: actionType,
                        stake,
                        profit,
                        balance_before: balanceBefore,
                    },
                });
                if (!error) recorded++;
            }

            if (actionType === 'deposit' || actionType === 'withdrawal') {
                const { error } = await supabase.rpc('competition_record_cash_event', {
                    p_payload: {
                        ...basePayload,
                        event_type: actionType,
                        amount,
                    },
                });
                if (!error) recorded++;
            }
        }

        if (balance !== null) {
            await supabase.rpc('competition_record_trade_event', {
                p_payload: {
                    deriv_loginid: authorizedLoginid,
                    account_type: 'real',
                    account_currency: currency,
                    event_type: 'balance_snapshot',
                    transaction_id: `balance-${Date.now()}`,
                    balance_after: balance,
                    stake: 0,
                },
            });
        }

        const participant = await fetchParticipantStatus({ supabase, loginid: authorizedLoginid });

        return { success: true, statusCode: 200, recorded, balance, currency, participant };
    } finally {
        socket.close();
    }
};

module.exports = async (request, response) => {
    const requestOrigin = request.headers.origin;
    const requestHost = request.headers.host;
    const originAllowed = isOriginAllowed(requestOrigin, requestHost);

    if (requestOrigin && originAllowed) {
        response.setHeader('Access-Control-Allow-Origin', requestOrigin);
        response.setHeader('Vary', 'Origin');
    }

    if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        response.statusCode = originAllowed ? 204 : 403;
        response.end();
        return;
    }

    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
    }

    if (requestOrigin && !originAllowed) {
        sendJson(response, 403, { error: 'Unsupported request origin' });
        return;
    }

    if (!SUPABASE_SERVICE_ROLE_KEY) {
        sendJson(response, 503, { error: 'Competition sync service is not configured.' });
        return;
    }

    try {
        const body = await readBody(request);
        const token = String(body.token || '').trim();
        const loginid = String(body.loginid || '').trim().toUpperCase();

        if (!TOKEN_PATTERN.test(token) || !loginid) {
            sendJson(response, 400, { error: 'Missing or invalid sync credentials.' });
            return;
        }

        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
            auth: { persistSession: false },
        });
        const result = await syncStatement({ supabase, token, loginid });
        sendJson(response, result.statusCode, result.success ? result : { error: result.message });
    } catch (error) {
        sendJson(response, 500, { error: error instanceof Error ? error.message : 'Competition sync failed.' });
    }
};
