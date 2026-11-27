// DIGIT HELPER SECTION (navigation addendum) — verification:
//   • The dedicated view renders EXACTLY ten digit circles (0–9) whose
//     percentages ARE the Advanced O/U Pro Live Digit Distribution math:
//     createMatchesDistribution over the lab's analysis window (the same
//     snapshot the OUP workspace renders, same toFixed(1) convention).
//   • The section follows Bubble Lab's OWN selected market — the stream
//     provider is pinned to context.symbol and re-keyed per market (a
//     switch tears the previous stream down; no stale data is shown while
//     the new market's eligibility is being confirmed).
//   • Market eligibility goes through the application's SHARED cached
//     contracts_for capability (getMarketContractTypes): DIGITOVER +
//     DIGITUNDER required; unsupported markets render the clear unavailable
//     state and NEVER mount a subscription; an unreachable catalogue is
//     reported honestly (unconfirmed) with a bounded automatic retry.
import React from 'react';
import type { TDigitAnalysisContext } from '@/components/shared_ui/digit-analyzer/digit-analysis-context';
import { createMatchesDistribution } from '@/pages/digit-trading-lab/matches-tool-engine';
import { render, screen } from '@testing-library/react';
import { act } from '@testing-library/react';
import type { TBubbleLabContext } from '../bubble-lab-bridge';
import { BubbleLabDigitHelper, isOverUnderSupportedMarket } from '../BubbleLabDigitHelper';

// The shared contract-capability service is mocked (never the network): each
// test pins the catalogue verdict per market.
jest.mock('@/pages/digit-trading-lab/digit-trading-engine', () => {
    const actual = jest.requireActual<typeof import('@/pages/digit-trading-lab/digit-trading-engine')>(
        '@/pages/digit-trading-lab/digit-trading-engine'
    );
    return {
        ...actual,
        getMarketContractTypes: jest.fn(async (symbol: string) => {
            if (symbol === 'R_100') return ['DIGITOVER', 'DIGITUNDER', 'DIGITEVEN', 'DIGITODD', 'DIGITMATCH', 'DIGITDIFF'];
            if (symbol === 'R_75') return ['DIGITOVER', 'DIGITUNDER'];
            if (symbol === 'BOOM500') return ['CALL', 'PUT'];
            return [];
        }),
    };
});
const mockedGetMarketContractTypes = jest.requireMock('@/pages/digit-trading-lab/digit-trading-engine')[
    'getMarketContractTypes'
] as jest.Mock;

// The real provider would open the analysis socket; these specs pin the
// stream with deterministic fixture data (the section's wiring is under
// test, not the WebSocket plumbing) and RECORD every mount with its symbol
// so subscription ownership is asserted directly.
const mockProviderMounts: Array<string | undefined> = [];
let mockStreamFixture: TDigitAnalysisContext = {
    symbol: 'stream-symbol',
    digits: [],
    quotes: [],
    latestDigit: null,
    isLoading: false,
    error: null,
    decimalPlaces: 2,
};
jest.mock('@/components/shared_ui/digit-analyzer/digit-analysis-context', () => {
    const actual = jest.requireActual<typeof import('@/components/shared_ui/digit-analyzer/digit-analysis-context')>(
        '@/components/shared_ui/digit-analyzer/digit-analysis-context'
    );
    return {
        ...actual,
        DigitAnalysisProvider: ({ children, symbol }: React.PropsWithChildren<{ symbol?: string }>) => {
            mockProviderMounts.push(symbol);
            return <>{children}</>;
        },
        useDigitAnalysisContext: () => mockStreamFixture,
    };
});

