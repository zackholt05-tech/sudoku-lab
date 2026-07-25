import { useSyncExternalStore } from 'react';

// Tiny generic external store (no deps) bridging plain state to React via
// useSyncExternalStore. The Sudoku game state lives here; components read it
// with useStore and the controller mutates it with set()/setState().
export interface Store<T extends object> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  set(patch: Partial<T>): void;
  setState(updater: (prev: T) => T): void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(patch) {
      const keys = Object.keys(patch) as (keyof T)[];
      if (!keys.some((k) => state[k] !== patch[k])) return; // skip no-op updates
      state = { ...state, ...patch };
      emit();
    },
    setState(updater) {
      const next = updater(state);
      if (next === state) return;
      state = next;
      emit();
    },
  };
}

export function useStore<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
