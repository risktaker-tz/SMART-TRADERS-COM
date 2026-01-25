import { configure } from 'mobx';
import ReactDOM from 'react-dom/client';
import { AuthWrapper } from './app/AuthWrapper';
import { performVersionCheck } from './utils/version-check';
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

ReactDOM.createRoot(document.getElementById('root')!).render(<AuthWrapper />);
