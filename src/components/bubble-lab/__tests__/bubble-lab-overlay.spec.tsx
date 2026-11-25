// Bubble Lab overlay + bridge verification (MASTER_IMPLEMENTATION.md §9.6,
// INTEGRATION_TEST_MATRIX B01–B04 / E01–E02 UI-level rows).
//
// The overlay is a pure UI adapter: these specs prove the surface lifecycle
// (hidden by default, appears only with a registered lab, full disable stops
// the session through the lab's own stop action) and the alert/stat surface.
// The engine-level start/stop/settlement evidence lives in
// digit-trading-lab/__tests__ (160+ settlement-path specs already executed).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
    clearBubbleLabEvents,
    getBubbleLabContext,
    pushBubbleLabEvent,
    registerBubbleLabSource,
    subscribeBubbleLab,
    TBubbleLabContext,
    unregisterBubbleLabSource,
} from '../bubble-lab-bridge';
import {
    BUBBLE_LAB_ENABLED_KEY,
    BUBBLE_LAB_PREFS_KEY,
    DEFAULT_PREFS,
    setBubbleLabEnabled,
    updateBubbleLabPrefs,
} from '../bubble-lab-preference';
import BubbleLabOverlay from '../BubbleLabOverlay';

const baseContext = (overrides: Partial<TBubbleLabContext> = {}): TBubbleLabContext => ({
    loginid: 'VRC12345',
    isVirtual: true,
    currency: 'USD',
    contractType: 'over_under',
    contractLabel: 'Over/Under',
    contractOptions: [
        {
            value: 'over_under',
            label: 'Over/Under',
            uses_prediction: true,
            uses_digit_barrier: true,
            has_dedicated_controls: false,
        },
    ],
    symbol: 'R_100',
    symbolName: 'Volatility 100 Index',
    marketOptions: [{ symbol: 'R_100', name: 'Volatility 100 Index' }],
    barrierDigit: 5,
    predictionOptions: [
        { value: 'over', label: 'Over 5' },
        { value: 'under', label: 'Under 5' },
    ],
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
});

const actionsSpy = () => {
    const calls = { start: 0, stop: 0, resetSession: 0 };
    registerBubbleLabSource({
        getContext: () => getBubbleLabContext() || baseContext(),
        getActions: () => ({
            start: () => {
                calls.start += 1;
            },
            stop: () => {
                calls.stop += 1;
            },
            resetSession: () => {
                calls.resetSession += 1;
            },
            setContractType: () => undefined,
            setSymbol: () => undefined,
            patchConfig: () => undefined,
            setBarrierDigit: () => undefined,
        }),
    });
    return calls;
};

describe('Bubble Lab bridge', () => {
    afterEach(() => {
        unregisterBubbleLabSource();
        clearBubbleLabEvents();
    });

    it('has no context while the lab is unmounted (unsupported scope hides the overlay)', () => {
        expect(getBubbleLabContext()).toBeNull();
    });

    it('publishes snapshots and skips identical publishes', () => {
        const seen: number[] = [];
        const unsubscribe = subscribeBubbleLab(() => seen.push(seen.length + 1));
        act(() => registerBubbleLabSource({ getContext: () => baseContext(), getActions: () => ({}) as never }));
        const afterFirst = seen.length;
        act(() => registerBubbleLabSource({ getContext: () => baseContext(), getActions: () => ({}) as never }));
        // Same snapshot: no extra notification.
        expect(seen.length).toBe(afterFirst);
        unsubscribe();
    });

    it('unregistering clears the context (leaving the lab tab = unsupported scope)', () => {
        act(() => registerBubbleLabSource({ getContext: () => baseContext(), getActions: () => ({}) as never }));
        expect(getBubbleLabContext()).not.toBeNull();
        act(() => unregisterBubbleLabSource());
        expect(getBubbleLabContext()).toBeNull();
    });
});

