import type { DigitTrendTrainingRecord } from '../trend/training';
import {
    clearDigitTrendTraining,
    loadDigitTrendTraining,
    saveDigitTrendTrainingRecord,
} from '../trend/training-storage';
import type { DigitTrendSnapshot } from '../trend/types';
import type { APDConfig, APDSignal, APDTick } from '../types';
import type { VirtualProposalResult } from '../virtual-proposal';
import { CapitalSteward, type CapitalStewardConfig, type CapitalStewardSnapshot } from './sandbox/capital-steward';
import { SandboxEconomicEvaluator, type SandboxEconomicSnapshot } from './sandbox/economic-evaluator';
import { makeLedgerEntry, VirtualLedger } from './sandbox/ledger';
import { SandboxPolicyPortfolio, type SandboxPolicyPortfolioSnapshot } from './sandbox/policy-portfolio';
import { DEFAULT_RESEARCH_CAPITAL, VirtualResearchAccount } from './sandbox/virtual-account';
import { createDecisionTrace } from './decision-trace';
import { CAPITAL_FLOOR, MIN_RECENT_SAMPLES, recencyWeight } from './evidence';
import {
    challengeHypothesis,
    generateHypothesisSeeds,
    generateStrategyCandidates,
    makeHypothesis,
} from './hypothesis-engine';
import { classifyInfluence } from './influence';
import {
    CHECKPOINT_INTERVAL_MS,
    dateKeyOf,
    ensureCurrentWeek,
    formatDuration,
    type JournalStore,
    LifetimeTimeline,
    renderWeeklyJournalMarkdown,
    touchDailySection,
} from './journal';
import {
    CAPS,
    type ContextFingerprint,
    type DecisionTrace,
    type HypothesisRecord,
    type InfluenceAuditDecision,
    type IntelligenceAgeState,
    type KnowledgeObject,
    type LedgerEntry,
    type StrategyCandidateRecord,
    type SuperIntelligenceDataFile,
    type SuperRecommendation,
} from './models';
import {
    clearSuperIntelligenceData,
    loadSuperIntelligenceData,
    normalizeKnowledgePromotion,
    normalizeSuperIntelligenceSettings,
    readSuperIntelligenceSettings,
    saveSuperIntelligenceData,
    writeSuperIntelligenceSettings,
} from './persistence';
import { evaluatePromotionGate, promoteKnowledge, reviewPromotedKnowledge } from './promotion';
import {
    CLOSED_SUPER_INTELLIGENCE_RELEASE,
    normalizeSuperIntelligenceReleaseAccess,
    type SuperIntelligenceReleaseAccess,
    UNRESTRICTED_SUPER_INTELLIGENCE_RELEASE,
} from './release-policy';
import { SelfEvaluationLedger } from './self-eval';
import { SuperMarketWorker } from './specialists';
import type {
    APDSuperIntelligenceController,
    SuperIntelligenceSettings,
    SuperIntelligenceStatus,
    SuperIntelligenceStatusReport,
} from './types';
import { SUPER_INTELLIGENCE_SCHEMA_VERSION, SUPER_INTELLIGENCE_STATUS_LABELS } from './types';

const SAVE_DEBOUNCE_MS = 2_000;
const DATA_SAVE_DEBOUNCE_MS = 5_000;
const AGE_HEARTBEAT_MS = 30_000;
const RESEARCH_TICK_MINUTES = 5;
const MAX_OPEN_SANDBOX_ARMS_PER_MARKET = 12;

const capitalConfig = (initialCapital: number): CapitalStewardConfig => ({
    initialCapital,
    riskPercent: 2,
    minimumRisk: CAPITAL_FLOOR,
    maxTotalExposurePercent: 12,
    maxPerMarketExposurePercent: 4,
    maxPerFamilyExposurePercent: 8,
    softDrawdownPercent: 10,
    hardDrawdownPercent: 25,
    defensiveRiskMultiplier: 0.5,
});

interface PendingArm {
    state: 'quote_pending' | 'active';
    symbol: string;
    kind: APDSignal['target']['kind'];
    subject: number | 'family';
    baseline: 'apd_original' | 'candidate' | 'avoid_shadow' | 'original_shadow';
    stake: number;
    balanceBefore: number;
    cycleNumber: number;
    hypothesisId: string | null;
    strategyId: string;
    policyId: string | null;
    policyKind: string | null;
    policyRevision: number | null;
    estimatedWinProbability: number;
    knowledgeIds: string[];
    contextKey: string;
    appliedAt: number;
    sourceSessionId: string;
    sourceActivationId: string;
    sourcePatternId: string;
    sourcePatternVersion: number;
    workerGeneration: number;
    quoteRequestSequence: number;
    quoteRequestId: number | null;
    reservationId: string | null;
    quote: VirtualProposalResult | null;
}

interface LatestSignalIdentity {
    sessionId: string;
    activationId: string;
    patternId: string;
    patternVersion: number;
    tickIndex: number;
    epoch: number;
    createdAt: number;
}

export type VirtualProposalQuote = VirtualProposalResult;

export interface SuperIntelligenceServiceDependencies {
    /** Shared multi-listener stream manager — never a new WebSocket here. */
    marketStream?: {
        subscribe: (symbol: string, onTick: (tick: APDTick) => void) => void;
        unsubscribe: (symbol: string, onTick: (tick: APDTick) => void) => void;
        unsubscribeForRuntime?: (symbol: string, onTick: (tick: APDTick) => void) => Promise<void>;
    };
    /** Proposal-only quote source. It must never issue a buy request. */
    quoteVirtualContract?: (input: {
        symbol: string;
        kind: APDSignal['target']['kind'];
        barrier: number | null;
        durationTicks: number;
        stake: number;
    }) => Promise<VirtualProposalQuote>;
    /** Production host starts fail-closed until its internal release policy resolves. */
    releaseControlled?: boolean;
}

/**
 * Orchestrator of the Super Intelligence environment. The protected APD
 * runtime reaches this layer ONLY through the optional-chained controller
 * returned by getController(); every failure inside this class collapses
 * into the guarded fallback instead of ever propagating into trading.
 */
export class SuperIntelligenceService {
    private settings: SuperIntelligenceSettings = readSuperIntelligenceSettings();
    private fallbackActive = false;
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    private dataSaveTimer: ReturnType<typeof setTimeout> | null = null;
    private ageTimer: ReturnType<typeof setInterval> | null = null;
    private noticeHandler: ((message: string) => void) | null = null;
    private readonly reportListeners = new Set<() => void>();

    // ── Scope / workers ──
    private readonly workers = new Map<string, SuperMarketWorker>();
    private readonly digitTrendBySymbol = new Map<string, DigitTrendSnapshot>();
    private readonly trainedDigitTrendBySymbol = new Map<string, DigitTrendTrainingRecord>();
    private readonly apdFedSymbols = new Set<string>();
    private readonly standaloneFedSymbols = new Set<string>();
    private readonly standaloneHandlers = new Map<string, (tick: APDTick) => void>();
    private targetSymbols = new Set<string>();
    private learningScopeActive = false;
    private loginId = '';
    private historyCap = 1_000;
    private durationTicks = 1;

    // ── Learned stores (user-scoped, bounded) ──
    private readonly knowledge = new Map<string, KnowledgeObject[]>();
    private readonly hypotheses = new Map<string, HypothesisRecord[]>();
    private strategyCandidates: StrategyCandidateRecord[] = [];
    private readonly pendingArms = new Map<string, PendingArm>();
    private proposalGeneration = 0;
    private nextProposalRequestId = 0;
    private activeSessionId: string | null = null;
    private runtimeSessionState: 'legacy' | 'active' | 'stopped' = 'legacy';
    private readonly latestSignalBySpecialist = new Map<string, LatestSignalIdentity>();
    private readonly dailyMarketSets = new Map<string, Set<string>>();

    private account = new VirtualResearchAccount();
    private capital = new CapitalSteward(capitalConfig(DEFAULT_RESEARCH_CAPITAL));
    private policyPortfolio = new SandboxPolicyPortfolio(DEFAULT_RESEARCH_CAPITAL);
    private economicEvaluator = new SandboxEconomicEvaluator();
    private enabledPredictionKeys = new Set<string>();
    private readonly ledger = new VirtualLedger();
    private readonly selfEval = new SelfEvaluationLedger();
    private readonly journalStore: JournalStore = { current: null, archived: [] };
    private readonly timeline = new LifetimeTimeline();
    private age: IntelligenceAgeState = {
        firstActivatedAt: null,
        totalActiveMs: 0,
        lastSessionStartedAt: null,
        knowledgeVersion: SUPER_INTELLIGENCE_SCHEMA_VERSION,
    };
    private lastCheckpointActiveMs = 0;
    private lastResearchTickBySymbol = new Map<string, number>();
    private auditLog: string[] = [];
    private lastRecommendationSummary: string | null = null;
    private releaseAccess: SuperIntelligenceReleaseAccess = { ...UNRESTRICTED_SUPER_INTELLIGENCE_RELEASE };

    constructor(private readonly dependencies: SuperIntelligenceServiceDependencies = {}) {
        if (dependencies.releaseControlled) this.releaseAccess = { ...CLOSED_SUPER_INTELLIGENCE_RELEASE };
        this.rebuildCapitalSteward();
    }

    // ── Guarded boundary ──

    private guarded<T>(operation: () => T): T | null {
        try {
            this.fallbackActive = false;
            return operation();
        } catch {
            this.fallbackActive = true;
            return null;
        }
    }

    private audit(message: string): void {
        this.auditLog.push(`${new Date().toISOString()} ${message}`);
        while (this.auditLog.length > CAPS.AUDIT_LOG) this.auditLog.shift();
    }

    // ── Mode transitions (Stage A contract preserved) ──

    setReleaseAccess(access: SuperIntelligenceReleaseAccess): void {
        const next = normalizeSuperIntelligenceReleaseAccess(access);
        const previous = this.releaseAccess;
        if (
            previous.sandboxAllowed === next.sandboxAllowed &&
            previous.researchAllowed === next.researchAllowed &&
            previous.influenceAllowed === next.influenceAllowed &&
            previous.reason === next.reason
        ) {
            return;
        }

        this.releaseAccess = next;
        if (!next.sandboxAllowed) {
            this.exitLearningInfrastructure();
            this.cancelAllPendingArms('V2 release rollback');
            this.workers.clear();
            this.targetSymbols.clear();
            this.learningScopeActive = false;
            this.latestSignalBySpecialist.clear();
            this.enabledPredictionKeys.clear();
            this.activeSessionId = null;
            this.runtimeSessionState = 'stopped';
            this.audit('V2 release rollback applied — Super Intelligence runtime detached from APD.');
        } else {
            if (!next.researchAllowed) this.cancelAllPendingArms('Research cohort access removed');
            if (!next.influenceAllowed) this.lastRecommendationSummary = null;
            this.enterLearningInfrastructureIfEligible();
            this.audit(
                `V2 release access applied — research=${next.researchAllowed ? 'allowed' : 'blocked'}, influence=${next.influenceAllowed ? 'allowed' : 'blocked'}.`
            );
        }
        this.emitChange();
    }

    getReleaseAccess(): SuperIntelligenceReleaseAccess {
        return { ...this.releaseAccess };
    }

    setEnabled(enabled: boolean): void {
        if (this.guarded(() => this.applySettings({ ...this.settings, enabled })) === null) return;
        if (enabled) this.enterLearningInfrastructureIfEligible();
        else this.exitLearningInfrastructure();
        this.notify(
            enabled
                ? 'Super Intelligence enabled — Learning is available.'
                : 'Super Intelligence disabled — no learning, research or influence; stored knowledge preserved.'
        );
    }

