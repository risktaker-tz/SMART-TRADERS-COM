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
//
// Visual layer (pure presentation, zero logic coupling):
//  • While dragging, a faithful live clone of the grabbed card floats
//    under the pointer (canvases redrawn, ids stripped, very tall cards
//    height-capped with a bottom fade) so the user always sees exactly
//    which card they are moving.
//  • On release, the exchange animates (FLIP): the dragged card glides
//    from the pointer position into its new slot while the other cards
//    slide out of the way — instead of snapping instantly.
// ═══════════════════════════════════════════════════════════════════

import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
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

export const HOLD_TO_DRAG_MS = 280; // touch-and-hold before the drag starts
const MOUSE_START_PX = 4; // mouse starts dragging after this movement
const TOUCH_ABORT_PX = 12; // touch moved this much before the hold → cancel (let it scroll)

type TDragState = {
    id: string;
    title: string;
    targetId: string | null;
    position: TCardDropPosition | null;
};

type TDragOrigin = { id: string; x: number; y: number };

const prefersReducedMotion = (): boolean =>
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Build the live drag preview: a faithful, non-interactive clone of the
 * card the user grabbed, appended to <body> inside a fixed-position host.
 * The host only positions the clone (translated per pointermove); the
 * clone carries the lifted look. Returns null when the card has no
 * measurable box (hidden cards, test environments). */
