import './utils/browser-compat';
import { configure } from 'mobx';
import ReactDOM from 'react-dom/client';
import { AuthWrapper } from './app/AuthWrapper';
import { installChunkRecovery } from './utils/chunk-recovery';
import { performVersionCheck } from './utils/version-check';
import { DEFAULT_APP_SETTINGS, getAppSetting } from './utils/supabase/appSettings';
import './styles/index.scss';

// Configure MobX to handle multiple instances in production builds
configure({ isolateGlobalState: true });

installChunkRecovery();

// Perform version check FIRST - before any other operations
performVersionCheck();

// Register Service Worker for PWA
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/service-worker.js').catch(() => {
            // Service Worker registration failed silently
        });
    });
}

// Global PWA install prompt handler
// Store the deferred prompt globally so it can be accessed by components
declare global {
    interface Window {
        deferredPrompt?: any;
    }
}

if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e: Event) => {
        e.preventDefault();
        window.deferredPrompt = e;
        // Also store in sessionStorage as backup
        sessionStorage.setItem('deferredPrompt', 'true');
    });

    window.addEventListener('appinstalled', () => {
        window.deferredPrompt = null;
        sessionStorage.removeItem('deferredPrompt');
    });
}

/**
 * Initialize app settings from Supabase database before rendering the app.
 * This ensures app_id is available in localStorage before any WebSocket connections.
 * 
 * Fallback chain:
 * 1. Fetch app_id from Supabase database → update localStorage if different
 * 2. If Supabase fails or returns empty, use existing localStorage value
 */
const initializeAppSettings = async () => {
    const currentLocalStorageAppId = localStorage.getItem('config.app_id');
    const currentLocalStorageLegacyAppId = localStorage.getItem('config.legacy_app_id');
    const currentLocalStorageRedirectUrl = localStorage.getItem('config.redirect_url');
    const currentLocalStorageOauthScopes = localStorage.getItem('config.oauth_scopes');
    
    try {
        // Fetch Deriv OAuth settings from Supabase database.
        const [dbAppId, dbLegacyAppId, dbRedirectUrl, dbOauthScopes] = await Promise.all([
            getAppSetting('app_id'),
            getAppSetting('legacy_app_id'),
            getAppSetting('redirect_url'),
            getAppSetting('oauth_scopes'),
        ]);
        
        const appId = dbAppId || currentLocalStorageAppId || DEFAULT_APP_SETTINGS.app_id;
        const legacyAppId = dbLegacyAppId || currentLocalStorageLegacyAppId || DEFAULT_APP_SETTINGS.legacy_app_id;
        const redirectUrl = dbRedirectUrl || currentLocalStorageRedirectUrl || DEFAULT_APP_SETTINGS.redirect_url;
        const oauthScopes = dbOauthScopes || currentLocalStorageOauthScopes || DEFAULT_APP_SETTINGS.oauth_scopes;

        if (appId) {
            // Only update localStorage if the value is different (avoid unnecessary writes)
            if (appId !== currentLocalStorageAppId) {
                localStorage.setItem('config.app_id', appId);
            }
        }
        if (legacyAppId && legacyAppId !== currentLocalStorageLegacyAppId) {
            localStorage.setItem('config.legacy_app_id', legacyAppId);
        }
        if (redirectUrl && redirectUrl !== currentLocalStorageRedirectUrl) {
            localStorage.setItem('config.redirect_url', redirectUrl);
        }
        if (oauthScopes && oauthScopes !== currentLocalStorageOauthScopes) {
            localStorage.setItem('config.oauth_scopes', oauthScopes);
        }
        // If dbAppId is null/empty, keep existing localStorage value (don't clear it)
    } catch (error) {
        console.error('Failed to fetch app_id from Supabase:', error);
        // Supabase is down - use existing localStorage value as fallback
    }
};

// Initialize app settings FIRST, then render the app
initializeAppSettings().then(() => {
    ReactDOM.createRoot(document.getElementById('root')!).render(<AuthWrapper />);
});
