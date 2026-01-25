import { configure } from 'mobx';
import ReactDOM from 'react-dom/client';
import { AuthWrapper } from './app/AuthWrapper';
import { performVersionCheck } from './utils/version-check';
import { getAppSetting } from './utils/supabase/appSettings';
import './styles/index.scss';

// Configure MobX to handle multiple instances in production builds
configure({ isolateGlobalState: true });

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
    
    try {
        // Fetch app_id from Supabase database
        const dbAppId = await getAppSetting('app_id');
        
        if (dbAppId) {
            // Only update localStorage if the value is different (avoid unnecessary writes)
            if (dbAppId !== currentLocalStorageAppId) {
                localStorage.setItem('config.app_id', dbAppId);
            }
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
