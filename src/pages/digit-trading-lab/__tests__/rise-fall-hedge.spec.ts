jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import {
    createRiseFallHedgeLegSessions,
    DEFAULT_CONFIG,
    DEFAULT_SESSION,
    formatRiseFallHedgeLog,
    getDerivContractType,
    getRiseFallHedgeLegStake,
    hasExecutionPrediction,
    loadAllConfigs,
    processHedgeTradeResult,
    processRiseFallHedgeResult,
    processTradeResult,
    purchaseDigitContractsBatch,
    RiseFallHedgeLegSessions,
    saveConfig,
} from '../digit-trading-engine';

import type { ContractTypeConfig } from '../digit-trading-engine';

// Martingale test config — the money-management system the spec uses for
// its examples. baseStake 0.35, multiplier 2, activate after 1 loss.
const martingaleConfig = {
    ...DEFAULT_CONFIG,
    baseStake: 0.35,
    mmType: 'martingale' as const,
    mmParam: 2,
    activationTrigger: 'loss' as const,
    activationCount: 1,
    takeProfit: 0,
    stopLoss: 0,
    tradeLimit: 0,
};

const freshLegs = (config: ContractTypeConfig = martingaleConfig): RiseFallHedgeLegSessions =>
    createRiseFallHedgeLegSessions(config, 0);

// Run one settled hedge cycle and return the next cycle's leg sessions.
const cycle = (
    riseProfit: number,
    fallProfit: number,
    legs: RiseFallHedgeLegSessions,
    config: ContractTypeConfig = martingaleConfig,
    balance = 0,
): RiseFallHedgeLegSessions => {
    const decision = processRiseFallHedgeResult(riseProfit, fallProfit, config, legs, balance);
    return { rise: decision.riseSession, fall: decision.fallSession };
};

describe('Trading Lab Rise + Fall Hedging — scope and opt-in defaults (Tests A, spec §4/§34)', () => {
    it('maps Rise to CALL and Fall to PUT — the hedge legs are the real Rise/Fall contract types', () => {
        expect(getDerivContractType('rise')).toBe('CALL');
        expect(getDerivContractType('fall')).toBe('PUT');
    });

    it('defaults Rise + Fall Hedging to OFF for backward compatibility', () => {
        expect(DEFAULT_CONFIG.riseFallHedging).toBe(false);
        localStorage.clear();
        expect(loadAllConfigs().rise_fall.riseFallHedging).toBe(false);
    });

    it('keeps the non-hedged prediction requirement when hedging is OFF (existing behavior unchanged)', () => {
        // With hedging OFF, Rise/Fall still requires a prediction exactly
        // as before — the feature is dormant.
        expect(hasExecutionPrediction('rise_fall', { prediction: 'rise' } as never)).toBe(true);
        expect(hasExecutionPrediction('rise_fall', { prediction: 'fall' } as never)).toBe(true);
        expect(hasExecutionPrediction('rise_fall', { prediction: null } as never)).toBe(false);
        expect(hasExecutionPrediction('rise_fall', { prediction: null, riseFallHedging: false } as never)).toBe(false);
    });

    it('allows starting without a prediction only when Rise + Fall Hedging is explicitly ON', () => {
        expect(hasExecutionPrediction('rise_fall', { prediction: null, riseFallHedging: true } as never)).toBe(true);
    });

    it('does not leak the Rise/Fall hedge flag into any other contract type', () => {
        expect(hasExecutionPrediction('over_under', { prediction: null, riseFallHedging: true } as never)).toBe(false);
        expect(hasExecutionPrediction('high_low_tick', { prediction: null, riseFallHedging: true } as never)).toBe(false);
    });

    it('leaves the single-trade money-management path untouched when hedging is OFF (Test A)', () => {
        // A single losing Rise trade under Martingale escalates exactly as
        // the existing engine always did — no hedge logic interferes.
        const afterLoss = processTradeResult(-0.35, martingaleConfig, { ...DEFAULT_SESSION });
        expect(afterLoss.session.losses).toBe(1);
        expect(afterLoss.session.consecutiveLosses).toBe(1);
        expect(afterLoss.nextStake).toBe(0.70); // 0.35 * 2^1
        const afterWin = processTradeResult(0.63, martingaleConfig, afterLoss.session);
        expect(afterWin.session.consecutiveLosses).toBe(0);
        expect(afterWin.nextStake).toBe(0.35); // back to base
    });
});

