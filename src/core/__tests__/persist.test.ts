import { afterEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { deviceBackendKind, getCold, listColdKeys, openDeviceStore, putCold } from '../lib/deviceStore';
import {
  persistConfig,
  refreshFromOtherWindows,
  resetDemoData,
  STORAGE_PREFIX,
  storageProblem,
  subscribeStorageProblem,
  subscribeWriteConflicts,
  syncAcrossTabs,
} from '../lib/persist';

describe('persist — storage that refuses writes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps the in-memory state, reports the problem, and clears it once writes succeed again', () => {
    const useCounter = create<{ count: number; bump: () => void }>()(
      persist((set) => ({ count: 0, bump: () => set((s) => ({ count: s.count + 1 })) }), persistConfig('persist-test')),
    );
    const key = `${STORAGE_PREFIX}persist-test`;
    const seen: (string | null)[] = [];
    const unsubscribe = subscribeStorageProblem(() => seen.push(storageProblem()));

    useCounter.getState().bump();
    expect(JSON.parse(localStorage.getItem(key)!).state.count).toBe(1);
    expect(storageProblem()).toBeNull();

    const original = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === key) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      original.call(this, k, v);
    });
    expect(() => useCounter.getState().bump()).not.toThrow();
    expect(useCounter.getState().count).toBe(2);
    expect(JSON.parse(localStorage.getItem(key)!).state.count).toBe(1);
    expect(storageProblem()).toBe('full');

    spy.mockRestore();
    useCounter.getState().bump();
    expect(JSON.parse(localStorage.getItem(key)!).state.count).toBe(3);
    expect(storageProblem()).toBeNull();
    expect(seen).toEqual(['full', null]);
    unsubscribe();
  });
});

