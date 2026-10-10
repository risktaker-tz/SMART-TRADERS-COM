// ═══════════════════════════════════════════════════════════════════
// Accumulators Chart card — byte-for-byte the standalone app's chart.
//
// Verifies:
//   • the card is collapsed by default and unfolds into the official
//     SmartCharts instance with the app's tick-chart defaults
//     (chart type "line", granularity 0);
//   • the app's own market browser (ChartTitle) is the chart's top
//     widget and routes picks through the lab's shared symbol store;
//   • the ACCU proposal stream drives the growing barrier pair with
//     the app's exact barrier configuration (BETWEEN shade, delayed
//     display, green inside / red crossed);
//   • the card area is exactly the chart — no market read-out, no
//     tick-counter strip;
//   • both subscriptions (proposal + chart ticks) are fully released
//     on unmount.
// ═══════════════════════════════════════════════════════════════════

jest.mock('@/external/bot-skeleton/services/api/api-base', () => ({
    api_base: { api: null as { send: jest.Mock; onMessage: jest.Mock } | null },
}));
jest.mock('@/external/bot-skeleton/services/api/chart-api', () => ({
    __esModule: true,
    default: { api: null as { send: jest.Mock; onMessage: jest.Mock } | null },
}));
jest.mock('@/hooks/useStore', () => {
    // A single stable mock instance — the component resolves the same
    // onSymbolChange the test asserts on.
    const onSymbolChange = jest.fn();
    return {
        useStore: () => ({
            ui: { is_dark_mode_on: true },
            chart_store: {
                symbol: 'R_100',
                onSymbolChange,
            },
        }),
    };
});
jest.mock('@deriv-com/ui', () => ({
    useDevice: () => ({ isDesktop: true, isMobile: false }),
}));
jest.mock('@/pages/chart/toolbar-widgets', () => ({
    __esModule: true,
    default: function MockChartToolbar() {
        return <div data-testid='mock-chart-toolbar' />;
    },
}));
jest.mock('@deriv-com/derivatives-charts', () => ({
    __esModule: true,
    ChartTitle: (props: { onChange?: (symbol: string) => void }) => (
        <button type='button' data-testid='mock-chart-title' onClick={() => props.onChange?.('R_10')}>
            Markets
        </button>
    ),
    SmartChart: (props: {
        symbol?: string;
        chartType?: string;
        granularity?: number;
        settings?: { theme?: string };
        barriers?: Array<Record<string, unknown>>;
        topWidgets?: () => React.ReactNode;
        toolbarWidget?: () => React.ReactNode;
        requestSubscribe?: (req: Record<string, unknown>, callback: (data: unknown) => void) => Promise<void>;
    }) => {
        const { useEffect } = jest.requireActual('react');
        const { requestSubscribe, symbol } = props;
        useEffect(() => {
            void requestSubscribe?.({ ticks_history: symbol, style: 'ticks', subscribe: 1 }, () => undefined);
        }, [requestSubscribe, symbol]);
        return (
            <div
                data-testid='smart-chart'
                data-symbol={props.symbol}
                data-chart-type={props.chartType}
                data-granularity={String(props.granularity)}
                data-theme={props.settings?.theme}
                data-barriers={JSON.stringify(props.barriers ?? [])}
            >
                <div data-testid='chart-top-widget-slot'>{props.topWidgets?.()}</div>
                {props.toolbarWidget?.()}
            </div>
        );
    },
}));

import { api_base } from '@/external/bot-skeleton/services/api/api-base';
import chart_api from '@/external/bot-skeleton/services/api/chart-api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AccumulatorLiveChartCard from '../accumulator-live-chart-card';

const chartSendMock = jest.fn();
const accuSendMock = jest.fn();
const chartUnsubscribeMock = jest.fn();
const accuUnsubscribeMock = jest.fn();

const renderCard = () =>
    render(
        <AccumulatorLiveChartCard
            symbol='R_100'
            symbolDisplayName='Random 100 Index'
            stake={10}
            growthRate={0.03}
            takeProfit={null}
            currency='USD'
        />,
    );

beforeEach(() => {
    window.localStorage.clear();
    jest.clearAllMocks();
    accuSendMock.mockResolvedValue({
        proposal: {
            id: 'prop-1',
            spot: 613.5,
            contract_details: {
                high_barrier: '620.25',
                low_barrier: '606.75',
            },
        },
        subscription: { id: 'prop-1' },
    });
    (api_base as unknown as { api: unknown }).api = {
        send: accuSendMock,
        onMessage: () => ({ subscribe: () => ({ unsubscribe: accuUnsubscribeMock }) }),
    };
    chartSendMock.mockResolvedValue({ subscription: { id: 'chart-1' }, history: { prices: [] } });
    (chart_api as unknown as { api: unknown }).api = {
        send: chartSendMock,
        onMessage: () => ({ subscribe: () => ({ unsubscribe: chartUnsubscribeMock }) }),
    };
});

const expand = () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: 'Expand Accumulators Chart' }));
};