describe('Trading Lab Rise + Fall hedge decision matrix (spec §10, Tests B–G)', () => {
    it('creates both legs at the base stake computed by the existing MM engine', () => {
        const legs = freshLegs();
        expect(legs.rise.currentStake).toBe(0.35);
        expect(legs.fall.currentStake).toBe(0.35);
        expect(legs.rise.totalTrades).toBe(0);
        expect(legs.fall.totalTrades).toBe(0);
    });

    it('Test B — both legs win (combined positive): no recovery, both legs return to base', () => {
        const legs = freshLegs();
        // Escalate the Rise leg first so a reset is observable.
        const escalated = cycle(-0.35, 0.63, legs);
        const decision = processRiseFallHedgeResult(0.63, 0.63, martingaleConfig, escalated, 0);
        expect(decision.outcome).toBe('PROFITABLE');
        expect(decision.combinedPnl).toBe(1.26);
        expect(decision.riseRecovery).toBe(false);
        expect(decision.fallRecovery).toBe(false);
        expect(decision.riseSession.currentStake).toBe(0.35);
        expect(decision.fallSession.currentStake).toBe(0.35);
    });

    it('Test C — Rise loses / Fall wins / combined POSITIVE: NO Martingale even though Rise lost (spec §7/§11/§22 Example 1)', () => {
        const legs = freshLegs();
        // Spec example: Rise P&L = -1.00, Fall P&L = +1.80 → combined +0.80.
        const decision = processRiseFallHedgeResult(-1.00, 1.80, martingaleConfig, legs, 0);
        expect(decision.combinedPnl).toBe(0.80);
        expect(decision.outcome).toBe('PROFITABLE');
        expect(decision.riseRecovery).toBe(false);
        expect(decision.fallRecovery).toBe(false);
        // The individually-losing Rise leg does NOT trigger recovery when
        // the hedge as a whole produced a positive settled result.
        expect(decision.riseSession.currentStake).toBe(0.35);
        expect(decision.fallSession.currentStake).toBe(0.35);
        expect(decision.riseSession.consecutiveLosses).toBe(0);
    });

    it('Test D — Rise loses / Fall wins / combined NEGATIVE: Rise recovery only, Fall stays at base (spec §8/§22 Example 2)', () => {
        const legs = freshLegs();
        const decision = processRiseFallHedgeResult(-1.20, 0.50, martingaleConfig, legs, 0);
        expect(decision.combinedPnl).toBe(-0.70);
        expect(decision.outcome).toBe('NEGATIVE');
        expect(decision.riseRecovery).toBe(true);
        expect(decision.fallRecovery).toBe(false);
        // Only the losing leg receives the Martingale progression.
        expect(decision.riseSession.currentStake).toBe(0.70); // 0.35 * 2
        expect(decision.fallSession.currentStake).toBe(0.35); // base
    });

    it('Test E — Rise wins / Fall loses / combined POSITIVE: NO Martingale (spec §22 Example 3)', () => {
        const legs = freshLegs();
        const decision = processRiseFallHedgeResult(1.80, -1.00, martingaleConfig, legs, 0);
        expect(decision.combinedPnl).toBe(0.80);
        expect(decision.outcome).toBe('PROFITABLE');
        expect(decision.riseRecovery).toBe(false);
        expect(decision.fallRecovery).toBe(false);
        expect(decision.riseSession.currentStake).toBe(0.35);
        expect(decision.fallSession.currentStake).toBe(0.35);
    });

    it('Test F — Rise wins / Fall loses / combined NEGATIVE: Fall recovery only, Rise stays at base (spec §22 Example 4)', () => {
        const legs = freshLegs();
        const decision = processRiseFallHedgeResult(0.50, -1.20, martingaleConfig, legs, 0);
        expect(decision.combinedPnl).toBe(-0.70);
        expect(decision.outcome).toBe('NEGATIVE');
        expect(decision.riseRecovery).toBe(false);
        expect(decision.fallRecovery).toBe(true);
        expect(decision.riseSession.currentStake).toBe(0.35);
        expect(decision.fallSession.currentStake).toBe(0.70);
    });

    it('Test G — both legs lose: BOTH legs receive the Martingale progression (spec §9/§22 Example 5)', () => {
        const legs = freshLegs();
        const decision = processRiseFallHedgeResult(-0.35, -0.35, martingaleConfig, legs, 0);
        expect(decision.combinedPnl).toBe(-0.70);
        expect(decision.outcome).toBe('NEGATIVE');
        expect(decision.riseRecovery).toBe(true);
        expect(decision.fallRecovery).toBe(true);
        expect(decision.riseSession.currentStake).toBe(0.70);
        expect(decision.fallSession.currentStake).toBe(0.70);
    });

    it('rounds the combined PnL to cents before deciding (floating-point guard)', () => {
        const legs = freshLegs();
        // -0.35 + 0.35 must be exactly 0, not 1.11e-17.
        const decision = processRiseFallHedgeResult(-0.35, 0.35, martingaleConfig, legs, 0);
        expect(decision.combinedPnl).toBe(0);
        expect(decision.outcome).toBe('BREAK_EVEN');
    });
});

