export const APD_SI_RELEASE_SETTING_KEYS = [
    'apd_si_v2_enabled',
    'apd_si_v2_research_cohort',
    'apd_si_v2_influence_cohort',
] as const;

export type APDSuperIntelligenceReleaseSettingKey = (typeof APD_SI_RELEASE_SETTING_KEYS)[number];

export interface SuperIntelligenceReleaseAccess {
    sandboxAllowed: boolean;
    researchAllowed: boolean;
    influenceAllowed: boolean;
    reason: 'available' | 'feature_disabled' | 'login_required' | 'outside_research_cohort';
}

export const CLOSED_SUPER_INTELLIGENCE_RELEASE: Readonly<SuperIntelligenceReleaseAccess> = Object.freeze({
    sandboxAllowed: false,
    researchAllowed: false,
    influenceAllowed: false,
    reason: 'feature_disabled',
});

export const UNRESTRICTED_SUPER_INTELLIGENCE_RELEASE: Readonly<SuperIntelligenceReleaseAccess> = Object.freeze({
    sandboxAllowed: true,
    researchAllowed: true,
    influenceAllowed: true,
    reason: 'available',
});

export const normalizeSuperIntelligenceReleaseAccess = (
    access: SuperIntelligenceReleaseAccess
): SuperIntelligenceReleaseAccess => {
    const sandboxAllowed = Boolean(access.sandboxAllowed);
    const researchAllowed = sandboxAllowed && Boolean(access.researchAllowed);
    return {
        sandboxAllowed,
        researchAllowed,
        influenceAllowed: researchAllowed && Boolean(access.influenceAllowed),
        reason: sandboxAllowed ? 'available' : access.reason,
    };
};
