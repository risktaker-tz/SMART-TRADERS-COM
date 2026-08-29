import { SandboxPolicyPortfolio } from '../sandbox/policy-portfolio';

const input = (overrides: Partial<Parameters<SandboxPolicyPortfolio['select']>[0]> = {}) => ({
    strategyId: 'strategy-a',
    role: 'challenger' as const,
    virtualEquity: 100,
    maxRisk: 2,
    minStake: 0.35,
    ...overrides,
});

describe('Super Intelligence independent money-management portfolio', () => {
    it('keeps the APD champion on fixed risk while challengers explore independently', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const champion = portfolio.select(input({ role: 'champion', strategyId: 'apd-original' }));
        const challenger = portfolio.select(input());

        expect(champion).toMatchObject({ kind: 'fixed-risk', strategyId: 'apd-original' });
        expect(champion.decision).toMatchObject({ allowed: true, stake: 2 });
        expect(challenger.kind).toBe('percentage-equity');
        expect(challenger.policyId).not.toBe(champion.policyId);
    });

    it('uses current virtual equity for percentage policy sizing on every selection', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const first = portfolio.select(input({ virtualEquity: 100, maxRisk: 10 }));
        expect(first).toMatchObject({ kind: 'percentage-equity' });
        expect(first.decision.stake).toBe(1.25);
        portfolio.settle(first.policyId, false, -1.25);

        const snapshot = portfolio.snapshot();
        snapshot.records
            .filter(record => record.strategyId === 'strategy-a' && record.kind !== 'percentage-equity')
            .forEach(record => {
                record.performance.trades = 4;
                record.performance.losses = 4;
                record.performance.pnl = -0.8;
                record.performance.maxDrawdown = 0.8;
            });
        const restored = new SandboxPolicyPortfolio(100, snapshot);
        const next = restored.select(input({ virtualEquity: 80, maxRisk: 10 }));
        expect(next.kind).toBe('percentage-equity');
        expect(next.decision.stake).toBe(1);
    });

    it('never lets a policy exceed the capital steward risk budget', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const selection = portfolio.select(input({ role: 'champion', maxRisk: 0.7 }));
        expect(selection.decision).toMatchObject({ allowed: true, desiredStake: 2, stake: 0.7 });

        const blocked = portfolio.select(input({ role: 'champion', maxRisk: 0.34 }));
        expect(blocked.decision).toMatchObject({ allowed: false, stake: 0, reason: 'insufficient-budget' });
    });

    it('keeps policy state and evidence isolated by strategy identity', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const first = portfolio.select(input({ strategyId: 'strategy-a' }));
        const second = portfolio.select(input({ strategyId: 'strategy-b' }));
        portfolio.settle(first.policyId, false, -first.decision.stake);
        portfolio.settle(second.policyId, true, 1);

        const records = portfolio.snapshot().records;
        expect(records.find(record => record.policyId === first.policyId)?.performance).toMatchObject({
            trades: 1,
            wins: 0,
            losses: 1,
        });
        expect(records.find(record => record.policyId === second.policyId)?.performance).toMatchObject({
            trades: 1,
            wins: 1,
            losses: 0,
        });
    });

    it('performs bounded deterministic exploration before favoring proven policy evidence', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const observed: string[] = [];
        for (let index = 0; index < 24; index += 1) {
            const selection = portfolio.select(input());
            observed.push(selection.kind);
            const profitable = selection.kind === 'compound-win';
            portfolio.settle(selection.policyId, profitable, profitable ? 1 : -0.2);
        }

        expect(new Set(observed)).toEqual(
            new Set([
                'percentage-equity',
                'add-after-loss',
                'martingale-from-base',
                'compound-win',
                'compound-loss',
                'compound-recovery-reset',
            ])
        );
        const selectedAfterExploration = portfolio.select(input());
        expect(selectedAfterExploration.kind).toBe('compound-win');
    });

    it('resets recovery and stake state on a new capital cycle without erasing evidence', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const selected = portfolio.select(input());
        portfolio.settle(selected.policyId, false, -selected.decision.stake);
        const evidenceBefore = portfolio.snapshot().records.find(record => record.policyId === selected.policyId)!;
        expect(evidenceBefore.performance.trades).toBe(1);

        portfolio.startNewCapitalCycle(200);
        const evidenceAfter = portfolio.snapshot().records.find(record => record.policyId === selected.policyId)!;
        expect(evidenceAfter.performance).toEqual(evidenceBefore.performance);
        expect(evidenceAfter.state).toMatchObject({
            baseStake: 4,
            currentStake: 4,
            consecutiveLosses: 0,
            cycleNumber: 1,
            inRecovery: false,
        });
    });

    it('restores only valid bounded policy records', () => {
        const portfolio = new SandboxPolicyPortfolio(100);
        const selected = portfolio.select(input());
        portfolio.settle(selected.policyId, true, 1);
        const snapshot = portfolio.snapshot();
        snapshot.records.push({
            ...snapshot.records[0],
            policyId: 'corrupt',
            state: { ...snapshot.records[0].state, policyId: 'another-policy' },
        });

        const restored = new SandboxPolicyPortfolio(100, snapshot).snapshot();
        expect(restored.records.some(record => record.policyId === selected.policyId)).toBe(true);
        expect(restored.records.some(record => record.policyId === 'corrupt')).toBe(false);
    });
});
