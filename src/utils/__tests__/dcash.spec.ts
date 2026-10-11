import {
    createDcashIdempotencyKey,
    DcashApiError,
    dcashRequest,
    getDcashEstimatedLocal,
    getDcashEstimatedUsd,
    getDcashTransactionAmountLabel,
    getDcashTransactionType,
    isDcashDepositUnavailable,
    isDcashReconnectCode,
    isDcashTransactionTerminal,
    isUsdAmount,
    isWholeAmount,
    loadDcashPendingTransactions,
    normalizeDcashPhoneNumber,
    parseDcashSseBuffer,
    saveDcashPendingTransactions,
    TDCashCorridor,
    TDCashTransaction,
    upsertDcashPendingTransaction,
    validateDcashDepositAmount,
    validateDcashOtp,
    validateDcashPhoneNumber,
    validateDcashWithdrawAmount,
    validateDcashWithdrawCode,
} from '../dcash';

const keCorridor: TDCashCorridor = {
    country: 'KE',
    name: 'Kenya',
    currency: 'KES',
    dialingCode: '254',
    nationalNumberLength: 9,
    requiresOperator: false,
};

const ugCorridor: TDCashCorridor = {
    country: 'UG',
    name: 'Uganda',
    currency: 'UGX',
    dialingCode: '256',
    nationalNumberLength: 9,
    requiresOperator: true,
    operators: [{ code: 'mtn', name: 'MTN' }],
};

describe('whole-unit and USD amount validation', () => {
    it('rejects decimals, zero and junk for local rails', () => {
        expect(isWholeAmount('1000')).toBe(true);
        expect(isWholeAmount('1000.5')).toBe(false);
        expect(isWholeAmount('0')).toBe(false);
        expect(isWholeAmount('1e3')).toBe(false);
        expect(isWholeAmount('abc')).toBe(false);
    });

    it('enforces the corridor deposit limits without inventing any', () => {
        const rates = { currency: 'KES', minDeposit: 100, maxDeposit: 150000 };
        expect(validateDcashDepositAmount('99', rates)).toContain('minimum');
        expect(validateDcashDepositAmount('150001', rates)).toContain('maximum');
        expect(validateDcashDepositAmount('1000', rates)).toBe('');
        expect(validateDcashDepositAmount('1000.5', rates)).toContain('whole');
    });

    it('accepts two-decimal USD and rejects more', () => {
        expect(isUsdAmount('10')).toBe(true);
        expect(isUsdAmount('10.5')).toBe(true);
        expect(isUsdAmount('10.50')).toBe(true);
        expect(isUsdAmount('10.505')).toBe(false);
    });

    it('validates withdrawals against limits and the main wallet balance', () => {
        const rates = { currency: 'KES', minWithdrawUsd: 5, maxWithdrawUsd: 500 };
        expect(validateDcashWithdrawAmount('4', rates, 100)).toContain('minimum');
        expect(validateDcashWithdrawAmount('501', rates, 1000)).toContain('maximum');
        expect(validateDcashWithdrawAmount('100', rates, 50)).toContain('main wallet balance');
        expect(validateDcashWithdrawAmount('10.25', rates, 50)).toBe('');
        expect(validateDcashWithdrawAmount('abc', rates, 50)).toContain('USD amount');
    });

    it('marks deposits unavailable when the corridor ceiling closes', () => {
        expect(isDcashDepositUnavailable({ currency: 'KES', minDeposit: 100, maxDeposit: 0 })).toBe(true);
        expect(isDcashDepositUnavailable({ currency: 'KES', minDeposit: 500, maxDeposit: 100 })).toBe(true);
        expect(isDcashDepositUnavailable({ currency: 'KES', minDeposit: 100, maxDeposit: 150000 })).toBe(false);
    });
});

