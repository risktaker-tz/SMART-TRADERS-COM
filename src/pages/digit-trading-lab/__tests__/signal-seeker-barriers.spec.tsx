// ═══════════════════════════════════════════════════════════════════════
// Signal Seeker enhancement — Prediction Barrier Settings card (spec §2)
// and per-user presentation persistence (spec §1).
// ═══════════════════════════════════════════════════════════════════════

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { CARD_ORDER_STORAGE_KEY, CARD_REGISTRY,useCardOrder } from '../card-reorder';
import CollapsibleCard from '../collapsible-card';
import SignalSeekerBarrierCard from '../signal-seeker-barrier-card';
import { SIGNAL_SEEKER_DEFAULT_BARRIERS } from '../signal-seeker-strategy';

afterEach(() => {
    localStorage.clear();
});

// ─── Prediction Barrier Settings card ───────────────────────────────────

const renderCard = (onChange = jest.fn()) => {
    render(
        <SignalSeekerBarrierCard
            barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS }}
            onChange={onChange}
            foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
        />
    );
    // Ship collapsed — unfold before querying the rows.
    fireEvent.click(screen.getByRole('button', { name: /expand prediction barrier settings/i }));
    return onChange;
};

describe('Prediction Barrier Settings card', () => {
    it('UI-01: ships collapsed when the user has no saved fold preference', () => {
        render(
            <SignalSeekerBarrierCard
                barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS }}
                onChange={() => undefined}
                foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
            />
        );
        expect(screen.getByRole('button', { name: /expand prediction barrier settings/i })).toHaveAttribute(
            'aria-expanded',
            'false'
        );
    });

    it('BR-01: shows exactly four stage rows in execution order, defaulting to Over 1, Under 6, Over 2, Under 6', () => {
        const { container } = render(
            <SignalSeekerBarrierCard
                barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS }}
                onChange={() => undefined}
                foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
            />
        );
        fireEvent.click(screen.getByRole('button', { name: /expand prediction barrier settings/i }));
        const rows = Array.from(container.querySelectorAll('.dtl__ss-field'));
        expect(rows).toHaveLength(4);
        const triggers = rows.map(row => row.querySelector('.dtl__mm-dropdown-trigger'));
        expect(triggers.map(trigger => trigger?.textContent?.trim())).toEqual(['1', '6', '2', '6']);
        const labels = rows.map(row => row.querySelector('.dtl__mm-labelrow')?.textContent ?? '');
        expect(labels[0]).toContain('Stage 1 — Over');
        expect(labels[1]).toContain('Stage 2 — Under');
        expect(labels[2]).toContain('Stage 3 — Over');
        expect(labels[3]).toContain('Stage 4 — Under');
    });

    it('BR-02: editing stage 2 commits ONLY stage 2 (stage 4 stays independent despite the shared default 6)', () => {
        const onChange = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        fireEvent.click(rows[1].querySelector('.dtl__mm-dropdown-trigger') as HTMLElement);
        const item = Array.from(document.querySelectorAll('.dtl__dropdown-item')).find(
            option => option.textContent === '5'
        );
        fireEvent.click(item as HTMLElement);
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('stage_2_first_under', 5);
    });

    it('BR-03: editing stage 1 commits ONLY stage 1 (stage 3 stays independent despite both being Over)', () => {
        const onChange = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        fireEvent.click(rows[0].querySelector('.dtl__mm-dropdown-trigger') as HTMLElement);
        const item = Array.from(document.querySelectorAll('.dtl__dropdown-item')).find(
            option => option.textContent === '3'
        );
        fireEvent.click(item as HTMLElement);
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('stage_1_initial_over', 3);
    });

    it('BR-05: a side dropdown only ever offers its valid digit range — Over 0–8, Under 1–9', () => {
        render(
            <SignalSeekerBarrierCard
                barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS }}
                onChange={() => undefined}
                foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
            />
        );
        fireEvent.click(screen.getByRole('button', { name: /expand prediction barrier settings/i }));
        const rows = document.querySelectorAll('.dtl__ss-field');

        const readOptions = (rowIndex: number): string[] => {
            fireEvent.click(rows[rowIndex].querySelector('.dtl__mm-dropdown-trigger') as HTMLElement);
            const values = Array.from(document.querySelectorAll('.dtl__dropdown-item')).map(
                option => option.textContent ?? ''
            );
            fireEvent.click(rows[rowIndex].querySelector('.dtl__mm-dropdown-trigger') as HTMLElement); // close
            return values;
        };

        expect(readOptions(0)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']); // Over
        expect(readOptions(1)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']); // Under
        expect(readOptions(2)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']); // Over
        expect(readOptions(3)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']); // Under
    });

    it('shows a concise default indicator once a stage differs from its default', () => {
        render(
            <SignalSeekerBarrierCard
                barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS, stage_1_initial_over: 3 }}
                onChange={() => undefined}
                foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
            />
        );
        fireEvent.click(screen.getByRole('button', { name: /expand prediction barrier settings/i }));
        const rows = document.querySelectorAll('.dtl__ss-field');
        expect(rows[0].querySelector('.dtl__mm-labelrow')?.textContent).toContain('(default 1)');
        expect(rows[1].querySelector('.dtl__mm-labelrow')?.textContent).not.toContain('(default');
    });
});

