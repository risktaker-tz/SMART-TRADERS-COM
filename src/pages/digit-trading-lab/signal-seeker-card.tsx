// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER WORKSPACE (UI)
//
// The Signal Seeker tool's OWN card: "Market & Contract Configuration"
// (spec §6 — the first of EXACTLY four cards; the other three — Auto
// Market Monitor, Trade Settings, Start/Stop Control — are rendered by
// the lab around this workspace from the shared components).
//
// Every control here is TRUTHFUL and READ-ONLY: the market is chosen by
// the automated rotation, the contract type + exclusive barrier are fixed
// by the strategy phases (Over 1 / Under 6 / Over 2 — never a manual
// selector), and the status badges change only on REAL subscription /
// purchase / settlement events. Ticks to Analyse and Settlement Sounds
// stay in the shared pinned "Trading Lab" configuration card — the
// existing lab-level settings, reused verbatim (spec §6.3/§6.4).
// ═══════════════════════════════════════════════════════════════════════

import React from 'react';
import classNames from 'classnames';
import Text from '@/components/shared_ui/text';
import CollapsibleCard from './collapsible-card';
import { HintsBehindQuestion, QuestionHint } from './form-fields';
import type { SignalSeekerControllerSnapshot, SignalSeekerTradeRecord } from './signal-seeker-controller';
import type { SignalSeekerMarketStatus } from './signal-seeker-monitor';

const STATUS_LABELS: Record<SignalSeekerMarketStatus, string> = {
    active_subscribed: 'ACTIVE — SUBSCRIBED',
    active_subscribing: 'SUBSCRIBING',
    active_trading: 'TRADING',
    active_settlement: 'AWAITING SETTLEMENT',
    active_paused: 'PAUSED',
    queued: 'QUEUED',
    unavailable: 'UNAVAILABLE',
    error: 'ERROR',
};

const OUTCOME_LABELS: Record<string, string> = { WIN: 'WIN', LOSS: 'LOSS' };

const formatSignedProfit = (profit: number): string => `${profit >= 0 ? '+' : ''}${profit.toFixed(2)}`;

const SignalSeekerStatusBadge = ({ snapshot }: { snapshot: SignalSeekerControllerSnapshot }) => {
    if (!snapshot.running) {
        return <span className='dtl__ss-badge dtl__ss-badge--idle'>IDLE</span>;
    }
    if (snapshot.pausedReason) {
        return <span className='dtl__ss-badge dtl__ss-badge--paused'>PAUSED</span>;
    }
    return (
        <span className={classNames('dtl__ss-badge', `dtl__ss-badge--${snapshot.marketStatus}`)}>
            {STATUS_LABELS[snapshot.marketStatus] ?? snapshot.marketStatus}
        </span>
    );
};

const SignalSeekerTradeRow = ({ record }: { record: SignalSeekerTradeRecord }) => (
    <div className='dtl__ss-log-row'>
        <span className='dtl__ss-log-seq'>#{record.seq}</span>
        <span className='dtl__ss-log-main'>
            {record.displayLabel} · {record.displayName}
        </span>
        <span className='dtl__ss-log-meta'>
            {record.stake.toFixed(2)} · {record.contractType} {record.barrier}
            {record.contractId ? ` · #${record.contractId}` : ''}
        </span>
        <span
            className={classNames('dtl__ss-log-outcome', {
                'dtl__ss-log-outcome--win': record.outcome === 'WIN',
                'dtl__ss-log-outcome--loss': record.outcome === 'LOSS',
            })}
        >
            {record.outcome
                ? `${OUTCOME_LABELS[record.outcome]} ${formatSignedProfit(record.profit ?? 0)}`
                : 'IN FLIGHT'}
        </span>
    </div>
);

export type SignalSeekerWorkspaceProps = {
    snapshot: SignalSeekerControllerSnapshot;
    wrapCard?: (node: React.ReactNode, slot: string) => React.ReactNode;
};

/**
 * Card 1 — Market & Contract Configuration. A pure function of the
 * controller snapshot: no entry-condition controls, no barrier selector,
 * no manual contract override (spec §1.3, §6.2).
 */
