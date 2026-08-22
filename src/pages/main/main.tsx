import React, { lazy, Suspense, useEffect, useState } from 'react';
import classNames from 'classnames';
import { observer } from 'mobx-react-lite';
import { useLocation, useNavigate } from 'react-router-dom';
import { generateDerivOAuthUrl } from '@/utils/deriv-oauth';
import ChunkLoader from '@/components/loader/chunk-loader';
import DesktopWrapper from '@/components/shared_ui/desktop-wrapper';
import Dialog from '@/components/shared_ui/dialog';
import MobileWrapper from '@/components/shared_ui/mobile-wrapper';
import Tabs from '@/components/shared_ui/tabs/tabs';
import TradeTypeConfirmationModal from '@/components/trade-type-confirmation-modal';
import TradingViewModal from '@/components/trading-view-chart/trading-view-modal';
import { DBOT_TABS, TAB_IDS } from '@/constants/bot-contents';
import { api_base, updateWorkspaceName } from '@/external/bot-skeleton';
import { CONNECTION_STATUS } from '@/external/bot-skeleton/services/api/observables/connection-status-stream';
import { isDbotRTL } from '@/external/bot-skeleton/utils/workspace';
import { useApiBase } from '@/hooks/useApiBase';
import usePublicFeatureFlags from '@/hooks/usePublicFeatureFlags';
import { useStore } from '@/hooks/useStore';
import {
    disableUrlParameterApplication,
    enableUrlParameterApplication,
    setupTradeTypeChangeListener,
} from '@/utils/blockly-url-param-handler';
import {
    checkAndShowTradeTypeModal,
    getModalState,
    handleTradeTypeCancel,
    handleTradeTypeConfirm,
    resetUrlParamProcessing,
    setModalStateChangeCallback,
} from '@/utils/trade-type-modal-handler';
import {
    LabelPairedChartLineCaptionRegularIcon,
    LabelPairedChartMixedCaptionRegularIcon,
    LabelPairedChartTradingviewMdRegularIcon,
    LabelPairedObjectsColumnCaptionRegularIcon,
    LabelPairedPuzzlePieceTwoCaptionBoldIcon,
    LabelPairedCircleStarCaptionRegularIcon,
    LabelPairedCircleEllipsisCaptionRegularIcon,
    LabelPairedCopySmRegularIcon,
} from '@deriv/quill-icons/LabelPaired';
import { CreditCard, Trophy, FlaskConical, Radar } from 'lucide-react';
import { LegacyHomeNewIcon } from '@deriv/quill-icons/Legacy';
import { Localize, localize } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import RunPanel from '../../components/run-panel';
import ChartModal from '../chart/chart-modal';
import Dashboard from '../dashboard';
import Home from '../home';
import RunStrategy from '../dashboard/run-strategy';
import Icon from '@/components/shared_ui/icon/icon';
import MoreDropdown from '@/components/more-dropdown/more-dropdown';
import './main.scss';

const Analysis = lazy(() => import('../analysis'));
const AnalysisTool = lazy(() => import('../analysis-tool'));
const TradingView = lazy(() => import('../trading-view'));
const ChartWrapper = lazy(() => import('../chart/chart-wrapper'));
const SmartTraderPro = lazy(() => import('../smart-trader-pro'));
const FreeBots = lazy(() => import('../free-bots'));
const CopyTrading = lazy(() => import('../copy-trading'));
const Competition = lazy(() => import('../competition'));
const Payments = lazy(() => import('../payments/payments'));
const DigitTradingLab = lazy(() => import('../digit-trading-lab'));
const AutoPatternDetector = lazy(() => import('../auto-pattern-detector'));

const KeepMountedWorkspace = ({ children, is_active }: { children: React.ReactNode; is_active: boolean }) => {
    const [has_mounted, setHasMounted] = React.useState(is_active);

    React.useEffect(() => {
        if (is_active) setHasMounted(true);
    }, [is_active]);

    if (!has_mounted && !is_active) return null;

    return (
        <div aria-hidden={!is_active} hidden={!is_active} style={{ height: '100%', width: '100%' }}>
            {children}
        </div>
    );
};

