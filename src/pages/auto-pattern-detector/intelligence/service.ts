import { evaluatePrediction } from '../configuration';
import type { DigitTrendSnapshot } from '../trend/types';
import type { APDConfig, APDSignal, APDTick } from '../types';
import {
    buildBehaviourKey,
    classifyDiffersDecision,
    computeDigitDistribution,
    DiffersAdapterStore,
    maxRepeatRun,
    topThreeShare,
} from './differs-adapter';
import { RateGovernor } from './governor';
import { KnowledgeEngine } from './knowledge';
import { IntelligenceMarketWorker, type MinuteFinalizedInput, type OutcomeResolution } from './market-worker';
import {
    archiveIncompatibleSnapshot,
    clearIntelligenceStorage,
    loadIntelligenceSnapshot,
    readSettings,
    saveIntelligenceSnapshot,
    writeSettings,
} from './persistence';
import { buildMinuteSnapshot, renderMinuteConclusion } from './snapshot';
import type {
    APDIntelligenceController,
    ConclusionTimelineEntry,
    DailyIntelligenceSnapshot,
    DecisionAuditEntry,
    IntelligenceSnapshotFile,
    IntelligenceStatus,
    IntelligenceStatusReport,
    MarketActivityEvent,
    MarketInsight,
    MinuteLearningSnapshot,
    SignalAssessment,
} from './types';
import { DIFFERS_POLICY, INTELLIGENCE_STATUS_LABELS } from './types';

const TIMELINE_CAP = 30;
const DECISION_LOG_CAP = 200;
const ACTIVATION_CONTEXT_CAP = 600;
const SAVE_DEBOUNCE_MS = 2_000;
const FOUR_HOUR_MS = 4 * 60 * 60 * 1_000;

export interface ServiceDependencies {
    /** Optional bounded hydrator for mid-session enablement (rate-governed). */
    hydrator?: (symbol: string, count: number) => Promise<APDTick[]>;
    /**
     * Optional standalone market-stream dependency used when learning is
     * active while the APD trading session is stopped. Implemented over the
     * application's existing shared WebSocket by the host component — never a
     * new connection per market. The service hands symbols off to (and reclaims
     * them from) the APD-owned stream so any symbol is subscribed at most once.
     */
    marketStream?: {
        subscribe: (symbol: string, onTick: (tick: APDTick) => void) => void;
        unsubscribe: (symbol: string, onTick: (tick: APDTick) => void) => void;
        unsubscribeForRuntime?: (symbol: string, onTick: (tick: APDTick) => void) => Promise<void>;
    };
}

interface ActivationContext {
    symbol: string;
    contextKey: string;
    setupKey: string;
    barrier: number | null;
    entryEpoch: number;
    kind: APDSignal['target']['kind'];
}

/**
 * Orchestrator of the optional learning layer. Every runtime hook is guarded:
 * when disabled it contributes nothing, and any internal error flips the layer
 * into its documented fallback state instead of ever propagating into the
 * protected APD runtime.
 */
export class AdaptiveIntelligenceService {
    private enabled = false;
    private decisionControlActive = false;
    private differsLearningEnabled = false;
    private differsDecisionEnabled = false;
    private readonly differsStore = new DiffersAdapterStore();
    private readonly pendingDiffers = new Map<string, import('./types').DiffersExperience>();
    /** Behaviour keys of adaptively-skipped Differs signals, for shadow routing. */
    private readonly pendingDiffersShadows = new Map<string, { symbol: string; behaviourKey: string }>();
    private loginId = '';
    private historyCap = 1_000;
    private durationTicks = 1;
    private readonly workers = new Map<string, IntelligenceMarketWorker>();
    private readonly digitTrendBySymbol = new Map<string, DigitTrendSnapshot>();
    private readonly knowledge = new KnowledgeEngine();
    private readonly governor = new RateGovernor(1, 250);
    private readonly timelines = new Map<string, ConclusionTimelineEntry[]>();
    private readonly settledKeys = new Set<string>();
    private readonly activationContexts = new Map<string, ActivationContext>();
    private readonly decidedEvaluations = new Map<string, SignalAssessment>();
    private readonly realSettled = new Set<string>();
    private readonly shadowRecorded = new Set<string>();
    /** Symbols currently streamed by the APD trading session (shared feed). */
    private readonly apdFedSymbols = new Set<string>();
    /** Symbols this service feeds standalone while APD is not streaming them. */
    private readonly standaloneFedSymbols = new Set<string>();
    /** Identity of each standalone listener — release removes ONLY our own. */
    private readonly standaloneHandlers = new Map<string, (tick: APDTick) => void>();
    /** Markets the user's current configuration wants under continuous learning. */
    private targetSymbols = new Set<string>();
    /** True once the user's group selection has defined a learning scope. */
    private learningScopeActive = false;
    private decisionLog: DecisionAuditEntry[] = [];
    private daily: DailyIntelligenceSnapshot | null = null;
    private readonly liveActivity = new Map<string, MarketActivityEvent[]>();
    /** Last known real execution per market — the card's preferred focus. */
    private readonly lastExecutedBySymbol = new Map<string, number>();
    /** Exchange-time estimate: last tick epoch + elapsed wall time since it. */
    private lastServerTickEpochMs: number | null = null;
    private lastServerTickWallClock = 0;
    private outcomesThisSession = 0;
    private conclusionsThisSession = 0;
    private dataIssue = false;
    private lastUpdatedAt: number | null = null;
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    private noticeHandler: ((message: string) => void) | null = null;
    private readonly reportListeners = new Set<() => void>();

    constructor(private readonly dependencies: ServiceDependencies = {}) {
        const settings = readSettings();
        this.enabled = settings.enabled;
        this.decisionControlActive = settings.enabled ? settings.decisionControl : false;
        this.differsLearningEnabled = settings.enabled ? settings.differsLearning : false;
        this.differsDecisionEnabled = this.differsLearningEnabled ? settings.differsDecision : false;
    }

