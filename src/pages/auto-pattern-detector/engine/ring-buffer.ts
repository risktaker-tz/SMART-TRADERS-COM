export class RingBuffer<T> {
    private values: T[] = [];

    constructor(private capacity: number) {}

    push(value: T): T | undefined {
        this.values.push(value);
        if (this.values.length <= this.capacity) return undefined;
        return this.values.shift();
    }

    setCapacity(capacity: number): void {
        this.capacity = Math.max(1, Math.floor(capacity));
        if (this.values.length > this.capacity) this.values.splice(0, this.values.length - this.capacity);
    }

    clear(): void {
        this.values.length = 0;
    }

    size(): number {
        return this.values.length;
    }

    at(index: number): T | undefined {
        return this.values.at(index);
    }

    last(count = 1): T[] {
        return this.values.slice(-Math.max(0, count));
    }

    toArray(): T[] {
        return [...this.values];
    }
}
