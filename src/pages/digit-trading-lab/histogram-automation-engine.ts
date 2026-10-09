// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — HISTOGRAM AUTOMATION ENGINE (pure evaluation core)
//
// A surgical, self-contained automation layer for the existing Trading Lab
// histogram cards. It evaluates user-configurable conditions against the
// SAME histogram percentages the existing cards display — computed from the
// SAME shared tick stream, the SAME windows and the SAME formulas — and
// reports qualifying strategies so trades can be executed through the
// EXISTING Trading Lab execution pipeline (startTrading → fireTrade). It
// never purchases anything itself, never opens a WebSocket, never
// substitutes data, and never changes any existing histogram calculation.
//
// Engine responsibilities (pure, React-free, unit-testable):
//   • per-observation history of every configured histogram category
//   • the full condition vocabulary (A–T) + comparison operators
//   • major / mirror / confirmation strategy templates (A–Z)
//   • AND / OR / ordered SEQUENCE logic, NOT conditions, persistence
//   • rising-edge qualification (one event per qualifying transition)
//
// Execution lifecycle (IDLE → MONITORING → CONDITIONS QUALIFY →
// CONFIRMATION → EXECUTION → SETTLEMENT → REVALIDATION → MONITORING) is
// coordinated by the card component + the lab runtime bridge; this module
// only reports what the data supports.
// ═══════════════════════════════════════════════════════════════════════

// ─── Roles ──────────────────────────────────────────────────────────────
// 'major'        — the user's primary/predicted histogram side
// 'mirror'       — the opposite/comparison histogram side (O/U mirror,
//                  least-appearing ranks, under-side sections)
// 'confirmation' — the existing confirmation windows (Even/Odd and
//                  Rise/Fall confirmation histograms)
// 'any'          — role-agnostic condition bucket
export type THistogramAutomationRole = 'major' | 'mirror' | 'confirmation' | 'any';

// ─── Condition vocabulary (spec §3 A–T + §4 comparison operators) ──────
export type THistogramAutomationConditionType =
    | 'threshold_above' // A — percentage above a threshold
    | 'threshold_below' // B — percentage below a threshold
    | 'threshold_equal' // C — percentage equal to a value (± tolerance)
    | 'threshold_within' // D — percentage within a range
    | 'threshold_outside' // E — percentage outside a range
    | 'rising' // F — rising vs previous observations
    | 'falling' // G — falling vs previous observations
    | 'crossing_up' // H — crossing upward through a threshold
    | 'crossing_down' // I — crossing downward through a threshold
    | 'moved_above' // J — moved from below a threshold to above it
    | 'moved_below' // K — moved from above a threshold to below it
    | 'approaching_equality' // L — approaching equality with another category
    | 'equal_within_tolerance' // M — two or more percentages equal ± tolerance
    | 'difference_trend' // N — difference widening or narrowing
    | 'reach_minimum' // O — reaching a configurable minimum
    | 'reach_maximum' // O — reaching a configurable maximum
    | 'persist_relation' // P — remaining above/below/within for N observations
    | 'change_amount' // Q — changing by a minimum amount or rate
    | 'reversal' // R — reaching a threshold then reversing
    | 'stable' // S — remaining stable within a tolerance
    | 'sequence' // T — ordered sequence of conditions
    | 'comparison'; // §4 — full two-category comparison operator set

export type THistogramComparisonOperator =
    | 'equal'
    | 'not_equal'
    | 'greater_than'
    | 'greater_or_equal'
    | 'less_than'
    | 'less_or_equal'
    | 'approaching_equality'
    | 'crossing_equality'
    | 'difference_increasing'
    | 'difference_decreasing'
    | 'both_rising'
    | 'both_falling'
    | 'opposite_directions'
    | 'one_stable_other_moves';

export type THistogramAutomationConditionParams = {
    /** A/B/E/O thresholds, C target value, P primary bound, Q amount. */
    value?: number;
    /** D/E/P second bound. */
    secondValue?: number;
    /** C/M/S equality tolerance, comparison tolerance (percent points). */
    tolerance?: number;
    /** H/I/J/K/R crossing or movement threshold. */
    threshold?: number;
    /** F/G/J/K/L/N/Q/R observational lookback (observations). */
    lookback?: number;
    /** P/S required observation count. */
    observations?: number;
    /** Q — 'amount' (absolute change) or 'rate' (change per observation). */
    mode?: 'amount' | 'rate';
    /** J/K movement direction; N widening/narrowing; R reversal shape. */
    direction?: 'below_to_above' | 'above_to_below' | 'widening' | 'narrowing' | 'up_then_down' | 'down_then_up';
    /** P relation. */
    relation?: 'above' | 'below' | 'within';
    /** §4 comparison operator. */
    operator?: THistogramComparisonOperator;
    /** L optional proximity cap (percent points) for "approaching". */
    proximity?: number;
    /** T — ordered nested conditions. */
    steps?: THistogramAutomationCondition[];
    /** T — reset the sequence when it stalls longer than this. */
    withinObservations?: number;
    /** §4 — condition must hold for N consecutive observations (1 = once). */
    persistObservations?: number;
};

export type THistogramAutomationCondition = {
    id: string;
    enabled: boolean;
    type: THistogramAutomationConditionType;
    /** Category keys the condition applies to (1 for single-category
     * types, 2 for pair types, 2+ for equality groups). */
    categories: string[];
    negate: boolean;
    params: THistogramAutomationConditionParams;
};

export type THistogramAutomationGroupLogic = 'AND' | 'OR' | 'SEQUENCE';

export type THistogramAutomationGroup = {
    id: string;
    role: THistogramAutomationRole;
    logic: THistogramAutomationGroupLogic;
    negate: boolean;
    conditions: THistogramAutomationCondition[];
};

// ─── Strategy templates (spec §5 A–Z) ───────────────────────────────────
export type THistogramAutomationTemplateId =
    | 'A'
    | 'B'
    | 'C'
    | 'D'
    | 'E'
    | 'F'
    | 'G'
    | 'H'
    | 'I'
    | 'J'
    | 'K'
    | 'L'
    | 'M'
    | 'N'
    | 'O'
    | 'P'
    | 'Q'
    | 'R'
    | 'S'
    | 'T'
    | 'U'
    | 'V'
    | 'W'
    | 'X'
    | 'Y'
    | 'Z'
    | 'custom';

export type THistogramAutomationTemplateSpec = {
    id: THistogramAutomationTemplateId;
    label: string;
    description: string;
    /** Roles that MUST have resolvable histogram data for this template. */
    requiredRoles: THistogramAutomationRole[];
    /** Optional extra roles — at least one must be available. */
    optionalRoles?: THistogramAutomationRole[];
    /** Role whose group acts as the confirmation leg (L–P, U, V). */
    confirmRole?: THistogramAutomationRole;
    /** All participating roles' categories must agree on one direction. */
    needsAgreement?: boolean;
    /** Role that must remain directionally neutral (R/S/T). */
    neutralRole?: THistogramAutomationRole;
};

