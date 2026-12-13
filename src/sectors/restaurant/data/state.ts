/**
 * The restaurant store: one persisted Zustand store holding every record of
 * the Restaurants & Cafés sector.
 *
 * The store holds data only. All writes go through the action functions in
 * `store.ts` (`openOrder`, `payOrder`, `closeShift`, `receiveRestock` …),
 * which validate, update the state, post to the group ledger and write the
 * audit entry.
 *
 * Persistence (`darwas:v1:restaurant`, ~1 MB budget): everything is persisted
 * except `seedHistory`, the seeded demo sales history, which is regenerated
 * from `seededOn` on every load. Order documents are kept for a few days and
 * then folded into the compact `archive` aggregates (`archiveOldOrders`).
 * The POS and the kitchen display stay in step across windows of the same
 * device through `syncAcrossTabs`, and no action in one window overwrites
 * what the other has just saved (`refreshFromOtherWindows`).
 */
import { useMemo, type DependencyList } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { seedAuditOnce } from '@/core/audit';
import { DEMO_MODE } from '@/core/auth/seed';
import { seedLedgerOnce, useLedger } from '@/core/ledger';
import { persistConfig, refreshFromOtherWindows as refreshStoresFromOtherWindows, syncAcrossTabs } from '@/core/lib/persist';
import { ensureDocSequence } from '@/core/numbering';
import { buildSeedHistory } from './history';
import { baseRestaurantData, BRANCH1_ID, buildRestaurantSeed, emptyRestaurantData, restaurantBaselineLedger } from './seed';
import type { PersistedRestaurantData, RestaurantData } from './types';

/** What goes to storage: everything but the regenerated demo history. */
export function persistedRestaurantState(state: RestaurantData): PersistedRestaurantData {
  const { seedHistory: _regenerated, ...persisted } = state;
  return persisted;
}

/** Merge stored state over the initial state and rebuild the demo history from its seed date. */
function hydrate(persisted: unknown, current: RestaurantData): RestaurantData {
  if (!persisted || typeof persisted !== 'object') return current;
  const merged: RestaurantData = { ...current, ...(persisted as Partial<PersistedRestaurantData>) };
  return { ...merged, seedHistory: merged.seededOn ? buildSeedHistory(merged.seededOn, BRANCH1_ID).days : [] };
}

/**
 * Reactive restaurant data. Select a slice (`useRestaurant((s) => s.orders)`)
 * or derive values with `useRestaurantQuery`.
 */
export const useRestaurant = create<RestaurantData>()(
  persist((): RestaurantData => emptyRestaurantData(), {
    ...persistConfig<RestaurantData, PersistedRestaurantData>('restaurant', { version: 1, partialize: persistedRestaurantState }),
    merge: hydrate,
  }),
);

// A ticket sent from the POS window appears on the kitchen display window without a reload.
syncAcrossTabs(useRestaurant);

/* -------------------------------------------------------------------------- */
/*  Two windows, one store                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The POS and the kitchen display are two windows writing the same stored
 * state. The notification that brings one window's change to the other
 * arrives a moment later, so an action taken in that moment would be computed
 * on stale data and overwrite what the other window just saved (a bump
 * undoing a payment).
 *
 * The core storage layer closes that gap on both of its backends: before
 * every user action (and here, before every café action, for work that is
 * not started by a tap) each store another window has saved since this
 * window last looked is loaded on the spot. When two windows act in the very
 * same instant, the storage layer takes one of the two actions back whole —
 * state, ledger postings and audit entries together — and the shell tells the
 * user to repeat it; a change is never kept in part.
 */

/**
 * Before an action: take, synchronously, whatever another window of the
 * device has written to the café store, the ledger, the audit trail or any
 * other store this window holds (the core's `refreshFromOtherWindows`).
 * Returns whether anything was refreshed.
 */
export function refreshFromOtherWindows(): boolean {
  return refreshStoresFromOtherWindows();
}

/**
 * First load on this device: nothing was restored from storage, so set the
 * store up — with the demo environment (and its ledger postings, audit entries
 * and document sequences) in demo mode, or with the bare pre-configured
 * Branch 1 for a live deployment.
 */
function initialise(): void {
  if (useRestaurant.getState().branches.length > 0) return;
  if (!DEMO_MODE) {
    useRestaurant.setState(baseRestaurantData(), true);
    return;
  }
  const seed = buildRestaurantSeed();
  useRestaurant.setState(seed.data, true);
  if (!useLedger.getState().seededKeys.includes('restaurant-baseline')) seedLedgerOnce('restaurant-baseline', restaurantBaselineLedger());
  seedLedgerOnce('restaurant-current', seed.ledgerCurrent);
  seedAuditOnce('restaurant-seed', seed.auditEvents);
  for (const { prefix, year, seq } of seed.sequences) ensureDocSequence(prefix, seq, year);
}
initialise();

/** Current restaurant data outside React (store actions, print helpers, tests). */
export function getRestaurant(): RestaurantData {
  return useRestaurant.getState();
}

/** A freshly built copy of the demo data (does not touch the ledger, the audit trail or the sequences). */
export function seedRestaurantData(now: number = Date.now()): RestaurantData {
  return buildRestaurantSeed(now).data;
}

/**
 * Run a pure selector against the store and memoise the result, so selectors
 * that build new arrays never cause render loops:
 *
 * ```ts
 * const tables = useRestaurantQuery((data) => tableStates(data));
 * const tickets = useRestaurantQuery((data) => kdsTickets(data, 'kitchen', now), [now]);
 * ```
 *
 * The selector re-runs when the restaurant data or any value in `deps` changes.
 */
export function useRestaurantQuery<T>(selector: (data: RestaurantData) => T, deps: DependencyList = []): T {
  const data = useRestaurant();
  // The selector is expected to be an inline arrow: its inputs are the data and `deps`, not its identity.
  return useMemo(() => selector(data), [data, ...deps]);
}
