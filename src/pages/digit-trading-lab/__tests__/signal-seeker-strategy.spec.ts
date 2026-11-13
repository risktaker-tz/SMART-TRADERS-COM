// ═══════════════════════════════════════════════════════════════════════
// Signal Seeker — pure strategy + rotation tests (master spec §10).
// Covers the authoritative eight-branch transition table, the fixed
// contract/barrier mapping with EXCLUSIVE barriers, the rotation
// semantics (skip / wrap / explicit pause / no blacklist / same-market)
// and the spec §4.3 concrete walkthrough.
// ═══════════════════════════════════════════════════════════════════════

import { buildSignalSeekerMonitorRows, describeSignalSeekerMonitorStatus } from '../signal-seeker-monitor';
import {
    advanceCurrentSignalSeekerMarket,
    advanceSignalSeekerRotation,
    createSignalSeekerRotation,
    currentSignalSeekerMarket,
    resolveNextSignalSeekerMarket,
    withSignalSeekerIndex,
} from '../signal-seeker-rotation';
import {
    isSignalSeekerWinningDigit,
    SIGNAL_SEEKER_INITIAL_PHASE,
    SIGNAL_SEEKER_PHASES,
    signalSeekerContractFor,
    signalSeekerOverWinningDigits,
    signalSeekerUnderWinningDigits,
    transitionSignalSeeker,
} from '../signal-seeker-strategy';

// ─── The authoritative transition table (tests 01–09 outcomes) ───
const TRANSITION_TABLE: Array<[string, 'WIN' | 'LOSS', string, boolean]> = [
    ['NORMAL_OVER_1', 'WIN', 'NORMAL_OVER_1', true], // 02
    ['NORMAL_OVER_1', 'LOSS', 'FIRST_UNDER_6', false], // 03 — SAME market
    ['FIRST_UNDER_6', 'WIN', 'NORMAL_OVER_1', true], // 04
    ['FIRST_UNDER_6', 'LOSS', 'OVER_2', true], // 05 — LEAVE market
    ['OVER_2', 'WIN', 'NORMAL_OVER_1', true], // 06
    ['OVER_2', 'LOSS', 'FINAL_UNDER_6', false], // 07 — SAME market
    ['FINAL_UNDER_6', 'WIN', 'NORMAL_OVER_1', true], // 08
    ['FINAL_UNDER_6', 'LOSS', 'NORMAL_OVER_1', true], // 09
];

describe.each(TRANSITION_TABLE)('transition %s + %s', (phase, result, expectedPhase, expectedAdvance) => {
    it(`moves to ${expectedPhase} (advance=${expectedAdvance})`, () => {
        expect(transitionSignalSeeker(phase as never, result)).toEqual({
            nextPhase: expectedPhase,
            advanceMarket: expectedAdvance,
        });
    });
});

describe('transition table warnings (spec §4.2)', () => {
    it('a losing FIRST Under 6 moves to a NEW market for Over 2', () => {
        expect(transitionSignalSeeker('FIRST_UNDER_6', 'LOSS').advanceMarket).toBe(true);
    });
    it('a losing Over 2 KEEPS the same market for the final Under 6', () => {
        expect(transitionSignalSeeker('OVER_2', 'LOSS').advanceMarket).toBe(false);
    });
    it('the FINAL Under 6 always resumes Over 1 regardless of outcome', () => {
        expect(transitionSignalSeeker('FINAL_UNDER_6', 'WIN')).toEqual({
            nextPhase: 'NORMAL_OVER_1',
            advanceMarket: true,
        });
        expect(transitionSignalSeeker('FINAL_UNDER_6', 'LOSS')).toEqual({
            nextPhase: 'NORMAL_OVER_1',
            advanceMarket: true,
        });
    });
    it('is pure and rejects unknown phases', () => {
        expect(transitionSignalSeeker('OVER_2', 'LOSS')).toEqual(transitionSignalSeeker('OVER_2', 'LOSS'));
        expect(() => transitionSignalSeeker('BOGUS' as never, 'WIN')).toThrow(/unknown phase/);
    });
    it('starts on Over 1', () => {
        expect(SIGNAL_SEEKER_INITIAL_PHASE).toBe('NORMAL_OVER_1');
        expect(SIGNAL_SEEKER_PHASES).toEqual(['NORMAL_OVER_1', 'FIRST_UNDER_6', 'OVER_2', 'FINAL_UNDER_6']);
    });
});

