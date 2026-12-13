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
import type { StorageProblem } from '../lib/storageHealth';

const K = (name: string) => `darwas:v1:${name}`;

/* ------------------------------ test doubles ------------------------------ */

interface FakeTransaction {
  put: Record<string, string>;
  deleted: string[];
}

/** An in-memory database that records every write transaction and can be made to stall or refuse. */
function fakeBackend() {
  const data = new Map<string, string>();
  const transactions: FakeTransaction[] = [];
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
    getAll: async () => Array.from(data).filter(([key]) => !key.startsWith(COLD_PREFIX)),
    getMany: async (keys) => {
      control.reads += 1;
      if (control.holdReads) await control.holdReads;
      return keys.map((key) => data.get(key) ?? null);
    },
    putMany: (entries, alsoDelete = []) => {
      // Recorded synchronously: the facade must have started the transaction by the time `putMany` returns.
      transactions.push({ put: Object.fromEntries(entries), deleted: [...alsoDelete] });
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
    deleteMany: async (keys) => {
      for (const key of keys) data.delete(key);
    },
    clear: async () => {
      control.cleared += 1;
      data.clear();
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
  return { api, data, transactions, control };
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

  /** One browser window of the device under test. */
  function windowOf(overrides: Partial<DeviceStoreDeps> = {}): DeviceStore & { reload: ReturnType<typeof vi.fn> } {
    const reload = vi.fn();
    const store = createDeviceStore({
      openBackend: async () => backend.api,
      openChannel: () => hub.connect(),
      report: health.report,
      problem: health.problem,
      isHidden: () => false,
      reload,
      ...overrides,
    });
    opened.push(store);
    return Object.assign(store, { reload });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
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
      expect(Object.keys(localStorage).sort()).toEqual([...LOCAL_ONLY_KEYS, 'someone-else'].sort());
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
      replacement.data.set(K('ledger'), 'posting-by-other-window');
      replacement.data.set(K('restaurant'), 'orders-by-other-window');
      replacement.data.set(K('logistics'), 'trips-by-other-window');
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
    it('tells the other window after the flush; it reads the database and notifies its listeners', async () => {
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

      expect(hub.sent).toEqual([{ type: 'changed', keys: [K('restaurant'), K('audit')] }]);
      expect(heard).toEqual([K('restaurant'), K('audit')]);
      expect(kds.storage.getItem(K('restaurant'))).toBe('ticket-sent');
      expect(echoed).toEqual([]);
      // The receiving window only read; it wrote nothing back.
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

    it('lets a window keep its own unsaved write and ignore the remote value', async () => {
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
      // Only the first window's flush runs; the second still holds its write.
      await tick();
      expect(backend.data.get(K('ledger'))).toBe('from-first');
      expect(hub.sent).toEqual([{ type: 'changed', keys: [K('ledger')] }]);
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

    it('lets a write made while the remote value was being read win', async () => {
      const first = windowOf();
      const second = windowOf();
      await Promise.all([first.open(), second.open()]);
      const heard: string[] = [];
      second.subscribe((key) => heard.push(key));

      const reading = gate();
      backend.control.holdReads = reading.promise;
      first.storage.setItem(K('ledger'), 'from-first');
      first.storage.setItem(K('audit'), 'entry');
      await tick();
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
      expect(first.storage.getItem(K('ledger'))).toBe('typed-meanwhile');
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
      expect(Object.keys(localStorage)).toEqual(['not-ours']);
      await drain();

      expect(done).toHaveBeenCalledTimes(1);
      expect(backend.control.cleared).toBe(1);
      expect(backend.data.size).toBe(0);
      expect(device.storage.getItem(K('ledger'))).toBeNull();

      // Whatever the dying page still writes is not saved.
      device.storage.setItem(K('ledger'), 'late');
      device.storage.setItem(K('auth'), 'late');
      await device.putCold('audit-1', 'late');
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
});