    setLearning(learning: boolean): void {
        if (this.guarded(() => this.applySettings({ ...this.settings, learning })) === null) return;
        if (this.isLearningEnabled()) {
            this.enterLearningInfrastructureIfEligible();
            if (!this.age.firstActivatedAt) {
                this.age.firstActivatedAt = Date.now();
                this.timeline.add('activation', 'First activation — lifetime learning begins.', Date.now());
            }
            this.syncScope(Array.from(this.targetSymbols), new Set(this.apdFedSymbols));
        } else {
            this.exitLearningInfrastructure();
        }
        this.notify(
            learning
                ? 'Super Intelligence Learning active — observing markets and APD decisions.'
                : 'Super Intelligence Learning paused — stored knowledge preserved.'
        );
    }

    setResearch(research: boolean): void {
        if (this.guarded(() => this.applySettings({ ...this.settings, research })) === null) return;
        if (!research) this.cancelAllPendingArms('Research disabled');
        this.notify(
            research
                ? 'Super Intelligence Research active — hypotheses are tested in the virtual sandbox only.'
                : 'Super Intelligence Research stopped — validated knowledge and journal history preserved.'
        );
    }

    setDecisionInfluence(decisionInfluence: boolean): void {
        if (this.guarded(() => this.applySettings({ ...this.settings, decisionInfluence })) === null) return;
        this.notify(
            decisionInfluence
                ? 'Super Intelligence Decision Influence armed — mature promoted knowledge may now advise qualified opportunities.'
                : 'Super Intelligence Decision Influence off — APD baseline execution is untouched by Super Intelligence.'
        );
    }

    setAutoPromotion(autoPromotion: boolean): void {
        if (this.guarded(() => this.applySettings({ ...this.settings, autoPromotion })) === null) return;
        this.notify(
            autoPromotion
                ? 'Super Intelligence Auto Promotion active — only strict-gate validated knowledge becomes decision-eligible.'
                : 'Super Intelligence Auto Promotion off — promotion requires your manual approval.'
        );
    }

    setAllowHighRiskContractInfluence(allowHighRiskContractInfluence: boolean): void {
        if (this.guarded(() => this.applySettings({ ...this.settings, allowHighRiskContractInfluence })) === null)
            return;
        this.notify(
            allowHighRiskContractInfluence
                ? 'Higher-risk contract influence enabled — stronger exact-proposal evidence is still mandatory.'
                : 'Higher-risk contract influence disabled — conservative barrier policy restored.'
        );
    }

    private applySettings(candidate: SuperIntelligenceSettings): void {
        this.settings = normalizeSuperIntelligenceSettings(candidate);
        this.scheduleSave();
        this.emitChange();
    }

    // ── Reporting ──

    getStatusReport(): SuperIntelligenceStatusReport {
        const report: SuperIntelligenceStatusReport = {
            enabled: this.isEnabled(),
            learning: this.isLearningEnabled(),
            research: this.isResearchEnabled(),
            decisionInfluence: this.isDecisionInfluenceEnabled(),
            autoPromotion: this.isAutoPromotionEnabled(),
            allowHighRiskContractInfluence:
                this.isDecisionInfluenceEnabled() && this.settings.allowHighRiskContractInfluence,
            status: this.deriveStatus(),
            statusLabel: '',
        };
        report.statusLabel = SUPER_INTELLIGENCE_STATUS_LABELS[report.status];
        return report;
    }

    private deriveStatus(): SuperIntelligenceStatus {
        if (!this.isEnabled()) return 'disabled';
        if (this.fallbackActive) return 'fallback_active';
        if (this.isAutoPromotionEnabled()) return 'auto_promotion_active';
        if (this.isDecisionInfluenceEnabled()) return 'decision_ready';
        if (this.isResearchEnabled()) return 'researching';
        if (this.isLearningEnabled()) return 'learning';
        return 'data_limited';
    }

    isEnabled(): boolean {
        return this.releaseAccess.sandboxAllowed && this.settings.enabled;
    }

    isLearningEnabled(): boolean {
        return this.isEnabled() && this.settings.learning;
    }

    isResearchEnabled(): boolean {
        return this.releaseAccess.researchAllowed && this.isLearningEnabled() && this.settings.research;
    }

    isDecisionInfluenceEnabled(): boolean {
        return this.releaseAccess.influenceAllowed && this.isLearningEnabled() && this.settings.decisionInfluence;
    }

    isAutoPromotionEnabled(): boolean {
        return this.isResearchEnabled() && this.isDecisionInfluenceEnabled() && this.settings.autoPromotion;
    }

    /** Transparency panel payload (document section 76). */
    getTransparencyReport(): {
        intelligenceAgeText: string;
        firstActivatedAt: number | null;
        markets: number;
        specialists: number;
        hypothesesTesting: number;
        hypothesesSupported: number;
        hypothesesRejected: number;
        promotedCount: number;
        readyForPromotion: KnowledgeObject[];
        demotedRetiredCount: number;
        journalWeek: string | null;
        lastDiscovery: string | null;
        recommendationAccuracy: number | null;
        avoidRegretShare: number | null;
        wallet: ReturnType<VirtualResearchAccount['getState']>;
        capital: CapitalStewardSnapshot;
        policyPortfolio: SandboxPolicyPortfolioSnapshot;
        economicEvidence: SandboxEconomicSnapshot;
        digitTrendTrainingMarkets: number;
        stewardship: number;
        currentCycleTrades: number;
        latestStrategyCandidate: StrategyCandidateRecord | null;
        ledger: LedgerEntry[];
        recentDecisions: DecisionTrace[];
        auditLog: string[];
    } {
        let specialists = 0;
        this.workers.forEach(worker => {
            specialists += worker.specialists.size;
        });
        let testing = 0;
        let supported = 0;
        let rejected = 0;
        this.hypotheses.forEach(records => {
            records.forEach(record => {
                if (record.status === 'testing' || record.status === 'dormant') testing += 1;
                else if (record.status === 'supported' || record.status === 'promoted') supported += 1;
                else if (record.status === 'rejected') rejected += 1;
            });
        });
        let promoted = 0;
        let demotedRetired = 0;
        const ready: KnowledgeObject[] = [];
        this.knowledge.forEach(objects => {
            objects.forEach(object => {
                if (object.promotion === 'promoted') promoted += 1;
                if (object.promotion === 'demoted' || object.promotion === 'retired') demotedRetired += 1;
                if (object.promotion === 'ready_for_promotion') ready.push(object);
            });
        });
        const wallet = this.account.getState();
        const accuracyBase =
            this.selfEval.get('').triggersRecommended || this.countSelfEvalField('triggersRecommended');
        const recoWins = this.countSelfEvalField('recommendedWins');
        const avoids = this.countSelfEvalField('avoidsIssued');
        const regret = this.countSelfEvalField('avoidedWouldHaveWon');
        return {
            intelligenceAgeText: formatDuration(this.age.totalActiveMs),
            firstActivatedAt: this.age.firstActivatedAt,
            markets: this.workers.size,
            specialists,
            hypothesesTesting: testing,
            hypothesesSupported: supported,
            hypothesesRejected: rejected,
            promotedCount: promoted,
            readyForPromotion: ready.slice(-6),
            demotedRetiredCount: demotedRetired,
            journalWeek: this.journalStore.current?.weekId ?? null,
            lastDiscovery: this.lastRecommendationSummary,
            recommendationAccuracy: accuracyBase ? recoWins / Math.max(1, accuracyBase) : null,
            avoidRegretShare: avoids ? regret / avoids : null,
            wallet,
            capital: this.capital.snapshot(),
            policyPortfolio: this.policyPortfolio.snapshot(),
            economicEvidence: this.economicEvaluator.snapshot(),
            digitTrendTrainingMarkets: this.trainedDigitTrendBySymbol.size,
            stewardship: this.account.stewardship(),
            currentCycleTrades: wallet.cycle.trades,
            latestStrategyCandidate: this.strategyCandidates[this.strategyCandidates.length - 1] ?? null,
            ledger: this.ledger.all().slice(-20).reverse(),
            recentDecisions: this.recentDecisionTraces(),
            auditLog: this.auditLog.slice(-20).reverse(),
        };
    }

    private countSelfEvalField(
        field: 'triggersRecommended' | 'recommendedWins' | 'avoidsIssued' | 'avoidedWouldHaveWon'
    ): number {
        let total = 0;
        Object.values(this.selfEval.all()).forEach(counters => {
            total += counters[field];
        });
        return total;
    }

    // ── UI plumbing ──

    subscribe(listener: () => void): () => void {
        this.reportListeners.add(listener);
        return () => {
            this.reportListeners.delete(listener);
        };
    }

    onNotice(handler: ((message: string) => void) | null): void {
        this.noticeHandler = handler;
    }

    private notify(message: string): void {
        try {
            this.noticeHandler?.(message);
        } catch {
            /* UI notice delivery must never break the service */
        }
    }

    private emitChange(): void {
        this.reportListeners.forEach(listener => {
            try {
                listener();
            } catch {
                /* listener failures stay local */
            }
        });
    }

    // ── Lifecycle: user + scope ──

    /** User boundary — absolute per-loginid isolation of every learned byte. */
    setAuthenticatedUser(loginId: string): void {
        if (this.guarded(() => this.handleUserChange(loginId)) === null) return;
    }

    private handleUserChange(loginId: string): void {
        const next = String(loginId || '');
        if (next === this.loginId) return;
        this.digitTrendBySymbol.clear();
        if (this.loginId) this.flushData();
        this.cancelAllPendingArms('Authenticated user changed');
        this.activeSessionId = null;
        this.runtimeSessionState = 'legacy';
        this.latestSignalBySpecialist.clear();
        this.loginId = next;
        this.trainedDigitTrendBySymbol.clear();
        this.knowledge.clear();
        this.hypotheses.clear();
        this.strategyCandidates = [];
        this.dailyMarketSets.clear();
        this.journalStore.current = null;
        this.journalStore.archived = [];
        this.account = new VirtualResearchAccount();
        this.policyPortfolio = new SandboxPolicyPortfolio(DEFAULT_RESEARCH_CAPITAL);
        this.economicEvaluator = new SandboxEconomicEvaluator();
        this.ledger.clear();
        this.auditLog = [];
        this.lastRecommendationSummary = null;
        this.lastCheckpointActiveMs = 0;
        this.workers.forEach(worker => {
            worker.specialists.clear();
            worker.traces.length = 0;
        });
        this.age = {
            firstActivatedAt: null,
            totalActiveMs: 0,
            lastSessionStartedAt: null,
            knowledgeVersion: SUPER_INTELLIGENCE_SCHEMA_VERSION,
        };
        const file = loadSuperIntelligenceData(this.loginId);
        if (file) this.restoreFromFile(file);
        else this.rebuildCapitalSteward();
        const trendTraining = loadDigitTrendTraining(this.loginId);
        Object.values(trendTraining?.records ?? {}).forEach(record => {
            if (record.mature) this.trainedDigitTrendBySymbol.set(record.symbol, record);
        });
        this.emitChange();
    }

    /**
     * Markets-to-Monitor is the HARD scope boundary. Symbols outside the
     * user's group selection never learn, never research and never influence.
     */
    syncScope(symbols: string[], apdStreamed: Set<string>): void {
        if (this.guarded(() => this.handleScopeSync(symbols, apdStreamed)) === null) return;
    }