const buildCardPreview = (source: HTMLElement): HTMLDivElement | null => {
    const rect = source.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return null;
    const host = document.createElement('div');
    host.className = 'dtl__card-drag-preview-host';
    host.setAttribute('aria-hidden', 'true');
    const clone = source.cloneNode(true) as HTMLElement;
    clone.classList.remove(
        'dtl__sortable--dragging',
        'dtl__sortable--drop-before',
        'dtl__sortable--drop-after',
        'dtl__sortable--settling'
    );
    clone.classList.add('dtl__card-drag-preview');
    clone.removeAttribute('id');
    // Duplicate ids (label targets, aria references) must never enter
    // the DOM a second time.
    clone.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    clone.querySelectorAll('[for]').forEach(node => node.removeAttribute('for'));
    // Canvas pixels are not cloned by cloneNode — redraw them from the
    // live card so charts and distribution art stay visible.
    const sourceCanvases = source.querySelectorAll('canvas');
    const cloneCanvases = clone.querySelectorAll('canvas');
    for (let index = 0; index < sourceCanvases.length && index < cloneCanvases.length; index += 1) {
        const sourceCanvas = sourceCanvases[index] as HTMLCanvasElement;
        const cloneCanvas = cloneCanvases[index] as HTMLCanvasElement;
        try {
            if (sourceCanvas.width > 0 && sourceCanvas.height > 0) {
                cloneCanvas.width = sourceCanvas.width;
                cloneCanvas.height = sourceCanvas.height;
                cloneCanvas.getContext('2d')?.drawImage(sourceCanvas, 0, 0);
            }
        } catch {
            /* a blank canvas in the preview is acceptable */
        }
    }
    // Match the source card's width; very tall cards are height-capped
    // and fade out at the bottom instead of covering the whole screen.
    clone.style.width = `${Math.round(rect.width)}px`;
    const maxHeight = Math.max(260, Math.round(window.innerHeight * 0.5));
    clone.style.maxHeight = `${maxHeight}px`;
    host.appendChild(clone);
    document.body.appendChild(host);
    if (clone.scrollHeight > maxHeight + 2) clone.classList.add('dtl__card-drag-preview--tall');
    return host;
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
    // Drop-exchange bookkeeping: geometry captured just before a move is
    // committed, consumed by the layout effect after the order changes.
    const pendingOriginRef = useRef<TDragOrigin | null>(null);
    const flipRectsRef = useRef<Map<string, DOMRect> | null>(null);
    const flipOriginRef = useRef<TDragOrigin | null>(null);
    const previewHostRef = useRef<HTMLDivElement | null>(null);

    const registerCard = useCallback((id: string, el: HTMLDivElement | null) => {
        if (el) cardsRef.current.set(id, el);
        else cardsRef.current.delete(id);
    }, []);

    const measureAll = useCallback(() => {
        const rects = new Map<string, DOMRect>();
        cardsRef.current.forEach((el, cardId) => rects.set(cardId, el.getBoundingClientRect()));
        return rects;
    }, []);

    /** Play the drop exchange (FLIP): every card whose position changed
     * glides from where it was into where it is now. The dragged card
     * starts from the pointer — exactly where the preview was — so the
     * hand-off from preview to card reads as one continuous move. */
    const playFlip = useCallback((before: Map<string, DOMRect>, origin: TDragOrigin | null) => {
        if (prefersReducedMotion()) return;
        cardsRef.current.forEach((el, cardId) => {
            const now = el.getBoundingClientRect();
            let dx = 0;
            let dy = 0;
            if (origin && cardId === origin.id) {
                dx = origin.x - now.left;
                dy = origin.y - now.top;
            } else {
                const previous = before.get(cardId);
                if (!previous) return;
                dy = previous.top - now.top;
            }
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            const duration = Math.round(Math.max(160, Math.min(340, Math.hypot(dx, dy) * 0.45)));
            // A token per animation: a newer animation supersedes the
            // cleanup of an older one (rapid keyboard moves).
            const token = (el.dataset.flipToken = String(Number(el.dataset.flipToken ?? '0') + 1));
            el.classList.add('dtl__sortable--settling');
            el.style.transition = 'none';
            el.style.transform = `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0)`;
            el.getBoundingClientRect(); // flush the start position
            el.style.transition = `transform ${duration}ms cubic-bezier(0.22, 0.8, 0.3, 1), opacity 0.15s ease`;
            el.style.transform = '';
            const cleanup = () => {
                if (el.dataset.flipToken !== token) return; // superseded
                el.style.transition = '';
                el.classList.remove('dtl__sortable--settling');
                el.removeEventListener('transitionend', cleanup);
            };
            el.addEventListener('transitionend', cleanup);
            window.setTimeout(cleanup, duration + 80);
        });
    }, []);

    const resetDrag = useCallback(() => {
        gestureRef.current = { active: false, id: null };
        setDrag(null);
        document.body.classList.remove('dtl-card-dragging--active');
        pendingOriginRef.current = null;
        const host = previewHostRef.current;
        previewHostRef.current = null;
        if (!host) return;
        if (prefersReducedMotion()) {
            host.remove();
            return;
        }
        // Fade the preview out while the real card glides into its slot.
        host.classList.add('dtl__card-drag-preview-host--dropped');
        window.setTimeout(() => host.remove(), 180);
    }, []);

    /** Wrap the persistence moveCard with exchange bookkeeping: capture
     * the pre-move geometry (and the preview position as the dragged
     * card's animation origin) only when the move actually changes the
     * order. */
    const moveCardWithFlip = useCallback(
        (dragId: string, targetId: string, position: TCardDropPosition) => {
            if (computeCardMove(order, dragId, targetId, position) === order) {
                pendingOriginRef.current = null;
                return;
            }
            flipRectsRef.current = measureAll();
            flipOriginRef.current = pendingOriginRef.current;
            pendingOriginRef.current = null;
            moveCardRef.current(dragId, targetId, position);
        },
        [order, measureAll]
    );
    const moveCardWithFlipRef = useRef(moveCardWithFlip);
    moveCardWithFlipRef.current = moveCardWithFlip;

    // After the committed order reaches the DOM, play the exchange.
    useLayoutEffect(() => {
        if (!flipRectsRef.current) return;
        const before = flipRectsRef.current;
        const origin = flipOriginRef.current;
        flipRectsRef.current = null;
        flipOriginRef.current = null;
        playFlip(before, origin);
    }, [order, playFlip]);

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

            // Grab offset: the preview stays exactly where the card was
            // and follows the pointer 1:1, so the card never jumps to the
            // finger — it simply lifts from under it.
            let grabOffsetX = 0;
            let grabOffsetY = 0;
            let previewX = 0;
            let previewY = 0;
            const positionPreview = (pointerX: number, pointerY: number) => {
                const host = previewHostRef.current;
                if (!host) return;
                previewX = pointerX - grabOffsetX;
                previewY = pointerY - grabOffsetY;
                host.style.transform = `translate3d(${Math.round(previewX)}px, ${Math.round(previewY)}px, 0)`;
            };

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
            const start = (pointerX: number, pointerY: number) => {
                started = true;
                gestureRef.current = { active: true, id };
                setDrag({ id, title, targetId: null, position: null });
                document.body.classList.add('dtl-card-dragging--active');
                // Lift a faithful clone of the card — the user sees the
                // card itself following the pointer, not a label.
                const sourceEl = cardsRef.current.get(id);
                if (sourceEl) {
                    const rect = sourceEl.getBoundingClientRect();
                    const host = buildCardPreview(sourceEl);
                    if (host) {
                        previewHostRef.current = host;
                        grabOffsetX = pointerX - rect.left;
                        grabOffsetY = pointerY - rect.top;
                        positionPreview(pointerX, pointerY);
                    }
                }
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
                    start(move.clientX, move.clientY);
                    return;
                }
                if (move.cancelable) move.preventDefault();
                // The preview follows the pointer imperatively — no React
                // re-render per move (only drop-target changes re-render).
                positionPreview(move.clientX, move.clientY);
                const target = hitTest(move.clientX, move.clientY, id);
                const nextTargetId = target ? target.id : null;
                const nextPosition = target ? target.position : null;
                setDrag(previous => {
                    if (previous && previous.targetId === nextTargetId && previous.position === nextPosition) {
                        return previous;
                    }
                    return { id, title, targetId: nextTargetId, position: nextPosition };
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
                pendingOriginRef.current = previewHostRef.current ? { id, x: previewX, y: previewY } : null;
                if (target) moveCardWithFlipRef.current(id, target.id, target.position);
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
                    if (!cancelled) start(startX, startY);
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
            moveCard: moveCardWithFlip,
            registerCard,
            beginDrag,
            dragActiveId: drag ? drag.id : null,
            dropTarget: drag && drag.targetId ? { id: drag.targetId, position: drag.position ?? 'after' } : null,
        }),
        [order, orderOf, moveCardWithFlip, registerCard, beginDrag, drag]
    );

    return (
        <CardReorderContext.Provider value={contextValue}>
            {children}
            {/* Screen-reader announcement for the ongoing drag — the
                visual preview carries the same information on screen. */}
            <span className='dtl__card-drag-live' role='status' aria-live='assertive'>
                {drag ? `Moving ${drag.title}` : ''}
            </span>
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
