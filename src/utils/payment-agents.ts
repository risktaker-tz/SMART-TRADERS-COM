import { DERIV_REST_BASE_URL, getDerivAppId } from '@/external/bot-skeleton/services/api/deriv-api-config';

type TStorageAccount = {
    balance?: number | string;
    country?: string;
    currency?: string;
    is_virtual?: boolean | number;
    loginid?: string;
};

export type TPaymentAccount = {
    country: string;
    currency: string;
    isVirtual: boolean;
    loginid: string;
    token: string;
};

export type TPaymentAgent = {
    address?: string;
    currencies?: string[];
    email?: string;
    further_information?: string;
    id: string | number;
    is_listed?: boolean;
    max_withdrawal?: number | string;
    min_withdrawal?: number | string;
    name?: string;
    payment_methods?: string[];
    phone_numbers?: string[];
    summary?: string;
    supported_banks?: string[];
    urls?: string[];
};

export type TPaymentAgentStatistics = {
    available_countries?: Record<string, string | number> | string[];
    available_currencies?: Record<string, string | number> | string[];
    countries?: Record<string, string | number>;
    currencies?: Record<string, string | number>;
};

export type TPaymentAgentClientSettings = {
    show_real_name?: boolean;
};

type TPaymentRequestOptions = {
    body?: unknown;
    method?: 'GET' | 'PATCH' | 'POST';
    token?: string;
};

export class PaymentAgentApiError extends Error {
    code?: string;
    status: number;

    constructor(message: string, status: number, code?: string) {
        super(message);
        this.name = 'PaymentAgentApiError';
        this.status = status;
        this.code = code;
    }
}

const parseJson = <T>(value: string | null, fallback: T): T => {
    if (!value) return fallback;
    try {
        return JSON.parse(value) as T;
    } catch {
        return fallback;
    }
};

const normalizeAccounts = (raw: unknown): TStorageAccount[] => {
    if (Array.isArray(raw)) return raw as TStorageAccount[];
    if (raw && typeof raw === 'object') return Object.values(raw as Record<string, TStorageAccount>);
    return [];
};

const getTokenForLoginid = (loginid: string) => {
    const tokenSources = [
        localStorage.getItem('tokenList'),
        localStorage.getItem('accountsList'),
        sessionStorage.getItem('account_token_map'),
    ];

    for (const source of tokenSources) {
        const tokenList = parseJson<Record<string, string> | { loginid?: string; token?: string }[]>(source, {});

        if (Array.isArray(tokenList)) {
            const token = tokenList.find(item => item.loginid === loginid)?.token;
            if (token) return token;
            continue;
        }

        if (tokenList[loginid]) return tokenList[loginid];
    }

    return localStorage.getItem('authToken') || localStorage.getItem('session_token') || localStorage.getItem('callback_token') || '';
};

export const getActivePaymentAccount = (): TPaymentAccount | null => {
    const loginid = localStorage.getItem('active_loginid') || sessionStorage.getItem('active_loginid') || '';
    if (!loginid) return null;

    const token = getTokenForLoginid(loginid);
    const accountSources = [
        localStorage.getItem('client.accounts'),
        localStorage.getItem('client_account_details'),
        localStorage.getItem('clientAccounts'),
    ];
    const accounts = accountSources.flatMap(source => normalizeAccounts(parseJson<unknown>(source, null)));
    const account = accounts.find(item => item?.loginid === loginid);
    const currency = account?.currency || localStorage.getItem('currency') || 'USD';
    const rawCountry = account?.country || localStorage.getItem('client.country') || '';
    const country = rawCountry && !['undefined', 'null'].includes(`${rawCountry}`.toLowerCase()) ? rawCountry : '';
    const isVirtual = loginid.toUpperCase().startsWith('VR') || account?.is_virtual === 1 || account?.is_virtual === true;

    return {
        country: country.toLowerCase(),
        currency: currency.toUpperCase(),
        isVirtual,
        loginid,
        token,
    };
};

const getHeaders = (token?: string) => {
    const appId = getDerivAppId();
    const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
    };

    if (appId) headers['Deriv-App-ID'] = appId;
    if (token) headers.Authorization = `Bearer ${token}`;

    return headers;
};

const unwrapResponseData = <T>(response: unknown): T => {
    if (response && typeof response === 'object' && 'data' in response) {
        return (response as { data: T }).data;
    }

    return response as T;
};

export const paymentAgentRequest = async <T>(path: string, options: TPaymentRequestOptions = {}) => {
    const url = `${DERIV_REST_BASE_URL}${path}`;
    const response = await fetch(url, {
        method: options.method || 'GET',
        headers: getHeaders(options.token),
        body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
        const apiError = payload?.error || payload?.errors?.[0] || payload;
        const message = apiError?.message || apiError?.detail || 'Payment agent request failed. Please try again.';
        throw new PaymentAgentApiError(message, response.status, apiError?.code);
    }

    return unwrapResponseData<T>(payload);
};

const toSearchParams = (params: Record<string, string>) => {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
        if (value) searchParams.set(key, value);
    });
    return searchParams.toString();
};

const normalizeAgentList = (data: TPaymentAgent[] | { agents?: TPaymentAgent[] }) =>
    Array.isArray(data) ? data : data.agents || [];

const sortPaymentAgents = (agents: TPaymentAgent[]) =>
    [...agents].sort((first, second) => {
        if (first.is_listed !== second.is_listed) return first.is_listed ? -1 : 1;
        return `${first.name || first.summary || first.id}`.localeCompare(`${second.name || second.summary || second.id}`);
    });

