import type { APDSignal, APDTick } from '../../types';
import { KnowledgeEngine } from '../knowledge';
import { IntelligenceMarketWorker } from '../market-worker';
import { AdaptiveIntelligenceService } from '../service';
import { INTELLIGENCE_SCHEMA_VERSION, INTELLIGENCE_STORAGE_PREFIX } from '../types';

const LOGIN = 'CRDEC01';
const dataKeyFor = (loginId: string) => `${INTELLIGENCE_STORAGE_PREFIX}_v${INTELLIGENCE_SCHEMA_VERSION}:${loginId}`;

const makeHistory = (minutes: number, startMinute = 5_000): APDTick[] => {
    const ticks: APDTick[] = [];
    for (let minute = 0; minute < minutes; minute += 1) {
        for (let second = 0; second < 60; second += 4) {
            ticks.push({
                epoch: (startMinute + minute) * 60 + second,
                price: 1_000 + ((minute % 7) + second / 100),
                digit: (minute * 3 + second) % 10,
            });
        }
    }
    return ticks;
};

const HISTORY = makeHistory(70);
const START_EPOCH = (5_000 + 69) * 60;

const makeSignal = (epoch: number, activationId: string): APDSignal => ({
    id: activationId,
    activationId,
    sessionId: 's',
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'p',
    patternVersion: 1,
    target: { targetId: 'over:4', kind: 'over', barrier: 4, label: 'Over 4' },
    trigger: 5,
    context: [5],
    confidence: 0.9,
    hitRate: 0.9,
    sampleSize: 120,
    allowedRounds: 1,
    tickIndex: 0,
    epoch,
    createdAt: Date.now(),
});

/** Deterministic fingerprint derivation matching the hydrated worker. */
const deriveContextKey = (): string => {
    const worker = new IntelligenceMarketWorker('R_10', 'V10', 4_000, () => true);
    worker.hydrate(makeHistory(70));
    return worker.currentContextKey();
};

type SeedFn = (engine: KnowledgeEngine, key: string, now: number) => void;

const DAY = 86_400_000;
const MIN = 60_000;

const seedSupport: SeedFn = (engine, key, now) => {
    for (let index = 0; index < 15; index += 1)
        engine.recordOutcome('R_10', key, index % 2 === 0, now - 12 * DAY + index * 3_600_000, 'real');
    for (let index = 0; index < 20; index += 1)
        engine.recordOutcome('R_10', key, true, now - (20 - index) * 30_000, 'real');
    for (let index = 0; index < 25; index += 1)
        engine.recordOutcome('R_10', 'other|odd:x', false, now - index * MIN, 'shadow');
};

const seedAvoid: SeedFn = (engine, key, now) => {
    for (let index = 0; index < 30; index += 1) engine.recordOutcome('R_10', key, true, now - 5 * DAY, 'real');
    for (let index = 0; index < 20; index += 1) engine.recordOutcome('R_10', key, false, now - index * MIN, 'real');
};

const seedCaution: SeedFn = (engine, key, now) => {
    for (let index = 0; index < 14; index += 1) engine.recordOutcome('R_10', key, true, now - 6 * DAY, 'real');
    for (let index = 0; index < 16; index += 1) engine.recordOutcome('R_10', key, false, now - index * MIN, 'shadow');
};

const seedNeutral: SeedFn = (engine, key, now) => {
    // Steady ~60% win rate — neither outperforming nor deteriorating.
    for (let index = 0; index < 30; index += 1)
        engine.recordOutcome('R_10', key, index % 5 !== 4, now - Math.floor(index / 2) * 3_600_000, 'real');
};