// ─── Per-user presentation persistence (spec §1) ────────────────────────

describe('fold persistence (CollapsibleCard legacy migration + per-user keys)', () => {
    const PRIMARY = 'dtl_ss_fold::VR123::signal_config';
    const LEGACY = 'digit_trading_lab_signal_seeker_config_open';

    it('UI-01: no stored preference → defaultOpen=false wins (fresh users see collapsed cards)', () => {
        render(
            <CollapsibleCard title='C' defaultOpen={false} persistenceKey={PRIMARY}>
                No body
            </CollapsibleCard>
        );
        expect(screen.getByRole('button', { name: /expand c/i })).toHaveAttribute('aria-expanded', 'false');
    });

    it('UI-06/UI-08: a legacy global fold choice migrates per user (existing preference wins)', () => {
        localStorage.setItem(LEGACY, '1');
        render(
            <CollapsibleCard title='C' defaultOpen={false} persistenceKey={PRIMARY} legacyKeys={[LEGACY]}>
                No body
            </CollapsibleCard>
        );
        expect(screen.getByRole('button', { name: /collapse c/i })).toHaveAttribute('aria-expanded', 'true');
        // Toggling writes ONLY the new per-user key.
        fireEvent.click(screen.getByRole('button', { name: /collapse c/i }));
        expect(localStorage.getItem(PRIMARY)).toBe('0');
        expect(localStorage.getItem(LEGACY)).toBe('1'); // untouched
    });

    it('UI-03/UI-04: the user choice persists across re-mounts and wins over defaults', () => {
        localStorage.setItem(PRIMARY, '1');
        const { unmount } = render(
            <CollapsibleCard title='C' defaultOpen={false} persistenceKey={PRIMARY}>
                No body
            </CollapsibleCard>
        );
        expect(screen.getByRole('button', { name: /collapse c/i })).toHaveAttribute('aria-expanded', 'true');
        unmount();
        // User collapses and comes back — the collapsed choice persists.
        localStorage.setItem(PRIMARY, '0');
        render(
            <CollapsibleCard title='C' defaultOpen persistenceKey={PRIMARY}>
                No body
            </CollapsibleCard>
        );
        expect(screen.getByRole('button', { name: /expand c/i })).toHaveAttribute('aria-expanded', 'false');
    });
});

describe('per-user card order (useCardOrder fallback migration)', () => {
    const defaults = CARD_REGISTRY.signal_seeker.defaults;
    const LEGACY_GLOBAL = 'signal_seeker';

    const seedOrders = (orders: Record<string, string[]>) =>
        localStorage.setItem(CARD_ORDER_STORAGE_KEY, JSON.stringify(orders));

    it('UI-08: a per-user view with no saved order adopts a legacy global order (read-only) with the new card appended', () => {
        seedOrders({ [LEGACY_GLOBAL]: ['start_stop', 'trade_settings', 'signal_config', 'auto_market_monitor'] });
        const { result } = renderHook(() =>
            useCardOrder('signal_seeker::VR123', defaults, { fallbackViews: ['signal_seeker'] })
        );
        // Legacy custom order preserved; the NEW card appended exactly once.
        expect(result.current.order.slice(0, 4)).toEqual([
            'start_stop',
            'trade_settings',
            'signal_config',
            'auto_market_monitor',
        ]);
        expect(result.current.order.at(-1)).toBe('prediction_barrier_settings');
        // Read-only: nothing was written back to storage yet.
        const stored = JSON.parse(localStorage.getItem(CARD_ORDER_STORAGE_KEY) ?? '{}');
        expect(stored['signal_seeker::VR123']).toBeUndefined();
    });

    it('UI-05/UI-08: a reorder persists under the per-user view only — the legacy entry stays untouched', () => {
        seedOrders({ [LEGACY_GLOBAL]: ['trade_settings', 'start_stop', 'signal_config', 'auto_market_monitor'] });
        const { result } = renderHook(() =>
            useCardOrder('signal_seeker::VR123', defaults, { fallbackViews: ['signal_seeker'] })
        );
        act(() => {
            result.current.moveCard('start_stop', 'trade_settings', 'before');
        });
        const stored = JSON.parse(localStorage.getItem(CARD_ORDER_STORAGE_KEY) ?? '{}');
        expect(stored['signal_seeker::VR123']?.slice(0, 2)).toEqual(['start_stop', 'trade_settings']);
        expect(stored[LEGACY_GLOBAL]).toEqual(['trade_settings', 'start_stop', 'signal_config', 'auto_market_monitor']);
    });

    it('UI-05: without a fallback the view keeps its own saved order (other tools unaffected)', () => {
        seedOrders({ over_under: ['analysis', 'trading'] });
        const { result } = renderHook(() => useCardOrder('over_under', CARD_REGISTRY.over_under.defaults));
        expect(result.current.order.slice(0, 2)).toEqual(['analysis', 'trading']);
    });
});
