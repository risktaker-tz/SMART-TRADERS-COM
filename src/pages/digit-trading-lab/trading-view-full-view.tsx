// Full-view Trading View overlay for the Trading Lab.
//
// Opened from the Live Chart card's "Open Trading View" action. The lab
// stays mounted underneath — this is a fixed layer, so closing it returns
// the user exactly where they were (no navigation, no lost state). Escape
// routes: the back button and the Escape key.
//
// The view always opens on the lab's SELECTED market (TradingView accepts
// a symbol parameter, unlike charts.deriv.com), while TradingView keeps
// the user's drawings, indicators and layout on its own origin. The
// interval choice is remembered by the lab in localStorage.
import React, { useEffect, useState } from 'react';
import classNames from 'classnames';
import {
    buildTradingViewEmbedUrl,
    readTradingViewInterval,
    TRADINGVIEW_INTERVALS,
    writeTradingViewInterval,
} from './trading-view-embed';

interface TradingViewFullViewProps {
    /** The lab's selected market (Deriv symbol code, shown in the bar). */
    symbol: string;
    /** The mapped TradingView symbol (from toTradingViewSymbol). */
    tvSymbol: string;
    /** The market's display name (shown in the bar + iframe title). */
    displayName: string;
    /** Follows the app theme, like the SmartCharts card does. */
    dark: boolean;
    onClose: () => void;
}

const TradingViewFullView: React.FC<TradingViewFullViewProps> = ({
    symbol,
    tvSymbol,
    displayName,
    dark,
    onClose,
}) => {
    const [interval, setIntervalValue] = useState(readTradingViewInterval);

    // Escape closes; page scroll is locked while the view is open.
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            document.body.style.overflow = previousOverflow;
        };
    }, [onClose]);

    return (
        <div
            className='dtl__tv-view'
            role='dialog'
            aria-modal='true'
            aria-label={`Trading View — ${displayName}`}
        >
            <div className='dtl__tv-view-bar'>
                <button type='button' className='dtl__tv-view-back' onClick={onClose}>
                    ← Back to Trading Lab
                </button>
                <div className='dtl__tv-view-market'>
                    <span className='dtl__tv-view-market-label'>Trading View</span>
                    <span className='dtl__tv-view-market-name'>
                        {displayName} ({symbol})
                    </span>
                </div>
                <div className='dtl__tv-view-intervals' role='group' aria-label='Trading View chart interval'>
                    {TRADINGVIEW_INTERVALS.map(entry => (
                        <button
                            key={entry.value}
                            type='button'
                            className={classNames('dtl__tv-view-interval', {
                                'dtl__tv-view-interval--active': entry.value === interval,
                            })}
                            aria-pressed={entry.value === interval}
                            onClick={() => {
                                writeTradingViewInterval(entry.value);
                                setIntervalValue(entry.value);
                            }}
                        >
                            {entry.label}
                        </button>
                    ))}
                </div>
            </div>
            <iframe
                className='dtl__tv-view-frame'
                title={`Trading View — ${displayName} (${symbol})`}
                src={buildTradingViewEmbedUrl({ tvSymbol, interval, dark })}
                allow='clipboard-write'
                allowFullScreen
            />
        </div>
    );
};

export default TradingViewFullView;
