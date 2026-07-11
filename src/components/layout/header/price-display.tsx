import { useEffect, useState, useRef, useCallback } from 'react';
import { observer } from 'mobx-react-lite';
import { useApiBase } from '@/hooks/useApiBase';
import { useStore } from '@/hooks/useStore';
import { api_base } from '@/external/bot-skeleton';
import price_display_api from '@/external/bot-skeleton/services/api/price-display-api';
import { TicksHistoryResponse, TicksStreamRequest } from '@deriv/api-types';
import RectangleSkeleton from '@/components/loader/rectangle-skeleton';
import { historyToTicks } from '@/external/bot-skeleton/utils/binary-utils';
import './price-display.scss';

type TSubscription = {
    [key: string]: null | {
        unsubscribe?: () => void;
    };
};

const subscriptions: TSubscription = {};

const PriceDisplay = observer(() => {
    const { isAuthorized } = useApiBase();
    const { chart_store } = useStore() ?? {};
    const [currentPrice, setCurrentPrice] = useState<number | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [formattedPrice, setFormattedPrice] = useState<string>('');
    const [animationKey, setAnimationKey] = useState(0);
    const [isTransitioning, setIsTransitioning] = useState(false);
    const [outgoingPrice, setOutgoingPrice] = useState<string>('');
    const chartSubscriptionIdRef = useRef<string | null>(null);
    const symbolRef = useRef<string | null>(null);
    const isLoadingRef = useRef<boolean>(false);
    const lastUpdateTimeRef = useRef<number>(0);
    const subscriptionCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const formattedPriceRef = useRef<string>('');
    // Tracks the symbol we're actively subscribing to — prevents stale ticks
    // from a dying old subscription from overwriting the new market's price.
    const activeSubscriptionSymbolRef = useRef<string | null>(null);

    // Get symbol from chart_store (already synced with workspace)
    const symbol = chart_store?.symbol;

    // Get decimal places for formatting from pip_size (like chart does)
    // Note: api_base.pip_sizes[symbol] already contains the decimal places number directly
    // (not the pip_size value itself, but the calculated decimal places)
    // Returns null if unavailable - no fallback for security (critical trading data)
    const getDecimalPlaces = (sym: string): number | null => {
        if (!sym || !api_base?.pip_sizes) return null;
        const decimal_places = (api_base.pip_sizes as Record<string, number>)[sym];
        if (decimal_places !== undefined) return decimal_places;

        const active_symbol = api_base.active_symbols?.find((item: any) => {
            const code = item.underlying_symbol || item.symbol;
            return code === sym;
        }) as any;
        const pip = active_symbol?.pip || active_symbol?.pip_size;
        if (!pip) return null;

        const exponential = Number(pip).toExponential();
        const exponent_match = exponential.match(/e-(\d+)$/);
        const precision = exponent_match ? Number(exponent_match[1]) : 0;
        return Number.isFinite(precision) ? precision : null;
    };

    // Format price exactly like chart - NO commas, full decimal
    // Returns null if decimal places unavailable - don't show price with wrong format
    const formatPrice = (price: number, sym: string): string | null => {
        const decimal_places = getDecimalPlaces(sym);
        if (decimal_places === null) return null; // Can't format without decimal places
        // Simple toFixed - NO comma formatting, full decimal
        return price.toFixed(decimal_places);
    };

    // Split price string to separate last digit (can be in decimal part)
    const splitPriceForAnimation = (priceStr: string): { before: string; last: string } => {
        // Find the last digit in the string (including decimal digits)
        for (let i = priceStr.length - 1; i >= 0; i--) {
            if (/\d/.test(priceStr[i])) {
                return {
                    before: priceStr.substring(0, i),
                    last: priceStr.substring(i),
                };
            }
        }
        // Fallback: return entire string as "before" and empty "last"
        return { before: priceStr, last: '' };
    };

    // Cleanup subscription - async to ensure cleanup completes before new subscription
    const requestForgetStream = useCallback(async (subscription_id: string | null) => {
        if (subscription_id && price_display_api?.api) {
            try {
                await price_display_api.api.forget(subscription_id);
            } catch (e) {
                // Ignore errors during cleanup - subscription might already be forgotten
            }
        }
    }, []);

    // Subscribe to ticks - create independent subscription (not reusing chart's)
    const requestSubscribe = useCallback(async (req: TicksStreamRequest, targetSymbol: string) => {
        // Ensure price_display_api is initialized
        if (!price_display_api?.api) {
            try {
                await price_display_api.init();
            } catch (e) {
                setIsLoading(false);
                isLoadingRef.current = false;
                return;
            }
        }

        try {
            // Cleanup previous subscription's local listener immediately (no network).
            // Fire-and-forget the WebSocket forget — do NOT await it.
            // Awaiting it added a full RTT before the new subscription could start,
            // causing the price tag to lag behind the bot during fast cycling.
            const oldSubscriptionId = chartSubscriptionIdRef.current;
            if (oldSubscriptionId) {
                if (subscriptions[oldSubscriptionId]) {
                    subscriptions[oldSubscriptionId]?.unsubscribe?.();
                    delete subscriptions[oldSubscriptionId];
                }
                // Fire-and-forget: old subscription stops on the server eventually.
                // activeSubscriptionSymbolRef guard below ensures stale ticks are rejected.
                requestForgetStream(oldSubscriptionId);
            }

            // Tag this subscription with the symbol it's for
            activeSubscriptionSymbolRef.current = targetSymbol;

            // Subscribe to new market immediately — no delay from old cleanup
            const history = await price_display_api.api.send(req);

            // If symbol changed again while we awaited, discard this response entirely
            if (activeSubscriptionSymbolRef.current !== targetSymbol) return;

            if (history?.subscription?.id) {
                chartSubscriptionIdRef.current = history.subscription.id;
            }

            // Handle initial history data
            if (history?.history) {
                const ticks = historyToTicks(history.history);
                if (ticks && ticks.length > 0) {
                    const lastTick = ticks[ticks.length - 1];
                    if (lastTick && lastTick.quote !== undefined) {
                        const price = Number(lastTick.quote);
                        if (!isNaN(price)) {
                            setCurrentPrice(price);
                            setIsLoading(false);
                            isLoadingRef.current = false;
                            lastUpdateTimeRef.current = Date.now();
                        }
                    }
                }
            }

            // Subscribe to real-time tick updates
            if (req.subscribe === 1 && price_display_api.api.onMessage && history?.subscription?.id) {
                subscriptions[history.subscription.id] = price_display_api.api
                    .onMessage()
                    ?.subscribe(({ data }: { data: TicksHistoryResponse }) => {
                        // Handle tick updates
                        if (data?.msg_type === 'tick' && data?.tick) {
                            const tick = data.tick as any;
                            // Only process ticks for the symbol we're ACTIVELY subscribed to.
                            // This prevents stale ticks from a dying old subscription
                            // (whose forget() is still in-flight) from overwriting the
                            // new market's price during cycle-through-markets.
                            if (
                                tick?.symbol === activeSubscriptionSymbolRef.current &&
                                tick?.quote !== undefined
                            ) {
                                const price = Number(tick.quote);
                                if (!isNaN(price)) {
                                    setCurrentPrice(price);
                                    setIsLoading(false);
                                    isLoadingRef.current = false;
                                    lastUpdateTimeRef.current = Date.now();
                                }
                            }
                        }
                    });
            }
        } catch (e: any) {
            // If symbol changed again while we awaited, ignore this error
            if (activeSubscriptionSymbolRef.current !== targetSymbol) return;

            // Handle market closed errors gracefully (like chart does)
            if (e?.error?.code === 'MarketIsClosed') {
                setIsLoading(false);
                setCurrentPrice(null);
                isLoadingRef.current = false;
                // Don't show skeleton - just hide completely
                return; // Exit early
            } else {
                // Just hide on error - don't show error message
                setIsLoading(false);
                setCurrentPrice(null);
                isLoadingRef.current = false;
            }
        }
    }, [requestForgetStream]);

    // Subscribe to ticks when symbol changes
    useEffect(() => {
        // Note: isBotRunning intentionally excluded — the price tag must keep its
        // tick subscription alive during bot execution. It uses its own independent
        // WebSocket (price_display_api), separate from the trade engine's api_base.
        if (!isAuthorized || !symbol) {
            setCurrentPrice(null);
            setIsLoading(false);
            requestForgetStream(chartSubscriptionIdRef.current);
            chartSubscriptionIdRef.current = null;
            symbolRef.current = null;
            activeSubscriptionSymbolRef.current = null;
            // Clear subscription check interval
            if (subscriptionCheckIntervalRef.current) {
                clearInterval(subscriptionCheckIntervalRef.current);
                subscriptionCheckIntervalRef.current = null;
            }
            return;
        }

        // Only subscribe if symbol actually changed
        if (symbolRef.current === symbol && chartSubscriptionIdRef.current) {
            // Symbol hasn't changed, but check if subscription is still alive
            // This handles the case where chart.forgetAll('ticks') killed our subscription
            return;
        }

        // Market cycling: snapshot the old formatted price for crossfade.
        // Use the ref — state is stale inside this effect's closure.
        const cycling = symbolRef.current !== null && symbolRef.current !== symbol;
        if (cycling && formattedPriceRef.current) {
            setOutgoingPrice(formattedPriceRef.current);
            setIsTransitioning(true);
            // Do NOT null currentPrice — keep it visible during the transition gap.
            // The crossfade UI renders outgoingPrice (old) until new price arrives.
        }

        symbolRef.current = symbol;
        // During cycling, skip isLoading so no skeleton appears.
        // currentPrice still holds the old value, but the transition UI
        // uses outgoingPrice for display, so this is safe.
        setIsLoading(!cycling);
        isLoadingRef.current = !cycling;
        lastUpdateTimeRef.current = Date.now();

        // Request ticks subscription - exactly like chart component
        const request = {
            ticks_history: symbol,
            subscribe: 1,
            end: 'latest',
            count: 1,
            style: 'ticks',
        } as unknown as TicksStreamRequest;

        requestSubscribe(request, symbol);

        // Set up interval to check if subscription is still alive
        // If chart.forgetAll('ticks') was called, we need to resubscribe
        if (subscriptionCheckIntervalRef.current) {
            clearInterval(subscriptionCheckIntervalRef.current);
        }
        subscriptionCheckIntervalRef.current = setInterval(() => {
            // Check if we haven't received updates in 20 seconds and we have an active subscription.
            // Keep this conservative so the header never competes with active bot streams.
            const timeSinceLastUpdate = Date.now() - lastUpdateTimeRef.current;
            if (
                chartSubscriptionIdRef.current &&
                symbolRef.current === symbol &&
                timeSinceLastUpdate > 20000 &&
                lastUpdateTimeRef.current > 0
            ) {
                // Subscription appears dead, resubscribe
                const resubRequest = {
                    ticks_history: symbol,
                    subscribe: 1,
                    end: 'latest',
                    count: 1,
                    style: 'ticks',
                } as unknown as TicksStreamRequest;
                requestSubscribe(resubRequest, symbol);
            }
        }, 15000); // Check every 15 seconds

        // Cleanup on unmount or symbol change
        return () => {
            if (subscriptionCheckIntervalRef.current) {
                clearInterval(subscriptionCheckIntervalRef.current);
                subscriptionCheckIntervalRef.current = null;
            }
            const currentSubscriptionId = chartSubscriptionIdRef.current;
            // Clean up navbar's own subscription only
            if (currentSubscriptionId) {
                requestForgetStream(currentSubscriptionId);
                // Clean up message subscriptions
                if (subscriptions[currentSubscriptionId]) {
                    subscriptions[currentSubscriptionId]?.unsubscribe?.();
                    delete subscriptions[currentSubscriptionId];
                }
            }
            chartSubscriptionIdRef.current = null;
        };
    }, [isAuthorized, symbol, requestForgetStream, requestSubscribe]);

    // Format price when it updates
    useEffect(() => {
        if (currentPrice !== null && symbol) {
            const formatted = formatPrice(currentPrice, symbol);
            if (formatted !== null) {
                setFormattedPrice(formatted);
                formattedPriceRef.current = formatted;
                // Trigger animation by updating key
                setAnimationKey(prev => prev + 1);
            } else {
                // Can't format price - hide it (decimal places unavailable)
                setCurrentPrice(null);
                setFormattedPrice('');
                formattedPriceRef.current = '';
            }
        }
    }, [currentPrice, symbol]);

    // Clear transition state only when the new market's price is ready.
    // This is decoupled from the price-format effect to avoid the race where
    // a stale old-subscription tick clears the transition prematurely.
    useEffect(() => {
        if (isTransitioning && formattedPrice && currentPrice !== null && symbol) {
            // Only clear if the formatted price matches the current active symbol
            // (i.e. this is the NEW market's price, not a late tick from the old one)
            if (symbolRef.current === symbol) {
                setIsTransitioning(false);
                setOutgoingPrice('');
            }
        }
    }, [isTransitioning, formattedPrice, currentPrice, symbol]);

    // Don't render if not logged in or no symbol
    // Note: isBotRunning intentionally excluded — price tag must remain visible
    // during bot execution. It uses its own independent WebSocket (price_display_api)
    // so it cannot interfere with the trade engine.
    if (!isAuthorized || !symbol) {
        return null;
    }

    // Don't render if decimal places unavailable (security - can't show price with wrong format)
    if (getDecimalPlaces(symbol) === null) {
        return null;
    }

    // ── Market cycling crossfade ──
    // Old price fades out while new price fades in, stacked in the same space.
    // The tag is NEVER blank during a market switch.
    if (isTransitioning && outgoingPrice) {
        const { before: outBefore, last: outLast } = splitPriceForAnimation(outgoingPrice);
        // New price is already available — render crossfade: both visible, opposite opacity
        if (formattedPrice && currentPrice !== null) {
            const { before: inBefore, last: inLast } = splitPriceForAnimation(formattedPrice);
            return (
                <div className='price-display price-display--cycling'>
                    <span className='price-display__price price-display__price--outgoing'>
                        {outBefore}
                        <span className='price-display__last-digit'>{outLast}</span>
                    </span>
                    <span className='price-display__price price-display__price--incoming'>
                        {inBefore}
                        <span className='price-display__last-digit' key={`digit-${animationKey}`}>{inLast}</span>
                    </span>
                </div>
            );
        }
        // New price not yet arrived — show only outgoing (still visible, never blank)
        return (
            <div className='price-display price-display--cycling'>
                <span className='price-display__price'>
                    {outBefore}
                    <span className='price-display__last-digit'>{outLast}</span>
                </span>
            </div>
        );
    }

    // Show skeleton loader while loading (not during cycling)
    if (isLoading || currentPrice === null || formattedPrice === '') {
        return (
            <div className='price-display'>
                <RectangleSkeleton width='80px' height='20px' />
            </div>
        );
    }

    // Split price into parts for last digit animation
    const { before, last } = splitPriceForAnimation(formattedPrice);

    return (
        <div className='price-display'>
            <span className='price-display__price'>
                {before}
                <span className='price-display__last-digit' key={`digit-${animationKey}`}>
                    {last}
                </span>
            </span>
        </div>
    );
});

export default PriceDisplay;