const SignalSeekerWorkspace = ({ snapshot, wrapCard }: SignalSeekerWorkspaceProps) => {
    const contract = snapshot.contract;
    const marketLine = snapshot.marketSymbol
        ? `${snapshot.marketName ?? snapshot.marketSymbol} (${snapshot.marketSymbol})`
        : '—';
    const rotationLine = snapshot.eligibleCount > 0 ? `${snapshot.position} of ${snapshot.eligibleCount}` : '—';
    const nextMarketLine = snapshot.nextMarket
        ? `${snapshot.nextMarket.displayName} (${snapshot.nextMarket.symbol})`
        : snapshot.eligibleCount > 1
          ? 'resolving…'
          : '—';

    const card = (
        <CollapsibleCard
            title='Market & Contract Configuration'
            subtitle='Signal Seeker — the rotation and the strategy phases own both selections'
            defaultOpen
            persistenceKey='digit_trading_lab_signal_seeker_config_open'
        >
            <div className='dtl__mm-body'>
                <HintsBehindQuestion>
                    {/* Live status — changes on REAL subscription, purchase
                        and settlement events only (spec §5.4). */}
                    <div className='dtl__ss-status-row'>
                        <SignalSeekerStatusBadge snapshot={snapshot} />
                        {snapshot.lastDigit !== null && (
                            <span className='dtl__ss-last-digit'>
                                Last digit: <strong>{snapshot.lastDigit}</strong>
                            </span>
                        )}
                    </div>
                    {snapshot.pausedReason && (
                        <Text size='xxs' color='less-prominent' className='dtl__ss-paused-note'>
                            Paused: {snapshot.pausedReason}. The session keeps running and retries with a bounded
                            backoff — it never trades while paused.
                        </Text>
                    )}

                    {/* Market — chosen by the automated rotation (read-only,
                        synchronized with the Auto Market Monitor). */}
                    <div className='dtl__ss-field'>
                        <span className='dtl__mm-labelrow'>
                            <Text size='xs' color='less-prominent'>
                                Market
                            </Text>
                            <QuestionHint
                                label='Market'
                                text='Owned by the automated rotation. It starts on the first eligible selected market and advances one eligible market whenever the strategy requires it — the Auto Market Monitor highlights the currently subscribed market.'
                            />
                        </span>
                        <Text size='s' color='prominent' className='dtl__ss-field-value'>
                            {marketLine}
                        </Text>
                    </div>

                    {/* Contract Type — fixed by the strategy phase. No
                        manual selection can override the sequence (spec
                        §6.2): the label always shows the contract the NEXT
                        purchase executes. */}
                    <div className='dtl__ss-field'>
                        <span className='dtl__mm-labelrow'>
                            <Text size='xs' color='less-prominent'>
                                Contract Type
                            </Text>
                            <QuestionHint
                                label='Contract Type'
                                text='Fixed by the Signal Seeker strategy phases: Over 1 (wins on digits 2–9), Under 6 (wins on digits 0–5) or Over 2 (wins on digits 3–9). Barriers are exclusive — a final digit equal to the barrier loses. The settled result reported by the provider decides the win or loss.'
                            />
                        </span>
                        <Text size='s' color='prominent' className='dtl__ss-field-value'>
                            {contract ? `${contract.displayLabel} — barrier ${contract.barrier}` : '—'}
                            {contract ? ` (wins on digits ${contract.winningDigits.join(', ')})` : ''}
                        </Text>
                    </div>

                    {/* Rotation position + next-market cue. */}
                    <div className='dtl__ss-field'>
                        <span className='dtl__mm-labelrow'>
                            <Text size='xs' color='less-prominent'>
                                Rotation
                            </Text>
                            <QuestionHint
                                label='Rotation'
                                text='Deterministic cyclic order of your eligible selected markets. The position shows where the active market sits in that cycle; the next market is where the rotation advances when the strategy requires it.'
                            />
                        </span>
                        <Text size='s' color='prominent' className='dtl__ss-field-value'>
                            {rotationLine}
                            {snapshot.nextMarket ? ` — next: ${nextMarketLine}` : ''}
                        </Text>
                    </div>

                    <Text size='xxs' color='less-prominent'>
                        Ticks to Analyse and Settlement Sounds stay in the pinned Trading Lab card above — the existing
                        lab-level settings. The tick window powers the monitor display only; it never gates or delays a
                        purchase.
                    </Text>

                    {/* Execution summary — ACTUAL purchased trades only
                        (never a merely proposed or selected contract). */}
                    <div className='dtl__ss-log'>
                        <div className='dtl__mm-labelrow'>
                            <Text size='xs' color='prominent'>
                                Execution
                            </Text>
                            <QuestionHint
                                label='Execution'
                                text='Every purchased contract of this run with its market, contract, barrier, stake and settled outcome. Statuses here come from confirmed purchase and settlement events reported by the provider only.'
                            />
                        </div>
                        {snapshot.recent.length === 0 ? (
                            <Text size='xxs' color='less-prominent'>
                                No purchases yet in this run
                                {snapshot.lastResult
                                    ? ` — last settled: ${snapshot.lastResult.displayLabel} on ${snapshot.lastResult.symbol}: ${snapshot.lastResult.outcome} ${formatSignedProfit(snapshot.lastResult.profit)}`
                                    : '.'}
                            </Text>
                        ) : (
                            <div className='dtl__ss-log-list'>
                                {snapshot.recent.map(record => (
                                    <SignalSeekerTradeRow
                                        key={`${record.seq}-${record.contractId || 'pending'}`}
                                        record={record}
                                    />
                                ))}
                            </div>
                        )}
                    </div>
                </HintsBehindQuestion>
            </div>
        </CollapsibleCard>
    );

    return wrapCard ? wrapCard(card, 'signal_config') : card;
};

export default SignalSeekerWorkspace;
