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
import { deviceStorage, refreshDeviceKeys, resetDeviceStore, subscribeDeviceConflicts, subscribeDeviceKeys } from './deviceStore';
import { storageProblem, subscribeStorageProblem, type StorageProblem } from './storageHealth';

export const STORAGE_PREFIX = 'darwas:v1:';

/* ------------------------------ storage health ---------------------------- */

/**
 * `full`: the device refused a write (quota exceeded, database closed), so
 * recent changes are held in memory only. `unavailable`: storage is disabled
 * (private mode), so nothing survives a reload. `offline`: the office server
 * cannot be reached (server mode).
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
  config.merge = initialWhenNothingStored<S>();
  config.migrate =
    migrate ??
    ((_persisted, _fromVersion) => {
      // Shape changed and no migration supplied → drop stale data, keep fresh seed.
      return undefined as unknown as P;
    });
  return config;
}

/**
 * The persist `merge` of every store: what is stored, laid over the state in memory — and, when NOTHING is stored
 * (any more), the store's initial state. Zustand's own merge keeps the state in memory then, but a store's saved state
 * goes away for real: the action that first created it lost a conflict and was taken back (its write is withdrawn
 * to "nothing"), or another window or computer removed it. Keeping the memory copy would bring the lost action back
 * with the next change of the store (a document with a number another computer issued). Rehydrating sets the state
 * without saving it, so nothing is written back.
 *
 * `merge` is the store's own merge for when something is stored (default: stored fields over the state in memory).
 * The first call is the store's first hydration, whose state in memory is the store's initial state.
 */
export function initialWhenNothingStored<S>(merge: (persisted: unknown, current: S) => S = (persisted, current) => ({ ...current, ...(persisted as Partial<S>) })) {
  let initial: { state: S } | null = null;
  return (persisted: unknown, current: S): S => {
    initial ??= { state: current };
    if (persisted === undefined || persisted === null) return initial.state;
    return merge(persisted, current);
  };
}

interface PersistApi {
  persist: { rehydrate: () => Promise<void> | void; getOptions: () => { name?: string } };
}

/**
 * Keep a persisted store in sync between browser tabs / windows on the same
 * device (e.g. the POS in one window and the Kitchen Display in another).
 * Follows both homes of a store: the `storage` event for `localStorage` keys
 * and the device store's notifications (a change another window saved, or
 * one taken early by {@link refreshFromOtherWindows}).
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
 * Bring this window up to date, synchronously, with what other windows of
 * the device have written — before acting on a store.
 *
 * A change made in another window normally arrives a few milliseconds later
 * (after it is saved). An action taken in that gap would be computed on
 * stale state and overwrite the other window's change. This closes the gap:
 * every store whose saved state another window has replaced since this
 * window last looked is rehydrated on the spot (through `syncAcrossTabs`),
 * whichever backend holds it.
 *
 * It runs by itself at the start of every user action (pointer, keyboard,
 * click, form submit — before any handler of the app), so screens need not
 * call it. Call it yourself at the start of work that is NOT started by a
 * user action — a timer, a start-up routine — or at the single commit point
 * of a data layer. `names` limits the check to some stores (`'ledger'`,
 * `'restaurant'`); without it every store this window has loaded is checked.
 * Cheap when nothing changed (one small `localStorage` read per store).
 *
 * @returns whether any store was refreshed.
 */
export function refreshFromOtherWindows(names?: string[]): boolean {
  return refreshDeviceKeys(names);
}

/**
 * Hear when an action of THIS window was undone because another window of
 * the device changed the same store without having seen it: in the very same
 * instant (within the few milliseconds {@link refreshFromOtherWindows} cannot
 * cover), or — when the device refused a write for a while (disk full) — when
 * the refused write of the other window finally lands. The storage layer then
 * takes back everything the action wrote — the stores are told to rehydrate —
 * so it is lost whole, never in part (an order is never left paid without its
 * ledger postings). `stores` are the names of the stores that went back
 * (`'restaurant'`, `'ledger'`, `'audit'`). A shell should use this to tell the
 * user that the action did not go through and must be repeated.
 */
export function subscribeWriteConflicts(listener: (stores: string[]) => void): () => void {
  return subscribeDeviceConflicts((keys) => listener(keys.map((key) => (key.startsWith(STORAGE_PREFIX) ? key.slice(STORAGE_PREFIX.length) : key))));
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
