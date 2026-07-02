const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://syjtwagdbnohhiwufdax.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

const DEFAULT_SUMMARY = {
    feature_enabled: false,
    status: 'disabled',
    title: 'Trading Competition',
    description: 'Competitions are currently closed.',
    prizes: [],
    terms_version: 'v1',
};

const sendJson = (response, statusCode, payload) => {
    response.statusCode = statusCode;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.end(JSON.stringify(payload));
};

const parseSummary = rawValue => {
    if (!rawValue) return DEFAULT_SUMMARY;

    try {
        const parsed = JSON.parse(rawValue);
        if (!parsed || typeof parsed !== 'object') return DEFAULT_SUMMARY;

        return {
            ...DEFAULT_SUMMARY,
            ...parsed,
            feature_enabled: parsed.feature_enabled === true,
            prizes: Array.isArray(parsed.prizes) ? parsed.prizes : [],
        };
    } catch {
        return DEFAULT_SUMMARY;
    }
};

module.exports = async (request, response) => {
    if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
    }

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
        sendJson(response, 503, {
            summary: DEFAULT_SUMMARY,
            leaderboard: [],
            error: 'Competition public service is not configured.',
        });
        return;
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false },
    });

    try {
        const { data: settings, error: settingsError } = await supabase
            .from('app_settings')
            .select('key,value')
            .in('key', ['competition_feature_enabled', 'competition_public_summary']);

        if (settingsError) throw settingsError;

        const settingsMap = (settings || []).reduce((map, item) => {
            if (item.key) map[item.key] = item.value || '';
            return map;
        }, {});
        const featureEnabled = settingsMap.competition_feature_enabled === 'true';
        const summary = {
            ...parseSummary(settingsMap.competition_public_summary),
            feature_enabled: featureEnabled,
        };
        if (!featureEnabled) summary.status = 'disabled';

        let leaderboard = [];
        if (summary.id) {
            const { data: leaderboardRows, error: leaderboardError } = await supabase
                .from('competition_public_leaderboard')
                .select('rank_position,display_name,country_code,country_name,growth_percent')
                .eq('competition_id', summary.id)
                .order('rank_position', { ascending: true })
                .limit(25);

            if (leaderboardError) throw leaderboardError;
            leaderboard = leaderboardRows || [];
        }

        sendJson(response, 200, { summary, leaderboard });
    } catch (error) {
        sendJson(response, 500, {
            summary: DEFAULT_SUMMARY,
            leaderboard: [],
            error: error instanceof Error ? error.message : 'Competition public service failed.',
        });
    }
};
