import type { APDTick } from '../../types';
import { DigitTrendEngine } from '../engine';
import { DIGIT_TREND_POLICY_V1, type DigitTrendPolicy } from '../policy';

const immediatePolicy: DigitTrendPolicy = {
    ...DIGIT_TREND_POLICY_V1,
    transitionConfirmationSamples: 1,
};

const makeTick = (digit: number, index: number): APDTick => ({
    digit,
    epoch: 1_000 + index,
    price: 100 + digit / 100,
});

const feed = (engine: DigitTrendEngine, digits: number[], startIndex = 0) => {
    let snapshot = engine.getSnapshot();
    digits.forEach((digit, index) => {
        snapshot = engine.ingest(makeTick(digit, startIndex + index));
    });
    return snapshot;
};

const mirrorDigit = (digit: number): number => 9 - digit;
const flipParity = (digit: number): number => (digit % 2 === 0 ? digit + 1 : digit - 1);

const overSequences = {
    strong: [...Array(20).keys()].map(index => (index % 2 === 0 ? 6 : 1)).concat(Array(11).fill(6)),
    medium: [...Array(26).keys()].map(index => (index % 2 === 0 ? 6 : 1)).concat(Array(4).fill(6)),
    weak: [...Array(8).fill(6), ...Array(8).fill(1), ...Array(8).fill(6), ...Array(4).fill(1), 6, 6],
} as const;

