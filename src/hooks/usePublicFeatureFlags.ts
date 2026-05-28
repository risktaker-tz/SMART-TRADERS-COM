import { useEffect, useState } from 'react';
import { DEFAULT_APP_SETTINGS, getAppSetting } from '@/utils/supabase/appSettings';

export type TPublicFeatureFlags = {
    ai_bot_enabled: boolean;
    apk_download_prompt_enabled: boolean;
    community_modal_enabled: boolean;
    free_bots_enabled: boolean;
    theme_selector_enabled: boolean;
};

const PUBLIC_FEATURE_KEYS = [
    'ai_bot_enabled',
    'apk_download_prompt_enabled',
    'community_modal_enabled',
    'free_bots_enabled',
    'theme_selector_enabled',
] as const;

const toBoolean = (value?: string | null) => value !== 'false';

const getDefaultFlags = (): TPublicFeatureFlags => ({
    ai_bot_enabled: toBoolean(DEFAULT_APP_SETTINGS.ai_bot_enabled),
    apk_download_prompt_enabled: toBoolean(DEFAULT_APP_SETTINGS.apk_download_prompt_enabled),
    community_modal_enabled: toBoolean(DEFAULT_APP_SETTINGS.community_modal_enabled),
    free_bots_enabled: toBoolean(DEFAULT_APP_SETTINGS.free_bots_enabled),
    theme_selector_enabled: toBoolean(DEFAULT_APP_SETTINGS.theme_selector_enabled),
});

const usePublicFeatureFlags = () => {
    const [flags, setFlags] = useState<TPublicFeatureFlags>(getDefaultFlags);
    const [isLoaded, setIsLoaded] = useState(false);

    useEffect(() => {
        let isMounted = true;

        const loadPublicFlags = async () => {
            const nextFlags = getDefaultFlags();

            await Promise.all(
                PUBLIC_FEATURE_KEYS.map(async key => {
                    const value = await getAppSetting(key);
                    nextFlags[key] = toBoolean(value ?? DEFAULT_APP_SETTINGS[key]);
                })
            );

            if (isMounted) {
                setFlags(nextFlags);
                setIsLoaded(true);
            }
        };

        loadPublicFlags().catch(() => {
            if (isMounted) setIsLoaded(true);
        });

        return () => {
            isMounted = false;
        };
    }, []);

    return { flags, isLoaded };
};

export default usePublicFeatureFlags;
