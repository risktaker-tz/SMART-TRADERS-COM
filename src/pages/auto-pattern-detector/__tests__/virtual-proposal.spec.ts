import {
    buildVirtualProposalRequest,
    normalizeVirtualProposalCurrency,
    parseVirtualProposalResult,
    VIRTUAL_PROPOSAL_SCHEMA_VERSION,
    type VirtualProposalInput,
} from '../virtual-proposal';

describe('APD Super Intelligence virtual proposal quotes', () => {
    it('builds proposal-only digit requests and never includes a purchase instruction', () => {
        const request = buildVirtualProposalRequest({
            symbol: 'R_50',
            kind: 'over',
            barrier: 3,
            durationTicks: 2,
            stake: 1,
            currency: 'eur',
        });
        expect(request).toMatchObject({
            proposal: 1,
            contract_type: 'DIGITOVER',
            barrier: '3',
            duration: 2,
            symbol: 'R_50',
            currency: 'EUR',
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
            currency: 'USD',
        });
        expect(request.contract_type).toBe('DIGITEVEN');
        expect(request).not.toHaveProperty('barrier');
    });

    it('preserves exact proposal economics and authoritative metadata', () => {
        const input: VirtualProposalInput = {
            symbol: '1HZ100V',
            kind: 'under',
            barrier: 7,
            durationTicks: 3,
            stake: 2,
            currency: 'usd',
        };
        const quote = parseVirtualProposalResult(
            {
                proposal: {
                    id: 'quote-123',
                    ask_price: 2,
                    payout: 3.6,
                    spot: 1234.56,
                    spot_time: 1_700_000_000,
                    date_start: 1_700_000_001,
                },
            },
            input,
            1_700_000_002_000
        );

        expect(quote).toMatchObject({
            schemaVersion: VIRTUAL_PROPOSAL_SCHEMA_VERSION,
            proposalId: 'quote-123',
            symbol: '1HZ100V',
            kind: 'under',
            contractType: 'DIGITUNDER',
            barrier: 7,
            durationTicks: 3,
            requestedStake: 2,
            currency: 'USD',
            askPrice: 2,
            payout: 3.6,
            netWin: 1.6,
            spot: 1234.56,
            spotTime: 1_700_000_000,
            dateStart: 1_700_000_001,
            receivedAt: 1_700_000_002_000,
        });
        expect(quote.payoutRate).toBeCloseTo(0.8);
        expect(quote.breakEvenWinRate).toBeCloseTo(2 / 3.6);
    });

    it('rejects invalid or incomplete proposal economics', () => {
        const input: VirtualProposalInput = {
            symbol: 'R_50',
            kind: 'over',
            barrier: 3,
            durationTicks: 1,
            stake: 2,
            currency: 'USD',
        };
        expect(() => parseVirtualProposalResult({ proposal: { id: 'bad', ask_price: 2, payout: 1 } }, input)).toThrow(
            'Invalid sandbox proposal quote.'
        );
        expect(() => parseVirtualProposalResult({ proposal: { ask_price: 2, payout: 3.6 } }, input)).toThrow(
            'Invalid sandbox proposal quote.'
        );
    });

    it('requires a valid active account currency instead of silently forcing USD', () => {
        expect(normalizeVirtualProposalCurrency('btc')).toBe('BTC');
        expect(normalizeVirtualProposalCurrency('USDT')).toBe('USDT');
        expect(() => normalizeVirtualProposalCurrency('')).toThrow(
            'Active account currency is unavailable for sandbox proposal research.'
        );
    });
});
