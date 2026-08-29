/* eslint-disable @typescript-eslint/no-require-imports */
const { createClient } = require('@supabase/supabase-js');
const { consumeRateLimit, sendJson } = require('./_security');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
const RELEASE_KEYS = ['apd_si_v2_enabled', 'apd_si_v2_research_cohort', 'apd_si_v2_influence_cohort'];
const SAFE_INITIAL_SETTINGS = {
    apd_si_v2_enabled: 'true',
    apd_si_v2_research_cohort: 'DOT92632356,VRTC1',
    apd_si_v2_influence_cohort: '',
};
const CLOSED_RELEASE = {
    sandboxAllowed: false,
    researchAllowed: false,
    influenceAllowed: false,
    reason: 'feature_disabled',
};

const normalizeLoginId = value =>
    String(value || '')
        .trim()
        .toUpperCase();

const parseCohort = value =>
    new Set(
        String(value || '')
            .split(',')
            .map(normalizeLoginId)
            .filter(Boolean)
    );

const includesLogin = (cohort, loginId) => cohort.has('*') || (Boolean(loginId) && cohort.has(loginId));

const evaluateRelease = (settings, rawLoginId) => {
    if (settings.apd_si_v2_enabled !== 'true') return { ...CLOSED_RELEASE };

    const loginId = normalizeLoginId(rawLoginId);
    if (!loginId) return { ...CLOSED_RELEASE, reason: 'login_required' };

    const researchAllowed = includesLogin(parseCohort(settings.apd_si_v2_research_cohort), loginId);
    if (!researchAllowed) return { ...CLOSED_RELEASE, reason: 'outside_research_cohort' };

    return {
        sandboxAllowed: true,
        researchAllowed: true,
        influenceAllowed: includesLogin(parseCohort(settings.apd_si_v2_influence_cohort), loginId),
        reason: 'available',
    };
};

module.exports = async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        sendJson(response, 405, { access: CLOSED_RELEASE, error: 'Method not allowed' });
        return;
    }

    const rate = consumeRateLimit(request, 'apd-si-release', 120, 60 * 1000);
    if (!rate.allowed) {
        response.setHeader('Retry-After', String(rate.retryAfterSeconds));
        sendJson(response, 429, { access: CLOSED_RELEASE });
        return;
    }

    const loginId = normalizeLoginId(request.query?.login_id);
    if (!/^[A-Z0-9_-]{1,32}$/.test(loginId)) {
        sendJson(response, 200, { access: { ...CLOSED_RELEASE, reason: 'login_required' } });
        return;
    }

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        sendJson(response, 503, { access: CLOSED_RELEASE, error: 'Release service is unavailable.' });
        return;
    }

    try {
        const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
            auth: { persistSession: false },
        });
        const { data, error } = await supabase.from('app_settings').select('key,value').in('key', RELEASE_KEYS);
        if (error) throw error;

        const storedSettings = (data || []).reduce((settings, item) => {
            if (RELEASE_KEYS.includes(item.key)) settings[item.key] = item.value || '';
            return settings;
        }, {});
        const access = evaluateRelease({ ...SAFE_INITIAL_SETTINGS, ...storedSettings }, loginId);
        sendJson(response, 200, { access });
    } catch {
        sendJson(response, 503, { access: CLOSED_RELEASE, error: 'Release policy could not be verified.' });
    }
};

module.exports.evaluateRelease = evaluateRelease;
module.exports.CLOSED_RELEASE = CLOSED_RELEASE;
