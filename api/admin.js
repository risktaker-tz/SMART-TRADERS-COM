const { createClient } = require('@supabase/supabase-js');
const {
    consumeRateLimit,
    getBearerToken,
    prepareCors,
    readJsonBody,
    sendJson,
} = require('./_security');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

const ADMIN_ACTIONS = new Set([
    'admin_add_community_link',
    'admin_archive_bot',
    'admin_archive_bot_category',
    'admin_clear_competition_records',
    'admin_create_bot',
    'admin_create_bot_category',
    'admin_delete_bot_cascade',
    'admin_delete_bot_category',
    'admin_delete_community_link',
    'admin_export_competition_winners',
    'admin_finalize_competition_winners',
    'admin_get_app_settings',
    'admin_get_competition_config',
    'admin_list_competition_participants',
    'admin_reorder_community_links',
    'admin_save_competition_config',
    'admin_set_competition_participant_status',
    'admin_update_bot',
    'admin_update_community_link',
    'admin_upsert_app_setting',
    'fn_update_admin_password',
    'fn_update_admin_username',
]);

const cleanCredential = (value, maximumLength) => String(value || '').trim().slice(0, maximumLength);

module.exports = async (request, response) => {
    const cors = prepareCors(request, response);
    if (cors.handled) return;
    if (request.headers.origin && !cors.allowed) {
        sendJson(response, 403, { error: 'Unsupported request origin' });
        return;
    }
    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
    }
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        sendJson(response, 503, { error: 'Admin service is temporarily unavailable.' });
        return;
    }

    try {
        const body = await readJsonBody(request, 64 * 1024);
        const action = String(body.action || '');
        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

        if (action === 'login') {
            const rate = consumeRateLimit(request, 'admin-login', 5, 15 * 60 * 1000);
            response.setHeader('RateLimit-Remaining', String(rate.remaining));
            if (!rate.allowed) {
                response.setHeader('Retry-After', String(rate.retryAfterSeconds));
                sendJson(response, 429, { success: false, rateLimited: true });
                return;
            }
            const username = cleanCredential(body.username, 80);
            const password = String(body.password || '').slice(0, 256);
            if (!username || !password) {
                sendJson(response, 400, { success: false, error: 'Username and password are required.' });
                return;
            }
            const { data, error } = await supabase.rpc('admin_login', {
                p_username: username,
                p_password: password,
            });
            if (error) throw error;
            sendJson(response, data?.success ? 200 : data?.rateLimited ? 429 : 401, data || { success: false });
            return;
        }

        const rate = consumeRateLimit(request, 'admin-api', 180, 60 * 1000);
        response.setHeader('RateLimit-Remaining', String(rate.remaining));
        if (!rate.allowed) {
            response.setHeader('Retry-After', String(rate.retryAfterSeconds));
            sendJson(response, 429, { error: 'Too many admin requests. Please wait and try again.' });
            return;
        }

        const sessionToken = getBearerToken(request);
        if (!sessionToken) {
            sendJson(response, 401, { error: 'Admin session is required.' });
            return;
        }

        if (action === 'validate') {
            const { data, error } = await supabase.rpc('is_admin_session_valid', { p_session_token: sessionToken });
            if (error) throw error;
            sendJson(response, data === true ? 200 : 401, { valid: data === true });
            return;
        }

        if (!ADMIN_ACTIONS.has(action)) {
            sendJson(response, 400, { error: 'Unsupported admin action.' });
            return;
        }

        const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? { ...body.args } : {};
        args.p_session_token = sessionToken;
        const { data, error } = await supabase.rpc(action, args);
        if (error) throw error;
        sendJson(response, 200, { data });
    } catch (error) {
        const statusCode = Number(error?.statusCode) || 500;
        sendJson(response, statusCode, {
            error: statusCode === 500 ? 'Admin request failed.' : error.message,
        });
    }
};
