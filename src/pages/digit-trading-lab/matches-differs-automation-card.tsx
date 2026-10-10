// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — MATCHES/DIFFERS HISTOGRAM AUTOMATION CARD
//
// An independent, standalone card in the Matches/Differs contract view. It
// monitors the user-selected Matches/Differs markets using the SAME live
// digit-distribution histogram the existing Matches/Differs cards display
// (same shared tick stream, same window, same rank formulas) and executes
// through the EXISTING Trading Lab pipeline (startTrading → fireTrade →
// the existing DIGITMATCH/DIGITDIFF purchase with the user's own
// prediction and barrier) — never through a new connection, purchase path
// or money-management change.
//
// Comparison strategy (see matches-differs-automation-engine.ts): the user
// picks two ranked entries (Rank A / Rank B — any of the 1st…10th most or
// least appearing digit) and a maximum gap. The DEFAULT example strategy
// is 1st-highest vs 2nd-highest with 0 tolerance — the user's prediction
// executes only when the two highest digit percentages become EQUALLY
// DISTRIBUTED with exactly 0 gap. Rank pairs such as 1st vs 10th or 4th vs
// 7th are equally supported, with a configurable tolerance.
//
// Toggles (independent — trades require BOTH):
//   • ENABLE AUTOMATION — monitor-only: live percentages, qualification
//     status and ranking. It never trades by itself.
//   • AUTO EXECUTE — when also on, a genuinely qualified market executes
//     WITHOUT the Start button. The lab REVALIDATES every armed signal
//     immediately before the purchase — stale or unqualified signals never
//     execute. After settlement monitoring resumes and the highest-ranked
//     valid candidate is selected next.
//
// Market categories: Continuous Indices + One-Second Indices enabled by
// default; Daily Reset Indices + Jump Indices disabled by default. Every
// category and every individual market can be toggled and every selection
// is respected during monitoring, ranking and execution.
//
// The card is collapsed by default, both toggles are DISABLED by default,
// and settings persist through the lab's existing per-contract config
// persistence. Nothing else in the lab is touched.
// ═══════════════════════════════════════════════════════════════════════
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import classNames from 'classnames';
import Icon from '@/components/shared_ui/icon/icon';
import Text from '@/components/shared_ui/text';
import ToggleSwitch from '@/components/shared_ui/toggle-switch/toggle-switch';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import CollapsibleCard from './collapsible-card';
// Shared form fields — the exact same styling/hint conventions as every
// other Trading Lab card.
import { DropdownField, HintsBehindQuestion, NumberField, QuestionHint } from './form-fields';
import {
    describeMatchesDiffersAutomationSettings,
    evaluateMatchesDiffersMarket,
    MATCHES_DIFFERS_AUTOMATION_MARKET_GROUP_OPTIONS,
    MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MAX,
    MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MIN,
    matchesDiffersSignalSettingsKey,
    rankMatchesDiffersMarkets,
    type TMatchesDiffersAutomationMarketGroup,
    type TMatchesDiffersAutomationSettings,
    type TMatchesDiffersMarketRow,
} from './matches-differs-automation-engine';
import {
    createMatchesDistributionFromCounts,
    getMatchesScannerMarketGroup,
    MATCHES_RANK_OPTIONS,
    type MatchesDistributionSnapshot,
    readFreshMatchesLiveTick,
    resolveMatchesRank,
} from './matches-tool-engine';
import { getRankedDigitsFromDigits, type PercentageRank } from './strategy-builder-engine';

// ─── Runtime bridge (provided by DigitTradingLabInner) ──────────────────
export type TMatchesDiffersAutomationSignal = {
    symbol: string;
    displayName: string;
    /** The user's own Matches/Differs prediction at arm time — chosen on
     * the existing Matches/Differs Trading card, never invented here. */
    prediction: 'matches' | 'differs';
    /** Barrier resolved from the armed market's LIVE distribution (ranked
     * mode) or the user's manual digit. Refreshed by revalidate(). */
    barrier: number;
    barrierFromRank: boolean;
    rankADigit: number;
    rankAPercentage: number;
    rankBDigit: number;
    rankBPercentage: number;
    gap: number;
    /** Unique per qualifying event — the execution dedupe key. */
    signalKey: string;
    qualifiedAtMs: number;
    /** Live eligibility revalidation, evaluated by the lab IMMEDIATELY
     * before the purchase executes ("never execute an unqualified or
     * stale signal"). False → the signal is dropped, never executed. It
     * also refreshes the ranked barrier in place so the purchase always
     * uses the market's current live histogram. */
    revalidate: () => boolean;
};

export type TMatchesDiffersAutomationBridge = {
    /** Latch a fresh qualifying signal for gated execution (starts the
     * Matches/Differs run when needed — no Start button required). The
     * bridge itself re-verifies BOTH toggles and every execution guard
     * before executing. */
    armSignal: (signal: TMatchesDiffersAutomationSignal) => void;
};

export const MatchesDiffersAutomationBridgeContext = React.createContext<TMatchesDiffersAutomationBridge | null>(null);

