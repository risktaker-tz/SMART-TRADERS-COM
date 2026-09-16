import type { APDSignal, APDTick } from '../../types';
import { FAMILY_TRIGGER_FIELDS } from '../decision-trace';
import { classifyInfluence } from '../influence';
import type { KnowledgeObject } from '../models';
import { SuperIntelligenceService } from '../service';
import { SuperMarketWorker } from '../specialists';

const makeHistory = (minutes: number, startMinute = 1_000): APDTick[] => {
    const ticks: APDTick[] = [];
    for (let minute = 0; minute < minutes; minute += 1) {
        for (let second = 0; second < 60; second += 4) {
            ticks.push({
                epoch: (startMinute + minute) * 60 + second,
                price: 1_000 + ((minute % 10) + second / 100),
                digit: (minute * 3 + second) % 10,
            });
        }
    }
    return ticks;
};

const makeSignal = (epoch: number, activationId: string, kind: APDSignal['target']['kind'] = 'over'): APDSignal => ({
    id: activationId,
    activationId,
    sessionId: 'session-si',
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'pattern-1',
    patternVersion: 2,
    target:
        kind === 'differs'
            ? { targetId: 'differs', kind, barrier: 5, label: 'Differs 5' }
            : { targetId: `${kind}`, kind, barrier: 4, label: `Over 4` },
    trigger: 7,
    context: [7],
    confidence: 0.82,
    hitRate: 0.8,
    sampleSize: 150,
    allowedRounds: 1,
    tickIndex: 10,
    epoch,
    createdAt: Date.now(),
});

const enabledService = (): SuperIntelligenceService => {
    const service = new SuperIntelligenceService();
    service.setEnabled(true);
    service.setLearning(true);
    return service;
};

const privates = (service: SuperIntelligenceService) =>
    service as unknown as {
        workers: Map<string, import('../specialists').SuperMarketWorker>;
    };

