import { INTELLIGENCE_SCHEMA_VERSION, INTELLIGENCE_STORAGE_PREFIX } from '../../intelligence/types';
import type { APDSignal, APDTick } from '../../types';
import { AdaptiveIntelligenceService } from '../service';

const knowledgeKeyFor = (loginId: string) =>
    `${INTELLIGENCE_STORAGE_PREFIX}_v${INTELLIGENCE_SCHEMA_VERSION}:${loginId}`;

const makeHistory = (count: number, startEpoch = 60_000): APDTick[] =>
    Array.from({ length: count }, (_, index) => ({
        epoch: startEpoch + index * 2,
        price: 1000 + (index % 7) * 0.1,
        digit: (index * 3) % 10,
    }));

const makeSignal = (epoch: number, activationId: string): APDSignal => ({
    id: activationId,
    activationId,
    sessionId: 'session-1',
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'pattern-1',
    patternVersion: 1,
    target: { targetId: 'over:4', kind: 'over', barrier: 4, label: 'Over 4' },
    trigger: 5,
    context: [5],
    confidence: 0.8,
    hitRate: 0.8,
    sampleSize: 120,
    allowedRounds: 1,
    tickIndex: 0,
    epoch,
    createdAt: Date.now(),
});

describe('Adaptive Market Intelligence lifecycle', () => {
    let nextEpoch: number;

    beforeEach(() => {
        window.localStorage.clear();
        nextEpoch = 200_000;
    });

    const liveTick = (): APDTick => {
        nextEpoch += 2;
        return { epoch: nextEpoch, price: 1000.9, digit: 9 };
    };

    const pump = async () => {
        await Promise.resolve();
        await new Promise(resolve => setTimeout(resolve, 320));
        await Promise.resolve();
    };

    it('does nothing while disabled — OFF truly means OFF', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        expect(service.isEnabled()).toBe(false);
        expect(controller.isEnabled?.()).toBe(false);
        controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick: liveTick() });
        controller.observeSignals?.([makeSignal(nextEpoch, 'a-1')]);
        const report = service.getStatusReport();
        expect(report.enabled).toBe(false);
        expect(report.status).toBe('disabled');
        expect(report.markets).toHaveLength(0);
    });

    it('collects per-market evidence, resolves outcomes without look-ahead, and reaches building_confidence', async () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        // A 4,000-tick Trade Settings window spans >60 one-minute candles,
        // which is what the feature engine needs before it trusts context.
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900001');

        const history = makeHistory(4_000);
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', history, 4_000);

        let settled = 0;
        for (let round = 0; round < 10; round += 1) {
            controller.observeSignals?.([makeSignal(nextEpoch, `a-${round}`)]);
            const settlement = liveTick();
            controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick: settlement });
            if (round > 0) settled += 1;
        }

        const report = service.getStatusReport();
        expect(report.status).toBe('building_confidence');
        expect(report.markets[0].observationCount).toBe(10);
        // Every signal resolves exactly once from the tick that follows its
        // entry — including the last one, whose entry epoch already exists.
        expect(report.markets[0].resolvedOutcomeCount).toBe(settled + 1);
        expect(report.markets[0].symbol).toBe('R_10');

        service.flush();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR900001'))).not.toBeNull();
    });

    it('assess stays neutral/null until evidence matures, so execution behaviour matches baseline', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900002');
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(4_000), 4_000);
        const assessment = controller.assessSignal?.(makeSignal(nextEpoch, 'a-early'));
        expect(assessment ?? null).toBeNull();
    });

    it('keeps stored learning when disabled and restores it on re-enable', async () => {
        const first = new AdaptiveIntelligenceService();
        const firstController = first.getController();
        first.setEnabled(true);
        firstController.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900003');
        firstController.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(4_000), 4_000);
        for (let round = 0; round < 10; round += 1) {
            firstController.observeSignals?.([makeSignal(nextEpoch, `b-${round}`)]);
            firstController.observeTick?.({
                symbol: 'R_10',
                displayName: 'Volatility 10 Index',
                tick: liveTick(),
            });
        }
        first.flush();
        expect(first.getStatusReport().markets[0].resolvedOutcomeCount).toBe(10);

        first.setEnabled(false);
        expect(window.localStorage.getItem(knowledgeKeyFor('CR900003'))).not.toBeNull();
        const disabledReport = first.getStatusReport();
        expect(disabledReport.status).toBe('disabled');

        const second = new AdaptiveIntelligenceService();
        second.setEnabled(true);
        const secondController = second.getController();
        secondController.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900003');
        secondController.hydrateMarket?.('R_10', 'Volatility 10 Index', [liveTick()], 4_000);
        const restoredReport = second.getStatusReport();
        expect(restoredReport.markets[0].resolvedOutcomeCount).toBeGreaterThan(0);
    });

    it('isolates learned data per user account', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR700001');
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(4_000), 4_000);
        for (let round = 0; round < 3; round += 1) {
            controller.observeSignals?.([makeSignal(nextEpoch, `c-${round}`)]);
            controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick: liveTick() });
        }
        service.flush();

        expect(window.localStorage.getItem(knowledgeKeyFor('CR700001'))).not.toBeNull();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR700002'))).toBeNull();

        // A different user logging in must never see or extend the first user's knowledge.
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR700002');
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', [liveTick()], 4_000);
        const isolatedReport = service.getStatusReport();
        expect(isolatedReport.markets[0].resolvedOutcomeCount).toBe(0);
        expect(isolatedReport.markets[0].observationCount).toBe(0);
    });

    it('clearing learned data wipes storage but leaves the toggle preference intact', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR600001');
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(4_000), 4_000);
        controller.observeSignals?.([makeSignal(nextEpoch, 'd-1')]);
        controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick: liveTick() });
        service.flush();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR600001'))).not.toBeNull();

        service.clearLearnedData();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR600001'))).toBeNull();
        expect(service.isEnabled()).toBe(true);
    });

    it('deduplicates settlements and records recent results for the panel', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR500001');
        const signal = makeSignal(nextEpoch, 'e-1');
        controller.executionStarted?.(signal, 0.35);
        controller.settlementRecorded?.(signal, 1.2, 'contract-1');
        controller.settlementRecorded?.(signal, 1.2, 'contract-1');
        const settlements = service.getRecentSettlements();
        expect(settlements).toHaveLength(1);
        expect(settlements[0]).toMatchObject({ profit: 1.2, win: true });
    });

    it('requests mid-session hydration once per market through the governor and keeps collecting live ticks', async () => {
        // An empty result (e.g. rate-limit response shaped as no data) must not
        // trigger duplicate requests, and live collection continues regardless.
        const hydrator = jest.fn().mockResolvedValue([]);
        const service = new AdaptiveIntelligenceService({ hydrator });
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR400001');
        controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick: liveTick() });
        await pump();
        expect(hydrator).toHaveBeenCalledTimes(1);
        controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick: liveTick() });
        expect(service.getStatusReport().markets[0].tickCount).toBe(2);
    });
});
