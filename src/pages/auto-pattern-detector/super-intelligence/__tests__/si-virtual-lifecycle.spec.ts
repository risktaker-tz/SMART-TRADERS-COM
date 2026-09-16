import type { APDSignal, APDTick } from '../../types';
import type { VirtualProposalResult } from '../../virtual-proposal';
import type { StrategyCandidateRecord } from '../models';
import { SuperIntelligenceService, type SuperIntelligenceServiceDependencies } from '../service';
import { type SuperArmResolution, SuperMarketWorker } from '../specialists';

const history = (): APDTick[] => [
    { epoch: 100, price: 1_000.01, digit: 1 },
    { epoch: 101, price: 1_000.02, digit: 2 },
];

const signal = (activationId: string, overrides: Partial<APDSignal> = {}): APDSignal => ({
    id: activationId,
    activationId,
    sessionId: 'run-1',
    market: 'R_10',
    marketName: 'Volatility 10 Index',
    patternId: 'pattern-1',
    patternVersion: 1,
    target: { targetId: 'over-4', kind: 'over', barrier: 4, label: 'Over 4' },
    trigger: 7,
    context: [2, 7],
    confidence: 0.8,
    hitRate: 0.75,
    sampleSize: 100,
    allowedRounds: 1,
    tickIndex: 10,
    epoch: 101,
    createdAt: 1_000,
    ...overrides,
});

const quote = (proposalId: string, overrides: Partial<VirtualProposalResult> = {}): VirtualProposalResult => ({
    schemaVersion: 2,
    proposalId,
    symbol: 'R_10',
    kind: 'over',
    contractType: 'DIGITOVER',
    barrier: 4,
    durationTicks: 1,
    requestedStake: 2,
    currency: 'USD',
    askPrice: 2,
    payout: 3.8,
    netWin: 1.8,
    payoutRate: 0.9,
    breakEvenWinRate: 2 / 3.8,
    spot: 1_000.02,
    spotTime: 101,
    dateStart: 101,
    receivedAt: 1_001,
    ...overrides,
});

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
    });
    return { promise, resolve, reject };
};

const flushPromises = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
};

const makeService = async (
    quoteVirtualContract: NonNullable<SuperIntelligenceServiceDependencies['quoteVirtualContract']>
) => {
    const service = new SuperIntelligenceService({ quoteVirtualContract });
    service.setEnabled(true);
    service.setLearning(true);
    service.setResearch(true);
    service.setAuthenticatedUser('CR-LIFECYCLE');
    service.syncScope(['R_10'], new Set());
    await service.getController().sessionStarted?.({ historySize: 1_000, duration: 1 }, 'CR-LIFECYCLE', 'run-1');
    service.getController().hydrateMarket?.('R_10', 'Volatility 10 Index', history(), 1_000);
    return service;
};

