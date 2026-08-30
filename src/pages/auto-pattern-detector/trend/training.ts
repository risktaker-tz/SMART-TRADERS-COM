import type { APDTick } from '../types';
import { DigitTrendEngine } from './engine';
import { DIGIT_TREND_POLICY_V1, type DigitTrendPolicy } from './policy';
import type { DigitTrendSnapshot } from './types';

export const DIGIT_TREND_TRAINING_TICK_LIMIT = 20_000;
export const DIGIT_TREND_TRAINING_BATCH_SIZE = 1_000;

export type DigitTrendTrainingStatus = 'complete' | 'partial' | 'stale' | 'failed';

export interface DigitTrendTrainingMarket {
    symbol: string;
    displayName: string;
}

export interface DigitTrendTrainingPageRequest {
    symbol: string;
    count: number;
    end: number | 'latest';
    signal: AbortSignal;
}

export interface DigitTrendTrainingRecord {
    schemaVersion: 1;
    symbol: string;
    displayName: string;
    policyVersion: string;
    status: DigitTrendTrainingStatus;
    mature: boolean;
    requestedTicks: number;
    sampleSize: number;
    firstEpoch: number | null;
    lastEpoch: number | null;
    fetchedAt: number;
    completedAt: number;
    invalidRows: number;
    duplicateRows: number;
    digitCounts: number[];
    integrityFingerprint: string;
    snapshot: DigitTrendSnapshot | null;
    failureReason: string | null;
}

export interface DigitTrendTrainingProgress {
    symbol: string;
    marketIndex: number;
    marketCount: number;
    collectedTicks: number;
    requestedTicks: number;
}

type TrainingSchedulerOptions = {
    fetchPage: (request: DigitTrendTrainingPageRequest) => Promise<APDTick[]>;
    persistRecord?: (record: DigitTrendTrainingRecord) => void | Promise<void>;
    onProgress?: (progress: DigitTrendTrainingProgress) => void;
    policy?: DigitTrendPolicy;
    tickLimit?: number;
    batchSize?: number;
    requestDelayMs?: number;
    maximumLatestTickAgeSeconds?: number;
    now?: () => number;
};

const wait = (milliseconds: number, signal: AbortSignal): Promise<void> =>
    new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new DOMException('Digit Trend training cancelled.', 'AbortError'));
            return;
        }
        const onAbort = () => {
            clearTimeout(timer);
            reject(new DOMException('Digit Trend training cancelled.', 'AbortError'));
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
        }, milliseconds);
        signal.addEventListener('abort', onAbort, { once: true });
    });

const assertNotAborted = (signal: AbortSignal): void => {
    if (signal.aborted) throw new DOMException('Digit Trend training cancelled.', 'AbortError');
};

const isValidTick = (tick: APDTick): boolean =>
    Number.isInteger(tick.digit) &&
    tick.digit >= 0 &&
    tick.digit <= 9 &&
    Number.isFinite(tick.epoch) &&
    Number.isFinite(tick.price);

const fingerprint = (symbol: string, ticks: APDTick[], counts: number[]): string => {
    const source = `${symbol}|${ticks.length}|${ticks[0]?.epoch ?? 0}|${ticks.at(-1)?.epoch ?? 0}|${counts.join(',')}`;
    let hash = 2_166_136_261;
    for (let index = 0; index < source.length; index += 1) {
        hash ^= source.charCodeAt(index);
        hash = Math.imul(hash, 16_777_619);
    }
    return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
};

export class DigitTrendTrainingScheduler {
    private readonly policy: DigitTrendPolicy;
    private readonly tickLimit: number;
    private readonly batchSize: number;
    private readonly requestDelayMs: number;
    private readonly maximumLatestTickAgeSeconds: number;
    private readonly now: () => number;

    constructor(private readonly options: TrainingSchedulerOptions) {
        this.policy = options.policy ?? DIGIT_TREND_POLICY_V1;
        this.tickLimit = Math.max(1, Math.floor(options.tickLimit ?? DIGIT_TREND_TRAINING_TICK_LIMIT));
        this.batchSize = Math.max(
            1,
            Math.min(this.tickLimit, Math.floor(options.batchSize ?? DIGIT_TREND_TRAINING_BATCH_SIZE))
        );
        this.requestDelayMs = Math.max(0, Math.floor(options.requestDelayMs ?? 300));
        this.maximumLatestTickAgeSeconds = Math.max(1, Math.floor(options.maximumLatestTickAgeSeconds ?? 300));
        this.now = options.now ?? Date.now;
    }

