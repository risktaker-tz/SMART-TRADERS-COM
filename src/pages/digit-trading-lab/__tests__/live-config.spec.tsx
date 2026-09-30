import { act, renderHook } from '@testing-library/react';

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { ContractTypeConfig, DEFAULT_CONFIG, DigitContractType } from '../digit-trading-engine';
import {
    applyConfigPatch,
    createInitialConfigVersions,
    isConfigDraftDirty,
    isLiveConfigManagedTool,
    nextConfigVersion,
    resolveCommittedConfigs,
    shouldStopToolAfterCommit,
} from '../live-config';
import { useLiveConfigDrafts } from '../use-live-config-drafts';

const ALL_CONTRACT_TYPES: DigitContractType[] = [
    'over_under',
    'over_under_tool',
    'even_odd_tool',
    'gap_pattern_ranking',
    'even_odd',
    'matches_differs',
    'matches_tool',
    'differs_tool',
    'rise_fall',
    'rise_fall_tool',
    'only_ups_downs',
    'strategy_builder',
    'advanced_over_under_pro',
];

const makeConfig = (overrides: Partial<ContractTypeConfig> = {}): ContractTypeConfig => ({
    ...DEFAULT_CONFIG,
    ...overrides,
});

const makeConfigs = (overrides: Partial<Record<DigitContractType, Partial<ContractTypeConfig>>> = {}) =>
    ALL_CONTRACT_TYPES.reduce(
        (acc, ct) => {
            acc[ct] = makeConfig(overrides[ct]);
            return acc;
        },
        {} as Record<DigitContractType, ContractTypeConfig>
    );

