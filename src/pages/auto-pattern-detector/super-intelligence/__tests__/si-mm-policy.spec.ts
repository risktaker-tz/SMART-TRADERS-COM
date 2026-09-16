import {
    calculateSandboxMmStake,
    createSandboxMmPolicyState,
    type SandboxMmPolicyConfig,
    settleSandboxMmPolicy,
} from '../sandbox/mm-policy';

const risk = (virtualEquity: number, maxRisk = virtualEquity, minStake = 0.35) => ({
    virtualEquity,
    maxRisk,
    minStake,
});

const stake = (config: SandboxMmPolicyConfig, state = createSandboxMmPolicyState(config), equity = 100) =>
    calculateSandboxMmStake(config, state, risk(equity)).stake;

describe('Super Intelligence virtual money-management policies', () => {
    it('keeps fixed risk deterministic and constrained by current virtual funds', () => {
        const config = { policyId: 'fixed-a', kind: 'fixed-risk', baseStake: 2.555 } as const;
        const state = createSandboxMmPolicyState(config);
        expect(stake(config, state)).toBe(2.56);
        expect(calculateSandboxMmStake(config, state, risk(1.237, 10)).stake).toBe(1.23);
        expect(stake(config, state)).toBe(2.56);
    });

    it('calculates percentage risk from current equity on every decision', () => {
        const config = { policyId: 'percent-a', kind: 'percentage-equity', baseStake: 1, percentage: 2.5 } as const;
        const state = createSandboxMmPolicyState(config);
        expect(stake(config, state, 100)).toBe(2.5);
        expect(stake(config, state, 80)).toBe(2);
        expect(stake(config, state, 120)).toBe(3);
    });

    it('adds after losses from base, remains bounded, and resets after a win', () => {
        const config = {
            policyId: 'add-a',
            kind: 'add-after-loss',
            baseStake: 1,
            addAmount: 0.5,
            maxLossSteps: 2,
        } as const;
        let state = createSandboxMmPolicyState(config);
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -1 });
        expect(stake(config, state)).toBe(1.5);
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -1.5 });
        expect(stake(config, state)).toBe(2);
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -2 });
        expect(stake(config, state)).toBe(2);
        state = settleSandboxMmPolicy(config, state, { outcome: 'win', pnl: 1.6 });
        expect(stake(config, state)).toBe(1);
    });

    it('calculates bounded Martingale levels from base rather than prior stake', () => {
        const config = {
            policyId: 'martingale-a',
            kind: 'martingale-from-base',
            baseStake: 0.5,
            multiplier: 2,
            maxLossSteps: 3,
        } as const;
        let state = createSandboxMmPolicyState(config);
        const levels = [0.5];
        for (let index = 0; index < 4; index += 1) {
            state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -levels[levels.length - 1] });
            levels.push(stake(config, state));
        }
        expect(levels).toEqual([0.5, 1, 2, 4, 4]);
        state = settleSandboxMmPolicy(config, state, { outcome: 'win', pnl: 3.2 });
        expect(stake(config, state)).toBe(0.5);
    });

    it('compounds wins and losses independently, then decreases to base on the opposite outcome', () => {
        const winConfig = {
            policyId: 'win-a',
            kind: 'compound-win',
            baseStake: 1,
            growthPercent: 10,
            maxWinSteps: 3,
        } as const;
        let winState = createSandboxMmPolicyState(winConfig);
        winState = settleSandboxMmPolicy(winConfig, winState, { outcome: 'win', pnl: 0.8 });
        expect(stake(winConfig, winState)).toBe(1.1);
        winState = settleSandboxMmPolicy(winConfig, winState, { outcome: 'win', pnl: 0.88 });
        expect(stake(winConfig, winState)).toBe(1.21);
        winState = settleSandboxMmPolicy(winConfig, winState, { outcome: 'loss', pnl: -1.21 });
        expect(stake(winConfig, winState)).toBe(1);

        const lossConfig = {
            policyId: 'loss-a',
            kind: 'compound-loss',
            baseStake: 1,
            growthPercent: 25,
            maxLossSteps: 2,
        } as const;
        let lossState = createSandboxMmPolicyState(lossConfig);
        lossState = settleSandboxMmPolicy(lossConfig, lossState, { outcome: 'loss', pnl: -1 });
        expect(stake(lossConfig, lossState)).toBe(1.25);
        lossState = settleSandboxMmPolicy(lossConfig, lossState, { outcome: 'loss', pnl: -1.25 });
        expect(stake(lossConfig, lossState)).toBe(1.56);
        lossState = settleSandboxMmPolicy(lossConfig, lossState, { outcome: 'win', pnl: 1.3 });
        expect(stake(lossConfig, lossState)).toBe(1);
    });

    it('resets compound recovery to base and repeats the same progression in every cycle', () => {
        const config = {
            policyId: 'recovery-a',
            kind: 'compound-recovery-reset',
            baseStake: 1,
            winCompoundPercent: 10,
            recoveryMultiplier: 2,
            recoveryEscalationMultiplier: 2,
            maxRecoverySteps: 2,
        } as const;
        let state = createSandboxMmPolicyState(config);

        const runCycle = () => {
            const progression = [stake(config, state)];
            state = settleSandboxMmPolicy(config, state, { outcome: 'win', pnl: 1 });
            progression.push(stake(config, state));
            state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -2 });
            progression.push(stake(config, state));
            state = settleSandboxMmPolicy(config, state, { outcome: 'win', pnl: 2 });
            progression.push(stake(config, state));
            return progression;
        };

        expect(runCycle()).toEqual([1, 1.1, 2, 1]);
        expect(state.cycleNumber).toBe(2);
        expect(state.inRecovery).toBe(false);
        expect(state.cyclePnl).toBe(0);
        expect(runCycle()).toEqual([1, 1.1, 2, 1]);
        expect(state.cycleNumber).toBe(3);
    });

    it('escalates recovery from its base within its configured step bound', () => {
        const config = {
            policyId: 'recovery-b',
            kind: 'compound-recovery-reset',
            baseStake: 1,
            winCompoundPercent: 5,
            recoveryMultiplier: 2,
            recoveryEscalationMultiplier: 2,
            maxRecoverySteps: 1,
        } as const;
        let state = createSandboxMmPolicyState(config);
        state = settleSandboxMmPolicy(config, state, { outcome: 'win', pnl: 1 });
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -2 });
        expect(stake(config, state)).toBe(2);
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -2 });
        expect(stake(config, state)).toBe(4);
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -4 });
        expect(stake(config, state)).toBe(4);
    });

    it('never exceeds max risk and rejects budgets below the minimum stake', () => {
        const config = {
            policyId: 'risk-a',
            kind: 'martingale-from-base',
            baseStake: 2,
            multiplier: 3,
            maxLossSteps: 4,
        } as const;
        let state = createSandboxMmPolicyState(config);
        state = settleSandboxMmPolicy(config, state, { outcome: 'loss', pnl: -2 });

        const capped = calculateSandboxMmStake(config, state, risk(100, 1.237));
        expect(capped).toMatchObject({ allowed: true, stake: 1.23, availableRisk: 1.23, reason: 'ready' });

        const insufficient = calculateSandboxMmStake(config, state, risk(100, 0.349));
        expect(insufficient).toMatchObject({
            allowed: false,
            stake: 0,
            availableRisk: 0.34,
            reason: 'insufficient-budget',
        });
    });

    it('raises sub-minimum desired stakes only when the virtual risk budget permits it', () => {
        const config = {
            policyId: 'small-percent',
            kind: 'percentage-equity',
            baseStake: 0.35,
            percentage: 0.1,
        } as const;
        const state = createSandboxMmPolicyState(config);
        expect(calculateSandboxMmStake(config, state, risk(100, 10)).stake).toBe(0.35);
        expect(calculateSandboxMmStake(config, state, risk(0.34, 10)).allowed).toBe(false);
    });

    it('keeps policy instances isolated and rejects cross-policy state', () => {
        const first = {
            policyId: 'isolated-a',
            kind: 'add-after-loss',
            baseStake: 1,
            addAmount: 1,
            maxLossSteps: 3,
        } as const;
        const second = { ...first, policyId: 'isolated-b' } as const;
        const firstInitial = createSandboxMmPolicyState(first);
        const secondInitial = createSandboxMmPolicyState(second);
        const firstAfterLoss = settleSandboxMmPolicy(first, firstInitial, { outcome: 'loss', pnl: -1 });

        expect(stake(first, firstAfterLoss)).toBe(2);
        expect(stake(second, secondInitial)).toBe(1);
        expect(firstInitial.consecutiveLosses).toBe(0);
        expect(() => calculateSandboxMmStake(second, firstAfterLoss, risk(100))).toThrow(
            'Policy state does not belong to this policy configuration.'
        );
    });

    it('validates configuration and settlement direction deterministically', () => {
        expect(() =>
            createSandboxMmPolicyState({
                policyId: 'bad',
                kind: 'percentage-equity',
                baseStake: 1,
                percentage: 101,
            })
        ).toThrow('percentage must not exceed 100.');

        const config = { policyId: 'valid', kind: 'fixed-risk', baseStake: 1 } as const;
        const state = createSandboxMmPolicyState(config);
        expect(() => settleSandboxMmPolicy(config, state, { outcome: 'win', pnl: -1 })).toThrow(
            'A win cannot have negative PnL.'
        );
    });
});
