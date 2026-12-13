/**
 * The real IndexedDB adapter (`openIndexedDbBackend`) and the device store
 * facade on top of it, against `fake-indexeddb` — an IndexedDB written to the
 * specification, in memory.
 *
 * The fake database is scoped to this file: every test gets its own
 * `IDBFactory` (passed to `openIndexedDbBackend`), `indexedDB` is never set on
 * the global object, and the one global the adapter needs (`IDBKeyRange`) is
 * stubbed for this file only and removed afterwards. Every other unit test
 * keeps running on the jsdom / `localStorage` fallback.
 *
 * No fake timers here: the fake database schedules its work on real
 * macrotasks.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  IDBDatabase as FakeIDBDatabase,
  IDBFactory as FakeIDBFactory,
  IDBKeyRange as FakeIDBKeyRange,
  IDBObjectStore as FakeIDBObjectStore,
} from 'fake-indexeddb';
import {
  COLD_PREFIX,
  DEVICE_DB_NAME,
  DEVICE_DB_STORE,
  openIndexedDbBackend,
  revisionKeyOf,
  type DeviceBackend,
} from '../lib/deviceBackend';
import { createDeviceStore, type DeviceChannel, type DeviceMessage, type DeviceStore, type DeviceStoreDeps } from '../lib/deviceStore';
import type { StorageProblem } from '../lib/storageHealth';

const K = (name: string) => `darwas:v1:${name}`;
const COLD = (name: string) => `${COLD_PREFIX}${name}`;
/** What a persisted Zustand store saves: `{"state":…,"version":n}`. */
const envelope = (state: unknown, version = 1) => JSON.stringify({ state, version });
const sorted = <T extends readonly [string, unknown]>(entries: T[]): T[] => [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/* ----------------------------- the fake device ---------------------------- */

/** A fresh, empty device (database server) for each test. */
let factory: IDBFactory;
const backends: DeviceBackend[] = [];
const stores: DeviceStore[] = [];

async function openBackend(): Promise<DeviceBackend> {
  const backend = await openIndexedDbBackend(factory);
  backends.push(backend);
  return backend;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Everything the database holds — warm, revision and cold keys — read with
 * plain IndexedDB calls, not through the adapter under test.
 */
async function onDisk(): Promise<Map<string, unknown>> {
  const db = await request(factory.open(DEVICE_DB_NAME));
  try {
    if (!db.objectStoreNames.contains(DEVICE_DB_STORE)) return new Map();
    const tx = db.transaction(DEVICE_DB_STORE, 'readonly');
    const store = tx.objectStore(DEVICE_DB_STORE);
    const [keys, values] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
    return new Map(keys.map((key, i) => [String(key), values[i]]));
  } finally {
    db.close();
  }
}

/** Counts the transactions the code under test starts, by mode. */
function countTransactions() {
  const spy = vi.spyOn(FakeIDBDatabase.prototype, 'transaction');
  const count = (mode: IDBTransactionMode) => spy.mock.calls.filter((call) => (call[1] ?? 'readonly') === mode).length;
  return { readwrite: () => count('readwrite'), readonly: () => count('readonly'), stop: () => spy.mockRestore() };
}

/**
 * What a browser does to the transactions of a page that goes away (it is
 * closed, or navigates elsewhere): one that the page has committed is
 * finished; one that still waits for the page — for a request's callback to
 * issue its next request, or to commit — is aborted, and with it every
 * transaction queued behind it. Record the transactions the code under test
 * starts, then call `goesAway()` in the same task.
 */
function pageLifetime() {
  const created: IDBTransaction[] = [];
  const transaction = FakeIDBDatabase.prototype.transaction;
  const spy = vi.spyOn(FakeIDBDatabase.prototype, 'transaction').mockImplementation(function (this: IDBDatabase, ...args: Parameters<IDBDatabase['transaction']>) {
    const tx = transaction.apply(this, args);
    created.push(tx);
    return tx;
  });
  return {
    created,
    goesAway() {
      spy.mockRestore();
      for (const tx of created) {
        try {
          tx.abort();
        } catch {
          /* committing (or finished): it lands */
        }
      }
    },
  };
}

/** The global `DOMException` before this file stubs it: jsdom's, from another realm — not `instanceof Error` here. */
const OtherRealmDOMException = globalThis.DOMException;

/**
 * A full disk. `async`: the database takes the request and then fails it, so
 * the transaction aborts with `QuotaExceededError` — what a browser does when
 * the origin is over its quota. `sync`: `put` throws at once. `realm: 'other'`
 * raises jsdom's `DOMException`, which is not an `Error` of this realm.
 */
const quota = { refuse: null as null | 'async' | 'sync', refused: 0, realm: 'this' as 'this' | 'other' };
const quotaError = () => new (quota.realm === 'other' ? OtherRealmDOMException : DOMException)('The quota has been exceeded.', 'QuotaExceededError');
let restoreQuota: (() => void) | null = null;

/** fake-indexeddb runs each write through its internal object store's `storeRecord`: make that refuse. */
async function installQuota(): Promise<void> {
  const probe = new FakeIDBFactory();
  const open = probe.open('quota-probe', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('s');
  const db = await request(open);
  const handle = db.transaction('s', 'readonly').objectStore('s') as unknown as { _rawObjectStore?: object };
  db.close();
  const internal = handle._rawObjectStore ? (Object.getPrototypeOf(handle._rawObjectStore) as { storeRecord?: (...args: unknown[]) => unknown }) : null;
  if (!internal || typeof internal.storeRecord !== 'function') {
    throw new Error('fake-indexeddb no longer has ObjectStore.prototype.storeRecord: update installQuota() to its new internals');
  }
  const storeRecord = internal.storeRecord;
  internal.storeRecord = function (this: unknown, ...args: unknown[]) {
    if (quota.refuse === 'async') {
      quota.refused += 1;
      throw quotaError();
    }
    return storeRecord.apply(this, args);
  };
  const put = FakeIDBObjectStore.prototype.put;
  FakeIDBObjectStore.prototype.put = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
    if (quota.refuse === 'sync') {
      quota.refused += 1;
      throw quotaError();
    }
    return put.call(this, value, key);
  };
  restoreQuota = () => {
    internal.storeRecord = storeRecord;
    FakeIDBObjectStore.prototype.put = put;
  };
}

/** A BroadcastChannel stand-in: a message reaches every other window in a later task, never the sender. */
function channelHub() {
  const ports = new Set<{ handler: ((message: DeviceMessage) => void) | null }>();
  return {
    connect(): DeviceChannel {
      const port: { handler: ((message: DeviceMessage) => void) | null } = { handler: null };
      ports.add(port);
      return {
        post: (message) => {
          for (const other of ports) if (other !== port) setTimeout(() => other.handler?.(structuredClone(message)), 0);
        },
        listen: (handler) => {
          port.handler = handler;
        },
        close: () => void ports.delete(port),
      };
    },
  };
}

let hub: ReturnType<typeof channelHub>;

/** A device store (one window) on the fake database, with the page events left out. */
function windowOn(id: string, overrides: Partial<DeviceStoreDeps> = {}) {
  let current: StorageProblem | null = null;
  const reports: Array<StorageProblem | null> = [];
  const reload = vi.fn();
  const store = createDeviceStore({
    local: () => localStorage,
    session: () => sessionStorage,
    openBackend: () => openIndexedDbBackend(factory),
    openChannel: () => hub.connect(),
    report: (problem) => {
      if (problem === current) return;
      current = problem;
      reports.push(problem);
    },
    problem: () => current,
    isHidden: () => false,
    onHide: () => () => {},
    onRestore: () => () => {},
    onUserAction: () => () => {},
    reload,
    // The test writes again to retry; no timer fires behind its back.
    retryMs: 60_000,
    windowId: () => id,
    ...overrides,
  });
  stores.push(store);
  return { store, reports, reload, problem: () => current };
}

/** Wait (on real time) until `condition` holds. */
async function until(condition: () => boolean, ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out after ${ms} ms`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/**
 * Node's own `DOMException`. jsdom's belongs to another realm, where
 * `new DOMException() instanceof Error` is false — unlike in a browser, where
 * the adapter relies on it to pass on the error's name (`QuotaExceededError`).
 */
function nodeDOMException(): typeof DOMException {
  try {
    structuredClone(() => undefined);
  } catch (error) {
    const ctor = (error as { constructor: typeof DOMException }).constructor;
    if (new ctor('probe', 'QuotaExceededError') instanceof Error) return ctor;
  }
  throw new Error('Could not find a DOMException that is an Error in this environment');
}

beforeAll(async () => {
  // The adapter builds its key ranges with the global `IDBKeyRange`; jsdom has none.
  vi.stubGlobal('IDBKeyRange', FakeIDBKeyRange);
  // Errors the fake database raises (and the full disk below) are Errors, as in a browser.
  vi.stubGlobal('DOMException', nodeDOMException());
  await installQuota();
});

afterAll(() => {
  restoreQuota?.();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  factory = new FakeIDBFactory();
  hub = channelHub();
  quota.refuse = null;
  quota.refused = 0;
  quota.realm = 'this';
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  for (const store of stores.splice(0)) store.dispose();
  for (const backend of backends.splice(0)) {
    try {
      backend.close();
    } catch {
      /* already closed */
    }
  }
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

/* --------------------------------- adapter -------------------------------- */

describe('openIndexedDbBackend (the IndexedDB adapter)', () => {
  it('creates database "darwas" with object store "kv" on first use, empty', async () => {
    const backend = await openBackend();
    expect(backend.kind).toBe('indexeddb');
    expect((await factory.databases()).map((db) => db.name)).toEqual([DEVICE_DB_NAME]);
    expect(await backend.getAll()).toEqual([]);
    expect(await onDisk()).toEqual(new Map());
  });

  it('adds the "kv" store to a database of that name that lacks it, and keeps working', async () => {
    // A database opened by a tool or a probe: version 1, no object store.
    (await request(factory.open(DEVICE_DB_NAME, 1))).close();
    const backend = await openBackend();
    await backend.putMany([[K('ledger'), 'L']]);
    expect(await backend.getAll()).toEqual([[K('ledger'), 'L']]);
    expect((await factory.databases()).find((db) => db.name === DEVICE_DB_NAME)?.version).toBe(2);
  });

  it('rejects when there is no IndexedDB (the facade then stays on localStorage)', async () => {
    // Nothing in this file puts a fake database on the global object.
    expect(typeof (globalThis as { indexedDB?: unknown }).indexedDB).toBe('undefined');
    await expect(openIndexedDbBackend()).rejects.toThrow(/not available/);
  });

  it('round-trips values through putMany and getAll, and getMany reads a snapshot', async () => {
    const backend = await openBackend();
    // Large and bilingual: a seeded store is hundreds of thousands of characters, in both scripts.
    const ledger = envelope({ entries: Array.from({ length: 4000 }, (_, i) => ({ id: `led_${i}`, memo_ar: 'قيد يومية', memo_en: 'Journal entry', amount: i * 125 })) });
    const audit = envelope({ entries: [{ seq: 1, summary_ar: 'تسجيل دخول', hash: 'a'.repeat(64) }] });
    expect(ledger.length).toBeGreaterThan(200_000);
    await backend.putMany([
      [K('ledger'), ledger],
      [K('audit'), audit],
      [revisionKeyOf(K('ledger')), '3:win:1700000000000'],
    ]);

    expect(sorted(await backend.getAll())).toEqual(
      sorted([
        [K('ledger'), ledger],
        [K('audit'), audit],
        [revisionKeyOf(K('ledger')), '3:win:1700000000000'],
      ]),
    );
    expect(await backend.getMany([K('audit'), K('missing'), K('ledger')])).toEqual([audit, null, ledger]);

    // A second connection (another window, the next page load) reads the same.
    const other = await openBackend();
    expect(sorted(await other.getAll())).toEqual(sorted(await backend.getAll()));
  });

  it('getAll leaves out cold keys but keeps warm keys on either side of the cold range', async () => {
    const backend = await openBackend();
    await backend.putMany([
      [K('archive'), 'a warm key named like the prefix'],
      [K('audit'), 'warm'],
      [K('zzz'), 'warm, after the cold range'],
    ]);
    await backend.putCold(COLD('audit-1'), 'cold');
    expect((await backend.getAll()).map(([key]) => key).sort()).toEqual([K('archive'), K('audit'), K('zzz')]);
  });

  it('writes everything given to putMany in ONE transaction: all of it lands, or none of it', async () => {
    const backend = await openBackend();
    const transactions = countTransactions();
    await backend.putMany([
      [K('restaurant'), 'R'],
      [K('ledger'), 'L'],
      [K('audit'), 'A'],
    ]);
    expect(transactions.readwrite()).toBe(1);

    // One bad write in the batch (a key IndexedDB refuses): the good ones before it do not land either.
    await expect(
      backend.putMany([
        [K('restaurant'), 'R2'],
        [undefined as unknown as string, 'no key'],
      ]),
    ).rejects.toThrow();
    expect(transactions.readwrite()).toBe(2);
    expect((await onDisk()).get(K('restaurant'))).toBe('R');
  });

  it('deletes the keys named in putMany’s second argument, in the same transaction', async () => {
    const backend = await openBackend();
    await backend.putMany([
      [K('a'), '1'],
      [K('b'), '1'],
      [K('c'), '1'],
    ]);
    const transactions = countTransactions();
    await backend.putMany([[K('a'), '2']], [K('b')]);
    expect(transactions.readwrite()).toBe(1);
    expect(sorted(await backend.getAll())).toEqual([
      [K('a'), '2'],
      [K('c'), '1'],
    ]);
  });

  it('writeMany keeps the later revision: an older write is left out and reported, a removal deletes', async () => {
    const backend = await openBackend();
    expect(await backend.writeMany([{ key: K('ledger'), value: 'v2', rev: '2:winA:200', parent: '1:winA:100' }])).toEqual([]);
    expect((await onDisk()).get(revisionKeyOf(K('ledger')))).toBe('2:winA:200 1:winA:100');

    // A slow window writes a value computed on revision 1: it must not put the older state back.
    expect(await backend.writeMany([{ key: K('ledger'), value: 'stale', rev: '2:aaa:150' }])).toEqual([[K('ledger'), '2:winA:200 1:winA:100']]);
    expect((await onDisk()).get(K('ledger'))).toBe('v2');

    // Later revisions land; all writes of a batch share one transaction.
    const transactions = countTransactions();
    expect(
      await backend.writeMany([
        { key: K('ledger'), value: 'v3', rev: '3:winB:300', parent: '2:winA:200' },
        { key: K('audit'), value: 'A1', rev: '1:winB:300', parent: null },
        { key: K('legacy'), value: 'no revision', rev: null },
      ]),
    ).toEqual([]);
    expect(transactions.readwrite()).toBe(1);
    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe('v3');
    expect(disk.get(revisionKeyOf(K('audit')))).toBe('1:winB:300 -');
    expect(disk.get(K('legacy'))).toBe('no revision');

    expect(await backend.writeMany([{ key: K('audit'), value: null, rev: '2:winB:400' }])).toEqual([]);
    expect((await onDisk()).has(K('audit'))).toBe(false);
  });

  it('deleteMany removes values together with their revision rows', async () => {
    const backend = await openBackend();
    await backend.writeMany([
      { key: K('a'), value: 'A', rev: '1:w:1' },
      { key: K('b'), value: 'B', rev: '1:w:1' },
    ]);
    await backend.deleteMany([K('a')]);
    expect([...(await onDisk()).keys()].sort()).toEqual([K('b'), revisionKeyOf(K('b'))].sort());
  });

  it('keeps cold keys apart: putCold, getCold, listColdKeys by prefix in key order', async () => {
    const backend = await openBackend();
    await backend.putCold(COLD('audit-2'), 'segment two');
    await backend.putCold(COLD('audit-1'), 'segment one');
    await backend.putCold(COLD('other-1'), 'something else');
    await backend.putMany([[K('audit'), 'live trail']]);

    expect(await backend.listColdKeys(COLD('audit-'))).toEqual([COLD('audit-1'), COLD('audit-2')]);
    expect(await backend.listColdKeys(COLD_PREFIX)).toEqual([COLD('audit-1'), COLD('audit-2'), COLD('other-1')]);
    expect(await backend.listColdKeys(COLD('none-'))).toEqual([]);
    expect(await backend.getCold(COLD('audit-1'))).toBe('segment one');
    expect(await backend.getCold(COLD('audit-9'))).toBeNull();
    expect(await backend.getAll()).toEqual([[K('audit'), 'live trail']]);

    await backend.putCold(COLD('audit-1'), 'segment one, rewritten');
    expect(await backend.getCold(COLD('audit-1'))).toBe('segment one, rewritten');
  });

  it('clear removes everything, warm and cold', async () => {
    const backend = await openBackend();
    await backend.writeMany([{ key: K('ledger'), value: 'L', rev: '1:w:1' }]);
    await backend.putCold(COLD('audit-1'), 'segment');
    await backend.clear();
    expect(await backend.getAll()).toEqual([]);
    expect(await backend.listColdKeys(COLD_PREFIX)).toEqual([]);
    expect(await onDisk()).toEqual(new Map());
  });

  it('after close every call rejects; reopening finds everything that was saved', async () => {
    const first = await openBackend();
    await first.writeMany([{ key: K('ledger'), value: 'L', rev: '4:w:1' }]);
    await first.putCold(COLD('audit-1'), 'segment');
    first.close();
    await expect(first.getAll()).rejects.toThrow(/closed/);
    await expect(first.putMany([[K('ledger'), 'lost']])).rejects.toThrow(/closed/);

    const second = await openBackend();
    expect(sorted(await second.getAll())).toEqual(
      sorted([
        [K('ledger'), 'L'],
        [revisionKeyOf(K('ledger')), '4:w:1'],
      ]),
    );
    expect(await second.getCold(COLD('audit-1'))).toBe('segment');
  });

  it('lets another window upgrade the database instead of blocking it, and then fails loudly', async () => {
    const backend = await openBackend();
    await backend.putMany([[K('ledger'), 'L']]);
    const upgrade = factory.open(DEVICE_DB_NAME, 5);
    const blocked = vi.fn();
    upgrade.onblocked = blocked;
    (await request(upgrade)).close();
    expect(blocked).not.toHaveBeenCalled();
    await expect(backend.getAll()).rejects.toThrow(/closed/);
    // A page of this build still opens the upgraded database.
    const again = await openBackend();
    expect(await again.getAll()).toEqual([[K('ledger'), 'L']]);
  });

  describe.each(['async', 'sync'] as const)('a write the device refuses (%s QuotaExceededError)', (mode) => {
    it('rejects with QuotaExceededError, lands nothing of the batch, and the next write succeeds', async () => {
      const backend = await openBackend();
      await backend.putMany([[K('ledger'), 'L1']]);

      quota.refuse = mode;
      await expect(backend.putMany([[K('ledger'), 'L2'], [K('audit'), 'A2']])).rejects.toMatchObject({ name: 'QuotaExceededError' });
      await expect(backend.writeMany([{ key: K('ledger'), value: 'L3', rev: '1:w:1' }])).rejects.toMatchObject({ name: 'QuotaExceededError' });
      await expect(backend.putCold(COLD('audit-1'), 'segment')).rejects.toMatchObject({ name: 'QuotaExceededError' });
      expect(quota.refused).toBeGreaterThanOrEqual(3);
      expect(await onDisk()).toEqual(new Map([[K('ledger'), 'L1']]));

      quota.refuse = null;
      await backend.putMany([[K('ledger'), 'L4']]);
      expect(await onDisk()).toEqual(new Map([[K('ledger'), 'L4']]));
    });
  });

  it('keeps the name of an error that is not an Error of this realm (a DOMException made by another DOM)', async () => {
    expect(new OtherRealmDOMException('probe', 'QuotaExceededError') instanceof Error).toBe(false);
    const backend = await openBackend();
    quota.realm = 'other';
    quota.refuse = 'sync';
    const refused = backend.writeMany([{ key: K('ledger'), value: 'L', rev: '1:w:1' }], { blind: true });
    await expect(refused).rejects.toBeInstanceOf(Error);
    await expect(refused).rejects.toMatchObject({ name: 'QuotaExceededError', message: 'The quota has been exceeded.' });
    await expect(backend.putCold(COLD('audit-1'), 'segment')).rejects.toMatchObject({ name: 'QuotaExceededError' });
  });

  it('writes blind: everything put and committed in the task of the call, the stored revisions not read', async () => {
    const backend = await openBackend();
    await backend.writeMany([{ key: K('ledger'), value: 'v3', rev: '3:winB:300' }]);
    const page = pageLifetime();
    const puts = vi.spyOn(FakeIDBObjectStore.prototype, 'put');
    const reads = vi.spyOn(FakeIDBObjectStore.prototype, 'get');
    const written = backend.writeMany(
      [
        { key: K('ledger'), value: 'v4', rev: '4:winA:400', parent: '3:winB:300' },
        { key: K('audit'), value: null, rev: '2:winA:400' },
      ],
      { blind: true },
    );
    // All of it issued before the call returned, and the transaction committed: the page may go now.
    expect(puts.mock.calls.map((call) => call[1])).toEqual([K('ledger'), revisionKeyOf(K('ledger')), revisionKeyOf(K('audit'))]);
    expect(reads).not.toHaveBeenCalled();
    page.goesAway();
    expect(await written).toEqual([]);
    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe('v4');
    expect(disk.get(revisionKeyOf(K('ledger')))).toBe('4:winA:400 3:winB:300');
    expect(disk.get(revisionKeyOf(K('audit')))).toBe('2:winA:400');
  });

  it('a guarded write needs the page for another task: one the page does not outlive lands nothing; it can be withdrawn', async () => {
    const backend = await openBackend();
    const page = pageLifetime();
    const lost = backend.writeMany([{ key: K('ledger'), value: 'v1', rev: '1:winA:100' }]);
    page.goesAway();
    await expect(lost).rejects.toThrow();
    expect(await onDisk()).toEqual(new Map());

    const controller = new AbortController();
    const withdrawn = backend.writeMany([{ key: K('ledger'), value: 'v1', rev: '1:winA:100' }], { signal: controller.signal });
    controller.abort();
    await expect(withdrawn).rejects.toMatchObject({ name: 'AbortError' });
    expect(await onDisk()).toEqual(new Map());
  });
});

/* ---------------------------- the facade on top ---------------------------- */

describe('createDeviceStore on IndexedDB', () => {
  it('opens on IndexedDB: big stores go to the database, settings / auth / numbering stay in localStorage', async () => {
    const { store } = windowOn('winA');
    await store.open();
    expect(store.backendKind()).toBe('indexeddb');

    const ledger = envelope({ entries: [{ id: 'led_1', amount: 1500 }] });
    store.storage.setItem(K('ledger'), ledger);
    for (const name of ['settings', 'auth', 'numbering']) store.storage.setItem(K(name), envelope({ name }));
    await store.flush();

    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(ledger);
    expect(String(disk.get(revisionKeyOf(K('ledger'))))).toMatch(/^1:winA:\d+/);
    for (const name of ['settings', 'auth', 'numbering']) {
      expect(disk.has(K(name))).toBe(false);
      expect(localStorage.getItem(K(name))).toBe(envelope({ name }));
    }
    expect(localStorage.getItem(K('ledger'))).toBeNull();
    expect(store.storage.getItem(K('ledger'))).toBe(ledger);
  });

  it('saves everything written in one tick in ONE transaction, last value per key; the next tick in another', async () => {
    const { store } = windowOn('winA');
    await store.open();
    const transactions = countTransactions();

    // One action: the order, its ledger postings and its audit entry — and the order written twice.
    store.storage.setItem(K('restaurant'), envelope({ orders: ['open'] }));
    store.storage.setItem(K('ledger'), envelope({ entries: ['sale'] }));
    store.storage.setItem(K('audit'), envelope({ entries: ['payment'] }));
    store.storage.setItem(K('restaurant'), envelope({ orders: ['paid'] }));
    await store.flush();
    expect(transactions.readwrite()).toBe(1);
    let disk = await onDisk();
    expect(disk.get(K('restaurant'))).toBe(envelope({ orders: ['paid'] }));
    expect(disk.get(K('ledger'))).toBe(envelope({ entries: ['sale'] }));
    expect(disk.get(K('audit'))).toBe(envelope({ entries: ['payment'] }));

    // Without calling flush: the write-behind timer saves it.
    store.storage.setItem(K('ledger'), envelope({ entries: ['sale', 'refund'] }));
    await until(() => transactions.readwrite() === 2);
    await store.flush();
    disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(envelope({ entries: ['sale', 'refund'] }));
    expect(transactions.readwrite()).toBe(2);
  });

  it('removeItem deletes the key from the database', async () => {
    const { store } = windowOn('winA');
    await store.open();
    store.storage.setItem(K('ui-rail'), envelope({ collapsed: true }));
    await store.flush();
    store.storage.removeItem(K('ui-rail'));
    await store.flush();
    expect((await onDisk()).has(K('ui-rail'))).toBe(false);
    expect(store.storage.getItem(K('ui-rail'))).toBeNull();
  });

  it('the next page load finds what was saved, and a persisted store hydrates from it synchronously', async () => {
    const first = windowOn('winA').store;
    await first.open();
    first.storage.setItem(K('e2e-counter'), envelope({ count: 41, label: 'عداد' }, 2));
    await first.flush();
    const rev = first.inspector.revision('e2e-counter');
    first.dispose();

    const next = windowOn('winB').store;
    await next.open();
    expect(next.storage.getItem(K('e2e-counter'))).toBe(envelope({ count: 41, label: 'عداد' }, 2));
    expect(next.inspector.revision('e2e-counter')).toBe(rev);

    const useCounter = create<{ count: number; label: string; bump: () => void }>()(
      persist((set) => ({ count: 0, label: '', bump: () => set((s) => ({ count: s.count + 1 })) }), {
        name: K('e2e-counter'),
        version: 2,
        storage: createJSONStorage(() => next.storage),
      }),
    );
    // Hydrated while the store was created — no await.
    expect(useCounter.getState().count).toBe(41);
    expect(useCounter.getState().label).toBe('عداد');
    useCounter.getState().bump();
    await next.flush();
    expect(JSON.parse(String((await onDisk()).get(K('e2e-counter')))).state.count).toBe(42);
  });

  it('moves stores left in localStorage by earlier versions into the database, intact, and cleans localStorage', async () => {
    const ledger = envelope({ entries: Array.from({ length: 50 }, (_, i) => ({ id: `led_${i}`, memo_ar: 'قيد' })), seededKeys: ['logistics-baseline'] }, 3);
    localStorage.setItem(K('ledger'), ledger);
    localStorage.setItem(K('settings'), envelope({ lang: 'ar' }));
    localStorage.setItem(K('auth-throttle'), '{"failures":1}'); // a module's own small key, not a saved store
    localStorage.setItem(COLD('audit-1'), 'an archived segment');

    const { store } = windowOn('winA');
    await store.open();
    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(ledger);
    expect(disk.get(COLD('audit-1'))).toBe('an archived segment');
    expect(localStorage.getItem(K('ledger'))).toBeNull();
    expect(localStorage.getItem(COLD('audit-1'))).toBeNull();
    expect(localStorage.getItem(K('settings'))).toBe(envelope({ lang: 'ar' }));
    expect(localStorage.getItem(K('auth-throttle'))).toBe('{"failures":1}');
    expect(store.storage.getItem(K('ledger'))).toBe(ledger);
  });

  it('keeps the database copy when a legacy localStorage copy of the same store is found', async () => {
    const backend = await openBackend();
    await backend.writeMany([{ key: K('ledger'), value: envelope({ entries: ['newer'] }), rev: '7:old:1' }]);
    backend.close();
    localStorage.setItem(K('ledger'), envelope({ entries: ['older'] }));

    const { store } = windowOn('winA');
    await store.open();
    expect(store.storage.getItem(K('ledger'))).toBe(envelope({ entries: ['newer'] }));
    expect((await onDisk()).get(K('ledger'))).toBe(envelope({ entries: ['newer'] }));
    expect(localStorage.getItem(K('ledger'))).toBeNull();
  });

  it('reports a refused write as "full", keeps it in memory, and saves it with the next good write', async () => {
    const { store, reports, problem } = windowOn('winA');
    await store.open();
    store.storage.setItem(K('ledger'), envelope({ entries: ['before'] }));
    await store.flush();

    quota.refuse = 'async';
    store.storage.setItem(K('ledger'), envelope({ entries: ['before', 'refused'] }));
    await store.flush();
    expect(quota.refused).toBeGreaterThan(0);
    expect(problem()).toBe('full');
    expect(store.storage.getItem(K('ledger'))).toBe(envelope({ entries: ['before', 'refused'] }));
    expect((await onDisk()).get(K('ledger'))).toBe(envelope({ entries: ['before'] }));

    // The disk has room again: the next write saves itself and the refused one, together.
    quota.refuse = null;
    const transactions = countTransactions();
    store.storage.setItem(K('audit'), envelope({ entries: ['after'] }));
    await store.flush();
    expect(problem()).toBeNull();
    expect(reports).toEqual(['full', null]);
    expect(transactions.readwrite()).toBe(1);
    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(envelope({ entries: ['before', 'refused'] }));
    expect(disk.get(K('audit'))).toBe(envelope({ entries: ['after'] }));
  });

  it('keeps cold keys in the database without loading them into memory', async () => {
    const { store } = windowOn('winA');
    await store.open();
    await store.putCold('audit-1', 'segment one');
    await store.putCold(COLD('audit-2'), 'segment two');
    expect((await onDisk()).get(COLD('audit-1'))).toBe('segment one');
    expect(await store.listColdKeys('audit-')).toEqual([COLD('audit-1'), COLD('audit-2')]);
    expect(await store.getCold('audit-2')).toBe('segment two');
    expect(store.inspector.keys()).not.toContain(COLD('audit-1'));

    store.dispose();
    const next = windowOn('winB').store;
    await next.open();
    expect(next.inspector.keys()).toEqual([]);
    expect(await next.getCold('audit-1')).toBe('segment one');
  });

  it('two windows on one database: a saved change reaches the other window and its listeners', async () => {
    const a = windowOn('winA').store;
    const b = windowOn('winB').store;
    await Promise.all([a.open(), b.open()]);
    const heard: string[] = [];
    b.subscribe((key) => heard.push(key));
    expect(b.storage.getItem(K('restaurant'))).toBeNull(); // B's café store has loaded the key

    // B does nothing — no read, no refresh (those would take A's write from the hand-over copy): the broadcast that
    // follows A's save brings the value, and B's listeners hear of it. (The inspector reads memory only.)
    a.storage.setItem(K('restaurant'), envelope({ orders: ['ORD-1'] }));
    await a.flush();
    await until(() => heard.includes(K('restaurant')));
    expect(b.inspector.get('restaurant')).toBe(envelope({ orders: ['ORD-1'] }));
    expect(b.inspector.revision('restaurant')).toBe(a.inspector.revision('restaurant'));

    // Before anything is saved or broadcast, B takes A's write from the hand-over copy, synchronously.
    heard.length = 0;
    a.storage.setItem(K('restaurant'), envelope({ orders: ['ORD-1', 'ORD-2'] }));
    await Promise.resolve(); // the end of A's tick; A's save has not even started
    expect(b.inspector.get('restaurant')).toBe(envelope({ orders: ['ORD-1'] }));
    expect(b.refresh(['restaurant'])).toBe(true);
    expect(heard).toEqual([K('restaurant')]);
    expect(b.inspector.get('restaurant')).toBe(envelope({ orders: ['ORD-1', 'ORD-2'] }));
    expect(b.inspector.revision('restaurant')).toBe(a.inspector.revision('restaurant'));
    await a.flush();
    await b.flush();
    expect((await onDisk()).get(K('restaurant'))).toBe(envelope({ orders: ['ORD-1', 'ORD-2'] }));
  });

  it('a write whose window went away before saving it is saved by the next window to start', async () => {
    const first = windowOn('winA').store;
    await first.open();
    first.storage.setItem(K('ledger'), envelope({ entries: ['opening balance'] }));
    await first.flush();

    // One action (a posting and its audit entry), then the page dies before its write-behind save runs.
    first.storage.setItem(K('ledger'), envelope({ entries: ['opening balance', 'sale'] }));
    first.storage.setItem(K('audit'), envelope({ entries: ['sale'] }));
    await Promise.resolve(); // the end of the tick
    first.dispose();
    let disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(envelope({ entries: ['opening balance'] }));
    expect(disk.has(K('audit'))).toBe(false);

    // The next window saves it while it opens — before any of its stores has asked for those keys.
    const next = windowOn('winB').store;
    await next.open();
    await next.flush();
    disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(envelope({ entries: ['opening balance', 'sale'] }));
    expect(disk.get(K('audit'))).toBe(envelope({ entries: ['sale'] }));
    expect(next.storage.getItem(K('ledger'))).toBe(envelope({ entries: ['opening balance', 'sale'] }));
  });

  it('starts saving in the same task when the page is hidden or unloaded, without waiting for the write-behind timer', async () => {
    let hide: () => void = () => {
      throw new Error('the device store did not ask to hear when the page is hidden');
    };
    const { store } = windowOn('winA', {
      onHide: (flush) => {
        hide = flush;
        return () => {};
      },
    });
    await store.open();
    const transactions = countTransactions();
    store.storage.setItem(K('ledger'), envelope({ entries: ['sale'] }));
    expect(transactions.readwrite()).toBe(0); // write-behind: nothing has started yet
    hide();
    expect(transactions.readwrite()).toBe(1); // the transaction exists before the page can go
    await store.flush();
    expect(transactions.readwrite()).toBe(1);
    expect((await onDisk()).get(K('ledger'))).toBe(envelope({ entries: ['sale'] }));
  });

  it('reset wipes the database (warm and cold) and localStorage, and restarts the other window', async () => {
    const a = windowOn('winA').store;
    const other = windowOn('winB');
    await Promise.all([a.open(), other.store.open()]);
    a.storage.setItem(K('ledger'), envelope({ entries: ['x'] }));
    a.storage.setItem(K('auth'), envelope({ users: ['owner'] }));
    await a.putCold('audit-1', 'segment');
    await a.flush();
    sessionStorage.setItem(K('session'), '{"userId":"usr_dh-0001"}');

    await new Promise<void>((done) => a.reset(done));
    expect(await onDisk()).toEqual(new Map());
    expect(Object.keys(localStorage).filter((key) => key.startsWith('darwas:'))).toEqual([]);
    expect(sessionStorage.getItem(K('session'))).toBeNull();
    await until(() => other.reload.mock.calls.length > 0);
  });

  it('falls back to localStorage when IndexedDB is missing, and keeps working', async () => {
    const { store } = windowOn('winA', { openBackend: () => openIndexedDbBackend() });
    await store.open();
    expect(store.backendKind()).toBe('localStorage');
    store.storage.setItem(K('ledger'), envelope({ entries: ['kept'] }));
    expect(localStorage.getItem(K('ledger'))).toBe(envelope({ entries: ['kept'] }));
    expect(Object.keys(localStorage).some((key) => key.startsWith('darwas:v1:rev:') || key.startsWith('darwas:v1:live:'))).toBe(false);
  });

  it('reports a full disk as "full" — without reconnecting — when the error comes from another realm', async () => {
    const opened = vi.fn(() => openIndexedDbBackend(factory));
    const { store, problem } = windowOn('winA', { openBackend: opened });
    await store.open();
    quota.realm = 'other';
    quota.refuse = 'sync';
    store.storage.setItem(K('ledger'), envelope({ entries: ['refused'] }));
    await store.flush();
    expect(problem()).toBe('full');
    // A broken connection would have been reopened; a full disk is not.
    expect(opened).toHaveBeenCalledTimes(1);
  });
});

/* ------------------------- a page that goes away -------------------------- */

describe('createDeviceStore on IndexedDB, when the page is hidden or goes away', () => {
  /** A window whose page events are fired by the test. */
  function hideableWindow(id: string, overrides: Partial<DeviceStoreDeps> = {}) {
    let hide: () => void = () => {
      throw new Error('the device store did not ask to hear when the page is hidden');
    };
    const win = windowOn(id, {
      onHide: (flush) => {
        hide = flush;
        return () => {};
      },
      ...overrides,
    });
    const conflicts: string[][] = [];
    win.store.onConflict((keys) => conflicts.push(keys));
    return { ...win, hide: () => hide(), conflicts };
  }

  it('commits what it has not saved in the task that hides the page: it is on disk though the page goes away right after', async () => {
    const { store, hide } = hideableWindow('winA');
    await store.open();
    const ledger = envelope({ entries: ['opening balance', 'sale'] });
    const audit = envelope({ entries: ['sale'] });
    const page = pageLifetime();
    // One action, then the page is closed in the same task.
    store.storage.setItem(K('ledger'), ledger);
    store.storage.setItem(K('audit'), audit);
    hide();
    page.goesAway();
    store.dispose();

    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(ledger);
    expect(disk.get(K('audit'))).toBe(audit);
    expect(String(disk.get(revisionKeyOf(K('ledger'))))).toMatch(/^1:winA:\d+ -$/);
    // One transaction, put and committed in that task.
    expect(page.created.length).toBe(1);
  });

  it('does so too when the write-behind save had started and was still waiting for its read', async () => {
    const { store, hide } = hideableWindow('winA');
    await store.open();
    const ledger = envelope({ entries: ['sale'] });
    const page = pageLifetime();
    store.storage.setItem(K('ledger'), ledger);
    // The write-behind save runs (a guarded transaction: it reads the stored revision first) — and in the same task
    // the page goes: navigated away in the task that wrote, the save's timer fired before the page was hidden.
    void store.flush();
    hide();
    page.goesAway();
    store.dispose();
    expect((await onDisk()).get(K('ledger'))).toBe(ledger);
  });

  it('without the hide, a save the page does not outlive is lost (what the hide is for)', async () => {
    const { store } = hideableWindow('winA');
    await store.open();
    const page = pageLifetime();
    store.storage.setItem(K('ledger'), envelope({ entries: ['sale'] }));
    void store.flush();
    page.goesAway();
    store.dispose();
    expect((await onDisk()).has(K('ledger'))).toBe(false);
  });

  it.each(['with', 'without'] as const)(
    'a stale window that hides does not write over a newer revision, and nothing of its action lands (%s the hand-over copy of the newer one)',
    async (copy) => {
      const current = windowOn('winB').store;
      // The stale window hears no broadcast: it only knows what localStorage tells it.
      const stale = hideableWindow('winA', { openChannel: () => channelHub().connect() });
      await Promise.all([current.open(), stale.store.open()]);
      stale.store.storage.setItem(K('ledger'), envelope({ entries: ['sale 1'] }));
      await stale.store.flush();
      // The other window takes it, posts on top of it and saves that.
      current.refresh(['ledger']);
      const newer = envelope({ entries: ['sale 1', 'sale 2'] });
      current.storage.setItem(K('ledger'), newer);
      await current.flush();
      if (copy === 'without') localStorage.removeItem('darwas:v1:live:ledger');

      // The stale window has not looked, and posts on what it still holds (one action: a posting and its audit entry).
      stale.store.storage.setItem(K('ledger'), envelope({ entries: ['sale 1', 'stale sale'] }));
      stale.store.storage.setItem(K('audit'), envelope({ entries: ['stale sale'] }));
      const page = pageLifetime();
      stale.hide();
      page.goesAway();
      // Lost, whole, and said so before the page went.
      expect(stale.conflicts).toEqual([[K('ledger'), K('audit')]]);
      expect(stale.store.storage.getItem(K('audit'))).toBeNull();
      stale.store.dispose();

      const disk = await onDisk();
      expect(disk.get(K('ledger'))).toBe(newer);
      expect(String(disk.get(revisionKeyOf(K('ledger'))))).toMatch(/^2:winB:/);
      expect(disk.has(K('audit'))).toBe(false);
    },
  );

  it('leaves a write that another window has already built on to that window, guarded, and the action is not saved in part', async () => {
    const a = hideableWindow('winA');
    // B saves only when the test says so: its timers never fire.
    const b = windowOn('winB', { defer: () => () => {} }).store;
    await Promise.all([a.store.open(), b.open()]);
    // A posts (a posting and its audit entry); B takes it and posts on top before A has saved anything …
    a.store.storage.setItem(K('ledger'), envelope({ entries: ['sale A'] }));
    a.store.storage.setItem(K('audit'), envelope({ entries: ['sale A'] }));
    await Promise.resolve(); // the end of A's tick
    expect(b.refresh(['ledger', 'audit'])).toBe(true);
    b.storage.setItem(K('ledger'), envelope({ entries: ['sale A', 'sale B'] }));
    // … and localStorage refuses B's hand-over copy, so A cannot see what B wrote, only that B is ahead.
    localStorage.removeItem('darwas:v1:live:ledger');

    const page = pageLifetime();
    a.hide();
    // Nothing blind: A's posting is part of what B holds; whether it is, only the database can tell A.
    page.goesAway();
    expect(page.created).toHaveLength(1);
    expect(a.conflicts).toEqual([]);
    a.store.dispose();
    expect(await onDisk()).toEqual(new Map());

    // B saves its posting with A's, and A's audit entry: the action is whole.
    await b.flush();
    const disk = await onDisk();
    expect(disk.get(K('ledger'))).toBe(envelope({ entries: ['sale A', 'sale B'] }));
    expect(disk.get(K('audit'))).toBe(envelope({ entries: ['sale A'] }));
  });
});
