import { supabase } from './client';
import { DEFAULT_APP_SETTINGS, getAppSettingsByKeys } from './appSettings';
import { requireAdminSessionToken } from './adminSession';

export type TCompetitionUnit = 'hourly' | 'daily' | 'weekly' | 'monthly';
export type TCompetitionStatus = 'disabled' | 'scheduled' | 'active' | 'closed' | 'cancelled';

export type TCompetitionPrize = {
    rank_position: number;
    prize_amount: number;
    prize_currency: string;
};

export type TPublicCompetitionSummary = {
    id?: string;
    feature_enabled: boolean;
    status: TCompetitionStatus;
    title: string;
    description: string;
    competition_type?: TCompetitionUnit;
    duration_value?: number;
    starts_at?: string | null;
    ends_at?: string | null;
    prize_positions?: number;
    prizes: TCompetitionPrize[];
    terms_version?: string;
};

export type TCompetitionAdminConfig = TPublicCompetitionSummary & {
    terms_text: string;
};

export type TCompetitionLeaderboardRow = {
    rank_position: number;
    display_name: string;
    country_code: string;
    country_name: string;
    growth_percent: number;
};

export type TCompetitionRegistrationPayload = {
    competition_id: string;
    display_name: string;
    email: string;
    phone: string;
    country_code: string;
    country_name: string;
    trading_account_number?: string;
    deriv_loginid: string;
    account_currency: string;
    account_type: 'real' | 'demo';
    terms_version: string;
};

const COMPETITION_FEATURE_KEY = 'competition_feature_enabled';
const COMPETITION_SUMMARY_KEY = 'competition_public_summary';

const DEFAULT_SUMMARY: TPublicCompetitionSummary = {
    feature_enabled: DEFAULT_APP_SETTINGS.competition_feature_enabled === 'true',
    status: 'disabled',
    title: 'Trading Competition',
    description: 'Competitions are currently closed.',
    prizes: [],
    terms_version: 'v1',
};

const parseSummary = (rawValue?: string | null): TPublicCompetitionSummary => {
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

export const fetchPublicCompetitionSummary = async (): Promise<TPublicCompetitionSummary> => {
    const settings = await getAppSettingsByKeys([COMPETITION_FEATURE_KEY, COMPETITION_SUMMARY_KEY]);
    const summary = parseSummary(settings[COMPETITION_SUMMARY_KEY] || DEFAULT_APP_SETTINGS.competition_public_summary);
    const featureEnabled = settings[COMPETITION_FEATURE_KEY] === 'true';

    return {
        ...summary,
        feature_enabled: featureEnabled,
        status: featureEnabled ? summary.status : 'disabled',
    };
};

export const fetchPublicCompetitionLeaderboard = async (
    competitionId?: string
): Promise<TCompetitionLeaderboardRow[]> => {
    if (!competitionId) return [];

    try {
        const { data, error } = await supabase
            .from('competition_public_leaderboard')
            .select('rank_position,display_name,country_code,country_name,growth_percent')
            .eq('competition_id', competitionId)
            .order('rank_position', { ascending: true })
            .limit(25);

        if (error) return [];
        return (data || []) as TCompetitionLeaderboardRow[];
    } catch {
        return [];
    }
};

export const fetchAdminCompetitionConfig = async (): Promise<TCompetitionAdminConfig> => {
    try {
        const { data, error } = await supabase.rpc('admin_get_competition_config', {
            p_session_token: requireAdminSessionToken(),
        });

        if (!error && data) {
            return {
                ...DEFAULT_SUMMARY,
                ...(data as TCompetitionAdminConfig),
                prizes: Array.isArray((data as TCompetitionAdminConfig).prizes)
                    ? (data as TCompetitionAdminConfig).prizes
                    : [],
                terms_text: (data as TCompetitionAdminConfig).terms_text || '',
            };
        }
    } catch {
        // The migration may not be applied yet; fall back to public settings so the admin page stays readable.
    }

    const summary = await fetchPublicCompetitionSummary();
    return {
        ...summary,
        terms_text:
            'Competition is strictly for real Deriv accounts. Demo accounts are not eligible. Deposits after the starting balance is locked cause automatic disqualification. Withdrawals are allowed and reduce the growth calculation.',
    };
};

export const saveCompetitionAdminConfig = async (config: TCompetitionAdminConfig): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_save_competition_config', {
            p_session_token: requireAdminSessionToken(),
            p_config: config,
        });

        if (error) {
            console.error('Failed to save competition config:', error);
            return false;
        }

        return data === true;
    } catch (error) {
        console.error('Failed to save competition config:', error);
        return false;
    }
};

export const registerCompetitionParticipant = async (payload: TCompetitionRegistrationPayload) => {
    try {
        const { data, error } = await supabase.rpc('register_competition_participant', {
            p_payload: payload,
        });

        if (error) {
            return { success: false, message: error.message };
        }

        return data as { success: boolean; message?: string; participant_id?: string; already_joined?: boolean };
    } catch (error) {
        return {
            success: false,
            message: error instanceof Error ? error.message : 'Competition signup failed.',
        };
    }
};
