import { LogTypes } from '../../../constants/messages';
import { api_base } from '../../api/api-base';
import { contractStatus, info, log } from '../utils/broadcast';
import { doUntilDone, getUUID, recoverFromError, tradeOptionToBuy } from '../utils/helpers';
import { purchaseSuccessful } from './state/actions';
import { BEFORE_PURCHASE } from './state/constants';

let delayIndex = 0;
let purchase_reference;

export default Engine =>
    class Purchase extends Engine {
        purchase(contract_type) {
            // Prevent calling purchase twice
            if (this.store.getState().scope !== BEFORE_PURCHASE) {
                return Promise.resolve();
            }

            const onSuccess = response => {
                // Don't unnecessarily send a forget request for a purchased contract.
                const { buy } = response;

                contractStatus({
                    id: 'contract.purchase_received',
                    data: buy.transaction_id,
                    buy,
                });

                this.contractId = buy.contract_id;
                
                // CRITICAL: Subscribe to this specific contract's updates
                // Without this, we won't receive proposal_open_contract updates for this contract
                doUntilDone(() => {
                    return api_base.api.send({ 
                        proposal_open_contract: 1, 
                        contract_id: buy.contract_id,
                        subscribe: 1 
                    });
                }).catch((error) => {
                    console.error('Failed to subscribe to contract:', buy.contract_id, error);
                });
                
                this.store.dispatch(purchaseSuccessful());

                if (this.is_proposal_subscription_required) {
                    this.renewProposalsOnPurchase();
                }

                delayIndex = 0;
                log(LogTypes.PURCHASE, { longcode: buy.longcode, transaction_id: buy.transaction_id });
                info({
                    accountID: this.accountInfo.loginid,
                    totalRuns: this.updateAndReturnTotalRuns(),
                    transaction_ids: { buy: buy.transaction_id },
                    contract_type,
                    buy_price: buy.buy_price,
                });
            };

            if (this.is_proposal_subscription_required) {
                const { id, askPrice } = this.selectProposal(contract_type);

                const action = () => {
                // Update accountInfo and token to ensure we use the current active account
                this.accountInfo = api_base.account_info;
                this.token = api_base.token;
                console.log('Purchase - Updated accountInfo:', this.accountInfo?.loginid);
                console.log('Purchase - Making buy call with token:', this.token ? this.token.substring(0, 20) + '...' : 'null');
                console.log('Purchase - Buy parameters:', { buy: id, price: askPrice });
                return api_base.api.send({ buy: id, price: askPrice });
            };

                this.isSold = false;

                contractStatus({
                    id: 'contract.purchase_sent',
                    data: askPrice,
                });

                if (!this.options.timeMachineEnabled) {
                    return doUntilDone(action).then(onSuccess);
                }

                return recoverFromError(
                    action,
                    (errorCode, makeDelay) => {
                        // if disconnected no need to resubscription (handled by live-api)
                        if (errorCode !== 'DisconnectError') {
                            this.renewProposalsOnPurchase();
                        } else {
                            this.clearProposals();
                        }

                        const unsubscribe = this.store.subscribe(() => {
                            const { scope, proposalsReady } = this.store.getState();
                            if (scope === BEFORE_PURCHASE && proposalsReady) {
                                makeDelay().then(() => this.observer.emit('REVERT', 'before'));
                                unsubscribe();
                            }
                        });
                    },
                    ['PriceMoved', 'InvalidContractProposal'],
                    delayIndex++
                ).then(onSuccess);
            }
            const trade_option = tradeOptionToBuy(contract_type, this.tradeOptions);
            const action = () => {
                return api_base.api.send(trade_option);
            };

            this.isSold = false;

            contractStatus({
                id: 'contract.purchase_sent',
                data: this.tradeOptions.amount,
            });

            if (!this.options.timeMachineEnabled) {
                return doUntilDone(action).then(onSuccess);
            }

            return recoverFromError(
                action,
                (errorCode, makeDelay) => {
                    if (errorCode === 'DisconnectError') {
                        this.clearProposals();
                    }
                    const unsubscribe = this.store.subscribe(() => {
                        const { scope } = this.store.getState();
                        if (scope === BEFORE_PURCHASE) {
                            makeDelay().then(() => this.observer.emit('REVERT', 'before'));
                            unsubscribe();
                        }
                    });
                },
                ['PriceMoved', 'InvalidContractProposal'],
                delayIndex++
            ).then(onSuccess);
        }
        purchaseBulk(contract_type, count) {
            // Validate count
            const bulkCount = Math.max(1, Math.min(1000, Math.floor(Number(count) || 1)));
            
            // Prevent calling purchase twice
            if (this.store.getState().scope !== BEFORE_PURCHASE) {
                return Promise.resolve();
            }

            // For single contract, use regular purchase
            if (bulkCount === 1) {
                return this.purchase(contract_type);
            }

            // Store contract IDs for tracking
            const contractIds = [];
            
            // Create purchase function that can be called multiple times
            const createPurchasePromise = (index) => {
                return new Promise((resolve, reject) => {
                    const onSuccess = response => {
                        const { buy } = response;

                        contractStatus({
                            id: 'contract.purchase_received',
                            data: buy.transaction_id,
                            buy,
                        });

                        // Subscribe to this specific contract's updates
                        doUntilDone(() => {
                            return api_base.api.send({ 
                                proposal_open_contract: 1, 
                                contract_id: buy.contract_id,
                                subscribe: 1 
                            });
                        }).catch(() => {
                            // Subscription error handled silently
                        });

                        log(LogTypes.PURCHASE, { longcode: buy.longcode, transaction_id: buy.transaction_id });
                        // CRITICAL: Each contract counts as a separate run
                        // 5 contracts = 5 runs (not 1 run with 5 contracts)
                        info({
                            accountID: this.accountInfo.loginid,
                            totalRuns: this.updateAndReturnTotalRuns(),
                            transaction_ids: { buy: buy.transaction_id },
                            contract_type,
                            buy_price: buy.buy_price,
                        });

                        contractIds.push(buy.contract_id);
                        resolve(response);
                    };

                    const onError = (error) => {
                        reject(error);
                    };

                    // Execute the purchase
                    if (this.is_proposal_subscription_required) {
                        const { id, askPrice } = this.selectProposal(contract_type);

                        const action = () => {
                            this.accountInfo = api_base.account_info;
                            this.token = api_base.token;
                            return api_base.api.send({ buy: id, price: askPrice });
                        };

                        if (index === 0) {
                            this.isSold = false;
                            contractStatus({
                                id: 'contract.purchase_sent',
                                data: askPrice,
                            });
                        }

                        if (!this.options.timeMachineEnabled) {
                            doUntilDone(action).then(onSuccess).catch(onError);
                        } else {
                            recoverFromError(
                                action,
                                (errorCode, makeDelay) => {
                                    if (errorCode !== 'DisconnectError') {
                                        this.renewProposalsOnPurchase();
                                    } else {
                                        this.clearProposals();
                                    }

                                    const unsubscribe = this.store.subscribe(() => {
                                        const { scope, proposalsReady } = this.store.getState();
                                        if (scope === BEFORE_PURCHASE && proposalsReady) {
                                            makeDelay().then(() => this.observer.emit('REVERT', 'before'));
                                            unsubscribe();
                                        }
                                    });
                                },
                                ['PriceMoved', 'InvalidContractProposal'],
                                delayIndex++
                            ).then(onSuccess).catch(onError);
                        }
                    } else {
                        const trade_option = tradeOptionToBuy(contract_type, this.tradeOptions);
                        const action = () => {
                            return api_base.api.send(trade_option);
                        };

                        if (index === 0) {
                            this.isSold = false;
                            contractStatus({
                                id: 'contract.purchase_sent',
                                data: this.tradeOptions.amount,
                            });
                        }

                        if (!this.options.timeMachineEnabled) {
                            doUntilDone(action).then(onSuccess).catch(onError);
                        } else {
                            recoverFromError(
                                action,
                                (errorCode, makeDelay) => {
                                    if (errorCode === 'DisconnectError') {
                                        this.clearProposals();
                                    }
                                    const unsubscribe = this.store.subscribe(() => {
                                        const { scope } = this.store.getState();
                                        if (scope === BEFORE_PURCHASE) {
                                            makeDelay().then(() => this.observer.emit('REVERT', 'before'));
                                            unsubscribe();
                                        }
                                    });
                                },
                                ['PriceMoved', 'InvalidContractProposal'],
                                delayIndex++
                            ).then(onSuccess).catch(onError);
                        }
                    }
                });
            };

            // Create all purchase promises
            const purchasePromises = [];
            for (let i = 0; i < bulkCount; i++) {
                purchasePromises.push(createPurchasePromise(i));
            }

            // Wait for all purchases to complete
            return Promise.all(purchasePromises).then(responses => {
                // After all purchases complete, mark as ready for proposals
                this.store.dispatch(purchaseSuccessful());
                
                if (this.is_proposal_subscription_required) {
                    this.renewProposalsOnPurchase();
                }

                delayIndex = 0;
                
                // Store ALL contract IDs for bulk purchases
                if (responses.length > 0) {
                    // Clear previous bulk contracts
                    this.bulkContractIds = [];
                    
                    // Add all contract IDs
                    responses.forEach(response => {
                        this.bulkContractIds.push(response.buy.contract_id);
                    });
                    
                    // Set main contractId to the last one (for backward compatibility)
                    const lastResponse = responses[responses.length - 1];
                    this.contractId = lastResponse.buy.contract_id;
                }

                return responses;
            }).catch(error => {
                throw error;
            });
        }
        getPurchaseReference = () => purchase_reference;
        regeneratePurchaseReference = () => {
            purchase_reference = getUUID();
        };
    };
