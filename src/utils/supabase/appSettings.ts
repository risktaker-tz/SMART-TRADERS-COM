import { supabase } from './client';

export type TAppSetting = {
    key: string;
    value: string;
    description?: string;
    updated_at?: string;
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
            .single();

        if (error) {
            console.error(`Error fetching app setting "${key}":`, error);
            return null;
        }

        return data?.value || null;
    } catch (error) {
        console.error(`Failed to fetch app setting "${key}":`, error);
        return null;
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
    try {
        const { error } = await supabase
            .from('app_settings')
            .update({ value })
            .eq('key', key);

        if (error) {
            console.error(`Error updating app setting "${key}":`, error);
            return false;
        }

        return true;
    } catch (error) {
        console.error(`Failed to update app setting "${key}":`, error);
        return false;
    }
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
        const { error } = await supabase
            .from('app_settings')
            .upsert({ key, value, description }, { onConflict: 'key' });

        if (error) {
            console.error(`Error upserting app setting "${key}":`, error);
            return false;
        }

        return true;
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
    } catch (error) {
        console.error('Failed to get app_id from database:', error);
    }

    // Fallback chain: localStorage -> env var
    const localStorageAppId = window.localStorage.getItem('config.app_id');
    if (localStorageAppId) {
        return localStorageAppId;
    }

    return process.env.APP_ID || null;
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
    } catch (error) {
        console.error('Failed to get affiliate_link from database:', error);
    }

    // Fallback to hardcoded value
    return 'https://deriv.partners/rx?sidc=DC8E6028-D424-4485-8259-E1C48EDD532C&utm_campaign=dynamicworks&utm_medium=affiliate&utm_source=CU148001';
};

/**
 * Clear the cached values (useful after admin updates)
 */
export const clearAppSettingsCache = (): void => {
    cachedAppId = null;
    cachedAffiliateLink = null;
};
