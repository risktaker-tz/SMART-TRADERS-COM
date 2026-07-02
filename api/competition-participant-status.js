const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://syjtwagdbnohhiwufdax.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const MAX_BODY_BYTES = 8 * 1024;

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

const buildParticipantSnapshot = participant => {
    if (!participant) {
        return {
            status: 'not_joined',
            status_label: 'Not joined',
            message: 'Complete the form and accept the terms to join this competition.',
        };
    }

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
        rank_position: participant.rank_position || null,
        starting_balance: participant.starting_balance,
        current_balance: participant.current_balance,
        account_currency: participant.account_currency,
        joined_at: participant.joined_at,
        starting_balance_locked_at: participant.starting_balance_locked_at,
        last_synced_at: participant.last_synced_at,
    };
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
        sendJson(response, 503, { error: 'Competition status service is not configured.' });
        return;
    }

    try {
        const body = await readBody(request);
        const competitionId = String(body.competition_id || '').trim();
        const loginid = String(body.loginid || '').trim().toUpperCase();

        if (!competitionId || !loginid) {
            sendJson(response, 400, { error: 'Missing competition status details.' });
            return;
        }

        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
            auth: { persistSession: false },
        });
        const { data, error } = await supabase
            .from('competition_participants')
            .select(
                'id,status,disqualification_reason,growth_percent,deposits_after_lock,withdrawals_after_lock,starting_balance,current_balance,account_currency,joined_at,starting_balance_locked_at,last_synced_at'
            )
            .eq('competition_id', competitionId)
            .eq('deriv_loginid', loginid)
            .order('joined_at', { ascending: false })
            .limit(1)
            .maybeSingle();

        if (error) throw error;
        let participant = data;

        if (participant && ['active', 'closed'].includes(participant.status) && participant.starting_balance !== null) {
            const { data: rankedRows } = await supabase
                .from('competition_participants')
                .select('id,status,starting_balance,growth_percent,joined_at')
                .eq('competition_id', competitionId)
                .in('status', ['active', 'closed'])
                .not('starting_balance', 'is', null)
                .order('growth_percent', { ascending: false })
                .order('joined_at', { ascending: true });

            const rankIndex = (rankedRows || []).findIndex(row => row.id === participant.id);
            participant = { ...participant, rank_position: rankIndex >= 0 ? rankIndex + 1 : null };
        }

        sendJson(response, 200, { participant: buildParticipantSnapshot(participant) });
    } catch (error) {
        sendJson(response, 500, {
            error: error instanceof Error ? error.message : 'Competition status service failed.',
        });
    }
};
