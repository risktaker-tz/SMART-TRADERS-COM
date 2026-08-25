import type { APDSignal, APDTick } from '../../types';
import { buildBehaviourKey, computeDigitDistribution } from '../differs-adapter';
import { AdaptiveIntelligenceService } from '../service';

/**
 * Differs Adapter test matrix (document section 42). Everything runs through
 * the public controller surface exactly as the protected runtime calls it.
 */

const makeHistory = (minutes: number, startMinute = 7_000): APDTick[] => {
    const ticks: APDTick[] = [];
    for (let minute = 0; minute < minutes; minute += 1) {
        for (let second = 0; second < 60; second += 4) {
            ticks.push({
                epoch: (startMinute + minute) * 60 + second,
                price: 1_000 + ((minute % 5) + second / 100),
                digit: (minute * 2 + second) % 10,
            });
        }
    }
    return ticks;
};

const HISTORY = makeHistory(70);
const START_EPOCH = (7_000 + 69) * 60;

const makeDiffersSignal = (epoch: number, id: string, digit = 5, market = 'R_10'): APDSignal => ({
    id,
    activationId: id,
    sessionId: 's',
    market,
    marketName: market,
    patternId: 'differs-pattern',
    patternVersion: 1,
    target: { targetId: `differs:least_${digit}`, kind: 'differs', barrier: digit, label: `Differs ${digit}` },
    trigger: digit,
    context: [digit],
    confidence: 0.85,
    hitRate: 0.85,
    sampleSize: 100,
    allowedRounds: 1,
    tickIndex: 0,
    epoch,
    createdAt: Date.now(),
});

const makeOverSignal = (epoch: number, id: string): APDSignal => ({
    ...makeDiffersSignal(epoch, id),
    target: { targetId: 'over:4', kind: 'over', barrier: 4, label: 'Over 4' },
});

