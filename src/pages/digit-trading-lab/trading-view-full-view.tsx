// Full-view Trading View overlay for the Trading Lab.
//
// Opened from the Live Chart card's "Open Trading View" action. The lab
// stays mounted underneath — this is a fixed layer, so closing it returns
// the user exactly where they were (no navigation, no lost state). The
// overlay chrome is deliberately minimal: just the escape route back.
// Everything else — timeframes, indicators, drawings — is TradingView's
// own UI, remembered by TradingView on its origin.
//
// When the selected market has a TradingView counterpart the view opens
// directly on it; otherwise TradingView opens on its own last symbol and
// the user picks any market from there. Escape routes: the back button
// and the Escape key.
import React, { useEffect } from 'react';
import { buildTradingViewEmbedUrl } from './trading-view-embed';

interface TradingViewFullViewProps {
    /** The lab's selected market (Deriv symbol code, in the iframe title). */
    symbol: string;
    /** The mapped TradingView symbol, or null to open TradingView's own. */
    tvSymbol: string | null;
    /** The market's display name (iframe title). */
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
            </div>
            <iframe
                className='dtl__tv-view-frame'
                title={`Trading View — ${displayName} (${symbol})`}
                src={buildTradingViewEmbedUrl({ tvSymbol, dark })}
                allow='clipboard-write'
                allowFullScreen
            />
        </div>
    );
};

export default TradingViewFullView;