    getController(): APDIntelligenceController {
        return {
            isEnabled: () => this.enabled,
            sessionStarted: (config, loginId) => this.handleSessionStarted(config, loginId).catch(() => undefined),
            sessionStopped: () => this.guarded(() => this.handleSessionStopped()),
            hydrateMarket: (symbol, displayName, ticks, cap) =>
                this.guarded(() => this.handleHydrate(symbol, displayName, ticks, cap)),
            marketStreamReady: symbol => this.guarded(() => this.markApdFed(symbol)),
            removeMarket: symbol => this.guarded(() => void this.workers.delete(symbol)),
            observeTick: input =>
                this.guarded(() => {
                    if (input.trend) this.recordDigitTrend(input.symbol, input.trend);
                    this.handleTick(input.symbol, input.displayName, input.tick);
                }),
            observeSignals: signals => this.guarded(() => this.handleSignals(signals)),
            assessSignal: signal => this.guarded(() => this.handleAssess(signal)) ?? null,
            executionStarted: signal =>
                this.guarded(() => {
                    this.lastExecutedBySymbol.set(signal.market, Date.now());
                    this.pushActivity(signal.market, {
                        kind: 'executed',
                        label: signal.target.label,
                        at: Date.now(),
                    });
                    this.captureDiffersSnapshot(signal);
                }),
            settlementRecorded: (signal, profit, contractId) =>
                this.guarded(() => this.handleSettlement(signal, profit, contractId)),
        };
    }

    private guarded<T>(handler: () => T): T | undefined {
        if (!this.enabled) return undefined;
        try {
            return handler();
        } catch {
            this.dataIssue = true;
            this.notifyReportListeners();
            return undefined;
        }
    }

    // ── User-facing controls ──

    isEnabled(): boolean {
        return this.enabled;
    }

    isDecisionControlEnabled(): boolean {
        return this.enabled && this.decisionControlActive;
    }

    // ── Differs Adapter controls (independent from Over/Under intelligence) ──

    isDiffersLearningEnabled(): boolean {
        return this.enabled && this.differsLearningEnabled;
    }

    isDiffersDecisionEnabled(): boolean {
        return this.isDiffersLearningEnabled() && this.differsDecisionEnabled;
    }

    /** Toggle A — Differs Intelligence Learning (requires master AMI enabled). */
    setDiffersLearning(nextEnabled: boolean): boolean {
        if (nextEnabled && !this.enabled) return false;
        this.differsLearningEnabled = nextEnabled;
        if (!nextEnabled) {
            // Dependency: Differs Decision Control cannot outlive its memory source.
            this.differsDecisionEnabled = false;
        }
        this.persistSettings();
        this.notify(
            nextEnabled
                ? 'Differs Intelligence Learning enabled.'
                : 'Differs Intelligence Learning disabled — stored Differs memory preserved.'
        );
        this.notifyReportListeners();
        return true;
    }

    /** Toggle B — Differs Decision Control (requires Differs Learning enabled). */
    setDiffersDecision(nextEnabled: boolean): boolean {
        if (nextEnabled && !this.isDiffersLearningEnabled()) return false;
        this.differsDecisionEnabled = nextEnabled;
        this.persistSettings();
        this.notify(
            nextEnabled
                ? 'Differs Decision Control enabled — mature Differs memory may review qualified Differs signals.'
                : 'Differs Decision Control disabled — baseline APD behaviour for Differs signals.'
        );
        this.notifyReportListeners();
        return true;
    }

    private persistSettings(): void {
        writeSettings({
            enabled: this.enabled,
            decisionControl: this.decisionControlActive,
            differsLearning: this.differsLearningEnabled,
            differsDecision: this.differsDecisionEnabled,
        });
    }

    getDiffersReport() {
        const symbols = new Set<string>([...this.workers.keys(), ...this.differsStore.knownMarkets()]);
        let experiences = 0;
        let wins = 0;
        let losses = 0;
        let lastInsight: string | null = null;
        symbols.forEach(symbol => {
            const counts = this.differsStore.counts(symbol);
            experiences += counts.experiences;
            wins += counts.wins;
            losses += counts.losses;
            const insight = this.differsStore.lastInsight(symbol);
            if (insight) lastInsight = insight;
        });
        return {
            learningEnabled: this.isDiffersLearningEnabled(),
            decisionEnabled: this.isDiffersDecisionEnabled(),
            experiences,
            wins,
            losses,
            lastInsight,
        };
    }

    /** Differs-specific clearing — never touches Over/Under intelligence. */
    clearDiffersMemory(): void {
        this.differsStore.clear();
        this.pendingDiffers.clear();
        this.pendingDiffersShadows.clear();
        this.notify('Differs Adapter learned memory was cleared. Over/Under intelligence untouched.');
        this.flush();
        this.notifyReportListeners();
    }

    /**
     * Control B — Adaptive Decision Control (document sections 3/4). It
     * depends on Adaptive Market Intelligence: it can only be enabled while
     * learning is enabled, and disabling learning always suspends it without
     * clearing learned memory. Re-enabling learning never silently restores
     * decision control — the user must enable it explicitly again.
     */
    setDecisionControl(nextEnabled: boolean): boolean {
        if (!nextEnabled && !this.decisionControlActive) return true;
        if (nextEnabled && !this.enabled) return false;
        if (this.decisionControlActive === nextEnabled) return true;
        this.decisionControlActive = nextEnabled;
        this.persistSettings();
        this.notify(
            nextEnabled
                ? 'Adaptive Decision Control enabled — mature learned evidence may now hold back qualified signals.'
                : 'Adaptive Decision Control disabled — APD baseline execution for all qualified signals.'
        );
        this.notifyReportListeners();
        return true;
    }

    getDecisionLog(): DecisionAuditEntry[] {
        return [...this.decisionLog].reverse();
    }

    getDailySnapshot(): DailyIntelligenceSnapshot | null {
        return this.daily;
    }

    // ── Continuous-learning lifecycle (independent of APD Start/Stop) ──