describe('DigitTrendEngine', () => {
    it('keeps every family insufficient until the configured maturity is reached', () => {
        const engine = new DigitTrendEngine({ historySize: 120, policy: immediatePolicy });
        const snapshot = feed(engine, Array(29).fill(6));

        expect(snapshot.sampleSize).toBe(29);
        expect(snapshot.overUnder).toMatchObject({ direction: 'insufficient', strength: 'insufficient' });
        expect(snapshot.parity).toMatchObject({ direction: 'insufficient', strength: 'insufficient' });
        Object.values(snapshot.differsByDigit).forEach(state => {
            expect(state).toMatchObject({ direction: 'insufficient', strength: 'insufficient' });
        });
    });

    it.each([
        ['strong', overSequences.strong],
        ['medium', overSequences.medium],
        ['weak', overSequences.weak],
    ] as const)('classifies %s over and its mirrored under sequence symmetrically', (strength, overDigits) => {
        const over = feed(new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }), [...overDigits]);
        const under = feed(
            new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }),
            [...overDigits].map(mirrorDigit)
        );

        expect(over.overUnder).toMatchObject({ direction: 'over', strength });
        expect(under.overUnder).toMatchObject({ direction: 'under', strength });
        expect(over.overUnder.evidence.upperZoneRun).toBe(under.overUnder.evidence.lowerZoneRun);
        expect(over.overUnder.evidence.upperResidenceRatio).toBeCloseTo(
            under.overUnder.evidence.lowerResidenceRatio,
            10
        );
        expect(over.overUnder.confidence).toBe(under.overUnder.confidence);
    });

    it.each([
        ['even', [...Array(11).fill(1), ...Array(12).fill(2), ...Array(2).fill(1), ...Array(5).fill(2)]],
        ['odd', [...Array(11).fill(1), ...Array(12).fill(2), ...Array(2).fill(1), ...Array(5).fill(2)].map(flipParity)],
    ] as const)('classifies a strong %s parity regime', (direction, digits) => {
        const snapshot = feed(new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }), [...digits]);

        expect(snapshot.parity).toMatchObject({ direction, strength: 'strong' });
        expect(direction === 'even' ? snapshot.parity.evidence.evenRun : snapshot.parity.evidence.oddRun).toBe(5);
    });

    it.each([
        ['medium', [...Array(11).fill(1), ...Array(15).fill(2), 1, ...Array(3).fill(2)]],
        ['weak', [...Array(14).fill(1), ...Array(14).fill(2), 2, 2]],
    ] as const)('classifies a %s even parity regime', (strength, digits) => {
        const snapshot = feed(new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }), [...digits]);

        expect(snapshot.parity).toMatchObject({ direction: 'even', strength });
    });

    it('classifies strict parity alternation as consolidation', () => {
        const digits = Array.from({ length: 40 }, (_, index) => (index % 2 === 0 ? 2 : 1));
        const snapshot = feed(new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }), digits);

        expect(snapshot.parity).toMatchObject({
            direction: 'consolidation',
            strength: 'consolidation',
        });
        expect(snapshot.parity.evidence.transitionRate).toBe(1);
        expect(snapshot.parity.evidence.parityBias).toBe('balanced');
    });

    it('tracks Differs evidence per digit and recognizes decline with a long recurrence gap', () => {
        const prior = Array.from({ length: 40 }, (_, index) => {
            if (index % 6 === 0) return 3;
            return [0, 1, 2, 4, 5, 6][index % 6];
        });
        const recent = Array.from({ length: 40 }, (_, index) => (index % 2 === 0 ? 7 : [0, 1, 2, 4][index % 4]));
        const snapshot = feed(
            new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }),
            prior.concat(recent)
        );

        expect(snapshot.differsByDigit[3]).toMatchObject({
            direction: 'differs',
            strength: 'strong',
            evidence: {
                targetDigit: 3,
                targetDigitRate: 0,
                targetDigitRateDirection: 'declining',
            },
        });
        expect(snapshot.differsByDigit[3].evidence.targetDigitRecurrenceGap).toBeGreaterThanOrEqual(
            DIGIT_TREND_POLICY_V1.differs.strongMinGap
        );
        expect(snapshot.differsByDigit[3].evidence.rollingRecurrenceGapAverage).toBeGreaterThanOrEqual(
            DIGIT_TREND_POLICY_V1.differs.strongMinAverageGap
        );
        expect(snapshot.differsByDigit[7]).toMatchObject({
            direction: 'differs',
            strength: 'weak',
            evidence: { targetDigit: 7, targetDigitRateDirection: 'gaining' },
        });
        expect(snapshot.differsByDigit[4].evidence.targetDigit).toBe(4);
        expect(snapshot.differsByDigit[4].evidence).not.toEqual(snapshot.differsByDigit[3].evidence);
    });

    it('rejects a duplicate latest tick without advancing sequence or state', () => {
        const engine = new DigitTrendEngine({ historySize: 120 });
        const tick = makeTick(6, 0);
        const first = engine.ingest(tick);
        const duplicate = engine.ingest({ ...tick });

        expect(duplicate).toEqual(first);
        expect(duplicate.sequence).toBe(1);
        expect(engine.getStateSize()).toBe(1);
    });

    it('uses hysteresis to prevent a transient opposite-zone tick from flipping an accepted trend', () => {
        const onTransition = jest.fn();
        const engine = new DigitTrendEngine({ historySize: 120, onTransition });
        const accepted = feed(engine, overSequences.strong.concat([6, 6]));
        expect(accepted.overUnder).toMatchObject({ direction: 'over', strength: 'strong' });
        onTransition.mockClear();

        const transient = engine.ingest(makeTick(1, accepted.sequence));
        const resumed = engine.ingest(makeTick(6, transient.sequence));

        expect(transient.overUnder).toMatchObject({
            direction: 'over',
            strength: 'strong',
            phase: 'transitioning',
        });
        expect(transient.overUnder.confidence).toBeLessThan(accepted.overUnder.confidence);
        expect(resumed.overUnder).toMatchObject({ direction: 'over', strength: 'strong' });
        expect(onTransition).not.toHaveBeenCalled();
    });

    it('accepts a confirmed reversal and emits the transition without reviving the old state', () => {
        const onTransition = jest.fn();
        const engine = new DigitTrendEngine({ historySize: 120, onTransition });
        const accepted = feed(engine, overSequences.strong.concat([6, 6]));
        const reversed = feed(engine, Array(50).fill(1), accepted.sequence);

        expect(reversed.overUnder).toMatchObject({ direction: 'under', strength: 'strong' });
        expect(reversed.overUnder.trendChangedAt).toBeGreaterThan(accepted.overUnder.trendChangedAt);
        expect(onTransition).toHaveBeenCalledWith(
            expect.objectContaining({ family: 'over_under', direction: 'under' })
        );
    });

    it.each([
        [
            'strengthening',
            Array.from({ length: 80 }, (_, index) => (index % 2 === 0 ? 6 : 1)).concat(
                Array(10).fill(1),
                Array(30).fill(6)
            ),
        ],
        ['weakening', [...Array(80).fill(6), ...Array(15).fill(1), ...Array(25).fill(6)]],
    ] as const)('reports an evidence-based %s phase', (phase, digits) => {
        const snapshot = feed(new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }), [...digits]);

        expect(snapshot.overUnder).toMatchObject({ direction: 'over', strength: 'strong', phase });
    });

    it('deduplicates the history-to-live overlap and replays identical evidence deterministically', () => {
        const history = Array.from({ length: 100 }, (_, index) => makeTick(index % 10, index));
        const first = new DigitTrendEngine({ historySize: 100, policy: immediatePolicy });
        const second = new DigitTrendEngine({ historySize: 100, policy: immediatePolicy });

        const seeded = first.seed(history);
        const overlap = first.ingest({ ...history.at(-1)! });
        const replayed = second.seed(history);

        expect(overlap).toEqual(seeded);
        expect(first.getStateSize()).toBe(100);
        expect(replayed).toEqual(seeded);
    });

    it('keeps retained state bounded by the configured history size', () => {
        const engine = new DigitTrendEngine({ historySize: 50, policy: immediatePolicy });
        const snapshot = feed(
            engine,
            Array.from({ length: 500 }, (_, index) => index % 10)
        );

        expect(engine.getStateSize()).toBe(50);
        expect(snapshot.sampleSize).toBe(50);
        expect(snapshot.sequence).toBe(500);
    });

    it('uses family-specific adaptive horizons while preserving the latest horizon as the direction anchor', () => {
        const oldUnder = Array(960).fill(1);
        const latestOver = Array(40).fill(6);
        const snapshot = feed(
            new DigitTrendEngine({ historySize: 1_000, policy: immediatePolicy }),
            oldUnder.concat(latestOver)
        );

        expect(snapshot.sampleSize).toBe(1_000);
        expect(snapshot.overUnder.evaluatedWindows).toEqual([40, 120, 360]);
        expect(snapshot.differsByDigit[3].evaluatedWindows).toEqual([100, 300, 1_000]);
        expect(snapshot.parity.evaluatedWindows).toEqual([40, 120, 360]);
        expect(snapshot.overUnder).toMatchObject({
            direction: 'over',
            phase: 'transitioning',
            horizonAgreement: expect.any(Number),
        });
        expect(snapshot.overUnder.horizonAgreement).toBeLessThan(1);
    });

    it('does not let an older directional horizon override current short-horizon consolidation', () => {
        const shortConsolidation = [
            ...Array.from({ length: 22 }, (_, index) => (index % 2 === 0 ? 1 : 6)),
            ...Array(7).fill(1),
            ...Array(11).fill(6),
        ];
        const snapshot = feed(
            new DigitTrendEngine({ historySize: 120, policy: immediatePolicy }),
            Array(80).fill(6).concat(shortConsolidation)
        );

        expect(snapshot.overUnder).toMatchObject({
            direction: 'consolidation',
            strength: 'consolidation',
            phase: 'consolidating',
        });
        expect(snapshot.overUnder.evaluatedWindows).toEqual([40, 120]);
    });

    it('adapts every family horizon to a smaller user-configured history without inventing evidence', () => {
        const engine = new DigitTrendEngine({ historySize: 250, policy: immediatePolicy });
        const snapshot = feed(
            engine,
            Array.from({ length: 500 }, (_, index) => index % 10)
        );

        expect(engine.getStateSize()).toBe(250);
        expect(snapshot.sampleSize).toBe(250);
        expect(snapshot.overUnder.evaluatedWindows).toEqual([40, 120, 250]);
        expect(snapshot.differsByDigit[0].evaluatedWindows).toEqual([100, 250]);
        expect(snapshot.parity.evaluatedWindows).toEqual([40, 120, 250]);
    });

    it('keeps twenty isolated 20,000-history configurations within a bounded live processing budget', () => {
        const engines = Array.from({ length: 20 }, () => new DigitTrendEngine({ historySize: 20_000 }));
        engines.forEach((engine, workerIndex) => {
            engine.seed(
                Array.from({ length: 20_000 }, (_, index) =>
                    makeTick((index + workerIndex) % 10, workerIndex * 10_000 + index)
                )
            );
        });

        const startedAt = performance.now();
        engines.forEach((engine, workerIndex) => {
            for (let offset = 0; offset < 100; offset += 1) {
                engine.ingest(makeTick((offset + workerIndex) % 10, 100_000 + workerIndex * 1_000 + offset));
            }
        });
        const elapsed = performance.now() - startedAt;

        expect(elapsed).toBeLessThan(5_000);
        expect(engines.every(engine => engine.getStateSize() === DIGIT_TREND_POLICY_V1.analysisWindow)).toBe(true);
    });
});
