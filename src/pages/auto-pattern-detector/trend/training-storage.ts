import { DIGIT_TREND_POLICY_V1 } from './policy';
import type { DigitTrendTrainingRecord } from './training';
import type {
    AnyDigitTrendState,
    DiffersTrendEvidence,
    DigitTrendDirection,
    DigitTrendPhase,
    DigitTrendSnapshot,
    DigitTrendStrength,
    OverUnderTrendEvidence,
    ParityTrendEvidence,
} from './types';

export const DIGIT_TREND_TRAINING_STORAGE_PREFIX = 'apd_digit_trend_training_v1';
const MAX_TRAINED_MARKETS = 100;

export interface DigitTrendTrainingFile {
    schemaVersion: 1;
    loginId: string;
    updatedAt: number;
    records: Record<string, DigitTrendTrainingRecord>;
}

const keyFor = (loginId: string): string => `${DIGIT_TREND_TRAINING_STORAGE_PREFIX}:${loginId}`;

const TRAINING_STATUSES = new Set(['complete', 'partial', 'stale', 'failed']);
const TREND_STRENGTHS = new Set<DigitTrendStrength>(['strong', 'medium', 'weak', 'consolidation', 'insufficient']);
const TREND_PHASES = new Set<DigitTrendPhase>([
    'strengthening',
    'stable',
    'weakening',
    'transitioning',
    'consolidating',
    'reversing',
    'building',
]);
const FINGERPRINT_PATTERN = /^fnv1a-[0-9a-f]{8}$/;
const TREND_DIRECTIONS = new Set<DigitTrendDirection>([
    'over',
    'under',
    'differs',
    'even',
    'odd',
    'consolidation',
    'insufficient',
]);
const NEUTRAL_REASONS = new Set([
    null,
    'insufficient-history',
    'balanced-major-regime',
    'broad-horizon-conflict',
    'entry-pattern-pending',
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isNonNegativeInteger = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0;
const isRatio = (value: unknown): value is number => isFiniteNumber(value) && value >= 0 && value <= 1;
const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

const hasNumericFields = (value: Record<string, unknown>, fields: string[]): boolean =>
    fields.every(field => isFiniteNumber(value[field]));

const isOverUnderEvidence = (value: unknown): value is OverUnderTrendEvidence =>
    isObject(value) &&
    hasNumericFields(value, [
        'upperZoneRun',
        'lowerZoneRun',
        'recentInterruptionLength',
        'upperResidenceRatio',
        'lowerResidenceRatio',
        'transitionRate',
        'stability',
    ]) &&
    isNonNegativeInteger(value.upperZoneRun) &&
    isNonNegativeInteger(value.lowerZoneRun) &&
    isNonNegativeInteger(value.recentInterruptionLength) &&
    isRatio(value.upperResidenceRatio) &&
    isRatio(value.lowerResidenceRatio) &&
    isRatio(value.transitionRate) &&
    isRatio(value.stability);

const isDiffersEvidence = (value: unknown, targetDigit: number): value is DiffersTrendEvidence =>
    isObject(value) &&
    hasNumericFields(value, [
        'targetDigit',
        'targetDigitRate',
        'priorTargetDigitRate',
        'targetDigitRecurrenceGap',
        'rollingRecurrenceGapAverage',
        'distributionRank',
        'stability',
    ]) &&
    value.targetDigit === targetDigit &&
    isRatio(value.targetDigitRate) &&
    isRatio(value.priorTargetDigitRate) &&
    ['declining', 'flat', 'gaining'].includes(String(value.targetDigitRateDirection)) &&
    isNonNegativeInteger(value.targetDigitRecurrenceGap) &&
    isFiniteNumber(value.rollingRecurrenceGapAverage) &&
    value.rollingRecurrenceGapAverage >= 0 &&
    Number.isInteger(value.distributionRank) &&
    value.distributionRank >= 1 &&
    value.distributionRank <= 10 &&
    isRatio(value.stability);

const isParityEvidence = (value: unknown): value is ParityTrendEvidence =>
    isObject(value) &&
    hasNumericFields(value, [
        'evenRun',
        'oddRun',
        'recentInterruptionLength',
        'evenResidenceRatio',
        'oddResidenceRatio',
        'transitionRate',
        'stability',
    ]) &&
    ['even', 'odd', 'balanced'].includes(String(value.parityBias)) &&
    isNonNegativeInteger(value.evenRun) &&
    isNonNegativeInteger(value.oddRun) &&
    isNonNegativeInteger(value.recentInterruptionLength) &&
    isRatio(value.evenResidenceRatio) &&
    isRatio(value.oddResidenceRatio) &&
    isRatio(value.transitionRate) &&
    isRatio(value.stability);

const isTrendHierarchy = (value: unknown, maximumSampleSize: number): boolean =>
    isObject(value) &&
    [
        'regimeWindow',
        'strengthWindow',
        'patternWindow',
        'entryScopeWindow',
        'entryWindow',
        'confirmationScopeWindow',
        'confirmationWindow',
    ].every(field => {
        const window = value[field];
        return isNonNegativeInteger(window) && window > 0 && window <= maximumSampleSize;
    }) &&
    value.regimeWindow === maximumSampleSize &&
    TREND_DIRECTIONS.has(value.regimeDirection as DigitTrendDirection) &&
    TREND_DIRECTIONS.has(value.strengthDirection as DigitTrendDirection) &&
    TREND_DIRECTIONS.has(value.patternDirection as DigitTrendDirection) &&
    TREND_DIRECTIONS.has(value.entryDirection as DigitTrendDirection) &&
    isRatio(value.entryConfidence) &&
    isRatio(value.entryAgreement) &&
    typeof value.entryReady === 'boolean' &&
    NEUTRAL_REASONS.has(value.neutralReason as string | null);

const isTrendState = (
    value: unknown,
    expectedFamily: AnyDigitTrendState['family'],
    allowedDirections: DigitTrendDirection[],
    maximumSampleSize: number,
    targetDigit?: number
): value is AnyDigitTrendState => {
    if (!isObject(value)) return false;
    const evidenceIsValid =
        expectedFamily === 'over_under'
            ? isOverUnderEvidence(value.evidence)
            : expectedFamily === 'parity'
              ? isParityEvidence(value.evidence)
              : isDiffersEvidence(value.evidence, targetDigit ?? -1);
    const windowsAreValid =
        Array.isArray(value.evaluatedWindows) &&
        value.evaluatedWindows.every(
            (window, index, windows) =>
                isNonNegativeInteger(window) &&
                window > 0 &&
                window <= maximumSampleSize &&
                (index === 0 || window > Number(windows[index - 1]))
        );
    return (
        value.family === expectedFamily &&
        allowedDirections.includes(value.direction as DigitTrendDirection) &&
        TREND_STRENGTHS.has(value.strength as DigitTrendStrength) &&
        isRatio(value.confidence) &&
        TREND_PHASES.has(value.phase as DigitTrendPhase) &&
        isNonNegativeInteger(value.sampleSize) &&
        value.sampleSize <= maximumSampleSize &&
        value.analysisWindow === value.sampleSize &&
        windowsAreValid &&
        (value.sampleSize === 0
            ? value.evaluatedWindows.length === 0
            : value.evaluatedWindows.includes(value.sampleSize)) &&
        isRatio(value.horizonAgreement) &&
        isTrendHierarchy(value.hierarchy, value.sampleSize as number) &&
        value.trendStateVersion === DIGIT_TREND_POLICY_V1.version &&
        isFiniteNumber(value.trendChangedAt) &&
        value.trendChangedAt >= 0 &&
        evidenceIsValid
    );
};

const isSnapshot = (value: unknown, recordSampleSize: number, lastEpoch: number): value is DigitTrendSnapshot => {
    if (!isObject(value)) return false;
    const expectedSampleSize = Math.min(recordSampleSize, DIGIT_TREND_POLICY_V1.analysisWindow);
    if (
        value.policyVersion !== DIGIT_TREND_POLICY_V1.version ||
        value.sequence !== expectedSampleSize ||
        value.sampleSize !== expectedSampleSize ||
        value.generatedAt !== lastEpoch ||
        !isObject(value.differsByDigit)
    ) {
        return false;
    }
    const overUnderValid = isTrendState(
        value.overUnder,
        'over_under',
        ['over', 'under', 'consolidation', 'insufficient'],
        expectedSampleSize
    );
    const parityValid = isTrendState(
        value.parity,
        'parity',
        ['even', 'odd', 'consolidation', 'insufficient'],
        expectedSampleSize
    );
    const differsValid = Array.from({ length: 10 }, (_, digit) => digit).every(digit =>
        isTrendState(
            value.differsByDigit?.[digit],
            'differs',
            ['differs', 'consolidation', 'insufficient'],
            expectedSampleSize,
            digit
        )
    );
    const primaryValid =
        isTrendState(
            value.primary,
            'over_under',
            ['over', 'under', 'consolidation', 'insufficient'],
            expectedSampleSize
        ) ||
        isTrendState(value.primary, 'parity', ['even', 'odd', 'consolidation', 'insufficient'], expectedSampleSize) ||
        (isObject(value.primary) &&
            isObject(value.primary.evidence) &&
            isNonNegativeInteger(value.primary.evidence.targetDigit) &&
            value.primary.evidence.targetDigit <= 9 &&
            isTrendState(
                value.primary,
                'differs',
                ['differs', 'consolidation', 'insufficient'],
                expectedSampleSize,
                value.primary.evidence.targetDigit
            ));
    return overUnderValid && parityValid && differsValid && primaryValid;
};

const isRecord = (value: unknown): value is DigitTrendTrainingRecord => {
    if (!isObject(value)) return false;
    const record = value as Partial<DigitTrendTrainingRecord>;
    if (
        record.schemaVersion !== 1 ||
        !isNonEmptyString(record.symbol) ||
        !isNonEmptyString(record.displayName) ||
        record.policyVersion !== DIGIT_TREND_POLICY_V1.version ||
        !TRAINING_STATUSES.has(String(record.status)) ||
        typeof record.mature !== 'boolean' ||
        !isNonNegativeInteger(record.requestedTicks) ||
        record.requestedTicks < 1 ||
        !isNonNegativeInteger(record.sampleSize) ||
        record.sampleSize > record.requestedTicks ||
        !isNonNegativeInteger(record.invalidRows) ||
        !isNonNegativeInteger(record.duplicateRows) ||
        !isFiniteNumber(record.fetchedAt) ||
        record.fetchedAt < 0 ||
        !isFiniteNumber(record.completedAt) ||
        record.completedAt < record.fetchedAt ||
        !Array.isArray(record.digitCounts) ||
        record.digitCounts.length !== 10 ||
        !record.digitCounts.every(isNonNegativeInteger) ||
        record.digitCounts.reduce((sum, count) => sum + count, 0) !== record.sampleSize ||
        !isNonEmptyString(record.integrityFingerprint) ||
        !FINGERPRINT_PATTERN.test(record.integrityFingerprint)
    ) {
        return false;
    }

    const isComplete = record.status === 'complete';
    if (record.mature !== isComplete) return false;
    if (isComplete && (record.sampleSize !== record.requestedTicks || record.invalidRows !== 0)) return false;
    if (record.status === 'failed') {
        if (!isNonEmptyString(record.failureReason)) return false;
    } else if (record.failureReason !== null) {
        return false;
    }

    if (record.sampleSize === 0) {
        return record.firstEpoch === null && record.lastEpoch === null && record.snapshot === null;
    }
    if (
        !isNonNegativeInteger(record.firstEpoch) ||
        !isNonNegativeInteger(record.lastEpoch) ||
        record.firstEpoch > record.lastEpoch ||
        !isSnapshot(record.snapshot, record.sampleSize, record.lastEpoch)
    ) {
        return false;
    }
    return true;
};

export const loadDigitTrendTraining = (
    loginId: string,
    storage: Pick<Storage, 'getItem'> = localStorage
): DigitTrendTrainingFile | null => {
    if (!loginId) return null;
    try {
        const raw = storage.getItem(keyFor(loginId));
        if (!raw) return null;
        const file = JSON.parse(raw) as Partial<DigitTrendTrainingFile>;
        if (
            file.schemaVersion !== 1 ||
            file.loginId !== loginId ||
            !isFiniteNumber(file.updatedAt) ||
            file.updatedAt < 0 ||
            !isObject(file.records)
        ) {
            return null;
        }
        const records = Object.fromEntries(Object.entries(file.records).filter(([, record]) => isRecord(record)));
        return {
            schemaVersion: 1,
            loginId,
            updatedAt: Number.isFinite(file.updatedAt) ? Number(file.updatedAt) : 0,
            records,
        };
    } catch {
        return null;
    }
};

export const saveDigitTrendTrainingRecord = (
    loginId: string,
    record: DigitTrendTrainingRecord,
    storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage
): boolean => {
    if (!loginId || !isRecord(record)) return false;
    try {
        const existing = loadDigitTrendTraining(loginId, storage) ?? {
            schemaVersion: 1 as const,
            loginId,
            updatedAt: 0,
            records: {},
        };
        const ordered = Object.values({ ...existing.records, [record.symbol]: record })
            .sort((left, right) => right.completedAt - left.completedAt)
            .slice(0, MAX_TRAINED_MARKETS);
        const file: DigitTrendTrainingFile = {
            schemaVersion: 1,
            loginId,
            updatedAt: Date.now(),
            records: Object.fromEntries(ordered.map(item => [item.symbol, item])),
        };
        storage.setItem(keyFor(loginId), JSON.stringify(file));
        return true;
    } catch {
        return false;
    }
};

export const clearDigitTrendTraining = (loginId: string, storage: Pick<Storage, 'removeItem'> = localStorage): void => {
    if (!loginId) return;
    try {
        storage.removeItem(keyFor(loginId));
    } catch {
        // Storage is optional research memory; failure never affects APD.
    }
};
