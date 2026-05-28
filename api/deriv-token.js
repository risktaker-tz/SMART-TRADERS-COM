const TOKEN_ENDPOINT = 'https://auth.deriv.com/oauth2/token';
const ALLOWED_CLIENT_IDS = new Set(['33o1AwXxVY6L5Bj5WDP1y', '122642']);
const ALLOWED_REDIRECT_ORIGINS = new Set(['https://dsmarttraders.site']);
const MAX_BODY_BYTES = 16 * 1024;

const sendJson = (response, statusCode, payload) => {
    response.statusCode = statusCode;
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.end(JSON.stringify(payload));
};

module.exports = async (request, response) => {
    if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        sendJson(response, 405, { error: 'Method not allowed' });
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

        const { code, code_verifier, redirect_uri, client_id } = JSON.parse(body || '{}');

        if (!code || !code_verifier || !redirect_uri || !client_id) {
            sendJson(response, 400, { error: 'Missing OAuth token exchange fields' });
            return;
        }

        if (!ALLOWED_CLIENT_IDS.has(String(client_id))) {
            sendJson(response, 403, { error: 'Unsupported Deriv client_id' });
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
                error_description: payload.error_description || payload.message,
            });
            return;
        }

        sendJson(response, 200, payload);
    } catch (error) {
        sendJson(response, 500, {
            error: 'Token exchange failed',
            error_description: error instanceof Error ? error.message : 'Unknown error',
        });
    }
};