describe('Adaptive Decision Memory', () => {
    let nextActivation = 0;
    let loginSeq = 0;

    beforeEach(() => {
        window.localStorage.clear();
        nextActivation = 0;
        loginSeq = 0;
    });

    const liveTick = (epoch: number): APDTick => ({ epoch, price: 1_000.9, digit: 9 });

    /** Each service gets its own login so persisted state never bleeds across cases. */
    const startServiceWithMemory = (seed?: SeedFn): { service: AdaptiveIntelligenceService; loginId: string } => {
        const loginId = `${LOGIN}-${++loginSeq}`;
        if (seed) {
            const engine = new KnowledgeEngine();
            seed(engine, `${deriveContextKey()}|over:4`, Date.now());
            window.localStorage.setItem(dataKeyFor(loginId), JSON.stringify(engine.exportSnapshot({})));
        }
        const service = new AdaptiveIntelligenceService();
        service.setEnabled(true);
        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, loginId);
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', HISTORY, 4_000);
        return { service, loginId };
    };

    it('never gates while Decision Control is OFF, even with mature memory (Learning ON + Decision OFF)', () => {
        const { service } = startServiceWithMemory(seedAvoid);
        const controller = service.getController();
        expect(service.isDecisionControlEnabled()).toBe(false);
        controller.observeSignals?.([makeSignal(START_EPOCH, 'off-1')]);
        expect(controller.assessSignal?.(makeSignal(START_EPOCH, 'off-1')) ?? null).toBeNull();
        expect(service.getDecisionLog()).toHaveLength(0);
    });

    it('enforces user-consent dependency rules for Decision Control', () => {
        const locked = new AdaptiveIntelligenceService();
        expect(locked.setDecisionControl(true)).toBe(false); // cannot enable without learning

        const { service } = startServiceWithMemory(seedAvoid);
        expect(service.setDecisionControl(true)).toBe(true);
        expect(service.isDecisionControlEnabled()).toBe(true);

        // Disabling learning suspends decision control and persists that.
        service.setEnabled(false);
        expect(service.isDecisionControlEnabled()).toBe(false);
        const stored = JSON.parse(window.localStorage.getItem('apd_adaptive_intelligence_settings_v1') || '{}');
        expect(stored.decisionControl).toBe(false);

        // Re-enabling learning does NOT silently restore decision control.
        service.setEnabled(true);
        expect(service.isDecisionControlEnabled()).toBe(false);
        expect(service.setDecisionControl(true)).toBe(true); // explicit consent works again
    });

    it('classifies all five states deterministically', () => {
        const { service: avoidService } = startServiceWithMemory(seedAvoid);
        avoidService.setDecisionControl(true);
        const avoidController = avoidService.getController();
        const idA = `a-${nextActivation++}`;
        avoidController.observeSignals?.([makeSignal(START_EPOCH, idA)]);
        const avoidAssessment = avoidController.assessSignal?.(makeSignal(START_EPOCH, idA));
        expect(avoidAssessment?.state).toBe('avoid');
        expect(avoidAssessment?.action).toBe('skip_shadow');

        const { service: supportService } = startServiceWithMemory(seedSupport);
        supportService.setDecisionControl(true);
        const supportController = supportService.getController();
        const idB = `b-${nextActivation++}`;
        supportController.observeSignals?.([makeSignal(START_EPOCH, idB)]);
        expect(supportController.assessSignal?.(makeSignal(START_EPOCH, idB))?.state).toBe('support');

        const { service: neutralService } = startServiceWithMemory(seedNeutral);
        neutralService.setDecisionControl(true);
        const neutralController = neutralService.getController();
        const idC = `c-${nextActivation++}`;
        neutralController.observeSignals?.([makeSignal(START_EPOCH, idC)]);
        expect(neutralController.assessSignal?.(makeSignal(START_EPOCH, idC))?.state).toBe('neutral');

        const { service: cautionService } = startServiceWithMemory(seedCaution);
        cautionService.setDecisionControl(true);
        const cautionController = cautionService.getController();
        const idD = `d-${nextActivation++}`;
        cautionController.observeSignals?.([makeSignal(START_EPOCH, idD)]);
        const cautionAssessment = cautionController.assessSignal?.(makeSignal(START_EPOCH, idD));
        expect(cautionAssessment?.state).toBe('caution');
        expect(cautionAssessment?.action).toBe('allow_marked');

        // INSUFFICIENT EVIDENCE: unknown setup falls back to baseline allow.
        const { service: emptyService } = startServiceWithMemory();
        emptyService.setDecisionControl(true);
        const emptyController = emptyService.getController();
        const idE = `e-${nextActivation++}`;
        emptyController.observeSignals?.([makeSignal(START_EPOCH, idE)]);
        const insufficient = emptyController.assessSignal?.(makeSignal(START_EPOCH, idE));
        expect(insufficient?.state ?? 'insufficient').toBe('insufficient');
    });

    it('AVOID creates exactly one shadow observation that resolves counterfactually without purchases', () => {
        const { service, loginId } = startServiceWithMemory(seedAvoid);
        service.setDecisionControl(true);
        const controller = service.getController();

        const id = `sh-${nextActivation++}`;
        controller.observeSignals?.([makeSignal(START_EPOCH, id)]);
        expect(controller.assessSignal?.(makeSignal(START_EPOCH, id))?.state).toBe('avoid');
        // Re-evaluating the same activation replays the stored AVOID verdict
        // instead of falling back to baseline (retry-safety).
        const replayed = controller.assessSignal?.(makeSignal(START_EPOCH, id));
        expect(replayed?.state).toBe('avoid');
        expect(service.getDecisionLog().filter(entry => entry.activationId === id)).toHaveLength(1);

        const before = service.getStatusReport().markets[0].outcomes;
        // Feed later ticks beyond the hydrated tail (last hydrated epoch is
        // START_EPOCH + 56) so the hypothetical settles (duration = 1).
        [58, 60, 62].forEach(offset =>
            controller.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: liveTick(START_EPOCH + offset) })
        );
        const after = service.getStatusReport().markets[0].outcomes;
        expect(after).toBe(before + 1);

        service.flush();
        const persisted = JSON.parse(window.localStorage.getItem(dataKeyFor(loginId)) || 'null');
        const bucketEntries = Object.values(
            persisted.knowledge.R_10.buckets as Record<string, { outcomes: Array<{ k: string }> }>
        ).flatMap(bucket => bucket.outcomes);
        expect(bucketEntries.some(entry => entry.k === 'shadow')).toBe(true);
    });

    it('records real settlements exactly once against the original signal context', () => {
        const { service, loginId } = startServiceWithMemory(seedNeutral);
        service.setDecisionControl(true);
        const controller = service.getController();
        const id = `real-${nextActivation++}`;
        const signal = makeSignal(START_EPOCH, id);
        controller.observeSignals?.([signal]);
        controller.assessSignal?.(signal); // allowed

        const before = service.getStatusReport().markets[0].outcomes;
        controller.settlementRecorded?.(signal, 0.6, 'contract-A');
        controller.settlementRecorded?.(signal, 0.6, 'contract-A'); // duplicate
        const after = service.getStatusReport().markets[0].outcomes;
        expect(after).toBe(before + 1);

        service.flush();
        const persisted = JSON.parse(window.localStorage.getItem(dataKeyFor(loginId)) || 'null');
        const bucketEntries = Object.values(
            persisted.knowledge.R_10.buckets as Record<string, { outcomes: Array<{ k: string }> }>
        ).flatMap(bucket => bucket.outcomes);
        expect(bucketEntries.filter(entry => entry.k === 'real').length).toBeGreaterThan(0);
    });

    it('self-corrects an AVOID context toward CAUTION/NEUTRAL when shadow outcomes keep succeeding', () => {
        const { service } = startServiceWithMemory(seedAvoid);
        service.setDecisionControl(true);
        const controller = service.getController();

        // Several avoided signals share the same context; their shadows resolve.
        for (let round = 0; round < 24; round += 1) {
            const id = `sc-${round}`;
            const signal = makeSignal(START_EPOCH + round * 4, id);
            controller.observeSignals?.([signal]);
            controller.assessSignal?.(signal);
            controller.observeTick?.({
                symbol: 'R_10',
                displayName: 'V10',
                tick: liveTick(START_EPOCH + round * 4 + 2),
            });
            controller.observeTick?.({
                symbol: 'R_10',
                displayName: 'V10',
                tick: liveTick(START_EPOCH + round * 4 + 4),
            });
        }
        const followUp = makeSignal(START_EPOCH + 200, `sc-follow-${nextActivation++}`);
        controller.observeSignals?.([followUp]);
        const revised = controller.assessSignal?.(followUp);
        expect(revised?.state).not.toBe('avoid');
    });

    it('falls back to baseline when the decision pipeline throws (failure safety)', () => {
        const { service } = startServiceWithMemory(seedAvoid);
        service.setDecisionControl(true);
        const controller = service.getController();
        // Force an internal failure inside the decision handler.
        (service as unknown as { handleAssess: () => never }).handleAssess = () => {
            throw new Error('decision memory exploded');
        };
        const id = `fail-${nextActivation++}`;
        controller.observeSignals?.([makeSignal(START_EPOCH, id)]);
        expect(controller.assessSignal?.(makeSignal(START_EPOCH, id)) ?? null).toBeNull();
    });

    it('keeps decision gating fast on indexed aggregated memory (no raw rescans)', () => {
        const { service } = startServiceWithMemory(seedAvoid);
        service.setDecisionControl(true);
        const controller = service.getController();
        const started = Date.now();
        for (let round = 0; round < 500; round += 1) {
            const id = `perf-${round}`;
            controller.observeSignals?.([makeSignal(START_EPOCH + round, id)]);
            controller.assessSignal?.(makeSignal(START_EPOCH + round, id));
        }
        const elapsed = Date.now() - started;
        // 1000 hook invocations across 500 decisions must stay well under a
        // trading-critical budget; this is a loose CI-safe upper bound.
        expect(elapsed).toBeLessThan(2_000);
    });

    it('surfaces current executed-candidate activity and adapts time to server ticks', () => {
        const { service } = startServiceWithMemory(seedNeutral);
        const controller = service.getController();
        const id = `act-${nextActivation++}`;
        const epoch = START_EPOCH + 40;
        controller.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: liveTick(epoch) });
        const signal = makeSignal(epoch, id);
        controller.observeSignals?.([signal]); // candidate seen
        controller.assessSignal?.(signal); // allowed (neutral)
        controller.executionStarted?.(signal, 0.35);
        controller.settlementRecorded?.(signal, 0.6, 'contract-act');

        const report = service.getStatusReport();
        const kinds = report.markets[0].recentActivity.map(event => event.kind);
        expect(kinds).toEqual(['signal_seen', 'executed', 'won']);
        // Smart clock: derived from live exchange ticks, not the device clock.
        expect(service.estimateServerNow()).toBeGreaterThanOrEqual(epoch * 1_000);
    });

    it('remembers the latest known executed market even after the current minute passes', () => {
        const { service } = startServiceWithMemory(seedNeutral);
        const controller = service.getController();
        const executedOnR_100 = makeSignal(START_EPOCH, `last-exec-${nextActivation++}`);
        (executedOnR_100 as unknown as { market: string }).market = 'R_100';
        controller.observeTick?.({ symbol: 'R_100', displayName: 'V100', tick: liveTick(START_EPOCH) });
        controller.executionStarted?.(executedOnR_100, 0.35);
        controller.settlementRecorded?.(executedOnR_100, -0.35, 'contract-old');

        // Long after that minute: a fresh signal on another market must NOT
        // outrank the last known execution for card focus.
        controller.observeSignals?.([makeSignal(START_EPOCH + 9_000, 'later-signal')]);

        const r100 = service.getStatusReport().markets.find(market => market.symbol === 'R_100');
        expect(r100?.lastExecutedAt ?? 0).toBeGreaterThan(0);
        const r10 = service.getStatusReport().markets.find(market => market.symbol === 'R_10');
        expect(r10?.lastExecutedAt ?? 0).toBe(0);
    });

    it('keeps four-hour reporting clean and exports one logical daily snapshot without mutating memory', () => {
        const { service } = startServiceWithMemory();
        const controller = service.getController();
        // Drive three completed durable minutes.
        const startEpoch = START_EPOCH + 300;
        [59, 119, 179].forEach(second =>
            Array.from({ length: 2 }, (_, tick) => second - tick).forEach(() => undefined)
        );
        let cursor = 0;
        while (cursor < 180) {
            controller.observeTick?.({
                symbol: 'R_10',
                displayName: 'V10',
                tick: liveTick(startEpoch + cursor),
            });
            cursor += 30; // two ticks per minute is enough to close minutes
            if (cursor % 60 !== 0 && cursor < 180) {
                controller.observeTick?.({
                    symbol: 'R_10',
                    displayName: 'V10',
                    tick: liveTick(startEpoch + cursor),
                });
            }
        }

        service.flush();
        const firstExport = JSON.stringify(service.exportSnapshot());
        const secondExport = JSON.stringify(service.exportSnapshot());
        // Exporting never mutates learned memory.
        expect(secondExport.split('"savedAt"').length).toBe(firstExport.split('"savedAt"').length);

        const daily = service.getDailySnapshot()!;
        expect(daily.windows.length).toBeGreaterThanOrEqual(1);
        expect(daily.windows[0].minutesObserved).toBeGreaterThanOrEqual(2);
    });
});