    private handleScopeSync(symbols: string[], apdStreamed: Set<string>): void {
        if (!this.isLearningEnabled()) return;
        // The host passes ONLY the user's enabled digit markets; activating
        // the scope gate makes that list the hard boundary from now on.
        this.learningScopeActive = true;
        const nextTargets = new Set(symbols);
        const previousStandalone = Array.from(this.standaloneFedSymbols);
        this.targetSymbols = nextTargets;

        // Drop workers that left the scope entirely.
        Array.from(this.workers.keys()).forEach(symbol => {
            if (!nextTargets.has(symbol)) {
                this.cancelPendingArmsForSymbol(symbol, 'Market left the Super Intelligence scope');
                this.releaseStandaloneFeed(symbol);
                this.workers.delete(symbol);
            }
        });

        nextTargets.forEach(symbol => {
            if (!this.workers.has(symbol)) {
                const existingName = symbol;
                this.workers.set(
                    symbol,
                    new SuperMarketWorker(symbol, existingName, this.historyCap, {
                        onMinuteCompleted: input => this.handleMinuteCompleted(input),
                        onOutcomesResolved: resolutions => this.handleOutcomesResolved(resolutions),
                    })
                );
            }
        });

        const confirmedApdFeeds = new Set(this.apdFedSymbols);
        apdStreamed.forEach(symbol => {
            if (nextTargets.has(symbol)) confirmedApdFeeds.add(symbol);
        });
        this.apdFedSymbols.clear();
        confirmedApdFeeds.forEach(symbol => this.apdFedSymbols.add(symbol));

        if (this.dependencies.marketStream) {
            // Exactly ONE subscription per market at any moment.
            previousStandalone.forEach(symbol => {
                if (this.apdFedSymbols.has(symbol) || !nextTargets.has(symbol)) this.releaseStandaloneFeed(symbol);
            });
            nextTargets.forEach(symbol => {
                if (!this.apdFedSymbols.has(symbol)) this.ensureStandaloneFeed(symbol);
            });
        }
        this.emitChange();
    }

    private ensureStandaloneFeed(symbol: string): void {
        if (
            !this.dependencies.marketStream ||
            this.standaloneFedSymbols.has(symbol) ||
            this.apdFedSymbols.has(symbol)
        ) {
            return;
        }
        const worker = this.workers.get(symbol);
        if (!worker) return;
        const handler = (tick: APDTick): void => {
            if (!this.isLearningEnabled() || !this.isWithinLearningScope(symbol)) return;
            if (this.apdFedSymbols.has(symbol)) return;
            this.guarded(() => {
                worker.ingestTick(tick);
                return true;
            });
        };
        this.standaloneFedSymbols.add(symbol);
        this.standaloneHandlers.set(symbol, handler);
        this.dependencies.marketStream.subscribe(symbol, handler);
    }

    private async releaseStandaloneFeed(symbol: string, forRuntime = false): Promise<void> {
        if (!this.standaloneFedSymbols.has(symbol)) return;
        this.standaloneFedSymbols.delete(symbol);
        const handler = this.standaloneHandlers.get(symbol);
        this.standaloneHandlers.delete(symbol);
        try {
            if (handler && forRuntime && this.dependencies.marketStream?.unsubscribeForRuntime) {
                await this.dependencies.marketStream.unsubscribeForRuntime(symbol, handler);
            } else if (handler) {
                this.dependencies.marketStream?.unsubscribe(symbol, handler);
            }
        } catch {
            /* best-effort */
        }
    }

    private exitLearningInfrastructure(): void {
        this.cancelAllPendingArms('Learning disabled');
        Array.from(this.standaloneFedSymbols).forEach(symbol => this.releaseStandaloneFeed(symbol));
        this.standaloneFedSymbols.clear();
        this.apdFedSymbols.clear();
        if (this.ageTimer) {
            clearInterval(this.ageTimer);
            this.ageTimer = null;
        }
        this.flushData();
    }

    /**
     * Suspend learning infrastructure WITHOUT changing user settings.
     * Called when the APD tab is unmounted (user navigates away) so that
     * background tick subscriptions, workers, and intervals stop. When
     * the user returns to APD, the activateMarkets/syncScope effects
     * re-enter learning infrastructure (settings are preserved).
     */
    suspendForNavigation(): void {
        this.exitLearningInfrastructure();
    }

    private enterLearningInfrastructureIfEligible(): void {
        if (!this.isLearningEnabled() || this.ageTimer) return;
        this.ageTimer = setInterval(() => this.guarded(() => this.heartbeat()), AGE_HEARTBEAT_MS);
    }

    /**
     * Markets-to-Monitor is the HARD scope boundary. Until the host has
     * delivered the enabled-symbol list, nothing learns; afterwards only
     * symbols inside that list ever learn, research or influence.
     */
    isWithinLearningScope(symbol: string): boolean {
        return this.learningScopeActive ? this.targetSymbols.has(symbol) : false;
    }

    // ── Runtime controller ──

    getController(): APDSuperIntelligenceController {
        return {
            isEnabled: () => this.isEnabled(),
            canInfluence: () => this.isDecisionInfluenceEnabled(),
            sessionStarted: (config, loginId, sessionId) =>
                this.handleSessionStarted(config, loginId, sessionId).catch(() => undefined),
            sessionStopped: () => this.guarded(() => this.handleSessionStopped()),
            hydrateMarket: (symbol, displayName, ticks, cap) =>
                this.isLearningEnabled()
                    ? this.guarded(() => this.handleHydrateMarket(symbol, displayName, ticks, cap))
                    : null,
            marketStreamReady: symbol => this.guarded(() => this.handleMarketStreamReady(symbol)),
            observeTick: event =>
                this.isLearningEnabled()
                    ? this.guarded(() => {
                          if (event.trend) this.recordDigitTrend(event.symbol, event.trend);
                          this.handleObserveTick(event.symbol, event.tick);
                      })
                    : null,
            observeSignals: signals =>
                this.isLearningEnabled() ? this.guarded(() => this.handleObserveSignals(signals)) : null,
            assessQualifiedSignal: (signal, amiState) =>
                this.isDecisionInfluenceEnabled()
                    ? this.guarded(() => this.handleAssessQualifiedSignal(signal, amiState))
                    : null,
            executionStarted: (signal, stake, appliedBarrier) =>
                this.isResearchEnabled()
                    ? this.guarded(() => this.handleExecutionStarted(signal, stake, appliedBarrier))
                    : null,
            settlementRecorded: (signal, profit) =>
                this.isResearchEnabled() ? this.guarded(() => this.handleSettlementRecorded(signal, profit)) : null,
        };
    }

    private async handleSessionStarted(
        config: Partial<APDConfig> & {
            enabledPredictions?: Array<{ kind: APDSignal['target']['kind']; barrier?: number }>;
        },
        loginId: string,
        sessionId?: string
    ): Promise<void> {
        this.digitTrendBySymbol.clear();
        this.handleUserChange(String(loginId || ''));
        this.cancelAllPendingArms('A new APD session started');
        this.activeSessionId = sessionId ? String(sessionId) : null;
        this.runtimeSessionState = 'active';
        this.latestSignalBySpecialist.clear();
        this.enabledPredictionKeys = new Set(
            (config.enabledPredictions ?? []).map(target => `${target.kind}:${target.barrier ?? 'family'}`)
        );
        this.historyCap = Math.max(100, Math.floor(config.historySize ?? 1_000));
        this.durationTicks = Math.max(1, Math.floor(config.duration ?? 1));
        this.age.lastSessionStartedAt = Date.now();
        // A live APD session is the sole transport owner. Relinquish standalone
        // listeners before worker warm-up so the socket never carries competing
        // subscriptions for the same market during the handover window.
        await Promise.all(
            Array.from(this.standaloneFedSymbols).map(symbol => this.releaseStandaloneFeed(symbol, true))
        );
        this.apdFedSymbols.clear();
        this.workers.forEach(worker => {
            worker.setHistoryCap(this.historyCap);
            worker.beginStreamGeneration();
        });
        this.audit(`Session started — historyCap=${this.historyCap}, duration=${this.durationTicks}.`);
        this.emitChange();
    }

    private handleSessionStopped(): void {
        this.digitTrendBySymbol.clear();
        this.cancelAllPendingArms('APD session stopped');
        this.activeSessionId = null;
        this.runtimeSessionState = 'stopped';
        this.latestSignalBySpecialist.clear();
        this.enabledPredictionKeys.clear();
        // Learning continues independently of Start/Stop; reclaim standalone
        // feeds for scoped markets so observation never skips a beat.
        this.apdFedSymbols.clear();
        if (this.dependencies.marketStream && this.isLearningEnabled()) {
            this.targetSymbols.forEach(symbol => {
                if (!this.apdFedSymbols.has(symbol)) this.ensureStandaloneFeed(symbol);
            });
        }
        this.audit('Session stopped — continuous learning reclaimed standalone feeds.');
        this.emitChange();
    }

    private handleHydrateMarket(symbol: string, displayName: string, ticks: APDTick[], historyCap: number): void {
        if (!this.isLearningEnabled() || !this.isWithinLearningScope(symbol)) return;
        let worker = this.workers.get(symbol);
        if (!worker) {
            worker = new SuperMarketWorker(symbol, displayName, historyCap, {
                onMinuteCompleted: input => this.handleMinuteCompleted(input),
                onOutcomesResolved: resolutions => this.handleOutcomesResolved(resolutions),
            });
            this.workers.set(symbol, worker);
        }
        this.cancelPendingArmsForSymbol(symbol, 'Market stream generation changed');
        if (!worker.isHydrated()) worker.hydrate(ticks);
        this.scheduleDataSave();
    }

    private handleMarketStreamReady(symbol: string): void {
        this.apdFedSymbols.add(symbol);
        if (this.isLearningEnabled() && this.standaloneFedSymbols.has(symbol)) this.releaseStandaloneFeed(symbol);
    }

    private handleObserveTick(symbol: string, tick: APDTick): void {
        if (!this.isLearningEnabled() || !this.isWithinLearningScope(symbol)) return;
        const worker = this.workers.get(symbol);
        if (!worker) return;
        worker.ingestTick(tick);
    }

    private recordDigitTrend(symbol: string, trend: DigitTrendSnapshot): void {
        this.digitTrendBySymbol.set(symbol, JSON.parse(JSON.stringify(trend)) as DigitTrendSnapshot);
    }

    getDigitTrendContext(symbol: string): DigitTrendSnapshot | null {
        const trend = this.digitTrendBySymbol.get(symbol);
        return trend ? (JSON.parse(JSON.stringify(trend)) as DigitTrendSnapshot) : null;
    }

    recordDigitTrendTraining(record: DigitTrendTrainingRecord): void {
        if (!this.loginId) return;
        const persisted = saveDigitTrendTrainingRecord(this.loginId, record);
        if (!persisted) {
            this.audit(
                `${record.symbol} Digit Trend training was rejected because its persistence record was invalid.`
            );
            this.emitChange();
            return;
        }
        if (record.mature) this.trainedDigitTrendBySymbol.set(record.symbol, record);
        else this.trainedDigitTrendBySymbol.delete(record.symbol);
        this.audit(
            `${record.symbol} Digit Trend training ${record.mature ? 'accepted' : 'retained as immature'} — ${record.sampleSize}/${record.requestedTicks} ticks, ${record.status}.`
        );
        this.emitChange();
    }

    private handleObserveSignals(signals: APDSignal[]): void {
        if (!this.isLearningEnabled()) return;
        signals.forEach(signal => {
            if (!this.isWithinLearningScope(signal.market)) return;
            if (!this.rememberLatestSignal(signal)) return;
            const worker = this.workers.get(signal.market);
            if (!worker) return;
            worker.observeSignals([signal]);
            this.captureTrace(worker, signal, null, false);
            if (this.isResearchEnabled()) this.considerSandboxArms(worker, signal);
        });
    }

    private signalIdentityKey(signal: Pick<APDSignal, 'market' | 'target'>): string {
        return `${signal.market}|${signal.target.kind}`;
    }

