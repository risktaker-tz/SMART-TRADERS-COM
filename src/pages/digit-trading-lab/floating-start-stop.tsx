// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — FLOATING CONTROLS: [ START / STOP ] [ RESET ]
//
// An OPTIONAL, draggable floating control group for the CURRENTLY
// selected Trading Lab tool:
//   • Enabled only through the "Floating Start/Stop" toggle in the
//     Start/Stop Control card (default OFF; the LAB resets it on every
//     tool switch — never transferred, never auto-restored).
//   • Arrangement (master prompt Phase 2.1): [ START / STOP ] [ RESET ] —
//     the Reset button rides WITH the group and stays accessible wherever
//     the group is positioned. Only this group floats (portal to <body>);
//     the original card, its settings and its own Reset are untouched.
//   • Colors reflect the bot's ACTUAL execution state, not the last
//     button clicked: GREEN = stopped/inactive, BLUE = running.
//   • Shares the ONE authoritative execution state: `isRunning` comes from
//     the same session the original card reads and the handlers are the
//     EXACT same validated start/stop/reset callbacks. No separate engine,
//     no duplicate purchase mechanism.
//   • Clicks NEVER move the group and drags NEVER trigger actions: a
//     pointer interaction only becomes a drag after >6px of movement; a
//     clean tap activates the pressed button. The position is kept at
//     module level, so trading-state transitions, re-renders and even
//     unmount/remount cycles can never reset or "teleport" it.
//   • Pointer Events drive BOTH mouse and touch dragging; the group is
//     clamped inside the viewport (safe margins) and re-clamped on resize
//     / orientation change; listeners are fully cleaned up on unmount.
// ═══════════════════════════════════════════════════════════════════════

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';

/** Movement (px) beyond which a pointer interaction counts as a drag, not a click. */
const DTA_DRAG_THRESHOLD_PX = 6;
/** Minimum distance kept from every viewport edge. */
const DTA_EDGE_MARGIN_PX = 8;
/** Fallback metrics when the group has not been measured yet (tests/jsdom). */
const DTA_FALLBACK_SIZE = { width: 176, height: 44 };

// Position survives remounts (state flips, tool re-renders): a click that
// changes the execution state must never move the group, and re-enabling
// floating mode returns it to where the user left it.
let savedFloatingPosition: { left: number; top: number } | null = null;

export interface FloatingStartStopProps {
    /** The authoritative execution state of the CURRENT tool. */
    isRunning: boolean;
    /** Mirrors the original Start button's disabled logic. */
    isDisabled: boolean;
    startHint?: string;
    /** The EXACT handlers the original Start/Stop card uses. */
    onStart: () => void;
    onStop: () => void;
    /** The EXACT reset handler of the original card (unchanged semantics). */
    onReset?: () => void;
    /** Reset is meaningful only when the session holds statistics. */
    canReset?: boolean;
}

interface DtaDragState {
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    moved: boolean;
}

const clampToViewport = (left: number, top: number, width: number, height: number): { left: number; top: number } => {
    const safeWidth = width > 0 ? width : DTA_FALLBACK_SIZE.width;
    const safeHeight = height > 0 ? height : DTA_FALLBACK_SIZE.height;
    const maxLeft = Math.max(DTA_EDGE_MARGIN_PX, window.innerWidth - safeWidth - DTA_EDGE_MARGIN_PX);
    const maxTop = Math.max(DTA_EDGE_MARGIN_PX, window.innerHeight - safeHeight - DTA_EDGE_MARGIN_PX);
    return {
        left: Math.min(Math.max(DTA_EDGE_MARGIN_PX, left), maxLeft),
        top: Math.min(Math.max(DTA_EDGE_MARGIN_PX, top), maxTop),
    };
};

