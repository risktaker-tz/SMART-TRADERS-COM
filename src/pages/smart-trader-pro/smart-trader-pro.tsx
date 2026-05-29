import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { MarketSelector, Text } from '@/components/shared_ui';
import { api_base } from '@/external/bot-skeleton';
import { V2GetActiveToken } from '@/external/bot-skeleton/services/api/appId';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { useDigitStream } from '@/hooks/useDigitStream';
import { useStore } from '@/hooks/useStore';
import './smart-trader-pro.scss';

type TTradeFamily = 'matches-differs' | 'over-under' | 'even-odd';
type TDigitContract = 'DIGITMATCH' | 'DIGITDIFF' | 'DIGITOVER' | 'DIGITUNDER' | 'DIGITEVEN' | 'DIGITODD';
type TBotState = 'running' | 'stopped';
type TStrategy = 'manual' | 'hedge' | 'even-odd';

type TProposal = {
    askPrice: number;
    id: string;
    longcode: string;
    maxPayout: number;
    minStake: number;
    payout: number;
};

type TTradeLog = {
    id: string;
    message: string;
    tone?: 'success' | 'danger' | 'info';
    time: string;
};

type TStats = {
    losses: number;
    pnl: number;
    total: number;
    wins: number;
};

type TContractMeta = {
    groupId?: string;
    strategy: TStrategy;
};

type THedgeGroup = {
    expected: number;
    profit: number;
    processed: number;
};

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const BREAKOUT_DIGITS = new Set([4, 5]);

const CONTRACT_LABELS: Record<TDigitContract, string> = {
    DIGITMATCH: 'Matches',
    DIGITDIFF: 'Differs',
    DIGITOVER: 'Over',
    DIGITUNDER: 'Under',
    DIGITEVEN: 'Even',
    DIGITODD: 'Odd',
};

const CONTRACT_DESCRIPTIONS: Record<TDigitContract, string> = {
    DIGITMATCH: 'Win when the final tick digit equals your selected prediction.',
    DIGITDIFF: 'Win when the final tick digit is different from your selected prediction.',
    DIGITOVER: 'Win when the final tick digit is higher than your selected barrier.',
    DIGITUNDER: 'Win when the final tick digit is lower than your selected barrier.',
    DIGITEVEN: 'Win when the final tick digit is even.',
    DIGITODD: 'Win when the final tick digit is odd.',
};

const CONTRACTS_BY_FAMILY: Record<TTradeFamily, TDigitContract[]> = {
    'matches-differs': ['DIGITMATCH', 'DIGITDIFF'],
    'over-under': ['DIGITOVER', 'DIGITUNDER'],
    'even-odd': ['DIGITEVEN', 'DIGITODD'],
};

const getDigitPercentages = (digits: number[]) => {
    const sample = digits.slice(-1000);
    const counts = DIGITS.map(() => 0);

    sample.forEach(digit => {
        if (digit >= 0 && digit <= 9) counts[digit] += 1;
    });

    return counts.map(count => (sample.length ? (count / sample.length) * 100 : 0));
};

const shouldRunHedgeBreakout = (digits: number[], repeatCount: number) => {
    if (digits.length < repeatCount + 1) return false;

    const latestDigit = digits[digits.length - 1];
    const setupDigits = digits.slice(-(repeatCount + 1), -1);

    return setupDigits.every(digit => BREAKOUT_DIGITS.has(digit)) && !BREAKOUT_DIGITS.has(latestDigit);
};

const getParity = (digit: number) => (digit % 2 === 0 ? 'even' : 'odd');

const getDominantParity = (percentages: number[]) => {
    const topFour = percentages
        .map((percentage, digit) => ({ digit, percentage }))
        .sort((a, b) => b.percentage - a.percentage || a.digit - b.digit)
        .slice(0, 4);

    if (topFour.length < 4 || topFour.some(item => item.percentage <= 0)) return null;
    if (topFour.every(item => getParity(item.digit) === 'even')) return 'even';
    if (topFour.every(item => getParity(item.digit) === 'odd')) return 'odd';
    return null;
};

const isDigitInRank = (percentages: number[], digits: number[], rank: 'least' | 'top') => {
    const ranked = percentages
        .map((percentage, digit) => ({ digit, percentage }))
        .filter(item => item.percentage > 0)
        .sort((a, b) =>
            rank === 'top' ? b.percentage - a.percentage || a.digit - b.digit : a.percentage - b.percentage || a.digit - b.digit
        )
        .slice(0, 3);

    return ranked.some(item => digits.includes(item.digit));
};

const getMessagePayload = (message: any) => message?.data ?? message;

