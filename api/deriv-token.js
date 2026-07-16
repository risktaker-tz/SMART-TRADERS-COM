const TOKEN_ENDPOINT = 'https://auth.deriv.com/oauth2/token';
const { consumeRateLimit } = require('./_security');
const ALLOWED_CLIENT_IDS = new Set(['33Iv4avyjrjcCHpv0zWZi', process.env.APP_ID].filter(Boolean));
const MAX_BODY_BYTES = 16 * 1024;
const OAUTH_CODE_PATTERN = /^[A-Za-z0-9._~-]{10,2048}$/;
const PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;

/**
 * Validate that the request origin matches the deployment host.
 * This is more flexible than hardcoded domains — it accepts any
 * valid HTTPS origin that matches the Vercel deployment or custom domain.
 */
const isOriginAllowed = (requestOrigin, requestHost) => {
    if (!requestOrigin) return true; // Allow non-browser clients (curl, etc.)
    try {
        const originUrl = new URL(requestOrigin);
        if (originUrl.protocol !== 'https:' && originUrl.protocol !== 'http:') return false;
        // Allow if origin matches the Host header (works on any domain)
        if (requestHost && originUrl.hostname === requestHost.split(':')[0]) return true;
        // Allow standard Vercel preview/deployment domains
        if (originUrl.hostname.endsWith('.vercel.app')) return true;
        // Allow localhost for development
        if (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1') return true;
        return false;
    } catch {
        return false;
    }
};

const sendJson = (response, statusCode, payload) => {
    response.statusCode = statusCode;
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.end(JSON.stringify(payload));
};

module.exports = async (request, response) => {
    const requestOrigin = request.headers.origin;
    const requestHost = request.headers.host;
    const originAllowed = isOriginAllowed(requestOrigin, requestHost);

    if (requestOrigin && originAllowed) {
        response.setHeader('Access-Control-Allow-Origin', requestOrigin);
        response.setHeader('Vary', 'Origin');
    }

    if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        response.setHeader('Access-Control-Max-Age', '600');
        response.statusCode = originAllowed ? 204 : 403;
        response.end();
        return;
    }

    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
    }

    if (requestOrigin && !originAllowed) {
        sendJson(response, 403, { error: 'Unsupported request origin' });
        return;
    }

    const rate = consumeRateLimit(request, 'deriv-token', 12, 5 * 60 * 1000);
    if (!rate.allowed) {
        response.setHeader('Retry-After', String(rate.retryAfterSeconds));
        sendJson(response, 429, { error: 'Too many token exchange attempts. Please wait and try again.' });
        return;
    }

    try {
        let body = '';
        for await (const chunk of request) {
            if (body.length + chunk.length > MAX_BODY_BYTES) {
                sendJson(response, 413, { error: 'Request body too large' });
                return;
            }
            body += chunk;
        }

        let parsedBody;
        try {
            parsedBody = JSON.parse(body || '{}');
        } catch {
            sendJson(response, 400, { error: 'Invalid JSON body' });
            return;
        }

        const { code, code_verifier, redirect_uri, client_id } = parsedBody;

        if (!code || !code_verifier || !redirect_uri || !client_id) {
            sendJson(response, 400, { error: 'Missing OAuth token exchange fields' });
            return;
        }

        const normalizedClientId = String(client_id).trim();
        const normalizedCode = String(code).trim();
        const normalizedVerifier = String(code_verifier).trim();
        const normalizedRedirectUri = String(redirect_uri).trim();

        if (!ALLOWED_CLIENT_IDS.has(normalizedClientId)) {
            sendJson(response, 403, { error: 'Unsupported Deriv client_id' });
            return;
        }

        if (!OAUTH_CODE_PATTERN.test(normalizedCode)) {
            sendJson(response, 400, { error: 'Invalid OAuth code' });
            return;
        }

        if (!PKCE_VERIFIER_PATTERN.test(normalizedVerifier)) {
            sendJson(response, 400, { error: 'Invalid code_verifier' });
            return;
        }

        let parsedRedirect;
        try {
            parsedRedirect = new URL(normalizedRedirectUri);
        } catch {
            sendJson(response, 400, { error: 'Invalid redirect_uri' });
            return;
        }

        if (parsedRedirect.pathname !== '/callback') {
            sendJson(response, 403, { error: 'Unsupported redirect_uri' });
            return;
        }

        // Validate redirect_uri origin matches the deployment
        const redirectHost = requestHost ? requestHost.split(':')[0] : null;
        if (redirectHost && parsedRedirect.hostname !== redirectHost &&
            !parsedRedirect.hostname.endsWith('.vercel.app') &&
            parsedRedirect.hostname !== 'localhost' &&
            parsedRedirect.hostname !== '127.0.0.1') {
            sendJson(response, 403, { error: 'Unsupported redirect_uri' });
            return;
        }

        const form = new URLSearchParams();
        form.set('grant_type', 'authorization_code');
        form.set('client_id', normalizedClientId);
        form.set('code', normalizedCode);
        form.set('code_verifier', normalizedVerifier);
        form.set('redirect_uri', normalizedRedirectUri);

        const derivResponse = await fetch(TOKEN_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
        });

        const payload = await derivResponse.json().catch(() => ({}));

        if (!derivResponse.ok) {
            sendJson(response, derivResponse.status, {
                error: payload.error || 'Deriv token exchange failed',
            });
            return;
        }

        sendJson(response, 200, payload);
    } catch (error) {
        sendJson(response, 500, {
            error: 'Token exchange failed',
        });
    }
};