    private rememberLatestSignal(signal: APDSignal): boolean {
        if (this.runtimeSessionState === 'stopped') return false;
        if (this.activeSessionId === null) this.activeSessionId = signal.sessionId;
        if (signal.sessionId !== this.activeSessionId) return false;

        const key = this.signalIdentityKey(signal);
        const current = this.latestSignalBySpecialist.get(key);
        if (current?.activationId === signal.activationId) return true;
        if (current) {
            const nextOrder = [signal.tickIndex, signal.epoch, signal.createdAt, signal.patternVersion];
            const currentOrder = [current.tickIndex, current.epoch, current.createdAt, current.patternVersion];
            for (let index = 0; index < nextOrder.length; index += 1) {
                if (nextOrder[index] > currentOrder[index]) break;
                if (nextOrder[index] < currentOrder[index]) return false;
            }
        }
        this.latestSignalBySpecialist.set(key, {
            sessionId: signal.sessionId,
            activationId: signal.activationId,
            patternId: signal.patternId,
            patternVersion: signal.patternVersion,
            tickIndex: signal.tickIndex,
            epoch: signal.epoch,
            createdAt: signal.createdAt,
        });
        return true;
    }

    private isArmSourceCurrent(arm: PendingArm): boolean {
        if (this.runtimeSessionState === 'stopped' || arm.sourceSessionId !== this.activeSessionId) return false;
        const current = this.latestSignalBySpecialist.get(`${arm.symbol}|${arm.kind}`);
        return Boolean(
            current &&
                current.activationId === arm.sourceActivationId &&
                current.patternId === arm.sourcePatternId &&
                current.patternVersion === arm.sourcePatternVersion
        );
    }

    private handleAssessQualifiedSignal(signal: APDSignal, amiState: string | null): SuperRecommendation | null {
        if (!this.rememberLatestSignal(signal)) return null;
        if (!this.isWithinLearningScope(signal.market)) return null;
        const worker = this.workers.get(signal.market);
        if (!worker) return null;

        const fingerprint = this.fingerprintFor(worker);
        this.captureTrace(worker, signal, amiState, true);

        if (!this.isDecisionInfluenceEnabled()) {
            this.updateTraceInfluence(worker, signal.activationId, {
                action: 'learning_only',
                state: 'learning_only',
                reasons: ['Decision Influence was off; the qualified APD signal remained unchanged.'],
                reliability: null,
                sampleCount: 0,
                recommendedBarrier: null,
            });
            return null;
        }

        const specialistKey = `${signal.market}|${signal.target.kind}`;
        const specialist = worker.specialists.get(signal.target.kind);
        const recommendation = classifyInfluence({
            signal,
            contextKey: fingerprint.key,
            specialist,
            knowledge: this.knowledge.get(specialistKey) ?? [],
            allowHighRiskContractInfluence: this.settings.allowHighRiskContractInfluence,
            isUserEnabledTarget: (kind, barrier) => this.enabledPredictionKeys.has(`${kind}:${barrier ?? 'family'}`),
        });
        if (!recommendation) {
            this.updateTraceInfluence(worker, signal.activationId, {
                action: 'baseline',
                state: 'no_opinion',
                reasons: ['No current promoted evidence qualified to alter this APD signal.'],
                reliability: null,
                sampleCount: 0,
                recommendedBarrier: null,
            });
            return null;
        }

        this.updateTraceInfluence(worker, signal.activationId, {
            action: recommendation.action,
            state: recommendation.state,
            reasons: [...recommendation.reasons],
            reliability: recommendation.reliability,
            sampleCount: recommendation.sampleCount,
            recommendedBarrier: recommendation.trigger?.recommendedBarrier ?? null,
        });

        if (recommendation.action === 'avoid_shadow') {
            const evalKey = this.selfEval.keyFor(this.loginId, signal.market, signal.target.kind);
            this.selfEval.recordAvoidIssued(evalKey);
            this.trackEvidenceArm(worker, signal, fingerprint, 'avoid_shadow');
            this.lastRecommendationSummary = `AVOID ${signal.marketName} ${signal.target.label}: ${recommendation.reasons.join(' ')}`;
            this.audit(`AVOID issued for ${signal.activationId} (${signal.market}).`);
            this.notify(this.lastRecommendationSummary);
            this.scheduleDataSave();
            return recommendation;
        }

        if (recommendation.action === 'recommend_trigger' && recommendation.trigger) {
            const evalKey = this.selfEval.keyFor(this.loginId, signal.market, signal.target.kind);
            this.selfEval.recordTriggerRecommended(evalKey);
            this.trackEvidenceArm(worker, signal, fingerprint, 'original_shadow');
            this.lastRecommendationSummary = `Trigger recommendation for ${signal.marketName}: ${recommendation.trigger.originalBarrier} → ${recommendation.trigger.recommendedBarrier}.`;
            this.audit(this.lastRecommendationSummary);
            this.notify(this.lastRecommendationSummary);
            this.scheduleDataSave();
            return recommendation;
        }

        return recommendation.state === 'insufficient' ? null : recommendation;
    }

    private handleExecutionStarted(signal: APDSignal, _stake: number, appliedBarrier: number | null): void {
        const worker = this.workers.get(signal.market);
        if (!worker) return;
        const traceIndex = worker.traces.findIndex(candidate => candidate.activationId === signal.activationId);
        if (traceIndex >= 0) {
            worker.traces[traceIndex] = Object.freeze({
                ...worker.traces[traceIndex],
                executed: true,
                appliedBarrier,
                outcome: 'pending' as const,
                profit: null,
            });
        }
        // A substituted trigger becomes a genuine sandbox trade: simulated
        // stake, simulated settlement — never an API purchase.
        if (this.isResearchEnabled() && appliedBarrier !== null && Number(signal.target.barrier) !== appliedBarrier) {
            this.openSandboxArm(worker, signal, appliedBarrier, 'candidate', null);
        }
        this.scheduleDataSave();
    }

    private handleSettlementRecorded(signal: APDSignal, profit: number): void {
        const worker = this.workers.get(signal.market);
        if (!worker) return;
        const win = profit > 0;
        const fingerprint = worker.getFingerprint();
        const contextKey = fingerprint?.key ?? '';
        const originalBarrier = Number(signal.target.barrier);

        // APD decision-path knowledge accrues under the ORIGINAL trigger.
        this.recordRealOutcome(worker, signal.target.kind, contextKey, originalBarrier, win);

        const traceIndex = worker.traces.findIndex(candidate => candidate.activationId === signal.activationId);
        if (traceIndex >= 0) {
            worker.traces[traceIndex] = Object.freeze({
                ...worker.traces[traceIndex],
                outcome: win ? ('win' as const) : ('loss' as const),
                profit,
            });
        }

        // A really-executed recommended trigger earns its own isolated evidence.
        const applied = traceIndex >= 0 ? worker.traces[traceIndex].appliedBarrier : null;
        if (applied !== null && applied !== originalBarrier) {
            const evalKey = this.selfEval.keyFor(this.loginId, signal.market, signal.target.kind);
            this.selfEval.recordRecommendedOutcome(evalKey, win);
            this.recordRealOutcome(worker, signal.target.kind, contextKey, applied, win);
        }
        this.scheduleDataSave();
    }

    // ── Evidence capture ──

    private captureTrace(
        worker: SuperMarketWorker,
        signal: APDSignal,
        amiState: string | null,
        qualifiedPath: boolean
    ): DecisionTrace | null {
        const existing = worker.traces.find(candidate => candidate.activationId === signal.activationId);
        if (existing) return existing;
        if (!qualifiedPath && worker.traces.length >= CAPS.TRACES_PER_MARKET) return null;
        const fingerprint = this.fingerprintFor(worker);
        const trace = createDecisionTrace({
            loginId: this.loginId,
            activationId: signal.activationId,
            symbol: signal.market,
            kind: signal.target.kind,
            patternPath: `${signal.patternId}:v${signal.patternVersion}`,
            proposedBarrier: Number.isFinite(Number(signal.target.barrier)) ? Number(signal.target.barrier) : null,
            triggerDigit: signal.trigger,
            confidence: signal.confidence,
            hitRate: signal.hitRate,
            sampleSize: signal.sampleSize,
            contextKey: fingerprint?.key ?? '',
            context: fingerprint,
            amiState,
            executed: false,
            recovery: Boolean(signal.isRecovery),
            appliedBarrier: null,
            influenceDecision: {
                action: this.isDecisionInfluenceEnabled() ? 'baseline' : 'learning_only',
                state: this.isDecisionInfluenceEnabled() ? 'no_opinion' : 'learning_only',
                reasons: [
                    this.isDecisionInfluenceEnabled()
                        ? 'Awaiting optional influence review.'
                        : 'Decision Influence was off; this trace is learning-only.',
                ],
                reliability: null,
                sampleCount: 0,
                recommendedBarrier: null,
            },
            epoch: signal.epoch,
        });
        worker.captureTrace(trace);
        return trace;
    }

    private updateTraceInfluence(
        worker: SuperMarketWorker,
        activationId: string,
        influenceDecision: InfluenceAuditDecision
    ): void {
        const traceIndex = worker.traces.findIndex(candidate => candidate.activationId === activationId);
        if (traceIndex < 0) return;
        worker.traces[traceIndex] = Object.freeze({
            ...worker.traces[traceIndex],
            influenceDecision: Object.freeze({
                ...influenceDecision,
                reasons: Object.freeze([...influenceDecision.reasons]),
            }),
        });
    }

    private recentDecisionTraces(limit = 20): DecisionTrace[] {
        const traces: DecisionTrace[] = [];
        this.workers.forEach(worker => traces.push(...worker.traces));
        return traces.sort((left, right) => right.createdAt - left.createdAt).slice(0, Math.max(0, limit));
    }

    private fingerprintFor(worker: SuperMarketWorker): ContextFingerprint | null {
        const hierarchyKey = worker.worker.currentContextKey();
        const segments = hierarchyKey.split('|');
        const h1 = segments.find(segment => segment.startsWith('h1:')) ?? null;
        const m5 = segments.find(segment => segment.startsWith('m5:')) ?? null;
        const m1 = segments.find(segment => segment.startsWith('m1:')) ?? null;
        return worker.currentFingerprint(m1, m5, h1);
    }

    private recordRealOutcome(
        worker: SuperMarketWorker,
        kind: APDSignal['target']['kind'],
        contextKey: string,
        subjectBarrier: number,
        win: boolean
    ): void {
        if (!Number.isFinite(subjectBarrier)) return;
        const at = Date.now();
        worker.recordOutcome(kind, contextKey, subjectBarrier, win, at);
        this.updateKnowledgeTallies(worker.symbol, kind, contextKey, subjectBarrier, win, at);
    }

    // ── Sandbox arms ──

    private rebuildCapitalSteward(): void {
        const wallet = this.account.getState();
        const startingCapital = wallet.cycle.startingCapital;
        const reconciledPnl = Math.round((wallet.cycle.balance - startingCapital) * 100) / 100;
        this.capital = new CapitalSteward(capitalConfig(startingCapital), {
            cash: wallet.cycle.balance,
            realizedPnl: reconciledPnl,
            highWaterEquity: Math.max(wallet.cycle.highWaterMark, wallet.cycle.balance),
            state: wallet.capitalState,
            haltReason: wallet.capitalHaltReason,
        });
        this.account.syncCapitalSnapshot(this.capital.snapshot());
    }

    private researchStake(): number {
        return this.capital.currentRiskCents() / 100;
    }

