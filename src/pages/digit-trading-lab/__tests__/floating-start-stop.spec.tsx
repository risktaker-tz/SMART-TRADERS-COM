// Floating controls [START/STOP][RESET] (Phase 1/2) — focused acceptance tests.
import { fireEvent, render, screen } from '@testing-library/react';
import FloatingStartStop from '../floating-start-stop';

const renderGroup = (overrides: Partial<Parameters<typeof FloatingStartStop>[0]> = {}) =>
    render(
        <FloatingStartStop
            isRunning={false}
            isDisabled={false}
            onStart={jest.fn()}
            onStop={jest.fn()}
            onReset={jest.fn()}
            canReset={false}
            {...overrides}
        />
    );

describe('FloatingStartStop', () => {
    it('renders the Start state when not running and starts on tap', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        renderGroup({ onStart, onStop });
        const button = screen.getByRole('button', { name: /start trading/i });
        expect(button).toBeTruthy();
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onStart).toHaveBeenCalledTimes(1);
        expect(onStop).not.toHaveBeenCalled();
    });

    it('renders the Stop state when running and stops on tap', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        renderGroup({ isRunning: true, onStart, onStop });
        const button = screen.getByRole('button', { name: /stop trading/i });
        expect(button.textContent).toContain('Stop');
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onStop).toHaveBeenCalledTimes(1);
        expect(onStart).not.toHaveBeenCalled();
    });

    it('colors reflect the ACTUAL execution state — green idle, blue running', () => {
        const { unmount } = renderGroup({ isRunning: false });
        const idle = screen.getByRole('button', { name: /start trading/i });
        expect(idle.className).not.toContain('dtl__floating-start-stop--running');
        unmount();
        renderGroup({ isRunning: true });
        const running = screen.getByRole('button', { name: /stop trading/i });
        expect(running.className).toContain('dtl__floating-start-stop--running');
    });

    it('never starts/stops when dragging — repositioning is not a trade action', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        renderGroup({ onStart, onStop });
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerMove(button, { pointerId: 1, clientX: 140, clientY: 120 });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 140, clientY: 120 });
        expect(onStart).not.toHaveBeenCalled();
        expect(onStop).not.toHaveBeenCalled();
    });

    it('supports touch pointer types (mobile dragging)', () => {
        const onStart = jest.fn();
        renderGroup({ onStart });
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, pointerType: 'touch' });
        fireEvent.pointerMove(button, { pointerId: 1, clientX: 90, clientY: 90, pointerType: 'touch' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 90, clientY: 90, pointerType: 'touch' });
        expect(onStart).not.toHaveBeenCalled();
    });

    it('respects the disabled state — a tap does nothing', () => {
        const onStart = jest.fn();
        renderGroup({ isDisabled: true, onStart });
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onStart).not.toHaveBeenCalled();
    });

    // ── Phase 2.1: [START/STOP][RESET] arrangement ──
    it('renders Reset immediately beside Start/Stop with the same handler semantics', () => {
        const onReset = jest.fn();
        renderGroup({ canReset: true, onReset });
        const reset = screen.getByRole('button', { name: /reset session/i });
        const start = screen.getByRole('button', { name: /start trading/i });
        // Same floating group container.
        expect(reset.parentElement).toBe(start.parentElement);
        fireEvent.pointerDown(reset, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(reset, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onReset).toHaveBeenCalledTimes(1);
    });

    it('disables the floating Reset when the session holds no statistics', () => {
        const onReset = jest.fn();
        renderGroup({ canReset: false, onReset });
        const reset = screen.getByRole('button', { name: /reset session/i }) as HTMLButtonElement;
        expect(reset.disabled).toBe(true);
        fireEvent.pointerDown(reset, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(reset, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onReset).not.toHaveBeenCalled();
    });

    it('dragging the Reset never triggers a reset', () => {
        const onReset = jest.fn();
        renderGroup({ canReset: true, onReset });
        const reset = screen.getByRole('button', { name: /reset session/i });
        fireEvent.pointerDown(reset, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerMove(reset, { pointerId: 1, clientX: 150, clientY: 90 });
        fireEvent.pointerUp(reset, { pointerId: 1, clientX: 150, clientY: 90 });
        expect(onReset).not.toHaveBeenCalled();
    });

    // ── Phase 1.2: clicking must NEVER move the group; position survives
    // remounts (state transitions) — module-level persistence. ──
    it('keeps the position through a full unmount/remount cycle (click → state flip)', () => {
        const first = renderGroup({});
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerMove(button, { pointerId: 1, clientX: 180, clientY: 260 });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 180, clientY: 260 });
        const dragged = document.body.querySelector('.dtl__floating-controls') as HTMLElement;
        const draggedLeft = dragged.style.left;
        const draggedTop = dragged.style.top;
        expect(draggedLeft).toBeTruthy();
        first.unmount();
        // Remount with the OPPOSITE execution state (the Start→Stop flip).
        renderGroup({ isRunning: true });
        const restored = document.body.querySelector('.dtl__floating-controls') as HTMLElement;
        expect(restored.style.left).toBe(draggedLeft);
        expect(restored.style.top).toBe(draggedTop);
    });

    it('a clean click never repositions (state flip only changes colors/handler)', () => {
        renderGroup({});
        const button = screen.getByRole('button', { name: /start trading/i });
        const before = (document.body.querySelector('.dtl__floating-controls') as HTMLElement).style.left;
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        const after = (document.body.querySelector('.dtl__floating-controls') as HTMLElement).style.left;
        expect(after).toBe(before);
    });

    it('mounts through a body portal (only the group floats)', () => {
        const { container } = renderGroup({});
        expect(container.querySelector('.dtl__floating-controls')).toBeNull();
        expect(document.body.querySelector('.dtl__floating-controls')).toBeTruthy();
    });

    it('clamps the dragged position inside the viewport', () => {
        renderGroup({});
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        // Drag far beyond every viewport boundary (jsdom viewport 1024×768).
        fireEvent.pointerMove(button, { pointerId: 1, clientX: 5000, clientY: 5000 });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 5000, clientY: 5000 });
        const group = document.body.querySelector('.dtl__floating-controls') as HTMLElement;
        expect(parseFloat(group.style.left)).toBeLessThanOrEqual(window.innerWidth);
        expect(parseFloat(group.style.top)).toBeLessThanOrEqual(window.innerHeight);
    });
});
