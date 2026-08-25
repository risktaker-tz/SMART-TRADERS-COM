/**
 * Super Intelligence — Virtual Research Account (document sections 39-47).
 *
 * ONE purely simulated wallet per user. Virtual research trades are internal
 * evidence, never API trades: this module contains no network code of any
 * kind and imports nothing that can reach a purchase endpoint. Balances,
 * cycles, floors and stewardship live entirely inside Super Intelligence
 * state and can never touch the real or demo account.
 */

import {
    CAPITAL_FLOOR,
    MIN_PARTICIPATION_TRADES,
    stewardshipScore,
    VIRTUAL_PAYOUT,
} from '../evidence';
import type { ResearchCycle, WalletState } from '../models';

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
});

export const clampCapital = (value: number): number => {
    if (!Number.isFinite(value)) return DEFAULT_RESEARCH_CAPITAL;
    return Math.round(Math.min(MAX_RESEARCH_CAPITAL, Math.max(MIN_RESEARCH_CAPITAL, value)) * 100) / 100;
};

/**
 * The virtual account. Deterministic, synchronous, side-effect free apart
 * from its own state. Payouts use the documented fixed research approximation
 * (VIRTUAL_PAYOUT) — the win/loss determination itself is always resolved by
 * the exact contract semantics, never by this module.
 */
export class VirtualResearchAccount {
    private wallet: WalletState;

    constructor(wallet: WalletState | null = null) {
        this.wallet = wallet ?? createWallet(DEFAULT_RESEARCH_CAPITAL);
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
        if (!previous.endedAt && reason === 'floor_reset') {
            // Only an actual floor breach ends a cycle automatically.
            return null;
        }
        if (!previous.endedAt) {
            previous.endedAt = at;
            previous.endReason = reason;
            this.archive(previous);
        }
        const next = createCycle(previous.cycleNumber + 1, this.wallet.configuredCapital, at);
        this.wallet.cycle = next;
        return next;
    }

    /** Reserve simulated stake. Returns false when funds are insufficient. */
    applyStake(stake: number): boolean {
        const clean = Math.round(stake * 100) / 100;
        if (!Number.isFinite(clean) || clean <= 0 || clean > this.wallet.cycle.balance) return false;
        this.wallet.cycle.balance = Math.round((this.wallet.cycle.balance - clean) * 100) / 100;
        return true;
    }

    /**
     * Settle a virtual trade whose WIN/LOSS was already determined by the
     * authoritative resolver. Updates balances, drawdown, cycle statistics
     * and enforces the automatic reset floor.
     */
    settle(win: boolean, stake: number, at = Date.now()): VirtualSettlementResult {
        const cycle = this.wallet.cycle;
        const cleanStake = Math.max(0, Math.round(stake * 100) / 100);
        const pnl = win ? Math.round(cleanStake * VIRTUAL_PAYOUT * 100) / 100 : -cleanStake;
        cycle.balance = Math.round((cycle.balance + cleanStake + pnl) * 100) / 100;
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
        let floorReset = false;
        if (cycle.balance < CAPITAL_FLOOR) {
            cycle.endedAt = at;
            cycle.endReason = 'floor_reset';
            this.archive(cycle);
            const next = createCycle(cycle.cycleNumber + 1, this.wallet.configuredCapital, at);
            this.wallet.cycle = next;
            cycleEnded = cycle;
            floorReset = true;
        }
        return { win, pnl, balanceAfter: this.wallet.cycle.balance, drawdown, floorReset, cycleEnded };
    }

    currentDrawdown(): number {
        const cycle = this.wallet.cycle;
        return cycle.highWaterMark > 0
            ? Math.max(0, (cycle.highWaterMark - cycle.balance) / cycle.highWaterMark)
            : 0;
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
