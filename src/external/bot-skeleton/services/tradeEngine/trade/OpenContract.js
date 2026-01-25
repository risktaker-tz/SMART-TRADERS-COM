import { getRoundedNumber } from '@/components/shared';
import { api_base } from '../../api/api-base';
import { contract as broadcastContract, contractStatus } from '../utils/broadcast';
import { openContractReceived, sell } from './state/actions';

export default Engine =>
    class OpenContract extends Engine {
        constructor() {
            super();
            // Track multiple contract IDs for bulk purchases
            this.bulkContractIds = [];
        }

        observeOpenContract() {
            if (!api_base.api) return;
            
            const subscription = api_base.api.onMessage().subscribe(({ data }) => {
                if (data.msg_type === 'proposal_open_contract') {
                    const contract = data.proposal_open_contract;

                    if (!contract || !this.expectedContractId(contract?.contract_id)) {
                        return;
                    }

                    // With single source of truth, contract MUST be for active account
                    // No need to verify - WebSocket is authorized with active account's token
                    this.setContractFlags(contract);

                    this.data.contract = contract;

                    broadcastContract({ accountID: api_base.account_info.loginid, ...contract });

                    if (this.isSold) {
                        // Remove this contract from bulk list
                        if (this.bulkContractIds && this.bulkContractIds.length > 0) {
                            const index = this.bulkContractIds.indexOf(contract.contract_id);
                            if (index > -1) {
                                this.bulkContractIds.splice(index, 1);
                            }
                            
                            // If this was the last bulk contract, clear everything
                            if (this.bulkContractIds.length === 0) {
                                this.contractId = '';
                            }
                        } else {
                            this.contractId = '';
                        }
                        
                        clearTimeout(this.transaction_recovery_timeout);
                        this.updateTotals(contract);
                        contractStatus({
                            id: 'contract.sold',
                            data: contract.transaction_ids.sell,
                            contract,
                        });

                        if (this.afterPromise) {
                            this.afterPromise();
                        }

                        this.store.dispatch(sell());
                    } else {
                        this.store.dispatch(openContractReceived());
                    }
                }
            });
            api_base.pushSubscription(subscription);
        }

        waitForAfter() {
            return new Promise(resolve => {
                this.afterPromise = resolve;
            });
        }

        setContractFlags(contract) {
            const { is_expired, is_valid_to_sell, is_sold, entry_tick } = contract;

            this.isSold = Boolean(is_sold);
            this.isSellAvailable = !this.isSold && Boolean(is_valid_to_sell);
            this.isExpired = Boolean(is_expired);
            this.hasEntryTick = Boolean(entry_tick);
        }

        expectedContractId(contractId) {
            // Check if it's the main contract OR one of the bulk contracts
            if (this.contractId && contractId === this.contractId) {
                return true;
            }
            // For bulk purchases, check if it's one of the bulk contracts
            if (this.bulkContractIds && this.bulkContractIds.length > 0) {
                return this.bulkContractIds.includes(contractId);
            }
            return false;
        }

        getSellPrice() {
            const { bid_price: bidPrice, buy_price: buyPrice, currency } = this.data.contract;
            return getRoundedNumber(Number(bidPrice) - Number(buyPrice), currency);
        }
    };
