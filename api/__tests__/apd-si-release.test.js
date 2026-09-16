/* eslint-disable @typescript-eslint/no-require-imports */
const { CLOSED_RELEASE, evaluateRelease } = require('../apd-si-release');

describe('APD Super Intelligence release endpoint policy', () => {
    it('fails closed when the master flag is absent or disabled', () => {
        expect(evaluateRelease({}, 'DOT1')).toEqual(CLOSED_RELEASE);
        expect(evaluateRelease({ apd_si_v2_enabled: 'false' }, 'DOT1')).toEqual(CLOSED_RELEASE);
    });

    it('requires an authenticated login in the research cohort', () => {
        const settings = {
            apd_si_v2_enabled: 'true',
            apd_si_v2_research_cohort: ' dot1, VRTC2 ',
            apd_si_v2_influence_cohort: '',
        };
        expect(evaluateRelease(settings, '')).toMatchObject({ sandboxAllowed: false, reason: 'login_required' });
        expect(evaluateRelease(settings, 'CR3')).toMatchObject({
            sandboxAllowed: false,
            reason: 'outside_research_cohort',
        });
        expect(evaluateRelease(settings, 'dot1')).toMatchObject({
            sandboxAllowed: true,
            researchAllowed: true,
            influenceAllowed: false,
        });
    });

    it('requires influence membership in addition to research membership', () => {
        const settings = {
            apd_si_v2_enabled: 'true',
            apd_si_v2_research_cohort: 'DOT1,DOT2',
            apd_si_v2_influence_cohort: 'DOT2,DOT3',
        };
        expect(evaluateRelease(settings, 'DOT1').influenceAllowed).toBe(false);
        expect(evaluateRelease(settings, 'DOT2').influenceAllowed).toBe(true);
        expect(evaluateRelease(settings, 'DOT3').sandboxAllowed).toBe(false);
    });

    it('supports an explicit wildcard without leaking cohort members in its response', () => {
        const access = evaluateRelease(
            {
                apd_si_v2_enabled: 'true',
                apd_si_v2_research_cohort: '*',
                apd_si_v2_influence_cohort: '*',
            },
            'ANY_LOGIN'
        );
        expect(access).toEqual({
            sandboxAllowed: true,
            researchAllowed: true,
            influenceAllowed: true,
            reason: 'available',
        });
        expect(JSON.stringify(access)).not.toContain('ANY_LOGIN');
    });
});