describe('Accumulators Chart card — the standalone app\u2019s chart, byte for byte', () => {
    it('renders collapsed by default and mounts the tick chart on expand', () => {
        renderCard();
        expect(screen.queryByTestId('smart-chart')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Expand Accumulators Chart' }));
        const chart = screen.getByTestId('smart-chart');
        expect(chart).toHaveAttribute('data-symbol', 'R_100');
        expect(chart).toHaveAttribute('data-chart-type', 'line');
        expect(chart).toHaveAttribute('data-granularity', '0');
        expect(chart).toHaveAttribute('data-theme', 'dark');
        expect(screen.getByTestId('mock-chart-toolbar')).toBeInTheDocument();
    });

    it('mounts the app\u2019s market browser as the top widget and routes picks through the shared symbol store', async () => {
        const { useStore } = jest.requireMock('@/hooks/useStore') as {
            useStore: () => { chart_store: { onSymbolChange: jest.Mock } };
        };
        expand();
        const picker = screen.getByTestId('mock-chart-title');
        expect(picker).toBeInTheDocument();
        fireEvent.click(picker);
        // The zip's ChartTitle pick goes through the lab's shared symbol
        // store — the same switch the app's own chart page performs.
        await waitFor(() => expect(useStore().chart_store.onSymbolChange).toHaveBeenCalledWith('R_10'));
    });

    it('sends the ACCU proposal stream and renders the growing barrier pair in the safe green state', async () => {
        expand();
        await waitFor(() => expect(accuSendMock).toHaveBeenCalled());
        const request = accuSendMock.mock.calls[0][0] as Record<string, unknown>;
        expect(request).toMatchObject({
            proposal: 1,
            amount: 10,
            basis: 'stake',
            contract_type: 'ACCU',
            currency: 'USD',
            symbol: 'R_100',
            growth_rate: 0.03,
            subscribe: 1,
        });
        await waitFor(() => expect(screen.getByTestId('smart-chart').getAttribute('data-barriers')).not.toBe('[]'));
        const barriers = JSON.parse(screen.getByTestId('smart-chart').getAttribute('data-barriers') ?? '[]') as Array<Record<string, unknown>>;
        expect(barriers).toHaveLength(1);
        expect(barriers[0]).toMatchObject({
            shade: 'BETWEEN',
            high: '620.25',
            low: '606.75',
            relative: false,
            draggable: false,
            hideBarrierLine: false,
            hideOffscreenBarrier: true,
            hideOffscreenLine: true,
            hidePriceLabel: false,
            color: '#008832',
            shadeColor: '#008832',
        });
    });

    it('turns the barrier pair red the moment the spot touches or crosses either line', async () => {
        // First response inside the pair; the follow-up push crosses the
        // displayed (previous tick's) barrier — the delayed-display rule.
        accuSendMock.mockResolvedValue({
            proposal: {
                id: 'prop-1',
                spot: 613.5,
                contract_details: { high_barrier: '620.25', low_barrier: '606.75' },
            },
            subscription: { id: 'prop-1' },
        });
        const listenerRef: { current: ((payload: { data: unknown }) => void) | null } = { current: null };
        (api_base as unknown as { api: { send: jest.Mock; onMessage: () => { subscribe: (cb: (payload: { data: unknown }) => void) => { unsubscribe: () => void } } } }).api = {
            send: accuSendMock,
            onMessage: () => ({
                subscribe: (cb: (payload: { data: unknown }) => void) => {
                    listenerRef.current = cb;
                    return { unsubscribe: accuUnsubscribeMock };
                },
            }),
        };
        expand();
        await waitFor(() => expect(screen.getByTestId('smart-chart').getAttribute('data-barriers')).not.toBe('[]'));
        expect(JSON.parse(screen.getByTestId('smart-chart').getAttribute('data-barriers') ?? '[]')[0].color).toBe('#008832');

        listenerRef.current?.({ data: {
            msg_type: 'proposal',
            proposal: {
                id: 'prop-1',
                spot: 630, // above the DISPLAYED high barrier 620.25 → crossed
                contract_details: { high_barrier: '622.00', low_barrier: '608.50' },
            },
            subscription: { id: 'prop-1' },
        } });
        await waitFor(() => {
            const barriers = JSON.parse(screen.getByTestId('smart-chart').getAttribute('data-barriers') ?? '[]') as Array<Record<string, unknown>>;
            expect(barriers[0].color).toBe('#cc2e3d');
        });
        // The displayed pair is still the PREVIOUS tick's barriers.
        const barriers = JSON.parse(screen.getByTestId('smart-chart').getAttribute('data-barriers') ?? '[]') as Array<Record<string, unknown>>;
        expect(barriers[0].high).toBe('620.25');
        expect(barriers[0].low).toBe('606.75');
    });

    it('renders exactly the chart — no market read-out and no tick-counter strip', () => {
        expand();
        expect(screen.getByTestId('smart-chart')).toBeInTheDocument();
        expect(screen.queryByText('Selected Market')).not.toBeInTheDocument();
        expect(screen.queryByText('Growth Rate')).not.toBeInTheDocument();
        expect(screen.queryByText('Ticks')).not.toBeInTheDocument();
        expect(screen.queryByText('Payout')).not.toBeInTheDocument();
    });

    it('releases both the proposal stream and the chart tick stream on unmount', async () => {
        const { unmount } = renderCard();
        fireEvent.click(screen.getByRole('button', { name: 'Expand Accumulators Chart' }));
        await waitFor(() => expect(accuSendMock).toHaveBeenCalled());
        unmount();
        expect(accuUnsubscribeMock).toHaveBeenCalled();
        expect(accuSendMock).toHaveBeenCalledWith({ forget: 'prop-1' });
        expect(chartUnsubscribeMock).toHaveBeenCalled();
        expect(chartSendMock).toHaveBeenCalledWith({ forget: 'chart-1' });
    });
});