const AppWrapper = observer(() => {
    const { connectionStatus } = useApiBase();
    const { dashboard, load_modal, run_panel, quick_strategy, summary_card, blockly_store } = useStore();
    const { is_loading } = blockly_store;
    const {
        active_tab,
        active_tour,
        is_chart_modal_visible,
        is_trading_view_modal_visible,
        setActiveTab,
        setWebSocketState,
        setActiveTour,
        setTourDialogVisibility,
    } = dashboard;
    const { dashboard_strategies, resetBotBuilderStrategy } = load_modal;
    const {
        is_dialog_open,
        is_drawer_open,
        dialog_options,
        onCancelButtonClick,
        onCloseDialog,
        onOkButtonClick,
        stopBot,
    } = run_panel;
    const { is_open } = quick_strategy;
    const { cancel_button_text, ok_button_text, title, message, dismissable, is_closed_on_cancel } = dialog_options as {
        [key: string]: string;
    };
    const { clear } = summary_card;
    const { HOME, DASHBOARD, BOT_BUILDER, SMART_TRADER_PRO } = DBOT_TABS;
    const init_render = React.useRef(true);
    const hash = [
        'home',
        'dashboard',
        'bot_builder',
        'smart_trader_pro',
        'chart',
        'analysis_tool',
        'more',
        'trading_view',
        'analysis',
        'free_bots',
        'copy_trading',
        'competitions',
        'payments',
        'digit_trading_lab',
        'auto_pattern_detector',
    ];
    const { isDesktop } = useDevice();
    const { flags, isLoaded: areFeatureFlagsLoaded } = usePublicFeatureFlags();
    const location = useLocation();
    const navigate = useNavigate();
    const [left_tab_shadow, setLeftTabShadow] = useState<boolean>(false);
    const [right_tab_shadow, setRightTabShadow] = useState<boolean>(false);
    const [is_more_dropdown_visible, setMoreDropdownVisible] = useState(false);
    const [open_tabs_after_more, setOpenTabsAfterMore] = useState<number[]>([]);
    const is_smart_trader_focused = active_tab === SMART_TRADER_PRO;
    const is_home_focused = active_tab === HOME;

    const getSafeHomeSearch = () => {
        const params = new URLSearchParams(window.location.search);
        const authKeys = new Set([
            'code',
            'state',
            'error',
            'error_description',
            'token',
            'cur',
            'acct',
        ]);

        Array.from(params.keys()).forEach(key => {
            if (authKeys.has(key) || /^(acct|token|cur)\d+$/.test(key)) {
                params.delete(key);
            }
        });

        const nextSearch = params.toString();
        return nextSearch ? `?${nextSearch}` : '';
    };

    const handleMoreClick = () => {
        setMoreDropdownVisible(!is_more_dropdown_visible);
    };

    // Helper function to get tab label for dynamic tabs
    const getTabLabel = (tab_index: number) => {
        switch (tab_index) {
            case DBOT_TABS.TRADING_VIEW:
                return (
                    <>
                        <LabelPairedChartTradingviewMdRegularIcon
                            height='24px'
                            width='24px'
                            fill='var(--text-general)'
                        />
                        <Localize i18n_default_text='Trading View' />
                    </>
                );
            case DBOT_TABS.ANALYSIS:
                return (
                    <>
                        <LabelPairedChartMixedCaptionRegularIcon
                            height='24px'
                            width='24px'
                            fill='var(--text-general)'
                        />
                        <Localize i18n_default_text='Analysis' />
                    </>
                );
            case DBOT_TABS.FREE_BOTS:
                if (!flags.free_bots_enabled) return null;
                return (
                    <>
                        <LabelPairedCircleStarCaptionRegularIcon
                            height='24px'
                            width='24px'
                            fill='var(--text-general)'
                        />
                        <Localize i18n_default_text='Free Bots' />
                    </>
                );
            case DBOT_TABS.COPY_TRADING:
                return (
                    <>
                        <LabelPairedCopySmRegularIcon
                            height='24px'
                            width='24px'
                            fill='var(--text-general)'
                        />
                        <Localize i18n_default_text='Copy Trading' />
                    </>
                );
            case DBOT_TABS.COMPETITIONS:
                return (
                    <>
                        <Trophy size={24} color='var(--text-general)' />
                        <Localize i18n_default_text='Competition' />
                    </>
                );
            case DBOT_TABS.PAYMENTS:
                return (
                    <>
                        <CreditCard size={24} color='var(--text-general)' />
                        <Localize i18n_default_text='Payments' />
                    </>
                );
            case DBOT_TABS.DIGIT_TRADING_LAB:
                return (
                    <>
                        <FlaskConical size={24} color='var(--text-general)' />
                        <Localize i18n_default_text='Trading Lab' />
                    </>
                );
            case DBOT_TABS.AUTO_PATTERN_DETECTOR:
                return (
                    <>
                        <Radar size={24} color='var(--text-general)' />
                        <Localize i18n_default_text='Auto Pattern Detector' />
                    </>
                );
            default:
                return null;
        }
    };

    const getDynamicTabId = (tab_index: number) => {
        if (tab_index === DBOT_TABS.TRADING_VIEW) return 'id-trading-view';
        if (tab_index === DBOT_TABS.ANALYSIS) return 'id-analysis';
        if (tab_index === DBOT_TABS.COPY_TRADING) return 'id-copy-trading';
        if (tab_index === DBOT_TABS.COMPETITIONS) return 'id-competitions';
        if (tab_index === DBOT_TABS.PAYMENTS) return 'id-payments';
        if (tab_index === DBOT_TABS.DIGIT_TRADING_LAB) return 'id-digit-trading-lab';
        if (tab_index === DBOT_TABS.AUTO_PATTERN_DETECTOR) return 'id-auto-pattern-detector';
        return 'id-free-bots';
    };

    // Handle More navbar tab clicks
    const handleMoreNavbarTabClick = (tab_index: number) => {
        if (tab_index === DBOT_TABS.FREE_BOTS && !flags.free_bots_enabled) return;
        if (tab_index === DBOT_TABS.PAYMENTS && !flags.payment_agents_enabled) return;

        // On desktop: keep More tabs inside the dropdown only, no dynamic tab injection
        if (isDesktop) {
            setActiveTab(tab_index);
            // Keep dropdown open so the sub-navbar stays visible with active state
            setMoreDropdownVisible(true);
            return;
        }

        // Mobile: use dynamic tab injection (original behavior)
        const tab_index_in_array = open_tabs_after_more.indexOf(tab_index);
        if (tab_index_in_array !== -1) {
            setActiveTab(tab_index);
            setMoreDropdownVisible(false);
            return;
        }

        let new_open_tabs = [...open_tabs_after_more];
        if (new_open_tabs.length >= 2) {
            new_open_tabs = new_open_tabs.slice(1);
        }
        new_open_tabs.push(tab_index);
        setOpenTabsAfterMore(new_open_tabs);
        setActiveTab(tab_index);
        setMoreDropdownVisible(false);
    };

    // On desktop: auto-close More dropdown when navigating away from a More sub-tab
    React.useEffect(() => {
        if (isDesktop && active_tab <= DBOT_TABS.MORE) {
            setMoreDropdownVisible(false);
        }
    }, [active_tab, isDesktop]);

    React.useEffect(() => {
        if (areFeatureFlagsLoaded && !flags.payment_agents_enabled && active_tab === DBOT_TABS.PAYMENTS) {
            setActiveTab(HOME);
            setOpenTabsAfterMore(prev => prev.filter(tab_index => tab_index !== DBOT_TABS.PAYMENTS));
        }
    }, [active_tab, areFeatureFlagsLoaded, flags.payment_agents_enabled, HOME, setActiveTab]);

    // Trade type modal state
    const [tradeTypeModalState, setTradeTypeModalState] = useState(getModalState());

    /**
     * Helper function to get modal props with enhanced type safety and clear documentation
     *
     * Props serve distinct purposes:
     * - current_trade_type: Technical identifier for API/internal use (format: "category/type")
     * - current_trade_type_display_name: Human-readable name for UI display
     *
     * This separation ensures proper data flow between technical systems and user interface
     */
    const getTradeTypeModalProps = () => {
        const { tradeTypeData } = tradeTypeModalState;

        return {
            is_visible: tradeTypeModalState.isVisible,
            trade_type_display_name: tradeTypeData?.displayName || '',

            // Technical identifier for internal/API use (e.g., "callput/callput")
            // Used by backend systems and technical integrations
            current_trade_type: tradeTypeData?.currentTradeType
                ? `${tradeTypeData.currentTradeType.tradeTypeCategory}/${tradeTypeData.currentTradeType.tradeType}`
                : 'N/A',

            // Human-readable display name for UI (e.g., "Rise/Fall")
            // Used for user-facing text and modal content
            current_trade_type_display_name: tradeTypeData?.currentTradeTypeDisplayName || 'N/A',

            onConfirm: handleTradeTypeConfirm,
            onCancel: handleTradeTypeCancel,
        };
    };

    let tab_value: number | string = active_tab;
    const GetHashedValue = (tab: number) => {
        tab_value = location.hash?.split('#')[1];
        if (!tab_value) return tab;
        const hash_index = hash.indexOf(String(tab_value));
        return hash_index >= 0 ? hash_index : tab;
    };
    const active_hash_tab = GetHashedValue(active_tab);

    // Handle URL hash for More navbar tabs on initial load
    React.useEffect(() => {
        if (init_render.current) {
            const url_hash = location.hash?.split('#')[1];
            const allowed_hashes = [
                'trading_view',
                'analysis',
                ...(flags.free_bots_enabled ? ['free_bots'] : []),
                'copy_trading',
                'competitions',
                ...(flags.payment_agents_enabled ? ['payments'] : []),
                'digit_trading_lab',
                'auto_pattern_detector',
            ];
            if (url_hash && allowed_hashes.includes(url_hash)) {
                const hash_index = hash.indexOf(url_hash);
                if (hash_index > DBOT_TABS.MORE && hash_index <= DBOT_TABS.AUTO_PATTERN_DETECTOR) {
                    // Add tab to open_tabs_after_more if not already present
                    setOpenTabsAfterMore(prev => {
                        if (!prev.includes(hash_index)) {
                            const new_tabs = prev.length >= 2 ? prev.slice(1) : [...prev];
                            new_tabs.push(hash_index);
                            return new_tabs;
                        }
                        return prev;
                    });
                    setMoreDropdownVisible(true);
                    // Set active tab after adding to open_tabs_after_more
                    setTimeout(() => {
                        setActiveTab(hash_index);
                    }, 0);
                }
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [flags.free_bots_enabled, flags.payment_agents_enabled]);

    // Set up modal state change listener
    React.useEffect(() => {
        setModalStateChangeCallback(new_state => {
            setTradeTypeModalState(new_state);
        });
    }, [is_loading]);

    // Reset URL parameter processing when location changes
    React.useEffect(() => {
        resetUrlParamProcessing();
    }, [location.search]);


    React.useEffect(() => {
        const el_dashboard = document.getElementById('id-dbot-dashboard');

        const observer_dashboard = new window.IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setLeftTabShadow(false);
                    return;
                }
                setLeftTabShadow(true);
            },
            {
                root: null,
                threshold: 0.5, // set offset 0.1 means trigger if atleast 10% of element in viewport
            }
        );
        if (el_dashboard) observer_dashboard.observe(el_dashboard);
    });

    // Connection status effect: ported from protrades (official source)
    React.useEffect(() => {
        if (connectionStatus !== CONNECTION_STATUS.OPENED) {
            const is_bot_running = document.getElementById('db-animation__stop-button') !== null;
            if (is_bot_running) {
                clear();
                stopBot();
                api_base.setIsRunning(false);
                setWebSocketState(false);
            }
        }
    }, [clear, connectionStatus, setWebSocketState, stopBot]);

    // Update tab shadows height to match bot builder height
    const updateTabShadowsHeight = () => {
        const botBuilderEl = document.getElementById('id-bot-builder');
        const leftShadow = document.querySelector('.tabs-shadow--left') as HTMLElement;
        const rightShadow = document.querySelector('.tabs-shadow--right') as HTMLElement;

        if (botBuilderEl && leftShadow && rightShadow) {
            const height = botBuilderEl.offsetHeight;
            leftShadow.style.height = `${height}px`;
            rightShadow.style.height = `${height}px`;
        }
    };

    React.useEffect(() => {
        let pollTimeoutId: ReturnType<typeof setTimeout> | null = null;

        // Handle URL trade type parameters when switching to Bot Builder tab
        if (active_tab === BOT_BUILDER) {
            // Use requestAnimationFrame to ensure Blockly workspace is fully initialized
            requestAnimationFrame(() => {
                // Disable automatic URL parameter application to prevent changes before modal
                disableUrlParameterApplication();

                // Set up listener for manual trade type changes (only once)
                setupTradeTypeChangeListener();

                // Create unified handler for both immediate and delayed execution
                const handleTradeTypeModal = () => {
                    checkAndShowTradeTypeModal(
                        // onConfirm: Changes are now handled by the modal component
                        () => {
                            // Re-enable URL parameter application for future parameters
                            enableUrlParameterApplication();
                        },
                        // onCancel: URL parameter removal is now handled by the modal component
                        () => { }
                    );
                };

                // Wait for Blockly to finish loading before checking for URL parameters
                if (!blockly_store.is_loading) {
                    // Blockly is loaded, but add longer delay to ensure workspace is fully initialized
                    // and trade type fields are populated
                    setTimeout(() => {
                        handleTradeTypeModal();
                    }, 500);
                } else {
                    // Blockly is still loading, wait for it to finish with optimized polling
                    let pollAttempts = 0;
                    const maxPollAttempts = 10; // Maximum 5 seconds (10 * 500ms) - optimized performance

                    const checkBlocklyLoaded = () => {
                        if (!blockly_store.is_loading) {
                            handleTradeTypeModal();
                            return; // Exit polling once loaded
                        }

                        if (pollAttempts < maxPollAttempts) {
                            pollAttempts++;
                            // Use 500ms intervals for better performance (5x improvement from 100ms)
                            pollTimeoutId = setTimeout(checkBlocklyLoaded, 500);
                        } else {
                            console.warn(
                                'Blockly loading timeout after 5 seconds - proceeding without URL parameter check'
                            );
                        }
                    };

                    checkBlocklyLoaded();
                }
            });
        }

        // Cleanup function to prevent memory leaks
        return () => {
            if (pollTimeoutId) {
                clearTimeout(pollTimeoutId);
                pollTimeoutId = null;
            }
        };
    }, [active_tab, is_loading]);

    React.useEffect(() => {
        // Run on mount and when active tab changes
        updateTabShadowsHeight();

        if (is_open) {
            setTourDialogVisibility(false);
        }
        if (init_render.current) {
            const requested_tab = Number(active_hash_tab);
            const guarded_tab =
                (requested_tab === DBOT_TABS.FREE_BOTS && !flags.free_bots_enabled) ||
                (requested_tab === DBOT_TABS.PAYMENTS && !flags.payment_agents_enabled)
                    ? HOME
                    : requested_tab;
            setActiveTab(guarded_tab);
            if (!isDesktop) handleTabChange(guarded_tab);
            init_render.current = false;
        } else {
            // Preserve URL parameters when navigating and use /home as base path
            const currentSearch = getSafeHomeSearch();
            navigate(`/home${currentSearch}#${hash[active_tab] || hash[0]}`);
        }
        if (active_tour !== '') {
            setActiveTour('');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active_tab]);

    React.useEffect(() => {
        const trashcan_init_id = setTimeout(() => {
            if (active_tab === BOT_BUILDER && (window as any).Blockly?.derivWorkspace?.trashcan) {
                const trashcanY = window.innerHeight - 250;
                let trashcanX;
                if (is_drawer_open) {
                    trashcanX = isDbotRTL() ? 380 : window.innerWidth - 460;
                } else {
                    trashcanX = isDbotRTL() ? 20 : window.innerWidth - 100;
                }
                (window as any).Blockly?.derivWorkspace?.trashcan?.setTrashcanPosition(trashcanX, trashcanY);
            }
        }, 100);

        return () => {
            clearTimeout(trashcan_init_id); // Clear the timeout on unmount
        };
        //eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active_tab, is_drawer_open]);

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        if (dashboard_strategies.length > 0) {
            // Needed to pass this to the Callback Queue as on tab changes
            // document title getting override by 'Bot | Deriv' only
            timer = setTimeout(() => {
                updateWorkspaceName();
            });
        }
        return () => {
            if (timer) clearTimeout(timer);
        };
    }, [dashboard_strategies, active_tab]);

    React.useEffect(() => {
        const handleGoHome = () => {
            setActiveTab(DBOT_TABS.HOME);
        };

        window.addEventListener('smart-traders:go-home', handleGoHome);
        return () => window.removeEventListener('smart-traders:go-home', handleGoHome);
    }, [setActiveTab]);

    const handleTabChange = React.useCallback(
        (tab_index: number) => {
            // Handle More tab
            if (tab_index === DBOT_TABS.MORE) {
                handleMoreClick();
                return;
            }
            // Handle dynamic tabs after More
            if (tab_index > DBOT_TABS.MORE) {
                const actual_tab_index = open_tabs_after_more[tab_index - (DBOT_TABS.MORE + 1)];
                if (actual_tab_index !== undefined) {
                    setActiveTab(actual_tab_index);
                    const el_id = getDynamicTabId(actual_tab_index);
                    if (el_id) {
                        const el_tab = document.getElementById(el_id);
                        setTimeout(() => {
                            el_tab?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                        }, 10);
                    }
                }
                return;
            }
            // Handle regular tabs before More
            if (tab_index === BOT_BUILDER && active_tab !== BOT_BUILDER) {
                resetBotBuilderStrategy();
            }
            setActiveTab(tab_index);
            const el_id = TAB_IDS[tab_index];
            if (el_id) {
                const el_tab = document.getElementById(el_id);
                setTimeout(() => {
                    el_tab?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                }, 10);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [active_tab, is_more_dropdown_visible, open_tabs_after_more]
    );

    const handleLoginGeneration = async () => {
        const oauthUrl = await generateDerivOAuthUrl();
        window.location.replace(oauthUrl);
    };
    return (
        <React.Fragment>
            <div className='main'>
                <div
                    className={classNames('main__container', {
                        'main__container--active': active_tour && active_tab === DASHBOARD && !isDesktop,
                        'main__container--smart-trader-focused': is_smart_trader_focused,
                    })}
                >
                    <div className='main__container__tabs-wrapper'>
                        {!isDesktop && left_tab_shadow && <span className='tabs-shadow tabs-shadow--left' />}{' '}
                        <Tabs
                            active_index={
                                active_tab <= DBOT_TABS.MORE
                                    ? active_tab
                                    : isDesktop
                                    ? DBOT_TABS.MORE
                                    : open_tabs_after_more.indexOf(active_tab) !== -1
                                    ? DBOT_TABS.MORE + 1 + open_tabs_after_more.indexOf(active_tab)
                                    : -1
                            }
                            className='main__tabs'
                            clear_keep_mounted_on_index={HOME}
                            onTabItemClick={handleTabChange}
                            top
                            history={{
                                replace: (path: string) => navigate(path, { replace: true }),
                                location: { pathname: location.pathname }
                            } as any}
                        >
                            <div
                                label={
                                    <>
                                        <LegacyHomeNewIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Home' />
                                    </>
                                }
                                id='id-smart-home'
                            >
                                <Home handleTabChange={handleTabChange} handleMoreTabClick={handleMoreNavbarTabClick} />
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedObjectsColumnCaptionRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Dashboard' />
                                    </>
                                }
                                id='id-dbot-dashboard'
                            >
                                <Dashboard handleTabChange={handleTabChange} />
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedPuzzlePieceTwoCaptionBoldIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Bot Builder' />
                                    </>
                                }
                                id='id-bot-builder'
                            />
                            <div
                                label={
                                    <>
                                        <LabelPairedCircleStarCaptionRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Smart Trader Pro' />
                                    </>
                                }
                                id='id-smart-trader-pro'
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading Smart Trader Pro...')} />}
                                >
                                    <SmartTraderPro onNavigate={handleMoreNavbarTabClick} />
                                </Suspense>
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedChartLineCaptionRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Charts' />
                                    </>
                                }
                                id={
                                    is_chart_modal_visible || is_trading_view_modal_visible
                                        ? 'id-charts--disabled'
                                        : 'id-charts'
                                }
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading chart...')} />}
                                >
                                    <ChartWrapper show_digits_stats={false} />
                                </Suspense>
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedChartMixedCaptionRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Analysis Tool' />
                                    </>
                                }
                                id='id-analysis-tool'
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading analysis tool...')} />}
                                >
                                    <AnalysisTool />
                                </Suspense>
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedCircleEllipsisCaptionRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                            className='more-dropdown__icon'
                                        />
                                        <Localize i18n_default_text='More' />
                                        <Icon
                                            icon='IcChevronDown'
                                            className={classNames('more-dropdown__arrow', {
                                                'more-dropdown__arrow--inverted': is_more_dropdown_visible,
                                            })}
                                            size={24}
                                        />
                                    </>
                                }
                                id='id-more-dropdown'
                                is_trigger={true}
                                data-keep-mounted={isDesktop}
                            >
                                {/* Desktop: render More sub-tab content here so it lives inside dc-tabs__content */}
                                {isDesktop && (
                                    <div className='main__container__more-content'>
                                        {active_tab === DBOT_TABS.TRADING_VIEW ? (
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading trading view...')} />}
                                            >
                                                <TradingView />
                                            </Suspense>
                                        ) : active_tab === DBOT_TABS.ANALYSIS ? (
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading analysis...')} />}
                                            >
                                                <Analysis />
                                            </Suspense>
                                        ) : active_tab === DBOT_TABS.COPY_TRADING ? (
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading copy trading...')} />}
                                            >
                                                <CopyTrading />
                                            </Suspense>
                                        ) : active_tab === DBOT_TABS.COMPETITIONS ? (
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading competition...')} />}
                                            >
                                                <Competition />
                                            </Suspense>
                                        ) : active_tab === DBOT_TABS.PAYMENTS ? (
                                            flags.payment_agents_enabled ? (
                                                <Suspense
                                                    fallback={<ChunkLoader message={localize('Please wait, loading payments...')} />}
                                                >
                                                    <Payments />
                                                </Suspense>
                                            ) : null
                                        ) : active_tab === DBOT_TABS.FREE_BOTS ? (
                                            flags.free_bots_enabled ? (
                                                <div className='free-bots-wrapper'>
                                                    <Suspense
                                                        fallback={<ChunkLoader message={localize('Please wait, loading free bots...')} />}
                                                    >
                                                        <FreeBots handleTabChange={handleTabChange} />
                                                    </Suspense>
                                                </div>
                                            ) : null
                                        ) : null}
                                        <KeepMountedWorkspace is_active={active_tab === DBOT_TABS.DIGIT_TRADING_LAB}>
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading trading lab...')} />}
                                            >
                                                <DigitTradingLab />
                                            </Suspense>
                                        </KeepMountedWorkspace>
                                        <KeepMountedWorkspace is_active={active_tab === DBOT_TABS.AUTO_PATTERN_DETECTOR}>
                                            <Suspense fallback={<ChunkLoader message={localize('Please wait, loading APD...')} />}>
                                                <AutoPatternDetector />
                                            </Suspense>
                                        </KeepMountedWorkspace>
                                    </div>
                                )}
                            </div>
                            {/* Dynamically render tabs from More navbar */}
                            {(open_tabs_after_more || [])
                                .filter(tab_index => flags.free_bots_enabled || tab_index !== DBOT_TABS.FREE_BOTS)
                                .filter(tab_index => flags.payment_agents_enabled || tab_index !== DBOT_TABS.PAYMENTS)
                                .map((tab_index) => (
                                <div
                                    key={tab_index}
                                    label={getTabLabel(tab_index)}
                                    id={getDynamicTabId(tab_index)}
                                    data-keep-mounted={
                                        tab_index === DBOT_TABS.DIGIT_TRADING_LAB ||
                                        tab_index === DBOT_TABS.AUTO_PATTERN_DETECTOR
                                    }
                                >
                                    {tab_index === DBOT_TABS.TRADING_VIEW ? (
                                        <Suspense
                                            fallback={
                                                <ChunkLoader message={localize('Please wait, loading trading view...')} />
                                            }
                                        >
                                            <TradingView />
                                        </Suspense>
                                    ) : tab_index === DBOT_TABS.ANALYSIS ? (
                                        <Suspense
                                            fallback={<ChunkLoader message={localize('Please wait, loading analysis...')} />}
                                        >
                                            <Analysis />
                                        </Suspense>
                                    ) : tab_index === DBOT_TABS.COPY_TRADING ? (
                                        <Suspense
                                            fallback={<ChunkLoader message={localize('Please wait, loading copy trading...')} />}
                                        >
                                            <CopyTrading />
                                        </Suspense>
                                    ) : tab_index === DBOT_TABS.COMPETITIONS ? (
                                        <Suspense
                                            fallback={<ChunkLoader message={localize('Please wait, loading competition...')} />}
                                        >
                                            <Competition />
                                        </Suspense>
                                    ) : tab_index === DBOT_TABS.PAYMENTS ? (
                                        <Suspense
                                            fallback={<ChunkLoader message={localize('Please wait, loading payments...')} />}
                                        >
                                            <Payments />
                                        </Suspense>
                                    ) : tab_index === DBOT_TABS.DIGIT_TRADING_LAB ? (
                                        !isDesktop ? (
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading trading lab...')} />}
                                            >
                                                <DigitTradingLab />
                                            </Suspense>
                                        ) : null
                                    ) : tab_index === DBOT_TABS.AUTO_PATTERN_DETECTOR ? (
                                        !isDesktop ? (
                                            <Suspense fallback={<ChunkLoader message={localize('Please wait, loading APD...')} />}>
                                                <AutoPatternDetector />
                                            </Suspense>
                                        ) : null
                                    ) : (
                                        <div className='free-bots-wrapper'>
                                            <Suspense
                                                fallback={
                                                    <ChunkLoader message={localize('Please wait, loading free bots...')} />
                                                }
                                            >
                                                <FreeBots handleTabChange={handleTabChange} />
                                            </Suspense>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </Tabs>
                        {!isDesktop && right_tab_shadow && <span className='tabs-shadow tabs-shadow--right' />}{' '}
                    </div>
                    {/* Render More navbar below main tabs */}
                    <div className='main__container__more-navbar-wrapper'>
                        <MoreDropdown
                            is_open={is_more_dropdown_visible}
                            onClose={() => {
                                // On desktop with a More sub-tab active, keep the sub-navbar visible
                                if (isDesktop && active_tab > DBOT_TABS.MORE) return;
                                setMoreDropdownVisible(false);
                            }}
                            onTabClick={handleMoreNavbarTabClick}
                            active_tab={active_tab}
                        />
                    </div>
                </div>
            </div>
            <DesktopWrapper>
                {!is_smart_trader_focused && !is_home_focused && (
                    <div className='main__run-strategy-wrapper'>
                        {is_drawer_open && <RunStrategy />}
                        <RunPanel />
                    </div>
                )}
                <ChartModal />
                <TradingViewModal />
            </DesktopWrapper>
            <MobileWrapper>{!is_open && !is_smart_trader_focused && !is_home_focused && <RunPanel />}</MobileWrapper>
            <Dialog
                cancel_button_text={cancel_button_text || localize('Cancel')}
                className={classNames('dc-dialog__wrapper--fixed', {
                    'login-dialog': title === localize('You are not logged in'),
                })}
                confirm_button_text={ok_button_text || localize('Ok')}
                has_close_icon
                is_mobile_full_width={false}
                is_visible={is_dialog_open}
                onCancel={onCancelButtonClick || undefined}
                onClose={onCloseDialog}
                onConfirm={onOkButtonClick || onCloseDialog || undefined}
                portal_element_id='modal_root'
                title={title}
                login={handleLoginGeneration}
                dismissable={dismissable === 'true'} // Prevents closing on outside clicks
                is_closed_on_cancel={is_closed_on_cancel === 'true'}
            >
                {message}
            </Dialog>

            {/* Trade Type Confirmation Modal */}
            {(() => {
                const modalProps = getTradeTypeModalProps();
                return (
                    <TradeTypeConfirmationModal
                        is_visible={modalProps.is_visible}
                        trade_type_display_name={modalProps.trade_type_display_name}
                        current_trade_type={modalProps.current_trade_type}
                        current_trade_type_display_name={modalProps.current_trade_type_display_name}
                        onConfirm={modalProps.onConfirm}
                        onCancel={modalProps.onCancel}
                    />
                );
            })()}
        </React.Fragment>
    );
});

export default AppWrapper;
