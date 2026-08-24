/**
 * Central rate-limit governor for the Adaptive Market Intelligence layer.
 * All historical-data requests made by the learning subsystem pass through
 * this queue: bounded concurrency, minimum spacing, duplicate suppression,
 * jittered exponential backoff and cancellation. The learning layer never
 * performs an uncontrolled retry.
 */

export interface GovernedRequest<T> {
    key: string;
    execute: (signal: AbortSignal) => Promise<T>;
}

interface QueueEntry {
    request: GovernedRequest<unknown>;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
    controller: AbortController;
    attempts: number;
}

const MAX_ATTEMPTS = 3;
const BASE_DELAY_MS = 250;
const MAX_DELAY_MS = 4_000;

export class RateGovernor {
    private readonly queue: QueueEntry[] = [];
    private readonly inFlight = new Map<string, QueueEntry>();
    private readonly completedKeys = new Map<string, number>();
    private active = 0;
    private lastDispatchAt = 0;
    private disposed = false;
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly maxConcurrent = 1,
        private readonly minSpacingMs = 250
    ) {}

    /** enqueue returns false when the same key is already queued/running or was completed recently. */
    enqueue<T>(request: GovernedRequest<T>): Promise<T> | null {
        if (this.disposed) return null;
        if (this.inFlight.has(request.key) || this.queue.some(entry => entry.request.key === request.key)) return null;
        const recent = this.completedKeys.get(request.key);
        if (recent !== undefined && Date.now() - recent < 5_000) return null;
        return new Promise<T>((resolve, reject) => {
            this.queue.push({
                request: request as GovernedRequest<unknown>,
                resolve: resolve as (value: unknown) => void,
                reject,
                controller: new AbortController(),
                attempts: 0,
            });
            this.schedule();
        });
    }

    cancelKey(key: string): void {
        const index = this.queue.findIndex(entry => entry.request.key === key);
        if (index >= 0) {
            const [entry] = this.queue.splice(index, 1);
            entry.controller.abort();
            entry.reject(new Error('Cancelled.'));
        }
        const running = this.inFlight.get(key);
        running?.controller.abort();
    }

    dispose(): void {
        this.disposed = true;
        if (this.timer) clearTimeout(this.timer);
        this.timer = null;
        this.queue.splice(0).forEach(entry => {
            entry.controller.abort();
            entry.reject(new Error('Governor disposed.'));
        });
        this.inFlight.forEach(entry => entry.controller.abort());
        this.inFlight.clear();
    }

    pendingCount(): number {
        return this.queue.length + this.inFlight.size;
    }

    private schedule(): void {
        if (this.disposed || this.timer || !this.queue.length) return;
        const elapsed = Date.now() - this.lastDispatchAt;
        const wait = Math.max(0, this.minSpacingMs - elapsed);
        this.timer = setTimeout(() => {
            this.timer = null;
            this.dispatch();
        }, wait);
    }

    private dispatch(): void {
        while (this.active < this.maxConcurrent && this.queue.length) {
            const entry = this.queue.shift()!;
            this.active += 1;
            this.lastDispatchAt = Date.now();
            this.inFlight.set(entry.request.key, entry);
            void this.run(entry);
        }
        this.schedule();
    }

    private async run(entry: QueueEntry): Promise<void> {
        try {
            const result = await entry.request.execute(entry.controller.signal);
            this.completedKeys.set(entry.request.key, Date.now());
            entry.resolve(result);
            return;
        } catch (error) {
            entry.attempts += 1;
            if (entry.attempts < MAX_ATTEMPTS && !entry.controller.signal.aborted) {
                const backoff = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (entry.attempts - 1));
                const jitter = Math.floor(Math.random() * Math.min(150, backoff / 2));
                setTimeout(() => {
                    if (this.disposed) return;
                    this.queue.unshift(entry);
                    this.schedule();
                }, backoff + jitter);
                return;
            }
            entry.reject(error);
        } finally {
            this.inFlight.delete(entry.request.key);
            this.active -= 1;
            this.dispatch();
        }
    }
}