    /**
     * Ensure continuous learning for the given markets. Called whenever the
     * user enables Adaptive Market Intelligence or changes market selection —
     * regardless of whether the APD trading session is running. Workers are
     * created once; standalone streams are opened only for symbols the APD is
     * not already feeding.
     */
    /**
     * Ensure continuous learning for the given markets. Called whenever the
     * user enables Adaptive Market Intelligence or changes market selection —
     * regardless of whether the APD trading session is running. Workers are
     * created once; standalone streams are opened ONLY for symbols the APD
     * session is not already streaming, so an active trading session can
     * never receive duplicate subscriptions or added socket pressure.
     */
    activateMarkets(symbols: string[], apdStreamedSymbols: string[] = []): void {
        if (!this.enabled) return;
        try {
            // Symbols currently streamed by a live APD session belong to the
            // session's own subscriptions — mark them fed up-front so this
            // layer never doubles-subscribes, whatever the enable order was.
            apdStreamedSymbols.forEach(symbol => {
                if (!symbols.includes(symbol)) return;
                this.apdFedSymbols.add(symbol);
                this.markApdFed(symbol);
            });
            this.targetSymbols = new Set(symbols);
            this.learningScopeActive = true;
            symbols.forEach(symbol => {
                this.ensureWorker(symbol, symbol);
                if (!this.apdFedSymbols.has(symbol)) this.ensureStandaloneFeed(symbol);
            });
            // Release feeds for markets that left the user's selection.
            Array.from(this.standaloneFedSymbols).forEach(symbol => {
                if (!this.targetSymbols.has(symbol)) this.releaseStandaloneFeed(symbol);
            });
            this.lastUpdatedAt = Date.now();
            this.notifyReportListeners();
        } catch {
            this.dataIssue = true;
            this.notifyReportListeners();
        }
    }

    /**
     * Stop the optional learning lifecycle entirely (document section 4/35):
     * release standalone streams and drop active workers safely while
     * flushing and preserving all stored learned memory.
     */
    deactivateLearning(): void {
        try {
            Array.from(this.standaloneFedSymbols).forEach(symbol => this.releaseStandaloneFeed(symbol));
            this.standaloneFedSymbols.clear();
            this.apdFedSymbols.clear();
            this.targetSymbols.clear();
            this.learningScopeActive = false;
            this.flush();
            this.workers.clear();
            this.pendingDiffers.clear();
            this.pendingDiffersShadows.clear();
            this.notify('Adaptive Market Intelligence disabled — learning stopped; stored learning preserved.');
        } catch {
            /* teardown must never throw into UI */
        }
        this.notifyReportListeners();
    }

    /**
     * Strict learning scope (document requirement): only markets inside the
     * user's checked APD "Markets to monitor" groups may produce adaptive
     * learning. Unchecked groups stop feeding learning immediately while all
     * previously stored intelligence is preserved untouched.
     */
    private isWithinLearningScope(symbol: string): boolean {
        return !this.learningScopeActive || this.targetSymbols.has(symbol);
    }

    /**
     * Attach the authenticated account so learning persists and resumes
     * independently of the trading session (document section 9).
     */
    setAuthenticatedUser(loginId: string): void {
        this.guarded(() => {
            this.setAuthenticatedUserInternal(loginId);
            this.lastUpdatedAt = Date.now();
            this.notifyReportListeners();
        });
    }

    /** Mark a symbol as streamed by the APD session and reclaim our feed. */
    private markApdFed(symbol: string): void {
        this.apdFedSymbols.add(symbol);
        if (this.enabled && this.standaloneFedSymbols.has(symbol)) {
            this.releaseStandaloneFeed(symbol);
        }
    }

    private ensureStandaloneFeed(symbol: string): void {
        if (!this.dependencies.marketStream || this.standaloneFedSymbols.has(symbol) || this.apdFedSymbols.has(symbol))
            return;
        const worker = this.workers.get(symbol);
        // The handler reference is retained so release is IDENTITY-BASED:
        // this consumer leaves with only its own listener and can never
        // remove another layer's listener on a shared symbol feed.
        const handler = (tick: APDTick): void => {
            if (!this.enabled) return; // toggle-off mid-flight safety
            this.handleTick(symbol, worker?.displayName ?? symbol, tick);
        };
        this.dependencies.marketStream.subscribe(symbol, handler);
        this.standaloneHandlers.set(symbol, handler);
        this.standaloneFedSymbols.add(symbol);
    }

    private async releaseStandaloneFeed(symbol: string, forRuntime = false): Promise<void> {
        if (!this.dependencies.marketStream || !this.standaloneFedSymbols.has(symbol)) return;
        const handler = this.standaloneHandlers.get(symbol);
        this.standaloneHandlers.delete(symbol);
        this.standaloneFedSymbols.delete(symbol);
        try {
            if (handler && forRuntime && this.dependencies.marketStream.unsubscribeForRuntime) {
                await this.dependencies.marketStream.unsubscribeForRuntime(symbol, handler);
            } else if (handler) {
                this.dependencies.marketStream.unsubscribe(symbol, handler);
            }
        } catch {
            /* best-effort teardown */
        }
    }

    private ensureWorker(symbol: string, displayName: string): IntelligenceMarketWorker {
        let worker = this.workers.get(symbol);
        if (!worker) {
            worker = this.createWorker(symbol, displayName);
            this.workers.set(symbol, worker);
            this.maybeRequestMidSessionHydration(symbol, worker);
        }
        return worker;
    }

    setEnabled(nextEnabled: boolean): void {
        if (this.enabled === nextEnabled) return;
        this.enabled = nextEnabled;
        if (!nextEnabled) {
            // Dependency rule: turning learning OFF immediately suspends
            // Decision Control (persisted), never clears memory.
            this.decisionControlActive = false;
            this.deactivateLearning();
        }
        this.persistSettings();
        if (nextEnabled) this.notify('Adaptive Market Intelligence enabled — continuous learning is active.');
        this.notifyReportListeners();
    }

    onNotice(handler: ((message: string) => void) | null): void {
        this.noticeHandler = handler;
    }

    subscribe(listener: () => void): () => void {
        this.reportListeners.add(listener);
        return () => this.reportListeners.delete(listener);
    }

    getStatusReport(): IntelligenceStatusReport {
        const status = this.computeStatus();
        const now = this.estimateServerNow();
        const markets: MarketInsight[] = Array.from(this.workers.values()).map(worker => {
            const insight = this.knowledge.buildInsights(worker.symbol);
            const timeline = this.timelines.get(worker.symbol) ?? [];
            const latest = timeline.length ? timeline[timeline.length - 1] : null;
            return {
                symbol: worker.symbol,
                observations: insight.observations,
                outcomes: insight.outcomes,
                latestMinuteAt: latest?.minuteEndEpoch ?? null,
                latestMinuteText: latest?.text ?? null,
                timeline: [...timeline].reverse().slice(0, 10),
                topRelationships: insight.topRelationships,
                recentActivity: this.recentActivityFor(worker.symbol, now),
                lastExecutedAt: this.lastExecutedBySymbol.get(worker.symbol) ?? null,
            };
        });
        return {
            enabled: this.enabled,
            status,
            statusLabel: INTELLIGENCE_STATUS_LABELS[status],
            headline: this.buildHeadline(status),
            markets,
            lastUpdatedAt: this.lastUpdatedAt,
        };
    }