describe('Trading Lab Rise + Fall hedge — per-leg stake independence (spec §12/§20)', () => {
    it('escalates ONLY the losing leg across consecutive negative hedges while the winning leg stays at base', () => {
        let legs = freshLegs();
        // Cycle 1: Rise loses, Fall wins, combined negative.
        legs = cycle(-1.20, 0.50, legs);
        expect(legs.rise.currentStake).toBe(0.70);
        expect(legs.fall.currentStake).toBe(0.35);
        // Cycle 2: Rise loses again at the escalated stake, Fall wins again.
        legs = cycle(-0.70, 0.35, legs);
        expect(legs.rise.currentStake).toBe(1.40); // 0.35 * 2^2
        expect(legs.fall.currentStake).toBe(0.35);
        // Cycle 3: the winning Fall leg NEVER inherits the Rise recovery.
        legs = cycle(-1.40, 0.70, legs);
        expect(legs.rise.currentStake).toBe(2.80); // 0.35 * 2^3
        expect(legs.fall.currentStake).toBe(0.35);
        expect(legs.fall.consecutiveLosses).toBe(0);
    });

    it('resets a previously-escalated losing leg to base after a profitable hedge (spec §21)', () => {
        let legs = freshLegs();
        legs = cycle(-1.20, 0.50, legs);
        expect(legs.rise.currentStake).toBe(0.70);
        // The very next hedge is profitable (Fall offsets the Rise loss).
        legs = cycle(-0.35, 1.00, legs);
        expect(legs.rise.currentStake).toBe(0.35);
        expect(legs.fall.currentStake).toBe(0.35);
        expect(legs.rise.consecutiveLosses).toBe(0);
    });

    it('keeps each leg\u2019s stake usable for the next purchase via getRiseFallHedgeLegStake', () => {
        const legs = cycle(-1.20, 0.50, freshLegs());
        expect(getRiseFallHedgeLegStake(martingaleConfig, legs.rise, 0)).toBe(0.70);
        expect(getRiseFallHedgeLegStake(martingaleConfig, legs.fall, 0)).toBe(0.35);
    });

    it('reads the live balance for percentage stake mode without money management', () => {
        const percentageConfig = { ...martingaleConfig, stakeMode: 'percentage' as const, percentageStake: 10, mmType: 'none' as const };
        const legs = freshLegs(percentageConfig);
        expect(getRiseFallHedgeLegStake(percentageConfig, legs.rise, 100)).toBe(10);
        expect(getRiseFallHedgeLegStake(percentageConfig, legs.fall, 100)).toBe(10);
    });

    it('drives progression through other money-management systems — Add Fixed (spec §19)', () => {
        const addConfig = { ...martingaleConfig, mmType: 'add' as const, mmParam: 1 };
        let legs = freshLegs(addConfig);
        legs = cycle(-1.20, 0.50, legs, addConfig);
        expect(legs.rise.currentStake).toBe(1.35); // 0.35 + 1
        expect(legs.fall.currentStake).toBe(0.35);
        legs = cycle(-1.20, 0.50, legs, addConfig);
        expect(legs.rise.currentStake).toBe(2.35); // 0.35 + 2*1
        expect(legs.fall.currentStake).toBe(0.35);
    });

    it('drives progression through percentage-of-balance money management (spec §19)', () => {
        const pctConfig = { ...martingaleConfig, stakeMode: 'percentage' as const, percentageStake: 10, mmType: 'martingale' as const, mmParam: 2 };
        let legs = freshLegs(pctConfig);
        legs = cycle(-10, 4, legs, pctConfig, 100);
        expect(legs.rise.currentStake).toBe(20); // 10% of 100 * 2^1
        expect(legs.fall.currentStake).toBe(10); // base = 10% of 100
    });
});

