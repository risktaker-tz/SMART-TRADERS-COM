// ═══════════════════════════════════════════════════════════════════════
// Signal Seeker enhancement — Prediction Barrier Settings card (spec §2)
// and per-user presentation persistence (spec §1).
// ═══════════════════════════════════════════════════════════════════════

import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { CARD_ORDER_STORAGE_KEY, CARD_REGISTRY, useCardOrder } from '../card-reorder';
import CollapsibleCard from '../collapsible-card';
import SignalSeekerBarrierCard from '../signal-seeker-barrier-card';
import { SIGNAL_SEEKER_DEFAULT_BARRIERS, SIGNAL_SEEKER_STAGE_SIDES } from '../signal-seeker-strategy';

afterEach(() => {
    localStorage.clear();
});

// ─── Prediction Barrier Settings card ───────────────────────────────────

type TSide = 'over' | 'under';

/** Each stage row holds TWO dropdowns: the contract-type (Over/Under)
 * dropdown FIRST, then the digit dropdown. */
const sideTriggerOf = (row: Element) => row.querySelector('.dtl__ss-field-pair .dtl__mm-dropdown-trigger');
const digitTriggerOf = (row: Element) =>
    row.querySelector('.dtl__ss-field-pair .dtl__mm-dropdown-trigger:nth-of-type(2)') ??
    row.querySelectorAll('.dtl__ss-field-pair .dtl__mm-dropdown-trigger')[1];

const renderCard = (
    overrides: {
        sides?: Record<string, TSide>;
        barriers?: Record<string, number>;
        filterEnabled?: boolean;
        resetBlocked?: boolean;
    } = {}
) => {
    const onSideChange = jest.fn();
    const onChange = jest.fn();
    const onFilterChange = jest.fn();
    const onReset = jest.fn();
    render(
        <SignalSeekerBarrierCard
            sides={{ ...SIGNAL_SEEKER_STAGE_SIDES, ...overrides.sides } as never}
            barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS, ...overrides.barriers }}
            onSideChange={onSideChange}
            onChange={onChange}
            filterEnabled={overrides.filterEnabled ?? true}
            onFilterChange={onFilterChange}
            onReset={onReset}
            resetBlocked={overrides.resetBlocked ?? false}
            foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
        />
    );
    // Ship collapsed — unfold before querying the rows.
    fireEvent.click(screen.getByRole('button', { name: /expand prediction barrier settings/i }));
    return { onSideChange, onChange, onFilterChange, onReset };
};

const openDropdown = (trigger: Element | null): void => {
    fireEvent.click(trigger as HTMLElement);
};

const pickOption = (label: string): void => {
    const item = Array.from(document.querySelectorAll('.dtl__dropdown-item')).find(
        option => option.textContent === label
    );
    fireEvent.click(item as HTMLElement);
};

