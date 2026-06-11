import React from 'react';
import Button from '@/components/shared_ui/button';
import Input from '@/components/shared_ui/input';
import Text from '@/components/shared_ui/text';
import { api_base } from '@/external/bot-skeleton';
import './candle-master-scanner.scss';

type TDirection = 'auto' | 'rise' | 'fall';
type TDurationUnit = 't' | 's' | 'm' | 'h' | 'd';
type TScannerPhase = 'idle' | 'scanning' | 'executing' | 'tracking' | 'complete' | 'error';
type TSide = 'rise' | 'fall';

type TCandle = {
    open: number;
    high: number;
    low: number;
    close: number;
    epoch?: number;
};

type TMarketSymbol = {
    symbol: string;
    display_name: string;
    submarket?: string;
    exchange_is_open?: boolean;
    is_trading_suspended?: boolean;
};

type TCandidate = {
    symbol: string;
    display_name: string;
    side: TSide;
    score: number;
    reasons: string[];
};

type TOpenPosition = {
    symbol: string;
    display_name: string;
    side: TSide;
    contract_id: number;
    stake: number;
    step: number;
    recovery_key: string;
};

type TSettledPosition = TOpenPosition & {
    profit: number;
};

const ALLOWED_SUBMARKETS = new Set(['random_index', 'random_daily', 'jump_index', 'step_index']);

const DURATION_UNITS: Array<{ label: string; value: TDurationUnit }> = [
    { label: 'Ticks', value: 't' },
    { label: 'Seconds', value: 's' },
    { label: 'Minutes', value: 'm' },
    { label: 'Hours', value: 'h' },
    { label: 'Days', value: 'd' },
];

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const clampNumber = (value: number, min: number, max: number) => {
    if (!Number.isFinite(value)) return min;
    return Math.min(max, Math.max(min, value));
};

const toNumber = (value: unknown) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : 0;
};

const normalizeCandles = (candles: unknown): TCandle[] => {
    if (!Array.isArray(candles)) return [];
    return candles
        .map(candle => {
            const raw = candle as Record<string, unknown>;
            return {
                open: toNumber(raw.open),
                high: toNumber(raw.high),
                low: toNumber(raw.low),
                close: toNumber(raw.close),
                epoch: typeof raw.epoch === 'number' ? raw.epoch : undefined,
            };
        })
        .filter(candle => candle.open > 0 && candle.high > 0 && candle.low > 0 && candle.close > 0);
};

const getLastClosedCandle = (candles: TCandle[]) => candles[Math.max(0, candles.length - 2)] ?? candles[candles.length - 1];

const calculateBands = (candles: TCandle[], period: number, deviation: number) => {
    if (candles.length < period + 2) return null;
    const closedIndex = Math.max(0, candles.length - 2);
    const window = candles.slice(closedIndex - period + 1, closedIndex + 1);
    if (window.length < period) return null;
    const values = window.map(candle => candle.close);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) / values.length;
    const std = Math.sqrt(variance);
    return {
        upper: mean + deviation * std,
        middle: mean,
        lower: mean - deviation * std,
    };
};

const getBodyStrength = (candle?: TCandle) => {
    if (!candle) return 0;
    const range = Math.max(candle.high - candle.low, 0.0000001);
    return Math.abs(candle.close - candle.open) / range;
};

const getCurrency = () => {
    const accountInfo = api_base.account_info as { currency?: string };
    return accountInfo?.currency || 'USD';
};

const getAvailableMarkets = (): TMarketSymbol[] => {
    const activeSymbols = Array.isArray(api_base.active_symbols) ? api_base.active_symbols : [];
    return activeSymbols
        .map(symbolInfo => {
            const raw = symbolInfo as Record<string, unknown>;
            const symbol = `${raw.underlying_symbol || raw.symbol || ''}`;
            return {
                symbol,
                display_name: `${raw.display_name || symbol}`,
                submarket: `${raw.submarket || ''}`,
                exchange_is_open: raw.exchange_is_open !== false,
                is_trading_suspended: raw.is_trading_suspended === true,
            };
        })
        .filter(
            market =>
                market.symbol &&
                ALLOWED_SUBMARKETS.has(market.submarket || '') &&
                market.exchange_is_open &&
                !market.is_trading_suspended
        );
};

const getContractType = (side: TSide) => (side === 'rise' ? 'CALL' : 'PUT');

