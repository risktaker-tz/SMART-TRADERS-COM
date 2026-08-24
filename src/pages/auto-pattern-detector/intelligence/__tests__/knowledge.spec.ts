import { KnowledgeEngine } from '../knowledge';
import { DECISION_POLICY } from '../types';

const DAY = 86_400_000;

describe('pattern memory, decision classification and drift', () => {
    it('refuses maturity before sufficient validated evidence exists', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 5; index += 1) {
            engine.recordOutcome('R_10', 'h1|m5|m1|over:4', true, now - (index + 1) * 60_000, 'real');
        }
        expect(engine.isMarketReady('R_10')).toBe(false);
        const assessment = engine.assessDecision('R_10', 'h1|m5|m1', 'over:4', now);
        expect(assessment.state).toBe('insufficient');
        expect(assessment.action).toBe('allow');
    });

    it('classifies SUPPORT for stable recent outperformance', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        // Older half mediocre, recent half strong — and baseline dragged down
        // by a weak sibling bucket.
        for (let index = 0; index < 15; index += 1) {
            engine.recordOutcome('R_10', 'ctx|over:4', index % 2 === 0, now - 12 * DAY + index * 3_600_000, 'real');
        }
        for (let index = 0; index < 20; index += 1) {
            engine.recordOutcome('R_10', 'ctx|over:4', true, now - (20 - index) * 30_000, 'real');
        }
        for (let index = 0; index < 25; index += 1) {
            engine.recordOutcome('R_10', 'other|odd:x', false, now - index * 60_000, 'shadow');
        }
        expect(engine.isMarketReady('R_10')).toBe(true);
        const assessment = engine.assessDecision('R_10', 'ctx', 'over:4', now);
        expect(assessment.state).toBe('support');
        expect(assessment.action).toBe('allow');
    });

    it('issues AVOID only with mature, real, recently deteriorated evidence', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 30; index += 1) {
            engine.recordOutcome('R_10', 'ctx|under:8', true, now - 5 * DAY, 'real');
        }
        for (let index = 0; index < 20; index += 1) {
            engine.recordOutcome('R_10', 'ctx|under:8', false, now - index * 60_000, 'real');
        }
        const assessment = engine.assessDecision('R_10', 'ctx', 'under:8', now);
        expect(assessment.state).toBe('avoid');
        expect(assessment.action).toBe('skip_shadow');
        expect(assessment.sampleCount).toBeGreaterThanOrEqual(DECISION_POLICY.avoidMinEffectiveSample);
        // History is retained, not erased.
        expect(engine.buildInsights('R_10').outcomes).toBe(50);
    });

    it('keeps CAUTION below the AVOID threshold when real evidence is thin', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 14; index += 1) {
            engine.recordOutcome('R_10', 'ctx2|even:x', true, now - 6 * DAY, 'real');
        }
        for (let index = 0; index < 16; index += 1) {
            engine.recordOutcome('R_10', 'ctx2|even:x', false, now - index * 60_000, 'shadow');
        }
        const assessment = engine.assessDecision('R_10', 'ctx2', 'even:x', now);
        expect(assessment.state === 'avoid').toBe(false);
    });

    it('isolates contexts, setups and markets', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 40; index += 1) {
            engine.recordOutcome('R_10', 'contextA|over:4', true, now - index * 60_000, 'real');
        }
        expect(engine.isMarketReady('R_10')).toBe(true);
        expect(engine.assessDecision('R_10', 'contextB', 'over:4', now).state).toBe('insufficient');
        expect(engine.assessDecision('R_10', 'contextA', 'odd:x', now).state).toBe('insufficient');
        expect(engine.isMarketReady('1HZ100V')).toBe(false);
    });

    it('retrieves controlled-similar variants when exact context has no memory yet', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        const generalKey = 'm1:any|m5:any|m1:any|over:4';
        void generalKey;
        for (let index = 0; index < 30; index += 1) {
            engine.recordOutcome(
                'R_10',
                'h1:any|m5:any|m1:any|over:4',
                index % 4 !== 3,
                now - Math.floor(index / 2) * 3_600_000,
                'real'
            );
        }
        for (let index = 0; index < 20; index += 1) {
            engine.recordOutcome('R_10', 'weak|weak|weak|odd:x', false, now - index * 60_000, 'shadow');
        }
        const assessment = engine.assessDecision(
            'R_10',
            'h1:bearish:ranging|m5:neutral|m1:bullish:bullish_mild:low',
            'over:4',
            now
        );
        expect(assessment.source).toBe('similar');
        expect(['support', 'neutral', 'caution']).toContain(assessment.state);
    });

    it('self-corrects: persistent shadow success moves a context away from AVOID', () => {
        const engine = new KnowledgeEngine();
        const now = Date.now();
        for (let index = 0; index < 30; index += 1) {
            engine.recordOutcome('R_10', 'drift|over:4', true, now - 8 * DAY, 'real');
        }
        // Losses strictly before the recovery wins so recency is unambiguous.
        for (let index = 0; index < 22; index += 1) {
            engine.recordOutcome('R_10', 'drift|over:4', false, now - (48 - index) * 60_000, 'shadow');
        }
        expect(engine.assessDecision('R_10', 'drift', 'over:4', now).state).toBe('avoid');

        // Shadow outcomes keep succeeding afterwards.
        for (let index = 0; index < 24; index += 1) {
            engine.recordOutcome('R_10', 'drift|over:4', true, now - index * 60_000, 'shadow');
        }
        const revised = engine.assessDecision('R_10', 'drift', 'over:4', now);
        expect(revised.state).not.toBe('avoid');
        expect(['caution', 'neutral', 'support']).toContain(revised.state);
    });

    it('round-trips v2 snapshots and rejects incompatible schema versions', () => {
        const engine = new KnowledgeEngine();
        engine.recordOutcome('R_10', 'ctx|odd:x', true, Date.now(), 'shadow');
        const snapshot = engine.exportSnapshot({});
        const restored = new KnowledgeEngine();
        expect(restored.loadSnapshot(JSON.parse(JSON.stringify(snapshot)))).toBe(true);
        expect(restored.buildInsights('R_10').outcomes).toBe(1);
        expect(restored.loadSnapshot({ ...snapshot, schemaVersion: 99 })).toBe(false);
        expect(restored.loadSnapshot(null)).toBe(false);
    });
});
