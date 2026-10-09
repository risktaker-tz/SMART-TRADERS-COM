import { fireEvent, render, screen } from '@testing-library/react';
import {
    CardReorderProvider,
    computeCardMove,
    CARD_ORDER_STORAGE_KEY,
    sanitizeCardOrder,
    SortableCard,
    useCardOrder,
} from '../card-reorder';

describe('card order sanitizer', () => {
    const defaults = ['trading', 'analysis', 'automation', 'histogram'];

    it('falls back to the default order when nothing is saved', () => {
        expect(sanitizeCardOrder(undefined, defaults)).toEqual(defaults);
        expect(sanitizeCardOrder(null, defaults)).toEqual(defaults);
        expect(sanitizeCardOrder('nonsense', defaults)).toEqual(defaults);
    });

    it('keeps a valid saved permutation as-is', () => {
        expect(sanitizeCardOrder(['automation', 'trading', 'histogram', 'analysis'], defaults)).toEqual([
            'automation',
            'trading',
            'histogram',
            'analysis',
        ]);
    });

    it('drops unknown ids and duplicates', () => {
        expect(sanitizeCardOrder(['ghost', 'analysis', 'analysis', 'trading'], defaults)).toEqual([
            'analysis',
            'trading',
            'automation',
            'histogram',
        ]);
    });

    it('appends newly introduced cards in their default positions at the end', () => {
        expect(sanitizeCardOrder(['histogram', 'trading'], defaults)).toEqual([
            'histogram',
            'trading',
            'analysis',
            'automation',
        ]);
    });

    it('returns an empty order for an empty default set', () => {
        expect(sanitizeCardOrder(['trading'], [])).toEqual([]);
    });
});

describe('card move computation', () => {
    const order = ['trading', 'analysis', 'automation', 'histogram'];

    it('moves a card before the target', () => {
        expect(computeCardMove(order, 'histogram', 'analysis', 'before')).toEqual([
            'trading',
            'histogram',
            'analysis',
            'automation',
        ]);
    });

    it('moves a card after the target', () => {
        expect(computeCardMove(order, 'trading', 'automation', 'after')).toEqual([
            'analysis',
            'automation',
            'trading',
            'histogram',
        ]);
    });

    it('returns the same reference for a no-op, a self-move or unknown ids', () => {
        expect(computeCardMove(order, 'trading', 'analysis', 'before')).toBe(order);
        expect(computeCardMove(order, 'analysis', 'analysis', 'before')).toBe(order);
        expect(computeCardMove(order, 'ghost', 'analysis', 'before')).toBe(order);
        expect(computeCardMove(order, 'trading', 'ghost', 'before')).toBe(order);
    });
});

describe('useCardOrder persistence', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    const HookProbe = ({ view }: { view: string }) => {
        const { order } = useCardOrder(view, ['trading', 'analysis']);
        return <div data-testid='order'>{order.join(',')}</div>;
    };

    it('renders the default order and persists a saved one across remounts', () => {
        const { unmount } = render(<HookProbe view='rise_fall' />);
        expect(screen.getByTestId('order').textContent).toBe('trading,analysis');
        unmount();

        window.localStorage.setItem(CARD_ORDER_STORAGE_KEY, JSON.stringify({ rise_fall: ['analysis', 'trading'] }));
        render(<HookProbe view='rise_fall' />);
        expect(screen.getByTestId('order').textContent).toBe('analysis,trading');
    });

    it('ignores saved orders that belong to a different view', () => {
        window.localStorage.setItem(CARD_ORDER_STORAGE_KEY, JSON.stringify({ over_under: ['analysis', 'trading'] }));
        render(<HookProbe view='rise_fall' />);
        expect(screen.getByTestId('order').textContent).toBe('trading,analysis');
    });

    it('survives corrupt storage without throwing', () => {
        window.localStorage.setItem(CARD_ORDER_STORAGE_KEY, '{not json');
        render(<HookProbe view='rise_fall' />);
        expect(screen.getByTestId('order').textContent).toBe('trading,analysis');
    });
});

describe('SortableCard drag wiring', () => {
    const defaults = ['card_a', 'card_b'];

    const Harness = () => {
        const { order, orderOf, moveCard } = useCardOrder('view', defaults);
        return (
            <CardReorderProvider order={order} orderOf={orderOf} moveCard={moveCard}>
                <SortableCard id='card_a' title='Card A'>
                    <div>content-a</div>
                </SortableCard>
                <SortableCard id='card_b' title='Card B'>
                    <div>content-b</div>
                </SortableCard>
                <SortableCard id='pinned' title='Pinned' locked pinnedOrder={-1}>
                    <div>content-pinned</div>
                </SortableCard>
            </CardReorderProvider>
        );
    };

    it('renders a grip handle on movable cards but none on locked ones', () => {
        render(<Harness />);
        expect(screen.getByRole('button', { name: /Move Card A/ })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Move Pinned/ })).not.toBeInTheDocument();
        expect(screen.getByText('content-pinned')).toBeInTheDocument();
    });

    it('applies the persisted flex order to each wrapper', () => {
        window.localStorage.setItem(CARD_ORDER_STORAGE_KEY, JSON.stringify({ view: ['card_b', 'card_a'] }));
        render(<Harness />);
        const wrapperA = screen.getByText('content-a').parentElement!;
        const wrapperB = screen.getByText('content-b').parentElement!;
        expect(wrapperA).toHaveStyle({ order: 1 });
        expect(wrapperB).toHaveStyle({ order: 0 });
        // The pinned card keeps its explicit negative order.
        const pinned = screen.getByText('content-pinned').parentElement!;
        expect(pinned).toHaveStyle({ order: -1 });
    });

    it('moves a card with the ArrowUp / ArrowDown keys and persists the result', () => {
        render(<Harness />);
        fireEvent.keyDown(screen.getByRole('button', { name: /Move Card B/ }), { key: 'ArrowUp' });
        expect(window.localStorage.getItem(CARD_ORDER_STORAGE_KEY)).toContain('"view":["card_b","card_a"]');
        fireEvent.keyDown(screen.getByRole('button', { name: /Move Card B/ }), { key: 'ArrowDown' });
        expect(window.localStorage.getItem(CARD_ORDER_STORAGE_KEY)).toContain('"view":["card_a","card_b"]');
    });
});