export const HISTOGRAM_AUTOMATION_TEMPLATES: Record<THistogramAutomationTemplateId, THistogramAutomationTemplateSpec> =
    {
        A: {
            id: 'A',
            label: 'Major only',
            description: 'Qualifies when the major histogram conditions are satisfied.',
            requiredRoles: ['major'],
        },
        B: {
            id: 'B',
            label: 'Mirror only',
            description: 'Qualifies when the mirror histogram conditions are satisfied.',
            requiredRoles: ['mirror'],
        },
        C: {
            id: 'C',
            label: 'Confirmation only',
            description: 'Qualifies when the confirmation-histogram conditions are satisfied.',
            requiredRoles: ['confirmation'],
        },
        D: {
            id: 'D',
            label: 'Major AND mirror',
            description: 'Major conditions AND mirror conditions must both hold.',
            requiredRoles: ['major', 'mirror'],
        },
        E: {
            id: 'E',
            label: 'Major AND confirmation',
            description: 'Major conditions AND confirmation-histogram conditions must both hold.',
            requiredRoles: ['major', 'confirmation'],
        },
        F: {
            id: 'F',
            label: 'Mirror AND confirmation',
            description: 'Mirror conditions AND confirmation-histogram conditions must both hold.',
            requiredRoles: ['mirror', 'confirmation'],
        },
        G: {
            id: 'G',
            label: 'Major AND mirror AND confirmation',
            description: 'All three histogram condition sets must hold simultaneously.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
        },
        H: {
            id: 'H',
            label: 'Major OR mirror',
            description: 'Either the major or the mirror conditions may qualify.',
            requiredRoles: ['major', 'mirror'],
        },
        I: {
            id: 'I',
            label: 'Major OR confirmation',
            description: 'Either the major or the confirmation conditions may qualify.',
            requiredRoles: ['major', 'confirmation'],
        },
        J: {
            id: 'J',
            label: 'Mirror OR confirmation',
            description: 'Either the mirror or the confirmation conditions may qualify.',
            requiredRoles: ['mirror', 'confirmation'],
        },
        K: {
            id: 'K',
            label: 'Major OR mirror OR confirmation',
            description: 'Any one of the three condition sets may qualify.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
        },
        L: {
            id: 'L',
            label: 'Major with mirror confirmation',
            description: 'Major conditions qualify; the mirror group must confirm at the same observation.',
            requiredRoles: ['major', 'mirror'],
            confirmRole: 'mirror',
        },
        M: {
            id: 'M',
            label: 'Major with confirmation-histogram confirmation',
            description: 'Major conditions qualify; the confirmation histogram must confirm.',
            requiredRoles: ['major', 'confirmation'],
            confirmRole: 'confirmation',
        },
        N: {
            id: 'N',
            label: 'Major + mirror with confirmation confirmation',
            description: 'Major AND mirror conditions qualify; the confirmation histogram confirms.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            confirmRole: 'confirmation',
        },
        O: {
            id: 'O',
            label: 'Major + confirmation with mirror confirmation',
            description: 'Major AND confirmation conditions qualify; the mirror histogram confirms.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            confirmRole: 'mirror',
        },
        P: {
            id: 'P',
            label: 'Mirror + confirmation with major confirmation',
            description: 'Mirror AND confirmation conditions qualify; the major histogram confirms.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            confirmRole: 'major',
        },
        Q: {
            id: 'Q',
            label: 'All three agree on same direction',
            description: 'Major, mirror and confirmation categories must all move in the same direction.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            needsAgreement: true,
        },
        R: {
            id: 'R',
            label: 'Major + mirror agree, confirmation neutral',
            description: 'Major and mirror categories agree directionally while confirmation stays stable.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            needsAgreement: true,
            neutralRole: 'confirmation',
        },
        S: {
            id: 'S',
            label: 'Major + confirmation agree, mirror neutral',
            description: 'Major and confirmation categories agree directionally while mirror stays stable.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            needsAgreement: true,
            neutralRole: 'mirror',
        },
        T: {
            id: 'T',
            label: 'Mirror + confirmation agree, major neutral',
            description: 'Mirror and confirmation categories agree directionally while major stays stable.',
            requiredRoles: ['major', 'mirror', 'confirmation'],
            needsAgreement: true,
            neutralRole: 'major',
        },
        U: {
            id: 'U',
            label: 'Crossing with confirmation',
            description: 'One histogram crosses a threshold while another histogram confirms the resulting condition.',
            requiredRoles: ['major'],
            optionalRoles: ['mirror', 'confirmation'],
            confirmRole: 'mirror',
        },
        V: {
            id: 'V',
            label: 'Approaching equality with equality confirmation',
            description: 'One histogram approaches equality while another crosses or reaches equality.',
            requiredRoles: ['major'],
            optionalRoles: ['mirror', 'confirmation'],
            confirmRole: 'mirror',
        },
        W: {
            id: 'W',
            label: 'Independent percentage thresholds',
            description: 'All selected histograms satisfy their own independent percentage thresholds.',
            requiredRoles: [],
        },
        X: {
            id: 'X',
            label: 'Directional movement agreement',
            description: 'All selected histograms satisfy their own directional movement conditions.',
            requiredRoles: [],
            needsAgreement: true,
        },
        Y: {
            id: 'Y',
            label: 'Ordered condition sequence',
            description: 'Selected histograms satisfy a user-defined ordered sequence of conditions.',
            requiredRoles: [],
        },
        Z: {
            id: 'Z',
            label: 'Mixed combination',
            description:
                'Selected histograms satisfy a combination of directional, percentage, equality and crossover conditions.',
            requiredRoles: [],
        },
        custom: {
            id: 'custom',
            label: 'Custom combination',
            description: 'Free-form strategy — choose groups, roles and logic yourself.',
            requiredRoles: [],
        },
    };

export const HISTOGRAM_AUTOMATION_TEMPLATE_ORDER: THistogramAutomationTemplateId[] = [
    'A',
    'B',
    'C',
    'D',
    'E',
    'F',
    'G',
    'H',
    'I',
    'J',
    'K',
    'L',
    'M',
    'N',
    'O',
    'P',
    'Q',
    'R',
    'S',
    'T',
    'U',
    'V',
    'W',
    'X',
    'Y',
    'Z',
    'custom',
];

// ─── Condition metadata (drives the condition editor UI) ────────────────
export type THistogramAutomationConditionMeta = {
    label: string;
    hint: string;
    /** How many category selections the condition needs. */
    categoryCount: 1 | 2 | 'many';
};

export const HISTOGRAM_AUTOMATION_CONDITION_META: Record<
    THistogramAutomationConditionType,
    THistogramAutomationConditionMeta