describe('phone handling', () => {
    it('normalizes Kenyan local, national and country-code forms', () => {
        expect(normalizeDcashPhoneNumber('0712345678', keCorridor)).toEqual({
            dialingCode: '254',
            national: '712345678',
        });
        expect(normalizeDcashPhoneNumber('254712345678', keCorridor)).toEqual({
            dialingCode: '254',
            national: '712345678',
        });
        expect(normalizeDcashPhoneNumber('+254 712 345 678', keCorridor)).toEqual({
            dialingCode: '254',
            national: '712345678',
        });
    });

    it('keeps non-Kenyan national digits after their dialing code', () => {
        expect(normalizeDcashPhoneNumber('256772123456', ugCorridor)).toEqual({
            dialingCode: '256',
            national: '772123456',
        });
    });

    it('strips the local trunk 0 for every market, not only Kenya', () => {
        const tzCorridor: TDCashCorridor = {
            country: 'TZ',
            name: 'Tanzania',
            currency: 'TZS',
            dialingCode: '255',
            nationalNumberLength: 9,
        };
        expect(normalizeDcashPhoneNumber('0712345678', tzCorridor)).toEqual({
            dialingCode: '255',
            national: '712345678',
        });
        expect(normalizeDcashPhoneNumber('0772123456', ugCorridor)).toEqual({
            dialingCode: '256',
            national: '772123456',
        });
        // International form still wins over the trunk-0 branch.
        expect(normalizeDcashPhoneNumber('255712345678', tzCorridor)).toEqual({
            dialingCode: '255',
            national: '712345678',
        });
        expect(validateDcashPhoneNumber('0712345678', tzCorridor)).toBe('');
    });

    it('rejects numbers that do not match the corridor length', () => {
        expect(validateDcashPhoneNumber('07123456', keCorridor)).toContain('9-digit');
        expect(validateDcashPhoneNumber('0712345678', keCorridor)).toBe('');
        expect(validateDcashPhoneNumber('0712345678', null)).toBeTruthy();
    });
});

describe('verification code validation', () => {
    it('accepts the Deriv 6-digit withdrawal code only', () => {
        expect(validateDcashWithdrawCode('012345')).toBe('');
        expect(validateDcashWithdrawCode('01234')).toBeTruthy();
        expect(validateDcashWithdrawCode('01234a')).toBeTruthy();
    });

    it('accepts HoneyCoin OTP codes of 3-12 letters or digits', () => {
        expect(validateDcashOtp('a1b2')).toBe('');
        expect(validateDcashOtp('12')).toBeTruthy();
        expect(validateDcashOtp('1234567890123')).toBeTruthy();
    });
});

describe('transaction state classification', () => {
    const transaction = (status: string, type = 'DEPOSIT'): TDCashTransaction => ({
        id: 'a'.repeat(24),
        type,
        status,
    });

    it('treats only the documented statuses as terminal', () => {
        expect(isDcashTransactionTerminal(transaction('DEPOSIT_COMPLETED'))).toBe(true);
        expect(isDcashTransactionTerminal(transaction('DEPOSIT_FAILED'))).toBe(true);
        expect(isDcashTransactionTerminal(transaction('DEPOSIT_DERIV_PENDING'))).toBe(false);
        expect(isDcashTransactionTerminal(transaction('WITHDRAWAL_COMPLETED', 'WITHDRAWAL'))).toBe(true);
        expect(isDcashTransactionTerminal(transaction('WITHDRAWAL_FAILED', 'WITHDRAWAL'))).toBe(true);
        // WITHDRAWAL_B2C_FAILED is NOT terminal — Deripay retries the payout.
        expect(isDcashTransactionTerminal(transaction('WITHDRAWAL_B2C_FAILED', 'WITHDRAWAL'))).toBe(false);
    });

    it('classifies the transaction type from the record', () => {
        expect(getDcashTransactionType(transaction('DEPOSIT_INITIATED'))).toBe('DEPOSIT');
        expect(getDcashTransactionType(transaction('WITHDRAWAL_EMAIL_SENT', 'WITHDRAWAL'))).toBe('WITHDRAWAL');
    });
});

describe('reconnect code classification', () => {
    it('matches unscoped, scoped and legacy forms but not refresh unavailability', () => {
        expect(isDcashReconnectCode('DERIV_RECONNECT_REQUIRED')).toBe(true);
        expect(isDcashReconnectCode('DEPOSIT_DERIV_RECONNECT_REQUIRED')).toBe(true);
        expect(isDcashReconnectCode('WITHDRAWAL_SESSION_APP_MISMATCH')).toBe(true);
        expect(isDcashReconnectCode('DERIV_AUTH_FAILED')).toBe(true);
        expect(isDcashReconnectCode('DERIV_SESSION_EXPIRED')).toBe(true);
        expect(isDcashReconnectCode('DERIV_REFRESH_UNAVAILABLE')).toBe(false);
        expect(isDcashReconnectCode(undefined)).toBe(false);
    });
});

describe('idempotency keys', () => {
    it('creates unique keys within the accepted charset', () => {
        const first = createDcashIdempotencyKey('dep', 'CR123');
        const second = createDcashIdempotencyKey('dep', 'CR123');
        expect(first).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
        expect(first).toContain('dep_CR123');
        expect(first).not.toEqual(second);
    });
});

