import { CLOSED_SUPER_INTELLIGENCE_RELEASE, normalizeSuperIntelligenceReleaseAccess } from '../release-policy';

describe('Super Intelligence controlled-release policy', () => {
    it('preserves dependency order when normalizing server release access', () => {
        expect(
            normalizeSuperIntelligenceReleaseAccess({
                sandboxAllowed: false,
                researchAllowed: true,
                influenceAllowed: true,
                reason: 'feature_disabled',
            })
        ).toEqual(CLOSED_SUPER_INTELLIGENCE_RELEASE);

        expect(
            normalizeSuperIntelligenceReleaseAccess({
                sandboxAllowed: true,
                researchAllowed: false,
                influenceAllowed: true,
                reason: 'available',
            })
        ).toMatchObject({ sandboxAllowed: true, researchAllowed: false, influenceAllowed: false });
    });
});
