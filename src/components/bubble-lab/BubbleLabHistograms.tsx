// Bubble Lab — Histograms section (MASTER INTEGRATION §5).
//
// A new navigation section, immediately AFTER Alerts (§5.1), that displays
// the live histogram analysis for the contract selected WITHIN Bubble Lab.
//
// Reuse, not reimplementation (§5.2/§5.3): every histogram rendered here is
// the Trading Lab's OWN implementation from distribution-histogram-card.tsx —
// identical calculations, colors, labels, legends, window controls and live
// updates. Only two things are provided by Bubble Lab:
//
//   1. THE MARKET STREAM — a dedicated DigitAnalysisProvider pinned to
//      Bubble Lab's OWN selected market (useDigitStream symbolOverride).
//      React context flows through the React TREE, so the overlay (mounted
//      at the Layout level) can never reach the lab page's provider; its own
//      provider streams exactly one market — Bubble Lab's — and never mixes
//      symbols (§8.3). The provider mounts ONLY while this section is
//      displayed and is torn down with it (§5.7: presentation-only
//      subscriptions are released; trading never waits on a histogram).
//
//   2. THE SELECTION CONTEXT — the same fields the lab's own cards pass:
//      the general "Ticks to Analyse" window, O/U barrier mode/rank and the
//      bubble prediction/barriers, published by the lab through the bridge
//      (context.labAnalysis) and bubble-lab-config.
//
// Contracts WITHOUT an existing Trading Lab histogram render an accurate
// unavailable state (§5.5) — nothing is fabricated.

import React, { useMemo, useSyncExternalStore } from 'react';
import {
    DigitAnalysisProvider,
    useDigitAnalysisContext,
} from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import type { DigitContractType } from '@/pages/digit-trading-lab/digit-trading-engine';
import {
    type DistributionSnapshotLike,
    EvenOddHistogramCard,
    MatchDiffersHistogramCard,
    OverUnderBarrierHistogramCard,
    OverUnderHistogramCard,
    RiseFallHistogramCard,
} from '@/pages/digit-trading-lab/distribution-histogram-card';
import { createMatchesDistribution } from '@/pages/digit-trading-lab/matches-tool-engine';
import type { PercentageRank } from '@/pages/digit-trading-lab/strategy-builder-engine';
import type { TBubbleLabContext } from './bubble-lab-bridge';
import { getBubbleLabConfigState, getEmptyBubbleLabConfigState, subscribeBubbleLabConfig } from './bubble-lab-config';

// ─── Histogram-focused view chrome (Phase 7) ────────────────────────────
// A minimal, always-reachable Exit control above the charts: returns to the
// previous Bubble Lab section (pure tab switch — configuration, subscriptions
// and any active trading state are untouched). No large section headings; the
// visualization itself is the content.

// ─── Contract → histogram coverage (§5.4/§5.5) ─────────────────────────

export type TBubbleLabHistogramKind =
    /** The lab's Over/Under MAJOR/MIRROR histogram (OverUnderHistogramCard). */
    | 'over_under'
    /** The lab's snapshot-fed Over/Under barrier histogram
     *  (OverUnderBarrierHistogramCard) — Advanced O/U Pro's own card and the
     *  Over/Under Automation dual-lane equivalent. */
    | 'ou_barrier'
    /** EvenOddHistogramCard. */
    | 'even_odd'
    /** MatchDiffersHistogramCard. */
    | 'matches_differs'
    /** RiseFallHistogramCard — the price-based implementation shared by the
     *  Rise/Fall family and every new contract family except Accumulators
     *  (the lab renders it for exactly these families as well). */
    | 'rise_fall'
    /** The contract has no existing Trading Lab histogram — accurate
     *  unavailable state, never a fabricated replacement. */
    | 'unavailable';

const RISE_FALL_KIND_FAMILIES = [
    'rise_fall',
    'rise_fall_boom_crash',
    'rise_fall_tool',
    // New contract families share the price-based Rise/Fall histogram
    // (the lab's own new-family panel renders it for every family whose
    // contract is not accumulators-based).
    'multipliers',
    'touch_no_touch',
    'vanilla_options',
    'turbo_options',
    'between_contracts',
    'in_out_contracts',
    'asian_options',
    'reset_call_put',
];

export const resolveBubbleLabHistogramKind = (family: string): TBubbleLabHistogramKind => {
    if (family === 'over_under') return 'over_under';
    if (family === 'advanced_over_under_pro' || family === 'over_under_automation') return 'ou_barrier';
    if (family === 'even_odd') return 'even_odd';
    if (family === 'matches_differs') return 'matches_differs';
    if (RISE_FALL_KIND_FAMILIES.includes(family)) return 'rise_fall';
    return 'unavailable';
};

/** Human labels for the unavailable state (accurate, concise — §5.5). */
const UNAVAILABLE_FAMILIES = new Set([
    'accumulators',
    'high_low_tick',
    'matches_tool',
    'differs_tool',
    'only_ups_downs',
    'signal_seeker',
    'hybrid_automation',
    'strategy_builder',
]);

export const isBubbleLabHistogramUnavailable = (family: string): boolean =>
    resolveBubbleLabHistogramKind(family) === 'unavailable' && UNAVAILABLE_FAMILIES.has(family);

// ─── Panel ──────────────────────────────────────────────────────────────

const DEFAULT_ANALYSIS_TICKS = 1000;

const asBarrierRank = (value: string | undefined): PercentageRank => (value as PercentageRank) || 'most_1';

