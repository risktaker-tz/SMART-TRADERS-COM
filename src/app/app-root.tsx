import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import ErrorBoundary from '@/components/error-component/error-boundary';
import ErrorComponent from '@/components/error-component/error-component';
import RiskDisclaimerDialog from '@/components/risk-disclaimer-dialog';
import { api_base } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';
import { useApiBase } from '@/hooks/useApiBase';
import { useInitialization } from '@/contexts/initialization-context';
import { getCachedEmail, setCachedEmail, upsertUserActivity } from '@/utils/supabase/userActivity';
import './app-root.scss';

const AppContent = lazy(() => import('./app-content'));

const ErrorComponentWrapper = observer(() => {
    const { common } = useStore();

    if (!common.error) return null;

    return (
        <ErrorComponent
            header={common.error?.header}
            message={common.error?.message}
            redirect_label={common.error?.redirect_label}
            redirectOnClick={common.error?.redirectOnClick}
            should_clear_error_on_click={common.error?.should_clear_error_on_click}
            setError={common.setError}
            redirect_to={common.error?.redirect_to}
            should_redirect={common.error?.should_redirect}
        />
    );
});

const AppRoot = () => {
    const api_base_initialized = useRef(false);
    const [is_api_initialized, setIsApiInitialized] = useState(false);
    const { isAuthorized } = useApiBase();
    const { setApiInitialized, setStoreReady } = useInitialization();
    const store = useStore();

    // Initialize API
    useEffect(() => {
        const timeoutId = setTimeout(() => {
            if (!is_api_initialized) {
                setIsApiInitialized(true);
                setApiInitialized(true);
            }
        }, 5000);

        const initializeApi = async () => {
            if (!api_base_initialized.current) {
                try {
                    await api_base.init();
                    api_base_initialized.current = true;
                } catch (error) {
                    console.error('API initialization failed:', error);
                    api_base_initialized.current = false;
                } finally {
                    setIsApiInitialized(true);
                    setApiInitialized(true);
                    clearTimeout(timeoutId); // Clear timeout if API init completes
                }
            }
        };

        initializeApi();
        return () => clearTimeout(timeoutId);
    }, [setApiInitialized]);

    // Update store ready state in context
    useEffect(() => {
        if (store) {
            setStoreReady(true);
        }
    }, [store, setStoreReady]);

    // Bootstrap: for existing users without cached email, fetch once and mark active
    useEffect(() => {
        const run = async () => {
            if (!is_api_initialized || !isAuthorized) return;
            try {
                let email = getCachedEmail();
                if (!email && api_base?.api) {
                    const resp = await api_base.api.send({ get_settings: 1 });
                    email = resp?.get_settings?.email ?? '';
                    if (email) {
                        setCachedEmail(email);
                        await upsertUserActivity(email, true);
                    }
                }
            } catch (e) {
                // eslint-disable-next-line no-console
                console.error('Bootstrap email capture failed:', e);
            }
        };
        run();
    }, [is_api_initialized, isAuthorized]);

    // Don't render until store and API are ready (but splash screen persists via context)
    if (!store || !is_api_initialized) {
        return null;
    }

    return (
        <Suspense fallback={null}>
            <ErrorBoundary root_store={store}>
                <ErrorComponentWrapper />
                <RiskDisclaimerDialog />
                <AppContent />
            </ErrorBoundary>
        </Suspense>
    );
};

export default AppRoot;
