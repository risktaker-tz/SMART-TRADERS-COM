import { evaluatePrediction } from '../configuration';
import type { APDConfig, APDSignal, APDTick } from '../types';
import { RateGovernor } from './governor';
import { KnowledgeEngine } from './knowledge';
import { IntelligenceMarketWorker } from './market-worker';
import { clearIntelligenceStorage, loadIntelligenceSnapshot, saveIntelligenceSnapshot } from './persistence';
import type {
    APDIntelligenceController,
    IntelligenceSnapshotV1,
    IntelligenceStatus,
    IntelligenceStatusReport,
    SignalAssessment,
} from './types';
import { INTELLIGENCE_STATUS_LABELS } from './types';

const SETTINGS_STORAGE_KEY = 'apd_adaptive_intelligence_settings_v1';
const RECENT_SETTLEMENTS_CAP = 50;
const FEATURE_WARMUP_CANDLES = 60;
const SAVE_DEBOUNCE_MS = 2_000;

export interface IntelligenceSettings {
    enabled: boolean;
}

type SettledResult = {
    activationId: string;
    contractId: string;
    market: string;
    label: string;
    profit: number;
    win: boolean;
    timestamp: number;
};

export interface ServiceDependencies {
    /**
     * Optional bounded hydrator used only when intelligence is switched on
     * mid-session without a prior APD history snapshot. Implementations must
     * respect rate limits; the service additionally funnels every call through
     * its rate governor.
     */
    hydrator?: (symbol: string, count: number) => Promise<APDTick[]>;
}

const readSettings = (): IntelligenceSettings => {
    try {
        const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
        return { enabled: raw ? JSON.parse(raw).enabled === true : false };
    } catch {
        return { enabled: false };
    }
};

/**
 * Orchestrates the whole optional learning layer. Every public hook is
 * defensive: any internal error is contained and reported as a fallback state
 * rather than ever propagating into the protected APD runtime.
 */
export class AdaptiveIntelligenceService {
    private enabled = false;
    private loginId = '';
    private historyCap = 1_000;
    private durationTicks = 1;
    private readonly workers = new Map<string, IntelligenceMarketWorker>();
    private readonly knowledge = new KnowledgeEngine();
    private readonly governor = new RateGovernor(1, 250);
    private readonly executedActivationIds = new Set<string>();
    private readonly settledKeys = new Set<string>();
    private readonly recentSettlements = new Map<string, SettledResult[]>();
    private observationsThisSession = 0;
    private outcomesThisSession = 0;
    private dataIssue = false;
    private lastUpdatedAt: number | null = null;
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    private noticeHandler: ((message: string) => void) | null = null;
    private reportListeners = new Set<() => void>();

    constructor(private readonly dependencies: ServiceDependencies = {}) {
        this.enabled = readSettings().enabled;
    }

    /** Narrow hook object handed to the protected APDRuntime. */
    getController(): APDIntelligenceController {
        return {
            isEnabled: () => this.enabled,
            sessionStarted: (config, loginId) => this.guarded(() => this.handleSessionStarted(config, loginId)),
            sessionStopped: () => this.guarded(() => this.handleSessionStopped()),
            hydrateMarket: (symbol, displayName, ticks, cap) =>
                this.guarded(() => this.handleHydrate(symbol, displayName, ticks, cap)),
            removeMarket: symbol => this.guarded(() => void this.workers.delete(symbol)),
            observeTick: input => this.guarded(() => this.handleTick(input.symbol, input.displayName, input.tick)),
            observeSignals: signals => this.guarded(() => this.handleSignals(signals)),
            assessSignal: signal => this.guarded(() => this.handleAssess(signal)) ?? null,
            executionStarted: signal => this.guarded(() => this.handleExecutionStarted(signal)),
            settlementRecorded: (signal, profit, contractId) =>
                this.guarded(() => this.handleSettlement(signal, profit, contractId)),
        };
    }

    /**
     * Containment boundary: when the layer is disabled it contributes nothing,
     * and any internal error flips the layer into its fallback state instead
     * of ever propagating into the protected APD runtime.
     */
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

