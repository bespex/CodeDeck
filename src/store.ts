// One way to share a fact between parts of the window: a value with its listeners, read in React
// through `useSyncExternalStore`, which never misses a change between drawing and listening (the
// hand-made `useState` + `useEffect` listeners did). Before, 25 modules each kept their own set.

import { useEffect, useSyncExternalStore } from "react";

export interface Store<T> {
  /** The value now. */
  get(): T;
  /** A new value (or one made from the old); listeners hear of it only when it is another one. */
  set(next: T | ((was: T) => T)): void;
  /** For a value changed in place: everyone hears of it. */
  changed(): void;
  /** Hears every change; gives back how to stop. */
  subscribe(listener: () => void): () => void;
  /** The value in a component, drawn again when it changes. */
  use(): T;
}

export function store<T>(initial: T): Store<T> {
  let value = initial;
  // A value changed in place keeps its identity: the version tells React it is new all the same
  let version = 0;
  const listeners = new Set<() => void>();
  const tell = () => {
    version++;
    listeners.forEach((l) => l());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  const snapshot = () => version;
  return {
    get: () => value,
    set(next) {
      const now = typeof next === "function" ? (next as (was: T) => T)(value) : next;
      if (Object.is(now, value)) return;
      value = now;
      tell();
    },
    changed: tell,
    subscribe,
    use() {
      useSyncExternalStore(subscribe, snapshot);
      return value;
    },
  };
}

/**
 * One reader of a fact of the shown project for every component that shows it (the plan, the guide
 * files): read when the first one asks, again when `watch` says so (after `wait` ms, so that a burst is
 * read once), and no longer once none shows it. A result equal to the last keeps its identity, so that
 * columns kept from drawing stay quiet. `failed` stands in when reading fails.
 */
export function sharedReader<T>(opts: { read: () => Promise<T>; watch: (again: () => void) => () => void; wait: number; failed?: T }) {
  type Entry = { value: Store<T | null>; users: number; stop: (() => void) | null; read: (() => void) | null };
  const entries = new Map<string, Entry>();
  const entryOf = (key: string) => {
    let e = entries.get(key);
    if (!e) entries.set(key, (e = { value: store<T | null>(null), users: 0, stop: null, read: null }));
    return e;
  };
  const start = (e: Entry) => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () =>
      void opts.read().then(
        (v) => alive && e.value.set((old) => (JSON.stringify(old) === JSON.stringify(v) ? old : v)),
        () => alive && opts.failed !== undefined && e.value.set(opts.failed),
      );
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(read, opts.wait);
    };
    read();
    e.read = read;
    const stopWatching = opts.watch(later);
    return () => {
      alive = false;
      e.read = null;
      clearTimeout(timer);
      stopWatching();
    };
  };
  const none = { subscribe: () => () => {}, get: () => null };
  const useShared = (key: string | undefined): T | null => {
    const e = key ? entryOf(key) : null;
    const value = useSyncExternalStore((e?.value ?? none).subscribe, (e?.value ?? none).get);
    useEffect(() => {
      if (!e) return;
      e.users++;
      if (!e.stop) e.stop = start(e);
      return () => {
        e.users--;
        if (e.users === 0 && e.stop) {
          e.stop();
          e.stop = null;
          // Shown again later: read anew, not the old value meanwhile out of date
          e.value.set(null);
        }
      };
    }, [e]);
    return value;
  };
  /** Reads again now (after a change made here, before the watch says so). */
  const reload = (key: string) => entries.get(key)?.read?.();
  return Object.assign(useShared, { reload });
}