// ─── Monitoring constants (matches-scanner conventions) ─────────────────
const SAMPLE_BATCH_CONCURRENCY = 4; // markets subscribed per batch (same as the other scanners)
const TICK_HISTORY_FETCH_MAX = 5000; // Deriv's per-request tick history cap
const PUBLISH_THROTTLE_MS = 250; // ranked-list UI refresh cadence
const DISCOVERY_REFRESH_MS = 60000; // market list refresh cadence
const SUBSCRIBE_RETRY_MS = 60000; // ONLY failed subscriptions are retried — never a rescan cycle

type TDiscoveredMarket = {
    symbol: string;
    displayName: string;
    group: TMatchesDiffersAutomationMarketGroup;
};

const SUPPORTED_GROUPS = new Set<string>(MATCHES_DIFFERS_AUTOMATION_MARKET_GROUP_OPTIONS.map(option => option.value));

type TMarketMonitorState = {
    symbol: string;
    displayName: string;
    digits: number[];
    counts: number[];
    decimalPlaces: number | null;
    revision: number;
    lastTickEpoch: number | null;
    subscribed: boolean;
    /** Epoch ms of the last subscription ATTEMPT (retry throttling for
     * failed subscriptions only — live subscriptions are never dropped). */
    lastAttemptAtEpochMs: number;
    subscriptionId: string | null;
    messageSubscription: { unsubscribe?: () => void } | null;
    /** Latest distribution snapshot — reused by the arm-time barrier
     * resolution and revalidation so every read is the live histogram. */
    snapshot: MatchesDistributionSnapshot | null;
};

/** Extract last decimal digit from a raw price — identical logic to the
 * lab's extractRawDigit / useDigitStream (kept local to avoid an import
 * cycle with the lab module). */
const extractRawDigit = (quote: number | string, dp: number): number | null => {
    const num = Number(quote);
    if (!Number.isFinite(num)) return null;
    const formatted = num.toFixed(Math.max(0, dp));
    for (let i = formatted.length - 1; i >= 0; i--) {
        const ch = formatted.charCodeAt(i);
        if (ch >= 48 && ch <= 57) return ch - 48; // '0'-'9'
    }
    return null;
};

const isMarketOpen = (entry: Record<string, unknown>): boolean =>
    entry.exchange_is_open !== 0 && entry.exchange_is_open !== false;

// ─── The card ───────────────────────────────────────────────────────────
type TMatchesDiffersAutomationCardProps = {
    settings: TMatchesDiffersAutomationSettings;
    onSettingsChange: (patch: Partial<TMatchesDiffersAutomationSettings>) => void;
    /** The lab's discovered Matches/Differs markets — only symbols that
     * actually offer DIGITMATCH + DIGITDIFF (existing discovery, nothing
     * invented). */
    markets: { symbol: string; display_name: string }[];
    /** The lab's currently selected market. */
    selectedMarketSymbol: string;
    /** Whether a Matches/Differs run is currently active (status display). */
    runActive: boolean;
    /** The lab's histogram window ("Ticks to Analyse") — the exact window
     * the Matches/Differs Histogram card analyses. */
    tickCount: number;
    /** The user's existing Matches/Differs prediction (Trading card). */
    prediction: 'matches' | 'differs' | null;
    /** The user's existing barrier setup (shared toolbar). */
    barrierMode: 'manual' | 'ranked';
    barrier: number;
    barrierRank: PercentageRank;
    /** Mutual-exclusion context — shown as status guidance. */
    entryConditionActive: boolean;
    histogramAutomationActive: boolean;
};

