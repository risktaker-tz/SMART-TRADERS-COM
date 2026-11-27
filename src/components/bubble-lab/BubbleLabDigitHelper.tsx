// Bubble Lab — Digit Helper section (navigation addendum, immediately AFTER
// Histograms in the established tab order: Trade · Settings · Stats · Alerts
// · Histograms · Digit Helper).
//
// A dedicated Live Digit Distribution view for digits 0–9, streamed from the
// market currently selected WITHIN Bubble Lab. The user never selects a
// market inside this section — it follows Bubble Lab's own selection
// automatically, exactly like the Histograms section does (§ below).
//
// AUTHORITATIVE REFERENCE — ADVANCED OVER & UNDER PRO (reuse, not
// reimplementation): the distribution here IS the Advanced O/U Pro Tool's
// own Live Digit Distribution computation, verbatim:
//
//   • WINDOW — the lab's shared "Ticks to Analyse" window
//     (context.labAnalysis.tickCount, the SAME field the Histograms section
//     resolves; the lab's own default applies when it is absent).
//   • CALCULATION — createMatchesDistribution(digits.slice(-tickCount),
//     tickCount) from the lab's matches-tool-engine: the EXACT snapshot
//     (counts / sampleSize / percentages / revision) the OUP workspace
//     renders, with the exact same percentage convention
//     ((count * 100) / sampleSize, displayed toFixed(1)).
//   • RANKING — the OUP workspace's own distributionRankByDigit computation
//     (sort by percentage descending, ties by digit ascending, ranks 1–10).
//   • LATEST DIGIT — the stream's latestDigit (the same stream field the OUP
//     workspace pins its chevron pointer with), guarded against staleness by
//     the stream itself (reset to null on every market change).
//
// THE MARKET STREAM — a dedicated DigitAnalysisProvider pinned to Bubble
// Lab's OWN selected market (useDigitStream symbolOverride), the identical
// mechanism the Histograms section uses: React context flows through the
// React TREE, so the overlay can never reach the lab page's provider; its
// own provider streams exactly one market and never mixes symbols. The
// provider mounts ONLY while this section is displayed AND the market is
// confirmed eligible, and is torn down with the section (presentation-only
// subscriptions are released; trading never waits on this section — opening,
// closing or navigating away can never interrupt a session).
//
// MARKET ELIGIBILITY — Digit Helper works with any market that supports
// Over/Under contracts, determined from the application's established
// contract-capability service (getMarketContractTypes — the SHARED cached
// contracts_for query the lab's own discovery tools use; no second cache is
// created, no duplicate API requests). Markets WITHOUT DIGITOVER +
// DIGITUNDER render a clear unavailable state, prevent the subscription
// entirely (the provider never mounts), and never show stale data from a
// previously selected market: the eligibility check re-runs on every market
// change and the stream state is owned by the keyed provider. A transiently
// unreachable catalogue renders an honest "could not be confirmed" state
// with a bounded automatic retry — it never claims a market is unsupported
// when the metadata was merely unreachable.
//
// NO EXIT CHROME, NO CONTROLS: the established section tabs are the
// navigation; this section renders the distribution and nothing else — it
// owns no trade logic, mutates no selection, and touches no configuration.
//
// VISUAL LANGUAGE — the panel's own design language (scoped bl- classes,
// hard-coded panel palette). Every digit carries a DISTINCTIVE identity hue
// (ten carefully spaced hues that complement the panel); the Advanced O/U
// Pro functional highlighting keeps its MEANING: the rank chip preserves the
// rank ordering the OUP rank colors encode, and the coral pointer + ring
// preserve the "latest tick" emphasis the OUP --latest treatment encodes.
// Identity hues are descriptive only — they never imply a prediction or a
// trading signal.

import React, { useEffect, useMemo, useState } from 'react';
import {
    DigitAnalysisProvider,
    useDigitAnalysisContext,
} from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { getMarketContractTypes } from '@/pages/digit-trading-lab/digit-trading-engine';
import { createMatchesDistribution } from '@/pages/digit-trading-lab/matches-tool-engine';
import type { TBubbleLabContext } from './bubble-lab-bridge';

// ─── Market eligibility (Over/Under digit contracts) ────────────────────

/** The Deriv contract types the Over/Under paths purchase (digit-trading-engine's own mapping). */
const OVER_UNDER_CONTRACT_TYPES = ['DIGITOVER', 'DIGITUNDER'] as const;

/** Same verdict the lab's Over/Under tooling applies to a market's contracts_for capability. */
export const isOverUnderSupportedMarket = (contractTypes: readonly string[]): boolean =>
    OVER_UNDER_CONTRACT_TYPES.every(type => contractTypes.includes(type));

