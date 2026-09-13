/* eslint-disable @typescript-eslint/no-require-imports */
describe('secure copy trading boundary', () => {
    const originalKey = process.env.COPY_TRADING_ENCRYPTION_KEY;

    beforeEach(() => {
        process.env.COPY_TRADING_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
        jest.resetModules();
    });

    afterAll(() => {
        process.env.COPY_TRADING_ENCRYPTION_KEY = originalKey;
    });

    it('encrypts copier tokens and decrypts them only with the server key', () => {
        const { __test } = require('../copy-trading');
        const encrypted = __test.encryptToken('safe-personal-access-token');

        expect(encrypted.encrypted_token).not.toContain('safe-personal-access-token');
        expect(__test.decryptToken(encrypted)).toBe('safe-personal-access-token');
    });

    it('passes only supported contract fields to bulk purchase', () => {
        const { __test } = require('../copy-trading');
        const parameters = __test.validateContractParameters({
            amount: '1.25',
            basis: 'stake',
            contract_type: 'DIGITOVER',
            currency: 'usd',
            duration: '1',
            duration_unit: 't',
            symbol: 'R_100',
            barrier: '2',
            attacker_controlled: 'must-not-pass',
        });

        expect(parameters).toEqual({
            amount: 1.25,
            basis: 'stake',
            contract_type: 'DIGITOVER',
            currency: 'USD',
            duration: 1,
            duration_unit: 't',
            symbol: 'R_100',
            barrier: '2',
        });
    });

    it.each([
        [{ amount: 0, duration: 1, contract_type: 'CALL', currency: 'USD', duration_unit: 't', symbol: 'R_100' }],
        [{ amount: 1, duration: 0, contract_type: 'CALL', currency: 'USD', duration_unit: 't', symbol: 'R_100' }],
        [{ amount: 1, duration: 1, contract_type: '../CALL', currency: 'USD', duration_unit: 't', symbol: 'R_100' }],
    ])('rejects unsafe or incomplete contract parameters', parameters => {
        const { __test } = require('../copy-trading');
        expect(() => __test.validateContractParameters(parameters)).toThrow();
    });

    it('never exposes encrypted token material in relationship responses', () => {
        const { __test } = require('../copy-trading');
        const result = __test.publicSubscription({
            id: 'relationship-id',
            trader_profile_id: 'profile-id',
            copier_loginid: 'VRTC1234',
            copier_account_type: 'demo',
            copier_currency: 'USD',
            encrypted_token: 'ciphertext',
            token_iv: 'iv',
            token_tag: 'tag',
            status: 'pending',
            is_enabled: true,
            updated_at: '2026-09-08T00:00:00.000Z',
            copy_trading_profiles: { display_name: 'Example trader', public_code: 'ABC12345' },
        });

        expect(result).toEqual(expect.objectContaining({ copier_loginid: 'VRTC1234' }));
        expect(result).not.toHaveProperty('max_stake');
        expect(result).not.toHaveProperty('encrypted_token');
        expect(result).not.toHaveProperty('token_iv');
        expect(result).not.toHaveProperty('token_tag');
    });

    it('returns only non-secret copier credential metadata to the trader', () => {
        const { __test } = require('../copy-trading');
        const result = __test.publicCredential({
            id: 'credential-id',
            copier_loginid: 'VRTC1234',
            copier_account_type: 'demo',
            copier_currency: 'USD',
            encrypted_token: 'ciphertext',
            token_iv: 'iv',
            token_tag: 'tag',
            is_enabled: true,
            last_validated_at: '2026-09-13T00:00:00.000Z',
            updated_at: '2026-09-13T00:00:00.000Z',
        });

        expect(result).toEqual(expect.objectContaining({ id: 'credential-id', copier_loginid: 'VRTC1234' }));
        expect(result).not.toHaveProperty('encrypted_token');
        expect(result).not.toHaveProperty('token_iv');
        expect(result).not.toHaveProperty('token_tag');
    });

    it('links a copier request to the trader-managed credential without accepting token material', () => {
        const { __test } = require('../copy-trading');
        const record = __test.buildCopyRequestRecord(
            { id: 'profile-id' },
            {
                id: 'credential-id',
                copier_account_type: 'demo',
                copier_currency: 'USD',
                encrypted_token: 'must-not-copy',
            },
            'VRTC1234'
        );

        expect(record).toEqual(
            expect.objectContaining({
                trader_profile_id: 'profile-id',
                credential_id: 'credential-id',
                copier_loginid: 'VRTC1234',
                status: 'pending',
                is_enabled: false,
            })
        );
        expect(record).not.toHaveProperty('copier_token');
        expect(record).not.toHaveProperty('encrypted_token');
    });

    it('creates a separate encrypted credential for every account returned by a copier token', () => {
        const { __test } = require('../copy-trading');
        const records = __test.buildCredentialRecords(
            'profile-id',
            [
                { loginid: 'VRTC1234', account_type: 'demo', currency: 'USD', is_virtual: 1 },
                { loginid: 'CR5678', account_type: 'real', currency: 'USD', is_virtual: 0 },
            ],
            'safe-personal-access-token',
            '2026-09-13T00:00:00.000Z'
        );

        expect(records.map(record => record.copier_loginid)).toEqual(['VRTC1234', 'CR5678']);
        expect(records[0].token_iv).not.toBe(records[1].token_iv);
        expect(records.every(record => __test.decryptToken(record) === 'safe-personal-access-token')).toBe(true);
        expect(records.every(record => !Object.hasOwn(record, 'copier_token'))).toBe(true);
    });

    it('fans out only through credentials that match the approved copier relationship', () => {
        const { __test } = require('../copy-trading');
        const matchingCredential = {
            id: 'credential-1',
            copier_loginid: 'VRTC1234',
            ...__test.encryptToken('safe-personal-access-token'),
        };
        const mismatchedCredential = {
            id: 'credential-2',
            copier_loginid: 'CR9999',
            ...__test.encryptToken('another-safe-token'),
        };

        expect(
            __test.buildBulkAccounts(
                [
                    { credential_id: 'credential-1', copier_loginid: 'VRTC1234' },
                    { credential_id: 'credential-2', copier_loginid: 'CR5678' },
                ],
                [matchingCredential, mismatchedCredential]
            )
        ).toEqual([{ token: 'safe-personal-access-token', account_id: 'VRTC1234' }]);
    });
});
