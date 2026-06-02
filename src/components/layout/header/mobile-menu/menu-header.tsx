import { ComponentProps, useEffect, useMemo, useState } from 'react';
import Button from '@/components/shared_ui/button';
import usePublicFeatureFlags from '@/hooks/usePublicFeatureFlags';
import { LANGUAGES } from '@/utils/languages';
import { useTranslations } from '@deriv-com/translations';
import { Text, useDevice } from '@deriv-com/ui';

type BeforeInstallPromptEvent = Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

type TMenuHeader = {
    hideLanguageSetting: boolean;
    openLanguageSetting: ComponentProps<'button'>['onClick'];
};

const MenuHeader = ({ hideLanguageSetting, openLanguageSetting }: TMenuHeader) => {
    const { currentLang, localize } = useTranslations();
    const { isDesktop } = useDevice();
    const { flags } = usePublicFeatureFlags();
    const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
    const [isInstallable, setIsInstallable] = useState(false);
    const [isInstalled, setIsInstalled] = useState(false);

    const countryIcon = useMemo(
        () => LANGUAGES.find(({ code }) => code === currentLang)?.placeholderIconInMobile,
        [currentLang]
    );

    useEffect(() => {
        // Check if app is already installed
        const checkIfInstalled = () => {
            if (window.matchMedia('(display-mode: standalone)').matches || 
                (window.navigator as any).standalone === true) {
                setIsInstalled(true);
                setIsInstallable(false);
                return true;
            }
            return false;
        };

        // Check if app is installed on mount
        if (checkIfInstalled()) {
            return;
        }

        // Check if PWA is installable (has manifest and service worker)
        const checkInstallability = () => {
            // Check if we have a manifest link
            const manifestLink = document.querySelector('link[rel="manifest"]');
            const hasManifest = !!manifestLink;
            
            // Check if service worker is registered
            const hasServiceWorker = 'serviceWorker' in navigator;
            
            // App is installable if it has manifest and service worker support
            // We'll show the button regardless of whether we captured the prompt event
            const canInstall = hasManifest && hasServiceWorker && !checkIfInstalled();
            
            if (canInstall) {
                setIsInstallable(true);
                // Always sync the deferred prompt from global window object
                if ((window as any).deferredPrompt) {
                    setDeferredPrompt((window as any).deferredPrompt as BeforeInstallPromptEvent);
                }
            } else {
                setIsInstallable(false);
            }
        };

        // Check on mount
        checkInstallability();

        // Listen for beforeinstallprompt event to store it for later use
        const handleBeforeInstallPrompt = (e: Event) => {
            e.preventDefault();
            const promptEvent = e as BeforeInstallPromptEvent;
            // Store globally (already stored in main.tsx, but ensure it's here too)
            (window as any).deferredPrompt = promptEvent;
            setDeferredPrompt(promptEvent);
            setIsInstallable(true);
            sessionStorage.setItem('deferredPrompt', 'true');
        };

        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

        // Check if app was installed after page load
        const handleAppInstalled = () => {
            setIsInstalled(true);
            setIsInstallable(false);
            setDeferredPrompt(null);
            if ((window as any).deferredPrompt) {
                (window as any).deferredPrompt = null;
            }
            sessionStorage.removeItem('deferredPrompt');
        };

        window.addEventListener('appinstalled', handleAppInstalled);

        // Periodically check installability status
        const intervalId = setInterval(() => {
            if (!checkIfInstalled()) {
                checkInstallability();
            }
        }, 1000);

        return () => {
            window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
            window.removeEventListener('appinstalled', handleAppInstalled);
            clearInterval(intervalId);
        };
    }, []);

    const handleInstallClick = async () => {
        // Get the deferred prompt - check window object first (captured globally in main.tsx)
        const prompt = (window as any).deferredPrompt || deferredPrompt;
        
        if (prompt) {
            try {
                // Show the install prompt
                await prompt.prompt();

                // Wait for the user to respond
                const { outcome } = await prompt.userChoice;

                if (outcome === 'accepted') {
                    setIsInstalled(true);
                    setIsInstallable(false);
                }
            } catch (error) {
                // Prompt was already used or failed - clear it
                setDeferredPrompt(null);
                (window as any).deferredPrompt = null;
                sessionStorage.removeItem('deferredPrompt');
            }
        }
    };

    return (
        <div className='mobile-menu__header'>
            <Text size={isDesktop ? 'md' : 'lg'} weight='bold'>
                {localize('Menu')}
            </Text>

            <div className='mobile-menu__header__actions'>
                {flags.apk_download_prompt_enabled && isInstallable && !isInstalled && (
                    <Button
                        className='mobile-menu__header__install-btn'
                        text='Install App'
                        small
                        green
                        onClick={handleInstallClick}
                    />
                )}
                {/* Debug: Uncomment to see install state */}
                {/* {process.env.NODE_ENV === 'development' && (
                    <Text size='xs' color='general'>
                        Install: {isInstallable ? 'yes' : 'no'}, 
                        Installed: {isInstalled ? 'yes' : 'no'}, 
                        Prompt: {(window as any).deferredPrompt ? 'yes' : 'no'}
                    </Text>
                )} */}

                {!hideLanguageSetting && (
                    <button className='mobile-menu__header__language items-center' onClick={openLanguageSetting}>
                        {countryIcon}
                        <Text className='ml-[0.4rem]' size={isDesktop ? 'xs' : 'sm'} weight='bold'>
                            {currentLang}
                        </Text>
                    </button>
                )}
            </div>
        </div>
    );
};

export default MenuHeader;