describe('Trading Lab Rise + Fall hedge — zero-P&L and settlement order edge cases (spec §14/§15, Tests H)', () => {
    it('treats an exactly-zero combined PnL as break-even: no progression, streaks break (spec §14)', () => {
        let legs = freshLegs();
        // Escalate Rise first so the break-even policy is observable.
        legs = cycle(-1.20, 0.50, legs);
        expect(legs.rise.consecutiveLosses).toBe(1);
        // Break-even hedge: one leg's win exactly cancels the other's loss.
        const decision = processRiseFallHedgeResult(-0.70, 0.70, martingaleConfig, legs, 0);
        expect(decision.outcome).toBe('BREAK_EVEN');
        expect(decision.combinedPnl).toBe(0);
        expect(decision.riseRecovery).toBe(false);
        expect(decision.fallRecovery).toBe(false);
        // The loss streak broke and the stake stepped back toward base —
        // the same convention the High/Low Tick hedge applies at zero.
        expect(decision.riseSession.consecutiveLosses).toBe(0);
        expect(decision.riseSession.currentStake).toBe(0.35);
    });

    it('does not count the break-even hedge as a win or a loss for either leg', () => {
        const legs = freshLegs();
        const decision = processRiseFallHedgeResult(-0.70, 0.70, martingaleConfig, legs, 0);
        expect(decision.riseSession.wins).toBe(0);
        expect(decision.riseSession.losses).toBe(0);
        expect(decision.fallSession.wins).toBe(0);
        expect(decision.fallSession.losses).toBe(0);
        expect(decision.riseSession.totalTrades).toBe(1);
    });

    it('Test H — the settlement order cannot change the hedge decision: the decision is computed from BOTH settled P&Ls together', () => {
        // The decision function receives both legs' actual settled P&Ls at
        // once and is deterministic — whichever leg settles first, the
        // final decision is identical.
        const first = processRiseFallHedgeResult(-1.20, 0.50, martingaleConfig, freshLegs(), 0);
        const second = processRiseFallHedgeResult(-1.20, 0.50, martingaleConfig, freshLegs(), 0);
        expect(first).toEqual(second);

        // The lab-level aggregate accumulation (both legs' profits applied
        // to the session with MM disabled) is also order-independent.
        const riskConfig = { ...martingaleConfig, mmType: 'none' as const, activationTrigger: null };
        const riseFirst = processTradeResult(-1.20, riskConfig, processTradeResult(0.50, riskConfig, { ...DEFAULT_SESSION }).session).session;
        const fallFirst = processTradeResult(0.50, riskConfig, processTradeResult(-1.20, riskConfig, { ...DEFAULT_SESSION }).session).session;
        expect(riseFirst.sessionPnl).toBe(fallFirst.sessionPnl);
        expect(riseFirst.totalTrades).toBe(fallFirst.totalTrades);
        expect(riseFirst.wins).toBe(fallFirst.wins);
        expect(riseFirst.losses).toBe(fallFirst.losses);
    });

    it('uses the actual settled P&Ls — a winning leg with a tiny payout still counts its real value', () => {
        const legs = freshLegs();
        // Rise wins +0.01, Fall loses -0.35 → combined -0.34 (negative).
        const decision = processRiseFallHedgeResult(0.01, -0.35, martingaleConfig, legs, 0);
        expect(decision.outcome).toBe('NEGATIVE');
        expect(decision.riseRecovery).toBe(false);
        expect(decision.fallRecovery).toBe(true);
        expect(decision.riseSession.currentStake).toBe(0.35);
        expect(decision.fallSession.currentStake).toBe(0.70);
    });
});

