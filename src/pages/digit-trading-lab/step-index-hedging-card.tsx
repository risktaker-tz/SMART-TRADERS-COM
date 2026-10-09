// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — STEP INDEX HEDGING AUTOMATION CARD
//
// An independent, standalone card in the Rise/Fall contract view (placed
// by default directly below the existing "Hedging (Rise + Fall)" card).
// It monitors the user-selected STEP INDEX markets using the Rise/Fall
// CONFIRMATION histogram as its signal source and executes through the
// EXISTING Trading Lab pipeline (startTrading → fireTrade) — never
// through a new connection, purchase path or money-management change.
//
// Monitoring model (mirrors the lab's other auto market monitors):
//   • every selected market is monitored INDEPENDENTLY — its own quote
//     buffer, its own signal state machine, its own tick subscription on
//     the SHARED api_base WebSocket (multiple tick subscriptions on one
//     connection — no extra sockets, no tick rate-limit pressure);
//   • a market that has been sampled and found UNQUALIFIED is
//     unsubscribed (its live ticks released) and re-sampled on the
//     configurable re-scan cadence, so live subscriptions concentrate on
//     the qualified market(s);
//   • the market currently selected in the lab is NEVER unsubscribed —
//     if no market qualifies, the user's step index stays selected until
//     it qualifies, or the next available qualified market is armed for
//     execution the moment its conditions are met;
//   • markets are ranked by qualifying percentage, highest first, always
//     from actual live data.
//
// Signal semantics (see step-index-hedging-engine.ts): threshold reach
// (default 70%) → wait for exactly ONE subsequent downward movement of
// that same qualifying percentage (keep waiting while it keeps
// increasing) → moving-average trend filter (default 5-minute candles,
// bullish or bearish — configurable or disable-able) → arm. With AUTO
// EXECUTE on, the armed signal executes WITHOUT the Start button: the
// bridge starts the run if needed and the existing execution gate admits
// exactly one purchase per qualifying event.
//
// The card is collapsed by default, the master toggle is DISABLED by
// default, and settings persist through the lab's existing per-contract
// config persistence. The confirmation window follows EXACTLY whatever
// the user configured for the Rise/Fall Histogram card's CONFIRMATION
// section (same preference storage) — or that section's admin default
// when left on DEFAULT. Nothing else in the lab is touched.
// ═══════════════════════════════════════════════════════════════════════
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';
import Text from '@/components/shared_ui/text';
import ToggleSwitch from '@/components/shared_ui/toggle-switch/toggle-switch';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { useTradingLabHistogramDefaults } from '@/utils/trading-lab-histogram-defaults';
import CollapsibleCard from './collapsible-card';
import {
    CONFIRMATION_HISTORY_MIN,
    resolveHistogramDefaultWindow,
    type THistogramDefaultWindowResolution,
    toConfirmationStorageKey,
    useHistogramWindowPreference,
} from './distribution-histogram-card';
// Shared form fields — the exact same styling/hint conventions as every
// other Trading Lab card.
import { DropdownField, NumberField } from './form-fields';
import {
    advanceStepIndexMarketSignal,
    computeRiseFallPercentages,
    createStepIndexMarketRuntime,
    describeStepIndexHedgingSettings,
    evaluateStepIndexTrend,
    isStepIndexActiveSymbol,
    isStepIndexMarketOpen,
    rankStepIndexMarkets,
    resetStepIndexMarketRuntime,
    resolveQualifyingObservation,
    STEP_INDEX_HEDGING_MA_PERIOD_MAX,
    STEP_INDEX_HEDGING_MA_PERIOD_MIN,
    STEP_INDEX_HEDGING_RESCAN_MAX,
    STEP_INDEX_HEDGING_RESCAN_MIN,
    STEP_INDEX_HEDGING_THRESHOLD_MAX,
    STEP_INDEX_HEDGING_THRESHOLD_MIN,
    STEP_INDEX_TREND_TIMEFRAME_OPTIONS,
    stepIndexTrendAllows,
    stepIndexTrendCandleCount,
    type TStepIndexHedgingSettings,
    type TStepIndexMarketRow,
    type TStepIndexSide,
} from './step-index-hedging-engine';
import { type CandleData, fetchCandlesForScanner, TIMEFRAME_GRANULARITIES } from './trend-scanner-utils';

// ─── Runtime bridge (provided by DigitTradingLabInner) ──────────────────
export type TStepIndexHedgingSignal = {
    symbol: string;
    displayName: string;
    side: TStepIndexSide;
    /** Qualifying percentage at arm time. */
    percent: number;
    /** Unique per qualifying event — the execution dedupe key. */
    signalKey: string;
    qualifiedAtMs: number;
};

export type TStepIndexHedgingBridge = {
    /** Latch a fresh qualifying signal for gated execution (starts the
     * Rise/Fall run when needed — no Start button required). */
    armSignal: (signal: TStepIndexHedgingSignal) => void;
};

