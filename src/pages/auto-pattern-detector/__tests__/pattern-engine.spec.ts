jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({ api_base: {} }));

import { DEFAULT_APD_CONFIG } from '../configuration';
import { APDPatternEngine } from '../engine/pattern-engine';
import type { APDConfig, APDTick } from '../types';

const ticksFromDigits = (digits: number[], startEpoch = 1_000): APDTick[] =>
    digits.map((digit, index) => ({ epoch: startEpoch + index, price: 100 + digit / 100, digit }));

const overThreeConfig = (): APDConfig => ({
    ...DEFAULT_APD_CONFIG,
    historySize: 500,
    maximumNormalRounds: 3,
    predictions: DEFAULT_APD_CONFIG.predictions.map(target => ({
        ...target,
        enabled: target.id === 'over:3',
        moneyManagement: { ...target.moneyManagement },
    })),
    detector: {
        ...DEFAULT_APD_CONFIG.detector,
        minimumObservations: 12,
        confidenceThreshold: 0.55,
        minimumEdge: 0.05,
        maximumContextDepth: 2,
        maximumPatternAgeTicks: 40,
    },
});

const createEngine = (symbol: string, config = overThreeConfig()) =>
    new APDPatternEngine({
        sessionId: 'run-1',
        symbol,
        displayName: symbol,
        historySize: config.historySize,
        duration: config.duration,
        maximumNormalRounds: config.maximumNormalRounds,
        targets: config.predictions.filter(target => target.enabled),
        detector: config.detector,
    });

describe('APD pattern engine', () => {
    it('discovers a repeatable trigger without hardcoding the trigger digit', () => {
        const engine = createEngine('MARKET_A');
        engine.seed(ticksFromDigits(Array.from({ length: 60 }, () => [0, 9, 8, 7]).flat()));
        const pattern = engine.getPatterns().find(item => item.state === 'armed');
        expect(pattern).toBeDefined();
        expect(pattern?.targetId).toBe('over:3');
        expect(pattern?.sampleSize).toBeGreaterThanOrEqual(12);
        expect(pattern?.allowedRounds).toBeGreaterThanOrEqual(1);
    });

    it('keeps market histories and pattern state isolated', () => {
        const marketA = createEngine('MARKET_A');
        const marketB = createEngine('MARKET_B');
        marketA.seed(ticksFromDigits(Array.from({ length: 60 }, () => [0, 9, 8, 7]).flat()));
        marketB.seed(ticksFromDigits(Array.from({ length: 60 }, () => [0, 1, 2, 3]).flat(), 5_000));
        expect(marketA.getPatterns().some(pattern => pattern.state === 'armed')).toBe(true);
        expect(marketB.getPatterns().some(pattern => pattern.state === 'armed')).toBe(false);
        expect(marketA.getTickCount()).toBe(marketB.getTickCount());
    });

    it('emits one versioned activation for a matching live trigger', () => {
        const engine = createEngine('MARKET_A');
        engine.seed(ticksFromDigits(Array.from({ length: 60 }, () => [0, 9, 8, 7]).flat()));
        const signals = ticksFromDigits(Array.from({ length: 5 }, () => [0, 9, 8, 7]).flat(), 20_000).flatMap(tick =>
            engine.ingest(tick)
        );
        expect(signals.length).toBeGreaterThan(0);
        expect(signals[0]).toMatchObject({
            market: 'MARKET_A',
            target: { targetId: 'over:3' },
        });
        expect(signals[0].patternVersion).toBeGreaterThan(0);
    });

    it('disarms a pattern after sustained contradictory evidence', () => {
        const engine = createEngine('MARKET_A');
        engine.seed(ticksFromDigits(Array.from({ length: 60 }, () => [0, 9, 8, 7]).flat()));
        expect(engine.getPatterns().some(pattern => pattern.state === 'armed')).toBe(true);
        ticksFromDigits(Array.from({ length: 160 }, () => [0, 1, 2, 3]).flat(), 30_000).forEach(tick =>
            engine.ingest(tick)
        );
        expect(engine.getPatterns().some(pattern => pattern.state === 'armed')).toBe(false);
    });
});
