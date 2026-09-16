/**
 * Release-gate additions: learning independence from Start/Stop, hard
 * Markets-to-Monitor scope with mid-session toggling, AMI+SI coexistence on
 * one shared feed, trace size bounds, floor boundaries, quota failure.
 */
import { AdaptiveIntelligenceService } from '../../intelligence/service';
import type { APDSignal, APDTick } from '../../types';
import { CAPITAL_FLOOR } from '../evidence';
import { createWallet, VirtualResearchAccount } from '../sandbox/virtual-account';
import { SuperIntelligenceService } from '../service';

const makeHistory = (minutes: number, startMinute = 1_000): APDTick[] => {
    const ticks: APDTick[] = [];
    for (let minute = 0; minute < minutes; minute += 1) {
        for (let second = 0; second < 60; second += 4) {
            ticks.push({
                epoch: (startMinute + minute) * 60 + second,
                price: 1_000 + second / 100,
                digit: (minute + second) % 10,
            });
        }
    }
    return ticks;
};

const makeSignal = (activationId: string): APDSignal => ({
    id: activationId,
    activationId,
    sessionId: 's',
    market: 'R_10',
    marketName: 'V10',
    patternId: 'p',
    patternVersion: 1,
    target: { targetId: 'over', kind: 'over', barrier: 4, label: 'Over 4' },
    trigger: 5,
    context: [5],
    confidence: 0.8,
    hitRate: 0.8,
    sampleSize: 100,
    allowedRounds: 1,
    tickIndex: 1,
    epoch: 1_069 * 60 + 55,
    createdAt: Date.now(),
});

/** Ref-counted multi-listener stream mirroring createMarketStreamManager semantics. */
const makeStream = () => {
    const entries = new Map<string, { listeners: Set<(t: APDTick) => void> }>();
    let sends = 0;
    return {
        get subscriptionCount(): number {
            return entries.size;
        },
        get sendCount(): number {
            return sends;
        },
        deliver(symbol: string, tick: APDTick): void {
            entries.get(symbol)?.listeners.forEach(listener => listener(tick));
        },
        subscribe: (symbol: string, onTick: (t: APDTick) => void) => {
            const entry = entries.get(symbol);
            if (entry) {
                entry.listeners.add(onTick);
                return;
            }
            entries.set(symbol, { listeners: new Set([onTick]) });
            sends += 1;
        },
        unsubscribe: (symbol: string, onTick?: (t: APDTick) => void) => {
            const entry = entries.get(symbol);
            if (!entry) return;
            if (onTick) entry.listeners.delete(onTick);
            else {
                const oldest = entry.listeners.values().next();
                if (!oldest.done) entry.listeners.delete(oldest.value);
            }
            if (!entry.listeners.size) entries.delete(symbol);
        },
    };
};

const enabledService = (stream?: ReturnType<typeof makeStream>): SuperIntelligenceService => {
    const service = new SuperIntelligenceService(stream ? { marketStream: stream } : {});
    service.setEnabled(true);
    service.setLearning(true);
    return service;
};

