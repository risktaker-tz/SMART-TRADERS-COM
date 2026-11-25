// Full-view Trading View for the Trading Lab — the app's OWN Trading View:
// the exact same component and charts.deriv.com URL the app's Trading View
// tab uses, opened over the lab right below the app header. The header
// keeps its normal flow (Reports / live tick price) and carries the escape
// route ("Back to Trading Lab") while the view is open; the tab bar and the
// page content stay covered underneath, and closing returns the lab exactly
// as it was — nothing underneath is unmounted or scrolled.
//
// The hosted page's own "deriv" word strip is reclaimed for the chart: the
// embed is shifted up behind the layer's top edge (overflow hidden), which
// is exactly the vertical space the chart gains. Escape routes: the header
// button and the Escape key.
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useSyncExternalStore } from 'react';
import TradingViewComponent from '@/components/trading-view-chart/trading-view';
import {
    isTradingViewFullViewOpen,
    setTradingViewFullViewOpen,
    subscribeTradingViewFullViewOpen,
} from '@/components/trading-view-chart/full-view-bus';

const TradingViewFullView = () => {
    const isOpen = useSyncExternalStore(subscribeTradingViewFullViewOpen, isTradingViewFullViewOpen);
    const layerRef = useRef<HTMLDivElement | null>(null);

    // Escape closes the view.
    useEffect(() => {
        if (!isOpen) return undefined;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setTradingViewFullViewOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen]);

    // The layer starts exactly where the app header ends (measured at
    // runtime, so it follows the header height on every breakpoint) and
    // fills the rest of the viewport.
    useEffect(() => {
        if (!isOpen) return undefined;
        const positionBelowHeader = () => {
            const header = document.querySelector('.app-header, .deriv-header');
            const top = header ? header.getBoundingClientRect().bottom : 78;
            layerRef.current?.style.setProperty('--dtl-tv-top', `${Math.max(0, top)}px`);
        };
        positionBelowHeader();
        window.addEventListener('resize', positionBelowHeader);
        return () => window.removeEventListener('resize', positionBelowHeader);
    }, [isOpen]);

    if (!isOpen) return null;

    // Body-level portal: immune to any stacking context inside the lab page,
    // positioned relative to the viewport.
    return createPortal(
        <div ref={layerRef} className='dtl__tv-view' role='dialog' aria-modal='true' aria-label='Trading View'>
            <TradingViewComponent />
        </div>,
        document.body
    );
};

export default TradingViewFullView;
