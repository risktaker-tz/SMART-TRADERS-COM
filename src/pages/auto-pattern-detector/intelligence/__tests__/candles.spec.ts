import { CandleSeries } from '../candles';

describe('Adaptive Market Intelligence candle engine', () => {
    it('aggregates ticks into exact 1-minute buckets without boundary leakage', () => {
        const series = new CandleSeries(60);
        series.ingest(0, 100);
        series.ingest(30, 110);
        series.ingest(59, 90);
        const forming = series.getForming();
        expect(forming).toMatchObject({ openTime: 0, closeTime: 60, open: 100, high: 110, low: 90, close: 90 });
        expect(forming!.complete).toBe(false);

        const { closed } = series.ingest(60, 105);
        expect(closed).not.toBeNull();
        expect(closed!.complete).toBe(true);
        expect(closed).toMatchObject({ openTime: 0, open: 100, high: 110, low: 90, close: 90 });
        expect(series.getForming()).toMatchObject({ openTime: 60, open: 105 });
    });

    it('keeps 5-minute and 1-hour buckets independent of the 1-minute stream', () => {
        const oneMinute = new CandleSeries(60);
        const fiveMinute = new CandleSeries(300);
        // Same tick stream, different bucket sizes.
        [0, 120, 240].forEach(epoch => {
            oneMinute.ingest(epoch, 100 + epoch / 10);
            fiveMinute.ingest(epoch, 100 + epoch / 10);
        });
        expect(oneMinute.getClosed().length).toBe(2);
        expect(fiveMinute.getClosed().length).toBe(0);
        expect(fiveMinute.getForming()!.openTime).toBe(0);
    });

    it('rejects duplicate and out-of-order epochs so history can never corrupt candles', () => {
        const series = new CandleSeries(60);
        series.ingest(100, 10);
        series.ingest(160, 12);
        expect(series.ingest(160, 13).closed).toBeNull();
        expect(series.ingest(120, 9).closed).toBeNull();
        const closed = series.getClosed();
        expect(closed.length).toBe(1);
        expect(series.getForming()!.close).toBe(12);
    });

    it('bounds memory by retaining only the configured number of closed candles', () => {
        const series = new CandleSeries(60, 3);
        for (let minute = 0; minute < 6; minute += 1) {
            series.ingest(minute * 60 + 1, 50 + minute);
            series.ingest(minute * 60 + 30, 51 + minute);
        }
        expect(series.getClosed().length).toBe(3);
        expect(series.getClosed()[0].openTime).toBe((6 - 3 - 1) * 60);
    });
});
