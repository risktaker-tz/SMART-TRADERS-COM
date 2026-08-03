/**
 * Quick Strategy Confirmation Types
 * Ported from Trading Lab's strategy-builder-engine.ts for Default Bot parity.
 *
 * These types mirror Trading Lab's StrategyConfirmation, LandingRule, ConfirmationMode
 * to provide the same breakout/reappearance confirmation flow in the Default Bot.
 */

// ── Landing Rule (mirrors Trading Lab's LandingRule) ──

export type QSLandingRuleType =
    | 'any_odd'
    | 'any_even'
    | 'above'
    | 'below'
    | 'exact'
    | 'group'
    | 'ranked';

export type QSDigitGroupPreset = 'low_0_4' | 'mid_3_6' | 'high_5_9' | 'custom';

export type QSPercentageRank =
    | `most_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
    | `least_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`
    | `top_${2 | 3 | 4 | 5}`
    | `bottom_${2 | 3 | 4 | 5}`;

export interface QSLandingRule {
    type: QSLandingRuleType;
    value: number;
    groupPreset: QSDigitGroupPreset;
    customGroup: string;
    rank: QSPercentageRank;
    percentageLookback: number;
}

// ── Confirmation Mode (mirrors Trading Lab's ConfirmationMode) ──

export type QSConfirmationMode =
    | 'none'
    | 'exact_same'
    | 'at_least_same'
    | 'exact_opposite'
    | 'at_least_opposite'
    | 'sequence_breakout'
    | 'digit_sequence_breakout'
    | 'breakout_reappearance'
    | 'breakout_reappearance_second_breakout';

export type QSReferenceDirection = 'rise' | 'fall';

// ── Confirmation Config (mirrors Trading Lab's StrategyConfirmation) ──

export interface QSConfirmationConfig {
    mode: QSConfirmationMode;
    referenceDirection: QSReferenceDirection;
    count: number;
    timeoutTicks: number;
    reappearanceTimeoutTicks: number;
    secondBreakoutTimeoutTicks: number;
    landingEnabled: boolean;
    landing: QSLandingRule;
    reappearanceLandingEnabled: boolean;
    reappearanceLanding: QSLandingRule;
}

// ── Runtime state for the confirmation engine ──

export type QSConfirmationPhase =
    | 'idle'
    | 'breakout'
    | 'confirmation'
    | 'confirmation_breakout'
    | 'confirmation_reappearance'
    | 'confirmation_second_breakout'
    | 'confirmed'
    | 'expired';

export interface QSConfirmationRuntime {
    phase: QSConfirmationPhase;
    ticksInPhase: number;
    sequenceCount: number;
    breakoutDigit: number | null;
    breakoutLandingMatched: boolean;
    reappearanceDigit: number | null;
    reappearanceLandingMatched: boolean;
    capturedDigits: number[];
    lastDigit: number | null;
}

// ── Serializable form data keys ──

export interface QSConfirmationFormData {
    qs_confirmation_mode: string;
    qs_confirmation_count: number;
    qs_confirmation_direction: string;
    qs_confirmation_timeout_ticks: number;
    qs_confirmation_reappearance_timeout_ticks: number;
    qs_confirmation_second_breakout_timeout_ticks: number;
    qs_confirmation_landing_enabled: boolean;
    qs_confirmation_landing_type: string;
    qs_confirmation_landing_value: number;
    qs_confirmation_landing_group_preset: string;
    qs_confirmation_landing_custom_group: string;
    qs_confirmation_landing_rank: string;
    qs_confirmation_landing_lookback: number;
    qs_confirmation_reappearance_landing_enabled: boolean;
    qs_confirmation_reappearance_landing_type: string;
    qs_confirmation_reappearance_landing_value: number;
    qs_confirmation_reappearance_landing_group_preset: string;
    qs_confirmation_reappearance_landing_custom_group: string;
    qs_confirmation_reappearance_landing_rank: string;
    qs_confirmation_reappearance_landing_lookback: number;
}

// ── Options arrays (mirror Trading Lab's CONFIRMATION_MODE_OPTIONS, LANDING_RULE_OPTIONS) ──

export const QS_CONFIRMATION_MODE_OPTIONS: { value: QSConfirmationMode; label: string }[] = [
    { value: 'none', label: 'No Confirmation' },
    { value: 'exact_same', label: 'Exact Same-Direction Ticks' },
    { value: 'at_least_same', label: 'At Least Same-Direction Ticks' },
    { value: 'exact_opposite', label: 'Exact Opposite-Direction Ticks' },
    { value: 'at_least_opposite', label: 'At Least Opposite-Direction Ticks' },
    { value: 'sequence_breakout', label: 'Breakout After Movement Sequence' },
    { value: 'digit_sequence_breakout', label: 'Breakout After Digit Sequence' },
    { value: 'breakout_reappearance', label: 'Breakout and Digit Reappearance' },
    { value: 'breakout_reappearance_second_breakout', label: 'Breakout, Reappearance and Second Breakout' },
];

export const QS_LANDING_RULE_OPTIONS: { value: QSLandingRuleType; label: string }[] = [
    { value: 'any_odd', label: 'Any Odd' },
    { value: 'any_even', label: 'Any Even' },
    { value: 'above', label: 'Above Barrier' },
    { value: 'below', label: 'Below Barrier' },
    { value: 'exact', label: 'Exact Digit' },
    { value: 'group', label: 'Digit Group' },
    { value: 'ranked', label: 'Ranked Digit' },
];

export const QS_DIGIT_GROUP_OPTIONS: { value: QSDigitGroupPreset; label: string }[] = [
    { value: 'low_0_4', label: 'Low 0-4' },
    { value: 'mid_3_6', label: 'Mid 3-6' },
    { value: 'high_5_9', label: 'High 5-9' },
    { value: 'custom', label: 'Custom Group' },
];

export const QS_PERCENTAGE_RANK_OPTIONS: { value: QSPercentageRank; label: string }[] = [
    ...Array.from({ length: 10 }, (_, index) => ({
        value: `most_${index + 1}` as QSPercentageRank,
        label: `${index + 1}${index === 0 ? 'st' : index === 1 ? 'nd' : index === 2 ? 'rd' : 'th'} Most Appearing`,
    })),
    ...Array.from({ length: 10 }, (_, index) => ({
        value: `least_${index + 1}` as QSPercentageRank,
        label: `${index + 1}${index === 0 ? 'st' : index === 1 ? 'nd' : index === 2 ? 'rd' : 'th'} Least Appearing`,
    })),
    ...([2, 3, 4, 5] as const).map(size => ({ value: `top_${size}` as QSPercentageRank, label: `Top ${size}` })),
    ...([2, 3, 4, 5] as const).map(size => ({ value: `bottom_${size}` as QSPercentageRank, label: `Bottom ${size}` })),
];

// ── Defaults ──

export const QS_CONFIRMATION_DEFAULTS: QSConfirmationConfig = {
    mode: 'none',
    referenceDirection: 'rise',
    count: 3,
    timeoutTicks: 10,
    reappearanceTimeoutTicks: 10,
    secondBreakoutTimeoutTicks: 10,
    landingEnabled: false,
    landing: {
        type: 'any_odd',
        value: 0,
        groupPreset: 'low_0_4',
        customGroup: '',
        rank: 'most_1',
        percentageLookback: 100,
    },
    reappearanceLandingEnabled: false,
    reappearanceLanding: {
        type: 'any_odd',
        value: 0,
        groupPreset: 'low_0_4',
        customGroup: '',
        rank: 'most_1',
        percentageLookback: 100,
    },
};

// ── Helpers (mirror Trading Lab's landingRequiresValue, landingRequiresGroup) ──

export const qsLandingRequiresValue = (type: QSLandingRuleType): boolean => type === 'exact';
export const qsLandingRequiresGroup = (type: QSLandingRuleType): boolean => type === 'group';
export const qsLandingRequiresRank = (type: QSLandingRuleType): boolean => type === 'ranked';

// ── Phase dependency flags (mirror Trading Lab's BlockConfirmationEditor logic) ──

export const qsUsesMovement = (mode: QSConfirmationMode): boolean =>
    ['exact_same', 'at_least_same', 'exact_opposite', 'at_least_opposite', 'sequence_breakout'].includes(mode);

export const qsUsesDigitBreakout = (mode: QSConfirmationMode): boolean =>
    ['digit_sequence_breakout', 'breakout_reappearance', 'breakout_reappearance_second_breakout'].includes(mode);

export const qsUsesReappearance = (mode: QSConfirmationMode): boolean =>
    ['breakout_reappearance', 'breakout_reappearance_second_breakout'].includes(mode);

export const qsUsesSecondBreakout = (mode: QSConfirmationMode): boolean =>
    mode === 'breakout_reappearance_second_breakout';

export const qsUsesLanding = (mode: QSConfirmationMode): boolean =>
    mode === 'sequence_breakout' || qsUsesDigitBreakout(mode);

// ── Form data serialization ──

export const confirmationToFormData = (config: QSConfirmationConfig): QSConfirmationFormData => ({
    qs_confirmation_mode: config.mode,
    qs_confirmation_count: config.count,
    qs_confirmation_direction: config.referenceDirection,
    qs_confirmation_timeout_ticks: config.timeoutTicks,
    qs_confirmation_reappearance_timeout_ticks: config.reappearanceTimeoutTicks,
    qs_confirmation_second_breakout_timeout_ticks: config.secondBreakoutTimeoutTicks,
    qs_confirmation_landing_enabled: config.landingEnabled,
    qs_confirmation_landing_type: config.landing.type,
    qs_confirmation_landing_value: config.landing.value,
    qs_confirmation_landing_group_preset: config.landing.groupPreset,
    qs_confirmation_landing_custom_group: config.landing.customGroup,
    qs_confirmation_landing_rank: config.landing.rank,
    qs_confirmation_landing_lookback: config.landing.percentageLookback,
    qs_confirmation_reappearance_landing_enabled: config.reappearanceLandingEnabled,
    qs_confirmation_reappearance_landing_type: config.reappearanceLanding.type,
    qs_confirmation_reappearance_landing_value: config.reappearanceLanding.value,
    qs_confirmation_reappearance_landing_group_preset: config.reappearanceLanding.groupPreset,
    qs_confirmation_reappearance_landing_custom_group: config.reappearanceLanding.customGroup,
    qs_confirmation_reappearance_landing_rank: config.reappearanceLanding.rank,
    qs_confirmation_reappearance_landing_lookback: config.reappearanceLanding.percentageLookback,
});

export const formDataToConfirmation = (data: Partial<QSConfirmationFormData>): QSConfirmationConfig => {
    const validModes = QS_CONFIRMATION_MODE_OPTIONS.map(o => o.value);
    const validLandingTypes = QS_LANDING_RULE_OPTIONS.map(o => o.value);
    const validGroups = QS_DIGIT_GROUP_OPTIONS.map(o => o.value);
    const validRanks = QS_PERCENTAGE_RANK_OPTIONS.map(o => o.value);

    const parseBoolean = (v: unknown): boolean => v === true || v === 'true';
    const clamp = (v: unknown, min: number, max: number, fallback: number): number => {
        const n = Number(v);
        return isNaN(n) ? fallback : Math.max(min, Math.min(max, Math.round(n)));
    };

    const mode = validModes.includes(data.qs_confirmation_mode as QSConfirmationMode)
        ? data.qs_confirmation_mode as QSConfirmationMode
        : QS_CONFIRMATION_DEFAULTS.mode;

    const parseLanding = (prefix: 'qs_confirmation_landing' | 'qs_confirmation_reappearance_landing'): QSLandingRule => {
        const landingType = validLandingTypes.includes(data[`${prefix}_type`] as QSLandingRuleType)
            ? data[`${prefix}_type`] as QSLandingRuleType
            : QS_CONFIRMATION_DEFAULTS.landing.type;
        return {
            type: landingType,
            value: clamp(data[`${prefix}_value`], 0, 9, QS_CONFIRMATION_DEFAULTS.landing.value),
            groupPreset: validGroups.includes(data[`${prefix}_group_preset`] as QSDigitGroupPreset)
                ? data[`${prefix}_group_preset`] as QSDigitGroupPreset
                : QS_CONFIRMATION_DEFAULTS.landing.groupPreset,
            customGroup: String(data[`${prefix}_custom_group`] ?? QS_CONFIRMATION_DEFAULTS.landing.customGroup),
            rank: validRanks.includes(data[`${prefix}_rank`] as QSPercentageRank)
                ? data[`${prefix}_rank`] as QSPercentageRank
                : QS_CONFIRMATION_DEFAULTS.landing.rank,
            percentageLookback: clamp(data[`${prefix}_lookback`], 10, 500, QS_CONFIRMATION_DEFAULTS.landing.percentageLookback),
        };
    };

    return {
        mode,
        referenceDirection: data.qs_confirmation_direction === 'fall' ? 'fall' : 'rise',
        count: clamp(data.qs_confirmation_count, 1, 100, QS_CONFIRMATION_DEFAULTS.count),
        timeoutTicks: clamp(data.qs_confirmation_timeout_ticks, 1, 1000, QS_CONFIRMATION_DEFAULTS.timeoutTicks),
        reappearanceTimeoutTicks: clamp(data.qs_confirmation_reappearance_timeout_ticks, 1, 1000, QS_CONFIRMATION_DEFAULTS.reappearanceTimeoutTicks),
        secondBreakoutTimeoutTicks: clamp(data.qs_confirmation_second_breakout_timeout_ticks, 1, 1000, QS_CONFIRMATION_DEFAULTS.secondBreakoutTimeoutTicks),
        landingEnabled: parseBoolean(data.qs_confirmation_landing_enabled),
        landing: parseLanding('qs_confirmation_landing'),
        reappearanceLandingEnabled: parseBoolean(data.qs_confirmation_reappearance_landing_enabled),
        reappearanceLanding: parseLanding('qs_confirmation_reappearance_landing'),
    };
};
