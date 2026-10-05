import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import {
    EvenOddHistogramCard,
    MatchDiffersHistogramCard,
    RiseFallHistogramCard,
} from '../distribution-histogram-card';

jest.mock('@/components/shared_ui/icon/icon', () => ({
    __esModule: true,
    default: ({ className }: { className?: string }) => <span data-testid='select-chevron' className={className} />,
}));

const mockUseDigitAnalysisContext = jest.fn();

jest.mock('@/components/shared_ui/digit-analyzer/digit-analysis-context', () => ({
    useDigitAnalysisContext: () => mockUseDigitAnalysisContext(),
}));

const RISE_FALL_KEY = 'digit_trading_lab_histogram_open.rise_fall';
const RISE_FALL_TOOL_KEY = 'digit_trading_lab_histogram_open.rise_fall_tool';
const EVEN_ODD_KEY = 'digit_trading_lab_histogram_open.even_odd';
const MATCHES_DIFFERS_KEY = 'digit_trading_lab_histogram_open.matches_differs';
const RISE_FALL_CONFIRMATION_KEY = 'digit_trading_lab_histogram_confirmation.rise_fall';
const RISE_FALL_TOOL_CONFIRMATION_KEY = 'digit_trading_lab_histogram_confirmation.rise_fall_tool';
const EVEN_ODD_CONFIRMATION_KEY = 'digit_trading_lab_histogram_confirmation.even_odd';

