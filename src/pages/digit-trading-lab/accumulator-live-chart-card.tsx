// ═══════════════════════════════════════════════════════════════════
// Accumulators Live Chart card — official Deriv SmartCharts
// ═══════════════════════════════════════════════════════════════════
// The Accumulators card's dedicated live chart. Identical mounting
// rules to the other Trading Lab live charts (@deriv-com/derivatives-
// charts — the official Deriv chart, NOT TradingView), plus the three
// things that make an accumulator chart read like Deriv's own:
//
//   • LIVE BARRIERS ACCORDING TO THE PERCENTAGE GROWTH — the card
//     subscribes to the real ACCU proposal stream for the selected
//     market (the lab's own connection and app id) and renders the
//     upper/lower barrier pair on every tick. The barriers grow by the
//     selected growth rate after each tick exactly as the API computes
//     them, so the two lines visibly fan out as the growth compounds.
//     Like Deriv's own widget, the displayed barriers are the PREVIOUS
//     tick's pair (the current spot is judged against them) and turn
//     red the moment the spot touches or crosses either line.
//   • HISTORY COUNTS — a live tick counter (ticks observed on the
//     proposal stream out of the contract's maximum ticks) plus the
//     growth rate and the exact ± barrier distance in percent that the
//     API reports, so the user can read the contract's progress at a
//     glance before purchasing.
//   • LIVE CHART — the tick chart itself stays fully interactive
//     (chart type, granularity, studies, draw tools); the market can
//     only be changed from the lab's own Market Selection above.
//
// The subscription is rebuilt whenever the market, stake, growth rate
// or take-profit changes, and is fully released (listener + server
// forget) on collapse/unmount — no stream of any kind outlives the
// card. A closed or accumulator-less market simply shows the chart
// without barrier lines; purchases are guarded separately by the
// family availability check, never by this preview.
// ═══════════════════════════════════════════════════════════════════

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Text from '@/components/shared_ui/text';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import chart_api from '@/external/bot-skeleton/services/api/chart-api';
import { useStore } from '@/hooks/useStore';
import ToolbarWidgets from '@/pages/chart/toolbar-widgets';
import { SmartChart } from '@deriv-com/derivatives-charts';
import { useDevice } from '@deriv-com/ui';
import CollapsibleCard from './collapsible-card';
import { formatGrowthRateLabel } from './deriv-contract-catalog';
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

/** One ACCU proposal push, narrowed to the fields this card reads. */
type AccumulatorProposalMessage = {
    proposal?: {
        id?: string;
        ask_price?: number | string;
        payout?: number | string;
        spot?: number | string;
        spot_time?: number | string;
        date_start?: number | string;
        contract_details?: {
            high_barrier?: string | number;
            low_barrier?: string | number;
            maximum_payout?: number | string;
            maximum_ticks?: number | string;
            tick_size_barrier_percentage?: string | number;
        };
    };
    subscription?: { id?: string };
    msg_type?: string;
};

interface AccumulatorPreviewState {
    highBarrier: string;
    lowBarrier: string;
    hasCrossedBarrier: boolean;
    maximumTicks: number;
    barrierPercentage: string;
    payout: number | null;
    askPrice: number | null;
    ticksObserved: number;
}

const EMPTY_PREVIEW: AccumulatorPreviewState = {
    highBarrier: '',
    lowBarrier: '',
    hasCrossedBarrier: false,
    maximumTicks: 0,
    barrierPercentage: '',
    payout: null,
    askPrice: null,
    ticksObserved: 0,
};

// Deriv's own accumulator barrier colours — green while the spot is
// inside the growing pair, red the moment it touches or crosses either.
const BARRIER_COLOR_SAFE = '#008832';
const BARRIER_COLOR_CROSSED = '#cc2e3d';

