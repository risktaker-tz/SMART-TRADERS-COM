// ═══════════════════════════════════════════════════════════════════
// Candle Sniper Entry — pure eligibility math.
//
// Covers the entry-engine matrix: granularity resolution (seconds,
// minutes, hours, days, invalid values), Opening Candle detection
// (eligible once per opening, no purchase before the boundary, missed
// openings never replayed) and Closed Candle qualification (bullish,
// bearish, any, count of one, multiple candles, insufficient history,
// consecutive evaluation, one purchase per completion event, stale
// completions after an outage, no double-counting of the same candle).
// ═══════════════════════════════════════════════════════════════════

import {
    evaluateSniperClosed,
    evaluateSniperOpening,
    formatSniperInterval,
    getSniperQualifyingCount,
    resolveSniperGranularity,
    SNIPER_CANDLE_GRANULARITIES,
    sniperCandleMatches,
} from '../candle-sniper-entry';

const candle = (epoch: number, open: number, close: number) => ({ epoch, open, close });
const bull = (epoch: number) => candle(epoch, 100, 110);
const bear = (epoch: number) => candle(epoch, 110, 100);
const doji = (epoch: number) => candle(epoch, 105, 105);

describe('resolveSniperGranularity — supported provider intervals only', () => {
    it('passes through exact supported values for every timeframe unit', () => {
        expect(resolveSniperGranularity(60, 's')).toBe(60);
        expect(resolveSniperGranularity(1, 'm')).toBe(60);
        expect(resolveSniperGranularity(5, 'm')).toBe(300);
        expect(resolveSniperGranularity(15, 'm')).toBe(900);
        expect(resolveSniperGranularity(30, 'm')).toBe(1800);
        expect(resolveSniperGranularity(1, 'h')).toBe(3600);
        expect(resolveSniperGranularity(4, 'h')).toBe(14400);
        expect(resolveSniperGranularity(1, 'd')).toBe(86400);
    });

    it('snaps unsupported values DOWN to the nearest served interval', () => {
        expect(resolveSniperGranularity(45, 's')).toBe(60);
        expect(resolveSniperGranularity(90, 's')).toBe(60);
        expect(resolveSniperGranularity(2, 'm')).toBe(120);
        expect(resolveSniperGranularity(7, 'm')).toBe(300);
        expect(resolveSniperGranularity(150, 'm')).toBe(7200);
        expect(resolveSniperGranularity(2000, 'm')).toBe(86400);
        expect(resolveSniperGranularity(2, 'd')).toBe(86400);
    });

    it('rejects invalid values without fabricating an interval', () => {
        expect(resolveSniperGranularity(0, 'm')).toBe(60);
        expect(resolveSniperGranularity(-5, 'm')).toBe(60);
        expect(resolveSniperGranularity(NaN, 'm')).toBe(60);
        // Non-finite numbers are invalid too — smallest supported interval.
        expect(resolveSniperGranularity(Infinity, 'm')).toBe(60);
        expect(SNIPER_CANDLE_GRANULARITIES).toContain(resolveSniperGranularity(0.5, 'm'));
    });
});

describe('evaluateSniperOpening — one shot per newly formed candle', () => {
    const G = 60;

    it('is eligible within the actionable window after the boundary', () => {
        // now = 12:00:03 → the 12:00 candle opened 3 seconds ago.
        const verdict = evaluateSniperOpening(12 * 3600 + 3, G, null);
        expect(verdict.decision).toBe('eligible');
        expect(verdict.openEpoch).toBe(12 * 3600);
        expect(verdict.secondsSinceOpen).toBe(3);
    });

    it('never fires for the same opening event twice', () => {
        const first = evaluateSniperOpening(12 * 3600 + 3, G, null);
        expect(first.decision).toBe('eligible');
        // The engine consumed this opening — the same boundary now waits.
        const second = evaluateSniperOpening(12 * 3600 + 5, G, first.openEpoch);
        expect(second.decision).toBe('waiting');
    });

    it('reports a missed opening instead of submitting a late trade', () => {
        const verdict = evaluateSniperOpening(12 * 3600 + 47, G, null);
        expect(verdict.decision).toBe('missed');
        expect(verdict.openEpoch).toBe(12 * 3600);
        expect(verdict.secondsToNextOpening).toBe(13);
    });

    it('never fires before the candle opening', () => {
        // Last second of the 11:59 candle: the 12:00 opening has not
        // happened yet, and the 11:59 opening was already consumed — the
        // engine waits instead of purchasing early.
        const verdict = evaluateSniperOpening(12 * 3600 - 1, G, 12 * 3600 - G + 1);
        expect(verdict.decision).toBe('waiting');
        expect(verdict.openEpoch).toBe(12 * 3600 - G);
    });

    it('works for hour and day timeframes', () => {
        const hourly = evaluateSniperOpening(12 * 3600 + 2, 3600, null);
        expect(hourly.decision).toBe('eligible');
        expect(hourly.openEpoch).toBe(12 * 3600);
        const daily = evaluateSniperOpening(86400 * 5 + 4, 86400, null);
        expect(daily.decision).toBe('eligible');
        expect(daily.openEpoch).toBe(86400 * 5);
    });
});

