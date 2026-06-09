export const DERIV_REST_BASE_URL = process.env.DERIV_REST_BASE_URL || 'https://api.derivws.com';

export const DERIV_PUBLIC_WS_URL =
    process.env.DERIV_PUBLIC_WS_URL || 'wss://api.derivws.com/trading/v1/options/ws/public';

export const USE_DERIV_V1_API = process.env.USE_DERIV_V1_API !== 'false';

export const getDerivAppId = () => {
    const stored_app_id = window.localStorage.getItem('config.app_id');
    return stored_app_id || process.env.APP_ID || '';
};

export const getDerivLegacyAppId = () => {
    const stored_legacy_app_id = window.localStorage.getItem('config.legacy_app_id');
    return stored_legacy_app_id || process.env.LEGACY_APP_ID || '122642';
};

export const getDerivAppIds = () => {
    const app_ids = [getDerivAppId(), getDerivLegacyAppId()].filter(Boolean);
    return [...new Set(app_ids)];
};

export const getDerivLegacyWebSocketAppIds = () => {
    const app_ids = [getDerivLegacyAppId(), getDerivAppId()].filter(app_id => /^\d+$/.test(`${app_id || ''}`));
    return [...new Set(app_ids)];
};