    private releaseArmReservation(arm: PendingArm): number {
        if (!arm.reservationId) return 0;
        const released = this.capital.release(arm.reservationId);
        arm.reservationId = null;
        if (!released.ok) {
            this.account.syncCapitalSnapshot(this.capital.reportAccountingFailure());
            this.audit(`SI_CAPITAL_HALTED reservation release failed for ${arm.symbol} ${arm.kind}.`);
            return 0;
        }
        this.account.releaseStake(released.value.askCents / 100);
        this.account.syncCapitalSnapshot(released.snapshot);
        return released.value.askCents / 100;
    }

    private openSandboxArmCount(symbol: string): number {
        let count = 0;
        this.pendingArms.forEach(arm => {
            if (arm.symbol === symbol && (arm.baseline === 'apd_original' || arm.baseline === 'candidate')) {
                count += 1;
            }
        });
        return count;
    }

    /**
     * Baseline-mimic research (document section 45): while Research is ON,
     * valid observed opportunities run BOTH arms in the sandbox — what APD
     * proposed, and (when a tested candidate exists) the alternative. Purely
     * simulated stakes; the real pipeline is untouched.
     */
    private considerSandboxArms(worker: SuperMarketWorker, signal: APDSignal): void {
        if (signal.isRecovery) return;
        if (this.openSandboxArmCount(signal.market) >= MAX_OPEN_SANDBOX_ARMS_PER_MARKET) return;
        const fingerprint = this.fingerprintFor(worker);
        const contextKey = fingerprint?.key ?? '';
        if (!contextKey) return;

        const originalBarrier = Number(signal.target.barrier);
        this.openSandboxArm(
            worker,
            signal,
            Number.isFinite(originalBarrier) ? originalBarrier : null,
            'apd_original',
            null
        );

        const specialistKey = `${signal.market}|${signal.target.kind}`;
        const candidate = (this.hypotheses.get(specialistKey) ?? []).find(
            record =>
                record.status === 'testing' &&
                record.contextKey === contextKey &&
                typeof record.proposedSubject === 'number'
        );
        if (candidate && typeof candidate.proposedSubject === 'number') {
            this.openSandboxArm(worker, signal, candidate.proposedSubject, 'candidate', candidate.id);
        }
    }

    private openSandboxArm(
        worker: SuperMarketWorker,
        signal: APDSignal,
        barrier: number | null,
        baseline: 'apd_original' | 'candidate',
        hypothesisId: string | null
    ): void {
        if (barrier === null && signal.target.kind !== 'even' && signal.target.kind !== 'odd') return;
        if (!this.dependencies.quoteVirtualContract) return;
        if (!this.rememberLatestSignal(signal)) return;
        const suffix = baseline === 'apd_original' ? 'base' : 'cand';
        const armId = `${signal.activationId}|si-${suffix}`;
        if (this.pendingArms.has(armId)) return;
        const cursor = worker.getStreamCursor();
        if (cursor.streamGeneration <= 0) return;
        const maxRisk = this.researchStake();
        if (maxRisk < CAPITAL_FLOOR) {
            const capital = this.capital.snapshot();
            if (capital.state === 'capital_halted') {
                this.audit(
                    `SI_CAPITAL_HALTED ${capital.haltReason ?? 'risk budget unavailable'}; no new virtual quote.`
                );
                this.account.syncCapitalSnapshot(capital);
            }
            return;
        }
        const capitalBefore = this.capital.snapshot();
        const strategyId =
            baseline === 'apd_original'
                ? `${signal.market}|${signal.target.kind}|apd-original`
                : hypothesisId || `${signal.market}|${signal.target.kind}|candidate`;
        const policy = this.policyPortfolio.select({
            strategyId,
            role: baseline === 'apd_original' ? 'champion' : 'challenger',
            virtualEquity: capitalBefore.equityCents / 100,
            maxRisk,
            minStake: CAPITAL_FLOOR,
        });
        if (!policy.decision.allowed) {
            this.audit(
                `SI_POLICY_REJECTED ${strategyId} ${policy.kind}; ${policy.decision.reason}, available risk ${policy.decision.availableRisk.toFixed(2)}.`
            );
            return;
        }
        const stake = policy.decision.stake;
        const balanceBefore = capitalBefore.equityCents / 100;
        const fingerprint = worker.getFingerprint();
        const quoteRequestId = ++this.nextProposalRequestId;
        this.pendingArms.set(armId, {
            state: 'quote_pending',
            symbol: signal.market,
            kind: signal.target.kind,
            subject: barrier ?? 'family',
            baseline,
            stake,
            balanceBefore,
            cycleNumber: this.account.getState().cycle.cycleNumber,
            hypothesisId,
            strategyId,
            policyId: policy.policyId,
            policyKind: policy.kind,
            policyRevision: policy.stateRevision,
            estimatedWinProbability: Math.max(0, Math.min(1, signal.confidence)),
            knowledgeIds: [],
            contextKey: fingerprint?.key ?? '',
            appliedAt: Date.now(),
            sourceSessionId: signal.sessionId,
            sourceActivationId: signal.activationId,
            sourcePatternId: signal.patternId,
            sourcePatternVersion: signal.patternVersion,
            workerGeneration: cursor.streamGeneration,
            quoteRequestSequence: cursor.marketSequence,
            quoteRequestId,
            reservationId: null,
            quote: null,
        });
        const proposalGeneration = this.proposalGeneration;
        void this.dependencies
            .quoteVirtualContract({
                symbol: signal.market,
                kind: signal.target.kind,
                barrier,
                durationTicks: this.durationTicks,
                stake,
            })
            .then(quote => this.handleSandboxQuote(armId, quote, proposalGeneration, quoteRequestId))
            .catch(() => this.cancelUnquotedArm(armId, proposalGeneration, quoteRequestId));
        this.scheduleDataSave();
        this.emitChange();
    }

    private handleSandboxQuote(
        armId: string,
        quote: VirtualProposalQuote,
        proposalGeneration: number,
        quoteRequestId: number
    ): void {
        if (proposalGeneration !== this.proposalGeneration) return;
        const arm = this.pendingArms.get(armId);
        if (!arm || arm.state !== 'quote_pending' || arm.quoteRequestId !== quoteRequestId) return;
        if (
            quote.schemaVersion !== 2 ||
            quote.symbol !== arm.symbol ||
            quote.kind !== arm.kind ||
            quote.barrier !== (typeof arm.subject === 'number' ? arm.subject : null) ||
            quote.durationTicks !== this.durationTicks ||
            Math.abs(quote.requestedStake - arm.stake) > 0.001 ||
            !quote.currency ||
            !Number.isFinite(quote.askPrice) ||
            quote.askPrice <= 0 ||
            !Number.isFinite(quote.payout) ||
            quote.payout < quote.askPrice ||
            !Number.isFinite(quote.payoutRate) ||
            quote.payoutRate < 0
        ) {
            this.cancelUnquotedArm(armId, proposalGeneration, quoteRequestId);
            return;
        }
        const worker = this.workers.get(arm.symbol);
        const cursor = worker?.getStreamCursor();
        if (
            !worker ||
            !cursor ||
            cursor.streamGeneration !== arm.workerGeneration ||
            cursor.marketSequence !== arm.quoteRequestSequence ||
            !this.isArmSourceCurrent(arm)
        ) {
            this.cancelUnquotedArm(armId, proposalGeneration, quoteRequestId, 'Sandbox signal expired before quote');
            return;
        }
        const reserved = this.capital.reserve({
            id: armId,
            market: arm.symbol,
            family: arm.kind,
            ask: quote.askPrice,
            payout: quote.payout,
        });
        if (!reserved.ok) {
            this.pendingArms.delete(armId);
            this.workers.get(arm.symbol)?.dropArm(armId);
            this.account.syncCapitalSnapshot(reserved.snapshot);
            this.audit(`SI_QUOTE_REJECTED ${arm.symbol} ${arm.kind}; capital gate: ${reserved.reason}.`);
            this.emitChange();
            return;
        }
        arm.reservationId = armId;
        arm.stake = reserved.value.askCents / 100;
        arm.balanceBefore = reserved.snapshot.equityCents / 100;
        if (!this.account.applyStake(arm.stake)) {
            this.capital.release(armId);
            arm.reservationId = null;
            this.account.syncCapitalSnapshot(this.capital.reportAccountingFailure());
            this.pendingArms.delete(armId);
            this.workers.get(arm.symbol)?.dropArm(armId);
            this.audit(`SI_CAPITAL_HALTED virtual wallet mirror rejected ${arm.symbol} ${arm.kind}.`);
            this.emitChange();
            return;
        }
        this.account.syncCapitalSnapshot(reserved.snapshot);
        const tracked = worker.trackArm({
            activationId: armId,
            kind: arm.kind,
            barrier: typeof arm.subject === 'number' ? arm.subject : null,
            durationTicks: this.durationTicks,
            contextKey: arm.contextKey,
            setupKey: `${arm.sourcePatternId}:v${arm.sourcePatternVersion}`,
        });
        if (!tracked) {
            this.cancelUnquotedArm(armId, proposalGeneration, quoteRequestId, 'Sandbox activation was rejected');
            return;
        }
        arm.state = 'active';
        arm.quote = quote;
        arm.appliedAt = Date.now();
        this.audit(
            `SI_VIRTUAL_POSITION_OPENED ${arm.symbol} ${arm.kind}; exact ask ${arm.stake.toFixed(2)}, payout ${quote.payout.toFixed(2)}.`
        );
    }

    private cancelUnquotedArm(
        armId: string,
        proposalGeneration: number,
        quoteRequestId: number,
        reason = 'Sandbox proposal unavailable'
    ): void {
        if (proposalGeneration !== this.proposalGeneration) return;
        const arm = this.pendingArms.get(armId);
        if (!arm || arm.quoteRequestId !== quoteRequestId) return;
        this.pendingArms.delete(armId);
        this.workers.get(arm.symbol)?.dropArm(armId);
        const released = this.releaseArmReservation(arm);
        this.audit(
            `${reason} for ${arm.symbol} ${arm.kind}; ${released > 0 ? `exact reservation ${released.toFixed(2)} released` : 'no capital was reserved'}.`
        );
        this.emitChange();
    }

    private cancelAllPendingArms(reason: string): void {
        this.proposalGeneration += 1;
        let refunded = 0;
        this.pendingArms.forEach((arm, armId) => {
            this.workers.get(arm.symbol)?.dropArm(armId);
            refunded += this.releaseArmReservation(arm);
        });
        if (this.pendingArms.size > 0) {
            this.audit(
                `${reason}; pending virtual research cleared and ${refunded.toFixed(2)} virtual units refunded.`
            );
        }
        this.pendingArms.clear();
    }

    private cancelPendingArmsForSymbol(symbol: string, reason: string): void {
        let refunded = 0;
        let cancelled = 0;
        this.pendingArms.forEach((arm, armId) => {
            if (arm.symbol !== symbol) return;
            this.pendingArms.delete(armId);
            this.workers.get(symbol)?.dropArm(armId);
            refunded += this.releaseArmReservation(arm);
            cancelled += 1;
        });
        if (cancelled > 0) {
            this.audit(`${reason}; ${cancelled} virtual arm(s) cleared and ${refunded.toFixed(2)} refunded.`);
        }
    }

