import {
    CLOSED_SUPER_INTELLIGENCE_RELEASE,
    normalizeSuperIntelligenceReleaseAccess,
    type SuperIntelligenceReleaseAccess,
} from './release-policy';

export const getSuperIntelligenceReleaseAccess = async (loginId: string): Promise<SuperIntelligenceReleaseAccess> => {
    if (!String(loginId || '').trim()) {
        return { ...CLOSED_SUPER_INTELLIGENCE_RELEASE, reason: 'login_required' };
    }

    try {
        const response = await fetch(`/api/apd-si-release?login_id=${encodeURIComponent(loginId)}`, {
            headers: { Accept: 'application/json' },
        });
        if (!response.ok) return { ...CLOSED_SUPER_INTELLIGENCE_RELEASE };

        const payload = (await response.json()) as { access?: Partial<SuperIntelligenceReleaseAccess> };
        if (!payload.access) return { ...CLOSED_SUPER_INTELLIGENCE_RELEASE };
        return normalizeSuperIntelligenceReleaseAccess({
            sandboxAllowed: payload.access.sandboxAllowed === true,
            researchAllowed: payload.access.researchAllowed === true,
            influenceAllowed: payload.access.influenceAllowed === true,
            reason:
                payload.access.reason === 'login_required' ||
                payload.access.reason === 'outside_research_cohort' ||
                payload.access.reason === 'available'
                    ? payload.access.reason
                    : 'feature_disabled',
        });
    } catch {
        return { ...CLOSED_SUPER_INTELLIGENCE_RELEASE };
    }
};
