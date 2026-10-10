// ═══════════════════════════════════════════════════════════════════
// Accumulators Chart card — byte-for-byte the standalone app's chart
// ═══════════════════════════════════════════════════════════════════
// The Accumulators card's dedicated live chart, rebuilt to match the
// standalone Accumulators app (github.com/risktaker-tz/Accumulators)
// exactly — the same official Deriv SmartCharts (@deriv-com/
// derivatives-charts), the same composition, the same behavior — with
// the lab's own ids, connection and feed:
//
//   • TICK CHART — chart type "line" and granularity 0 (ticks) by
//     default, user-changeable from the same chart-mode toolbar the
//     standalone app renders (chart type, studies, views, draw tools,
//     share — the desktop-only parts gated exactly like the app does).
//   • THE APP'S SYMBOL PICKER — the chart's built-in ChartTitle market
//     browser sits on top, exactly like the app's chart; picking a
//     market goes through the lab's shared symbol store, so the lab's
//     own Market Selection, tick streams and engines all follow the
//     same switch (nothing can drift out of sync).
//   • LIVE BARRIERS ACCORDING TO THE PERCENTAGE GROWTH — the card
//     subscribes to the real ACCU proposal stream for the selected
//     market (the lab's own connection and app id) and renders the
//     upper/lower barrier pair on every tick with the app's exact
//     barrier configuration (BETWEEN shade, non-draggable, offscreen
//     indicators hidden, price label shown). The barriers grow by the
//     selected growth rate after each tick exactly as the API computes
//     them, so the two lines visibly fan out as the growth compounds.
//     Like the app, the displayed barriers are the PREVIOUS tick's
//     pair (the current spot is judged against them) and turn red the
//     moment the spot touches or crosses either line.
//   • THE APP'S MOUNT GUARD — SmartCharts is mounted one commit after
//     the wrapper, the same deferred-mount guard the standalone app
//     uses to rule out the blank-canvas race.
//
// The card owns nothing else — no market read-out, no tick counter
// strip: the standalone app's chart area is exactly the chart. The
// subscription is rebuilt whenever the market, stake, growth rate or
// take-profit changes, and is fully released (listener + server
// forget) on collapse/unmount — no stream of any kind outlives the
// card. A closed or accumulator-less market simply shows the chart
// without barrier lines; purchases are guarded separately by the
// family availability check, never by this preview.
// ═══════════════════════════════════════════════════════════════════

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import chart_api from '@/external/bot-skeleton/services/api/chart-api';
import { useStore } from '@/hooks/useStore';
import ToolbarWidgets from '@/pages/chart/toolbar-widgets';
import { ChartTitle, SmartChart } from '@deriv-com/derivatives-charts';
import { useDevice } from '@deriv-com/ui';
import CollapsibleCard from './collapsible-card';
import UnderDevelopmentBadge from './under-development-badge';
import '@deriv-com/derivatives-charts/dist/smartcharts.css';

interface AccumulatorLiveChartCardProps {
    /** The lab's selected market symbol. */
    symbol: string;
    symbolDisplayName: string;
    /** The lab's current base stake — drives the live proposal preview. */
    stake: number;
    /** The configured per-tick growth fraction (e.g. 0.03). */
    growthRate: number;
    /** Automatic take-profit amount; null/0 when disabled. */
    takeProfit: number | null;
    currency: string;
    contractLabel?: string;
    showDevBadge?: boolean;
}

type TApiError = {
    error?: {
        code?: string;
        message?: string;
    };
};

/** One ACCU proposal push, narrowed to the barrier fields this card
 * renders — the same response shape the standalone app maps. */
type AccumulatorProposalMessage = {
    proposal?: {
        id?: string;
        spot?: number | string;
        spot_time?: number | string;
        date_start?: number | string;
        contract_details?: {
            high_barrier?: string | number;
            low_barrier?: string | number;
        };
    };
    subscription?: { id?: string };
    msg_type?: string;
};

interface AccumulatorBarrierState {
    highBarrier: string;
    lowBarrier: string;
    hasCrossedBarrier: boolean;
}

const EMPTY_BARRIERS: AccumulatorBarrierState = {
    highBarrier: '',
    lowBarrier: '',
    hasCrossedBarrier: false,
};

// The standalone app's own accumulator barrier colours — green while
// the spot is inside the growing pair, red the moment it touches or
// crosses either line.
const BARRIER_COLOR_SAFE = '#008832';
const BARRIER_COLOR_CROSSED = '#cc2e3d';