const FloatingStartStop: React.FC<FloatingStartStopProps> = ({
    isRunning,
    isDisabled,
    startHint,
    onStart,
    onStop,
    onReset,
    canReset = false,
}) => {
    const groupRef = useRef<HTMLDivElement | null>(null);
    const dragRef = useRef<DtaDragState | null>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(savedFloatingPosition);
    const [isDragging, setIsDragging] = useState(false);

    const measure = (): { width: number; height: number } => ({
        width: groupRef.current?.offsetWidth || DTA_FALLBACK_SIZE.width,
        height: groupRef.current?.offsetHeight || DTA_FALLBACK_SIZE.height,
    });

    // Default position (first enable only): bottom-right, clear of the page
    // content and the mobile safe areas. A previously dragged position is
    // restored instead — rerenders and state transitions never reposition.
    useLayoutEffect(() => {
        if (position) return;
        const size = measure();
        const next = clampToViewport(
            window.innerWidth - size.width - 24,
            window.innerHeight - size.height - 88,
            size.width,
            size.height
        );
        savedFloatingPosition = next;
        setPosition(next);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only default
    }, []);

    // Stay inside the viewport on resize / orientation change.
    useEffect(() => {
        const reclamp = () => {
            setPosition(prev => {
                if (!prev) return prev;
                const size = measure();
                const next = clampToViewport(prev.left, prev.top, size.width, size.height);
                savedFloatingPosition = next;
                return next;
            });
        };
        window.addEventListener('resize', reclamp);
        window.addEventListener('orientationchange', reclamp);
        return () => {
            window.removeEventListener('resize', reclamp);
            window.removeEventListener('orientationchange', reclamp);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- measure is a stable ref read
    }, []);

    const handlePointerDown = (event: React.PointerEvent<HTMLElement>): void => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        const current = position ?? { left: 0, top: 0 };
        dragRef.current = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            originLeft: current.left,
            originTop: current.top,
            moved: false,
        };
        try {
            event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
            /* jsdom / older browsers: capture is optional */
        }
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLElement>): void => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) < DTA_DRAG_THRESHOLD_PX) return;
        drag.moved = true;
        setIsDragging(true);
        const size = measure();
        const next = clampToViewport(drag.originLeft + dx, drag.originTop + dy, size.width, size.height);
        savedFloatingPosition = next;
        setPosition(next);
    };

    const handlePointerEnd = (event: React.PointerEvent<HTMLElement>): void => {
        const drag = dragRef.current;
        dragRef.current = null;
        setIsDragging(false);
        try {
            event.currentTarget.releasePointerCapture?.(event.pointerId);
        } catch {
            /* capture is optional */
        }
        // Dragging repositions only — it must NEVER start/stop/reset trading.
        if (!drag || drag.moved) return;
        const action = event.currentTarget.dataset.dtlFloatingAction;
        if (action === 'start' && !isDisabled) onStart();
        else if (action === 'stop' && isRunning) onStop();
        else if (action === 'reset' && canReset) onReset?.();
    };

    return createPortal(
        <div
            ref={groupRef}
            className={classNames('dtl__floating-controls', {
                'dtl__floating-controls--running': isRunning,
                'dtl__floating-controls--dragging': isDragging,
            })}
            style={position ? { left: position.left, top: position.top } : undefined}
        >
            <button
                type='button'
                data-dtl-floating-action={isRunning ? 'stop' : 'start'}
                className={classNames('dtl__floating-start-stop', {
                    // GREEN = stopped/inactive · BLUE = running — the REAL
                    // execution state, never merely the last button clicked.
                    'dtl__floating-start-stop--running': isRunning,
                    'dtl__floating-start-stop--dragging': isDragging,
                })}
                aria-label={isRunning ? 'Stop trading (floating control)' : 'Start trading (floating control)'}
                title={
                    isRunning
                        ? 'Stop — the same control as the Start/Stop card'
                        : startHint || 'Start — the same control as the Start/Stop card'
                }
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onClick={event => event.preventDefault()}
            >
                {isRunning ? '■ Stop' : '▶ Start'}
            </button>
            {/* Reset rides WITH the floating group ([START/STOP][RESET]) —
                same handler and semantics as the card's Reset, enabled only
                when the session actually holds statistics to reset. */}
            <button
                type='button'
                data-dtl-floating-action='reset'
                className={classNames('dtl__floating-reset', {
                    'dtl__floating-reset--disabled': !canReset,
                })}
                aria-label='Reset session (floating control)'
                title='Reset — the same control as the Start/Stop card'
                disabled={!canReset}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerEnd}
                onPointerCancel={handlePointerEnd}
                onClick={event => event.preventDefault()}
            >
                Reset
            </button>
        </div>,
        document.body
    );
};

export default FloatingStartStop;