describe('Prediction Barrier Settings card', () => {
    it('UI-01: ships collapsed when the user has no saved fold preference', () => {
        render(
            <SignalSeekerBarrierCard
                sides={{ ...SIGNAL_SEEKER_STAGE_SIDES }}
                barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS }}
                onSideChange={() => undefined}
                onChange={() => undefined}
                filterEnabled
                onFilterChange={() => undefined}
                onReset={() => undefined}
                resetBlocked={false}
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
                sides={{ ...SIGNAL_SEEKER_STAGE_SIDES }}
                barriers={{ ...SIGNAL_SEEKER_DEFAULT_BARRIERS }}
                onSideChange={() => undefined}
                onChange={() => undefined}
                filterEnabled
                onFilterChange={() => undefined}
                onReset={() => undefined}
                resetBlocked={false}
                foldPersistenceKey='dtl_ss_fold::TEST::prediction_barriers'
            />
        );
        fireEvent.click(screen.getByRole('button', { name: /expand prediction barrier settings/i }));
        const rows = Array.from(container.querySelectorAll('.dtl__ss-field'));
        // Four STAGE rows (each with its dropdown pair) + the filter row +
        // the reset row.
        const stageRows = rows.filter(row => row.querySelector('.dtl__ss-field-pair'));
        expect(stageRows).toHaveLength(4);
        expect(stageRows.map(row => sideTriggerOf(row)?.textContent?.trim())).toEqual([
            'Over',
            'Under',
            'Over',
            'Under',
        ]);
        expect(stageRows.map(row => digitTriggerOf(row)?.textContent?.trim())).toEqual(['1', '6', '2', '6']);
        const labels = stageRows.map(row => row.querySelector('.dtl__mm-labelrow')?.textContent ?? '');
        expect(labels[0]).toContain('Stage 1');
        expect(labels[1]).toContain('Stage 2');
        expect(labels[2]).toContain('Stage 3');
        expect(labels[3]).toContain('Stage 4');
    });

    it('the contract-type dropdown offers EXACTLY Over and Under', () => {
        renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        openDropdown(sideTriggerOf(rows[0]));
        const options = Array.from(document.querySelectorAll('.dtl__dropdown-item')).map(
            option => option.textContent ?? ''
        );
        expect(options).toEqual(['Over', 'Under']);
    });

    it('SIDE-01: selecting Under on stage 1 commits ONLY stage 1', () => {
        const { onSideChange, onChange } = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        openDropdown(sideTriggerOf(rows[0]));
        pickOption('Under');
        expect(onSideChange).toHaveBeenCalledTimes(1);
        expect(onSideChange).toHaveBeenCalledWith('stage_1_initial_over', 'under');
        expect(onChange).not.toHaveBeenCalled(); // digit untouched by a valid side switch
    });

    it('SIDE-02: each stage side is independent — stage 3 side change never touches stages 1/2/4', () => {
        const { onSideChange } = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        openDropdown(sideTriggerOf(rows[2]));
        pickOption('Under');
        expect(onSideChange).toHaveBeenCalledTimes(1);
        expect(onSideChange).toHaveBeenCalledWith('stage_3_recovery_over', 'under');
    });

    it('BR-02: editing stage 2 commits ONLY stage 2 (stage 4 stays independent despite the shared default 6)', () => {
        const { onChange } = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        openDropdown(digitTriggerOf(rows[1]));
        pickOption('5');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('stage_2_first_under', 5);
    });

    it('BR-03: editing stage 1 commits ONLY stage 1 (stage 3 stays independent despite both being Over)', () => {
        const { onChange } = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        openDropdown(digitTriggerOf(rows[0]));
        pickOption('3');
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith('stage_1_initial_over', 3);
    });

    it('BR-05: a digit dropdown only ever offers its CURRENT side’s valid range — Over 0–8, Under 1–9', () => {
        renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');

        const readDigitOptions = (rowIndex: number): string[] => {
            openDropdown(digitTriggerOf(rows[rowIndex]));
            const values = Array.from(document.querySelectorAll('.dtl__dropdown-item')).map(
                option => option.textContent ?? ''
            );
            openDropdown(digitTriggerOf(rows[rowIndex])); // close
            return values;
        };

        expect(readDigitOptions(0)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']); // Over
        expect(readDigitOptions(1)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']); // Under
        expect(readDigitOptions(2)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']); // Over
        expect(readDigitOptions(3)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']); // Under
    });

    it('BR-05: a digit dropdown follows the stage’s USER-SELECTED side (stage 2 set to Over offers 0–8)', () => {
        renderCard({ sides: { stage_2_first_under: 'over' } });
        const rows = document.querySelectorAll('.dtl__ss-field');
        expect(sideTriggerOf(rows[1])?.textContent?.trim()).toBe('Over');
        openDropdown(digitTriggerOf(rows[1]));
        const values = Array.from(document.querySelectorAll('.dtl__dropdown-item')).map(
            option => option.textContent ?? ''
        );
        expect(values).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8']);
    });

    it('shows a concise default indicator once a stage differs from its default', () => {
        renderCard({ barriers: { stage_1_initial_over: 3 } });
        const rows = document.querySelectorAll('.dtl__ss-field');
        expect(rows[0].querySelector('.dtl__mm-labelrow')?.textContent).toContain('(default 1)');
        expect(rows[1].querySelector('.dtl__mm-labelrow')?.textContent).not.toContain('(default');
    });

    it('MF-UI: the Market Qualification Filter toggle sits below stage 4, ON by default, and commits only its own field', () => {
        const { onFilterChange, onChange, onSideChange } = renderCard();
        const rows = document.querySelectorAll('.dtl__ss-field');
        expect(rows).toHaveLength(6); // 4 stage rows + filter row + reset row
        const filterRow = rows[4];
        expect(filterRow.textContent).toContain('Market Qualification Filter');
        const checkbox = filterRow.querySelector('input[type="checkbox"]') as HTMLInputElement;
        expect(checkbox.checked).toBe(true); // default ON
        fireEvent.click(checkbox);
        expect(onFilterChange).toHaveBeenCalledTimes(1);
        expect(onFilterChange).toHaveBeenCalledWith(false);
        expect(onChange).not.toHaveBeenCalled();
        expect(onSideChange).not.toHaveBeenCalled();
    });

    it('RESET-UI: confirm flow — Reset (confirmed) calls onReset once; Cancel changes nothing', () => {
        const { onReset } = renderCard();
        fireEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }));
        expect(screen.getByText('Restore Signal Seeker settings to defaults?')).toBeInTheDocument();
        expect(onReset).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(onReset).not.toHaveBeenCalled();
        expect(screen.queryByText('Restore Signal Seeker settings to defaults?')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }));
        fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
        expect(onReset).toHaveBeenCalledTimes(1);
    });

    it('RESET-UI: while the bot runs, the confirm offers no reset — only "Stop Signal Seeker to reset."', () => {
        const { onReset } = renderCard({ resetBlocked: true });
        fireEvent.click(screen.getByRole('button', { name: 'Reset to Defaults' }));
        expect(screen.getByText('Stop Signal Seeker to reset.')).toBeInTheDocument();
        expect(screen.queryByText('Restore Signal Seeker settings to defaults?')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
        expect(onReset).not.toHaveBeenCalled();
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
