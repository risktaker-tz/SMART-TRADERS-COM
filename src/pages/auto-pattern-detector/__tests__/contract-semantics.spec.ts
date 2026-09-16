import { contractTypeForPrediction, evaluatePrediction } from '../configuration';
import type { APDPredictionKind, APDResolvedTarget } from '../types';
import { buildVirtualProposalRequest, isValidVirtualProposalBarrier } from '../virtual-proposal';

const contractTypes: Record<APDPredictionKind, string> = {
    over: 'DIGITOVER',
    under: 'DIGITUNDER',
    differs: 'DIGITDIFF',
    even: 'DIGITEVEN',
    odd: 'DIGITODD',
};

const targetFor = (kind: APDPredictionKind, barrier?: number): APDResolvedTarget => ({
    targetId: `${kind}:${barrier ?? 'family'}`,
    kind,
    barrier,
    label: kind,
});

describe('APD digit contract truth', () => {
    it.each(Object.entries(contractTypes) as Array<[APDPredictionKind, string]>)(
        'maps %s to the authoritative Deriv contract type %s',
        (kind, expectedContractType) => {
            expect(contractTypeForPrediction(targetFor(kind, kind === 'even' || kind === 'odd' ? undefined : 5))).toBe(
                expectedContractType
            );
        }
    );

    it('evaluates every settlement digit against every barrier without fallback semantics', () => {
        for (let barrier = 0; barrier <= 8; barrier += 1) {
            for (let digit = 0; digit <= 9; digit += 1) {
                expect(evaluatePrediction(targetFor('over', barrier), digit)).toBe(digit > barrier);
            }
        }
        for (let barrier = 1; barrier <= 9; barrier += 1) {
            for (let digit = 0; digit <= 9; digit += 1) {
                expect(evaluatePrediction(targetFor('under', barrier), digit)).toBe(digit < barrier);
            }
        }
        for (let barrier = 0; barrier <= 9; barrier += 1) {
            for (let digit = 0; digit <= 9; digit += 1) {
                expect(evaluatePrediction(targetFor('differs', barrier), digit)).toBe(digit !== barrier);
            }
        }

        for (let digit = 0; digit <= 9; digit += 1) {
            expect(evaluatePrediction(targetFor('even'), digit)).toBe(digit % 2 === 0);
            expect(evaluatePrediction(targetFor('odd'), digit)).toBe(digit % 2 === 1);
        }
    });

    it.each([
        ['over', 0, 8],
        ['under', 1, 9],
        ['differs', 0, 9],
    ] as const)('quotes every valid %s barrier exactly as configured', (kind, firstBarrier, lastBarrier) => {
        for (let barrier = firstBarrier; barrier <= lastBarrier; barrier += 1) {
            const request = buildVirtualProposalRequest({
                symbol: 'R_100',
                kind,
                barrier,
                durationTicks: 1,
                stake: 0.35,
                currency: 'USD',
            });
            expect(request).toMatchObject({
                proposal: 1,
                contract_type: contractTypes[kind],
                barrier: String(barrier),
            });
            expect(request).not.toHaveProperty('buy');
            expect(request).not.toHaveProperty('price');
        }
    });

    it('rejects impossible Over 9, Under 0, and barrier-bearing parity requests', () => {
        expect(isValidVirtualProposalBarrier('over', 9)).toBe(false);
        expect(isValidVirtualProposalBarrier('under', 0)).toBe(false);
        expect(isValidVirtualProposalBarrier('even', 2)).toBe(false);
        expect(() =>
            buildVirtualProposalRequest({
                symbol: 'R_100',
                kind: 'over',
                barrier: 9,
                durationTicks: 1,
                stake: 0.35,
                currency: 'USD',
            })
        ).toThrow('Invalid sandbox proposal parameters.');
        expect(() =>
            buildVirtualProposalRequest({
                symbol: 'R_100',
                kind: 'under',
                barrier: 0,
                durationTicks: 1,
                stake: 0.35,
                currency: 'USD',
            })
        ).toThrow('Invalid sandbox proposal parameters.');
    });
});