    exportSnapshot(): IntelligenceSnapshotFile {
        const timelines: Record<string, ConclusionTimelineEntry[]> = {};
        this.timelines.forEach((entries, symbol) => (timelines[symbol] = entries.slice(-TIMELINE_CAP)));
        const snapshotFile = this.knowledge.exportSnapshot(timelines);
        snapshotFile.decisions = { log: this.decisionLog.slice(-DECISION_LOG_CAP) };
        snapshotFile.daily = this.daily;
        snapshotFile.differs = this.differsStore.exportFile();
        return snapshotFile;
    }

    clearLearnedData(): void {
        this.knowledge.clear();
        this.timelines.clear();
        this.workers.forEach(worker => worker.clearLearning());
        this.settledKeys.clear();
        this.activationContexts.clear();
        this.decidedEvaluations.clear();
        this.realSettled.clear();
        this.shadowRecorded.clear();
        this.decisionLog = [];
        this.daily = null;
        this.differsStore.clear();
        this.pendingDiffers.clear();
        this.pendingDiffersShadows.clear();
        this.outcomesThisSession = 0;
        this.conclusionsThisSession = 0;
        if (this.loginId) clearIntelligenceStorage(this.loginId);
        this.dataIssue = false;
        this.notify('Learned Adaptive Market Intelligence data was cleared.');
        this.notifyReportListeners();
    }

    flush(): void {
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        this.persistNow();
    }

    // ── Runtime hook handlers ──

    private async handleSessionStarted(
        config: Pick<APDConfig, 'historySize' | 'duration'>,
        loginId: string
    ): Promise<void> {
        this.digitTrendBySymbol.clear();
        this.historyCap = Math.max(100, Math.floor(config.historySize) || 1_000);
        this.durationTicks = Math.max(1, Math.floor(config.duration) || 1);
        // Establish the account boundary synchronously. Hydration and explicit
        // flushes may follow immediately even when transport hand-off still
        // has asynchronous cleanup to finish.
        this.setAuthenticatedUserInternal(loginId);
        // The APD runtime owns all market transport for the duration of a live
        // session. Release standalone listeners before history warm-up starts,
        // otherwise each worker briefly competes with an existing subscription
        // and can be pushed into a disconnect/retry loop by socket limits.
        await Promise.all(
            Array.from(this.standaloneFedSymbols).map(symbol => this.releaseStandaloneFeed(symbol, true))
        );
        this.apdFedSymbols.clear();
    }

    private setAuthenticatedUserInternal(loginId: string): void {
        const previousLoginId = this.loginId;
        this.loginId = loginId || '';
        if (previousLoginId && previousLoginId !== this.loginId) {
            // Account switch: learning state is strictly per user.
            this.digitTrendBySymbol.clear();
            this.knowledge.clear();
            this.timelines.clear();
            this.workers.clear();
            this.decisionLog = [];
            this.daily = null;
        }
        this.restorePersistedLearning();
    }

    private restorePersistedLearning(): void {
        const restored = loadIntelligenceSnapshot(this.loginId);
        const restoredValid = restored ? this.knowledge.loadSnapshot(restored) : true;
        if (restored && !restoredValid) {
            // Version-incompatible memory is archived, never silently mixed.
            archiveIncompatibleSnapshot(this.loginId);
            this.dataIssue = true;
            this.notify('Previously saved intelligence could not be validated; starting a clean learning state.');
            return;
        }
        if (!restored) return;
        Object.entries(restored.timelines ?? {}).forEach(([symbol, entries]) => {
            if (Array.isArray(entries)) this.timelines.set(symbol, entries.slice(-TIMELINE_CAP));
        });
        this.decisionLog = (restored.decisions?.log ?? [])
            .filter(entry => entry && typeof entry.activationId === 'string')
            .slice(-DECISION_LOG_CAP);
        this.daily =
            restored.daily && restored.daily.date && Array.isArray(restored.daily.windows) ? restored.daily : null;
        // Differs Adapter memory restores independently; an incompatible
        // Differs schema never contaminates Over/Under knowledge.
        if (restored.differs) {
            const differsRestored = this.differsStore.loadFile(restored.differs);
            if (!differsRestored) {
                this.notify('Stored Differs Adapter memory was incompatible and has been set aside.');
            }
        }
        if (Object.keys(restored.knowledge ?? {}).length) {
            this.notify('Previous Adaptive Market Intelligence was restored.');
        }
    }

    /**
     * Trading stopping must NOT stop learning (document section 8). The APD
     * tears its subscriptions down; we reclaim standalone streams for every
     * continuously-learned market so minute learning continues seamlessly.
     */
    private handleSessionStopped(): void {
        this.digitTrendBySymbol.clear();
        this.apdFedSymbols.clear();
        this.targetSymbols.forEach(symbol => {
            const worker = this.workers.get(symbol);
            if (worker) this.ensureStandaloneFeed(symbol);
        });
        this.flush();
        this.notifyReportListeners();
    }

    private handleHydrate(symbol: string, displayName: string, ticks: APDTick[], cap: number): void {
        if (!this.isWithinLearningScope(symbol)) return; // unchecked group ⇒ no learning state
        const worker = this.ensureWorker(symbol, displayName);
        worker.setHistoryCap(Math.min(cap, this.historyCap));
        if (!worker.isHydrated() && ticks.length) worker.hydrate(ticks.slice(-Math.min(cap, this.historyCap)));
        this.maybeRequestMidSessionHydration(symbol, worker);
        this.lastUpdatedAt = Date.now();
        this.notifyReportListeners();
    }