describe('persist — a browser without the device database (jsdom has no IndexedDB)', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = '';
  });

  it('opens without complaint and stays on localStorage, exactly as before', async () => {
    await expect(openDeviceStore()).resolves.toBeUndefined();
    expect(deviceBackendKind()).toBe('localStorage');

    const useTrips = create<{ trips: string[] }>()(persist(() => ({ trips: [] as string[] }), persistConfig('fallback-trips')));
    useTrips.setState({ trips: ['WB-1'] });
    // Written synchronously, under the same key and in the same shape as always.
    expect(localStorage.getItem(`${STORAGE_PREFIX}fallback-trips`)).toBe('{"state":{"trips":["WB-1"]},"version":1}');

    // Another window saved the store: the storage event rehydrates it.
    const stop = syncAcrossTabs(useTrips);
    localStorage.setItem(`${STORAGE_PREFIX}fallback-trips`, '{"state":{"trips":["WB-1","WB-2"]},"version":1}');
    window.dispatchEvent(new StorageEvent('storage', { key: `${STORAGE_PREFIX}fallback-trips` }));
    expect(useTrips.getState().trips).toEqual(['WB-1', 'WB-2']);
    stop();
    localStorage.setItem(`${STORAGE_PREFIX}fallback-trips`, '{"state":{"trips":[]},"version":1}');
    window.dispatchEvent(new StorageEvent('storage', { key: `${STORAGE_PREFIX}fallback-trips` }));
    expect(useTrips.getState().trips).toEqual(['WB-1', 'WB-2']);
    expect(window.__darwasDeviceStore?.backend).toBe('localStorage');
    expect(window.__darwasDeviceStore?.get('fallback-trips')).toBe('{"state":{"trips":[]},"version":1}');
  });

  it('a store whose saved state is gone goes back to its initial state, without writing it', async () => {
    await openDeviceStore();
    const key = `${STORAGE_PREFIX}fallback-invoices`;
    const useInvoices = create<{ invoices: string[]; branch: string }>()(
      persist(() => ({ invoices: [] as string[], branch: 'HQ' }), persistConfig('fallback-invoices')),
    );
    const stop = syncAcrossTabs(useInvoices);
    // The first invoice creates the store; then that action is taken back (the store is saved as nothing again).
    useInvoices.setState({ invoices: ['SINV-1'] });
    expect(localStorage.getItem(key)).not.toBeNull();
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key }));
    // Not what the window still had in memory: that would be saved again with the next change.
    expect(useInvoices.getState().invoices).toEqual([]);
    expect(useInvoices.getState().branch).toBe('HQ');
    expect(localStorage.getItem(key)).toBeNull();
    // Stored state is laid over the state in memory as before.
    localStorage.setItem(key, '{"state":{"invoices":["SINV-2"]},"version":1}');
    window.dispatchEvent(new StorageEvent('storage', { key }));
    expect(useInvoices.getState()).toMatchObject({ invoices: ['SINV-2'], branch: 'HQ' });
    stop();
  });

  it('refreshFromOtherWindows takes what another window saved before the storage event arrives', async () => {
    const key = `${STORAGE_PREFIX}fallback-orders`;
    const useOrders = create<{ orders: string[] }>()(persist(() => ({ orders: [] as string[] }), persistConfig('fallback-orders')));
    const stop = syncAcrossTabs(useOrders);
    useOrders.setState({ orders: ['ORD-1'] });
    refreshFromOtherWindows(); // the tests before this one emptied localStorage behind the stores they made
    // Nothing new: the look before a user action costs a comparison and changes nothing.
    expect(refreshFromOtherWindows()).toBe(false);

    // Another window pays the order. Its storage event has not been delivered to this window yet.
    localStorage.setItem(key, '{"state":{"orders":["ORD-1 paid"]},"version":1}');
    expect(useOrders.getState().orders).toEqual(['ORD-1']);
    expect(refreshFromOtherWindows(['some-other-store'])).toBe(false);
    expect(refreshFromOtherWindows(['fallback-orders'])).toBe(true);
    expect(useOrders.getState().orders).toEqual(['ORD-1 paid']);
    expect(refreshFromOtherWindows()).toBe(false);

    // The window's next action lands on top of the other window's change, not instead of it.
    useOrders.setState((state) => ({ orders: [...state.orders, 'ORD-2'] }));
    expect(JSON.parse(localStorage.getItem(key)!).state.orders).toEqual(['ORD-1 paid', 'ORD-2']);
    // The fallback writes nothing but the stores themselves.
    expect(Object.keys(localStorage).filter((k) => /^darwas:v1:(rev|live|tick):/.test(k))).toEqual([]);
    // Nothing to report on localStorage, where every window reads the same copy; subscribing is harmless.
    const conflicts: string[][] = [];
    const unsubscribe = subscribeWriteConflicts((stores) => conflicts.push(stores));
    useOrders.setState({ orders: [] });
    expect(conflicts).toEqual([]);
    unsubscribe();
    stop();
  });

  it('keeps cold keys in localStorage', async () => {
    await putCold('audit-1', 'segment');
    expect(localStorage.getItem('darwas:v1:archive:audit-1')).toBe('segment');
    expect(await getCold('audit-1')).toBe('segment');
    expect(await listColdKeys('audit-')).toEqual(['darwas:v1:archive:audit-1']);
  });

  it('resetDemoData wipes every platform key and navigates at once', async () => {
    localStorage.setItem(`${STORAGE_PREFIX}ledger`, '{"state":{},"version":1}');
    localStorage.setItem(`${STORAGE_PREFIX}auth`, '{"state":{},"version":1}');
    localStorage.setItem('darwas:v0:older', 'x');
    localStorage.setItem('someone-else', 'kept');
    sessionStorage.setItem(`${STORAGE_PREFIX}session`, '{"userId":"usr_dh-0001"}');
    await putCold('audit-1', 'segment');

    resetDemoData('#fresh');
    // Synchronous, as it always was.
    expect(Object.keys(localStorage)).toEqual(['someone-else']);
    expect(sessionStorage.getItem(`${STORAGE_PREFIX}session`)).toBeNull();
    expect(window.location.hash).toBe('#fresh');
  });
});

