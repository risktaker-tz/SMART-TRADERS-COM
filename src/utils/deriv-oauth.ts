import { getAppId } from '@/components/shared';

const OAUTH_STATE_KEY = 'deriv_oauth_state';
const OAUTH_CODE_VERIFIER_KEY = 'deriv_oauth_code_verifier';
const DERIV_OAUTH_APP_ID = '33o1AwXxVY6L5Bj5WDP1y';
const LEGACY_APP_ID_FALLBACK = '122642';

const base64UrlEncode = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');

const randomBase64Url = (byteLength = 32) => {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return base64UrlEncode(bytes);
};

const createCodeChallenge = async (code_verifier: string) => {
    const encoded = new TextEncoder().encode(code_verifier);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return base64UrlEncode(new Uint8Array(digest));
};

const getSafeCallbackUrl = (redirectUrl?: string | null) => {
    const fallback = `${window.location.origin}/callback`;

    if (!redirectUrl?.trim()) {
        return fallback;
    }

    try {
        const url = new URL(redirectUrl.trim(), window.location.origin);

        if (url.pathname === '/' || url.pathname === '') {
            url.pathname = '/callback';
        }

        if (url.pathname !== '/callback') {
            return fallback;
        }

        return url.toString();
    } catch {
        return fallback;
    }
};

export const getDerivRedirectUri = () => {
    const configured_redirect_url = window.localStorage.getItem('config.redirect_url')?.trim();

    return getSafeCallbackUrl(configured_redirect_url);
};

export const getStoredOauthState = () => sessionStorage.getItem(OAUTH_STATE_KEY);

export const getStoredOauthCodeVerifier = () => sessionStorage.getItem(OAUTH_CODE_VERIFIER_KEY);

export const clearStoredOauthState = () => {
    sessionStorage.removeItem(OAUTH_STATE_KEY);
    sessionStorage.removeItem(OAUTH_CODE_VERIFIER_KEY);
};

export const getLegacyAppId = () =>
    window.localStorage.getItem('config.legacy_app_id')?.trim() || LEGACY_APP_ID_FALLBACK;

export const generateDerivOAuthUrl = async () => {
    const stored_client_id = getAppId()?.trim();
    const client_id = !stored_client_id || stored_client_id === LEGACY_APP_ID_FALLBACK
        ? DERIV_OAUTH_APP_ID
        : stored_client_id;

    if (!client_id) {
        throw new Error('Deriv App ID is not available');
    }

    const code_verifier = randomBase64Url(64);
    const code_challenge = await createCodeChallenge(code_verifier);
    const state = randomBase64Url(24);
    const redirect_uri = getDerivRedirectUri();

    sessionStorage.setItem(OAUTH_STATE_KEY, state);
    sessionStorage.setItem(OAUTH_CODE_VERIFIER_KEY, code_verifier);

    const url = new URL('https://auth.deriv.com/oauth2/auth');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', client_id);
    url.searchParams.set('redirect_uri', redirect_uri);
    url.searchParams.set('scope', 'trade account_manage');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', code_challenge);
    url.searchParams.set('code_challenge_method', 'S256');

    return url.toString();
};