> = {
    threshold_above: {
        label: 'Percentage above (A)',
        hint: 'Latest percentage is strictly above the threshold.',
        categoryCount: 1,
    },
    threshold_below: {
        label: 'Percentage below (B)',
        hint: 'Latest percentage is strictly below the threshold.',
        categoryCount: 1,
    },
    threshold_equal: {
        label: 'Percentage equal to (C)',
        hint: 'Latest percentage equals the value within the tolerance.',
        categoryCount: 1,
    },
    threshold_within: {
        label: 'Percentage within range (D)',
        hint: 'Latest percentage is inside the inclusive range.',
        categoryCount: 1,
    },
    threshold_outside: {
        label: 'Percentage outside range (E)',
        hint: 'Latest percentage is outside the range.',
        categoryCount: 1,
    },
    rising: { label: 'Rising (F)', hint: 'Percentage increased over the lookback observations.', categoryCount: 1 },
    falling: { label: 'Falling (G)', hint: 'Percentage decreased over the lookback observations.', categoryCount: 1 },
    crossing_up: {
        label: 'Crossing upward (H)',
        hint: 'Previous observation at/below the threshold, latest above it.',
        categoryCount: 1,
    },
    crossing_down: {
        label: 'Crossing downward (I)',
        hint: 'Previous observation at/above the threshold, latest below it.',
        categoryCount: 1,
    },
    moved_above: {
        label: 'Moved below → above (J)',
        hint: 'Within the lookback the percentage was below the threshold and now is above it.',
        categoryCount: 1,
    },
    moved_below: {
        label: 'Moved above → below (K)',
        hint: 'Within the lookback the percentage was above the threshold and now is below it.',
        categoryCount: 1,
    },
    approaching_equality: {
        label: 'Approaching equality (L)',
        hint: 'Gap to the comparison category is narrowing (optionally within a proximity cap).',
        categoryCount: 2,
    },
    equal_within_tolerance: {
        label: 'Categories equal (M)',
        hint: 'All selected categories are pairwise equal within the tolerance.',
        categoryCount: 'many',
    },
    difference_trend: {
        label: 'Difference widening/narrowing (N)',
        hint: 'Absolute gap between two categories widens or narrows over the lookback.',
        categoryCount: 2,
    },
    reach_minimum: {
        label: 'Reaches minimum (O)',
        hint: 'Latest percentage is at or below the minimum.',
        categoryCount: 1,
    },
    reach_maximum: {
        label: 'Reaches maximum (O)',
        hint: 'Latest percentage is at or above the maximum.',
        categoryCount: 1,
    },
    persist_relation: {
        label: 'Stays above/below/within (P)',
        hint: 'The relation must hold for the configured number of consecutive observations.',
        categoryCount: 1,
    },
    change_amount: {
        label: 'Changes by amount/rate (Q)',
        hint: 'Absolute change over the lookback reaches the amount (or rate per observation).',
        categoryCount: 1,
    },
    reversal: {
        label: 'Threshold reversal (R)',
        hint: 'Reached the threshold within the lookback and then reversed direction.',
        categoryCount: 1,
    },
    stable: {
        label: 'Stable within tolerance (S)',
        hint: 'Highest–lowest spread over the observations stays within the tolerance.',
        categoryCount: 1,
    },
    sequence: {
        label: 'Condition sequence (T)',
        hint: 'Nested conditions must become true in the configured order.',
        categoryCount: 1,
    },
    comparison: {
        label: 'Category comparison (§4)',
        hint: 'Full two-category operator set (EQUAL, crossings, difference trend, joint movement…).',
        categoryCount: 2,
    },
};

// ─── Settings shape (persisted per contract type) ───────────────────────
export type THistogramAutomationExpiryMode =
    | 'none'
    | 'observations' // expiry after N observations
    | 'duration' // expiry after N seconds
    | 'while_qualified' // expiry when the qualifying condition becomes false
    | 'threshold_breach' // expiry when a required histogram moves beyond its threshold
    | 'confirmation_fails'; // expiry when confirmation fails

export type THistogramAutomationExpiry = {
    mode: THistogramAutomationExpiryMode;
    observations: number;
    durationSeconds: number;
    thresholdCategory: string | null;
    thresholdValue: number;
    thresholdDirection: 'above' | 'below';
};

export type THistogramAutomationStrategy = {
    id: string;
    enabled: boolean;
    template: THistogramAutomationTemplateId;
    label: string;
    /** How the role groups combine. */
    combine: THistogramAutomationGroupLogic;
    groups: THistogramAutomationGroup[];
    /** Lookback for directional agreement checks (Q–T, X). */
    agreementLookback: number;
    /** Stability band (percent points) for agreement/neutral checks. */
    stabilityTolerance: number;
    /** Neutral role for R/S/T-style templates. */
    neutralRole: THistogramAutomationRole | null;
    expiry: THistogramAutomationExpiry;
};

export type THistogramAutomationReEntryPolicy = 'single' | 'fresh' | 'immediate';

export type THistogramAutomationSettings = {
    /** Master automation switch — monitoring only starts when on. */
    enabled: boolean;
    /** AUTO EXECUTE — qualification triggers the existing pipeline. */
    autoExecute: boolean;
    reEntryPolicy: THistogramAutomationReEntryPolicy;
    strategies: THistogramAutomationStrategy[];
};

// A latched qualification signal handed to the lab runtime bridge.
export type THistogramAutomationSignal = {
    strategyId: string;
    strategyLabel: string;
    conditionLabels: string[];
    qualifiedAtMs: number;
    qualifiedAtObs: number;
    expiresAtMs: number | null;
    expiresAtObs: number | null;
    expiry: THistogramAutomationExpiry;
    /** Group whose outcome gates 'confirmation_fails' expiry. */
    confirmGroupId: string | null;
};

// ─── Limits ─────────────────────────────────────────────────────────────
export const HISTOGRAM_AUTOMATION_MAX_STRATEGIES = 24;
export const HISTOGRAM_AUTOMATION_MAX_GROUPS = 6;
export const HISTOGRAM_AUTOMATION_MAX_CONDITIONS = 24;
export const HISTOGRAM_AUTOMATION_MAX_SEQUENCE_STEPS = 12;
export const HISTOGRAM_AUTOMATION_HISTORY_LIMIT = 600;

let automationIdCounter = 0;
export const nextHistogramAutomationId = (prefix: string): string =>
    `${prefix}_${Date.now().toString(36)}_${(automationIdCounter += 1).toString(36)}`;

// ─── Factories ──────────────────────────────────────────────────────────
export const createDefaultHistogramAutomationExpiry = (): THistogramAutomationExpiry => ({
    mode: 'observations',
    observations: 10,
    durationSeconds: 30,
    thresholdCategory: null,
    thresholdValue: 50,
    thresholdDirection: 'below',
});

export const createDefaultHistogramAutomationCondition = (
    type: THistogramAutomationConditionType,
    categories: string[] = []
): THistogramAutomationCondition => ({
    id: nextHistogramAutomationId('cond'),
    enabled: true,
    type,
    categories: [...categories],
    negate: false,
    params: {
        // Movement/change conditions default to "any change"; level
        // conditions default to the 50% midline.
        value: type === 'rising' || type === 'falling' || type === 'change_amount' ? 0 : 50,
        secondValue: 60,
        tolerance: 1,
        threshold: 50,
        lookback: 3,
        observations: 3,
        mode: 'amount',
        direction: type === 'difference_trend' ? 'narrowing' : type === 'reversal' ? 'up_then_down' : 'below_to_above',
        relation: 'above',
        operator: 'equal',
        proximity: undefined,
        steps: [],
        withinObservations: 30,
        persistObservations: 1,
    } as THistogramAutomationConditionParams,
});

export const createDefaultHistogramAutomationGroup = (
    role: THistogramAutomationRole = 'major'
): THistogramAutomationGroup => ({
    id: nextHistogramAutomationId('grp'),
    role,
    logic: 'AND',
    negate: false,
    conditions: [],
});

