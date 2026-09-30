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
 * Draft/commit controller for the Trading Lab live-configuration lifecycle.
 *
 * - `updateConfig(ct, patch)` routes user edits into the DRAFT layer only.
 *   Typing, toggling, dropdown changes or field blur never touch the live
 *   execution configuration.
 * - `commitDraftConfig(ct)` is the Save boundary: it atomically promotes the
 *   complete draft of a tool into the committed layer. Commits resolve
 *   synchronously and in order, so the latest successful Save always wins.
 * - `markExecutionSnapshot(ct)` records the committed config version an
 *   execution consumed. The engine additionally holds its own immutable
 *   config local for the whole purchase lifecycle.
 *
 * Money-management session state is intentionally NOT owned here: saving a
 * configuration never resets martingale/recovery progression.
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
     * Draft write path. Mirrors the previous single-funnel `updateConfig`
     * signature so every existing control keeps working unchanged, except
     * edits now land in the draft layer instead of the live configuration.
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
    }, []);

    /**
     * Immediate-commit path for execution-targeting actions that must take
     * effect now (scanner result selection pairing a market with its side).
     * Updates the committed layer AND keeps the draft in sync so unsaved
     * edits for the same tool are preserved.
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
     * SAVE — the commit boundary. All-or-nothing: promotes the complete draft
     * for one tool so the next eligible execution reads a coherent snapshot.
     * The currently executing contract is untouched (it holds its own
     * snapshot captured at execution start).
     */
    const commitDraftConfig = useCallback((ct: DigitContractType): boolean => {
        if (!isLiveConfigManagedTool(ct)) return false;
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
    }, []);

    /** True when the tool has unsaved draft changes. */
    const isConfigDirty = useCallback((ct: DigitContractType): boolean => {
        if (!isLiveConfigManagedTool(ct)) return false;
        return isConfigDraftDirty(optionsRef.current.getCommittedConfigs()[ct], draftConfigsRef.current[ct]);
    }, []);

    /**
     * Record the committed config version consumed by the execution that is
     * starting now. Called once at execution start (fireTrade), before any
     * purchase attempt — a later Save cannot mutate the in-flight execution.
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
