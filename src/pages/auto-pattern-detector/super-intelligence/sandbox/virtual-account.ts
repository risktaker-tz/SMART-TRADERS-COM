/**
 * Super Intelligence — Virtual Research Account (document sections 39-47).
 *
 * ONE purely simulated wallet per user. Virtual research trades are internal
 * evidence, never API trades: this module contains no network code of any
 * kind and imports nothing that can reach a purchase endpoint. Balances,
 * cycles, floors and stewardship live entirely inside Super Intelligence
 * state and can never touch the real or demo account.
 */

import { CAPITAL_FLOOR, MIN_PARTICIPATION_TRADES, stewardshipScore } from '../evidence';
import type { ResearchCycle, WalletState } from '../models';
import type { CapitalStewardSnapshot } from './capital-steward';

export const DEFAULT_RESEARCH_CAPITAL = 100;
/** Sanity bounds for the user-configurable starting capital. */
export const MIN_RESEARCH_CAPITAL = 1;
export const MAX_RESEARCH_CAPITAL = 100_000;

export interface VirtualTradeRequest {
    stake: number;
    hypothesisId: string | null;
}

export interface VirtualSettlementResult {
    win: boolean;
    pnl: number;
    balanceAfter: number;
    drawdown: number;
    capitalHalted: boolean;
    /** @deprecated Phase 3 never auto-refills; retained as false for compatibility. */
    floorReset: boolean;
    cycleEnded: ResearchCycle | null;
}

const createCycle = (cycleNumber: number, capital: number, at: number): ResearchCycle => ({
    cycleNumber,
    startingCapital: capital,
    balance: capital,
    highWaterMark: capital,
    lowestBalance: capital,
    realizedPnl: 0,
    maxDrawdown: 0,
    trades: 0,
    wins: 0,
    losses: 0,
    startedAt: at,
    endedAt: null,
    endReason: null,
});

export const createWallet = (configuredCapital: number, at = Date.now()): WalletState => ({
    configuredCapital: clampCapital(configuredCapital),
    cycle: createCycle(1, clampCapital(configuredCapital), at),
    archivedCycles: [],
    lifetimeTrades: 0,
    lifetimeWins: 0,
    lifetimeLosses: 0,
    capitalState: 'active',
    capitalHaltReason: null,
    failedCycles: 0,
    explicitResets: 0,
});

export const clampCapital = (value: number): number => {
    if (!Number.isFinite(value)) return DEFAULT_RESEARCH_CAPITAL;
    return Math.round(Math.min(MAX_RESEARCH_CAPITAL, Math.max(MIN_RESEARCH_CAPITAL, value)) * 100) / 100;
};

/**
 * The virtual account. Deterministic, synchronous, side-effect free apart
 * from its own state. The caller provides the proposal-derived net return
 * ratio; this module never guesses a payout or reaches a trading endpoint.
 */
export class VirtualResearchAccount {
    private wallet: WalletState;

    constructor(wallet: WalletState | null = null) {
        this.wallet = wallet ?? createWallet(DEFAULT_RESEARCH_CAPITAL);
        this.wallet.capitalState ??= 'active';
        this.wallet.capitalHaltReason ??= null;
        this.wallet.failedCycles ??= 0;
        this.wallet.explicitResets ??= 0;
    }

    getState(): WalletState {
        return this.wallet;
    }

    /** Update the CONFIGURED capital. Never rewrites a running cycle's history. */
    setConfiguredCapital(value: number): void {
        this.wallet.configuredCapital = clampCapital(value);
    }

    /**
     * Explicitly start a new research cycle using the currently configured
     * capital. The previous cycle is archived intact — knowledge, journal and
     * intelligence age are untouched by design.
     */
    startNewCycle(reason: 'manual_new_cycle' | 'floor_reset', at = Date.now()): ResearchCycle | null {
        const previous = this.wallet.cycle;
        if (!previous.endedAt) {
            previous.endedAt = at;
            previous.endReason = reason;
        }
        this.archive(previous);
        const next = createCycle(previous.cycleNumber + 1, this.wallet.configuredCapital, at);
        this.wallet.cycle = next;
        this.wallet.capitalState = 'active';
        this.wallet.capitalHaltReason = null;
        this.wallet.explicitResets = (this.wallet.explicitResets ?? 0) + 1;
        return next;
    }

    /** Reserve simulated stake. Returns false when funds are insufficient. */
    applyStake(stake: number): boolean {
        const clean = Math.round(stake * 100) / 100;
        if (
            this.wallet.capitalState === 'capital_halted' ||
            !Number.isFinite(clean) ||
            clean <= 0 ||
            clean > this.wallet.cycle.balance
        ) {
            return false;
        }
        this.wallet.cycle.balance = Math.round((this.wallet.cycle.balance - clean) * 100) / 100;
        return true;
    }

    releaseStake(stake: number): void {
        const clean = Math.max(0, Math.round(stake * 100) / 100);
        this.wallet.cycle.balance = Math.round((this.wallet.cycle.balance + clean) * 100) / 100;
    }

