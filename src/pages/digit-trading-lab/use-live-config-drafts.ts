import { useCallback, useRef, useState } from 'react';
import { ContractTypeConfig, DigitContractType } from './digit-trading-engine';
import {
    applyConfigPatch,
    createInitialConfigVersions,
    isConfigDraftDirty,
    isLiveConfigManagedTool,
    nextConfigVersion,
    resolveCommittedConfigs,
} from './live-config';

export interface LiveConfigDraftsOptions {
    /** Read the authoritative committed configs (the engine's source of truth). */
    getCommittedConfigs: () => Record<DigitContractType, ContractTypeConfig>;
    /** Drafts seeded from the initial committed configs. */
    initialDrafts: Record<DigitContractType, ContractTypeConfig>;
    /**
     * Promote a commit: the caller must synchronously apply `nextConfigs`
     * to the committed layer (configsRef + persistence + React state) so the
     * next eligible execution reads it. Runs only for managed tools.
     */
    onCommit: (
        ct: DigitContractType,
        nextConfigs: Record<DigitContractType, ContractTypeConfig>,
        prevToolConfig: ContractTypeConfig,
        nextToolConfig: ContractTypeConfig,
        version: number
    ) => void;
    /** Legacy immediate-commit path — used exclusively by Strategy Builder. */
    onLegacyImmediateUpdate: (ct: DigitContractType, patch: Partial<ContractTypeConfig>) => void;
}

/**
 * Auto-commit controller for the Trading Lab live-configuration lifecycle.
 *
 * - `updateConfig(ct, patch)` is the instant commit boundary. Every settled
 *   user edit — a button click, a toggle, a dropdown change, or a numeric
 *   field the user has just left (the input layer only notifies on
 *   blur/Enter) — atomically promotes the complete tool configuration into
 *   the committed layer in one shot. There is no Save button: the next
 *   eligible execution reads the new configuration immediately.
 * - Commits resolve synchronously and in order, so the latest settled edit
 *   always wins (race-safe under rapid clicking and rapid field commits).
 * - `markExecutionSnapshot(ct)` records the committed config version an
 *   execution consumed. The engine additionally holds its own immutable
 *   config local for the whole purchase lifecycle, so a currently executing
 *   contract is never mutated by later edits.
 *
 * Money-management session state is intentionally NOT owned here: committing
 * a configuration never resets martingale/recovery progression.
 */
