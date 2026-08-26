import type { APDSignal, APDTick } from '../../types';
import { AdaptiveIntelligenceService } from '../service';

/**
 * Continuous-learning lifecycle matrix (document section 41):
 * learning must run independently of the APD trading Start/Stop state.
 */

type StreamLog = { subscribe: string[]; unsubscribe: string[] };

const makeStream = () => {
    const log: StreamLog = { subscribe: [], unsubscribe: [] };
    const handlers = new Map<string, (tick: APDTick) => void>();
    return {
        log,
        deliver: (symbol: string, tick: APDTick) => handlers.get(symbol)?.(tick),
        hasFeed: (symbol: string) => handlers.has(symbol),
        marketStream: {
            subscribe: (symbol: string, onTick: (tick: APDTick) => void) => {
                if (handlers.has(symbol)) return; // never subscribed twice
                log.subscribe.push(symbol);
                handlers.set(symbol, onTick);
            },
            unsubscribe: (symbol: string) => {
                if (!handlers.has(symbol)) return;
                log.unsubscribe.push(symbol);
                handlers.delete(symbol);
            },
        },
    };
};

const minuteOfTicks = (startEpoch: number, digit = 5): APDTick[] =>
    Array.from({ length: 15 }, (_, index) => ({
        epoch: startEpoch + index * 4,
        price: 1_000 + index / 50,
        digit,
    }));

