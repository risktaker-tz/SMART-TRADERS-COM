import type { FeatureSnapshot, IntelligenceSnapshotV1 } from '../../intelligence/types';
import { INTELLIGENCE_SCHEMA_VERSION } from '../../intelligence/types';
import { bucketKeyFor } from '../features';
import { KnowledgeEngine } from '../knowledge';

const DAY = 86_400_000;

const makeFeatures = (overrides: Partial<FeatureSnapshot> = {}): FeatureSnapshot => ({
    version: 1,
    capturedAtEpoch: 0,
    candleLive: false,
    regime: 'range',
    regimeStrength: 'weak',
    momentum: 'neutral',
    volatility: 'normal',
    rsi14: 50,
    atrRatio: 1,
    roc10: 0,
    emaSpread: 0,
    trendConsistency: 0.2,
    candle: {
        direction: 'up',
        bodyRatio: 0.5,
        upperWickRatio: 0.25,
        lowerWickRatio: 0.25,
        rangeExpansion: 1,
    },
    ...overrides,
});

describe('Adaptive Market Intelligence knowledge engine', () => {
    it('is not ready and never assesses before sufficient validated evidence exists', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 5; index += 1) {
            engine.recordOutcome('R_10', 'over', 1, makeFeatures(), true, now - (index + 1) * 60_000);
        }
        expect(engine.isMarketReady('R_10')).toBe(false);
        expect(engine.assess('R_10', 'over', 1, makeFeatures(), now)).toBeNull();
    });

    it('becomes ready once enough outcomes accumulate and then reports supportive stable evidence', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 30; index += 1) {
            engine.recordOutcome(
                'R_10',
                'over',
                1,
                makeFeatures(),
                index % 4 !== 3,
                now - (13 - Math.floor(index / 3)) * DAY
            );
        }
        expect(engine.isMarketReady('R_10')).toBe(true);
        const assessment = engine.assess('R_10', 'over', 1, makeFeatures(), now);
        expect(assessment).not.toBeNull();
        expect(['supportive', 'neutral']).toContain(assessment!.stance);
        expect(assessment!.sampleCount).toBeGreaterThanOrEqual(8);
    });

    it('reduces confidence when recent behaviour deteriorates (concept drift)', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 30; index += 1) {
            engine.recordOutcome('R_10', 'under', 8, makeFeatures(), true, now - 5 * DAY);
        }
        for (let index = 0; index < 20; index += 1) {
            engine.recordOutcome('R_10', 'under', 8, makeFeatures(), false, now - index * 60_000);
        }
        const assessment = engine.assess('R_10', 'under', 8, makeFeatures(), now);
        expect(assessment).not.toBeNull();
        expect(assessment!.stance).toBe('cautionary');
        expect(assessment!.reliability).toBeLessThan(0.5);
    });

    it('keeps markets isolated — evidence from one market never applies to another', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 40; index += 1) {
            engine.recordOutcome('R_10', 'over', 2, makeFeatures(), true, now - index * 60_000);
        }
        expect(engine.isMarketReady('R_10')).toBe(true);
        expect(engine.isMarketReady('1HZ100V')).toBe(false);
        expect(engine.assess('1HZ100V', 'over', 2, makeFeatures(), now)).toBeNull();
    });

    it('distinguishes contract contexts through deterministic bucket keys', () => {
        const features = makeFeatures();
        const overKey = bucketKeyFor('over', 3, features);
        const underKey = bucketKeyFor('under', 6, features);
        const evenKey = bucketKeyFor('even', null, features);
        expect(overKey).not.toBe(underKey);
        expect(evenKey).toContain('even|x');
        expect(bucketKeyFor('over', 3, features)).toBe(overKey);
    });

    it('round-trips snapshots and rejects incompatible schema versions', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        engine.recordOutcome('R_10', 'odd', null, makeFeatures(), true, now);
        const snapshot = engine.exportSnapshot();
        expect(snapshot.schemaVersion).toBe(INTELLIGENCE_SCHEMA_VERSION);

        const restored = new KnowledgeEngine();
        expect(restored.loadSnapshot(JSON.parse(JSON.stringify(snapshot)) as IntelligenceSnapshotV1)).toBe(true);
        expect(restored.totalOutcomesFor('R_10')).toBe(1);

        const invalid = { ...snapshot, schemaVersion: INTELLIGENCE_SCHEMA_VERSION + 9 } as IntelligenceSnapshotV1;
        expect(restored.loadSnapshot(invalid)).toBe(false);
        expect(restored.totalOutcomesFor('R_10')).toBe(0);
        expect(restored.loadSnapshot(null)).toBe(false);
    });
});
