import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { Text } from '@/components/shared_ui';
import { api_base } from '@/external/bot-skeleton';
import { V2GetActiveToken } from '@/external/bot-skeleton/services/api/appId';
import { observer as globalObserver } from '@/external/bot-skeleton/utils/observer';
import { useDigitStream } from '@/hooks/useDigitStream';
import { useStore } from '@/hooks/useStore';
import './smart-trader-pro.scss';

type TTradeType = 'matches-differs' | 'over-under' | 'even-odd';
type TContractMode = 'DIGITMATCH' | 'DIGITDIFF' | 'DIGITOVER' | 'DIGITUNDER' | 'DIGITEVEN' | 'DIGITODD';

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
    tone: 'danger' | 'info' | 'success';
    time: string;
};

type TBuyResult = {
    balanceAfter: number;
    buyPrice: number;
    contractId: number;
    payout: number;
};

type TSmartTraderProProps = {
    onNavigate?: (tabIndex: number) => void;
};

type TDigitMarket = {
    display_name?: string;
    original_display_name?: string;
    symbol: string;
    underlying_symbol?: string;
};

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const BUY_TIMEOUT_MS = 12000;
const PROPOSAL_TIMEOUT_MS = 8000;
const DEFAULT_DIGIT_MARKETS: TDigitMarket[] = [
    { display_name: 'Volatility 10 (1s) Index', symbol: '1HZ10V' },
    { display_name: 'Volatility 25 (1s) Index', symbol: '1HZ25V' },
    { display_name: 'Volatility 50 (1s) Index', symbol: '1HZ50V' },
    { display_name: 'Volatility 75 (1s) Index', symbol: '1HZ75V' },
    { display_name: 'Volatility 100 (1s) Index', symbol: '1HZ100V' },
];
const NAV_ITEMS = [
    { label: 'Dashboard', tab: 0 },
    { label: 'Bot Builder', tab: 1 },
    { label: 'Charts', tab: 3 },
    { label: 'Analysis Tool', tab: 4 },
];

const TRADE_TYPES: Array<{ label: string; value: TTradeType }> = [
    { label: 'Matches/Differs', value: 'matches-differs' },
    { label: 'Over/Under', value: 'over-under' },
    { label: 'Even/Odd', value: 'even-odd' },
];

const CONTRACT_MODES: Record<TTradeType, Array<{ label: string; value: TContractMode }>> = {
    'matches-differs': [
        { label: 'Matches', value: 'DIGITMATCH' },
        { label: 'Differs', value: 'DIGITDIFF' },
    ],
    'over-under': [
        { label: 'Over', value: 'DIGITOVER' },
        { label: 'Under', value: 'DIGITUNDER' },
    ],
    'even-odd': [
        { label: 'Even', value: 'DIGITEVEN' },
        { label: 'Odd', value: 'DIGITODD' },
    ],
};

const CONTRACT_LABELS: Record<TContractMode, string> = {
    DIGITMATCH: 'Matches',
    DIGITDIFF: 'Differs',
    DIGITOVER: 'Over',
    DIGITUNDER: 'Under',
    DIGITEVEN: 'Even',
    DIGITODD: 'Odd',
};

const getPredictionText = (contractMode: TContractMode) => {
    switch (contractMode) {
        case 'DIGITMATCH':
            return 'match';
        case 'DIGITDIFF':
            return 'differ from';
        case 'DIGITOVER':
            return 'be over';
        case 'DIGITUNDER':
            return 'be under';
        case 'DIGITEVEN':
            return 'be even';
        case 'DIGITODD':
            return 'be odd';
        default:
            return 'match';
    }
};

const needsBarrier = (contractMode: TContractMode) => contractMode !== 'DIGITEVEN' && contractMode !== 'DIGITODD';

const getMarketLabel = (market: TDigitMarket) => market.original_display_name || market.display_name || market.symbol;

const getDigitMarkets = (symbols: unknown): TDigitMarket[] => {
    if (!Array.isArray(symbols)) return DEFAULT_DIGIT_MARKETS;

    const digitMarkets = symbols
        .filter((market): market is TDigitMarket => Boolean(market?.symbol))
        .filter(market => /^(R_\d+|1HZ\d+V)$/i.test(market.symbol))
        .sort((left, right) => getMarketLabel(left).localeCompare(getMarketLabel(right)));

    return digitMarkets.length ? digitMarkets : DEFAULT_DIGIT_MARKETS;
};

