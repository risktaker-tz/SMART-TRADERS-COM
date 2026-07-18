const DERIV_WS_URL = `wss://ws.derivws.com/websockets/v3?app_id=${process.env.APP_ID || '33Iv4avyjrjcCHpv0zWZi'}`;
const TOKEN_PATTERN = /^[A-Za-z0-9._~-]{10,4096}$/;
const rateBuckets = new Map();

const getClientAddress = request => String(
    request.headers['x-vercel-forwarded-for'] ||
    request.headers['x-forwarded-for'] ||
    request.socket?.remoteAddress ||
    'unknown'
).split(',')[0].trim().slice(0, 128);

const isOriginAllowed = (requestOrigin, requestHost) => {
    if (!requestOrigin) return true;
    try {
        const origin = new URL(requestOrigin);
        const host = String(requestHost || '').split(':')[0].toLowerCase();
        const hostname = origin.hostname.toLowerCase();
        if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(hostname))) {
            return false;
        }
        if (host && hostname === host) return true;
        return hostname.endsWith('.vercel.app') && host.endsWith('.vercel.app');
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

const prepareCors = (request, response, methods = 'POST, OPTIONS') => {
    const origin = request.headers.origin;
    const allowed = isOriginAllowed(origin, request.headers.host);
    if (origin && allowed) {
        response.setHeader('Access-Control-Allow-Origin', origin);
        response.setHeader('Vary', 'Origin');
    }
    if (request.method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', methods);
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        response.setHeader('Access-Control-Max-Age', '600');
        response.statusCode = allowed ? 204 : 403;
        response.end();
        return { handled: true, allowed };
    }
    return { handled: false, allowed };
};

const readJsonBody = async (request, maximumBytes = 16 * 1024) => {
    let body = '';
    for await (const chunk of request) {
        if (Buffer.byteLength(body) + chunk.length > maximumBytes) {
            const error = new Error('Request body too large');
            error.statusCode = 413;
            throw error;
        }
        body += chunk;
    }
    try {
        return JSON.parse(body || '{}');
    } catch {
        const error = new Error('Invalid JSON body');
        error.statusCode = 400;
        throw error;
    }
};

const getBearerToken = request => {
    const authorization = String(request.headers.authorization || '');
    const match = /^Bearer\s+(.+)$/i.exec(authorization);
    const token = match?.[1]?.trim() || '';
    return TOKEN_PATTERN.test(token) ? token : '';
};

const consumeRateLimit = (request, scope, maximum, windowMs) => {
    const now = Date.now();
    const key = `${scope}:${getClientAddress(request)}`;
    const existing = rateBuckets.get(key);
    const bucket = !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + windowMs }
        : existing;
    bucket.count += 1;
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 2000) {
        for (const [entryKey, entry] of rateBuckets) {
            if (entry.resetAt <= now) rateBuckets.delete(entryKey);
        }
    }
    return {
        allowed: bucket.count <= maximum,
        remaining: Math.max(0, maximum - bucket.count),
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
};

const openDerivSocket = () => new Promise((resolve, reject) => {
    const socket = new WebSocket(DERIV_WS_URL);
    const timer = setTimeout(() => {
        try { socket.close(); } catch { /* best effort */ }
        reject(new Error('Deriv connection timed out'));
    }, 10000);
    socket.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(socket);
    }, { once: true });
    socket.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('Deriv connection failed'));
    }, { once: true });
});

const sendDeriv = (socket, payload) => new Promise((resolve, reject) => {
    const reqId = Math.floor(Math.random() * 1e9);
    const timer = setTimeout(() => {
        socket.removeEventListener('message', handleMessage);
        reject(new Error('Deriv request timed out'));
    }, 12000);
    const handleMessage = event => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (message.req_id !== reqId) return;
        clearTimeout(timer);
        socket.removeEventListener('message', handleMessage);
        if (message.error) {
            const error = new Error(message.error.message || 'Deriv authorization failed');
            error.code = message.error.code;
            reject(error);
            return;
        }
        resolve(message);
    };
    socket.addEventListener('message', handleMessage);
    socket.send(JSON.stringify({ ...payload, req_id: reqId }));
});

const authorizeDerivToken = async token => {
    const socket = await openDerivSocket();
    try {
        const response = await sendDeriv(socket, { authorize: token });
        const authorize = response.authorize || {};
        const loginid = String(authorize.loginid || '').trim().toUpperCase();
        if (!loginid) throw new Error('Deriv account authorization failed');
        return { ...authorize, loginid };
    } finally {
        try { socket.close(); } catch { /* best effort */ }
    }
};

module.exports = {
    authorizeDerivToken,
    consumeRateLimit,
    getBearerToken,
    isOriginAllowed,
    prepareCors,
    readJsonBody,
    sendJson,
};

