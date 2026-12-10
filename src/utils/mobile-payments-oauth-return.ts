// A return URL selects the view; only a completed OAuth callback can mark a
// fresh, one-time renewal for the active account in the same browser tab.
export const MOBILE_PAYMENTS_OAUTH_RETURN_PATH = '/home?payment_service=mobile#payments';

const RETURN_KEY = 'mobile_payments_oauth_return';
const MAX_AGE_MS = 5 * 60 * 1000;

export const isMobilePaymentsReturnUrl = ({ search, hash }: Pick<Location, 'search' | 'hash'>) =>
    hash === '#payments' && new URLSearchParams(search).get('payment_service') === 'mobile';

export const clearMobilePaymentsOAuthReturn = () => {
    try {
        window.sessionStorage.removeItem(RETURN_KEY);
    } catch {
        // A blocked store must not prevent ordinary sign-in.
    }
};

export const markMobilePaymentsOAuthReturn = (loginid: string) => {
    try {
        if (loginid) window.sessionStorage.setItem(RETURN_KEY, JSON.stringify({ loginid, at: Date.now() }));
    } catch {
        // With storage blocked, the user can still open Mobile Payments.
    }
};

export const consumeMobilePaymentsOAuthReturn = (loginid: string) => {
    try {
        const raw = window.sessionStorage.getItem(RETURN_KEY);
        if (!raw) return false;
        const saved = JSON.parse(raw);
        const age = Date.now() - saved.at;
        if (!Number.isFinite(age) || age < 0 || age > MAX_AGE_MS) {
            clearMobilePaymentsOAuthReturn();
            return false;
        }
        if (saved.loginid !== loginid) return false;
        window.sessionStorage.removeItem(RETURN_KEY);
        return true;
    } catch {
        return false;
    }
};