describe('Trading Lab Rise + Fall hedge — same-entry batch enforcement (spec §33/§37)', () => {
    const installApi = (send: jest.Mock) => {
        (api_base as unknown as { api: { send: jest.Mock; onMessage: jest.Mock } }).api = {
            send,
            onMessage: jest.fn(() => ({ subscribe: jest.fn(() => ({ unsubscribe: jest.fn() })) })),
        };
    };
    const legParams = (stake = 0.35) => ([
        { symbol: 'R_100', currency: 'USD', stake, contractType: 'CALL', duration: 3, durationUnit: 't' as const },
        { symbol: 'R_100', currency: 'USD', stake, contractType: 'PUT', duration: 3, durationUnit: 't' as const },
    ]);

    it('proposes and buys the Rise and Fall legs together as one batch', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p1', ask_price: 0.35 } })
            .mockResolvedValueOnce({ proposal: { id: 'p2', ask_price: 0.35 } })
            .mockResolvedValueOnce({ buy: { contract_id: 111, buy_price: 0.35, payout: 0.63, buy_time: 1000, transaction_ids: { buy: 1 } } })
            .mockResolvedValueOnce({ buy: { contract_id: 222, buy_price: 0.35, payout: 0.63, buy_time: 1000, transaction_ids: { buy: 2 } } });
        installApi(send);
        const results = await purchaseDigitContractsBatch(legParams(), {});
        expect(results.every(r => !r.error)).toBe(true);
        expect(results.map(r => r.contract_id)).toEqual(['111', '222']);
        // First two calls are the proposals: CALL then PUT.
        expect(send.mock.calls[0][0].contract_type).toBe('CALL');
        expect(send.mock.calls[1][0].contract_type).toBe('PUT');
    });

    it('supports different per-leg stakes in one batch (recovery leg + base leg)', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p1', ask_price: 0.70 } })
            .mockResolvedValueOnce({ proposal: { id: 'p2', ask_price: 0.35 } })
            .mockResolvedValueOnce({ buy: { contract_id: 111, buy_price: 0.70, payout: 1.26, buy_time: 1000, transaction_ids: { buy: 1 } } })
            .mockResolvedValueOnce({ buy: { contract_id: 222, buy_price: 0.35, payout: 0.63, buy_time: 1000, transaction_ids: { buy: 2 } } });
        installApi(send);
        const results = await purchaseDigitContractsBatch([
            { symbol: 'R_100', currency: 'USD', stake: 0.70, contractType: 'CALL', duration: 3, durationUnit: 't' },
            { symbol: 'R_100', currency: 'USD', stake: 0.35, contractType: 'PUT', duration: 3, durationUnit: 't' },
        ], {});
        expect(results.every(r => !r.error)).toBe(true);
    });

    it('rejects the whole batch when the legs would not share one market/duration (mixed timing)', async () => {
        installApi(jest.fn());
        const results = await purchaseDigitContractsBatch([
            { symbol: 'R_100', currency: 'USD', stake: 0.35, contractType: 'CALL', duration: 3, durationUnit: 't' },
            { symbol: 'R_50', currency: 'USD', stake: 0.35, contractType: 'PUT', duration: 3, durationUnit: 't' },
        ], {});
        expect(results.every(r => r.error)).toBe(true);
        expect(results[0].error).toContain('Hedge batch requires one market');
    });

    it('fails the batch as retryable when the legs are acknowledged at different entry ticks — same entry, no room for mistake', async () => {
        const send = jest.fn()
            .mockResolvedValueOnce({ proposal: { id: 'p1', ask_price: 0.35 } })
            .mockResolvedValueOnce({ proposal: { id: 'p2', ask_price: 0.35 } })
            .mockResolvedValueOnce({ buy: { contract_id: 111, buy_price: 0.35, payout: 0.63, buy_time: 1000, transaction_ids: { buy: 1 } } })
            .mockResolvedValueOnce({ buy: { contract_id: 222, buy_price: 0.35, payout: 0.63, buy_time: 1002, transaction_ids: { buy: 2 } } });
        installApi(send);
        const results = await purchaseDigitContractsBatch(legParams(), {});
        expect(results.every(r => r.error)).toBe(true);
        expect(results[0].error).toContain('different entry ticks');
    });
});