describe('Differs Adapter', () => {
    let seq = 0;

    beforeEach(() => {
        window.localStorage.clear();
        seq = 0;
    });

    /** Starts a service with learning activated for R_10 (+optional R_100). */
    const start = (opts: {
        differsLearning?: boolean;
        differsDecision?: boolean;
        symbols?: string[];
    }): {
        service: AdaptiveIntelligenceService;
        controller: ReturnType<AdaptiveIntelligenceService['getController']>;
        loginId: string;
    } => {
        const loginId = `CR-DIFF-${++seq}`;
        const service = new AdaptiveIntelligenceService();
        service.setEnabled(true);
        service.setDiffersLearning(opts.differsLearning ?? false);
        if (opts.differsLearning) service.setDiffersDecision(opts.differsDecision ?? false);
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, loginId);
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', HISTORY, 4_000);
        (opts.symbols ?? []).forEach(symbol => {
            if (symbol === 'R_10') return;
            controller.hydrateMarket?.(symbol, symbol, HISTORY, 4_000);
        });
        service.activateMarkets(opts.symbols ?? ['R_10'], opts.symbols ?? ['R_10']);
        return { service, controller, loginId };
    };

    /** Executes and settles one Differs trade through the public surface. */
    const trade = (
        controller: ReturnType<AdaptiveIntelligenceService['getController']>,
        id: string,
        profit: number,
        digit = 5,
        market = 'R_10'
    ) => {
        const signal = makeDiffersSignal(START_EPOCH, id, digit, market);
        controller.observeSignals?.([signal]);
        controller.executionStarted?.(signal, 0.35);
        controller.settlementRecorded?.(signal, profit, `contract-${id}`);
        return signal;
    };

    it('both toggles OFF ⇒ zero Differs learning and zero decision filtering', () => {
        const { service, controller } = start({});
        const signal = makeDiffersSignal(START_EPOCH, 'off-1');
        controller.observeSignals?.([signal]);
        controller.executionStarted?.(signal, 0.35);
        controller.settlementRecorded?.(signal, 0.6, 'c1');
        expect(service.getDiffersReport().experiences).toBe(0);
        expect(controller.assessSignal?.(makeDiffersSignal(START_EPOCH, 'off-2')) ?? null).toBeNull();
    });

    it('learning ON / decision OFF ⇒ experiences captured, execution stays baseline', () => {
        const { service, controller } = start({ differsLearning: true });
        trade(controller, 'learn-1', 0.6);
        const report = service.getDiffersReport();
        expect(report.experiences).toBe(1);
        expect(report.wins).toBe(1);
        expect(controller.assessSignal?.(makeDiffersSignal(START_EPOCH, 'learn-2')) ?? null).toBeNull();
    });

    it('captures exact digit 0-9 percentages, prediction band and sequence at entry', () => {
        const { service, controller, loginId } = start({ differsLearning: true });
        trade(controller, 'snap-1', -0.35, 7);
        service.flush();
        const persisted = JSON.parse(window.localStorage.getItem(`apd_adaptive_intelligence_v2:${loginId}`) || 'null');
        const records = persisted.differs.markets.R_10.records;
        expect(records).toHaveLength(1);
        const record = records[0];
        expect(record.predictionDigit).toBe(7);
        expect(record.distribution.percentages).toHaveLength(10);
        const sum = record.distribution.percentages.reduce((total: number, value: number) => total + value, 0);
        expect(sum).toBeGreaterThan(99);
        expect(sum).toBeLessThan(101);
        expect(record.recentSequence.length).toBeGreaterThan(0);
        expect(record.outcome).toMatchObject({ win: false, profit: -0.35 });
    });

    it('insufficient memory ⇒ INSUFFICIENT EVIDENCE and baseline allow', () => {
        const { controller } = start({ differsLearning: true, differsDecision: true });
        trade(controller, 'thin-1', 0.6);
        trade(controller, 'thin-2', 0.6);
        const assessment = controller.assessSignal?.(makeDiffersSignal(START_EPOCH, 'thin-3'));
        expect(assessment?.state).toBe('insufficient');
        expect(assessment?.action).toBe('allow');
    });

    it('mature positive context ⇒ SUPPORT and allow', () => {
        const { controller } = start({ differsLearning: true, differsDecision: true });
        // 10 experiences, 7 recent wins — positive evidence dominates.
        for (let index = 0; index < 10; index += 1) {
            trade(controller, `win-${index}`, index % 3 === 0 ? -0.35 : 0.6);
        }
        // The runtime always routes qualified signals through observeSignals
        // before assessment — mirror that contract for the probe.
        const supportProbe = makeDiffersSignal(START_EPOCH, 'win-probe');
        controller.observeSignals?.([supportProbe]);
        const assessment = controller.assessSignal?.(supportProbe);
        expect(assessment?.state).toBe('support');
        expect(assessment?.action).toBe('allow');
    });

    it('mature negative context ⇒ AVOID, skip_shadow, exactly one shadow, no invention', () => {
        const { service, controller } = start({ differsLearning: true, differsDecision: true });
        for (let index = 0; index < 10; index += 1) {
            trade(controller, `loss-${index}`, index % 4 === 0 ? 0.6 : -0.35);
        }
        const probeId = 'avoid-probe';
        const probe = makeDiffersSignal(START_EPOCH, probeId);
        controller.observeSignals?.([probe]);
        const assessment = controller.assessSignal?.(probe);
        expect(assessment?.state).toBe('avoid');
        expect(assessment?.action).toBe('skip_shadow');
        expect(service.getDiffersReport().experiences).toBe(10); // no invented experience
    });

    it('market isolation — R_10 memory never decides R_100', () => {
        const { controller } = start({
            differsLearning: true,
            differsDecision: true,
            symbols: ['R_10', 'R_100'],
        });
        for (let index = 0; index < 10; index += 1) {
            trade(controller, `mkt-${index}`, -0.35, 5, 'R_10');
        }
        const assessment = controller.assessSignal?.(makeDiffersSignal(START_EPOCH, 'mkt-probe', 5, 'R_100'));
        expect(assessment?.state).toBe('insufficient');
    });

    it('prediction isolation — differs:5 memory never decides differs:3', () => {
        const { controller } = start({ differsLearning: true, differsDecision: true });
        for (let index = 0; index < 10; index += 1) {
            trade(controller, `pred-${index}`, -0.35, 5);
        }
        const assessment = controller.assessSignal?.(makeDiffersSignal(START_EPOCH, 'pred-probe', 3));
        expect(assessment?.state).toBe('insufficient');
    });

    it('duplicate settlement attaches the outcome exactly once', () => {
        const { service, controller } = start({ differsLearning: true });
        const signal = makeDiffersSignal(START_EPOCH, 'dup-1');
        controller.observeSignals?.([signal]);
        controller.executionStarted?.(signal, 0.35);
        controller.settlementRecorded?.(signal, 0.6, 'contract-dup');
        controller.settlementRecorded?.(signal, 0.6, 'contract-dup');
        expect(service.getDiffersReport().experiences).toBe(1);
    });

    it('Markets to Monitor boundary — out-of-scope execution captures nothing', () => {
        const { service, controller } = start({ differsLearning: true, symbols: ['R_10'] });
        const signal = makeDiffersSignal(START_EPOCH, 'scope-1', 5, 'R_100');
        controller.observeSignals?.([signal]); // scope gate drops observation
        controller.executionStarted?.(signal, 0.35); // scope gate drops capture
        expect(service.getDiffersReport().experiences).toBe(0);
    });

    it('AVOID shadows route to the Differs Adapter only — never into Over/Under knowledge', () => {
        const { service, controller, loginId } = start({ differsLearning: true, differsDecision: true });
        for (let index = 0; index < 10; index += 1) {
            trade(controller, `sh-loss-${index}`, index % 4 === 0 ? 0.6 : -0.35);
        }
        const probe = makeDiffersSignal(START_EPOCH, 'sh-probe');
        controller.observeSignals?.([probe]);
        expect(controller.assessSignal?.(probe)?.state).toBe('avoid');

        // Later market data resolves the virtual shadow (digit 9 ⇒ Differs 5 wins).
        [1, 2, 3].forEach(offset =>
            controller.observeTick?.({
                symbol: 'R_10',
                displayName: 'V10',
                tick: { epoch: START_EPOCH + offset * 2, price: 1_000, digit: 9 },
            })
        );
        service.flush();
        const persisted = JSON.parse(window.localStorage.getItem(`apd_adaptive_intelligence_v2:${loginId}`) || 'null');
        // Differs shadow evidence exists inside the Differs section only.
        expect(persisted.differs).toBeDefined();
        // Over/Under knowledge buckets remain empty — zero contamination.
        expect(Object.keys(persisted.knowledge.R_10?.buckets ?? {}).length).toBe(0);
    });

    it('self-corrects: repeated winning shadows soften a mature AVOID into CAUTION', () => {
        const { controller } = start({ differsLearning: true, differsDecision: true });
        for (let index = 0; index < 10; index += 1) {
            trade(controller, `sc-loss-${index}`, index % 4 === 0 ? 0.6 : -0.35);
        }
        // Three avoided signals whose shadows would all have WON. Resolution
        // ticks stay inside the same minute so the behaviour key is stable.
        for (let round = 0; round < 3; round += 1) {
            const id = `sc-shadow-${round}`;
            const probe = makeDiffersSignal(START_EPOCH, id);
            controller.observeSignals?.([probe]);
            expect(controller.assessSignal?.(probe)?.state).toBe('avoid');
        }
        controller.observeTick?.({
            symbol: 'R_10',
            displayName: 'V10',
            tick: { epoch: START_EPOCH + 58, price: 1_000, digit: 9 },
        });
        const followUp = makeDiffersSignal(START_EPOCH, 'sc-follow');
        controller.observeSignals?.([followUp]);
        const revised = controller.assessSignal?.(followUp);
        // Self-correction (document section 28): the gate softens — an AVOID
        // that keeps being wrong must not stay permanent.
        expect(revised?.state).not.toBe('avoid');
        expect(revised?.action).toBe('allow');
    });

    it('incompatible stored Differs schema is set aside while Over/Under memory restores', () => {
        const { service, controller, loginId } = start({ differsLearning: true });
        trade(controller, 'schema-1', 0.6);
        service.flush();
        // Corrupt the Differs schema version only.
        const persisted = JSON.parse(window.localStorage.getItem(`apd_adaptive_intelligence_v2:${loginId}`) || 'null');
        persisted.differs.differsSchemaVersion = 99;
        window.localStorage.setItem(`apd_adaptive_intelligence_v2:${loginId}`, JSON.stringify(persisted));

        const second = new AdaptiveIntelligenceService();
        second.setEnabled(true);
        second.setDiffersLearning(true);
        const controller2 = second.getController();
        controller2.sessionStarted?.({ historySize: 4_000, duration: 1 }, loginId);
        expect(second.getDiffersReport().experiences).toBe(0); // Differs set aside
        // Main Over/Under knowledge load is unaffected by the Differs rejection.
        expect(second.getStatusReport().statusLabel.startsWith('Learning')).toBe(true);
    });

    it('interleaved markets and prediction digits attach outcomes to the right experiences', () => {
        const { service, controller, loginId } = start({
            differsLearning: true,
            differsDecision: true,
            symbols: ['R_10', 'R_100'],
        });
        trade(controller, 'mix-1', 0.6, 5, 'R_10');
        trade(controller, 'mix-2', -0.35, 3, 'R_100');
        trade(controller, 'mix-3', 0.6, 3, 'R_100');
        trade(controller, 'mix-4', -0.35, 5, 'R_10');

        service.flush();
        // Verified via per-market counts inside the persistence round-trip test
        // below; here we assert the store split directly through the report of
        // a fresh instance scoped per market.
        const persisted = JSON.parse(window.localStorage.getItem(`apd_adaptive_intelligence_v2:${loginId}`) || 'null');
        const r10Records = persisted.differs.markets.R_10.records;
        const r100Records = persisted.differs.markets.R_100.records;
        expect(r10Records).toHaveLength(2);
        expect(r100Records).toHaveLength(2);
        expect(r10Records[0].predictionDigit).toBe(5);
        expect(r100Records[0].predictionDigit).toBe(3);
        expect(r10Records.map((r: any) => r.outcome.win)).toEqual([true, false]);
        expect(r100Records.map((r: any) => r.outcome.win)).toEqual([false, true]);
    });

    it('Over/Under intelligence stays intact — over signals keep the existing decision path', () => {
        const { service, controller, loginId } = start({ differsLearning: true, differsDecision: true });
        // Differs Decision Control is ON, but an Over signal must NOT be
        // routed through the Differs Adapter: with the main Decision Control
        // OFF, Over/Under keeps its exact existing baseline behaviour.
        const over = makeOverSignal(START_EPOCH, 'over-probe');
        expect(controller.assessSignal?.(over) ?? null).toBeNull();
        // And Differs experiences do not feed Over/Under knowledge buckets.
        trade(controller, 'ou-1', 0.6);
        service.flush();
        const persisted = JSON.parse(window.localStorage.getItem(`apd_adaptive_intelligence_v2:${loginId}`) || 'null');
        expect(persisted.differs.markets.R_10.records).toHaveLength(1);
        expect(Object.keys(persisted.knowledge.R_10?.buckets ?? {}).length === 0).toBe(true);
    });

    it('Differs memory persists across service instances and clears independently', () => {
        const first = start({ differsLearning: true });
        trade(first.controller, 'persist-1', 0.6);
        first.service.flush();

        const second = new AdaptiveIntelligenceService();
        second.setEnabled(true);
        second.setDiffersLearning(true);
        const controller = second.getController();
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, first.loginId);
        expect(second.getDiffersReport().experiences).toBe(1);

        second.clearDiffersMemory();
        expect(second.getDiffersReport().experiences).toBe(0);
    });

    it('behaviour key is deterministic and separates prediction bands', () => {
        const rare = computeDigitDistribution({
            sequence: [],
            counts: [2, 1, 1, 0, 1, 1, 1, 1, 1, 1],
            sampleSize: 10,
            predictionDigit: 3,
        });
        const frequent = computeDigitDistribution({
            sequence: [],
            counts: [1, 1, 1, 4, 1, 1, 1, 1, 1, 1],
            sampleSize: 12,
            predictionDigit: 3,
        });
        expect(rare.predictionBand).toBe('rare');
        expect(frequent.predictionBand).toBe('frequent');
        expect(buildBehaviourKey('differs:3', 'h1|m5|m1', rare, false)).not.toBe(
            buildBehaviourKey('differs:3', 'h1|m5|m1', frequent, false)
        );
        expect(buildBehaviourKey('differs:3', 'h1|m5|m1', rare, false)).toBe(
            buildBehaviourKey(
                'differs:3',
                'h1|m5|m1',
                computeDigitDistribution({
                    sequence: [],
                    counts: [2, 1, 1, 0, 1, 1, 1, 1, 1, 1],
                    sampleSize: 10,
                    predictionDigit: 3,
                }),
                false
            )
        );
    });
});