describe('Bubble Lab overlay lifecycle', () => {
    beforeEach(() => {
        window.localStorage.clear();
        // Reset through the module API so the cached snapshot stays consistent.
        act(() => updateBubbleLabPrefs({ ...DEFAULT_PREFS, mascotX: 10, mascotY: 10, panelX: 10, panelY: 10 }));
    });

    afterEach(() => {
        unregisterBubbleLabSource();
        clearBubbleLabEvents();
        act(() => {
            setBubbleLabEnabled(false);
            updateBubbleLabPrefs({ ...DEFAULT_PREFS });
        });
        window.localStorage.removeItem(BUBBLE_LAB_ENABLED_KEY);
        window.localStorage.removeItem(BUBBLE_LAB_PREFS_KEY);
    });

    it('B01: renders nothing for a fresh session without the preference (default OFF)', () => {
        const calls = actionsSpy();
        render(<BubbleLabOverlay />);
        expect(screen.queryByTestId('dt_bubble_lab_overlay')).not.toBeInTheDocument();
        expect(calls.start).toBe(0);
        expect(calls.stop).toBe(0);
    });

    it('B02: enabling inside the supported scope shows the collapsed mascot with real context — no order', () => {
        const calls = actionsSpy();
        act(() => {
            setBubbleLabEnabled(true);
        });
        render(<BubbleLabOverlay />);
        const mascot = screen.getByRole('button', { name: /Bubble Lab/ });
        expect(mascot).toBeInTheDocument();
        // No purchase on enable.
        expect(calls.start).toBe(0);
    });

    it('expands into the panel on tap; status is truthful (Ready while idle)', async () => {
        actionsSpy();
        act(() => {
            setBubbleLabEnabled(true);
        });
        render(<BubbleLabOverlay />);
        fireEvent.click(screen.getByRole('button', { name: /Bubble Lab/ }));
        const dialog = await screen.findByRole('dialog', { name: 'Bubble Lab trading assistant' });
        expect(dialog).toBeInTheDocument();
        expect(screen.getByText('Ready')).toBeInTheDocument();
        // Canonical tabs present.
        expect(screen.getByRole('tab', { name: 'Trade' })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Settings' })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: 'Stats' })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Alerts/ })).toBeInTheDocument();
    });

    it('E01: Start dispatches exactly one command through the lab action', async () => {
        const calls = actionsSpy();
        act(() => {
            setBubbleLabEnabled(true);
        });
        render(<BubbleLabOverlay />);
        fireEvent.click(screen.getByRole('button', { name: /Bubble Lab/ }));
        const startButton = await screen.findByRole('button', { name: 'Start' });
        expect(startButton).toBeEnabled();
        fireEvent.click(startButton);
        expect(calls.start).toBe(1);
    });

    it('E01b: Start is disabled while the lab gate reports a block reason', async () => {
        act(() => {
            registerBubbleLabSource({
                getContext: () => baseContext({ startBlockReason: 'Complete the required setup in the tool card first.' }),
                getActions: () => ({
                    start: () => undefined,
                    stop: () => undefined,
                    resetSession: () => undefined,
                    setContractType: () => undefined,
                    setSymbol: () => undefined,
                    patchConfig: () => undefined,
                    setBarrierDigit: () => undefined,
                }),
            });
            setBubbleLabEnabled(true);
        });
        render(<BubbleLabOverlay />);
        fireEvent.click(screen.getByRole('button', { name: /Bubble Lab/ }));
        const startButton = await screen.findByRole('button', { name: 'Start' });
        expect(startButton).toBeDisabled();
    });

    it('B04: full disable (header X / menu OFF) while running invokes the lab stop path', async () => {
        const calls = actionsSpy();
        act(() => {
            registerBubbleLabSource({
                getContext: () =>
                    baseContext({
                        session: {
                            isRunning: true,
                            isWaitingForSettlement: false,
                            totalTrades: 4,
                            wins: 2,
                            losses: 2,
                            sessionPnl: 1.2,
                            grossWin: 3.4,
                            grossLoss: 2.2,
                            lastProfit: 1.1,
                            currentStake: 2,
                        },
                    }),
                getActions: () => ({
                    start: () => calls.start++,
                    stop: () => calls.stop++,
                    resetSession: () => undefined,
                    setContractType: () => undefined,
                    setSymbol: () => undefined,
                    patchConfig: () => undefined,
                    setBarrierDigit: () => undefined,
                }),
            });
            setBubbleLabEnabled(true);
        });
        render(<BubbleLabOverlay />);
        // Running status is shown before the stop.
        fireEvent.click(screen.getByRole('button', { name: /Bubble Lab/ }));
        expect(await screen.findByText('Running')).toBeInTheDocument();
        // Header X = full disable, NOT minimize.
        fireEvent.click(screen.getByRole('button', { name: /Close Bubble Lab/ }));
        await waitFor(() => expect(calls.stop).toBe(1));
        // Same path from the menu switch OFF.
        act(() => setBubbleLabEnabled(false));
        await waitFor(() => expect(calls.stop).toBe(2));
    });

    it('V03: settlement events surface in Alerts with signed amounts', async () => {
        actionsSpy();
        act(() => {
            setBubbleLabEnabled(true);
            pushBubbleLabEvent({ kind: 'settlement', profit: 1.85, message: '', contractLabel: 'Over/Under' });
            pushBubbleLabEvent({ kind: 'settlement', profit: -1, message: '', contractLabel: 'Over/Under' });
        });
        render(<BubbleLabOverlay />);
        fireEvent.click(screen.getByRole('button', { name: /Bubble Lab/ }));
        await screen.findByRole('dialog', { name: 'Bubble Lab trading assistant' });
        fireEvent.click(screen.getByRole('tab', { name: /Alerts/ }));
        expect(await screen.findByText('Win — Over/Under')).toBeInTheDocument();
        expect(screen.getByText('Loss — Over/Under')).toBeInTheDocument();
        // The signed amount appears in both the Alerts list and the rail's Recent Events.
        expect(screen.getAllByText('+1.85 USD').length).toBeGreaterThan(0);
    });

    it('B03: OFF while idle fully unmounts (no residual hitbox) and takes effect immediately', () => {
        actionsSpy();
        act(() => setBubbleLabEnabled(true));
        render(<BubbleLabOverlay />);
        expect(screen.getByRole('button', { name: /Bubble Lab/ })).toBeInTheDocument();
        act(() => setBubbleLabEnabled(false));
        expect(screen.queryByTestId('dt_bubble_lab_overlay')).not.toBeInTheDocument();
    });

    it('leaving the supported scope (lab unregistered) hides the overlay even when enabled', () => {
        act(() => setBubbleLabEnabled(true));
        render(<BubbleLabOverlay />);
        expect(screen.queryByTestId('dt_bubble_lab_overlay')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Bubble Lab/ })).not.toBeInTheDocument();
    });
});
