import { SuperIntelligenceService } from '../../super-intelligence/service';
import { DigitTrendEngine } from '../engine';
import { DIGIT_TREND_POLICY_V1 } from '../policy';
import type { DigitTrendTrainingRecord } from '../training';
import {
    clearDigitTrendTraining,
    DIGIT_TREND_TRAINING_STORAGE_PREFIX,
    loadDigitTrendTraining,
    saveDigitTrendTrainingRecord,
} from '../training-storage';

const makeRecord = (symbol: string, completedAt = 21_000): DigitTrendTrainingRecord => {
    const ticks = Array.from({ length: DIGIT_TREND_POLICY_V1.analysisWindow }, (_, index) => ({
        epoch: 20_000 - DIGIT_TREND_POLICY_V1.analysisWindow + 1 + index,
        price: 100 + index / 1_000,
        digit: index % 10,
    }));
    return {
        schemaVersion: 1,
        symbol,
        displayName: symbol,
        policyVersion: DIGIT_TREND_POLICY_V1.version,
        status: 'complete',
        mature: true,
        requestedTicks: 20_000,
        sampleSize: 20_000,
        firstEpoch: 1,
        lastEpoch: 20_000,
        fetchedAt: 900,
        completedAt,
        invalidRows: 0,
        duplicateRows: 0,
        digitCounts: Array(10).fill(2_000),
        integrityFingerprint: 'fnv1a-1234abcd',
        snapshot: new DigitTrendEngine({ historySize: 20_000 }).seed(ticks),
        failureReason: null,
    };
};

const malformedRecords = (): Array<[string, DigitTrendTrainingRecord]> => {
    const valid = makeRecord('R_10');
    return [
        ['status/maturity mismatch', { ...valid, mature: false }],
        ['requested/sample count mismatch', { ...valid, sampleSize: 20_001 }],
        ['timestamp order mismatch', { ...valid, completedAt: valid.fetchedAt - 1 }],
        ['unsupported policy version', { ...valid, policyVersion: 'unknown-policy' }],
        ['invalid digit counts', { ...valid, digitCounts: [...valid.digitCounts.slice(0, 9), -1] }],
        ['digit count sum mismatch', { ...valid, digitCounts: Array(10).fill(1) }],
        ['invalid fingerprint', { ...valid, integrityFingerprint: 'fingerprint-R_10' }],
        ['invalid snapshot shape', { ...valid, snapshot: { ...valid.snapshot!, parity: null } as never }],
    ];
};

describe('Digit Trend training storage', () => {
    beforeEach(() => localStorage.clear());

    it('isolates compact records by authenticated login ID', () => {
        expect(saveDigitTrendTrainingRecord('VRTC100', makeRecord('R_10'))).toBe(true);
        expect(saveDigitTrendTrainingRecord('VRTC200', makeRecord('R_25'))).toBe(true);

        expect(Object.keys(loadDigitTrendTraining('VRTC100')?.records ?? {})).toEqual(['R_10']);
        expect(Object.keys(loadDigitTrendTraining('VRTC200')?.records ?? {})).toEqual(['R_25']);
        expect(localStorage.getItem(`${DIGIT_TREND_TRAINING_STORAGE_PREFIX}:VRTC100`)).not.toContain('"ticks"');
        expect(localStorage.getItem(`${DIGIT_TREND_TRAINING_STORAGE_PREFIX}:VRTC100`)).not.toContain('"price"');
    });

    it('rejects malformed or cross-user files without leaking records', () => {
        localStorage.setItem(
            `${DIGIT_TREND_TRAINING_STORAGE_PREFIX}:VRTC100`,
            JSON.stringify({ schemaVersion: 1, loginId: 'VRTC200', records: { R_10: makeRecord('R_10') } })
        );

        expect(loadDigitTrendTraining('VRTC100')).toBeNull();
    });

    it.each(malformedRecords())('rejects a record with %s', (_label, record) => {
        expect(saveDigitTrendTrainingRecord('VRTC100', record)).toBe(false);
        expect(loadDigitTrendTraining('VRTC100')).toBeNull();
    });

    it('rejects failed records without a failure reason and accepts consistent failed records', () => {
        const failed = {
            ...makeRecord('R_10'),
            status: 'failed' as const,
            mature: false,
            failureReason: 'History request failed.',
        };

        expect(saveDigitTrendTrainingRecord('VRTC100', { ...failed, failureReason: null })).toBe(false);
        expect(saveDigitTrendTrainingRecord('VRTC100', failed)).toBe(true);
    });

    it('returns false when durable storage fails', () => {
        const storage = {
            getItem: jest.fn(() => null),
            setItem: jest.fn(() => {
                throw new Error('quota exceeded');
            }),
        };

        expect(saveDigitTrendTrainingRecord('VRTC100', makeRecord('R_10'), storage)).toBe(false);
    });

    it('clears only the selected user training memory', () => {
        saveDigitTrendTrainingRecord('VRTC100', makeRecord('R_10'));
        saveDigitTrendTrainingRecord('VRTC200', makeRecord('R_25'));

        clearDigitTrendTraining('VRTC100');

        expect(loadDigitTrendTraining('VRTC100')).toBeNull();
        expect(loadDigitTrendTraining('VRTC200')).not.toBeNull();
    });

    it('gives Super Intelligence only mature compact training and clears it with knowledge reset', () => {
        const service = new SuperIntelligenceService();
        service.setAuthenticatedUser('VRTC100');
        service.recordDigitTrendTraining(makeRecord('R_10'));
        service.recordDigitTrendTraining({ ...makeRecord('R_25'), mature: false, status: 'partial' });

        expect(service.getTransparencyReport().digitTrendTrainingMarkets).toBe(1);
        expect(loadDigitTrendTraining('VRTC100')?.records).toHaveProperty('R_25');

        service.resetKnowledge();
        expect(service.getTransparencyReport().digitTrendTrainingMarkets).toBe(0);
        expect(loadDigitTrendTraining('VRTC100')).toBeNull();
    });

    it('does not count mature training when persistence fails', () => {
        const service = new SuperIntelligenceService();
        service.setAuthenticatedUser('VRTC100');
        const storageFailure = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('quota exceeded');
        });

        service.recordDigitTrendTraining(makeRecord('R_10'));

        expect(service.getTransparencyReport().digitTrendTrainingMarkets).toBe(0);
        expect(loadDigitTrendTraining('VRTC100')).toBeNull();
        storageFailure.mockRestore();
    });
});
