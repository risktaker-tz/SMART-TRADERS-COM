import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Payments from '../payments';

jest.mock('@/hooks/useStore', () => ({
    useStore: () => ({
        client: {
            loginid: 'CR123',
            currency: 'USD',
        },
    }),
}));

jest.mock('@/components/bot-notification/bot-notification', () => ({
    botNotification: jest.fn(),
}));

jest.mock('@/utils/deriv-oauth', () => ({
    generateDerivOAuthUrl: jest.fn(async () => 'https://auth.deriv.com/oauth2/auth?test=1'),
    getOAuthScopes: () => 'trade payment',
    setStoredOauthReturnPath: jest.fn(),
}));

jest.mock('@/utils/payment-agents', () => ({
    PaymentAgentApiError: class PaymentAgentApiError extends Error {},
    createPaymentAgentWithdrawalRequestId: () => 'pa_withdraw_test',
    fetchPaymentAccountNickname: () => Promise.resolve('Test Nickname'),
    fetchPaymentAgentClientSettings: () => Promise.resolve({ deposit_enabled: true, withdraw_enabled: true }),
    fetchPaymentAgentDetails: () => Promise.resolve(null),
    fetchPaymentAgentStatistics: () => Promise.resolve({}),
    fetchPaymentAgents: () =>
        Promise.resolve([
            {
                id: 7,
                name: 'Test Agent',
                is_listed: true,
                payment_methods: ['M-Pesa'],
            },
        ]),
    fetchWithdrawalStatus: () => Promise.resolve({ status: 'pending' }),
    getActivePaymentAccount: () => ({
        country: 'ke',
        currency: 'USD',
        isVirtual: false,
        loginid: 'CR123',
        token: 'token-1',
    }),
    getAgentAmountBounds: () => ({ max: 500, min: 10 }),
    isPaymentAgentWithdrawalFinal: () => false,
    normalizePaymentAgentWithdrawalStatus: (status?: string) => status?.trim().toLowerCase() || 'pending',
    requestWithdrawalVerificationCode: () => Promise.resolve({}),
    submitPaymentAgentWithdrawal: () => Promise.resolve({ status: 'pending' }),
    validatePaymentAmount: () => '',
}));

// The D-Cash panel is covered by its own specs; here it is stubbed so the
// service switch wiring is what is actually under test.
jest.mock('../dcash-panel', () => ({
    __esModule: true,
    default: () => <div data-testid='dcash-panel'>Mobile Services D-Cash</div>,
}));

describe('<Payments /> service switch', () => {
    it('offers the Payment Agent and Mobile Services options with Payment Agent as default', async () => {
        render(<Payments />);

        const paymentAgentOption = screen.getByTestId('service-option-payment-agent');
        const mobileServicesOption = screen.getByTestId('service-option-mobile-services');

        expect(paymentAgentOption).toHaveAttribute('aria-checked', 'true');
        expect(mobileServicesOption).toHaveAttribute('aria-checked', 'false');

        // The existing Payment Agent flow renders unchanged by default...
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Payment Agents' })).toBeInTheDocument());
        // ...and the D-Cash panel is not mounted.
        expect(screen.queryByTestId('dcash-panel')).not.toBeInTheDocument();
    });

    it('reveals the D-Cash flow only while Mobile Services is selected', async () => {
        render(<Payments />);
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Payment Agents' })).toBeInTheDocument());

        await userEvent.click(screen.getByTestId('service-option-mobile-services'));

        expect(screen.getByTestId('dcash-panel')).toBeInTheDocument();
        expect(screen.getByTestId('service-option-mobile-services')).toHaveAttribute('aria-checked', 'true');
        expect(screen.queryByRole('heading', { name: 'Payment Agents' })).not.toBeInTheDocument();

        await userEvent.click(screen.getByTestId('service-option-payment-agent'));

        expect(screen.queryByTestId('dcash-panel')).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Payment Agents' })).toBeInTheDocument();
        expect(screen.getByTestId('service-option-payment-agent')).toHaveAttribute('aria-checked', 'true');
    });

    it('keeps the shared page hero above the service switch', () => {
        render(<Payments />);

        expect(screen.getByText('Deposit and Withdraw')).toBeInTheDocument();
        expect(screen.getByTestId('payments-service-switch')).toBeInTheDocument();
    });
});