    private handleTick(symbol: string, displayName: string, tick: APDTick): void {
        if (!this.isWithinLearningScope(symbol)) return; // unchecked group ⇒ ignore immediately
        const worker = this.ensureWorker(symbol, displayName);
        worker.ingestTick(tick);
        // Exchange-time tracking (document requirement): the newest tick epoch
        // is authoritative server truth. Ages render against this adjusted
        // clock so a wrong device clock can never mislead the user.
        const tickMs = tick.epoch * 1_000;
        if (!this.lastServerTickEpochMs || tickMs > this.lastServerTickEpochMs) {
            this.lastServerTickEpochMs = tickMs;
            this.lastServerTickWallClock = Date.now();
        }
    }

    private recordDigitTrend(symbol: string, trend: DigitTrendSnapshot): void {
        this.digitTrendBySymbol.set(symbol, JSON.parse(JSON.stringify(trend)) as DigitTrendSnapshot);
    }

    getDigitTrendContext(symbol: string): DigitTrendSnapshot | null {
        const trend = this.digitTrendBySymbol.get(symbol);
        return trend ? (JSON.parse(JSON.stringify(trend)) as DigitTrendSnapshot) : null;
    }

    /** Smart "now": exchange-derived when ticks flow, wall-clock otherwise. */
    estimateServerNow(): number {
        if (this.lastServerTickEpochMs === null) return Date.now();
        const drift = Math.max(0, Date.now() - this.lastServerTickWallClock);
        return this.lastServerTickEpochMs + drift;
    }

    private pushActivity(symbol: string, event: MarketActivityEvent): void {
        const list = this.liveActivity.get(symbol) ?? [];
        list.push(event);
        while (list.length > 20) list.shift();
        this.liveActivity.set(symbol, list);
    }

    private recentActivityFor(symbol: string, now: number): MarketActivityEvent[] {
        const cutoff = now - 150_000; // current/latest minute window
        return (this.liveActivity.get(symbol) ?? []).filter(event => event.at >= cutoff).slice(-6);
    }

    private noteSignalActivity(signal: APDSignal): void {
        this.pushActivity(signal.market, {
            kind: 'signal_seen',
            label: signal.target.label,
            at: Date.now(),
        });
    }

    private handleSignals(signals: APDSignal[]): void {
        if (!signals.length) return;
        signals.forEach(signal => {
            if (!this.isWithinLearningScope(signal.market)) return; // unchecked group ⇒ no observation
            const worker = this.workers.get(signal.market);
            if (!worker) return;
            this.knowledge.recordObservation(signal.market);
            this.noteSignalActivity(signal);
            worker.observeSignals([signal]);
            const contextKey = worker.currentContextKey();
            const barrier = Number.isFinite(signal.target.barrier) ? Number(signal.target.barrier) : null;
            this.activationContexts.set(signal.activationId, {
                symbol: signal.market,
                contextKey,
                setupKey: `${signal.target.kind}:${barrier === null ? 'x' : barrier}`,
                barrier,
                entryEpoch: signal.epoch,
                kind: signal.target.kind,
            });
        });
        while (this.activationContexts.size > ACTIVATION_CONTEXT_CAP) {
            const oldest = this.activationContexts.keys().next().value;
            if (oldest === undefined) break;
            this.activationContexts.delete(oldest);
        }
        this.lastUpdatedAt = Date.now();
        this.notifyReportListeners();
    }

    /**
     * Adaptive Decision Control gate (document sections 6/7/33/36). Called by
     * the protected runtime after APD qualification and before execution —
     * only for non-recovery signals. When Decision Control is OFF it returns
     * null so the runtime path is untouched. Any failure inside resolves to
     * INSUFFICIENT EVIDENCE semantics via guarded() (null ⇒ baseline).
     */
    private handleAssess(signal: APDSignal): SignalAssessment | null {
        // Differs Adapter decision review (document sections 20/24): only an
        // already-qualified Differs signal reaches this point, and only when
        // Differs Decision Control is explicitly enabled. Over/Under signals
        // keep the existing Adaptive Decision Memory path below — untouched.
        if (signal.target.kind === 'differs') {
            if (!this.isDiffersDecisionEnabled()) return null; // Toggle B OFF ⇒ baseline
            const differsActivationId = signal.activationId;
            const differsDecided = this.decidedEvaluations.get(differsActivationId);
            if (differsDecided) return differsDecided;
            const differsContext = this.activationContexts.get(differsActivationId);
            const differsSymbol = differsContext?.symbol ?? signal.market;
            const worker = this.workers.get(differsSymbol);
            const digitWindow = worker?.recentDigitWindow(DIFFERS_POLICY.digitWindow) ?? {
                sequence: [],
                counts: new Array(10).fill(0) as number[],
                sampleSize: 0,
            };
            const predictionDigit = Number.isFinite(signal.target.barrier) ? Number(signal.target.barrier) : -1;
            const differsDistribution = computeDigitDistribution({
                counts: digitWindow.counts,
                sampleSize: digitWindow.sampleSize,
                predictionDigit,
            });
            const concentrated = topThreeShare(digitWindow.counts, digitWindow.sampleSize) >= 0.45;
            const behaviourKey = differsContext
                ? buildBehaviourKey(
                      differsContext.setupKey,
                      differsContext.contextKey,
                      differsDistribution,
                      concentrated
                  )
                : null;
            const aggregate = behaviourKey ? this.differsStore.aggregateFor(differsSymbol, behaviourKey) : null;
            const shadowRecent = behaviourKey ? this.differsStore.shadowRecent(behaviourKey, Date.now()) : null;
            const evaluation = classifyDiffersDecision({ aggregate, now: Date.now(), shadowRecent });
            this.decidedEvaluations.set(differsActivationId, evaluation);
            this.recordAudit(signal, differsContext, evaluation);
            if (evaluation.state === 'avoid') {
                this.pushActivity(differsSymbol, {
                    kind: 'skipped',
                    label: signal.target.label,
                    at: Date.now(),
                });
                if (
                    differsContext &&
                    !this.shadowRecorded.has(differsActivationId) &&
                    worker?.trackShadow({
                        activationId: differsActivationId,
                        kind: signal.target.kind,
                        barrier: Number.isFinite(signal.target.barrier) ? Number(signal.target.barrier) : null,
                        entryEpoch: signal.epoch,
                        durationTicks: this.durationTicks,
                        contextKey: differsContext.contextKey,
                        setupKey: differsContext.setupKey,
                    })
                ) {
                    this.shadowRecorded.add(differsActivationId);
                    if (behaviourKey) {
                        this.pendingDiffersShadows.set(differsActivationId, {
                            symbol: differsSymbol,
                            behaviourKey,
                        });
                    }
                    this.bumpDailyWindow(window => {
                        window.decisionsAvoided += 1;
                    });
                }
            }
            this.lastUpdatedAt = Date.now();
            this.notifyReportListeners();
            return evaluation;
        }
        if (!this.decisionControlActive) return null; // Control B OFF ⇒ baseline
        const activationId = signal.activationId;
        // Idempotency: an activation keeps its decision. Replaying the stored
        // verdict prevents a duplicate evaluation from slipping past an
        // already-issued AVOID.
        const decided = this.decidedEvaluations.get(activationId);
        if (decided) return decided;
        const context = this.activationContexts.get(activationId);
        const symbol = context?.symbol ?? signal.market;
        let evaluation: SignalAssessment;
        try {
            evaluation = context
                ? this.knowledge.assessDecision(symbol, context.contextKey, context.setupKey)
                : insufficientEvaluation('Signal context was not yet captured for this market.');
        } catch {
            evaluation = insufficientEvaluation('Decision memory was unavailable; baseline APD proceeds.');
        }
        this.decidedEvaluations.set(activationId, evaluation);
        while (this.decidedEvaluations.size > ACTIVATION_CONTEXT_CAP) {
            const oldest = this.decidedEvaluations.keys().next().value as string | undefined;
            if (oldest === undefined) break;
            this.decidedEvaluations.delete(oldest);
        }

        this.recordAudit(signal, context, evaluation);
        if (evaluation.state === 'avoid') {
            this.pushActivity(signal.market, {
                kind: 'skipped',
                label: signal.target.label,
                at: Date.now(),
            });
        }

        if (evaluation.state === 'avoid' && context && !this.shadowRecorded.has(activationId)) {
            // Shadow observation with identical contract semantics (§17/18).
            const worker = this.workers.get(symbol);
            if (
                worker?.trackShadow({
                    activationId,
                    kind: context.kind,
                    barrier: context.barrier,
                    entryEpoch: context.entryEpoch,
                    durationTicks: this.durationTicks,
                    contextKey: context.contextKey,
                    setupKey: context.setupKey,
                })
            ) {
                this.shadowRecorded.add(activationId);
                this.bumpDailyWindow(window => {
                    window.decisionsAvoided += 1;
                });
            }
        }
        this.bumpDailyWindow(window => {
            if (evaluation.state === 'caution') window.decisionsCaution += 1;
            else if (evaluation.state !== 'avoid') window.decisionsAllowed += 1;
        });

        this.lastUpdatedAt = Date.now();
        this.persistSoon();
        this.notifyReportListeners();
        return evaluation;
    }

