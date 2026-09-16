import {
    challengeHypothesis,
    generateHypothesisSeeds,
    generateStrategyCandidates,
    type HypothesisSeed,
    makeHypothesis,
} from '../hypothesis-engine';
import { ensureCurrentWeek, LifetimeTimeline, renderWeeklyJournalMarkdown, weekIdOf } from '../journal';
import { CAPS, type KnowledgeObject, type OutcomeTally } from '../models';
import { normalizeKnowledgePromotion } from '../persistence';
import { evaluatePromotionGate, promoteKnowledge, reviewPromotedKnowledge } from '../promotion';
import type { StrategyEconomicEvidence } from '../sandbox/economic-evaluator';
import { SuperIntelligenceService } from '../service';
import { SuperMarketWorker } from '../specialists';

const DAY = 24 * 60 * 60 * 1_000;

const tally = (wins: number, losses: number): OutcomeTally => ({
    wins,
    losses,
    weighted: wins + losses,
    weightedWins: wins * 0.9 + losses * 0.05, // slight recency tilt
});

const matureKnowledge = (): KnowledgeObject => ({
    id: 'kn:mature',
    loginId: 'CR-GOV',
    symbol: 'R_10',
    kind: 'over',
    subject: 3,
    setupPath: 'test',
    contextKey: 'd1|h4|h1|m5|m1',
    schemaVersion: 1,
    createdAt: 0,
    updatedAt: Date.now(),
    lastConfirmedAt: Date.now(),
    lastChallengedAt: null,
    discovery: tally(21, 9), // 70%
    validation: tally(21, 9), // 70%
    contradictionScore: 0.3,
    driftState: 'stable',
    promotion: 'researching',
    economicStrategyId: 'hyp:economic',
    explanation: 'test knowledge',
});

const matureEconomics = (overrides: Partial<StrategyEconomicEvidence> = {}): StrategyEconomicEvidence => ({
    strategyId: 'hyp:economic',
    samples: 60,
    wins: 42,
    losses: 18,
    normalizedReturn: 24,
    expectedReturn: 12,
    positiveExpectedValueSamples: 60,
    payoutMultipleTotal: 120,
    brierTotal: 10,
    peakReturn: 27,
    maxDrawdown: 3,
    pairedSamples: 30,
    upliftVsChampion: 6,
    regretVsChampion: 1,
    lastObservedAt: Date.now(),
    ...overrides,
});

const promotionContext = (overrides: Partial<StrategyEconomicEvidence> = {}) => ({
    economicEvidence: matureEconomics(overrides),
    allowHighRiskContractInfluence: false,
});

