import { GLibExecutor } from './executor.js';
import { Tags } from './tags.js';

/**
 * A generational entity ID.
 *
 * Solves the ABA problem by tagging indexes with generations. The generation is used to
 * determine if an entity is the same entity as the one which previously owned an
 * assigned component at a given index.
 *
 * Implementation notes:
 * - The first 32-bit integer is the index.
 * - The second 32-bit integer is the generation.
 */
export type Entity = [index: number, generation: number];

export function entity_eq(a: Entity, b: Entity): boolean {
    return a[0] === b[0] && a[1] === b[1];
}

function entity_new(pos: number, gen: number): Entity {
    return [pos, gen];
}

export type StorageStore<T> = Array<[number, T] | null>;

/** Storages hold components of a specific type, and define these associations on entities. */
export class Storage<T> {
    /**
     * An Array which uses the entity ID as the index.
     *
     * Each value in the array is an array which contains the entity's
     * generation, and the component which was assigned to it.
     *
     * The generation is used to determine if an assigned component is stale
     * on component lookup.
     */
    private store: Array<[number, T] | null> = [];

    toJson(): StorageStore<T>;
    toJson<S>(transform: (obj: T) => S): StorageStore<S>;
    toJson<S = T>(transform?: (obj: T) => S): StorageStore<S> {
        if (transform) {
            return this.store.map(slot => (slot ? [slot[0], transform(slot[1])] : null));
        } else {
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            return this.store as StorageStore<S>;
        }
    }

    /** You should wrap this in a call to {@link World.register_storage}. */
    static fromJson<T>(store: StorageStore<T>): Storage<T>;
    static fromJson<T, S>(store: StorageStore<S>, transform: (obj: S) => T): Storage<T>;
    static fromJson<T, S = T>(store: StorageStore<S>, transform?: (obj: S) => T): Storage<T> {
        const storage = new Storage<T>();
        for (let i = 0; i < store.length; ++i) {
            let gen_component = store[i];
            if (gen_component !== undefined && gen_component !== null) {
                const [gen, component] = gen_component;
                const revived = transform
                    ? transform(component)
                    : // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                      (component as unknown as T);
                storage.insert([i, gen], revived);
            }
        }
        return storage;
    }

    /** Private method for iterating across allocated slots */
    *_iter(): Generator<[number, [number, T]], void> {
        let idx = 0;
        for (const slot of this.store) {
            if (slot) yield [idx, slot];
            idx += 1;
        }
    }

    /** Iterates across each stored component, and their entities */
    *iter(): Generator<[Entity, T], void> {
        for (const [idx, [gen, value]] of this._iter()) {
            yield [entity_new(idx, gen), value];
        }
    }

    /** Finds values with the matching component */
    *find(func: (value: T) => boolean) {
        for (const [idx, [gen, value]] of this._iter()) {
            if (func(value)) yield entity_new(idx, gen);
        }
    }

    /** Iterates across each stored component */
    *values() {
        for (const [, [, value]] of this._iter()) {
            yield value;
        }
    }

    /** Checks if the component associated with this entity exists */
    contains(entity: Entity): boolean {
        return this.get(entity) != null;
    }

    /** Fetches the component for this entity, if it exists */
    get(entity: Entity): T | null {
        const [id, gen] = entity;
        const val = this.store[id];
        return val && val[0] == gen ? val[1] : null;
    }

    /** Fetches the component, and initializing it if it is missing */
    get_or(entity: Entity, init: () => T): T {
        let value = this.get(entity);

        if (value == null) {
            value = init();
            this.insert(entity, value);
        }

        return value;
    }

    /** Assigns component to an entity */
    insert(entity: Entity, component: T) {
        const [id, gen] = entity;

        const length = this.store.length;
        if (id >= length) {
            this.store.length = id + 1;
            this.store.fill(null, length, id);
        }

        this.store[id] = [gen, component];
    }

    /** Check if the storage is empty */
    is_empty(): boolean {
        for (const slot of this.store) if (slot) return false;
        return true;
    }

    /** Removes the component for this entity, if it exists */
    remove(entity: Entity): T | null {
        const comp = this.get(entity);
        if (comp != null) {
            this.store[entity[0]] = null;
        }
        return comp;
    }