const getDigitStats = (digits: number[]) => {
    const sample = digits.slice(-1000);
    const counts = DIGITS.map(() => 0);

    sample.forEach(digit => {
        if (digit >= 0 && digit <= 9) counts[digit] += 1;
    });

    const percentages = counts.map(count => (sample.length ? (count / sample.length) * 100 : 0));

    return {
        counts,
        percentages,
        totalTicks: sample.length,
    };
};

const getTime = () =>
    new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        hour12: false,
        minute: '2-digit',
        second: '2-digit',
    });

const withTimeout = async <T,>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> => {
    let timeoutId: ReturnType<typeof window.setTimeout> | undefined;

    try {
        return await Promise.race([
            promise,
            new Promise<T>((_, reject) => {
                timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
            }),
        ]);
    } finally {
        if (timeoutId) window.clearTimeout(timeoutId);
    }
};

const SmartTraderPro = observer(({ onNavigate }: TSmartTraderProProps) => {
    const { chart_store } = useStore();
    const { digits: streamDigits = [], quotes: streamQuotes = [], decimalPlaces, isLoading, error } = useDigitStream();
    const [markets, setMarkets] = useState<TDigitMarket[]>(() => getDigitMarkets(api_base.active_symbols));
    const [tradeType, setTradeType] = useState<TTradeType>('matches-differs');
    const [contractMode, setContractMode] = useState<TContractMode>('DIGITMATCH');
    const [selectedDigit, setSelectedDigit] = useState(5);
    const [stake, setStake] = useState('10');
    const [duration, setDuration] = useState(1);
    const [proposal, setProposal] = useState<TProposal | null>(null);
    const [isProposalLoading, setIsProposalLoading] = useState(false);
    const [isBuying, setIsBuying] = useState(false);
    const [buyResult, setBuyResult] = useState<TBuyResult | null>(null);
    const [buyError, setBuyError] = useState<string | null>(null);
    const [logs, setLogs] = useState<TTradeLog[]>([]);
    const activeContractIdsRef = useRef<Set<number>>(new Set());

    const symbol = chart_store?.symbol || 'R_100';
    const accountInfo = api_base?.account_info as { currency?: string; loginid?: string } | undefined;
    const currency = accountInfo?.currency || localStorage.getItem('currency') || 'USD';
    const isAuthenticated = Boolean(V2GetActiveToken());
    const digits = Array.isArray(streamDigits) ? streamDigits : [];
    const quotes = Array.isArray(streamQuotes) ? streamQuotes : [];
    const latestQuote = quotes[quotes.length - 1];
    const formattedPrice = Number.isFinite(latestQuote)
        ? Number(latestQuote).toFixed(decimalPlaces ?? 2)
        : '---';
    const priceWithoutLast = formattedPrice === '---' ? '---' : formattedPrice.slice(0, -1);
    const priceLastDigit = formattedPrice === '---' ? '-' : formattedPrice.slice(-1);
    const lastDigit = digits.length ? digits[digits.length - 1] : null;
    const digitStats = useMemo(() => getDigitStats(digits), [digits]);
    const maxPct = Math.max(...digitStats.percentages);
    const minPct = Math.min(...digitStats.percentages);
    const stakeNumber = Number(stake);
    const durationNumber = Math.max(1, Math.min(10, Number(duration) || 1));
    const selectedContractModes = CONTRACT_MODES[tradeType];
    const currentSymbol = markets.some(market => market.symbol === symbol) ? symbol : markets[0]?.symbol || symbol;

    useEffect(() => {
        let isMounted = true;

        const updateMarkets = () => {
            if (!isMounted) return;
            const nextMarkets = getDigitMarkets(api_base.active_symbols);
            setMarkets(nextMarkets);

            if (!chart_store?.symbol && nextMarkets[0]?.symbol) {
                chart_store?.onSymbolChange(nextMarkets[0].symbol);
            }
        };

        updateMarkets();
        api_base.active_symbols_promise?.then(updateMarkets).catch(updateMarkets);

        return () => {
            isMounted = false;
        };
    }, [chart_store]);

    const addLog = useCallback((message: string, tone: TTradeLog['tone'] = 'info') => {
        setLogs(prev => [{ id: `${Date.now()}-${Math.random()}`, message, tone, time: getTime() }, ...prev].slice(0, 50));
    }, []);

    const ensureApiReady = useCallback(async () => {
        if (!isAuthenticated) {
            throw new Error('Trading connection is not ready yet.');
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

    const requestProposal = useCallback(async (): Promise<TProposal | null> => {
        if (!Number.isFinite(stakeNumber) || stakeNumber <= 0 || !symbol) return null;

        const api = await ensureApiReady();
        const payload: Record<string, unknown> = {
            proposal: 1,
            amount: stakeNumber,
            basis: 'stake',
            contract_type: contractMode,
            currency,
            duration: durationNumber,
            duration_unit: 't',
            symbol,
        };

        if (needsBarrier(contractMode)) {
            payload.barrier = selectedDigit;
        }

        const response = await api.send(payload);
        if ((response as any)?.error) {
            throw new Error((response as any).error.message || 'Proposal failed.');
        }

        const rawProposal = (response as any)?.proposal;
        if (!rawProposal?.id) return null;

        return {
            askPrice: Number(rawProposal.ask_price || stakeNumber),
            id: rawProposal.id,
            longcode: rawProposal.longcode || '',
            maxPayout: Number(rawProposal.validation_params?.payout?.max || 0),
            minStake: Number(rawProposal.validation_params?.stake?.min || 0),
            payout: Number(rawProposal.payout || 0),
        };
    }, [contractMode, currency, durationNumber, ensureApiReady, selectedDigit, stakeNumber, symbol]);

    useEffect(() => {
        setContractMode(CONTRACT_MODES[tradeType][0].value);
    }, [tradeType]);

    useEffect(() => {
        let isCancelled = false;
        const timer = window.setTimeout(async () => {
            if (!isAuthenticated || !Number.isFinite(stakeNumber) || stakeNumber <= 0) {
                setProposal(null);
                return;
            }

            setIsProposalLoading(true);
            try {
                const nextProposal = await withTimeout(
                    requestProposal(),
                    PROPOSAL_TIMEOUT_MS,
                    'Could not load a fresh proposal in time.'
                );
                if (!isCancelled) setProposal(nextProposal);
            } catch (proposalError: any) {
                if (!isCancelled) {
                    setProposal(null);
                    addLog(proposalError?.message || 'Could not load a fresh proposal.', 'danger');
                }
            } finally {
                if (!isCancelled) setIsProposalLoading(false);
            }
        }, 250);

        return () => {
            isCancelled = true;
            window.clearTimeout(timer);
        };
    }, [addLog, contractMode, durationNumber, isAuthenticated, requestProposal, selectedDigit, stakeNumber, symbol]);

    useEffect(() => {
        if (!api_base.api) return undefined;

        const subscription = api_base.api.onMessage().subscribe(({ data }: { data: any }) => {
            const contract = data?.proposal_open_contract;
            const contractId = Number(contract?.contract_id);

            if (!contractId || !activeContractIdsRef.current.has(contractId)) return;
            if (!contract?.is_sold && !contract?.is_expired && contract?.status === 'open') return;

            activeContractIdsRef.current.delete(contractId);
            const profit = Number(contract?.profit || 0);
            addLog(
                `${contract?.contract_type || 'Digit contract'} ${profit >= 0 ? 'closed positive' : 'lost'} ${profit.toFixed(2)} ${currency}.`,
                profit >= 0 ? 'success' : 'danger'
            );
        });

        return () => subscription?.unsubscribe?.();
    }, [addLog, currency]);

    const buyContract = useCallback(async () => {
        if (!proposal || isBuying) return;

        setIsBuying(true);
        setBuyResult(null);
        setBuyError(null);
        setIsProposalLoading(true);

        try {
            const api = await ensureApiReady();
            const freshProposal = await withTimeout(
                requestProposal(),
                PROPOSAL_TIMEOUT_MS,
                'Could not prepare a fresh contract quote in time.'
            );

            if (!freshProposal) {
                throw new Error('Could not prepare a fresh contract quote.');
            }

            setProposal(freshProposal);
            setIsProposalLoading(false);

            const response = await withTimeout(
                api.send({ buy: freshProposal.id, price: String(freshProposal.askPrice) }),
                BUY_TIMEOUT_MS,
                'Purchase confirmation took too long. Please check your Deriv account history before retrying.'
            );

            if ((response as any)?.error) {
                throw new Error((response as any).error.message || 'Purchase failed.');
            }

            const buy = (response as any)?.buy;
            const contractId = Number(buy?.contract_id);
            const buyPrice = Number(buy?.buy_price || freshProposal.askPrice);
            const payout = Number(buy?.payout || freshProposal.payout);
            const balanceAfter = Number(buy?.balance_after || 0);

            if (contractId) {
                activeContractIdsRef.current.add(contractId);
                globalObserver.emit('bot.contract', {
                    accountID: accountInfo?.loginid || '',
                    buy_price: buyPrice,
                    contract_id: contractId,
                    longcode: buy?.longcode || freshProposal.longcode || '',
                });

                api_base.api
                    ?.send({ proposal_open_contract: 1, contract_id: contractId, subscribe: 1 })
                    .catch(() => undefined);
            }

            setBuyResult({ balanceAfter, buyPrice, contractId, payout });
            setProposal(null);
            addLog(
                `${CONTRACT_LABELS[contractMode]} purchased at ${buyPrice.toFixed(2)} ${currency}. Payout ${payout.toFixed(2)} ${currency}.`,
                'success'
            );
        } catch (buyException: any) {
            const message = buyException?.message || 'Purchase failed.';
            setProposal(null);
            setBuyError(message);
            addLog(message, 'danger');
        } finally {
            setIsBuying(false);
            setIsProposalLoading(true);
            withTimeout(requestProposal(), PROPOSAL_TIMEOUT_MS, 'Could not prepare the next proposal in time.')
                .then(nextProposal => setProposal(nextProposal))
                .catch((proposalError: any) => {
                    setProposal(null);
                    addLog(proposalError?.message || 'Could not prepare the next proposal.', 'danger');
                })
                .finally(() => setIsProposalLoading(false));
        }
    }, [accountInfo?.loginid, addLog, contractMode, currency, ensureApiReady, isBuying, proposal, requestProposal]);

    return (
        <main className='smart-trader-pro smart-trader-pro--digits-app'>
            <header className='smart-trader-pro__header'>
                <div>
                    <Text as='h1' size='m' weight='bold'>
                        Smart Trader Pro
                    </Text>
                </div>
                <nav className='smart-trader-pro__nav' aria-label='Smart Trader Pro navigation'>
                    {NAV_ITEMS.map(item => (
                        <button key={item.tab} type='button' onClick={() => onNavigate?.(item.tab)}>
                            {item.label}
                        </button>
                    ))}
                </nav>
            </header>

            <div className='smart-trader-pro__trade-types' aria-label='Digit trade types'>
                {TRADE_TYPES.map(option => (
                    <button
                        key={option.value}
                        className={tradeType === option.value ? 'is-active' : ''}
                        type='button'
                        onClick={() => setTradeType(option.value)}
                    >
                        {option.label}
                    </button>
                ))}
            </div>

            <section className={`smart-trader-pro__card ${tradeType === 'even-odd' ? 'is-even-odd' : ''}`}>
                <div className='smart-trader-pro__market-column'>
                    <label className='smart-trader-pro__market-select'>
                        <span>Market</span>
                        <select value={currentSymbol} onChange={event => chart_store?.onSymbolChange(event.target.value)}>
                            {markets.map(market => (
                                <option key={market.symbol} value={market.symbol}>
                                    {getMarketLabel(market)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className='smart-trader-pro__tick'>
                        <div className='smart-trader-pro__price'>
                            <span>{priceWithoutLast}</span>
                            <strong>{priceLastDigit}</strong>
                        </div>
                        <div className='smart-trader-pro__last-digit'>
                            <span>Last Digit:</span>
                            <strong>{lastDigit ?? '-'}</strong>
                        </div>
                        <Text size='xxs' color='less-prominent'>
                            {symbol} | {digitStats.totalTicks} ticks
                        </Text>
                        {isLoading && <Text size='xxs'>Loading live ticks...</Text>}
                        {error && (
                            <Text size='xxs' color='loss-danger'>
                                {error}
                            </Text>
                        )}
                    </div>
                </div>

                {tradeType !== 'even-odd' && (
                    <div className='smart-trader-pro__digits-column'>
                        <Text size='xs' color='less-prominent'>
                            Last digit prediction
                        </Text>
                        <div className='smart-trader-pro__digits-grid'>
                            {DIGITS.map(digit => {
                                const pct = digitStats.percentages[digit] || 0;
                                const isHighest = digitStats.totalTicks > 0 && pct === maxPct;
                                const isLowest = digitStats.totalTicks > 0 && pct === minPct;

                                return (
                                    <button
                                        key={digit}
                                        className={[
                                            selectedDigit === digit ? 'is-selected' : '',
                                            lastDigit === digit ? 'is-current' : '',
                                            isHighest ? 'is-highest' : '',
                                            isLowest ? 'is-lowest' : '',
                                        ].join(' ')}
                                        type='button'
                                        onClick={() => setSelectedDigit(digit)}
                                    >
                                        <strong>{digit}</strong>
                                        <span>{pct.toFixed(1)}%</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                <div className='smart-trader-pro__controls-column'>
                    <div className='smart-trader-pro__contract-toggle'>
                        {selectedContractModes.map(option => (
                            <button
                                key={option.value}
                                className={contractMode === option.value ? 'is-active' : ''}
                                type='button'
                                onClick={() => setContractMode(option.value)}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>

                    <div className='smart-trader-pro__inputs'>
                        <label>
                            <span>Stake</span>
                            <input
                                min='0'
                                step='0.01'
                                type='number'
                                value={stake}
                                onChange={event => setStake(event.target.value)}
                                onKeyDown={event => {
                                    if (['e', 'E', '+', '-'].includes(event.key)) event.preventDefault();
                                }}
                            />
                            <em>{currency}</em>
                        </label>
                        <label>
                            <span>Duration</span>
                            <input
                                max='10'
                                min='1'
                                step='1'
                                type='number'
                                value={duration}
                                onChange={event => setDuration(Number(event.target.value) || 1)}
                            />
                            <em>Ticks</em>
                        </label>
                    </div>

                    <div className='smart-trader-pro__prediction'>
                        <Text size='xxs' color='less-prominent'>
                            Prediction
                        </Text>
                        <p>
                            Last digit of the price will <strong>{getPredictionText(contractMode)}</strong>
                            {needsBarrier(contractMode) && <span>{selectedDigit}</span>}
                        </p>
                        {(proposal || isProposalLoading) && (
                            <div>
                                <span>Payout</span>
                                <strong>{isProposalLoading ? '...' : `${proposal?.payout.toFixed(2)} ${currency}`}</strong>
                            </div>
                        )}
                    </div>

                    <button
                        className='smart-trader-pro__buy'
                        disabled={!isAuthenticated || !proposal || isBuying}
                        type='button'
                        onClick={buyContract}
                    >
                        {isBuying
                            ? 'Purchasing...'
                            : proposal
                              ? `Buy @ ${proposal.askPrice.toFixed(2)} ${currency}`
                              : 'Buy Contract'}
                    </button>

                </div>
            </section>

            {(buyResult || buyError || logs.length > 0) && (
                <section className='smart-trader-pro__activity'>
                    {buyResult && (
                        <div className='smart-trader-pro__result is-success'>
                            <strong>Contract Purchased</strong>
                            <span>
                                Buy price: {buyResult.buyPrice.toFixed(2)} {currency} | Payout:{' '}
                                {buyResult.payout.toFixed(2)} {currency} | Balance:{' '}
                                {buyResult.balanceAfter.toFixed(2)} {currency}
                            </span>
                        </div>
                    )}
                    {buyError && (
                        <div className='smart-trader-pro__result is-danger'>
                            <strong>Purchase Failed</strong>
                            <span>{buyError}</span>
                        </div>
                    )}
                    <div className='smart-trader-pro__logs'>
                        {logs.map(log => (
                            <p key={log.id} className={`is-${log.tone}`}>
                                <span>{log.time}</span>
                                {log.message}
                            </p>
                        ))}
                    </div>
                </section>
            )}
        </main>
    );
});

export default SmartTraderPro;