    setEnabled(nextEnabled: boolean): void {
        if (this.enabled === nextEnabled) return;
        this.enabled = nextEnabled;
        try {
            window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ enabled: nextEnabled }));
        } catch {
            /* preference persistence is best-effort */
        }
        this.notify(nextEnabled ? 'Adaptive Market Intelligence enabled.' : 'Adaptive Market Intelligence disabled.');
        if (!nextEnabled) {
            // OFF truly means OFF: learning stops immediately. Stored learning
            // is intentionally retained so a later re-enable can restore it.
            this.flush();
        }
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
        const insights = Array.from(this.workers.values()).map(worker =>
            this.knowledge.buildInsights(worker.symbol, status, worker.getTickCount())
        );
        return {
            enabled: this.enabled,
            status,
            statusLabel: INTELLIGENCE_STATUS_LABELS[status],
            headline: this.buildHeadline(status),
            markets: insights,
            lastUpdatedAt: this.lastUpdatedAt,
        };
    }

    getRecentSettlements(): SettledResult[] {
        return Array.from(this.recentSettlements.values())
            .flat()
            .sort((left, right) => right.timestamp - left.timestamp)
            .slice(0, RECENT_SETTLEMENTS_CAP);
    }

    exportSnapshot(): IntelligenceSnapshotV1 {
        return this.knowledge.exportSnapshot();
    }

    clearLearnedData(): void {
        this.knowledge.clear();
        this.workers.forEach(worker => worker.clearLearning());
        this.recentSettlements.clear();
        this.executedActivationIds.clear();
        this.settledKeys.clear();
        this.observationsThisSession = 0;
        this.outcomesThisSession = 0;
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

    // ── Runtime hooks ──

    private handleSessionStarted(config: Pick<APDConfig, 'historySize' | 'duration'>, loginId: string): void {
        this.historyCap = Math.max(100, Math.floor(config.historySize) || 1_000);
        this.durationTicks = Math.max(1, Math.floor(config.duration) || 1);
        const previousLoginId = this.loginId;
        this.loginId = loginId || '';
        if (previousLoginId && previousLoginId !== this.loginId) {
            // User switch: isolate all learned state per user.
            this.knowledge.clear();
            this.workers.clear();
            this.recentSettlements.clear();
        }
        const restored = loadIntelligenceSnapshot(this.loginId);
        const restoredValid = restored ? this.knowledge.loadSnapshot(restored) : true;
        if (restored && !restoredValid) {
            this.dataIssue = true;
            this.notify('Previously saved intelligence could not be validated; starting a clean learning state.');
        } else if (restored && Object.keys(restored.markets || {}).length) {
            this.notify('Previous Adaptive Market Intelligence was restored.');
        }
        this.lastUpdatedAt = Date.now();
        this.notifyReportListeners();
    }

    private handleSessionStopped(): void {
        this.flush();
        this.notifyReportListeners();
    }

    private handleHydrate(symbol: string, displayName: string, ticks: APDTick[], cap: number): void {
        let worker = this.workers.get(symbol);
        if (!worker) {
            worker = new IntelligenceMarketWorker(symbol, displayName, Math.min(cap, this.historyCap));
            this.workers.set(symbol, worker);
        }
        worker.setHistoryCap(Math.min(cap, this.historyCap));
        if (worker.getTickCount() === 0) worker.hydrate(ticks, Math.min(cap, this.historyCap));
        this.maybeRequestMidSessionHydration(symbol, worker);
        this.lastUpdatedAt = Date.now();
        this.notifyReportListeners();
    }

    private handleTick(symbol: string, displayName: string, tick: APDTick): void {
        let worker = this.workers.get(symbol);
        if (!worker) {
            worker = new IntelligenceMarketWorker(symbol, displayName, this.historyCap);
            this.workers.set(symbol, worker);
            this.maybeRequestMidSessionHydration(symbol, worker);
        }
        worker.ingestTick(tick);
        const resolved = worker.resolvePending(this.evaluateOutcome);
        if (resolved.length) {
            resolved.forEach(item => {
                this.knowledge.recordOutcome(
                    symbol,
                    item.pending.kind,
                    item.pending.barrier,
                    item.pending.features,
                    item.win,
                    Date.now()
                );
            });
            this.outcomesThisSession += resolved.length;
            this.lastUpdatedAt = Date.now();
            this.persistSoon();
            this.notifyReportListeners();
        }
    }

    private handleSignals(signals: APDSignal[]): void {
        if (!signals.length) return;
        signals.forEach(signal => {
            const worker = this.workers.get(signal.market);
            if (!worker) return;
            const features = worker.latestFeatures();
            if (!features) return;
            this.knowledge.recordObservation(signal.market);
            this.observationsThisSession += 1;
            worker.trackPending({
                activationId: signal.activationId,
                targetId: signal.target.targetId,
                kind: signal.target.kind,
                barrier: Number.isFinite(signal.target.barrier) ? Number(signal.target.barrier) : null,
                label: signal.target.label,
                entryEpoch: signal.epoch,
                durationTicks: this.durationTicks,
                features,
                contextDigits: [...signal.context],
                triggerDigit: signal.trigger,
            });
            this.lastUpdatedAt = Date.now();
        });
        this.persistSoon();
        this.notifyReportListeners();
    }

    private handleAssess(signal: APDSignal): SignalAssessment | null {
        const worker = this.workers.get(signal.market);
        if (!worker) return null;
        const features = worker.latestFeatures();
        if (!features) return null;
        return this.knowledge.assess(
            signal.market,
            signal.target.kind,
            Number.isFinite(signal.target.barrier) ? Number(signal.target.barrier) : null,
            features
        );
    }

    private handleExecutionStarted(signal: APDSignal): void {
        this.executedActivationIds.add(`${signal.sessionId}:${signal.activationId}`);
    }

    private handleSettlement(signal: APDSignal, profit: number, contractId: string): void {
        const key = `${signal.market}:${contractId}`;
        if (this.settledKeys.has(key)) return;
        this.settledKeys.add(key);
        const list = this.recentSettlements.get(signal.market) || [];
        list.push({
            activationId: signal.activationId,
            contractId,
            market: signal.market,
            label: signal.target.label,
            profit,
            win: profit > 0,
            timestamp: Date.now(),
        });
        while (list.length > RECENT_SETTLEMENTS_CAP) list.shift();
        this.recentSettlements.set(signal.market, list);
        this.lastUpdatedAt = Date.now();
        this.notifyReportListeners();
    }

    // ── Internals ──

    private evaluateOutcome = (
        kind: 'over' | 'under' | 'differs' | 'even' | 'odd',
        barrier: number | null,
        digit: number
    ): boolean =>
        evaluatePrediction({ targetId: '', kind, barrier: barrier === null ? undefined : barrier, label: '' }, digit);

    private maybeRequestMidSessionHydration(symbol: string, worker: IntelligenceMarketWorker): void {
        if (!this.dependencies.hydrator || worker.getHydratedCount() > 0 || worker.candles1m.size() > 0) return;
        const remaining = this.historyCap - worker.getTickCount();
        if (remaining <= 0) return;
        void this.governor
            .enqueue({
                key: `hydrate:${symbol}`,
                execute: async () => {
                    const ticks = await this.dependencies.hydrator!(symbol, remaining);
                    if (ticks?.length) worker.hydrate(ticks, this.historyCap);
                    return true;
                },
            })
            .catch(() => {
                /* hydration is opportunistic; live collection continues regardless */
            });
    }

    private computeStatus(): IntelligenceStatus {
        if (!this.enabled) return 'disabled';
        if (this.dataIssue) return 'data_issue';
        const workers = Array.from(this.workers.values());
        if (!workers.length) return 'initializing';
        const featureReady = workers.filter(
            worker => worker.candles1m.getClosed().length >= FEATURE_WARMUP_CANDLES || worker.getHydratedCount() >= 300
        ).length;
        if (!featureReady) return 'initializing';
        const readyMarkets = workers.filter(worker => this.knowledge.isMarketReady(worker.symbol)).length;
        if (readyMarkets > 0) return this.outcomesThisSession > 0 ? 'learning_and_adapting' : 'ready';
        const totalOutcomes = workers.reduce(
            (total, worker) => total + this.knowledge.totalOutcomesFor(worker.symbol),
            0
        );
        if (totalOutcomes >= 8) return 'building_confidence';
        return 'learning_insufficient_data';
    }

    private buildHeadline(status: IntelligenceStatus): string {
        switch (status) {
            case 'disabled':
                return 'Learning is off. The Auto Pattern Detector is running exactly as before.';
            case 'initializing':
                return 'Collecting market context. The APD continues operating normally meanwhile.';
            case 'learning_insufficient_data':
                return 'The APD is still collecting enough data before any learned insight can be trusted.';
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

    private persistSoon(immediateFlush = false): void {
        if (immediateFlush) {
            this.persistNow();
            return;
        }
        if (this.saveTimer) return;
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            this.persistNow();
        }, SAVE_DEBOUNCE_MS);
    }

    private persistNow(): void {
        if (!this.loginId) return;
        const saved = saveIntelligenceSnapshot(this.loginId, this.knowledge.exportSnapshot());
        if (!saved) this.dataIssue = true;
    }
}