export const MatchesDiffersHistogramAutomationCard = ({
    settings,
    onSettingsChange,
    markets,
    selectedMarketSymbol,
    runActive,
    tickCount,
    prediction,
    barrierMode,
    barrier,
    barrierRank,
    entryConditionActive,
    histogramAutomationActive,
}: TMatchesDiffersAutomationCardProps) => {
    const bridge = useContext(MatchesDiffersAutomationBridgeContext);
    const [helpOpen, setHelpOpen] = useState(false);
    const [discovered, setDiscovered] = useState<TDiscoveredMarket[]>([]);
    const [rows, setRows] = useState<TMatchesDiffersMarketRow[]>([]);
    const [statusText, setStatusText] = useState('OFF');

    // Latest values for per-tick reads (no monitor restart on strategy
    // edits — the monitor lifecycle only depends on the master toggle,
    // the selected market set and the window).
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const windowRef = useRef<number | null>(null);
    windowRef.current = Number.isFinite(tickCount) && tickCount >= 1 ? Math.round(tickCount) : null;
    const bridgeRef = useRef(bridge);
    bridgeRef.current = bridge;
    const selectedSymbolRef = useRef(selectedMarketSymbol);
    selectedSymbolRef.current = selectedMarketSymbol;
    const predictionRef = useRef(prediction);
    predictionRef.current = prediction;
    const barrierModeRef = useRef(barrierMode);
    barrierModeRef.current = barrierMode;
    const barrierRef = useRef(barrier);
    barrierRef.current = barrier;
    const barrierRankRef = useRef(barrierRank);
    barrierRankRef.current = barrierRank;
    const marketsRef = useRef(markets);
    marketsRef.current = markets;
    // Dedupe: only a NEW qualifying event (fresh revision) re-arms.
    const lastArmedKeyRef = useRef<string | null>(null);

    // Signal-definition changes (rank pair / tolerance) invalidate every
    // armed signal — the keys change, so the next publish re-arms under
    // the new definition and the bridge refuses stale revalidations.
    const signalDefinitionKey = matchesDiffersSignalSettingsKey(settings);

    // ── Discovery ──
    // The lab's digitMarkets list is the source of truth (only markets
    // that actually offer DIGITMATCH + DIGITDIFF); active_symbols supplies
    // the open/exchange metadata and the existing market-group mapping.
    const marketsKey = useMemo(
        () =>
            markets
                .map(market => market.symbol)
                .sort()
                .join('|'),
        [markets]
    );
    const discoveredKey = useMemo(
        () =>
            discovered
                .map(entry => entry.symbol)
                .sort()
                .join('|'),
        [discovered]
    );
    useEffect(() => {
        if (!settings.enabled || !marketsKey) {
            setDiscovered([]);
            return;
        }
        let active = true;
        const supported = new Set(marketsKey.split('|'));
        const discover = async () => {
            let activeSymbols = (api_base?.active_symbols ?? []) as Record<string, unknown>[];
            if ((!activeSymbols || !activeSymbols.length) && api_base?.api) {
                try {
                    const response: any = await api_base.api.send({ active_symbols: 'brief' });
                    activeSymbols = response?.active_symbols ?? [];
                } catch {
                    /* discovery retries on the next cadence */
                }
            }
            const rows: TDiscoveredMarket[] = (activeSymbols || [])
                .filter(
                    entry => isMarketOpen(entry) && supported.has(String(entry.symbol ?? entry.underlying_symbol ?? ''))
                )
                .map(entry => {
                    const group = getMatchesScannerMarketGroup(entry);
                    return {
                        symbol: String(entry.symbol ?? entry.underlying_symbol ?? ''),
                        displayName: String(entry.display_name ?? entry.symbol ?? ''),
                        group: (SUPPORTED_GROUPS.has(group)
                            ? group
                            : null) as TMatchesDiffersAutomationMarketGroup | null,
                    };
                })
                .filter((entry): entry is TDiscoveredMarket => entry.group !== null && entry.symbol !== '');
            if (active) setDiscovered(rows);
        };
        void discover();
        const interval = setInterval(() => void discover(), DISCOVERY_REFRESH_MS);
        return () => {
            active = false;
            clearInterval(interval);
        };
    }, [settings.enabled, marketsKey]);

    // Markets actually monitored: category enabled AND market not
    // explicitly disabled — both selection layers are respected.
    const selectedSymbolsKey = useMemo(
        () =>
            discovered
                .filter(
                    entry => settings.marketGroups[entry.group] !== false && settings.markets[entry.symbol] !== false
                )
                .map(entry => entry.symbol)
                .sort()
                .join('|'),
        [discovered, settings.marketGroups, settings.markets]
    );
    const discoveredInfoRef = useRef<TDiscoveredMarket[]>([]);
    discoveredInfoRef.current = discovered;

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
                        ? 'Waiting for the histogram window configuration…'
                        : !discoveredKey
                          ? 'Discovering supported Matches/Differs markets…'
                          : 'Select at least one market category or market.'
                    : 'OFF'
            );
            return;
        }

        let active = true;
        const states = new Map<string, TMarketMonitorState>();
        let publishTimer: ReturnType<typeof setTimeout> | null = null;
        const symbols = selectedSymbolsKey.split('|');

        /** The user's barrier for THIS market: ranked mode resolves the
         * configured rank from the market's live digit buffer (actual
         * histogram data); manual mode uses the shared toolbar digit. */
        const resolveBarrier = (state: TMarketMonitorState): { barrier: number; fromRank: boolean } | null => {
            const windowNow = windowRef.current;
            if (windowNow === null) return null;
            if (barrierModeRef.current === 'ranked') {
                const ranked = getRankedDigitsFromDigits(state.digits, windowNow, barrierRankRef.current);
                const digit = ranked.length > 0 ? Number(ranked[0]) : null;
                return digit !== null && Number.isInteger(digit) && digit >= 0 && digit <= 9
                    ? { barrier: digit, fromRank: true }
                    : null;
            }
            const manual = Math.round(Number(barrierRef.current));
            return Number.isInteger(manual) && manual >= 0 && manual <= 9 ? { barrier: manual, fromRank: false } : null;
        };

        const buildRow = (
            state: TMarketMonitorState,
            currentSettings: TMatchesDiffersAutomationSettings
        ): TMatchesDiffersMarketRow => {
            const windowNow = windowRef.current ?? 0;
            const snapshot = createMatchesDistributionFromCounts(
                state.counts,
                state.digits.length,
                state.revision,
                Date.now()
            );
            state.snapshot = snapshot;
            const result = evaluateMatchesDiffersMarket(
                state.symbol,
                state.displayName,
                snapshot,
                currentSettings,
                windowNow
            );
            if (result) return { ...result, sampleSize: snapshot.sampleSize, subscribed: state.subscribed };
            // Sample still filling — honest live values, never qualified.
            const rankA = resolveMatchesRank(snapshot, currentSettings.rankA);
            const rankB = resolveMatchesRank(snapshot, currentSettings.rankB);
            return {
                symbol: state.symbol,
                displayName: state.displayName,
                rankADigit: rankA?.digit ?? 0,
                rankAPercentage: rankA?.percentage ?? 0,
                rankBDigit: rankB?.digit ?? 0,
                rankBPercentage: rankB?.percentage ?? 0,
                gap: rankA && rankB ? Math.abs(rankA.percentage - rankB.percentage) : Number.NaN,
                qualifies: false,
                revision: snapshot.revision,
                sampleSize: snapshot.sampleSize,
                subscribed: state.subscribed,
            };
        };

        const schedulePublish = () => {
            if (!active || publishTimer) return;
            publishTimer = setTimeout(() => {
                publishTimer = null;
                if (!active) return;
                const currentSettings = settingsRef.current;
                const windowNow = windowRef.current;
                const ranked = rankMatchesDiffersMarkets(
                    Array.from(states.values()).map(state => buildRow(state, currentSettings))
                );
                setRows(ranked);

                // ── Arming — the top-ranked GENUINELY qualified market only.
                // Level-armed with per-event dedupe: every fresh revision of
                // a still-qualified top market re-arms (freshest signal wins),
                // so nothing qualified is skipped and nothing stale executes —
                // the lab revalidates immediately before every purchase.
                if (currentSettings.autoExecute && windowNow !== null && predictionRef.current) {
                    const top = ranked.find(row => row.qualifies && row.subscribed);
                    if (top) {
                        const state = states.get(top.symbol);
                        if (state?.snapshot) {
                            const signalKey = `md_automation:${top.symbol}:${currentSettings.rankA}:${currentSettings.rankB}:${currentSettings.gapTolerance}:${top.revision}`;
                            if (lastArmedKeyRef.current !== signalKey) {
                                const resolvedBarrier = resolveBarrier(state);
                                if (resolvedBarrier) {
                                    lastArmedKeyRef.current = signalKey;
                                    const armedSettingsKey = matchesDiffersSignalSettingsKey(currentSettings);
                                    const signal: TMatchesDiffersAutomationSignal = {
                                        symbol: top.symbol,
                                        displayName: top.displayName,
                                        prediction: predictionRef.current === 'differs' ? 'differs' : 'matches',
                                        barrier: resolvedBarrier.barrier,
                                        barrierFromRank: resolvedBarrier.fromRank,
                                        rankADigit: top.rankADigit,
                                        rankAPercentage: top.rankAPercentage,
                                        rankBDigit: top.rankBDigit,
                                        rankBPercentage: top.rankBPercentage,
                                        gap: top.gap,
                                        signalKey,
                                        qualifiedAtMs: Date.now(),
                                        revalidate: () => {
                                            const revalidateWindow = windowRef.current;
                                            if (!state.subscribed || revalidateWindow === null) return false;
                                            if (
                                                matchesDiffersSignalSettingsKey(settingsRef.current) !==
                                                armedSettingsKey
                                            )
                                                return false;
                                            const liveSnapshot = createMatchesDistributionFromCounts(
                                                state.counts,
                                                state.digits.length,
                                                state.revision,
                                                Date.now()
                                            );
                                            const liveResult = evaluateMatchesDiffersMarket(
                                                state.symbol,
                                                state.displayName,
                                                liveSnapshot,
                                                settingsRef.current,
                                                revalidateWindow
                                            );
                                            if (!liveResult || !liveResult.qualifies) return false;
                                            const freshBarrier = resolveBarrier(state);
                                            if (!freshBarrier) return false;
                                            signal.barrier = freshBarrier.barrier;
                                            signal.barrierFromRank = freshBarrier.fromRank;
                                            signal.gap = liveResult.gap;
                                            signal.rankADigit = liveResult.rankADigit;
                                            signal.rankAPercentage = liveResult.rankAPercentage;
                                            signal.rankBDigit = liveResult.rankBDigit;
                                            signal.rankBPercentage = liveResult.rankBPercentage;
                                            return true;
                                        },
                                    };
                                    bridgeRef.current?.armSignal(signal);
                                }
                            }
                        }
                    } else {
                        lastArmedKeyRef.current = null;
                    }
                }
            }, PUBLISH_THROTTLE_MS);
        };

        const appendDigit = (state: TMarketMonitorState, digit: number) => {
            const windowNow = windowRef.current ?? 0;
            state.digits.push(digit);
            state.counts[digit] += 1;
            if (windowNow > 0 && state.digits.length > windowNow) {
                const removed = state.digits.shift();
                if (removed !== undefined) state.counts[removed] = Math.max(0, state.counts[removed] - 1);
            }
            state.revision += 1;
        };

        const subscribeMarket = async (symbol: string, displayName: string) => {
            if (!active || !api_base?.api) return;
            const existing = states.get(symbol);
            if (existing?.subscribed) return;
            const state: TMarketMonitorState = existing ?? {
                symbol,
                displayName,
                digits: [],
                counts: new Array(10).fill(0) as number[],
                decimalPlaces: null,
                revision: 0,
                lastTickEpoch: null,
                subscribed: false,
                lastAttemptAtEpochMs: 0,
                subscriptionId: null,
                messageSubscription: null,
                snapshot: null,
            };
            states.set(symbol, state);
            state.displayName = displayName;
            state.lastAttemptAtEpochMs = Date.now();

            try {
                const windowNow = windowRef.current;
                if (windowNow === null) return;
                // Step 1: digit history seed for the configured window (the
                // exact request shape the Matches Tool scanner uses).
                const historyResponse: any = await api_base.api.send({
                    ticks_history: symbol,
                    end: 'latest',
                    style: 'ticks',
                    count: Math.min(TICK_HISTORY_FETCH_MAX, windowNow),
                    adjust_start_time: 1,
                });
                if (!active) return;
                if (historyResponse?.error) return;
                const pipSize = Number(historyResponse?.pip_size);
                state.decimalPlaces = Number.isFinite(pipSize) ? pipSize : 2;
                const prices: number[] = (historyResponse?.history?.prices ?? []).map((price: unknown) =>
                    Number(price)
                );
                const times: number[] = (historyResponse?.history?.times ?? []).map((time: unknown) => Number(time));
                prices.forEach(price => {
                    const digit = extractRawDigit(price, state.decimalPlaces ?? 2);
                    if (digit !== null) {
                        state.digits.push(digit);
                        state.counts[digit] += 1;
                    }
                });
                state.digits.splice(0, Math.max(0, state.digits.length - windowNow));
                state.counts = new Array(10).fill(0) as number[];
                state.digits.forEach(digit => {
                    state.counts[digit] += 1;
                });
                state.revision += 1;
                const lastTime = times.length ? times[times.length - 1] : null;
                state.lastTickEpoch = lastTime !== null && Number.isFinite(lastTime) ? lastTime : null;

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

                const initialTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, subscriptionResponse);
                if (initialTick) {
                    if (initialTick.subscriptionId) state.subscriptionId = initialTick.subscriptionId;
                    const digit = extractRawDigit(initialTick.tick.quote!, state.decimalPlaces ?? 2);
                    if (digit !== null) {
                        const epoch = Number(initialTick.tick.epoch);
                        if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                        appendDigit(state, digit);
                    }
                }

                state.messageSubscription =
                    api_base.api.onMessage?.()?.subscribe(({ data }: { data: any }) => {
                        if (!active) return;
                        if (data?.msg_type !== 'tick' || data?.tick?.symbol !== state.symbol) return;
                        if (state.subscriptionId && data?.subscription?.id !== state.subscriptionId) return;
                        const liveTick = readFreshMatchesLiveTick(state.symbol, state.lastTickEpoch, data);
                        if (!liveTick) return;
                        if (liveTick.subscriptionId) state.subscriptionId = liveTick.subscriptionId;
                        const digit = extractRawDigit(liveTick.tick.quote!, state.decimalPlaces ?? 2);
                        if (digit === null) return;
                        const epoch = Number(liveTick.tick.epoch);
                        if (Number.isFinite(epoch)) state.lastTickEpoch = epoch;
                        appendDigit(state, digit);
                        // Publish on EVERY fresh tick (throttled) — the live
                        // percentages, gap, qualification and ranking must
                        // follow the shared stream continuously, and arming
                        // only happens inside the publish pass. Without this
                        // the ranked list freezes after the initial sampling
                        // pass and auto-execute starves (the same live-update
                        // discipline every other automation monitor follows).
                        schedulePublish();
                    }) ?? null;

                schedulePublish();
            } catch {
                // One unavailable market must never stop the other monitors.
                // Its subscription is retried on the slow cadence below.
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

        // Slow safety net: ONLY a market whose subscription attempt failed
        // (or was lost) is retried here. Qualified/unqualified state never
        // triggers an unsubscription — there are NO rescan cycles.
        const retryInterval = setInterval(() => {
            if (!active) return;
            const now = Date.now();
            states.forEach(state => {
                if (state.subscribed) return;
                if (now - state.lastAttemptAtEpochMs < SUBSCRIBE_RETRY_MS) return;
                void subscribeMarket(state.symbol, state.displayName);
            });
        }, SUBSCRIBE_RETRY_MS);

        void startMonitoring();

        return () => {
            active = false;
            if (publishTimer) {
                clearTimeout(publishTimer);
                publishTimer = null;
            }
            clearInterval(retryInterval);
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
                state.digits = [];
                state.counts = new Array(10).fill(0) as number[];
                state.snapshot = null;
            });
            states.clear();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settings.enabled, selectedSymbolsKey, discoveredKey, tickCount, bridgeReady]);

    // Signal-definition edits (rank pair / tolerance) drop the arm dedupe
    // so the next publish re-arms under the new definition immediately.
    useEffect(() => {
        lastArmedKeyRef.current = null;
    }, [signalDefinitionKey]);

    // Status line.
    useEffect(() => {
        if (!settings.enabled) {
            setStatusText('OFF');
            return;
        }
        const qualifiedCount = rows.filter(row => row.qualifies).length;
        const liveCount = rows.filter(row => row.subscribed).length;
        const samplingCount = rows.filter(row => row.sampleSize < (windowRef.current ?? 0)).length;
        setStatusText(
            `MONITORING · ${liveCount} live · ${qualifiedCount} qualified` +
                (samplingCount > 0 ? ` · ${samplingCount} sampling` : '') +
                (runActive ? ' · run active' : '')
        );
    }, [rows, settings.enabled, runActive]);

    // ── Settings helpers ──
    const patchMarketGroup = (group: TMatchesDiffersAutomationMarketGroup, enabled: boolean) => {
        onSettingsChange({ marketGroups: { ...settings.marketGroups, [group]: enabled } });
    };
    const patchMarket = (symbol: string, monitored: boolean) => {
        onSettingsChange({ markets: { ...settings.markets, [symbol]: monitored } });
    };
    const selectAllMarkets = (monitored: boolean) => {
        const next: Record<string, boolean> = { ...settings.markets };
        discovered.forEach(entry => {
            next[entry.symbol] = monitored;
        });
        onSettingsChange({ markets: next });
    };

    const selectedCount = discovered.filter(
        entry => settings.marketGroups[entry.group] !== false && settings.markets[entry.symbol] !== false
    ).length;
    const topRow = rows[0] ?? null;
    const subtitle = !settings.enabled
        ? 'OFF — enable to monitor Matches/Differs markets'
        : topRow
          ? `${statusText} · Top: ${topRow.displayName} · gap ${Number.isFinite(topRow.gap) ? topRow.gap.toFixed(2) : '—'} pp`
          : statusText;

    const predictionLabel = prediction === 'differs' ? 'Differs' : prediction === 'matches' ? 'Matches' : null;
    const barrierLabel =
        barrierMode === 'ranked'
            ? `Ranked — ${MATCHES_RANK_OPTIONS.find(option => option.value === barrierRank)?.label ?? barrierRank}`
            : `Manual — digit ${barrier}`;

    const statusLabelFor = (row: TMatchesDiffersMarketRow): string => {
        if (row.qualifies) return 'QUALIFIED';
        if (row.sampleSize < (windowRef.current ?? 0)) return 'SAMPLING';
        return Number.isFinite(row.gap) ? `WATCHING · ${row.gap.toFixed(2)} pp` : 'WATCHING';
    };

    return (
        <CollapsibleCard
            title='Matches/Differs Histogram Automation'
            subtitle={subtitle}
            defaultOpen={false}
            persistenceKey='digit_trading_lab_matches_differs_automation_open'
        >
            <div className='dtl__mm-body'>
                <HintsBehindQuestion>
                {/* Master toggle — DISABLED by default; MONITOR-ONLY. Trades
                    require the separate Auto Execute toggle as well. */}
                <div className='dtl__step-hedging-toolbar'>
                    <div className='dtl__mm-reset-heading'>
                        <div>
                            <span className='dtl__mm-labelrow'>
                                <Text size='xs' color='prominent'>
                                    Enable Automation
                                </Text>
                                <QuestionHint
                                    label='Enable Automation'
                                    text='Monitor only — watches your selected Matches/Differs markets, ranks them by their rank-comparison gap and shows qualification live.'
                                />
                            </span>
                        </div>
                        <ToggleSwitch
                            id='dtl-md-automation-enabled'
                            name='Matches/Differs Histogram Automation'
                            is_enabled={settings.enabled}
                            handleToggle={() => onSettingsChange({ enabled: !settings.enabled })}
                        />
                    </div>
                    <button
                        type='button'
                        className='dtl__step-hedging-help-toggle'
                        aria-label='How this automation works'
                        aria-expanded={helpOpen}
                        onClick={() => setHelpOpen(open => !open)}
                    >
                        ?
                    </button>
                </div>

                {helpOpen && (
                    <div className='dtl__step-hedging-help'>
                        <Text size='xxs' color='general'>
                            <strong>How it works</strong> — every selected market is monitored independently on the
                            shared connection, live, with no rescan cycles. Two ranked histogram entries are compared:
                            the default example strategy compares the 1st-highest digit percentage against the
                            2nd-highest and qualifies a market only while they are EQUALLY DISTRIBUTED with exactly 0
                            gap.
                        </Text>
                        <Text size='xxs' color='general'>
                            <strong>Comparison selectors</strong> — Rank A and Rank B can be any of the 1st–10th most or
                            least appearing entries (1st vs 2nd, 1st vs 10th, 4th vs 7th…). Tolerance 0.00 is exact
                            equality; a wider tolerance accepts a small gap. Changing either selector or the tolerance
                            re-qualifies and re-ranks every market immediately.
                        </Text>
                        <Text size='xxs' color='general'>
                            <strong>Toggles</strong> — Enable Automation is monitor-only. Auto Execute starts and runs
                            trades by itself (no Start button). A trade happens only when BOTH are on, your
                            Matches/Differs prediction is chosen on the Trading card, and a market genuinely qualifies —
                            revalidated immediately before every purchase, so stale signals never execute.
                        </Text>
                        <Text size='xxs' color='general'>
                            <strong>Execution</strong> — buys YOUR prediction (Matches or Differs) with YOUR barrier
                            setup (manual digit, or ranked mode resolved from that market&apos;s live distribution).
                            Stakes, money management and session TP/SL come from the application-wide settings
                            untouched. After settlement, monitoring resumes and the next highest-ranked valid market is
                            selected — never overlapping trades.
                        </Text>
                        <Text size='xxs' color='general'>
                            <strong>Categories</strong> — Continuous Indices and One-Second Indices are enabled by
                            default; Daily Reset Indices and Jump Indices start disabled. Toggle whole categories or
                            individual markets — every selection is respected.
                        </Text>
                    </div>
                )}

                {/* Execution-surface guidance — the automation executes the
                    user's existing prediction through the existing pipeline;
                    these notes surface any conflicting setup. */}
                {settings.enabled && (entryConditionActive || histogramAutomationActive || !predictionLabel) && (
                    <div className='dtl__step-hedging-help'>
                        {entryConditionActive && (
                            <Text size='xxs' color='general'>
                                <strong>Entry Condition is active</strong> — the existing Matches/Differs entry
                                condition owns this card&apos;s execution. Disable it to let this automation execute;
                                monitoring still works.
                            </Text>
                        )}
                        {histogramAutomationActive && (
                            <Text size='xxs' color='general'>
                                <strong>Histogram Automation Auto Execute is on</strong> — it owns Matches/Differs
                                execution. Turn one of the two automations off; monitoring still works.
                            </Text>
                        )}
                        {!predictionLabel && (
                            <Text size='xxs' color='general'>
                                <strong>Choose Matches or Differs</strong> — the automation executes the prediction
                                selected on the Matches/Differs Trading card; pick one to enable execution.
                            </Text>
                        )}
                    </div>
                )}

                {settings.enabled && (
                    <>
                        {/* Comparison strategy — the two ranked entries and
                            the equality tolerance. Defaults: 1st vs 2nd
                            highest at 0 gap (exact equal distribution). */}
                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='prominent'>
                                        Comparison Strategy
                                    </Text>
                                    <QuestionHint
                                        label='Comparison Strategy'
                                        text={describeMatchesDiffersAutomationSettings(settings)}
                                    />
                                </span>
                            </div>
                        </div>
                        <div className='dtl__mm-row'>
                            <DropdownField
                                label='Rank A'
                                hint='First compared histogram entry. Default: 1st-highest digit percentage.'
                                value={settings.rankA}
                                options={MATCHES_RANK_OPTIONS}
                                onChange={value =>
                                    onSettingsChange({ rankA: value as TMatchesDiffersAutomationSettings['rankA'] })
                                }
                            />
                            <DropdownField
                                label='Rank B'
                                hint='Second compared histogram entry. Default: 2nd-highest digit percentage.'
                                value={settings.rankB}
                                options={MATCHES_RANK_OPTIONS}
                                onChange={value =>
                                    onSettingsChange({ rankB: value as TMatchesDiffersAutomationSettings['rankB'] })
                                }
                            />
                            <NumberField
                                label='Gap Tolerance (pp)'
                                hint='Maximum accepted |A − B| gap in percentage points. 0.00 = exact equal distribution (the default example strategy). Editable 0–5, step 0.05.'
                                value={settings.gapTolerance}
                                onChange={value =>
                                    onSettingsChange({
                                        gapTolerance:
                                            Math.round(
                                                Math.min(
                                                    MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MAX,
                                                    Math.max(MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MIN, value)
                                                ) * 100
                                            ) / 100,
                                    })
                                }
                                min={MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MIN}
                                max={MATCHES_DIFFERS_AUTOMATION_TOLERANCE_MAX}
                                step={0.05}
                            />
                        </div>

                        {/* Execution surface — the user's existing prediction
                            and barrier setup, displayed (never reconfigured
                            here) so the automation stays transparent. */}
                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='prominent'>
                                        Executes
                                    </Text>
                                    <QuestionHint
                                        label='Executes'
                                        text={
                                            predictionLabel
                                                ? `Your ${predictionLabel} prediction · barrier: ${barrierLabel} · stake and money management from the application-wide settings`
                                                : 'Your Matches/Differs prediction — choose it on the Matches/Differs Trading card'
                                        }
                                    />
                                </span>
                            </div>
                        </div>

                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='prominent'>
                                        Auto Execute
                                    </Text>
                                    <QuestionHint
                                        label='Auto Execute'
                                        text='Trades run only when BOTH this toggle and Enable Automation are on, and only on a genuinely qualified market — revalidated immediately before every purchase. No Start button needed.'
                                    />
                                </span>
                            </div>
                            <ToggleSwitch
                                id='dtl-md-automation-auto-execute'
                                name='Auto Execute'
                                is_enabled={settings.autoExecute}
                                handleToggle={() => onSettingsChange({ autoExecute: !settings.autoExecute })}
                            />
                        </div>

                        {/* Market categories — the four supported groups with
                            the documented defaults; individual markets can be
                            toggled inside every category. */}
                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='prominent'>
                                        Market Categories
                                    </Text>
                                    <QuestionHint
                                        label='Market Categories'
                                        text={
                                            discovered.length
                                                ? `Continuous and 1-second indices are enabled by default; Daily reset and Jump indices start disabled (${selectedCount} of ${discovered.length} markets currently monitored).`
                                                : 'Discovering supported Matches/Differs markets…'
                                        }
                                    />
                                </span>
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
                        <div className='dtl__md-automation-groups'>
                            {MATCHES_DIFFERS_AUTOMATION_MARKET_GROUP_OPTIONS.map(option => {
                                const groupMarkets = discovered.filter(entry => entry.group === option.value);
                                return (
                                    <MarketCategoryGroup
                                        key={option.value}
                                        label={option.label}
                                        enabled={settings.marketGroups[option.value] !== false}
                                        markets={groupMarkets.map(entry => ({
                                            symbol: entry.symbol,
                                            displayName: entry.displayName,
                                        }))}
                                        marketSelections={settings.markets}
                                        onEnabledChange={enabled => patchMarketGroup(option.value, enabled)}
                                        onMarketChange={patchMarket}
                                    />
                                );
                            })}
                        </div>

                        {/* Ranked market list — qualified first (tightest gap
                            = closest to equality), from actual live data. */}
                        <div className='dtl__mm-reset-heading'>
                            <div>
                                <span className='dtl__mm-labelrow'>
                                    <Text size='xs' color='prominent'>
                                        Live Ranking
                                    </Text>
                                    <QuestionHint
                                        label='Live Ranking'
                                        text={describeMatchesDiffersAutomationSettings(settings)}
                                    />
                                </span>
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
                                            'dtl__step-hedging-row--ready': row.qualifies,
                                        })}
                                    >
                                        <span className='dtl__step-hedging-row-rank'>{index + 1}</span>
                                        <span className='dtl__step-hedging-row-name'>{row.displayName}</span>
                                        <span className='dtl__step-hedging-row-percent'>
                                            {`A ${row.rankADigit} · ${row.rankAPercentage.toFixed(1)}%`}
                                        </span>
                                        <span className='dtl__step-hedging-row-percent'>
                                            {`B ${row.rankBDigit} · ${row.rankBPercentage.toFixed(1)}%`}
                                        </span>
                                        <span className='dtl__step-hedging-row-side'>
                                            {Number.isFinite(row.gap) ? `${row.gap.toFixed(2)} pp` : '—'}
                                        </span>
                                        <span
                                            className={classNames('dtl__step-hedging-row-status', {
                                                'dtl__step-hedging-row-status--ready': row.qualifies,
                                            })}
                                        >
                                            {statusLabelFor(row)}
                                        </span>
                                        <span className='dtl__step-hedging-row-live'>
                                            {row.subscribed ? 'LIVE' : 'WAIT'}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>
                    </>
                )}
                </HintsBehindQuestion>
            </div>
        </CollapsibleCard>
    );
};