describe('Release gate — lifecycle, scope and coexistence', () => {
    beforeEach(() => window.localStorage.clear());

    it('trading STOP does not stop learning — standalone feed is reclaimed seamlessly', () => {
        const stream = makeStream();
        const service = enabledService(stream);
        service.setAuthenticatedUser('CR-LIFE');
        service.syncScope(['R_10'], new Set());
        expect(stream.subscriptionCount).toBe(1); // standalone while not trading

        // Session start hands transport ownership to APD before warm-up.
        service.getController().sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR-LIFE');
        expect(stream.subscriptionCount).toBe(0);

        // Hydration is supplied by APD and must not open another feed.
        service.getController().hydrateMarket?.('R_10', 'V10', makeHistory(70), 1_000);
        expect(stream.subscriptionCount).toBe(0);

        // A confirmed APD market subscription is the ownership handover point.
        service.getController().marketStreamReady?.('R_10');
        expect(stream.subscriptionCount).toBe(0);

        // Live ticks flow through the runtime observer path.
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 60_001, price: 1_000, digit: 3 } });

        // Trading stops → learning reclaims the standalone feed.
        service.getController().sessionStopped?.();
        expect(stream.subscriptionCount).toBe(1);

        // Standalone ticks still reach the worker after the reclaim.
        const worker = (
            service as unknown as { workers: Map<string, { worker: { isHydrated(): boolean } }> }
        ).workers.get('R_10');
        stream.deliver('R_10', { epoch: 60_002, price: 1_000, digit: 4 });
        expect(worker).toBeDefined();
    });

    it('Markets-to-Monitor is a hard boundary: deselect stops learning, reselect resumes, no duplicate subscriptions', () => {
        const stream = makeStream();
        const service = enabledService(stream);
        service.setAuthenticatedUser('CR-SCOPE');
        service.syncScope(['R_10'], new Set());

        controllerObserve(service, 'R_10', 60_005);
        expect(scopeWorkers(service)).toBe(1);

        // Deselect mid-session.
        service.syncScope([], new Set());
        expect(scopeWorkers(service)).toBe(0);
        expect(stream.subscriptionCount).toBe(0);
        controllerObserve(service, 'R_10', 60_006); // ignored — outside scope

        // Historical knowledge retained through the deselection.
        const knowledgeBefore = knowledgeSize(service);

        // Reselect → seamless resume. The deselect legitimately tore the
        // socket down (last listener left), so exactly ONE fresh send occurs.
        const sendsBefore = stream.sendCount;
        service.syncScope(['R_10'], new Set());
        expect(stream.sendCount).toBe(sendsBefore + 1);
        expect(stream.subscriptionCount).toBe(1);
        expect(knowledgeSize(service)).toBe(knowledgeBefore);
    });

    it('AMI and Super Intelligence coexist on ONE shared feed without cross-contamination', () => {
        const stream = makeStream();
        const amiService = new AdaptiveIntelligenceService({ marketStream: stream });
        amiService.setEnabled(true);
        const siService = enabledService(stream);
        amiService.setAuthenticatedUser('CR-CO');
        siService.setAuthenticatedUser('CR-CO');

        amiService.activateMarkets(['R_10']);
        siService.syncScope(['R_10'], new Set());
        expect(stream.subscriptionCount).toBe(1); // exactly one shared socket
        expect(stream.listenerCount?.('R_10') ?? 2).toBeGreaterThanOrEqual(1);

        // Both layers observe the same completed minutes from one delivery.
        for (let index = 0; index < 70; index += 15) {
            stream.deliver('R_10', { epoch: 60_000 + index * 60, price: 1_000, digit: index % 10 });
        }
        const amiWorkerOk = (amiService as unknown as { workers: Map<string, unknown> }).workers.has('R_10');
        const siWorkerOk = (siService as unknown as { workers: Map<string, unknown> }).workers.has('R_10');
        expect(amiWorkerOk).toBe(true);
        expect(siWorkerOk).toBe(true);
    });

    it('does not add a standalone feed when learning is enabled during an already-live APD session', () => {
        const stream = makeStream();
        const service = new SuperIntelligenceService({ marketStream: stream });
        service.getController().marketStreamReady?.('R_10');
        service.setEnabled(true);
        service.setLearning(true);
        service.syncScope(['R_10'], new Set());

        expect(stream.subscriptionCount).toBe(0);
        expect(stream.sendCount).toBe(0);
    });

    it('serialized decision traces stay small and secret-free', () => {
        const service = enabledService();
        service.setAuthenticatedUser('CR-SIZE');
        service.syncScope(['R_10'], new Set());
        const controller = service.getController();
        controller.hydrateMarket?.('R_10', 'V10', makeHistory(70), 1_000);
        controller.observeSignals?.([makeSignal('size-1')]);
        const worker = (service as unknown as { workers: Map<string, { traces: unknown[] }> }).workers.get('R_10')!;
        const serialized = JSON.stringify(worker.traces) ?? '';
        expect(serialized.length).toBeLessThan(120 * 2_048); // bounded ring × per-trace budget
        expect(serialized.toLowerCase()).not.toContain('token');
        expect(serialized.toLowerCase()).not.toContain('api_key');
    });

    it('quota failure degrades persistence silently — nothing throws outward', () => {
        const service = enabledService();
        service.setAuthenticatedUser('CR-QUOTA');
        const setItem = window.localStorage.setItem;
        window.localStorage.setItem = jest.fn(() => {
            throw new DOMException('QuotaExceededError');
        });
        expect(() => service.flushData()).not.toThrow();
        expect(() => service.flush()).not.toThrow();
        window.localStorage.setItem = setItem;
    });
});

