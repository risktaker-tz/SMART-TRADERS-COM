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
});
