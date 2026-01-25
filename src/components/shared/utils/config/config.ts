import brandConfig from '../../../../../brand.config.json';
import { getAppSetting } from '@/utils/supabase/appSettings';

const production_domains = ['dbot.deriv.com', 'dbot.deriv.be', 'dbot.deriv.me'];

// Cached app_id from database to avoid repeated fetches
let cachedDatabaseAppId: string | null = null;
let appIdFetchPromise: Promise<string | null> | null = null;

export const getCurrentProductionDomain = () =>
    production_domains.find(domain => window.location.hostname === domain);

export const isProduction = () => {
    const all_domains = production_domains.map(domain => `(www\\.)?${domain.replace('.', '\\.')}`);
    return new RegExp(`^(${all_domains.join('|')})$`, 'i').test(window.location.hostname);
};

export const isTestLink = () => {
    return (
        window.location.origin?.includes('.binary.sx') ||
        window.location.origin?.includes('bot-65f.pages.dev')
    );
};

export const isLocal = () => /localhost(:\d+)?$/i.test(window.location.hostname);

const getDefaultServerURL = () => {
    // Always use production WebSocket URL for all connections
    // Demo server (demov2.derivws.com) is only for Deriv developers
    return 'ws.derivws.com';
};

export const getDefaultAppIdAndUrl = () => {
    const server_url = getDefaultServerURL();
    const app_id = process.env.APP_ID;

    return { app_id, server_url };
};

/**
 * Fetch app_id from database asynchronously
 * Returns cached value if already fetched
 */
export const fetchAppIdFromDatabase = async (): Promise<string | null> => {
    // Return cached value if available
    if (cachedDatabaseAppId) {
        return cachedDatabaseAppId;
    }

    // If fetch is in progress, wait for it
    if (appIdFetchPromise) {
        return appIdFetchPromise;
    }

    // Start fetch and cache the promise
    appIdFetchPromise = (async () => {
        try {
            const dbAppId = await getAppSetting('app_id');
            if (dbAppId) {
                cachedDatabaseAppId = dbAppId;
                return dbAppId;
            }
        } catch (error) {
            console.error('Error fetching app_id from database:', error);
        }
        return null;
    })();

    return appIdFetchPromise;
};

/**
 * Initialize app_id from database (call early in app lifecycle)
 */
export const initializeAppId = async (): Promise<void> => {
    await fetchAppIdFromDatabase();
};

/**
 * Clear the cached database app_id (useful after admin updates)
 */
export const clearAppIdCache = (): void => {
    cachedDatabaseAppId = null;
    appIdFetchPromise = null;
};

export const getAppId = () => {
    // Check localStorage override first (for endpoint configuration)
    const config_app_id = window.localStorage.getItem('config.app_id');
    
    if (config_app_id) {
        return config_app_id;
    }

    // Check cached database value
    if (cachedDatabaseAppId) {
        return cachedDatabaseAppId;
    }

    // Fallback to environment variable APP_ID
    return process.env.APP_ID;
};

export const getSocketURL = () => {
    const local_storage_server_url = window.localStorage.getItem('config.server_url');

    if (local_storage_server_url) {
        return local_storage_server_url;
    }

    const server_url = getDefaultServerURL();

    return server_url;
};

export const checkAndSetEndpointFromUrl = () => {
    if (isTestLink()) {
        const url_params = new URLSearchParams(location.search.slice(1));

        if (url_params.has('qa_server') && url_params.has('app_id')) {
            const qa_server = url_params.get('qa_server') || '';
            const app_id = url_params.get('app_id') || '';

            url_params.delete('qa_server');
            url_params.delete('app_id');

            if (/^(^(www\.)?qa[0-9]{1,4}\.deriv.dev|(.*)\.derivws\.com)$/.test(qa_server) && /^[0-9]+$/.test(app_id)) {
                localStorage.setItem('config.app_id', app_id);
                localStorage.setItem('config.server_url', qa_server.replace(/"/g, ''));
            }

            const params = url_params.toString();
            const hash = location.hash;

            location.href = `${location.protocol}//${location.hostname}${location.pathname}${
                params ? `?${params}` : ''
            }${hash || ''}`;

            return true;
        }
    }

    return false;
};

export const getDebugServiceWorker = () => {
    const debug_service_worker_flag = window.localStorage.getItem('debug_service_worker');
    if (debug_service_worker_flag) return !!parseInt(debug_service_worker_flag);

    return false;
};

export const generateOAuthURL = () => {
    const app_id = getAppId();
    return `https://oauth.deriv.com/oauth2/authorize?app_id=${app_id}`;
};

export const generateSignupURL = () => {
    try {
        const app_id = getAppId();
        // Use brand config for signup URLs
        const hostname = brandConfig?.brand_hostname;

        if (hostname) {
            return `https://${hostname}/oauth2/authorize?app_id=${app_id}`;
        }
    } catch (error) {
        console.error('Error accessing brand config:', error);
    }

    // Fallback to OAuth URL
    const app_id = getAppId();
    return `https://oauth.deriv.com/oauth2/authorize?app_id=${app_id}`;
};