describe('Super Intelligence — understanding layer, traces and specialists', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('captures immutable decision traces with schema version and no duplication', () => {
        const service = enabledService();
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR-SI-U1');
        service.syncScope(['R_10'], new Set());
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70), 1_000);

        const signal = makeSignal(1_070 * 60 + 30, 'trace-1');
        controller.observeSignals?.([signal]);
        const worker = privates(service).workers.get('R_10')!;
        expect(worker.traces).toHaveLength(1);
        const trace = worker.traces[0];
        expect(trace.schemaVersion).toBe(1);
        expect(trace.activationId).toBe('trace-1');
        expect(trace.influenceDecision).toMatchObject({
            action: 'learning_only',
            state: 'learning_only',
        });
        expect(Object.isFrozen(trace)).toBe(true);
        expect(Object.isFrozen(trace.influenceDecision)).toBe(true);
        expect(Object.isFrozen(trace.influenceDecision.reasons)).toBe(true);
        expect(() => ((trace as { confidence: number }).confidence = 0)).toThrow();

        // Same activation is never traced twice.
        controller.observeSignals?.([signal]);
        expect(worker.traces).toHaveLength(1);
        expect(service.getTransparencyReport().recentDecisions).toEqual([trace]);
    });

    it('audits a no-opinion influence review without changing the APD signal', () => {
        const service = enabledService();
        service.setDecisionInfluence(true);
        const controller = service.getController();
        controller.sessionStarted?.(
            { historySize: 1_000, duration: 1, enabledPredictions: [{ kind: 'over', barrier: 4 }] },
            'CR-SI-U1B',
            'session-si'
        );
        service.syncScope(['R_10'], new Set());
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70), 1_000);

        const signal = makeSignal(1_070 * 60 + 30, 'trace-no-opinion');
        controller.observeSignals?.([signal]);
        expect(controller.assessQualifiedSignal?.(signal, null)).toBeNull();

        expect(service.getTransparencyReport().recentDecisions[0].influenceDecision).toEqual({
            action: 'baseline',
            state: 'no_opinion',
            reasons: ['No current promoted evidence qualified to alter this APD signal.'],
            reliability: null,
            sampleCount: 0,
            recommendedBarrier: null,
        });
    });

    it('contract-semantic table matches the committed engine semantics exactly', () => {
        expect(FAMILY_TRIGGER_FIELDS.over.validRange).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
        expect(FAMILY_TRIGGER_FIELDS.under.validRange).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
        expect(FAMILY_TRIGGER_FIELDS.differs.validRange).toHaveLength(10);
        expect(FAMILY_TRIGGER_FIELDS.even.hasDigitField).toBe(false);
        expect(FAMILY_TRIGGER_FIELDS.even.validRange).toBeNull();
        expect(FAMILY_TRIGGER_FIELDS.odd.hasDigitField).toBe(false);
    });

    it('builds compact 4H/1D snapshots exclusively from completed minutes', () => {
        const service = enabledService();
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR-SI-U2');
        service.syncScope(['R_10'], new Set());
        // Two minutes in different 4H buckets but the SAME 1D bucket:
        // the 4H accumulator completes while 1D honestly stays warming.
        const early = makeHistory(1, 1_000); // minute epoch ~60_000s → 4H bucket 57_600
        const late = makeHistory(1, 1_000 + 250); // minute epoch ~75_000s → 4H bucket 72_000
        controller.hydrateMarket?.('R_10', 'V10', [...early, ...late], 4_000);

        const worker = privates(service).workers.get('R_10')!;
        expect(worker.h4.completedCount()).toBeGreaterThanOrEqual(1);
        expect(worker.d1.snapshot(null).state).toBe('warming'); // honest degradation
        const fingerprint = worker.currentFingerprint(null, null, null);
        expect(fingerprint.h4).not.toBe('warming');
        expect(worker.digitDistribution().sampleSize).toBeGreaterThan(0);
    });

    it('keeps contract specialists fully isolated per family', () => {
        const service = enabledService();
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR-SI-U3');
        service.syncScope(['R_10'], new Set());
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70), 1_000);

        const worker = privates(service).workers.get('R_10')!;
        worker.recordOutcome('over', 'ctx-A', 4, true, Date.now());
        worker.recordOutcome('over', 'ctx-A', 4, true, Date.now());
        worker.recordOutcome('under', 'ctx-A', 4, false, Date.now());

        expect(worker.specialists.get('over')!.buckets.size).toBe(1);
        expect(worker.specialists.get('under')!.buckets.size).toBe(1);
        expect(
            worker.specialists
                .get('over')!
                .buckets.get('ctx-A::4')!
                .recent.every(entry => entry.win)
        ).toBe(true);
        expect(
            worker.specialists
                .get('under')!
                .buckets.get('ctx-A::4')!
                .recent.every(entry => !entry.win)
        ).toBe(true);
    });

    const promotedOver = (subject: number, contextKey: string): KnowledgeObject => ({
        id: 'kn:real',
        loginId: 'CR-SI-U4',
        symbol: 'R_10',
        kind: 'over',
        subject,
        setupPath: 'test',
        contextKey,
        schemaVersion: 1,
        createdAt: 0,
        updatedAt: Date.now(),
        lastConfirmedAt: Date.now(),
        lastChallengedAt: null,
        discovery: { wins: 21, losses: 9, weighted: 30, weightedWins: 19 },
        validation: { wins: 24, losses: 6, weighted: 30, weightedWins: 23 },
        contradictionScore: 0.2,
        driftState: 'stable',
        promotion: 'promoted',
        economicStrategyId: 'hyp:promoted',
        promotionDecision: {
            version: 2,
            strategyId: 'hyp:promoted',
            decidedAt: Date.now(),
            riskTier: subject >= 5 ? 'higher_risk' : 'standard',
            samples: 60,
            averageRealizedReturn: 0.2,
            averageExpectedReturn: 0.1,
            conservativeExpectedReturn: 0.04,
            positiveExpectedValueShare: 0.8,
            maxDrawdownPerSample: 0.1,
        },
        explanation: 'test',
    });

    it('classifyInfluence AVOIDs only on sustained recent losses; otherwise defers', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        const now = Date.now();
        // Recent context bleeding: 8 straight losses for barrier 4.
        for (let index = 0; index < 8; index += 1) worker.recordOutcome('over', 'ctxK', 4, false, now - (10 - index));
        const signal = makeSignal(1_070 * 60 + 30, 'inf-1');
        const verdict = classifyInfluence({
            signal,
            contextKey: 'ctxK',
            specialist: worker.specialists.get('over'),
            knowledge: [promotedOver(4, 'ctxK')],
            allowHighRiskContractInfluence: false,
            isUserEnabledTarget: () => true,
        });
        expect(verdict?.action).toBe('avoid_shadow');
        expect(verdict?.state).toBe('avoid');
        expect(verdict?.reasons.length).toBeGreaterThan(0);

        // Fresh context without buckets ⇒ insufficient evidence ⇒ null.
        expect(
            classifyInfluence({
                signal,
                contextKey: 'unknown-context',
                specialist: worker.specialists.get('over'),
                knowledge: [promotedOver(4, 'other-context')],
                allowHighRiskContractInfluence: false,
                isUserEnabledTarget: () => true,
            })
        ).toBeNull();
    });

    it('Even/Odd can never receive a trigger recommendation — structurally impossible', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        const now = Date.now();
        for (let index = 0; index < 12; index += 1)
            worker.recordOutcome('even', 'ctxE', 'family' as never, true, now - (20 - index));
        const evenSignal = makeSignal(1_070 * 60 + 30, 'even-1', 'even');
        const evenKnowledge = { ...promotedOver(3, 'ctxE'), kind: 'even' as const };
        const verdict = classifyInfluence({
            signal: evenSignal,
            contextKey: 'ctxE',
            specialist: worker.specialists.get('even'),
            knowledge: [evenKnowledge],
            allowHighRiskContractInfluence: false,
            isUserEnabledTarget: () => true,
        });
        expect(verdict?.trigger).toBeUndefined();
        if (verdict?.action === 'recommend_trigger')
            throw new Error('Even/Odd trigger recommendation must be impossible');
    });

    it('keeps risky over barriers out and admits barrier 5 only with mature evidence', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        const now = Date.now();
        for (let index = 0; index < 12; index += 1) {
            worker.recordOutcome('over', 'ctx-edge', 5, true, now - (20 - index));
            worker.recordOutcome('over', 'ctx-risky', 6, true, now - (20 - index));
        }
        const signal = makeSignal(1_070 * 60 + 30, 'edge-1');
        const edge = classifyInfluence({
            signal,
            contextKey: 'ctx-edge',
            specialist: worker.specialists.get('over'),
            knowledge: [promotedOver(5, 'ctx-edge')],
            allowHighRiskContractInfluence: true,
            isUserEnabledTarget: () => true,
        });
        const risky = classifyInfluence({
            signal,
            contextKey: 'ctx-risky',
            specialist: worker.specialists.get('over'),
            knowledge: [promotedOver(6, 'ctx-risky')],
            allowHighRiskContractInfluence: false,
            isUserEnabledTarget: () => true,
        });
        expect(edge?.action).toBe('recommend_trigger');
        expect(edge?.trigger?.recommendedBarrier).toBe(5);
        expect(risky?.trigger).toBeUndefined();
    });

    it('never revives legacy promotion or recommends a barrier the user did not enable', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        const now = Date.now();
        for (let index = 0; index < 12; index += 1) {
            worker.recordOutcome('over', 'ctx-user', 3, true, now - (20 - index));
        }
        const signal = makeSignal(1_070 * 60 + 30, 'user-gate');
        const promoted = promotedOver(3, 'ctx-user');
        const disabledTarget = classifyInfluence({
            signal,
            contextKey: 'ctx-user',
            specialist: worker.specialists.get('over'),
            knowledge: [promoted],
            allowHighRiskContractInfluence: false,
            isUserEnabledTarget: () => false,
        });
        expect(disabledTarget?.trigger).toBeUndefined();

        const legacy = { ...promoted, promotionDecision: undefined };
        expect(
            classifyInfluence({
                signal,
                contextKey: 'ctx-user',
                specialist: worker.specialists.get('over'),
                knowledge: [legacy],
                allowHighRiskContractInfluence: true,
                isUserEnabledTarget: () => true,
            })
        ).toBeNull();
    });
});