export type TDigitHelperEligibility =
    /** Contract catalogue query in flight — nothing is rendered as data yet. */
    | 'checking'
    /** DIGITOVER + DIGITUNDER confirmed — the distribution mounts. */
    | 'eligible'
    /** Catalogue reachable, Over/Under contract types absent — clear unavailable state. */
    | 'unsupported'
    /** Catalogue unreachable (transient) — honest state with a bounded automatic retry. */
    | 'unconfirmed';

/**
 * The eligibility retry cadence — aligned with the engine's own negative-TTL
 * for empty contracts_for results (a transient failure is never remembered
 * forever), so each retry observes a fresh catalogue verdict.
 */
const ELIGIBILITY_RETRY_MS = 15_000;

/**
 * Over/Under eligibility for ONE market, through the application's SHARED
 * cached contract-capability service. Re-runs on every market change; while
 * the verdict is pending nothing downstream mounts (no subscriptions, no
 * stale data). Confirmed-unsupported is final (static broker metadata);
 * unconfirmed retries on a bounded timer for as long as the section lives.
 */
export const useDigitHelperEligibility = (symbol: string): TDigitHelperEligibility => {
    const [eligibility, setEligibility] = useState<TDigitHelperEligibility>('checking');

    useEffect(() => {
        if (!symbol) {
            setEligibility('unsupported');
            return;
        }
        let cancelled = false;
        let retryTimer: number | null = null;

        setEligibility('checking');
        const check = async () => {
            try {
                const contractTypes = await getMarketContractTypes(symbol);
                if (cancelled) return;
                if (isOverUnderSupportedMarket(contractTypes)) {
                    setEligibility('eligible');
                    return;
                }
                if (!contractTypes.length) {
                    // Catalogue unavailable (throttle / transient failure —
                    // the shared service returns [] for both). Never claim
                    // "unsupported" from an absent answer: report honestly
                    // and retry while this section stays open.
                    setEligibility('unconfirmed');
                    retryTimer = window.setTimeout(() => {
                        if (!cancelled) void check();
                    }, ELIGIBILITY_RETRY_MS);
                    return;
                }
                setEligibility('unsupported');
            } catch {
                if (!cancelled) {
                    setEligibility('unconfirmed');
                    retryTimer = window.setTimeout(() => {
                        if (!cancelled) void check();
                    }, ELIGIBILITY_RETRY_MS);
                }
            }
        };

        void check();
        return () => {
            cancelled = true;
            if (retryTimer !== null) window.clearTimeout(retryTimer);
        };
    }, [symbol]);

    return eligibility;
};

// ─── Board — the Advanced O/U Pro Live Digit Distribution, verbatim ─────

/**
 * The Histograms section's own window resolution, shared verbatim: the lab's
 * "Ticks to Analyse" publishes through context.labAnalysis; the lab's own
 * established default applies when it is absent.
 */
const DEFAULT_ANALYSIS_TICKS = 1000;

type TDigitHelperStats = {
    distribution: ReturnType<typeof createMatchesDistribution>;
    /** The OUP workspace's own rank map (1 = most appearing, ties by digit). */
    rankByDigit: Map<number, number>;
};

const useDigitHelperStats = (digits: number[], ticks: number): TDigitHelperStats => {
    const distribution = useMemo(
        // The EXACT Advanced O/U Pro call shape: window slice, then the lab's
        // own snapshot builder (counts / sampleSize / percentages).
        () => createMatchesDistribution(digits.slice(-ticks), ticks),
        [digits, ticks]
    );
    const rankByDigit = useMemo(() => {
        // Verbatim from the OUP workspace's distributionRankByDigit: sort by
        // percentage descending, ties by digit ascending, ranks 1–10.
        const ranks = new Map<number, number>();
        distribution.percentages
            .map((percentage, digit) => ({ digit, percentage }))
            .sort((left, right) => right.percentage - left.percentage || left.digit - right.digit)
            .forEach((item, index) => ranks.set(item.digit, index + 1));
        return ranks;
    }, [distribution]);
    return { distribution, rankByDigit };
};

/** Small muted "sample" caption — the OUP card's `${sampleSize} of ${tickCount} ticks` subtitle. */
const DigitHelperSample: React.FC<{ sampleSize: number; ticks: number }> = ({ sampleSize, ticks }) => (
    <span className='bl-digit-helper__sample'>
        Sample {sampleSize.toLocaleString()} of {ticks.toLocaleString()} ticks
    </span>
);

