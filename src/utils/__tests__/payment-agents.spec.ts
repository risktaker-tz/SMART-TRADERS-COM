import {
    fetchPaymentAgentDetails,
    fetchPaymentAgents,
    getActivePaymentAccount,
    PaymentAgentApiError,
    paymentAgentRequest,
    submitPaymentAgentWithdrawal,
    validatePaymentAmount,
} from '../payment-agents';

const account = {
    country: 'tz',
    currency: 'USD',
    isVirtual: false,
    loginid: 'CR12345',
    token: 'payment-token',
};

const jsonResponse = (data: unknown, ok = true, status = 200) =>
    Promise.resolve({
        json: async () => data,
        ok,
        status,
    } as Response);

describe('payment agent integration', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        global.fetch = jest.fn();
    });

    afterAll(() => {
        global.fetch = originalFetch;
    });

    it('uses the active account token, currency, and country', () => {
        localStorage.setItem('active_loginid', 'CR12345');
        localStorage.setItem('accountsList', JSON.stringify({ CR12345: 'account-token' }));
        localStorage.setItem(
            'client.accounts',
            JSON.stringify([{ loginid: 'CR12345', currency: 'usd', country: 'TZ', is_virtual: 0 }])
        );

        expect(getActivePaymentAccount()).toEqual({
            country: 'tz',
            currency: 'USD',
            isVirtual: false,
            loginid: 'CR12345',
            token: 'account-token',
        });
    });

    it('always queries the account country without relying on aggregate statistics', async () => {
        (global.fetch as jest.Mock).mockReturnValue(
            jsonResponse({
                data: [
                    {
                        id: 7,
                        is_listed: true,
                        name: 'Tanzania Agent',
                        countries: ['tz'],
                        information: 'Mobile money',
                        withdrawal_minimum: '10.00',
                        withdrawal_maximum: '2000.00',
                    },
                ],
            })
        );

        const agents = await fetchPaymentAgents(account);

        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect((global.fetch as jest.Mock).mock.calls[0][0]).toContain(
            '/payment-agents/v1/agents?currency=USD&country=tz&per_page=100'
        );
        expect(agents[0]).toMatchObject({
            id: 7,
            information: 'Mobile money',
            withdrawal_maximum: '2000.00',
            withdrawal_minimum: '10.00',
        });
    });

    it('loads the complete currency directory when newer sessions do not expose account country', async () => {
        (global.fetch as jest.Mock).mockReturnValue(jsonResponse({ data: [] }));

        await fetchPaymentAgents({ ...account, country: '' });

        expect((global.fetch as jest.Mock).mock.calls[0][0]).toContain(
            '/payment-agents/v1/agents?currency=USD&per_page=100'
        );
        expect((global.fetch as jest.Mock).mock.calls[0][0]).not.toContain('country=');
    });

    it('normalizes currency-specific details from the official response shape', async () => {
        (global.fetch as jest.Mock).mockReturnValue(
            jsonResponse({
                data: {
                    id: 42,
                    information: 'Local transfers',
                    urls: [],
                    currencies: [
                        {
                            currency: 'USD',
                            deposit_commission: 1,
                            withdrawal_commission: 2,
                            withdrawal_minimum: '5.00',
                            withdrawal_maximum: '500.00',
                        },
                    ],
                },
            })
        );

        await expect(fetchPaymentAgentDetails(42, account.token, account.currency)).resolves.toMatchObject({
            deposit_commission: 1,
            withdrawal_commission: 2,
            withdrawal_maximum: '500.00',
            withdrawal_minimum: '5.00',
        });
    });

    it('shows the official nested API error message', async () => {
        (global.fetch as jest.Mock).mockReturnValue(
            jsonResponse(
                {
                    errors: [{ code: 'ClientCountryUnsupported', detail: { message: 'Country is unsupported' } }],
                },
                false,
                400
            )
        );

        await expect(paymentAgentRequest('/payment-agents/v1/agents')).rejects.toEqual(
            expect.objectContaining<Partial<PaymentAgentApiError>>({
                code: 'ClientCountryUnsupported',
                message: 'Country is unsupported',
                status: 400,
            })
        );
    });

    it('validates official withdrawal bounds and sends the verified withdrawal only', async () => {
        const agent = { id: 7, withdrawal_minimum: '10.00', withdrawal_maximum: '2000.00' };
        expect(validatePaymentAmount('9.99', agent)).toBe('Minimum amount for this agent is 10.');
        expect(validatePaymentAmount('2000.01', agent)).toBe('Maximum amount for this agent is 2000.');
        expect(validatePaymentAmount('50', agent)).toBe('');

        (global.fetch as jest.Mock).mockReturnValue(
            jsonResponse({ data: { status: 'pending', transaction_id: null } })
        );
        const result = await submitPaymentAgentWithdrawal(account, 7, '50.00', '123456', 'Payment agent withdrawal');
        const request = (global.fetch as jest.Mock).mock.calls[0];
        const body = JSON.parse(request[1].body);

        expect(request[0]).toContain('/payment-agents/v1/withdraw');
        expect(body.data).toMatchObject({
            agent_id: 7,
            amount: '50.00',
            currency: 'USD',
            verification_code: '123456',
        });
        expect(result.request_id).toMatch(/^pa_withdraw_CR12345_/);
    });
});
