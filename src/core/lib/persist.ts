/**
 * Persistence layer conventions.
 *
 * Every store is a Zustand store persisted under the `darwas:v1:<name>` key
 * through the device store (`deviceStore.ts`): the device database
 * (IndexedDB) when it is open, `localStorage` otherwise — and always
 * `localStorage` for the three small stores `settings`, `auth` and
 * `numbering`. Stores still hydrate synchronously while their module is
 * imported; `main.tsx` opens the device store before it imports the app.
 *
 * This file and `deviceStore.ts` are the only places that know the storage
 * backend — swap the backend there to move the data layer to a desktop
 * (Electron/Tauri) file store or a remote API cache.
 */
import { useSyncExternalStore } from 'react';
import { createJSONStorage, type PersistOptions } from 'zustand/middleware';
import { deviceStorage, resetDeviceStore, subscribeDeviceKeys } from './deviceStore';
import { storageProblem, subscribeStorageProblem, type StorageProblem } from './storageHealth';

export const STORAGE_PREFIX = 'darwas:v1:';

/* ------------------------------ storage health ---------------------------- */

/**
 * `full`: the device refused a write (quota exceeded, database closed), so
 * recent changes are held in memory only. `unavailable`: storage is disabled
 * (private mode), so nothing survives a reload.
 */
export type { StorageProblem };
export { storageProblem, subscribeStorageProblem };

/** React hook over {@link storageProblem}; the shell shows a warning while it is set. */
export function useStorageProblem(): StorageProblem | null {
  return useSyncExternalStore(subscribeStorageProblem, storageProblem, () => null);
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
 *
 * A write never throws into a store action: the in-memory state stays
 * authoritative, and a write the device refuses is reported through
 * {@link storageProblem}.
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
    storage: createJSONStorage<P>(() => deviceStorage),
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
 * Follows both homes of a store: the `storage` event for `localStorage` keys
 * and the device store's notifications for database keys.
 */
export function syncAcrossTabs(store: PersistApi): () => void {
  if (typeof window === 'undefined') return () => {};
  const follow = (key: string | null) => {
    if (key && key === store.persist.getOptions().name) void store.persist.rehydrate();
  };
  const onStorage = (event: StorageEvent) => follow(event.key);
  window.addEventListener('storage', onStorage);
  const stopDevice = subscribeDeviceKeys(follow);
  return () => {
    window.removeEventListener('storage', onStorage);
    stopDevice();
  };
}

/**
 * Wipe all platform data — `localStorage`, the device database and its
 * archives — and reload into a freshly seeded demo environment. Other
 * windows of the device start again too.
 */
export function resetDemoData(redirectTo = '/'): void {
  resetDeviceStore(() => {
    if (typeof window !== 'undefined') window.location.assign(redirectTo);
  });
}