const expandCard = (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Expand ${title}` }));
};

const getSections = (container: HTMLElement) => container.querySelectorAll('.dtl__histogram-dual-section');

describe('Trading Lab histogram cards — Rise/Fall primary + confirmation', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    // 6 quotes → 5 movements: R, R, R, F, F (60% rise / 40% fall / 0% equal)
    const quotes = [100, 101, 102, 103, 102, 101];

    it('renders the existing primary distribution from the configured tick window', () => {
        const { container } = render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');

        const sections = getSections(container);
        expect(sections).toHaveLength(2);
        expect(screen.getByText('PRIMARY / MAJOR DISTRIBUTION')).toBeInTheDocument();
        expect(screen.getByText('CONFIRMATION DISTRIBUTION')).toBeInTheDocument();

        const primary = within(sections[0] as HTMLElement);
        expect(primary.getByText('RISE')).toBeInTheDocument();
        expect(primary.getByText('FALL')).toBeInTheDocument();
        expect(primary.getByText('60.0%')).toBeInTheDocument();
        expect(primary.getByText('40.0%')).toBeInTheDocument();
        expect(primary.getByText('0.0%')).toBeInTheDocument();
        expect(screen.getByText('Primary 5 of 1000 · Confirmation 5 of 100 ticks')).toBeInTheDocument();
    });

    it('defaults the confirmation history to 100 ticks, independent of the primary history', () => {
        render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');

        const input = screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement;
        expect(input.value).toBe('100');
        expect(window.localStorage.getItem(RISE_FALL_CONFIRMATION_KEY)).toBeNull();
    });

    it('changes the confirmation window without ever touching the primary window', () => {
        const { container } = render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');

        fireEvent.change(screen.getByLabelText('Confirmation History (0 – 20,000)'), { target: { value: '2' } });

        // Confirmation over the latest 2 movements: F, F → 100% fall.
        const sections = getSections(container);
        const confirmation = within(sections[1] as HTMLElement);
        expect(confirmation.getByText('100.0%')).toBeInTheDocument();
        expect(confirmation.getAllByText('0.0%')).toHaveLength(2);
        expect(screen.getByText('Primary 5 of 1000 · Confirmation 2 of 2 ticks')).toBeInTheDocument();

        // Primary stays exactly as it was (60% rise over the full window).
        const primary = within(sections[0] as HTMLElement);
        expect(primary.getByText('60.0%')).toBeInTheDocument();
        expect(primary.queryByText('100.0%')).toBeNull();

        // The confirmation value persists under its own key.
        expect(window.localStorage.getItem(RISE_FALL_CONFIRMATION_KEY)).toBe('2');
    });

    it('changing the primary history never resets the confirmation history', () => {
        const { rerender } = render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');
        fireEvent.change(screen.getByLabelText('Confirmation History (0 – 20,000)'), { target: { value: '3' } });

        rerender(<RiseFallHistogramCard quotes={quotes} tickCount={2} persistenceKey={RISE_FALL_KEY} />);

        const input = screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement;
        expect(input.value).toBe('3');
        expect(window.localStorage.getItem(RISE_FALL_CONFIRMATION_KEY)).toBe('3');
        // Primary now analyses the latest 2 movements (100% fall).
        expect(screen.getByText('Primary 2 of 2 · Confirmation 3 of 3 ticks')).toBeInTheDocument();
    });

    it('clamps the confirmation history to the 0 – 20,000 range', () => {
        render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');

        const input = screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement;
        fireEvent.change(input, { target: { value: '99999' } });
        expect(window.localStorage.getItem(RISE_FALL_CONFIRMATION_KEY)).toBe('20000');

        fireEvent.change(input, { target: { value: '-5' } });
        expect(window.localStorage.getItem(RISE_FALL_CONFIRMATION_KEY)).toBe('0');
        expect(screen.getByText('Confirmation window is 0 ticks.')).toBeInTheDocument();
    });

    it('keeps each card view confirmation history fully independent and restores it after remount', () => {
        window.localStorage.setItem(RISE_FALL_TOOL_CONFIRMATION_KEY, '2');
        const { unmount } = render(
            <RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_TOOL_KEY} />
        );
        expandCard('Rise/Fall Histogram');
        fireEvent.change(screen.getByLabelText('Confirmation History (0 – 20,000)'), { target: { value: '4' } });
        unmount();

        // A different view (rise_fall vs rise_fall_tool) never shares the value…
        const basic = render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');
        expect((screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement).value).toBe('100');
        expect(window.localStorage.getItem(RISE_FALL_CONFIRMATION_KEY)).toBeNull();
        basic.unmount();

        // …and the same view restores its stored value after a remount (the
        // card also remembers it was left open).
        render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_TOOL_KEY} />);
        expect((screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement).value).toBe('4');
    });

    it('survives card folds without losing the confirmation window', () => {
        render(<RiseFallHistogramCard quotes={quotes} tickCount={1000} persistenceKey={RISE_FALL_KEY} />);
        expandCard('Rise/Fall Histogram');
        fireEvent.change(screen.getByLabelText('Confirmation History (0 – 20,000)'), { target: { value: '2' } });

        fireEvent.click(screen.getByRole('button', { name: 'Collapse Rise/Fall Histogram' }));
        expandCard('Rise/Fall Histogram');

        expect((screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement).value).toBe('2');
        expect(screen.getByText('Primary 5 of 1000 · Confirmation 2 of 2 ticks')).toBeInTheDocument();
    });
});

describe('Trading Lab histogram cards — Even/Odd primary + confirmation', () => {
    beforeEach(() => {
        window.localStorage.clear();
        mockUseDigitAnalysisContext.mockReturnValue({ quotes: [], decimalPlaces: null, isLoading: false, error: null });
    });

    // digits at dp=2: 2,3,4,5,6 → 3 even / 2 odd
    const quotes = [1.02, 1.03, 1.04, 1.05, 1.06];

    it('renders the existing primary even/odd distribution over the configured window', () => {
        mockUseDigitAnalysisContext.mockReturnValue({ quotes, decimalPlaces: 2, isLoading: false, error: null });
        const { container } = render(<EvenOddHistogramCard tickCount={1000} persistenceKey={EVEN_ODD_KEY} />);
        expandCard('Even/Odd Histogram');

        const sections = getSections(container);
        expect(sections).toHaveLength(2);
        const primary = within(sections[0] as HTMLElement);
        expect(primary.getByText('EVEN')).toBeInTheDocument();
        expect(primary.getByText('ODD')).toBeInTheDocument();
        expect(primary.getByText('60.0%')).toBeInTheDocument();
        expect(primary.getByText('40.0%')).toBeInTheDocument();
    });

    it('analyses an independent confirmation window (even/odd distribution over the latest N ticks)', () => {
        mockUseDigitAnalysisContext.mockReturnValue({ quotes, decimalPlaces: 2, isLoading: false, error: null });
        const { container } = render(<EvenOddHistogramCard tickCount={1000} persistenceKey={EVEN_ODD_KEY} />);
        expandCard('Even/Odd Histogram');

        const input = screen.getByLabelText('Confirmation History (0 – 20,000)') as HTMLInputElement;
        expect(input.value).toBe('100');

        fireEvent.change(input, { target: { value: '2' } });

        // Latest 2 digits: 5, 6 → 1 even / 1 odd → 50% / 50%.
        const sections = getSections(container);
        const confirmation = within(sections[1] as HTMLElement);
        expect(confirmation.getAllByText('50.0%')).toHaveLength(2);

        // Primary unchanged (60/40 over the full window).
        const primary = within(sections[0] as HTMLElement);
        expect(primary.getByText('60.0%')).toBeInTheDocument();
        expect(primary.queryByText('50.0%')).toBeNull();

        expect(window.localStorage.getItem(EVEN_ODD_CONFIRMATION_KEY)).toBe('2');
        expect(screen.getByText('Primary 5 of 1000 · Confirmation 2 of 2 ticks')).toBeInTheDocument();
    });

    it('shows the loading state while the shared tick stream loads', () => {
        mockUseDigitAnalysisContext.mockReturnValue({ quotes: [], decimalPlaces: null, isLoading: true, error: null });
        render(<EvenOddHistogramCard tickCount={1000} persistenceKey={EVEN_ODD_KEY} />);
        expandCard('Even/Odd Histogram');

        expect(screen.getAllByText('Loading...').length).toBeGreaterThan(0);
    });
});

describe('Trading Lab histogram cards — Match/Differs rank comparison', () => {
    beforeEach(() => {
        window.localStorage.clear();
        mockUseDigitAnalysisContext.mockReturnValue({ quotes: [], decimalPlaces: null, isLoading: false, error: null });
    });

    // digits at dp=2: 7,3,7,9,7,3,1 → counts: 7→3, 3→2, 1→1, 9→1, others 0.
    // Most order (count desc, digit asc): 7, 3, 1, 9, 0, 2, 4, 5, 6, 8.
    // Least order (count asc, digit asc): 0, 2, 4, 5, 6, 8, 1, 9, 3, 7.
    const quotes = [1.07, 1.03, 1.07, 1.09, 1.07, 1.03, 1.01];

    const renderCard = (tickCount = 1000, quoteList = quotes) => {
        mockUseDigitAnalysisContext.mockReturnValue({
            quotes: quoteList,
            decimalPlaces: 2,
            isLoading: false,
            error: null,
        });
        const rendered = render(<MatchDiffersHistogramCard tickCount={tickCount} persistenceKey={MATCHES_DIFFERS_KEY} />);
        expandCard('Match/Differs Histogram');
        return rendered;
    };

    it('renders ONE card with TWO comparison sections in the Over/Under dual-split format — never a primary/confirmation split', () => {
        const { container } = renderCard();

        expect(screen.getByText('MOST-APPEARING DIGIT COMPARISON')).toBeInTheDocument();
        expect(screen.getByText('LEAST-APPEARING DIGIT COMPARISON')).toBeInTheDocument();
        expect(screen.queryByText('PRIMARY / MAJOR DISTRIBUTION')).toBeNull();
        expect(screen.queryByText('CONFIRMATION DISTRIBUTION')).toBeNull();
        expect(screen.queryByLabelText('Confirmation History (0 – 20,000)')).toBeNull();
        expect(screen.getByText('7 of 1000 ticks')).toBeInTheDocument();

        // The Over/Under one-card dual-split format: the shared
        // dtl__histogram-dual grid holds exactly TWO equal side-by-side
        // boxed halves — MOST-APPEARING left, LEAST-APPEARING right.
        const dualWrapper = container.querySelector('.dtl__histogram-dual');
        expect(dualWrapper).not.toBeNull();
        const halves = Array.from(dualWrapper?.querySelectorAll('.dtl__histogram-dual-section') ?? []);
        expect(halves).toHaveLength(2);
        expect(halves[0]).toHaveClass('dtl__histogram-dual-section--most');
        expect(halves[1]).toHaveClass('dtl__histogram-dual-section--least');
        // Equal-weight halves — deliberately NO major/minor (or
        // primary/confirmation) hierarchy modifiers.
        halves.forEach(half => {
            expect(half).not.toHaveClass('dtl__histogram-dual-section--major');
            expect(half).not.toHaveClass('dtl__histogram-dual-section--mirror');
            expect(half).not.toHaveClass('dtl__histogram-dual-section--primary');
            expect(half).not.toHaveClass('dtl__histogram-dual-section--confirmation');
        });
        expect(screen.getByText('MOST')).toBeInTheDocument();
        expect(screen.getByText('LEAST')).toBeInTheDocument();
        // The legacy stacked-section layout is gone.
        expect(container.querySelector('.dtl__histogram-comparison')).toBeNull();
        expect(container.querySelector('.dtl__histogram-comparison-section')).toBeNull();
    });

    it('defaults to 1st vs 2nd Most and 1st vs 2nd Least with the actual digits resolved', () => {
        renderCard();

        const mostFirst = screen.getByLabelText('MOST-APPEARING DIGIT COMPARISON first rank') as HTMLSelectElement;
        const mostSecond = screen.getByLabelText('MOST-APPEARING DIGIT COMPARISON second rank') as HTMLSelectElement;
        const leastFirst = screen.getByLabelText('LEAST-APPEARING DIGIT COMPARISON first rank') as HTMLSelectElement;
        const leastSecond = screen.getByLabelText('LEAST-APPEARING DIGIT COMPARISON second rank') as HTMLSelectElement;

        expect(mostFirst.value).toBe('most_1');
        expect(mostSecond.value).toBe('most_2');
        expect(leastFirst.value).toBe('least_1');
        expect(leastSecond.value).toBe('least_2');

        // 1st Most = 7 vs 2nd Most = 3; 1st Least = 0 vs 2nd Least = 2.
        expect(screen.getByText('Actual: Digit 7 vs Digit 3')).toBeInTheDocument();
        expect(screen.getByText('Actual: Digit 0 vs Digit 2')).toBeInTheDocument();
    });

    it('counts digit frequencies correctly and renders both compared digits as bars', () => {
        renderCard();

        // 7 → 3/7 = 42.9%, 3 → 2/7 = 28.6%.
        expect(screen.getByText('DIGIT 7')).toBeInTheDocument();
        expect(screen.getByText('DIGIT 3')).toBeInTheDocument();
        expect(screen.getByText('42.9%')).toBeInTheDocument();
        expect(screen.getByText('28.6%')).toBeInTheDocument();
    });

    it('offers 1st–10th ranks on every selector and re-resolves immediately on change', () => {
        const { container } = renderCard();

        const mostSecond = screen.getByLabelText('MOST-APPEARING DIGIT COMPARISON second rank') as HTMLSelectElement;
        const options = Array.from(mostSecond.options).map(option => option.value);
        expect(options).toHaveLength(10);
        expect(options).toEqual([
            'most_1', 'most_2', 'most_3', 'most_4', 'most_5',
            'most_6', 'most_7', 'most_8', 'most_9', 'most_10',
        ]);
        expect(Array.from(mostSecond.options).map(option => option.label)).toEqual([
            '1st Most Appearing', '2nd Most Appearing', '3rd Most Appearing', '4th Most Appearing',
            '5th Most Appearing', '6th Most Appearing', '7th Most Appearing', '8th Most Appearing',
            '9th Most Appearing', '10th Most Appearing',
        ]);

        // 5th Most = digit 0 (first of the zero-count tie) → 7 vs 0.
        fireEvent.change(mostSecond, { target: { value: 'most_5' } });
        expect(screen.getByText('Actual: Digit 7 vs Digit 0')).toBeInTheDocument();
        const mostSection = container.querySelectorAll('.dtl__histogram-dual-section--most')[0] as HTMLElement;
        expect(within(mostSection).getByText('DIGIT 0')).toBeInTheDocument();
        expect(within(mostSection).getByText('0.0%')).toBeInTheDocument();
        // The least section is untouched by the most section's change.
        expect(screen.getByText('Actual: Digit 0 vs Digit 2')).toBeInTheDocument();
    });

    it('supports same-rank comparisons on both sides and displays them exactly as configured', () => {
        renderCard();

        const mostSecond = screen.getByLabelText('MOST-APPEARING DIGIT COMPARISON second rank') as HTMLSelectElement;
        fireEvent.change(mostSecond, { target: { value: 'most_1' } });

        expect(screen.getByText('Actual: Digit 7 vs Digit 7')).toBeInTheDocument();
        expect(screen.getAllByText('DIGIT 7')).toHaveLength(2);
        expect(screen.getAllByText('42.9%')).toHaveLength(2);

        const leastFirst = screen.getByLabelText('LEAST-APPEARING DIGIT COMPARISON first rank') as HTMLSelectElement;
        const leastSecond = screen.getByLabelText('LEAST-APPEARING DIGIT COMPARISON second rank') as HTMLSelectElement;
        fireEvent.change(leastFirst, { target: { value: 'least_10' } });
        fireEvent.change(leastSecond, { target: { value: 'least_10' } });

        // 10th Least = 7 (the most-appearing digit).
        expect(screen.getAllByText('Actual: Digit 7 vs Digit 7')).toHaveLength(2);
    });

    it('derives both sections from the same configured tick-history window', () => {
        // Window of the last 3 ticks → digits 7, 3, 1 (one each; ties by digit
        // asc). Both sections resolve against that SAME 3-digit dataset: the
        // most ranking orders the present digits (1 vs 3) while the least
        // ranking is completed by the zero-count digits (0 vs 2).
        renderCard(3);

        expect(screen.getByText('3 of 3 ticks')).toBeInTheDocument();
        expect(screen.getByText('Actual: Digit 1 vs Digit 3')).toBeInTheDocument();
        expect(screen.getByText('Actual: Digit 0 vs Digit 2')).toBeInTheDocument();
    });

    it('follows new live ticks — rankings and histograms update without any reload', () => {
        const { rerender } = renderCard();

        expect(screen.getByText('Actual: Digit 7 vs Digit 3')).toBeInTheDocument();

        mockUseDigitAnalysisContext.mockReturnValue({
            quotes: [...quotes, 1.07, 1.07],
            decimalPlaces: 2,
            isLoading: false,
            error: null,
        });
        rerender(<MatchDiffersHistogramCard tickCount={1000} persistenceKey={MATCHES_DIFFERS_KEY} />);

        // 7 → 5/9 = 55.6% — the same rank now resolves with fresh data.
        expect(screen.getByText('Actual: Digit 7 vs Digit 3')).toBeInTheDocument();
        expect(screen.getByText('55.6%')).toBeInTheDocument();
        expect(screen.getByText('9 of 1000 ticks')).toBeInTheDocument();
    });

    it('shows the waiting state before any tick data arrives', () => {
        mockUseDigitAnalysisContext.mockReturnValue({ quotes: [], decimalPlaces: null, isLoading: true, error: null });
        render(<MatchDiffersHistogramCard tickCount={1000} persistenceKey={MATCHES_DIFFERS_KEY} />);
        expandCard('Match/Differs Histogram');

        expect(screen.getByText('Loading...')).toBeInTheDocument();
    });
});