const SmartTraderPro = observer(() => {
    const { chart_store } = useStore();
    const { digits: streamDigits = [], quotes: streamQuotes = [], decimalPlaces, isLoading, error } = useDigitStream();
    const [tradeFamily, setTradeFamily] = useState<TTradeFamily>('matches-differs');
    const [contractType, setContractType] = useState<TDigitContract>('DIGITMATCH');
    const [selectedDigit, setSelectedDigit] = useState(5);
    const [stake, setStake] = useState('0.35');
    const [duration, setDuration] = useState('1');
    const [familyProposals, setFamilyProposals] = useState<Partial<Record<TDigitContract, TProposal>>>({});
    const [underProposal, setUnderProposal] = useState<TProposal | null>(null);
    const [overProposal, setOverProposal] = useState<TProposal | null>(null);
    const [isProposalLoading, setIsProposalLoading] = useState(false);
    const [isBuying, setIsBuying] = useState(false);
    const [hedgeEnabled, setHedgeEnabled] = useState(false);
    const [botState, setBotState] = useState<TBotState>('stopped');
    const [hedgeRepeatCount, setHedgeRepeatCount] = useState('2');
    const [martingale, setMartingale] = useState('');
    const [activeStake, setActiveStake] = useState(0.35);
    const [hedgeSkipTopThree, setHedgeSkipTopThree] = useState(false);
    const [hedgeSkipLeastThree, setHedgeSkipLeastThree] = useState(false);
    const [hedgeBalancePercentEnabled, setHedgeBalancePercentEnabled] = useState(false);
    const [hedgeBasePercent, setHedgeBasePercent] = useState('');
    const [hedgeRecoveryPercent, setHedgeRecoveryPercent] = useState('');
    const [hedgeUseRecoveryNext, setHedgeUseRecoveryNext] = useState(false);
    const [hedgeCompoundWinsEnabled, setHedgeCompoundWinsEnabled] = useState(false);
    const [hedgeCompoundProfit, setHedgeCompoundProfit] = useState(0);
    const [takeProfit, setTakeProfit] = useState('5');
    const [stopLoss, setStopLoss] = useState('10');
    const [evenOddEnabled, setEvenOddEnabled] = useState(false);
    const [evenOddState, setEvenOddState] = useState<TBotState>('stopped');
    const [evenOddRepeatCount, setEvenOddRepeatCount] = useState('4');
    const [evenOddWatchExtraBreakouts, setEvenOddWatchExtraBreakouts] = useState(false);
    const [evenOddMoreBreakouts, setEvenOddMoreBreakouts] = useState('1');
    const [evenOddSameDirection, setEvenOddSameDirection] = useState(false);
    const [evenOddBestMarket, setEvenOddBestMarket] = useState(false);
    const [evenOddMartingale, setEvenOddMartingale] = useState('');
    const [evenOddPercentOnLoss, setEvenOddPercentOnLoss] = useState('');
    const [evenOddTakeProfit, setEvenOddTakeProfit] = useState('5');
    const [evenOddStopLoss, setEvenOddStopLoss] = useState('10');
    const [evenOddLossStreak, setEvenOddLossStreak] = useState(0);
    const [evenOddUsePercentNext, setEvenOddUsePercentNext] = useState(false);
    const [evenOddSessionPnl, setEvenOddSessionPnl] = useState(0);
    const [logs, setLogs] = useState<TTradeLog[]>([]);
    const [stats, setStats] = useState<TStats>({ wins: 0, losses: 0, pnl: 0, total: 0 });
    const activeContractIdsRef = useRef<Set<number>>(new Set());
    const contractMetaRef = useRef<Map<number, TContractMeta>>(new Map());
    const hedgeGroupsRef = useRef<Map<string, THedgeGroup>>(new Map());
    const processedContractsRef = useRef<Set<number>>(new Set());
    const lastHedgeSignalRef = useRef<string | null>(null);
    const evenOddSetupRef = useRef<{ breakouts: number; parity: 'even' | 'odd' } | null>(null);
    const evenOddLastSignalRef = useRef<string | null>(null);
    const botStateRef = useRef<TBotState>('stopped');
    const evenOddStateRef = useRef<TBotState>('stopped');
    const activeStakeRef = useRef(0.35);

    const symbol = chart_store?.symbol || 'R_100';
    const accountInfo = api_base?.account_info as { balance?: number | string; currency?: string; loginid?: string } | undefined;
    const currency = accountInfo?.currency || localStorage.getItem('currency') || 'USD';
    const isAuthenticated = Boolean(V2GetActiveToken());
    const digits = Array.isArray(streamDigits) ? streamDigits : [];
    const quotes = Array.isArray(streamQuotes) ? streamQuotes : [];
    const latestQuote = quotes[quotes.length - 1];
    const currentPrice = Number.isFinite(latestQuote) ? latestQuote.toFixed(decimalPlaces ?? 2) : 'Loading...';
    const latestDigit = digits.length ? digits[digits.length - 1] : null;
    const percentages = useMemo(() => getDigitPercentages(digits), [digits]);
    const maxPercentage = Math.max(...percentages);
    const minPositivePercentage = Math.min(...percentages.filter(value => value > 0));
    const numericStake = Number(stake);
    const numericDuration = Math.max(1, Number(duration) || 1);
    const numericHedgeRepeatCount = Math.max(1, Math.min(20, Number(hedgeRepeatCount) || 2));
    const numericEvenOddRepeatCount = Math.max(2, Math.min(20, Number(evenOddRepeatCount) || 4));
    const numericEvenOddBreakoutTarget = evenOddWatchExtraBreakouts
        ? 1 + Math.max(1, Math.min(20, Number(evenOddMoreBreakouts) || 1))
        : 1;
    const canUseBarrier = !['DIGITEVEN', 'DIGITODD'].includes(contractType);
    const activeFamilyContracts = CONTRACTS_BY_FAMILY[tradeFamily] || CONTRACTS_BY_FAMILY['matches-differs'];
    const proposal = familyProposals[contractType] || null;
    const dominantParity = getDominantParity(percentages);
    const accountBalance = Number(accountInfo?.balance || api_base?.account_info?.balance || 0);
    const hedgeFrequencySkipReason = useMemo(() => {
        if (hedgeSkipTopThree && isDigitInRank(percentages, [4, 5], 'top')) return '4/5 is inside the top-three digit frequency filter.';
        if (hedgeSkipLeastThree && isDigitInRank(percentages, [4, 5], 'least')) return '4/5 is inside the least-three digit frequency filter.';
        return '';
    }, [hedgeSkipLeastThree, hedgeSkipTopThree, percentages]);
    const hedgeLegStake = useMemo(() => {
        const baseStake = Math.max(0.35, Number(stake) || 0.35);

        if (hedgeBalancePercentEnabled) {
            if (accountBalance > 0 && accountBalance < 0.7) return 0;

            const basePercent = Number(hedgeBasePercent);
            const recoveryPercent = Number(hedgeRecoveryPercent);
            const chosenPercent =
                hedgeUseRecoveryNext && Number.isFinite(recoveryPercent) && recoveryPercent > 0
                    ? recoveryPercent
                    : Number.isFinite(basePercent) && basePercent > 0
                      ? basePercent
                      : 0;

            if (!chosenPercent) return 0.35;

            const pairBudget = (accountBalance * chosenPercent) / 100;
            return Number((pairBudget >= 0.7 ? pairBudget / 2 : 0.35).toFixed(2));
        }

        if (hedgeCompoundWinsEnabled) return Number(Math.max(0.35, baseStake + hedgeCompoundProfit).toFixed(2));

        return activeStake;
    }, [
        accountBalance,
        activeStake,
        hedgeBalancePercentEnabled,
        hedgeBasePercent,
        hedgeCompoundProfit,
        hedgeCompoundWinsEnabled,
        hedgeRecoveryPercent,
        hedgeUseRecoveryNext,
        stake,
    ]);
    const evenOddTradeParity = dominantParity
        ? evenOddSameDirection
            ? dominantParity === 'even'
                ? 'odd'
                : 'even'
            : dominantParity
        : null;
    const evenOddContractType: TDigitContract | null =
        evenOddTradeParity === 'even' ? 'DIGITEVEN' : evenOddTradeParity === 'odd' ? 'DIGITODD' : null;
    const evenOddActiveStake = useMemo(() => {
        const baseStake = Number(stake) || 0;
        const percentOnLoss = Number(evenOddPercentOnLoss);
        const multiplier = Number(evenOddMartingale);
        const balance = Number(api_base?.account_info?.balance || 0);

        if (evenOddUsePercentNext && Number.isFinite(percentOnLoss) && percentOnLoss > 0 && balance > 0) {
            return Number(((balance * percentOnLoss) / 100).toFixed(2));
        }

        if (Number.isFinite(multiplier) && multiplier > 0 && evenOddLossStreak > 0) {
            return Number((baseStake * Math.pow(multiplier, evenOddLossStreak)).toFixed(2));
        }

        return baseStake;
    }, [evenOddLossStreak, evenOddMartingale, evenOddPercentOnLoss, evenOddUsePercentNext, stake]);
    const isStrategyMode =
        (tradeFamily === 'over-under' && hedgeEnabled) || (tradeFamily === 'even-odd' && evenOddEnabled);
    const isStrategyRunning =
        (tradeFamily === 'over-under' && botState === 'running') || (tradeFamily === 'even-odd' && evenOddState === 'running');
    const recentParity = digits.slice(-6).map(digit => getParity(digit));

    useEffect(() => {
        botStateRef.current = botState;
    }, [botState]);

    useEffect(() => {
        evenOddStateRef.current = evenOddState;
    }, [evenOddState]);

    useEffect(() => {
        activeStakeRef.current = hedgeLegStake;
    }, [hedgeLegStake]);

    const addLog = useCallback((message: string, tone: TTradeLog['tone'] = 'info') => {
        const time = new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            hour12: false,
            minute: '2-digit',
            second: '2-digit',
        });

        setLogs(prev => [{ id: `${Date.now()}-${Math.random()}`, message, tone, time }, ...prev].slice(0, 80));
    }, []);

    const resetStats = useCallback(() => {
        activeContractIdsRef.current.clear();
        processedContractsRef.current.clear();
        contractMetaRef.current.clear();
        hedgeGroupsRef.current.clear();
        evenOddSetupRef.current = null;
        evenOddLastSignalRef.current = null;
        setStats({ wins: 0, losses: 0, pnl: 0, total: 0 });
        setEvenOddLossStreak(0);
        setEvenOddSessionPnl(0);
        setEvenOddUsePercentNext(false);
        setActiveStake(Math.max(0.35, Number(stake) || 0.35));
        setLogs([]);
        addLog('Smart Trader Pro statistics reset.');
    }, [addLog, stake]);

    const ensureApiReady = useCallback(async () => {
        if (!isAuthenticated) {
            throw new Error('Please log in to SMART TRADERS first.');
        }

        await api_base.init();

        if (!api_base.api) {
            throw new Error('Deriv connection is not ready yet.');
        }

        if (!api_base.is_authorized) {
            await api_base.authorizeAndSubscribe();
        }

        return api_base.api;
    }, [isAuthenticated]);

    const requestProposal = useCallback(
        async (type: TDigitContract, amount = numericStake, barrier = selectedDigit): Promise<TProposal | null> => {
            if (!Number.isFinite(amount) || amount < 0.35 || !symbol) return null;

            const api = await ensureApiReady();
            const request: Record<string, unknown> = {
                proposal: 1,
                amount,
                basis: 'stake',
                contract_type: type,
                currency,
                duration: numericDuration,
                duration_unit: 't',
                symbol,
            };

            if (!['DIGITEVEN', 'DIGITODD'].includes(type)) {
                request.barrier = String(barrier);
            }

            const response = await api.send(request);

            if ((response as any)?.error) {
                throw new Error((response as any).error.message || 'Proposal failed');
            }

            const rawProposal = (response as any)?.proposal;
            if (!rawProposal?.id) return null;

            return {
                id: rawProposal.id,
                askPrice: Number(rawProposal.ask_price || amount),
                payout: Number(rawProposal.payout || 0),
                longcode: rawProposal.longcode || '',
                minStake: Number(rawProposal.validation_params?.stake?.min || 0),
                maxPayout: Number(rawProposal.validation_params?.payout?.max || 0),
            };
        },
        [currency, ensureApiReady, numericDuration, numericStake, selectedDigit, symbol]
    );

    useEffect(() => {
        let isCancelled = false;
        const timer = window.setTimeout(async () => {
            if (!isAuthenticated || !Number.isFinite(numericStake) || numericStake < 0.35) {
                setFamilyProposals({});
                setUnderProposal(null);
                setOverProposal(null);
                return;
            }

            setIsProposalLoading(true);
            try {
                const [manualEntries, under, over] = await Promise.all([
                    Promise.all(
                        activeFamilyContracts.map(async type => {
                            const payout = await requestProposal(type);
                            return [type, payout] as const;
                        })
                    ),
                    requestProposal('DIGITUNDER', hedgeLegStake, 4),
                    requestProposal('DIGITOVER', hedgeLegStake, 5),
                ]);

                if (!isCancelled) {
                    setFamilyProposals(
                        manualEntries.reduce<Partial<Record<TDigitContract, TProposal>>>((next, [type, payout]) => {
                            if (payout) next[type] = payout;
                            return next;
                        }, {})
                    );
                    setUnderProposal(under);
                    setOverProposal(over);
                }
            } catch (proposalError: any) {
                if (!isCancelled) {
                    setFamilyProposals({});
                    setUnderProposal(null);
                    setOverProposal(null);
                    addLog(proposalError?.message || 'Could not load live payout.', 'danger');
                }
            } finally {
                if (!isCancelled) setIsProposalLoading(false);
            }
        }, 250);

        return () => {
            isCancelled = true;
            window.clearTimeout(timer);
        };
    }, [activeFamilyContracts, addLog, hedgeLegStake, isAuthenticated, numericStake, requestProposal]);

    const trackContract = useCallback(
        (contractId?: number, buyPrice?: number, longcode?: string, meta: TContractMeta = { strategy: 'manual' }) => {
            if (!contractId) return;

            activeContractIdsRef.current.add(contractId);
            contractMetaRef.current.set(contractId, meta);
            globalObserver.emit('bot.contract', {
                accountID: accountInfo?.loginid || '',
                buy_price: buyPrice,
                contract_id: contractId,
                longcode: longcode || '',
            });

            api_base.api
                ?.send({
                    proposal_open_contract: 1,
                    contract_id: contractId,
                    subscribe: 1,
                })
                .catch(() => undefined);
        },
        [accountInfo?.loginid]
    );

    const handleContractUpdate = useCallback(
        (contract: any) => {
            const contractId = Number(contract?.contract_id);
            if (!contractId || !activeContractIdsRef.current.has(contractId)) return;
            if (!contract?.is_sold && !contract?.is_expired && contract?.status === 'open') return;
            if (processedContractsRef.current.has(contractId)) return;

            processedContractsRef.current.add(contractId);
            activeContractIdsRef.current.delete(contractId);

            const profit = Number(contract?.profit || 0);
            const isWin = profit > 0;
            const meta = contractMetaRef.current.get(contractId);
            contractMetaRef.current.delete(contractId);

            setStats(prev => {
                const nextPnl = prev.pnl + profit;
                const next = {
                    wins: prev.wins + (isWin ? 1 : 0),
                    losses: prev.losses + (isWin ? 0 : 1),
                    pnl: nextPnl,
                    total: prev.total + 1,
                };

                const tp = Number(takeProfit);
                const sl = Math.abs(Number(stopLoss));
                if (botStateRef.current === 'running') {
                    if (Number.isFinite(tp) && tp > 0 && nextPnl >= tp) {
                        setBotState('stopped');
                        addLog(`Take profit reached: ${nextPnl.toFixed(2)} ${currency}.`, 'success');
                    } else if (Number.isFinite(sl) && sl > 0 && nextPnl <= -sl) {
                        setBotState('stopped');
                        addLog(`Stop loss reached: ${nextPnl.toFixed(2)} ${currency}.`, 'danger');
                    }
                }

                return next;
            });

            if (meta?.strategy === 'hedge' && meta.groupId) {
                const group = hedgeGroupsRef.current.get(meta.groupId);
                if (group) {
                    group.profit = Number((group.profit + profit).toFixed(2));
                    group.processed += 1;

                    if (group.processed >= group.expected) {
                        hedgeGroupsRef.current.delete(meta.groupId);
                        const hedgeWon = group.profit >= 0;

                        setActiveStake(prev => {
                            if (hedgeWon) return Math.max(0.35, Number(stake) || 0.35);
                            const multiplier = Number(martingale);
                            return martingale.trim() && Number.isFinite(multiplier) && multiplier > 0
                                ? Math.max(0.35, prev * multiplier)
                                : prev;
                        });
                        setHedgeUseRecoveryNext(!hedgeWon && Boolean(hedgeRecoveryPercent.trim()));
                        setHedgeCompoundProfit(prev => {
                            if (!hedgeCompoundWinsEnabled) return 0;
                            if (!hedgeWon) return 0;
                            return Number(Math.max(0, prev + group.profit).toFixed(2));
                        });

                        addLog(
                            `4/5 hedge ${hedgeWon ? 'closed positive' : 'lost'} ${group.profit.toFixed(2)} ${currency}.`,
                            hedgeWon ? 'success' : 'danger'
                        );
                    }
                }
                return;
            }

            if (meta?.strategy === 'even-odd') {
                setEvenOddSessionPnl(prev => {
                    const nextPnl = Number((prev + profit).toFixed(2));
                    const tp = Number(evenOddTakeProfit);
                    const sl = Math.abs(Number(evenOddStopLoss));

                    if (evenOddStateRef.current === 'running') {
                        if (Number.isFinite(tp) && tp > 0 && nextPnl >= tp) {
                            setEvenOddState('stopped');
                            evenOddSetupRef.current = null;
                            addLog(`Even/Odd take profit reached: ${nextPnl.toFixed(2)} ${currency}.`, 'success');
                        } else if (Number.isFinite(sl) && sl > 0 && nextPnl <= -sl) {
                            setEvenOddState('stopped');
                            evenOddSetupRef.current = null;
                            addLog(`Even/Odd stop loss reached: ${nextPnl.toFixed(2)} ${currency}.`, 'danger');
                        }
                    }

                    return nextPnl;
                });

                if (isWin) {
                    setEvenOddLossStreak(0);
                    setEvenOddUsePercentNext(false);
                } else {
                    setEvenOddLossStreak(prev => prev + 1);
                    setEvenOddUsePercentNext(Boolean(evenOddPercentOnLoss.trim()));
                }

                addLog(
                    `Even/Odd ${isWin ? 'won' : 'lost'} ${profit.toFixed(2)} ${currency}.`,
                    isWin ? 'success' : 'danger'
                );
                return;
            }

            setActiveStake(prev => {
                if (isWin) return Math.max(0.35, Number(stake) || 0.35);
                const multiplier = Number(martingale);
                return martingale.trim() && Number.isFinite(multiplier) && multiplier > 0 ? Math.max(0.35, prev * multiplier) : prev;
            });

            addLog(
                `${contract?.contract_type || 'Digit contract'} ${isWin ? 'won' : 'lost'} ${profit.toFixed(2)} ${currency}.`,
                isWin ? 'success' : 'danger'
            );
        },
        [
            addLog,
            currency,
            evenOddPercentOnLoss,
            evenOddStopLoss,
            evenOddTakeProfit,
            hedgeCompoundWinsEnabled,
            hedgeRecoveryPercent,
            martingale,
            stake,
            stopLoss,
            takeProfit,
        ]
    );

    useEffect(() => {
        if (!api_base.api) return undefined;

        const subscription = api_base.api.onMessage().subscribe((message: any) => {
            const payload = getMessagePayload(message);
            if (payload?.msg_type === 'proposal_open_contract' || payload?.proposal_open_contract) {
                handleContractUpdate(payload.proposal_open_contract);
            }
        });

        return () => subscription?.unsubscribe?.();
    }, [handleContractUpdate]);

    useEffect(() => {
        if (!api_base.api) return undefined;

        const interval = window.setInterval(() => {
            activeContractIdsRef.current.forEach(contractId => {
                api_base.api
                    ?.send({
                        proposal_open_contract: 1,
                        contract_id: contractId,
                    })
                    .then((response: any) => handleContractUpdate(response?.proposal_open_contract))
                    .catch(() => undefined);
            });
        }, 1200);

        return () => window.clearInterval(interval);
    }, [handleContractUpdate]);

    const buyFromProposal = useCallback(
        async (currentProposal: TProposal | null, type: TDigitContract) => {
            if (!currentProposal) return;

            setIsBuying(true);
            try {
                const api = await ensureApiReady();
                const response = await api.send({ buy: currentProposal.id, price: String(currentProposal.askPrice) });

                if ((response as any)?.error) {
                    throw new Error((response as any).error.message || 'Purchase failed');
                }

                const buy = (response as any)?.buy;
                trackContract(Number(buy?.contract_id), Number(buy?.buy_price || currentProposal.askPrice), buy?.longcode);
                addLog(`${CONTRACT_LABELS[type]} trade entered at ${currentProposal.askPrice.toFixed(2)} ${currency}.`, 'success');
            } catch (buyError: any) {
                addLog(buyError?.message || 'Purchase failed.', 'danger');
            } finally {
                setIsBuying(false);
            }
        },
        [addLog, currency, ensureApiReady, trackContract]
    );

    const buyHedgePair = useCallback(async () => {
        if (isBuying) return;

        setIsBuying(true);
        try {
            const amount = activeStakeRef.current;
            if (amount < 0.35) {
                throw new Error('Balance is too low for the 0.70 USD hedge pair minimum.');
            }
            const [under, over] = await Promise.all([
                requestProposal('DIGITUNDER', amount, 4),
                requestProposal('DIGITOVER', amount, 5),
            ]);

            if (!under || !over) throw new Error('Could not prepare hedge pair.');

            const api = await ensureApiReady();
            const [underBuy, overBuy] = await Promise.all([
                api.send({ buy: under.id, price: String(under.askPrice) }),
                api.send({ buy: over.id, price: String(over.askPrice) }),
            ]);

            const groupId = `hedge-${Date.now()}-${Math.random()}`;
            hedgeGroupsRef.current.set(groupId, { expected: 2, processed: 0, profit: 0 });
            trackContract(
                Number((underBuy as any)?.buy?.contract_id),
                Number((underBuy as any)?.buy?.buy_price || under.askPrice),
                (underBuy as any)?.buy?.longcode,
                { groupId, strategy: 'hedge' }
            );
            trackContract(
                Number((overBuy as any)?.buy?.contract_id),
                Number((overBuy as any)?.buy?.buy_price || over.askPrice),
                (overBuy as any)?.buy?.longcode,
                { groupId, strategy: 'hedge' }
            );
            addLog(`4/5 hedge pair entered at ${amount.toFixed(2)} ${currency} each.`, 'success');
        } catch (hedgeError: any) {
            addLog(hedgeError?.message || 'Hedge pair purchase failed.', 'danger');
        } finally {
            setIsBuying(false);
        }
    }, [addLog, currency, ensureApiReady, isBuying, requestProposal, trackContract]);

    useEffect(() => {
        if (!hedgeEnabled || botState !== 'running') return;
        if (!shouldRunHedgeBreakout(digits, numericHedgeRepeatCount)) return;

        const signalKey = `${symbol}-${digits.length}-${digits[digits.length - 1]}`;
        if (lastHedgeSignalRef.current === signalKey) return;

        lastHedgeSignalRef.current = signalKey;
        if (hedgeFrequencySkipReason) {
            addLog(`${symbol}: hedge setup skipped. ${hedgeFrequencySkipReason}`);
            return;
        }

        addLog(`${symbol}: 4/5 breakout confirmed. Buying Under 4 and Over 5 together.`);
        buyHedgePair();
    }, [addLog, botState, buyHedgePair, digits, hedgeEnabled, hedgeFrequencySkipReason, numericHedgeRepeatCount, symbol]);

    const buyEvenOddSignal = useCallback(async () => {
        if (!evenOddContractType || isBuying || evenOddActiveStake < 0.35) return;

        setIsBuying(true);
        try {
            const currentProposal = await requestProposal(evenOddContractType, evenOddActiveStake);
            if (!currentProposal) throw new Error('Could not prepare Even/Odd proposal.');

            const api = await ensureApiReady();
            const response = await api.send({ buy: currentProposal.id, price: String(currentProposal.askPrice) });

            if ((response as any)?.error) {
                throw new Error((response as any).error.message || 'Even/Odd purchase failed');
            }

            const buy = (response as any)?.buy;
            trackContract(
                Number(buy?.contract_id),
                Number(buy?.buy_price || currentProposal.askPrice),
                buy?.longcode,
                { strategy: 'even-odd' }
            );
            addLog(
                `${CONTRACT_LABELS[evenOddContractType]} breakout trade entered at ${evenOddActiveStake.toFixed(2)} ${currency}.`,
                'success'
            );
        } catch (evenOddError: any) {
            addLog(evenOddError?.message || 'Even/Odd purchase failed.', 'danger');
        } finally {
            setIsBuying(false);
        }
    }, [addLog, currency, ensureApiReady, evenOddActiveStake, evenOddContractType, isBuying, requestProposal, trackContract]);

    useEffect(() => {
        if (
            tradeFamily !== 'even-odd' ||
            !evenOddEnabled ||
            evenOddState !== 'running' ||
            isBuying ||
            !dominantParity ||
            !evenOddContractType
        ) {
            return;
        }

        if (latestDigit === null || digits.length < numericEvenOddRepeatCount + 1) return;

        const setupParity = dominantParity === 'even' ? 'odd' : 'even';
        const latestParity = getParity(latestDigit);
        const signalKey = `${symbol}-${digits.length}-${latestDigit}`;
        if (evenOddLastSignalRef.current === signalKey) return;

        const setupDigits = digits.slice(-numericEvenOddRepeatCount);
        if (!evenOddSetupRef.current || evenOddSetupRef.current.parity !== dominantParity) {
            if (setupDigits.every(digit => getParity(digit) === setupParity)) {
                evenOddSetupRef.current = { breakouts: 0, parity: dominantParity };
                addLog(
                    `Even/Odd setup found: ${numericEvenOddRepeatCount} ${setupParity.toUpperCase()} ticks. Waiting for ${dominantParity.toUpperCase()} breakout.`
                );
            }
            return;
        }

        if (latestParity !== dominantParity) return;

        evenOddLastSignalRef.current = signalKey;
        const nextBreakouts = evenOddSetupRef.current.breakouts + 1;
        evenOddSetupRef.current = { breakouts: nextBreakouts, parity: dominantParity };

        if (nextBreakouts < numericEvenOddBreakoutTarget) {
            addLog(
                `${dominantParity.toUpperCase()} breakout ${nextBreakouts}/${numericEvenOddBreakoutTarget}. Waiting for next breakout.`
            );
            return;
        }

        evenOddSetupRef.current = null;
        addLog(`${dominantParity.toUpperCase()} breakout target hit. Executing ${CONTRACT_LABELS[evenOddContractType]} trade.`);
        buyEvenOddSignal();
    }, [
        addLog,
        buyEvenOddSignal,
        digits,
        dominantParity,
        evenOddContractType,
        evenOddEnabled,
        evenOddState,
        isBuying,
        latestDigit,
        numericEvenOddBreakoutTarget,
        numericEvenOddRepeatCount,
        symbol,
        tradeFamily,
    ]);

    const handleFamilyChange = (nextFamily: TTradeFamily) => {
        setTradeFamily(nextFamily);
        if (nextFamily === 'matches-differs') setContractType('DIGITMATCH');
        if (nextFamily === 'over-under') setContractType('DIGITOVER');
        if (nextFamily === 'even-odd') setContractType('DIGITEVEN');
    };

    const handleStrategyAction = () => {
        if (tradeFamily === 'over-under') {
            if (!hedgeEnabled) return;

            if (botState === 'running') {
                setBotState('stopped');
                addLog('4/5 breakout hedge stopped.');
                return;
            }

            lastHedgeSignalRef.current = null;
            setActiveStake(Math.max(0.35, Number(stake) || 0.35));
            setBotState('running');
            addLog('4/5 breakout hedge running. Waiting for a live setup.');
            return;
        }

        if (tradeFamily === 'even-odd') {
            if (!evenOddEnabled) return;

            if (evenOddState === 'running') {
                setEvenOddState('stopped');
                evenOddSetupRef.current = null;
                addLog('Even/Odd breakout stopped.');
                return;
            }

            evenOddSetupRef.current = null;
            evenOddLastSignalRef.current = null;
            setEvenOddState('running');
            addLog('Even/Odd breakout running. Waiting for distribution, setup streak, then breakout.');
        }
    };

    const predictionText = useMemo(() => {
        if (contractType === 'DIGITEVEN') return 'Last digit of the price will be even.';
        if (contractType === 'DIGITODD') return 'Last digit of the price will be odd.';
        if (contractType === 'DIGITMATCH') return `Last digit of the price will match ${selectedDigit}.`;
        if (contractType === 'DIGITDIFF') return `Last digit of the price will differ from ${selectedDigit}.`;
        if (contractType === 'DIGITOVER') return `Last digit of the price will be over ${selectedDigit}.`;
        return `Last digit of the price will be under ${selectedDigit}.`;
    }, [contractType, selectedDigit]);

    return (
        <div className='smart-trader-pro'>
            <header className='smart-trader-pro__topbar'>
                <Text as='h1' size='m' weight='bold' className='smart-trader-pro__title'>
                    Smart Trader Pro
                </Text>
            </header>

            <div className='smart-trader-pro__mode-tabs'>
                <button className={tradeFamily === 'matches-differs' ? 'is-active' : ''} onClick={() => handleFamilyChange('matches-differs')}>
                    Matches/Differs
                </button>
                <button className={tradeFamily === 'over-under' ? 'is-active' : ''} onClick={() => handleFamilyChange('over-under')}>
                    Over/Under
                </button>
                <button className={tradeFamily === 'even-odd' ? 'is-active' : ''} onClick={() => handleFamilyChange('even-odd')}>
                    Even/Odd
                </button>
            </div>

            <main className='smart-trader-pro__workspace'>
                <section className='smart-trader-pro__trade-card'>
                    <div className='smart-trader-pro__market-row'>
                        <MarketSelector />
                    </div>

                    <div className='smart-trader-pro__price-panel'>
                        <div className='smart-trader-pro__price'>{currentPrice}</div>
                        <div className='smart-trader-pro__last-digit'>
                            <span>Last digit</span>
                            <strong>{latestDigit ?? '-'}</strong>
                        </div>
                        {isLoading && <Text size='xxs'>Loading live ticks...</Text>}
                        {error && (
                            <Text size='xxs' color='loss-danger'>
                                {error}
                            </Text>
                        )}
                    </div>

                    <div className='smart-trader-pro__digits'>
                        <Text size='xs' color='less-prominent'>
                            Last digit prediction
                        </Text>
                        <div className='smart-trader-pro__digit-grid'>
                            {DIGITS.map(digit => {
                                const percentage = percentages[digit] || 0;
                                const isHot = percentage > 0 && percentage === maxPercentage;
                                const isCold =
                                    percentage > 0 &&
                                    percentage === minPositivePercentage &&
                                    maxPercentage !== minPositivePercentage;

                                return (
                                    <button
                                        key={digit}
                                        className={[
                                            digit === selectedDigit ? 'is-selected' : '',
                                            digit === latestDigit ? 'is-current' : '',
                                            isHot ? 'is-hot' : '',
                                            isCold ? 'is-cold' : '',
                                        ].join(' ')}
                                        disabled={!canUseBarrier}
                                        onClick={() => setSelectedDigit(digit)}
                                    >
                                        <strong>{digit}</strong>
                                        <span>{percentage.toFixed(1)}%</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className='smart-trader-pro__contract-panels'>
                        {activeFamilyContracts.map(type => {
                            const isActive = contractType === type;

                            return (
                                <button
                                    key={type}
                                    className={isActive ? 'is-active' : ''}
                                    onClick={() => setContractType(type)}
                                >
                                    <span>{CONTRACT_LABELS[type]}</span>
                                    <strong>
                                        {isActive && isProposalLoading
                                            ? 'Loading payout...'
                                            : isActive && proposal
                                              ? `${proposal.payout.toFixed(2)} ${currency}`
                                              : 'Select contract'}
                                    </strong>
                                    <em>{CONTRACT_DESCRIPTIONS[type]}</em>
                                </button>
                            );
                        })}
                    </div>

                    <div className='smart-trader-pro__inputs'>
                        <label>
                            <span>Stake</span>
                            <input min='0.35' step='0.01' type='number' value={stake} onChange={event => setStake(event.target.value)} />
                            <em>{currency}</em>
                        </label>
                        <label>
                            <span>Duration</span>
                            <input min='1' step='1' type='number' value={duration} onChange={event => setDuration(event.target.value)} />
                            <em>Ticks</em>
                        </label>
                    </div>

                    <div className='smart-trader-pro__prediction'>
                        <Text size='xs' color='less-prominent'>
                            Prediction
                        </Text>
                        <Text size='xs' weight='bold'>
                            {predictionText}
                        </Text>
                    </div>

                    <div className='smart-trader-pro__buy-row'>
                        <div>
                            <span>Payout</span>
                            <strong>
                                {isProposalLoading ? '...' : proposal ? `${proposal.payout.toFixed(2)} ${currency}` : '-'}
                            </strong>
                        </div>
                        <button
                            disabled={
                                isBuying ||
                                !isAuthenticated ||
                                (isStrategyMode ? false : !proposal)
                            }
                            onClick={() => {
                                if (isStrategyMode) {
                                    handleStrategyAction();
                                    return;
                                }
                                buyFromProposal(proposal, contractType);
                            }}
                        >
                            {isBuying
                                ? 'Sending...'
                                : isStrategyMode
                                  ? isStrategyRunning
                                      ? 'Stop strategy'
                                      : 'Start/Run strategy'
                                  : `Buy @ ${(proposal?.askPrice || numericStake || 0).toFixed(2)} ${currency}`}
                        </button>
                    </div>
                </section>

                <aside className='smart-trader-pro__side'>
                    {tradeFamily === 'over-under' && (
                    <section className='smart-trader-pro__bot-card'>
                        <div>
                            <Text size='s' weight='bold'>
                                4/5 Breakout Hedge
                            </Text>
                            <Text size='xxs' color='less-prominent'>
                                Buys Under 4 and Over 5 together after the configured 4/5 setup breaks.
                            </Text>
                        </div>
                        <label className='smart-trader-pro__toggle'>
                            <input
                                checked={hedgeEnabled}
                                type='checkbox'
                                onChange={event => {
                                    setHedgeEnabled(event.target.checked);
                                    if (!event.target.checked) {
                                        setBotState('stopped');
                                        lastHedgeSignalRef.current = null;
                                    }
                                }}
                            />
                            <span>Strategy On/Off</span>
                        </label>
                        <div className='smart-trader-pro__hedge-payouts'>
                            <span>Under 4: {underProposal ? `${underProposal.payout.toFixed(2)} ${currency}` : '-'}</span>
                            <span>Over 5: {overProposal ? `${overProposal.payout.toFixed(2)} ${currency}` : '-'}</span>
                            <span>Stake: {hedgeLegStake > 0 ? `${hedgeLegStake.toFixed(2)} ${currency}` : 'Blocked'}</span>
                            <span>Status: {botState === 'running' ? 'Running' : hedgeEnabled ? 'Ready' : 'Off'}</span>
                        </div>
                        <div className='smart-trader-pro__inputs smart-trader-pro__inputs--stacked'>
                            <label>
                                <span>Repeat 4/5 ticks</span>
                                <input min='1' max='20' step='1' type='number' value={hedgeRepeatCount} onChange={event => setHedgeRepeatCount(event.target.value)} />
                            </label>
                            <label>
                                <span>Martingale</span>
                                <input min='1' step='0.1' type='number' value={martingale} onChange={event => setMartingale(event.target.value)} placeholder='Blank = off' />
                            </label>
                            <label>
                                <span>Base % balance</span>
                                <input
                                    disabled={!hedgeBalancePercentEnabled}
                                    min='0'
                                    step='0.1'
                                    type='number'
                                    value={hedgeBasePercent}
                                    onChange={event => setHedgeBasePercent(event.target.value)}
                                    placeholder='Blank = min'
                                />
                            </label>
                            <label>
                                <span>Recovery %</span>
                                <input
                                    disabled={!hedgeBalancePercentEnabled}
                                    min='0'
                                    step='0.1'
                                    type='number'
                                    value={hedgeRecoveryPercent}
                                    onChange={event => setHedgeRecoveryPercent(event.target.value)}
                                    placeholder='After loss'
                                />
                            </label>
                            <label>
                                <span>Take profit</span>
                                <input min='0' step='0.01' type='number' value={takeProfit} onChange={event => setTakeProfit(event.target.value)} />
                            </label>
                            <label>
                                <span>Stop loss</span>
                                <input min='0' step='0.01' type='number' value={stopLoss} onChange={event => setStopLoss(event.target.value)} />
                            </label>
                        </div>
                        <label className='smart-trader-pro__toggle'>
                            <input checked={hedgeSkipTopThree} type='checkbox' onChange={event => setHedgeSkipTopThree(event.target.checked)} />
                            <span>Skip top-3 4/5</span>
                        </label>
                        <label className='smart-trader-pro__toggle'>
                            <input checked={hedgeSkipLeastThree} type='checkbox' onChange={event => setHedgeSkipLeastThree(event.target.checked)} />
                            <span>Skip least-3 4/5</span>
                        </label>
                        <label className='smart-trader-pro__toggle'>
                            <input
                                checked={hedgeBalancePercentEnabled}
                                type='checkbox'
                                onChange={event => setHedgeBalancePercentEnabled(event.target.checked)}
                            />
                            <span>Balance % staking</span>
                        </label>
                        <label className='smart-trader-pro__toggle'>
                            <input
                                checked={hedgeCompoundWinsEnabled}
                                type='checkbox'
                                onChange={event => {
                                    setHedgeCompoundWinsEnabled(event.target.checked);
                                    if (!event.target.checked) setHedgeCompoundProfit(0);
                                }}
                            />
                            <span>Compound wins</span>
                        </label>
                        <div className='smart-trader-pro__bot-actions'>
                            <button
                                className={botState === 'running' ? 'is-stop' : ''}
                                disabled={!isAuthenticated || isBuying || !hedgeEnabled}
                                onClick={() => {
                                    handleStrategyAction();
                                }}
                            >
                                {botState === 'running' ? 'Stop bot' : 'Start bot'}
                            </button>
                            <button disabled={!isAuthenticated || isBuying} onClick={buyHedgePair}>
                                Buy hedge now
                            </button>
                        </div>
                    </section>
                    )}

                    {tradeFamily === 'even-odd' && (
                        <section className='smart-trader-pro__bot-card'>
                            <div>
                                <Text size='s' weight='bold'>
                                    Even/Odd Breakout
                                </Text>
                                <Text size='xxs' color='less-prominent'>
                                    Watches the top-four digit distribution, waits for an opposite-parity streak, then buys on the configured breakout.
                                </Text>
                            </div>
                            <label className='smart-trader-pro__toggle'>
                                <input
                                    checked={evenOddEnabled}
                                    type='checkbox'
                                    onChange={event => {
                                        setEvenOddEnabled(event.target.checked);
                                        if (!event.target.checked) {
                                            setEvenOddState('stopped');
                                            evenOddSetupRef.current = null;
                                            evenOddLastSignalRef.current = null;
                                        }
                                    }}
                                />
                                <span>Strategy On/Off</span>
                            </label>
                            <div className='smart-trader-pro__hedge-payouts'>
                                <span>Distribution: {dominantParity ? dominantParity.toUpperCase() : 'Waiting'}</span>
                                <span>Trade: {evenOddContractType ? CONTRACT_LABELS[evenOddContractType] : '-'}</span>
                                <span>Last 6: {recentParity.length ? recentParity.map(parity => parity[0].toUpperCase()).join(' ') : '-'}</span>
                                <span>Status: {evenOddState === 'running' ? 'Running' : evenOddEnabled ? 'Ready' : 'Off'}</span>
                            </div>
                            <div className='smart-trader-pro__inputs smart-trader-pro__inputs--stacked'>
                                <label>
                                    <span>Setup streak</span>
                                    <input
                                        min='2'
                                        max='20'
                                        step='1'
                                        type='number'
                                        value={evenOddRepeatCount}
                                        onChange={event => setEvenOddRepeatCount(event.target.value)}
                                    />
                                </label>
                                <label>
                                    <span>More breakouts</span>
                                    <input
                                        disabled={!evenOddWatchExtraBreakouts}
                                        min='1'
                                        max='20'
                                        step='1'
                                        type='number'
                                        value={evenOddMoreBreakouts}
                                        onChange={event => setEvenOddMoreBreakouts(event.target.value)}
                                    />
                                </label>
                                <label>
                                    <span>Martingale</span>
                                    <input
                                        min='1'
                                        step='0.1'
                                        type='number'
                                        value={evenOddMartingale}
                                        onChange={event => {
                                            setEvenOddMartingale(event.target.value);
                                            if (event.target.value.trim()) setEvenOddPercentOnLoss('');
                                        }}
                                        placeholder='Blank = off'
                                    />
                                </label>
                                <label>
                                    <span>% balance after loss</span>
                                    <input
                                        min='0'
                                        step='0.1'
                                        type='number'
                                        value={evenOddPercentOnLoss}
                                        onChange={event => {
                                            setEvenOddPercentOnLoss(event.target.value);
                                            if (event.target.value.trim()) setEvenOddMartingale('');
                                        }}
                                    />
                                </label>
                                <label>
                                    <span>Take profit</span>
                                    <input min='0' step='0.01' type='number' value={evenOddTakeProfit} onChange={event => setEvenOddTakeProfit(event.target.value)} />
                                </label>
                                <label>
                                    <span>Stop loss</span>
                                    <input min='0' step='0.01' type='number' value={evenOddStopLoss} onChange={event => setEvenOddStopLoss(event.target.value)} />
                                </label>
                            </div>
                            <label className='smart-trader-pro__toggle'>
                                <input
                                    checked={evenOddWatchExtraBreakouts}
                                    type='checkbox'
                                    onChange={event => {
                                        setEvenOddWatchExtraBreakouts(event.target.checked);
                                        evenOddSetupRef.current = null;
                                    }}
                                />
                                <span>Watch extra breakouts</span>
                            </label>
                            <label className='smart-trader-pro__toggle'>
                                <input checked={evenOddBestMarket} type='checkbox' onChange={event => setEvenOddBestMarket(event.target.checked)} />
                                <span>Best market auto switch</span>
                            </label>
                            <label className='smart-trader-pro__toggle'>
                                <input
                                    checked={evenOddSameDirection}
                                    type='checkbox'
                                    onChange={event => {
                                        setEvenOddSameDirection(event.target.checked);
                                        evenOddSetupRef.current = null;
                                    }}
                                />
                                <span>Same direction</span>
                            </label>
                            <div className='smart-trader-pro__hedge-payouts'>
                                <span>Stake: {evenOddActiveStake > 0 ? `${evenOddActiveStake.toFixed(2)} ${currency}` : '-'}</span>
                                <span>P/L: {evenOddSessionPnl.toFixed(2)} {currency}</span>
                                <span>Target: {numericEvenOddBreakoutTarget}</span>
                                <span>Market: {evenOddBestMarket ? 'Auto' : 'Selected'}</span>
                            </div>
                            <div className='smart-trader-pro__bot-actions'>
                                <button
                                    className={evenOddState === 'running' ? 'is-stop' : ''}
                                    disabled={!isAuthenticated || isBuying || !evenOddEnabled}
                                    onClick={() => {
                                        handleStrategyAction();
                                    }}
                                >
                                    {evenOddState === 'running' ? 'Stop bot' : 'Start bot'}
                                </button>
                                <button disabled={!isAuthenticated || isBuying || !evenOddContractType} onClick={buyEvenOddSignal}>
                                    Buy signal now
                                </button>
                            </div>
                        </section>
                    )}

                    <section className='smart-trader-pro__stats'>
                        <div>
                            <span>Wins</span>
                            <strong>{stats.wins}</strong>
                        </div>
                        <div>
                            <span>Losses</span>
                            <strong>{stats.losses}</strong>
                        </div>
                        <div>
                            <span>Trades</span>
                            <strong>{stats.total}</strong>
                        </div>
                        <div>
                            <span>P/L</span>
                            <strong className={stats.pnl >= 0 ? 'is-profit' : 'is-loss'}>
                                {stats.pnl.toFixed(2)} {currency}
                            </strong>
                        </div>
                        <button onClick={resetStats}>Reset statistics</button>
                    </section>

                    <section className='smart-trader-pro__logs'>
                        <Text size='xs' weight='bold'>
                            Trading log
                        </Text>
                        <div>
                            {logs.length ? (
                                logs.map(log => (
                                    <p key={log.id} className={`is-${log.tone || 'info'}`}>
                                        <span>{log.time}</span>
                                        {log.message}
                                    </p>
                                ))
                            ) : (
                                <Text size='xs' color='less-prominent'>
                                    No trades yet.
                                </Text>
                            )}
                        </div>
                    </section>
                </aside>
            </main>
        </div>
    );
});

export default SmartTraderPro;