describe('sniperCandleMatches and getSniperQualifyingCount — direction semantics', () => {
    it('bullish matches rising candles; bearish falling ones', () => {
        expect(sniperCandleMatches(bull(1), 'bullish')).toBe(true);
        expect(sniperCandleMatches(bear(1), 'bullish')).toBe(false);
        expect(sniperCandleMatches(bear(1), 'bearish')).toBe(true);
        expect(sniperCandleMatches(bull(1), 'bearish')).toBe(false);
    });

    it('a doji matches neither direction — and Any removes the restriction', () => {
        expect(sniperCandleMatches(doji(1), 'bullish')).toBe(false);
        expect(sniperCandleMatches(doji(1), 'bearish')).toBe(false);
        expect(sniperCandleMatches(doji(1), 'any')).toBe(true);
        expect(sniperCandleMatches(bull(1), 'any')).toBe(true);
        expect(sniperCandleMatches(bear(1), 'any')).toBe(true);
    });

    it('counts the trailing consecutive run, capped at the requirement', () => {
        const candles = [bull(1), bull(2), doji(3), bull(4), bull(5)];
        expect(getSniperQualifyingCount(candles, 'bullish', 3)).toBe(2);
        expect(getSniperQualifyingCount(candles, 'bearish', 3)).toBe(0);
        expect(getSniperQualifyingCount(candles, 'any', 3)).toBe(3);
        expect(getSniperQualifyingCount([bull(1)], 'bullish', 5)).toBe(1);
    });
});

describe('evaluateSniperClosed — one purchase per completed-candle event', () => {
    const G = 60;
    // The forming candle opened at 12:05; the candle that just completed
    // closed at 12:05 (epoch 12:04).
    const NOW_BUCKET = 12 * 3600 + 5 * 60;

    it('qualifies three consecutive bullish candles', () => {
        const closed = [bull(1), bull(2), bull(3)].map((c, i) => candle(NOW_BUCKET - G * (3 - i), c.open, c.close));
        const verdict = evaluateSniperClosed(closed, 'bullish', 3, NOW_BUCKET, G, null);
        expect(verdict.decision).toBe('eligible');
        expect(verdict.qualifyingCount).toBe(3);
        expect(verdict.lastClosedEpoch).toBe(NOW_BUCKET - G);
    });

    it('qualifies two bearish candles and rejects a broken streak', () => {
        const qualified = [bear(NOW_BUCKET - 2 * G), bear(NOW_BUCKET - G)];
        expect(evaluateSniperClosed(qualified, 'bearish', 2, NOW_BUCKET, G, null).decision).toBe('eligible');
        // A doji in the middle breaks the consecutive bearish requirement.
        const broken = [bear(NOW_BUCKET - 3 * G), doji(NOW_BUCKET - 2 * G), bear(NOW_BUCKET - G)];
        const verdict = evaluateSniperClosed(broken, 'bearish', 2, NOW_BUCKET, G, null);
        expect(verdict.decision).toBe('unqualified');
        expect(verdict.qualifyingCount).toBe(1);
    });

    it('evaluates Any without imposing a direction restriction', () => {
        const mixed = [bull(NOW_BUCKET - 3 * G), doji(NOW_BUCKET - 2 * G), bear(NOW_BUCKET - G)];
        const verdict = evaluateSniperClosed(mixed, 'any', 3, NOW_BUCKET, G, null);
        expect(verdict.decision).toBe('eligible');
        expect(verdict.qualifyingCount).toBe(3);
    });

    it('handles a candle count of one', () => {
        expect(evaluateSniperClosed([bull(NOW_BUCKET - G)], 'bullish', 1, NOW_BUCKET, G, null).decision).toBe(
            'eligible'
        );
        expect(evaluateSniperClosed([doji(NOW_BUCKET - G)], 'bullish', 1, NOW_BUCKET, G, null).decision).toBe(
            'unqualified'
        );
    });

    it('waits when history is insufficient — never fabricates candles', () => {
        const verdict = evaluateSniperClosed([bull(NOW_BUCKET - G)], 'bullish', 3, NOW_BUCKET, G, null);
        expect(verdict.decision).toBe('waiting');
        expect(verdict.qualifyingCount).toBe(1);
        expect(evaluateSniperClosed([], 'any', 1, NOW_BUCKET, G, null).decision).toBe('waiting');
    });

    it('never repeats a purchase for the same completion event', () => {
        const closed = [bull(NOW_BUCKET - 2 * G), bull(NOW_BUCKET - G)];
        const first = evaluateSniperClosed(closed, 'bullish', 2, NOW_BUCKET, G, null);
        expect(first.decision).toBe('eligible');
        // Consumed on the attempt — a market-data refresh inside the next
        // candle must not duplicate the entry.
        const repeat = evaluateSniperClosed(closed, 'bullish', 2, NOW_BUCKET, G, first.lastClosedEpoch);
        expect(repeat.decision).toBe('waiting');
        // The NEXT completion may qualify again.
        const next = [bull(NOW_BUCKET - 2 * G), bull(NOW_BUCKET - G), bull(NOW_BUCKET)];
        const later = evaluateSniperClosed(next.slice(-3), 'bullish', 2, NOW_BUCKET + G, G, first.lastClosedEpoch);
        expect(later.decision).toBe('eligible');
    });

    it('treats a completion from an outage as stale — no replay on reconnect', () => {
        // The forming candle opened at 12:10; the newest closed candle is
        // from 12:07 — an entire period was missed while disconnected.
        const staleBucket = 12 * 3600 + 10 * 60;
        const closed = [bull(staleBucket - 2 * G), bull(staleBucket - 3 * G)];
        const verdict = evaluateSniperClosed(closed, 'bullish', 2, staleBucket, G, null);
        expect(verdict.decision).toBe('stale');
    });
});

describe('formatSniperInterval — journal labels use the resolved interval', () => {
    it('labels minutes, hours and days', () => {
        expect(formatSniperInterval(60)).toBe('1m');
        expect(formatSniperInterval(300)).toBe('5m');
        expect(formatSniperInterval(1800)).toBe('30m');
        expect(formatSniperInterval(3600)).toBe('1h');
        expect(formatSniperInterval(14400)).toBe('4h');
        expect(formatSniperInterval(86400)).toBe('1d');
    });
});
