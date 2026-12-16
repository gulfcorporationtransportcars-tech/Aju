/**
 * The logistics store: one persisted Zustand store holding every logistics
 * record.
 *
 * First run on a device (demo mode): the store seeds itself with the demo data,
 * seeds the group ledger (23-month baseline + the current month derived from
 * the seeded documents) and the audit trail, and SAVES the seeded state straight
 * away — so the documents, the ledger postings that reference them and the
 * document sequences stay one consistent snapshot from then on. Later runs
 * restore the saved state and never seed again. A live deployment (a production
 * office server) starts with no records at all.
 *
 * The store holds data only. All writes go through the action functions in
 * `store.ts` (`createTrip`, `dispatchTrip`, `recordPod`, `createInvoiceFromTrips` …),
 * which validate, update the state, post to the ledger and write the audit entry.
 */
import { useMemo, type DependencyList } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { seedAuditOnce } from '@/core/audit';
import { DEMO_MODE } from '@/core/auth/seed';
import { seedLedgerOnce, useLedger } from '@/core/ledger';
import { persistConfig, syncAcrossTabs } from '@/core/lib/persist';
import { ensureDocSequence } from '@/core/numbering';
import { buildLogisticsSeed, logisticsBaselineLedger, logisticsCurrentMonthLedger } from './seed';
import { documentSequences } from './selectors/integrity';
import type { LogisticsData } from './types';

const PERSIST = persistConfig<LogisticsData>('logistics', { version: 1 });
const DATA_KEYS = ['clients', 'vehicles', 'drivers', 'trips', 'fuelLogs', 'maintenanceJobs', 'contracts', 'invoices'] as const;

/** The state already saved on this device (same version, complete shape), or `null` on a first run. */
function savedState(): LogisticsData | null {
  try {
    const stored = PERSIST.storage?.getItem(PERSIST.name);
    if (!stored || typeof (stored as PromiseLike<unknown>).then === 'function') return null;
    const { state, version } = stored as { state?: Partial<LogisticsData>; version?: number };
    if (version !== PERSIST.version || !state || !DATA_KEYS.every((key) => Array.isArray(state[key]))) return null;
    return state as LogisticsData;
  } catch {
    return null;
  }
}

const saved = savedState();
// Only a first run of the demo builds the demo data; a returning device starts from what it saved, a live one empty.
const seed = saved || !DEMO_MODE ? null : buildLogisticsSeed();

/**
 * Reactive logistics data. Select a slice (`useLogistics((s) => s.trips)`) or
 * derive values with `useLogisticsQuery`.
 */
export const useLogistics = create<LogisticsData>()(persist((): LogisticsData => saved ?? seed?.data ?? emptyLogisticsData(), PERSIST));

// Keep the dispatcher's board, the public tracking page and other windows on this device in step.
syncAcrossTabs(useLogistics);

// Seed the group ledger once per device. The current month is derived from the documents the store actually
// holds, so the ledger and the sector's documents agree whichever of the two was created first.
const ledgerKeys = useLedger.getState().seededKeys;
if (DEMO_MODE && !ledgerKeys.includes('logistics-baseline')) seedLedgerOnce('logistics-baseline', logisticsBaselineLedger());
if (DEMO_MODE && !ledgerKeys.includes('logistics-current')) seedLedgerOnce('logistics-current', logisticsCurrentMonthLedger(useLogistics.getState()));

if (seed) {
  seedAuditOnce('logistics-seed', seed.auditEvents);
  try {
    // Zustand only writes on a change; save the seeded state now so a later visit restores exactly these documents
    // (the ledger seeded above refers to them by number) instead of building a different seed.
    useLogistics.setState(seed.data, true);
  } catch {
    /* storage full or unavailable: the session still works from memory */
  }
}

// New documents continue after the highest number on record, for a fresh seed and a restored state alike.
for (const { prefix, year, seq } of documentSequences(useLogistics.getState())) ensureDocSequence(prefix, seq, year);

/** Current logistics data outside React (store actions, print helpers, tests). */
export function getLogistics(): LogisticsData {
  return useLogistics.getState();
}

/** A state with no records — `useLogistics.setState(emptyLogisticsData(), true)` resets the store in tests. */
export function emptyLogisticsData(): LogisticsData {
  return { clients: [], vehicles: [], drivers: [], trips: [], fuelLogs: [], maintenanceJobs: [], contracts: [], invoices: [] };
}

/** A freshly built copy of the demo data (does not touch the ledger, the audit trail or the sequences). */
export function seedLogisticsData(now: number = Date.now()): LogisticsData {
  return buildLogisticsSeed(now).data;
}

/**
 * Run a pure selector against the store and memoise the result, so selectors
 * that build new arrays never cause render loops:
 *
 * ```ts
 * const board = useLogisticsQuery((data) => tripsByStatus(data));
 * const delayed = useLogisticsQuery((data) => delayedTrips(data, now), [now]);
 * ```
 *
 * The selector re-runs when the logistics data or any value in `deps` changes.
 */
export function useLogisticsQuery<T>(selector: (data: LogisticsData) => T, deps: DependencyList = []): T {
  const data = useLogistics();
  // The selector is expected to be an inline arrow: its inputs are the data and `deps`, not its identity.
  return useMemo(() => selector(data), [data, ...deps]);
}