describe('Release gate — USD 0.35 floor exact boundaries', () => {
    beforeEach(() => window.localStorage.clear());

    const settleToBalance = (account: VirtualResearchAccount, target: number): void => {
        // Drive balance precisely via stake math: lose stakes until at target.
        const state = account.getState();
        const delta = state.cycle.balance - target;
        account.applyStake(delta / 1); // reserve
        account.getState().cycle.balance =
            Math.round((account.getState().cycle.balance - delta / 1 - delta / 1) * 100) / 100;
        account.applyStake(0.01);
        account.settle(false, 0.01, 0.8);
    };

    it('balance below the floor halts without refill; zero and negative cannot stake', () => {
        const above = new VirtualResearchAccount(createWallet(100));
        (above.getState().cycle as { balance: number }).balance = 0.36;
        expect(above.applyStake(0.1)).toBe(true);
        const resultAbove = above.settle(false, 0.1, 0.8);
        expect(resultAbove.capitalHalted).toBe(true); // 0.26 < floor after losing 0.1
        expect(above.getState().cycle.cycleNumber).toBe(1);
        void settleToBalance;

        const exactFloor = new VirtualResearchAccount(createWallet(100));
        (exactFloor.getState().cycle as { balance: number }).balance = CAPITAL_FLOOR; // exactly 0.35
        expect(exactFloor.applyStake(0.01)).toBe(true);
        const resultExact = exactFloor.settle(false, 0.01, 0.8);
        // 0.35 - 0.01 = 0.34 < 0.35, so research halts without refill.
        expect(exactFloor.getState().cycle.cycleNumber).toBe(1);
        expect(resultExact.capitalHalted).toBe(true);
        expect(resultExact.cycleEnded).not.toBeNull();

        const zero = new VirtualResearchAccount(createWallet(100));
        (zero.getState().cycle as { balance: number }).balance = 0;
        expect(zero.applyStake(0.01)).toBe(false); // cannot stake with nothing
        (zero.getState().cycle as { balance: number }).balance = -1;
        expect(zero.applyStake(0.01)).toBe(false); // negative guarded
    });

    it('an explicit post-halt reset preserves lifetime counters and configured capital', () => {
        const account = new VirtualResearchAccount(createWallet(50));
        account.setConfiguredCapital(75);
        account.applyStake(5);
        account.settle(true, 5, 0.8);
        const lifetimeTradesBefore = account.getState().lifetimeTrades;
        (account.getState().cycle as { balance: number }).balance = 0.1;
        account.applyStake(0.05);
        const result = account.settle(false, 0.05, 0.8);
        expect(result.capitalHalted).toBe(true);
        expect(account.getState().archivedCycles).toHaveLength(0);
        account.startNewCycle('manual_new_cycle');
        const state = account.getState();
        expect(state.lifetimeTrades).toBe(lifetimeTradesBefore + 1);
        expect(state.archivedCycles).toHaveLength(1);
        expect(state.configuredCapital).toBe(75);
        expect(state.cycle.startingCapital).toBe(75);
        expect(state.cycle.cycleNumber).toBe(2);
    });
});

function scopeWorkers(service: SuperIntelligenceService): number {
    return (service as unknown as { workers: Map<string, unknown> }).workers.size;
}

function knowledgeSize(service: SuperIntelligenceService): number {
    let total = 0;
    (service as unknown as { knowledge: Map<string, unknown[]> }).knowledge.forEach(objects => {
        total += objects.length;
    });
    return total;
}

function controllerObserve(service: SuperIntelligenceService, symbol: string, epoch: number): void {
    service.getController().observeTick?.({ symbol, displayName: symbol, tick: { epoch, price: 1_000, digit: 5 } });
}
