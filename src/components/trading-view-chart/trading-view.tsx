import ChartWrapper from '@/pages/chart/chart-wrapper';
import './trading-view.scss';

const TradingViewComponent = () => {
    return (
        <div className='trading-view-chart'>
            <ChartWrapper prefix='trading-view' show_digits_stats={false} />
        </div>
    );
};

export default TradingViewComponent;