export const createDefaultHistogramAutomationStrategy = (
    template: THistogramAutomationTemplateId = 'custom'
): THistogramAutomationStrategy => {
    const spec = HISTOGRAM_AUTOMATION_TEMPLATES[template];
    const groups: THistogramAutomationGroup[] = [];
    const seen = new Set<THistogramAutomationRole>();
    spec.requiredRoles.forEach(role => {
        if (role === 'any' || seen.has(role)) return;
        seen.add(role);
        groups.push(createDefaultHistogramAutomationGroup(role));
    });
    if (spec.confirmRole && !seen.has(spec.confirmRole)) {
        seen.add(spec.confirmRole);
        groups.push(createDefaultHistogramAutomationGroup(spec.confirmRole));
    }
    if (!groups.length) groups.push(createDefaultHistogramAutomationGroup('major'));
    return {
        id: nextHistogramAutomationId('strat'),
        enabled: false,
        template,
        label: spec.label,
        combine: 'AND',
        groups,
        agreementLookback: 3,
        stabilityTolerance: 1,
        neutralRole: spec.neutralRole ?? null,
        expiry: createDefaultHistogramAutomationExpiry(),
    };
};

export const createDefaultHistogramAutomationSettings = (): THistogramAutomationSettings => ({
    enabled: false,
    autoExecute: false,
    reEntryPolicy: 'single',
    strategies: [],
});

// ─── Sanitization (used by the config persistence layer) ────────────────
const clampNumber = (value: unknown, fallback: number, min: number, max: number): number => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return fallback;
    return Math.min(max, Math.max(min, numeric));
};

const sanitizeId = (value: unknown, fallback: string): string =>
    typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 80) : fallback;

const CONDITION_TYPES = Object.keys(HISTOGRAM_AUTOMATION_CONDITION_META) as THistogramAutomationConditionType[];
const COMPARISON_OPERATORS = new Set<THistogramComparisonOperator>([
    'equal',
    'not_equal',
    'greater_than',
    'greater_or_equal',
    'less_than',
    'less_or_equal',
    'approaching_equality',
    'crossing_equality',
    'difference_increasing',
    'difference_decreasing',
    'both_rising',
    'both_falling',
    'opposite_directions',
    'one_stable_other_moves',
]);
const EXPIRY_MODES = new Set<THistogramAutomationExpiryMode>([
    'none',
    'observations',
    'duration',
    'while_qualified',
    'threshold_breach',
    'confirmation_fails',
]);
const GROUP_LOGICS = new Set<THistogramAutomationGroupLogic>(['AND', 'OR', 'SEQUENCE']);
const ROLES = new Set<THistogramAutomationRole>(['major', 'mirror', 'confirmation', 'any']);
const RE_ENTRY_POLICIES = new Set<THistogramAutomationReEntryPolicy>(['single', 'fresh', 'immediate']);

const sanitizeCategories = (raw: unknown): string[] => {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
        .map(entry => entry.trim().slice(0, 64))
        .slice(0, HISTOGRAM_AUTOMATION_MAX_CONDITIONS);
};

const sanitizeSteps = (raw: unknown): THistogramAutomationCondition[] => {
    if (!Array.isArray(raw)) return [];
    return raw
        .slice(0, HISTOGRAM_AUTOMATION_MAX_SEQUENCE_STEPS)
        .map(step => sanitizeCondition(step))
        .filter((step): step is THistogramAutomationCondition => step !== null);
};

function sanitizeCondition(raw: unknown): THistogramAutomationCondition | null {
    if (!raw || typeof raw !== 'object') return null;
    const source = raw as Record<string, unknown>;
    const type = CONDITION_TYPES.includes(source.type as THistogramAutomationConditionType)
        ? (source.type as THistogramAutomationConditionType)
        : null;
    if (!type) return null;
    const params = (source.params && typeof source.params === 'object' ? source.params : {}) as Record<string, unknown>;
    const rawParams = source.params as THistogramAutomationConditionParams | undefined;
    const meta = HISTOGRAM_AUTOMATION_CONDITION_META[type];
    const categories = sanitizeCategories(source.categories).slice(
        0,
        meta.categoryCount === 'many' ? HISTOGRAM_AUTOMATION_MAX_CONDITIONS : meta.categoryCount
    );
    const sanitizedParams: THistogramAutomationConditionParams = {
        value: clampNumber(params.value, 50, -100, 1000),
        secondValue: clampNumber(params.secondValue, 60, -100, 1000),
        tolerance: Math.max(0, clampNumber(params.tolerance, 1, 0, 1000)),
        threshold: clampNumber(params.threshold, 50, -100, 1000),
        lookback: Math.max(1, Math.round(clampNumber(params.lookback, 3, 1, HISTOGRAM_AUTOMATION_HISTORY_LIMIT))),
        observations: Math.max(
            1,
            Math.round(clampNumber(params.observations, 3, 1, HISTOGRAM_AUTOMATION_HISTORY_LIMIT))
        ),
        mode: params.mode === 'rate' ? 'rate' : 'amount',
        direction: (
            ['below_to_above', 'above_to_below', 'widening', 'narrowing', 'up_then_down', 'down_then_up'] as const
        ).includes(params.direction as never)
            ? (params.direction as THistogramAutomationConditionParams['direction'])
            : undefined,
        relation: params.relation === 'below' || params.relation === 'within' ? params.relation : 'above',
        operator: COMPARISON_OPERATORS.has(params.operator as THistogramComparisonOperator)
            ? (params.operator as THistogramComparisonOperator)
            : 'equal',
        proximity:
            params.proximity === undefined || params.proximity === null
                ? undefined
                : Math.max(0, clampNumber(params.proximity, 5, 0, 1e9)),
        steps: type === 'sequence' ? sanitizeSteps(params.steps) : [],
        withinObservations: Math.max(
            1,
            Math.round(clampNumber(params.withinObservations, 30, 1, HISTOGRAM_AUTOMATION_HISTORY_LIMIT))
        ),
        persistObservations: Math.max(
            1,
            Math.round(clampNumber(params.persistObservations, 1, 1, HISTOGRAM_AUTOMATION_HISTORY_LIMIT))
        ),
    };
    if (rawParams && rawParams.value === undefined) delete sanitizedParams.value;
    return {
        id: sanitizeId(source.id, nextHistogramAutomationId('cond')),
        enabled: source.enabled !== false,
        type,
        categories,
        negate: source.negate === true,
        params: sanitizedParams,
    };
}

const sanitizeGroup = (raw: unknown): THistogramAutomationGroup | null => {
    if (!raw || typeof raw !== 'object') return null;
    const source = raw as Record<string, unknown>;
    const role = ROLES.has(source.role as THistogramAutomationRole)
        ? (source.role as THistogramAutomationRole)
        : 'major';
    const conditions = Array.isArray(source.conditions)
        ? source.conditions
              .slice(0, HISTOGRAM_AUTOMATION_MAX_CONDITIONS)
              .map(sanitizeCondition)
              .filter((c): c is THistogramAutomationCondition => c !== null)
        : [];
    return {
        id: sanitizeId(source.id, nextHistogramAutomationId('grp')),
        role,
        logic: GROUP_LOGICS.has(source.logic as THistogramAutomationGroupLogic)
            ? (source.logic as THistogramAutomationGroupLogic)
            : 'AND',
        negate: source.negate === true,
        conditions,
    };
};

