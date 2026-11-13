// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — SIGNAL SEEKER AUTO MARKET MONITOR ADAPTER
//
// Maps the Signal Seeker rotation into the shared Auto Market Monitor
// card's row model (`AutoMarketMonitorRow`, externalRanking mode — the
// same integration the Over & Under Automation tool uses). The ranking is
// the honest DETERMINISTIC ROTATION ORDER (master spec §5.4): no market
// "strength" score is fabricated, no entry condition is derived, and the
// percentages stay at zero because Signal Seeker collects no digit
// distribution for ranking. The ACTIVE market's row carries its current
// contract side and the LIVE badge only while a real subscription exists.
// ═══════════════════════════════════════════════════════════════════════

import { AUTO_MARKET_MONITOR_GROUP_LABELS, type AutoMarketMonitorRow } from './auto-market-monitor-engine';
import type { SignalSeekerPhase } from './signal-seeker-strategy';
import { signalSeekerContractFor } from './signal-seeker-strategy';

/** Per-market status inside the rotation (truthful — set from real events only). */
export type SignalSeekerMarketStatus =
    | 'active_subscribed' // ACTIVE — SUBSCRIBED (live tick stream confirmed)
    | 'active_subscribing' // SUBSCRIBING (requested, no confirmation yet)
    | 'active_trading' // TRADING (purchase in flight on this market)
    | 'active_settlement' // AWAITING SETTLEMENT (owned contract open)
    | 'active_paused' // PAUSED (run active but sequencing paused)
    | 'queued' // QUEUED (later in the rotation)
    | 'unavailable' // UNAVAILABLE (failed the current contract check)
    | 'error'; // ERROR (last purchase on this market failed technically)

export type SignalSeekerQueueEntry = {
    symbol: string;
    displayName: string;
    status: SignalSeekerMarketStatus;
};

const ACTIVE_STATUSES: SignalSeekerMarketStatus[] = [
    'active_subscribed',
    'active_subscribing',
    'active_trading',
    'active_settlement',
    'active_paused',
    'error',
];

/** True when the market really has a confirmed live subscription. */
export const isSignalSeekerSubscribedStatus = (status: SignalSeekerMarketStatus): boolean =>
    status === 'active_subscribed' || status === 'active_trading' || status === 'active_settlement';

/**
 * Rotation-ordered queue starting at the current market (rank #1 = the
 * active market). `rotationMarkets` is the full cycle in order,
 * `currentIndex` marks the active position, and `statusFor` overrides the
 * default status of any symbol (active/queued/unavailable/error).
 */
export const buildSignalSeekerQueue = (
    rotationMarkets: string[],
    currentIndex: number,
    displayNameFor: (symbol: string) => string,
    statusFor: (symbol: string) => SignalSeekerMarketStatus
): SignalSeekerQueueEntry[] => {
    if (!rotationMarkets.length) return [];
    const queue: SignalSeekerQueueEntry[] = [];
    for (let offset = 0; offset < rotationMarkets.length; offset += 1) {
        const index = (currentIndex + offset) % rotationMarkets.length;
        const symbol = rotationMarkets[index];
        queue.push({ symbol, displayName: displayNameFor(symbol) || symbol, status: statusFor(symbol) });
    }
    return queue;
};

/**
 * Build the monitor rows: one row per eligible market in rotation order.
 * The ACTIVE market's `side` mirrors its CURRENT contract direction
 * (information only — it never filters or gates anything).
 */
export const buildSignalSeekerMonitorRows = (
    queue: SignalSeekerQueueEntry[],
    groupNames: Record<string, { group: string; groupName: string }>,
    phase: SignalSeekerPhase | null,
    windowSize: number
): AutoMarketMonitorRow[] => {
    const contract = phase ? signalSeekerContractFor(phase) : null;
    return queue.map((entry, index) => {
        const isActive = ACTIVE_STATUSES.includes(entry.status);
        const side =
            isActive && contract
                ? contract.contractType === 'DIGITOVER'
                    ? ('over' as const)
                    : ('under' as const)
                : null;
        const zeros = new Array(4).fill(0) as number[];
        return {
            symbol: entry.symbol,
            displayName: entry.displayName,
            group: groupNames[entry.symbol]?.group ?? '',
            groupName:
                groupNames[entry.symbol]?.groupName ??
                AUTO_MARKET_MONITOR_GROUP_LABELS[groupNames[entry.symbol]?.group ?? ''] ??
                '',
            qualifies: false,
            side,
            additionalSide: null,
            overPercentages: zeros,
            underPercentages: zeros,
            over4Percentage: 0,
            under5Percentage: 0,
            overAdditional: false,
            underAdditional: false,
            rankBasisWorst: 0,
            rankBasisAverage: 0,
            rankBasisAdditional: 0,
            rank: index + 1,
            sampleSize: Math.max(1, Math.round(windowSize) || 1),
            requiredSampleSize: Math.max(1, Math.round(windowSize) || 1),
            revision: 0,
            updatedAt: Date.now(),
            subscribed: isSignalSeekerSubscribedStatus(entry.status),
        };
    });
};

/** Human-readable monitor status line (the card's statusText). */
export const describeSignalSeekerMonitorStatus = (
    queue: SignalSeekerQueueEntry[],
    phase: SignalSeekerPhase | null,
    running: boolean,
    pausedReason: string | null,
    lastResultLabel: string | null
): string => {
    const contract = phase ? signalSeekerContractFor(phase) : null;
    if (!running && !pausedReason) return 'IDLE — start Signal Seeker to begin the rotation';
    const head = contract ? `${contract.displayLabel} (barrier ${contract.barrier})` : 'resolving…';
    const liveCount = queue.filter(entry => isSignalSeekerSubscribedStatus(entry.status)).length;
    const next = queue.find(entry => !ACTIVE_STATUSES.includes(entry.status));
    const parts = [
        pausedReason ? `PAUSED · ${head} · ${pausedReason}` : `ROTATION · ${head}`,
        `${queue.length} eligible · ${liveCount} live`,
        next ? `Next: ${next.displayName}` : 'Next: —',
    ];
    if (lastResultLabel) parts.push(lastResultLabel);
    return parts.join(' · ');
};