export const StepIndexHedgingBridgeContext = React.createContext<TStepIndexHedgingBridge | null>(null);

// The Rise/Fall Histogram card's confirmation-window preference — SHARED
// with that card via the same storage key, so the automation always
// analyses exactly the confirmation histogram the user sees (their own
// configured window, or the section's admin default).
const RF_HISTOGRAM_PERSISTENCE_KEY = 'digit_trading_lab_histogram_open.rise_fall';

// ─── Monitoring constants ───────────────────────────────────────────────
const SAMPLE_BATCH_CONCURRENCY = 4; // markets subscribed per batch (same as the other scanners)
const TICK_HISTORY_FETCH_MAX = 5000; // Deriv's per-request tick history cap
const UNSUBSCRIBE_DWELL_MS = 20000; // grace window before an unqualified market is unsubscribed
const PUBLISH_THROTTLE_MS = 250; // ranked-list UI refresh cadence
const DISCOVERY_REFRESH_MS = 60000; // step index market list refresh cadence

type TMarketMonitorState = {
    symbol: string;
    displayName: string;
    quotes: number[];
    runtime: ReturnType<typeof createStepIndexMarketRuntime>;
    trendState: ReturnType<typeof evaluateStepIndexTrend>['state'];
    trendCandleKey: string;
    trendCandles: CandleData[];
    trendNextRefreshEpoch: number;
    trendFetchInFlight: boolean;
    sampleReady: boolean;
    subscribed: boolean;
    subscribedAtEpochMs: number;
    subscriptionId: string | null;
    messageSubscription: { unsubscribe?: () => void } | null;
    lastArmedAt: number | null;
    lastArmedLabel: string | null;
};

const discoverStepIndexMarkets = async (): Promise<{ symbol: string; displayName: string }[]> => {
    let activeSymbols = (api_base?.active_symbols ?? []) as Record<string, unknown>[];
    if ((!activeSymbols || !activeSymbols.length) && api_base?.api) {
        try {
            const response: any = await api_base.api.send({ active_symbols: 'brief' });
            activeSymbols = response?.active_symbols ?? [];
        } catch {
            /* discovery retries on the next cadence */
        }
    }
    return (activeSymbols || [])
        .filter(entry => isStepIndexMarketOpen(entry) && isStepIndexActiveSymbol(entry))
        .map(entry => ({
            symbol: String(entry.symbol ?? entry.underlying_symbol ?? ''),
            displayName: String(entry.display_name ?? entry.symbol ?? ''),
        }))
        .filter(entry => entry.symbol !== '');
};

const statusLabelFor = (row: TStepIndexMarketRow): string =>
    row.qualification === 'ready'
        ? 'READY'
        : row.qualification === 'threshold'
          ? 'THRESHOLD'
          : row.percent !== null
            ? 'WATCHING'
            : 'SAMPLING';

const trendLabelFor = (state: string): string =>
    state === 'bullish'
        ? 'Bullish MA'
        : state === 'bearish'
          ? 'Bearish MA'
          : state === 'neutral'
            ? 'No clear MA'
            : 'MA —';

// ─── The card ───────────────────────────────────────────────────────────
type TStepIndexHedgingCardProps = {
    settings: TStepIndexHedgingSettings;
    onSettingsChange: (patch: Partial<TStepIndexHedgingSettings>) => void;
    /** The lab's currently selected market — never unsubscribed by the
     * monitor ("keep that specific step index selected until it
     * qualifies"). */
    selectedMarketSymbol: string;
    /** Whether a Rise/Fall run is currently active (status display). */
    runActive: boolean;
};

