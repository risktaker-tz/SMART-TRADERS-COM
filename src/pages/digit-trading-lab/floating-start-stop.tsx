// ═══════════════════════════════════════════════════════════════════════
// TRADING LAB — GLOBAL FLOATING START/STOP BUTTON
//
// An OPTIONAL, draggable floating Start/Stop button for the CURRENTLY
// selected Trading Lab tool (master prompt Phase 3):
//   • Enabled only through the "Floating Start/Stop" toggle in the
//     Start/Stop Control card (default OFF; the LAB resets it on every
//     tool switch — never transferred, never auto-restored).
//   • ONLY the button floats (portal to <body>) — never the card, never
//     the Reset button or any settings.
//   • Shares the ONE authoritative execution state: it receives
//     `isRunning` from the same session the original card reads and
//     invokes the EXACT same validated start/stop handlers. No separate
//     engine, no duplicate purchase mechanism.
//   • Pointer Events drive BOTH mouse and touch dragging; a >6px move is
//     a reposition (never a trade action), a clean tap is a click.
//   • The button is clamped inside the viewport (safe margins) and
//     re-clamped on resize / orientation change; listeners are fully
//     cleaned up on unmount.
// ═══════════════════════════════════════════════════════════════════════

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';

/** Movement (px) beyond which a pointer interaction counts as a drag, not a click. */
const DTA_DRAG_THRESHOLD_PX = 6;
/** Minimum distance kept from every viewport edge. */
const DTA_EDGE_MARGIN_PX = 8;
/** Fallback metrics when the button has not been measured yet (tests/jsdom). */
const DTA_FALLBACK_SIZE = { width: 96, height: 44 };

export interface FloatingStartStopProps {
    /** The authoritative execution state of the CURRENT tool. */
    isRunning: boolean;
    /** Mirrors the original Start button's disabled logic. */
    isDisabled: boolean;
    startHint?: string;
    /** The EXACT handlers the original Start/Stop card uses. */
    onStart: () => void;
    onStop: () => void;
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

const FloatingStartStop: React.FC<FloatingStartStopProps> = ({ isRunning, isDisabled, startHint, onStart, onStop }) => {
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const dragRef = useRef<DtaDragState | null>(null);
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
    const [isDragging, setIsDragging] = useState(false);

    const measure = (): { width: number; height: number } => ({
        width: buttonRef.current?.offsetWidth || DTA_FALLBACK_SIZE.width,
        height: buttonRef.current?.offsetHeight || DTA_FALLBACK_SIZE.height,
    });

    // Default position: bottom-right, clear of the page content and the
    // mobile safe areas — resolved once so clamping has real metrics.
    useLayoutEffect(() => {
        if (position) return;
        const size = measure();
        setPosition(
            clampToViewport(
                window.innerWidth - size.width - 24,
                window.innerHeight - size.height - 88,
                size.width,
                size.height
            )
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only default
    }, []);

    // Stay inside the viewport on resize / orientation change.
    useEffect(() => {
        const reclamp = () => {
            setPosition(prev => {
                if (!prev) return prev;
                const size = measure();
                return clampToViewport(prev.left, prev.top, size.width, size.height);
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

    const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>): void => {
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

    const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>): void => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) < DTA_DRAG_THRESHOLD_PX) return;
        drag.moved = true;
        setIsDragging(true);
        const size = measure();
        setPosition(clampToViewport(drag.originLeft + dx, drag.originTop + dy, size.width, size.height));
    };

    const handlePointerEnd = (event: React.PointerEvent<HTMLButtonElement>): void => {
        const drag = dragRef.current;
        dragRef.current = null;
        setIsDragging(false);
        try {
            event.currentTarget.releasePointerCapture?.(event.pointerId);
        } catch {
            /* capture is optional */
        }
        // Dragging repositions only — it must NEVER start or stop trading.
        if (!drag || drag.moved || isDisabled) return;
        if (isRunning) onStop();
        else onStart();
    };

    return createPortal(
        <button
            ref={buttonRef}
            type='button'
            className={classNames('dtl__floating-start-stop', {
                'dtl__floating-start-stop--running': isRunning,
                'dtl__floating-start-stop--dragging': isDragging,
            })}
            style={position ? { left: position.left, top: position.top } : undefined}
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
        </button>,
        document.body
    );
};

export default FloatingStartStop;