describe('Super Intelligence atomic virtual lifecycle', () => {
    const services: SuperIntelligenceService[] = [];

    beforeEach(() => window.localStorage.clear());

    afterEach(() => {
        services.splice(0).forEach(service => service.setEnabled(false));
    });

    it('settles from accepted post-activation tick sequences with correct contract semantics', () => {
        const resolutions: SuperArmResolution[] = [];
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000, {
            onOutcomesResolved: items => resolutions.push(...items),
        });
        worker.hydrate(history());
        expect(
            worker.trackArm({
                activationId: 'over-arm',
                kind: 'over',
                barrier: 4,
                durationTicks: 2,
                contextKey: 'ctx',
                setupKey: 'setup',
            })
        ).toBe(true);

        expect(worker.ingestTick({ epoch: 102, price: 1_000.09, digit: 9 })).toBe(true);
        expect(worker.ingestTick({ epoch: 102, price: 1_000.09, digit: 9 })).toBe(false);
        expect(resolutions).toHaveLength(0);
        expect(worker.ingestTick({ epoch: 103, price: 1_000.08, digit: 8 })).toBe(true);

        expect(resolutions).toHaveLength(1);
        expect(resolutions[0]).toMatchObject({
            activationId: 'over-arm',
            win: true,
            resolvedAtSequence: 2,
            streamGeneration: 1,
        });
    });

    it('does not replay historical ticks into an already-hydrated market worker', () => {
        const worker = new SuperMarketWorker('R_10', 'V10', 1_000);
        worker.hydrate(history());
        const firstSampleSize = worker.digitDistribution().sampleSize;

        worker.hydrate(history());

        expect(worker.digitDistribution().sampleSize).toBe(firstSampleSize);
        expect(worker.getStreamCursor().streamGeneration).toBe(1);
    });

    it('activates only after an authoritative quote and settles once', async () => {
        const pendingQuote = deferred<VirtualProposalResult>();
        const service = await makeService(() => pendingQuote.promise);
        services.push(service);
        service.getController().observeSignals?.([signal('quoted-arm')]);

        expect(service.getTransparencyReport().ledger).toHaveLength(0);
        expect(service.getTransparencyReport().capital).toMatchObject({
            cashCents: 10_000,
            reservedCents: 0,
            equityCents: 10_000,
        });
        pendingQuote.resolve(quote('proposal-1'));
        await flushPromises();
        expect(service.getTransparencyReport().capital).toMatchObject({
            cashCents: 9_800,
            reservedCents: 200,
            equityCents: 10_000,
        });
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.09, digit: 9 } });

        const ledger = service.getTransparencyReport().ledger;
        expect(ledger).toHaveLength(1);
        expect(ledger[0]).toMatchObject({ symbol: 'R_10', kind: 'over', win: true });
        expect(ledger[0].quote?.proposalId).toBe('proposal-1');
        expect(ledger[0].balanceAfter).toBe(101.8);
        expect(service.getTransparencyReport().capital).toMatchObject({
            cashCents: 10_180,
            reservedCents: 0,
            equityCents: 10_180,
            realizedPnlCents: 180,
        });
    });

    it('assigns candidate strategies an independent MM policy and records exact policy evidence', async () => {
        const pendingQuote = deferred<VirtualProposalResult>();
        const service = await makeService(() => pendingQuote.promise);
        services.push(service);
        const privateService = service as unknown as {
            workers: Map<string, SuperMarketWorker>;
            openSandboxArm: (
                worker: SuperMarketWorker,
                source: APDSignal,
                barrier: number,
                baseline: 'candidate',
                hypothesisId: string
            ) => void;
        };
        privateService.openSandboxArm(
            privateService.workers.get('R_10')!,
            signal('candidate-policy'),
            4,
            'candidate',
            'hypothesis-independent'
        );
        pendingQuote.resolve(
            quote('proposal-candidate', {
                requestedStake: 1.25,
                askPrice: 1.25,
                payout: 2.25,
                netWin: 1,
                payoutRate: 0.8,
                breakEvenWinRate: 1.25 / 2.25,
            })
        );
        await flushPromises();
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.09, digit: 9 } });

        const ledger = service.getTransparencyReport().ledger;
        expect(ledger).toHaveLength(1);
        expect(ledger[0]).toMatchObject({
            strategyId: 'hypothesis-independent',
            policyKind: 'percentage-equity',
            pnl: 1,
        });
        const policy = service
            .getTransparencyReport()
            .policyPortfolio.records.find(record => record.policyId === ledger[0].policyId);
        expect(policy).toMatchObject({
            strategyId: 'hypothesis-independent',
            kind: 'percentage-equity',
            performance: { trades: 1, wins: 1, losses: 0, pnl: 1 },
        });
        const report = service.getTransparencyReport();
        expect(report.economicEvidence.strategies).toContainEqual(
            expect.objectContaining({
                strategyId: 'hypothesis-independent',
                samples: 1,
                normalizedReturn: 0.8,
            })
        );
        expect(report.economicEvidence.policies).toContainEqual(
            expect.objectContaining({
                policyId: ledger[0].policyId,
                samples: 1,
                exactCost: 1.25,
                exactPayoutCredited: 2.25,
                realizedPnl: 1,
            })
        );
    });

    it('credits exact sandbox outcomes only to the strategy candidate that generated the arm', async () => {
        const service = await makeService(async () => quote('unused'));
        services.push(service);
        const candidate = (id: string): StrategyCandidateRecord => ({
            id,
            loginId: 'CR-test',
            symbol: 'R_10',
            kind: 'over',
            origin: 'innovation',
            proposedSubject: 4,
            policyVariant: 'sandbox',
            hypothesisIds: [],
            virtualTrades: 0,
            virtualWins: 0,
            virtualReturn: 0,
            virtualPeakReturn: 0,
            maxDrawdown: 0,
            status: 'candidate',
            createdAt: 1,
            updatedAt: 1,
            explanation: 'test candidate',
        });
        const exact = candidate('strategy-exact');
        const sameMarketNeighbor = candidate('strategy-neighbor');
        const privateService = service as unknown as {
            strategyCandidates: StrategyCandidateRecord[];
            creditExactStrategyCandidate: (strategyId: string, won: boolean, exactPnl: number) => void;
        };
        privateService.strategyCandidates = [exact, sameMarketNeighbor];

        privateService.creditExactStrategyCandidate(exact.id, true, 0.8);
        privateService.creditExactStrategyCandidate(exact.id, false, -1);

        expect(exact).toMatchObject({
            virtualTrades: 2,
            virtualWins: 1,
            virtualReturn: -0.2,
            virtualPeakReturn: 0.8,
            maxDrawdown: 1,
        });
        expect(sameMarketNeighbor).toMatchObject({
            virtualTrades: 0,
            virtualWins: 0,
            virtualReturn: 0,
            maxDrawdown: 0,
        });
    });

    it('rejects a quote when a newer tick arrived before activation and refunds once', async () => {
        const pendingQuote = deferred<VirtualProposalResult>();
        const service = await makeService(() => pendingQuote.promise);
        services.push(service);
        const balanceBefore = service.getTransparencyReport().wallet.cycle.balance;
        service.getController().observeSignals?.([signal('expired-arm')]);
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.03, digit: 3 } });

        pendingQuote.resolve(quote('proposal-expired'));
        await flushPromises();
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 103, price: 1_000.09, digit: 9 } });

        expect(service.getTransparencyReport().ledger).toHaveLength(0);
        expect(service.getTransparencyReport().wallet.cycle.balance).toBe(balanceBefore);
    });

    it('invalidates delayed quotes on stop and does not revive the old run', async () => {
        const pendingQuote = deferred<VirtualProposalResult>();
        const service = await makeService(() => pendingQuote.promise);
        services.push(service);
        const balanceBefore = service.getTransparencyReport().wallet.cycle.balance;
        service.getController().observeSignals?.([signal('stopped-arm')]);
        service.getController().sessionStopped?.();

        pendingQuote.resolve(quote('proposal-after-stop'));
        await flushPromises();
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.09, digit: 9 } });

        expect(service.getTransparencyReport().ledger).toHaveLength(0);
        expect(service.getTransparencyReport().wallet.cycle.balance).toBe(balanceBefore);
    });

    it('lets only the latest signal per market and contract family activate', async () => {
        const quotes = [deferred<VirtualProposalResult>(), deferred<VirtualProposalResult>()];
        let request = 0;
        const service = await makeService(() => quotes[request++].promise);
        services.push(service);
        service.getController().observeSignals?.([signal('old-arm')]);
        service
            .getController()
            .observeSignals?.([signal('new-arm', { tickIndex: 11, epoch: 102, createdAt: 1_001, patternVersion: 2 })]);

        quotes[0].resolve(quote('proposal-old'));
        quotes[1].resolve(quote('proposal-new'));
        await flushPromises();
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.09, digit: 9 } });

        const ledger = service.getTransparencyReport().ledger;
        expect(ledger).toHaveLength(1);
        expect(ledger[0].quote?.proposalId).toBe('proposal-new');
    });

    it('settles an already-active virtual contract even when a newer signal is detected', async () => {
        const quotes = [deferred<VirtualProposalResult>(), deferred<VirtualProposalResult>()];
        let request = 0;
        const service = await makeService(() => quotes[request++].promise);
        services.push(service);
        service.getController().observeSignals?.([signal('active-old')]);
        quotes[0].resolve(quote('proposal-active-old'));
        await flushPromises();

        service
            .getController()
            .observeSignals?.([
                signal('pending-new', { tickIndex: 11, epoch: 102, createdAt: 1_001, patternVersion: 2 }),
            ]);
        service
            .getController()
            .observeTick?.({ symbol: 'R_10', displayName: 'V10', tick: { epoch: 102, price: 1_000.09, digit: 9 } });

        const ledger = service.getTransparencyReport().ledger;
        expect(ledger).toHaveLength(1);
        expect(ledger[0].quote?.proposalId).toBe('proposal-active-old');
    });
});
