import { useCallback, useEffect, useState } from 'react';
import { getAppId } from '@/components/shared';
import { getAffiliateLinkFromDatabase } from '@/utils/supabase/appSettings';

// Default fallback affiliate link
const DEFAULT_AFFILIATE_LINK = 'https://deriv.partners/rx?sidc=DC8E6028-D424-4485-8259-E1C48EDD532C&utm_campaign=dynamicworks&utm_medium=affiliate&utm_source=CU148001';

/**
 * Hook that provides login and signup functions matching the dashboard header behavior
 * Uses the exact same implementation as the header component
 */
export const useAuthActions = () => {
    const [affiliateLink, setAffiliateLink] = useState<string>(DEFAULT_AFFILIATE_LINK);

    // Fetch affiliate link from database on mount
    useEffect(() => {
        const fetchLink = async () => {
            try {
                const link = await getAffiliateLinkFromDatabase();
                if (link) {
                    setAffiliateLink(link);
                }
            } catch (error) {
                console.error('Failed to fetch affiliate link:', error);
            }
        };
        fetchLink();
    }, []);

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
        // Use affiliate link from database (or fallback)
        window.location.href = affiliateLink;
    }, [affiliateLink]);

    return { handleLogin, handleSignUp };
};