export function useLiveConfigDrafts(options: LiveConfigDraftsOptions) {
    const optionsRef = useRef(options);
    optionsRef.current = options;

    const [draftConfigs, setDraftConfigs] = useState<Record<DigitContractType, ContractTypeConfig>>(() => ({
        ...options.initialDrafts,
    }));
    const draftConfigsRef = useRef(draftConfigs);
    const configVersionsRef = useRef<Record<DigitContractType, number>>(createInitialConfigVersions());
    const executionConfigVersionsRef = useRef<Record<DigitContractType, number>>(createInitialConfigVersions());

    /**
     * Atomically promote one tool's draft into the committed layer. The whole
     * tool config swaps in one shot so the execution engine can never observe
     * a partial mixture (e.g. a new stake combined with an old duration).
     * Returns true when a commit actually happened.
     */
    const promoteDraftToCommitted = (ct: DigitContractType): boolean => {
        const committedConfigs = optionsRef.current.getCommittedConfigs();
        const prevToolConfig = committedConfigs[ct];
        const draftToolConfig = draftConfigsRef.current[ct];
        if (!prevToolConfig || !draftToolConfig) return false;
        if (!isConfigDraftDirty(prevToolConfig, draftToolConfig)) return false;
        const nextConfigs = resolveCommittedConfigs(committedConfigs, ct, draftToolConfig);
        const version = nextConfigVersion(configVersionsRef.current[ct]);
        configVersionsRef.current = { ...configVersionsRef.current, [ct]: version };
        optionsRef.current.onCommit(ct, nextConfigs, prevToolConfig, draftToolConfig, version);
        return true;
    };

    /**
     * User-edit write path — mirrors the original single-funnel `updateConfig`
     * signature so every existing control keeps working unchanged. The edit
     * lands in the display (draft) layer and is promoted to the committed
     * layer INSTANTLY, in the same synchronous call: clicks, toggles and
     * dropdown changes take effect for the very next execution, and typed
     * values take effect the moment the user leaves the field (the input
     * components never call this while the user is still typing).
     */
    const updateConfig = useCallback((ct: DigitContractType, patch: Partial<ContractTypeConfig>) => {
        if (!isLiveConfigManagedTool(ct)) {
            optionsRef.current.onLegacyImmediateUpdate(ct, patch);
            return;
        }
        const prev = draftConfigsRef.current;
        const next = { ...prev, [ct]: applyConfigPatch(prev[ct], patch) };
        draftConfigsRef.current = next;
        setDraftConfigs(next);
        // Instant auto-commit — no Save step, no delay.
        promoteDraftToCommitted(ct);
    }, []);

    /**
     * Immediate-commit path for execution-targeting actions that must take
     * effect now (scanner result selection pairing a market with its side).
     * Updates the committed layer AND keeps the draft in sync so pending
     * edits for the same tool are preserved. With instant auto-commit this is
     * behaviourally identical to `updateConfig`; it is kept as the explicit
     * scanner entry point so those call sites stay self-documenting.
     */
    const applyImmediateConfig = useCallback((ct: DigitContractType, patch: Partial<ContractTypeConfig>) => {
        if (!isLiveConfigManagedTool(ct)) {
            optionsRef.current.onLegacyImmediateUpdate(ct, patch);
            return;
        }
        const committed = optionsRef.current.getCommittedConfigs();
        const nextCommitted = { ...committed, [ct]: applyConfigPatch(committed[ct], patch) };
        const prevDrafts = draftConfigsRef.current;
        const nextDrafts = { ...prevDrafts, [ct]: applyConfigPatch(prevDrafts[ct], patch) };
        draftConfigsRef.current = nextDrafts;
        setDraftConfigs(nextDrafts);
        const version = nextConfigVersion(configVersionsRef.current[ct]);
        configVersionsRef.current = { ...configVersionsRef.current, [ct]: version };
        optionsRef.current.onCommit(ct, nextCommitted, committed[ct], nextCommitted[ct], version);
    }, []);

    /**
     * Explicit re-commit trigger — retained for compatibility. With instant
     * auto-commit the draft never lags the committed layer, so this is a
     * no-op unless called between a draft write and its promotion (which
     * cannot happen through the UI anymore). All-or-nothing: promotes the
     * complete draft for one tool so the next eligible execution reads a
     * coherent snapshot.
     */
    const commitDraftConfig = useCallback((ct: DigitContractType): boolean => {
        if (!isLiveConfigManagedTool(ct)) return false;
        return promoteDraftToCommitted(ct);
    }, []);

    /** True when the tool has uncommitted draft changes (always false between settled edits). */
    const isConfigDirty = useCallback((ct: DigitContractType): boolean => {
        if (!isLiveConfigManagedTool(ct)) return false;
        return isConfigDraftDirty(optionsRef.current.getCommittedConfigs()[ct], draftConfigsRef.current[ct]);
    }, []);

    /**
     * Record the committed config version consumed by the execution that is
     * starting now. Called once at execution start (fireTrade), before any
     * purchase attempt — a later auto-commit cannot mutate the in-flight
     * execution.
     */
    const markExecutionSnapshot = useCallback((ct: DigitContractType): number => {
        const version = configVersionsRef.current[ct] || 0;
        executionConfigVersionsRef.current = { ...executionConfigVersionsRef.current, [ct]: version };
        return version;
    }, []);

    return {
        draftConfigs,
        updateConfig,
        applyImmediateConfig,
        commitDraftConfig,
        isConfigDirty,
        markExecutionSnapshot,
    };
}
