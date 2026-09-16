/**
 * Super Intelligence — per-market analytical wrapper and contract-specialist
 * state (document sections 14-16, 27, 29).
 *
 * One Super MarketWorker per monitored market reuses the EXISTING shared
 * infrastructure: it wraps the same IntelligenceMarketWorker class the
 * adaptive layer uses (single bounded raw buffer per market, aligned 5M/1H
 * aggregation, hypothetical resolution strictly over subsequent ticks).
 * No new WebSocket is ever created here — the wrapper is fed from the same
 * tick fan-out the runtime already produces.
 *
 * Contract families are fully isolated: Over / Under / Differs / Even / Odd
 * specialists never share buckets, hypotheses or knowledge.
 */

import { evaluatePrediction } from '../configuration';
import { IntelligenceMarketWorker, type MinuteFinalizedInput } from '../intelligence/market-worker';
import type { APDPredictionKind, APDSignal, APDTick } from '../types';
import { buildFingerprint, HtfAccumulator } from './context';
import type { ContextFingerprint, DecisionTrace, DigitDistribution } from './models';
import { CAPS } from './models';

export interface BucketOutcomeEntry {
    at: number;
    win: boolean;
}

/** Runtime aggregate for one context×subject cell inside one specialist. */
export interface SpecialistBucket {
    contextKey: string;
    /** Research subject: the barrier digit studied, or 'family' for parity claims. */
    subject: number | 'family';
    recent: BucketOutcomeEntry[];
    lastSeenAt: number;
}

export interface SpecialistRuntime {
    kind: APDPredictionKind;
    buckets: Map<string, SpecialistBucket>;
}

const BUCKET_KEY = (contextKey: string, subject: number | 'family'): string => `${contextKey}::${subject}`;

export const bucketKeyOf = BUCKET_KEY;

export interface SuperArmRequest {
    activationId: string;
    kind: APDPredictionKind;
    barrier: number | null;
    durationTicks: number;
    contextKey: string;
    setupKey: string;
}

export interface SuperArmResolution {
    symbol: string;
    activationId: string;
    win: boolean;
    resolvedAtEpoch: number;
    resolvedAtSequence: number;
    streamGeneration: number;
    contextKey: string;
    setupKey: string;
    excluded: false;
}

interface TrackedSuperArm extends SuperArmRequest {
    entrySequence: number;
    streamGeneration: number;
}

export class SuperMarketWorker {
    readonly worker: IntelligenceMarketWorker;
    readonly specialists = new Map<APDPredictionKind, SpecialistRuntime>();
    readonly traces: DecisionTrace[] = [];
    readonly h4: HtfAccumulator;
    readonly d1: HtfAccumulator;

    private readonly overallCounts = new Array(10).fill(0) as number[];
    private readonly recentMinuteCounts: Array<{ counts: number[]; ticks: number }> = [];
    private overallTicks = 0;
    private latestFingerprint: ContextFingerprint | null = null;
    private streamGeneration = 0;
    private marketSequence = 0;
    private readonly virtualArms = new Map<string, TrackedSuperArm>();
    private readonly resolvedArmIds = new Set<string>();

    constructor(
        readonly symbol: string,
        readonly displayName: string,
        historyCap: number,
        private readonly callbacks: {
            onMinuteCompleted?: (input: MinuteFinalizedInput) => void;
            onOutcomesResolved?: (resolutions: SuperArmResolution[]) => void;
        } = {}
    ) {
        this.h4 = new HtfAccumulator({ bucketSeconds: 14_400, retained: 3 });
        this.d1 = new HtfAccumulator({ bucketSeconds: 86_400, retained: 3 });
        this.worker = new IntelligenceMarketWorker(
            symbol,
            displayName,
            historyCap,
            (kind, barrier, digit) =>
                evaluatePrediction(
                    {
                        targetId: `si-${kind}`,
                        kind,
                        barrier,
                        label: `Super Intelligence ${kind}`,
                    },
                    digit
                ),
            {
                onMinuteCompleted: input => this.handleMinute(input),
            }
        );
    }

    // ── Feeds (shared fan-out only — no extra subscriptions anywhere) ──

