// ═══════════════════════════════════════════════════════════════════
// Card reordering for the Trading Lab — pure presentation layer.
//
// Lets the user rearrange the lab's cards (touch-and-hold on touch
// devices, drag on mouse) by the grip handle at each card's top-right
// corner. The first card of the lab (market/contract selection) is
// PINNED (negative flex order — it can never move and always stays on
// top), and the Strategy Builder view is not wrapped at all.
//
// Ordering is applied with the CSS `order` property on the direct flex
// children of the lab column: the DOM never changes, so no card state,
// subscription, persistence or engine behavior can be affected by a
// rearrange. The permutation is persisted per contract view in
// localStorage and sanitized against the view's known card ids.
// ═══════════════════════════════════════════════════════════════════

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';

export const CARD_ORDER_STORAGE_KEY = 'digit_trading_lab_card_order.v1';

/** Where a dragged card should land relative to its drop target. */
export type TCardDropPosition = 'before' | 'after';

// ─── Pure order helpers (unit-tested) ───────────────────────────────────

/** Sanitize a saved order against the known default ids: keep only known
 * ids, drop duplicates, then append any ids the saved order did not know
 * about (new cards) in their default positions at the end. */
export const sanitizeCardOrder = (saved: unknown, defaults: string[]): string[] => {
    if (!Array.isArray(defaults) || defaults.length === 0) return [];
    const known = new Set(defaults);
    const seen = new Set<string>();
    const result: string[] = [];
    if (Array.isArray(saved)) {
        saved.forEach(entry => {
            if (typeof entry === 'string' && known.has(entry) && !seen.has(entry)) {
                seen.add(entry);
                result.push(entry);
            }
        });
    }
    defaults.forEach(id => {
        if (!seen.has(id)) result.push(id);
    });
    return result;
};

/** Move `dragId` before/after `targetId` in one permutation. Returns the
 * SAME array reference when the move would change nothing. */
export const computeCardMove = (
    order: string[],
    dragId: string,
    targetId: string,
    position: TCardDropPosition
): string[] => {
    if (!order.includes(dragId) || !order.includes(targetId) || dragId === targetId) return order;
    const without = order.filter(id => id !== dragId);
    const insertAt = without.indexOf(targetId) + (position === 'before' ? 0 : 1);
    const next = [...without.slice(0, insertAt), dragId, ...without.slice(insertAt)];
    for (let index = 0; index < next.length; index += 1) {
        if (next[index] !== order[index]) return next;
    }
    return order;
};

// ─── Persistence (best-effort; private browsing falls back to memory) ───

type TCardOrdersByView = Record<string, string[]>;

const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every(entry => typeof entry === 'string');

const loadStoredOrders = (): TCardOrdersByView => {
    try {
        const raw = window.localStorage.getItem(CARD_ORDER_STORAGE_KEY);
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
        const result: TCardOrdersByView = {};
        Object.entries(parsed as Record<string, unknown>).forEach(([view, order]) => {
            if (typeof view === 'string' && isStringArray(order)) result[view] = order;
        });
        return result;
    } catch {
        return {};
    }
};

const saveStoredOrders = (orders: TCardOrdersByView): void => {
    try {
        window.localStorage.setItem(CARD_ORDER_STORAGE_KEY, JSON.stringify(orders));
    } catch {
        /* best-effort — reordering still works for the session */
    }
};

// ─── Per-view order state hook ──────────────────────────────────────────

export type TCardOrder = {
    /** The sanitized order of the card ids for the active view. */
    order: string[];
    /** Position (flex order) of a card id — −1 when unknown. */
    orderOf: (id: string) => number;
    /** Commit a drag: move dragId before/after targetId and persist. */
    moveCard: (dragId: string, targetId: string, position: TCardDropPosition) => void;
};

