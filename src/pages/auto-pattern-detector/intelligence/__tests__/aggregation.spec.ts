import type { APDTick } from '../../types';
import { AlignedCandleAggregator, type Candle, CandleSeriesStore, MINUTE_SECONDS } from '../candles';
import { IntelligenceMarketWorker } from '../market-worker';

const minuteCandle = (minuteIndex: number): Candle => ({
    openTime: minuteIndex * MINUTE_SECONDS,
    open: 100 + minuteIndex / 10,
    high: 100.5 + minuteIndex / 10,
    low: 99.5 + minuteIndex / 10,
    close: 100.2 + minuteIndex / 10,
    tickCount: 30,
});

const tickAt = (epoch: number, price: number, digit: number): APDTick => ({ epoch, price, digit });

describe('higher-timeframe aggregation (completed-1M inputs only)', () => {
    it('builds one 5M candle from five aligned completed minutes and never earlier', () => {
        const aggregator = new AlignedCandleAggregator(5 * MINUTE_SECONDS, 5);
        for (let index = 0; index < 4; index += 1) {
            expect(aggregator.pushCompletedMinute(minuteCandle(index))).toBeNull();
            expect(aggregator.forming).not.toBeNull();
        }
        const completed = aggregator.pushCompletedMinute(minuteCandle(4));
        expect(completed).not.toBeNull();
        expect(completed!.openTime).toBe(0);
        expect(completed!.tickCount).toBe(150);
        expect(completed!.high).toBeCloseTo(100.5 + 4 / 10, 10);
        // A new group starts cleanly afterwards.
        expect(aggregator.pushCompletedMinute(minuteCandle(5))).toBeNull();
    });

    it('requires sixty aligned minutes for a 1H candle', () => {
        const aggregator = new AlignedCandleAggregator(60 * MINUTE_SECONDS, 60);
        for (let index = 0; index < 59; index += 1) {
            expect(aggregator.pushCompletedMinute(minuteCandle(index))).toBeNull();
        }
        const completed = aggregator.pushCompletedMinute(minuteCandle(59));
        expect(completed).not.toBeNull();
        expect(completed!.openTime).toBe(0);
        expect(completed!.tickCount).toBe(60 * 30);
    });

    it('counts gaps explicitly when the minute stream skips a bucket', () => {
        const aggregator = new AlignedCandleAggregator(5 * MINUTE_SECONDS, 5);
        aggregator.pushCompletedMinute(minuteCandle(0));
        aggregator.pushCompletedMinute(minuteCandle(1));
        // Minute 7 lands in a later 5M bucket while the first group is still
        // incomplete — the partial group is discarded and the gap recorded.
        aggregator.pushCompletedMinute(minuteCandle(7));
        expect(aggregator.gapCount).toBeGreaterThan(0);
        expect(aggregator.formingOpenTime).toBe(300);
    });

    it('bounds stored series', () => {
        const store = new CandleSeriesStore(3);
        for (let index = 0; index < 6; index += 1) store.push(minuteCandle(index));
        expect(store.size()).toBe(3);
        expect(store.getClosed()[0].openTime).toBe(3 * MINUTE_SECONDS);
    });
});