    private recordAudit(signal: APDSignal, context: ActivationContext | undefined, evaluation: SignalAssessment): void {
        this.decisionLog.push({
            activationId: signal.activationId,
            recordedAt: Date.now(),
            symbol: signal.market,
            fingerprintKey: context?.contextKey ?? 'uncaptured',
            setupKey: context?.setupKey ?? `${signal.target.kind}:x`,
            state: evaluation.state,
            source: evaluation.source,
            sampleCount: evaluation.sampleCount,
            reliability: evaluation.reliability,
            reason: evaluation.reasons[0] ?? '',
        });
        while (this.decisionLog.length > DECISION_LOG_CAP) this.decisionLog.shift();
    }

    private handleSettlement(signal: APDSignal, profit: number, contractId: string): void {
        const key = `${signal.sessionId}:${signal.market}:${contractId}`;
        if (this.settledKeys.has(key)) return;
        this.settledKeys.add(key);
        // Real-outcome feedback (document section 15): attach the settled
        // result to the exact signal-time context, exactly once. Avoided
        // signals never settle, so real and shadow can never collide.
        const context = this.activationContexts.get(signal.activationId);
        // Differs settlements are owned exclusively by the Differs Adapter —
        // they must never leak into Over/Under knowledge (document section 30).
        if (
            context &&
            signal.target.kind !== 'differs' &&
            this.isWithinLearningScope(context.symbol) &&
            !this.realSettled.has(signal.activationId)
        ) {
            this.realSettled.add(signal.activationId);
            this.lastExecutedBySymbol.set(context.symbol, Date.now());
            this.knowledge.recordOutcome(
                context.symbol,
                `${context.contextKey}|${context.setupKey}`,
                profit > 0,
                Date.now(),
                'real'
            );
            this.outcomesThisSession += 1;
            this.pushActivity(context.symbol, {
                kind: profit > 0 ? 'won' : 'lost',
                label: `${signal.target.label} (${profit >= 0 ? '+' : ''}${profit.toFixed(2)})`,
                at: Date.now(),
            });
            this.bumpDailyWindow(window => {
                window.realOutcomes += 1;
            });
        }
        // Differs Adapter: attach WIN/LOSS to the exact entry-time experience,
        // exactly once (document sections 4/5/39). Over/Under learning above
        // is completely untouched by this branch.
        if (signal.target.kind === 'differs' && this.differsLearningEnabled) {
            const experience = this.pendingDiffers.get(signal.activationId);
            if (experience && experience.outcome === null) {
                experience.outcome = { win: profit > 0, profit, contractId, settledAt: Date.now() };
                this.differsStore.addExperience(signal.market, experience);
                this.pendingDiffers.delete(signal.activationId);
                this.persistSoon();
            }
        }
        this.lastUpdatedAt = Date.now();
        this.notifyReportListeners();
    }

    // ── Worker event handlers ──