    /**
     * Settle a virtual trade whose WIN/LOSS was already determined by the
     * authoritative resolver. Updates balances, drawdown, cycle statistics
     * and records a terminal capital halt without refilling the wallet.
     */
    settle(win: boolean, stake: number, payoutRate: number, at = Date.now()): VirtualSettlementResult {
        const cleanStake = Math.max(0, Math.round(stake * 100) / 100);
        const cleanPayoutRate = Number.isFinite(payoutRate) && payoutRate >= 0 ? payoutRate : 0;
        const payout = win ? cleanStake * (1 + cleanPayoutRate) : 0;
        return this.settleExact(win, cleanStake, payout, at);
    }

    settleExact(win: boolean, stake: number, payout: number, at = Date.now()): VirtualSettlementResult {
        const cycle = this.wallet.cycle;
        const cleanStake = Math.max(0, Math.round(stake * 100) / 100);
        const cleanPayout = Number.isFinite(payout) && payout >= 0 ? Math.round(payout * 100) / 100 : 0;
        const pnl = win ? Math.round((cleanPayout - cleanStake) * 100) / 100 : -cleanStake;
        cycle.balance = Math.round((cycle.balance + (win ? cleanPayout : 0)) * 100) / 100;
        cycle.realizedPnl = Math.round((cycle.realizedPnl + pnl) * 100) / 100;
        cycle.trades += 1;
        if (win) cycle.wins += 1;
        else cycle.losses += 1;
        this.wallet.lifetimeTrades += 1;
        if (win) this.wallet.lifetimeWins += 1;
        else this.wallet.lifetimeLosses += 1;

        cycle.highWaterMark = Math.max(cycle.highWaterMark, cycle.balance);
        cycle.lowestBalance = Math.min(cycle.lowestBalance, cycle.balance);
        const drawdown =
            cycle.highWaterMark > 0 ? Math.max(0, (cycle.highWaterMark - cycle.balance) / cycle.highWaterMark) : 0;
        cycle.maxDrawdown = Math.max(cycle.maxDrawdown, drawdown);

        let cycleEnded: ResearchCycle | null = null;
        let capitalHalted = false;
        if (cycle.balance < CAPITAL_FLOOR && this.wallet.capitalState !== 'capital_halted') {
            cycle.endedAt = at;
            cycle.endReason = 'capital_halted';
            this.wallet.capitalState = 'capital_halted';
            this.wallet.capitalHaltReason = 'insufficient_minimum_risk';
            this.wallet.failedCycles = (this.wallet.failedCycles ?? 0) + 1;
            cycleEnded = { ...cycle };
            capitalHalted = true;
        }
        return {
            win,
            pnl,
            balanceAfter: this.wallet.cycle.balance,
            drawdown,
            capitalHalted,
            floorReset: false,
            cycleEnded,
        };
    }

    syncCapitalSnapshot(snapshot: CapitalStewardSnapshot): void {
        const cycle = this.wallet.cycle;
        cycle.balance = snapshot.cashCents / 100;
        cycle.realizedPnl = snapshot.realizedPnlCents / 100;
        cycle.highWaterMark = snapshot.highWaterEquityCents / 100;
        cycle.lowestBalance = Math.min(cycle.lowestBalance, snapshot.equityCents / 100);
        cycle.maxDrawdown = Math.max(cycle.maxDrawdown, snapshot.drawdownBasisPoints / 10_000);
        this.wallet.capitalState = snapshot.state;
        this.wallet.capitalHaltReason = snapshot.haltReason;
        if (snapshot.state === 'capital_halted' && !cycle.endedAt) {
            cycle.endedAt = Date.now();
            cycle.endReason = 'capital_halted';
            this.wallet.failedCycles = (this.wallet.failedCycles ?? 0) + 1;
        }
    }

    currentDrawdown(): number {
        const cycle = this.wallet.cycle;
        return cycle.highWaterMark > 0 ? Math.max(0, (cycle.highWaterMark - cycle.balance) / cycle.highWaterMark) : 0;
    }

    /**
     * Capital-stewardship evaluation for the CURRENT cycle. A zero-trade or
     * under-participating cycle scores exactly 0 — refusing every trade can
     * never look superior to disciplined participation (document section 43).
     */
    stewardship(): number {
        const cycle = this.wallet.cycle;
        const expectancy = cycle.trades > 0 ? cycle.realizedPnl / cycle.trades : 0;
        return stewardshipScore({
            trades: cycle.trades,
            returnRatio: cycle.startingCapital > 0 ? cycle.realizedPnl / cycle.startingCapital : 0,
            maxDrawdown: cycle.maxDrawdown,
            expectancy,
        });
    }

    participationValid(): boolean {
        return this.wallet.cycle.trades >= MIN_PARTICIPATION_TRADES;
    }

    private archive(cycle: ResearchCycle): void {
        this.wallet.archivedCycles.push({ ...cycle });
        while (this.wallet.archivedCycles.length > 10) this.wallet.archivedCycles.shift();
    }
}
