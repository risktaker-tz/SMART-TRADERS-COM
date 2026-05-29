import { BotLogicType } from '@/types/ai-bot';

interface ContractResult {
    contract_id: string;
    stake: number;
    contract_type: string;
    barrier?: string;
    longcode?: string;
    buy_price?: number;
    payout?: number;
    // Store the full contract response for run panel integration
    fullContractData?: any;
}

interface HedgeExecutionOptions {
    currency?: string;
    duration?: number;
    duration_unit?: string;
    overStake?: number;
    signalId?: string;
    symbol?: string;
    underStake?: number;
}

export const executeTradeLogic = async (
    logicType: BotLogicType,
    currentStake: number,
    tradeDecision: boolean | string,
    api: any,
    options: HedgeExecutionOptions = {}
): Promise<ContractResult[]> => {
    const contracts: ContractResult[] = [];
    
    try {
        switch (logicType) {
            case BotLogicType.OVER_UNDER_NO_ANALYSIS:
            case BotLogicType.OVER_UNDER_1_DIGIT:
            case BotLogicType.OVER_UNDER_2_DIGIT:
                if (tradeDecision === true) {
                    const underStake = options.underStake ?? currentStake;
                    const overStake = options.overStake ?? currentStake;
                    const symbol = options.symbol || 'R_100';
                    const duration = options.duration || 1;
                    const durationUnit = options.duration_unit || 't';
                    const currency = options.currency;

                    // Correct hedge pair: UNDER 4 + OVER 5, both based on the same signal.
                    const [underContract, overContract] = await Promise.all([
                        purchaseContract(api, {
                            amount: underStake,
                            contract_type: 'DIGITUNDER',
                            currency,
                            duration,
                            duration_unit: durationUnit,
                            prediction: '4',
                            signal_id: options.signalId,
                            symbol,
                        }),
                        purchaseContract(api, {
                            amount: overStake,
                            contract_type: 'DIGITOVER',
                            currency,
                            duration,
                            duration_unit: durationUnit,
                            prediction: '5',
                            signal_id: options.signalId,
                            symbol,
                        })
                    ]);
                    
                    if (underContract) contracts.push(underContract);
                    if (overContract) contracts.push(overContract);
                }
                break;
                
            case BotLogicType.OVER_UNDER_5:
                if (tradeDecision === true) {
                    // Over 5 Under 5 - Both use barrier '5'
                    const [overContract, underContract] = await Promise.all([
                        purchaseContract(api, {
                            contract_type: 'DIGITOVER',
                            prediction: '5', // Over 5
                            amount: currentStake,
                            duration: 1,
                            duration_unit: 't',
                            symbol: 'R_100',
                        }),
                        purchaseContract(api, {
                            contract_type: 'DIGITUNDER',
                            prediction: '5', // Under 5 (not 4!)
                            amount: currentStake,
                            duration: 1,
                            duration_unit: 't',
                            symbol: 'R_100',
                        })
                    ]);
                    
                    if (overContract) contracts.push(overContract);
                    if (underContract) contracts.push(underContract);
                }
                break;
                

                
            default:
                throw new Error('Unsupported bot logic type: ' + logicType);
        }
    } catch (error) {
        // Trade execution error
        throw error;
    }
    
    return contracts;
};

const purchaseContract = async (api: any, params: any): Promise<ContractResult | null> => {
    try {
        // Purchasing contract
        
        // Get account currency dynamically
        let accountCurrency = params.currency || 'USD';
        if (!params.currency) {
            try {
                const balanceResponse = await api.api.send({ balance: 1 });
                if (balanceResponse.balance?.currency) {
                    accountCurrency = balanceResponse.balance.currency;
                }
            } catch (error) {
                console.warn('Could not get account currency, using USD:', error);
            }
        }

        const proposalRequest: any = {
            proposal: 1,
            amount: params.amount,
            basis: 'stake',
            contract_type: params.contract_type,
            currency: accountCurrency,
            duration: params.duration,
            duration_unit: params.duration_unit,
            symbol: params.symbol,
        };

        // For DIGIT contracts (DIGITOVER, DIGITUNDER), use prediction as barrier
        // DIGITEVEN and DIGITODD contracts do NOT use barrier
        if (params.prediction !== undefined && ['DIGITOVER', 'DIGITUNDER'].includes(params.contract_type)) {
            proposalRequest.barrier = params.prediction;
        } else if (params.barrier && !['DIGITEVEN', 'DIGITODD'].includes(params.contract_type)) {
            proposalRequest.barrier = params.barrier;
        }

        const proposalResponse = await api.api.send(proposalRequest);
        const proposal = proposalResponse?.proposal;
        if (!proposal?.id) {
            return null;
        }

        const buyRequest = {
            buy: proposal.id,
            price: proposal.ask_price,
        };

        const response = await api.api.send(buyRequest);
        
        // Buy response received
        
        if (response.buy) {
            const result = {
                contract_id: response.buy.contract_id,
                stake: params.amount,
                contract_type: params.contract_type,
                barrier: ['DIGITEVEN', 'DIGITODD'].includes(params.contract_type) ? undefined : (params.prediction || params.barrier),
                longcode: response.buy.longcode || '', // Capture longcode for display
                buy_price: response.buy.buy_price || params.amount, // Actual buy price
                payout: response.buy.payout || 0, // Expected payout
                // Store the full response for run panel integration
                fullContractData: {
                    ...response.buy,
                    // Add fields that run panel expects for TContractInfo
                    accountID: accountCurrency, // Will be set to loginid in useAIBotTrading
                    proposal_id: proposal.id,
                    signal_id: params.signal_id,
                    stake: params.amount,
                    contract_type: params.contract_type,
                    // Only add barrier for contracts that use it
                    ...(!["DIGITEVEN", "DIGITODD"].includes(params.contract_type) && {
                        barrier: params.prediction || params.barrier
                    })
                }
            };
            
            // Contract purchased successfully
            return result;
        }
        
        // Buy response error
        return null;
    } catch (error) {
        // Contract purchase error
        return null;
    }
};