    /** Counterfactual evidence arms (avoid shadows / original-trigger shadows) carry no stake. */
    private trackEvidenceArm(
        worker: SuperMarketWorker,
        signal: APDSignal,
        fingerprint: ContextFingerprint | null,
        baseline: 'avoid_shadow' | 'original_shadow'
    ): void {
        if (!this.rememberLatestSignal(signal)) return;
        const barrier = Number(signal.target.barrier);
        const armId = `${signal.activationId}|si-${baseline === 'avoid_shadow' ? 'avoid' : 'orig'}`;
        if (this.pendingArms.has(armId)) return;
        const cursor = worker.getStreamCursor();
        if (cursor.streamGeneration <= 0) return;
        const tracked = worker.trackArm({
            activationId: armId,
            kind: signal.target.kind,
            barrier: Number.isFinite(barrier) ? barrier : null,
            durationTicks: this.durationTicks,
            contextKey: fingerprint?.key ?? '',
            setupKey: `${signal.patternId}:v${signal.patternVersion}`,
        });
        if (!tracked) return;
        this.pendingArms.set(armId, {
            state: 'active',
            symbol: signal.market,
            kind: signal.target.kind,
            subject: Number.isFinite(barrier) ? barrier : 'family',
            baseline,
            stake: 0,
            balanceBefore: 0,
            cycleNumber: this.account.getState().cycle.cycleNumber,
            hypothesisId: null,
            strategyId: `${signal.market}|${signal.target.kind}|shadow`,
            policyId: null,
            policyKind: null,
            policyRevision: null,
            estimatedWinProbability: Math.max(0, Math.min(1, signal.confidence)),
            knowledgeIds: [],
            contextKey: fingerprint?.key ?? '',
            appliedAt: Date.now(),
            sourceSessionId: signal.sessionId,
            sourceActivationId: signal.activationId,
            sourcePatternId: signal.patternId,
            sourcePatternVersion: signal.patternVersion,
            workerGeneration: cursor.streamGeneration,
            quoteRequestSequence: cursor.marketSequence,
            quoteRequestId: null,
            reservationId: null,
            quote: null,
        });
    }

    private handleOutcomesResolved(
        resolutions: Array<{
            activationId: string;
            win: boolean;
            resolvedAtEpoch: number;
            resolvedAtSequence: number;
            streamGeneration: number;
            contextKey: string;
            excluded?: boolean;
        }>
    ): void {
        resolutions.forEach(resolution => {
            const arm = this.pendingArms.get(resolution.activationId);
            if (!arm) return;
            if (
                arm.state !== 'active' ||
                resolution.streamGeneration !== arm.workerGeneration ||
                this.runtimeSessionState === 'stopped' ||
                arm.sourceSessionId !== this.activeSessionId
            ) {
                this.pendingArms.delete(resolution.activationId);
                this.workers.get(arm.symbol)?.dropArm(resolution.activationId);
                this.releaseArmReservation(arm);
                return;
            }
            // Partial-interval rule: excluded resolutions never become evidence.
            if (resolution.excluded) {
                this.pendingArms.delete(resolution.activationId);
                this.releaseArmReservation(arm);
                return;
            }
            const worker = this.workers.get(arm.symbol);
            const evalKey = this.selfEval.keyFor(this.loginId, arm.symbol, arm.kind);

            if (arm.baseline === 'avoid_shadow' || arm.baseline === 'original_shadow') {
                this.pendingArms.delete(resolution.activationId);
                if (arm.baseline === 'avoid_shadow') this.selfEval.recordAvoidShadow(evalKey, resolution.win);
                else this.selfEval.recordOriginalTriggerShadow(evalKey, resolution.win);
                if (worker && typeof arm.subject === 'number') {
                    worker.recordOutcome(arm.kind, arm.contextKey, arm.subject, resolution.win, Date.now());
                    this.updateKnowledgeTallies(
                        arm.symbol,
                        arm.kind,
                        arm.contextKey,
                        arm.subject,
                        resolution.win,
                        Date.now()
                    );
                }
                return;
            }

            if (arm.quote === null) return;
            this.settleSandboxArm(resolution.activationId, resolution.win, false);
        });
    }

    private settleSandboxArm(armId: string, win: boolean, excluded: boolean): void {
        const arm = this.pendingArms.get(armId);
        if (!arm) return;
        this.pendingArms.delete(armId);
        if (excluded || arm.quote === null) {
            this.releaseArmReservation(arm);
            return;
        }
        if (!arm.reservationId) {
            this.account.syncCapitalSnapshot(this.capital.reportAccountingFailure());
            this.audit(`SI_CAPITAL_HALTED active virtual position ${armId} had no reservation.`);
            return;
        }

        const capitalSettlement = this.capital.settle(arm.reservationId, win);
        arm.reservationId = null;
        if (!capitalSettlement.ok) {
            this.account.syncCapitalSnapshot(this.capital.reportAccountingFailure());
            this.audit(`SI_CAPITAL_HALTED settlement reconciliation failed for ${arm.symbol} ${arm.kind}.`);
            return;
        }
        const settlement = this.account.settleExact(win, arm.stake, arm.quote.payout);
        this.account.syncCapitalSnapshot(capitalSettlement.snapshot);
        const exactPnl = capitalSettlement.value.pnlCents / 100;
        const policyEvidence = arm.policyId ? this.policyPortfolio.settle(arm.policyId, win, exactPnl) : null;
        if (arm.policyId && !policyEvidence) {
            this.audit(`SI_POLICY_EVIDENCE_REJECTED missing policy ${arm.policyId}; capital settlement remains valid.`);
        }
        const economicEvidence = arm.policyId
            ? this.economicEvaluator.record({
                  experimentId: arm.sourceActivationId,
                  role: arm.baseline === 'apd_original' ? 'champion' : 'challenger',
                  strategyId: arm.strategyId,
                  policyId: arm.policyId,
                  estimatedWinProbability: arm.estimatedWinProbability,
                  askPrice: arm.quote.askPrice,
                  payout: arm.quote.payout,
                  won: win,
                  observedAt: Date.now(),
              })
            : true;
        if (!economicEvidence) {
            this.audit(`SI_ECONOMIC_EVIDENCE_REJECTED invalid exact terms for ${arm.strategyId}.`);
        }
        const entry: LedgerEntry = makeLedgerEntry({
            cycleNumber: arm.cycleNumber,
            at: Date.now(),
            symbol: arm.symbol,
            kind: arm.kind,
            hypothesisId: arm.hypothesisId,
            stake: arm.stake,
            balanceBefore: arm.balanceBefore,
            win,
            pnl: settlement.pnl,
            balanceAfter: settlement.balanceAfter,
            drawdown: settlement.drawdown,
            payoutRate: arm.quote.payoutRate,
            quote: arm.quote,
            strategyId: arm.strategyId,
            policyId: arm.policyId ?? undefined,
            policyKind: arm.policyKind ?? undefined,
            policyRevision: arm.policyRevision ?? undefined,
            baseline: arm.baseline === 'apd_original' ? 'apd_original' : 'candidate',
            knowledgeIds: arm.knowledgeIds,
        });
        this.ledger.append(entry);

        if (arm.hypothesisId) this.creditHypothesisValidation(arm.symbol, arm.kind, arm.hypothesisId, win);
        if (arm.baseline === 'candidate') {
            this.creditExactStrategyCandidate(arm.strategyId, win, exactPnl);
        }

        if (capitalSettlement.snapshot.state === 'capital_halted') {
            this.timeline.add(
                'cycle_reset',
                `Research cycle ${arm.cycleNumber} halted to protect capital: ${capitalSettlement.snapshot.haltReason ?? 'risk limit reached'}.`,
                Date.now()
            );
            this.audit(
                `SI_CAPITAL_HALTED cycle ${arm.cycleNumber}; ${capitalSettlement.snapshot.haltReason ?? 'risk limit reached'}. Explicit reset required.`
            );
        } else {
            this.audit(
                `SI_VIRTUAL_POSITION_SETTLED ${arm.symbol} ${arm.kind}; ${win ? 'win' : 'loss'}, exact PnL ${exactPnl.toFixed(2)}, policy ${arm.policyKind ?? 'none'}.`
            );
        }
        this.refreshJournalVirtualSummary();
        this.scheduleDataSave();
        this.emitChange();
    }

    private creditHypothesisValidation(symbol: string, kind: string, hypothesisId: string, win: boolean): void {
        const records = this.hypotheses.get(`${symbol}|${kind}`);
        const record = records?.find(candidate => candidate.id === hypothesisId);
        if (!record || record.status !== 'testing') return;
        record.validationSamples += 1;
        if (win) record.validationWins += 1;
    }

    private creditExactStrategyCandidate(strategyId: string, win: boolean, exactPnl: number): void {
        if (!Number.isFinite(exactPnl)) return;
        const candidate = this.strategyCandidates.find(
            record => record.id === strategyId && record.status !== 'retired'
        );
        if (!candidate) return;
        const previousPeak = Number.isFinite(candidate.virtualPeakReturn)
            ? (candidate.virtualPeakReturn as number)
            : Math.max(0, candidate.virtualReturn);
        candidate.virtualTrades += 1;
        if (win) candidate.virtualWins += 1;
        candidate.virtualReturn = Math.round((candidate.virtualReturn + exactPnl + Number.EPSILON) * 100) / 100;
        candidate.virtualPeakReturn = Math.max(previousPeak, candidate.virtualReturn);
        candidate.maxDrawdown = Math.max(
            candidate.maxDrawdown,
            (candidate.virtualPeakReturn as number) - candidate.virtualReturn
        );
        candidate.updatedAt = Date.now();
    }

    // ── Minute pipeline ──

    private handleMinuteCompleted(input: {
        symbol: string;
        minuteStartEpoch: number;
        partial: boolean;
        hydrationOk: boolean;
    }): void {
        if (!this.isLearningEnabled()) return;
        if (input.partial) return; // partial-interval rule: excluded from learning
        const dateKey = dateKeyOf(input.minuteStartEpoch * 1_000);
        let seen = this.dailyMarketSets.get(dateKey);
        if (!seen) {
            seen = new Set<string>();
            this.dailyMarketSets.set(dateKey, seen);
            while (this.dailyMarketSets.size > 7)
                this.dailyMarketSets.delete(Array.from(this.dailyMarketSets.keys())[0]);
        }
        seen.add(input.symbol);

        const journal = ensureCurrentWeek(this.journalStore, Date.now());
        const section = touchDailySection(journal, Date.now());
        section.marketsObserved = Math.max(section.marketsObserved, seen.size);

        // Event-driven research scheduling (document section 64) — deferred
        // off the synchronous tick path so background research always yields
        // to live APD processing.
        const last = this.lastResearchTickBySymbol.get(input.symbol) ?? 0;
        if (Date.now() - last > RESEARCH_TICK_MINUTES * 60_000) {
            this.lastResearchTickBySymbol.set(input.symbol, Date.now());
            setTimeout(() => {
                this.guarded(() => this.runResearchTick(input.symbol));
            }, 0);
        }
        this.runCheckpointIfNeeded();
        this.scheduleDataSave();
    }

    // ── Knowledge / hypothesis machinery ──

    private upsertKnowledgeObject(
        symbol: string,
        kind: APDSignal['target']['kind'],
        contextKey: string,
        subject: number | 'family',
        at: number
    ): KnowledgeObject | null {
        const key = `${symbol}|${kind}`;
        let objects = this.knowledge.get(key);
        if (!objects) {
            objects = [];
            this.knowledge.set(key, objects);
        }
        let object = objects.find(candidate => candidate.contextKey === contextKey && candidate.subject === subject);
        if (!object) {
            object = {
                id: `kn:${symbol}:${kind}:${subject}:${objects.length + 1}:${at % 100_000}`,
                loginId: this.loginId,
                symbol,
                kind,
                subject,
                setupPath: 'pattern-engine qualification → quality filter → arbiter',
                contextKey,
                schemaVersion: SUPER_INTELLIGENCE_SCHEMA_VERSION,
                createdAt: at,
                updatedAt: at,
                lastConfirmedAt: at,
                lastChallengedAt: null,
                discovery: { wins: 0, losses: 0, weighted: 0, weightedWins: 0 },
                validation: { wins: 0, losses: 0, weighted: 0, weightedWins: 0 },
                contradictionScore: 0,
                driftState: 'stable',
                promotion: 'researching',
                explanation: `${kind.toUpperCase()} subject ${String(subject)} under ${contextKey}.`,
            };
            objects.push(object);
            while (objects.length > CAPS.BUCKETS_PER_SPECIALIST) objects.shift();
        }
        return object;
    }