const contextFixture = (overrides: Partial<TBubbleLabContext> = {}): TBubbleLabContext =>
    ({
        loginid: 'VRC12345',
        isVirtual: true,
        currency: 'USD',
        contractType: 'over_under',
        contractLabel: 'Over/Under',
        contractOptions: [],
        symbol: 'R_100',
        symbolName: 'Volatility 100 Index',
        marketOptions: [],
        barrierDigit: 5,
        predictionOptions: [],
        config: {
            baseStake: 1,
            stakeMode: 'fixed',
            percentageStake: 1,
            takeProfit: 0,
            stopLoss: 0,
            tradeLimit: 0,
            purchaseDuration: 1,
            durationUnit: 't',
            mmType: 'none',
            mmParam: 0,
            executionMode: 'conditions',
            tickSpeed: 'normal',
            prediction: 'over',
        },
        session: {
            isRunning: false,
            isWaitingForSettlement: false,
            totalTrades: 0,
            wins: 0,
            losses: 0,
            sessionPnl: 0,
            grossWin: 0,
            grossLoss: 0,
            lastProfit: 0,
            currentStake: 1,
        },
        startBlockReason: null,
        ...overrides,
    }) as TBubbleLabContext;

const flushEligibility = async () => {
    await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
    });
};

beforeEach(() => {
    jest.clearAllMocks();
    mockProviderMounts.length = 0;
    mockStreamFixture = {
        symbol: 'stream-symbol',
        digits: [],
        quotes: [],
        latestDigit: null,
        isLoading: false,
        error: null,
        decimalPlaces: 2,
    };
});

