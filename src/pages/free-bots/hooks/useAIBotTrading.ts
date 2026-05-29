import { useState, useCallback, useEffect, useRef } from 'react';
import { TAIBot, BotLogicType } from '@/types/ai-bot';
import { shouldTrade } from '../utils/bot-logic';
import { executeTradeLogic } from '../utils/trade-executor';
import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import { observer } from '@/external/bot-skeleton/utils/observer';
import { LogTypes } from '@/external/bot-skeleton';
import { useStore } from '@/hooks/useStore';

type BotState = 'running' | 'stopped';
type HedgeStrategyState = 'idle' | 'watching_repeats' | 'armed_waiting_breakout' | 'executing' | 'cooldown' | 'stopped';
type CycleResult = 'loss' | 'win' | null;

interface TradingStats {
    wins: number;
    losses: number;
    pnl: number;
    totalTrades: number;
}

interface TradingParams {
    balanceStaking?: boolean;
    baseStakePercent?: string;
    compoundWins?: boolean;
    ignoreIfLeastThree?: boolean;
    ignoreIfTopThree?: boolean;
    martingale: string;
    recoveryStakePercent?: string;
    repeatCount?: string;
    stakeAmount: string;
    stopLoss: string;
    takeProfit: string;
}

interface ContractTracker {
    barrier?: string;
    cycleId?: string;
    id: string;
    stake: number;
    type: string;
}

interface AnalysisData {
    digits: number[];
    quotes: any[];
    decimalPlaces: number | null;
}

