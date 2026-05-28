import { useCallback, useEffect, useState } from 'react';
import clsx from 'clsx';
import { observer } from 'mobx-react-lite';
import { standalone_routes } from '@/components/shared';
import Button from '@/components/shared_ui/button';
import useActiveAccount from '@/hooks/api/account/useActiveAccount';
import { useOauth2 } from '@/hooks/auth/useOauth2';
import { useApiBase } from '@/hooks/useApiBase';
import { useStore } from '@/hooks/useStore';
import { Localize, useTranslations } from '@deriv-com/translations';
import { Header, useDevice, Wrapper } from '@deriv-com/ui';
import { AppLogo } from '../app-logo';
import AccountsInfoLoader from './account-info-loader';
import AccountInfo from './account-info';
import MenuItems from './menu-items';
import MobileMenu from './mobile-menu';
import PriceDisplay from './price-display';
import './header.scss';
import { getCachedEmail, upsertUserActivity, clearCachedEmail } from '@/utils/supabase/userActivity';
import { getAffiliateLinkFromDatabase, getAppSetting } from '@/utils/supabase/appSettings';
import { generateDerivOAuthUrl } from '@/utils/deriv-oauth';

// Default fallback affiliate link
const DEFAULT_AFFILIATE_LINK = 'https://track.deriv.com/_lrL8kwhR7KFMjdsyM5hasGNd7ZgqdRLk/1/';

type TAppHeaderProps = {
    isAuthenticating?: boolean;
};