    /**
     * Differs Adapter entry-time experience capture (document sections 4/5/36):
     * immutable snapshot built strictly from information available at
     * execution — recent digit window, exact 0-9 distribution, prediction
     * digit, hierarchy states, quality flags. No future information.
     */
    private captureDiffersSnapshot(signal: APDSignal): void {
        if (signal.target.kind !== 'differs') return; // Differs-only adapter
        if (!this.differsLearningEnabled) return; // Toggle A OFF ⇒ no capture
        if (!this.isWithinLearningScope(signal.market)) return; // Markets to Monitor boundary
        if (this.pendingDiffers.has(signal.activationId)) return; // idempotent
        const worker = this.workers.get(signal.market);
        const context = this.activationContexts.get(signal.activationId);
        if (!worker || !context) return;
        const window = worker.recentDigitWindow(DIFFERS_POLICY.digitWindow);
        const predictionDigit = Number.isFinite(signal.target.barrier) ? Number(signal.target.barrier) : -1;
        if (predictionDigit < 0 || predictionDigit > 9) return;
        const distribution = computeDigitDistribution({
            counts: window.counts,
            sampleSize: window.sampleSize,
            predictionDigit,
        });
        const hierarchy = worker.currentHierarchy();
        const experience: import('./types').DiffersExperience = {
            differsSchemaVersion: 1,
            activationId: signal.activationId,
            loginId: this.loginId,
            symbol: signal.market,
            entryEpoch: signal.epoch,
            recordedAt: Date.now(),
            predictionDigit,
            setupKey: context.setupKey,
            recentSequence: window.sequence.slice(-30),
            distribution,
            maxRepeatRun: maxRepeatRun(window.sequence),
            topThreeShare: topThreeShare(window.counts, window.sampleSize),
            hierarchyKey: context.contextKey,
            h1Direction: hierarchy.h1?.direction ?? 'forming',
            m5Direction: hierarchy.m5?.direction ?? 'forming',
            m1Momentum: hierarchy.m1?.momentum ?? 'forming',
            volatility: hierarchy.m1?.volatility ?? 'forming',
            apdPatternId: signal.patternId,
            quality: {
                sampleOk: window.sampleSize >= DIFFERS_POLICY.minDigitSample,
                indicatorsWarm: Boolean(hierarchy.m1),
                hydrationOk: worker.dataQualityIssues === 0,
            },
            outcome: null,
        };
        this.pendingDiffers.set(signal.activationId, experience);
        while (this.pendingDiffers.size > ACTIVATION_CONTEXT_CAP) {
            const oldest = this.pendingDiffers.keys().next().value as string | undefined;
            if (oldest === undefined) break;
            this.pendingDiffers.delete(oldest);
        }
    }

    private createWorker(symbol: string, displayName: string): IntelligenceMarketWorker {
        return new IntelligenceMarketWorker(
            symbol,
            displayName,
            this.historyCap,
            (kind, barrier, digit) =>
                evaluatePrediction(
                    { targetId: '', kind, barrier: barrier === null ? undefined : barrier, label: '' },
                    digit
                ),
            {
                onMinuteCompleted: input => this.onMinuteCompleted(input),
                onOutcomesResolved: resolutions => this.onOutcomesResolved(resolutions),
            }
        );
    }

    private onOutcomesResolved(resolutions: OutcomeResolution[]): void {
        // These are shadow resolutions: counterfactual outcomes for signals
        // adaptively skipped by Decision Control (document sections 17/19).
        const durable = resolutions.filter(resolution => !resolution.excluded);
        if (!durable.length) return;
        durable.forEach(resolution => {
            if (this.realSettled.has(resolution.activationId)) return; // real wins, never double-count
            if (!this.isWithinLearningScope(resolution.symbol)) return; // unchecked group ? drop
            // Differs shadows belong exclusively to the Differs Adapter —
            // they must never enter Over/Under knowledge (document section 30).
            if (resolution.setupKey.startsWith('differs:')) {
                const shadow = this.pendingDiffersShadows.get(resolution.activationId);
                const behaviourKey = shadow?.behaviourKey ?? `${resolution.contextKey}|${resolution.setupKey}`;
                this.differsStore.recordShadow(behaviourKey, resolution.win, Date.now());
                this.pendingDiffersShadows.delete(resolution.activationId);
                this.outcomesThisSession += 1;
                this.bumpDailyWindow(window => {
                    window.shadowOutcomesResolved += 1;
                });
                return;
            }
            this.knowledge.recordOutcome(
                resolution.symbol,
                `${resolution.contextKey}|${resolution.setupKey}`,
                resolution.win,
                Date.now(),
                'shadow'
            );
            this.outcomesThisSession += 1;
            this.bumpDailyWindow(window => {
                window.shadowOutcomesResolved += 1;
            });
        });
        this.lastUpdatedAt = Date.now();
        this.persistSoon();
        this.notifyReportListeners();
    }

    /**
     * The one-minute checkpoint fan-in: build the durable snapshot, render the
     * per-market conclusion into the panel timeline, and persist aggregates.
     */
    private onMinuteCompleted(input: MinuteFinalizedInput): void {
        const worker = this.workers.get(input.symbol);
        const snapshot: MinuteLearningSnapshot = buildMinuteSnapshot({
            loginId: this.loginId,
            symbol: input.symbol,
            minuteStartEpoch: input.minuteStartEpoch,
            minuteEndEpoch: input.minuteEndEpoch,
            ohlc: input.ohlc,
            tickCount: input.tickCount,
            digits: input.digits,
            patterns: input.patterns,
            m1: input.m1State,
            m5Ref: { state: input.m5State, candleOpenTime: input.m5CandleOpenTime },
            h1Ref: { state: input.h1State, candleOpenTime: input.h1CandleOpenTime },
            quality: {
                complete: !input.partial,
                partial: input.partial,
                hydrationOk: input.hydrationOk,
                indicatorsWarm: input.indicatorsWarm,
            },
        });
        const text = renderMinuteConclusion(snapshot, worker?.displayName ?? input.symbol);

        // Partial minutes are excluded from long-term learning by rule; they
        // still surface in the panel so progress stays observable.
        const entry: ConclusionTimelineEntry = {
            symbol: input.symbol,
            minuteEndEpoch: input.minuteEndEpoch,
            text,
            codes: [...snapshot.conclusion.codes],
            partial: input.partial,
            recordedAt: Date.now(),
        };
        if (!input.partial) {
            this.conclusionsThisSession += 1;
            const timeline = this.timelines.get(input.symbol) ?? [];
            timeline.push(entry);
            while (timeline.length > TIMELINE_CAP) timeline.shift();
            this.timelines.set(input.symbol, timeline);
            this.bumpDailyWindow(window => {
                window.minutesObserved += 1;
                if (!window.dominantRegime && input.h1State) {
                    window.dominantRegime = `1H ${input.h1State.direction} (${input.h1State.trendStrength})`;
                }
                snapshot.conclusion.codes.forEach(code => {
                    if (code === 'RELATIONSHIP_REINFORCED') window.contextsStrengthening += 1;
                    if (code === 'RELATIONSHIP_WEAKENED') window.contextsWeakening += 1;
                });
                if (!input.hydrationOk) window.dataQualityEvents += 1;
            });
            this.lastUpdatedAt = Date.now();
            this.persistSoon();
        } else {
            this.lastUpdatedAt = Date.now();
        }
        this.notifyReportListeners();
    }