export const useCardOrder = (view: string, defaultIds: string[]): TCardOrder => {
    const [stored, setStored] = useState<TCardOrdersByView>(loadStoredOrders);
    const defaultsKey = useMemo(() => defaultIds.join('\n'), [defaultIds]);
    const order = useMemo(
        () => sanitizeCardOrder(stored[view], defaultsKey ? defaultsKey.split('\n') : []),
        [stored, view, defaultsKey]
    );
    const orderOf = useCallback((id: string) => order.indexOf(id), [order]);
    const moveCard = useCallback(
        (dragId: string, targetId: string, position: TCardDropPosition) => {
            setStored(previous => {
                const defaults = defaultsKey ? defaultsKey.split('\n') : [];
                const current = sanitizeCardOrder(previous[view], defaults);
                const next = computeCardMove(current, dragId, targetId, position);
                if (next === current) return previous;
                const updated = { ...previous, [view]: next };
                saveStoredOrders(updated);
                return updated;
            });
        },
        [view, defaultsKey]
    );
    return { order, orderOf, moveCard };
};

// ─── Drag context ───────────────────────────────────────────────────────

type TDropTarget = { id: string; position: TCardDropPosition };

type TCardReorderContextValue = {
    order: string[];
    orderOf: (id: string) => number;
    moveCard: (dragId: string, targetId: string, position: TCardDropPosition) => void;
    registerCard: (id: string, el: HTMLDivElement | null) => void;
    beginDrag: (id: string, title: string, event: React.PointerEvent) => void;
    dragActiveId: string | null;
    dropTarget: TDropTarget | null;
};

const CardReorderContext = createContext<TCardReorderContextValue | null>(null);

const HOLD_TO_DRAG_MS = 280; // touch-and-hold before the drag starts
const MOUSE_START_PX = 4; // mouse starts dragging after this movement
const TOUCH_ABORT_PX = 12; // touch moved this much before the hold → cancel (let it scroll)

type TDragState = {
    id: string;
    title: string;
    x: number;
    y: number;
    targetId: string | null;
    position: TCardDropPosition | null;
};

