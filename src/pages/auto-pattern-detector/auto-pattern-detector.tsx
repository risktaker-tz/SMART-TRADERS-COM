import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowLeft, BrainCircuit, Download, Plus, Radar, RotateCcw, ShieldCheck, Square, Trash2, X } from 'lucide-react';
import { reaction } from 'mobx';
import { observer as mobxObserver } from 'mobx-react-lite';
import Text from '@/components/shared_ui/text';
import { contract_stages } from '@/constants/contract-stage';
import { LogTypes } from '@/external/bot-skeleton/constants/messages';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { observer } from '@/external/bot-skeleton/utils';
import { useStore } from '@/hooks/useStore';
import { APP_SETTINGS_CHANGED_EVENT } from '@/utils/supabase/appSettings';
import {
    ACTIVATION_OPTIONS,
    CWR_RECOVERY_OPTIONS,
    discoverDigitMarkets,
    getCwrRecoveryDefaultParam,
    getCwrRecoveryParamLabel,
    getLastDigitForSymbol,
    getMmDefaultParam,
    getMmParamLabel,
    MM_TYPE_OPTIONS,
} from '../digit-trading-lab/digit-trading-engine';
import { buildMarkdownDailySnapshot } from './intelligence/reporting';
import { AdaptiveIntelligenceService } from './intelligence/service';
import type { IntelligenceStatusReport } from './intelligence/types';
import { getSuperIntelligenceReleaseAccess } from './super-intelligence/release-client';
import {
    APD_SI_RELEASE_SETTING_KEYS,
    CLOSED_SUPER_INTELLIGENCE_RELEASE,
    type SuperIntelligenceReleaseAccess,
} from './super-intelligence/release-policy';
import { SuperIntelligenceService } from './super-intelligence/service';
import type { SuperIntelligenceStatusReport } from './super-intelligence/types';
import type { AnyDigitTrendState } from './trend/types';
import APDModeGateway from './apd-mode-gateway';
import { APDRuntime, type DerivApi } from './apd-runtime';
import {
    type APDAutoModeConfig,
    buildAutoModeRuntimeConfig,
    loadAPDAutoModeConfig,
    mergeAPDAutoModeConfig,
    saveAPDAutoModeConfig,
    validateAPDAutoModeConfig,
} from './auto-mode';
import AutoModePanel from './auto-mode-panel';
import {
    APD_MARKET_GROUP_OPTIONS,
    APD_MAX_HISTORY,
    APD_MIN_HISTORY,
    APD_MIN_STAKE,
    DEFAULT_APD_CONFIG,
    DEFAULT_APD_PREDICTIONS,
    getSignalQualificationOptions,
    isAPDMarketEnabled,
    loadAPDConfig,
    mergeAPDConfig,
    predictionLabel,
    saveAPDConfig,
    validateAPDConfig,
} from './configuration';
import { createMarketStreamManager } from './market-stream';
import { DIGIT_TREND_TRAINING_TICK_LIMIT, DigitTrendTrainingScheduler } from './trend';
import type {
    APDConfig,
    APDDiffersRank,
    APDEvent,
    APDOperatingMode,
    APDPredictionKind,
    APDPredictionTarget,
    APDSessionSummary,
    APDTick,
} from './types';
import {
    buildVirtualProposalRequest,
    normalizeVirtualProposalCurrency,
    parseVirtualProposalResult,
} from './virtual-proposal';
import '../analysis-tool/tabs/advanced-candle-master-filters/advanced-candle-master-filters.scss';
import './auto-pattern-detector.scss';

const marketStreamManager = createMarketStreamManager({
    // P4 pip fallback: one governed, cached active-symbols refresh when a
    // standalone symbol buffers without a known pip size. Never a new
    // request pattern — getActiveSymbols dedupes internally.
    ensurePipSizes: () => {
        void api_base.getActiveSymbols();
    },
});

const intelligenceHydrator = async (symbol: string, count: number): Promise<APDTick[]> => {
    const api = api_base.api as unknown as DerivApi | undefined;
    if (!api) return [];
    const response = await api.send({
        ticks_history: symbol,
        end: 'latest',
        style: 'ticks',
        count: Math.min(1_000, Math.max(100, count)),
        adjust_start_time: 1,
    });
    if (response?.error || !response?.history?.prices?.length) return [];
    const times = response.history.times || [];
    const rows: APDTick[] = [];
    response.history.prices.forEach((quote, index) => {
        const digit = getLastDigitForSymbol(quote, symbol);
        const epoch = Number(times[index]);
        const price = Number(quote);
        if (digit !== null && Number.isFinite(epoch) && Number.isFinite(price)) rows.push({ digit, epoch, price });
    });
    return rows.sort((left, right) => left.epoch - right.epoch);
};

const intelligenceService = new AdaptiveIntelligenceService({
    hydrator: intelligenceHydrator,
    marketStream: marketStreamManager,
});
const intelligenceController = intelligenceService.getController();

const formatTrendType = (trend: AnyDigitTrendState | null): string => {
    if (!trend) return 'No enabled trend family';
    if (trend.direction === 'insufficient') return 'Insufficient data';
    if (trend.direction === 'consolidation') return `Consolidation · ${Math.round(trend.confidence * 100)}%`;
    const target = trend.family === 'differs' ? ` ${trend.evidence.targetDigit}` : '';
    return `${trend.direction.toUpperCase()}${target} · ${trend.strength.toUpperCase()} · ${Math.round(
        trend.confidence * 100
    )}%`;
};

type TrendTrainingUiState = {
    running: boolean;
    symbol: string;
    marketIndex: number;
    marketCount: number;
    collectedTicks: number;
    message: string;
};

const INITIAL_TREND_TRAINING_STATE: TrendTrainingUiState = {
    running: false,
    symbol: '',
    marketIndex: 0,
    marketCount: 0,
    collectedTicks: 0,
    message: 'Ready for explicit research training.',
};

const requestVirtualProposalQuote = async (input: {
    symbol: string;
    kind: APDPredictionKind;
    barrier: number | null;
    durationTicks: number;
    stake: number;
}) => {
    const api = api_base.api as unknown as DerivApi | undefined;
    if (!api) throw new Error('Proposal service unavailable.');
    const accountInfo = api_base.account_info as { currency?: string; currency_code?: string };
    const storedCurrency = typeof window === 'undefined' ? '' : window.localStorage.getItem('currency');
    const currency = normalizeVirtualProposalCurrency(
        accountInfo?.currency || accountInfo?.currency_code || storedCurrency
    );
    const proposalInput = { ...input, currency };
    const response = await api.send(buildVirtualProposalRequest(proposalInput));
    return parseVirtualProposalResult(response, proposalInput);
};

/** Optional higher-order research layer — operationally invisible while OFF. */
const superIntelligenceService = new SuperIntelligenceService({
    marketStream: marketStreamManager,
    quoteVirtualContract: requestVirtualProposalQuote,
    releaseControlled: true,
});
const superIntelligenceController = superIntelligenceService.getController();

/**
 * Relative age against the exchange-adjusted clock (document requirement):
 * timestamps always render through the user's own timezone via standard
 * locale APIs, while "ago" values are computed from live server tick time —
 * so a wrong device clock can never make learning look stale or futuristic.
 */
const formatRelativeAge = (epochSeconds: number, nowMs: number): string => {
    const ageSeconds = Math.max(0, Math.round(nowMs / 1_000 - epochSeconds));
    if (ageSeconds < 90) return `${ageSeconds}s ago`;
    const minutes = Math.round(ageSeconds / 60);
    if (minutes < 90) return `${minutes}m ago`;
    return `${Math.round(minutes / 60)}h ago`;
};

const describeActivity = (event: { kind: string; label: string }): string => {
    switch (event.kind) {
        case 'signal_seen':
            return `APD candidate seen · ${event.label}`;
        case 'executed':
            return `Executed · ${event.label}`;
        case 'skipped':
            return `Skipped by Decision Control · ${event.label}`;
        case 'won':
            return `Settled · ${event.label}`;
        case 'lost':
            return `Settled · ${event.label}`;
        default:
            return event.label;
    }
};

const INITIAL_SUMMARY: APDSessionSummary = {
    runState: 'stopped',
    sessionId: null,
    startedAt: null,
    stoppedAt: null,
    stopReason: null,
    markets: [],
    activeTrades: 0,
    totalTrades: 0,
    wins: 0,
    losses: 0,
    sessionPnl: 0,
};

const cloneDefaults = (): APDConfig => JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG)) as APDConfig;

const safeEmit = (event: string, data?: unknown) => {
    try {
        observer.emit(event, data);
    } catch {
        /* Drawer output must never break APD execution. */
    }
};

const rankOptions: { value: APDDiffersRank; label: string }[] = Array.from({ length: 10 }, (_, index) => {
    const position = index + 1;
    const suffix = position === 1 ? 'st' : position === 2 ? 'nd' : position === 3 ? 'rd' : 'th';
    return [
        { value: `least_${position}` as APDDiffersRank, label: `${position}${suffix} least appearing` },
        { value: `most_${position}` as APDDiffersRank, label: `${position}${suffix} most appearing` },
    ];
}).flat();

const numericValue = (value: string, fallback = 0): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const APDNumericInput = ({
    value,
    onChange,
    onBlur,
    onFocus,
    ...props
}: React.InputHTMLAttributes<HTMLInputElement>) => {
    const [draft, setDraft] = useState(value === undefined || value === null ? '' : String(value));
    const isFocusedRef = useRef(false);

    useEffect(() => {
        if (!isFocusedRef.current) setDraft(value === undefined || value === null ? '' : String(value));
    }, [value]);

    return (
        <input
            {...props}
            type='number'
            value={draft}
            onFocus={event => {
                isFocusedRef.current = true;
                onFocus?.(event);
            }}
            onChange={event => {
                const nextDraft = event.target.value;
                setDraft(nextDraft);
                if (nextDraft.trim() !== '' && Number.isFinite(Number(nextDraft))) onChange?.(event);
            }}
            onBlur={event => {
                isFocusedRef.current = false;
                if (event.target.value.trim() === '') {
                    setDraft(value === undefined || value === null ? '' : String(value));
                }
                onBlur?.(event);
            }}
        />
    );
};

const getPredictionDefaultMmParameter = (kind: APDPredictionKind, barrier?: number): number => {
    const configuredDefault = DEFAULT_APD_PREDICTIONS.find(
        target => target.kind === kind && (target.barrier === undefined || target.barrier === barrier)
    );
    if (configuredDefault) return configuredDefault.moneyManagement.parameter;
    if (kind === 'differs') return 15;
    if (kind === 'even' || kind === 'odd') return 1.5;
    return 2;
};