    // ── Daily / four-hour summarization (document sections 24/25) ──

    /** Local calendar date key — the app's existing timezone rules. */
    private localDateKey(timestamp = Date.now()): string {
        const date = new Date(timestamp);
        const month = `${date.getMonth() + 1}`.padStart(2, '0');
        const day = `${date.getDate()}`.padStart(2, '0');
        return `${date.getFullYear()}-${month}-${day}`;
    }

    private ensureDaily(now = Date.now()): DailyIntelligenceSnapshot {
        const dateKey = this.localDateKey(now);
        if (!this.daily || this.daily.date !== dateKey) {
            // A new day begins a fresh logical daily snapshot; the previous
            // one simply stops accumulating (retained until replaced).
            this.daily = { date: dateKey, windows: [] };
        }
        const startOfDay = new Date(now);
        startOfDay.setHours(0, 0, 0, 0);
        const index = Math.min(5, Math.floor((now - startOfDay.getTime()) / FOUR_HOUR_MS));
        let window = this.daily.windows.find(entry => entry.windowIndex === index);
        if (!window) {
            window = {
                windowIndex: index,
                windowStartEpochMs: startOfDay.getTime() + index * FOUR_HOUR_MS,
                windowEndEpochMs: startOfDay.getTime() + (index + 1) * FOUR_HOUR_MS,
                minutesObserved: 0,
                realOutcomes: 0,
                shadowOutcomesResolved: 0,
                decisionsAllowed: 0,
                decisionsCaution: 0,
                decisionsAvoided: 0,
                contextsStrengthening: 0,
                contextsWeakening: 0,
                dataQualityEvents: 0,
                dominantRegime: null,
            };
            this.daily.windows.push(window);
            this.daily.windows.sort((left, right) => left.windowIndex - right.windowIndex);
        }
        return this.daily;
    }

    private bumpDailyWindow(mutate: (window: FourHourWindowSummary) => void): void {
        const daily = this.ensureDaily();
        const startOfDay = new Date(Date.now());
        startOfDay.setHours(0, 0, 0, 0);
        const index = Math.min(5, Math.floor((Date.now() - startOfDay.getTime()) / FOUR_HOUR_MS));
        const window = daily.windows.find(entry => entry.windowIndex === index);
        if (window) mutate(window);
    }

    // ── Internals ──

    private maybeRequestMidSessionHydration(symbol: string, worker: IntelligenceMarketWorker): void {
        if (!this.dependencies.hydrator || worker.isHydrated()) return;
        const remaining = this.historyCap - worker.getRawTickCount();
        if (remaining <= 0) return;
        void this.governor
            .enqueue({
                key: `hydrate:${symbol}`,
                execute: async () => {
                    const ticks = await this.dependencies.hydrator!(symbol, remaining);
                    if (ticks?.length && !worker.isHydrated()) {
                        worker.hydrate(ticks.slice(-this.historyCap));
                    }
                    return true;
                },
            })
            .catch(() => {
                /* hydration is opportunistic; live collection continues */
            });
    }

    private computeStatus(): IntelligenceStatus {
        if (!this.enabled) return 'disabled';
        if (this.dataIssue) return 'data_issue';
        const workers = Array.from(this.workers.values());
        if (!workers.length) return 'initializing';
        // Lifecycle rule (document sections 10/36): while workers are active
        // the layer is Learning — cold indicators are a maturity nuance, not
        // an idle state.
        const readyMarkets = workers.filter(worker => this.knowledge.isMarketReady(worker.symbol)).length;
        if (readyMarkets > 0) return this.outcomesThisSession > 0 ? 'learning_and_adapting' : 'ready';
        const totalOutcomes = workers.reduce(
            (total, worker) =>
                total +
                (this.knowledge.hasMarket(worker.symbol) ? this.knowledge.buildInsights(worker.symbol).outcomes : 0),
            0
        );
        if (totalOutcomes >= 8) return 'building_confidence';
        return 'learning_insufficient_data';
    }

    private buildHeadline(status: IntelligenceStatus): string {
        switch (status) {
            case 'disabled':
                return 'Learning is off. The Auto Pattern Detector runs exactly as before.';
            case 'initializing':
                return 'Collecting market context minute by minute. The APD continues operating normally meanwhile.';
            case 'learning_insufficient_data':
                return 'The APD is still collecting enough evidence before any learned insight can be trusted.';
            case 'building_confidence':
                return 'Useful evidence is accumulating. Insights stay advisory until they prove stable.';
            case 'ready':
                return 'Validated learning is available and may advise caution on unreliable setups.';
            case 'learning_and_adapting':
                return 'Learning is active and adapting to fresh market behaviour.';
            case 'data_issue':
                return 'A data problem occurred, so adaptive guidance stepped aside and normal APD behaviour continues.';
        }
    }

    private notify(message: string): void {
        try {
            this.noticeHandler?.(message);
        } catch {
            /* notices must never break the layer */
        }
    }

    private notifyReportListeners(): void {
        this.reportListeners.forEach(listener => {
            try {
                listener();
            } catch {
                /* ignore listener failures */
            }
        });
    }

    private persistSoon(): void {
        if (this.saveTimer) return;
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            this.persistNow();
        }, SAVE_DEBOUNCE_MS);
    }

    private persistNow(): void {
        if (!this.loginId) return;
        const saved = saveIntelligenceSnapshot(this.loginId, this.exportSnapshot());
        if (!saved) this.dataIssue = true;
    }
}

/**
 * INSUFFICIENT EVIDENCE evaluation — the documented fallback that lets the
 * qualified signal continue through the existing APD pipeline untouched.
 */
const insufficientEvaluation = (reason: string): SignalAssessment => ({
    stance: 'neutral',
    state: 'insufficient',
    action: 'allow',
    source: 'none',
    reliability: 0,
    sampleCount: 0,
    recentWinRate: 0,
    overallWinRate: 0,
    baselineWinRate: 0,
    reasons: [reason],
});