export const CardReorderProvider = ({
    order,
    orderOf,
    moveCard,
    children,
}: {
    order: string[];
    orderOf: (id: string) => number;
    moveCard: (dragId: string, targetId: string, position: TCardDropPosition) => void;
    children: React.ReactNode;
}) => {
    const cardsRef = useRef<Map<string, HTMLDivElement>>(new Map());
    const [drag, setDrag] = useState<TDragState | null>(null);
    const gestureRef = useRef<{ active: boolean; id: string | null }>({ active: false, id: null });
    const moveCardRef = useRef(moveCard);
    moveCardRef.current = moveCard;

    const registerCard = useCallback((id: string, el: HTMLDivElement | null) => {
        if (el) cardsRef.current.set(id, el);
        else cardsRef.current.delete(id);
    }, []);

    const resetDrag = useCallback(() => {
        gestureRef.current = { active: false, id: null };
        setDrag(null);
        document.body.classList.remove('dtl-card-dragging--active');
    }, []);

    /** Nearest card edge to (x, y) — the drop target and side. */
    const hitTest = useCallback((x: number, y: number, dragId: string): TDropTarget | null => {
        let bestId = '';
        let bestPosition: TCardDropPosition = 'before';
        let bestDist = Number.POSITIVE_INFINITY;
        cardsRef.current.forEach((el, cardId) => {
            if (cardId === dragId) return;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            if (x < rect.left - 80 || x > rect.right + 80) return;
            let position: TCardDropPosition;
            let dist: number;
            if (y < rect.top) {
                position = 'before';
                dist = rect.top - y;
            } else if (y > rect.bottom) {
                position = 'after';
                dist = y - rect.bottom;
            } else {
                position = y < rect.top + rect.height / 2 ? 'before' : 'after';
                dist = 0;
            }
            if (dist < bestDist) {
                bestId = cardId;
                bestPosition = position;
                bestDist = dist;
            }
        });
        return bestId ? { id: bestId, position: bestPosition } : null;
    }, []);

    const beginDrag = useCallback(
        (id: string, title: string, event: React.PointerEvent) => {
            if (event.button !== 0 && event.pointerType === 'mouse') return;
            if (gestureRef.current.active) return;
            const isTouch = event.pointerType !== 'mouse';
            const startX = event.clientX;
            const startY = event.clientY;
            let started = false;
            let cancelled = false;
            let holdTimer: ReturnType<typeof setTimeout> | null = null;

            const finish = () => {
                if (holdTimer) {
                    clearTimeout(holdTimer);
                    holdTimer = null;
                }
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onCancel);
                window.removeEventListener('keydown', onKeyDown);
                window.removeEventListener('blur', onCancel);
            };
            const start = () => {
                started = true;
                gestureRef.current = { active: true, id };
                setDrag({ id, title, x: startX, y: startY, targetId: null, position: null });
                document.body.classList.add('dtl-card-dragging--active');
                if (isTouch && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                    try {
                        navigator.vibrate(12);
                    } catch {
                        /* vibration is a nicety only */
                    }
                }
            };
            const onMove = (move: PointerEvent) => {
                if (cancelled) return;
                if (!started) {
                    const dist = Math.hypot(move.clientX - startX, move.clientY - startY);
                    if (isTouch) {
                        // Moved before the hold completed — treat as a scroll
                        // gesture: abort quietly (the browser pans the page).
                        if (dist > TOUCH_ABORT_PX) {
                            cancelled = true;
                            finish();
                        }
                        return;
                    }
                    if (dist < MOUSE_START_PX) return;
                    start();
                    return;
                }
                if (move.cancelable) move.preventDefault();
                const target = hitTest(move.clientX, move.clientY, id);
                setDrag(previous => {
                    if (
                        previous &&
                        previous.x === move.clientX &&
                        previous.y === move.clientY &&
                        previous.targetId === (target ? target.id : null) &&
                        previous.position === (target ? target.position : null)
                    ) {
                        return previous;
                    }
                    return {
                        id,
                        title,
                        x: move.clientX,
                        y: move.clientY,
                        targetId: target ? target.id : null,
                        position: target ? target.position : null,
                    };
                });
            };
            const onUp = (up: PointerEvent) => {
                if (cancelled) {
                    finish();
                    return;
                }
                if (!started) {
                    cancelled = true;
                    finish();
                    return;
                }
                const target = hitTest(up.clientX, up.clientY, id);
                if (target) moveCardRef.current(id, target.id, target.position);
                if (isTouch && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
                    try {
                        navigator.vibrate(15);
                    } catch {
                        /* vibration is a nicety only */
                    }
                }
                resetDrag();
                finish();
            };
            const onCancel = () => {
                cancelled = true;
                finish();
                if (started) resetDrag();
            };
            const onKeyDown = (key: KeyboardEvent) => {
                if (key.key === 'Escape') onCancel();
            };

            window.addEventListener('pointermove', onMove, { passive: false });
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onCancel);
            window.addEventListener('keydown', onKeyDown);
            window.addEventListener('blur', onCancel);
            if (isTouch) {
                holdTimer = setTimeout(() => {
                    holdTimer = null;
                    if (!cancelled) start();
                }, HOLD_TO_DRAG_MS);
            }
        },
        [hitTest, resetDrag]
    );

    useEffect(() => resetDrag, [resetDrag]);

    const contextValue = useMemo<TCardReorderContextValue>(
        () => ({
            order,
            orderOf,
            moveCard,
            registerCard,
            beginDrag,
            dragActiveId: drag ? drag.id : null,
            dropTarget: drag && drag.targetId ? { id: drag.targetId, position: drag.position ?? 'after' } : null,
        }),
        [order, orderOf, moveCard, registerCard, beginDrag, drag]
    );

    return (
        <CardReorderContext.Provider value={contextValue}>
            {children}
            {drag &&
                createPortal(
                    <div
                        className='dtl__card-drag-ghost'
                        style={{ left: drag.x + 14, top: drag.y + 14 }}
                        aria-hidden='true'
                    >
                        {drag.title}
                    </div>,
                    document.body
                )}
        </CardReorderContext.Provider>
    );
};

