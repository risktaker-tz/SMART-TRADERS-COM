import './trading-view.scss';

const TradingViewComponent = () => {
    return (
        <div className='trading-view-chart'>
            <iframe
                id='trading-view-iframe'
                title='Deriv TradingView'
                src='https://tradingview.deriv.com/'
                allow='fullscreen; clipboard-read; clipboard-write'
                referrerPolicy='strict-origin-when-cross-origin'
            />
        </div>
    );
};

export default TradingViewComponent;
