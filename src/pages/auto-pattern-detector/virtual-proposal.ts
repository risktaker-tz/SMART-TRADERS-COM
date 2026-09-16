import { contractTypeForPrediction } from './configuration';
import type { APDPredictionKind } from './types';

export const VIRTUAL_PROPOSAL_SCHEMA_VERSION = 2 as const;

export interface VirtualProposalInput {
    symbol: string;
    kind: APDPredictionKind;
    barrier: number | null;
    durationTicks: number;
    stake: number;
    currency: string;
}

export interface VirtualProposalResult {
    schemaVersion: typeof VIRTUAL_PROPOSAL_SCHEMA_VERSION;
    proposalId: string;
    symbol: string;
    kind: APDPredictionKind;
    contractType: string;
    barrier: number | null;
    durationTicks: number;
    requestedStake: number;
    currency: string;
    askPrice: number;
    payout: number;
    netWin: number;
    payoutRate: number;
    breakEvenWinRate: number;
    spot: number | null;
    spotTime: number | null;
    dateStart: number | null;
    receivedAt: number;
}

interface VirtualProposalResponse {
    proposal?: {
        id?: number | string;
        ask_price?: number | string;
        payout?: number | string;
        spot?: number | string;
        spot_time?: number | string;
        date_start?: number | string;
    };
    error?: { message?: string };
}

export const normalizeVirtualProposalCurrency = (currency: unknown): string => {
    const normalized = String(currency || '')
        .trim()
        .toUpperCase();
    if (!/^[A-Z0-9]{2,10}$/.test(normalized)) {
        throw new Error('Active account currency is unavailable for sandbox proposal research.');
    }
    return normalized;
};

export const isValidVirtualProposalBarrier = (kind: APDPredictionKind, barrier: number | null): boolean => {
    if (kind === 'even' || kind === 'odd') return barrier === null;
    if (!Number.isInteger(barrier)) return false;
    if (kind === 'over') return Number(barrier) >= 0 && Number(barrier) <= 8;
    if (kind === 'under') return Number(barrier) >= 1 && Number(barrier) <= 9;
    return Number(barrier) >= 0 && Number(barrier) <= 9;
};

const assertValidVirtualProposalInput = (input: VirtualProposalInput): void => {
    if (
        !String(input.symbol || '').trim() ||
        !Number.isFinite(input.stake) ||
        input.stake <= 0 ||
        !Number.isInteger(input.durationTicks) ||
        input.durationTicks <= 0 ||
        !isValidVirtualProposalBarrier(input.kind, input.barrier)
    ) {
        throw new Error('Invalid sandbox proposal parameters.');
    }
};

const nullableFiniteNumber = (value: unknown): number | null => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

export const buildVirtualProposalRequest = (input: VirtualProposalInput): Record<string, unknown> => {
    assertValidVirtualProposalInput(input);
    const contractType = contractTypeForPrediction({
        targetId: `sandbox:${input.kind}`,
        kind: input.kind,
        barrier: input.barrier ?? undefined,
        label: `Sandbox ${input.kind}`,
    });
    const request: Record<string, unknown> = {
        proposal: 1,
        amount: input.stake,
        basis: 'stake',
        contract_type: contractType,
        currency: normalizeVirtualProposalCurrency(input.currency),
        duration: input.durationTicks,
        duration_unit: 't',
        symbol: input.symbol,
    };
    if (input.kind !== 'even' && input.kind !== 'odd' && input.barrier !== null)
        request.barrier = String(input.barrier);
    return request;
};

export const parseVirtualProposalResult = (
    response: VirtualProposalResponse,
    input: VirtualProposalInput,
    receivedAt = Date.now()
): VirtualProposalResult => {
    assertValidVirtualProposalInput(input);
    const proposal = response?.proposal;
    const proposalId = String(proposal?.id ?? '').trim();
    const askPrice = Number(proposal?.ask_price);
    const payout = Number(proposal?.payout);
    if (
        response?.error ||
        !proposalId ||
        !Number.isFinite(askPrice) ||
        askPrice <= 0 ||
        !Number.isFinite(payout) ||
        payout < askPrice
    ) {
        throw new Error(response?.error?.message || 'Invalid sandbox proposal quote.');
    }
    const contractType = contractTypeForPrediction({
        targetId: `sandbox:${input.kind}`,
        kind: input.kind,
        barrier: input.barrier ?? undefined,
        label: `Sandbox ${input.kind}`,
    });
    const netWin = payout - askPrice;
    return {
        schemaVersion: VIRTUAL_PROPOSAL_SCHEMA_VERSION,
        proposalId,
        symbol: input.symbol,
        kind: input.kind,
        contractType,
        barrier: input.barrier,
        durationTicks: input.durationTicks,
        requestedStake: input.stake,
        currency: normalizeVirtualProposalCurrency(input.currency),
        askPrice,
        payout,
        netWin,
        payoutRate: netWin / askPrice,
        breakEvenWinRate: askPrice / payout,
        spot: nullableFiniteNumber(proposal?.spot),
        spotTime: nullableFiniteNumber(proposal?.spot_time),
        dateStart: nullableFiniteNumber(proposal?.date_start),
        receivedAt,
    };
};
