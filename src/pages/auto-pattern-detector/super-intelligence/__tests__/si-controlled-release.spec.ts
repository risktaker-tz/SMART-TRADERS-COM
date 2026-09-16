import type { APDTick } from '../../types';
import { CLOSED_SUPER_INTELLIGENCE_RELEASE, type SuperIntelligenceReleaseAccess } from '../release-policy';
import { SuperIntelligenceService } from '../service';

const RESEARCH_ONLY_ACCESS: SuperIntelligenceReleaseAccess = {
    sandboxAllowed: true,
    researchAllowed: true,
    influenceAllowed: false,
    reason: 'available',
};

const makeStream = () => {
    const listeners = new Map<string, Set<(tick: APDTick) => void>>();
    let subscribeCalls = 0;
    return {
        get activeSubscriptions(): number {
            return listeners.size;
        },
        get totalSubscribeCalls(): number {
            return subscribeCalls;
        },
        deliver(symbol: string, tick: APDTick): void {
            listeners.get(symbol)?.forEach(listener => listener(tick));
        },
        subscribe(symbol: string, listener: (tick: APDTick) => void): void {
            const existing = listeners.get(symbol);
            if (existing) {
                existing.add(listener);
                return;
            }
            listeners.set(symbol, new Set([listener]));
            subscribeCalls += 1;
        },
        unsubscribe(symbol: string, listener: (tick: APDTick) => void): void {
            const existing = listeners.get(symbol);
            existing?.delete(listener);
            if (!existing?.size) listeners.delete(symbol);
        },
    };
};

describe('Super Intelligence controlled release', () => {
    beforeEach(() => window.localStorage.clear());

    it('starts fail-closed and cannot attach runtime work before cohort access resolves', async () => {
        const stream = makeStream();
        const service = new SuperIntelligenceService({ marketStream: stream, releaseControlled: true });
        service.setEnabled(true);
        service.setLearning(true);
        service.setResearch(true);
        service.setDecisionInfluence(true);

        service.setAuthenticatedUser('DOT1');
        service.syncScope(['R_10'], new Set());
        await service.getController().sessionStarted?.({ historySize: 1_000, duration: 1 }, 'DOT1', 'blocked-run');

        expect(service.getStatusReport()).toMatchObject({
            enabled: false,
            learning: false,
            research: false,
            decisionInfluence: false,
        });
        expect(service.getController().isEnabled?.()).toBe(false);
        expect(service.getController().canInfluence?.()).toBe(false);
        expect(stream.activeSubscriptions).toBe(0);
        expect(workerCount(service)).toBe(0);
    });

    it('admits research without influence, shares one feed per market, and rolls back cleanly', () => {
        const stream = makeStream();
        const quoteVirtualContract = jest.fn();
        const service = new SuperIntelligenceService({
            marketStream: stream,
            quoteVirtualContract,
            releaseControlled: true,
        });
        service.setEnabled(true);
        service.setLearning(true);
        service.setResearch(true);
        service.setDecisionInfluence(true);
        service.setAutoPromotion(true);
        service.setReleaseAccess(RESEARCH_ONLY_ACCESS);
        service.setAuthenticatedUser('DOT1');

        const symbols = Array.from({ length: 20 }, (_, index) => `R_${index + 1}`);
        service.syncScope(symbols, new Set());
        service.syncScope(symbols, new Set());

        expect(service.getStatusReport()).toMatchObject({
            enabled: true,
            learning: true,
            research: true,
            decisionInfluence: false,
            autoPromotion: false,
        });
        expect(service.getController().canInfluence?.()).toBe(false);
        expect(stream.activeSubscriptions).toBe(20);
        expect(stream.totalSubscribeCalls).toBe(20);

        for (let sequence = 0; sequence < 1_200; sequence += 1) {
            symbols.forEach((symbol, marketIndex) => {
                stream.deliver(symbol, {
                    epoch: 10_000 + sequence,
                    price: 1_000 + marketIndex / 100,
                    digit: (sequence + marketIndex) % 10,
                });
            });
        }

        expect(workerCount(service)).toBe(20);
        expect(stream.activeSubscriptions).toBe(20);
        expect(stream.totalSubscribeCalls).toBe(20);
        expect(quoteVirtualContract).not.toHaveBeenCalled();

        service.setReleaseAccess({ ...CLOSED_SUPER_INTELLIGENCE_RELEASE });
        expect(service.getController().isEnabled?.()).toBe(false);
        expect(service.getController().canInfluence?.()).toBe(false);
        expect(stream.activeSubscriptions).toBe(0);
        expect(workerCount(service)).toBe(0);
    });

    it('remembers APD stream ownership while closed and never opens a duplicate feed after admission', () => {
        const stream = makeStream();
        const service = new SuperIntelligenceService({ marketStream: stream, releaseControlled: true });
        service.setEnabled(true);
        service.setLearning(true);

        service.getController().marketStreamReady?.('R_10');
        service.setReleaseAccess(RESEARCH_ONLY_ACCESS);
        service.syncScope(['R_10'], new Set());

        expect(stream.activeSubscriptions).toBe(0);
        expect(stream.totalSubscribeCalls).toBe(0);
        expect(workerCount(service)).toBe(1);
    });
});

const workerCount = (service: SuperIntelligenceService): number =>
    (service as unknown as { workers: Map<string, unknown> }).workers.size;
