export type { Candle } from './candles';
export { AlignedCandleAggregator, CandleSeriesStore, MINUTE_SECONDS } from './candles';
export { alignmentOf, classifyTimeframe, hierarchyContextKey, readHierarchy } from './context';
export {
    buildBehaviourKey,
    classifyDiffersDecision,
    computeDigitDistribution,
    DiffersAdapterStore,
    maxRepeatRun as differsMaxRepeatRun,
    topThreeShare as differsTopThreeShare,
} from './differs-adapter';
export { analyzeMinuteDigits } from './digitStats';
export { RateGovernor } from './governor';
export { adxWilder, atrWilder, emaLast, emaSlope, macd, rateOfChange, rsiWilder, sma } from './indicators';
export { describeBucket, KnowledgeEngine } from './knowledge';
export { IntelligenceMarketWorker } from './market-worker';
export { buildMarkdownDailySnapshot } from './reporting';
export type { ServiceDependencies } from './service';
export { AdaptiveIntelligenceService } from './service';
export { buildMinuteSnapshot, renderMinuteConclusion } from './snapshot';
export * from './types';