describe('pending transaction store', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('round-trips entries and prunes to empty storage', () => {
        saveDcashPendingTransactions('CR123', []);
        expect(loadDcashPendingTransactions('CR123')).toEqual([]);

        const entry = {
            createdAt: 1,
            idempotencyKey: 'dep_CR123_x',
            status: 'DEPOSIT_STK_PENDING',
            transactionId: 'a'.repeat(24),
            type: 'DEPOSIT' as const,
            updatedAt: 2,
        };
        saveDcashPendingTransactions('CR123', [entry]);
        expect(loadDcashPendingTransactions('CR123')).toEqual([entry]);
        expect(localStorage.getItem('dcash_pending_transactions:CR123')).not.toContain('derc_');

        saveDcashPendingTransactions('CR123', []);
        expect(loadDcashPendingTransactions('CR123')).toEqual([]);
    });

    it('upserts by transaction id and caps the list', () => {
        const base = { createdAt: 1, status: 's', updatedAt: 1, type: 'DEPOSIT' as const };
        let list = upsertDcashPendingTransaction([], { ...base, transactionId: 't1' });
        list = upsertDcashPendingTransaction(list, { ...base, transactionId: 't2' });
        list = upsertDcashPendingTransaction(list, { ...base, transactionId: 't1', status: 's2' });
        expect(list.map(item => item.transactionId)).toEqual(['t1', 't2']);
        expect(list[0].status).toBe('s2');
    });
});

describe('dcashRequest', () => {
    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('unwraps a successful proxy response', async () => {
        const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
            ok: true,
            headers: new Headers(),
            json: async () => ({ success: true, data: { connected: true } }),
        } as unknown as Response);

        const data = await dcashRequest<{ connected: boolean }>('status', { token: 'tok' });

        expect(data.connected).toBe(true);
        const [url, init] = fetchMock.mock.calls[0];
        expect(String(url)).toContain('action=status');
        expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok' });
    });

    it('throws a DcashApiError carrying the upstream code', async () => {
        jest.spyOn(global, 'fetch').mockResolvedValue({
            ok: false,
            status: 409,
            headers: new Headers(),
            json: async () => ({
                success: false,
                error: { code: 'WITHDRAWAL_ALREADY_ACTIVE', message: 'One withdrawal is already active.' },
            }),
        } as unknown as Response);

        await expect(dcashRequest('withdraw-verify', { method: 'POST', token: 'tok', body: {} })).rejects.toMatchObject(
            {
                code: 'WITHDRAWAL_ALREADY_ACTIVE',
                status: 409,
            }
        );
    });

    it('maps network failures to DCASH_NETWORK_ERROR', async () => {
        jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('network down'));
        await expect(dcashRequest('corridors', { token: 'tok' })).rejects.toMatchObject({
            code: 'DCASH_NETWORK_ERROR',
            status: 0,
        });
        expect(new DcashApiError('x', 0)).toMatchObject({ name: 'DcashApiError' });
    });
});

describe('SSE buffer parsing', () => {
    it('parses complete events and keeps the remainder', () => {
        const { events, rest } = parseDcashSseBuffer('event: status\ndata: {"id":"1"}\n\nevent: heartb');
        expect(events).toEqual([{ event: 'status', data: '{"id":"1"}' }]);
        expect(rest).toBe('event: heartb');
    });

    it('handles CRLF and multi-line data', () => {
        const { events } = parseDcashSseBuffer('event: complete\r\ndata: line1\ndata: line2\r\n\r\n');
        expect(events).toEqual([{ event: 'complete', data: 'line1\nline2' }]);
    });

    it('treats bare data lines as messages', () => {
        const { events } = parseDcashSseBuffer('data: {"ts":1}\n\n');
        expect(events).toEqual([{ event: 'message', data: '{"ts":1}' }]);
    });
});

describe('amount display helpers', () => {
    it('labels deposit and withdrawal amounts from the record', () => {
        expect(
            getDcashTransactionAmountLabel({ id: 'x', type: 'DEPOSIT', amounts: { inputLocal: 700, currency: 'KES' } })
        ).toBe('700 KES');
        expect(
            getDcashTransactionAmountLabel({
                id: 'x',
                type: 'WITHDRAWAL',
                amounts: { inputUsd: 5, outputLocal: 640, currency: 'KES' },
            })
        ).toBe('5 USD → 640 KES');
        expect(getDcashTransactionAmountLabel({ id: 'x' })).toBe('');
    });

    it('estimates USD credit and local payout from the corridor rates', () => {
        const rates = { currency: 'KES', depositRate: 129, withdrawRate: 128 };
        expect(getDcashEstimatedUsd('1290', rates)).toBe('10.00');
        expect(getDcashEstimatedUsd('12.5', rates)).toBe('');
        expect(getDcashEstimatedLocal('10', rates)).toBe('1280 KES');
        expect(getDcashEstimatedLocal('10.5', rates)).toBe('1344 KES');
    });
});