    private updateKnowledgeTallies(
        symbol: string,
        kind: APDSignal['target']['kind'],
        contextKey: string,
        subject: number,
        win: boolean,
        at: number
    ): void {
        const objects = this.knowledge.get(`${symbol}|${kind}`);
        const object = objects?.find(candidate => candidate.contextKey === contextKey && candidate.subject === subject);
        if (!object) {
            this.upsertKnowledgeObject(symbol, kind, contextKey, subject, at);
            return;
        }
        object.updatedAt = at;
        object.lastConfirmedAt = at;
        const tally = object.validation;
        if (win) {
            tally.wins += 1;
            tally.weightedWins += recencyWeight(0);
        } else {
            tally.losses += 1;
        }
        tally.weighted += recencyWeight(0);
        const total = tally.wins + tally.losses;
        object.contradictionScore = total > 0 ? Math.min(1, tally.losses / total) : 0;
        object.driftState =
            total >= MIN_RECENT_SAMPLES ? (tally.wins / total < 0.45 ? 'weakening' : 'stable') : 'stable';
    }

    private rebuildKnowledgeFromBucket(
        worker: SuperMarketWorker,
        symbol: string,
        kind: APDSignal['target']['kind'],
        contextKey: string,
        subject: number | 'family',
        splitAt: number
    ): KnowledgeObject | null {
        if (subject === 'family') return null;
        const bucket = worker.specialists.get(kind)?.buckets.get(`${contextKey}::${subject}`);
        if (!bucket) return null;
        const object = this.upsertKnowledgeObject(symbol, kind, contextKey, subject, splitAt);
        if (!object) return null;
        object.discovery = { wins: 0, losses: 0, weighted: 0, weightedWins: 0 };
        object.validation = { wins: 0, losses: 0, weighted: 0, weightedWins: 0 };
        bucket.recent.forEach(entry => {
            const target = entry.at < splitAt ? object!.discovery : object!.validation;
            const weight = recencyWeight(Math.max(0, Date.now() - entry.at));
            if (entry.win) {
                target.wins += 1;
                target.weightedWins += weight;
            } else {
                target.losses += 1;
            }
            target.weighted += weight;
        });
        const validationTotal = object.validation.wins + object.validation.losses;
        object.contradictionScore = validationTotal > 0 ? Math.min(1, object.validation.losses / validationTotal) : 0;
        return object;
    }

    private runResearchTick(symbol: string): void {
        const worker = this.workers.get(symbol);
        if (!worker || !this.isResearchEnabled()) return;
        const at = Date.now();

        worker.specialists.forEach((specialist, kind) => {
            const specialistKey = `${symbol}|${kind}`;
            // 1. Generate evidence-backed hypotheses.
            const seeds = generateHypothesisSeeds(specialist, symbol, this.loginId);
            const records = this.hypotheses.get(specialistKey) ?? [];
            this.hypotheses.set(specialistKey, records);
            seeds.forEach(seed => {
                const duplicate = records.some(
                    record =>
                        record.contextKey === seed.contextKey &&
                        record.proposedSubject === seed.candidateSubject &&
                        ['testing', 'supported', 'promoted', 'dormant'].includes(record.status)
                );
                if (duplicate) return;
                const record = makeHypothesis(seed, at);
                records.push(record);
                const journal = ensureCurrentWeek(this.journalStore, at);
                touchDailySection(journal, at).hypothesesOpened += 1;
                this.audit(`Hypothesis opened: ${record.id}`);
            });
            while (records.length > CAPS.HYPOTHESES_PER_SPECIALIST) {
                const removableIndex = records.findIndex(record =>
                    ['rejected', 'dormant', 'demoted'].includes(record.status)
                );
                records.splice(removableIndex >= 0 ? removableIndex : 0, 1);
            }

            // 2. Challenge every open hypothesis (try to disprove — §35).
            [...records].forEach(record => {
                if (record.status !== 'testing' && record.status !== 'dormant') return;
                const verdict = challengeHypothesis(record, specialist, at);
                if (verdict === 'rejected') {
                    const journal = ensureCurrentWeek(this.journalStore, at);
                    touchDailySection(journal, at).hypothesesRejected += 1;
                    this.audit(`Hypothesis rejected: ${record.id}`);
                }
                if (verdict === 'supported') {
                    this.finalizeSupportedHypothesis(worker, symbol, kind, record, at);
                }
            });
        });

        // 3. Innovation Engine — bounded declarative candidates from support.
        const allRecords: HypothesisRecord[] = [];
        this.hypotheses.forEach(list => allRecords.push(...list));
        const existingIds = new Set(this.strategyCandidates.map(candidate => candidate.id));
        this.strategyCandidates.push(...generateStrategyCandidates(allRecords, this.loginId, at, existingIds));
        while (this.strategyCandidates.length > CAPS.STRATEGY_CANDIDATES) this.strategyCandidates.shift();

        // 4. Auto-promotion pass through the strict gate.
        this.runPromotionPass(at);
        this.scheduleDataSave();
    }

    private finalizeSupportedHypothesis(
        worker: SuperMarketWorker,
        symbol: string,
        kind: APDSignal['target']['kind'],
        record: HypothesisRecord,
        at: number
    ): void {
        if (typeof record.proposedSubject !== 'number') return;
        const object = this.rebuildKnowledgeFromBucket(
            worker,
            symbol,
            kind,
            record.contextKey,
            record.proposedSubject,
            record.createdAt
        );
        if (!object) return;
        object.economicStrategyId = record.id;
        object.promotionDecision = undefined;
        if (object.promotion === 'requires_v2_revalidation') object.promotion = 'researching';
        const journal = ensureCurrentWeek(this.journalStore, at);
        touchDailySection(journal, at).discoveries.push(`Validated: ${record.reason}`);
        this.timeline.add('discovery', `Supported relationship confirmed for ${symbol} ${kind}.`, at);
        this.lastRecommendationSummary = record.reason;
    }

    private runPromotionPass(at: number): void {
        this.knowledge.forEach((objects, key) => {
            const [symbol, kind] = key.split('|');
            objects.forEach(object => {
                if (
                    object.promotion === 'researching' ||
                    object.promotion === 'requires_v2_revalidation' ||
                    object.promotion === 'ready_for_promotion'
                ) {
                    const economicEvidence = this.economicEvaluator
                        .snapshot()
                        .strategies.find(strategy => strategy.strategyId === object.economicStrategyId);
                    const gate = evaluatePromotionGate(object, at, {
                        economicEvidence,
                        allowHighRiskContractInfluence: this.settings.allowHighRiskContractInfluence,
                    });
                    if (gate.eligible) {
                        if (this.isAutoPromotionEnabled()) {
                            promoteKnowledge(object, at, gate.decision!);
                            this.onPromotionEvent(symbol, kind!, object, 'promotion', at);
                        } else {
                            object.promotion = 'ready_for_promotion';
                            object.updatedAt = at;
                        }
                    }
                }
            });
        });
    }

    private onPromotionEvent(
        symbol: string,
        kind: string,
        object: KnowledgeObject,
        event: 'promotion' | 'demotion' | 'retirement',
        at: number
    ): void {
        const journal = ensureCurrentWeek(this.journalStore, at);
        const section = touchDailySection(journal, at);
        if (event === 'promotion') {
            section.knowledgePromoted += 1;
            this.timeline.add('promotion', `${kind.toUpperCase()} knowledge promoted for ${symbol}.`, at);
            this.notify(`Super Intelligence promoted ${kind.toUpperCase()} knowledge for ${symbol}.`);
        } else if (event === 'demotion') {
            section.knowledgeDemotedRetired += 1;
            this.timeline.add('demotion', `${kind.toUpperCase()} knowledge demoted for ${symbol}.`, at);
        } else {
            section.knowledgeDemotedRetired += 1;
            this.timeline.add('retirement', `${kind.toUpperCase()} knowledge retired for ${symbol}.`, at);
        }
        this.audit(`${event}: ${object.id}`);
        this.scheduleDataSave();
    }

    /** Manual promotion honours the SAME strict gate — maturity is not waivable. */
    promoteManually(knowledgeId: string): { accepted: boolean; reasons: string[] } {
        const result = this.guarded(() => {
            for (const [key, objects] of this.knowledge.entries()) {
                const object = objects.find(candidate => candidate.id === knowledgeId);
                if (!object) continue;
                const [symbol, kind] = key.split('|');
                const economicEvidence = this.economicEvaluator
                    .snapshot()
                    .strategies.find(strategy => strategy.strategyId === object.economicStrategyId);
                const gate = evaluatePromotionGate(object, Date.now(), {
                    economicEvidence,
                    allowHighRiskContractInfluence: this.settings.allowHighRiskContractInfluence,
                });
                if (!gate.eligible) return { accepted: false, reasons: gate.reasons };
                promoteKnowledge(object, Date.now(), gate.decision!);
                this.onPromotionEvent(symbol, kind!, object, 'promotion', Date.now());
                return { accepted: true, reasons: [] };
            }
            return { accepted: false, reasons: ['Knowledge object not found.'] };
        });
        return result ?? { accepted: false, reasons: ['Service unavailable.'] };
    }

    // ── Checkpoints, heartbeat, drift review ──

    private runCheckpointIfNeeded(): void {
        if (this.age.totalActiveMs - this.lastCheckpointActiveMs < CHECKPOINT_INTERVAL_MS) return;
        this.lastCheckpointActiveMs = this.age.totalActiveMs;
        const at = Date.now();
        this.knowledge.forEach((objects, key) => {
            const [symbol, kind] = key.split('|');
            objects.forEach(object => {
                if (object.promotion !== 'promoted') return;
                const verdict = reviewPromotedKnowledge(object, at);
                if (verdict === 'demoted') this.onPromotionEvent(symbol, kind!, object, 'demotion', at);
                if (verdict === 'retired') this.onPromotionEvent(symbol, kind!, object, 'retirement', at);
            });
        });
        const journal = ensureCurrentWeek(this.journalStore, at);
        const section = touchDailySection(journal, at);
        section.discoveries.push('Internal four-hour checkpoint completed — evidence reviewed, drift checked.');
        this.audit('Four-hour checkpoint completed.');
        this.scheduleDataSave();
    }

    /** Advances the persistent Intelligence Age only during real activity. */
    heartbeat(now = Date.now()): void {
        if (!this.isLearningEnabled()) return;
        const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (hidden) return;
        this.age.totalActiveMs += AGE_HEARTBEAT_MS;
        const journal = ensureCurrentWeek(this.journalStore, now);
        const section = touchDailySection(journal, now);
        section.activeLearningMs += AGE_HEARTBEAT_MS;
        this.scheduleDataSave();
    }

    // ── Journal / exports ──

    private refreshJournalVirtualSummary(): void {
        const journal = this.journalStore.current;
        if (!journal?.sections.length) return;
        const wallet = this.account.getState();
        const summary = this.ledger.summarize();
        const section = journal.sections[journal.sections.length - 1];
        section.virtualSummary =
            `Cycle #${wallet.cycle.cycleNumber}: balance ${wallet.cycle.balance.toFixed(2)} USD ` +
            `(start ${wallet.cycle.startingCapital.toFixed(2)}), drawdown ${(wallet.cycle.maxDrawdown * 100).toFixed(1)}%, ` +
            `${wallet.cycle.wins}W/${wallet.cycle.losses}L this cycle, ${summary.trades} ledger entries.`;
        journal.updatedAt = Date.now();
    }