const AccumulatorLiveChartCard: React.FC<AccumulatorLiveChartCardProps> = ({
    symbol,
    symbolDisplayName,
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
    const [preview, setPreview] = useState<AccumulatorPreviewState>(EMPTY_PREVIEW);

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
    // forgotten). Barriers follow the study-verified delayed-display
    // rule: the pair shown on the chart is the PREVIOUS tick's pair,
    // because the current spot is judged against those barriers.
    useEffect(() => {
        const api = api_base?.api;
        if (!apiReady || !api || !symbol || !Number.isFinite(stake) || stake <= 0
            || !Number.isFinite(growthRate) || growthRate <= 0) {
            setPreview(EMPTY_PREVIEW);
            return undefined;
        }
        let cancelled = false;
        let subscriptionId: string | null = null;
        let messageSubscription: { unsubscribe?: () => void } | null = null;
        let previousBarriers: { high: string; low: string } | null = null;
        let lastSpotTime: number | null = null;
        let ticksObserved = 0;

        setPreview(EMPTY_PREVIEW);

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

            // History count: one tick per distinct spot_time on the stream.
            const spotTime = Number(proposal.spot_time ?? proposal.date_start ?? 0);
            if (Number.isFinite(spotTime) && spotTime > 0 && spotTime !== lastSpotTime) {
                lastSpotTime = spotTime;
                ticksObserved += 1;
            }

            const maximumTicks = Number(details?.maximum_ticks);
            setPreview({
                highBarrier: displayedHigh,
                lowBarrier: displayedLow,
                hasCrossedBarrier,
                maximumTicks: Number.isFinite(maximumTicks) ? maximumTicks : 0,
                barrierPercentage: details?.tick_size_barrier_percentage !== undefined
                    ? `±${details.tick_size_barrier_percentage}%`
                    : '',
                payout: Number.isFinite(Number(proposal.payout)) ? Number(proposal.payout) : null,
                askPrice: Number.isFinite(Number(proposal.ask_price)) ? Number(proposal.ask_price) : null,
                ticksObserved,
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
                if (!cancelled) setPreview(EMPTY_PREVIEW);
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

    // The growing barrier pair — only rendered while the proposal
    // stream reports live barriers for the current parameters.
    const barrierLines = preview.highBarrier && preview.lowBarrier
        ? [{
            shade: 'BETWEEN',
            high: preview.highBarrier,
            low: preview.lowBarrier,
            relative: false,
            color: preview.hasCrossedBarrier ? BARRIER_COLOR_CROSSED : BARRIER_COLOR_SAFE,
        }]
        : [];

    return (
        <CollapsibleCard
            title='Accumulator Live Chart'
            subtitle={
                <>
                    <span>{contractLabel}</span>{' '}
                    {showDevBadge && <UnderDevelopmentBadge />} — live ticks, growing barriers and the tick counter
                </>
            }
            defaultOpen={false}
            persistenceKey='digit_trading_lab_live_chart_open.accumulators'
            className='dtl__section--live-chart'
        >
            <div className='dtl__live-chart'>
                <div className='dtl__live-chart-head'>
                    <div className='dtl__barrier-meta-row'>
                        <Text size='xxs' color='less-prominent'>Selected Market</Text>
                        <Text size='xxs' weight='bold'>
                            {symbol ? `${symbolDisplayName || symbol} (${symbol})` : '—'}
                        </Text>
                    </div>
                    <div className='dtl__barrier-meta-row'>
                        <Text size='xxs' color='less-prominent'>Growth Rate</Text>
                        <Text size='xxs' weight='bold'>
                            {Number.isFinite(growthRate) && growthRate > 0 ? `${formatGrowthRateLabel(growthRate)} / tick` : '—'}
                        </Text>
                    </div>
                </div>
                <div className='dtl__barrier-live-strip'>
                    <Text size='xxs' color='less-prominent'>Ticks</Text>
                    <Text size='xxs' weight='bold'>
                        {preview.maximumTicks > 0 ? `${preview.ticksObserved} / ${preview.maximumTicks}` : `${preview.ticksObserved}`}
                    </Text>
                    <Text size='xxs' color='less-prominent'>Barrier</Text>
                    <Text size='xxs' weight='bold' style={{ color: preview.hasCrossedBarrier ? BARRIER_COLOR_CROSSED : undefined }}>
                        {preview.barrierPercentage || '—'}
                    </Text>
                    <Text size='xxs' color='less-prominent'>Payout</Text>
                    <Text size='xxs' weight='bold'>
                        {preview.payout !== null ? `${preview.payout.toFixed(2)} ${currency}` : '—'}
                    </Text>
                </div>
                <div className='dtl__live-chart-frame' dir='ltr'>
                    {apiReady && symbol ? (
                        <SmartChart
                            id='dtl-accu-live-chart'
                            key={`dtl-accu-live-chart-${symbol}`}
                            barriers={barrierLines}
                            chartType={chartType}
                            granularity={granularity}
                            symbol={symbol}
                            isMobile={isMobile}
                            isLive
                            showLastDigitStats={false}
                            chartControlsWidgets={null}
                            enabledChartFooter={false}
                            enabledNavigationWidget={!isMobile}
                            // No in-chart market button — the market is
                            // selected from the lab's Market Selection above.
                            topWidgets={() => null}
                            leftMargin={80}
                            settings={{
                                assetInformation: false,
                                countdown: true,
                                isHighestLowestMarkerEnabled: false,
                                language: 'en',
                                position: 'bottom',
                                theme: isDarkMode ? 'dark' : 'light',
                            }}
                            requestAPI={requestAPI}
                            requestForget={() => undefined}
                            requestForgetStream={() => undefined}
                            requestSubscribe={requestSubscribe}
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