describe('Super Intelligence — hypothesis engine and promotion governance', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('generates trigger-improvement hypotheses only from sufficient evidence', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        const now = Date.now();
        // Baseline subject 4 struggles; sibling subject 2 performs in the same context.
        for (let index = 0; index < 40; index += 1)
            worker.recordOutcome('over', 'ctx', 4, index % 4 === 0, now - (40 - index));
        for (let index = 0; index < 40; index += 1)
            worker.recordOutcome('over', 'ctx', 2, index % 8 !== 0, now - (40 - index));
        const specialist = worker.specialists.get('over')!;
        const seeds = generateHypothesisSeeds(specialist, 'R_10', 'CR-GOV', now);
        expect(seeds.length).toBeGreaterThan(0);
        expect(seeds[0].candidateSubject).toBe(2);
        expect(seeds[0].baselineSubject).toBe(4);
        // A thin sibling bucket never produces a seed.
        worker.recordOutcome('over', 'ctx', 6, true, now);
        const seeds2 = generateHypothesisSeeds(specialist, 'R_10', 'CR-GOV', now);
        expect(seeds2.every(seed => seed.candidateSubject !== 6 || seed.baselineSubject !== 2)).toBe(true);
    });

    it('challenges hypotheses out-of-sample: independent validation decides supported vs rejected', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        const now = Date.now();
        const createdAt = now - 20;
        // Discovery window (before creation): mixed. Validation window (after): strong.
        for (let index = 0; index < 30; index += 1)
            worker.recordOutcome('over', 'ctx', 2, index % 2 === 0, createdAt - (30 - index));
        for (let index = 0; index < 30; index += 1)
            worker.recordOutcome('over', 'ctx', 2, index % 7 !== 0, createdAt + index);
        const specialist = worker.specialists.get('over')!;
        const seed: HypothesisSeed = {
            symbol: 'R_10',
            loginId: 'CR-GOV',
            kind: 'over',
            contextKey: 'ctx',
            baselineSubject: 4,
            candidateSubject: 2,
            reason: 'evidence',
        };
        const hypothesis = makeHypothesis(seed, createdAt);

        expect(challengeHypothesis(hypothesis, specialist, now)).toBe('supported');
        expect(hypothesis.status).toBe('supported');

        // Rejection path: validation collapses.
        const worker2 = new SuperMarketWorker('R_100', 'V100', 1_000);
        for (let index = 0; index < 30; index += 1)
            worker2.recordOutcome('under', 'ctx', 5, true, createdAt - (30 - index));
        for (let index = 0; index < 30; index += 1)
            worker2.recordOutcome('under', 'ctx', 5, index % 5 === 0, createdAt + index);
        const rejected = makeHypothesis({ ...seed, symbol: 'R_100', kind: 'under', candidateSubject: 5 }, createdAt);
        expect(challengeHypothesis(rejected, worker2.specialists.get('under')!, now)).toBe('rejected');
        // History is preserved — the reason it once looked useful stays.
        expect(rejected.validationSamples).toBe(30);
    });

    it('enforces the strict promotion gate — missing evidence never promotes', () => {
        const gate = evaluatePromotionGate(matureKnowledge(), Date.now(), promotionContext());
        expect(gate.eligible).toBe(true);

        const thin = { ...matureKnowledge(), validation: tally(5, 2) };
        expect(evaluatePromotionGate(thin, Date.now(), promotionContext()).eligible).toBe(false);
        const contradictory = { ...matureKnowledge(), contradictionScore: 0.8 };
        expect(evaluatePromotionGate(contradictory, Date.now(), promotionContext()).eligible).toBe(false);
        const stale = { ...matureKnowledge(), lastConfirmedAt: Date.now() - 30 * DAY };
        expect(evaluatePromotionGate(stale, Date.now(), promotionContext()).eligible).toBe(false);
        const wrongSchema = { ...matureKnowledge(), schemaVersion: 99 };
        expect(evaluatePromotionGate(wrongSchema, Date.now(), promotionContext()).eligible).toBe(false);
        expect(
            evaluatePromotionGate(matureKnowledge(), Date.now(), promotionContext({ normalizedReturn: -1 })).eligible
        ).toBe(false);
        expect(
            evaluatePromotionGate(matureKnowledge(), Date.now(), {
                economicEvidence: null,
                allowHighRiskContractInfluence: false,
            }).eligible
        ).toBe(false);
    });

    it('requires explicit opt-in and stronger economics for higher-risk barriers', () => {
        const highRisk = { ...matureKnowledge(), subject: 6 };
        expect(evaluatePromotionGate(highRisk, Date.now(), promotionContext()).eligible).toBe(false);
        expect(
            evaluatePromotionGate(highRisk, Date.now(), {
                economicEvidence: matureEconomics(),
                allowHighRiskContractInfluence: true,
            }).eligible
        ).toBe(true);
        expect(
            evaluatePromotionGate(highRisk, Date.now(), {
                economicEvidence: matureEconomics({ samples: 59, wins: 42, losses: 17 }),
                allowHighRiskContractInfluence: true,
            }).eligible
        ).toBe(false);
    });

    it('promotes, demotes and retires while preserving history', () => {
        const object = matureKnowledge();
        const gate = evaluatePromotionGate(object, Date.now(), promotionContext());
        promoteKnowledge(object, Date.now(), gate.decision!);
        expect(object.promotion).toBe('promoted');
        // Deteriorating validation ⇒ demotion.
        const deteriorating = { ...matureKnowledge(), promotion: 'promoted' as const, validation: tally(12, 20) };
        expect(reviewPromotedKnowledge(deteriorating, Date.now())).toBe('demoted');
        expect(deteriorating.promotion).toBe('demoted');
        expect(deteriorating.discovery.wins).toBe(21); // history intact
        // Dead evidence retires.
        const dead = {
            ...matureKnowledge(),
            promotion: 'promoted' as const,
            promotionDecision: { ...gate.decision!, decidedAt: Date.now() - 60 * DAY },
            updatedAt: Date.now() - 60 * DAY,
        };
        dead.lastConfirmedAt = Date.now() - 60 * DAY;
        expect(reviewPromotedKnowledge(dead, Date.now())).toBe('retired');
    });

    it('promotes service-owned ready knowledge when Auto Promotion is enabled later', () => {
        const now = Date.now();
        const service = new SuperIntelligenceService();
        const object = matureKnowledge();
        const harness = service as unknown as {
            knowledge: Map<string, KnowledgeObject[]>;
            economicEvaluator: {
                restore: (snapshot: { strategies: StrategyEconomicEvidence[]; policies: [] }) => void;
            };
            runPromotionPass: (at: number) => void;
        };

        harness.knowledge.set('R_10|over', [object]);
        harness.economicEvaluator.restore({ strategies: [matureEconomics()], policies: [] });
        service.setEnabled(true);
        service.setLearning(true);
        service.setResearch(true);
        service.setDecisionInfluence(true);

        harness.runPromotionPass(now);
        expect(object.promotion).toBe('ready_for_promotion');
        expect(object.promotionDecision).toBeUndefined();

        service.setAutoPromotion(true);
        harness.runPromotionPass(now + 1);
        expect(object.promotion).toBe('promoted');
        expect(object.promotionDecision).toMatchObject({ version: 2, strategyId: 'hyp:economic' });
        expect(service.getTransparencyReport().promotedCount).toBe(1);

        service.setEnabled(false);
    });

    it('migrates legacy promoted knowledge to read-only V2 revalidation', () => {
        const legacy = { ...matureKnowledge(), promotion: 'promoted' as const };
        const migrated = normalizeKnowledgePromotion(legacy);
        expect(migrated.promotion).toBe('requires_v2_revalidation');
        expect(migrated.discovery).toEqual(legacy.discovery);
        expect(migrated.validation).toEqual(legacy.validation);
    });

    it('innovation candidates are declarative data, family-safe and bounded', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        void worker;
        const supported = [
            makeHypothesis(
                {
                    symbol: 'R_10',
                    loginId: 'U',
                    kind: 'over',
                    contextKey: 'c',
                    baselineSubject: 4,
                    candidateSubject: 2,
                    reason: 'r',
                },
                1
            ),
            makeHypothesis(
                {
                    symbol: 'R_10',
                    loginId: 'U',
                    kind: 'even',
                    contextKey: 'c',
                    baselineSubject: 'family' as const,
                    candidateSubject: 'family' as const,
                    reason: 'r',
                },
                1
            ),
        ];
        supported.forEach(record => {
            record.status = 'supported';
            record.validationSamples = 40;
            record.validationWins = 30;
        });
        const candidates = generateStrategyCandidates(supported, 'U', Date.now(), new Set());
        expect(candidates).toHaveLength(1); // Even has no digit field — excluded
        expect(candidates[0].kind).toBe('over');
        expect(candidates[0].explanation).toContain('subject 2');
        // Bounded global cap.
        expect(CAPS.STRATEGY_CANDIDATES).toBeLessThanOrEqual(16);
    });

    it('weekly journal finalization is a reporting boundary only; exports render structured data', () => {
        const store = { current: null, archived: [] };
        const first = ensureCurrentWeek(store, Date.parse('2026-08-03T12:00:00Z'));
        first.sections.push({
            date: '2026-08-03',
            activeLearningMs: 1_000,
            marketsObserved: 2,
            hypothesesOpened: 1,
            hypothesesRejected: 0,
            knowledgePromoted: 1,
            knowledgeDemotedRetired: 0,
            discoveries: ['discovery-a'],
            virtualSummary: 'ok',
        });
        const nextWeek = ensureCurrentWeek(store, Date.parse('2026-08-10T12:00:00Z'));
        expect(nextWeek.weekId).not.toBe(first.weekId);
        expect(first.finalized).toBe(true);
        expect(store.archived).toHaveLength(1);
        expect(weekIdOf(Date.parse('2026-08-10T12:00:00Z'))).toBe(nextWeek.weekId);
        const markdown = renderWeeklyJournalMarkdown(nextWeek, store.archived, {
            statusLabel: 'Learning',
            intelligenceAgeMs: 3_600_000,
            walletLine: 'balance 100.00 USD',
            researchPriorities: ['priority-1'],
            capitalAudit: ['cash 100.00 USD'],
            influenceAudit: ['baseline decision'],
            balanceMovements: ['balance 100.00 -> 101.00'],
        });
        expect(markdown).toContain('# Super Intelligence Journal');
        expect(markdown).toContain('Archived weeks');
        expect(markdown).toContain('priority-1');
        expect(markdown).toContain('No Demo or real account funds are used');
        expect(markdown).toContain('## Virtual capital audit');
        expect(markdown).toContain('## Recent influence decisions');
        expect(markdown).toContain('## Recent virtual balance movements');
    });

    it('timeline milestones stay bounded', () => {
        const timeline = new LifetimeTimeline();
        for (let index = 0; index < CAPS.TIMELINE_MILESTONES + 50; index += 1) {
            timeline.add('discovery', `m-${index}`, index);
        }
        expect(timeline.all().length).toBeLessThanOrEqual(CAPS.TIMELINE_MILESTONES);
    });
});

