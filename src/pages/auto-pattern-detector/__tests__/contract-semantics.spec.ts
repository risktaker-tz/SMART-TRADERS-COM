import { contractTypeForPrediction, evaluatePrediction } from '../configuration';
import type { APDPredictionKind, APDResolvedTarget } from '../types';
import { buildVirtualProposalRequest } from '../virtual-proposal';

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
        for (let barrier = 0; barrier <= 9; barrier += 1) {
            for (let digit = 0; digit <= 9; digit += 1) {
                expect(evaluatePrediction(targetFor('over', barrier), digit)).toBe(digit > barrier);
                expect(evaluatePrediction(targetFor('under', barrier), digit)).toBe(digit < barrier);
                expect(evaluatePrediction(targetFor('differs', barrier), digit)).toBe(digit !== barrier);
            }
        }

        for (let digit = 0; digit <= 9; digit += 1) {
            expect(evaluatePrediction(targetFor('even'), digit)).toBe(digit % 2 === 0);
            expect(evaluatePrediction(targetFor('odd'), digit)).toBe(digit % 2 === 1);
        }
    });

    it.each(['over', 'under', 'differs'] as const)('quotes every %s barrier exactly as configured', kind => {
        for (let barrier = 0; barrier <= 9; barrier += 1) {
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
});
