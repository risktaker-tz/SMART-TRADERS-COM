import { contractTypeForPrediction } from './configuration';
import type { APDPredictionKind } from './types';

export interface VirtualProposalInput {
    symbol: string;
    kind: APDPredictionKind;
    barrier: number | null;
    durationTicks: number;
    stake: number;
}

export interface VirtualProposalResult {
    askPrice: number;
    payout: number;
    payoutRate: number;
}

interface VirtualProposalResponse {
    proposal?: { ask_price?: number | string; payout?: number | string };
    error?: { message?: string };
}

export const buildVirtualProposalRequest = (input: VirtualProposalInput): Record<string, unknown> => {
    const request: Record<string, unknown> = {
        proposal: 1,
        amount: input.stake,
        basis: 'stake',
        contract_type: contractTypeForPrediction({
            targetId: `sandbox:${input.kind}`,
            kind: input.kind,
            barrier: input.barrier ?? undefined,
            label: `Sandbox ${input.kind}`,
        }),
        currency: 'USD',
        duration: input.durationTicks,
        duration_unit: 't',
        symbol: input.symbol,
    };
    if (input.kind !== 'even' && input.kind !== 'odd' && input.barrier !== null)
        request.barrier = String(input.barrier);
    return request;
};

export const parseVirtualProposalResult = (response: VirtualProposalResponse): VirtualProposalResult => {
    const askPrice = Number(response?.proposal?.ask_price);
    const payout = Number(response?.proposal?.payout);
    if (
        response?.error ||
        !Number.isFinite(askPrice) ||
        askPrice <= 0 ||
        !Number.isFinite(payout) ||
        payout < askPrice
    ) {
        throw new Error(response?.error?.message || 'Invalid sandbox proposal quote.');
    }
    return { askPrice, payout, payoutRate: (payout - askPrice) / askPrice };
};