const AppHeader = observer(({ isAuthenticating }: TAppHeaderProps) => {
    const { isDesktop } = useDevice();
    const { isAuthorizing, isAuthorized, activeLoginid, setIsAuthorizing } = useApiBase();
    const { client, run_panel } = useStore() ?? {};
    const [authTimeout, setAuthTimeout] = useState(false);
    const [isAccountSwitching, setIsAccountSwitching] = useState(false);
    const [affiliateLink, setAffiliateLink] = useState<string>(DEFAULT_AFFILIATE_LINK);
    const [openSignupInNewTab, setOpenSignupInNewTab] = useState(true);
    
    // Get bot running state to disable account switching
    const is_bot_running = run_panel?.is_running ?? false;

    // Fetch affiliate link from database on mount
    useEffect(() => {
        const fetchLink = async () => {
            try {
                const link = await getAffiliateLinkFromDatabase();
                if (link) {
                    setAffiliateLink(link);
                }
                const signupNewTab = await getAppSetting('signup_new_tab');
                setOpenSignupInNewTab(signupNewTab !== 'false');
            } catch (error) {
                console.error('Failed to fetch affiliate link:', error);
            }
        };
        fetchLink();
    }, []);

    const { data: activeAccount } = useActiveAccount({
        allBalanceData: client?.all_accounts_balance,
        directBalance: client?.balance,
    });
    const { getCurrency, is_virtual } = client ?? {};

    const currency = getCurrency?.();
    const { localize } = useTranslations();

    const { isSingleLoggingIn, oAuthLogout } = useOauth2({ handleLogout: async () => client?.logout(), client });

    const handleLogout = useCallback(async () => {
        try {
            const email = getCachedEmail();
            if (email) {
                await upsertUserActivity(email, false);
            }
        } catch (e) {
            // eslint-disable-next-line no-console
            console.error('Failed to update user activity on logout:', e);
        } finally {
            clearCachedEmail();
        }
        try {
            await oAuthLogout();
            // Reload page after logout - splash screen will initialize and then show landing page
            window.location.reload();
        } catch (error) {
            console.error('Logout failed:', error);
            // Still try to logout even if there's an error
            await oAuthLogout();
            // Reload page after logout even if there was an error
            window.location.reload();
        }
    }, [oAuthLogout]);

    // Handle direct URL access with token and populate OAuth accounts
    useEffect(() => {
        const urlParams = new URLSearchParams(window.location.search);
        const tokenFromUrl = urlParams.get('token');

        // If there's a token in the URL, set authorizing to true
        if (tokenFromUrl) {
            setIsAuthorizing(true);
        }

        // Populate accounts from stored auth data if available
        if (client && activeLoginid) {
            client.populateAccountsFromAuthData();
        }
    }, [setIsAuthorizing, client, activeLoginid]);

    // Add fallback timeout to show login button if auth never fires
    useEffect(() => {
        const timer = setTimeout(() => {
            // If still authorizing after 10 seconds and no activeLoginid, show login button
            if (isAuthorizing && !activeLoginid) {
                setAuthTimeout(true);
                setIsAuthorizing(false);
            }
        }, 5000); // 5 second timeout

        // Clear timeout if user gets authenticated or if not authorizing
        if (activeLoginid || !isAuthorizing) {
            setAuthTimeout(false);
            clearTimeout(timer);
        }

        return () => clearTimeout(timer);
    }, [isAuthorizing, activeLoginid, setIsAuthorizing]);

    // Listen for account switching events
    useEffect(() => {
        const handleAccountSwitchStart = (event: CustomEvent) => {
            // Show skeleton loader immediately when switch starts
            setIsAccountSwitching(true);
        };

        const handleAccountSwitchComplete = (event: CustomEvent) => {
            const { loginid: newLoginid } = event.detail;
            
            // Force complete account data refresh by clearing previous account data
            if (client) {
                // Clear current account balance and currency to force fresh fetch
                client.setBalance('');
                client.setCurrency('');
                
                // Clear all cached account balances to prevent decimal precision carryover
                if (client.all_accounts_balance) {
                    client.all_accounts_balance = null;
                }
                
                // Clear specific account data for the switching account to force complete refresh
                if (newLoginid && client.accounts && client.accounts[newLoginid]) {
                    delete client.accounts[newLoginid];
                }
                
                // Force fresh balance fetch for the new account
                if (client.fetchAllBalances) {
                    client.fetchAllBalances().catch((error: any) => {
                        console.error('Error refreshing account balances:', error);
                    });
                }
            }
            
            // Enforce minimum 500ms skeleton duration from completion
            setTimeout(() => {
                setIsAccountSwitching(false);
            }, 500);
        };

        // Listen for both start and completion events
        window.addEventListener('accountSwitchStarted', handleAccountSwitchStart as EventListener);
        window.addEventListener('accountChanged', handleAccountSwitchComplete as EventListener);
        
        return () => {
            window.removeEventListener('accountSwitchStarted', handleAccountSwitchStart as EventListener);
            window.removeEventListener('accountChanged', handleAccountSwitchComplete as EventListener);
        };
    }, [client]);

    const handleLogin = useCallback(async () => {
        try {
            // Set authorizing state immediately when login is clicked
            setIsAuthorizing(true);
            const oauthUrl = await generateDerivOAuthUrl();
            window.location.replace(oauthUrl);
        } catch (error) {
            console.error('Login redirection failed:', error);
            // Reset authorizing state if redirection fails
            setIsAuthorizing(false);
        }
    }, [setIsAuthorizing]);

    const handleSignUp = useCallback(() => {
        // Use affiliate link from database (or fallback)
        if (openSignupInNewTab) {
            window.open(affiliateLink, '_blank', 'noopener,noreferrer');
        } else {
            window.location.href = affiliateLink;
        }
    }, [affiliateLink, openSignupInNewTab]);

    const renderAccountSection = useCallback(() => {
        // Show account switcher and logout when user is fully authenticated
        if (activeLoginid) {
            return (
                <div className='auth-actions'>
                    {isAccountSwitching ? (
                        <AccountsInfoLoader isLoggedIn isMobile={!isDesktop} speed={3} />
                    ) : (
                        <AccountInfo 
                            balance={activeAccount?.balance}
                            currency={currency}
                            is_virtual={is_virtual}
                            is_disabled={is_bot_running}
                        />
                    )}
                    {isDesktop && (
                        <Button tertiary disabled={client?.is_logging_out || isAccountSwitching} onClick={handleLogout}>
                            <Localize i18n_default_text='Log out' />
                        </Button>
                    )}
                </div>
            );
        }
        // Show login button when not authorizing, or when auth timeout occurred
        else if ((!isAuthorizing && !activeLoginid) || authTimeout) {
            return (
                <div className='auth-actions'>
                    <Button tertiary onClick={handleLogin}>
                        <Localize i18n_default_text='Log in' />
                    </Button>
                    <Button tertiary onClick={handleSignUp}>
                        <Localize i18n_default_text='Sign up' />
                    </Button>
                </div>
            );
        }
        // Default: Show loader during loading states or when authorizing
        else {
            return <AccountsInfoLoader isLoggedIn isMobile={!isDesktop} speed={3} />;
        }
    }, [
        isAuthenticating,
        isAuthorizing,
        isSingleLoggingIn,
        isDesktop,
        activeLoginid,
        isAuthorized,
        standalone_routes,
        client,
        currency,
        localize,
        activeAccount,
        is_virtual,
        handleLogout,
        authTimeout,
        is_bot_running,
        handleLogin,
        handleSignUp,
        isAccountSwitching,
    ]);

    if (client?.should_hide_header) return null;

    return (
        <>
            <Header
                className={clsx('app-header', {
                    'app-header--desktop': isDesktop,
                    'app-header--mobile': !isDesktop,
                })}
            >
                <Wrapper variant='left'>
                    <MobileMenu onLogout={handleLogout} />
                    <AppLogo />
                    {isDesktop && <MenuItems />}
                    <PriceDisplay />
                </Wrapper>
                <Wrapper variant='right'>{renderAccountSection()}</Wrapper>
            </Header>
        </>
    );
});

export default AppHeader;