const sanitizeExpiry = (raw: unknown): THistogramAutomationExpiry => {
    const fallback = createDefaultHistogramAutomationExpiry();
    if (!raw || typeof raw !== 'object') return fallback;
    const source = raw as Record<string, unknown>;
    const mode = EXPIRY_MODES.has(source.mode as THistogramAutomationExpiryMode)
        ? (source.mode as THistogramAutomationExpiryMode)
        : fallback.mode;
    return {
        mode,
        observations: Math.max(
            1,
            Math.round(clampNumber(source.observations, fallback.observations, 1, HISTOGRAM_AUTOMATION_HISTORY_LIMIT))
        ),
        durationSeconds: Math.max(
            1,
            Math.round(clampNumber(source.durationSeconds, fallback.durationSeconds, 1, 86400))
        ),
        thresholdCategory:
            typeof source.thresholdCategory === 'string' && source.thresholdCategory.trim() !== ''
                ? source.thresholdCategory.trim().slice(0, 64)
                : null,
        thresholdValue: clampNumber(source.thresholdValue, fallback.thresholdValue, -100, 1000),
        thresholdDirection: source.thresholdDirection === 'above' ? 'above' : 'below',
    };
};

const sanitizeStrategy = (raw: unknown): THistogramAutomationStrategy | null => {
    if (!raw || typeof raw !== 'object') return null;
    const source = raw as Record<string, unknown>;
    const template = HISTOGRAM_AUTOMATION_TEMPLATE_ORDER.includes(source.template as THistogramAutomationTemplateId)
        ? (source.template as THistogramAutomationTemplateId)
        : 'custom';
    const fallback = createDefaultHistogramAutomationStrategy(template);
    const groups = Array.isArray(source.groups)
        ? source.groups
              .slice(0, HISTOGRAM_AUTOMATION_MAX_GROUPS)
              .map(sanitizeGroup)
              .filter((g): g is THistogramAutomationGroup => g !== null)
        : fallback.groups;
    return {
        id: sanitizeId(source.id, nextHistogramAutomationId('strat')),
        enabled: source.enabled === true,
        template,
        label:
            typeof source.label === 'string' && source.label.trim() !== ''
                ? source.label.trim().slice(0, 80)
                : fallback.label,
        combine: GROUP_LOGICS.has(source.combine as THistogramAutomationGroupLogic)
            ? (source.combine as THistogramAutomationGroupLogic)
            : 'AND',
        groups: groups.length ? groups : fallback.groups,
        agreementLookback: Math.max(
            1,
            Math.round(clampNumber(source.agreementLookback, 3, 1, HISTOGRAM_AUTOMATION_HISTORY_LIMIT))
        ),
        stabilityTolerance: Math.max(0, clampNumber(source.stabilityTolerance, 1, 0, 100)),
        neutralRole:
            source.neutralRole && ROLES.has(source.neutralRole as THistogramAutomationRole)
                ? (source.neutralRole as THistogramAutomationRole)
                : null,
        expiry: sanitizeExpiry(source.expiry),
    };
};

/** Deep sanitizer used by the Trading Lab config persistence layer —
 * unknown fields are dropped, values clamped, identities preserved. */
export const normalizeHistogramAutomationSettings = (raw: unknown): THistogramAutomationSettings => {
    const fallback = createDefaultHistogramAutomationSettings();
    if (!raw || typeof raw !== 'object') return fallback;
    const source = raw as Record<string, unknown>;
    const strategies = Array.isArray(source.strategies)
        ? source.strategies
              .slice(0, HISTOGRAM_AUTOMATION_MAX_STRATEGIES)
              .map(sanitizeStrategy)
              .filter((s): s is THistogramAutomationStrategy => s !== null)
        : [];
    return {
        enabled: source.enabled === true,
        autoExecute: source.autoExecute === true,
        reEntryPolicy: RE_ENTRY_POLICIES.has(source.reEntryPolicy as THistogramAutomationReEntryPolicy)
            ? (source.reEntryPolicy as THistogramAutomationReEntryPolicy)
            : 'single',
        strategies,
    };
};

// ─── Engine state + evaluation ──────────────────────────────────────────
export type THistogramAutomationEngineSnapshot = {
    obsIndex: number;
    values: Record<string, number | null>;
};

export type THistogramAutomationObservation = {
    /** Current percentage per configured category key (null = unavailable). */
    values: Record<string, number | null>;
    /** Roles whose required histogram data is currently resolvable. */
    availableRoles: THistogramAutomationRole[];
    nowMs: number;
};

export type THistogramAutomationStrategyEvaluation = {
    id: string;
    template: THistogramAutomationTemplateId;
    outcome: boolean;
    justQualified: boolean;
    /** Per-group outcomes after role availability + negation. */
    groupOutcomes: Record<string, boolean>;
    /** True when every non-confirmation group holds but the confirmation leg does not. */
    awaitingConfirmation: boolean;
    /** True when at least one group holds while the strategy is not qualified. */
    partiallyQualified: boolean;
    conditionLabels: string[];
};

export type THistogramAutomationEvaluation = {
    obsIndex: number;
    strategies: THistogramAutomationStrategyEvaluation[];
    liveQualified: boolean;
};

type EngineStrategyState = {
    outcome: boolean;
    groupSeqStage: number;
    conditionStreaks: Map<string, number>;
    sequenceProgress: Map<string, { step: number; startedAt: number }>;
};

export type THistogramAutomationEngineState = {
    obsIndex: number;
    history: THistogramAutomationEngineSnapshot[];
    strategyStates: Map<string, EngineStrategyState>;
};

export const createHistogramAutomationEngineState = (): THistogramAutomationEngineState => ({
    obsIndex: 0,
    history: [],
    strategyStates: new Map(),
});

const HISTORY_WINDOW = 400;

// Category series over the last `length` observations; null when any
// required observation lacks a value for the category (insufficient data
// must never be interpreted as a percentage).
const categorySeries = (
    history: THistogramAutomationEngineSnapshot[],
    key: string,
    length: number
): number[] | null => {
    if (length <= 0 || history.length < length) return null;
    const series: number[] = new Array(length);
    for (let i = 0; i < length; i += 1) {
        const value = history[history.length - length + i].values[key];
        if (value === null || value === undefined || !Number.isFinite(value)) return null;
        series[i] = value;
    }
    return series;
};

const directionOf = (series: number[] | null, lookback: number, deadband: number): -1 | 0 | 1 => {
    if (!series || series.length < lookback + 1) return 0;
    const delta = series[series.length - 1] - series[series.length - 1 - lookback];
    if (delta > deadband) return 1;
    if (delta < -deadband) return -1;
    return 0;
};

const isStableSeries = (series: number[] | null, observations: number, tolerance: number): boolean => {
    if (!series || series.length < observations) return false;
    const window = series.slice(-observations);
    return Math.max(...window) - Math.min(...window) <= tolerance;
};

