/** Hop slot arena allocator */
export class Arena<T> {
    private slots: Array<T | null> = [];
    private unused: Array<number> = [];

    toJson(): Array<T | null>;
    toJson<S>(transform: (obj: T) => S): Array<S | null>;
    toJson<S = T>(transform?: (obj: T) => S): Array<S | null> {
        if (transform) {
            return this.slots.map(slot => (slot !== null ? transform(slot) : null));
        } else {
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            return this.slots as Array<S | null>;
        }
    }

    static fromJson<T>(slots: Array<T | null>): Arena<T>;
    static fromJson<T, S>(slots: Array<S | null>, transform: (obj: S) => T): Arena<T>;
    static fromJson<T, S = T>(slots: Array<S | null>, transform?: (obj: S) => T): Arena<T> {
        const arena = new Arena<T>();
        for (let i = 0; i < slots.length; ++i) {
            const slot = slots[i] ?? null;
            if (slot !== null) {
                const revived = transform
                    ? transform(slot)
                    : // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                      (slot as unknown as T);
                arena.slots[i] = revived;
            } else {
                arena.unused.push(i);
            }
        }
        return arena;
    }

    truncate(n: number) {
        this.slots.splice(n);
        this.unused.splice(n);
    }

    get(n: number): T | null {
        return this.slots[n] ?? null;
    }

    insert(v: T): number {
        let n;
        const slot = this.unused.pop();
        if (slot !== undefined) {
            n = slot;
            this.slots[n] = v;
        } else {
            n = this.slots.length;
            this.slots.push(v);
        }

        return n;
    }

    remove(n: number): T | null {
        const v = this.slots[n] ?? null;
        if (v) {
            this.slots[n] = null;
            this.unused.push(n);
        }
        return v;
    }

    *values() {
        for (const v of this.slots) {
            if (v != null) yield v;
        }
    }
}