const HistogramUnavailableCard: React.FC<{ context: TBubbleLabContext }> = ({ context }) => (
    <div className='bl-histograms__unavailable'>
        <h3 className='bl-card__title'>Histogram</h3>
        <p className='bl-card__empty'>
            {context.contractLabel} has no histogram implementation in the Trading Lab — Bubble Lab does not invent
            replacement analytics. Switch to a contract with an existing histogram (Over/Under, Even/Odd,
            Matches/Differs, Rise/Fall family or Advanced O/U tools) to see its live analysis here.
        </p>
    </div>
);

/** The barrier histogram fed from Bubble Lab's own live digit stream — the
 *  SAME DistributionSnapshot shape and calculation the lab's snapshot cards
 *  consume (createMatchesDistribution over the configured tick window). */
const BubbleLabDistributionPanel: React.FC<{
    context: TBubbleLabContext;
    sections: Array<{ key: string; label: string; barrier: number }>;
    ticks: number;
}> = ({ context, sections, ticks }) => {
    const { digits } = useDigitAnalysisContext();
    const distribution = useMemo<DistributionSnapshotLike>(
        () => createMatchesDistribution(digits, ticks),
        [digits, ticks]
    );
    const hasData = distribution.counts.some((count: number) => count > 0);
    return (
        <OverUnderBarrierHistogramCard
            sections={sections}
            distribution={hasData ? distribution : undefined}
            tickCount={ticks}
            persistenceKey={`bubble_lab_histogram_open.${context.contractType}`}
        />
    );
};

const BubbleLabHistogramPanel: React.FC<{ context: TBubbleLabContext }> = ({ context }) => {
    const analysis = useDigitAnalysisContext();
    const blState = useSyncExternalStore(
        subscribeBubbleLabConfig,
        getBubbleLabConfigState,
        getEmptyBubbleLabConfigState
    );
    const family = context.contractType as DigitContractType;
    const familyConfig = blState.configs[family];
    const kind = resolveBubbleLabHistogramKind(context.contractType);
    const ticks = context.labAnalysis?.tickCount ?? DEFAULT_ANALYSIS_TICKS;

    switch (kind) {
        case 'over_under':
            return (
                <OverUnderHistogramCard
                    tickCount={ticks}
                    barrier={context.barrierDigit}
                    barrierMode={context.labAnalysis?.barrierMode === 'ranked' ? 'ranked' : 'manual'}
                    barrierRank={asBarrierRank(context.labAnalysis?.barrierRank)}
                    prediction={
                        context.config.prediction === 'under'
                            ? 'under'
                            : context.config.prediction === 'over'
                              ? 'over'
                              : null
                    }
                    persistenceKey='bubble_lab_histogram_open.over_under'
                />
            );
        case 'ou_barrier':
            return family === 'advanced_over_under_pro' && familyConfig ? (
                <BubbleLabDistributionPanel
                    context={context}
                    ticks={ticks}
                    sections={[
                        { key: 'over', label: 'OVER', barrier: familyConfig.oupOverBarrier },
                        { key: 'under', label: 'UNDER', barrier: familyConfig.oupUnderBarrier },
                    ]}
                />
            ) : (
                // Over/Under Automation — the dual-lane equivalent at Bubble
                // Lab's own barrier (the lanes purchase the configured O/U
                // sides; the histogram measures both against the live stream).
                <BubbleLabDistributionPanel
                    context={context}
                    ticks={ticks}
                    sections={[
                        { key: 'over', label: 'OVER', barrier: context.barrierDigit },
                        { key: 'under', label: 'UNDER', barrier: context.barrierDigit },
                    ]}
                />
            );
        case 'even_odd':
            return <EvenOddHistogramCard tickCount={ticks} persistenceKey='bubble_lab_histogram_open.even_odd' />;
        case 'matches_differs':
            return (
                <MatchDiffersHistogramCard
                    tickCount={ticks}
                    persistenceKey='bubble_lab_histogram_open.matches_differs'
                />
            );
        case 'rise_fall':
            return (
                <RiseFallHistogramCard
                    quotes={analysis.quotes}
                    tickCount={ticks}
                    persistenceKey={`bubble_lab_histogram_open.${context.contractType}`}
                />
            );
        default:
            return <HistogramUnavailableCard context={context} />;
    }
};

/**
 * The Histograms section body. Mounts the market-scoped analysis provider
 * ONLY while displayed (the section renders only when its tab is active) and
 * streams EXACTLY Bubble Lab's selected market.
 */
export const BubbleLabHistograms: React.FC<{ context: TBubbleLabContext; onExit?: () => void }> = ({
    context,
    onExit,
}) => (
    <div className='bl-histograms'>
        {onExit && (
            <div className='bl-histograms__chrome'>
                <button
                    type='button'
                    className='bl-btn bl-btn--ghost bl-btn--small bl-histograms__exit'
                    onClick={onExit}
                    title='Exit Histograms — return to the previous section'
                >
                    <svg viewBox='0 0 24 24' aria-hidden='true'>
                        <path
                            d='M14.5 6 8.5 12l6 6'
                            fill='none'
                            stroke='currentColor'
                            strokeWidth='1.8'
                            strokeLinecap='round'
                            strokeLinejoin='round'
                        />
                    </svg>
                    Exit
                </button>
                <span className='bl-histograms__market'>{context.symbolName || context.symbol}</span>
            </div>
        )}
        <DigitAnalysisProvider symbol={context.symbol}>
            <BubbleLabHistogramPanel context={context} />
        </DigitAnalysisProvider>
    </div>
);