describe('live-config pure helpers', () => {
    describe('isLiveConfigManagedTool', () => {
        it('excludes only Strategy Builder', () => {
            expect(isLiveConfigManagedTool('strategy_builder')).toBe(false);
            for (const ct of ALL_CONTRACT_TYPES.filter(ct => ct !== 'strategy_builder')) {
                expect(isLiveConfigManagedTool(ct)).toBe(true);
            }
        });
    });

    describe('applyConfigPatch', () => {
        it('returns a new object and never mutates the draft', () => {
            const draft = makeConfig({ baseStake: 1 });
            const next = applyConfigPatch(draft, { baseStake: 2 });
            expect(next).not.toBe(draft);
            expect(draft.baseStake).toBe(1);
            expect(next.baseStake).toBe(2);
        });

        it('preserves untouched fields', () => {
            const draft = makeConfig({ baseStake: 1, purchaseDuration: 5 });
            const next = applyConfigPatch(draft, { baseStake: 25 });
            expect(next.purchaseDuration).toBe(5);
        });
    });

    describe('resolveCommittedConfigs', () => {
        it('replaces only the target tool atomically', () => {
            const configs = makeConfigs();
            const draft = makeConfig({ baseStake: 25, purchaseDuration: 10 });
            const next = resolveCommittedConfigs(configs, 'differs_tool', draft);
            expect(next.differs_tool).toBe(draft);
            expect(next.over_under).toBe(configs.over_under);
            expect(next.strategy_builder).toBe(configs.strategy_builder);
        });

        it('never exposes a partial mixture — the whole tool config swaps at once', () => {
            const configs = makeConfigs({
                over_under_tool: { baseStake: 10, purchaseDuration: 5, prediction: 'over' },
            });
            const draft = makeConfig({ baseStake: 25, purchaseDuration: 10, prediction: 'under' });
            const next = resolveCommittedConfigs(configs, 'over_under_tool', draft);
            expect(next.over_under_tool.baseStake).toBe(25);
            expect(next.over_under_tool.purchaseDuration).toBe(10);
            expect(next.over_under_tool.prediction).toBe('under');
        });
    });

    describe('isConfigDraftDirty', () => {
        it('is false for identical references and equal values', () => {
            const config = makeConfig();
            expect(isConfigDraftDirty(config, config)).toBe(false);
            expect(isConfigDraftDirty(config, makeConfig())).toBe(false);
        });

        it('is true when any field differs, including nested objects', () => {
            const committed = makeConfig();
            expect(isConfigDraftDirty(committed, makeConfig({ baseStake: 99 }))).toBe(true);
            expect(isConfigDraftDirty(committed, makeConfig({ prediction: 'over' }))).toBe(true);
            const nested = makeConfig();
            nested.entryPoint = { ...nested.entryPoint, enabled: true } as ContractTypeConfig['entryPoint'];
            expect(isConfigDraftDirty(committed, nested)).toBe(true);
        });
    });

    describe('nextConfigVersion', () => {
        it('increments monotonically', () => {
            expect(nextConfigVersion(undefined)).toBe(1);
            expect(nextConfigVersion(0)).toBe(1);
            expect(nextConfigVersion(20)).toBe(21);
        });
    });

    describe('shouldStopToolAfterCommit', () => {
        it('stops the tool when auto-purchase turns off while running', () => {
            const prev = makeConfig({ overUnderAutoPurchase: true });
            const next = makeConfig({ overUnderAutoPurchase: false });
            expect(shouldStopToolAfterCommit(prev, next, true)).toBe(true);
        });

        it('does not stop when the tool is not running', () => {
            const prev = makeConfig({ overUnderAutoPurchase: true });
            const next = makeConfig({ overUnderAutoPurchase: false });
            expect(shouldStopToolAfterCommit(prev, next, false)).toBe(false);
        });

        it('does not stop when auto-purchase turns on or stays off', () => {
            expect(
                shouldStopToolAfterCommit(
                    makeConfig({ overUnderAutoPurchase: false }),
                    makeConfig({ overUnderAutoPurchase: true }),
                    true
                )
            ).toBe(false);
            expect(
                shouldStopToolAfterCommit(
                    makeConfig({ overUnderAutoPurchase: false }),
                    makeConfig({ overUnderAutoPurchase: false }),
                    true
                )
            ).toBe(false);
        });

        it('covers the Even/Odd tool auto-purchase toggle as well', () => {
            expect(
                shouldStopToolAfterCommit(
                    makeConfig({ evenOddAutoPurchase: true }),
                    makeConfig({ evenOddAutoPurchase: false }),
                    true
                )
            ).toBe(true);
        });

        it('ignores unrelated configuration changes', () => {
            expect(shouldStopToolAfterCommit(makeConfig({ baseStake: 1 }), makeConfig({ baseStake: 50 }), true)).toBe(
                false
            );
        });
    });

    describe('createInitialConfigVersions', () => {
        it('zeroes every contract type', () => {
            const versions = createInitialConfigVersions();
            expect(Object.keys(versions).sort()).toEqual([...ALL_CONTRACT_TYPES].sort());
            for (const ct of ALL_CONTRACT_TYPES) expect(versions[ct]).toBe(0);
        });
    });
});

