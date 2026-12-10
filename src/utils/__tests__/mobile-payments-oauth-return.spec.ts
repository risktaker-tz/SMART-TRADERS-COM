import {
    clearMobilePaymentsOAuthReturn,
    consumeMobilePaymentsOAuthReturn,
    isMobilePaymentsReturnUrl,
    markMobilePaymentsOAuthReturn,
    MOBILE_PAYMENTS_OAUTH_RETURN_PATH,
} from '../mobile-payments-oauth-return';

beforeEach(() => {
    sessionStorage.clear();
    jest.restoreAllMocks();
});

afterEach(() => jest.restoreAllMocks());

it('reopens only the intended Mobile Payments return, not ordinary Payment Agent', () => {
    expect(isMobilePaymentsReturnUrl(new URL(MOBILE_PAYMENTS_OAUTH_RETURN_PATH, 'https://example.com'))).toBe(true);
    expect(isMobilePaymentsReturnUrl(new URL('/home#payments', 'https://example.com'))).toBe(false);
    expect(isMobilePaymentsReturnUrl(new URL('/home?payment_service=mobile#home', 'https://example.com'))).toBe(false);
    expect(consumeMobilePaymentsOAuthReturn('A')).toBe(false);
});

it('consumes the same-account marker once and does not expose tokens', () => {
    markMobilePaymentsOAuthReturn('A');
    expect(consumeMobilePaymentsOAuthReturn('B')).toBe(false);
    expect(consumeMobilePaymentsOAuthReturn('A')).toBe(true);
    expect(consumeMobilePaymentsOAuthReturn('A')).toBe(false);
});

it('expires a stale return or one superseded by another login', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(100);
    markMobilePaymentsOAuthReturn('A');
    now.mockReturnValue(5 * 60 * 1000 + 101);
    expect(consumeMobilePaymentsOAuthReturn('A')).toBe(false);
    markMobilePaymentsOAuthReturn('A');
    clearMobilePaymentsOAuthReturn();
    expect(consumeMobilePaymentsOAuthReturn('A')).toBe(false);
});
