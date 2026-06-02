import React, { useState, useEffect } from 'react';
import { useDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import Loading from '@/components/shared_ui/loading';
import AnalysisConfiguration from '../../components/analysis-configuration';
import CurrentPrice from '../../components/current-price';
import RecentPattern from '../../components/recent-pattern';
import ProbabilityAnalysis from '../../components/probability-analysis';
import TradingProbabilityGuide from '../../components/trading-probability-guide';
import './tick-patterns.scss';

export type TradeType = 'rise_fall' | 'even_odd' | 'over_under' | 'digit_frequency';

const STORAGE_KEY = 'analysis_tool_config';

const TickPatterns = () => {
    const [tradeType, setTradeType] = useState<TradeType>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved).tradeType ?? 'rise_fall' : 'rise_fall';
        } catch { return 'rise_fall'; }
    });
    const [tickCount, setTickCount] = useState<number>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved).tickCount ?? 1000 : 1000;
        } catch { return 1000; }
    });
    const [overBarrier, setOverBarrier] = useState<number>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved).overBarrier ?? 0 : 0;
        } catch { return 0; }
    });
    const [underBarrier, setUnderBarrier] = useState<number>(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return saved ? JSON.parse(saved).underBarrier ?? 9 : 9;
        } catch { return 9; }
    });
    const { isLoading } = useDigitAnalysisContext();

    useEffect(() => {
        const config = { tradeType, tickCount, overBarrier, underBarrier };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    }, [tradeType, tickCount, overBarrier, underBarrier]);

    return (
        <div className='tick-patterns'>
            {isLoading && <Loading />}
            <div className='tick-patterns__content'>
                <AnalysisConfiguration
                    tradeType={tradeType}
                    setTradeType={setTradeType}
                    tickCount={tickCount}
                    setTickCount={setTickCount}
                    overBarrier={overBarrier}
                    setOverBarrier={setOverBarrier}
                    underBarrier={underBarrier}
                    setUnderBarrier={setUnderBarrier}
                />
                <CurrentPrice
                    tradeType={tradeType}
                    tickCount={tickCount}
                    overBarrier={overBarrier}
                    underBarrier={underBarrier}
                />
                <RecentPattern
                    tradeType={tradeType}
                    overBarrier={overBarrier}
                    underBarrier={underBarrier}
                />
                <ProbabilityAnalysis
                    tradeType={tradeType}
                    tickCount={tickCount}
                    overBarrier={overBarrier}
                    underBarrier={underBarrier}
                />
                <TradingProbabilityGuide />
            </div>
        </div>
    );
};

export default TickPatterns;