const useCardReorder = (): TCardReorderContextValue | null => useContext(CardReorderContext);

// ─── SortableCard wrapper ───────────────────────────────────────────────

/**
 * Wraps one lab card. Renders the card's own children plus (when
 * draggable) a grip handle at the card's top-right corner. The wrapper
 * takes part in the lab column's flex `order` so a rearrange never
 * touches the DOM structure — only the CSS order value changes.
 *
 * `locked` cards (pinned first card, status ribbons) render no handle
 * and cannot be dragged, but still take part in ordering and remain
 * valid drop targets. `pinnedOrder` bypasses the context lookup for
 * cards that must always sit above every movable card.
 */
export const SortableCard = ({
    id,
    title,
    locked = false,
    pinnedOrder,
    children,
}: {
    id: string;
    title: string;
    locked?: boolean;
    pinnedOrder?: number;
    children: React.ReactNode;
}) => {
    const reorder = useCardReorder();
    const setRef = useCallback(
        (el: HTMLDivElement | null) => {
            reorder?.registerCard(id, el);
        },
        [reorder, id]
    );
    // Pinned cards take their explicit negative order; movable cards use
    // their position in the current permutation (−1 = unknown → no style).
    const resolvedOrder = pinnedOrder !== undefined ? pinnedOrder : reorder ? reorder.orderOf(id) : undefined;
    const orderStyle =
        pinnedOrder !== undefined
            ? { order: pinnedOrder }
            : resolvedOrder !== undefined && resolvedOrder >= 0
              ? { order: resolvedOrder }
              : undefined;
    const isDragging = !!reorder && reorder.dragActiveId === id;
    const isDropBefore = !!reorder && reorder.dropTarget?.id === id && reorder.dropTarget.position === 'before';
    const isDropAfter = !!reorder && reorder.dropTarget?.id === id && reorder.dropTarget.position === 'after';

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (locked || !reorder) return;
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        const index = reorder.order.indexOf(id);
        if (index < 0) return;
        const nextIndex = event.key === 'ArrowUp' ? index - 1 : index + 1;
        if (nextIndex < 0 || nextIndex >= reorder.order.length) return;
        reorder.moveCard(id, reorder.order[nextIndex], event.key === 'ArrowUp' ? 'before' : 'after');
    };

    return (
        <div
            ref={setRef}
            className={classNames('dtl__sortable', {
                'dtl__sortable--draggable': !locked,
                'dtl__sortable--dragging': isDragging,
                'dtl__sortable--drop-before': isDropBefore,
                'dtl__sortable--drop-after': isDropAfter,
            })}
            style={orderStyle}
        >
            {children}
            {!locked && reorder && (
                <button
                    type='button'
                    className='dtl__card-drag-handle'
                    aria-label={`Move ${title} — drag, or hold ArrowUp / ArrowDown to reposition`}
                    title={`Drag to move ${title}`}
                    onPointerDown={event => {
                        event.stopPropagation();
                        reorder.beginDrag(id, title, event);
                    }}
                    onKeyDown={onKeyDown}
                >
                    <svg width='12' height='12' viewBox='0 0 12 12' fill='currentColor' aria-hidden='true'>
                        <circle cx='3.5' cy='2' r='1.3' />
                        <circle cx='8.5' cy='2' r='1.3' />
                        <circle cx='3.5' cy='6' r='1.3' />
                        <circle cx='8.5' cy='6' r='1.3' />
                        <circle cx='3.5' cy='10' r='1.3' />
                        <circle cx='8.5' cy='10' r='1.3' />
                    </svg>
                </button>
            )}
        </div>
    );
};
