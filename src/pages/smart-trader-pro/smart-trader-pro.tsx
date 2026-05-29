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

const getMessagePayload = (message: any) => message?.data ?? message;

const SmartTraderPro = observer(() => {
    const { chart_store } = useStore();
    const { digits, quotes, decimalPlaces, isLoading, error } = useDigitStream();
    const [tradeFamily, setTradeFamily] = useState<TTradeFamily>('matches-differs');
    const [contractType, setContractType] = useState<TDigitContract>('DIGITMATCH');
    const [selectedDigit, setSelectedDigit] = useState(5);
    const [stake, setStake] = useState('0.35');
    const [duration, setDuration] = useState('1');
    const [proposal, setProposal] = useState<TProposal | null>(null);
    const [underProposal, setUnderProposal] = useState<TProposal | null>(null);
    const [overProposal, setOverProposal] = useState<TProposal | null>(null);
    const [isProposalLoading, setIsProposalLoading] = useState(false);
    const [isBuying, setIsBuying] = useState(false);
    const [botState, setBotState] = useState<TBotState>('stopped');
    const [hedgeRepeatCount, setHedgeRepeatCount] = useState('2');
    const [martingale, setMartingale] = useState('1');
    const [activeStake, setActiveStake] = useState(0.35);
    const [takeProfit, setTakeProfit] = useState('5');
    const [stopLoss, setStopLoss] = useState('10');
    const [logs, setLogs] = useState<TTradeLog[]>([]);
    const [stats, setStats] = useState<TStats>({ wins: 0, losses: 0, pnl: 0, total: 0 });
    const activeContractIdsRef = useRef<Set<number>>(new Set());
    const processedContractsRef = useRef<Set<number>>(new Set());
    const lastHedgeSignalRef = useRef<string | null>(null);
    const botStateRef = useRef<TBotState>('stopped');
    const activeStakeRef = useRef(0.35);

    const symbol = chart_store?.symbol || 'R_100';
    const accountInfo = api_base?.account_info as { currency?: string; loginid?: string } | undefined;
    const currency = accountInfo?.currency || localStorage.getItem('currency') || 'USD';
    const isAuthenticated = Boolean(V2GetActiveToken());
    const latestQuote = quotes[quotes.length - 1];
    const currentPrice = Number.isFinite(latestQuote) ? latestQuote.toFixed(decimalPlaces ?? 2) : 'Loading...';
    const latestDigit = digits.length ? digits[digits.length - 1] : null;
    const percentages = useMemo(() => getDigitPercentages(digits), [digits]);
    const maxPercentage = Math.max(...percentages);
    const minPositivePercentage = Math.min(...percentages.filter(value => value > 0));
    const numericStake = Number(stake);
    const numericDuration = Math.max(1, Number(duration) || 1);
    const numericHedgeRepeatCount = Math.max(1, Math.min(20, Number(hedgeRepeatCount) || 2));
    const canUseBarrier = !['DIGITEVEN', 'DIGITODD'].includes(contractType);

    useEffect(() => {
        botStateRef.current = botState;
    }, [botState]);

    useEffect(() => {
        activeStakeRef.current = activeStake;
    }, [activeStake]);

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
        setStats({ wins: 0, losses: 0, pnl: 0, total: 0 });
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
                setProposal(null);
                setUnderProposal(null);
                setOverProposal(null);
                return;
            }

            setIsProposalLoading(true);
            try {
                const [manual, under, over] = await Promise.all([
                    requestProposal(contractType),
                    requestProposal('DIGITUNDER', activeStake, 4),
                    requestProposal('DIGITOVER', activeStake, 5),
                ]);

                if (!isCancelled) {
                    setProposal(manual);
                    setUnderProposal(under);
                    setOverProposal(over);
                }
            } catch (proposalError: any) {
                if (!isCancelled) {
                    setProposal(null);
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
    }, [activeStake, addLog, contractType, isAuthenticated, numericStake, requestProposal]);

    const trackContract = useCallback(
        (contractId?: number, buyPrice?: number, longcode?: string) => {
            if (!contractId) return;

            activeContractIdsRef.current.add(contractId);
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

            setActiveStake(prev => {
                if (isWin) return Math.max(0.35, Number(stake) || 0.35);
                const multiplier = Number(martingale);
                return Number.isFinite(multiplier) && multiplier > 0 ? Math.max(0.35, prev * multiplier) : prev;
            });

            addLog(
                `${contract?.contract_type || 'Digit contract'} ${isWin ? 'won' : 'lost'} ${profit.toFixed(2)} ${currency}.`,
                isWin ? 'success' : 'danger'
            );
        },
        [addLog, currency, martingale, stake, stopLoss, takeProfit]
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

            trackContract(Number((underBuy as any)?.buy?.contract_id), Number((underBuy as any)?.buy?.buy_price || under.askPrice), (underBuy as any)?.buy?.longcode);
            trackContract(Number((overBuy as any)?.buy?.contract_id), Number((overBuy as any)?.buy?.buy_price || over.askPrice), (overBuy as any)?.buy?.longcode);
            addLog(`4/5 hedge pair entered at ${amount.toFixed(2)} ${currency} each.`, 'success');
        } catch (hedgeError: any) {
            addLog(hedgeError?.message || 'Hedge pair purchase failed.', 'danger');
        } finally {
            setIsBuying(false);
        }
    }, [addLog, currency, ensureApiReady, isBuying, requestProposal, trackContract]);

    useEffect(() => {
        if (botState !== 'running') return;
        if (!shouldRunHedgeBreakout(digits, numericHedgeRepeatCount)) return;

        const signalKey = `${symbol}-${digits.length}-${digits[digits.length - 1]}`;
        if (lastHedgeSignalRef.current === signalKey) return;

        lastHedgeSignalRef.current = signalKey;
        addLog(`${symbol}: 4/5 breakout confirmed. Buying Under 4 and Over 5 together.`);
        buyHedgePair();
    }, [addLog, botState, buyHedgePair, digits, numericHedgeRepeatCount, symbol]);

    const handleFamilyChange = (nextFamily: TTradeFamily) => {
        setTradeFamily(nextFamily);
        if (nextFamily === 'matches-differs') setContractType('DIGITMATCH');
        if (nextFamily === 'over-under') setContractType('DIGITOVER');
        if (nextFamily === 'even-odd') setContractType('DIGITEVEN');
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
                <div>
                    <Text as='h1' size='m' weight='bold' className='smart-trader-pro__title'>
                        Smart Trader Pro
                    </Text>
                    <Text size='xs' color='less-prominent'>
                        Digit trading workspace powered by the active SMART TRADERS Deriv session.
                    </Text>
                </div>
                <div className='smart-trader-pro__account'>
                    <span className={`smart-trader-pro__status-dot ${isAuthenticated ? 'is-on' : ''}`} />
                    <Text size='xs' weight='bold'>
                        {isAuthenticated ? accountInfo?.loginid || 'Connected' : 'Login required'}
                    </Text>
                </div>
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

                    <div className='smart-trader-pro__contract-switcher'>
                        {tradeFamily === 'matches-differs' && (
                            <>
                                <button className={contractType === 'DIGITMATCH' ? 'is-active' : ''} onClick={() => setContractType('DIGITMATCH')}>
                                    Matches
                                </button>
                                <button className={contractType === 'DIGITDIFF' ? 'is-active' : ''} onClick={() => setContractType('DIGITDIFF')}>
                                    Differs
                                </button>
                            </>
                        )}
                        {tradeFamily === 'over-under' && (
                            <>
                                <button className={contractType === 'DIGITOVER' ? 'is-active' : ''} onClick={() => setContractType('DIGITOVER')}>
                                    Over
                                </button>
                                <button className={contractType === 'DIGITUNDER' ? 'is-active' : ''} onClick={() => setContractType('DIGITUNDER')}>
                                    Under
                                </button>
                            </>
                        )}
                        {tradeFamily === 'even-odd' && (
                            <>
                                <button className={contractType === 'DIGITEVEN' ? 'is-active' : ''} onClick={() => setContractType('DIGITEVEN')}>
                                    Even
                                </button>
                                <button className={contractType === 'DIGITODD' ? 'is-active' : ''} onClick={() => setContractType('DIGITODD')}>
                                    Odd
                                </button>
                            </>
                        )}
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
                        <button disabled={!proposal || isBuying || !isAuthenticated} onClick={() => buyFromProposal(proposal, contractType)}>
                            {isBuying ? 'Sending...' : `Buy @ ${(proposal?.askPrice || numericStake || 0).toFixed(2)} ${currency}`}
                        </button>
                    </div>
                </section>

                <aside className='smart-trader-pro__side'>
                    <section className='smart-trader-pro__bot-card'>
                        <div>
                            <Text size='s' weight='bold'>
                                4/5 Breakout Hedge
                            </Text>
                            <Text size='xxs' color='less-prominent'>
                                Buys Under 4 and Over 5 together after the configured 4/5 setup breaks.
                            </Text>
                        </div>
                        <div className='smart-trader-pro__hedge-payouts'>
                            <span>Under 4: {underProposal ? `${underProposal.payout.toFixed(2)} ${currency}` : '-'}</span>
                            <span>Over 5: {overProposal ? `${overProposal.payout.toFixed(2)} ${currency}` : '-'}</span>
                        </div>
                        <div className='smart-trader-pro__inputs smart-trader-pro__inputs--stacked'>
                            <label>
                                <span>Repeat 4/5 ticks</span>
                                <input min='1' max='20' step='1' type='number' value={hedgeRepeatCount} onChange={event => setHedgeRepeatCount(event.target.value)} />
                            </label>
                            <label>
                                <span>Martingale</span>
                                <input min='1' step='0.1' type='number' value={martingale} onChange={event => setMartingale(event.target.value)} />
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
                        <div className='smart-trader-pro__bot-actions'>
                            <button
                                className={botState === 'running' ? 'is-stop' : ''}
                                disabled={!isAuthenticated || isBuying}
                                onClick={() => {
                                    if (botState === 'running') {
                                        setBotState('stopped');
                                        addLog('4/5 breakout hedge stopped.');
                                    } else {
                                        const baseStake = Math.max(0.35, Number(stake) || 0.35);
                                        setActiveStake(baseStake);
                                        setBotState('running');
                                        addLog('4/5 breakout hedge running. Waiting for a live setup.');
                                    }
                                }}
                            >
                                {botState === 'running' ? 'Stop bot' : 'Start bot'}
                            </button>
                            <button disabled={!isAuthenticated || isBuying} onClick={buyHedgePair}>
                                Buy hedge now
                            </button>
                        </div>
                    </section>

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
