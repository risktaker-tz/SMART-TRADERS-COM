import type { APDSignal, APDTick } from '../../types';
import { AdaptiveIntelligenceService } from '../service';
import { INTELLIGENCE_SCHEMA_VERSION, INTELLIGENCE_STORAGE_PREFIX } from '../types';

const knowledgeKeyFor = (loginId: string) =>
    `${INTELLIGENCE_STORAGE_PREFIX}_v${INTELLIGENCE_SCHEMA_VERSION}:${loginId}`;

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
    beforeEach(() => {
        window.localStorage.clear();
    });

    const liveTicks = (startEpoch: number, count: number): APDTick[] =>
        Array.from({ length: count }, (_, index) => ({
            epoch: startEpoch + index * 2,
            price: 1_000.9,
            digit: 9,
        }));

    it('does nothing while disabled — the feature is operationally invisible', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        expect(service.isEnabled()).toBe(false);
        controller.sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR900001');
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(5), 1_000);
        controller.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: liveTicks(200_000, 3)[0] });
        const report = service.getStatusReport();
        expect(report.enabled).toBe(false);
        expect(report.status).toBe('disabled');
        expect(report.markets).toHaveLength(0);
    });

    it('produces one per-market minute conclusion per completed minute while ON', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900002');

        // Hydrated worker: resumed minute is partial by rule, next ones durable.
        controller.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(70, 3_000), 4_000);
        const startEpoch = (3_000 + 70) * 60;
        // Cross two minute boundaries.
        liveTicks(startEpoch + 58, 6).forEach(tick =>
            controller.observeTick?.({ symbol: 'R_10', displayName: 'Volatility 10 Index', tick })
        );

        const report = service.getStatusReport();
        expect(report.markets).toHaveLength(1);
        expect(report.markets[0].timeline.length).toBeGreaterThanOrEqual(1);
        expect(report.markets[0].latestMinuteText).toContain('Volatility 10 Index');
        expect(report.markets[0].latestMinuteText).toContain('recorded for learning');
    });

    it('keeps stored learning when disabled and restores it on re-enable', () => {
        const first = new AdaptiveIntelligenceService();
        const firstController = first.getController();
        first.setEnabled(true);
        firstController.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900003');
        firstController.hydrateMarket?.('R_10', 'Volatility 10 Index', makeHistory(70, 3_100), 4_000);
        const startEpoch = (3_100 + 70) * 60;
        liveTicks(startEpoch + 58, 6).forEach(tick =>
            firstController.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick })
        );
        first.flush();

        first.setEnabled(false);
        expect(window.localStorage.getItem(knowledgeKeyFor('CR900003'))).not.toBeNull();

        const second = new AdaptiveIntelligenceService();
        second.setEnabled(true);
        const secondController = second.getController();
        secondController.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR900003');
        secondController.hydrateMarket?.('R_10', 'Volatility 10 Index', [liveTicks(500_000, 1)[0]], 4_000);
        const restoredReport = second.getStatusReport();
        expect(restoredReport.markets[0].timeline.length).toBeGreaterThanOrEqual(1);
    });

    it('isolates learned data per user account', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR700001');
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70, 3_200), 4_000);
        const startEpoch = (3_200 + 70) * 60;
        liveTicks(startEpoch + 58, 6).forEach(tick =>
            controller.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick })
        );
        service.flush();

        expect(window.localStorage.getItem(knowledgeKeyFor('CR700001'))).not.toBeNull();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR700002'))).toBeNull();

        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR700002');
        // A fresh market for the new account starts from zero evidence.
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70, 3_200), 4_000);
        const switchedEpoch = (3_200 + 70) * 60;
        liveTicks(switchedEpoch + 58, 6).forEach(tick =>
            controller.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick })
        );
        const isolatedReport = service.getStatusReport();
        expect(isolatedReport.markets[0].observations).toBe(0);
        expect(isolatedReport.markets[0].outcomes).toBe(0);
        // The second user's timeline is their own — never the first user's.
        expect(isolatedReport.markets[0].timeline.every(entry => entry.minuteEndEpoch >= switchedEpoch)).toBe(true);
    });

    it('clearing learned data wipes storage but keeps the toggle preference', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR600001');
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70, 3_300), 4_000);
        const startEpoch = (3_300 + 70) * 60;
        liveTicks(startEpoch + 58, 6).forEach(tick =>
            controller.observeTick?.({ symbol: 'R_10', displayName: 'V10', tick })
        );
        service.flush();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR600001'))).not.toBeNull();

        service.clearLearnedData();
        expect(window.localStorage.getItem(knowledgeKeyFor('CR600001'))).toBeNull();
        expect(service.isEnabled()).toBe(true);
    });

    it('deduplicates settlements idempotently', () => {
        const service = new AdaptiveIntelligenceService();
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR500001');
        const signal = makeSignal(100, 'e-1');
        controller.executionStarted?.(signal, 0.35);
        controller.settlementRecorded?.(signal, 1.2, 'contract-1');
        controller.settlementRecorded?.(signal, 1.2, 'contract-1');
        expect(controller.assessSignal?.(makeSignal(101, 'e-2')) ?? null).toBeNull();
    });

    it('requests mid-session hydration once per market through the governor', async () => {
        const hydrator = jest.fn().mockResolvedValue([]);
        const service = new AdaptiveIntelligenceService({ hydrator });
        const controller = service.getController();
        service.setEnabled(true);
        controller.sessionStarted?.({ historySize: 4_000, duration: 1 }, 'CR400001');
        controller.observeTick?.({
            symbol: 'R_10',
            displayName: 'V10',
            tick: { epoch: 400_000 + 17, price: 1_000, digit: 3 },
        });
        await Promise.resolve();
        await new Promise(resolve => setTimeout(resolve, 320));
        expect(hydrator).toHaveBeenCalledTimes(1);
    });
});