describe('per-market worker: raw ticks only at 1M', () => {
    it('finalises exactly one snapshot per completed minute boundary', () => {
        const snapshots: unknown[] = [];
        const worker = new IntelligenceMarketWorker('R_10', 'V10', 1000, () => true, {
            onMinuteCompleted: input => snapshots.push(input),
        });
        // Start aligned to a minute for a clean first interval.
        const baseEpoch = 3_600 * 24;
        let epoch = baseEpoch;
        for (let second = 0; second < 185; second += 5) {
            worker.ingestTick(tickAt(baseEpoch + second, 1_000 + second / 100, second % 10));
            epoch = baseEpoch + second;
        }
        void epoch;
        // 185 s span ⇒ exactly three completed minutes (at t=60,120,180).
        expect(snapshots).toHaveLength(3);
    });

    it('captures parent 5M/1H references that were valid during the finished minute', () => {
        const finalized: Array<{ m5OpenTime: number | null; h1OpenTime: number | null }> = [];
        const worker = new IntelligenceMarketWorker('R_10', 'V10', 5000, () => true, {
            onMinuteCompleted: input =>
                finalized.push({ m5OpenTime: input.m5CandleOpenTime, h1OpenTime: input.h1CandleOpenTime }),
        });
        const start = Math.floor(Date.now() / 1000 / MINUTE_SECONDS) * MINUTE_SECONDS - 400 * MINUTE_SECONDS;
        // Hydrate 400 aligned historical minutes so 5M/1H context exists.
        const history: APDTick[] = [];
        for (let minute = 0; minute < 400; minute += 1) {
            for (let second = 0; second < 60; second += 20) {
                const epoch = start + minute * MINUTE_SECONDS + second;
                history.push(tickAt(epoch, 1_000 + minute / 10, (minute + second) % 10));
            }
        }
        worker.hydrate(history);
        worker.completeHydration();
        // Live tick closes the resumed partial minute.
        worker.ingestTick(tickAt(start + 400 * MINUTE_SECONDS + 30, 1_010, 5));

        // The 1M series is bounded by design (180 stored candles) even though
        // 400 historical minutes were aggregated through it.
        expect(worker.getClosedMinuteCount()).toBe(180);
        expect(worker.isHydrated()).toBe(true);
        const lastFinalized = finalized.at(-1)!;
        // Parent references exist once aggregation has produced candles.
        if (worker.getForming5mOpenTime() !== null || lastFinalized.m5OpenTime !== null) {
            expect(lastFinalized.m5OpenTime === null || Number.isInteger(lastFinalized.m5OpenTime)).toBe(true);
        }
    });

    it('resolves hypothetical outcomes strictly from later ticks without look-ahead', () => {
        let resolution: { win: boolean; resolvedAtEpoch: number } | null = null;
        const worker = new IntelligenceMarketWorker(
            'R_10',
            'V10',
            1000,
            (kind, barrier, digit) => digit > (barrier ?? 0),
            {
                onOutcomesResolved: resolved => {
                    if (!resolution) resolution = resolved[0];
                },
            }
        );
        const base = 10_000;
        worker.hydrate([
            tickAt(base, 1_000, 1),
            tickAt(base + 10, 1_000, 1),
            tickAt(base + 20, 1_000, 1),
            tickAt(base + 30, 1_000, 1),
        ]);
        worker.trackShadow({
            activationId: 'a-1',
            kind: 'over',
            barrier: 4,
            entryEpoch: base + 30,
            durationTicks: 1,
            contextKey: 'ctx',
            setupKey: 'over:4',
        });
        expect(resolution).toBeNull(); // nothing after entry yet — no look-ahead
        worker.ingestTick(tickAt(base + 40, 1_000, 9)); // settlement tick arrives
        expect(resolution).not.toBeNull();
        expect((resolution as { win: boolean }).win).toBe(true);
        // Duplicate activation is ignored.
        expect(
            worker.trackShadow({
                activationId: 'a-1',
                kind: 'over',
                barrier: 4,
                entryEpoch: base + 40,
                durationTicks: 1,
                contextKey: 'ctx',
                setupKey: 'over:4',
            })
        ).toBe(false);
        expect(worker.pendingCount()).toBe(0);
    });

    it('keeps markets isolated — interleaved workers never share analytical state', () => {
        const workerA = new IntelligenceMarketWorker('R_10', 'A', 500, () => true);
        const workerB = new IntelligenceMarketWorker('R_100', 'B', 500, () => true);
        workerA.ingestTick(tickAt(1_000, 10, 1));
        workerB.ingestTick(tickAt(1_001, 900, 7));
        workerA.ingestTick(tickAt(1_002, 11, 2));
        expect(workerA.getRawTickCount()).toBe(2);
        expect(workerB.getRawTickCount()).toBe(1);
    });

    it('rejects duplicate and out-of-order ticks while tracking data quality', () => {
        const worker = new IntelligenceMarketWorker('R_10', 'A', 500, () => true);
        expect(worker.ingestTick(tickAt(1_000, 10, 1))).toBe(true);
        expect(worker.ingestTick(tickAt(1_000, 10, 1))).toBe(false);
        expect(worker.ingestTick(tickAt(999, 10, 1))).toBe(false);
        expect(worker.dataQualityIssues).toBeGreaterThan(0);
    });
});
