import { SandboxEconomicEvaluator, type SandboxEconomicObservation } from '../sandbox/economic-evaluator';

const observation = (overrides: Partial<SandboxEconomicObservation> = {}): SandboxEconomicObservation => ({
    experimentId: 'experiment-1',
    role: 'challenger',
    strategyId: 'strategy-a',
    policyId: 'policy-a',
    estimatedWinProbability: 0.6,
    askPrice: 2,
    payout: 3.8,
    won: true,
    observedAt: 1_000,
    ...overrides,
});

describe('Super Intelligence exact economic self-evaluation', () => {
    it('rejects a high-win-rate strategy when proposal economics still lose money', () => {
        const evaluator = new SandboxEconomicEvaluator();
        for (let index = 0; index < 9; index += 1) {
            evaluator.record(
                observation({
                    experimentId: `high-hit-${index}`,
                    estimatedWinProbability: 0.9,
                    askPrice: 10,
                    payout: 10.5,
                    won: true,
                })
            );
        }
        evaluator.record(
            observation({
                experimentId: 'high-hit-loss',
                estimatedWinProbability: 0.9,
                askPrice: 10,
                payout: 10.5,
                won: false,
            })
        );

        const strategy = evaluator.snapshot().strategies[0];
        expect(strategy).toMatchObject({ samples: 10, wins: 9, losses: 1, positiveExpectedValueSamples: 0 });
        expect(strategy.normalizedReturn).toBeLessThan(0);
        expect(strategy.expectedReturn).toBeLessThan(0);
    });

    it('keeps normalized strategy evidence separate from exact-currency policy evidence', () => {
        const evaluator = new SandboxEconomicEvaluator();
        evaluator.record(observation({ askPrice: 2, payout: 3.8, won: true }));
        evaluator.record(
            observation({
                experimentId: 'experiment-2',
                policyId: 'policy-b',
                askPrice: 1,
                payout: 1.9,
                won: true,
            })
        );

        const snapshot = evaluator.snapshot();
        expect(snapshot.strategies).toHaveLength(1);
        expect(snapshot.strategies[0]).toMatchObject({ samples: 2, normalizedReturn: 1.8 });
        expect(snapshot.policies).toHaveLength(2);
        expect(snapshot.policies.find(item => item.policyId === 'policy-a')).toMatchObject({
            exactCost: 2,
            exactPayoutCredited: 3.8,
            realizedPnl: 1.8,
        });
    });

    it('produces identical paired uplift regardless of settlement order', () => {
        const champion = observation({
            role: 'champion',
            strategyId: 'apd',
            policyId: 'fixed',
            askPrice: 2,
            payout: 3.8,
            won: false,
        });
        const challenger = observation({
            role: 'challenger',
            strategyId: 'candidate',
            policyId: 'compound',
            askPrice: 1,
            payout: 1.9,
            won: true,
        });
        const first = new SandboxEconomicEvaluator();
        first.record(champion);
        first.record(challenger);
        const second = new SandboxEconomicEvaluator();
        second.record(challenger);
        second.record(champion);

        expect(first.snapshot().strategies.find(item => item.strategyId === 'candidate')).toMatchObject({
            pairedSamples: 1,
            upliftVsChampion: 1.9,
            regretVsChampion: 0,
        });
        expect(second.snapshot()).toEqual(first.snapshot());
    });

    it('records regret when a challenger underperforms the paired APD champion', () => {
        const evaluator = new SandboxEconomicEvaluator();
        evaluator.record(observation({ role: 'champion', strategyId: 'apd', policyId: 'fixed', won: true }));
        evaluator.record(observation({ strategyId: 'candidate', policyId: 'challenger', won: false }));

        expect(evaluator.snapshot().strategies.find(item => item.strategyId === 'candidate')).toMatchObject({
            pairedSamples: 1,
            upliftVsChampion: -1.9,
            regretVsChampion: 1.9,
        });
    });

    it('rejects malformed observations without producing evidence', () => {
        const evaluator = new SandboxEconomicEvaluator();
        expect(evaluator.record(observation({ askPrice: 0 }))).toBe(false);
        expect(evaluator.record(observation({ payout: 1 }))).toBe(false);
        expect(evaluator.record(observation({ estimatedWinProbability: 2 }))).toBe(false);
        expect(evaluator.snapshot()).toEqual({ strategies: [], policies: [] });
    });

    it('persists settled evidence but never pending pair state', () => {
        const evaluator = new SandboxEconomicEvaluator();
        evaluator.record(observation({ role: 'champion', strategyId: 'apd', policyId: 'fixed' }));
        const restored = new SandboxEconomicEvaluator(evaluator.snapshot());
        restored.record(observation({ strategyId: 'candidate', policyId: 'challenger', won: false }));

        expect(restored.snapshot().strategies.find(item => item.strategyId === 'candidate')).toMatchObject({
            pairedSamples: 0,
            upliftVsChampion: 0,
        });
    });
});
