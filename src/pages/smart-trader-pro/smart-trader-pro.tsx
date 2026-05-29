import React, { useEffect, useState } from 'react';
import { observer } from 'mobx-react-lite';
import { MarketSelector, Text } from '@/components/shared_ui';
import { useDigitStream } from '@/hooks/useDigitStream';
import { AI_BOTS } from '@/types/ai-bot';
import { useAIBotTrading } from '../free-bots/hooks/useAIBotTrading';
import './smart-trader-pro.scss';

type TTradingParams = {
    stakeAmount: string;
    martingale: string;
    takeProfit: string;
    stopLoss: string;
};

const SmartTraderPro = observer(() => {
    const { digits, quotes, decimalPlaces, isLoading, error } = useDigitStream();
    const [selected_bot_id, setSelectedBotId] = useState(AI_BOTS[0].id);
    const selected_bot = AI_BOTS.find(bot => bot.id === selected_bot_id) || AI_BOTS[0];
    const [tradingParams, setTradingParams] = useState<TTradingParams>({
        stakeAmount: '0.5',
        martingale: '1.0',
        takeProfit: '5',
        stopLoss: '10',
    });

    const { botState, statistics, logs, startTrading, stopTrading, resetStats } = useAIBotTrading(
        selected_bot,
        tradingParams,
        { digits, quotes, decimalPlaces }
    );

    useEffect(() => {
        return () => {
            if (botState === 'running') {
                stopTrading();
            }
        };
    }, [botState, stopTrading]);

    const handleParamChange = (field: keyof TTradingParams) => (event: React.ChangeEvent<HTMLInputElement>) => {
        setTradingParams(prev => ({
            ...prev,
            [field]: event.target.value,
        }));
    };

    const handleStrategyChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
        if (botState === 'running') {
            stopTrading();
        }
        setSelectedBotId(event.target.value);
        resetStats();
    };

    const handleStartStop = () => {
        if (botState === 'running') {
            stopTrading();
        } else {
            startTrading();
        }
    };

    const getDigitPercentages = () => {
        if (digits.length === 0) return {};

        const last1000 = digits.slice(-1000);
        const digitCounts: { [key: number]: number } = {};

        for (let digit = 0; digit <= 9; digit++) {
            digitCounts[digit] = 0;
        }

        last1000.forEach((digit: number) => {
            if (digit >= 0 && digit <= 9) {
                digitCounts[digit]++;
            }
        });

        const percentages: { [key: number]: number } = {};
        Object.keys(digitCounts).forEach(key => {
            const digit = Number(key);
            percentages[digit] = (digitCounts[digit] / last1000.length) * 100;
        });

        return percentages;
    };

    const validateNumber = (value: string, minimum: number) => {
        const number = Number(value);
        return !Number.isNaN(number) && number >= minimum;
    };

    const last10Digits = digits.slice(-10);
    const percentages = getDigitPercentages();
    const currentPrice = quotes[quotes.length - 1]?.toFixed(decimalPlaces || 5) || 'Loading...';
    const lastDigit = last10Digits.length > 0 ? last10Digits[last10Digits.length - 1] : null;
    const validPercentages = Object.values(percentages).filter(percentage => percentage > 0);
    const maxPercentage = validPercentages.length > 0 ? Math.max(...validPercentages) : 0;
    const minPercentage = validPercentages.length > 0 ? Math.min(...validPercentages) : 0;

    return (
        <div className='smart-trader-pro'>
            <div className='smart-trader-pro__header'>
                <div>
                    <Text as='h1' size='m' weight='bold' className='smart-trader-pro__title'>
                        Smart Trader Pro
                    </Text>
                    <Text size='xs' color='less-prominent' className='smart-trader-pro__subtitle'>
                        Live digit trading workspace using the active SMART TRADERS Deriv session.
                    </Text>
                </div>
                <div className='smart-trader-pro__status'>
                    <span className={`smart-trader-pro__status-dot smart-trader-pro__status-dot--${botState}`} />
                    <Text size='xs' weight='bold'>
                        {botState === 'running' ? 'Running' : 'Ready'}
                    </Text>
                </div>
            </div>

            <div className='smart-trader-pro__workspace'>
                <section className='smart-trader-pro__panel smart-trader-pro__panel--strategy'>
                    <div className='smart-trader-pro__field'>
                        <Text size='xs' weight='bold'>
                            Strategy
                        </Text>
                        <select
                            className='smart-trader-pro__select'
                            value={selected_bot_id}
                            onChange={handleStrategyChange}
                        >
                            {AI_BOTS.map(bot => (
                                <option key={bot.id} value={bot.id}>
                                    {bot.name}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className='smart-trader-pro__description'>
                        <Text size='xs' color='less-prominent'>
                            {selected_bot.description}
                        </Text>
                    </div>
                </section>

                <section className='smart-trader-pro__panel smart-trader-pro__panel--market'>
                    <div className='smart-trader-pro__price-section'>
                        <Text size='xs' color='less-prominent'>
                            Current Price
                        </Text>
                        <div className='smart-trader-pro__price-value'>{currentPrice}</div>
                        {isLoading && (
                            <Text size='xxs' color='less-prominent'>
                                Loading tick stream...
                            </Text>
                        )}
                        {error && (
                            <Text size='xxs' color='loss-danger'>
                                {error}
                            </Text>
                        )}
                    </div>

                    <div className='smart-trader-pro__percentages-section'>
                        <Text size='xs' color='less-prominent'>
                            Percentages of the digits in the last 1000 ticks
                        </Text>
                        <div className='smart-trader-pro__percentages-grid'>
                            {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => {
                                const percentage = percentages[digit] || 0;
                                const isHighest = percentage > 0 && percentage === maxPercentage;
                                const isLowest =
                                    percentage > 0 && percentage === minPercentage && maxPercentage !== minPercentage;
                                const isCurrentDigit = digit === lastDigit;

                                return (
                                    <div
                                        key={digit}
                                        className={[
                                            'smart-trader-pro__percentage-item',
                                            isHighest ? 'smart-trader-pro__percentage-item--highest' : '',
                                            isLowest ? 'smart-trader-pro__percentage-item--lowest' : '',
                                            isCurrentDigit ? 'smart-trader-pro__percentage-item--current' : '',
                                        ].join(' ')}
                                    >
                                        <Text size='xs' weight='bold'>
                                            {digit}
                                        </Text>
                                        <Text size='xs' color='less-prominent'>
                                            {percentage.toFixed(1)}%
                                        </Text>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <div className='smart-trader-pro__last-digits-section'>
                        <Text size='xs' color='less-prominent'>
                            The last 10 digits
                        </Text>
                        <div className='smart-trader-pro__last-digits'>
                            {last10Digits.map((digit, index) => (
                                <div
                                    key={`${digit}-${index}`}
                                    className={`smart-trader-pro__digit-box ${
                                        index === last10Digits.length - 1 ? 'smart-trader-pro__digit-box--current' : ''
                                    }`}
                                >
                                    <Text size='xs' weight='bold'>
                                        {digit}
                                    </Text>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>

                <section className='smart-trader-pro__panel smart-trader-pro__panel--controls'>
                    <div className='smart-trader-pro__market-selector'>
                        <MarketSelector />
                    </div>

                    <div className='smart-trader-pro__inputs'>
                        <div className='smart-trader-pro__input-group'>
                            <Text size='xs'>Stake Amount</Text>
                            <input
                                className={`smart-trader-pro__input ${
                                    !validateNumber(tradingParams.stakeAmount, 0.35) ? 'has-error' : ''
                                }`}
                                type='number'
                                value={tradingParams.stakeAmount}
                                onChange={handleParamChange('stakeAmount')}
                                step='0.01'
                                min='0.35'
                            />
                        </div>
                        <div className='smart-trader-pro__input-group'>
                            <Text size='xs'>Martingale</Text>
                            <input
                                className={`smart-trader-pro__input ${
                                    !validateNumber(tradingParams.martingale, 0.1) ? 'has-error' : ''
                                }`}
                                type='number'
                                value={tradingParams.martingale}
                                onChange={handleParamChange('martingale')}
                                step='0.1'
                                min='0.1'
                            />
                        </div>
                        <div className='smart-trader-pro__input-group'>
                            <Text size='xs'>Take Profit (TP)</Text>
                            <input
                                className={`smart-trader-pro__input ${
                                    !validateNumber(tradingParams.takeProfit, 1) ? 'has-error' : ''
                                }`}
                                type='number'
                                value={tradingParams.takeProfit}
                                onChange={handleParamChange('takeProfit')}
                                step='0.01'
                                min='1'
                            />
                        </div>
                        <div className='smart-trader-pro__input-group'>
                            <Text size='xs'>Stop Loss (SL)</Text>
                            <input
                                className={`smart-trader-pro__input ${
                                    !validateNumber(tradingParams.stopLoss, 1) ? 'has-error' : ''
                                }`}
                                type='number'
                                value={tradingParams.stopLoss}
                                onChange={handleParamChange('stopLoss')}
                                step='0.01'
                                min='1'
                            />
                        </div>
                    </div>

                    <div className='smart-trader-pro__run-panel'>
                        <Text size='xs' color='less-prominent'>
                            Mini run panel
                        </Text>
                        <div className='smart-trader-pro__stats-table'>
                            <Text size='xs' weight='bold'>
                                W / L
                            </Text>
                            <Text size='xs' weight='bold'>
                                PnL
                            </Text>
                            <Text size='xs' weight='bold'>
                                TP
                            </Text>
                            <Text size='xs' weight='bold'>
                                SL
                            </Text>
                            <Text size='xs'>
                                {statistics.wins} / {statistics.losses}
                            </Text>
                            <Text size='xs' className={statistics.pnl >= 0 ? 'profit' : 'loss'}>
                                {(statistics.pnl || 0).toFixed(2)} USD
                            </Text>
                            <Text size='xs'>{tradingParams.takeProfit} USD</Text>
                            <Text size='xs'>{tradingParams.stopLoss} USD</Text>
                        </div>
                    </div>

                    <div className='smart-trader-pro__actions'>
                        <button
                            className={`smart-trader-pro__start-btn ${
                                botState === 'running' ? 'smart-trader-pro__start-btn--stop' : ''
                            }`}
                            onClick={handleStartStop}
                        >
                            {botState === 'running' ? 'Stop' : 'Start'}
                        </button>
                        <button className='smart-trader-pro__reset-btn' onClick={resetStats}>
                            Reset
                        </button>
                    </div>
                </section>

                <section className='smart-trader-pro__panel smart-trader-pro__panel--logs'>
                    <Text size='xs' color='less-prominent'>
                        Raw logs
                    </Text>
                    <div className='smart-trader-pro__logs'>
                        {logs.length === 0 ? (
                            <Text size='xs' color='less-prominent'>
                                No logs yet...
                            </Text>
                        ) : (
                            logs.map((log, index) => (
                                <div key={index} className='smart-trader-pro__log-entry'>
                                    <Text size='xs'>{log}</Text>
                                </div>
                            ))
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
});

export default SmartTraderPro;