const clampInteger = (value: string | undefined, min: number, max: number, fallback: number) => {
    const parsed = Number.parseInt(value || '', 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
};

const parseOptionalNumber = (value: string | undefined) => {
    if (value === undefined || value === null || String(value).trim() === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

const getRankedDigits = (digits: number[], direction: 'highest' | 'lowest') => {
    const counts = Array.from({ length: 10 }, (_, digit) => ({
        count: digits.filter(item => item === digit).length,
        digit,
    }));
    return counts
        .sort((a, b) => direction === 'highest' ? b.count - a.count || a.digit - b.digit : a.count - b.count || a.digit - b.digit)
        .slice(0, 3)
        .map(item => item.digit);
};

const getCurrency = () => api_base?.account_info?.currency || localStorage.getItem('currency') || 'USD';

export const useAIBotTrading = (bot: TAIBot, tradingParams: TradingParams, analysisData: AnalysisData) => {
    const { digits, quotes, decimalPlaces } = analysisData;
    const { chart_store, client_store } = useStore();
    
    const [botState, setBotState] = useState<BotState>('stopped');
    const [strategyState, setStrategyState] = useState<HedgeStrategyState>('idle');
    const [statistics, setStatistics] = useState<TradingStats>({
        wins: 0,
        losses: 0,
        pnl: 0,
        totalTrades: 0,
    });
    const [logs, setLogs] = useState<string[]>([]);
    
    const currentStakeRef = useRef<number>(0);
    const activeContractsRef = useRef<ContractTracker[]>([]);
    const contractSubscriptionsRef = useRef<Set<string>>(new Set());
    const executionLockedRef = useRef<boolean>(false);
    const isRunningRef = useRef<boolean>(false);
    const lastCycleResultRef = useRef<CycleResult>(null);
    const lastExecutedSignalRef = useRef<string>('');
    const lastProcessedTickRef = useRef<number>(0);
    const lastSetupSignatureRef = useRef<string>('');
    const lastWinProfitRef = useRef<number>(0);
    const waitingForNextTradeRef = useRef<boolean>(false);
    
    // Stable refs for interval callback
    const digitsRef = useRef(digits);
    const quotesRef = useRef(quotes);
    const decimalPlacesRef = useRef(decimalPlaces);
    
    // Update refs when values change
    useEffect(() => {
        digitsRef.current = digits;
        quotesRef.current = quotes;
        decimalPlacesRef.current = decimalPlaces;
    }, [digits, quotes, decimalPlaces]);

    // Add log entry (newest at top) - DEFINE FIRST
    const addLog = useCallback((message: string) => {
        const timestamp = new Date().toLocaleTimeString('en-US', { 
            hour12: false, 
            hour: '2-digit', 
            minute: '2-digit', 
            second: '2-digit' 
        });
        const logEntry = `[${timestamp}] ${message}`;
        setLogs(prev => [logEntry, ...prev]);  // New logs at top
        
        // Modal logs only - no run panel integration
    }, []);

    // Track contracts for martingale logic (only for Over/Under bots)
    const currentRoundContractsRef = useRef<Array<{id: string, profit: number, isWin: boolean}>>([]);
    
    // Polling for Over/Under contracts (hedging)
    const pollingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    
    // Handle contract outcomes
    const handleContractOutcome = useCallback((contractData: any) => {
        const contractId = contractData.contract_id;
        
        // Only process completed contracts (expired OR sold)
        if (!contractData.is_expired && !contractData.is_sold) {
            return; // Contract still active
        }
        
        // Find the contract in our active list
        const contractIndex = activeContractsRef.current.findIndex(c => c.id === contractId);
        if (contractIndex === -1) return; // Contract not found

        const contract = activeContractsRef.current[contractIndex];
        
        // Use Deriv's contract result - let Deriv determine win/loss, don't calculate ourselves
        const buyPrice = parseFloat(contractData.buy_price || '0');
        
        // Use Deriv's calculated profit field directly (this is the correct approach)
        const profit = parseFloat(contractData.profit || '0');
        const isWin = profit > 0;
        
        const exitDigitDisplay = contractData.exit_tick ? String(contractData.exit_tick).slice(-1) : 'N/A';
        
        // Contract completed - using Deriv's profit calculation
        
        // Log result in competitor's exact format
        const resultMessage = isWin ? 
            `Contract Won ${profit.toFixed(2)}` : 
            `Contract Lost ${profit.toFixed(2)}`;
        
        addLog(resultMessage);
        
        // Remove from active contracts
        activeContractsRef.current.splice(contractIndex, 1);

        // For Over/Under bots, track results for martingale logic
        if (bot.logicType.includes('OVER_UNDER')) {
            currentRoundContractsRef.current.push({ id: contractId, profit, isWin });
            
            // When both contracts from current round are complete, settle one hedge cycle.
            if (activeContractsRef.current.length === 0 && currentRoundContractsRef.current.length === 2) {
                const combinedProfit = currentRoundContractsRef.current.reduce((sum, item) => sum + item.profit, 0);
                const cycleWon = combinedProfit > 0;
                lastCycleResultRef.current = cycleWon ? 'win' : 'loss';
                lastWinProfitRef.current = cycleWon ? combinedProfit : 0;

                addLog(`Hedge cycle ${cycleWon ? 'won' : 'lost'}: ${combinedProfit.toFixed(2)} ${getCurrency()}`);

                setStatistics(prev => {
                    const newPnL = prev.pnl + combinedProfit;
                    const takeProfitValue = parseOptionalNumber(tradingParams.takeProfit);
                    const stopLossValue = parseOptionalNumber(tradingParams.stopLoss);

                    if (takeProfitValue !== null && newPnL >= takeProfitValue) {
                        addLog('Take profit reached. Strategy stopped.');
                        isRunningRef.current = false;
                        waitingForNextTradeRef.current = false;
                        setBotState('stopped');
                        setStrategyState('stopped');
                        contractSubscriptionsRef.current.clear();
                    } else if (stopLossValue !== null && newPnL <= -Math.abs(stopLossValue)) {
                        addLog('Stop loss reached. Strategy stopped.');
                        isRunningRef.current = false;
                        waitingForNextTradeRef.current = false;
                        setBotState('stopped');
                        setStrategyState('stopped');
                        contractSubscriptionsRef.current.clear();
                    } else if (isRunningRef.current) {
                        setStrategyState('watching_repeats');
                    }

                    return {
                        ...prev,
                        losses: prev.losses + (cycleWon ? 0 : 1),
                        pnl: newPnL,
                        totalTrades: prev.totalTrades + 1,
                        wins: prev.wins + (cycleWon ? 1 : 0),
                    };
                });
                
                currentRoundContractsRef.current = [];
            }
                
        } else {
            // Even/Odd bots - single contract, apply normal martingale
            if (!isWin) {
                const martingaleValue = parseFloat(tradingParams.martingale);
                if (!isNaN(martingaleValue) && martingaleValue > 0) {
                    currentStakeRef.current *= martingaleValue;
                }
            } else {
                currentStakeRef.current = parseFloat(tradingParams.stakeAmount);
            }

            setStatistics(prev => {
                const newPnL = prev.pnl + profit;
                return {
                    ...prev,
                    losses: prev.losses + (isWin ? 0 : 1),
                    pnl: newPnL,
                    totalTrades: prev.totalTrades + 1,
                    wins: prev.wins + (isWin ? 1 : 0),
                };
            });
        }
        
        // Ready for next round when all active contracts are done
        if (activeContractsRef.current.length === 0) {
            waitingForNextTradeRef.current = false;
            executionLockedRef.current = false;
        }
    }, [bot.logicType, tradingParams, addLog]);







    // Start trading
    const startTrading = useCallback(async () => {
        // Start trading
        
        if (isRunningRef.current) {
            // Bot already running
            return;
        }

        const initialStake = parseOptionalNumber(tradingParams.stakeAmount);
        if (!tradingParams.balanceStaking && (initialStake === null || initialStake < 0.7)) {
            addLog('Trade blocked: minimum hedge stake is 0.70 total.');
            return;
        }

        const martingaleValue = parseOptionalNumber(tradingParams.martingale);
        if (martingaleValue !== null && martingaleValue < 0.7) {
            addLog('Trade blocked: martingale hedge amount must be at least 0.70 total.');
            return;
        }

        try {
            await api_base.init();
            
            currentStakeRef.current = initialStake || 0.7;
            executionLockedRef.current = false;
            isRunningRef.current = true;
            lastSetupSignatureRef.current = '';
            waitingForNextTradeRef.current = false;
            setBotState('running');
            setStrategyState('watching_repeats');
            
            addLog('Strategy started. Watching for repeated 4/5 setup.');
            
        } catch (error) {
            addLog(`Initialization failed: ${error.message}`);
            setBotState('stopped');
            setStrategyState('stopped');
        }
    }, [tradingParams, addLog]);

    // Stop trading
    const stopTrading = useCallback(() => {
        if (!isRunningRef.current) return;

        isRunningRef.current = false;
        executionLockedRef.current = false;
        waitingForNextTradeRef.current = false;
        setBotState('stopped');
        setStrategyState('stopped');
        activeContractsRef.current = [];
        currentRoundContractsRef.current = [];
        contractSubscriptionsRef.current.clear();
        
        addLog('Strategy stopped');
        
        // Clear polling
        if (pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
            pollingIntervalRef.current = null;
        }
    }, [addLog]);

    // Reset statistics
    const resetStats = useCallback(() => {
        setStatistics({
            wins: 0,
            losses: 0,
            pnl: 0,
            totalTrades: 0,
        });
        setLogs([]);
        activeContractsRef.current = [];
        currentRoundContractsRef.current = [];
        contractSubscriptionsRef.current.clear();
        executionLockedRef.current = false;
        lastCycleResultRef.current = null;
        lastExecutedSignalRef.current = '';
        lastSetupSignatureRef.current = '';
        lastWinProfitRef.current = 0;
        currentStakeRef.current = parseOptionalNumber(tradingParams.stakeAmount) || 0.7;
        setStrategyState(isRunningRef.current ? 'watching_repeats' : 'idle');
        
        // Clear polling
        if (pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
            pollingIntervalRef.current = null;
        }
        
        addLog('Statistics reset');
    }, [tradingParams.stakeAmount, addLog]);

    // Single message listener for all contracts (set up once)
    useEffect(() => {
        if (!api_base?.api) return;

        const messageHandler = (message: any) => {
            if (message.proposal_open_contract && 
                contractSubscriptionsRef.current.has(message.proposal_open_contract.contract_id)) {
                handleContractOutcome(message.proposal_open_contract);
            }
        };

        const subscription = api_base.api.onMessage().subscribe(messageHandler);
        
        return () => {
            subscription.unsubscribe?.();
        };
    }, [handleContractOutcome]);

    // Subscribe to contract outcomes - DEFINED AFTER PURCHASE LOGIC  
    // This function's job is to listen to already purchased contracts using their contract IDs
    const subscribeToContract = useCallback(async (contractId: string) => {
        if (contractSubscriptionsRef.current.has(contractId)) return;

        try {
            contractSubscriptionsRef.current.add(contractId);
            console.log(`🔔 Subscribing to contract: ${contractId}`);
            
            const response = await api_base.api.send({
                proposal_open_contract: 1,
                contract_id: contractId,
                subscribe: 1,
            });

            console.log(`📊 Subscription response for ${contractId}:`, response.proposal_open_contract);

            if (response.proposal_open_contract) {
                handleContractOutcome(response.proposal_open_contract);
            }
        } catch (error) {
            console.error(`❌ Error subscribing to contract ${contractId}:`, error);
            addLog(`Error subscribing to contract ${contractId}: ${error}`);
        }
    }, [handleContractOutcome, addLog]);

    // Polling function for Over/Under contracts
    const startPollingContracts = useCallback(() => {
        if (pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
        }
        
        pollingIntervalRef.current = setInterval(async () => {
            if (activeContractsRef.current.length === 0) {
                clearInterval(pollingIntervalRef.current!);
                pollingIntervalRef.current = null;
                return;
            }
            
            // Poll each active contract
            for (const contract of activeContractsRef.current) {
                try {
                    const response = await api_base.api.send({
                        proposal_open_contract: 1,
                        contract_id: contract.id,
                    });
                    
                    if (response.proposal_open_contract) {
                        const contractData = response.proposal_open_contract;
                        // Only process if contract is completed
                        if (contractData.is_expired || contractData.is_sold) {
                            handleContractOutcome(contractData);
                        }
                    }
                } catch (error) {
                    console.error(`Error polling contract ${contract.id}:`, error);
                }
            }
        }, 1000); // Poll every 1 second
    }, [handleContractOutcome]);

    // Stop polling when bot stops
    useEffect(() => {
        if (!isRunningRef.current && pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
            pollingIntervalRef.current = null;
        }
    }, [botState]);

    const calculateHedgeStakes = useCallback(() => {
        const balance = Number(client_store?.balance || api_base?.account_info?.balance || 0);
        const minimumTotal = 0.7;
        let totalBudget = parseOptionalNumber(tradingParams.stakeAmount) || minimumTotal;

        if (tradingParams.balanceStaking) {
            const percentage =
                lastCycleResultRef.current === 'loss'
                    ? parseOptionalNumber(tradingParams.recoveryStakePercent) ?? parseOptionalNumber(tradingParams.baseStakePercent)
                    : parseOptionalNumber(tradingParams.baseStakePercent);

            if (percentage !== null && percentage > 0 && balance > 0) {
                totalBudget = balance * (percentage / 100);
            } else {
                totalBudget = minimumTotal;
            }

            if (totalBudget < minimumTotal && balance >= minimumTotal) totalBudget = minimumTotal;

            if (balance > 0 && balance < minimumTotal) {
                return { allowed: false, reason: 'Trade blocked: insufficient balance for minimum hedge.', overStake: 0, underStake: 0 };
            }
        } else if (lastCycleResultRef.current === 'loss') {
            totalBudget = parseOptionalNumber(tradingParams.martingale) || totalBudget;
        } else if (lastCycleResultRef.current === 'win' && tradingParams.compoundWins) {
            totalBudget += Math.max(0, lastWinProfitRef.current);
        }

        if (totalBudget < minimumTotal) {
            return { allowed: false, reason: 'Trade blocked: minimum hedge stake is 0.70 total.', overStake: 0, underStake: 0 };
        }

        const perLegStake = Number((totalBudget / 2).toFixed(2));
        if (perLegStake < 0.35) {
            return { allowed: false, reason: 'Trade blocked: minimum hedge stake is 0.70 total.', overStake: 0, underStake: 0 };
        }

        return { allowed: true, reason: '', overStake: perLegStake, underStake: perLegStake };
    }, [client_store?.balance, tradingParams]);

    const isSignalRejectedByQualityFilters = useCallback((historyDigits: number[]) => {
        if (tradingParams.ignoreIfTopThree) {
            const topThree = getRankedDigits(historyDigits, 'highest');
            if (topThree.includes(4) || topThree.includes(5)) return 'Trade ignored: 4/5 in top three.';
        }

        if (tradingParams.ignoreIfLeastThree) {
            const leastThree = getRankedDigits(historyDigits, 'lowest');
            if (leastThree.includes(4) || leastThree.includes(5)) return 'Trade ignored: 4/5 in least three.';
        }

        return '';
    }, [tradingParams.ignoreIfLeastThree, tradingParams.ignoreIfTopThree]);

    // Trading loop - watches for repeated 4/5 setup, then trades only after breakout.
    useEffect(() => {
        if (
            !isRunningRef.current ||
            waitingForNextTradeRef.current ||
            activeContractsRef.current.length > 0 ||
            executionLockedRef.current ||
            digits.length < 2 ||
            lastProcessedTickRef.current === digits.length
        ) return;

        lastProcessedTickRef.current = digits.length;

        if (bot.logicType !== BotLogicType.OVER_UNDER_2_DIGIT) return;

        const repeatCount = clampInteger(tradingParams.repeatCount, 1, 20, 2);
        if (digits.length < repeatCount + 1) return;

        const latestDigit = digits[digits.length - 1];
        const currentWindow = digits.slice(-repeatCount);
        const previousWindow = digits.slice(-repeatCount - 1, -1);
        const currentSetupSignature = currentWindow.join(',');
        const previousSetupSignature = previousWindow.join(',');
        const currentWindowIsSetup = currentWindow.length === repeatCount && currentWindow.every(digit => digit === 4 || digit === 5);
        const previousWindowWasSetup = previousWindow.length === repeatCount && previousWindow.every(digit => digit === 4 || digit === 5);
        const breakoutConfirmed = previousWindowWasSetup && latestDigit !== 4 && latestDigit !== 5;

        if (currentWindowIsSetup && currentSetupSignature !== lastSetupSignatureRef.current) {
            lastSetupSignatureRef.current = currentSetupSignature;
            setStrategyState('armed_waiting_breakout');
            addLog(`Pattern detected: ${currentSetupSignature}. Waiting for breakout.`);
            return;
        }

        if (!breakoutConfirmed || lastSetupSignatureRef.current !== previousSetupSignature) {
            setStrategyState(state => state === 'armed_waiting_breakout' ? state : 'watching_repeats');
            return;
        }

        const symbol = chart_store?.symbol || 'R_100';
        const signalId = `${symbol}-${digits.length}-${previousSetupSignature}-${latestDigit}`;
        if (signalId === lastExecutedSignalRef.current) return;

        const qualityRejection = isSignalRejectedByQualityFilters(digits.slice(-1000));
        if (qualityRejection) {
            addLog(qualityRejection);
            lastSetupSignatureRef.current = '';
            setStrategyState('watching_repeats');
            return;
        }

        const stakes = calculateHedgeStakes();
        if (!stakes.allowed) {
            addLog(stakes.reason);
            return;
        }

        if (!api_base || !api_base.api) {
            addLog('API not initialized');
            return;
        }

        executionLockedRef.current = true;
        waitingForNextTradeRef.current = true;
        lastExecutedSignalRef.current = signalId;
        setStrategyState('executing');
        addLog(`Breakout detected: ${latestDigit}. Placing UNDER 4 + OVER 5 hedge.`);

        executeTradeLogic(bot.logicType, stakes.underStake, true, api_base, {
            currency: getCurrency(),
            overStake: stakes.overStake,
            signalId,
            symbol,
            underStake: stakes.underStake,
        }).then(contracts => {
            if (!contracts || contracts.length !== 2) {
                addLog('Hedge partially placed. Strategy paused for safety.');
                isRunningRef.current = false;
                waitingForNextTradeRef.current = false;
                executionLockedRef.current = false;
                setBotState('stopped');
                setStrategyState('stopped');
                return;
            }

            contracts.forEach(contract => {
                activeContractsRef.current.push({
                    barrier: contract.barrier,
                    cycleId: signalId,
                    id: contract.contract_id,
                    stake: contract.stake,
                    type: contract.contract_type,
                });

                observer.emit('bot.contract', {
                    accountID: api_base?.account_info?.loginid || '',
                    buy_price: contract.buy_price || contract.stake,
                    contract_id: contract.contract_id,
                    contract_type: contract.contract_type,
                    longcode: contract.longcode || '',
                });

                const contractDescription = contract.contract_type === 'DIGITOVER'
                    ? `Win payout if the last digit of ${symbol} is strictly higher than ${contract.barrier} after 1 ticks.`
                    : `Win payout if the last digit of ${symbol} is strictly lower than ${contract.barrier} after 1 ticks.`;

                addLog(contractDescription);
            });

            addLog('Trade placed: UNDER 4 + OVER 5.');
            setStrategyState('cooldown');
            startPollingContracts();
        }).catch(error => {
            addLog(`Trading error: ${error.message}`);
            waitingForNextTradeRef.current = false;
            executionLockedRef.current = false;
            setStrategyState('watching_repeats');
        });
    }, [
        addLog,
        bot.logicType,
        calculateHedgeStakes,
        chart_store?.symbol,
        digits,
        isSignalRejectedByQualityFilters,
        startPollingContracts,
        tradingParams.repeatCount,
    ]);

    // Trading loop - inline analysis when bot is running (AFTER all functions are defined)
    useEffect(() => {
        if (false && isRunningRef.current && 
            !waitingForNextTradeRef.current && 
            activeContractsRef.current.length === 0 &&
            digits.length >= 10) {
            
            // INLINE ANALYSIS - runs directly when bot is running
            let shouldExecuteTrade = false;
            let analysisLog = '';

            switch (bot.logicType) {
                case BotLogicType.OVER_UNDER_NO_ANALYSIS:
                    shouldExecuteTrade = true;
                    analysisLog = '';
                    break;

                case BotLogicType.OVER_UNDER_1_DIGIT:
                    const lastDigit = digits[digits.length - 1];
                    shouldExecuteTrade = lastDigit === 4 || lastDigit === 5;
                    analysisLog = `Last 1 digit = ${lastDigit}`;
                    break;

                case BotLogicType.OVER_UNDER_2_DIGIT:
                    const last2Digits = digits.slice(-2);
                    const is44or55 = (last2Digits[0] === 4 && last2Digits[1] === 4) || 
                                    (last2Digits[0] === 5 && last2Digits[1] === 5);
                    shouldExecuteTrade = is44or55;
                    analysisLog = `Last 2 digits = ${last2Digits.join(',')}`;
                    break;

                case BotLogicType.OVER_UNDER_5:
                    const last5DigitsOU = digits.slice(-5);
                    // Custom analysis logic for 5 digits
                    shouldExecuteTrade = true; // Simplified for now
                    analysisLog = `Last 5 digits = ${last5DigitsOU.join(',')}`;
                    break;



                default:
                    return;
            }

            // Analysis complete - always log the analysis result
            addLog(analysisLog);

            // Execute trade if conditions are met
            if (shouldExecuteTrade) {
                waitingForNextTradeRef.current = true;

                if (!api_base || !api_base.api) {
                    addLog('API not initialized');
                    waitingForNextTradeRef.current = false;
                    return;
                }

                // Execute the trade
                executeTradeLogic(
                    bot.logicType,
                    currentStakeRef.current,
                    shouldExecuteTrade,
                    api_base
                ).then(contracts => {
                    if (contracts && contracts.length > 0) {
                        contracts.forEach(contract => {
                            const activeContract = {
                                id: contract.contract_id,
                                stake: contract.stake,
                                type: contract.contract_type,
                                barrier: contract.barrier,
                            };
                            
                            activeContractsRef.current.push(activeContract);
                            
                            // Use the bot skeleton's broadcast system for proper integration
                            const fullContractData = {
                                // Core contract fields that run panel expects
                                contract_id: contract.contract_id,
                                contract_type: contract.contract_type,
                                stake: contract.stake,
                                buy_price: contract.buy_price || contract.stake,
                                barrier: contract.barrier,
                                longcode: contract.longcode || '',
                                payout: contract.payout || 0,
                                
                                // Additional fields for TContractInfo compatibility
                                accountID: api_base?.account_info?.loginid || '',
                                symbol: 'R_100', // Volatility 100 Index
                                currency: 'USD', // Default currency
                                date_start: Math.floor(Date.now() / 1000),
                                purchase_time: Math.floor(Date.now() / 1000)
                            };
                            
                            // Notify run panel to track this specific contract
                            // This tells run panel which contracts belong to our AI bot
                            const contractForTracking = {
                                contract_id: contract.contract_id,
                                contract_type: contract.contract_type, 
                                buy_price: contract.buy_price || contract.stake,
                                longcode: contract.longcode || '',
                                accountID: api_base?.account_info?.loginid || ''
                            };
                            
                            // Use the same broadcast method as bot skeleton
                            observer.emit('bot.contract', contractForTracking);
                            
                            // Log purchase in competitor's exact format
                            const contractDescription = contract.contract_type === 'DIGITOVER' ? 
                                `Win payout if the last digit of Volatility 100 Index is strictly higher than ${contract.barrier} after 1 ticks.` : 
                                contract.contract_type === 'DIGITUNDER' ? 
                                `Win payout if the last digit of Volatility 100 Index is strictly lower than ${contract.barrier} after 1 ticks.` : 
                                contract.contract_type === 'DIGITEVEN' ? 'Win payout if the last digit of Volatility 100 Index is even after 1 ticks.' : 
                                'Win payout if the last digit of Volatility 100 Index is odd after 1 ticks.';
                            
                            addLog(contractDescription);
                        });
                        
                        // Start polling for Over/Under contracts (hedging)
                        if (bot.logicType.includes('OVER_UNDER')) {
                            startPollingContracts();
                        }
                    } else {
                        // No contracts returned
                        waitingForNextTradeRef.current = false;
                        addLog('Failed to execute trade - no contracts returned');
                    }
                }).catch(error => {
                    // Trade execution failed
                    addLog(`Trading error: ${error.message}`);
                    waitingForNextTradeRef.current = false;
                });
            } else {
                // No trade taken - conditions not met
                console.log(`⏸️ AI Bot Analysis - No Trade:`, { 
                    botType: bot.logicType, 
                    analysisLog,
                    reason: 'Conditions not met'
                });
            }
        }
    }, [digits, bot.logicType, addLog, subscribeToContract]);

    // Cleanup on unmount
    useEffect(() => {
        return () => {
            isRunningRef.current = false;
            contractSubscriptionsRef.current.clear();
        };
    }, []);

    return {
        botState,
        statistics,
        logs,
        strategyState,
        startTrading,
        stopTrading,
        resetStats,
    };
};
