import { buildVirtualProposalRequest, parseVirtualProposalResult } from '../virtual-proposal';

describe('APD Super Intelligence virtual proposal quotes', () => {
    it('builds proposal-only digit requests and never includes a purchase instruction', () => {
        const request = buildVirtualProposalRequest({
            symbol: 'R_50',
            kind: 'over',
            barrier: 3,
            durationTicks: 2,
            stake: 1,
        });
        expect(request).toMatchObject({
            proposal: 1,
            contract_type: 'DIGITOVER',
            barrier: '3',
            duration: 2,
            symbol: 'R_50',
        });
        expect(request).not.toHaveProperty('buy');
        expect(request).not.toHaveProperty('price');
    });

    it('omits irrelevant barriers for parity contracts', () => {
        const request = buildVirtualProposalRequest({
            symbol: 'R_100',
            kind: 'even',
            barrier: null,
            durationTicks: 1,
            stake: 0.35,
        });
        expect(request.contract_type).toBe('DIGITEVEN');
        expect(request).not.toHaveProperty('barrier');
    });

    it('derives the return from the proposal and rejects invalid quotes', () => {
        expect(parseVirtualProposalResult({ proposal: { ask_price: 2, payout: 3.6 } }).payoutRate).toBeCloseTo(0.8);
        expect(() => parseVirtualProposalResult({ proposal: { ask_price: 2, payout: 1 } })).toThrow(
            'Invalid sandbox proposal quote.'
        );
    });
});
