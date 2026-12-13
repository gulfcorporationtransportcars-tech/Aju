import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  COLD_PREFIX,
  createDeviceStore,
  LOCAL_ONLY_KEYS,
  type DeviceBackend,
  type DeviceChannel,
  type DeviceMessage,
  type DeviceStore,
  type DeviceStoreDeps,
} from '../lib/deviceStore';
import { formatRevisionRow, REVISION_PREFIX, revisionKeyOf } from '../lib/deviceBackend';
import { decodeHandover, isNewerRevision, parseRevision } from '../lib/handover';
import type { StorageProblem } from '../lib/storageHealth';

const K = (name: string) => `darwas:v1:${name}`;
/** localStorage: the revision stamp and the hand-over copy of a database key, and the unfinished-reset marker. */
const REV = (name: string) => `darwas:v1:rev:${name}`;
const LIVE = (name: string) => `darwas:v1:live:${name}`;
const RESET_MARKER = 'darwas:v1:reset-pending';
/** localStorage: up to which of its writes a window's ticks are finished. */
const TICK = (window: string) => `darwas:v1:tick:${window}`;
const isBookkeeping = (key: string) => key.startsWith('darwas:v1:rev:') || key.startsWith('darwas:v1:live:') || key.startsWith('darwas:v1:tick:');
/** What localStorage holds apart from the device store's own bookkeeping. */
const localKeys = () => Object.keys(localStorage).filter((key) => !isBookkeeping(key));

/* ------------------------------ test doubles ------------------------------ */

interface FakeTransaction {
  put: Record<string, string>;
  deleted: string[];
}

