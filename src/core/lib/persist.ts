/**
 * Persistence layer conventions.
 *
 * Every store is a Zustand store persisted to `localStorage` under the
 * `darwas:v1:<name>` key. This file is the only place that knows the storage
 * backend — swap `storage` here to move the data layer to IndexedDB, a
 * desktop (Electron/Tauri) file store or a remote API cache.
 */
import { createJSONStorage, type PersistOptions } from 'zustand/middleware';

export const STORAGE_PREFIX = 'darwas:v1:';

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
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const probe = `${STORAGE_PREFIX}__probe`;
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return window.localStorage;
    }
  } catch {
    /* private mode / storage disabled → fall back to memory */
  }
  return memoryStorage;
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
    storage: createJSONStorage<P>(resolveStorage),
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