    getJournalMarkdown(): string {
        return (
            this.guarded(() => {
                const journal = ensureCurrentWeek(this.journalStore, Date.now());
                const wallet = this.account.getState();
                const capital = this.capital.snapshot();
                const decisions = this.recentDecisionTraces();
                const movements = this.ledger.all().slice(-20).reverse();
                return renderWeeklyJournalMarkdown(journal, this.journalStore.archived, {
                    statusLabel: this.getStatusReport().statusLabel,
                    intelligenceAgeMs: this.age.totalActiveMs,
                    walletLine:
                        `starting ${wallet.configuredCapital.toFixed(2)} USD · balance ${wallet.cycle.balance.toFixed(2)} USD · ` +
                        `cycle #${wallet.cycle.cycleNumber} · HWM ${wallet.cycle.highWaterMark.toFixed(2)} · max DD ${(wallet.cycle.maxDrawdown * 100).toFixed(1)}%`,
                    researchPriorities: this.researchPriorities(),
                    capitalAudit: [
                        `State ${capital.state}${capital.haltReason ? ` (${capital.haltReason})` : ''}`,
                        `Cash ${(capital.cashCents / 100).toFixed(2)} USD · reserved ${(capital.reservedCents / 100).toFixed(2)} USD · equity ${(capital.equityCents / 100).toFixed(2)} USD`,
                        `Realized P/L ${(capital.realizedPnlCents / 100).toFixed(2)} USD · current drawdown ${(capital.drawdownBasisPoints / 100).toFixed(2)}% · risk budget ${(capital.riskBudgetCents / 100).toFixed(2)} USD`,
                        `Open virtual positions ${capital.openReservations.length} · accounting invariants ${capital.invariants.valid ? 'valid' : 'FAILED'}`,
                    ],
                    influenceAudit: decisions.map(trace => {
                        const decision = trace.influenceDecision;
                        const barrier = trace.proposedBarrier === null ? 'family' : String(trace.proposedBarrier);
                        const recommendation =
                            decision.recommendedBarrier === null
                                ? ''
                                : ` · recommended barrier ${decision.recommendedBarrier}`;
                        return `${new Date(trace.createdAt).toISOString()} · ${trace.symbol} ${trace.kind} ${barrier} · ${decision.action}/${decision.state}${recommendation} · executed ${trace.executed ? 'yes' : 'no'} · outcome ${trace.outcome} · ${decision.reasons.join(' ')}`;
                    }),
                    balanceMovements: movements.map(entry => {
                        const quote = entry.quote;
                        const exactTerms = quote
                            ? `ask ${quote.askPrice.toFixed(2)}, payout ${quote.payout.toFixed(2)}, net win ${quote.netWin.toFixed(2)} ${quote.currency}`
                            : 'legacy entry without retained proposal terms';
                        return `${new Date(entry.at).toISOString()} · ${entry.symbol} ${entry.kind} · ${exactTerms} · P/L ${entry.pnl.toFixed(2)} · balance ${entry.balanceBefore.toFixed(2)} -> ${entry.balanceAfter.toFixed(2)} · policy ${entry.policyKind ?? 'legacy'}`;
                    }),
                });
            }) ?? ''
        );
    }

    private researchPriorities(): string[] {
        const priorities: string[] = [];
        const weakest = this.pickWeakestSpecialist();
        if (weakest) priorities.push(`Grow samples for ${weakest} — evidence is still thin.`);
        if (this.account.participationValid()) priorities.push('Maintain disciplined virtual participation.');
        else priorities.push('Increase valid research participation in the sandbox.');
        return priorities.slice(0, 4);
    }

    private pickWeakestSpecialist(): string | null {
        let weakest: string | null = null;
        let lowest = Number.POSITIVE_INFINITY;
        this.workers.forEach((worker, symbol) => {
            worker.specialists.forEach((_specialist, kind) => {
                const objects = this.knowledge.get(`${symbol}|${kind}`) ?? [];
                const samples = objects.reduce(
                    (acc, object) =>
                        acc +
                        object.discovery.wins +
                        object.discovery.losses +
                        object.validation.wins +
                        object.validation.losses,
                    0
                );
                if (samples < lowest) {
                    lowest = samples;
                    weakest = `${symbol} ${kind}`;
                }
            });
        });
        return weakest;
    }

    exportSnapshotJson(): string {
        return JSON.stringify(this.buildDataFile(), null, 4);
    }

    // ── Clear/reset controls (document section 86) ──

    clearResearchCandidates(): void {
        this.guarded(() => {
            this.hypotheses.forEach(records => {
                for (let index = records.length - 1; index >= 0; index -= 1) {
                    if (['candidate', 'testing', 'dormant'].includes(records[index].status)) records.splice(index, 1);
                }
            });
            this.strategyCandidates = this.strategyCandidates.filter(
                candidate => !['candidate', 'testing'].includes(candidate.status)
            );
            this.notify('Unvalidated research candidates were cleared. Validated knowledge untouched.');
            this.scheduleDataSave();
            return true;
        });
    }

    resetKnowledge(): void {
        this.guarded(() => {
            clearDigitTrendTraining(this.loginId);
            this.trainedDigitTrendBySymbol.clear();
            this.knowledge.clear();
            this.hypotheses.clear();
            this.strategyCandidates = [];
            this.workers.forEach(worker => worker.specialists.clear());
            this.notify('Super Intelligence knowledge was reset for this user.');
            this.scheduleDataSave();
            return true;
        });
    }

    fullReset(): void {
        this.guarded(() => {
            clearSuperIntelligenceData(this.loginId);
            clearDigitTrendTraining(this.loginId);
            this.trainedDigitTrendBySymbol.clear();
            this.knowledge.clear();
            this.hypotheses.clear();
            this.strategyCandidates = [];
            this.ledger.clear();
            this.cancelAllPendingArms('Full reset');
            this.journalStore.current = null;
            this.journalStore.archived = [];
            this.timeline.restore([]);
            this.auditLog = [];
            this.account = new VirtualResearchAccount();
            this.rebuildCapitalSteward();
            this.policyPortfolio = new SandboxPolicyPortfolio(DEFAULT_RESEARCH_CAPITAL);
            this.economicEvaluator = new SandboxEconomicEvaluator();
            this.workers.forEach(worker => {
                worker.specialists.clear();
                worker.traces.length = 0;
            });
            this.age = {
                firstActivatedAt: null,
                totalActiveMs: 0,
                lastSessionStartedAt: null,
                knowledgeVersion: SUPER_INTELLIGENCE_SCHEMA_VERSION,
            };
            this.notify('Full Super Intelligence reset completed for this user.');
            this.emitChange();
            return true;
        });
    }

    // ── Virtual account controls ──

    setConfiguredCapital(value: number): void {
        this.guarded(() => {
            this.account.setConfiguredCapital(value);
            this.notify(
                `Virtual research starting capital set to ${this.account.getState().configuredCapital.toFixed(2)} USD. It applies to the NEXT research cycle.`
            );
            this.scheduleDataSave();
            return true;
        });
    }

    startNewResearchCycle(): void {
        this.guarded(() => {
            this.cancelAllPendingArms('Explicit research cycle reset');
            const cycle = this.account.startNewCycle('manual_new_cycle');
            if (cycle) {
                this.rebuildCapitalSteward();
                this.policyPortfolio.startNewCapitalCycle(cycle.startingCapital);
                this.timeline.add('cycle_reset', `Manual research cycle #${cycle.cycleNumber} started.`, Date.now());
                this.notify(
                    `New research cycle #${cycle.cycleNumber} started at ${cycle.startingCapital.toFixed(2)} USD.`
                );
                this.scheduleDataSave();
                this.emitChange();
            }
            return true;
        });
    }

    // ── Persistence ──

    private scheduleSave(): void {
        if (this.saveTimer) clearTimeout(this.saveTimer);
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            writeSuperIntelligenceSettings(this.settings);
        }, SAVE_DEBOUNCE_MS);
    }

    private scheduleDataSave(): void {
        if (!this.loginId) return;
        if (this.dataSaveTimer) clearTimeout(this.dataSaveTimer);
        this.dataSaveTimer = setTimeout(() => {
            this.dataSaveTimer = null;
            this.flushData();
        }, DATA_SAVE_DEBOUNCE_MS);
    }

    flush(): void {
        if (this.saveTimer) {
            clearTimeout(this.saveTimer);
            this.saveTimer = null;
        }
        writeSuperIntelligenceSettings(this.settings);
    }

    flushData(): void {
        if (this.dataSaveTimer) {
            clearTimeout(this.dataSaveTimer);
            this.dataSaveTimer = null;
        }
        if (!this.loginId) return;
        saveSuperIntelligenceData(this.loginId, this.buildDataFile());
    }

    private buildDataFile(): SuperIntelligenceDataFile {
        const knowledgeFile: Record<string, KnowledgeObject[]> = {};
        this.knowledge.forEach((objects, key) => {
            knowledgeFile[key] = objects.map(object => ({ ...object }));
        });
        const hypothesesFile: Record<string, HypothesisRecord[]> = {};
        this.hypotheses.forEach((records, key) => {
            hypothesesFile[key] = records.map(record => ({ ...record }));
        });
        return {
            schemaVersion: SUPER_INTELLIGENCE_SCHEMA_VERSION,
            savedAt: Date.now(),
            knowledge: knowledgeFile,
            hypotheses: hypothesesFile,
            strategyCandidates: this.strategyCandidates.map(candidate => ({ ...candidate })),
            wallet: this.account.getState(),
            ledgerTail: this.ledger.persistedTail(),
            journalCurrent: this.journalStore.current,
            journalArchived: [...this.journalStore.archived],
            timeline: this.timeline.all(),
            age: { ...this.age },
            selfEval: this.selfEval.all(),
            policyPortfolio: this.policyPortfolio.snapshot(),
            economicEvidence: this.economicEvaluator.snapshot(),
        };
    }

    private restoreFromFile(file: SuperIntelligenceDataFile): void {
        if (file.schemaVersion !== SUPER_INTELLIGENCE_SCHEMA_VERSION) return;
        Object.entries(file.knowledge ?? {}).forEach(([key, objects]) => {
            this.knowledge.set(
                key,
                (objects ?? []).slice(-CAPS.BUCKETS_PER_SPECIALIST).map(normalizeKnowledgePromotion)
            );
        });
        Object.entries(file.hypotheses ?? {}).forEach(([key, records]) => {
            this.hypotheses.set(key, (records ?? []).slice(-CAPS.HYPOTHESES_PER_SPECIALIST));
        });
        this.strategyCandidates = (file.strategyCandidates ?? []).slice(-CAPS.STRATEGY_CANDIDATES);
        this.account = new VirtualResearchAccount(file.wallet ?? null);
        this.rebuildCapitalSteward();
        this.policyPortfolio = new SandboxPolicyPortfolio(
            this.account.getState().cycle.startingCapital,
            file.policyPortfolio ?? null
        );
        this.economicEvaluator = new SandboxEconomicEvaluator(file.economicEvidence ?? null);
        this.ledger.restore(file.ledgerTail ?? []);
        this.journalStore.current = file.journalCurrent ?? null;
        this.journalStore.archived = (file.journalArchived ?? []).slice(-CAPS.JOURNAL_ARCHIVED_WEEKS);
        this.timeline.restore(file.timeline);
        if (file.age) this.age = { ...file.age, knowledgeVersion: SUPER_INTELLIGENCE_SCHEMA_VERSION };
        this.selfEval.restore(file.selfEval);
        this.lastCheckpointActiveMs = this.age.totalActiveMs;
    }
}