const normalizeStatisticsValues = (value?: Record<string, string | number> | string[]) => {
    if (!value) return [];
    if (Array.isArray(value)) return value.map(item => `${item}`.toLowerCase());
    return Object.keys(value).map(item => item.toLowerCase());
};

const hasStatisticsValue = (values: string[], value: string) => !values.length || values.includes(value.toLowerCase());

const fetchAgentsForQuery = async (account: TPaymentAccount, country = '') => {
    const query = toSearchParams({ currency: account.currency, country, per_page: '100' });
    const data = await paymentAgentRequest<TPaymentAgent[] | { agents?: TPaymentAgent[] }>(
        `/payment-agents/v1/agents${query ? `?${query}` : ''}`,
        { token: account.token }
    );

    return normalizeAgentList(data);
};

export const fetchPaymentAgents = async (account: TPaymentAccount, statistics?: TPaymentAgentStatistics | null) => {
    const availableCountries = normalizeStatisticsValues(statistics?.available_countries || statistics?.countries);
    const availableCurrencies = normalizeStatisticsValues(statistics?.available_currencies || statistics?.currencies);
    const canQueryCurrency = hasStatisticsValue(availableCurrencies, account.currency);
    const canQueryCountry = Boolean(account.country) && hasStatisticsValue(availableCountries, account.country);
    const primaryAgents = canQueryCurrency && canQueryCountry ? await fetchAgentsForQuery(account, account.country) : [];
    const settledCurrencyAgents = canQueryCurrency ? await Promise.allSettled([fetchAgentsForQuery(account)]) : [];
    const agentsById = new Map<string, TPaymentAgent>();

    [primaryAgents, ...settledCurrencyAgents.map(result => (result.status === 'fulfilled' ? result.value : []))].forEach(agentList => {
        agentList.forEach(agent => {
            agentsById.set(`${agent.id}`, agent);
        });
    });

    return sortPaymentAgents(Array.from(agentsById.values()));
};

export const fetchPaymentAgentStatistics = async (token?: string) =>
    paymentAgentRequest<TPaymentAgentStatistics>('/payment-agents/v1/agent-statistics', { token });

export const fetchPaymentAgentClientSettings = async (token: string) =>
    paymentAgentRequest<TPaymentAgentClientSettings>('/payment-agents/v1/clients/me', { token });

export const fetchPaymentAgentDetails = async (agentId: string | number, token?: string) =>
    paymentAgentRequest<TPaymentAgent>(`/payment-agents/v1/agents/${agentId}`, { token });

export const requestWithdrawalVerificationCode = async (
    account: TPaymentAccount,
    agentId: string | number,
    amount: string
) =>
    paymentAgentRequest<{ status?: string }>('/payment-agents/v1/withdraw/verification_code', {
        method: 'POST',
        token: account.token,
        body: {
            data: {
                agent_id: Number(agentId),
                amount,
                currency: account.currency,
            },
        },
    });

export const submitPaymentAgentWithdrawal = async (
    account: TPaymentAccount,
    agentId: string | number,
    amount: string,
    verificationCode: string,
    notes: string
) => {
    const requestId = `pa_withdraw_${account.loginid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const response = await paymentAgentRequest<{ request_id?: string; status?: string; transaction_id?: string }>(
        '/payment-agents/v1/withdraw',
        {
            method: 'POST',
            token: account.token,
            body: {
                data: {
                    agent_id: Number(agentId),
                    amount,
                    currency: account.currency,
                    verification_code: verificationCode,
                    request_id: requestId,
                    notes: notes || 'Payment agent withdrawal',
                },
            },
        }
    );

    return { ...response, request_id: response.request_id || requestId };
};

export const fetchWithdrawalStatus = async (account: TPaymentAccount, requestId: string) =>
    paymentAgentRequest<{ status?: string; transaction_id?: string }>(`/payment-agents/v1/withdraw/${requestId}`, {
        token: account.token,
    });

export const submitPaymentAgentTransfer = async (
    account: TPaymentAccount,
    toNickname: string,
    amount: string,
    notes: string
) => {
    const requestId = `pa_transfer_${account.loginid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const response = await paymentAgentRequest<{ request_id?: string; status?: string; transaction_id?: string }>(
        '/payment-agents/v1/transfer',
        {
            method: 'POST',
            token: account.token,
            body: {
                data: {
                    to_nickname: toNickname.trim(),
                    amount,
                    currency: account.currency,
                    notes: notes || 'Payment agent deposit',
                    request_id: requestId,
                },
            },
        }
    );

    return { ...response, request_id: response.request_id || requestId };
};

export const getAgentAmountBounds = (agent?: TPaymentAgent | null) => {
    const min = Number(agent?.min_withdrawal || 0);
    const max = Number(agent?.max_withdrawal || 0);

    return {
        max: Number.isFinite(max) && max > 0 ? max : null,
        min: Number.isFinite(min) && min > 0 ? min : null,
    };
};

export const validatePaymentAmount = (amount: string, agent?: TPaymentAgent | null) => {
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return 'Enter a valid amount.';

    const { min, max } = getAgentAmountBounds(agent);
    if (min !== null && parsedAmount < min) return `Minimum amount for this agent is ${min}.`;
    if (max !== null && parsedAmount > max) return `Maximum amount for this agent is ${max}.`;

    return '';
};
