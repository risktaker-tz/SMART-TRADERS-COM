import { getTransactionIdentity } from '../transaction-identity';

describe('transaction identity', () => {
    it('matches the same Deriv buy transaction across number and string payloads', () => {
        expect(getTransactionIdentity({ transaction_ids: { buy: 123456 } })).toBe('123456');
        expect(getTransactionIdentity({ transaction_ids: { buy: '123456' } })).toBe('123456');
    });

    it('falls back to contract id without identifying empty rows', () => {
        expect(getTransactionIdentity({ contract_id: 987654 })).toBe('987654');
        expect(getTransactionIdentity({ id: 'contract-7' })).toBe('contract-7');
        expect(getTransactionIdentity({})).toBeNull();
    });
});