const DigitHelperBoard: React.FC<{ ticks: number }> = ({ ticks }) => {
    const { digits, latestDigit, isLoading, error } = useDigitAnalysisContext();
    const { distribution, rankByDigit } = useDigitHelperStats(digits, ticks);

    if (error) {
        // The stream owns recovery (watchdog + reconnect listeners); this
        // state is the honest transcript, never a fabricated distribution.
        return <p className='bl-note bl-note--warn'>{error}</p>;
    }
    if (isLoading && digits.length === 0) {
        return <p className='bl-note'>Loading {ticks.toLocaleString()}-tick digit history…</p>;
    }
    if (distribution.sampleSize === 0) {
        return <p className='bl-note'>Waiting for ticks — the distribution starts with the next market tick.</p>;
    }

    return (
        <div className='bl-digit-helper__body'>
            <DigitHelperSample sampleSize={distribution.sampleSize} ticks={ticks} />
            <div className='bl-digit-helper__grid'>
                {distribution.percentages.map((percentage, digit) => {
                    const rank = rankByDigit.get(digit) ?? 10;
                    const isLatest = latestDigit === digit;
                    return (
                        <div
                            key={digit}
                            className='bl-digit-helper__cell'
                            aria-label={`Digit ${digit}: ${percentage.toFixed(1)} percent, rank ${rank}${isLatest ? ', latest' : ''}`}
                        >
                            {isLatest && <span className='bl-digit-helper__pointer' aria-hidden='true' />}
                            <span
                                className={`bl-digit-helper__rank ${rank <= 3 ? 'bl-digit-helper__rank--top' : ''}`}
                            >
                                #{rank}
                            </span>
                            <div
                                className={`bl-digit-helper__circle bl-digit-helper__circle--digit-${digit} ${isLatest ? 'bl-digit-helper__circle--latest' : ''}`}
                            >
                                <span className='bl-digit-helper__digit'>{digit}</span>
                                <span className='bl-digit-helper__percent'>{percentage.toFixed(1)}%</span>
                            </div>
                        </div>
                    );
                })}
            </div>
            <p className='bl-digit-helper__legend'>
                Ranked 1–10 by appearance within the analysis window · the coral pointer marks the latest digit
            </p>
        </div>
    );
};

// ─── Eligibility states (clear, professional, honest) ───────────────────

const DigitHelperUnavailable: React.FC<{ message: string }> = ({ message }) => (
    <div className='bl-digit-helper__unavailable'>
        <p className='bl-card__empty'>{message}</p>
    </div>
);

// ─── Section ────────────────────────────────────────────────────────────

const DigitHelperInner: React.FC<{ context: TBubbleLabContext }> = ({ context }) => {
    const ticks = context.labAnalysis?.tickCount ?? DEFAULT_ANALYSIS_TICKS;
    return (
        <div className='bl-digit-helper__panel'>
            <div className='bl-digit-helper__meta'>
                <span className='bl-digit-helper__meta-market'>{context.symbolName || context.symbol}</span>
                <span className='bl-digit-helper__meta-window'>Last {ticks.toLocaleString()} ticks</span>
            </div>
            <DigitHelperBoard ticks={ticks} />
        </div>
    );
};

/**
 * The Digit Helper section body. The eligibility gate decides whether the
 * market-scoped analysis provider mounts AT ALL — unsupported markets never
 * open a subscription, and the provider is keyed to the selected market so a
 * switch tears the previous stream down with it (no stale data, no mixed
 * symbols, no duplicate subscriptions).
 */
export const BubbleLabDigitHelper: React.FC<{ context: TBubbleLabContext }> = ({ context }) => {
    const eligibility = useDigitHelperEligibility(context.symbol);
    const marketName = context.symbolName || context.symbol;
    const ticks = context.labAnalysis?.tickCount ?? DEFAULT_ANALYSIS_TICKS;

    return (
        <div className='bl-digit-helper'>
            <div className='bl-digit-helper__head'>
                <h3 className='bl-card__title'>Live Digit Distribution</h3>
                <p className='bl-digit-helper__subtitle'>
                    Digits 0–9 for {marketName} · follows the market selected in Bubble Lab · last{' '}
                    {ticks.toLocaleString()} ticks
                </p>
            </div>
            {eligibility === 'checking' && (
                <p className='bl-note'>Checking Over/Under support for {marketName}…</p>
            )}
            {eligibility === 'unsupported' && (
                <DigitHelperUnavailable
                    message={`${marketName} does not support Over/Under contracts, so its live digit distribution is not available. Switch Bubble Lab to a market that supports Over/Under to monitor its digits here — this section never changes your selection.`}
                />
            )}
            {eligibility === 'unconfirmed' && (
                <DigitHelperUnavailable
                    message={`Over/Under support for ${marketName} could not be confirmed — the contract catalogue is unreachable right now. The check retries automatically, and the live distribution starts as soon as support is confirmed.`}
                />
            )}
            {eligibility === 'eligible' && (
                <DigitAnalysisProvider key={context.symbol} symbol={context.symbol}>
                    <DigitHelperInner context={context} />
                </DigitAnalysisProvider>
            )}
        </div>
    );
};