    /**
     * Takes the component associated with the `entity`, and passes it into the `func` callback
     *
     * @param {Entity} entity
     * @param {function} func
     */
    take_with<X>(entity: Entity, func: (component: T) => X): X | null {
        const component = this.remove(entity);
        return component != null ? func(component) : null;
    }

    /** Apply a function to the component if it exists */
    with<X>(entity: Entity, func: (component: T) => X): X | null {
        const component = this.get(entity);
        return component != null ? func(component) : null;
    }

    /**
     * Clears all components, and passes them to the `func` callback.
     */
    clear_with(fun: (entity: Entity, component: T) => void) {
        for (const [idx, [gen, value]] of this._iter()) {
            fun(entity_new(idx, gen), value);
            this.store[idx] = null;
        }
    }

    clear() {
        this.store.fill(null);
    }
}

/**
 * The world maintains all of the entities,
 * which have their components associated in storages.
 */
export class World {
    /** An array for storing entities */
    protected entities_: Array<Entity> = [];
    /** An array of registered storages */
    protected storages: Array<Storage<unknown>> = [];
    /** An array for storing tags associated with an entity */
    protected tags_: Array<Set<Tags>> = [];
    /** An array of free slots to allocate */
    protected free_slots: Array<number> = [];

    /** The total capacity of the entity array */
    get capacity(): number {
        return this.entities_.length;
    }

    /** The number of unallocated entity slots */
    get free(): number {
        return this.free_slots.length;
    }

    /** The number of allocated entities */
    get length(): number {
        return this.capacity - this.free;
    }

    /**
     * Fetches tags associated with an entity.
     *
     * Tags are essentially a dense set of small components.
     */
    tags(entity: Entity): Set<Tags> {
        return this.tags_[entity[0]]!;
    }

    /**
     * Create a new entity in the world.
     *
     * Find the first available slot, and increment the generation.
     */
    create_entity(): Entity {
        const slot = this.free_slots.pop();

        let entity: Entity;
        if (slot !== undefined) {
            entity = this.entities_[slot]!;
            entity[1] += 1;
        } else {
            entity = entity_new(this.capacity, 0);
            this.entities_.push(entity);
            this.tags_.push(new Set());
        }

        return entity;
    }

    /**
     * Deletes an entity from the world.
     *
     * Sets the `id` of the entity to `null`, thus marking its slot as unused.
     */
    delete_entity(entity: Entity) {
        this.tags(entity).clear();
        for (const storage of this.storages) {
            storage.remove(entity);
        }

        this.free_slots.push(entity[0]);
    }

    /** Adds a new tag to the given entity */
    add_tag(entity: Entity, tag: Tags) {
        this.tags(entity).add(tag);
    }

    /** Returns `true` if this tag exists for the given entity */
    contains_tag(entity: Entity, tag: Tags): boolean {
        return this.tags(entity).has(tag);
    }

    /** Deletes a tag from the given entity */
    delete_tag(entity: Entity, tag: Tags) {
        this.tags(entity).delete(tag);
    }

    /**
     * Registers a new component storage for our world.
     *
     * This will be used to easily remove components when deleting an entity.
     */
    register_storage<T>(storage?: Storage<T>): Storage<T> {
        storage ??= new Storage<T>();
        this.storages.push(storage);
        return storage;
    }

    /** Unregisters an old component storage from our world */
    unregister_storage(storage: Storage<unknown>) {
        const matched = this.storages.indexOf(storage);
        if (matched !== -1) {
            swap_remove(this.storages, matched);
        }
    }
}

function swap_remove<T>(array: Array<T>, index: number): T | undefined {
    array[index] = array[array.length - 1]!;
    return array.pop();
}

/**
 * A system registers events, and handles their execution.
 *
 * An executor must be provided for registering events onto.
 */
export abstract class System<Event> extends World {
    readonly #executor = new GLibExecutor<Event>();

    /** Registers an event to be executed in the event loop */
    register(event: Event): void {
        this.#executor.wake(this, event);
    }

    clear_events() {
        this.#executor.clear();
    }

    /** Executs an event on the system */
    abstract run(_event: Event): void;
}