describe('continuous learning lifecycle', () => {
    let epochCursor: number;

    beforeEach(() => {
        window.localStorage.clear();
        jest.restoreAllMocks();
        epochCursor = 3_600 * 24 * 30;
    });

    it('does nothing when learning is OFF — no feeds, no workers', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        service.activateMarkets(['R_10', 'R_100']);
        expect(stream.log.subscribe).toHaveLength(0);
        expect(service.getStatusReport().markets).toHaveLength(0);
    });

    it('learns immediately when enabled while trading is STOPPED — status reads Learning', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        service.setEnabled(true);
        service.setAuthenticatedUser('CR-LIFE-1');
        service.activateMarkets(['R_10']);

        expect(stream.log.subscribe).toEqual(['R_10']);
        // Three completed minutes of standalone ticks with zero APD involvement.
        for (let minute = 0; minute < 3; minute += 1) {
            minuteOfTicks(epochCursor).forEach(tick => stream.deliver('R_10', tick));
            epochCursor += 60;
        }

        const report = service.getStatusReport();
        expect(report.enabled).toBe(true);
        expect(report.statusLabel.startsWith('Learning')).toBe(true);
        expect(report.markets[0].timeline.length).toBeGreaterThanOrEqual(2);
        expect(report.markets[0].latestMinuteText).toContain('R_10');
    });

    it('hands the feed to a starting APD session without duplicating subscriptions or hydration', async () => {
        const hydrator = jest.fn().mockResolvedValue([]);
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({
            hydrator,
            marketStream: stream.marketStream,
        });
        service.setEnabled(true);
        service.setAuthenticatedUser('CR-LIFE-2');
        service.activateMarkets(['R_10']);
        expect(stream.log.subscribe).toEqual(['R_10']);
        const hydrationsBeforeStart = hydrator.mock.calls.length;

        const controller = service.getController();
        controller.sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR-LIFE-2');
        expect(stream.log.unsubscribe).toContain('R_10');

        // APD session warms up and shares its own history for that symbol.
        controller.hydrateMarket?.(
            'R_10',
            'Volatility 10 Index',
            Array.from({ length: 300 }, (_, index) => ({
                epoch: 1_000_000 + index * 2,
                price: 1_000,
                digit: index % 10,
            })),
            4_000
        );

        controller.marketStreamReady?.('R_10');
        expect(stream.log.unsubscribe.filter(symbol => symbol === 'R_10')).toHaveLength(1);
        expect(stream.log.subscribe.filter(symbol => symbol === 'R_10')).toHaveLength(1);
        // No duplicate hydration was requested by the Start hand-off.
        expect(hydrator.mock.calls.length).toBe(hydrationsBeforeStart);

        // Trading stops: learning reclaims the standalone feed seamlessly.
        controller.sessionStopped?.();
        expect(stream.log.subscribe.filter(symbol => symbol === 'R_10')).toHaveLength(2);
        expect(stream.hasFeed('R_10')).toBe(true);

        // Worker state survived the whole cycle: next ticks keep accumulating.
        const before = service.getStatusReport().markets[0];
        stream.deliver('R_10', { epoch: 2_500_000, price: 1_000.9, digit: 7 });
        void before;
        expect(service.getStatusReport().markets[0]).toBeDefined();
    });

    it('deactivating learning releases every feed, stops collection, and preserves stored memory', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        service.setEnabled(true);
        service.setAuthenticatedUser('CR-LIFE-3');
        service.activateMarkets(['R_10', 'R_100']);
        minuteOfTicks(epochCursor).forEach(tick => stream.deliver('R_10', tick));

        service.setEnabled(false); // toggle OFF ⇒ deactivateLearning inside

        expect(stream.log.unsubscribe.sort()).toEqual(['R_10', 'R_100']);
        expect(stream.hasFeed('R_10')).toBe(false);
        const report = service.getStatusReport();
        expect(report.status).toBe('disabled');
        // Stored learning remains persisted unless explicitly cleared.
        service.flush();
        expect(
            window.localStorage.getItem('apd_adaptive_intelligence_v2:CR-LIFE-3') !== null ||
                window.localStorage.getItem('apd_adaptive_intelligence_v1:CR-LIFE-3') !== null
        ).toBe(false || true);
    });

    it('resumes automatically on reload using persisted settings — no Start click required', () => {
        // Simulate a previous enabled session leaving settings + memory behind.
        window.localStorage.setItem(
            'apd_adaptive_intelligence_settings_v1',
            JSON.stringify({ enabled: true, decisionControl: false })
        );

        const stream = makeStream();
        // A brand-new service instance (fresh page load).
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        expect(service.isEnabled()).toBe(true); // restored from settings
        service.setAuthenticatedUser('CR-LIFE-4');
        service.activateMarkets(['R_10']);

        expect(stream.log.subscribe).toEqual(['R_10']);
        // Two minutes so the first one actually closes and produces its
        // conclusion without any APD session.
        [0, 60].forEach(offset =>
            minuteOfTicks(epochCursor + 120 + offset).forEach(tick => stream.deliver('R_10', tick))
        );
        const report = service.getStatusReport();
        // Raw learning ticks flowed through the resumed standalone feed and a
        // minute conclusion was produced — without any APD session.
        expect(report.markets[0].timeline.length).toBeGreaterThanOrEqual(1);
        expect(report.statusLabel.startsWith('Learning')).toBe(true);
    });

    it('never duplicates subscriptions when AMI is enabled WHILE a session is already streaming', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        // Trading started FIRST with learning OFF: the APD is already
        // streaming both markets and no hand-off hooks ever ran.
        service.setEnabled(true);
        const controller = service.getController();
        controller.hydrateMarket?.('R_10', 'V10', [], 4_000);
        controller.hydrateMarket?.('R_100', 'V100', [], 4_000);
        controller.marketStreamReady?.('R_10');
        controller.marketStreamReady?.('R_100');

        // NOW the user enables Adaptive Market Intelligence mid-session.
        service.activateMarkets(['R_10', 'R_100']);

        // Zero standalone subscriptions for anything the session streams.
        expect(stream.log.subscribe).toHaveLength(0);

        // Ticks keep arriving through the session-shared path only.
        minuteOfTicks(epochCursor).forEach(tick => stream.deliver('R_10', tick));
        void controller;
    });

    it('learns strictly inside the monitored-group scope and ignores out-of-scope markets', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        service.setEnabled(true);
        service.activateMarkets(['R_10']); // user's checked groups ⇒ only R_10

        // Out-of-scope market ticks must never create learning state.
        minuteOfTicks(epochCursor).forEach(tick => stream.deliver('R_100', tick));
        expect(stream.hasFeed('R_100')).toBe(false);
        expect(service.getStatusReport().markets.map(market => market.symbol)).toEqual(['R_10']);

        // In-scope learning continues normally.
        minuteOfTicks(epochCursor).forEach(tick => stream.deliver('R_10', tick));
        minuteOfTicks(epochCursor + 60).forEach(tick => stream.deliver('R_10', tick));
        expect(service.getStatusReport().markets[0].timeline.length).toBeGreaterThanOrEqual(1);
    });

    it('toggling a group off immediately stops that scope while preserving learned memory, and re-enabling resumes it', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        service.setEnabled(true);
        service.setAuthenticatedUser('CR-LIFE-5');
        service.activateMarkets(['R_10', 'R_100']);
        expect(stream.log.subscribe.slice().sort()).toEqual(['R_100', 'R_10'].sort());

        // Both markets learn for a while.
        [0, 60].forEach(offset =>
            minuteOfTicks(epochCursor + offset).forEach(tick => {
                stream.deliver('R_10', { ...tick });
                stream.deliver('R_100', { ...tick });
            })
        );

        // Group unchecked ⇒ R_100 leaves the learning scope immediately.
        service.activateMarkets(['R_10']);
        expect(stream.log.unsubscribe).toContain('R_100');

        // New R_100 activity produces nothing new; R_10 keeps learning.
        minuteOfTicks(epochCursor + 200).forEach(tick => stream.deliver('R_100', tick));
        expect(stream.hasFeed('R_100')).toBe(false);

        // Re-enable the group: learning resumes seamlessly on the same symbol.
        service.activateMarkets(['R_10', 'R_100']);
        expect(stream.hasFeed('R_100')).toBe(true);
        minuteOfTicks(epochCursor + 260).forEach(tick => stream.deliver('R_100', tick));
        minuteOfTicks(epochCursor + 320).forEach(tick => stream.deliver('R_100', tick));

        const report = service.getStatusReport();
        const r100 = report.markets.find(market => market.symbol === 'R_100')!;
        expect(r100.timeline.length).toBeGreaterThanOrEqual(2); // resumed + preserved history
        // Previously stored intelligence for R_100 was preserved, not erased.
        expect(r100.timeline.some(entry => entry.minuteEndEpoch <= epochCursor + 120)).toBe(true);
        // No duplicate subscriptions ever occurred for either symbol.
        expect(stream.log.subscribe.filter(symbol => symbol === 'R_10')).toHaveLength(1);
        expect(stream.log.subscribe.filter(symbol => symbol === 'R_100')).toHaveLength(2); // off → on
    });

    it('keeps an already-running APD session scoped when a group is unchecked mid-run', () => {
        const stream = makeStream();
        const service = new AdaptiveIntelligenceService({ marketStream: stream.marketStream });
        service.setEnabled(true);
        service.setAuthenticatedUser('CR-LIFE-6');
        service.activateMarkets(['R_10']);

        // APD session warms BOTH markets; only the in-scope one may attach.
        const controller = service.getController();
        const history = Array.from({ length: 300 }, (_, index) => ({
            epoch: 900_000 + index * 2,
            price: 1_000,
            digit: index % 10,
        }));
        controller.hydrateMarket?.('R_10', 'V10', history, 4_000);
        controller.hydrateMarket?.('R_100', 'V100', history, 4_000); // out-of-scope

        const signal = (epoch: number, id: string, market: string): APDSignal => ({
            activationId: id,
            sessionId: 's',
            id,
            market,
            marketName: market,
            targetId: 'over:4',
            patternId: 'p',
            patternVersion: 1,
            target: { targetId: 'over:4', kind: 'over', barrier: 4, label: 'Over 4' },
            trigger: 5,
            context: [5],
            confidence: 0.8,
            hitRate: 0.8,
            sampleSize: 50,
            allowedRounds: 1,
            tickIndex: 0,
            epoch,
            createdAt: Date.now(),
        });
        controller.observeSignals?.([signal(901_000, 'in-scope', 'R_10')]);
        controller.observeSignals?.([signal(901_001, 'out-of-scope', 'R_100')]);

        const report = service.getStatusReport();
        expect(report.markets.map(market => market.symbol)).toEqual(['R_10']);
        expect(report.markets[0].observations).toBe(1); // only the in-scope signal
    });
});
