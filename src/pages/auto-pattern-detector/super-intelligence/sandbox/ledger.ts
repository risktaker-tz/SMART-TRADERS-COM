/**
 * Super Intelligence — virtual research ledger (document section 47).
 *
 * Structured internal research evidence, strictly separate from the user's
 * real trade history and from the user-facing Intelligence Journal. Bounded
 * in memory; only a compact tail is persisted ("learn broadly, store
 * narrowly"). This module contains no network code.
 */

import type { APDPredictionKind } from '../../types';
import type { LedgerEntry } from '../models';
import { CAPS } from '../models';

export class VirtualLedger {
    private entries: LedgerEntry[] = [];

    append(entry: LedgerEntry): void {
        this.entries.push(entry);
        while (this.entries.length > CAPS.LEDGER_MEMORY) this.entries.shift();
    }

    all(): LedgerEntry[] {
        return [...this.entries];
    }

    /** Compact persisted tail — never the full in-memory evidence. */
    persistedTail(): LedgerEntry[] {
        return this.entries.slice(-CAPS.LEDGER_PERSISTED_TAIL).map(entry => ({ ...entry }));
    }

    restore(tail: LedgerEntry[]): void {
        this.entries = [...tail].slice(-CAPS.LEDGER_PERSISTED_TAIL);
    }

    clear(): void {
        this.entries = [];
    }

    summarize(): { trades: number; wins: number; losses: number } {
        const wins = this.entries.filter(entry => entry.win === true).length;
        const losses = this.entries.filter(entry => entry.win === false).length;
        return { trades: this.entries.length, wins, losses };
    }
}

export const makeLedgerEntry = (seed: Omit<LedgerEntry, 'id'>): LedgerEntry => ({
    ...seed,
    id: `${seed.cycleNumber}:${seed.at}:${seed.symbol}:${seed.kind}`,
});

export type { APDPredictionKind };