describe('focused contract checks (spec §10)', () => {
    it('Over 1: DIGITOVER barrier "1", wins on digits 2–9; digit 1 excluded', () => {
        const contract = signalSeekerContractFor('NORMAL_OVER_1');
        expect(contract.contractType).toBe('DIGITOVER');
        expect(contract.barrier).toBe('1');
        expect(contract.displayLabel).toBe('Over 1');
        expect(contract.winningDigits).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
        expect(signalSeekerOverWinningDigits(1)).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
        expect(isSignalSeekerWinningDigit('NORMAL_OVER_1', 1)).toBe(false); // barrier digit loses
        expect(isSignalSeekerWinningDigit('NORMAL_OVER_1', 2)).toBe(true);
        expect(isSignalSeekerWinningDigit('NORMAL_OVER_1', 9)).toBe(true);
        expect(isSignalSeekerWinningDigit('NORMAL_OVER_1', 0)).toBe(false);
    });

    it('Under 6: DIGITUNDER barrier "6", wins on digits 0–5; digit 6 excluded', () => {
        const first = signalSeekerContractFor('FIRST_UNDER_6');
        const final = signalSeekerContractFor('FINAL_UNDER_6');
        expect(first).toEqual(final);
        expect(first.contractType).toBe('DIGITUNDER');
        expect(first.barrier).toBe('6');
        expect(first.displayLabel).toBe('Under 6');
        expect(signalSeekerUnderWinningDigits(6)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(isSignalSeekerWinningDigit('FIRST_UNDER_6', 6)).toBe(false); // barrier digit loses
        expect(isSignalSeekerWinningDigit('FINAL_UNDER_6', 5)).toBe(true);
        expect(isSignalSeekerWinningDigit('FINAL_UNDER_6', 0)).toBe(true);
        expect(isSignalSeekerWinningDigit('FINAL_UNDER_6', 7)).toBe(false);
    });

    it('Over 2: DIGITOVER barrier "2", wins on digits 3–9; digit 2 excluded', () => {
        const contract = signalSeekerContractFor('OVER_2');
        expect(contract.contractType).toBe('DIGITOVER');
        expect(contract.barrier).toBe('2');
        expect(contract.displayLabel).toBe('Over 2');
        expect(contract.winningDigits).toEqual([3, 4, 5, 6, 7, 8, 9]);
        expect(isSignalSeekerWinningDigit('OVER_2', 2)).toBe(false); // barrier digit loses
        expect(isSignalSeekerWinningDigit('OVER_2', 3)).toBe(true);
    });

    it('rejects non-digit barriers', () => {
        expect(() => signalSeekerOverWinningDigits(10)).toThrow(/invalid digit barrier/);
        expect(() => signalSeekerUnderWinningDigits(-1)).toThrow(/invalid digit barrier/);
    });
});

describe('§4.3 concrete walkthrough (markets A→B→C→D→E)', () => {
    it('matches the spec sequence exactly', () => {
        const markets = ['A', 'B', 'C', 'D', 'E'];
        let rotation = createSignalSeekerRotation(markets);
        let phase = SIGNAL_SEEKER_INITIAL_PHASE;
        expect(currentSignalSeekerMarket(rotation)).toBe('A');

        // A Over 1 WIN → rotate to B, Over 1 again.
        let action = transitionSignalSeeker(phase, 'WIN');
        phase = action.nextPhase;
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('B');
        expect(phase).toBe('NORMAL_OVER_1');

        // B Over 1 WIN → rotate to C.
        action = transitionSignalSeeker(phase, 'WIN');
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('C');

        // C Over 1 LOSS → REMAIN on C, Under 6 next.
        action = transitionSignalSeeker(phase, 'LOSS');
        const sameMarket = resolveNextSignalSeekerMarket(rotation, action.advanceMarket);
        phase = action.nextPhase;
        expect(sameMarket.rotation).toBe(rotation); // untouched — same object
        expect(currentSignalSeekerMarket(rotation)).toBe('C');
        expect(phase).toBe('FIRST_UNDER_6');
        expect(signalSeekerContractFor(phase).barrier).toBe('6');

        // C Under 6 LOSS → LEAVE C, rotate to D, Over 2 next.
        action = transitionSignalSeeker(phase, 'LOSS');
        phase = action.nextPhase;
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('D');
        expect(phase).toBe('OVER_2');
        expect(signalSeekerContractFor(phase).barrier).toBe('2');

        // D Over 2 LOSS → REMAIN on D, final Under 6.
        action = transitionSignalSeeker(phase, 'LOSS');
        const sameAgain = resolveNextSignalSeekerMarket(rotation, action.advanceMarket);
        phase = action.nextPhase;
        expect(sameAgain.rotation).toBe(rotation);
        expect(currentSignalSeekerMarket(rotation)).toBe('D');
        expect(phase).toBe('FINAL_UNDER_6');

        // D final Under 6 WIN → ALWAYS rotate to E, resume Over 1.
        action = transitionSignalSeeker(phase, 'WIN');
        phase = action.nextPhase;
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('E');
        expect(phase).toBe('NORMAL_OVER_1');
    });

    it('alternative recoveries: first Under 6 WIN, or Over 2 WIN after a recovery loss', () => {
        // C Under 6 WIN → D Over 1 (even with negative cumulative P&L — test 04).
        let rotation = withSignalSeekerIndex(createSignalSeekerRotation(['A', 'B', 'C', 'D', 'E']), 2);
        let action = transitionSignalSeeker('FIRST_UNDER_6', 'WIN');
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('D');
        expect(action.nextPhase).toBe('NORMAL_OVER_1');
        expect(signalSeekerContractFor(action.nextPhase).barrier).toBe('1');

        // C Under 6 LOSS → D Over 2 WIN → E Over 1.
        rotation = withSignalSeekerIndex(createSignalSeekerRotation(['A', 'B', 'C', 'D', 'E']), 2);
        action = transitionSignalSeeker('FIRST_UNDER_6', 'LOSS');
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('D');
        expect(action.nextPhase).toBe('OVER_2');
        action = transitionSignalSeeker('OVER_2', 'WIN');
        rotation = resolveNextSignalSeekerMarket(rotation, action.advanceMarket).rotation!;
        expect(currentSignalSeekerMarket(rotation)).toBe('E');
        expect(action.nextPhase).toBe('NORMAL_OVER_1');
    });
});

describe('rotation semantics (spec §5.2 — tests 13/14/15)', () => {
    it('test 15: end of list wraps to the first eligible market', () => {
        const rotation = withSignalSeekerIndex(createSignalSeekerRotation(['A', 'B', 'C']), 2);
        const { rotation: next } = resolveNextSignalSeekerMarket(rotation, true);
        expect(currentSignalSeekerMarket(next!)).toBe('A');
    });

    it('test 13: unavailable markets are skipped without a trade or a loss', () => {
        const rotation = withSignalSeekerIndex(createSignalSeekerRotation(['A', 'B', 'C', 'D']), 0);
        const result = advanceCurrentSignalSeekerMarket(rotation, symbol => symbol !== 'B');
        expect(result.index).toBe(2); // B skipped → C
        expect(currentSignalSeekerMarket(withSignalSeekerIndex(rotation, result.index!))).toBe('C');
    });

    it('test 14: no distinct eligible next market → explicit pause, never same market', () => {
        const twoMarkets = createSignalSeekerRotation(['A', 'B']);
        const result = advanceSignalSeekerRotation(twoMarkets, 0, () => false);
        expect(result.index).toBeNull();
        expect(result.pauseReason).toMatch(/No next eligible market/);

        const single = createSignalSeekerRotation(['A']);
        const singleResult = advanceCurrentSignalSeekerMarket(single);
        expect(singleResult.index).toBeNull();
        expect(singleResult.pauseReason).toMatch(/only one market is selected/);
    });

    it('no permanent blacklist: a skipped market is eligible again on the next wrap', () => {
        const rotation = withSignalSeekerIndex(createSignalSeekerRotation(['A', 'B', 'C']), 0);
        const first = advanceCurrentSignalSeekerMarket(rotation, symbol => symbol !== 'B'); // → C
        const second = advanceSignalSeekerRotation(rotation, first.index!, () => true); // → A
        const third = advanceSignalSeekerRotation(rotation, second.index!, symbol => symbol !== 'B'); // → C again
        expect(currentSignalSeekerMarket(withSignalSeekerIndex(rotation, third.index!))).toBe('C');
    });

    it('same-market phases never create an advance', () => {
        const rotation = withSignalSeekerIndex(createSignalSeekerRotation(['A', 'B']), 0);
        const { rotation: next, pauseReason } = resolveNextSignalSeekerMarket(rotation, false);
        expect(pauseReason).toBeNull();
        expect(next).toBe(rotation);
        expect(currentSignalSeekerMarket(next!)).toBe('A');
    });

    it('a full cycle visits each distinct eligible market exactly once', () => {
        let rotation = createSignalSeekerRotation(['A', 'B', 'C', 'D']);
        const visited: string[] = [];
        for (let index = 0; index < 4; index += 1) {
            visited.push(currentSignalSeekerMarket(rotation)!);
            rotation = withSignalSeekerIndex(rotation, advanceCurrentSignalSeekerMarket(rotation).index!);
        }
        expect(visited).toEqual(['A', 'B', 'C', 'D']);
    });
});

describe('monitor adapter', () => {
    const groupNames = {
        A: { group: 'continuous_indices', groupName: 'Continuous indices' },
        B: { group: 'jump_indices', groupName: 'Jump indices' },
    };

    it('ranks by rotation order with the active market first and truthful badges', () => {
        const rows = buildSignalSeekerMonitorRows(
            [
                { symbol: 'A', displayName: 'Market A', status: 'active_subscribed' },
                { symbol: 'B', displayName: 'Market B', status: 'queued' },
            ],
            groupNames,
            'NORMAL_OVER_1',
            1000
        );
        expect(rows).toHaveLength(2);
        expect(rows[0].rank).toBe(1);
        expect(rows[0].subscribed).toBe(true); // real subscription → LIVE
        expect(rows[0].side).toBe('over'); // current phase contract side
        expect(rows[0].qualifies).toBe(false); // never fabricates qualification
        expect(rows[1].rank).toBe(2);
        expect(rows[1].subscribed).toBe(false);
        expect(rows[1].side).toBeNull();
        expect(rows[0].groupName).toBe('Continuous indices');
    });

    it('Under 6 phases report the under side on the active row', () => {
        const rows = buildSignalSeekerMonitorRows(
            [{ symbol: 'A', displayName: 'Market A', status: 'active_settlement' }],
            groupNames,
            'FIRST_UNDER_6',
            1000
        );
        expect(rows[0].side).toBe('under');
        expect(rows[0].subscribed).toBe(true);
    });

    it('status text carries the phase contract, counts and pause reason', () => {
        const queue = [
            { symbol: 'A', displayName: 'Market A', status: 'active_subscribed' as const },
            { symbol: 'B', displayName: 'Market B', status: 'queued' as const },
        ];
        const running = describeSignalSeekerMonitorStatus(queue, 'NORMAL_OVER_1', true, null, 'Last: Over 1 WIN +0.35');
        expect(running).toContain('Over 1 (barrier 1)');
        expect(running).toContain('2 eligible · 1 live');
        expect(running).toContain('Next: Market B');
        expect(running).toContain('Last: Over 1 WIN +0.35');

        const paused = describeSignalSeekerMonitorStatus(
            queue,
            'OVER_2',
            true,
            'No next eligible market: all other selected markets are unavailable',
            null
        );
        expect(paused).toContain('PAUSED');
        expect(paused).toContain('Over 2 (barrier 2)');

        const idle = describeSignalSeekerMonitorStatus([], null, false, null, null);
        expect(idle).toContain('IDLE');
    });
});