describe('Super Intelligence — lifetime memory, age and user isolation', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    const enabledService = (): SuperIntelligenceService => {
        const service = new SuperIntelligenceService();
        service.setEnabled(true);
        service.setLearning(true);
        return service;
    };

    it('Intelligence Age accrues only while learning is active and the app is visible', () => {
        const service = enabledService();
        const priv = service as unknown as { heartbeat: (now?: number) => void; age: { totalActiveMs: number } };
        priv.heartbeat();
        expect(priv.age.totalActiveMs).toBeGreaterThan(0);
        const after = priv.age.totalActiveMs;
        service.setLearning(false);
        priv.heartbeat();
        expect(priv.age.totalActiveMs).toBe(after);
    });

    it('learned data is strictly per-loginid: User B never sees or clears User A', () => {
        const serviceA = enabledService();
        serviceA.setAuthenticatedUser('CR-A');
        const privA = serviceA as unknown as { loginId: string; flushData: () => void };
        expect(privA.loginId).toBe('CR-A');

        const serviceB = enabledService();
        serviceB.setAuthenticatedUser('CR-B');
        const privB = serviceB as unknown as {
            loginId: string;
            knowledge: Map<string, KnowledgeObject[]>;
            account: { getState: () => { configuredCapital: number } };
        };
        expect(privB.loginId).toBe('CR-B');
        expect(privB.knowledge.size).toBe(0); // A's knowledge invisible to B

        serviceB.setConfiguredCapital(777);
        privB.flushData?.();
        const rawB = window.localStorage.getItem(`apd_super_intelligence_data_v1:CR-B`);
        expect(rawB).toContain('777');
        // A's key untouched by B's actions.
        expect(window.localStorage.getItem('apd_super_intelligence_data_v1:CR-A')).toBeNull();
    });

    it('restores compatible lifetime state across instances (session restart)', () => {
        const first = enabledService();
        first.setAuthenticatedUser('CR-Restart');
        (first as unknown as { account: { setConfiguredCapital: (v: number) => void } }).account.setConfiguredCapital(
            321
        );
        (first as unknown as { age: { totalActiveMs: number }; flushData: () => void }).age.totalActiveMs =
            45 * 60 * 1_000;
        first.flushData();

        const second = new SuperIntelligenceService();
        second.setAuthenticatedUser('CR-Restart');
        const priv = second as unknown as {
            age: { totalActiveMs: number };
            account: { getState: () => { configuredCapital: number } };
        };
        expect(priv.account.getState().configuredCapital).toBe(321);
        expect(priv.age.totalActiveMs).toBe(45 * 60 * 1_000);
    });
});
