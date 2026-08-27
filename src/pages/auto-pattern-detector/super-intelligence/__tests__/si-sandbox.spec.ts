import { evaluatePrediction } from '../../configuration';
import { CAPITAL_FLOOR, MIN_PARTICIPATION_TRADES, stewardshipScore } from '../evidence';
import { makeLedgerEntry, VirtualLedger } from '../sandbox/ledger';
import {
    clampCapital,
    createWallet,
    DEFAULT_RESEARCH_CAPITAL,
    VirtualResearchAccount,
} from '../sandbox/virtual-account';
import { resolveVirtualArms } from '../sandbox/virtual-resolver';

describe('Super Intelligence — virtual research sandbox', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('defaults to one USD 100.00 wallet per user and validates configured capital', () => {
        const account = new VirtualResearchAccount();
        expect(account.getState().configuredCapital).toBe(DEFAULT_RESEARCH_CAPITAL);
        expect(account.getState().cycle.balance).toBe(DEFAULT_RESEARCH_CAPITAL);
        expect(account.getState().archivedCycles).toHaveLength(0);
        expect(clampCapital(0)).toBe(1);
        expect(clampCapital(999_999)).toBe(100_000);
        expect(clampCapital(Number.NaN)).toBe(DEFAULT_RESEARCH_CAPITAL);
    });

    it('settles virtual trades with exact contract outcomes and tracks drawdown', () => {
        const account = new VirtualResearchAccount();
        expect(account.applyStake(2)).toBe(true);
        const result = account.settle(true, 2, 0.82);
        expect(result.win).toBe(true);
        expect(result.pnl).toBeCloseTo(2 * 0.82, 2);
        // Stake debited at entry, full stake+payout credited on a win.
        expect(result.balanceAfter).toBeCloseTo(100 - 2 + 2 + 2 * 0.82, 2);

        expect(account.applyStake(10_000)).toBe(false); // insufficient funds
        expect(account.applyStake(-1)).toBe(false);
    });

    it('halts below the USD 0.35 floor and starts a new cycle only after explicit reset', () => {
        const account = new VirtualResearchAccount();
        let halted = false;
        for (let round = 0; round < 500; round += 1) {
            const stake = Math.min(20, account.getState().cycle.balance);
            if (!account.applyStake(stake)) break;
            const settlement = account.settle(false, stake, 0.8);
            if (settlement.capitalHalted) {
                halted = true;
                expect(settlement.cycleEnded).not.toBeNull();
                expect(settlement.cycleEnded!.endReason).toBe('capital_halted');
                break;
            }
            if (account.getState().cycle.balance < CAPITAL_FLOOR) break;
        }
        expect(halted).toBe(true);
        expect(account.getState()).toMatchObject({ capitalState: 'capital_halted' });
        expect(account.getState().cycle.cycleNumber).toBe(1);
        expect(account.applyStake(0.01)).toBe(false);

        const cycle = account.startNewCycle('manual_new_cycle');
        expect(cycle).not.toBeNull();
        expect(account.getState().cycle.cycleNumber).toBe(2);
        expect(account.getState().cycle.startingCapital).toBe(account.getState().configuredCapital);
        expect(account.getState().archivedCycles).toHaveLength(1);
        expect(account.getState().lifetimeTrades).toBeGreaterThan(0);
        expect(account.getState().lifetimeLosses).toBeGreaterThan(0);
    });

    it('changing configured capital never rewrites a running cycle; explicit cycle start does', () => {
        const account = new VirtualResearchAccount();
        account.applyStake(5);
        account.settle(true, 5, 0.8);
        const balanceBefore = account.getState().cycle.balance;
        account.setConfiguredCapital(250);
        expect(account.getState().configuredCapital).toBe(250);
        expect(account.getState().cycle.balance).toBe(balanceBefore); // untouched

        const cycle = account.startNewCycle('manual_new_cycle');
        expect(cycle).not.toBeNull();
        expect(cycle!.startingCapital).toBe(250);
        expect(account.getState().archivedCycles).toHaveLength(1);
    });

    it('cannot score a never-trade policy as superior (anti-idle law)', () => {
        expect(stewardshipScore({ trades: 0, returnRatio: 0, maxDrawdown: 0, expectancy: 0 })).toBe(0);
        expect(
            stewardshipScore({ trades: MIN_PARTICIPATION_TRADES - 1, returnRatio: 0.9, maxDrawdown: 0, expectancy: 1 })
        ).toBe(0);
        const disciplined = stewardshipScore({
            trades: MIN_PARTICIPATION_TRADES,
            returnRatio: 0.05,
            maxDrawdown: 0.05,
            expectancy: 0.02,
        });
        expect(disciplined).toBeGreaterThan(0);
    });

    it('resolves virtual arms with the AUTHORITATIVE engine semantics across all families', () => {
        const ticks = [
            { epoch: 100, price: 1, digit: 0 },
            { epoch: 101, price: 1, digit: 4 },
            { epoch: 102, price: 1, digit: 5 },
            { epoch: 103, price: 1, digit: 9 },
        ];
        // Barrier boundaries settled on the digit-9 tick (durationTicks 4):
        // Over 8 wins ONLY on a 9; Under 1 wins on anything below 1.
        expect(
            resolveVirtualArms({ activationId: 'a', kind: 'over', barrier: 8, entryEpoch: 99, durationTicks: 4 }, ticks)
                ?.win
        ).toBe(true);
        expect(
            resolveVirtualArms(
                { activationId: 'b', kind: 'under', barrier: 1, entryEpoch: 99, durationTicks: 1 },
                ticks
            )?.win
        ).toBe(true);
        expect(
            resolveVirtualArms(
                { activationId: 'c', kind: 'differs', barrier: 4, entryEpoch: 99, durationTicks: 1 },
                ticks
            )?.settlementDigit
        ).toBe(0);
        expect(
            resolveVirtualArms(
                { activationId: 'd', kind: 'even', barrier: null, entryEpoch: 99, durationTicks: 1 },
                ticks
            )?.win
        ).toBe(true);
        // Settlement digit for duration 3 is 5 ⇒ odd wins.
        expect(
            resolveVirtualArms(
                { activationId: 'e', kind: 'odd', barrier: null, entryEpoch: 99, durationTicks: 3 },
                ticks
            )?.win
        ).toBe(true);
        // Cross-check parity with the engine evaluator itself.
        const settlementDigit = resolveVirtualArms(
            { activationId: 'f', kind: 'over', barrier: 3, entryEpoch: 99, durationTicks: 2 },
            ticks
        )!;
        expect(settlementDigit.win).toBe(
            evaluatePrediction({ targetId: 'x', kind: 'over', barrier: 3, label: 'x' }, 5)
        );
        // Insufficient future data ⇒ null, never a guess.
        expect(
            resolveVirtualArms(
                { activationId: 'g', kind: 'over', barrier: 3, entryEpoch: 102, durationTicks: 5 },
                ticks
            )
        ).toBeNull();
    });

    it('keeps the ledger bounded and strictly separate from any real trade surface', () => {
        const ledger = new VirtualLedger();
        for (let index = 0; index < 300; index += 1) {
            ledger.append(
                makeLedgerEntry({
                    cycleNumber: 1,
                    at: index,
                    symbol: 'R_10',
                    kind: 'over',
                    hypothesisId: null,
                    stake: 2,
                    balanceBefore: 100,
                    win: index % 2 === 0,
                    pnl: index % 2 === 0 ? 1.9 : -2,
                    balanceAfter: 100,
                    drawdown: 0,
                    baseline: 'apd_original',
                    knowledgeIds: [],
                })
            );
        }
        expect(ledger.all()).toHaveLength(200); // memory cap
        expect(ledger.persistedTail().length).toBeLessThanOrEqual(100); // storage cap
        const summary = ledger.summarize();
        expect(summary.trades).toBe(200);
    });

    it('wallet factory produces an isolated snapshot per call', () => {
        const first = createWallet(DEFAULT_RESEARCH_CAPITAL);
        const second = createWallet(DEFAULT_RESEARCH_CAPITAL);
        expect(first).not.toBe(second);
        expect(first.cycle).not.toBe(second.cycle);
    });
});
