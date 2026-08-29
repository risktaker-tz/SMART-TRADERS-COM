import { getSuperIntelligenceReleaseAccess } from '../release-client';
import { CLOSED_SUPER_INTELLIGENCE_RELEASE } from '../release-policy';

describe('Super Intelligence release client', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('does not call the endpoint without an authenticated login', async () => {
        const fetchMock = jest.fn();
        global.fetch = fetchMock as typeof fetch;

        await expect(getSuperIntelligenceReleaseAccess('')).resolves.toMatchObject({
            sandboxAllowed: false,
            reason: 'login_required',
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('accepts a verified research-only response and enforces dependency order', async () => {
        global.fetch = jest.fn(async () => ({
            ok: true,
            json: async () => ({
                access: {
                    sandboxAllowed: true,
                    researchAllowed: false,
                    influenceAllowed: true,
                    reason: 'available',
                },
            }),
        })) as unknown as typeof fetch;

        await expect(getSuperIntelligenceReleaseAccess('DOT1')).resolves.toEqual({
            sandboxAllowed: true,
            researchAllowed: false,
            influenceAllowed: false,
            reason: 'available',
        });
    });

    it('fails closed on network and non-success responses', async () => {
        global.fetch = jest.fn(async () => ({ ok: false })) as unknown as typeof fetch;
        await expect(getSuperIntelligenceReleaseAccess('DOT1')).resolves.toEqual(CLOSED_SUPER_INTELLIGENCE_RELEASE);

        global.fetch = jest.fn(async () => {
            throw new Error('offline');
        }) as unknown as typeof fetch;
        await expect(getSuperIntelligenceReleaseAccess('DOT1')).resolves.toEqual(CLOSED_SUPER_INTELLIGENCE_RELEASE);
    });
});
