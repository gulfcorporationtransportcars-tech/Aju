/**
 * The persist layer with the device database open — the real `persist.ts`,
 * `deviceStore.ts`, ledger, audit and numbering modules over an in-memory
 * stand-in for IndexedDB and BroadcastChannel (jsdom has neither).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DeviceBackend, DeviceWrite } from '../lib/deviceBackend';
import { encodeHandover, isNewerRevision } from '../lib/handover';

const db = vi.hoisted(() => {
  const data = new Map<string, string>();
  const transactions: Array<string[]> = [];
  const COLD = 'darwas:v1:archive:';
  /** Revisions by key, as the database keeps them beside the values. */
  const revisions = new Map<string, string>();
  const REV = 'darwas:v1:rev:';
  const backend = {
    kind: 'fake',
    getAll: async () => [
      ...Array.from(data).filter(([key]) => !key.startsWith(COLD)),
      ...Array.from(revisions).map(([key, rev]) => [`${REV}${key.slice('darwas:v1:'.length)}`, rev] as [string, string]),
    ],
    getMany: async (keys: readonly string[]) =>
      keys.map((key) => (key.startsWith(REV) ? (revisions.get(`darwas:v1:${key.slice(REV.length)}`) ?? null) : (data.get(key) ?? null))),
    putMany: async (entries: ReadonlyArray<readonly [string, string]>, alsoDelete: readonly string[] = []) => {
      transactions.push(entries.map(([key]) => key));
      for (const [key, value] of entries) data.set(key, value);
      for (const key of alsoDelete) data.delete(key);
    },
    writeMany: async (writes: readonly DeviceWrite[]) => {
      transactions.push(writes.map((write) => write.key));
      const skipped: Array<[string, string]> = [];
      for (const write of writes) {
        const stored = revisions.get(write.key);
        if (write.rev !== null && stored !== undefined && !newer(write.rev, stored)) {
          skipped.push([write.key, stored]);
          continue;
        }
        if (write.value === null) data.delete(write.key);
        else data.set(write.key, write.value);
        if (write.rev !== null) revisions.set(write.key, write.rev);
      }
      return skipped;
    },
    deleteMany: async (keys: readonly string[]) => {
      for (const key of keys) data.delete(key);
    },
    clear: async () => {
      data.clear();
      revisions.clear();
    },
    getCold: async (key: string) => data.get(key) ?? null,
    putCold: async (key: string, value: string) => void data.set(key, value),
    listColdKeys: async (prefix: string) =>
      Array.from(data.keys())
        .filter((key) => key.startsWith(prefix))
        .sort(),
    close: () => {},
  };
  /** Filled in below: a hoisted block cannot import. */
  let newer: (candidate: string, than: string) => boolean = () => true;
  return { data, revisions, transactions, backend, useRevisionOrder: (order: typeof newer) => void (newer = order) };
});
db.useRevisionOrder(isNewerRevision);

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

  /** What another window of the device does when it writes a store: stamp, hand-over copy, then save and announce. */
  const otherWindowWrites = (name: string, value: string) => {
    const n = Number((db.revisions.get(K(name)) ?? '0').split(':')[0]) + 1;
    const rev = `${n}:other:${Date.now()}`;
    localStorage.setItem(`darwas:v1:live:${name}`, encodeHandover([{ kind: 'full', rev, parent: db.revisions.get(K(name)) ?? null, value }]));
    localStorage.setItem(`darwas:v1:rev:${name}`, rev);
    localStorage.setItem('darwas:v1:tick:other', rev.split(':')[2]!); // its tick is over
    const parent = db.revisions.get(K(name)) ?? null;
    return {
      rev,
      /** … a few milliseconds later. The database leaves the write out if it already holds a later revision. */
      saveAndAnnounce: async () => {
        const skipped = await db.backend.writeMany([{ key: K(name), value, rev }]);
        db.transactions.pop();
        if (!skipped.length) {
          otherWindow.postMessage({ type: 'changed', keys: [K(name)], revs: { [K(name)]: rev }, values: { [K(name)]: value }, parents: { [K(name)]: parent } });
        }
      },
    };
  };

  it('syncAcrossTabs rehydrates a database store when another window saved it', async () => {
    const { useLedger } = await import('../ledger');
    const saved = JSON.parse(db.data.get(K('ledger'))!) as { state: { entries: Array<{ id: string; amount: number }> }; version: number };
    saved.state.entries.push({ ...saved.state.entries[0]!, id: 'led_from_other_window', amount: 7777 });
    const writes = db.transactions.length;

    await otherWindowWrites('ledger', JSON.stringify(saved)).saveAndAnnounce();
    await settle();

    expect(useLedger.getState().entries.map((e) => e.id)).toContain('led_from_other_window');
    expect(useLedger.getState().entries).toHaveLength(2);
    // Following another window is a read: nothing was written back.
    expect(db.transactions).toHaveLength(writes);
  });

  it('refreshFromOtherWindows brings the stores up to date before the change is even saved', async () => {
    const { refreshFromOtherWindows } = await import('../lib/persist');
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const { postLedger, useLedger } = await import('../ledger');
    const { audit, useAudit, verifyAuditChain } = await import('../audit');
    await flushDeviceStore();
    expect(refreshFromOtherWindows()).toBe(false);

    // Another window takes a payment: a posting and an audit entry, written but not yet saved or announced.
    const ledger = JSON.parse(db.data.get(K('ledger'))!) as { state: { entries: Array<Record<string, unknown>> }; version: number };
    ledger.state.entries.push({ ...ledger.state.entries[0]!, id: 'led_paid_in_other_window', seq: 99, amount: 4200 });
    const pendingLedger = otherWindowWrites('ledger', JSON.stringify(ledger));
    const before = useLedger.getState().entries.length;
    expect(useLedger.getState().entries.some((e) => e.id === 'led_paid_in_other_window')).toBe(false);

    // This window is about to act (the capture-phase listener calls this before any handler runs).
    expect(refreshFromOtherWindows()).toBe(true);
    expect(useLedger.getState().entries.map((e) => e.id)).toContain('led_paid_in_other_window');

    // Its own posting and audit entry land on top of the other window's, not instead of them.
    postLedger({ sector: 'restaurant', category: 'FOOD_SALES', amount: 1000, vat: 50, ref: 'RC-2', refType: 'pos_receipt' });
    audit({ action: 'payment', entity: 'pos_order', entityId: 'RC-2', summary: { en: 'Paid', ar: 'سداد' } });
    expect(useLedger.getState().entries).toHaveLength(before + 2);
    expect(verifyAuditChain().valid).toBe(true);

    await flushDeviceStore();
    await pendingLedger.saveAndAnnounce(); // the other window's older revision arrives late and changes nothing
    await settle();
    const savedIds = (JSON.parse(db.data.get(K('ledger'))!) as typeof ledger).state.entries.map((e) => e.id);
    expect(savedIds).toContain('led_paid_in_other_window');
    expect(savedIds).toHaveLength(before + 2);
    expect(useLedger.getState().entries).toHaveLength(before + 2);
    expect(refreshFromOtherWindows(['ledger', 'audit'])).toBe(false);
    expect(useAudit.getState().entries.at(-1)?.entityId).toBe('RC-2');
  });

  it('appends postings and audit entries on top of another window’s, also when no user action came first', async () => {
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const { subscribeWriteConflicts } = await import('../lib/persist');
    const { postLedger, reverseLedgerByRef, useLedger } = await import('../ledger');
    const { audit, useAudit, verifyAuditChain } = await import('../audit');
    await flushDeviceStore();
    const conflicts: string[][] = [];
    const unsubscribe = subscribeWriteConflicts((stores) => conflicts.push(stores));

    // Another window posts and audits; nothing is saved or announced yet, and this window sees no user action
    // (a timer, or the end of an `await`, is about to write).
    const ledger = JSON.parse(db.data.get(K('ledger'))!) as { state: { entries: Array<Record<string, unknown>> }; version: number };
    const last = ledger.state.entries.at(-1)!;
    ledger.state.entries.push({ ...last, id: 'led_timer_other_window', seq: Number(last.seq) + 1, ref: 'RC-OTHER', amount: 3100 });
    const theirLedger = otherWindowWrites('ledger', JSON.stringify(ledger));
    const trail = JSON.parse(db.data.get(K('audit'))!) as { state: { entries: Array<Record<string, unknown>> }; version: number };
    const { sha256 } = await import('../lib/sha256');
    // The entry the other window appended, chained exactly as `audit()` chains it.
    const head = trail.state.entries.at(-1)!;
    const body = {
      seq: Number(head.seq) + 1,
      at: new Date().toISOString(),
      actorId: 'RC-3002',
      actorName_en: 'Cashier',
      actorName_ar: 'أمين الصندوق',
      actorRole: 'cashier',
      workspace: 'restaurant',
      action: 'payment',
      entity: 'pos_order',
      entityId: 'RC-OTHER',
      summary_en: 'Paid elsewhere',
      summary_ar: 'سداد في نافذة أخرى',
      prevHash: String(head.hash),
    };
    const hash = sha256(JSON.stringify([body.prevHash, body.seq, body.at, body.actorId, body.actorRole, body.workspace, body.action, body.entity, body.entityId, body.summary_en, body.summary_ar, []]));
    trail.state.entries.push({ ...body, hash });
    const theirAudit = otherWindowWrites('audit', JSON.stringify(trail));
    await flushDeviceStore();
    expect(useAudit.getState().entries.some((e) => e.entityId === 'RC-OTHER')).toBe(false);

    // No refreshFromOtherWindows() here: the ledger and the audit trail catch up by themselves.
    postLedger({ sector: 'restaurant', category: 'FOOD_SALES', amount: 1500, vat: 75, ref: 'RC-TIMER', refType: 'pos_receipt' });
    audit({ action: 'payment', entity: 'pos_order', entityId: 'RC-TIMER', summary: { en: 'Paid', ar: 'سداد' } });
    expect(reverseLedgerByRef('RC-OTHER')).toBe(1); // the other window's posting is known here at once
    const ids = useLedger.getState().entries.map((e) => e.id);
    expect(ids).toContain('led_timer_other_window');
    expect(useAudit.getState().entries.slice(-2).map((e) => e.entityId)).toEqual(['RC-OTHER', 'RC-TIMER']);
    expect(verifyAuditChain().valid).toBe(true);

    await flushDeviceStore();
    await theirLedger.saveAndAnnounce(); // their older revisions arrive late and change nothing
    await theirAudit.saveAndAnnounce();
    await settle();
    await flushDeviceStore();
    expect(conflicts).toEqual([]);
    const saved = JSON.parse(db.data.get(K('ledger'))!) as typeof ledger;
    expect(saved.state.entries.map((e) => e.ref)).toEqual(expect.arrayContaining(['RC-OTHER', 'RC-TIMER']));
    const savedTrail = JSON.parse(db.data.get(K('audit'))!) as typeof trail;
    expect(savedTrail.state.entries.slice(-2).map((e) => e.entityId)).toEqual(['RC-OTHER', 'RC-TIMER']);
    expect(verifyAuditChain(savedTrail.state.entries as never, useAudit.getState().anchorHash).valid).toBe(true);
    unsubscribe();
  });

  it('takes a whole action back when another window changed the same store in the same instant, and says so', async () => {
    const { subscribeWriteConflicts } = await import('../lib/persist');
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const { postLedger, useLedger } = await import('../ledger');
    const { audit, useAudit, verifyAuditChain } = await import('../audit');
    await flushDeviceStore();
    const conflicts: string[][] = [];
    const unsubscribe = subscribeWriteConflicts((stores) => conflicts.push(stores));
    const ledgerBefore = useLedger.getState().entries.map((e) => e.id);
    const auditBefore = useAudit.getState().entries.length;

    // Another window posts to the ledger at the very moment this window takes a payment: neither saw the other.
    const theirs = JSON.parse(db.data.get(K('ledger'))!) as { state: { entries: Array<Record<string, unknown>> }; version: number };
    theirs.state.entries.push({ ...theirs.state.entries[0]!, id: 'led_same_instant_other_window', seq: 500, amount: 9000 });
    const base = db.revisions.get(K('ledger'))!;
    const sibling = `${Number(base.split(':')[0]) + 1}:zzzz:${Date.now()}`; // same count as this window's write; its id orders later

    postLedger({ sector: 'restaurant', category: 'FOOD_SALES', amount: 5000, vat: 250, ref: 'RC-CLASH', refType: 'pos_receipt' });
    audit({ action: 'payment', entity: 'pos_order', entityId: 'RC-CLASH', summary: { en: 'Paid', ar: 'سداد' } });
    expect(useAudit.getState().entries).toHaveLength(auditBefore + 1);

    await db.backend.writeMany([{ key: K('ledger'), value: JSON.stringify(theirs), rev: sibling, parent: base }]);
    db.transactions.pop();
    otherWindow.postMessage({ type: 'changed', keys: [K('ledger')], revs: { [K('ledger')]: sibling }, values: { [K('ledger')]: JSON.stringify(theirs) }, parents: { [K('ledger')]: base } });
    await settle();
    await flushDeviceStore();
    await settle();

    // The other window's posting stands. This window's payment is gone whole: no posting, and no audit entry either.
    expect(useLedger.getState().entries.map((e) => e.id)).toEqual([...ledgerBefore, 'led_same_instant_other_window']);
    expect(useAudit.getState().entries).toHaveLength(auditBefore);
    expect(verifyAuditChain().valid).toBe(true);
    expect(conflicts).toEqual([['ledger', 'audit']]);
    const saved = JSON.parse(db.data.get(K('ledger'))!) as typeof theirs;
    expect(saved.state.entries.some((e) => e.ref === 'RC-CLASH')).toBe(false);
    expect(JSON.parse(db.data.get(K('audit'))!).state.entries.some((e: { entityId?: string }) => e.entityId === 'RC-CLASH')).toBe(false);
    unsubscribe();
  });

  it('syncAcrossTabs still follows localStorage stores, and stops when asked', async () => {
    const { persistConfig, syncAcrossTabs } = await import('../lib/persist');
    const { flushDeviceStore } = await import('../lib/deviceStore');
    const useBoard = create<{ tickets: string[] }>()(persist(() => ({ tickets: [] as string[] }), persistConfig('board')));
    const stop = syncAcrossTabs(useBoard);
    useBoard.setState({ tickets: ['T-1'] });
    await flushDeviceStore();

    await otherWindowWrites('board', JSON.stringify({ state: { tickets: ['T-1', 'T-2'] }, version: 1 })).saveAndAnnounce();
    await settle();
    expect(useBoard.getState().tickets).toEqual(['T-1', 'T-2']);

    stop();
    await otherWindowWrites('board', JSON.stringify({ state: { tickets: ['T-1', 'T-2', 'T-3'] }, version: 1 })).saveAndAnnounce();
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
    // localStorage and the session go at once (a marker says the database is still to be wiped); the page waits
    // for the database before it leaves.
    expect(Object.keys(localStorage).sort()).toEqual(['darwas:v1:reset-pending', 'not-ours']);
    expect(sessionStorage.getItem(K('session'))).toBeNull();
    expect(window.location.hash).toBe('');
    await settle();
    expect(db.data.size).toBe(0);
    expect(db.revisions.size).toBe(0);
    expect(Object.keys(localStorage)).toEqual(['not-ours']);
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
