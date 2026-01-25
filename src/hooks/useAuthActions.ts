import { useCallback } from 'react';
import { getAppId } from '@/components/shared';

/**
 * Hook that provides login and signup functions matching the dashboard header behavior
 * Uses the exact same implementation as the header component
 */
export const useAuthActions = () => {
    const handleLogin = useCallback(() => {
        try {
            const app_id = getAppId();
            if (!app_id) {
                console.error('App ID is not available');
                return;
            }
            const oauthUrl = `https://oauth.deriv.com/oauth2/authorize?app_id=${app_id}`;
            window.location.replace(oauthUrl);
        } catch (error) {
            console.error('Login redirection failed:', error);
        }
    }, []);

    const handleSignUp = useCallback(() => {
        // Use the exact same signup URL as the header component
        window.location.href = 'https://deriv.partners/rx?sidc=DC8E6028-D424-4485-8259-E1C48EDD532C&utm_campaign=dynamicworks&utm_medium=affiliate&utm_source=CU148001';
    }, []);

    return { handleLogin, handleSignUp };
};

