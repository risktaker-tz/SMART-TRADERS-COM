import { supabase } from './client';
import { requireAdminSessionToken } from './adminSession';

export type TAppSetting = {
    key: string;
    value: string;
    description?: string;
    updated_at?: string;
};

export const DEFAULT_APP_SETTINGS = {
    app_id: '33o1AwXxVY6L5Bj5WDP1y',
    legacy_app_id: '122642',
    app_name: 'SMART TRADERS',
    app_markup_percentage: '0',
    redirect_url:
        typeof window !== 'undefined' ? `${window.location.origin}/callback` : 'https://dsmarttraders.site/callback',
    affiliate_link: 'https://track.deriv.com/_lrL8kwhR7KFMjdsyM5hasGNd7ZgqdRLk/1/',
    oauth_scopes: 'trade',
    legacy_auth_enabled: 'true',
    support_contact: '',
    community_whatsapp_link: 'https://chat.whatsapp.com/K8hf56D3cHXK17BlyxUJaI',
    public_site_url: 'https://dsmarttraders.site',
    risk_disclaimer:
        'Trading involves risk. Use bots responsibly and only trade with funds you can afford to lose.',
    signup_cta_text: 'Create Deriv account',
    signup_new_tab: 'true',
    free_bots_enabled: 'true',
    ai_bot_enabled: 'true',
    community_modal_enabled: 'true',
    apk_download_prompt_enabled: 'true',
    theme_selector_enabled: 'true',
    competition_feature_enabled: 'false',
    competition_public_summary: '{"feature_enabled":false,"status":"disabled","title":"Trading Competition","description":"Competitions are currently closed.","prizes":[]}',
    default_theme_preset: 'default-light',
    featured_theme_presets: 'default-light,default-dark,clean-deriv-red,black-red-elite',
    admin_session_timeout_minutes: '720',
    maintenance_mode: 'false',
    readonly_mode: 'false',
    admin_guides_json: '[]',
};

/**
 * Fetch a single app setting by key
 */
export const getAppSetting = async (key: string): Promise<string | null> => {
    try {
        const { data, error } = await supabase
            .from('app_settings')
            .select('value')
            .eq('key', key)
            .maybeSingle();

        if (error) return null;

        return data?.value || null;
    } catch {
        return null;
    }
};

export const getAppSettingsByKeys = async (keys: readonly string[]): Promise<Record<string, string>> => {
    try {
        const { data, error } = await supabase
            .from('app_settings')
            .select('key,value')
            .in('key', [...keys]);

        if (error) return {};

        return (data || []).reduce<Record<string, string>>((settings, item) => {
            if (item.key) settings[item.key] = item.value || '';
            return settings;
        }, {});
    } catch {
        return {};
    }
};

/**
 * Fetch all app settings
 */
export const getAllAppSettings = async (): Promise<TAppSetting[]> => {
    try {
        const { data, error } = await supabase
            .from('app_settings')
            .select('*')
            .order('key');

        if (error) {
            console.error('Error fetching all app settings:', error);
            return [];
        }

        return data || [];
    } catch (error) {
        console.error('Failed to fetch all app settings:', error);
        return [];
    }
};

/**
 * Update an app setting value
 */
export const updateAppSetting = async (key: string, value: string): Promise<boolean> => {
    return upsertAppSetting(key, value);
};

/**
 * Create or update an app setting (upsert)
 */
export const upsertAppSetting = async (
    key: string, 
    value: string, 
    description?: string
): Promise<boolean> => {
    try {
        const { data, error } = await supabase.rpc('admin_upsert_app_setting', {
            p_session_token: requireAdminSessionToken(),
            p_key: key,
            p_value: value,
            p_description: description || null,
        });

        if (error) {
            console.error(`Error upserting app setting "${key}":`, error);
            return false;
        }

        return data === true;
    } catch (error) {
        console.error(`Failed to upsert app setting "${key}":`, error);
        return false;
    }
};

// Cached values to avoid repeated database calls
let cachedAppId: string | null = null;
let cachedAffiliateLink: string | null = null;

/**
 * Get the app_id from database with caching
 * Falls back to localStorage or env var if database fails
 */
export const getAppIdFromDatabase = async (): Promise<string | null> => {
    // Return cached value if available
    if (cachedAppId) {
        return cachedAppId;
    }

    try {
        const dbAppId = await getAppSetting('app_id');
        if (dbAppId) {
            cachedAppId = dbAppId;
            return dbAppId;
        }
    } catch {
        // Public clients may not have direct read access; fallbacks keep login functional.
    }

    // Fallback chain: localStorage -> env var
    const localStorageAppId = window.localStorage.getItem('config.app_id');
    if (localStorageAppId) {
        return localStorageAppId;
    }

    return process.env.APP_ID || DEFAULT_APP_SETTINGS.app_id;
};

/**
 * Get the affiliate link from database with caching
 */
export const getAffiliateLinkFromDatabase = async (): Promise<string | null> => {
    // Return cached value if available
    if (cachedAffiliateLink) {
        return cachedAffiliateLink;
    }

    try {
        const dbAffiliateLink = await getAppSetting('affiliate_link');
        if (dbAffiliateLink) {
            cachedAffiliateLink = dbAffiliateLink;
            return dbAffiliateLink;
        }
    } catch {
        // Public clients may not have direct read access; fallbacks keep signup functional.
    }

    // Fallback to hardcoded value
    return DEFAULT_APP_SETTINGS.affiliate_link;
};

/**
 * Clear the cached values (useful after admin updates)
 */
export const clearAppSettingsCache = (): void => {
    cachedAppId = null;
    cachedAffiliateLink = null;
};