describe('Trading Lab Rise + Fall hedge — persistence and isolation', () => {
    it('persists an explicitly enabled hedge and countdown, and normalizes countdown values', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        all.rise_fall = {
            ...all.rise_fall,
            riseFallHedging: true,
            riseFallHedgeCountdown: true,
            riseFallHedgeCountdownValue: 999,
            riseFallHedgeCountdownUnit: 'h',
        };
        // Save through the app's real save path — it merges with the
        // existing blob, so the v2 defaults-migration marker survives
        // and the explicit countdown opt-in is never re-flipped.
        saveConfig('rise_fall', all.rise_fall);
        const reloaded = loadAllConfigs().rise_fall;
        expect(reloaded.riseFallHedging).toBe(true);
        expect(reloaded.riseFallHedgeCountdown).toBe(true);
        expect(reloaded.riseFallHedgeCountdownValue).toBe(60); // clamped 0–60
        expect(reloaded.riseFallHedgeCountdownUnit).toBe('h');
    });

    it('defaults the hedge countdown to OFF — only an explicit stored true re-enables it', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        saveConfig('rise_fall', { ...all.rise_fall, riseFallHedging: true });
        const reloaded = loadAllConfigs().rise_fall;
        expect(reloaded.riseFallHedgeCountdown).toBe(false);

        localStorage.clear();
        localStorage.setItem('digit_trading_lab_config', JSON.stringify({
            rise_fall: { riseFallHedgeCountdown: undefined },
        }));
        expect(loadAllConfigs().rise_fall.riseFallHedgeCountdown).toBe(false);
    });

    it('resolves missing, falsy or malformed stored hedge values to OFF', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        all.rise_fall = { ...all.rise_fall, riseFallHedging: undefined } as never;
        localStorage.setItem('digit_trading_lab_config', JSON.stringify({ ...all, rise_fall: { ...all.rise_fall, riseFallHedging: undefined } }));
        expect(loadAllConfigs().rise_fall.riseFallHedging).toBe(false);

        localStorage.clear();
        const all2 = loadAllConfigs();
        localStorage.setItem('digit_trading_lab_config', JSON.stringify({ ...all2, rise_fall: { ...all2.rise_fall, riseFallHedging: 'yes' } }));
        expect(loadAllConfigs().rise_fall.riseFallHedging).toBe(false);
    });

    it('falls back to hedge OFF in the malformed-stored-value catch branch', () => {
        localStorage.setItem('digit_trading_lab_config', '{ this is not JSON }');
        expect(loadAllConfigs().rise_fall.riseFallHedging).toBe(false);
    });

    it('keeps the High/Low Tick hedge and its config completely untouched (spec §26)', () => {
        localStorage.clear();
        const all = loadAllConfigs();
        expect(all.high_low_tick.highLowTickHedging).toBe(false);
        expect(all.high_low_tick.highLowTickSelectedTick).toBe(5);
        // The High/Low Tick hedge still treats the settled hedge as ONE
        // combined trade — its architecture is the reference, not modified.
        const combined = processHedgeTradeResult(0.28, martingaleConfig, { ...DEFAULT_SESSION }, 0);
        expect(combined.session.wins).toBe(1);
        expect(combined.nextStake).toBe(0.35);
        const bothLost = processHedgeTradeResult(-0.70, martingaleConfig, { ...DEFAULT_SESSION }, 0);
        expect(bothLost.session.consecutiveLosses).toBe(1);
        expect(bothLost.nextStake).toBe(0.70);
    });
});

describe('Trading Lab Rise + Fall hedge — auditable logging (spec §30)', () => {
    it('logs a profitable hedge with one winning leg offsetting the loser as PROFITABLE with Recovery NONE', () => {
        const decision = processRiseFallHedgeResult(-1.00, 1.80, martingaleConfig, freshLegs(), 0);
        const line = formatRiseFallHedgeLog(-1.00, 1.80, decision);
        expect(line).toContain('Rise: LOSS (-1.00)');
        expect(line).toContain('Fall: WIN (+1.80)');
        expect(line).toContain('Combined P&L: +0.80');
        expect(line).toContain('Result: PROFITABLE HEDGE');
        expect(line).toContain('Recovery: NONE');
    });

    it('logs a negative one-sided hedge with the losing leg only', () => {
        const decision = processRiseFallHedgeResult(-1.20, 0.50, martingaleConfig, freshLegs(), 0);
        const line = formatRiseFallHedgeLog(-1.20, 0.50, decision);
        expect(line).toContain('Result: NEGATIVE HEDGE');
        expect(line).toContain('Recovery: RISE ONLY');
    });

    it('logs the mirrored negative one-sided hedge with Fall-only recovery', () => {
        const decision = processRiseFallHedgeResult(0.50, -1.20, martingaleConfig, freshLegs(), 0);
        expect(formatRiseFallHedgeLog(0.50, -1.20, decision)).toContain('Recovery: FALL ONLY');
    });

    it('logs two losses with both legs recovering', () => {
        const decision = processRiseFallHedgeResult(-0.35, -0.35, martingaleConfig, freshLegs(), 0);
        expect(formatRiseFallHedgeLog(-0.35, -0.35, decision)).toContain('Recovery: RISE + FALL');
    });

    it('logs a break-even hedge without counting it as profitable', () => {
        const decision = processRiseFallHedgeResult(-0.70, 0.70, martingaleConfig, freshLegs(), 0);
        expect(formatRiseFallHedgeLog(-0.70, 0.70, decision)).toContain('Result: BREAK-EVEN HEDGE');
        expect(formatRiseFallHedgeLog(-0.70, 0.70, decision)).toContain('Recovery: NONE');
    });
});