const AutoPatternDetector = mobxObserver(() => {
    const { client, journal, run_panel, summary_card, transactions } = useStore();
    const [config, setConfig] = useState<APDConfig>(() => loadAPDConfig());
    const [operatingMode, setOperatingMode] = useState<APDOperatingMode | null>(null);
    const [autoConfig, setAutoConfig] = useState<APDAutoModeConfig>(() => loadAPDAutoModeConfig());
    const [activeRunMode, setActiveRunMode] = useState<APDOperatingMode | null>(null);
    const [summary, setSummary] = useState<APDSessionSummary>(INITIAL_SUMMARY);
    const [events, setEvents] = useState<APDEvent[]>([]);
    const [error, setError] = useState('');
    const [isStarting, setIsStarting] = useState(false);
    const [newKind, setNewKind] = useState<APDPredictionKind>('over');
    const [newBarrier, setNewBarrier] = useState(4);
    const [newRank, setNewRank] = useState<APDDiffersRank>('least_2');
    const [isContractPickerOpen, setIsContractPickerOpen] = useState(false);
    const [intelligenceReport, setIntelligenceReport] = useState<IntelligenceStatusReport>(() =>
        intelligenceService.getStatusReport()
    );
    const [superReport, setSuperReport] = useState<SuperIntelligenceStatusReport>(() =>
        superIntelligenceService.getStatusReport()
    );
    const [superReleaseAccess, setSuperReleaseAccess] = useState<SuperIntelligenceReleaseAccess>(() => ({
        ...CLOSED_SUPER_INTELLIGENCE_RELEASE,
    }));
    const [superReleaseResolved, setSuperReleaseResolved] = useState(false);
    const [selectedIntelligenceMarket, setSelectedIntelligenceMarket] = useState<string>('');
    const [trendTraining, setTrendTraining] = useState<TrendTrainingUiState>(INITIAL_TREND_TRAINING_STATE);
    const runtimeRef = useRef<APDRuntime | null>(null);
    const runningRef = useRef(false);
    const activeRunModeRef = useRef<APDOperatingMode | null>(null);
    const activeRunConfigRef = useRef<APDConfig | null>(null);
    const autoDrawerRevealedRef = useRef(false);
    const trendTrainingAbortRef = useRef<AbortController | null>(null);
    const trendTrainingRunIdRef = useRef(0);

    const isRunning = summary.runState !== 'stopped';
    const controlsLocked = isRunning || trendTraining.running;
    const configErrors = useMemo(() => validateAPDConfig(config), [config]);
    const autoConfigErrors = useMemo(() => validateAPDAutoModeConfig(autoConfig, config), [autoConfig, config]);
    const enabledAutoMarketGroups = useMemo(
        () =>
            APD_MARKET_GROUP_OPTIONS.filter(option => config.marketGroups[option.value]).map(option => option.label),
        [config.marketGroups]
    );
    const armedPatterns = useMemo(
        () =>
            summary.markets.reduce(
                (total, market) => total + market.patterns.filter(pattern => pattern.state === 'armed').length,
                0
            ),
        [summary.markets]
    );

    const stopDrawer = useCallback(
        (reason: string) => {
            try {
                run_panel?.setIsRunning(false);
                run_panel?.setHasOpenContract(false);
                run_panel?.setContractStage(contract_stages.NOT_RUNNING);
            } catch {
                /* The APD runtime remains authoritative even if drawer state fails. */
            }
            safeEmit('bot.trade_again', false);
            if (reason) safeEmit('ui.log.success', { log_type: LogTypes.SELL, extra: { sold_for: reason } });
        },
        [run_panel]
    );

    useEffect(() => {
        let cancelled = false;
        const applyReleaseAccess = (access: SuperIntelligenceReleaseAccess) => {
            if (cancelled) return;
            superIntelligenceService.setReleaseAccess(access);
            setSuperReleaseAccess(access);
            setSuperReleaseResolved(true);
            setSuperReport(superIntelligenceService.getStatusReport());
        };
        const loadReleaseAccess = async () => {
            applyReleaseAccess(await getSuperIntelligenceReleaseAccess(client.loginid || ''));
        };
        const handleSettingsChanged = (event: Event) => {
            const key = (event as CustomEvent<{ key?: string }>).detail?.key;
            if (!key || APD_SI_RELEASE_SETTING_KEYS.includes(key as (typeof APD_SI_RELEASE_SETTING_KEYS)[number])) {
                setSuperReleaseResolved(false);
                void loadReleaseAccess();
            }
        };

        superIntelligenceService.setReleaseAccess({ ...CLOSED_SUPER_INTELLIGENCE_RELEASE });
        setSuperReleaseAccess({ ...CLOSED_SUPER_INTELLIGENCE_RELEASE });
        setSuperReleaseResolved(false);
        setSuperReport(superIntelligenceService.getStatusReport());
        void loadReleaseAccess();
        const refreshTimer = window.setInterval(loadReleaseAccess, 30_000);
        window.addEventListener(APP_SETTINGS_CHANGED_EVENT, handleSettingsChanged);
        return () => {
            cancelled = true;
            window.clearInterval(refreshTimer);
            window.removeEventListener(APP_SETTINGS_CHANGED_EVENT, handleSettingsChanged);
        };
    }, [client.loginid]);

    useEffect(() => {
        const runtime = new APDRuntime({
            api: () => api_base.api as unknown as DerivApi,
            getBalance: () => Number(client.balance) || 0,
            getCurrency: () => client.currency || 'USD',
            getLoginId: () => client.loginid || '',
            onSummary: nextSummary => {
                setSummary(nextSummary);
                runningRef.current = nextSummary.runState !== 'stopped';
                if (nextSummary.runState === 'stopped') {
                    setActiveRunMode(null);
                    activeRunModeRef.current = null;
                    activeRunConfigRef.current = null;
                    autoDrawerRevealedRef.current = false;
                    stopDrawer(nextSummary.stopReason || 'APD stopped.');
                } else {
                    try {
                        run_panel?.setHasOpenContract(nextSummary.activeTrades > 0);
                    } catch {
                        /* non-critical */
                    }
                }
            },
            onEvent: event => {
                setEvents(previous => [event, ...previous].slice(0, 200));
                if (event.name === 'APD_EXECUTION_PURCHASED') {
                    if (activeRunModeRef.current === 'auto' && !autoDrawerRevealedRef.current) {
                        autoDrawerRevealedRef.current = true;
                        run_panel?.toggleDrawer(true);
                    }
                    safeEmit('ui.log.success', {
                        log_type: LogTypes.PURCHASE,
                        extra: {
                            longcode: event.details?.longcode || event.message,
                            transaction_id: event.details?.transactionId || event.details?.contractId,
                        },
                    });
                } else if (event.name === 'APD_TRADE_SETTLED') {
                    safeEmit('ui.log.success', { log_type: LogTypes.SELL, extra: { message: event.message } });
                    if (activeRunModeRef.current === 'auto') {
                        const profit = Number(event.details?.profit ?? 0);
                        const soundId = profit > 0 ? 'earned-money' : profit < 0 ? 'error' : '';
                        const sound = soundId ? document.getElementById(soundId) : null;
                        if (sound instanceof HTMLAudioElement) {
                            sound.currentTime = 0;
                            try {
                                const playback = sound.play();
                                if (playback) void playback.catch(() => undefined);
                            } catch {
                                /* Audio is optional and must never affect settlement routing. */
                            }
                        }
                    }
                } else if (event.name === 'APD_EXECUTION_REJECTED' && !/dry run/i.test(event.message)) {
                    journal?.onError(event.message);
                }
            },
            onContract: contract => safeEmit('bot.contract', contract),
            onContractStatus: contract => safeEmit('contract.status', contract),
            intelligence: intelligenceController,
            superIntelligence: superIntelligenceController,
        });
        runtimeRef.current = runtime;
        return () => {
            const wasRunning = runningRef.current;
            runningRef.current = false;
            runtime.dispose();
            runtimeRef.current = null;
            if (wasRunning) stopDrawer('APD workspace closed.');
        };
    }, [client, journal, run_panel, stopDrawer]);

    useEffect(() => {
        const timer = setTimeout(() => saveAPDConfig(config), 150);
        return () => clearTimeout(timer);
    }, [config]);

    useEffect(() => {
        const timer = setTimeout(() => saveAPDAutoModeConfig(autoConfig), 150);
        return () => clearTimeout(timer);
    }, [autoConfig]);

    useEffect(() => {
        if (!run_panel) return;
        const stopFromRunning = reaction(
            () => run_panel.is_running,
            active => {
                if (!active && runningRef.current) runtimeRef.current?.stop('Stopped from the execution drawer.');
            }
        );
        const stopFromStage = reaction(
            () => run_panel.contract_stage,
            stage => {
                if (stage === contract_stages.IS_STOPPING && runningRef.current) {
                    runtimeRef.current?.stop('Stopped from the execution drawer.');
                }
            }
        );
        return () => {
            stopFromRunning();
            stopFromStage();
        };
    }, [run_panel]);

    useEffect(() => {
        const unsubscribe = intelligenceService.subscribe(() =>
            setIntelligenceReport(intelligenceService.getStatusReport())
        );
        intelligenceService.onNotice(message => {
            setEvents(previous =>
                [{ name: 'APD_INTELLIGENCE', timestamp: Date.now(), message }, ...previous].slice(0, 200)
            );
        });
        return () => {
            unsubscribe();
            intelligenceService.onNotice(null);
            intelligenceService.flush();
            // Lifecycle hardening: suspend AMI background learning when the
            // user navigates away from APD. Releases standalone tick
            // subscriptions and clears per-market workers. User settings
            // (enabled flag, market groups) are preserved — the
            // activateMarkets effect re-activates learning on remount.
            intelligenceService.deactivateLearning();
        };
    }, []);

    useEffect(() => {
        const unsubscribe = superIntelligenceService.subscribe(() =>
            setSuperReport(superIntelligenceService.getStatusReport())
        );
        superIntelligenceService.onNotice(message => {
            setEvents(previous =>
                [{ name: 'APD_INTELLIGENCE', timestamp: Date.now(), message }, ...previous].slice(0, 200)
            );
        });
        return () => {
            unsubscribe();
            superIntelligenceService.onNotice(null);
            superIntelligenceService.flush();
            // Lifecycle hardening: suspend Super Intelligence background
            // learning when the user navigates away from APD. Releases
            // standalone tick subscriptions, clears the age heartbeat
            // interval, and flushes data. User settings (enabled, learning,
            // research toggles) are preserved — the syncScope effect
            // re-enters learning infrastructure on remount.
            superIntelligenceService.suspendForNavigation();
        };
    }, []);

    useEffect(() => {
        if (!selectedIntelligenceMarket && intelligenceReport.markets.length) {
            setSelectedIntelligenceMarket(intelligenceReport.markets[0].symbol);
        }
    }, [intelligenceReport.markets, selectedIntelligenceMarket]);

    // Lightweight 1 Hz refresh so relative ages stay honest while visible.
    const [, setAgeTick] = useState(0);
    useEffect(() => {
        if (!intelligenceReport.enabled) return;
        const timer = setInterval(() => setAgeTick(value => value + 1), 1_000);
        return () => clearInterval(timer);
    }, [intelligenceReport.enabled]);

    /**
     * Continuous-learning lifecycle (document sections 5/9/35): the toggle —
     * not the APD Start button — owns learning. Whenever Adaptive Market
     * Intelligence is enabled (including straight after a reload), resolve
     * the configured digit markets and activate/resume their learning workers
     * with standalone shared-socket streams. Bounded readiness retries cover
     * the authenticated/API environment still warming up. Idempotent: running
     * markets are never duplicated or rehydrated.
     */
    const marketGroupsKey = useMemo(() => JSON.stringify(config.marketGroups), [config.marketGroups]);
    // S4 reconnect coordination: once the trading session has finished
    // re-warming (or is simply not warming), standalone feeds may resume.
    useEffect(() => {
        if (summary.runState === 'starting' || summary.runState === 'warming_up') return;
        marketStreamManager.endReconnect();
    }, [summary.runState]);
    useEffect(() => {
        if (!intelligenceReport.enabled) return; // disabled ⇒ deactivateLearning already ran
        let cancelled = false;
        let attempts = 0;
        const activate = async () => {
            while (!cancelled && attempts < 12) {
                attempts += 1;
                try {
                    const markets = (await discoverDigitMarkets())
                        .map(market => market.symbol)
                        .filter(symbol => isAPDMarketEnabled(config, symbol));
                    if (markets.length) {
                        if (client.loginid) intelligenceService.setAuthenticatedUser(client.loginid);
                        intelligenceService.activateMarkets(markets);
                        return;
                    }
                } catch {
                    /* environment not ready yet — bounded retry */
                }
                await new Promise(resolve => setTimeout(resolve, 5_000));
            }
        };
        void activate();
        return () => {
            cancelled = true;
        };
    }, [intelligenceReport.enabled, client.loginid, marketGroupsKey]);

    // Super Intelligence continuous-learning lifecycle: owned by ITS OWN
    // toggles, independent of APD Start/Stop (same law as AMI learning).
    useEffect(() => {
        if (!superReport.enabled || !superReport.learning) return;
        let cancelled = false;
        let attempts = 0;
        const activate = async () => {
            while (!cancelled && attempts < 12) {
                attempts += 1;
                try {
                    const markets = (await discoverDigitMarkets())
                        .map(market => market.symbol)
                        .filter(symbol => isAPDMarketEnabled(config, symbol));
                    if (markets.length) {
                        if (client.loginid) superIntelligenceService.setAuthenticatedUser(client.loginid);
                        superIntelligenceService.syncScope(markets, new Set());
                        return;
                    }
                } catch {
                    /* environment not ready yet — bounded retry */
                }
                await new Promise(resolve => setTimeout(resolve, 5_000));
            }
        };
        void activate();
        return () => {
            cancelled = true;
        };
    }, [superReport.enabled, superReport.learning, client.loginid, marketGroupsKey]);

    const refreshSuper = useCallback(() => {
        setSuperReport(superIntelligenceService.getStatusReport());
    }, []);

    useEffect(
        () => () => {
            trendTrainingRunIdRef.current += 1;
            trendTrainingAbortRef.current?.abort();
            trendTrainingAbortRef.current = null;
        },
        []
    );

    useEffect(() => {
        trendTrainingRunIdRef.current += 1;
        trendTrainingAbortRef.current?.abort();
        trendTrainingAbortRef.current = null;
        setTrendTraining(INITIAL_TREND_TRAINING_STATE);
    }, [
        client.loginid,
        marketGroupsKey,
        superReport.enabled,
        superReport.learning,
        superReport.research,
        superReleaseAccess.researchAllowed,
    ]);

    const handleDigitTrendTraining = useCallback(async () => {
        if (summary.runState !== 'stopped') {
            setError('Stop APD before starting historical Digit Trend training.');
            return;
        }
        if (!superReport.enabled || !superReport.learning || !superReport.research) {
            setError('Enable Super Intelligence Learning and Research before starting Digit Trend training.');
            return;
        }
        const loginId = String(client.loginid || '');
        const api = api_base.api as unknown as DerivApi | undefined;
        if (!loginId || !api) {
            setError('Connect the Demo account before starting Digit Trend training.');
            return;
        }

        superIntelligenceService.setAuthenticatedUser(loginId);

        trendTrainingAbortRef.current?.abort();
        const controller = new AbortController();
        const runId = trendTrainingRunIdRef.current + 1;
        trendTrainingRunIdRef.current = runId;
        trendTrainingAbortRef.current = controller;
        const isCurrentTrainingRun = () =>
            trendTrainingRunIdRef.current === runId && trendTrainingAbortRef.current === controller;
        setError('');
        setTrendTraining({
            ...INITIAL_TREND_TRAINING_STATE,
            running: true,
            message: 'Discovering supported APD markets...',
        });

        try {
            const markets = (await discoverDigitMarkets())
                .filter(market => isAPDMarketEnabled(config, market.symbol))
                .map(market => ({ symbol: market.symbol, displayName: market.display_name }));
            if (!markets.length) throw new Error('No enabled APD digit markets are available for training.');

            const scheduler = new DigitTrendTrainingScheduler({
                fetchPage: async request => {
                    if (request.signal.aborted) throw new DOMException('Digit Trend training cancelled.', 'AbortError');
                    const response = await api.send({
                        ticks_history: request.symbol,
                        end: request.end,
                        style: 'ticks',
                        count: request.count,
                        adjust_start_time: 1,
                    });
                    if (response?.error) throw new Error(response.error.message || 'Digit history request failed.');
                    const prices = response?.history?.prices ?? [];
                    const times = response?.history?.times ?? [];
                    return prices.flatMap((quote, index) => {
                        const digit = getLastDigitForSymbol(quote, request.symbol);
                        const epoch = Number(times[index]);
                        const price = Number(quote);
                        return digit === null || !Number.isFinite(epoch) || !Number.isFinite(price)
                            ? []
                            : [{ digit, epoch, price }];
                    });
                },
                persistRecord: record => {
                    if (!isCurrentTrainingRun() || controller.signal.aborted) return;
                    superIntelligenceService.recordDigitTrendTraining(record);
                },
                onProgress: progress => {
                    if (!isCurrentTrainingRun() || controller.signal.aborted) return;
                    setTrendTraining({
                        running: true,
                        symbol: progress.symbol,
                        marketIndex: progress.marketIndex + 1,
                        marketCount: progress.marketCount,
                        collectedTicks: progress.collectedTicks,
                        message: `Training ${progress.symbol} (${progress.marketIndex + 1}/${progress.marketCount})`,
                    });
                },
            });
            const records = await scheduler.train(markets, controller.signal);
            if (!isCurrentTrainingRun() || controller.signal.aborted) return;
            const mature = records.filter(record => record.mature).length;
            setTrendTraining({
                running: false,
                symbol: '',
                marketIndex: markets.length,
                marketCount: markets.length,
                collectedTicks: 0,
                message: `Training complete: ${mature}/${markets.length} markets produced mature evidence.`,
            });
            setEvents(previous =>
                [
                    {
                        name: 'APD_INTELLIGENCE',
                        timestamp: Date.now(),
                        message: `Digit Trend training completed sequentially for ${markets.length} markets; ${mature} passed integrity and freshness gates.`,
                    },
                    ...previous,
                ].slice(0, 200)
            );
        } catch (trainingError) {
            if (!isCurrentTrainingRun()) return;
            const cancelled = trainingError instanceof DOMException && trainingError.name === 'AbortError';
            setTrendTraining({
                ...INITIAL_TREND_TRAINING_STATE,
                message: cancelled
                    ? 'Digit Trend training cancelled cleanly.'
                    : trainingError instanceof Error
                      ? trainingError.message
                      : 'Digit Trend training failed.',
            });
        } finally {
            if (trendTrainingAbortRef.current === controller) trendTrainingAbortRef.current = null;
        }
    }, [client.loginid, config, summary.runState, superReport.enabled, superReport.learning, superReport.research]);

    const handleSuperJournalDownload = () => {
        const markdown = superIntelligenceService.getJournalMarkdown();
        const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
        const anchor = document.createElement('a');
        anchor.href = URL.createObjectURL(blob);
        anchor.download = 'apd-super-intelligence-journal.md';
        anchor.click();
        URL.revokeObjectURL(anchor.href);
    };

    const handleSuperExport = () => {
        const blob = new Blob([superIntelligenceService.exportSnapshotJson()], {
            type: 'application/json;charset=utf-8',
        });
        const anchor = document.createElement('a');
        anchor.href = URL.createObjectURL(blob);
        anchor.download = 'apd-super-intelligence-snapshot.json';
        anchor.click();
        URL.revokeObjectURL(anchor.href);
    };

    const handleIntelligenceToggle = (checked: boolean) => {
        intelligenceService.setEnabled(checked);
        setIntelligenceReport(intelligenceService.getStatusReport());
    };

    const [decisionControlEnabled, setDecisionControlEnabled] = useState(() =>
        intelligenceService.isDecisionControlEnabled()
    );

    const handleDecisionControlToggle = (checked: boolean) => {
        const accepted = intelligenceService.setDecisionControl(checked);
        if (accepted) {
            setDecisionControlEnabled(intelligenceService.isDecisionControlEnabled());
        } else {
            setError('Enable Adaptive Market Intelligence before enabling Adaptive Decision Control.');
        }
        setIntelligenceReport(intelligenceService.getStatusReport());
    };

    const handleDailySnapshotDownload = () => {
        try {
            const markdown = buildMarkdownDailySnapshot(
                intelligenceService.getDailySnapshot(),
                intelligenceReport,
                intelligenceService.getDecisionLog()
            );
            const blob = new Blob([markdown], { type: 'text/markdown' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `apd-intelligence-${intelligenceService.getDailySnapshot()?.date ?? new Date().toISOString().slice(0, 10)}.md`;
            anchor.click();
            URL.revokeObjectURL(url);
        } catch {
            /* export is best-effort and never affects memory */
        }
    };

    const handleIntelligenceExport = () => {
        try {
            const blob = new Blob([JSON.stringify(intelligenceService.exportSnapshot(), null, 4)], {
                type: 'application/json',
            });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `apd-intelligence-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
            anchor.click();
            URL.revokeObjectURL(url);
        } catch {
            /* export is best-effort */
        }
    };

    const handleIntelligenceClear = () => {
        if (!window.confirm('Clear all learned Adaptive Market Intelligence data? This cannot be undone.')) return;
        intelligenceService.clearLearnedData();
        setIntelligenceReport(intelligenceService.getStatusReport());
    };

    const selectedMarketInsight =
        intelligenceReport.markets.find(market => market.symbol === selectedIntelligenceMarket) ??
        intelligenceReport.markets[0] ??
        null;

    /**
     * Prefer the market with the LATEST KNOWN EXECUTED candidate: while the
     * intelligence keeps learning continuously, executions may be sparse — so
     * when the current minute has no execution, the card follows the most
     * recent executed market on record instead of an unrelated one. Manual
     * selection still wins until another execution occurs elsewhere.
     */
    const lastFollowedActivityRef = useRef(0);
    useEffect(() => {
        let newest: { symbol: string; at: number } | null = null;
        intelligenceReport.markets.forEach(market => {
            if (market.lastExecutedAt && (!newest || market.lastExecutedAt > newest.at)) {
                newest = { symbol: market.symbol, at: market.lastExecutedAt };
            }
            market.recentActivity.forEach(event => {
                if (event.kind === 'signal_seen') return; // executions matter most
                if (!newest || event.at > newest.at) newest = { symbol: market.symbol, at: event.at };
            });
        });
        const latestExecution = newest as { symbol: string; at: number } | null;
        if (latestExecution && latestExecution.at > lastFollowedActivityRef.current) {
            lastFollowedActivityRef.current = latestExecution.at;
            setSelectedIntelligenceMarket(latestExecution.symbol);
        }
    }, [intelligenceReport.markets]);

    const updateConfig = <K extends keyof APDConfig>(key: K, value: APDConfig[K]) => {
        if (controlsLocked) return;
        setConfig(previous => mergeAPDConfig({ ...previous, [key]: value }));
        setError('');
    };

    const updatePrediction = (index: number, updater: (target: APDPredictionTarget) => APDPredictionTarget) => {
        if (controlsLocked) return;
        setConfig(previous => ({
            ...previous,
            predictions: previous.predictions.map((target, targetIndex) =>
                targetIndex === index ? updater(target) : target
            ),
        }));
        setError('');
    };

    const togglePrediction = (index: number) => {
        const target = config.predictions[index];
        if (target.enabled && config.predictions.filter(item => item.enabled).length === 1) {
            setError('APD requires at least one enabled prediction.');
            return;
        }
        updatePrediction(index, item => ({ ...item, enabled: !item.enabled }));
    };

    const removePrediction = (index: number) => {
        const target = config.predictions[index];
        if (target.enabled && config.predictions.filter(item => item.enabled).length === 1) {
            setError('Enable another prediction before removing the last active target.');
            return;
        }
        updateConfig(
            'predictions',
            config.predictions.filter((_, targetIndex) => targetIndex !== index)
        );
    };

    const addPrediction = (event?: React.FormEvent<HTMLFormElement>) => {
        event?.preventDefault();
        const barrier = Math.round(newBarrier);
        if (
            (newKind === 'over' && (!Number.isFinite(barrier) || barrier < 0 || barrier > 8)) ||
            (newKind === 'under' && (!Number.isFinite(barrier) || barrier < 1 || barrier > 9))
        ) {
            setError(
                newKind === 'over' ? 'Over requires a barrier from 0 to 8.' : 'Under requires a barrier from 1 to 9.'
            );
            return;
        }
        const id =
            newKind === 'over' || newKind === 'under'
                ? `${newKind}:${barrier}`
                : newKind === 'differs'
                  ? `differs:${newRank}`
                  : newKind;
        const existingIndex = config.predictions.findIndex(target => target.id === id);
        if (existingIndex >= 0) {
            if (!config.predictions[existingIndex].enabled) {
                updatePrediction(existingIndex, target => ({ ...target, enabled: true }));
                setIsContractPickerOpen(false);
                return;
            }
            setError(`${predictionLabel(config.predictions[existingIndex])} is already configured.`);
            return;
        }
        const target: APDPredictionTarget = {
            id,
            enabled: true,
            kind: newKind,
            barrier: newKind === 'over' || newKind === 'under' ? barrier : undefined,
            rank: newKind === 'differs' ? newRank : undefined,
            moneyManagement: {
                enabled: false,
                type: 'none',
                parameter: getPredictionDefaultMmParameter(newKind, barrier),
                activationTrigger: 'loss',
                activationCount: 1,
                cwrRecoveryMode: 'martingale',
                cwrRecoveryParameter: 2,
            },
        };
        updateConfig('predictions', [...config.predictions, target]);
        setIsContractPickerOpen(false);
    };

    const handleStart = async (mode: APDOperatingMode) => {
        if (!runtimeRef.current || isRunning || isStarting || trendTraining.running) return;
        const runtimeConfig = mode === 'auto' ? buildAutoModeRuntimeConfig(autoConfig, config) : config;
        const errors = mode === 'auto' ? validateAPDAutoModeConfig(autoConfig, config) : validateAPDConfig(config);
        if (errors.length) {
            setError(errors[0]);
            return;
        }
        setError('');
        setEvents([]);
        setIsStarting(true);
        try {
            summary_card?.clear?.();
            const summaryHandler = summary_card?.onBotContractEvent;
            const transactionHandler = transactions?.onBotContractEvent;
            if (summaryHandler) {
                observer.unregister('bot.contract', summaryHandler);
                observer.register('bot.contract', summaryHandler);
            }
            if (transactionHandler) {
                observer.unregister('bot.contract', transactionHandler);
                observer.register('bot.contract', transactionHandler);
            }
            run_panel?.setIsRunning(true);
            run_panel?.setHasOpenContract(false);
            run_panel?.setContractStage(contract_stages.RUNNING);
            if (mode === 'manual') run_panel?.toggleDrawer(true);
            autoDrawerRevealedRef.current = false;
            activeRunModeRef.current = mode;
            activeRunConfigRef.current = runtimeConfig;
            setActiveRunMode(mode);
            runningRef.current = true;
            await runtimeRef.current.start(runtimeConfig);
        } catch (startError) {
            const message = startError instanceof Error ? startError.message : 'APD could not start.';
            setError(message);
            runtimeRef.current.stop(message);
        } finally {
            setIsStarting(false);
        }
    };

    const handleStop = () => {
        const reason = 'Stopped by user.';
        setIsStarting(false);
        const runtime = runtimeRef.current;
        runtime?.stop(reason);
        if (runtime) setSummary(runtime.getSummary());
        if (runningRef.current) {
            runningRef.current = false;
            stopDrawer(reason);
        }
    };

    const handleResetActivity = () => {
        if (isRunning || isStarting || trendTraining.running || summary.activeTrades > 0) return;
        setSummary({ ...INITIAL_SUMMARY });
        setEvents([]);
        setError('');
        run_panel?.setActiveTabIndex(0);
    };

    const handleChangeMode = () => {
        if (isRunning || isStarting || trendTraining.running || summary.activeTrades > 0) return;
        setOperatingMode(null);
        setError('');
    };

    const handleAutoLiveTrendFilterChange = (enabled: boolean) => {
        if (activeRunModeRef.current !== 'auto' || !runtimeRef.current?.setTrendFilterEnabled(enabled)) {
            setError('Digit Trend Filter can only change while Auto APD is scanning without an active contract.');
            return;
        }
        setAutoConfig(current => mergeAPDAutoModeConfig({ ...current, trendFilterEnabled: enabled }));
        if (activeRunConfigRef.current) {
            activeRunConfigRef.current = { ...activeRunConfigRef.current, trendFilterEnabled: enabled };
        }
        setError('');
    };

    const visibleConfigErrors = operatingMode === 'auto' ? autoConfigErrors : configErrors;
    const trendFilterActive = isRunning
        ? Boolean(
              activeRunConfigRef.current?.trendFilterEnabled ??
                  (operatingMode === 'auto' ? autoConfig.trendFilterEnabled : config.trendFilterEnabled)
          )
        : operatingMode === 'auto'
          ? autoConfig.trendFilterEnabled
          : config.trendFilterEnabled;

    if (!operatingMode) return <APDModeGateway onSelect={setOperatingMode} />;

    const showAutoSessionData =
        operatingMode === 'auto' &&
        activeRunMode === 'auto' &&
        (isRunning || summary.markets.length > 0 || summary.totalTrades > 0);
    const liveMarketsTable = (
        <div className='apd-market-table' role='table'>
            <div className='apd-market-table__head' role='row'>
                <span>Market</span>
                <span>Ticks</span>
                <span>Digit</span>
                <span>State</span>
                <span>Trend Type</span>
                <span>Best pattern</span>
            </div>
            {summary.markets.length ? (
                summary.markets.map(market => {
                    const best = market.patterns[0];
                    return (
                        <div className='apd-market-table__row' role='row' key={market.symbol}>
                            <span>
                                <strong>{market.displayName}</strong>
                                <small>{market.symbol}</small>
                            </span>
                            <span>{market.tickCount}</span>
                            <span className='apd-digit'>{market.latestDigit ?? '-'}</span>
                            <span>{market.state.replace('_', ' ')}</span>
                            <span>{trendFilterActive ? formatTrendType(market.trend) : 'Off'}</span>
                            <span>
                                {best
                                    ? `${best.target.label} via ${best.trigger} · ${(best.confidence * 100).toFixed(1)}%`
                                    : 'Scanning'}
                            </span>
                        </div>
                    );
                })
            ) : (
                <div className='apd-empty'>Start APD to initialize independent market workers.</div>
            )}
        </div>
    );

    return (
        <main className='apd-workspace'>
            <header className='apd-workspace__header'>
                <div>
                    <span className='apd-workspace__eyebrow'>Digit intelligence</span>
                    <h1>Auto Pattern Detector</h1>
                </div>
                <div className='apd-workspace__run-controls'>
                    <button
                        type='button'
                        className='apd-button apd-button--quiet'
                        onClick={handleChangeMode}
                        disabled={isRunning || isStarting || trendTraining.running || summary.activeTrades > 0}
                    >
                        <ArrowLeft size={16} /> Change mode
                    </button>
                    <span className={`apd-status apd-status--${summary.runState}`}>
                        {summary.runState.replace('_', ' ')}
                    </span>
                    {operatingMode === 'manual' && (
                        <button
                            type='button'
                            className='apd-button apd-button--quiet'
                            onClick={handleResetActivity}
                            disabled={isRunning || isStarting || trendTraining.running || summary.activeTrades > 0}
                        >
                            <RotateCcw size={16} /> Reset activity
                        </button>
                    )}
                    {isRunning && operatingMode === 'manual' ? (
                        <button type='button' className='apd-button apd-button--stop' onClick={handleStop}>
                            <Square size={16} fill='currentColor' /> Stop
                        </button>
                    ) : operatingMode === 'manual' ? (
                        <button
                            type='button'
                            className='apd-button apd-button--start'
                            onClick={() => void handleStart('manual')}
                            disabled={isStarting || trendTraining.running || configErrors.length > 0}
                        >
                            <Radar size={17} /> {isStarting ? 'Starting' : 'Start APD'}
                        </button>
                    ) : null}
                </div>
            </header>

            {(error || visibleConfigErrors.length > 0) && (
                <div className='apd-workspace__error' role='alert'>
                    {error || visibleConfigErrors[0]}
                </div>
            )}

            {operatingMode === 'manual' && (
            <section className='apd-metrics' aria-label='APD session status'>
                <div>
                    <span>Markets</span>
                    <strong>{summary.markets.length}</strong>
                </div>
                <div>
                    <span>Armed</span>
                    <strong>{armedPatterns}</strong>
                </div>
                <div>
                    <span>Active</span>
                    <strong>{summary.activeTrades}</strong>
                </div>
                <div>
                    <span>Trades</span>
                    <strong>{summary.totalTrades}</strong>
                </div>
                <div>
                    <span>Wins / Losses</span>
                    <strong>
                        {summary.wins} / {summary.losses}
                    </strong>
                </div>
                <div>
                    <span>Session P/L</span>
                    <strong className={summary.sessionPnl < 0 ? 'is-negative' : 'is-positive'}>
                        {summary.sessionPnl.toFixed(2)}
                    </strong>
                </div>
            </section>
            )}

            {operatingMode === 'manual' ? (
                <>
            <section className='apd-section'>
                <div className='apd-section__heading'>
                    <div>
                        <ShieldCheck size={20} />
                        <h2>Trade Settings</h2>
                    </div>
                    <label className='apd-toggle'>
                        <input
                            type='checkbox'
                            checked={config.dryRun}
                            disabled={controlsLocked}
                            onChange={event => updateConfig('dryRun', event.target.checked)}
                        />
                        <span /> Simulation only
                    </label>
                </div>
                <div className='apd-form-grid'>
                    <label>
                        Stake mode
                        <select
                            value={config.stakeMode}
                            disabled={controlsLocked}
                                    onChange={event =>
                                        updateConfig('stakeMode', event.target.value as APDConfig['stakeMode'])
                                    }
                        >
                            <option value='fixed'>Fixed stake</option>
                            <option value='percentage'>% of balance</option>
                        </select>
                    </label>
                    {config.stakeMode === 'fixed' ? (
                        <label>
                            Base stake
                            <APDNumericInput
                                min={APD_MIN_STAKE}
                                step='0.01'
                                value={config.baseStake}
                                disabled={controlsLocked}
                                onChange={event => updateConfig('baseStake', numericValue(event.target.value))}
                            />
                        </label>
                    ) : (
                        <label>
                            Balance percentage
                            <APDNumericInput
                                min='0.01'
                                max='100'
                                step='0.01'
                                value={config.percentageStake}
                                disabled={controlsLocked}
                                        onChange={event =>
                                            updateConfig('percentageStake', numericValue(event.target.value))
                                        }
                            />
                        </label>
                    )}
                    <label>
                        Duration (ticks)
                        <APDNumericInput
                            min='1'
                            max='10'
                            step='1'
                            value={config.duration}
                            disabled={controlsLocked}
                            onChange={event => updateConfig('duration', numericValue(event.target.value))}
                        />
                    </label>
                    <label>
                        Tick history
                        <APDNumericInput
                            min={APD_MIN_HISTORY}
                            max={APD_MAX_HISTORY}
                            step='100'
                            value={config.historySize}
                            disabled={controlsLocked}
                            onChange={event => updateConfig('historySize', numericValue(event.target.value))}
                        />
                    </label>
                    <label>
                        Take profit
                        <APDNumericInput
                            min='0'
                            step='0.01'
                            value={config.takeProfit}
                            disabled={controlsLocked}
                            onChange={event => updateConfig('takeProfit', numericValue(event.target.value))}
                        />
                    </label>
                    <label>
                        Stop loss
                        <APDNumericInput
                            min='0'
                            step='0.01'
                            value={config.stopLoss}
                            disabled={controlsLocked}
                            onChange={event => updateConfig('stopLoss', numericValue(event.target.value))}
                        />
                    </label>
                    <label>
                        Trade limit
                        <APDNumericInput
                            min='0'
                            step='1'
                            value={config.tradeLimit}
                            disabled={controlsLocked}
                            onChange={event => updateConfig('tradeLimit', numericValue(event.target.value))}
                        />
                    </label>
                    <label>
                        Maximum active trades
                        <APDNumericInput
                            min='0'
                            step='1'
                            value={config.maximumActiveTrades}
                            disabled={controlsLocked}
                                    onChange={event =>
                                        updateConfig('maximumActiveTrades', numericValue(event.target.value))
                                    }
                        />
                    </label>
                    <label>
                        Recovery entry
                        <select
                            value={config.recoveryMode}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('recoveryMode', event.target.value as APDConfig['recoveryMode'])
                            }
                        >
                            <option value='immediate'>Immediate recovery</option>
                            <option value='matching_signal'>Wait for matching signal</option>
                            <option value='systematic'>Systematic recovery</option>
                        </select>
                    </label>
                    {config.recoveryMode === 'immediate' && (
                        <label>
                            Immediate recovery attempts
                            <APDNumericInput
                                min='1'
                                max='20'
                                step='1'
                                value={config.maximumImmediateRecoveryAttempts}
                                disabled={controlsLocked}
                                onChange={event =>
                                    updateConfig(
                                        'maximumImmediateRecoveryAttempts',
                                        numericValue(event.target.value, 1)
                                    )
                                }
                            />
                        </label>
                    )}
                    <label>
                        Maximum normal rounds
                        <APDNumericInput
                            min='1'
                            max='3'
                            step='1'
                            value={config.maximumNormalRounds}
                            disabled={controlsLocked}
                                    onChange={event =>
                                        updateConfig('maximumNormalRounds', numericValue(event.target.value))
                                    }
                        />
                    </label>
                    <div className='apd-toggle-control'>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                checked={config.trendFilterEnabled}
                                disabled={controlsLocked}
                                onChange={event => updateConfig('trendFilterEnabled', event.target.checked)}
                            />
                            <span />
                            Use Digit Trend Filter
                        </label>
                    </div>
                    <div className='apd-toggle-control'>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                checked={config.signalQualityFilterEnabled}
                                disabled={controlsLocked}
                                        onChange={event =>
                                            updateConfig('signalQualityFilterEnabled', event.target.checked)
                                        }
                            />
                            <span />
                            Signal quality filter
                        </label>
                    </div>
                    <div className='apd-signal-quality-fields' hidden={!config.signalQualityFilterEnabled}>
                        <label>
                            Minimum quality (%)
                            <APDNumericInput
                                min='1'
                                max='100'
                                step='0.1'
                                value={config.signalQualityMinimumPercent}
                                disabled={controlsLocked}
                                onChange={event =>
                                            updateConfig(
                                                'signalQualityMinimumPercent',
                                                numericValue(event.target.value, 75)
                                            )
                                }
                            />
                        </label>
                        <label>
                            Maximum quality (%)
                            <APDNumericInput
                                min='1'
                                max='100'
                                step='0.1'
                                value={config.signalQualityMaximumPercent}
                                disabled={controlsLocked}
                                onChange={event =>
                                            updateConfig(
                                                'signalQualityMaximumPercent',
                                                numericValue(event.target.value, 80)
                                            )
                                }
                            />
                        </label>
                    </div>
                </div>
                <fieldset className='apd-market-groups'>
                    <legend>Markets to monitor</legend>
                    <div className='apd-market-groups__header'>
                        <Text size='xxs' color='less-prominent'>
                            {
                                        APD_MARKET_GROUP_OPTIONS.filter(
                                            option => config.marketGroups?.[option.value] !== false
                                        ).length
                            }{' '}
                                    of {APD_MARKET_GROUP_OPTIONS.length} market groups monitored — uncheck a group to
                                    exclude its markets.
                        </Text>
                    </div>
                    <div className='acf-panel__group-list'>
                        {APD_MARKET_GROUP_OPTIONS.map(option => {
                            const isChecked = config.marketGroups?.[option.value] !== false;
                            return (
                                <div
                                    key={option.value}
                                    className={`acf-panel__group ${isChecked ? 'acf-panel__group--checked' : ''}`}
                                >
                                    <label className='acf-panel__toggle'>
                                        <input
                                            type='checkbox'
                                            checked={isChecked}
                                            disabled={controlsLocked}
                                            onChange={event =>
                                                updateConfig('marketGroups', {
                                                    ...DEFAULT_APD_CONFIG.marketGroups,
                                                    ...(config.marketGroups || {}),
                                                    [option.value]: event.target.checked,
                                                })
                                            }
                                        />
                                        <span>{option.label}</span>
                                    </label>
                                </div>
                            );
                        })}
                    </div>
                </fieldset>
            </section>

            <details className='apd-section' open>
                <summary>
                    <span>Contract Hunting Jobs</span>
                    <strong>{config.predictions.filter(target => target.enabled).length} active</strong>
                </summary>
                <div className='apd-target-actions'>
                    <button
                        type='button'
                        className='apd-button apd-button--secondary'
                        disabled={controlsLocked}
                        onClick={() => setIsContractPickerOpen(true)}
                    >
                        <Plus size={16} /> Add contract
                    </button>
                    <button
                        type='button'
                        className='apd-button apd-button--quiet'
                        disabled={controlsLocked}
                        onClick={() => setConfig(cloneDefaults())}
                    >
                        <RotateCcw size={16} /> Restore APD defaults
                    </button>
                </div>
                {isContractPickerOpen && (
                    <form
                        className='apd-target-add'
                        role='group'
                        aria-label='Add contract configuration'
                        onSubmit={addPrediction}
                    >
                        <label>
                            Contract type
                            <select
                                aria-label='Contract type'
                                value={newKind}
                                disabled={controlsLocked}
                                onChange={event => setNewKind(event.target.value as APDPredictionKind)}
                            >
                                <option value='over'>Over</option>
                                <option value='under'>Under</option>
                                <option value='differs'>Differs</option>
                                <option value='even'>Even</option>
                                <option value='odd'>Odd</option>
                            </select>
                        </label>
                        {(newKind === 'over' || newKind === 'under') && (
                            <label>
                                Barrier
                                <APDNumericInput
                                    aria-label='New barrier'
                                    min={newKind === 'over' ? 0 : 1}
                                    max={newKind === 'over' ? 8 : 9}
                                    value={newBarrier}
                                    disabled={controlsLocked}
                                    onChange={event => setNewBarrier(numericValue(event.target.value))}
                                />
                            </label>
                        )}
                        {newKind === 'differs' && (
                            <label>
                                Ranked digit
                                <select
                                    aria-label='Ranked digit target'
                                    value={newRank}
                                    disabled={controlsLocked}
                                    onChange={event => setNewRank(event.target.value as APDDiffersRank)}
                                >
                                    {rankOptions.map(option => (
                                        <option value={option.value} key={option.value}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                                <button
                                    type='submit'
                                    className='apd-button apd-button--secondary'
                                    disabled={controlsLocked}
                                >
                            <Plus size={16} /> Add selected contract
                        </button>
                        <button
                            type='button'
                            className='apd-icon-button'
                            title='Close contract chooser'
                            aria-label='Close contract chooser'
                            disabled={controlsLocked}
                            onClick={() => setIsContractPickerOpen(false)}
                        >
                            <X size={17} />
                        </button>
                    </form>
                )}
                <div className='apd-target-list'>
                    {config.predictions.map((target, index) => (
                        <article
                            className={`apd-target ${target.enabled ? '' : 'apd-target--disabled'}`}
                            key={`${target.id}:${index}`}
                        >
                            <div className='apd-target__identity'>
                                <label className='apd-toggle apd-toggle--compact'>
                                    <input
                                        aria-label={`${target.enabled ? 'Disable' : 'Enable'} ${predictionLabel(target)}`}
                                        type='checkbox'
                                        checked={target.enabled}
                                        disabled={controlsLocked}
                                        onChange={() => togglePrediction(index)}
                                    />
                                    <span />
                                </label>
                                <strong>{predictionLabel(target)}</strong>
                                <button
                                    type='button'
                                    className='apd-icon-button'
                                    title='Remove prediction'
                                    disabled={controlsLocked}
                                    onClick={() => removePrediction(index)}
                                >
                                    <Trash2 size={16} />
                                </button>
                            </div>
                            {target.kind === 'over' || target.kind === 'under' ? (
                                <>
                                    <label>
                                        Barrier
                                        <APDNumericInput
                                            min={target.kind === 'over' ? 0 : 1}
                                            max={target.kind === 'over' ? 8 : 9}
                                            step='1'
                                            value={target.barrier}
                                            disabled={controlsLocked}
                                            onChange={event => {
                                                const barrier = numericValue(event.target.value);
                                                updatePrediction(index, item => ({
                                                    ...item,
                                                    barrier,
                                                    id: `${item.kind}:${barrier}`,
                                                }));
                                            }}
                                        />
                                    </label>
                                    <label>
                                        Signal qualification digit
                                        <select
                                            value={
                                                target.signalQualificationDigit !== undefined
                                                    ? `${target.signalQualificationKind ?? target.kind}:${target.signalQualificationDigit}`
                                                    : ''
                                            }
                                            disabled={controlsLocked}
                                            onChange={event => {
                                                const raw = event.target.value;
                                                const [qualificationKind, qualificationDigit] = raw.split(':');
                                                updatePrediction(index, item => ({
                                                    ...item,
                                                    signalQualificationKind:
                                                        raw === ''
                                                            ? undefined
                                                            : (qualificationKind as 'over' | 'under'),
                                                    signalQualificationDigit:
                                                                raw === ''
                                                                    ? undefined
                                                                    : numericValue(qualificationDigit),
                                                }));
                                            }}
                                        >
                                            <option value=''>Same as prediction</option>
                                            {(['over', 'under'] as const).map(kind => (
                                                <optgroup label={kind === 'over' ? 'Over' : 'Under'} key={kind}>
                                                    {getSignalQualificationOptions(target)
                                                        .filter(option => option.kind === kind)
                                                        .map(option => (
                                                            <option
                                                                value={`${option.kind}:${option.digit}`}
                                                                key={`${option.kind}:${option.digit}`}
                                                            >
                                                                {option.kind === 'over' ? 'Over' : 'Under'}{' '}
                                                                {option.digit}
                                                            </option>
                                                        ))}
                                                </optgroup>
                                            ))}
                                        </select>
                                    </label>
                                </>
                            ) : target.kind === 'differs' ? (
                                <label>
                                    Ranked digit
                                    <select
                                        value={target.rank}
                                        disabled={controlsLocked}
                                        onChange={event => {
                                            const rank = event.target.value as APDDiffersRank;
                                                    updatePrediction(index, item => ({
                                                        ...item,
                                                        rank,
                                                        id: `differs:${rank}`,
                                                    }));
                                        }}
                                    >
                                        {rankOptions.map(option => (
                                            <option value={option.value} key={option.value}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            ) : (
                                <div />
                            )}
                            <label>
                                MM type
                                <select
                                            value={
                                                target.moneyManagement.enabled ? target.moneyManagement.type : 'none'
                                            }
                                    disabled={controlsLocked}
                                    onChange={event => {
                                        const type = event.target
                                            .value as APDPredictionTarget['moneyManagement']['type'];
                                        updatePrediction(index, item => ({
                                            ...item,
                                            moneyManagement: {
                                                ...item.moneyManagement,
                                                enabled: type !== 'none',
                                                type,
                                                parameter:
                                                    type === item.moneyManagement.type
                                                        ? item.moneyManagement.parameter
                                                        : getMmDefaultParam(type),
                                            },
                                        }));
                                    }}
                                >
                                    {MM_TYPE_OPTIONS.map(option => (
                                        <option value={option.value} key={option.value}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                                    {!['none', 'compound_win', 'compound_loss'].includes(
                                        target.moneyManagement.type
                                    ) && (
                                <label>
                                    {getMmParamLabel(target.moneyManagement.type)}
                                    <APDNumericInput
                                        min='0'
                                        step='0.01'
                                        value={target.moneyManagement.parameter}
                                        disabled={controlsLocked}
                                        onChange={event =>
                                            updatePrediction(index, item => ({
                                                ...item,
                                                moneyManagement: {
                                                    ...item.moneyManagement,
                                                    parameter: numericValue(event.target.value),
                                                },
                                            }))
                                        }
                                    />
                                </label>
                            )}
                            {target.moneyManagement.type !== 'none' && (
                                <label>
                                    Apply
                                    <select
                                        value={target.moneyManagement.activationTrigger}
                                        disabled={controlsLocked}
                                        onChange={event =>
                                            updatePrediction(index, item => ({
                                                ...item,
                                                moneyManagement: {
                                                    ...item.moneyManagement,
                                                    activationTrigger: event.target
                                                        .value as APDPredictionTarget['moneyManagement']['activationTrigger'],
                                                },
                                            }))
                                        }
                                    >
                                        {ACTIVATION_OPTIONS.map(option => (
                                            <option value={option.value} key={option.value}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                            {target.moneyManagement.type !== 'none' && (
                                <label>
                                    {target.moneyManagement.activationTrigger === 'drawdown' ||
                                    target.moneyManagement.activationTrigger === 'profit_target'
                                        ? 'Activation amount ($)'
                                        : 'Activation count'}
                                    <APDNumericInput
                                        min={
                                            target.moneyManagement.activationTrigger === 'drawdown' ||
                                            target.moneyManagement.activationTrigger === 'profit_target'
                                                ? '0.01'
                                                : '1'
                                        }
                                        step={
                                            target.moneyManagement.activationTrigger === 'drawdown' ||
                                            target.moneyManagement.activationTrigger === 'profit_target'
                                                ? '0.01'
                                                : '1'
                                        }
                                        value={target.moneyManagement.activationCount}
                                        disabled={controlsLocked}
                                        onChange={event =>
                                            updatePrediction(index, item => ({
                                                ...item,
                                                moneyManagement: {
                                                    ...item.moneyManagement,
                                                    activationCount:
                                                        item.moneyManagement.activationTrigger === 'drawdown' ||
                                                                item.moneyManagement.activationTrigger ===
                                                                    'profit_target'
                                                                    ? Math.max(
                                                                          0.01,
                                                                          numericValue(event.target.value, 0.01)
                                                                      )
                                                            : Math.max(
                                                                  1,
                                                                          Math.floor(
                                                                              numericValue(event.target.value, 1)
                                                                          )
                                                              ),
                                                },
                                            }))
                                        }
                                    />
                                </label>
                            )}
                            {target.moneyManagement.type === 'cwr' && (
                                <>
                                    <label>
                                        Recovery method
                                        <select
                                            value={target.moneyManagement.cwrRecoveryMode}
                                            disabled={controlsLocked}
                                            onChange={event => {
                                                const cwrRecoveryMode = event.target
                                                    .value as APDPredictionTarget['moneyManagement']['cwrRecoveryMode'];
                                                updatePrediction(index, item => ({
                                                    ...item,
                                                    moneyManagement: {
                                                        ...item.moneyManagement,
                                                        cwrRecoveryMode,
                                                        cwrRecoveryParameter:
                                                            getCwrRecoveryDefaultParam(cwrRecoveryMode),
                                                    },
                                                }));
                                            }}
                                        >
                                            {CWR_RECOVERY_OPTIONS.map(option => (
                                                <option value={option.value} key={option.value}>
                                                    {option.label}
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                    {target.moneyManagement.cwrRecoveryMode !== 'none' && (
                                        <label>
                                            {getCwrRecoveryParamLabel(target.moneyManagement.cwrRecoveryMode)}
                                            <APDNumericInput
                                                min='0'
                                                step='0.01'
                                                value={target.moneyManagement.cwrRecoveryParameter}
                                                disabled={controlsLocked}
                                                onChange={event =>
                                                    updatePrediction(index, item => ({
                                                        ...item,
                                                        moneyManagement: {
                                                            ...item.moneyManagement,
                                                                    cwrRecoveryParameter: numericValue(
                                                                        event.target.value
                                                                    ),
                                                        },
                                                    }))
                                                }
                                            />
                                        </label>
                                    )}
                                </>
                            )}
                        </article>
                    ))}
                </div>
            </details>

            <details className='apd-section'>
                <summary>
                    <span>Pattern Intelligence</span>
                    <strong>Calibrated</strong>
                </summary>
                <div className='apd-form-grid'>
                    <label>
                        Minimum observations
                        <APDNumericInput
                            min='10'
                            max={config.historySize}
                            value={config.detector.minimumObservations}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('detector', {
                                    ...config.detector,
                                    minimumObservations: numericValue(event.target.value),
                                })
                            }
                        />
                    </label>
                    <label>
                        Confidence threshold
                        <APDNumericInput
                            min='0.5'
                            max='0.99'
                            step='0.005'
                            value={config.detector.confidenceThreshold}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('detector', {
                                    ...config.detector,
                                    confidenceThreshold: numericValue(event.target.value),
                                })
                            }
                        />
                    </label>
                    <label>
                        Minimum edge
                        <APDNumericInput
                            min='0'
                            max='0.5'
                            step='0.005'
                            value={config.detector.minimumEdge}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('detector', {
                                    ...config.detector,
                                    minimumEdge: numericValue(event.target.value),
                                })
                            }
                        />
                    </label>
                    <label>
                        Context depth
                        <APDNumericInput
                            min='1'
                            max='3'
                            step='1'
                            value={config.detector.maximumContextDepth}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('detector', {
                                    ...config.detector,
                                    maximumContextDepth: numericValue(event.target.value),
                                })
                            }
                        />
                    </label>
                    <label>
                        Pattern age (ticks)
                        <APDNumericInput
                            min='10'
                            max='1000'
                            step='10'
                            value={config.detector.maximumPatternAgeTicks}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('detector', {
                                    ...config.detector,
                                    maximumPatternAgeTicks: numericValue(event.target.value),
                                })
                            }
                        />
                    </label>
                    <label>
                        Regime drift limit
                        <APDNumericInput
                            min='0.01'
                            max='1'
                            step='0.01'
                            value={config.detector.regimeChangeThreshold}
                            disabled={controlsLocked}
                            onChange={event =>
                                updateConfig('detector', {
                                    ...config.detector,
                                    regimeChangeThreshold: numericValue(event.target.value),
                                })
                            }
                        />
                    </label>
                </div>
            </details>

            <details className='apd-section apd-intel'>
                <summary>
                    <span>
                        <BrainCircuit size={20} />
                        APD Intelligence
                    </span>
                    <strong>{intelligenceReport.enabled ? 'Learning' : 'Off'}</strong>
                </summary>
                <div className='apd-intel__body'>
                    <div className='apd-intel__controls'>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                checked={intelligenceReport.enabled}
                                onChange={event => handleIntelligenceToggle(event.target.checked)}
                            />
                            <span />
                            Adaptive Market Intelligence
                        </label>
                        <div className='apd-intel__actions'>
                            <button
                                type='button'
                                className='apd-button apd-button--quiet'
                                disabled={!intelligenceReport.enabled}
                                onClick={handleIntelligenceExport}
                            >
                                <Download size={15} /> Export snapshot
                            </button>
                            <button
                                type='button'
                                className='apd-button apd-button--quiet'
                                disabled={!intelligenceReport.enabled}
                                onClick={handleIntelligenceClear}
                            >
                                <Trash2 size={15} /> Clear learned data
                            </button>
                        </div>
                    </div>

                    <div className={`apd-intel__decision ${decisionControlEnabled ? 'is-active' : ''}`}>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                disabled={!intelligenceReport.enabled}
                                checked={decisionControlEnabled}
                                onChange={event => handleDecisionControlToggle(event.target.checked)}
                            />
                            <span />
                            Adaptive Decision Control
                        </label>
                        <strong className='apd-intel__decision-status'>
                            {decisionControlEnabled
                                ? 'Adaptive Decision Control: ACTIVE'
                                : 'Adaptive Decision Control: OFF — APD baseline execution'}
                        </strong>
                        {decisionControlEnabled && (
                            <small>
                                        Mature learned evidence may now hold back qualified signals; contexts without
                                        mature evidence still use baseline APD execution.
                            </small>
                        )}
                    </div>

                    {(() => {
                        const differsReport = intelligenceReport.enabled
                            ? intelligenceService.getDiffersReport()
                            : null;
                        if (!differsReport) return null;
                        return (
                            <div
                                className={`apd-intel__decision apd-intel__differs ${
                                    differsReport.learningEnabled ? 'is-active' : ''
                                }`}
                            >
                                <label className='apd-toggle'>
                                    <input
                                        type='checkbox'
                                        disabled={!intelligenceReport.enabled}
                                        checked={differsReport.learningEnabled}
                                        onChange={event => {
                                            intelligenceService.setDiffersLearning(event.target.checked);
                                            setIntelligenceReport(intelligenceService.getStatusReport());
                                        }}
                                    />
                                    <span />
                                    Differs Intelligence Learning
                                </label>
                                <label className='apd-toggle'>
                                    <input
                                        type='checkbox'
                                        disabled={!differsReport.learningEnabled}
                                        checked={differsReport.decisionEnabled}
                                        onChange={event => {
                                            intelligenceService.setDiffersDecision(event.target.checked);
                                            setIntelligenceReport(intelligenceService.getStatusReport());
                                        }}
                                    />
                                    <span />
                                    Differs Decision Control
                                </label>
                                <strong className='apd-intel__decision-status'>
                                    {differsReport.decisionEnabled
                                        ? 'Differs Decision Control: ACTIVE'
                                        : differsReport.learningEnabled
                                          ? 'Differs learning active — baseline execution for Differs signals'
                                          : 'Differs Adapter: OFF — baseline APD behaviour'}
                                </strong>
                                <small>
                                    {differsReport.experiences} Differs experiences · {differsReport.wins}W /{' '}
                                    {differsReport.losses}L
                                    {differsReport.lastInsight ? ` · ${differsReport.lastInsight}` : ''}
                                </small>
                                {differsReport.learningEnabled && !differsReport.decisionEnabled && (
                                    <small>
                                                Learning without filtering — enable Differs Decision Control when the
                                                evidence is mature enough for you.
                                    </small>
                                )}
                            </div>
                        );
                    })()}

                    <p className='apd-intel__headline'>{intelligenceReport.headline}</p>
                    {intelligenceReport.enabled && (
                        <small className='apd-intel__status-detail'>
                            Status: {intelligenceReport.statusLabel}
                            {client.loginid ? '' : ' · waiting for authenticated session to persist learning'}
                        </small>
                    )}

                    {selectedMarketInsight && (
                        <div className='apd-intel__latest'>
                            <div className='apd-intel__market-picker'>
                                <label>
                                    Market
                                    <select
                                        value={selectedMarketInsight.symbol}
                                        onChange={event => setSelectedIntelligenceMarket(event.target.value)}
                                    >
                                        {intelligenceReport.markets.map(market => (
                                            <option value={market.symbol} key={market.symbol}>
                                                {market.symbol}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <small>
                                            {selectedMarketInsight.observations} observations ·{' '}
                                            {selectedMarketInsight.outcomes} completed outcomes
                                </small>
                            </div>
                            <h4>Latest Minute Intelligence</h4>
                            {(() => {
                                // Exchange-adjusted clock: the authoritative
                                // "now" per user timezone, immune to wrong
                                // device clocks (document requirement).
                                const serverNow = intelligenceService.estimateServerNow();
                                const currentMinuteStart = Math.floor(serverNow / 60_000) * 60_000;
                                const closesIn = Math.max(
                                    0,
                                    Math.round((currentMinuteStart + 60_000 - serverNow) / 1_000)
                                );
                                // The last closed candle is, by definition, the
                                // minute boundary immediately before the live
                                // one — always exchange time, rendered in the
                                // user's timezone. Its age counts ONLY the
                                // seconds elapsed inside the current minute
                                // (0–59, since each candle is 60 seconds).
                                const lastClosedMs = currentMinuteStart - 60_000;
                                const secondsSinceClose = Math.min(
                                    59,
                                    Math.max(0, Math.round((serverNow - currentMinuteStart) / 1_000))
                                );
                                const latestSec = selectedMarketInsight.latestMinuteAt ?? null;
                                const latestMs = latestSec !== null ? latestSec * 1_000 : null;
                                const isFresh = latestSec !== null && serverNow / 1_000 - latestSec <= 120;
                                return (
                                    <>
                                        <time>
                                                    Current minute {new Date(currentMinuteStart).toLocaleTimeString()} ·
                                                    closes in {closesIn}s
                                        </time>
                                        <time>
                                            Last closed candle {new Date(lastClosedMs).toLocaleTimeString()} ·{' '}
                                            {secondsSinceClose}s since close
                                        </time>
                                        {selectedMarketInsight.latestMinuteText ? (
                                            <>
                                                <time className={isFresh ? '' : 'apd-intel__stale'}>
                                                    {isFresh
                                                        ? 'Minute intelligence for the candle above'
                                                        : `Saved intelligence from ${latestMs ? new Date(latestMs).toLocaleTimeString() : '—'} (${formatRelativeAge(latestSec ?? 0, serverNow)}) — live minute building above`}
                                                </time>
                                                <p>{selectedMarketInsight.latestMinuteText}</p>
                                            </>
                                        ) : (
                                            <p className='apd-empty'>
                                                        No completed minute yet — conclusions appear here at every
                                                        one-minute close while learning is on.
                                            </p>
                                        )}
                                        {selectedMarketInsight.recentActivity.length > 0 && (
                                            <ul className='apd-intel__activity'>
                                                {selectedMarketInsight.recentActivity.map((event, index) => (
                                                    <li
                                                        key={`${event.kind}:${event.at}:${index}`}
                                                        className={`apd-intel__activity-item apd-intel__activity-item--${event.kind}`}
                                                    >
                                                        {describeActivity(event)}
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </>
                                );
                            })()}
                            {selectedMarketInsight.timeline.length > 1 && (
                                <details className='apd-intel__timeline'>
                                    <summary>Minute timeline ({selectedMarketInsight.timeline.length})</summary>
                                    <ul>
                                        {selectedMarketInsight.timeline.map(entry => (
                                            <li key={`${entry.minuteEndEpoch}:${entry.recordedAt}`}>
                                                <time>
                                                            {new Date(
                                                                entry.minuteEndEpoch * 1_000
                                                            ).toLocaleTimeString()}
                                                    {entry.partial ? ' · partial (excluded)' : ''}
                                                </time>
                                                <span>{entry.text}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </details>
                            )}
                            {selectedMarketInsight.topRelationships.length > 0 && (
                                <ul className='apd-intel__insights'>
                                    {selectedMarketInsight.topRelationships.slice(0, 3).map(relationship => (
                                        <li
                                            key={relationship.key}
                                            className={`apd-intel__insight apd-intel__insight--${relationship.stance}`}
                                        >
                                                    {relationship.summary} ·{' '}
                                                    {(relationship.recentWinRate * 100).toFixed(0)}% recent across ~
                                                    {relationship.sampleCount} outcomes.
                                        </li>
                                    ))}
                                </ul>
                            )}

                            {decisionControlEnabled && (
                                <details className='apd-intel__decisions' open>
                                    <summary>Decision Memory</summary>
                                    {(() => {
                                        const decisions = intelligenceService.getDecisionLog().slice(0, 8);
                                        return decisions.length ? (
                                            <ul className='apd-intel__decision-log'>
                                                {decisions.map(entry => (
                                                    <li
                                                        key={`${entry.activationId}:${entry.recordedAt}`}
                                                        className={`apd-intel__decision-item apd-intel__decision-item--${entry.state}`}
                                                    >
                                                                <time>
                                                                    {new Date(entry.recordedAt).toLocaleTimeString()}
                                                                </time>
                                                        <span>
                                                            {entry.symbol} ·{' '}
                                                            <strong>{entry.state.toUpperCase()}</strong>
                                                                    {entry.source !== 'none'
                                                                        ? ` (${entry.source})`
                                                                        : ''}{' '}
                                                                    · ~{entry.sampleCount} outcomes — {entry.reason}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : (
                                            <p className='apd-empty'>
                                                        No qualified signals evaluated yet while Decision Control is
                                                        active.
                                            </p>
                                        );
                                    })()}
                                </details>
                            )}
                        </div>
                    )}

                    {intelligenceReport.enabled && (
                        <div className='apd-intel__daily'>
                            <button
                                type='button'
                                className='apd-button apd-button--quiet'
                                onClick={handleDailySnapshotDownload}
                            >
                                <Download size={15} /> Download Intelligence Snapshot
                            </button>
                            <small>
                                        One clean daily snapshot with four-hour sections. Downloading never alters
                                        learning.
                            </small>
                        </div>
                    )}

                    {!intelligenceReport.enabled && (
                        <div className='apd-empty'>
                                    Enable Adaptive Market Intelligence to observe your markets minute by minute. While
                                    off, the APD runs exactly as before.
                        </div>
                    )}
                </div>
            </details>

            <details className='apd-section apd-intel'>
                <summary>
                    <span>
                        <Radar size={20} />
                        Super Intelligence
                    </span>
                    <strong>
                        {!superReleaseResolved
                            ? 'Checking account access'
                            : superReleaseAccess.sandboxAllowed
                              ? superReport.statusLabel
                              : 'Not available for this account'}
                    </strong>
                </summary>
                <div className='apd-intel__body'>
                    <div className='apd-intel__controls'>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                disabled={!superReleaseAccess.sandboxAllowed}
                                checked={superReport.enabled}
                                onChange={event => {
                                    superIntelligenceService.setEnabled(event.target.checked);
                                    setSuperReport(superIntelligenceService.getStatusReport());
                                }}
                            />
                            <span />
                            Super Intelligence
                        </label>
                    </div>

                    {superReleaseResolved && !superReleaseAccess.sandboxAllowed && (
                        <div className='apd-empty'>
                                    Super Intelligence research is not enabled for this account. Baseline APD remains
                                    fully available and unchanged.
                        </div>
                    )}

                    <div className={`apd-intel__decision ${superReport.enabled ? 'is-active' : ''}`}>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                disabled={!superReport.enabled}
                                checked={superReport.learning}
                                onChange={event => {
                                    superIntelligenceService.setLearning(event.target.checked);
                                    setSuperReport(superIntelligenceService.getStatusReport());
                                }}
                            />
                            <span />
                            Learning
                        </label>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                disabled={!superReport.learning}
                                checked={superReport.research}
                                onChange={event => {
                                    superIntelligenceService.setResearch(event.target.checked);
                                    setSuperReport(superIntelligenceService.getStatusReport());
                                }}
                            />
                            <span />
                            Research
                        </label>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                disabled={!superReport.learning || !superReleaseAccess.influenceAllowed}
                                checked={superReport.decisionInfluence}
                                onChange={event => {
                                    superIntelligenceService.setDecisionInfluence(event.target.checked);
                                    setSuperReport(superIntelligenceService.getStatusReport());
                                }}
                            />
                            <span />
                            Decision Influence
                        </label>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                disabled={
                                    !superReleaseAccess.influenceAllowed ||
                                    !(superReport.research && superReport.decisionInfluence)
                                }
                                checked={superReport.autoPromotion}
                                onChange={event => {
                                    superIntelligenceService.setAutoPromotion(event.target.checked);
                                    setSuperReport(superIntelligenceService.getStatusReport());
                                }}
                            />
                            <span />
                            Auto Promotion
                        </label>
                        <label className='apd-toggle'>
                            <input
                                type='checkbox'
                                        disabled={
                                            !superReleaseAccess.influenceAllowed || !superReport.decisionInfluence
                                        }
                                checked={superReport.allowHighRiskContractInfluence}
                                onChange={event => {
                                            superIntelligenceService.setAllowHighRiskContractInfluence(
                                                event.target.checked
                                            );
                                    setSuperReport(superIntelligenceService.getStatusReport());
                                }}
                            />
                            <span />
                            Allow higher-risk contract influence
                        </label>
                        {superReport.decisionInfluence && (
                            <small>
                                        Off keeps influence within Over 0-4 and Under 5-9. Turning it on still requires
                                        the selected barrier, stronger exact-proposal evidence, and current validation.
                            </small>
                        )}
                        {!superReleaseAccess.influenceAllowed && (
                            <small>
                                        Internal research release: Decision Influence remains unavailable for this
                                        cohort.
                            </small>
                        )}
                        <strong className='apd-intel__decision-status'>
                            {superReport.autoPromotion
                                ? 'Auto Promotion: ACTIVE'
                                : superReport.decisionInfluence
                                  ? 'Decision Influence armed — promoted knowledge may advise qualified opportunities'
                                  : superReport.learning
                                    ? 'Learning active — baseline APD execution untouched'
                                    : 'Super Intelligence modes off — baseline APD behaviour'}
                        </strong>
                        {superReleaseAccess.researchAllowed && (
                            <div className='apd-intel__daily'>
                                <button
                                    type='button'
                                    className='apd-button apd-button--quiet'
                                    disabled={
                                        !superReport.enabled ||
                                        !superReport.learning ||
                                        !superReport.research ||
                                        trendTraining.running ||
                                        summary.runState !== 'stopped'
                                    }
                                    onClick={() => void handleDigitTrendTraining()}
                                >
                                    <BrainCircuit size={15} /> Train Digit Trends (20,000 ticks per market)
                                </button>
                                {trendTraining.running && (
                                    <button
                                        type='button'
                                        className='apd-button apd-button--quiet'
                                        onClick={() => trendTrainingAbortRef.current?.abort()}
                                    >
                                        <Square size={14} /> Cancel training
                                    </button>
                                )}
                                <small>
                                    {trendTraining.message}
                                    {trendTraining.running
                                        ? ` · ${trendTraining.collectedTicks.toLocaleString()}/${DIGIT_TREND_TRAINING_TICK_LIMIT.toLocaleString()} ticks`
                                        : ''}
                                </small>
                            </div>
                        )}
                        {!superReport.enabled && (
                            <small>
                                        Higher-order research environment. While off there is no learning, research or
                                        influence of any kind.
                            </small>
                        )}
                    </div>

                    {superReport.enabled &&
                        (() => {
                            const t = superIntelligenceService.getTransparencyReport();
                            const latestPolicy = [...t.policyPortfolio.records].sort(
                                (left, right) => right.lastSelected - left.lastSelected
                            )[0];
                            return (
                                <>
                                    <div className='apd-intel__decision'>
                                        <strong className='apd-intel__decision-status'>
                                            {`Intelligence Age ${t.intelligenceAgeText} · ${t.markets} market(s) · ${t.specialists} specialist(s)`}
                                        </strong>
                                        <small>{`Hypotheses: ${t.hypothesesTesting} testing · ${t.hypothesesSupported} supported · ${t.hypothesesRejected} rejected. Knowledge: ${t.promotedCount} promoted · ${t.demotedRetiredCount} demoted/retired.`}</small>
                                        <small>{`Digit Trend training: ${t.digitTrendTrainingMarkets} mature market(s).`}</small>
                                        {t.journalWeek && <small>{`Journal week ${t.journalWeek}.`}</small>}
                                        {t.lastDiscovery && <small>{t.lastDiscovery}</small>}
                                    </div>

                                    <div className='apd-intel__decision'>
                                        <strong className='apd-intel__decision-status'>
                                            Virtual Research Account · Simulation only
                                        </strong>
                                        <small className='apd-intel__virtual-notice'>
                                                    Uses virtual funds only. It never debits Demo or real accounts.
                                                    Research results do not guarantee future performance.
                                        </small>
                                        <label>
                                            Starting capital for the next research cycle
                                            <APDNumericInput
                                                min='1'
                                                max='100000'
                                                step='1'
                                                value={t.wallet.configuredCapital}
                                                onChange={event => {
                                                    superIntelligenceService.setConfiguredCapital(
                                                        numericValue(event.target.value)
                                                    );
                                                    refreshSuper();
                                                }}
                                            />
                                        </label>
                                        <div
                                            className='apd-intel__capital-metrics'
                                            aria-label='Virtual research capital'
                                        >
                                            <div>
                                                <span>Policy state</span>
                                                <strong>{t.capital.state.replace('_', ' ')}</strong>
                                            </div>
                                            <div>
                                                <span>Virtual cash</span>
                                                <strong>{`${(t.capital.cashCents / 100).toFixed(2)} USD`}</strong>
                                            </div>
                                            <div>
                                                <span>Reserved exposure</span>
                                                <strong>{`${(t.capital.reservedCents / 100).toFixed(2)} USD`}</strong>
                                            </div>
                                            <div>
                                                <span>Virtual equity</span>
                                                <strong>{`${(t.capital.equityCents / 100).toFixed(2)} USD`}</strong>
                                            </div>
                                            <div>
                                                <span>Realized P/L</span>
                                                <strong>{`${(t.capital.realizedPnlCents / 100).toFixed(2)} USD`}</strong>
                                            </div>
                                            <div>
                                                <span>Current drawdown</span>
                                                <strong>{`${(t.capital.drawdownBasisPoints / 100).toFixed(2)}%`}</strong>
                                            </div>
                                            <div>
                                                <span>Current risk budget</span>
                                                <strong>{`${(t.capital.riskBudgetCents / 100).toFixed(2)} USD`}</strong>
                                            </div>
                                            <div>
                                                <span>Open virtual positions</span>
                                                <strong>{t.capital.openReservations.length}</strong>
                                            </div>
                                        </div>
                                        <small>
                                            {`Cycle #${t.wallet.cycle.cycleNumber} · start ${t.wallet.cycle.startingCapital.toFixed(2)} USD · HWM ${t.wallet.cycle.highWaterMark.toFixed(2)} · max drawdown ${(t.wallet.cycle.maxDrawdown * 100).toFixed(1)}% · ${t.wallet.cycle.wins}W/${t.wallet.cycle.losses}L · stewardship ${t.stewardship.toFixed(2)}`}
                                        </small>
                                        {t.capital.haltReason && (
                                            <small className='apd-intel__capital-alert'>{`Virtual capital halted: ${t.capital.haltReason.replaceAll('_', ' ')}.`}</small>
                                        )}
                                        {!t.capital.invariants.valid && (
                                            <small className='apd-intel__capital-alert'>
                                                        Virtual accounting invariant failed. New sandbox positions are
                                                        blocked.
                                            </small>
                                        )}
                                        <div className='apd-intel__actions'>
                                            <button
                                                type='button'
                                                className='apd-button apd-button--quiet'
                                                onClick={() => {
                                                    superIntelligenceService.startNewResearchCycle();
                                                    refreshSuper();
                                                }}
                                            >
                                                <RotateCcw size={15} /> New research cycle
                                            </button>
                                            <button
                                                type='button'
                                                className='apd-button apd-button--quiet'
                                                onClick={handleSuperJournalDownload}
                                            >
                                                <Download size={15} /> Download journal
                                            </button>
                                            <button
                                                type='button'
                                                className='apd-button apd-button--quiet'
                                                onClick={handleSuperExport}
                                            >
                                                <Download size={15} /> Export JSON
                                            </button>
                                        </div>
                                        <details className='apd-intel__advanced'>
                                            <summary>Advanced research evidence</summary>
                                            <div className='apd-intel__advanced-body'>
                                                <small>
                                                    {`Accounting: ${t.capital.invariants.valid ? 'valid' : 'failed'} · exposure ${(t.capital.exposure.totalCents / 100).toFixed(2)} USD across ${Object.keys(t.capital.exposure.byMarketCents).length} market(s).`}
                                                </small>
                                                <small>
                                                    {latestPolicy
                                                        ? `Latest sandbox policy: ${latestPolicy.kind} · stake ${latestPolicy.state.currentStake.toFixed(2)} · cycle ${latestPolicy.state.cycleNumber} · ${latestPolicy.state.inRecovery ? 'recovery active' : 'normal'} · ${latestPolicy.performance.trades} settled sample(s).`
                                                        : 'No sandbox money-management policy has been selected yet.'}
                                                </small>
                                                <small>
                                                    {`Exact economic evidence: ${t.economicEvidence.strategies.length} strategy record(s) · ${t.economicEvidence.policies.length} policy record(s).`}
                                                </small>
                                                {t.latestStrategyCandidate && (
                                                    <small>{`Latest candidate: ${t.latestStrategyCandidate.symbol} ${t.latestStrategyCandidate.kind} · ${t.latestStrategyCandidate.status} · ${t.latestStrategyCandidate.virtualTrades} virtual trade(s) · return ${t.latestStrategyCandidate.virtualReturn.toFixed(2)} USD.`}</small>
                                                )}

                                                <details className='apd-intel__ledger'>
                                                    <summary>
                                                        Recent influence decisions ({t.recentDecisions.length})
                                                    </summary>
                                                    {t.recentDecisions.length ? (
                                                        <div className='apd-intel__ledger-list'>
                                                            {t.recentDecisions.map(trace => (
                                                                <div
                                                                    className='apd-intel__audit-row'
                                                                    key={`${trace.activationId}:${trace.createdAt}`}
                                                                >
                                                                    <strong>{`${trace.symbol} · ${trace.kind.toUpperCase()} ${trace.proposedBarrier ?? ''}`}</strong>
                                                                    <span>{`${trace.influenceDecision.action.replaceAll('_', ' ')} · ${trace.influenceDecision.state.replaceAll('_', ' ')} · ${trace.executed ? 'executed' : 'not executed'} · ${trace.outcome}`}</span>
                                                                    <small>
                                                                                {trace.influenceDecision.reasons.join(
                                                                                    ' '
                                                                                )}
                                                                    </small>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <small>
                                                            No qualified APD decisions have been reviewed yet.
                                                        </small>
                                                    )}
                                                </details>

                                                <details className='apd-intel__ledger'>
                                                    <summary>System audit events ({t.auditLog.length})</summary>
                                                    {t.auditLog.length ? (
                                                        <div className='apd-intel__audit-log'>
                                                            {t.auditLog.map((entry, index) => (
                                                                <small key={`${entry}:${index}`}>{entry}</small>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <small>No Super Intelligence audit events yet.</small>
                                                    )}
                                                </details>
                                            </div>
                                        </details>
                                        <details className='apd-intel__ledger'>
                                            <summary>Virtual trade journal ({t.ledger.length})</summary>
                                            {t.ledger.length ? (
                                                <div className='apd-intel__ledger-list'>
                                                    {t.ledger.map(entry => (
                                                        <div className='apd-intel__ledger-row' key={entry.id}>
                                                            <strong>{`${entry.symbol} · ${entry.kind.toUpperCase()}`}</strong>
                                                            <span>{`${entry.win ? 'Won' : 'Lost'} · stake ${entry.stake.toFixed(2)} · P/L ${entry.pnl.toFixed(2)} USD`}</span>
                                                            <small>
                                                                {!entry.quote
                                                                    ? `Legacy entry · balance ${entry.balanceAfter.toFixed(2)} USD`
                                                                    : `Exact proposal: ask ${entry.quote.askPrice.toFixed(2)} · payout ${entry.quote.payout.toFixed(2)} · net win ${entry.quote.netWin.toFixed(2)} ${entry.quote.currency} · balance ${entry.balanceBefore.toFixed(2)} → ${entry.balanceAfter.toFixed(2)} · policy ${entry.policyKind ?? 'fixed-risk'}`}
                                                            </small>
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <small>No settled virtual research trades yet.</small>
                                            )}
                                        </details>
                                    </div>

                                    {t.readyForPromotion.length > 0 && (
                                        <div className='apd-intel__decision'>
                                            <strong className='apd-intel__decision-status'>
                                                Ready for promotion — your approval required
                                            </strong>
                                            {t.readyForPromotion.map(object => (
                                                <small key={object.id}>
                                                    {object.explanation}
                                                    <button
                                                        type='button'
                                                        className='apd-button apd-button--quiet'
                                                        onClick={() => {
                                                            superIntelligenceService.promoteManually(object.id);
                                                            refreshSuper();
                                                        }}
                                                    >
                                                        Promote
                                                    </button>
                                                </small>
                                            ))}
                                        </div>
                                    )}

                                    <div className='apd-intel__actions'>
                                        <button
                                            type='button'
                                            className='apd-button apd-button--quiet'
                                            onClick={() => {
                                                superIntelligenceService.clearResearchCandidates();
                                                refreshSuper();
                                            }}
                                        >
                                            <Trash2 size={15} /> Clear research candidates
                                        </button>
                                        <button
                                            type='button'
                                            className='apd-button apd-button--quiet'
                                            onClick={() => {
                                                if (
                                                            !window.confirm(
                                                                'Reset Super Intelligence knowledge for this user?'
                                                            )
                                                ) {
                                                    return;
                                                }
                                                superIntelligenceService.resetKnowledge();
                                                refreshSuper();
                                            }}
                                        >
                                            <Trash2 size={15} /> Reset knowledge
                                        </button>
                                        <button
                                            type='button'
                                            className='apd-button apd-button--quiet'
                                            onClick={() => {
                                                if (
                                                    !window.confirm(
                                                        'FULL Super Intelligence reset: knowledge, research, journal and virtual account for this user will be cleared. Continue?'
                                                    )
                                                ) {
                                                    return;
                                                }
                                                superIntelligenceService.fullReset();
                                                refreshSuper();
                                            }}
                                        >
                                            <Trash2 size={15} /> Full reset
                                        </button>
                                    </div>
                                </>
                            );
                        })()}

                    {!superReport.enabled && (
                        <div className='apd-empty'>
                                    Enable Super Intelligence to let it observe markets and APD decisions, research
                                    ideas in a purely virtual sandbox and build explainable knowledge. The APD remains
                                    the execution engine at all times.
                        </div>
                    )}
                </div>
            </details>
                </>
            ) : (
                <AutoModePanel
                    config={autoConfig}
                    onChange={nextConfig => {
                        if (controlsLocked) return;
                        setAutoConfig(nextConfig);
                        setError('');
                    }}
                    summary={summary}
                    events={events}
                    isRunning={isRunning}
                    isStarting={isStarting}
                    controlsLocked={controlsLocked}
                    errors={autoConfigErrors}
                    activeRunMode={activeRunMode}
                    historySize={activeRunConfigRef.current?.historySize ?? config.historySize}
                    enabledMarketGroups={enabledAutoMarketGroups}
                    onStart={() => void handleStart('auto')}
                    onStop={handleStop}
                    onLiveTrendFilterChange={handleAutoLiveTrendFilterChange}
                />
            )}

            {operatingMode === 'manual' && (
            <section className='apd-section'>
                <div className='apd-section__heading'>
                    <div>
                        <Activity size={20} />
                        <h2>Live Markets</h2>
                    </div>
                    <span>{summary.markets.filter(market => market.state !== 'disconnected').length} connected</span>
                </div>
                {liveMarketsTable}
            </section>
            )}

            {showAutoSessionData && (
                <details className='apd-section apd-section--auto-markets'>
                    <summary>
                        <span>
                            <Activity size={20} /> Live Markets
                        </span>
                        <strong>
                            {summary.markets.filter(market => market.state !== 'disconnected').length} connected
                        </strong>
                    </summary>
                    {liveMarketsTable}
                </details>
            )}

            {(operatingMode === 'manual' || showAutoSessionData) && (
            <details className='apd-section'>
                <summary>
                    <span>Activity Log</span>
                    <strong>{events.length}</strong>
                </summary>
                <div className='apd-event-list'>
                    {events.length ? (
                        events.map((event, index) => (
                            <div key={`${event.timestamp}:${event.name}:${index}`}>
                                <time>{new Date(event.timestamp).toLocaleTimeString()}</time>
                                <span>{event.message}</span>
                            </div>
                        ))
                    ) : (
                        <div className='apd-empty'>No APD activity yet.</div>
                    )}
                </div>
            </details>
            )}
        </main>
    );
});

export default AutoPatternDetector;