// Raw (pre-persist, pre-negation) truth of one condition at the current
// observation. Every branch works exclusively on real recorded history.
const evaluateConditionRaw = (
    condition: THistogramAutomationCondition,
    state: THistogramAutomationEngineState,
    strategyState: EngineStrategyState
): { truth: boolean; insufficient: boolean } => {
    const { history } = state;
    const params = condition.params;
    const categories = condition.categories;
    switch (condition.type) {
        case 'threshold_above':
        case 'threshold_below':
        case 'threshold_equal':
        case 'threshold_within':
        case 'threshold_outside':
        case 'reach_minimum':
        case 'reach_maximum': {
            const series = categorySeries(history, categories[0] ?? '', 1);
            if (!series) return { truth: false, insufficient: true };
            const value = series[series.length - 1];
            let truth = false;
            switch (condition.type) {
                case 'threshold_above':
                    truth = value > (params.value ?? 50);
                    break;
                case 'threshold_below':
                    truth = value < (params.value ?? 50);
                    break;
                case 'threshold_equal':
                    truth = Math.abs(value - (params.value ?? 50)) <= (params.tolerance ?? 1);
                    break;
                case 'threshold_within': {
                    const lo = Math.min(params.value ?? 0, params.secondValue ?? 100);
                    const hi = Math.max(params.value ?? 0, params.secondValue ?? 100);
                    truth = value >= lo && value <= hi;
                    break;
                }
                case 'threshold_outside': {
                    const lo = Math.min(params.value ?? 0, params.secondValue ?? 100);
                    const hi = Math.max(params.value ?? 0, params.secondValue ?? 100);
                    truth = value < lo || value > hi;
                    break;
                }
                case 'reach_minimum':
                    truth = value <= (params.value ?? 50);
                    break;
                case 'reach_maximum':
                    truth = value >= (params.value ?? 50);
                    break;
            }
            return { truth, insufficient: false };
        }
        case 'rising':
        case 'falling': {
            const lookback = Math.max(1, params.lookback ?? 3);
            const series = categorySeries(history, categories[0] ?? '', lookback + 1);
            if (!series) return { truth: false, insufficient: true };
            const delta = series[series.length - 1] - series[0];
            const minChange = Math.max(0, params.value ?? 0);
            const truth = condition.type === 'rising' ? delta > minChange : delta < -minChange;
            return { truth, insufficient: false };
        }
        case 'crossing_up':
        case 'crossing_down': {
            const series = categorySeries(history, categories[0] ?? '', 2);
            if (!series) return { truth: false, insufficient: true };
            const threshold = params.threshold ?? 50;
            const prev = series[0];
            const last = series[1];
            const truth =
                condition.type === 'crossing_up'
                    ? prev <= threshold && last > threshold
                    : prev >= threshold && last < threshold;
            return { truth, insufficient: false };
        }
        case 'moved_above':
        case 'moved_below': {
            const lookback = Math.max(1, params.lookback ?? 5);
            const series = categorySeries(history, categories[0] ?? '', lookback + 1);
            if (!series) return { truth: false, insufficient: true };
            const threshold = params.threshold ?? 30;
            const window = series.slice(0, -1);
            const last = series[series.length - 1];
            const truth =
                condition.type === 'moved_above'
                    ? Math.min(...window) < threshold && last > threshold
                    : Math.max(...window) > threshold && last < threshold;
            return { truth, insufficient: false };
        }
        case 'approaching_equality': {
            const lookback = Math.max(1, params.lookback ?? 1);
            const a = categorySeries(history, categories[0] ?? '', lookback + 1);
            const b = categorySeries(history, categories[1] ?? '', lookback + 1);
            if (!a || !b) return { truth: false, insufficient: true };
            const gapNow = Math.abs(a[a.length - 1] - b[b.length - 1]);
            const gapBefore = Math.abs(a[0] - b[0]);
            const narrowing = gapNow < gapBefore;
            const withinProximity = params.proximity === undefined || gapNow <= params.proximity;
            return { truth: narrowing && withinProximity, insufficient: false };
        }
        case 'equal_within_tolerance': {
            if (categories.length < 2) return { truth: false, insufficient: true };
            const series = categories.map(key => categorySeries(history, key, 1));
            if (series.some(s => !s)) return { truth: false, insufficient: true };
            const values = series.map(s => (s as number[])[0]);
            const tolerance = Math.max(0, params.tolerance ?? 1);
            let truth = true;
            for (let i = 0; i < values.length && truth; i += 1) {
                for (let j = i + 1; j < values.length; j += 1) {
                    if (Math.abs(values[i] - values[j]) > tolerance) {
                        truth = false;
                        break;
                    }
                }
            }
            return { truth, insufficient: false };
        }
        case 'difference_trend': {
            const lookback = Math.max(1, params.lookback ?? 3);
            const a = categorySeries(history, categories[0] ?? '', lookback + 1);
            const b = categorySeries(history, categories[1] ?? '', lookback + 1);
            if (!a || !b) return { truth: false, insufficient: true };
            const gapNow = Math.abs(a[a.length - 1] - b[b.length - 1]);
            const gapBefore = Math.abs(a[0] - b[0]);
            const truth = params.direction === 'widening' ? gapNow > gapBefore : gapNow < gapBefore;
            return { truth, insufficient: false };
        }
        case 'persist_relation': {
            const observations = Math.max(1, params.observations ?? 3);
            const series = categorySeries(history, categories[0] ?? '', observations);
            if (!series) return { truth: false, insufficient: true };
            const lo = Math.min(params.value ?? 0, params.secondValue ?? 100);
            const hi = Math.max(params.value ?? 0, params.secondValue ?? 100);
            const holds = series.every(value => {
                if (params.relation === 'below') return value < (params.value ?? 50);
                if (params.relation === 'within') return value >= lo && value <= hi;
                return value > (params.value ?? 50);
            });
            return { truth: holds, insufficient: false };
        }
        case 'change_amount': {
            const lookback = Math.max(1, params.lookback ?? 3);
            const series = categorySeries(history, categories[0] ?? '', lookback + 1);
            if (!series) return { truth: false, insufficient: true };
            const amount = Math.max(0, params.value ?? 0);
            const totalDelta = Math.abs(series[series.length - 1] - series[0]);
            const truth = params.mode === 'rate' ? totalDelta >= amount * lookback : totalDelta >= amount;
            return { truth, insufficient: false };
        }
        case 'reversal': {
            const lookback = Math.max(2, params.lookback ?? 5);
            const series = categorySeries(history, categories[0] ?? '', lookback + 1);
            if (!series) return { truth: false, insufficient: true };
            const threshold = params.threshold ?? 50;
            const window = series.slice(0, -1);
            const last = series[series.length - 1];
            const previous = window[window.length - 1];
            const truth =
                params.direction === 'down_then_up'
                    ? Math.max(...window) >= threshold && last > previous
                    : Math.min(...window) <= threshold && last < previous;
            return { truth, insufficient: false };
        }
        case 'stable': {
            const observations = Math.max(2, params.observations ?? 3);
            const series = categorySeries(history, categories[0] ?? '', observations);
            if (!series) return { truth: false, insufficient: true };
            const truth = isStableSeries(series, observations, Math.max(0, params.tolerance ?? 1));
            return { truth, insufficient: false };
        }
        case 'sequence': {
            // Sequence truth is edge-managed inside evaluateCondition's caller
            // via sequenceProgress — the raw check here reports the pending
            // step's truth so the state machine can advance.
            const steps = params.steps ?? [];
            if (!steps.length) return { truth: false, insufficient: false };
            const progressState = strategyState.sequenceProgress.get(condition.id) ?? {
                step: 0,
                startedAt: state.obsIndex,
            };
            const within = Math.max(1, params.withinObservations ?? 30);
            if (progressState.step > 0 && state.obsIndex - progressState.startedAt > within) {
                progressState.step = 0;
                progressState.startedAt = state.obsIndex;
            }
            strategyState.sequenceProgress.set(condition.id, progressState);
            const stepCondition = steps[progressState.step];
            if (!stepCondition || !stepCondition.enabled) return { truth: false, insufficient: false };
            const stepEvaluation = evaluateConditionRaw(stepCondition, state, strategyState);
            const stepTruth = stepEvaluation.truth !== stepCondition.negate && !stepEvaluation.insufficient;
            if (stepTruth) {
                const nextStep = progressState.step + 1;
                if (nextStep >= steps.length) {
                    strategyState.sequenceProgress.set(condition.id, { step: 0, startedAt: state.obsIndex });
                    return { truth: true, insufficient: false };
                }
                strategyState.sequenceProgress.set(condition.id, {
                    step: nextStep,
                    startedAt: progressState.startedAt,
                });
            }
            return { truth: false, insufficient: false };
        }
        case 'comparison': {
            if (categories.length < 2) return { truth: false, insufficient: true };
            const operator = params.operator ?? 'equal';
            // Point-in-time operators compare the latest values only;
            // trend/crossing/joint-movement operators need the lookback.
            const pointOperator =
                operator === 'equal' ||
                operator === 'not_equal' ||
                operator === 'greater_than' ||
                operator === 'greater_or_equal' ||
                operator === 'less_than' ||
                operator === 'less_or_equal';
            const lookback = Math.max(1, params.lookback ?? 1);
            const a = categorySeries(history, categories[0], pointOperator ? 1 : lookback + 1);
            const b = categorySeries(history, categories[1], pointOperator ? 1 : lookback + 1);
            if (!a || !b) return { truth: false, insufficient: true };
            const aNow = a[a.length - 1];
            const bNow = b[b.length - 1];
            const aPrev = a[0];
            const bPrev = b[0];
            const tolerance = Math.max(0, params.tolerance ?? 1);
            let truth = false;
            switch (operator) {
                case 'equal':
                    truth = Math.abs(aNow - bNow) <= tolerance;
                    break;
                case 'not_equal':
                    truth = Math.abs(aNow - bNow) > tolerance;
                    break;
                case 'greater_than':
                    truth = aNow > bNow + tolerance;
                    break;
                case 'greater_or_equal':
                    truth = aNow >= bNow - tolerance;
                    break;
                case 'less_than':
                    truth = aNow < bNow - tolerance;
                    break;
                case 'less_or_equal':
                    truth = aNow <= bNow + tolerance;
                    break;
                case 'approaching_equality':
                    truth = Math.abs(aNow - bNow) < Math.abs(aPrev - bPrev);
                    break;
                case 'crossing_equality':
                    truth = (aPrev <= bPrev && aNow > bNow) || (aPrev >= bPrev && aNow < bNow);
                    break;
                case 'difference_increasing':
                    truth = Math.abs(aNow - bNow) > Math.abs(aPrev - bPrev);
                    break;
                case 'difference_decreasing':
                    truth = Math.abs(aNow - bNow) < Math.abs(aPrev - bPrev);
                    break;
                case 'both_rising':
                    truth = directionOf(a, lookback, 0) === 1 && directionOf(b, lookback, 0) === 1;
                    break;
                case 'both_falling':
                    truth = directionOf(a, lookback, 0) === -1 && directionOf(b, lookback, 0) === -1;
                    break;
                case 'opposite_directions': {
                    const dirA = directionOf(a, lookback, 0);
                    const dirB = directionOf(b, lookback, 0);
                    truth = dirA !== 0 && dirB !== 0 && dirA !== dirB;
                    break;
                }
                case 'one_stable_other_moves': {
                    const dirA = directionOf(a, lookback, tolerance);
                    const dirB = directionOf(b, lookback, tolerance);
                    truth = (dirA === 0 && dirB !== 0) || (dirB === 0 && dirA !== 0);
                    break;
                }
            }
            return { truth, insufficient: false };
        }
        default:
            return { truth: false, insufficient: false };
    }
};