// ─── Market category group (four supported categories) ──────────────────
// Same disclosure structure and classes as the lab's existing market-group
// selector (dtl__matches-market-group), scoped to this card's data.
const MarketCategoryGroup = ({
    label,
    enabled,
    markets,
    marketSelections,
    onEnabledChange,
    onMarketChange,
}: {
    label: string;
    enabled: boolean;
    markets: { symbol: string; displayName: string }[];
    marketSelections: Record<string, boolean>;
    onEnabledChange: (enabled: boolean) => void;
    onMarketChange: (symbol: string, enabled: boolean) => void;
}) => {
    const [open, setOpen] = useState(false);
    const selectedCount = markets.filter(market => marketSelections[market.symbol] !== false).length;
    const disclosureId = `md-automation-markets-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

    return (
        <section
            className={classNames('dtl__matches-market-group', {
                'dtl__matches-market-group--checked': enabled,
            })}
        >
            <div className='dtl__matches-market-group-header'>
                <label className='dtl__matches-category'>
                    <input
                        type='checkbox'
                        checked={enabled}
                        onChange={event => onEnabledChange(event.target.checked)}
                    />
                    <span>
                        <span className='dtl__matches-market-group-label'>{label}</span>
                        <span className='dtl__matches-market-group-count'>
                            {markets.length
                                ? `${selectedCount} of ${markets.length} markets selected`
                                : 'No supported markets available'}
                        </span>
                    </span>
                </label>
                <button
                    type='button'
                    className='dtl__matches-market-group-toggle'
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
                    aria-expanded={open}
                    aria-controls={disclosureId}
                    onClick={() => setOpen(value => !value)}
                >
                    <Icon
                        icon='IcChevronDown'
                        className={classNames('dtl__matches-fold-chevron', {
                            'dtl__matches-fold-chevron--open': open,
                        })}
                    />
                </button>
            </div>
            {open && (
                <div
                    id={disclosureId}
                    className='dtl__matches-market-list'
                    role='group'
                    aria-label={`${label} markets`}
                >
                    {markets.map(market => {
                        const selected = marketSelections[market.symbol] !== false;
                        return (
                            <label key={market.symbol} className='dtl__matches-market-option'>
                                <input
                                    type='checkbox'
                                    checked={selected}
                                    disabled={!enabled}
                                    onChange={event => onMarketChange(market.symbol, event.target.checked)}
                                />
                                <span>{market.displayName}</span>
                            </label>
                        );
                    })}
                </div>
            )}
        </section>
    );
};

export default MatchesDiffersHistogramAutomationCard;
