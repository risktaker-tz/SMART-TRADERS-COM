jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { DEFAULT_APD_CONFIG } from '../configuration';
import { APDRecoveryLedgerStore, makeRecoveryKey } from '../engine/recovery-ledger';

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
});
