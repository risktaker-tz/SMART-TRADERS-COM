import { ContractTypeConfig, DigitContractType } from './digit-trading-engine';

/**
 * Live configuration auto-commit boundary — pure helpers.
 *
 * Lifecycle enforced across every eligible Trading Lab tool:
 *
 *   USER EDITS → AUTO-COMMIT (instant) → NEXT EXECUTION → SNAPSHOT
 *
 * There is no Save button. The commit boundary is the edit itself:
 *   - Discrete controls (buttons, toggles, dropdowns, checkboxes) commit
 *     the instant they are clicked or changed.
 *   - Typed values (numeric/text fields) commit the moment the user
 *     finishes editing and leaves the field (blur / Enter). While typing
 *     there is no effect yet — keystrokes stay input-local.
 *
 * Three strictly separated layers:
 *   A. EDIT       — what the user is currently typing (input-local, never read by the engine)
 *   B. COMMITTED  — the instantly committed configuration (configsRef)
 *   C. SNAPSHOT   — the immutable config captured when an execution starts
 *
 * Strategy Builder is explicitly excluded: it keeps its original
 * immediate-commit behaviour and is never routed through the draft layer.
 */

/** Contract types managed by the live draft/commit architecture. */
export function isLiveConfigManagedTool(ct: DigitContractType): boolean {
    return ct !== 'strategy_builder';
}

/** Apply a form patch to a draft config. Returns a new object — never mutates. */
export function applyConfigPatch(draft: ContractTypeConfig, patch: Partial<ContractTypeConfig>): ContractTypeConfig {
    return { ...draft, ...patch };
}

/**
 * Atomically promote a tool draft into the committed config record.
 * The whole tool config is replaced in one shot so the execution engine can
 * never observe a partial mixture (e.g. new stake with old duration).
 */
export function resolveCommittedConfigs(
    configs: Record<DigitContractType, ContractTypeConfig>,
    ct: DigitContractType,
    draft: ContractTypeConfig
): Record<DigitContractType, ContractTypeConfig> {
    return { ...configs, [ct]: draft };
}

/** True when the draft differs from the committed configuration. */
export function isConfigDraftDirty(
    committed: ContractTypeConfig | undefined,
    draft: ContractTypeConfig | undefined
): boolean {
    if (committed === draft) return false;
    if (!committed || !draft) return committed !== draft;
    return JSON.stringify(committed) !== JSON.stringify(draft);
}

/** Monotonic configuration version — bumped once per successful commit. */
export function nextConfigVersion(current: number | undefined): number {
    return (current || 0) + 1;
}

/**
 * Sanitize a settled numeric field edit. This runs ONCE, when the user
 * leaves the field (blur / Enter) — it never fights the user while they
 * are typing. The user's input is respected and softly clamped into the
 * valid range instead of being hard-replaced:
 *   - empty or unparseable text → `fallback` (the previous committed value,
 *     so an invalid edit never partially commits)
 *   - below min → min, above max → max (soft clamp using the user's input)
 */
export function sanitizeNumberInput(raw: string, min: number, max: number | undefined, fallback: number): number {
    const trimmed = raw.trim();
    if (trimmed === '') return fallback;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return fallback;
    if (parsed < min) return min;
    if (max !== undefined && parsed > max) return max;
    return parsed;
}

/**
 * Commit-time side effect inherited from the legacy edit-time handlers:
 * turning auto-purchase OFF while the tool is running stops that tool's bot
 * (the original edit-time behaviour of the Over/Under and Even/Odd tool
 * onConfigChange wrappers, now applied at the instant auto-commit boundary).
 */
export function shouldStopToolAfterCommit(
    prev: ContractTypeConfig,
    next: ContractTypeConfig,
    isRunning: boolean
): boolean {
    if (!isRunning) return false;
    if (prev.overUnderAutoPurchase === true && next.overUnderAutoPurchase === false) return true;
    if (prev.evenOddAutoPurchase === true && next.evenOddAutoPurchase === false) return true;
    return false;
}

/** Zeroed version record for every contract type. */
export function createInitialConfigVersions(): Record<DigitContractType, number> {
    return {
        over_under: 0,
        over_under_tool: 0,
        even_odd_tool: 0,
        gap_pattern_ranking: 0,
        even_odd: 0,
        matches_differs: 0,
        matches_tool: 0,
        differs_tool: 0,
        rise_fall: 0,
        rise_fall_tool: 0,
        only_ups_downs: 0,
        strategy_builder: 0,
        advanced_over_under_pro: 0,
    };
}
