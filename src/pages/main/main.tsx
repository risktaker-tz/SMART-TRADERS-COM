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
    LabelPairedCopySmRegularIcon,
} from '@deriv/quill-icons/LabelPaired';
import { FlaskConical, Radar } from 'lucide-react';
import { LegacyHomeNewIcon } from '@deriv/quill-icons/Legacy';
import { Localize, localize } from '@deriv-com/translations';
import { useDevice } from '@deriv-com/ui';
import RunPanel from '../../components/run-panel';
import ChartModal from '../chart/chart-modal';
import Dashboard from '../dashboard';
import Home from '../home';
import RunStrategy from '../dashboard/run-strategy';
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

    // Visible top-level navigation in the required final order.
    // Free Bots is included only when its feature flag is enabled.
    // Payments and Competitions remain accessible via Home cards and direct URL hash
    // (rendered via the fallback content block below the Tabs).
    const visible_tabs = React.useMemo<number[]>(
        () =>
            [
                DBOT_TABS.HOME,
                DBOT_TABS.DASHBOARD,
                DBOT_TABS.BOT_BUILDER,
                DBOT_TABS.SMART_TRADER_PRO,
                DBOT_TABS.CHART,
                DBOT_TABS.ANALYSIS_TOOL,
                DBOT_TABS.DIGIT_TRADING_LAB,
                DBOT_TABS.TRADING_VIEW,
                DBOT_TABS.COPY_TRADING,
                DBOT_TABS.FREE_BOTS,
                DBOT_TABS.AUTO_PATTERN_DETECTOR,
                DBOT_TABS.ANALYSIS,
            ].filter(tab => tab !== DBOT_TABS.FREE_BOTS || flags.free_bots_enabled),
        [flags.free_bots_enabled]
    );

    const is_smart_trader_focused = active_tab === SMART_TRADER_PRO;
    const is_home_focused = active_tab === HOME;
    const is_dashboard_focused = active_tab === DASHBOARD;
    const is_payments_focused = active_tab === DBOT_TABS.PAYMENTS;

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

    const handleMoreNavbarTabClick = (tab_index: number) => {
        if (tab_index === DBOT_TABS.FREE_BOTS && !flags.free_bots_enabled) return;
        if (tab_index === DBOT_TABS.PAYMENTS && !flags.payment_agents_enabled) return;
        // With the More dropdown removed, sub-tab destinations are reached directly
        // by setting the active tab. The visible top nav highlights the matching
        // tab via visible_tabs.indexOf(active_tab); destinations not in the top
        // nav (Payments, Competitions) still render via the fallback content block.
        setActiveTab(tab_index);
    };

    // If the Payments feature flag is disabled while the user is on the Payments
    // tab, fall back to Home (preserves the pre-rearrangement safety behavior).
    React.useEffect(() => {
        if (areFeatureFlagsLoaded && !flags.payment_agents_enabled && active_tab === DBOT_TABS.PAYMENTS) {
            setActiveTab(HOME);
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

    // Handle URL hash for destinations accessible via direct URL.
    // This covers all sub-tab destinations (including Payments and Competitions,
    // which are reachable via URL hash but not in the visible top nav).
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
            if (guarded_tab === BOT_BUILDER && active_tab !== BOT_BUILDER) {
                resetBotBuilderStrategy();
            }
            setActiveTab(guarded_tab);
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
            // tab_index is the positional index of the clicked tab in <Tabs>.
            // Map it to the corresponding semantic DBOT_TABS index via visible_tabs.
            const semantic_tab = visible_tabs[tab_index];
            if (semantic_tab === undefined) return;
            if (semantic_tab === BOT_BUILDER && active_tab !== BOT_BUILDER) {
                resetBotBuilderStrategy();
            }
            setActiveTab(semantic_tab);
            const el_id = TAB_IDS[semantic_tab];
            if (el_id) {
                const el_tab = document.getElementById(el_id);
                setTimeout(() => {
                    el_tab?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
                }, 10);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [active_tab, visible_tabs]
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
                    <div className='main__container__tabs-wrapper main__container__tabs-wrapper--scrollable'>
                        {!isDesktop && left_tab_shadow && <span className='tabs-shadow tabs-shadow--left' />}{' '}
                        <Tabs
                            active_index={visible_tabs.indexOf(active_tab)}
                            className='main__tabs'
                            is_scrollable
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
                                        <FlaskConical size={24} color='var(--text-general)' />
                                        <Localize i18n_default_text='Trading Lab' />
                                    </>
                                }
                                id='id-digit-trading-lab'
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading trading lab...')} />}
                                >
                                    <DigitTradingLab />
                                </Suspense>
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedChartTradingviewMdRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Trading View' />
                                    </>
                                }
                                id='id-trading-view'
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading trading view...')} />}
                                >
                                    <TradingView />
                                </Suspense>
                            </div>
                            <div
                                label={
                                    <>
                                        <LabelPairedCopySmRegularIcon
                                            height='24px'
                                            width='24px'
                                            fill='var(--text-general)'
                                        />
                                        <Localize i18n_default_text='Copy Trading' />
                                    </>
                                }
                                id='id-copy-trading'
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading copy trading...')} />}
                                >
                                    <CopyTrading />
                                </Suspense>
                            </div>
                            {[
                                flags.free_bots_enabled && (
                                    <div
                                        label={
                                            <>
                                                <LabelPairedCircleStarCaptionRegularIcon
                                                    height='24px'
                                                    width='24px'
                                                    fill='var(--text-general)'
                                                />
                                                <Localize i18n_default_text='Free Bots' />
                                            </>
                                        }
                                        id='id-free-bots'
                                        key='id-free-bots'
                                    >
                                        <div className='free-bots-wrapper'>
                                            <Suspense
                                                fallback={<ChunkLoader message={localize('Please wait, loading free bots...')} />}
                                            >
                                                <FreeBots handleTabChange={handleTabChange} />
                                            </Suspense>
                                        </div>
                                    </div>
                                ),
                            ].filter(Boolean)}
                            <div
                                label={
                                    <>
                                        <Radar size={24} color='var(--text-general)' />
                                        <Localize i18n_default_text='Auto Pattern Detector' />
                                    </>
                                }
                                id='id-auto-pattern-detector'
                            >
                                <Suspense fallback={<ChunkLoader message={localize('Please wait, loading APD...')} />}>
                                    <AutoPatternDetector />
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
                                        <Localize i18n_default_text='Analysis' />
                                    </>
                                }
                                id='id-analysis'
                            >
                                <Suspense
                                    fallback={<ChunkLoader message={localize('Please wait, loading analysis...')} />}
                                >
                                    <Analysis />
                                </Suspense>
                            </div>
                        </Tabs>
                        {!isDesktop && right_tab_shadow && <span className='tabs-shadow tabs-shadow--right' />}{' '}
                    </div>
                    {/*
                     * Render content for destinations that remain reachable via Home cards
                     * and direct URL hash but are NOT in the visible top nav (Payments and
                     * Competitions). This preserves their existing accessibility while
                     * keeping the top navigation a single horizontal row.
                     */}
                    {(active_tab === DBOT_TABS.PAYMENTS || active_tab === DBOT_TABS.COMPETITIONS) && (
                        <div className='main__container__more-content'>
                            {active_tab === DBOT_TABS.PAYMENTS
                                ? flags.payment_agents_enabled ? (
                                    <Suspense
                                        fallback={<ChunkLoader message={localize('Please wait, loading payments...')} />}
                                    >
                                        <Payments />
                                    </Suspense>
                                ) : null
                                : active_tab === DBOT_TABS.COMPETITIONS ? (
                                    <Suspense
                                        fallback={<ChunkLoader message={localize('Please wait, loading competition...')} />}
                                    >
                                        <Competition />
                                    </Suspense>
                                ) : null}
                        </div>
                    )}
                </div>
            </div>
            <DesktopWrapper>
                {!is_smart_trader_focused && !is_home_focused && !is_dashboard_focused && !is_payments_focused && (
                    <div className='main__run-strategy-wrapper'>
                        {is_drawer_open && <RunStrategy />}
                        <RunPanel />
                    </div>
                )}
                <ChartModal />
                <TradingViewModal />
            </DesktopWrapper>
            <MobileWrapper>
                {!is_open &&
                    !is_smart_trader_focused &&
                    !is_home_focused &&
                    !is_dashboard_focused &&
                    !is_payments_focused && <RunPanel />}
            </MobileWrapper>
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