const getSideLabel = (side: TSide) => (side === 'rise' ? 'Rise' : 'Fall');

const getRecoveryKey = (candidate: Pick<TCandidate, 'symbol' | 'side'>) => `${candidate.symbol}:${candidate.side}`;

const CandleMasterScanner = () => {
    const [stake, setStake] = React.useState('1');
    const [martingale, setMartingale] = React.useState('2');
    const [duration, setDuration] = React.useState('15');
    const [durationUnit, setDurationUnit] = React.useState<TDurationUnit>('m');
    const [marketCount, setMarketCount] = React.useState('2');
    const [profitCycles, setProfitCycles] = React.useState('1');
    const [direction, setDirection] = React.useState<TDirection>('auto');
    const [topDownEnabled, setTopDownEnabled] = React.useState(true);
    const [phase, setPhase] = React.useState<TScannerPhase>('idle');
    const [status, setStatus] = React.useState('Ready to scan markets.');
    const [candidates, setCandidates] = React.useState<TCandidate[]>([]);
    const [positions, setPositions] = React.useState<TOpenPosition[]>([]);
    const [logs, setLogs] = React.useState<string[]>([
        'Candle Master Pro Scanner Runner is ready. Configure the fields and run the scanner.',
    ]);
    const [profitCycleCount, setProfitCycleCount] = React.useState(0);
    const stopRequestedRef = React.useRef(false);

    const appendLog = React.useCallback((message: string) => {
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLogs(prev => [`${time} - ${message}`, ...prev].slice(0, 40));
    }, []);

    const fetchCandles = React.useCallback(async (symbol: string, granularity: number, count: number) => {
        if (!api_base.api) throw new Error('Deriv connection is not ready.');
        const response = await api_base.api.send({
            ticks_history: symbol,
            adjust_start_time: 1,
            count,
            end: 'latest',
            granularity,
            style: 'candles',
        });
        return normalizeCandles((response as { candles?: unknown }).candles);
    }, []);

    const scoreMarket = React.useCallback(
        async (market: TMarketSymbol): Promise<TCandidate[]> => {
            const [daily, fourHour, oneHour, execution] = await Promise.all([
                fetchCandles(market.symbol, 86400, 80),
                fetchCandles(market.symbol, 14400, 80),
                fetchCandles(market.symbol, 3600, 80),
                fetchCandles(market.symbol, 900, 80),
            ]);
            const dailyCandle = getLastClosedCandle(daily);
            const fourHourCandle = getLastClosedCandle(fourHour);
            const oneHourCandle = getLastClosedCandle(oneHour);
            const executionCandle = getLastClosedCandle(execution);
            const oneHourBands = calculateBands(oneHour, 10, 0.9);
            const executionBands = calculateBands(execution, 10, 0.9);
            if (!dailyCandle || !fourHourCandle || !oneHourCandle || !executionCandle || !oneHourBands || !executionBands) {
                return [];
            }

            const results: TCandidate[] = [];
            const allowedSides: TSide[] =
                direction === 'rise' ? ['rise'] : direction === 'fall' ? ['fall'] : ['rise', 'fall'];

            allowedSides.forEach(side => {
                const isRise = side === 'rise';
                const topDownOk = isRise
                    ? dailyCandle.close > dailyCandle.open &&
                      fourHourCandle.close > fourHourCandle.open &&
                      oneHourCandle.close > oneHourBands.upper
                    : dailyCandle.close < dailyCandle.open &&
                      fourHourCandle.close < fourHourCandle.open &&
                      oneHourCandle.close < oneHourBands.lower;
                const executionOk = isRise
                    ? executionCandle.close > executionBands.upper
                    : executionCandle.close < executionBands.lower;

                if (topDownEnabled && !topDownOk) return;
                if (!executionOk) return;

                const oneHourDistance = isRise
                    ? (oneHourCandle.close - oneHourBands.upper) / oneHourBands.middle
                    : (oneHourBands.lower - oneHourCandle.close) / oneHourBands.middle;
                const executionDistance = isRise
                    ? (executionCandle.close - executionBands.upper) / executionBands.middle
                    : (executionBands.lower - executionCandle.close) / executionBands.middle;
                const candleStrength = getBodyStrength(executionCandle);
                const score = Math.max(0, oneHourDistance * 10000) + Math.max(0, executionDistance * 10000) + candleStrength * 10;
                const reasons = [
                    topDownEnabled ? 'higher-timeframe alignment confirmed' : 'top-down filter skipped',
                    `${getSideLabel(side)} execution candle confirmed`,
                    `quality score ${score.toFixed(2)}`,
                ];

                results.push({
                    symbol: market.symbol,
                    display_name: market.display_name,
                    side,
                    score,
                    reasons,
                });
            });

            return results;
        },
        [direction, fetchCandles, topDownEnabled]
    );

    const scanMarkets = React.useCallback(async () => {
        const markets = getAvailableMarkets();
        const requestedCount = Math.round(clampNumber(Number(marketCount), 1, 30));
        const ranked: TCandidate[] = [];
        setCandidates([]);
        appendLog(`Scanning ${markets.length} available Rise/Fall market(s). Requested execution count: ${requestedCount}.`);

        for (let index = 0; index < markets.length; index += 4) {
            if (stopRequestedRef.current) break;
            const batch = markets.slice(index, index + 4);
            const settled = await Promise.allSettled(batch.map(market => scoreMarket(market)));
            settled.forEach(result => {
                if (result.status === 'fulfilled') ranked.push(...result.value);
            });
            const ordered = ranked.slice().sort((a, b) => b.score - a.score);
            setCandidates(ordered.slice(0, Math.max(requestedCount, 6)));
            setStatus(`Scanning markets: ${Math.min(index + batch.length, markets.length)} / ${markets.length}`);
            await sleep(250);
        }

        const ordered = ranked.slice().sort((a, b) => b.score - a.score);
        const selected = ordered.slice(0, requestedCount);
        if (selected.length) {
            appendLog(
                `Locked ${selected.length} market(s): ${selected
                    .map(candidate => `${candidate.display_name} ${getSideLabel(candidate.side)}`)
                    .join(', ')}.`
            );
        } else {
            appendLog('No qualified market is ready. Scanner will wait for a cleaner setup.');
        }
        setCandidates(ordered.slice(0, Math.max(requestedCount, 6)));
        return selected;
    }, [appendLog, marketCount, scoreMarket]);

    const buyCandidate = React.useCallback(
        async (candidate: TCandidate, stakeAmount: number, step: number): Promise<TOpenPosition> => {
            if (!api_base.api) throw new Error('Deriv connection is not ready.');
            const proposalResponse = await api_base.api.send({
                proposal: 1,
                amount: stakeAmount,
                basis: 'stake',
                contract_type: getContractType(candidate.side),
                currency: getCurrency(),
                duration: Math.max(1, Math.round(Number(duration) || 1)),
                duration_unit: durationUnit,
                symbol: candidate.symbol,
            });
            const proposal = (proposalResponse as { proposal?: { id?: string } }).proposal;
            if (!proposal?.id) throw new Error(`No proposal returned for ${candidate.display_name}.`);

            const buyResponse = await api_base.api.send({
                buy: proposal.id,
                price: stakeAmount,
            });
            const buy = (buyResponse as { buy?: { contract_id?: number } }).buy;
            if (!buy?.contract_id) throw new Error(`Purchase failed for ${candidate.display_name}.`);

            appendLog(
                `Trade opened: ${candidate.display_name} ${getSideLabel(candidate.side)} | stake ${stakeAmount.toFixed(2)} | duration ${duration}${durationUnit}.`
            );
            return {
                symbol: candidate.symbol,
                display_name: candidate.display_name,
                side: candidate.side,
                contract_id: buy.contract_id,
                stake: stakeAmount,
                step,
                recovery_key: getRecoveryKey(candidate),
            };
        },
        [appendLog, duration, durationUnit]
    );

    const waitForSettlement = React.useCallback(
        async (position: TOpenPosition): Promise<TSettledPosition> => {
            if (!api_base.api) throw new Error('Deriv connection is not ready.');
            for (let attempts = 0; attempts < 240; attempts += 1) {
                if (stopRequestedRef.current) throw new Error('Stopped by user.');
                const response = await api_base.api.send({
                    proposal_open_contract: 1,
                    contract_id: position.contract_id,
                });
                const contract = (response as { proposal_open_contract?: { is_sold?: number; profit?: number } })
                    .proposal_open_contract;
                if (contract?.is_sold) {
                    const profit = Number(contract.profit || 0);
                    appendLog(
                        `${position.display_name} ${getSideLabel(position.side)} settled: ${profit >= 0 ? '+' : ''}${profit.toFixed(2)}.`
                    );
                    return { ...position, profit };
                }
                await sleep(2000);
            }
            throw new Error(`Settlement timed out for ${position.display_name}.`);
        },
        [appendLog]
    );

    const runScanner = React.useCallback(async () => {
        if (phase === 'scanning' || phase === 'executing' || phase === 'tracking') return;
        stopRequestedRef.current = false;
        setPhase('scanning');
        setStatus('Starting market-quality scan.');
        setPositions([]);
        setProfitCycleCount(0);
        appendLog('Candle Master Pro Scanner Runner started.');

        try {
            if (!api_base.api) {
                await api_base.init();
            }
            const baseStake = Math.max(0.35, Number(stake) || 1);
            const multiplier = Math.max(1, Number(martingale) || 1);
            const cycleTarget = Math.max(1, Math.round(Number(profitCycles) || 1));
            let currentCycle = 0;
            const recoveryState = new Map<string, { stake: number; step: number }>();
            let lockedRecoveryCandidates: TCandidate[] = [];

            while (!stopRequestedRef.current && currentCycle < cycleTarget) {
                setPhase('scanning');
                const hasActiveRecovery = lockedRecoveryCandidates.some(candidate => {
                    const state = recoveryState.get(getRecoveryKey(candidate));
                    return state && state.step > 0;
                });
                const selected = hasActiveRecovery ? lockedRecoveryCandidates : await scanMarkets();
                if (!selected.length) {
                    setStatus('No qualified market yet. Waiting before next scan.');
                    await sleep(5000);
                    continue;
                }

                setPhase('executing');
                setStatus(`Executing ${selected.length} synchronized market trade(s).`);
                const opened = await Promise.all(
                    selected.map(candidate => {
                        const state = recoveryState.get(getRecoveryKey(candidate)) || { stake: baseStake, step: 0 };
                        return buyCandidate(candidate, state.stake, state.step);
                    })
                );
                setPositions(opened);

                setPhase('tracking');
                setStatus(`Tracking ${opened.length} open contract(s).`);
                const results = await Promise.all(opened.map(position => waitForSettlement(position)));
                const cycleProfit = results.reduce((sum, position) => sum + position.profit, 0);
                appendLog(`Cycle result: ${cycleProfit >= 0 ? '+' : ''}${cycleProfit.toFixed(2)}.`);

                if (cycleProfit > 0) {
                    currentCycle += 1;
                    setProfitCycleCount(currentCycle);
                    recoveryState.clear();
                    lockedRecoveryCandidates = [];
                    appendLog(`Profit cycle ${currentCycle}/${cycleTarget} completed. Stakes reset to base.`);
                } else {
                    lockedRecoveryCandidates = selected;
                    results.forEach(position => {
                        if (position.profit < 0) {
                            const previous = recoveryState.get(position.recovery_key) || {
                                stake: position.stake,
                                step: position.step,
                            };
                            const next = {
                                stake: Number((previous.stake * multiplier).toFixed(2)),
                                step: previous.step + 1,
                            };
                            recoveryState.set(position.recovery_key, next);
                            appendLog(
                                `${position.display_name} ${getSideLabel(position.side)} recovery armed: stake ${next.stake.toFixed(2)}, step ${next.step}.`
                            );
                        } else {
                            recoveryState.set(position.recovery_key, { stake: baseStake, step: 0 });
                            appendLog(
                                `${position.display_name} ${getSideLabel(position.side)} recovered. Stake reset to base.`
                            );
                        }
                    });
                }
            }

            if (stopRequestedRef.current) {
                setPhase('idle');
                setStatus('Scanner stopped.');
                appendLog('Scanner stopped by user.');
            } else {
                setPhase('complete');
                setStatus('Profit cycle target achieved.');
                appendLog('Candle Master Pro Scanner Runner completed.');
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Scanner runner failed.';
            setPhase('error');
            setStatus(message);
            appendLog(`Error: ${message}`);
        }
    }, [appendLog, buyCandidate, martingale, phase, profitCycles, scanMarkets, stake, waitForSettlement]);

    const stopScanner = React.useCallback(() => {
        stopRequestedRef.current = true;
        setStatus('Stopping scanner...');
    }, []);

    const isRunning = phase === 'scanning' || phase === 'executing' || phase === 'tracking';

    return (
        <div className='candle-master-scanner'>
            <div className='candle-master-scanner__hero'>
                <div>
                    <Text size='xs' weight='bold' color='less-prominent'>
                        New bot runner
                    </Text>
                    <Text as='h2' size='m' weight='bold' color='prominent'>
                        Candle Master Pro Scanner Runner
                    </Text>
                    <Text size='xs' color='less-prominent'>
                        Scan, rank, lock, execute, and track qualified Rise/Fall markets from one professional panel.
                    </Text>
                </div>
                <div className={`candle-master-scanner__phase candle-master-scanner__phase--${phase}`}>
                    {phase.toUpperCase()}
                </div>
            </div>

            <div className='candle-master-scanner__grid'>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Stake</Text>
                    <Input type='text' value={stake} onChange={event => setStake(event.target.value)} inputMode='decimal' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Martingale</Text>
                    <Input type='text' value={martingale} onChange={event => setMartingale(event.target.value)} inputMode='decimal' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Purchase duration</Text>
                    <Input type='number' value={duration} onChange={event => setDuration(event.target.value)} inputMode='numeric' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Duration unit</Text>
                    <select value={durationUnit} onChange={event => setDurationUnit(event.target.value as TDurationUnit)}>
                        {DURATION_UNITS.map(unit => (
                            <option key={unit.value} value={unit.value}>{unit.label}</option>
                        ))}
                    </select>
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Market count</Text>
                    <Input
                        type='number'
                        value={marketCount}
                        onChange={event => setMarketCount(`${Math.round(clampNumber(Number(event.target.value), 1, 30))}`)}
                        inputMode='numeric'
                    />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Profit cycles</Text>
                    <Input type='number' value={profitCycles} onChange={event => setProfitCycles(event.target.value)} inputMode='numeric' />
                </label>
                <label>
                    <Text size='xxs' weight='bold' color='less-prominent'>Direction</Text>
                    <select value={direction} onChange={event => setDirection(event.target.value as TDirection)}>
                        <option value='auto'>Auto-select</option>
                        <option value='rise'>Rise only</option>
                        <option value='fall'>Fall only</option>
                    </select>
                </label>
                <label className='candle-master-scanner__toggle'>
                    <input
                        type='checkbox'
                        checked={topDownEnabled}
                        onChange={event => setTopDownEnabled(event.target.checked)}
                    />
                    <span>Use top-down quality filter</span>
                </label>
            </div>

            <div className='candle-master-scanner__actions'>
                <Button primary onClick={runScanner} is_disabled={isRunning}>
                    Run Scanner
                </Button>
                <Button secondary onClick={stopScanner} is_disabled={!isRunning}>
                    Stop
                </Button>
                <Text size='xs' color='less-prominent'>
                    {status} {profitCycleCount > 0 ? `Completed cycles: ${profitCycleCount}.` : ''}
                </Text>
            </div>

            <div className='candle-master-scanner__columns'>
                <section>
                    <Text as='h3' size='s' weight='bold' color='prominent'>Ranked markets</Text>
                    <div className='candle-master-scanner__list'>
                        {candidates.length ? (
                            candidates.map(candidate => (
                                <div key={`${candidate.symbol}-${candidate.side}`} className='candle-master-scanner__candidate'>
                                    <div>
                                        <Text size='xs' weight='bold'>{candidate.display_name}</Text>
                                        <Text size='xxs' color='less-prominent'>{getSideLabel(candidate.side)} | {candidate.reasons.join(' | ')}</Text>
                                    </div>
                                    <span>{candidate.score.toFixed(2)}</span>
                                </div>
                            ))
                        ) : (
                            <Text size='xs' color='less-prominent'>No ranked markets yet.</Text>
                        )}
                    </div>
                </section>
                <section>
                    <Text as='h3' size='s' weight='bold' color='prominent'>Runner journal</Text>
                    <div className='candle-master-scanner__journal'>
                        {logs.map(log => (
                            <div key={log}>{log}</div>
                        ))}
                    </div>
                </section>
            </div>

            {positions.length > 0 && (
                <div className='candle-master-scanner__positions'>
                    <Text as='h3' size='s' weight='bold' color='prominent'>Open batch</Text>
                    {positions.map(position => (
                        <span key={position.contract_id}>
                            {position.display_name} {getSideLabel(position.side)} | stake {position.stake.toFixed(2)} | step {position.step}
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
};

export default CandleMasterScanner;
