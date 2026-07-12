import './trading-view.scss';

const TradingViewComponent = () => {
    return (
        <div className='trading-view-chart'>
            <iframe
                id='trading-view-iframe'
                title='Deriv TradingView'
                src='https://charts.deriv.com/deriv?hide-signup=true'
                allow='fullscreen; clipboard-read; clipboard-write'
                referrerPolicy='strict-origin-when-cross-origin'
                sandbox='allow-downloads allow-forms allow-modals allow-popups allow-presentation allow-scripts'
            />
        </div>
    );
};

export default TradingViewComponent;
