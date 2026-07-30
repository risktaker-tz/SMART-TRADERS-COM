type TContractIdentity = {
    contract_id?: number | string | null;
    id?: number | string | null;
    transaction_ids?: {
        buy?: number | string | null;
    } | null;
};

export const getTransactionIdentity = (contract?: TContractIdentity | null): string | null => {
    const identity = contract?.transaction_ids?.buy ?? contract?.contract_id ?? contract?.id;
    return identity === undefined || identity === null || identity === '' ? null : String(identity);
};
