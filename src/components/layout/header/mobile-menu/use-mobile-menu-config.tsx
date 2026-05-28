import { ComponentProps, ReactNode, useEffect, useMemo, useState } from 'react';
import { useFirebaseCountriesConfig } from '@/hooks/firebase/useFirebaseCountriesConfig';
import usePublicFeatureFlags from '@/hooks/usePublicFeatureFlags';
import RootStore from '@/stores/root-store';
import { handleTraderHubRedirect } from '@/utils/traders-hub-redirect';
import { LegacyLogout1pxIcon, LegacyReportsIcon, LegacyTheme1pxIcon, LegacyHomeNewIcon, LegacyGuide1pxIcon } from '@deriv/quill-icons/Legacy';
import { LabelPairedBullhornMdRegularIcon } from '@deriv/quill-icons/LabelPaired';
import { useTranslations } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import { useNavigate, useLocation } from 'react-router-dom';

export type TSubmenuSection = 'accountSettings' | 'cashier' | 'reports';

//IconTypes
type TMenuConfig = {
    LeftComponent: React.ElementType;
    RightComponent?: ReactNode;
    as: 'a' | 'button';
    href?: string;
    label: ReactNode;
    onClick?: () => void;
    removeBorderBottom?: boolean;
    submenu?: TSubmenuSection;
    target?: ComponentProps<'a'>['target'];
    isActive?: boolean;
}[];

const useMobileMenuConfig = (client?: RootStore['client'], onLogout?: () => void, onCloseDrawer?: () => void, onOpenCommunityModal?: () => void) => {
    const { localize } = useTranslations();
    const { isDesktop } = useDevice();
    const navigate = useNavigate();
    const location = useLocation();
    const { hubEnabledCountryList } = useFirebaseCountriesConfig();
    const { flags } = usePublicFeatureFlags();

    const [redirect_url_str, setRedirectUrlStr] = useState<null | string>(null);

    // Get current account information for dependency tracking
    const is_virtual = client?.is_virtual;
    const currency = client?.getCurrency?.();
    const is_logged_in = client?.is_logged_in;
    const client_residence = client?.residence;

    useEffect(() => {
        if (client?.is_logged_in) {
            const redirectParams = {
                product_type: 'tradershub' as const,
                has_wallet: false,
                is_virtual: client?.is_virtual,
                residence: client?.residence,
                hubEnabledCountryList,
            };
            setRedirectUrlStr(handleTraderHubRedirect(redirectParams));
        }
    }, [client?.is_virtual, client?.residence, hubEnabledCountryList, client?.is_logged_in]);

    const menuConfig = useMemo((): TMenuConfig[] => {
        // Navigation section (used by both desktop and mobile)
        const navigationSection: TMenuConfig = [
            {
                as: 'button',
                label: localize('Home'),
                LeftComponent: LegacyHomeNewIcon,
                onClick: () => {
                    // Check if user is already on home page
                    const isOnHomePage = location.pathname === '/home' || location.pathname === '/';
                    
                    if (isOnHomePage) {
                        // User is already on home page, close drawer and do nothing else
                        onCloseDrawer?.();
                        return;
                    }
                    
                    // Close the drawer first before navigation
                    onCloseDrawer?.();
                    
                    // User is coming from another page (like tutorials), force full browser reload
                    window.location.href = '/home';
                },
                isActive: location.pathname === '/home' || location.pathname === '/',
            },
            flags.community_modal_enabled && {
                as: 'button',
                label: localize('Community'),
                LeftComponent: LabelPairedBullhornMdRegularIcon,
                onClick: () => {
                    // Close the drawer first
                    onCloseDrawer?.();
                    // Then open community modal
                    onOpenCommunityModal?.();
                },
            },
            {
                as: 'button',
                label: localize('Tutorials'),
                LeftComponent: LegacyGuide1pxIcon,
                onClick: () => {
                    // Close the drawer first
                    onCloseDrawer?.();
                    // Then navigate to tutorials
                    navigate('/tutorials');
                },
                isActive: location.pathname === '/tutorials',
            },
        ].filter(Boolean) as TMenuConfig;

        // Desktop menu shows only the navigation section (no redundant basic features)
        if (isDesktop) {
            return [navigationSection].filter(section => section.length > 0);
        }

        // Mobile menu shows basic features first, then navigation
        return [
            // Basic mobile features section
            [
                client?.is_logged_in && {
                    as: 'button',
                    label: localize('Reports'),
                    LeftComponent: LegacyReportsIcon,
                    submenu: 'reports',
                    onClick: () => {},
                },
                flags.theme_selector_enabled && {
                    as: 'button',
                    label: localize('Color modes & themes'),
                    LeftComponent: LegacyTheme1pxIcon,
                    onClick: () => {
                        onCloseDrawer?.();
                        window.dispatchEvent(new Event('open-color-themes'));
                    },
                },
            ].filter(Boolean) as TMenuConfig,
            // Logout section (with border to separate from navigation)
            [
                client?.is_logged_in &&
                    onLogout && {
                        as: 'button',
                        label: localize('Log out'),
                        LeftComponent: LegacyLogout1pxIcon,
                        onClick: onLogout,
                        removeBorderBottom: false, // Keep border to separate sections
                    },
            ].filter(Boolean) as TMenuConfig,
            // Navigation section (Home)
            navigationSection,
        ].filter(section => section.length > 0);
    }, [
        is_virtual,
        currency,
        is_logged_in,
        client_residence,
        flags.community_modal_enabled,
        flags.theme_selector_enabled,
        client,
        onLogout,
        onCloseDrawer,
        onOpenCommunityModal,
        localize,
        redirect_url_str,
        hubEnabledCountryList,
        isDesktop,
        navigate,
        location.pathname,
    ]);

    return {
        config: menuConfig,
    };
};

export default useMobileMenuConfig;