    hydrate(history: APDTick[]): void {
        if (this.worker.isHydrated()) return;
        if (this.streamGeneration === 0) this.beginStreamGeneration();
        // The shared worker consumes the bounded window without emitting
        // minute callbacks during initialization, so the compact HTF
        // accumulators are seeded here DIRECTLY from the same already-fetched
        // ticks grouped into aligned completed minutes — still zero raw-tick
        // ingestion above the 1-minute level and zero extra requests.
        const ascending = [...history].sort((left, right) => left.epoch - right.epoch);
        this.worker.hydrate(ascending);
        const minuteBuckets = new Map<number, { o: number; h: number; l: number; c: number; ticks: number }>();
        ascending.forEach(tick => {
            if (!Number.isFinite(tick.epoch) || !Number.isFinite(tick.price)) return;
            const start = Math.floor(tick.epoch / 60) * 60;
            const bucket = minuteBuckets.get(start);
            if (!bucket) {
                minuteBuckets.set(start, { o: tick.price, h: tick.price, l: tick.price, c: tick.price, ticks: 1 });
            } else {
                bucket.h = Math.max(bucket.h, tick.price);
                bucket.l = Math.min(bucket.l, tick.price);
                bucket.c = tick.price;
                bucket.ticks += 1;
            }
        });
        Array.from(minuteBuckets.keys())
            .sort((left, right) => left - right)
            .forEach(start => {
                const bucket = minuteBuckets.get(start)!;
                this.h4.pushCompleted(start, bucket.o, bucket.h, bucket.l, bucket.c);
                this.d1.pushCompleted(start, bucket.o, bucket.h, bucket.l, bucket.c);
                // Seed the rolling digit-distribution aggregates identically
                // to a live completed minute.
                this.overallTicks += bucket.ticks;
                const minuteCounts = new Array(10).fill(0) as number[];
                ascending.forEach(tick => {
                    if (Math.floor(tick.epoch / 60) * 60 === start) {
                        minuteCounts[tick.digit] = (minuteCounts[tick.digit] ?? 0) + 1;
                    }
                });
                minuteCounts.forEach((count, digit) => {
                    this.overallCounts[digit] = (this.overallCounts[digit] ?? 0) + count;
                });
                this.recentMinuteCounts.push({ counts: minuteCounts, ticks: bucket.ticks });
            });
        while (this.recentMinuteCounts.length > 30) this.recentMinuteCounts.shift();
    }

    beginStreamGeneration(): void {
        this.streamGeneration += 1;
        this.marketSequence = 0;
        this.virtualArms.clear();
        this.resolvedArmIds.clear();
    }

    isHydrated(): boolean {
        return this.worker.isHydrated();
    }

    ingestTick(tick: APDTick): boolean {
        const accepted = this.worker.ingestTick(tick);
        if (!accepted) return false;
        this.marketSequence += 1;
        this.resolveVirtualArms(tick);
        return true;
    }

    observeSignals(signals: APDSignal[]): void {
        this.worker.observeSignals(signals);
    }

    trackArm(request: SuperArmRequest): boolean {
        if (!this.worker.isHydrated() || this.streamGeneration <= 0) return false;
        if (this.resolvedArmIds.has(request.activationId) || this.virtualArms.has(request.activationId)) return false;
        this.virtualArms.set(request.activationId, {
            ...request,
            durationTicks: Math.max(1, Math.floor(request.durationTicks)),
            entrySequence: this.marketSequence,
            streamGeneration: this.streamGeneration,
        });
        while (this.virtualArms.size > 600) {
            const oldest = this.virtualArms.keys().next();
            if (oldest.done) break;
            this.virtualArms.delete(oldest.value);
        }
        return true;
    }

    dropArm(activationId: string): void {
        this.virtualArms.delete(activationId);
    }

    getStreamCursor(): { streamGeneration: number; marketSequence: number } {
        return { streamGeneration: this.streamGeneration, marketSequence: this.marketSequence };
    }

    activeArmCount(): number {
        return this.virtualArms.size;
    }

    setHistoryCap(capacity: number): void {
        this.worker.setHistoryCap(capacity);
    }

    // ── Specialists ──

    specialistFor(kind: APDPredictionKind): SpecialistRuntime {
        let specialist = this.specialists.get(kind);
        if (!specialist) {
            specialist = { kind, buckets: new Map() };
            this.specialists.set(kind, specialist);
        }
        return specialist;
    }

    recordOutcome(
        kind: APDPredictionKind,
        contextKey: string,
        subject: number | 'family',
        win: boolean,
        at: number
    ): void {
        const specialist = this.specialistFor(kind);
        const key = BUCKET_KEY(contextKey, subject);
        let bucket = specialist.buckets.get(key);
        if (!bucket) {
            bucket = { contextKey, subject, recent: [], lastSeenAt: at };
            specialist.buckets.set(key, bucket);
        }
        bucket.recent.push({ at, win });
        while (bucket.recent.length > CAPS.RECENT_OUTCOMES_PER_BUCKET) bucket.recent.shift();
        bucket.lastSeenAt = at;

        // LRU bound on buckets per specialist.
        while (specialist.buckets.size > CAPS.BUCKETS_PER_SPECIALIST) {
            let oldestKey: string | null = null;
            let oldestAt = Number.POSITIVE_INFINITY;
            specialist.buckets.forEach((candidate, candidateKey) => {
                if (candidate.lastSeenAt < oldestAt && candidateKey !== key) {
                    oldestAt = candidate.lastSeenAt;
                    oldestKey = candidateKey;
                }
            });
            if (!oldestKey) break;
            specialist.buckets.delete(oldestKey);
        }
    }

