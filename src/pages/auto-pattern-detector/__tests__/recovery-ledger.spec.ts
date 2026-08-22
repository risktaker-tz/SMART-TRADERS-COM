jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { DEFAULT_APD_CONFIG } from '../configuration';
import { APDRecoveryLedgerStore, calculateSystematicRecoveryStake, makeRecoveryKey } from '../engine/recovery-ledger';

describe('APD prediction-specific recovery', () => {
    it('isolates recovery by market, prediction, and resolved barrier', () => {
        const store = new APDRecoveryLedgerStore();
        const prediction = DEFAULT_APD_CONFIG.predictions.find(target => target.id === 'over:3')!;
        const target = { targetId: 'over:3', kind: 'over' as const, barrier: 3, label: 'Over 3' };
        const loss = store.recordSettlement('R_100', target, prediction, DEFAULT_APD_CONFIG, -0.35, 1_000);
        expect(loss.activated).toBe(true);
        expect(loss.ledger.active).toBe(true);
        expect(loss.nextStake).toBe(0.7);
        expect(store.get(makeRecoveryKey('1HZ10V', target))).toBeNull();
    });

    it('hard-resets the next stake to base after the exact ledger recovers', () => {
        const store = new APDRecoveryLedgerStore();
        const prediction = DEFAULT_APD_CONFIG.predictions.find(target => target.id === 'over:3')!;
        const target = { targetId: 'over:3', kind: 'over' as const, barrier: 3, label: 'Over 3' };
        store.recordSettlement('R_100', target, prediction, DEFAULT_APD_CONFIG, -0.35, 1_000);
        const recovery = store.recordSettlement('R_100', target, prediction, DEFAULT_APD_CONFIG, 0.7, 1_000);
        expect(recovery.completed).toBe(true);
        expect(recovery.ledger.active).toBe(false);
        expect(recovery.ledger.session.currentStake).toBe(0.35);
    });

    it('does not activate recovery before the configured loss count is reached', () => {
        const store = new APDRecoveryLedgerStore();
        const config = JSON.parse(JSON.stringify(DEFAULT_APD_CONFIG));
        const prediction = config.predictions.find((target: { id: string }) => target.id === 'over:3')!;
        prediction.moneyManagement.activationCount = 2;
        const target = { targetId: 'over:3', kind: 'over' as const, barrier: 3, label: 'Over 3' };

        const firstLoss = store.recordSettlement('R_100', target, prediction, config, -0.35, 1_000);
        const secondLoss = store.recordSettlement('R_100', target, prediction, config, -0.35, 1_000);

        expect(firstLoss.activated).toBe(false);
        expect(firstLoss.ledger.active).toBe(false);
        expect(secondLoss.activated).toBe(true);
        expect(secondLoss.ledger.active).toBe(true);
    });

    it('uses the fresh signal money-management configuration for systematic recovery', () => {
        const source = DEFAULT_APD_CONFIG.predictions.find(target => target.id === 'under:7')!;
        const addPrediction = {
            ...source,
            moneyManagement: { ...source.moneyManagement, type: 'add' as const, parameter: 0.4 },
        };
        const percentagePrediction = {
            ...source,
            moneyManagement: { ...source.moneyManagement, type: 'percentage' as const, parameter: 10 },
        };

        expect(calculateSystematicRecoveryStake(DEFAULT_APD_CONFIG, addPrediction, 100, 1, -0.35)).toBe(0.75);
        expect(calculateSystematicRecoveryStake(DEFAULT_APD_CONFIG, percentagePrediction, 100, 1, -0.35)).toBe(10);
    });
});
