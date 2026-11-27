// Floating Start/Stop button (Phase 3) — focused acceptance tests.
import { fireEvent, render, screen } from '@testing-library/react';
import FloatingStartStop from '../floating-start-stop';

describe('FloatingStartStop', () => {
    it('renders the Start state when not running and starts on tap', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        render(<FloatingStartStop isRunning={false} isDisabled={false} onStart={onStart} onStop={onStop} />);
        expect(screen.getByRole('button', { name: /start trading/i })).toBeTruthy();
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onStart).toHaveBeenCalledTimes(1);
        expect(onStop).not.toHaveBeenCalled();
    });

    it('renders the Stop state when running and stops on tap', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        render(<FloatingStartStop isRunning isDisabled={false} onStart={onStart} onStop={onStop} />);
        const button = screen.getByRole('button', { name: /stop trading/i });
        expect(button.textContent).toContain('Stop');
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onStop).toHaveBeenCalledTimes(1);
        expect(onStart).not.toHaveBeenCalled();
    });

    it('never starts/stops when dragging — repositioning is not a trade action', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        render(<FloatingStartStop isRunning={false} isDisabled={false} onStart={onStart} onStop={onStop} />);
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        // Drag well beyond the 6px threshold.
        fireEvent.pointerMove(button, { pointerId: 1, clientX: 140, clientY: 120 });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 140, clientY: 120 });
        expect(onStart).not.toHaveBeenCalled();
        expect(onStop).not.toHaveBeenCalled();
    });

    it('respects the disabled state — a tap does nothing', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        render(<FloatingStartStop isRunning={false} isDisabled onStart={onStart} onStop={onStop} />);
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: 'mouse' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 40, clientY: 40 });
        expect(onStart).not.toHaveBeenCalled();
    });

    it('supports touch pointer types (mobile dragging)', () => {
        const onStart = jest.fn();
        const onStop = jest.fn();
        render(<FloatingStartStop isRunning={false} isDisabled={false} onStart={onStart} onStop={onStop} />);
        const button = screen.getByRole('button', { name: /start trading/i });
        fireEvent.pointerDown(button, { pointerId: 1, clientX: 40, clientY: 40, pointerType: 'touch' });
        fireEvent.pointerMove(button, { pointerId: 1, clientX: 90, clientY: 90, pointerType: 'touch' });
        fireEvent.pointerUp(button, { pointerId: 1, clientX: 90, clientY: 90, pointerType: 'touch' });
        // Touch drag = reposition, not a trade.
        expect(onStart).not.toHaveBeenCalled();
    });

    it('mounts through a body portal (only the button floats)', () => {
        const { container } = render(
            <FloatingStartStop isRunning={false} isDisabled={false} onStart={jest.fn()} onStop={jest.fn()} />
        );
        expect(container.querySelector('.dtl__floating-start-stop')).toBeNull(); // not in the local tree
        expect(document.body.querySelector('.dtl__floating-start-stop')).toBeTruthy(); // in the portal
    });
});
