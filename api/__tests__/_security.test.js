const { authorizeDerivToken } = require('../_security');

describe('authorizeDerivToken', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
        global.fetch = originalFetch;
        jest.restoreAllMocks();
    });

    it('validates a new Deriv OAuth token through the Options accounts API', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                data: [{ account_id: 'DOT900001', account_type: 'demo', currency: 'USD' }],
            }),
        });

        await expect(authorizeDerivToken('valid-oauth-token')).resolves.toMatchObject({
            loginid: 'DOT900001',
            account_type: 'demo',
            currency: 'USD',
        });
        expect(global.fetch).toHaveBeenCalledWith(
            'https://api.derivws.com/trading/v1/options/accounts',
            expect.objectContaining({
                method: 'GET',
                headers: expect.objectContaining({
                    Authorization: 'Bearer valid-oauth-token',
                    'Deriv-App-ID': expect.any(String),
                }),
            })
        );
    });

    it('preserves authentication failures as client errors', async () => {
        global.fetch = jest.fn().mockResolvedValue({
            ok: false,
            status: 401,
            json: async () => ({ errors: [{ code: 'Unauthorized', message: 'Invalid token' }] }),
        });

        await expect(authorizeDerivToken('expired-oauth-token')).rejects.toMatchObject({
            code: 'Unauthorized',
            statusCode: 401,
        });
    });
});
