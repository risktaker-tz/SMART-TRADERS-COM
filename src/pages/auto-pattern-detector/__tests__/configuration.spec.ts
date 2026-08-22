jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import {
    DEFAULT_APD_CONFIG,
    evaluatePrediction,
    getEnabledPredictions,
    mergeAPDConfig,
    resolveRankedDigit,
    validateAPDConfig,
} from '../configuration';

describe('APD configuration', () => {
    it('starts with the required targets and leaves even and odd disabled', () => {
        expect(getEnabledPredictions(DEFAULT_APD_CONFIG).map(target => target.id)).toEqual([
            'over:1',
            'over:2',
            'over:3',
            'under:8',
            'under:7',
            'under:6',
            'differs:least_1',
        ]);
        expect(DEFAULT_APD_CONFIG.predictions.find(target => target.id === 'even')?.enabled).toBe(false);
        expect(DEFAULT_APD_CONFIG.predictions.find(target => target.id === 'odd')?.enabled).toBe(false);
        expect(DEFAULT_APD_CONFIG.dryRun).toBe(false);
        expect(DEFAULT_APD_CONFIG.maximumImmediateRecoveryAttempts).toBe(1);
    });

    it('migrates older saved settings to one immediate recovery attempt', () => {
        const migrated = mergeAPDConfig({ recoveryMode: 'immediate' });
        expect(migrated.maximumImmediateRecoveryAttempts).toBe(1);
    });

    it('rejects a configuration with no enabled prediction', () => {
        const config = {
            ...DEFAULT_APD_CONFIG,
            predictions: DEFAULT_APD_CONFIG.predictions.map(target => ({ ...target, enabled: false })),
        };
        expect(validateAPDConfig(config)).toContain('Enable at least one prediction before starting APD.');
    });

    it('resolves ranked digits deterministically with digit order as the tie breaker', () => {
        const counts = [1, 1, 5, 5, 3, 3, 3, 2, 2, 2];
        expect(resolveRankedDigit(counts, 'least_1')).toBe(0);
        expect(resolveRankedDigit(counts, 'least_2')).toBe(1);
        expect(resolveRankedDigit(counts, 'most_1')).toBe(2);
        expect(resolveRankedDigit(counts, 'most_2')).toBe(3);
    });

    it('evaluates every supported prediction with exact digit semantics', () => {
        expect(evaluatePrediction({ targetId: 'over:3', kind: 'over', barrier: 3, label: 'Over 3' }, 4)).toBe(true);
        expect(evaluatePrediction({ targetId: 'under:7', kind: 'under', barrier: 7, label: 'Under 7' }, 7)).toBe(false);
        expect(
            evaluatePrediction({ targetId: 'differs:least_1', kind: 'differs', barrier: 4, label: 'Differs 4' }, 4)
        ).toBe(false);
        expect(evaluatePrediction({ targetId: 'even', kind: 'even', label: 'Even' }, 0)).toBe(true);
        expect(evaluatePrediction({ targetId: 'odd', kind: 'odd', label: 'Odd' }, 9)).toBe(true);
    });
});