const AccumulatorLiveChartCard: React.FC<AccumulatorLiveChartCardProps> = ({
    symbol,
    stake,
    growthRate,
    takeProfit,
    currency,
    contractLabel = 'Accumulators',
    showDevBadge = true,
}) => {
    const store = useStore();
    const isDarkMode = Boolean(store?.ui?.is_dark_mode_on);
    const { isDesktop, isMobile } = useDevice();
    const [chartType, setChartType] = useState('line');
    // Accumulators are tick contracts — the tick chart is the default view.
    const [granularity, setGranularity] = useState(0);
    // chart_api.api is created asynchronously during app bootstrap —
    // poll briefly so an early expand never renders a dead chart.
    const [apiReady, setApiReady] = useState(() => Boolean(chart_api?.api));
    const subscriptionIdRef = useRef<string | null>(null);
    const messageSubscriptionRef = useRef<{ unsubscribe?: () => void } | null>(null);
    const [barriers, setBarriers] = useState<AccumulatorBarrierState>(EMPTY_BARRIERS);

    useEffect(() => {
        if (apiReady) return undefined;
        const timer = setInterval(() => {
            if (chart_api?.api) setApiReady(true);
        }, 300);
        return () => clearInterval(timer);
    }, [apiReady]);

    // ── ACCU proposal preview stream ──
    // Rebuilt on every relevant parameter change; fully released on
    // cleanup (message listener unsubscribed + server subscription
    // forgotten). Barriers follow the standalone app's verified
    // delayed-display rule: the pair shown on the chart is the
    // PREVIOUS tick's pair, because the current spot is judged against
    // those barriers — and it turns red the moment the spot touches or
    // crosses either of them.
    useEffect(() => {
        const api = api_base?.api;
        if (!apiReady || !api || !symbol || !Number.isFinite(stake) || stake <= 0
            || !Number.isFinite(growthRate) || growthRate <= 0) {
            setBarriers(EMPTY_BARRIERS);
            return undefined;
        }
        let cancelled = false;
        let subscriptionId: string | null = null;
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        let previousBarriers: { high: string; low: string } | null = null;

        setBarriers(EMPTY_BARRIERS);

        const handleProposal = (payload: AccumulatorProposalMessage) => {
            if (cancelled) return;
            const proposal = payload?.proposal;
            if (!proposal) return;
            const details = proposal.contract_details;
            const newHigh = details?.high_barrier !== undefined ? String(details.high_barrier) : '';
            const newLow = details?.low_barrier !== undefined ? String(details.low_barrier) : '';
            const displayedHigh = previousBarriers?.high ?? newHigh;
            const displayedLow = previousBarriers?.low ?? newLow;
            if (newHigh || newLow) previousBarriers = { high: newHigh, low: newLow };

            const spot = Number(proposal.spot);
            const highNum = parseFloat(displayedHigh);
            const lowNum = parseFloat(displayedLow);
            const hasCrossedBarrier = Number.isFinite(spot) && Number.isFinite(highNum) && Number.isFinite(lowNum)
                && (spot >= highNum || spot <= lowNum);

            setBarriers({
                highBarrier: displayedHigh,
                lowBarrier: displayedLow,
                hasCrossedBarrier,
            });
        };

        const start = async () => {
            try {
                const request: Record<string, unknown> = {
                    proposal: 1,
                    amount: stake,
                    basis: 'stake',
                    contract_type: 'ACCU',
                    currency,
                    symbol,
                    growth_rate: growthRate,
                    subscribe: 1,
                };
                if (takeProfit && takeProfit > 0) {
                    request.limit_order = { take_profit: takeProfit };
                }
                const first = await api.send(request) as AccumulatorProposalMessage;
                if (cancelled) return;
                handleProposal(first);
                subscriptionId = first?.subscription?.id ?? null;
                if (subscriptionId) {
                    messageSubscription = api.onMessage()?.subscribe(({ data }: { data: AccumulatorProposalMessage }) => {
                        if (cancelled || data?.msg_type !== 'proposal') return;
                        if (subscriptionId && data?.subscription?.id !== subscriptionId) return;
                        handleProposal(data);
                    }) ?? null;
                }
            } catch {
                // A closed market or an accumulator-less symbol simply
                // leaves the preview empty — the chart keeps running.
                if (!cancelled) setBarriers(EMPTY_BARRIERS);
            }
        };
        start();

        return () => {
            cancelled = true;
            messageSubscription?.unsubscribe?.();
            messageSubscription = null;
            if (subscriptionId && api_base?.api) {
                try { api_base.api.send({ forget: subscriptionId }); } catch { /* best-effort */ }
            }
            subscriptionId = null;
        };
    }, [apiReady, symbol, stake, growthRate, takeProfit, currency]);

    /** Drop the current chart tick subscription (listener + server forget). */
    const releaseSubscription = useCallback(() => {
        messageSubscriptionRef.current?.unsubscribe?.();
        messageSubscriptionRef.current = null;
        const subscription_id = subscriptionIdRef.current;
        subscriptionIdRef.current = null;
        if (subscription_id && chart_api?.api) {
            try {
                chart_api.api.send({ forget: subscription_id });
            } catch {
                // Best-effort cleanup — the connection may already be gone.
            }
        }
    }, []);

    // Collapse/unmount fully releases the card's chart subscriptions.
    useEffect(() => () => releaseSubscription(), [releaseSubscription]);

    const requestAPI = useCallback((req: unknown) => {
        if (!chart_api?.api) return Promise.resolve(null);
        return chart_api.api.send(req as Record<string, unknown>);
    }, []);

    const requestSubscribe = useCallback(
        async (req: { subscribe?: number }, callback: (data: unknown) => void) => {
            const api = chart_api?.api;
            if (!api) return;
            releaseSubscription();
            try {
                const history = await api.send(req as Record<string, unknown>);
                subscriptionIdRef.current =
                    (history as { subscription?: { id?: string } })?.subscription?.id ?? null;
                if (history) callback(history);
                if (req?.subscribe === 1) {
                    messageSubscriptionRef.current =
                        api
                            .onMessage()
                            ?.subscribe(({ data }: { data: unknown }) => callback(data)) ?? null;
                }
            } catch (error) {
                // A closed market resolves to an empty chart, never an error state.
                if ((error as TApiError)?.error?.code === 'MarketIsClosed') callback([]);
            }
        },
        [releaseSubscription],
    );

    // The growing barrier pair — the standalone app's exact barrier
    // configuration, only rendered while the proposal stream reports
    // live barriers for the current parameters. Green while the spot is
    // inside, red the moment it touches or crosses either line.
    const barrierColor = barriers.hasCrossedBarrier ? BARRIER_COLOR_CROSSED : BARRIER_COLOR_SAFE;
    const barrierLines = barriers.highBarrier && barriers.lowBarrier
        ? [{
            shade: 'BETWEEN',
            high: barriers.highBarrier,
            low: barriers.lowBarrier,
            relative: false,
            draggable: false,
            hideBarrierLine: false,
            hideOffscreenBarrier: true,
            hideOffscreenLine: true,
            hidePriceLabel: false,
            color: barrierColor,
            shadeColor: barrierColor,
        }]
        : [];

    // The app's built-in market browser: picking a symbol goes through
    // the lab's shared symbol store — the same switch the app performs
    // — so the lab's Market Selection, tick streams and engines all
    // follow it and nothing can drift out of sync.
    const handleChartSymbolChange = useCallback((nextSymbol: string) => {
        const chartStore = store?.chart_store;
        if (!chartStore || !nextSymbol || nextSymbol === chartStore.symbol) return;
        chartStore.onSymbolChange(nextSymbol);
    }, [store]);

    // Deferred SmartCharts mounting — the standalone app's mount guard:
    // SmartChart is committed one render after the wrapper so the
    // chart's constructor never races a detached DOM node.
    const [isReadyToMount, setIsReadyToMount] = useState(false);
    useEffect(() => {
        setIsReadyToMount(true);
    }, []);

    return (
        <CollapsibleCard
            title='Accumulators Chart'
            subtitle={
                <>
                    <span>{contractLabel}</span>{' '}
                    {showDevBadge && <UnderDevelopmentBadge />} — live ticks with the growing barrier pair
                </>
            }
            defaultOpen={false}
            persistenceKey='digit_trading_lab_live_chart_open.accumulators'
            className='dtl__section--live-chart'
        >
            <div className='dtl__live-chart'>
                <div className='dtl__live-chart-frame' dir='ltr'>
                    {isReadyToMount && apiReady && symbol ? (
                        <SmartChart
                            id='dtl-accu-live-chart'
                            // Stable instance key — the chart switches
                            // markets through its `symbol` prop exactly
                            // like the standalone app's chart and the
                            // app's own chart page (no remount on
                            // market change).
                            key='dtl-accu-live-chart'
                            barriers={barrierLines}
                            chartType={chartType}
                            granularity={granularity}
                            symbol={symbol}
                            isMobile={isMobile}
                            isLive
                            isConnectionOpened={apiReady && Boolean(chart_api?.api)}
                            chartControlsWidgets={null}
                            chartStatusListener={() => { /* the chart's own status is informational only */ }}
                            stateChangeListener={() => { /* the chart's own lifecycle is informational only */ }}
                            onSettingsChange={() => { /* settings live in the card's environment */ }}
                            clearChart={false}
                            enabledChartFooter={false}
                            enabledNavigationWidget={!isMobile}
                            isVerticalScrollEnabled={false}
                            maxTick={isMobile ? (granularity === 0 ? 8 : 24) : undefined}
                            settings={{
                                language: 'en',
                                isHighestLowestMarkerEnabled: false,
                                theme: isDarkMode ? 'dark' : 'light',
                            }}
                            requestAPI={requestAPI}
                            requestForget={() => undefined}
                            requestForgetStream={() => undefined}
                            requestSubscribe={requestSubscribe}
                            // The standalone app's top widget: the chart's
                            // own market browser.
                            topWidgets={() => <ChartTitle onChange={handleChartSymbolChange} />}
                            toolbarWidget={() => (
                                <ToolbarWidgets
                                    updateChartType={setChartType}
                                    updateGranularity={setGranularity}
                                    position='top'
                                    isDesktop={isDesktop}
                                />
                            )}
                        />
                    ) : (
                        <div className='dtl__live-chart-loading'>
                            {!symbol ? 'Select a market to load the live chart…' : 'Connecting to the official Deriv chart…'}
                        </div>
                    )}
                </div>
            </div>
        </CollapsibleCard>
    );
};

export default AccumulatorLiveChartCard;
