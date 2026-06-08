const TOKEN_ENDPOINT = 'https://auth.deriv.com/oauth2/token';
const ALLOWED_CLIENT_IDS = new Set(['33o1AwXxVY6L5Bj5WDP1y', '122642']);
const ALLOWED_REDIRECT_ORIGINS = new Set(['https://dsmarttraders.site', 'https://www.dsmarttraders.site']);
const ALLOWED_REQUEST_ORIGINS = new Set(['https://dsmarttraders.site', 'https://www.dsmarttraders.site']);
const MAX_BODY_BYTES = 16 * 1024;

const sendJson = (response, statusCode, payload) => {
    response.statusCode = statusCode;
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.end(JSON.stringify(payload));
};

module.exports = async (request, response) => {
    const requestOrigin = request.headers.origin;
    if (requestOrigin && ALLOWED_REQUEST_ORIGINS.has(requestOrigin)) {
        response.setHeader('Access-Control-Allow-Origin', requestOrigin);
        response.setHeader('Vary', 'Origin');
    }

    if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        response.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        response.setHeader('Access-Control-Max-Age', '600');
        response.statusCode = ALLOWED_REQUEST_ORIGINS.has(requestOrigin) ? 204 : 403;
        response.end();
        return;
    }

    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendJson(response, 405, { error: 'Method not allowed' });
        return;
    }

    if (requestOrigin && !ALLOWED_REQUEST_ORIGINS.has(requestOrigin)) {
        sendJson(response, 403, { error: 'Unsupported request origin' });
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

        if (!ALLOWED_CLIENT_IDS.has(String(client_id))) {
            sendJson(response, 403, { error: 'Unsupported Deriv client_id' });
            return;
        }

        if (typeof code_verifier !== 'string' || code_verifier.length < 43 || code_verifier.length > 128) {
            sendJson(response, 400, { error: 'Invalid code_verifier' });
            return;
        }

        let parsedRedirect;
        try {
            parsedRedirect = new URL(redirect_uri);
        } catch {
            sendJson(response, 400, { error: 'Invalid redirect_uri' });
            return;
        }

        if (
            parsedRedirect.pathname !== '/callback' ||
            !ALLOWED_REDIRECT_ORIGINS.has(parsedRedirect.origin)
        ) {
            sendJson(response, 403, { error: 'Unsupported redirect_uri' });
            return;
        }

        const form = new URLSearchParams();
        form.set('grant_type', 'authorization_code');
        form.set('client_id', client_id);
        form.set('code', code);
        form.set('code_verifier', code_verifier);
        form.set('redirect_uri', redirect_uri);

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
