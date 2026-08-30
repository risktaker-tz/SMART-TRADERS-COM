import type { APDTick } from '../../types';
import { DigitTrendTrainingScheduler } from '../training';

const page = (startEpoch: number, count: number): APDTick[] =>
    Array.from({ length: count }, (_, index) => ({
        epoch: startEpoch + index,
        price: 100 + (index % 10) / 100,
        digit: index % 10,
    }));

describe('DigitTrendTrainingScheduler', () => {
    it('trains markets sequentially, persists compact provenance and opens no live subscription path', async () => {
        const controller = new AbortController();
        const persisted: string[] = [];
        const calls: string[] = [];
        let active = 0;
        let maximumActive = 0;
        const scheduler = new DigitTrendTrainingScheduler({
            tickLimit: 30,
            batchSize: 10,
            requestDelayMs: 0,
            maximumLatestTickAgeSeconds: 1_000,
            now: () => 1_100_000,
            fetchPage: async request => {
                active += 1;
                maximumActive = Math.max(maximumActive, active);
                calls.push(`${request.symbol}:${request.end}`);
                const end = request.end === 'latest' ? 1_000 : request.end;
                const result = page(Number(end) - request.count + 1, request.count);
                active -= 1;
                return result;
            },
            persistRecord: record => {
                const serialized = JSON.stringify(record);
                expect(serialized).not.toContain('"price"');
                expect(serialized).not.toContain('"ticks"');
                persisted.push(serialized);
            },
        });

        const records = await scheduler.train(
            [
                { symbol: 'R_10', displayName: 'Volatility 10' },
                { symbol: 'R_25', displayName: 'Volatility 25' },
            ],
            controller.signal
        );

        expect(maximumActive).toBe(1);
        expect(calls.slice(0, 3).every(call => call.startsWith('R_10:'))).toBe(true);
        expect(calls.slice(3).every(call => call.startsWith('R_25:'))).toBe(true);
        expect(records).toHaveLength(2);
        expect(records.every(record => record.status === 'complete' && record.mature)).toBe(true);
        expect(records.every(record => record.sampleSize === 30 && record.snapshot?.sampleSize === 30)).toBe(true);
        expect(persisted).toHaveLength(2);
    });

    it('marks a partial or stale dataset as immature instead of inventing a learning claim', async () => {
        const scheduler = new DigitTrendTrainingScheduler({
            tickLimit: 30,
            batchSize: 30,
            requestDelayMs: 0,
            maximumLatestTickAgeSeconds: 10,
            now: () => 2_000_000,
            fetchPage: async () => page(1_000, 20),
        });

        const [record] = await scheduler.train(
            [{ symbol: 'R_10', displayName: 'Volatility 10' }],
            new AbortController().signal
        );

        expect(record.mature).toBe(false);
        expect(record.status).toBe('stale');
        expect(record.sampleSize).toBe(20);
    });

    it('aborts the entire sequential run without starting the next market', async () => {
        const controller = new AbortController();
        const calls: string[] = [];
        const scheduler = new DigitTrendTrainingScheduler({
            tickLimit: 30,
            batchSize: 10,
            requestDelayMs: 0,
            now: () => 1_100_000,
            fetchPage: async request => {
                calls.push(request.symbol);
                controller.abort();
                return page(990, 10);
            },
        });

        await expect(
            scheduler.train(
                [
                    { symbol: 'R_10', displayName: 'Volatility 10' },
                    { symbol: 'R_25', displayName: 'Volatility 25' },
                ],
                controller.signal
            )
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(calls).toEqual(['R_10']);
    });
});