/** An in-memory database that records every write transaction and can be made to stall or refuse. */
function fakeBackend() {
  /** Values by key (cold keys included); revisions are kept apart so tests can look at the values alone. */
  const data = new Map<string, string>();
  const revisions = new Map<string, string>();
  /** What each revision was written on top of, where its writer said. */
  const parents = new Map<string, string | null>();
  const row = (key: string): string | null => (revisions.has(key) ? formatRevisionRow(revisions.get(key)!, parents.get(key)) : null);
  const transactions: FakeTransaction[] = [];
  /** How each write transaction went about it, in the order of `transactions` (`putMany` counts as blind). */
  const modes: Array<'guarded' | 'blind'> = [];
  const control = {
    failWrites: false,
    holdWrites: null as Promise<void> | null,
    holdReads: null as Promise<void> | null,
    reads: 0,
    closed: false,
    cleared: 0,
  };
  const quota = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  const api: DeviceBackend = {
    kind: 'fake',
    getAll: async () => [
      ...Array.from(data).filter(([key]) => !key.startsWith(COLD_PREFIX)),
      ...Array.from(revisions.keys()).map((key): [string, string] => [revisionKeyOf(key), row(key)!]),
    ],
    getMany: async (keys) => {
      control.reads += 1;
      if (control.holdReads) await control.holdReads;
      return keys.map((key) => (key.startsWith(REVISION_PREFIX) ? row(`darwas:v1:${key.slice(REVISION_PREFIX.length)}`) : (data.get(key) ?? null)));
    },
    putMany: (entries, alsoDelete = []) => {
      // Recorded synchronously: the facade must have started the transaction by the time `putMany` returns.
      transactions.push({ put: Object.fromEntries(entries), deleted: [...alsoDelete] });
      modes.push('blind');
      const fail = control.failWrites;
      const hold = control.holdWrites;
      return (async () => {
        if (hold) await hold;
        if (control.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
        if (fail) throw quota();
        for (const [key, value] of entries) data.set(key, value);
        for (const key of alsoDelete) data.delete(key);
      })();
    },
    writeMany: (writes, options = {}) => {
      // Recorded synchronously, like `putMany`.
      transactions.push({
        put: Object.fromEntries(writes.filter((write) => write.value !== null).map((write) => [write.key, write.value as string])),
        deleted: writes.filter((write) => write.value === null).map((write) => write.key),
      });
      modes.push(options.blind ? 'blind' : 'guarded');
      const fail = control.failWrites;
      // A blind write puts everything at once: it waits for nothing.
      const hold = options.blind ? null : control.holdWrites;
      return (async () => {
        if (hold) await hold;
        // A guarded write that has not committed can be withdrawn: none of it lands.
        if (options.signal?.aborted) throw new DOMException('The write was withdrawn.', 'AbortError');
        if (control.closed) throw new DOMException('The database connection is closing.', 'InvalidStateError');
        if (fail) throw quota();
        const skipped: Array<[string, string]> = [];
        for (const write of writes) {
          const stored = revisions.get(write.key);
          if (!options.blind && write.rev !== null && stored !== undefined && !isNewerRevision(write.rev, stored)) {
            skipped.push([write.key, row(write.key)!]);
            continue;
          }
          if (write.value === null) data.delete(write.key);
          else data.set(write.key, write.value);
          if (write.rev !== null) {
            revisions.set(write.key, write.rev);
            if (write.parent === undefined) parents.delete(write.key);
            else parents.set(write.key, write.parent);
          }
        }
        return skipped;
      })();
    },
    deleteMany: async (keys) => {
      for (const key of keys) {
        data.delete(key);
        revisions.delete(key);
      }
    },
    clear: async () => {
      control.cleared += 1;
      data.clear();
      revisions.clear();
      parents.clear();
    },
    getCold: async (key) => data.get(key) ?? null,
    putCold: async (key, value) => {
      if (control.failWrites) throw quota();
      data.set(key, value);
    },
    listColdKeys: async (prefix) =>
      Array.from(data.keys())
        .filter((key) => key.startsWith(prefix))
        .sort(),
    close: () => {
      control.closed = true;
    },
  };
  return { api, data, revisions, transactions, modes, control };
}

/** A BroadcastChannel stand-in: a message reaches every other window, a moment later. */
function fakeHub() {
  const ports = new Set<{ handler: ((message: DeviceMessage) => void) | null }>();
  const sent: DeviceMessage[] = [];
  return {
    ports,
    sent,
    connect(): DeviceChannel {
      const port: { handler: ((message: DeviceMessage) => void) | null } = { handler: null };
      ports.add(port);
      return {
        post: (message) => {
          sent.push(message);
          for (const other of ports) if (other !== port) queueMicrotask(() => other.handler?.(structuredClone(message)));
        },
        listen: (handler) => {
          port.handler = handler;
        },
        close: () => void ports.delete(port),
      };
    },
  };
}

function fakeHealth() {
  let current: StorageProblem | null = null;
  const seen: Array<StorageProblem | null> = [];
  return {
    seen,
    report: (next: StorageProblem | null) => {
      if (next === current) return;
      current = next;
      seen.push(next);
    },
    problem: () => current,
  };
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** The end of a window's tick: what it wrote in one go becomes visible to the other windows together. */
const endOfTick = () => Promise.resolve();

/** Let promise chains (flush → broadcast → read → listeners) run to completion. */
async function drain(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

/**
 * Run the write-behind flush (a zero-delay timer), then let the promises settle. One millisecond, not zero:
 * the fake clock gives a zero-delay timer created while it is running a due time of now + 1.
 */
async function tick(): Promise<void> {
  await vi.advanceTimersByTimeAsync(1);
  await drain();
}

describe('device store', () => {
  const opened: DeviceStore[] = [];
  let backend: ReturnType<typeof fakeBackend>;
  let hub: ReturnType<typeof fakeHub>;
  let health: ReturnType<typeof fakeHealth>;

  let windows = 0;

  /** One browser window of the device under test (window ids w1, w2 … in the order the windows are made). */
  function windowOf(overrides: Partial<DeviceStoreDeps> = {}): DeviceStore & { reload: ReturnType<typeof vi.fn> } {
    const reload = vi.fn();
    const id = `w${++windows}`;
    const store = createDeviceStore({
      openBackend: async () => backend.api,
      openChannel: () => hub.connect(),
      report: health.report,
      problem: health.problem,
      isHidden: () => false,
      reload,
      windowId: () => id,
      ...overrides,
    });
    opened.push(store);
    return Object.assign(store, { reload });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    windows = 0;
    backend = fakeBackend();
    hub = fakeHub();
    health = fakeHealth();
  });

  afterEach(() => {
    opened.splice(0).forEach((store) => store.dispose());
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('opening', () => {
    it('loads the warm keys into memory and leaves cold keys on the device', async () => {
      backend.data.set(K('ledger'), '{"ledger":1}');
      backend.data.set(K('restaurant'), '{"orders":[]}');
      backend.data.set(`${COLD_PREFIX}audit-1`, 'x'.repeat(5000));
      const device = windowOf();
      await device.open();

      expect(device.backendKind()).toBe('fake');
      expect(device.storage.getItem(K('ledger'))).toBe('{"ledger":1}');
      expect(device.storage.getItem(K('restaurant'))).toBe('{"orders":[]}');
      expect(device.inspector.keys()).toEqual([K('ledger'), K('restaurant')]);
      expect(await device.getCold('audit-1')).toHaveLength(5000);
      expect(backend.control.reads).toBe(0);
    });

    it('stays on localStorage when the database refuses to open', async () => {
      localStorage.setItem(K('ledger'), 'saved-before');
      const device = windowOf({ openBackend: () => Promise.reject(new Error('IndexedDB is not available')) });
      await expect(device.open()).resolves.toBeUndefined();

      expect(device.backendKind()).toBe('localStorage');
      expect(device.storage.getItem(K('ledger'))).toBe('saved-before');
      device.storage.setItem(K('logistics'), 'trips');
      expect(localStorage.getItem(K('logistics'))).toBe('trips');
      device.storage.removeItem(K('ledger'));
      expect(localStorage.getItem(K('ledger'))).toBeNull();
      expect(backend.transactions).toHaveLength(0);
      expect(hub.ports.size).toBe(0);
      expect(health.problem()).toBeNull();
    });

    it('stays on localStorage when opening throws, and when the first read fails', async () => {
      const throws = windowOf({
        openBackend: () => {
          throw new Error('SecurityError');
        },
      });
      await expect(throws.open()).resolves.toBeUndefined();
      expect(throws.backendKind()).toBe('localStorage');

      const unreadable = windowOf({ openBackend: async () => ({ ...backend.api, getAll: () => Promise.reject(new Error('corrupt')) }) });
      await expect(unreadable.open()).resolves.toBeUndefined();
      expect(unreadable.backendKind()).toBe('localStorage');
      expect(backend.control.closed).toBe(true);
    });

    it('gives up on a database that never answers, and closes it if it turns up late', async () => {
      const slow = gate();
      const device = windowOf({ openBackend: () => slow.promise.then(() => backend.api) });
      let done = false;
      void device.open().then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(2900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
      expect(device.backendKind()).toBe('localStorage');

      device.storage.setItem(K('ledger'), 'kept-local');
      expect(localStorage.getItem(K('ledger'))).toBe('kept-local');

      slow.release();
      await drain();
      expect(backend.control.closed).toBe(true);
      expect(device.backendKind()).toBe('localStorage');
    });

    it('warns that the session will not last when the database that holds the data of the device will not open', async () => {
      // A device that has been running on the database: users and sequences in localStorage, the stores moved out.
      localStorage.setItem(K('auth'), '{"state":{"users":[]},"version":1}');
      localStorage.setItem(K('numbering'), '{"state":{"counters":{"INV-2026":12}},"version":1}');
      localStorage.setItem(K('last-session'), '{"userId":"usr_dh-0001"}');
      const device = windowOf({ openBackend: () => Promise.reject(new Error('UnknownError: Internal error opening backing store')) });
      await device.open();
      expect(device.backendKind()).toBe('localStorage');
      expect(health.problem()).toBe('unavailable');
    });

    it('does not warn on a new device, nor on one that has always kept its stores in localStorage', async () => {
      localStorage.setItem(K('settings'), '{"state":{"lang":"en"},"version":1}');
      const fresh = windowOf({ openBackend: () => Promise.reject(new Error('no database')) });
      await fresh.open();
      expect(health.problem()).toBeNull();

      localStorage.setItem(K('auth'), '{"state":{"users":[]},"version":1}');
      localStorage.setItem(K('audit'), '{"state":{"entries":[]},"version":1}');
      const always = windowOf({ openBackend: () => Promise.reject(new Error('no database')) });
      await always.open();
      expect(health.problem()).toBeNull();
    });

    it('stays on localStorage when windows cannot talk to each other', async () => {
      const openBackend = vi.fn(async () => backend.api);
      const device = windowOf({ openChannel: () => null, openBackend });
      await device.open();
      expect(device.backendKind()).toBe('localStorage');
      expect(openBackend).not.toHaveBeenCalled();
    });

    it('opens once however often it is asked', async () => {
      const openBackend = vi.fn(async () => backend.api);
      const device = windowOf({ openBackend });
      await Promise.all([device.open(), device.open()]);
      await device.open();
      expect(openBackend).toHaveBeenCalledTimes(1);
    });
  });

  describe('where keys live', () => {
    it('keeps settings, auth and numbering in localStorage and everything else in the database', async () => {
      const device = windowOf();
      await device.open();

      for (const key of LOCAL_ONLY_KEYS) device.storage.setItem(key, `local:${key}`);
      device.storage.setItem(K('ledger'), 'L');
      device.storage.setItem(K('ui-rail'), 'R');
      device.storage.setItem('someone-else', 'untouched');

      // Synchronous for the reader, whichever side a key lives on.
      expect(device.storage.getItem(K('ledger'))).toBe('L');
      expect(device.storage.getItem(K('numbering'))).toBe(`local:${K('numbering')}`);
      expect(localKeys().sort()).toEqual([...LOCAL_ONLY_KEYS, 'someone-else'].sort());
      expect(backend.transactions).toHaveLength(0);

      await tick();
      expect(backend.transactions).toEqual([{ put: { [K('ledger')]: 'L', [K('ui-rail')]: 'R' }, deleted: [] }]);
      expect(Array.from(backend.data.keys()).sort()).toEqual([K('ledger'), K('ui-rail')]);
    });

    it('reads a database key as absent when the database does not have it, whatever localStorage says', async () => {
      const device = windowOf();
      await device.open();
      localStorage.setItem(K('ledger'), 'written-behind-our-back');
      expect(device.storage.getItem(K('ledger'))).toBeNull();
    });
  });

  describe('write-behind flush', () => {
    it('lands everything written in one tick in ONE transaction, last value per key', async () => {
      const device = windowOf();
      await device.open();

      device.storage.setItem(K('restaurant'), 'order-1');
      device.storage.setItem(K('ledger'), 'posting-1');
      device.storage.setItem(K('audit'), 'entry-1');
      device.storage.setItem(K('ledger'), 'posting-2');
      device.storage.setItem(K('scratch'), 'temp');
      device.storage.removeItem(K('scratch'));
      expect(device.storage.getItem(K('ledger'))).toBe('posting-2');
      expect(device.storage.getItem(K('scratch'))).toBeNull();
      expect(backend.transactions).toHaveLength(0);

      await tick();
      expect(backend.transactions).toEqual([
        { put: { [K('restaurant')]: 'order-1', [K('ledger')]: 'posting-2', [K('audit')]: 'entry-1' }, deleted: [K('scratch')] },
      ]);

      // The next tick is its own transaction, and an idle tick writes nothing.
      device.storage.setItem(K('ledger'), 'posting-3');
      await tick();
      await tick();
      expect(backend.transactions).toHaveLength(2);
      expect(backend.data.get(K('ledger'))).toBe('posting-3');
    });

    it('flushes at once when the page is hidden or unloaded', async () => {
      const device = windowOf();
      await device.open();

      device.storage.setItem(K('restaurant'), 'paid');
      window.dispatchEvent(new Event('pagehide'));
      // No timer ran and nothing was awaited: the transaction was started inside the event.
      expect(backend.transactions).toEqual([{ put: { [K('restaurant')]: 'paid' }, deleted: [] }]);

      device.storage.setItem(K('restaurant'), 'paid-and-tipped');
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(backend.transactions).toHaveLength(2);
      visibility.mockReturnValue('visible');
      device.storage.setItem(K('restaurant'), 'back');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(backend.transactions).toHaveLength(2);
      visibility.mockRestore();

      await tick();
      expect(backend.data.get(K('restaurant'))).toBe('back');
    });

    it('does not wait for a throttled timer while the page is hidden', async () => {
      let hidden = true;
      const device = windowOf({ isHidden: () => hidden });
      await device.open();

      device.storage.setItem(K('restaurant'), 'a');
      device.storage.setItem(K('ledger'), 'b');
      await drain(); // microtasks only — no timer is advanced
      expect(backend.transactions).toEqual([{ put: { [K('restaurant')]: 'a', [K('ledger')]: 'b' }, deleted: [] }]);

      hidden = false;
      device.storage.setItem(K('ledger'), 'c');
      await drain();
      expect(backend.transactions).toHaveLength(1);
      await tick();
      expect(backend.transactions).toHaveLength(2);
    });

    it('resolves flush() only when nothing is queued or in flight', async () => {
      const device = windowOf();
      await device.open();
      const hold = gate();
      backend.control.holdWrites = hold.promise;
      device.storage.setItem(K('ledger'), 'x');
      let flushed = false;
      void device.flush().then(() => {
        flushed = true;
      });
      await drain();
      expect(backend.transactions).toHaveLength(1);
      expect(flushed).toBe(false);
      hold.release();
      await drain();
      expect(flushed).toBe(true);
      expect(backend.data.get(K('ledger'))).toBe('x');
    });
  });

  describe('a refused flush', () => {
    it('reports the problem, keeps the value in memory, retries with the next write and clears the problem', async () => {
      const device = windowOf();
      await device.open();

      backend.control.failWrites = true;
      device.storage.setItem(K('ledger'), 'posting-1');
      await tick();
      expect(health.problem()).toBe('full');
      expect(device.storage.getItem(K('ledger'))).toBe('posting-1');
      expect(backend.data.has(K('ledger'))).toBe(false);
      expect(hub.sent).toEqual([]);

      backend.control.failWrites = false;
      device.storage.setItem(K('audit'), 'entry-1');
      await tick();
      expect(backend.transactions.at(-1)).toEqual({ put: { [K('ledger')]: 'posting-1', [K('audit')]: 'entry-1' }, deleted: [] });
      expect(backend.data.get(K('ledger'))).toBe('posting-1');
      expect(health.problem()).toBeNull();
      expect(health.seen).toEqual(['full', null]);
    });

    it('retries by itself when nothing else is written', async () => {
      const device = windowOf({ retryMs: 5000 });
      await device.open();

      backend.control.failWrites = true;
      device.storage.setItem(K('ledger'), 'posting-1');
      await tick();
      expect(health.problem()).toBe('full');
      await vi.advanceTimersByTimeAsync(5000);
      await drain();
      expect(backend.transactions).toHaveLength(2);
      expect(health.problem()).toBe('full');

      backend.control.failWrites = false;
      await vi.advanceTimersByTimeAsync(5000);
      await drain();
      expect(backend.data.get(K('ledger'))).toBe('posting-1');
      expect(health.problem()).toBeNull();
    });

    it('never puts a stale value back over a newer one', async () => {
      const device = windowOf();
      await device.open();

      const hold = gate();
      backend.control.holdWrites = hold.promise;
      backend.control.failWrites = true;
      device.storage.setItem(K('ledger'), 'old');
      await vi.advanceTimersByTimeAsync(0); // the doomed transaction is in flight
      backend.control.holdWrites = null;
      backend.control.failWrites = false;
      device.storage.setItem(K('ledger'), 'new');
      hold.release();
      await tick();

      expect(backend.data.get(K('ledger'))).toBe('new');
      expect(device.storage.getItem(K('ledger'))).toBe('new');
      expect(backend.transactions.map((tx) => tx.put[K('ledger')])).toEqual(['old', 'new']);
      expect(health.problem()).toBeNull();
    });

    it('keeps the problem while one refused key is still unsaved', async () => {
      const device = windowOf();
      await device.open();
      backend.control.failWrites = true;
      device.storage.setItem(K('ledger'), 'posting');
      window.dispatchEvent(new Event('pagehide'));
      await drain();
      expect(health.problem()).toBe('full');

      // A localStorage key written successfully does not mean the ledger is safe.
      device.storage.setItem(K('numbering'), 'n');
      expect(health.problem()).toBe('full');
    });

    it('reopens a connection the browser dropped and writes back what the database lost', async () => {
      const replacement = fakeBackend();
      const openBackend = vi.fn<() => Promise<DeviceBackend>>().mockResolvedValueOnce(backend.api).mockResolvedValue(replacement.api);
      const device = windowOf({ openBackend });
      await device.open();
      device.storage.setItem(K('ledger'), 'posting-1');
      device.storage.setItem(K('restaurant'), 'orders');
      await tick();

      // Site data was cleared under the running page: the connection is dead and the database empty.
      backend.control.closed = true;
      device.storage.setItem(K('ledger'), 'posting-2');
      await tick();
      await tick();

      expect(openBackend).toHaveBeenCalledTimes(2);
      expect(replacement.data.get(K('ledger'))).toBe('posting-2');
      expect(replacement.data.get(K('restaurant'))).toBe('orders');
      expect(health.seen).toEqual(['full', null]);

      device.storage.setItem(K('audit'), 'entry');
      await tick();
      expect(replacement.data.get(K('audit'))).toBe('entry');
      expect(openBackend).toHaveBeenCalledTimes(2);
    });

    it('after reconnecting takes what another window saved meanwhile, and keeps its own unsaved write', async () => {
      const replacement = fakeBackend();
      const openBackend = vi.fn<() => Promise<DeviceBackend>>().mockResolvedValueOnce(backend.api).mockResolvedValue(replacement.api);
      const device = windowOf({ openBackend });
      await device.open();
      device.storage.setItem(K('ledger'), 'posting-1');
      device.storage.setItem(K('restaurant'), 'orders-1');
      await tick();
      const heard: string[] = [];
      device.subscribe((key) => heard.push(key));

      backend.control.closed = true;
      // Another window, on a healthy connection, saved a later ledger, an older restaurant store and a new key.
      replacement.data.set(K('ledger'), 'posting-by-other-window');
      replacement.revisions.set(K('ledger'), '2:w9:1');
      replacement.data.set(K('restaurant'), 'orders-by-other-window');
      replacement.revisions.set(K('restaurant'), '1:w0:1');
      replacement.data.set(K('logistics'), 'trips-by-other-window');
      replacement.revisions.set(K('logistics'), '1:w9:1');
      device.storage.setItem(K('restaurant'), 'orders-2');
      await tick();
      await tick();

      expect(device.storage.getItem(K('ledger'))).toBe('posting-by-other-window');
      expect(device.storage.getItem(K('logistics'))).toBe('trips-by-other-window');
      expect(device.storage.getItem(K('restaurant'))).toBe('orders-2');
      expect(replacement.data.get(K('restaurant'))).toBe('orders-2');
      expect(replacement.data.get(K('ledger'))).toBe('posting-by-other-window');
      expect(heard.sort()).toEqual([K('ledger'), K('logistics')]);
      expect(health.problem()).toBeNull();
    });

    it('reconnects a window that only reads when it can no longer read', async () => {
      const replacement = fakeBackend();
      const openBackend = vi.fn<() => Promise<DeviceBackend>>().mockResolvedValueOnce(backend.api).mockResolvedValue(replacement.api);
      const kitchen = windowOf({ openBackend: () => openBackend() });
      await kitchen.open();
      const heard: string[] = [];
      kitchen.subscribe((key) => heard.push(key));

      // Its connection dies; the till keeps working on a healthy one and announces a new ticket.
      const dead: DeviceBackend = { ...backend.api, getMany: () => Promise.reject(new DOMException('Connection lost.', 'UnknownError')) };
      const till = hub.connect();
      replacement.data.set(K('restaurant'), 'ticket-42');
      Object.assign(backend.api, { getMany: dead.getMany });
      till.post({ type: 'changed', keys: [K('restaurant')] });
      await tick();

      expect(openBackend).toHaveBeenCalledTimes(2);
      expect(kitchen.storage.getItem(K('restaurant'))).toBe('ticket-42');
      expect(heard).toEqual([K('restaurant')]);
      expect(replacement.transactions).toHaveLength(0);
    });

    it('does not reopen the database when the disk is simply full', async () => {
      const openBackend = vi.fn(async () => backend.api);
      const device = windowOf({ openBackend });
      await device.open();
      backend.control.failWrites = true;
      device.storage.setItem(K('ledger'), 'posting');
      await tick();
      expect(health.problem()).toBe('full');
      expect(openBackend).toHaveBeenCalledTimes(1);
    });

    it('reports a localStorage write that is refused, as before', async () => {
      const device = windowOf();
      await device.open();
      const original = Storage.prototype.setItem;
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === K('numbering')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        original.call(this, key, value);
      });
      expect(() => device.storage.setItem(K('numbering'), 'n')).not.toThrow();
      expect(health.problem()).toBe('full');
      spy.mockRestore();
      device.storage.setItem(K('numbering'), 'n');
      expect(health.problem()).toBeNull();
    });
  });

  describe('two windows on one device', () => {
    it('tells the other window after the flush, value included; it notifies its listeners without reading the database', async () => {
      const pos = windowOf();
      const kds = windowOf();
      await Promise.all([pos.open(), kds.open()]);
      const heard: string[] = [];
      kds.subscribe((key) => heard.push(key));
      const echoed: string[] = [];
      pos.subscribe((key) => echoed.push(key));

      pos.storage.setItem(K('restaurant'), 'ticket-sent');
      pos.storage.setItem(K('audit'), 'entry');
      await drain();
      expect(heard).toEqual([]); // nothing is announced before it is saved
      await tick();

      expect(hub.sent).toEqual([
        {
          type: 'changed',
          keys: [K('restaurant'), K('audit')],
          revs: { [K('restaurant')]: backend.revisions.get(K('restaurant')), [K('audit')]: backend.revisions.get(K('audit')) },
          values: { [K('restaurant')]: 'ticket-sent', [K('audit')]: 'entry' },
          parents: { [K('restaurant')]: null, [K('audit')]: null },
        },
      ]);
      expect(parseRevision(backend.revisions.get(K('restaurant')))).toMatchObject({ n: 1, window: 'w1' });
      expect(heard).toEqual([K('restaurant'), K('audit')]);
      expect(kds.storage.getItem(K('restaurant'))).toBe('ticket-sent');
      expect(kds.inspector.revision('restaurant')).toBe(backend.revisions.get(K('restaurant')));
      expect(echoed).toEqual([]);
      // The receiving window neither read the database nor wrote anything back.
      expect(backend.control.reads).toBe(0);
      expect(backend.transactions).toHaveLength(1);
    });

    it('rehydrates a persisted store in the other window', async () => {
      const pos = windowOf();
      const kds = windowOf();
      await Promise.all([pos.open(), kds.open()]);
      const name = K('kitchen');
      const storeOn = (device: DeviceStore) =>
        create<{ tickets: string[] }>()(persist(() => ({ tickets: [] as string[] }), { name, storage: createJSONStorage(() => device.storage) }));
      const posStore = storeOn(pos);
      const kdsStore = storeOn(kds);
      kds.subscribe((key) => {
        if (key === name) void kdsStore.persist.rehydrate();
      });

      posStore.setState({ tickets: ['T-1'] });
      await tick();
      expect(kdsStore.getState().tickets).toEqual(['T-1']);

      posStore.setState({ tickets: ['T-1', 'T-2'] });
      await tick();
      expect(kdsStore.getState().tickets).toEqual(['T-1', 'T-2']);
      // Rehydrating is a read: the kitchen display never wrote the store back.
      expect(backend.transactions).toHaveLength(2);
    });

    it('lets a window keep its own unsaved write when that is the later revision', async () => {
      // Both windows write the key for the first time, neither having seen the other: revision 1 twice. The window
      // whose id orders later (w2) holds the later revision.
      const first = windowOf();
      // The second window's timers are run by hand, so its write can be held back.
      const held: Array<() => void> = [];
      const second = windowOf({
        defer: (task) => {
          held.push(task);
          return () => void held.splice(held.indexOf(task), 1);
        },
      });
      await Promise.all([first.open(), second.open()]);
      const heardBySecond: string[] = [];
      second.subscribe((key) => heardBySecond.push(key));
      const heardByFirst: string[] = [];
      first.subscribe((key) => heardByFirst.push(key));

      first.storage.setItem(K('ledger'), 'from-first');
      second.storage.setItem(K('ledger'), 'from-second');
      expect(parseRevision(first.inspector.revision('ledger'))).toMatchObject({ n: 1, window: 'w1' });
      expect(parseRevision(second.inspector.revision('ledger'))).toMatchObject({ n: 1, window: 'w2' });
      // Only the first window's flush runs; the second still holds its (later) write.
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('from-first');
      expect(hub.sent).toHaveLength(1);
      expect(second.storage.getItem(K('ledger'))).toBe('from-second');
      expect(heardBySecond).toEqual([]);
      expect(backend.control.reads).toBe(0);

      // Then the second window saves, and the first one follows it.
      held.splice(0).forEach((task) => task());
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('from-second');
      expect(first.storage.getItem(K('ledger'))).toBe('from-second');
      expect(heardByFirst).toEqual([K('ledger')]);
      expect(heardBySecond).toEqual([]);
    });

    it('gives up an unsaved write once it sees a later revision from another window', async () => {
      const held: Array<() => void> = [];
      const slow = windowOf({
        defer: (task) => {
          held.push(task);
          return () => void held.splice(held.indexOf(task), 1);
        },
      });
      const quick = windowOf();
      await Promise.all([slow.open(), quick.open()]);
      const heard: string[] = [];
      slow.subscribe((key) => heard.push(key));

      expect(quick.storage.getItem(K('ledger'))).toBeNull(); // its ledger store exists, empty
      slow.storage.setItem(K('ledger'), 'slow-1');
      await endOfTick();
      // The quick window starts from the slow one's write (it took it over) and saves a later revision.
      expect(quick.refresh()).toBe(true);
      quick.storage.setItem(K('ledger'), 'slow-1+quick-2');
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('slow-1+quick-2');

      // The slow window hears of it while its own write is still waiting: the later revision wins, here …
      expect(slow.storage.getItem(K('ledger'))).toBe('slow-1+quick-2');
      expect(heard).toEqual([K('ledger')]);
      // … and in the database, when the slow window's flush finally runs.
      held.splice(0).forEach((task) => task());
      await drain();
      expect(backend.data.get(K('ledger'))).toBe('slow-1+quick-2');
      expect(parseRevision(backend.revisions.get(K('ledger')))).toMatchObject({ n: 2, window: 'w2' });
    });

    it('reads the database for a change announced without its value, and keeps a write made meanwhile', async () => {
      const second = windowOf();
      await second.open();
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));

      // A window that announces keys only (an older build): what it saved has to be read.
      const older = hub.connect();
      backend.data.set(K('ledger'), 'from-first');
      backend.revisions.set(K('ledger'), '1:w0:1');
      backend.data.set(K('audit'), 'entry');
      backend.revisions.set(K('audit'), '1:w0:1');
      const reading = gate();
      backend.control.holdReads = reading.promise;
      older.post({ type: 'changed', keys: [K('ledger'), K('audit')] });
      await drain();
      expect(backend.control.reads).toBe(1); // the second window is reading both keys
      second.storage.setItem(K('ledger'), 'typed-meanwhile');
      reading.release();
      await drain();

      expect(second.storage.getItem(K('ledger'))).toBe('typed-meanwhile');
      expect(second.storage.getItem(K('audit'))).toBe('entry');
      expect(heard).toEqual([K('audit')]);
      backend.control.holdReads = null;
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('typed-meanwhile');
    });

    it('converges when both windows save the same key in the same tick', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      first.storage.setItem(K('ledger'), 'from-first');
      second.storage.setItem(K('ledger'), 'from-second');
      await tick();
      await tick();
      const saved = backend.data.get(K('ledger'));
      expect(saved).toBe('from-second');
      expect(first.storage.getItem(K('ledger'))).toBe(saved);
      expect(second.storage.getItem(K('ledger'))).toBe(saved);
    });

    it('applies a key removed by the other window', async () => {
      const first = windowOf();
      const second = windowOf();
      backend.data.set(K('scratch'), 'x');
      await Promise.all([first.open(), second.open()]);
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));
      first.storage.removeItem(K('scratch'));
      await tick();
      expect(second.storage.getItem(K('scratch'))).toBeNull();
      expect(heard).toEqual([K('scratch')]);
    });

    it('starts again, without saving, when the browser restores a frozen copy of the page', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('ledger'), 'as-it-was-when-the-page-was-left');
      await tick();
      // Meanwhile the device moved on (another window, or a reset).
      backend.data.set(K('ledger'), 'what-the-device-holds-now');

      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
      expect(device.reload).not.toHaveBeenCalled();
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
      expect(device.reload).toHaveBeenCalledTimes(1);

      // Whatever the stale page still does before it is replaced is not saved.
      device.storage.setItem(K('ledger'), 'stale-write');
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('what-the-device-holds-now');
    });

    it('ignores messages it does not understand', async () => {
      const device = windowOf();
      await device.open();
      const stray = hub.connect();
      stray.post({ type: 'changed', keys: [K('settings'), 42 as unknown as string, 'elsewhere'] });
      stray.post({ type: 'unknown' } as unknown as DeviceMessage);
      stray.post(null as unknown as DeviceMessage);
      await drain();
      expect(backend.control.reads).toBe(0);
      expect(device.reload).not.toHaveBeenCalled();
    });
  });

  describe('data left in localStorage by earlier versions', () => {
    /** What a persisted store looks like in storage. */
    const saved = (state: unknown, version = 1) => JSON.stringify({ state, version });

    it('moves saved stores and archives into the database and cleans localStorage', async () => {
      localStorage.setItem(K('settings'), saved({ lang: 'en' }));
      localStorage.setItem(K('auth'), saved({ users: [] }));
      localStorage.setItem(K('numbering'), saved({ counters: {} }));
      localStorage.setItem(K('ledger'), saved({ entries: ['legacy'] }));
      localStorage.setItem(K('construction'), saved({ invoices: ['legacy'] }, 3));
      localStorage.setItem(K('reordered'), '{ "version": 2, "state": { "written": "by hand" } }');
      localStorage.setItem(`${COLD_PREFIX}audit-1`, 'legacy-segment');
      localStorage.setItem('not-ours', 'kept');

      const device = windowOf();
      await device.open();

      expect(device.storage.getItem(K('ledger'))).toBe(saved({ entries: ['legacy'] }));
      expect(device.storage.getItem(K('construction'))).toBe(saved({ invoices: ['legacy'] }, 3));
      expect(backend.data.get(K('ledger'))).toBe(saved({ entries: ['legacy'] }));
      expect(backend.data.get(K('construction'))).toBe(saved({ invoices: ['legacy'] }, 3));
      expect(backend.data.has(K('reordered'))).toBe(true);
      expect(backend.data.get(`${COLD_PREFIX}audit-1`)).toBe('legacy-segment');
      expect(backend.transactions).toHaveLength(1); // moved together
      expect(Object.keys(localStorage).sort()).toEqual([K('auth'), K('numbering'), K('settings'), 'not-ours'].sort());
      expect(device.storage.getItem(K('settings'))).toBe(saved({ lang: 'en' }));
      expect(device.inspector.keys()).toEqual([K('auth'), K('construction'), K('ledger'), K('numbering'), K('reordered'), K('settings')]);
      expect(health.problem()).toBeNull();
    });

    it('leaves alone the small keys a module keeps in localStorage itself', async () => {
      // The sign-in module reads and writes these directly; they are not saved stores.
      const own = {
        [K('last-session')]: JSON.stringify({ userId: 'usr_dh-0001', workspace: 'group', startedAt: '2026-12-12T08:00:00.000Z', method: 'password' }),
        [K('signed-out')]: JSON.stringify({ userId: 'usr_rc-3002', at: 1 }),
        [K('auth-throttle')]: JSON.stringify({ 'rc-3002': { fails: 3, lockedUntil: 0, lastFailAt: 1 } }),
        [K('flag')]: '1',
      };
      for (const [key, value] of Object.entries(own)) localStorage.setItem(key, value);
      localStorage.setItem(K('ledger'), saved({ entries: [] }));

      const device = windowOf();
      await device.open();

      for (const [key, value] of Object.entries(own)) {
        expect(localStorage.getItem(key)).toBe(value);
        expect(backend.data.has(key)).toBe(false);
      }
      expect(localStorage.getItem(K('ledger'))).toBeNull();
      expect(backend.data.has(K('ledger'))).toBe(true);
    });

    it('keeps the database copy when both exist', async () => {
      backend.data.set(K('ledger'), saved({ entries: ['database'] }));
      backend.data.set(`${COLD_PREFIX}audit-1`, 'database-segment');
      localStorage.setItem(K('ledger'), saved({ entries: ['stale-local'] }));
      localStorage.setItem(`${COLD_PREFIX}audit-1`, 'stale-local-segment');

      const device = windowOf();
      await device.open();
      expect(device.storage.getItem(K('ledger'))).toBe(saved({ entries: ['database'] }));
      expect(await device.getCold('audit-1')).toBe('database-segment');
      expect(localStorage.getItem(K('ledger'))).toBeNull();
      expect(localStorage.getItem(`${COLD_PREFIX}audit-1`)).toBeNull();
      expect(backend.transactions).toHaveLength(0);
    });

    it('serves the data from memory and leaves localStorage alone when the database cannot take it yet', async () => {
      const ledger = saved({ entries: ['legacy'] });
      localStorage.setItem(K('ledger'), ledger);
      backend.control.failWrites = true;
      const device = windowOf();
      await device.open();

      expect(device.backendKind()).toBe('fake');
      expect(device.storage.getItem(K('ledger'))).toBe(ledger);
      expect(localStorage.getItem(K('ledger'))).toBe(ledger);
      expect(health.problem()).toBe('full');

      backend.control.failWrites = false;
      device.storage.setItem(K('audit'), 'entry');
      await tick();
      expect(backend.data.get(K('ledger'))).toBe(ledger);
      expect(health.problem()).toBeNull();

      // The next start finds the database copy and removes the leftover.
      const next = windowOf();
      await next.open();
      expect(localStorage.getItem(K('ledger'))).toBeNull();
      expect(next.storage.getItem(K('ledger'))).toBe(ledger);
    });
  });

  describe('cold keys', () => {
    it('keeps them on the device, out of memory, under the archive prefix', async () => {
      const device = windowOf();
      await device.open();
      await device.putCold('audit-2', 'segment-2');
      await device.putCold(`${COLD_PREFIX}audit-1`, 'segment-1');
      await device.putCold('other-1', 'other');

      expect(backend.data.get(`${COLD_PREFIX}audit-1`)).toBe('segment-1');
      expect(await device.getCold('audit-2')).toBe('segment-2');
      expect(await device.getCold(`${COLD_PREFIX}audit-2`)).toBe('segment-2');
      expect(await device.getCold('audit-9')).toBeNull();
      expect(await device.listColdKeys('audit-')).toEqual([`${COLD_PREFIX}audit-1`, `${COLD_PREFIX}audit-2`]);
      expect(await device.listColdKeys()).toHaveLength(3);
      expect(device.inspector.keys()).toEqual([]);
      expect(localStorage.length).toBe(0);
      expect(hub.sent).toEqual([]);

      const later = windowOf();
      await later.open();
      expect(later.inspector.keys()).toEqual([]);
      expect(await later.getCold('audit-1')).toBe('segment-1');
    });

    it('uses localStorage in the fallback', async () => {
      const device = windowOf({ openBackend: () => Promise.reject(new Error('no database')) });
      await device.open();
      await device.putCold('audit-1', 'segment-1');
      expect(localStorage.getItem(`${COLD_PREFIX}audit-1`)).toBe('segment-1');
      expect(await device.getCold('audit-1')).toBe('segment-1');
      expect(await device.listColdKeys('audit-')).toEqual([`${COLD_PREFIX}audit-1`]);
      expect(device.inspector.keys()).toEqual([]);
    });

    it('rejects and reports when the device refuses the archive', async () => {
      const device = windowOf();
      await device.open();
      backend.control.failWrites = true;
      await expect(device.putCold('audit-1', 'segment')).rejects.toThrow();
      expect(health.problem()).toBe('full');
      expect(await device.getCold('audit-1')).toBeNull();
    });
  });

  describe('reset', () => {
    it('wipes localStorage and the database, warm and cold, before it reports back', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('settings'), 's');
      device.storage.setItem(K('auth'), 'a');
      device.storage.setItem(K('ledger'), 'l');
      await device.putCold('audit-1', 'segment');
      await tick();
      localStorage.setItem('not-ours', 'kept');
      device.storage.setItem(K('restaurant'), 'queued-but-not-flushed');

      const done = vi.fn();
      device.reset(done);
      expect(done).not.toHaveBeenCalled();
      // Everything of the platform is gone at once; a marker says the database is still to be wiped.
      expect(Object.keys(localStorage).sort()).toEqual([RESET_MARKER, 'not-ours'].sort());
      await drain();

      expect(done).toHaveBeenCalledTimes(1);
      expect(Object.keys(localStorage)).toEqual(['not-ours']);
      expect(backend.control.cleared).toBe(1);
      expect(backend.data.size).toBe(0);
      expect(device.storage.getItem(K('ledger'))).toBeNull();

      // Whatever the dying page still writes is not saved.
      device.storage.setItem(K('ledger'), 'late');
      device.storage.setItem(K('auth'), 'late');
      // An archive is refused outright, so its owner keeps the entries.
      await expect(device.putCold('audit-1', 'late')).rejects.toThrow('reset');
      await tick();
      expect(backend.data.size).toBe(0);
      expect(localStorage.getItem(K('auth'))).toBeNull();
    });

    it('waits for a write that is already on its way, so it cannot land after the wipe', async () => {
      const device = windowOf();
      await device.open();
      const hold = gate();
      backend.control.holdWrites = hold.promise;
      device.storage.setItem(K('ledger'), 'in-flight');
      await vi.advanceTimersByTimeAsync(0);
      const done = vi.fn();
      device.reset(done);
      await drain();
      expect(done).not.toHaveBeenCalled();
      hold.release();
      await drain();
      expect(done).toHaveBeenCalledTimes(1);
      expect(backend.data.size).toBe(0);
      expect(health.problem()).toBeNull();
    });

    it('stops the other windows writing and starts them again from the fresh state', async () => {
      const here = windowOf();
      const there = windowOf();
      await Promise.all([here.open(), there.open()]);
      there.storage.setItem(K('restaurant'), 'stale-order');

      here.reset(() => {});
      await drain();
      expect(hub.sent).toEqual([{ type: 'reset-start' }, { type: 'reset' }]);
      expect(there.reload).toHaveBeenCalledTimes(1);
      expect(here.reload).not.toHaveBeenCalled();

      await tick();
      there.storage.setItem(K('ledger'), 'stale-ledger');
      await tick();
      expect(backend.data.size).toBe(0);
    });

    it('resumes saving if the page was not replaced after all', async () => {
      const device = windowOf({ sealMs: 5000 });
      await device.open();
      device.reset(() => {});
      await drain();
      await vi.advanceTimersByTimeAsync(5000);
      device.storage.setItem(K('ledger'), 'fresh');
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('fresh');
    });

    it('signs the windows out: the platform keys of sessionStorage go too', async () => {
      const here = windowOf();
      const there = windowOf();
      await Promise.all([here.open(), there.open()]);
      sessionStorage.setItem(K('session'), '{"userId":"usr_dh-0001"}');
      sessionStorage.setItem('someone-else', 'kept');

      here.reset(() => {});
      expect(sessionStorage.getItem(K('session'))).toBeNull();
      expect(sessionStorage.getItem('someone-else')).toBe('kept');

      // The other window clears its own before it starts again.
      sessionStorage.setItem(K('session'), '{"userId":"usr_rc-3002"}');
      await drain();
      expect(there.reload).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem(K('session'))).toBeNull();
      sessionStorage.clear();
    });

    it('is synchronous in the localStorage fallback', async () => {
      const device = windowOf({ openBackend: () => Promise.reject(new Error('no database')) });
      await device.open();
      device.storage.setItem(K('ledger'), 'l');
      device.storage.setItem(K('settings'), 's');
      await device.putCold('audit-1', 'segment');
      localStorage.setItem('not-ours', 'kept');

      const done = vi.fn();
      device.reset(done);
      expect(done).toHaveBeenCalledTimes(1);
      expect(Object.keys(localStorage)).toEqual(['not-ours']);
      // Exactly as before: the layer keeps working afterwards.
      device.storage.setItem(K('ledger'), 'again');
      expect(localStorage.getItem(K('ledger'))).toBe('again');
    });
  });

  describe('inspector', () => {
    it('shows every saved key, wherever it lives', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('settings'), '12345');
      device.storage.setItem(K('ledger'), '1234567890');
      await device.putCold('audit-1', 'segment');

      const inspector = device.inspector;
      expect(inspector.backend).toBe('fake');
      expect(inspector.get('ledger')).toBe('1234567890');
      expect(inspector.get(K('ledger'))).toBe('1234567890');
      expect(inspector.get('settings')).toBe('12345');
      expect(inspector.get('missing')).toBeNull();
      expect(inspector.keys()).toEqual([K('ledger'), K('settings')]);
      expect(inspector.sizes()).toEqual({ [K('ledger')]: 10, [K('settings')]: 5 });
      await inspector.flush();
      expect(backend.data.get(K('ledger'))).toBe('1234567890');
      expect(await inspector.listColdKeys()).toEqual([`${COLD_PREFIX}audit-1`]);
      expect(await inspector.getCold('audit-1')).toBe('segment');
    });

    it('names the fallback', async () => {
      const device = windowOf({ openBackend: () => Promise.reject(new Error('no database')) });
      await device.open();
      device.storage.setItem(K('ledger'), 'abc');
      expect(device.inspector.backend).toBe('localStorage');
      expect(device.inspector.sizes()).toEqual({ [K('ledger')]: 3 });
    });
  });

  describe('two windows never act on stale data', () => {
    /** A persisted store of one window, kept in step the way `syncAcrossTabs` does it. */
    function storeOn<T extends object>(device: DeviceStore, name: string, initial: T) {
      const store = create<T>()(persist(() => initial, { name, storage: createJSONStorage(() => device.storage) }));
      device.subscribe((key) => {
        if (key === name) void store.persist.rehydrate();
      });
      return store;
    }

    it('takes what the other window wrote before any broadcast is delivered', async () => {
      const till = windowOf();
      const kitchen = windowOf();
      await Promise.all([till.open(), kitchen.open()]);
      const tillOrders = storeOn(till, K('restaurant'), { orders: [] as string[] });
      const kitchenOrders = storeOn(kitchen, K('restaurant'), { orders: [] as string[] });
      const heard: string[] = [];
      kitchen.subscribe((key) => heard.push(key));

      tillOrders.setState({ orders: ['ORD-1 paid'] });
      await endOfTick();
      // No timer has run: nothing is saved, nothing was announced.
      expect(backend.transactions).toHaveLength(0);
      expect(hub.sent).toEqual([]);
      expect(kitchenOrders.getState().orders).toEqual([]);

      expect(kitchen.refresh()).toBe(true);
      expect(kitchenOrders.getState().orders).toEqual(['ORD-1 paid']);
      expect(heard).toEqual([K('restaurant')]);
      expect(kitchen.inspector.revision('restaurant')).toBe(till.inspector.revision('restaurant'));
      // Nothing more to take: the next look is free of work.
      expect(kitchen.refresh()).toBe(false);
      expect(heard).toEqual([K('restaurant')]);

      // The kitchen acts on what the till did, and the till takes that in turn.
      kitchenOrders.setState((state) => ({ orders: [...state.orders, 'ORD-1 bumped'] }));
      await endOfTick();
      expect(till.refresh()).toBe(true);
      expect(tillOrders.getState().orders).toEqual(['ORD-1 paid', 'ORD-1 bumped']);
      expect(parseRevision(till.inspector.revision('restaurant'))).toMatchObject({ n: 2, window: 'w2' });

      await tick();
      await tick();
      // Both changes are saved, in order, and the late broadcasts changed nothing.
      expect(JSON.parse(backend.data.get(K('restaurant'))!).state.orders).toEqual(['ORD-1 paid', 'ORD-1 bumped']);
      expect(tillOrders.getState().orders).toEqual(['ORD-1 paid', 'ORD-1 bumped']);
      expect(kitchenOrders.getState().orders).toEqual(['ORD-1 paid', 'ORD-1 bumped']);
      expect(heard).toEqual([K('restaurant')]);
    });

    it('never loses an update when two windows take turns without waiting (30 rounds, three stores each)', async () => {
      const a = windowOf();
      const b = windowOf();
      await Promise.all([a.open(), b.open()]);
      const stores = [a, b].map((device) => ({
        device,
        orders: storeOn(device, K('restaurant'), { rows: [] as string[] }),
        ledger: storeOn(device, K('ledger'), { rows: [] as string[] }),
        audit: storeOn(device, K('audit'), { rows: [] as string[] }),
      }));
      const expected: string[] = [];
      for (let round = 0; round < 30; round++) {
        // Alternate which window goes first; the second one acts in the same instant.
        for (const actor of round % 2 ? [stores[1]!, stores[0]!] : stores) {
          const label = `${round}:${actor.device === a ? 'a' : 'b'}`;
          actor.device.refresh(); // what the capture-phase listener does before a handler runs
          actor.orders.setState((state) => ({ rows: [...state.rows, label] }));
          actor.ledger.setState((state) => ({ rows: [...state.rows, label] }));
          actor.audit.setState((state) => ({ rows: [...state.rows, label] }));
          expected.push(label);
          await endOfTick(); // the action is over; nothing else is awaited before the other window acts
        }
        // Every third round the writes reach the database and the broadcasts are delivered in between.
        if (round % 3 === 2) await tick();
      }
      await tick();
      await tick();
      for (const name of ['restaurant', 'ledger', 'audit']) {
        expect(JSON.parse(backend.data.get(K(name))!).state.rows).toEqual(expected);
      }
      for (const window of stores) {
        window.device.refresh();
        expect(window.orders.getState().rows).toEqual(expected);
        expect(window.ledger.getState().rows).toEqual(expected);
        expect(window.audit.getState().rows).toEqual(expected);
      }
    });

    it('sees the whole of an action of another window, or nothing of it', async () => {
      const till = windowOf();
      const kitchen = windowOf();
      await Promise.all([till.open(), kitchen.open()]);
      for (const name of ['restaurant', 'ledger', 'audit']) expect(kitchen.storage.getItem(K(name))).toBeNull();
      const heard: string[] = [];
      kitchen.subscribe((key) => heard.push(key));

      // The till is in the middle of a payment: the order is written, the postings and the audit entry are not yet.
      till.storage.setItem(K('restaurant'), 'paid');
      expect(kitchen.refresh()).toBe(false);
      expect(kitchen.storage.getItem(K('restaurant'))).toBeNull();
      till.storage.setItem(K('ledger'), 'postings');
      till.storage.setItem(K('audit'), 'payment');
      expect(kitchen.refresh()).toBe(false);
      expect(heard).toEqual([]);

      // The action is over: all of it arrives together.
      await endOfTick();
      expect(parseRevision(till.inspector.revision('audit'))!.at).toBe(Number(localStorage.getItem(TICK('w1'))));
      expect(kitchen.refresh()).toBe(true);
      expect(heard).toEqual([K('restaurant'), K('ledger'), K('audit')]);
      expect(kitchen.storage.getItem(K('audit'))).toBe('payment');
      expect(kitchen.refresh()).toBe(false);
    });

    it('gives every write of a window its own, increasing time stamp', async () => {
      const device = windowOf();
      await device.open();
      vi.setSystemTime(new Date('2026-12-13T08:00:00Z'));
      const stampsSeen: number[] = [];
      for (let i = 0; i < 5; i++) {
        device.storage.setItem(K('ledger'), `posting-${i}`);
        stampsSeen.push(parseRevision(device.inspector.revision('ledger'))!.at);
      }
      // Five writes in one millisecond are still told apart, so a tick has a clear end.
      expect(stampsSeen).toEqual([0, 1, 2, 3, 4].map((i) => Date.parse('2026-12-13T08:00:00Z') + i));
    });

    it('does not start from half an action a dead window left behind', async () => {
      const now = Date.parse('2026-12-13T08:00:00Z');
      vi.setSystemTime(now);
      backend.data.set(K('restaurant'), 'open');
      backend.revisions.set(K('restaurant'), `4:w0:${now - 5000}`);
      // The window died inside the action: it never said the tick was over.
      localStorage.setItem(TICK('w0'), String(now - 5000));
      localStorage.setItem(REV('restaurant'), `5:w0:${now - 1000}`);
      localStorage.setItem(LIVE('restaurant'), `darwas-handover 1\nF 5:w0:${now - 1000} 4:w0:${now - 5000} 4\npaid\n`);

      const device = windowOf();
      await device.open();
      expect(device.storage.getItem(K('restaurant'))).toBe('open');
      await tick();
      expect(backend.data.get(K('restaurant'))).toBe('open');
    });

    it('forgets the tick markers of windows that are gone', async () => {
      const now = Date.parse('2026-12-13T08:00:00Z');
      vi.setSystemTime(now);
      localStorage.setItem(TICK('old'), String(now - 61_000));
      localStorage.setItem(TICK('recent'), String(now - 5000));
      const device = windowOf();
      await device.open();
      expect(localStorage.getItem(TICK('old'))).toBeNull();
      expect(localStorage.getItem(TICK('recent'))).not.toBeNull();
    });

    it('does not reload what it wrote itself', async () => {
      const device = windowOf();
      const other = windowOf();
      await Promise.all([device.open(), other.open()]);
      const heard: string[] = [];
      device.subscribe((key) => heard.push(key));
      device.storage.setItem(K('ledger'), 'mine');
      expect(device.refresh()).toBe(false);
      expect(device.refresh(['ledger'])).toBe(false);
      await tick();
      expect(device.refresh()).toBe(false);
      expect(heard).toEqual([]);
      expect(device.storage.getItem(K('ledger'))).toBe('mine');
    });

    it('stamps a revision and leaves a hand-over copy with every write, and removes the copy once it is saved', async () => {
      const device = windowOf();
      await device.open();
      vi.setSystemTime(new Date('2026-12-13T08:00:00Z'));
      device.storage.setItem(K('ledger'), 'posting-1');

      const rev = localStorage.getItem(REV('ledger'))!;
      expect(parseRevision(rev)).toEqual({ n: 1, window: 'w1', at: Date.parse('2026-12-13T08:00:00Z') });
      expect(decodeHandover(localStorage.getItem(LIVE('ledger')))).toEqual([{ kind: 'full', rev, parent: null, value: 'posting-1' }]);
      // The stores of record are not in localStorage; settings, auth and numbering leave no stamp.
      device.storage.setItem(K('numbering'), 'n');
      expect(localStorage.getItem(K('ledger'))).toBeNull();
      expect(localStorage.getItem(REV('numbering'))).toBeNull();

      await tick();
      expect(backend.revisions.get(K('ledger'))).toBe(rev);
      // Written again within the three seconds: the copy stays three seconds from the last write.
      await vi.advanceTimersByTimeAsync(2000);
      device.storage.setItem(K('ledger'), 'posting-2');
      await vi.advanceTimersByTimeAsync(2900);
      expect(localStorage.getItem(LIVE('ledger'))).not.toBeNull();
      await vi.advanceTimersByTimeAsync(200);
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();
      // The stamp stays: it is how the next write knows where to count from.
      expect(parseRevision(localStorage.getItem(REV('ledger')))).toMatchObject({ n: 2, window: 'w1' });
      expect(backend.data.get(K('ledger'))).toBe('posting-2');
    });

    it('removes its saved copies when the page is hidden, and keeps the ones still on their way', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('ledger'), 'saved');
      await tick();
      device.storage.setItem(K('audit'), 'written-in-the-task-that-leaves');
      window.dispatchEvent(new Event('pagehide'));
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();
      expect(localStorage.getItem(LIVE('audit'))).not.toBeNull();
    });

    it('leaves alone the copy of a write another window has not saved yet', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      first.storage.setItem(K('ledger'), 'one');
      await tick();
      await vi.advanceTimersByTimeAsync(2500);
      second.refresh(['ledger']);
      backend.control.failWrites = true;
      second.storage.setItem(K('ledger'), 'two');
      // The first window's three seconds are up — but the copy there now is the second window's unsaved write.
      await vi.advanceTimersByTimeAsync(600);
      expect(decodeHandover(localStorage.getItem(LIVE('ledger')))?.at(-1)).toMatchObject({ rev: second.inspector.revision('ledger') });
      // Once the database takes the write, the copy has done its work and goes.
      backend.control.failWrites = false;
      await vi.advanceTimersByTimeAsync(5000);
      expect(backend.data.get(K('ledger'))).toBe('two');
      await vi.advanceTimersByTimeAsync(3100);
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();
    });

    it('keeps the copy of a write the database refused, and the next window to start saves it', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('ledger'), 'posting-0');
      await tick();
      backend.control.failWrites = true;
      device.storage.setItem(K('ledger'), 'posting-1 (never saved)');
      await tick();
      expect(health.problem()).toBe('full');
      await vi.advanceTimersByTimeAsync(20_000);
      expect(backend.data.get(K('ledger'))).toBe('posting-0');
      expect(localStorage.getItem(LIVE('ledger'))).not.toBeNull();

      // The window dies (a crash, a reload) with the write still unsaved; the disk has room again.
      device.dispose();
      backend = Object.assign(fakeBackend(), { data: backend.data, revisions: backend.revisions });
      const reopened = fakeBackend();
      for (const [key, value] of backend.data) reopened.data.set(key, value);
      for (const [key, value] of backend.revisions) reopened.revisions.set(key, value);
      backend = reopened;
      const next = windowOf();
      await next.open();
      expect(next.storage.getItem(K('ledger'))).toBe('posting-1 (never saved)');
      expect(parseRevision(next.inspector.revision('ledger'))).toMatchObject({ n: 2, window: 'w1' });
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('posting-1 (never saved)');
      expect(parseRevision(backend.revisions.get(K('ledger')))).toMatchObject({ n: 2, window: 'w1' });
      // Saved now: the copy has done its work.
      await vi.advanceTimersByTimeAsync(3100);
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();
    });

    it('removes copies left behind by windows that are gone, and keeps recent ones', async () => {
      const now = Date.parse('2026-12-13T08:00:00Z');
      vi.setSystemTime(now);
      backend.data.set(K('ledger'), 'in-the-database');
      backend.revisions.set(K('ledger'), `7:w0:${now - 60_000}`);
      // Saved long ago, its window gone: a leftover.
      localStorage.setItem(REV('ledger'), `7:w0:${now - 60_000}`);
      localStorage.setItem(LIVE('ledger'), `darwas-handover 1\nF 7:w0:${now - 60_000} - 15\nin-the-database\n`);
      // Written two seconds ago by a window that may still be at work (its tick was finished).
      localStorage.setItem(TICK('w0'), String(now - 2000));
      localStorage.setItem(REV('audit'), `3:w0:${now - 2000}`);
      localStorage.setItem(LIVE('audit'), `darwas-handover 1\nF 3:w0:${now - 2000} - 5\nentry\n`);
      // Not a hand-over copy at all.
      localStorage.setItem(LIVE('junk'), '{"state":{},"version":1}');

      const device = windowOf();
      await device.open();
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();
      expect(localStorage.getItem(LIVE('junk'))).toBeNull();
      expect(backend.data.has(K('live:junk'))).toBe(false);
      // The recent one was ahead of the database: this window starts from it and saves it.
      expect(device.storage.getItem(K('audit'))).toBe('entry');
      expect(device.storage.getItem(K('ledger'))).toBe('in-the-database');
      await tick();
      expect(backend.data.get(K('audit'))).toBe('entry');
      expect(backend.revisions.get(K('audit'))).toBe(`3:w0:${now - 2000}`);
    });

    it('degrades to the broadcast when localStorage refuses the hand-over copy', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));
      expect(second.storage.getItem(K('ledger'))).toBeNull();

      const original = Storage.prototype.setItem;
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        if (key.startsWith('darwas:v1:live:')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        original.call(this, key, value);
      });
      expect(() => first.storage.setItem(K('ledger'), 'posting')).not.toThrow();
      spy.mockRestore();
      // Not a storage problem: the write itself is on its way to the database.
      expect(health.problem()).toBeNull();
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();

      expect(second.refresh()).toBe(false);
      expect(second.storage.getItem(K('ledger'))).toBeNull();
      await tick();
      expect(second.storage.getItem(K('ledger'))).toBe('posting');
      expect(heard).toEqual([K('ledger')]);
      // Having missed one hand-over does not stop the next one.
      first.storage.setItem(K('ledger'), 'posting-2');
      await endOfTick();
      expect(second.refresh()).toBe(true);
      expect(second.storage.getItem(K('ledger'))).toBe('posting-2');
    });

    it('makes room for a small store by dropping hand-over copies when localStorage is full', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('ledger'), 'x'.repeat(500));
      const original = Storage.prototype.setItem;
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        // Full for as long as a hand-over copy is in the way.
        if (key === K('numbering') && Object.keys(localStorage).some((k) => k.startsWith('darwas:v1:live:'))) {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        }
        original.call(this, key, value);
      });
      device.storage.setItem(K('numbering'), '{"counters":{"INV-2026":7}}');
      spy.mockRestore();
      expect(localStorage.getItem(K('numbering'))).toBe('{"counters":{"INV-2026":7}}');
      expect(localStorage.getItem(LIVE('ledger'))).toBeNull();
      expect(health.problem()).toBeNull();
    });

    it('never lets the database go back to an older revision', async () => {
      // The first window is slow: its timers are run by hand.
      const held: Array<() => void> = [];
      const slow = windowOf({
        defer: (task) => {
          held.push(task);
          return () => void held.splice(held.indexOf(task), 1);
        },
      });
      const quick = windowOf();
      await Promise.all([slow.open(), quick.open()]);
      quick.storage.getItem(K('restaurant'));

      slow.storage.setItem(K('restaurant'), 'paid');
      await endOfTick();
      quick.refresh();
      quick.storage.setItem(K('restaurant'), 'paid+bumped');
      await tick(); // the quick window's later revision is saved first
      expect(backend.data.get(K('restaurant'))).toBe('paid+bumped');
      const saved = backend.revisions.get(K('restaurant'));

      // The slow window has not looked yet when its own, older write finally goes out.
      const before = backend.transactions.length;
      held.splice(0).forEach((task) => task());
      await drain();
      expect(backend.transactions.length).toBeGreaterThanOrEqual(before);
      expect(backend.data.get(K('restaurant'))).toBe('paid+bumped');
      expect(backend.revisions.get(K('restaurant'))).toBe(saved);
      expect(slow.storage.getItem(K('restaurant'))).toBe('paid+bumped');
      // Counting goes on from the latest revision, whoever wrote it.
      slow.storage.setItem(K('restaurant'), 'paid+bumped+served');
      expect(parseRevision(slow.inspector.revision('restaurant'))).toMatchObject({ n: 3, window: 'w1' });
    });

    it('makes a write computed on stale state lose, instead of replacing what it never saw', async () => {
      backend.data.set(K('ledger'), 'postings-1..5');
      backend.revisions.set(K('ledger'), '5:w0:1');
      const stale = windowOf();
      const current = windowOf();
      await Promise.all([stale.open(), current.open()]);
      const heard: string[] = [];
      stale.subscribe((key) => heard.push(key));
      const conflicts: string[][] = [];
      stale.onConflict((keys) => conflicts.push(keys));

      // The current window posts twice; the stale window hears of neither (its messages are held up).
      const delivered = hub.ports;
      const held = Array.from(delivered);
      for (const port of held) delivered.delete(port);
      current.storage.setItem(K('ledger'), 'postings-1..6');
      await tick();
      current.storage.setItem(K('ledger'), 'postings-1..7');
      await tick();
      expect(backend.revisions.get(K('ledger'))).toMatch(/^7:w2:/);
      const stampBefore = localStorage.getItem(REV('ledger'));

      // It posts on what it still holds (revision 5), without having looked.
      stale.storage.setItem(K('ledger'), 'postings-1..5+mine');
      expect(parseRevision(stale.inspector.revision('ledger'))).toMatchObject({ n: 6, window: 'w1' });
      // Revision 6 does not beat revision 7: the stamp does not go backwards and no copy is left for others to take.
      expect(localStorage.getItem(REV('ledger'))).toBe(stampBefore);
      await tick();
      await drain();

      // The database kept the later revision, and the stale window now holds it too.
      expect(backend.data.get(K('ledger'))).toBe('postings-1..7');
      expect(backend.revisions.get(K('ledger'))).toMatch(/^7:w2:/);
      expect(stale.storage.getItem(K('ledger'))).toBe('postings-1..7');
      expect(heard).toEqual([K('ledger')]);
      expect(conflicts).toEqual([[K('ledger')]]);
      expect(health.problem()).toBeNull();
    });

    it('fetches what the database holds when its own write was left out and nobody told it', async () => {
      const device = windowOf();
      await device.open();
      const heard: string[] = [];
      device.subscribe((key) => heard.push(key));
      // A window that is gone saved a later revision; this one never heard the broadcast.
      backend.data.set(K('ledger'), 'saved-by-a-window-that-is-gone');
      backend.revisions.set(K('ledger'), '5:w0:1');
      localStorage.removeItem(REV('ledger'));
      device.storage.setItem(K('ledger'), 'computed-on-stale-state');
      expect(parseRevision(device.inspector.revision('ledger'))).toMatchObject({ n: 1 });
      await tick();
      await drain();
      expect(backend.data.get(K('ledger'))).toBe('saved-by-a-window-that-is-gone');
      expect(device.storage.getItem(K('ledger'))).toBe('saved-by-a-window-that-is-gone');
      expect(heard).toEqual([K('ledger')]);
    });

    it('agrees on one winner when two windows write the same revision number', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      // Neither sees the other's stamp (two processes writing in the same instant).
      first.storage.setItem(K('ledger'), 'from-w1');
      const stampOfFirst = localStorage.getItem(REV('ledger'))!;
      localStorage.removeItem(REV('ledger'));
      second.storage.setItem(K('ledger'), 'from-w2');
      expect(parseRevision(stampOfFirst)?.n).toBe(1);
      expect(parseRevision(second.inspector.revision('ledger'))?.n).toBe(1);
      await tick();
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('from-w2');
      expect(first.storage.getItem(K('ledger'))).toBe('from-w2');
      expect(second.storage.getItem(K('ledger'))).toBe('from-w2');
    });

    it('hands a large store over as its changes, and a window several steps behind catches up', async () => {
      const limits = { fullLimit: 200, chainLimit: 400, hardLimit: 5000, maxAgeMs: 3000 };
      const till = windowOf({ handover: limits });
      const kitchen = windowOf({ handover: limits });
      const big = (rows: string[]) => JSON.stringify({ state: { rows, pad: 'p'.repeat(1000) }, version: 1 });
      backend.data.set(K('audit'), big(['seed']));
      backend.revisions.set(K('audit'), '1:w0:1');
      await Promise.all([till.open(), kitchen.open()]);

      till.storage.setItem(K('audit'), big(['seed', 'a']));
      till.storage.setItem(K('audit'), big(['seed', 'a', 'b']));
      till.storage.setItem(K('audit'), big(['seed', 'a', 'b', 'c']));
      await endOfTick();
      const copy = localStorage.getItem(LIVE('audit'))!;
      // Three small links, not three megabyte copies.
      expect(copy.length).toBeLessThan(400);
      expect(decodeHandover(copy)!.map((record) => record.kind)).toEqual(['delta', 'delta', 'delta']);

      expect(kitchen.refresh()).toBe(true);
      expect(kitchen.storage.getItem(K('audit'))).toBe(big(['seed', 'a', 'b', 'c']));

      // The kitchen writes next: its link continues the chain, so a third window still at the seed can follow all of it.
      kitchen.storage.setItem(K('audit'), big(['seed', 'a', 'b', 'c', 'd']));
      await endOfTick();
      expect(decodeHandover(localStorage.getItem(LIVE('audit')))!).toHaveLength(4);
      const third = windowOf({ handover: limits, openBackend: async () => backend.api });
      await third.open();
      expect(third.storage.getItem(K('audit'))).toBe(big(['seed', 'a', 'b', 'c', 'd']));
    });

    it('waits for the broadcast when the chain does not reach back to what it holds', async () => {
      const limits = { fullLimit: 50, chainLimit: 30, hardLimit: 60, maxAgeMs: 3000 };
      const writer = windowOf({ handover: limits });
      const reader = windowOf({ handover: limits });
      const big = (tail: string) => `${'p'.repeat(100)}${tail}`;
      backend.data.set(K('ledger'), big(''));
      backend.revisions.set(K('ledger'), '1:w0:1');
      await Promise.all([writer.open(), reader.open()]);
      const heard: string[] = [];
      reader.subscribe((key) => heard.push(key));

      writer.storage.setItem(K('ledger'), big('a'.repeat(20)));
      writer.storage.setItem(K('ledger'), big('a'.repeat(20) + 'b'.repeat(20)));
      // Only the last link fits: the reader, two steps behind, cannot follow it …
      expect(decodeHandover(localStorage.getItem(LIVE('ledger')))!).toHaveLength(1);
      expect(reader.refresh()).toBe(false);
      expect(reader.storage.getItem(K('ledger'))).toBe(big(''));
      // … and gets the value a moment later, when it is saved.
      await tick();
      expect(reader.storage.getItem(K('ledger'))).toBe(big('a'.repeat(20) + 'b'.repeat(20)));
      expect(heard).toEqual([K('ledger')]);
    });

    it('hands over the removal of a key', async () => {
      const first = windowOf();
      const second = windowOf();
      backend.data.set(K('scratch'), 'x');
      await Promise.all([first.open(), second.open()]);
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));
      first.storage.removeItem(K('scratch'));
      await endOfTick();
      expect(second.refresh()).toBe(true);
      expect(second.storage.getItem(K('scratch'))).toBeNull();
      expect(heard).toEqual([K('scratch')]);
      await tick();
      await tick();
      expect(backend.data.has(K('scratch'))).toBe(false);
      expect(first.storage.getItem(K('scratch'))).toBeNull();
    });

    it('gives a store that is loaded for the first time what another window has just written', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      first.storage.setItem(K('construction'), 'seeded-by-the-first-window');
      await endOfTick();
      // The second window imports the construction module now: it must not seed a second time.
      expect(second.storage.getItem(K('construction'))).toBe('seeded-by-the-first-window');
    });

    it('tells every listener of a key it took while one reader was reading it', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      second.storage.getItem(K('restaurant')); // a store of the second window holds the key already
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));
      first.storage.setItem(K('restaurant'), 'order-sent-to-the-kitchen');
      await endOfTick();
      // Before the broadcast arrives, a second reader of the same key loads it (a module evaluated under a second
      // address, a screen that reads the store afresh): the store that already holds the key must hear of it too,
      // or it would keep the old value — the broadcast that follows brings nothing newer.
      expect(second.storage.getItem(K('restaurant'))).toBe('order-sent-to-the-kitchen');
      expect(heard).toEqual([K('restaurant')]);
      await tick();
      await tick();
      expect(heard).toEqual([K('restaurant')]);
      // Reading it again is quiet.
      expect(second.storage.getItem(K('restaurant'))).toBe('order-sent-to-the-kitchen');
      expect(heard).toEqual([K('restaurant')]);
    });

    it('refreshes the small stores in localStorage too', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));
      expect(second.storage.getItem(K('numbering'))).toBeNull();
      first.storage.setItem(K('numbering'), '{"INV":1}');
      expect(second.refresh()).toBe(true);
      expect(heard).toEqual([K('numbering')]);
      expect(second.refresh()).toBe(false);
      // Its own write is not news to it.
      second.storage.setItem(K('numbering'), '{"INV":2}');
      expect(second.refresh()).toBe(false);
      // … but it is to the window that wrote the key before.
      expect(first.refresh()).toBe(true);
    });

    it('works the same way on the localStorage fallback', async () => {
      const noDatabase = { openBackend: () => Promise.reject(new Error('no database')) };
      const first = windowOf(noDatabase);
      const second = windowOf(noDatabase);
      await Promise.all([first.open(), second.open()]);
      const name = K('restaurant');
      const firstOrders = storeOn(first, name, { orders: [] as string[] });
      const secondOrders = storeOn(second, name, { orders: [] as string[] });

      firstOrders.setState({ orders: ['ORD-1'] });
      // No storage event has been delivered.
      expect(secondOrders.getState().orders).toEqual([]);
      expect(second.refresh()).toBe(true);
      expect(secondOrders.getState().orders).toEqual(['ORD-1']);
      expect(second.refresh()).toBe(false);
      expect(second.refresh(['restaurant'])).toBe(false);
      secondOrders.setState((state) => ({ orders: [...state.orders, 'ORD-2'] }));
      expect(first.refresh(['restaurant'])).toBe(true);
      expect(firstOrders.getState().orders).toEqual(['ORD-1', 'ORD-2']);
      // Exactly as before: the fallback writes nothing but the stores themselves.
      expect(Object.keys(localStorage)).toEqual([name]);
    });

    it('looks before every user action, ahead of the handlers of the app', async () => {
      const till = windowOf();
      const kitchen = windowOf({ onUserAction: undefined as never });
      // The kitchen window uses the real page events.
      const real = createDeviceStore({
        openBackend: async () => backend.api,
        openChannel: () => hub.connect(),
        report: health.report,
        problem: health.problem,
        isHidden: () => false,
        windowId: () => 'kitchen',
      });
      opened.push(real);
      void kitchen;
      await Promise.all([till.open(), real.open()]);
      const orders = storeOn(real, K('restaurant'), { orders: [] as string[] });
      const seenByHandler: string[][] = [];
      const button = document.createElement('button');
      document.body.append(button);
      for (const type of ['pointerdown', 'keydown', 'click', 'submit']) {
        button.addEventListener(type, () => seenByHandler.push(orders.getState().orders));
      }

      let n = 0;
      for (const type of ['pointerdown', 'keydown', 'click', 'submit']) {
        till.storage.setItem(K('restaurant'), JSON.stringify({ state: { orders: [`ORD-${++n}`] }, version: 0 }));
        await endOfTick();
        button.dispatchEvent(new Event(type, { bubbles: true }));
      }
      expect(seenByHandler).toEqual([['ORD-1'], ['ORD-2'], ['ORD-3'], ['ORD-4']]);
      button.remove();

      // Detached with the store.
      real.dispose();
      till.storage.setItem(K('restaurant'), JSON.stringify({ state: { orders: ['late'] }, version: 0 }));
      window.dispatchEvent(new Event('pointerdown'));
      expect(orders.getState().orders).toEqual(['ORD-4']);
    });

    it('does nothing while a reset is under way', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      second.storage.getItem(K('ledger'));
      first.storage.setItem(K('ledger'), 'posting');
      second.reset(() => {});
      expect(second.refresh()).toBe(false);
      expect(second.storage.getItem(K('ledger'))).toBeNull();
    });
  });

  describe('two windows that act in the very same instant', () => {
    /** Both windows hold the same saved state of the café store, the ledger and the audit trail. */
    async function twoTills() {
      for (const name of ['restaurant', 'ledger', 'audit']) {
        backend.data.set(K(name), `${name}-0`);
        backend.revisions.set(K(name), '1:w0:1');
      }
      const till = windowOf();
      const kitchen = windowOf();
      await Promise.all([till.open(), kitchen.open()]);
      const heard: string[] = [];
      till.subscribe((key) => heard.push(key));
      const conflicts: string[][] = [];
      till.onConflict((keys) => conflicts.push(keys));
      const kitchenConflicts: string[][] = [];
      kitchen.onConflict((keys) => kitchenConflicts.push(keys));
      return { till, kitchen, heard, conflicts, kitchenConflicts };
    }
    /** What the two processes do when neither has seen the other's write: each stamps over the other. */
    const unseen = (name: string, write: () => void) => {
      const stamp = localStorage.getItem(REV(name));
      const copy = localStorage.getItem(LIVE(name));
      write();
      return () => {
        if (stamp === null) localStorage.removeItem(REV(name));
        else localStorage.setItem(REV(name), stamp);
        if (copy === null) localStorage.removeItem(LIVE(name));
        else localStorage.setItem(LIVE(name), copy);
      };
    };

    it('loses the whole action, never a part of it: the payment that lost its order takes back its postings and its audit entry', async () => {
      const { till, kitchen, heard, conflicts, kitchenConflicts } = await twoTills();

      // The till takes a payment: order, postings, audit entry — one action, one tick.
      const restore = unseen('restaurant', () => {
        till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
        till.storage.setItem(K('ledger'), 'ledger-0+postings');
        till.storage.setItem(K('audit'), 'audit-0+payment');
      });
      // In the same instant the kitchen bumps a ticket; it has not seen the till's write (two processes).
      restore();
      kitchen.storage.setItem(K('restaurant'), 'restaurant-0+bumped');
      expect(parseRevision(till.inspector.revision('restaurant'))).toMatchObject({ n: 2, window: 'w1' });
      expect(parseRevision(kitchen.inspector.revision('restaurant'))).toMatchObject({ n: 2, window: 'w2' });

      await tick();
      await tick();
      await tick();
      // The kitchen's write of the order won. The payment did not survive in part: the till's ledger and audit
      // trail are back to what they were, in both windows and in the database.
      for (const device of [till, kitchen]) {
        expect(device.storage.getItem(K('restaurant'))).toBe('restaurant-0+bumped');
        expect(device.storage.getItem(K('ledger'))).toBe('ledger-0');
        expect(device.storage.getItem(K('audit'))).toBe('audit-0');
      }
      expect(backend.data.get(K('restaurant'))).toBe('restaurant-0+bumped');
      expect(backend.data.get(K('ledger'))).toBe('ledger-0');
      expect(backend.data.get(K('audit'))).toBe('audit-0');
      // The till's stores were told to reload all three, and the till knows an action was undone.
      expect(heard.sort()).toEqual([K('audit'), K('ledger'), K('restaurant')]);
      expect(conflicts).toEqual([[K('restaurant'), K('ledger'), K('audit')]]);
      expect(kitchenConflicts).toEqual([]);
      // The device is healthy and nothing is left to save.
      expect(health.problem()).toBeNull();
      const before = backend.transactions.length;
      await tick();
      expect(backend.transactions).toHaveLength(before);
    });

    it('keeps the action of the window that wins every key it wrote', async () => {
      const { till, kitchen, conflicts, kitchenConflicts } = await twoTills();
      // The kitchen (w2) bumps first; the till (w1) pays in the same instant without having seen it.
      const restore = unseen('restaurant', () => kitchen.storage.setItem(K('restaurant'), 'restaurant-0+bumped'));
      restore();
      till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
      till.storage.setItem(K('ledger'), 'ledger-0+postings');
      // Same count, and w2 orders after w1: the kitchen wins the order again, so the till's posting goes too.
      await tick();
      await tick();
      await tick();
      for (const device of [till, kitchen]) {
        expect(device.storage.getItem(K('restaurant'))).toBe('restaurant-0+bumped');
        expect(device.storage.getItem(K('ledger'))).toBe('ledger-0');
      }
      expect(conflicts).toHaveLength(1);
      expect(kitchenConflicts).toEqual([]);
    });

    it('does not take anything back when the other window built on this one (the ordinary case)', async () => {
      const { till, kitchen, heard, conflicts } = await twoTills();
      till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
      till.storage.setItem(K('ledger'), 'ledger-0+postings');
      await endOfTick();
      kitchen.refresh(); // the kitchen looks before it acts
      kitchen.storage.setItem(K('restaurant'), 'restaurant-0+paid+bumped');
      await tick();
      await tick();
      expect(till.storage.getItem(K('restaurant'))).toBe('restaurant-0+paid+bumped');
      expect(till.storage.getItem(K('ledger'))).toBe('ledger-0+postings');
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+postings');
      expect(conflicts).toEqual([]);
      expect(heard).toEqual([K('restaurant')]);
    });

    it('takes nothing back for a clash that comes to light long after the action', async () => {
      const { till, kitchen, conflicts } = await twoTills();
      const held: Array<() => void> = [];
      // A third window that saves late: its timers are run by hand.
      const late = windowOf({
        defer: (task) => {
          held.push(task);
          return () => void held.splice(held.indexOf(task), 1);
        },
      });
      await late.open();
      void kitchen;
      const restore = unseen('restaurant', () => {
        till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
        till.storage.setItem(K('ledger'), 'ledger-0+postings');
      });
      restore();
      late.storage.setItem(K('restaurant'), 'restaurant-0+late');
      await tick();
      await vi.advanceTimersByTimeAsync(2000);
      // Two seconds on, other work may rest on the till's postings: the order goes to the later revision, the rest stays.
      held.splice(0).forEach((task) => task());
      await tick();
      expect(till.storage.getItem(K('restaurant'))).toBe('restaurant-0+late');
      expect(till.storage.getItem(K('ledger'))).toBe('ledger-0+postings');
      expect(conflicts).toEqual([]);
    });

    it('still takes the whole action back when its refused write loses long after it was made', async () => {
      const { till, kitchen, conflicts, kitchenConflicts } = await twoTills();
      // The till takes a payment, but the device refuses the write (the disk is full) …
      backend.control.failWrites = true;
      const restore = unseen('restaurant', () => {
        till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
        till.storage.setItem(K('ledger'), 'ledger-0+postings');
      });
      await tick();
      expect(health.problem()).toBe('full');
      expect(backend.data.get(K('ledger'))).toBe('ledger-0');
      // … and two seconds on, the device takes writes again: the kitchen, which never saw the payment, bumps a ticket.
      await vi.advanceTimersByTimeAsync(2000);
      backend.control.failWrites = false;
      restore();
      kitchen.storage.setItem(K('restaurant'), 'restaurant-0+bumped');
      await tick();
      await tick();
      await tick();
      // The kitchen's bump stands. The payment never reached the device, so it is taken back whole — not left as
      // postings without a paid order.
      for (const device of [till, kitchen]) {
        expect(device.storage.getItem(K('restaurant'))).toBe('restaurant-0+bumped');
        expect(device.storage.getItem(K('ledger'))).toBe('ledger-0');
      }
      expect(backend.data.get(K('restaurant'))).toBe('restaurant-0+bumped');
      expect(backend.data.get(K('ledger'))).toBe('ledger-0');
      expect(conflicts).toEqual([[K('restaurant'), K('ledger')]]);
      expect(kitchenConflicts).toEqual([]);
      expect(health.problem()).toBeNull();
      // Nothing of the payment is retried later.
      await vi.advanceTimersByTimeAsync(10_000);
      expect(backend.data.get(K('ledger'))).toBe('ledger-0');
      expect(backend.data.get(K('restaurant'))).toBe('restaurant-0+bumped');
    });

    it('takes back a saved action, and says so, when a refused write of another window replaces it seconds later', async () => {
      for (const name of ['restaurant', 'ledger']) {
        backend.data.set(K(name), `${name}-0`);
        backend.revisions.set(K(name), '1:w0:1');
      }
      let refuse = false;
      const quota = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      const till = windowOf(); // w1
      // w2, opened later: its writes order after the till's at the same count.
      const office = windowOf({
        openBackend: async () => ({ ...backend.api, writeMany: (writes) => (refuse ? Promise.reject(quota()) : backend.api.writeMany(writes)) }),
      });
      await Promise.all([till.open(), office.open()]);
      const tillConflicts: string[][] = [];
      till.onConflict((keys) => tillConflicts.push(keys));
      // The office posts to the ledger; the device refuses the write, and localStorage its hand-over copy.
      refuse = true;
      office.storage.setItem(K('ledger'), 'ledger-0+office');
      await tick();
      localStorage.removeItem(LIVE('ledger'));
      // The till takes a payment — order and postings, one action. It sees that the office is ahead, but not what it wrote.
      expect(till.refresh()).toBe(false);
      till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
      till.storage.setItem(K('ledger'), 'ledger-0+till');
      await tick();
      await tick();
      expect(backend.data.get(K('restaurant'))).toBe('restaurant-0+paid');
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+till');
      // Seconds later the device takes writes again and the office's retry lands over the till's postings.
      await vi.advanceTimersByTimeAsync(3000);
      refuse = false;
      await vi.advanceTimersByTimeAsync(5000);
      await tick();
      await tick();
      await tick();
      // The payment is not left as a paid order without postings: it goes whole, and the till is told.
      for (const device of [till, office]) {
        expect(device.storage.getItem(K('ledger'))).toBe('ledger-0+office');
        expect(device.storage.getItem(K('restaurant'))).toBe('restaurant-0');
      }
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+office');
      expect(backend.data.get(K('restaurant'))).toBe('restaurant-0');
      expect(tillConflicts).toEqual([[K('ledger'), K('restaurant')]]);
      expect(health.problem()).toBeNull();
    });

    it('leaves a key alone once something has been written on top of it', async () => {
      for (const name of ['restaurant', 'ledger', 'audit']) {
        backend.data.set(K(name), `${name}-0`);
        backend.revisions.set(K(name), '1:w0:1');
      }
      const till = windowOf();
      // The kitchen saves late: its timers are run by hand.
      const held: Array<() => void> = [];
      const kitchen = windowOf({
        defer: (task) => {
          held.push(task);
          return () => void held.splice(held.indexOf(task), 1);
        },
      });
      await Promise.all([till.open(), kitchen.open()]);
      const conflicts: string[][] = [];
      till.onConflict((keys) => conflicts.push(keys));

      const restore = unseen('restaurant', () => {
        till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
        till.storage.setItem(K('ledger'), 'ledger-0+postings');
        till.storage.setItem(K('audit'), 'audit-0+payment');
      });
      restore();
      kitchen.storage.setItem(K('restaurant'), 'restaurant-0+bumped');
      // Before the clash comes to light, the till posts again (a new tick) on top of its own ledger.
      await tick();
      till.storage.setItem(K('ledger'), 'ledger-0+postings+more');
      await tick();
      held.splice(0).forEach((task) => task());
      await tick();
      await tick();
      expect(till.storage.getItem(K('restaurant'))).toBe('restaurant-0+bumped');
      expect(till.storage.getItem(K('ledger'))).toBe('ledger-0+postings+more');
      expect(till.storage.getItem(K('audit'))).toBe('audit-0');
      expect(conflicts).toEqual([[K('restaurant'), K('audit')]]);
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+postings+more');
      expect(backend.data.get(K('audit'))).toBe('audit-0');
    });

    it('takes a new key back to not being there', async () => {
      const { till, kitchen } = await twoTills();
      const restore = unseen('restaurant', () => {
        till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
        till.storage.setItem(K('receipts'), 'RC-1');
      });
      restore();
      kitchen.storage.setItem(K('restaurant'), 'restaurant-0+bumped');
      await tick();
      await tick();
      await tick();
      expect(till.storage.getItem(K('receipts'))).toBeNull();
      expect(kitchen.storage.getItem(K('receipts'))).toBeNull();
      expect(backend.data.has(K('receipts'))).toBe(false);
    });
  });

  describe('when the page is hidden or goes away', () => {
    /** The page events of one window, fired by the test (`pagehide` would reach every window of the test). */
    function hideable() {
      let hide: () => void = () => {
        throw new Error('the device store did not ask to hear when the page is hidden');
      };
      return {
        onHide: (flush: () => void) => {
          hide = flush;
          return () => {};
        },
        hide: () => hide(),
      };
    }
    /** Both windows hold the same saved café store, ledger and audit trail. */
    function seed(...names: string[]) {
      for (const name of names) {
        backend.data.set(K(name), `${name}-0`);
        backend.revisions.set(K(name), '1:w0:1');
      }
    }

    it('writes what it has not saved blind — put at once, without reading the stored revisions — when it holds the latest revision of every key', async () => {
      const page = hideable();
      const device = windowOf({ onHide: page.onHide });
      await device.open();
      device.storage.setItem(K('restaurant'), 'paid');
      device.storage.setItem(K('ledger'), 'postings');
      page.hide();
      expect(backend.transactions).toEqual([{ put: { [K('restaurant')]: 'paid', [K('ledger')]: 'postings' }, deleted: [] }]);
      expect(backend.modes).toEqual(['blind']);
      await drain();
      expect(backend.data.get(K('ledger'))).toBe('postings');
      expect(backend.revisions.get(K('ledger'))).toBe(device.inspector.revision('ledger'));
      // Nothing is left to save, and the timer that was set for it writes nothing.
      await tick();
      expect(backend.transactions).toHaveLength(1);
    });

    it('withdraws a guarded save still waiting for the database, and writes its keys again blind', async () => {
      const page = hideable();
      const device = windowOf({ onHide: page.onHide });
      await device.open();
      const hold = gate();
      backend.control.holdWrites = hold.promise;
      device.storage.setItem(K('ledger'), 'postings');
      await tick(); // the write-behind save is on its way, and waits (in a browser: for its read of the stored revision)
      expect(backend.modes).toEqual(['guarded']);

      page.hide();
      expect(backend.modes).toEqual(['guarded', 'blind']);
      expect(backend.transactions[1]).toEqual({ put: { [K('ledger')]: 'postings' }, deleted: [] });
      await drain();
      expect(backend.data.get(K('ledger'))).toBe('postings');
      hold.release();
      await drain();
      // The withdrawn save failed on purpose: no storage problem, nothing to retry, no new connection.
      expect(health.seen).toEqual([]);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(backend.transactions).toHaveLength(2);
      await device.flush();
    });

    it('does nothing when everything is saved', async () => {
      const page = hideable();
      const device = windowOf({ onHide: page.onHide });
      await device.open();
      device.storage.setItem(K('ledger'), 'postings');
      await tick();
      page.hide();
      expect(backend.transactions).toHaveLength(1);
    });

    it('takes, before it writes, what another window wrote; an action of its own that this overrides is taken back whole and said so in the same task', async () => {
      seed('restaurant', 'ledger', 'audit');
      const page = hideable();
      const till = windowOf({ onHide: page.onHide });
      const kitchen = windowOf();
      await Promise.all([till.open(), kitchen.open()]);
      const conflicts: string[][] = [];
      till.onConflict((keys) => conflicts.push(keys));
      // The till takes a payment; in the same instant the kitchen bumps the ticket, not having seen the payment.
      till.storage.setItem(K('restaurant'), 'restaurant-0+paid');
      till.storage.setItem(K('ledger'), 'ledger-0+postings');
      till.storage.setItem(K('audit'), 'audit-0+payment');
      localStorage.removeItem(REV('restaurant'));
      localStorage.removeItem(LIVE('restaurant'));
      kitchen.storage.setItem(K('restaurant'), 'restaurant-0+bumped');
      await endOfTick();

      page.hide();
      expect(conflicts).toEqual([[K('restaurant'), K('ledger'), K('audit')]]);
      expect(till.storage.getItem(K('restaurant'))).toBe('restaurant-0+bumped');
      expect(till.storage.getItem(K('ledger'))).toBe('ledger-0');
      // What it holds now is the latest of every key: the kitchen's bump and its own withdrawals, blind.
      expect(backend.modes).toEqual(['blind']);
      expect(backend.transactions[0]).toEqual({
        put: { [K('restaurant')]: 'restaurant-0+bumped', [K('ledger')]: 'ledger-0', [K('audit')]: 'audit-0' },
        deleted: [],
      });
      await tick();
      await tick();
      for (const name of ['ledger', 'audit']) expect(backend.data.get(K(name))).toBe(`${name}-0`);
      expect(backend.data.get(K('restaurant'))).toBe('restaurant-0+bumped');
      expect(conflicts).toHaveLength(1);
    });

    it('takes back whole, at once, an action with a write that was out of date when it was made — even when it cannot see the later value', async () => {
      seed('ledger', 'audit');
      const page = hideable();
      const till = windowOf({ onHide: page.onHide });
      const office = windowOf();
      await Promise.all([till.open(), office.open()]);
      const conflicts: string[][] = [];
      till.onConflict((keys) => conflicts.push(keys));
      // The office posts; localStorage refuses its hand-over copy: the till sees that the office is ahead, not what it wrote.
      office.storage.setItem(K('ledger'), 'ledger-0+office');
      localStorage.removeItem(LIVE('ledger'));
      await endOfTick();
      // The till posts on what it still holds (no user action made it look): its posting is out of date as it is made.
      till.storage.setItem(K('ledger'), 'ledger-0+till');
      till.storage.setItem(K('audit'), 'audit-0+till');

      page.hide();
      expect(conflicts).toEqual([[K('ledger'), K('audit')]]);
      expect(till.storage.getItem(K('ledger'))).toBe('ledger-0');
      expect(till.storage.getItem(K('audit'))).toBe('audit-0');
      // The audit trail goes back blind. The ledger does not go blind over the office's later revision: guarded.
      expect(backend.modes).toEqual(['blind', 'guarded']);
      expect(backend.transactions[0]).toEqual({ put: { [K('audit')]: 'audit-0' }, deleted: [] });
      await tick();
      await tick();
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+office');
      expect(backend.data.get(K('audit'))).toBe('audit-0');
      expect(till.storage.getItem(K('ledger'))).toBe('ledger-0+office');
      expect(conflicts).toHaveLength(1);
      expect(health.problem()).toBeNull();
    });

    it('keeps the guarded save when another window built on its write and could not leave a copy: that window carries it', async () => {
      seed('ledger', 'audit');
      const page = hideable();
      const a = windowOf({ onHide: page.onHide });
      const b = windowOf();
      await Promise.all([a.open(), b.open()]);
      const conflicts: string[][] = [];
      a.onConflict((keys) => conflicts.push(keys));
      a.storage.setItem(K('ledger'), 'ledger-0+a');
      a.storage.setItem(K('audit'), 'audit-0+a');
      await endOfTick();
      expect(b.refresh()).toBe(true);
      b.storage.setItem(K('ledger'), 'ledger-0+a+b');
      localStorage.removeItem(LIVE('ledger'));

      page.hide();
      // Not blind, and not in part: the whole action keeps the guarded save.
      expect(backend.modes).toEqual(['guarded']);
      expect(backend.transactions[0]).toEqual({ put: { [K('ledger')]: 'ledger-0+a', [K('audit')]: 'audit-0+a' }, deleted: [] });
      await tick();
      await tick();
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+a+b');
      expect(backend.data.get(K('audit'))).toBe('audit-0+a');
      expect(a.storage.getItem(K('ledger'))).toBe('ledger-0+a+b');
      expect(conflicts).toEqual([]);
    });

    it('tells the other windows at once, value included: a window takes a write whose hand-over copy was refused, and saves it too', async () => {
      const page = hideable();
      // The page goes away before its own save commits: its writes never settle.
      const leaving = windowOf({ onHide: page.onHide, openBackend: async () => ({ ...backend.api, writeMany: () => new Promise<never>(() => {}) }) });
      const staying = windowOf();
      await Promise.all([leaving.open(), staying.open()]);
      expect(staying.storage.getItem(K('ledger'))).toBeNull();
      const heard: string[] = [];
      staying.subscribe((key) => heard.push(key));
      const original = Storage.prototype.setItem;
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        if (key.startsWith('darwas:v1:live:')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        original.call(this, key, value);
      });
      leaving.storage.setItem(K('ledger'), 'posting');
      spy.mockRestore();
      await endOfTick();
      expect(staying.refresh()).toBe(false); // no copy to take

      page.hide();
      expect(hub.sent.at(-1)).toMatchObject({ type: 'saving', keys: [K('ledger')], values: { [K('ledger')]: 'posting' } });
      await drain();
      expect(staying.storage.getItem(K('ledger'))).toBe('posting');
      expect(heard).toEqual([K('ledger')]);
      expect(staying.inspector.revision('ledger')).toBe(leaving.inspector.revision('ledger'));
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('posting');
    });

    it('a window that holds a later revision than one written blind saves its own again', async () => {
      seed('ledger');
      // Two processes: neither sees the other's stamp in time, and neither hears the other's broadcast in time.
      const hubA = fakeHub();
      const hubB = fakeHub();
      const page = hideable();
      const held: Array<() => void> = [];
      const a = windowOf({
        onHide: page.onHide,
        openChannel: () => hubA.connect(),
        // A does not save before its page is hidden.
        defer: (task) => {
          held.push(task);
          return () => void held.splice(held.indexOf(task), 1);
        },
      });
      const b = windowOf({ openChannel: () => hubB.connect() });
      await Promise.all([a.open(), b.open()]);
      a.storage.setItem(K('ledger'), 'ledger-0+a');
      const stampOfA = localStorage.getItem(REV('ledger'))!;
      localStorage.removeItem(REV('ledger'));
      b.storage.setItem(K('ledger'), 'ledger-0+b'); // the same count; w2 orders after w1: B's is the later revision
      await b.flush();
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+b');
      localStorage.setItem(REV('ledger'), stampOfA); // what A's process still sees

      page.hide();
      expect(backend.modes.at(-1)).toBe('blind');
      await drain();
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+a'); // for a moment, the older revision
      // A's announcement reaches B.
      const saving = hubA.sent.find((message) => message.type === 'saving')!;
      hubB.connect().post(saving);
      await drain();
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('ledger-0+b');
      expect(backend.revisions.get(K('ledger'))).toBe(b.inspector.revision('ledger'));
      expect(b.storage.getItem(K('ledger'))).toBe('ledger-0+b');
    });
  });

  describe('a reset that could not finish', () => {
    it('is finished by the next window to open', async () => {
      const device = windowOf();
      await device.open();
      device.storage.setItem(K('ledger'), 'before-the-reset');
      device.storage.setItem(K('auth'), 'users');
      await device.putCold('audit-1', 'segment');
      await tick();

      // The database will not be wiped (the connection is dead and cannot be reopened).
      Object.assign(backend.api, { clear: () => Promise.reject(new DOMException('Connection lost.', 'UnknownError')) });
      const done = vi.fn();
      device.reset(done);
      await drain();
      expect(done).toHaveBeenCalledTimes(1);
      expect(backend.data.get(K('ledger'))).toBe('before-the-reset');
      expect(localStorage.getItem(RESET_MARKER)).not.toBeNull();
      device.dispose();

      // The page comes up again: the wipe happens before anything is loaded.
      const healthy = fakeBackend();
      for (const [key, value] of backend.data) healthy.data.set(key, value);
      for (const [key, value] of backend.revisions) healthy.revisions.set(key, value);
      backend = healthy;
      const next = windowOf();
      await next.open();
      expect(backend.control.cleared).toBe(1);
      expect(next.storage.getItem(K('ledger'))).toBeNull();
      expect(await next.getCold('audit-1')).toBeNull();
      expect(next.inspector.keys()).toEqual([]);
      expect(localStorage.getItem(RESET_MARKER)).toBeNull();
    });

    it('tries a new connection before it gives up', async () => {
      const replacement = fakeBackend();
      const openBackend = vi.fn<() => Promise<DeviceBackend>>().mockResolvedValueOnce(backend.api).mockResolvedValue(replacement.api);
      const device = windowOf({ openBackend });
      await device.open();
      replacement.data.set(K('ledger'), 'still-there');
      Object.assign(backend.api, { clear: () => Promise.reject(new DOMException('Connection lost.', 'UnknownError')) });
      const done = vi.fn();
      device.reset(done);
      await drain();
      expect(done).toHaveBeenCalledTimes(1);
      expect(replacement.control.cleared).toBe(1);
      expect(replacement.data.size).toBe(0);
      expect(localStorage.getItem(RESET_MARKER)).toBeNull();
    });

    it('starts a window again when the wipe happened while it was opening', async () => {
      const opening = gate();
      const device = windowOf({ openBackend: () => opening.promise.then(() => backend.api) });
      backend.data.set(K('ledger'), 'about-to-be-wiped');
      const ready = device.open();
      const other = hub.connect();
      other.post({ type: 'reset-start' });
      other.post({ type: 'reset' });
      await drain();
      expect(device.reload).not.toHaveBeenCalled();
      opening.release();
      await ready;
      expect(device.reload).toHaveBeenCalledTimes(1);
      // Nothing it does before the page is replaced is saved.
      device.storage.setItem(K('ledger'), 'stale');
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('about-to-be-wiped');
    });
  });

  describe('opening on time', () => {
    it('has one deadline for opening and loading together', async () => {
      const loading = gate();
      const slow: DeviceBackend = { ...backend.api, getAll: () => loading.promise.then(() => []) };
      let opens = 0;
      const device = windowOf({
        openBackend: async () => {
          // The database opens after two seconds, then takes for ever to read.
          opens += 1;
          await new Promise((resolve) => setTimeout(resolve, 2000));
          return slow;
        },
      });
      let done = false;
      void device.open().then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(2900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(done).toBe(true);
      expect(opens).toBe(1);
      expect(device.backendKind()).toBe('localStorage');
      loading.release();
      await drain();
      expect(backend.control.closed).toBe(true);
    });
  });
});
