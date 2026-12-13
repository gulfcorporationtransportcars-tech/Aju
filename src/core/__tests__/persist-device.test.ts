/**
 * The persist layer with the device database open — the real `persist.ts`,
 * `deviceStore.ts`, ledger, audit and numbering modules over an in-memory
 * stand-in for IndexedDB and BroadcastChannel (jsdom has neither).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DeviceBackend } from '../lib/deviceBackend';

const db = vi.hoisted(() => {
  const data = new Map<string, string>();
  const transactions: Array<string[]> = [];
  const COLD = 'darwas:v1:archive:';
  const backend = {
    kind: 'fake',
    getAll: async () => Array.from(data).filter(([key]) => !key.startsWith(COLD)),
    getMany: async (keys: readonly string[]) => keys.map((key) => data.get(key) ?? null),
    putMany: async (entries: ReadonlyArray<readonly [string, string]>, alsoDelete: readonly string[] = []) => {
      transactions.push(entries.map(([key]) => key));
      for (const [key, value] of entries) data.set(key, value);
      for (const key of alsoDelete) data.delete(key);
    },
    deleteMany: async (keys: readonly string[]) => {
      for (const key of keys) data.delete(key);
    },
    clear: async () => data.clear(),
    getCold: async (key: string) => data.get(key) ?? null,
    putCold: async (key: string, value: string) => void data.set(key, value),
    listColdKeys: async (prefix: string) =>
      Array.from(data.keys())
        .filter((key) => key.startsWith(prefix))
        .sort(),
    close: () => {},
  };
  return { data, transactions, backend };
});

vi.mock('../lib/deviceBackend', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/deviceBackend')>()),
  openIndexedDbBackend: () => Promise.resolve(db.backend as DeviceBackend),
}));

/** Windows of one device: a message reaches every other channel of the same name. */
class FakeBroadcastChannel {
  static open = new Set<FakeBroadcastChannel>();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor(readonly name: string) {
    FakeBroadcastChannel.open.add(this);
  }
  postMessage(data: unknown): void {
    for (const other of FakeBroadcastChannel.open) {
      if (other !== this && other.name === this.name) queueMicrotask(() => other.onmessage?.({ data: structuredClone(data) }));
    }
  }
  close(): void {
    FakeBroadcastChannel.open.delete(this);
  }
}

const K = (name: string) => `darwas:v1:${name}`;
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