describe('Digit Helper — market eligibility (shared contract-capability service)', () => {
    it('requires exactly the Over/Under contract types (DIGITOVER + DIGITUNDER)', () => {
        expect(isOverUnderSupportedMarket(['DIGITOVER', 'DIGITUNDER'])).toBe(true);
        expect(isOverUnderSupportedMarket(['DIGITOVER', 'DIGITUNDER', 'DIGITEVEN'])).toBe(true);
        expect(isOverUnderSupportedMarket(['DIGITOVER'])).toBe(false);
        expect(isOverUnderSupportedMarket(['DIGITUNDER'])).toBe(false);
        expect(isOverUnderSupportedMarket(['DIGITEVEN', 'DIGITODD'])).toBe(false);
        expect(isOverUnderSupportedMarket([])).toBe(false);
    });

    it('an unsupported market renders the clear unavailable state and never mounts a subscription', async () => {
        render(<BubbleLabDigitHelper context={contextFixture({ symbol: 'BOOM500', symbolName: 'Boom 500 Index' })} />);
        await flushEligibility();
        expect(screen.getByText(/does not support Over\/Under contracts/i)).toBeInTheDocument();
        // No stream, no board, no fabricated values.
        expect(mockProviderMounts).toHaveLength(0);
        expect(screen.queryByText(/Sample/)).toBeNull();
        expect(screen.queryByText('Live Digit Distribution')).toBeInTheDocument(); // head only
        expect(screen.queryByText(/percent, rank/)).toBeNull();
    });

    it('an unreachable catalogue reports "could not be confirmed" honestly — then the bounded retry recovers', async () => {
        jest.useFakeTimers();
        try {
            mockedGetMarketContractTypes.mockResolvedValueOnce([]); // catalogue unreachable
            mockedGetMarketContractTypes.mockResolvedValue(['DIGITOVER', 'DIGITUNDER']); // recovery
            render(<BubbleLabDigitHelper context={contextFixture()} />);
            await act(async () => {
                await Promise.resolve();
                await Promise.resolve();
            });
            expect(screen.getByText(/could not be confirmed/i)).toBeInTheDocument();
            expect(mockProviderMounts).toHaveLength(0);
            // The retry cadence matches the engine's negative TTL.
            await act(async () => {
                jest.advanceTimersByTime(15_000);
                await Promise.resolve();
                await Promise.resolve();
            });
            expect(screen.getByText('Live Digit Distribution')).toBeInTheDocument();
            expect(mockProviderMounts[mockProviderMounts.length - 1]).toBe('R_100');
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('Digit Helper — the Advanced O/U Pro distribution, verbatim', () => {
    // 60× digit 9 then 40× digit 1 → counts[9]=60, counts[1]=40 over a
    // 100-tick window: percentages 60.0% / 40.0%, every other digit 0.0%;
    // ranks: 9→#1, 1→#2, then the zero-tie digits in ascending order.
    const skewedDigits = [...Array.from({ length: 60 }, () => 9), ...Array.from({ length: 40 }, () => 1)];

    it('renders ten distinct circles whose percentages equal the OUP snapshot math', async () => {
        mockStreamFixture = {
            ...mockStreamFixture,
            digits: skewedDigits,
            quotes: skewedDigits.map(() => 1000),
            latestDigit: 9,
        };
        const { container } = render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();

        // Exactly ten circles, one per digit 0–9.
        for (let digit = 0; digit <= 9; digit++) {
            expect(container.querySelector(`.bl-digit-helper__circle--digit-${digit}`)).not.toBeNull();
        }
        expect(container.querySelectorAll('.bl-digit-helper__circle')).toHaveLength(10);

        // The rendered percentages ARE the reference calculation.
        const snapshot = createMatchesDistribution(skewedDigits, 1000);
        expect(snapshot.sampleSize).toBe(100);
        expect(snapshot.percentages[9]).toBeCloseTo(60, 5);
        expect(snapshot.percentages[1]).toBeCloseTo(40, 5);
        expect(screen.getByText('60.0%')).toBeInTheDocument();
        expect(screen.getByText('40.0%')).toBeInTheDocument();
        expect(screen.getAllByText('0.0%')).toHaveLength(8);

        // The OUP rank map preserved: #1 on the most-appearing digit, ties
        // broken by digit ascending; only the top three chips are accented.
        const cellFor = (digit: number) =>
            container.querySelector(`.bl-digit-helper__circle--digit-${digit}`)?.parentElement as Element;
        expect(cellFor(9).querySelector('.bl-digit-helper__rank')?.textContent).toBe('#1');
        expect(cellFor(1).querySelector('.bl-digit-helper__rank')?.textContent).toBe('#2');
        expect(cellFor(0).querySelector('.bl-digit-helper__rank')?.textContent).toBe('#3');
        expect(cellFor(8).querySelector('.bl-digit-helper__rank')?.textContent).toBe('#10');
        expect(cellFor(9).querySelector('.bl-digit-helper__rank')?.classList.contains('bl-digit-helper__rank--top')).toBe(
            true
        );
        expect(cellFor(8).querySelector('.bl-digit-helper__rank')?.classList.contains('bl-digit-helper__rank--top')).toBe(
            false
        );
    });

    it('marks the latest digit with the coral pointer and ring — the reference --latest semantics', async () => {
        mockStreamFixture = {
            ...mockStreamFixture,
            digits: skewedDigits,
            quotes: skewedDigits.map(() => 1000),
            latestDigit: 9,
        };
        const { container } = render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        const digit9Circle = container.querySelector('.bl-digit-helper__circle--digit-9') as Element;
        expect(digit9Circle.classList.contains('bl-digit-helper__circle--latest')).toBe(true);
        // The pointer floats in the digit-9 cell only.
        expect(container.querySelectorAll('.bl-digit-helper__pointer')).toHaveLength(1);
        expect(digit9Circle.parentElement?.querySelector('.bl-digit-helper__pointer')).not.toBeNull();
        expect(
            digit9Circle.parentElement?.getAttribute('aria-label')
        ).toBe('Digit 9: 60.0 percent, rank 1, latest');
    });

    it('follows the lab analysis window (context.labAnalysis.tickCount) — never a different default', async () => {
        mockStreamFixture = {
            ...mockStreamFixture,
            digits: Array.from({ length: 600 }, (_, i) => i % 10),
            quotes: Array.from({ length: 600 }, (_, i) => 1000 + (i % 7) * 0.1),
            latestDigit: 3,
        };
        render(
            <BubbleLabDigitHelper
                context={contextFixture({ labAnalysis: { tickCount: 500, barrierMode: 'manual', barrierRank: 'most_1' } })}
            />
        );
        await flushEligibility();
        expect(screen.getByText('Sample 500 of 500 ticks')).toBeInTheDocument();
        // Uniform 500-tick window → every digit exactly 10.0%.
        expect(screen.getAllByText('10.0%')).toHaveLength(10);
    });

    it('defaults to the lab-established 1000-tick window when no lab analysis is published', async () => {
        mockStreamFixture = {
            ...mockStreamFixture,
            digits: Array.from({ length: 600 }, (_, i) => i % 10),
            quotes: Array.from({ length: 600 }, (_, i) => 1000 + (i % 7) * 0.1),
            latestDigit: 3,
        };
        render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        expect(screen.getByText('Sample 600 of 1,000 ticks')).toBeInTheDocument();
    });
});

describe('Digit Helper — stream states and market synchronization', () => {
    it('follows Bubble Lab\u0027s own selected market: the provider is pinned to context.symbol', async () => {
        mockStreamFixture = {
            ...mockStreamFixture,
            digits: Array.from({ length: 100 }, (_, i) => i % 10),
            quotes: Array.from({ length: 100 }, (_, i) => 1000 + (i % 7) * 0.1),
            latestDigit: 3,
        };
        render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        // The market-keyed provider streamed EXACTLY Bubble Lab's market.
        expect(mockProviderMounts[mockProviderMounts.length - 1]).toBe('R_100');
        expect(screen.getByText('Volatility 100 Index')).toBeInTheDocument();
    });

    it('a market switch invalidates the previous view first — no stale data while the new market is confirmed', async () => {
        mockStreamFixture = {
            ...mockStreamFixture,
            digits: Array.from({ length: 100 }, (_, i) => i % 10),
            quotes: Array.from({ length: 100 }, (_, i) => 1000 + (i % 7) * 0.1),
            latestDigit: 3,
        };
        const { rerender } = render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        expect(screen.getByText('Sample 100 of 1,000 ticks')).toBeInTheDocument();

        rerender(<BubbleLabDigitHelper context={contextFixture({ symbol: 'R_75', symbolName: 'Volatility 75 Index' })} />);
        // Between markets: the honest checking state — the old market's
        // distribution is gone (never displayed for the wrong market).
        expect(screen.getByText(/Checking Over\/Under support for Volatility 75 Index/i)).toBeInTheDocument();
        expect(screen.queryByText(/Sample/)).toBeNull();
        await flushEligibility();
        expect(screen.getByText('Volatility 75 Index')).toBeInTheDocument();
        expect(screen.getByText('Sample 100 of 1,000 ticks')).toBeInTheDocument();
        // Both markets streamed through their OWN provider mounts.
        expect(mockProviderMounts).toContain('R_100');
        expect(mockProviderMounts).toContain('R_75');
    });

    it('loading, waiting and error stream states render their honest notes — never fabricated values', async () => {
        mockStreamFixture = { ...mockStreamFixture, isLoading: true, digits: [], quotes: [] };
        const { unmount } = render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        expect(screen.getByText(/Loading 1,000-tick digit history/i)).toBeInTheDocument();
        unmount();

        mockStreamFixture = { ...mockStreamFixture, isLoading: false, digits: [], quotes: [] };
        const { unmount: unmount2 } = render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        expect(screen.getByText(/Waiting for ticks/i)).toBeInTheDocument();
        unmount2();

        mockStreamFixture = { ...mockStreamFixture, isLoading: false, digits: [], quotes: [], error: 'Market is closed' };
        render(<BubbleLabDigitHelper context={contextFixture()} />);
        await flushEligibility();
        expect(screen.getByText('Market is closed')).toBeInTheDocument();
    });
});