describe('useLiveConfigDrafts hook — draft/commit lifecycle', () => {
    const setup = (initialOverrides: Partial<Record<DigitContractType, Partial<ContractTypeConfig>>> = {}) => {
        const initialConfigs = makeConfigs(initialOverrides);
        const committedRef = { current: initialConfigs };
        const commits: Array<{
            ct: DigitContractType;
            nextConfigs: Record<DigitContractType, ContractTypeConfig>;
            prevToolConfig: ContractTypeConfig;
            nextToolConfig: ContractTypeConfig;
        }> = [];
        const legacyUpdates: Array<{ ct: DigitContractType; patch: Partial<ContractTypeConfig> }> = [];

        const hook = renderHook(() =>
            useLiveConfigDrafts({
                getCommittedConfigs: () => committedRef.current,
                initialDrafts: initialConfigs,
                onCommit: (ct, nextConfigs, prevToolConfig, nextToolConfig) => {
                    commits.push({ ct, nextConfigs, prevToolConfig, nextToolConfig });
                    committedRef.current = nextConfigs;
                },
                onLegacyImmediateUpdate: (ct, patch) => {
                    legacyUpdates.push({ ct, patch });
                },
            })
        );

        return { hook, committedRef, commits, legacyUpdates, initialConfigs };
    };

    it('draft edits never touch the committed configuration', () => {
        const { hook, committedRef, commits } = setup({ differs_tool: { baseStake: 10 } });
        act(() => {
            hook.result.current.updateConfig('differs_tool', { baseStake: 999, purchaseDuration: 7 });
        });
        expect(committedRef.current.differs_tool.baseStake).toBe(10);
        expect(committedRef.current.differs_tool.purchaseDuration).toBe(1);
        expect(commits).toHaveLength(0);
        expect(hook.result.current.isConfigDirty('differs_tool')).toBe(true);
    });

    it('draft edits are visible in draftConfigs for form display', () => {
        const { hook } = setup({ differs_tool: { baseStake: 10 } });
        act(() => {
            hook.result.current.updateConfig('differs_tool', { baseStake: 999 });
        });
        expect(hook.result.current.draftConfigs.differs_tool.baseStake).toBe(999);
    });

    it('Save commits the complete draft atomically for the next execution', () => {
        const { hook, committedRef, commits } = setup({
            over_under_tool: { baseStake: 10, purchaseDuration: 5, prediction: 'over' },
        });
        act(() => {
            hook.result.current.updateConfig('over_under_tool', {
                baseStake: 25,
                purchaseDuration: 10,
                prediction: 'under',
            });
        });
        let committed = false;
        act(() => {
            committed = hook.result.current.commitDraftConfig('over_under_tool');
        });
        expect(committed).toBe(true);
        expect(commits).toHaveLength(1);
        // Multi-field atomicity: every field swaps together, no partial mixture.
        expect(committedRef.current.over_under_tool.baseStake).toBe(25);
        expect(committedRef.current.over_under_tool.purchaseDuration).toBe(10);
        expect(committedRef.current.over_under_tool.prediction).toBe('under');
        expect(hook.result.current.isConfigDirty('over_under_tool')).toBe(false);
    });

    it('Save only affects the target tool — other tools keep their committed config', () => {
        const { hook, committedRef } = setup({ matches_tool: { baseStake: 3 }, differs_tool: { baseStake: 4 } });
        act(() => {
            hook.result.current.updateConfig('matches_tool', { baseStake: 8 });
            hook.result.current.commitDraftConfig('matches_tool');
        });
        expect(committedRef.current.matches_tool.baseStake).toBe(8);
        expect(committedRef.current.differs_tool.baseStake).toBe(4);
    });

    it('saving with no draft changes is a no-op (no partial or empty commit)', () => {
        const { hook, commits } = setup({ rise_fall: { baseStake: 2 } });
        let committed = true;
        act(() => {
            committed = hook.result.current.commitDraftConfig('rise_fall');
        });
        expect(committed).toBe(false);
        expect(commits).toHaveLength(0);
    });

    it('rapid consecutive saves are deterministic — the latest successful save wins', () => {
        const { hook, committedRef } = setup({ matches_differs: { baseStake: 10 } });
        for (const stake of [20, 30, 40]) {
            act(() => {
                hook.result.current.updateConfig('matches_differs', { baseStake: stake });
                hook.result.current.commitDraftConfig('matches_differs');
            });
        }
        expect(committedRef.current.matches_differs.baseStake).toBe(40);
        expect(hook.result.current.isConfigDirty('matches_differs')).toBe(false);
    });

    it('an older draft snapshot never overwrites a newer commit (execution snapshot immutability)', () => {
        const { hook, committedRef } = setup({ over_under: { baseStake: 10 } });
        act(() => {
            hook.result.current.commitDraftConfig('over_under'); // no-op: not dirty
            hook.result.current.updateConfig('over_under', { baseStake: 20 });
            hook.result.current.commitDraftConfig('over_under');
        });
        const capturedSnapshot = committedRef.current.over_under;
        act(() => {
            hook.result.current.updateConfig('over_under', { baseStake: 30 });
            hook.result.current.commitDraftConfig('over_under');
        });
        // The earlier snapshot object is untouched by the later Save.
        expect(capturedSnapshot.baseStake).toBe(20);
        expect(committedRef.current.over_under.baseStake).toBe(30);
        expect(committedRef.current.over_under).not.toBe(capturedSnapshot);
    });

    it('markExecutionSnapshot records the version consumed at execution start', () => {
        const { hook } = setup({ even_odd: { baseStake: 5 } });
        let snapshotVersion = -1;
        act(() => {
            snapshotVersion = hook.result.current.markExecutionSnapshot('even_odd');
        });
        expect(snapshotVersion).toBe(0); // no commits yet
        act(() => {
            hook.result.current.updateConfig('even_odd', { baseStake: 6 });
            hook.result.current.commitDraftConfig('even_odd');
        });
        let nextSnapshotVersion = -1;
        act(() => {
            nextSnapshotVersion = hook.result.current.markExecutionSnapshot('even_odd');
        });
        expect(nextSnapshotVersion).toBe(1); // next execution sees the new commit
    });

    it('money-management session state is never part of the commit surface', () => {
        const { hook, commits } = setup({ advanced_over_under_pro: { mmType: 'martingale', mmParam: 2 } });
        act(() => {
            hook.result.current.updateConfig('advanced_over_under_pro', { mmParam: 3 });
            hook.result.current.commitDraftConfig('advanced_over_under_pro');
        });
        // The commit payload carries only configs — sessions live outside and
        // are never reset by a Save.
        expect(commits[0].nextToolConfig.mmParam).toBe(3);
        expect(Object.keys(commits[0].nextConfigs)).toEqual(expect.arrayContaining(ALL_CONTRACT_TYPES));
    });

    it('Strategy Builder keeps the legacy immediate-commit path and never enters the draft layer', () => {
        const { hook, committedRef, legacyUpdates, commits } = setup({ strategy_builder: { baseStake: 1 } });
        act(() => {
            hook.result.current.updateConfig('strategy_builder', { strategyAutoMarkets: true });
        });
        expect(legacyUpdates).toHaveLength(1);
        expect(legacyUpdates[0].ct).toBe('strategy_builder');
        expect(legacyUpdates[0].patch).toEqual({ strategyAutoMarkets: true });
        expect(commits).toHaveLength(0);
        // Draft layer untouched for Strategy Builder.
        expect(hook.result.current.draftConfigs.strategy_builder).toBe(committedRef.current.strategy_builder);
        // Save is a no-op for Strategy Builder.
        let committed = true;
        act(() => {
            committed = hook.result.current.commitDraftConfig('strategy_builder');
        });
        expect(committed).toBe(false);
        expect(hook.result.current.isConfigDirty('strategy_builder')).toBe(false);
    });

    it('applyImmediateConfig updates committed and draft together while preserving other unsaved edits', () => {
        const { hook, committedRef } = setup({ over_under_tool: { baseStake: 10, prediction: 'over' } });
        // User has an unsaved stake edit in the draft...
        act(() => {
            hook.result.current.updateConfig('over_under_tool', { baseStake: 50 });
        });
        // ...then selects a scanner result (immediate side commit).
        act(() => {
            hook.result.current.applyImmediateConfig('over_under_tool', { prediction: 'under' });
        });
        expect(committedRef.current.over_under_tool.prediction).toBe('under');
        expect(committedRef.current.over_under_tool.baseStake).toBe(10); // committed stake unchanged
        expect(hook.result.current.draftConfigs.over_under_tool.baseStake).toBe(50); // draft edit preserved
        expect(hook.result.current.draftConfigs.over_under_tool.prediction).toBe('under');
    });

    it('invalid commit (missing draft) is rejected without partial commit', () => {
        const initialConfigs = makeConfigs();
        const committedRef = { current: initialConfigs };
        const commits: unknown[] = [];
        const hook = renderHook(() =>
            useLiveConfigDrafts({
                getCommittedConfigs: () => committedRef.current,
                initialDrafts: initialConfigs,
                onCommit: (...args: unknown[]) => commits.push(args),
                onLegacyImmediateUpdate: () => undefined,
            })
        );
        let committed = true;
        act(() => {
            committed = hook.result.current.commitDraftConfig('matches_tool');
        });
        expect(committed).toBe(false);
        expect(commits).toHaveLength(0);
    });
});