// Persist + negate resolution: a condition with persistObservations = N is
// satisfied only after its raw truth held for N consecutive observations.
const evaluateCondition = (
    condition: THistogramAutomationCondition,
    state: THistogramAutomationEngineState,
    strategyState: EngineStrategyState
): boolean => {
    if (!condition.enabled) return false;
    const raw = evaluateConditionRaw(condition, state, strategyState);
    const required = Math.max(1, condition.params.persistObservations ?? 1);
    let satisfied: boolean;
    if (raw.insufficient) {
        satisfied = false;
        strategyState.conditionStreaks.set(condition.id, 0);
    } else {
        const streak = strategyState.conditionStreaks.get(condition.id) ?? 0;
        const nextStreak = raw.truth ? streak + 1 : 0;
        strategyState.conditionStreaks.set(condition.id, nextStreak);
        satisfied = nextStreak >= required;
    }
    return condition.negate ? !satisfied : satisfied;
};

const evaluateGroup = (
    group: THistogramAutomationGroup,
    state: THistogramAutomationEngineState,
    strategyState: EngineStrategyState,
    availableRoles: THistogramAutomationRole[]
): boolean => {
    if (group.role !== 'any' && !availableRoles.includes(group.role)) return false;
    const enabled = group.conditions.filter(condition => condition.enabled);
    let outcome: boolean;
    if (!enabled.length) {
        outcome = false;
    } else if (group.logic === 'AND') {
        outcome = enabled.every(condition => evaluateCondition(condition, state, strategyState));
    } else if (group.logic === 'OR') {
        outcome = enabled.some(condition => evaluateCondition(condition, state, strategyState));
    } else {
        // SEQUENCE — the group's enabled conditions must become true in
        // order. The group fires only on the observation the final step
        // completes; progress then restarts.
        const stageKey = `group:${group.id}`;
        const progress = strategyState.sequenceProgress.get(stageKey) ?? { step: 0, startedAt: state.obsIndex };
        outcome = false;
        const stepCondition = enabled[progress.step];
        if (stepCondition) {
            const raw = evaluateConditionRaw(stepCondition, state, strategyState);
            if (raw.truth && !raw.insufficient) {
                const nextStep = progress.step + 1;
                if (nextStep >= enabled.length) {
                    strategyState.sequenceProgress.set(stageKey, { step: 0, startedAt: state.obsIndex });
                    outcome = true;
                } else {
                    strategyState.sequenceProgress.set(stageKey, { step: nextStep, startedAt: progress.startedAt });
                }
            } else {
                strategyState.sequenceProgress.set(stageKey, progress);
            }
        } else {
            strategyState.sequenceProgress.set(stageKey, progress);
        }
    }
    return group.negate ? !outcome : outcome;
};

const collectConditionLabels = (strategy: THistogramAutomationStrategy): string[] => {
    const labels: string[] = [];
    strategy.groups.forEach(group => {
        group.conditions.forEach(condition => {
            if (condition.enabled) labels.push(HISTOGRAM_AUTOMATION_CONDITION_META[condition.type].label);
        });
    });
    return labels;
};