describe('persist layer on the device database', () => {
  let otherWindow: FakeBroadcastChannel;

  beforeAll(async () => {
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel);
    localStorage.clear();
    sessionStorage.clear();
    // What an earlier version left behind.
    localStorage.setItem(K('legacy'), JSON.stringify({ state: { kept: true }, version: 1 }));
    const { openDeviceStore } = await import('../lib/deviceStore');
    await openDeviceStore();
    otherWindow = new FakeBroadcastChannel('darwas:v1:device');
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('opens before any store exists, and has moved the legacy data', async () => {
    const { deviceBackendKind } = await import('../lib/deviceStore');
    expect(deviceBackendKind()).toBe('fake');
    expect(localStorage.getItem(K('legacy'))).toBeNull();
    expect(JSON.parse(db.data.get(K('legacy'))!)).toEqual({ state: { kept: true }, version: 1 });
    expect(window.__darwasDeviceStore?.backend).toBe('fake');
  });

  it('saves big stores to the database in one transaction per action, and the small ones to localStorage', async () => {
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const { defineLedgerCategories, postLedger, useLedger } = await import('../ledger');
    defineLedgerCategories('restaurant', { FOOD_SALES: { kind: 'revenue', en: 'Food sales', ar: 'مبيعات الأطعمة' } });
    const { audit } = await import('../audit');
    const { nextDocNumber } = await import('../numbering');
    const { storageProblem } = await import('../lib/persist');
    await flushDeviceStore();
    db.transactions.length = 0;

    // One business action: a number, a posting, an audit entry.
    const number = nextDocNumber('RC', { year: 2026 });
    postLedger({ sector: 'restaurant', category: 'FOOD_SALES', amount: 3000, vat: 150, ref: number, refType: 'pos_receipt' });
    audit({ action: 'payment', entity: 'pos_order', entityId: number, summary: { en: 'Paid', ar: 'سداد' } });

    // Synchronous for the app …
    expect(useLedger.getState().entries).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(K('numbering'))!).state.counters).toEqual({ 'RC-2026': 1 });
    // … and nothing big in localStorage.
    expect(localStorage.getItem(K('ledger'))).toBeNull();
    expect(localStorage.getItem(K('audit'))).toBeNull();

    await flushDeviceStore();
    expect(db.transactions).toEqual([[K('ledger'), K('audit')]]);
    expect(JSON.parse(db.data.get(K('ledger'))!).state.entries[0].ref).toBe(number);
    expect(JSON.parse(db.data.get(K('audit'))!).state.entries[0].entityId).toBe(number);
    expect(db.data.has(K('numbering'))).toBe(false);
    expect(window.__darwasDeviceStore?.get('ledger')).toBe(db.data.get(K('ledger')));
    expect(storageProblem()).toBeNull();
  });

  it('syncAcrossTabs rehydrates a database store when another window saved it', async () => {
    const { useLedger } = await import('../ledger');
    const saved = JSON.parse(db.data.get(K('ledger'))!) as { state: { entries: Array<{ id: string; amount: number }> }; version: number };
    saved.state.entries.push({ ...saved.state.entries[0]!, id: 'led_from_other_window', amount: 7777 });
    db.data.set(K('ledger'), JSON.stringify(saved));
    const writes = db.transactions.length;

    otherWindow.postMessage({ type: 'changed', keys: [K('ledger')] });
    await settle();

    expect(useLedger.getState().entries.map((e) => e.id)).toContain('led_from_other_window');
    expect(useLedger.getState().entries).toHaveLength(2);
    // Following another window is a read: nothing was written back.
    expect(db.transactions).toHaveLength(writes);
  });

  it('syncAcrossTabs still follows localStorage stores, and stops when asked', async () => {
    const { persistConfig, syncAcrossTabs } = await import('../lib/persist');
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const useBoard = create<{ tickets: string[] }>()(persist(() => ({ tickets: [] as string[] }), persistConfig('board')));
    const stop = syncAcrossTabs(useBoard);
    useBoard.setState({ tickets: ['T-1'] });
    await flushDeviceStore();

    db.data.set(K('board'), JSON.stringify({ state: { tickets: ['T-1', 'T-2'] }, version: 1 }));
    otherWindow.postMessage({ type: 'changed', keys: [K('board')] });
    await settle();
    expect(useBoard.getState().tickets).toEqual(['T-1', 'T-2']);

    stop();
    db.data.set(K('board'), JSON.stringify({ state: { tickets: ['T-1', 'T-2', 'T-3'] }, version: 1 }));
    otherWindow.postMessage({ type: 'changed', keys: [K('board')] });
    await settle();
    expect(useBoard.getState().tickets).toEqual(['T-1', 'T-2']);

    // A small store lives in localStorage and is followed through the storage event, as before.
    const { useNumbering, peekDocNumber } = await import('../numbering');
    const numbering = JSON.parse(localStorage.getItem(K('numbering'))!);
    numbering.state.counters['RC-2026'] = 41;
    localStorage.setItem(K('numbering'), JSON.stringify(numbering));
    window.dispatchEvent(new StorageEvent('storage', { key: K('numbering') }));
    expect(useNumbering.getState().counters['RC-2026']).toBe(41);
    expect(peekDocNumber('RC', { year: 2026 })).toBe('RC-2026-00042');
  });

  it('archives the audit trail into the database, not into memory or localStorage', async () => {
    const { auditArchiveSettled, listAuditArchives, seedAuditOnce, useAudit, verifyAuditHistory } = await import('../audit');
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const already = useAudit.getState().entries.length;
    seedAuditOnce(
      'volume',
      Array.from({ length: 4001 - already }, (_, i) => ({
        action: 'create' as const,
        entity: 'pos_order',
        entityId: `ORD-${i}`,
        summary: { en: `Order ${i}`, ar: `الطلب ${i}` },
        at: new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString(),
      })),
    );
    await auditArchiveSettled();
    await flushDeviceStore();

    expect(listAuditArchives()).toHaveLength(1);
    const segment = JSON.parse(db.data.get('darwas:v1:archive:audit-1')!) as { entries: unknown[]; count: number };
    expect(segment.entries).toHaveLength(800);
    expect(Object.keys(localStorage).some((key) => key.includes('archive'))).toBe(false);
    expect(window.__darwasDeviceStore?.keys().some((key) => key.includes('archive'))).toBe(false);
    expect(JSON.parse(db.data.get(K('audit'))!).state.entries).toHaveLength(3201);
    expect(await verifyAuditHistory()).toEqual({ valid: true, checked: 4001, segments: 1 });
  });

  it('resetDemoData wipes localStorage, the session and the database before it navigates', async () => {
    const { resetDemoData } = await import('../lib/persist');
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const { useLedger } = await import('../ledger');
    await flushDeviceStore();
    sessionStorage.setItem(K('session'), '{"userId":"usr_dh-0001"}');
    localStorage.setItem(K('last-session'), '{"userId":"usr_dh-0001"}');
    localStorage.setItem('not-ours', 'kept');
    expect(db.data.size).toBeGreaterThan(3);
    const heard: unknown[] = [];
    otherWindow.onmessage = (event) => heard.push(event.data);

    resetDemoData('#fresh');
    // localStorage and the session go at once; the page waits for the database before it leaves.
    expect(Object.keys(localStorage)).toEqual(['not-ours']);
    expect(sessionStorage.getItem(K('session'))).toBeNull();
    expect(window.location.hash).toBe('');
    await settle();
    expect(db.data.size).toBe(0);
    expect(window.location.hash).toBe('#fresh');
    expect(heard).toEqual([{ type: 'reset-start' }, { type: 'reset' }]);

    // Until the page is replaced, nothing the old page does is saved.
    useLedger.setState({ entries: [], seededKeys: ['late'] });
    await flushDeviceStore();
    await settle();
    expect(db.data.size).toBe(0);
    expect(localStorage.getItem(K('numbering'))).toBeNull();
    localStorage.clear();
  });
});