    async train(markets: DigitTrendTrainingMarket[], signal: AbortSignal): Promise<DigitTrendTrainingRecord[]> {
        const records: DigitTrendTrainingRecord[] = [];
        for (let marketIndex = 0; marketIndex < markets.length; marketIndex += 1) {
            assertNotAborted(signal);
            const record = await this.trainMarket(markets[marketIndex], marketIndex, markets.length, signal);
            records.push(record);
            await this.options.persistRecord?.(record);
        }
        return records;
    }

    private async trainMarket(
        market: DigitTrendTrainingMarket,
        marketIndex: number,
        marketCount: number,
        signal: AbortSignal
    ): Promise<DigitTrendTrainingRecord> {
        const fetchedAt = this.now();
        const unique = new Map<string, APDTick>();
        let invalidRows = 0;
        let duplicateRows = 0;
        let end: number | 'latest' = 'latest';
        let failureReason: string | null = null;

        try {
            while (unique.size < this.tickLimit) {
                assertNotAborted(signal);
                const page = await this.options.fetchPage({
                    symbol: market.symbol,
                    count: Math.min(this.batchSize, this.tickLimit - unique.size),
                    end,
                    signal,
                });
                assertNotAborted(signal);
                if (!page.length) break;

                let earliest = Number.POSITIVE_INFINITY;
                let added = 0;
                page.forEach(tick => {
                    if (!isValidTick(tick)) {
                        invalidRows += 1;
                        return;
                    }
                    earliest = Math.min(earliest, tick.epoch);
                    const key = `${tick.epoch}|${tick.price}`;
                    if (unique.has(key)) {
                        duplicateRows += 1;
                        return;
                    }
                    unique.set(key, { ...tick });
                    added += 1;
                });

                this.options.onProgress?.({
                    symbol: market.symbol,
                    marketIndex,
                    marketCount,
                    collectedTicks: unique.size,
                    requestedTicks: this.tickLimit,
                });
                if (!Number.isFinite(earliest) || added === 0) break;
                end = earliest - 1;
                if (unique.size < this.tickLimit && this.requestDelayMs > 0) {
                    await wait(this.requestDelayMs, signal);
                }
            }
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') throw error;
            failureReason = error instanceof Error ? error.message : String(error);
        }

        const ticks = Array.from(unique.values())
            .sort((left, right) => left.epoch - right.epoch || left.price - right.price)
            .slice(-this.tickLimit);
        const counts = new Array(10).fill(0) as number[];
        ticks.forEach(tick => (counts[tick.digit] += 1));
        const firstEpoch = ticks[0]?.epoch ?? null;
        const lastEpoch = ticks.at(-1)?.epoch ?? null;
        const hasStrictEpochOrder = ticks.every((tick, index) => index === 0 || tick.epoch >= ticks[index - 1].epoch);
        const stale = lastEpoch === null || this.now() / 1_000 - lastEpoch > this.maximumLatestTickAgeSeconds;
        const complete = ticks.length === this.tickLimit;
        const integrityOk = hasStrictEpochOrder && invalidRows === 0;
        const status: DigitTrendTrainingStatus = failureReason
            ? 'failed'
            : stale
              ? 'stale'
              : complete && integrityOk
                ? 'complete'
                : 'partial';
        const mature = status === 'complete';
        const snapshot = ticks.length
            ? new DigitTrendEngine({ historySize: this.tickLimit, policy: this.policy }).seed(ticks)
            : null;

        return {
            schemaVersion: 1,
            symbol: market.symbol,
            displayName: market.displayName,
            policyVersion: this.policy.version,
            status,
            mature,
            requestedTicks: this.tickLimit,
            sampleSize: ticks.length,
            firstEpoch,
            lastEpoch,
            fetchedAt,
            completedAt: this.now(),
            invalidRows,
            duplicateRows,
            digitCounts: counts,
            integrityFingerprint: fingerprint(market.symbol, ticks, counts),
            snapshot,
            failureReason,
        };
    }
}
