import React from 'react';
import SplashScreen from '@/components/splash-screen';
import { useInitialization } from '@/contexts/initialization-context';

const PersistentSplashScreen = () => {
    const { isInitializationComplete, state } = useInitialization();
    
    // Check if we're on a route that doesn't need full initialization
    // Use window.location (works before Router is initialized)
    const pathname = typeof window !== 'undefined' ? window.location.pathname : '';
    const isSimpleRoute = pathname.startsWith('/admin_001') || pathname.startsWith('/tutorials');
    
    // Determine loading message based on current initialization state
    const getLoadingMessage = () => {
        if (state.loadingMessage) {
            return state.loadingMessage;
        }
        
        if (!state.isAuthComplete) {
            return 'Authenticating...';
        }
        
        if (isSimpleRoute) {
            // Simple routes (admin, tutorials) only need auth to be complete
            return null;
        }
        
        if (!state.isApiInitialized || !state.isStoreReady) {
            return 'Initializing...';
        }
        
        if (!state.isAppContentReady) {
            return 'Loading application...';
        }
        
        return null;
    };

    // For simple routes (admin, tutorials), hide splash screen once auth is complete
    // For regular routes, wait for all initialization including app content (normal behavior)
    const shouldHideSplash = isSimpleRoute
        ? state.isAuthComplete
        : isInitializationComplete;

    // Keep splash screen visible until all initialization is complete
    // Once complete, it will fade out but remain mounted (prevents animation restart)
    return (
        <SplashScreen 
            loadingMessage={getLoadingMessage() || undefined}
            isVisible={!shouldHideSplash}
        />
    );
};

export default PersistentSplashScreen;