const evaluateStrategy = (
    strategy: THistogramAutomationStrategy,
    state: THistogramAutomationEngineState,
    strategyState: EngineStrategyState,
    availableRoles: THistogramAutomationRole[]
): THistogramAutomationStrategyEvaluation => {
    const spec = HISTOGRAM_AUTOMATION_TEMPLATES[strategy.template] ?? HISTOGRAM_AUTOMATION_TEMPLATES.custom;
    const groupOutcomes: Record<string, boolean> = {};
    strategy.groups.forEach(group => {
        groupOutcomes[group.id] = evaluateGroup(group, state, strategyState, availableRoles);
    });
    const missingRequired = spec.requiredRoles.some(role => !availableRoles.includes(role));
    const hasOptional = !spec.optionalRoles || spec.optionalRoles.some(role => availableRoles.includes(role));
    const hasConditions = strategy.groups.some(group => group.conditions.some(condition => condition.enabled));
    const templateAvailable = !missingRequired && hasOptional && (spec.requiredRoles.length > 0 || hasConditions);

    const outcomes = strategy.groups.map(group => groupOutcomes[group.id]);
    let combineOutcome: boolean;
    if (!strategy.groups.length) {
        combineOutcome = false;
    } else if (strategy.combine === 'AND') {
        combineOutcome = outcomes.every(Boolean);
    } else if (strategy.combine === 'OR') {
        combineOutcome = outcomes.some(Boolean);
    } else {
        // Ordered SEQUENCE across groups — groups must hold in array order.
        if (strategyState.groupSeqStage >= strategy.groups.length) strategyState.groupSeqStage = 0;
        while (
            strategyState.groupSeqStage < strategy.groups.length &&
            groupOutcomes[strategy.groups[strategyState.groupSeqStage].id]
        ) {
            strategyState.groupSeqStage += 1;
        }
        combineOutcome = strategyState.groupSeqStage >= strategy.groups.length;
        if (combineOutcome) strategyState.groupSeqStage = 0;
    }

    // Directional agreement (Q–T, X) — every participating role's latest
    // movement must share one direction.
    let agreementOk = true;
    if (spec.needsAgreement) {
        const participatingRoles = Array.from(
            new Set(strategy.groups.map(group => group.role).filter(role => role !== 'any'))
        ).filter(role => role !== spec.neutralRole);
        const lookback = Math.max(1, strategy.agreementLookback);
        let direction: -1 | 0 | 1 = 0;
        agreementOk = participatingRoles.length > 0;
        for (const role of participatingRoles) {
            const roleCategories = strategy.groups
                .filter(group => group.role === role)
                .flatMap(group =>
                    group.conditions.flatMap(condition => (condition.enabled ? condition.categories : []))
                );
            if (!roleCategories.length) {
                agreementOk = false;
                break;
            }
            let roleDirection: -1 | 0 | 1 = 0;
            for (const key of roleCategories) {
                const series = categorySeries(state.history, key, lookback + 1);
                const dir = directionOf(series, lookback, strategy.stabilityTolerance);
                if (dir === 0) continue;
                if (roleDirection === 0) roleDirection = dir;
                else if (roleDirection !== dir) {
                    roleDirection = 0;
                    break;
                }
            }
            if (roleDirection === 0) {
                agreementOk = false;
                break;
            }
            if (direction === 0) direction = roleDirection;
            else if (direction !== roleDirection) {
                agreementOk = false;
                break;
            }
        }
    }

    // Neutral role (R/S/T) — the neutral role's categories must be stable.
    let neutralOk = true;
    if (spec.neutralRole) {
        const neutralCategories = strategy.groups
            .filter(group => group.role === spec.neutralRole)
            .flatMap(group => group.conditions.flatMap(condition => (condition.enabled ? condition.categories : [])));
        const neutralWindow = Math.max(2, strategy.agreementLookback + 1);
        if (!neutralCategories.length) {
            neutralOk = false;
        } else {
            neutralOk = neutralCategories.every(key =>
                isStableSeries(
                    categorySeries(state.history, key, neutralWindow),
                    neutralWindow,
                    strategy.stabilityTolerance
                )
            );
        }
    }

    const outcome = templateAvailable && combineOutcome && agreementOk && neutralOk;
    const justQualified = outcome && !strategyState.outcome;
    strategyState.outcome = outcome;

    const confirmGroupId = spec.confirmRole
        ? (strategy.groups.find(group => group.role === spec.confirmRole)?.id ?? null)
        : null;
    const nonConfirmGroups = confirmGroupId
        ? strategy.groups.filter(group => group.id !== confirmGroupId)
        : strategy.groups;
    const confirmGroupOutcome = confirmGroupId ? groupOutcomes[confirmGroupId] : undefined;
    const awaitingConfirmation =
        !outcome &&
        confirmGroupId !== null &&
        nonConfirmGroups.length > 0 &&
        nonConfirmGroups.every(group => groupOutcomes[group.id]) &&
        confirmGroupOutcome === false;
    const partiallyQualified = !outcome && outcomes.some(Boolean);

    return {
        id: strategy.id,
        template: strategy.template,
        outcome,
        justQualified,
        groupOutcomes,
        awaitingConfirmation,
        partiallyQualified,
        conditionLabels: collectConditionLabels(strategy),
    };
};

/**
 * Advance the engine by one observation. All mutable state lives inside the
 * engine state object; everything else is treated as read-only.
 */
export const observeHistogramAutomation = (
    state: THistogramAutomationEngineState,
    observation: THistogramAutomationObservation,
    settings: THistogramAutomationSettings
): THistogramAutomationEvaluation => {
    state.obsIndex += 1;
    state.history.push({ obsIndex: state.obsIndex, values: { ...observation.values } });
    if (state.history.length > HISTORY_WINDOW) state.history.splice(0, state.history.length - HISTORY_WINDOW);

    const enabledStrategies = settings.strategies.filter(strategy => strategy.enabled);
    const evaluations: THistogramAutomationStrategyEvaluation[] = [];
    for (const strategy of enabledStrategies) {
        let strategyState = state.strategyStates.get(strategy.id);
        if (!strategyState) {
            strategyState = {
                outcome: false,
                groupSeqStage: 0,
                conditionStreaks: new Map(),
                sequenceProgress: new Map(),
            };
            state.strategyStates.set(strategy.id, strategyState);
        }
        evaluations.push(evaluateStrategy(strategy, state, strategyState, observation.availableRoles));
    }

    return {
        obsIndex: state.obsIndex,
        strategies: evaluations,
        liveQualified: evaluations.some(evaluation => evaluation.outcome),
    };
};

// ─── Availability + gate helpers ────────────────────────────────────────
export const templateAvailableForRoles = (
    template: THistogramAutomationTemplateId,
    availableRoles: THistogramAutomationRole[],
    hasAnyCondition = true
): boolean => {
    const spec = HISTOGRAM_AUTOMATION_TEMPLATES[template] ?? HISTOGRAM_AUTOMATION_TEMPLATES.custom;
    if (spec.requiredRoles.some(role => !availableRoles.includes(role))) return false;
    if (spec.optionalRoles && !spec.optionalRoles.some(role => availableRoles.includes(role))) return false;
    if (spec.requiredRoles.length === 0 && !hasAnyCondition) return false;
    return true;
};

/** Gate predicate for the existing execution pipeline: when this returns
 * true, fireTrade purchases only on a live histogram automation signal. */
export const isHistogramAutomationExecutionGateActive = (
    automation: THistogramAutomationSettings | undefined
): boolean => Boolean(automation && automation.enabled && automation.autoExecute);