export const StepIndexHedgingAutomationCard = ({
    settings,
    onSettingsChange,
    selectedMarketSymbol,
    runActive,
}: TStepIndexHedgingCardProps) => {
    const bridge = useContext(StepIndexHedgingBridgeContext);
    const { status: defaultsStatus, getValue } = useTradingLabHistogramDefaults();

    // SHARED confirmation window preference — the exact same storage key
    // the Rise/Fall Histogram card's CONFIRMATION section uses. Editing it
    // here updates that card and vice versa; the automation never analyses
    // a different window than the one displayed.
    const {
        preference: windowPreference,
        setMode: setWindowMode,
        setCustomTicks: setWindowCustomTicks,
    } = useHistogramWindowPreference(toConfirmationStorageKey(RF_HISTOGRAM_PERSISTENCE_KEY), CONFIRMATION_HISTORY_MIN);
    const confirmationResolution: THistogramDefaultWindowResolution =
        windowPreference.mode === 'custom'
            ? windowPreference.ticks !== undefined
                ? { kind: 'window', window: windowPreference.ticks }
                : { kind: 'unavailable' }
            : resolveHistogramDefaultWindow(getValue('riseFallConfirmation'), defaultsStatus);
    const confirmationWindow = confirmationResolution.kind === 'window' ? confirmationResolution.window : null;

    const [discovered, setDiscovered] = useState<{ symbol: string; displayName: string }[]>([]);
    const [rows, setRows] = useState<TStepIndexMarketRow[]>([]);
    const [statusText, setStatusText] = useState('OFF');

    // Latest settings for per-tick reads (no monitor restart on threshold/
    // mode/side/trend edits — the monitor lifecycle only depends on the
    // master toggle, the selected market set and the window).
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const windowRef = useRef<number | null>(confirmationWindow);
    windowRef.current = confirmationWindow;
    const bridgeRef = useRef(bridge);
    bridgeRef.current = bridge;
    const selectedSymbolRef = useRef(selectedMarketSymbol);
    selectedSymbolRef.current = selectedMarketSymbol;

    const monitorSettingsKey = `${settings.trendEnabled}|${settings.trendTimeframe}|${settings.trendMaPeriod}`;
    const monitorSettingsKeyRef = useRef(monitorSettingsKey);
    monitorSettingsKeyRef.current = monitorSettingsKey;

    // ── Discovery ──
    useEffect(() => {
        if (!settings.enabled) {
            setDiscovered([]);
            return;
        }
        let active = true;
        const discover = () => {
            discoverStepIndexMarkets()
                .then(markets => {
                    if (active) setDiscovered(markets);
                })
                .catch(() => {
                    /* retry on the next cadence */
                });
        };
        discover();
        const interval = setInterval(discover, DISCOVERY_REFRESH_MS);
        return () => {
            active = false;
            clearInterval(interval);
        };
    }, [settings.enabled]);

    const discoveredKey = useMemo(
        () =>
            discovered
                .map(entry => entry.symbol)
                .sort()
                .join('|'),
        [discovered]
    );
    const selectedSymbolsKey = useMemo(
        () =>
            discovered
                .filter(entry => settings.markets[entry.symbol] !== false)
                .map(entry => entry.symbol)
                .sort()
                .join('|'),
        [discovered, settings.markets]
    );

    // Discovered markets snapshot for the monitor start (displayName lookup).
    const discoveredInfoRef = useRef<{ symbol: string; displayName: string }[]>([]);
    discoveredInfoRef.current = discovered;

    const windowReady = confirmationWindow !== null;
    const bridgeReady = bridge !== null;

    // ── Market monitor lifecycle ──
    useEffect(() => {
        const currentSettings = settingsRef.current;
        const windowTicks = windowRef.current;
        if (!currentSettings.enabled || !bridgeRef.current || windowTicks === null || !selectedSymbolsKey) {
            setRows([]);
            setStatusText(
                currentSettings.enabled
                    ? windowTicks === null
                        ? 'Waiting for the confirmation window configuration…'
                        : !discoveredKey
                          ? 'Discovering step index markets…'
                          : 'Select at least one step index market.'
                    : 'OFF'
            );
            return;
        }

        let active = true;
        const states = new Map<string, TMarketMonitorState>();
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const symbols = selectedSymbolsKey.split('|');

        const buildRow = (state: TMarketMonitorState): TStepIndexMarketRow => {
            const histogram = computeRiseFallPercentages(state.quotes, windowTicks);
            const rowSettings = settingsRef.current;
            const histogramSettings = { executionMode: rowSettings.executionMode, side: rowSettings.side };
            const qualifying = histogram ? resolveQualifyingObservation(histogram, histogramSettings) : null;
            const trendPassed = stepIndexTrendAllows(rowSettings, state.trendState);
            return {
                symbol: state.symbol,
                displayName: state.displayName,
                percent: qualifying?.percent ?? null,
                side: qualifying?.side ?? null,
                phase: state.runtime.phase,
                trendState: state.trendState,
                trendPassed,
                qualification: state.runtime.signaled
                    ? 'ready'
                    : state.runtime.phase === 'threshold_reached' && state.runtime.declineSeen && trendPassed
                      ? 'ready'
                      : state.runtime.phase === 'threshold_reached'
                        ? 'threshold'
                        : 'none',
                sampleSize: histogram?.sampleSize ?? 0,
                subscribed: state.subscribed,
                lastArmedAt: state.lastArmedAt,
            };
        };

        const schedulePublish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                setRows(rankStepIndexMarkets(Array.from(states.values()).map(buildRow)));
            }, PUBLISH_THROTTLE_MS);
        };

        const evaluateMarket = (state: TMarketMonitorState) => {
            if (!active) return;
            const rowSettings = settingsRef.current;
            const windowTicksNow = windowRef.current;
            if (windowTicksNow === null) return;

            // Trend candle refresh (boundary-cadenced, settings-aware).
            const trendKey = `${rowSettings.trendTimeframe}:${rowSettings.trendMaPeriod}`;
            if (rowSettings.trendEnabled) {
                const granularity = TIMEFRAME_GRANULARITIES[rowSettings.trendTimeframe];
                const nowEpoch = Math.floor(Date.now() / 1000);
                const needsRefresh =
                    state.trendCandleKey !== trendKey ||
                    !state.trendCandles.length ||
                    nowEpoch >= state.trendNextRefreshEpoch;
                if (needsRefresh && !state.trendFetchInFlight && api_base?.api) {
                    state.trendFetchInFlight = true;
                    state.trendCandleKey = trendKey;
                    void (async () => {
                        try {
                            const candles = await fetchCandlesForScanner(
                                api_base.api,
                                state.symbol,
                                granularity,
                                stepIndexTrendCandleCount(rowSettings.trendMaPeriod)
                            );
                            if (!active) return;
                            if (candles.length) {
                                state.trendCandles = candles;
                                state.trendState = evaluateStepIndexTrend(candles, rowSettings.trendMaPeriod).state;
                                state.trendNextRefreshEpoch =
                                    Math.floor(nowEpoch / granularity) * granularity + granularity;
                            } else {
                                state.trendNextRefreshEpoch = nowEpoch + 30;
                            }
                        } catch {
                            state.trendNextRefreshEpoch = Math.floor(Date.now() / 1000) + 30;
                        } finally {
                            state.trendFetchInFlight = false;
                        }
                    })();
                }
            } else if (state.trendState !== 'unknown') {
                state.trendState = 'unknown';
            }

            // Signal machine (pure engine) — threshold → one decline → trend → arm.
            const histogram = computeRiseFallPercentages(state.quotes, windowTicksNow);
            const trendPassed = stepIndexTrendAllows(rowSettings, state.trendState);
            const evaluation = advanceStepIndexMarketSignal(state.runtime, histogram, rowSettings, trendPassed);
            state.runtime = evaluation.runtime;

            if (evaluation.armed && bridgeRef.current && evaluation.side && evaluation.percent !== null) {
                const signal = {
                    symbol: state.symbol,
                    displayName: state.displayName,
                    side: evaluation.side,
                    percent: evaluation.percent,
                    signalKey: `step_index_hedging:${state.symbol}:${Date.now()}`,
                    qualifiedAtMs: Date.now(),
                };
                state.lastArmedAt = signal.qualifiedAtMs;
                state.lastArmedLabel = `${evaluation.side === 'fall' ? 'FALL' : 'RISE'} ${evaluation.percent.toFixed(1)}%`;
                if (rowSettings.autoExecute) {
                    bridgeRef.current.armSignal(signal);
                    // One execution per qualifying event — the next one needs a
                    // fresh threshold → one-decline sequence.
                    state.runtime = resetStepIndexMarketRuntime();
                }
            }
            schedulePublish();
        };

        const appendQuote = (state: TMarketMonitorState, quote: number) => {
            state.quotes.push(quote);
            const needed = Math.min(TICK_HISTORY_FETCH_MAX, (windowRef.current ?? 0) + 1);
            if (needed > 0 && state.quotes.length > needed) {
                state.quotes.splice(0, state.quotes.length - needed);
            }
        };

        const unsubscribeMarket = (state: TMarketMonitorState) => {
            if (!state.subscribed && !state.messageSubscription && !state.subscriptionId) return;
            state.messageSubscription?.unsubscribe?.();
            state.messageSubscription = null;
            if (state.subscriptionId && api_base?.api) {
                try {
                    api_base.api.send({ forget: state.subscriptionId });
                } catch {
                    /* best-effort */
                }
            }
            state.subscriptionId = null;
            state.subscribed = false;
        };

        const subscribeMarket = async (symbol: string, displayName: string) => {
            if (!active || !api_base?.api) return;
            const existing = states.get(symbol);
            if (existing?.subscribed) return;
            const state: TMarketMonitorState = existing ?? {
                symbol,
                displayName,
                quotes: [],
                runtime: createStepIndexMarketRuntime(),
                trendState: 'unknown',
                trendCandleKey: '',
                trendCandles: [],
                trendNextRefreshEpoch: 0,
                trendFetchInFlight: false,
                sampleReady: false,
                subscribed: false,
                subscribedAtEpochMs: Date.now(),
                subscriptionId: null,
                messageSubscription: null,
                lastArmedAt: null,
                lastArmedLabel: null,
            };
            states.set(symbol, state);
            state.displayName = displayName;

            try {
                const windowTicksNow = windowRef.current;
                if (windowTicksNow === null) return;
                // Step 1: tick history seed for the configured confirmation window
                // (small request — no rate pressure; live ticks fill the rest).
                const historyResponse: any = await api_base.api.send({
                    ticks_history: symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: Math.min(TICK_HISTORY_FETCH_MAX, windowTicksNow + 1),
                    adjust_start_time: 1,
                });
                if (!active) return;
                if (historyResponse?.error) return;
                const prices: number[] = (historyResponse?.history?.prices ?? []).map((price: unknown) =>
                    Number(price)
                );
                state.quotes = prices.filter(price => Number.isFinite(price));
                state.sampleReady = true;

                // Step 2: live tick subscription on the shared WebSocket.
                const subscriptionResponse: any = await api_base.api.send({ ticks: symbol, subscribe: 1 });
                const subscriptionId: string | null = subscriptionResponse?.subscription?.id ?? null;
                if (!active || subscriptionResponse?.error) {
                    if (subscriptionId && api_base?.api) {
                        try {
                            api_base.api.send({ forget: subscriptionId });
                        } catch {
                            /* best-effort */
                        }
                    }
                    return;
                }
                state.subscriptionId = subscriptionId;
                state.subscribed = true;
                state.subscribedAtEpochMs = Date.now();

                if (subscriptionResponse?.tick?.quote !== undefined) {
                    appendQuote(state, Number(subscriptionResponse.tick.quote));
                }

                state.messageSubscription =
                    api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                        if (!active) return;
                        if (data?.msg_type !== 'tick' || data?.tick?.symbol !== state.symbol) return;
                        if (state.subscriptionId && data?.subscription?.id !== state.subscriptionId) return;
                        const quote = Number(data.tick?.quote);
                        if (!Number.isFinite(quote)) return;
                        appendQuote(state, quote);
                        evaluateMarket(state);
                    }) ?? null;

                evaluateMarket(state);
            } catch {
                // One unavailable market must never stop the other monitors.
            }
        };

        // Initial sampling — all selected markets, batched (same discipline
        // as the lab's other scanners; one shared WebSocket, no new sockets).
        const startMonitoring = async () => {
            const marketInfo = new Map(discoveredInfoRef.current.map(entry => [entry.symbol, entry.displayName]));
            for (let index = 0; index < symbols.length && active; index += SAMPLE_BATCH_CONCURRENCY) {
                await Promise.all(
                    symbols
                        .slice(index, index + SAMPLE_BATCH_CONCURRENCY)
                        .map(symbol => subscribeMarket(symbol, marketInfo.get(symbol) || symbol))
                );
            }
            schedulePublish();
        };

        // Housekeeping loop — the subscription discipline:
        //   • unqualified markets are unsubscribed after the dwell window;
        //   • the chart-selected market is NEVER unsubscribed;
        //   • threshold-tracking (qualified) markets keep their subscription;
        //   • unsubscribed markets are re-sampled on the re-scan cadence.
        const housekeepingInterval = setInterval(() => {
            if (!active) return;
            const now = Date.now();
            const rowSettings = settingsRef.current;
            states.forEach(state => {
                if (!state.subscribed) return;
                if (state.symbol === selectedSymbolRef.current) return; // keep the user's market
                if (state.runtime.phase === 'threshold_reached') return; // qualified — keep tracking
                if (now - state.subscribedAtEpochMs < UNSUBSCRIBE_DWELL_MS) return;
                unsubscribeMarket(state);
                schedulePublish();
            });
            if (rowSettings.enabled) {
                states.forEach(state => {
                    if (state.subscribed) return;
                    if (now - state.subscribedAtEpochMs < rowSettings.rescanSeconds * 1000) return;
                    state.subscribedAtEpochMs = now; // re-scan throttling per market
                    void subscribeMarket(state.symbol, state.displayName);
                });
            }
        }, 1000);

        void startMonitoring();

        return () => {
            active = false;
            if (publishTimer) {
                clearTimeout(publishTimer);
                publishTimer = null;
            }
            clearInterval(housekeepingInterval);
            states.forEach(state => {
                state.messageSubscription?.unsubscribe?.();
                state.messageSubscription = null;
                if (state.subscriptionId && api_base?.api) {
                    try {
                        api_base.api.send({ forget: state.subscriptionId });
                    } catch {
                        /* best-effort */
                    }
                }
                state.subscriptionId = null;
                state.subscribed = false;
                state.quotes = [];
            });
            states.clear();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settings.enabled, selectedSymbolsKey, discoveredKey, windowReady, bridgeReady]);

    // Status line.
    useEffect(() => {
        if (!settings.enabled) {
            setStatusText('OFF');
            return;
        }
        const readyCount = rows.filter(row => row.qualification === 'ready').length;
        const thresholdCount = rows.filter(row => row.qualification === 'threshold').length;
        const liveCount = rows.filter(row => row.subscribed).length;
        setStatusText(
            `MONITORING · ${liveCount} live · ${thresholdCount} at threshold · ${readyCount} ready` +
                (runActive ? ' · run active' : '')
        );
    }, [rows, settings.enabled, runActive]);

    // ── Settings helpers ──
    const patchMarkets = (symbol: string, monitored: boolean) => {
        onSettingsChange({ markets: { ...settings.markets, [symbol]: monitored } });
    };
    const selectAllMarkets = (monitored: boolean) => {
        const next: Record<string, boolean> = { ...settings.markets };
        discovered.forEach(entry => {
            next[entry.symbol] = monitored;
        });
        onSettingsChange({ markets: next });
    };

    const selectedCount = discovered.filter(entry => settings.markets[entry.symbol] !== false).length;
    const topRow = rows[0] ?? null;
    const subtitle = !settings.enabled
        ? 'OFF — enable to monitor step index markets'
        : topRow
          ? `${statusText} · Top: ${topRow.displayName} ${topRow.percent !== null ? `${topRow.percent.toFixed(1)}%` : '…'}`
          : statusText;

    const windowStatusLabel =
        confirmationResolution.kind === 'window'
            ? windowPreference.mode === 'custom'
                ? `Confirmation window: your configured ${confirmationWindow} ticks`
                : 'Confirmation window: DEFAULT (the configured source)'
            : confirmationResolution.kind === 'loading'
              ? 'Confirmation window: loading configuration…'
              : 'Confirmation window: configuration unavailable';

    return (
        <CollapsibleCard
            title='Step Index Hedging Automation'
            subtitle={subtitle}
            defaultOpen={false}
            persistenceKey='digit_trading_lab_step_index_hedging_open'
        >
            <div className='dtl__mm-body'>
                {/* Master toggle — DISABLED by default; monitoring (and any
                    execution) only ever starts from here. */}
                <div className='dtl__mm-reset-heading'>
                    <div>
                        <Text size='xs' color='prominent'>
                            Enable Automation
                        </Text>
                        <Text size='xxs' color='less-prominent'>
                            Off by default. When enabled, the bot watches your selected step index markets on the
                            Rise/Fall confirmation histogram, ranks them by qualifying percentage, and can start trading
                            by itself when a market fully qualifies — no Start button needed.
                        </Text>
                    </div>
                    <ToggleSwitch
                        id='dtl-step-hedging-enabled'
                        name='Step Index Hedging Automation'
                        is_enabled={settings.enabled}
                        handleToggle={() => onSettingsChange({ enabled: !settings.enabled })}
                    />
                </div>

                {settings.enabled && (
                    <>
                        <div className='dtl__mm-row'>
                            <DropdownField
                                label='Execution Mode'
                                hint='Hedging buys BOTH sides (Rise + Fall) with per-leg money management. One-sided buys only the chosen direction.'
                                value={settings.executionMode}
                                options={[
                                    { value: 'hedging', label: 'Hedging (Rise + Fall)' },
                                    { value: 'one_sided', label: 'One-sided (chosen direction)' },
                                ]}
                                onChange={value =>
                                    onSettingsChange({ executionMode: value === 'one_sided' ? 'one_sided' : 'hedging' })
                                }
                            />
                            {settings.executionMode === 'one_sided' && (
                                <DropdownField
                                    label='Trade Direction'
                                    hint='The chosen side must reach the threshold before this direction is purchased.'
                                    value={settings.side}
                                    options={[
                                        { value: 'rise', label: 'Rise' },
                                        { value: 'fall', label: 'Fall' },
                                    ]}
                                    onChange={value => onSettingsChange({ side: value === 'fall' ? 'fall' : 'rise' })}
                                />
                            )}
                            <NumberField
                                label='Threshold %'
                                hint='Qualifies when the confirmation-histogram percentage reaches this level. Default 70 (editable 50–100).'
                                value={settings.thresholdPercent}
                                onChange={value =>
                                    onSettingsChange({
                                        thresholdPercent:
                                            Math.round(
                                                Math.min(
                                                    STEP_INDEX_HEDGING_THRESHOLD_MAX,
                                                    Math.max(STEP_INDEX_HEDGING_THRESHOLD_MIN, value)
                                                ) * 10
                                            ) / 10,
                                    })
                                }
                                min={STEP_INDEX_HEDGING_THRESHOLD_MIN}
                                max={STEP_INDEX_HEDGING_THRESHOLD_MAX}
                                step={0.5}
                                suffix='%'
                            />
                        </div>

                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <Text size='xs' color='prominent'>
                                    Wait for one decline
                                </Text>
                                <Text size='xxs' color='less-prominent'>
                                    Built in: when a market reaches the threshold, the bot does NOT trade immediately.
                                    It waits for exactly ONE downward movement of that same percentage — if the
                                    percentage keeps increasing it keeps waiting, then executes on the first decline.
                                </Text>
                            </div>
                        </div>

                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <Text size='xs' color='prominent'>
                                    Trend filter
                                </Text>
                                <Text size='xxs' color='less-prominent'>
                                    Final condition: the market must be in a clear uptrend (bullish moving average) or
                                    downtrend (bearish moving average). Default 5-minute candles; the timeframe,
                                    direction and period are editable and the whole filter can be disabled.
                                </Text>
                            </div>
                            <ToggleSwitch
                                id='dtl-step-hedging-trend'
                                name='Trend filter'
                                is_enabled={settings.trendEnabled}
                                handleToggle={() => onSettingsChange({ trendEnabled: !settings.trendEnabled })}
                            />
                        </div>
                        {settings.trendEnabled && (
                            <div className='dtl__mm-row'>
                                <DropdownField
                                    label='Candle Timeframe'
                                    hint='Candles used for the moving-average trend. Default 5 minutes.'
                                    value={settings.trendTimeframe}
                                    options={STEP_INDEX_TREND_TIMEFRAME_OPTIONS}
                                    onChange={value =>
                                        onSettingsChange({
                                            trendTimeframe: value as TStepIndexHedgingSettings['trendTimeframe'],
                                        })
                                    }
                                />
                                <DropdownField
                                    label='Required Trend'
                                    hint='Hedging default: a clear trend in either direction. One-sided trading can require the exact direction.'
                                    value={settings.trendDirection}
                                    options={[
                                        { value: 'any', label: 'Either (clear trend)' },
                                        { value: 'bullish', label: 'Bullish only' },
                                        { value: 'bearish', label: 'Bearish only' },
                                    ]}
                                    onChange={value =>
                                        onSettingsChange({
                                            trendDirection: value === 'bullish' || value === 'bearish' ? value : 'any',
                                        })
                                    }
                                />
                                <NumberField
                                    label='MA Period'
                                    hint='Moving-average period for the trend. Default 14 (editable 2–200).'
                                    value={settings.trendMaPeriod}
                                    onChange={value =>
                                        onSettingsChange({
                                            trendMaPeriod: Math.round(
                                                Math.min(
                                                    STEP_INDEX_HEDGING_MA_PERIOD_MAX,
                                                    Math.max(STEP_INDEX_HEDGING_MA_PERIOD_MIN, value)
                                                )
                                            ),
                                        })
                                    }
                                    min={STEP_INDEX_HEDGING_MA_PERIOD_MIN}
                                    max={STEP_INDEX_HEDGING_MA_PERIOD_MAX}
                                    step={1}
                                />
                            </div>
                        )}

                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <Text size='xs' color='prominent'>
                                    Auto Execute
                                </Text>
                                <Text size='xxs' color='less-prominent'>
                                    ON by default: a fully qualified market starts the Rise/Fall run and executes by
                                    itself (one execution per qualifying event, money management applied per event by
                                    the existing engine). Turn OFF to monitor and rank only.
                                </Text>
                            </div>
                            <ToggleSwitch
                                id='dtl-step-hedging-auto-execute'
                                name='Auto Execute'
                                is_enabled={settings.autoExecute}
                                handleToggle={() => onSettingsChange({ autoExecute: !settings.autoExecute })}
                            />
                        </div>

                        <div className='dtl__mm-row'>
                            <NumberField
                                label='Re-scan (seconds)'
                                hint='Unqualified markets are unsubscribed and re-sampled on this cadence so live ticks stay on the qualified market(s). Default 30 (editable 10–300).'
                                value={settings.rescanSeconds}
                                onChange={value =>
                                    onSettingsChange({
                                        rescanSeconds: Math.round(
                                            Math.min(
                                                STEP_INDEX_HEDGING_RESCAN_MAX,
                                                Math.max(STEP_INDEX_HEDGING_RESCAN_MIN, value)
                                            )
                                        ),
                                    })
                                }
                                min={STEP_INDEX_HEDGING_RESCAN_MIN}
                                max={STEP_INDEX_HEDGING_RESCAN_MAX}
                                step={1}
                                suffix='s'
                            />
                            <div className='dtl__mm-field'>
                                {/* Confirmation window — SHARED with the Rise/Fall
                                    Histogram card's CONFIRMATION section (same
                                    preference). The automation always analyses the
                                    exact histogram the user sees. */}
                                <Text size='xs' color='less-prominent'>
                                    Confirmation Window
                                </Text>
                                <Text size='xxs' color='general' className='dtl__mm-hint'>
                                    {windowStatusLabel} — shared with the CONFIRMATION section of the Rise/Fall
                                    Histogram card.
                                </Text>
                                <div className='dtl__histogram-window-control'>
                                    <span className='dtl__histogram-window-select-wrap'>
                                        <select
                                            className='dtl__histogram-window-select'
                                            value={windowPreference.mode}
                                            aria-label='Confirmation tick source'
                                            onChange={event =>
                                                setWindowMode(event.target.value === 'custom' ? 'custom' : 'default')
                                            }
                                        >
                                            <option value='default'>DEFAULT</option>
                                            <option value='custom'>CUSTOM</option>
                                        </select>
                                        <Icon icon='IcChevronDown' className='dtl__histogram-window-select-chevron' />
                                    </span>
                                    {windowPreference.mode === 'custom' ? (
                                        <React.Fragment>
                                            <input
                                                type='number'
                                                className='dtl__histogram-window-input'
                                                value={
                                                    windowPreference.ticks === undefined
                                                        ? ''
                                                        : String(windowPreference.ticks)
                                                }
                                                min={1}
                                                aria-label='Custom confirmation ticks'
                                                onChange={event => {
                                                    const parsed = parseInt(event.target.value, 10);
                                                    if (!Number.isNaN(parsed)) setWindowCustomTicks(parsed);
                                                }}
                                            />
                                            <span className='dtl__histogram-confirmation-suffix'>ticks</span>
                                        </React.Fragment>
                                    ) : null}
                                </div>
                            </div>
                        </div>

                        {/* Markets to monitor — only the selected step index
                            markets are analysed. */}
                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <Text size='xs' color='prominent'>
                                    Markets to Monitor
                                </Text>
                                <Text size='xxs' color='less-prominent'>
                                    {discovered.length
                                        ? `Only the selected step index markets are analysed (${selectedCount} of ${discovered.length} selected). Each market is monitored independently on the shared connection.`
                                        : 'Discovering step index markets…'}
                                </Text>
                            </div>
                            {discovered.length > 0 && (
                                <div className='dtl__matches-scanner-toggles'>
                                    <button
                                        type='button'
                                        className='dtl__mm-input dtl__step-hedging-market-action'
                                        onClick={() => selectAllMarkets(true)}
                                    >
                                        Select all
                                    </button>
                                    <button
                                        type='button'
                                        className='dtl__mm-input dtl__step-hedging-market-action'
                                        onClick={() => selectAllMarkets(false)}
                                    >
                                        Clear
                                    </button>
                                </div>
                            )}
                        </div>
                        {discovered.length > 0 && (
                            <div className='dtl__step-hedging-markets'>
                                {discovered.map(entry => (
                                    <label
                                        key={entry.symbol}
                                        className='dtl__strategy-auto-toggle dtl__step-hedging-market'
                                    >
                                        <input
                                            type='checkbox'
                                            checked={settings.markets[entry.symbol] !== false}
                                            onChange={event => patchMarkets(entry.symbol, event.target.checked)}
                                        />
                                        <Text size='xxs' color='prominent'>
                                            {entry.displayName}
                                        </Text>
                                    </label>
                                ))}
                            </div>
                        )}

                        {/* Ranked market list — highest qualifying percentage
                            first, from actual live data. */}
                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <Text size='xs' color='prominent'>
                                    Live Ranking
                                </Text>
                                <Text size='xxs' color='less-prominent'>
                                    {describeStepIndexHedgingSettings(settings)}
                                </Text>
                            </div>
                        </div>
                        <div className='dtl__step-hedging-rows'>
                            {rows.length === 0 ? (
                                <Text size='xxs' color='less-prominent'>
                                    Waiting for live data…
                                </Text>
                            ) : (
                                rows.map((row, index) => (
                                    <div
                                        key={row.symbol}
                                        className={classNames('dtl__step-hedging-row', {
                                            'dtl__step-hedging-row--top': index === 0,
                                            'dtl__step-hedging-row--ready': row.qualification === 'ready',
                                        })}
                                    >
                                        <span className='dtl__step-hedging-row-rank'>{index + 1}</span>
                                        <span className='dtl__step-hedging-row-name'>{row.displayName}</span>
                                        <span className='dtl__step-hedging-row-percent'>
                                            {row.percent !== null ? `${row.percent.toFixed(1)}%` : '—'}
                                        </span>
                                        <span className='dtl__step-hedging-row-side'>
                                            {row.side ? row.side.toUpperCase() : '—'}
                                        </span>
                                        <span
                                            className={classNames('dtl__step-hedging-row-status', {
                                                'dtl__step-hedging-row-status--ready': row.qualification === 'ready',
                                                'dtl__step-hedging-row-status--threshold':
                                                    row.qualification === 'threshold',
                                            })}
                                        >
                                            {statusLabelFor(row)}
                                        </span>
                                        <span className='dtl__step-hedging-row-trend'>
                                            {trendLabelFor(row.trendState)}
                                        </span>
                                        <span className='dtl__step-hedging-row-live'>
                                            {row.subscribed ? 'LIVE' : 'RE-SCAN'}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                        <Text size='xxs' color='less-prominent'>
                            READY = threshold reached, one decline seen and the trend filter passed — with Auto Execute
                            this market is executed immediately. THRESHOLD = the percentage reached the threshold and
                            the bot is waiting for one decline. RE-SCAN rows are unsubscribed until their next
                            re-sample; your selected market is always kept live.
                        </Text>
                    </>
                )}
            </div>
        </CollapsibleCard>
    );
};

export default StepIndexHedgingAutomationCard;
