/**
 * Persistence layer conventions.
 *
 * Every store is a Zustand store persisted to `localStorage` under the
 * `darwas:v1:<name>` key. This file is the only place that knows the storage
 * backend — swap `storage` here to move the data layer to IndexedDB, a
 * desktop (Electron/Tauri) file store or a remote API cache.
 */
import { useSyncExternalStore } from 'react';
import { createJSONStorage, type PersistOptions, type StateStorage } from 'zustand/middleware';

export const STORAGE_PREFIX = 'darwas:v1:';

/* ------------------------------ storage health ---------------------------- */

/**
 * `full`: the browser refused a write (quota exceeded), so recent changes are
 * held in memory only. `unavailable`: storage is disabled (private mode), so
 * nothing survives a reload.
 */
export type StorageProblem = 'full' | 'unavailable';

let problem: StorageProblem | null = null;
const problemListeners = new Set<() => void>();

function reportProblem(next: StorageProblem | null): void {
  if (problem === next) return;
  problem = next;
  problemListeners.forEach((listener) => listener());
}

/** The current storage problem, or `null` when writes are reaching the device. */
export function storageProblem(): StorageProblem | null {
  return problem;
}

export function subscribeStorageProblem(listener: () => void): () => void {
  problemListeners.add(listener);
  return () => problemListeners.delete(listener);
}

/** React hook over {@link storageProblem}; the shell shows a warning while it is set. */
export function useStorageProblem(): StorageProblem | null {
  return useSyncExternalStore(subscribeStorageProblem, storageProblem, () => null);
}

/**
 * Wrap a `Storage` so a refused write never throws into the middle of a store
 * action: the in-memory state stays authoritative and the problem is reported.
 */
function guardStorage(storage: Storage): StateStorage {
  return {
    getItem: (key) => {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem: (key, value) => {
      try {
        storage.setItem(key, value);
        if (problem === 'full') reportProblem(null);
      } catch {
        reportProblem('full');
      }
    },
    removeItem: (key) => {
      try {
        storage.removeItem(key);
      } catch {
        /* nothing to remove from an unavailable store */
      }
    },
  };
}

const memoryStore = new Map<string, string>();
const memoryStorage: Storage = {
  get length() {
    return memoryStore.size;
  },
  clear: () => memoryStore.clear(),
  getItem: (key) => memoryStore.get(key) ?? null,
  key: (index) => Array.from(memoryStore.keys())[index] ?? null,
  removeItem: (key) => void memoryStore.delete(key),
  setItem: (key, value) => void memoryStore.set(key, value),
};

function resolveStorage(): Storage {
  let local: Storage | null = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) local = window.localStorage;
  } catch {
    /* private mode / storage disabled → fall back to memory */
  }
  if (!local) {
    if (typeof window !== 'undefined') reportProblem('unavailable');
    return memoryStorage;
  }
  try {
    const probe = `${STORAGE_PREFIX}__probe`;
    local.setItem(probe, '1');
    local.removeItem(probe);
  } catch {
    // Readable but full: keep reading what is saved; refused writes are reported by the guard.
    reportProblem('full');
  }
  return local;
}

/**
 * Standard `persist` options for a store.
 *
 * ```ts
 * export const useFleet = create<FleetState>()(
 *   persist((set, get) => ({ ... }), persistConfig('logistics-fleet', { version: 1 })),
 * );
 * ```
 *
 * Bump `version` whenever the persisted shape changes; old data is then
 * discarded and the store re-seeds (unless you pass a `migrate` function).
 */
export function persistConfig<S, P = S>(
  name: string,
  opts: {
    version?: number;
    partialize?: (state: S) => P;
    migrate?: (persisted: unknown, version: number) => P | Promise<P>;
  } = {},
): PersistOptions<S, P> {
  const { version = 1, partialize, migrate } = opts;
  const config: PersistOptions<S, P> = {
    name: `${STORAGE_PREFIX}${name}`,
    version,
    storage: createJSONStorage<P>(() => guardStorage(resolveStorage())),
  };
  if (partialize) config.partialize = partialize;
  config.migrate =
    migrate ??
    ((_persisted, _fromVersion) => {
      // Shape changed and no migration supplied → drop stale data, keep fresh seed.
      return undefined as unknown as P;
    });
  return config;
}

interface PersistApi {
  persist: { rehydrate: () => Promise<void> | void; getOptions: () => { name?: string } };
}

/**
 * Keep a persisted store in sync between browser tabs / windows on the same
 * device (e.g. the POS in one window and the Kitchen Display in another).
 */
export function syncAcrossTabs(store: PersistApi): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key && event.key === store.persist.getOptions().name) void store.persist.rehydrate();
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

/** Wipe all platform data and reload into a freshly seeded demo environment. */
export function resetDemoData(redirectTo = '/'): void {
  const storage = resolveStorage();
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && key.startsWith('darwas:')) keys.push(key);
  }
  keys.forEach((key) => storage.removeItem(key));
  if (typeof window !== 'undefined') window.location.assign(redirectTo);
}