    // ── Context snapshots ──

    currentFingerprint(m1: string | null, m5: string | null, h1: string | null): ContextFingerprint {
        const fingerprint = buildFingerprint({
            m1,
            m5,
            h1,
            h4: this.h4.snapshot(null),
            d1: this.d1.snapshot(null),
        });
        this.latestFingerprint = fingerprint;
        return fingerprint;
    }

    getFingerprint(): ContextFingerprint | null {
        return this.latestFingerprint;
    }

    digitDistribution(): DigitDistribution {
        const total = Math.max(1, this.overallTicks);
        const shares = this.overallCounts.map(count => count / total);
        const sorted = [...shares].sort((left, right) => right - left);
        const topThreeShare = sorted[0] + sorted[1] + sorted[2];
        const imbalance = shares.reduce((acc, share) => acc + Math.abs(share - 0.1), 0) / 2;
        const recentTotals = new Array(10).fill(0) as number[];
        let recentTicks = 0;
        this.recentMinuteCounts.forEach(minute => {
            minute.counts.forEach((count, digit) => {
                recentTotals[digit] += count;
            });
            recentTicks += minute.ticks;
        });
        let topDigit = 0;
        this.overallCounts.forEach((count, digit) => {
            if (count > this.overallCounts[topDigit]) topDigit = digit;
        });
        const overallTopShare = this.overallCounts[topDigit] / total;
        const recentTopShare = recentTicks > 0 ? recentTotals[topDigit] / recentTicks : overallTopShare;
        return {
            counts: [...this.overallCounts],
            sampleSize: this.overallTicks,
            topThreeShare,
            imbalance,
            recentShiftTopPp: (recentTopShare - overallTopShare) * 100,
        };
    }

    captureTrace(trace: DecisionTrace): void {
        this.traces.push(trace);
        while (this.traces.length > CAPS.TRACES_PER_MARKET) this.traces.shift();
    }

    // ── Internals ──

    private handleMinute(input: MinuteFinalizedInput): void {
        // Completed lower-timeframe candles chain into the compact HTF
        // accumulators — the ONLY input they ever receive.
        this.h4.pushCompleted(
            input.minuteStartEpoch,
            input.ohlc.open,
            input.ohlc.high,
            input.ohlc.low,
            input.ohlc.close
        );
        this.d1.pushCompleted(
            input.minuteStartEpoch,
            input.ohlc.open,
            input.ohlc.high,
            input.ohlc.low,
            input.ohlc.close
        );
        this.overallTicks += input.tickCount;
        input.counts.forEach((count, digit) => {
            this.overallCounts[digit] = (this.overallCounts[digit] ?? 0) + count;
        });
        this.recentMinuteCounts.push({ counts: input.counts, ticks: input.tickCount });
        while (this.recentMinuteCounts.length > 30) this.recentMinuteCounts.shift();
        this.callbacks.onMinuteCompleted?.(input);
    }

    private resolveVirtualArms(tick: APDTick): void {
        if (!this.virtualArms.size) return;
        const resolved: SuperArmResolution[] = [];
        this.virtualArms.forEach((arm, activationId) => {
            if (arm.streamGeneration !== this.streamGeneration) {
                this.virtualArms.delete(activationId);
                return;
            }
            if (this.marketSequence - arm.entrySequence < arm.durationTicks) return;
            resolved.push({
                symbol: this.symbol,
                activationId,
                win: evaluatePrediction(
                    {
                        targetId: `si-${arm.kind}`,
                        kind: arm.kind,
                        barrier: arm.barrier,
                        label: `Super Intelligence ${arm.kind}`,
                    },
                    tick.digit
                ),
                resolvedAtEpoch: tick.epoch,
                resolvedAtSequence: this.marketSequence,
                streamGeneration: this.streamGeneration,
                contextKey: arm.contextKey,
                setupKey: arm.setupKey,
                excluded: false,
            });
            this.resolvedArmIds.add(activationId);
            this.virtualArms.delete(activationId);
        });
        if (resolved.length) this.callbacks.onOutcomesResolved?.(resolved);
    }
}
