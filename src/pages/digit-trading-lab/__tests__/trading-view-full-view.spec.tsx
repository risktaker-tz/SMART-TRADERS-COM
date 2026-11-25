// The Trading Lab's full-view Trading View: the app's own chart component
// (byte-identical to the app's Trading View tab), the escape route that
// lives in the app header right after the live tick price, and the shared
// bus both sides talk through.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import {
    isTradingViewFullViewOpen,
    setTradingViewFullViewOpen,
    subscribeTradingViewFullViewOpen,
} from '@/components/trading-view-chart/full-view-bus';
import TradingViewEscapeRoute from '@/components/layout/header/trading-view-escape-route';
import TradingViewFullView from '../trading-view-full-view';

describe('Trading View full view bus', () => {
    it('opens, notifies subscribers and closes', () => {
        const seen: boolean[] = [];
        const unsubscribe = subscribeTradingViewFullViewOpen(open => seen.push(open));
        setTradingViewFullViewOpen(true);
        expect(isTradingViewFullViewOpen()).toBe(true);
        setTradingViewFullViewOpen(true); // same state — no duplicate notification
        setTradingViewFullViewOpen(false);
        expect(isTradingViewFullViewOpen()).toBe(false);
        unsubscribe();
        expect(seen).toEqual([true, false]);
    });
});

describe('Trading View full view overlay', () => {
    afterEach(() => {
        setTradingViewFullViewOpen(false);
    });

    it('renders nothing while closed', () => {
        render(<TradingViewFullView />);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('opens the app Trading View below the header and closes on Escape', () => {
        render(<TradingViewFullView />);
        act(() => setTradingViewFullViewOpen(true));
        const dialog = screen.getByRole('dialog', { name: 'Trading View' });
        // Byte-identical to the app's Trading View tab: the same component,
        // the same charts.deriv.com URL — nothing added, nothing removed.
        const frame = within(dialog).getByTitle('Deriv TradingView');
        expect(frame).toHaveAttribute('src', 'https://charts.deriv.com/deriv?hide-signup=true');
        // Escape closes; the lab underneath was never unmounted.
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(isTradingViewFullViewOpen()).toBe(false);
    });
});

describe('Trading View escape route in the app header', () => {
    afterEach(() => {
        setTradingViewFullViewOpen(false);
    });

    it('shows only while the full view is open and closes it on click', () => {
        render(<TradingViewEscapeRoute />);
        expect(screen.queryByRole('button', { name: /Back to Trading Lab/ })).not.toBeInTheDocument();
        act(() => setTradingViewFullViewOpen(true));
        fireEvent.click(screen.getByRole('button', { name: /Back to Trading Lab/ }));
        expect(isTradingViewFullViewOpen()).toBe(false);
        expect(screen.queryByRole('button', { name: /Back to Trading Lab/ })).not.toBeInTheDocument();
    });
});
