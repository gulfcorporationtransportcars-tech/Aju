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
import { registerBranchLookup, type Branch } from '@/core/company';
import { DEMO_MODE } from '@/core/auth/seed';
import { seedLedgerOnce, useLedger } from '@/core/ledger';
import { initialWhenNothingStored, persistConfig, refreshFromOtherWindows as refreshStoresFromOtherWindows, syncAcrossTabs } from '@/core/lib/persist';
import { ensureDocSequence, useNumbering } from '@/core/numbering';
import { buildSeedHistory } from './history';
import { BRANCH1_ID, buildRestaurantSeed, emptyRestaurantData, liveRestaurantData, restaurantBaselineLedger } from './seed';
import type { BranchConfig, PersistedRestaurantData, RestaurantData } from './types';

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
    merge: initialWhenNothingStored(hydrate),
  }),
);

// A ticket sent from the POS window appears on the kitchen display window without a reload.
syncAcrossTabs(useRestaurant);

/**
 * A branch opened on the Branches screen is not in the company profile: every document printed with its id
 * (receipt, bill, Z-report, drop slip, goods receipt) carries its own name, address and municipal licence.
 */
export function branchOnPaper(branch: BranchConfig): Branch {
  return {
    id: branch.id,
    name_ar: branch.name_ar,
    name_en: branch.name_en,
    place_ar: branch.address_ar,
    place_en: branch.address_en,
    address_ar: branch.address_ar,
    address_en: branch.address_en,
    ...(branch.licenseNo ? { license: branch.licenseNo } : {}),
    ...(branch.activityCode ? { activityCode: branch.activityCode } : {}),
  };
}
registerBranchLookup((id) => {
  const branch = useRestaurant.getState().branches.find((candidate) => candidate.id === id);
  return branch ? branchOnPaper(branch) : undefined;
});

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
 * Sequences only the café issues. A counter for one of them in the shared numbering store (which always lives
 * in `localStorage`) proves the café has already run on this device, even when its store reads back empty.
 */
const CAFE_SEQUENCE_KEY = /^(ORD|RC|SHF)-\d{4}$/;

/**
 * Whether the café has run on this device before: its document sequences or its seeded ledger postings are
 * there. When the café store then reads back empty, its data was not read from the device (the device
 * database did not open in time and the storage layer fell back to an empty `localStorage`): a fresh demo seed
 * would hide the real day and take payments that the next load throws away.
 */
function deviceHasCafeHistory(): boolean {
  const counters = useNumbering.getState().counters;
  if (Object.entries(counters).some(([key, seq]) => seq > 0 && CAFE_SEQUENCE_KEY.test(key))) return true;
  return useLedger.getState().seededKeys.some((key) => key.startsWith('restaurant-'));
}

let dataUnavailable = false;

/**
 * True when the café's saved data could not be read on this load. Every action then refuses with
 * `data_unavailable` and the workspace shows a "reload" notice instead of its screens, so nothing is sold
 * against an empty or re-seeded store.
 */
export function restaurantDataUnavailable(): boolean {
  return dataUnavailable;
}

/** Test hook: mark the café data as (un)available. */
export function setRestaurantDataUnavailableForTests(value: boolean): void {
  dataUnavailable = value;
}

/**
 * The document sequences in the shared numbering store (kept in `localStorage`) are raised to the highest
 * number the stored documents (kept in the device database) already carry, so a cleared `localStorage` never
 * re-issues a number.
 */
function assertDocSequences(data: RestaurantData): void {
  const highest = new Map<string, { prefix: string; year: number; seq: number }>();
  const consider = (number: string | undefined) => {
    const match = number ? /^(ORD|RC|SHF|RST|WST|EXP)-(\d{4})-(\d+)$/.exec(number) : null;
    if (!match) return;
    const key = `${match[1]}-${match[2]}`;
    const seq = Number(match[3]);
    if ((highest.get(key)?.seq ?? 0) < seq) highest.set(key, { prefix: match[1]!, year: Number(match[2]), seq });
  };
  for (const order of data.orders) {
    consider(order.number);
    consider(order.receiptNo);
  }
  for (const shift of data.shifts) consider(shift.number);
  for (const restock of data.restocks) consider(restock.number);
  for (const wastage of data.wastage) consider(wastage.number);
  for (const { prefix, year, seq } of highest.values()) ensureDocSequence(prefix, seq, year);
}

/**
 * First load on this device: nothing was restored from storage, so set the
 * store up — with the demo environment (and its ledger postings, audit entries
 * and document sequences) in demo mode, or with Branch 1 (floor plan and
 * delivery channels) and an empty menu for a live deployment.
 *
 * A device the café has already run on is never seeded again: an empty store there means its data could not
 * be read on this load (see {@link restaurantDataUnavailable}).
 */
function initialise(): void {
  if (useRestaurant.getState().branches.length > 0) {
    assertDocSequences(useRestaurant.getState());
    return;
  }
  if (deviceHasCafeHistory()) {
    dataUnavailable = true;
    console.error('[restaurant] the café data saved on this device could not be read; nothing is seeded and actions are refused until a reload');
    return;
  }
  if (!DEMO_MODE) {
    useRestaurant.setState(liveRestaurantData(), true);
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
