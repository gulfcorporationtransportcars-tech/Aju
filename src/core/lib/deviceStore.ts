/**
 * Device store — where the platform's data lives on this device.
 *
 * Zustand stores hydrate synchronously while their module is imported, so
 * this is a synchronous facade over an asynchronous database:
 *
 *  - `openDeviceStore()` (awaited once in `main.tsx`, before any store module
 *    is imported) opens IndexedDB database `darwas`, loads every warm key into
 *    an in-memory map and moves data left in `localStorage` by earlier
 *    versions into the database.
 *  - Reads come from the map. Writes update the map at once and are flushed
 *    write-behind: everything written in one tick lands in ONE transaction
 *    (a sector store, the ledger and the audit trail changed by one action are
 *    saved together or not at all).
 *  - After a flush the changed keys are broadcast to the other windows of the
 *    device, which read them from the database and tell their listeners
 *    (`syncAcrossTabs` rehydrates the store).
 *  - `settings`, `auth` and `numbering` stay in `localStorage`: they are small
 *    and are read before boot (language / theme) or must be shared
 *    synchronously between windows (document sequences).
 *  - Cold keys (`darwas:v1:archive:…`) are kept on the device but never held
 *    in memory — the audit archive lives there.
 *
 * If the database cannot be opened (no IndexedDB, private mode, a test
 * runner) nothing changes from the caller's point of view: every key is read
 * from and written to `localStorage`.
 */
import type { StateStorage } from 'zustand/middleware';
import { COLD_PREFIX, openIndexedDbBackend, type DeviceBackend } from './deviceBackend';
import { reportStorageProblem, storageProblem, type StorageProblem } from './storageHealth';

export { COLD_PREFIX, type DeviceBackend };

/** Every key the platform owns starts with this. */
export const DEVICE_KEY_PREFIX = 'darwas:';
const VERSIONED_PREFIX = 'darwas:v1:';
/** Keys that stay in `localStorage` even when the database is open. */
export const LOCAL_ONLY_KEYS: readonly string[] = ['settings', 'auth', 'numbering'].map((name) => `${VERSIONED_PREFIX}${name}`);
const LOCAL_ONLY = new Set(LOCAL_ONLY_KEYS);
const PROBE_KEY = `${VERSIONED_PREFIX}__probe`;
const CHANNEL_NAME = 'darwas:v1:device';

/* --------------------------------- contracts ------------------------------ */

/** What windows of one device tell each other. */
export type DeviceMessage =
  | { type: 'changed'; keys: string[] }
  /** A reset has begun: stop writing. */
  | { type: 'reset-start' }
  /** The device was wiped: start again from the fresh state. */
  | { type: 'reset' };

export interface DeviceChannel {
  post(message: DeviceMessage): void;
  listen(handler: (message: DeviceMessage) => void): void;
  close(): void;
}

export type DeviceBackendKind = 'indexeddb' | 'localStorage' | 'memory' | (string & {});

/** Synchronous storage handed to Zustand's `createJSONStorage`. */
export interface DeviceStateStorage extends StateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Read-only view for testers (`window.__darwasDeviceStore` in development). */
export interface DeviceInspector {
  /** `indexeddb` when the database is open, otherwise `localStorage` (or `memory` when the browser has neither). */
  readonly backend: DeviceBackendKind;
  /** The saved JSON of a store, by full key (`darwas:v1:ledger`) or store name (`ledger`). */
  get(key: string): string | null;
  /** Every saved key, wherever it lives (cold keys excluded). */
  keys(): string[];
  /** Characters saved per key. */
  sizes(): Record<string, number>;
  /** Resolves once every queued write has reached the database. */
  flush(): Promise<void>;
  getCold(key: string): Promise<string | null>;
  listColdKeys(prefix?: string): Promise<string[]>;
}

export interface DeviceStore {
  /** Open the database and load it into memory. Never rejects, never hangs; safe to call again. */
  open(): Promise<void>;
  readonly storage: DeviceStateStorage;
  /** Hear about database keys another window changed (after this window's copy was updated). */
  subscribe(listener: (key: string) => void): () => void;
  /** Flush queued writes now; resolves when nothing is queued or in flight. Never rejects. */
  flush(): Promise<void>;
  putCold(key: string, value: string): Promise<void>;
  getCold(key: string): Promise<string | null>;
  listColdKeys(prefix?: string): Promise<string[]>;
  /** Wipe every platform key (localStorage, this window's sessionStorage, database, cold keys), then call `done`. */
  reset(done: () => void): void;
  backendKind(): DeviceBackendKind;
  readonly inspector: DeviceInspector;
  /** Detach from the page and the database (tests). */
  dispose(): void;
}

export interface DeviceStoreDeps {
  /** `localStorage`, or a stand-in when the browser has none. */
  local: () => Storage;
  openBackend: () => Promise<DeviceBackend>;
  /** `null` when windows cannot talk to each other — the store then stays on `localStorage`. */
  openChannel: () => DeviceChannel | null;
  /** This window's `sessionStorage` (a reset clears the platform's keys there too), or `null`. */
  session: () => Storage | null;
  report: (problem: StorageProblem | null) => void;
  problem: () => StorageProblem | null;
  /** Run `task` after `ms` in a later macrotask; returns a canceller. */
  defer: (task: () => void, ms: number) => () => void;
  isHidden: () => boolean;
  /** Call `flush` whenever the page is hidden or unloaded; returns the unsubscriber. */
  onHide: (flush: () => void) => () => void;
  /**
   * Call `restart` when the browser brings this page back from its back/forward cache: the page was frozen
   * with what it held then, and must not write that over what the device holds now. Returns the unsubscriber.
   */
  onRestore: (restart: () => void) => () => void;
  /** Start the page again from what the device holds (after another window wiped it, or after a restore). */
  reload: () => void;
  /** How long opening (and loading) the database may take before falling back. */
  openTimeoutMs: number;
  /** How long after a failed flush to try again when nothing else is written. */
  retryMs: number;
  /** How long writes stay switched off after a reset if the page does not navigate away. */
  sealMs: number;
}

/* -------------------------------- localStorage ---------------------------- */

const memoryMap = new Map<string, string>();
/** Stand-in for a browser without `localStorage`: lives as long as the page. */
const memoryStorage: Storage = {
  get length() {
    return memoryMap.size;
  },
  clear: () => memoryMap.clear(),
  getItem: (key) => memoryMap.get(key) ?? null,
  key: (index) => Array.from(memoryMap.keys())[index] ?? null,
  removeItem: (key) => void memoryMap.delete(key),
  setItem: (key, value) => void memoryMap.set(key, value),
};

function resolveLocalStorage(): Storage {
  let local: Storage | null = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) local = window.localStorage;
  } catch {
    /* private mode / storage disabled → fall back to memory */
  }
  if (!local) {
    if (typeof window !== 'undefined') reportStorageProblem('unavailable');
    return memoryStorage;
  }
  try {
    local.setItem(PROBE_KEY, '1');
    local.removeItem(PROBE_KEY);
  } catch {
    // Readable but full: keep reading what is saved; refused writes are reported as they happen.
    reportStorageProblem('full');
  }
  return local;
}

function openBroadcastChannel(): DeviceChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  const channel = new BroadcastChannel(CHANNEL_NAME);
  return {
    post: (message) => channel.postMessage(message),
    listen: (handler) => {
      channel.onmessage = (event: MessageEvent<DeviceMessage>) => handler(event.data);
    },
    close: () => channel.close(),
  };
}

function defaultDeps(): DeviceStoreDeps {
  return {
    local: resolveLocalStorage,
    openBackend: () => openIndexedDbBackend(),
    openChannel: openBroadcastChannel,
    session: () => {
      try {
        return typeof window === 'undefined' ? null : window.sessionStorage;
      } catch {
        return null;
      }
    },
    report: reportStorageProblem,
    problem: storageProblem,
    defer: (task, ms) => {
      const id = setTimeout(task, ms);
      return () => clearTimeout(id);
    },
    isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
    onHide: (flush) => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
      const onPageHide = () => flush();
      const onVisibility = () => {
        if (document.visibilityState === 'hidden') flush();
      };
      window.addEventListener('pagehide', onPageHide);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('pagehide', onPageHide);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    },
    onRestore: (restart) => {
      if (typeof window === 'undefined') return () => {};
      const onPageShow = (event: PageTransitionEvent) => {
        if (event.persisted) restart();
      };
      window.addEventListener('pageshow', onPageShow);
      return () => window.removeEventListener('pageshow', onPageShow);
    },
    reload: () => {
      if (typeof window !== 'undefined') window.location.reload();
    },
    openTimeoutMs: 3000,
    retryMs: 5000,
    sealMs: 5000,
  };
}

/* ---------------------------------- facade -------------------------------- */

const isQuotaError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'QuotaExceededError';
/** The envelope a persisted store is saved in: `{"state":…,"version":n}` (either key first). Checked without parsing megabytes. */
const isSavedStore = (value: string): boolean =>
  /^\{\s*"state"\s*:/.test(value.slice(0, 32))
    ? /"version"\s*:\s*-?\d+\s*\}\s*$/.test(value.slice(-40))
    : /^\{\s*"version"\s*:\s*-?\d+\s*,\s*"state"\s*:/.test(value.slice(0, 64));
const isCold = (key: string) => key.startsWith(COLD_PREFIX);
const coldKeyOf = (key: string) => (isCold(key) ? key : `${COLD_PREFIX}${key}`);
const fullKeyOf = (key: string) => (key.startsWith(DEVICE_KEY_PREFIX) ? key : `${VERSIONED_PREFIX}${key}`);

/**
 * Build a device store. The app uses the one instance exported below; tests
 * build their own around a fake backend and a fake channel.
 */
export function createDeviceStore(overrides: Partial<DeviceStoreDeps> = {}): DeviceStore {
  const deps: DeviceStoreDeps = { ...defaultDeps(), ...overrides };

  let local: Storage | null = null;
  const localStore = (): Storage => (local ??= deps.local());

  let backend: DeviceBackend | null = null;
  let channel: DeviceChannel | null = null;
  let opening: Promise<void> | null = null;
  let stopHide: (() => void) | null = null;
  let stopRestore: (() => void) | null = null;

  /** Warm keys, as last written here or last read from the database. */
  const warm = new Map<string, string>();
  /** Writes not yet handed to the database (`null` = delete). */
  let pending = new Map<string, string | null>();
  /** Keys inside a transaction that has not committed yet, with how many transactions hold them. */
  const inFlight = new Map<string, number>();
  /** Keys whose last write was refused and has not been made good yet. */
  const failed = new Set<string>();
  let localFailed = false;
  const jobs = new Set<Promise<void>>();
  const timers = new Set<() => void>();
  const listeners = new Set<(key: string) => void>();
  let flushScheduled = false;
  let cancelRetry: (() => void) | null = null;
  /** Remote changes are applied one after another, and only once the store is open. */
  let remote: Promise<void> = Promise.resolve();
  /** After a reset nothing may be written until the page has navigated away. */
  let sealed = false;
  let cancelSeal: (() => void) | null = null;
  let recovering: Promise<void> | null = null;

  const later = (task: () => void, ms: number): (() => void) => {
    const cancel = deps.defer(() => {
      timers.delete(cancel);
      task();
    }, ms);
    timers.add(cancel);
    return () => {
      timers.delete(cancel);
      cancel();
    };
  };

  /** Settle with `promise`, or reject once `ms` has passed. */
  function within<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const cancel = later(() => reject(new Error('The device database did not answer in time')), ms);
      promise.then(
        (value) => {
          cancel();
          resolve(value);
        },
        (error: unknown) => {
          cancel();
          reject(error);
        },
      );
    });
  }

  const inDatabase = (key: string): boolean =>
    backend !== null && key.startsWith(DEVICE_KEY_PREFIX) && !LOCAL_ONLY.has(key) && !isCold(key);
  const hasUnflushed = (key: string): boolean => pending.has(key) || inFlight.has(key);

  function clearProblemIfHealthy(): void {
    if (!localFailed && failed.size === 0 && deps.problem() === 'full') deps.report(null);
  }

  /* ------------------------------ localStorage ----------------------------- */

  function localGet(key: string): string | null {
    try {
      return localStore().getItem(key);
    } catch {
      return null;
    }
  }

  /** A refused write never throws into a store action: the in-memory state stays authoritative. */
  function localSet(key: string, value: string): void {
    try {
      localStore().setItem(key, value);
      localFailed = false;
      clearProblemIfHealthy();
    } catch {
      localFailed = true;
      deps.report('full');
    }
  }

  function localRemove(key: string): void {
    try {
      localStore().removeItem(key);
    } catch {
      /* nothing to remove from an unavailable store */
    }
  }

  function localKeys(): string[] {
    const keys: string[] = [];
    try {
      const store = localStore();
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (key && key.startsWith(DEVICE_KEY_PREFIX) && key !== PROBE_KEY) keys.push(key);
      }
    } catch {
      /* unreadable storage has no keys */
    }
    return keys;
  }

  /* --------------------------------- flushing ------------------------------ */

  function scheduleFlush(): void {
    if (flushScheduled) return;
    flushScheduled = true;
    const run = () => {
      flushScheduled = false;
      void flushNow();
    };
    // A hidden page's timers are throttled (and the page may be discarded): do not wait for one.
    if (deps.isHidden()) queueMicrotask(run);
    else later(run, 0);
  }

  /** Hand everything queued to the database in one transaction. Starts synchronously; never rejects. */
  function flushNow(): Promise<void> {
    const target = backend;
    if (!target || sealed || pending.size === 0) return Promise.resolve();
    cancelRetry?.();
    cancelRetry = null;
    const batch = pending;
    pending = new Map();
    const puts: Array<[string, string]> = [];
    const deletes: string[] = [];
    for (const [key, value] of batch) {
      if (value === null) deletes.push(key);
      else puts.push([key, value]);
      inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
    }
    let write: Promise<void>;
    try {
      write = target.putMany(puts, deletes);
    } catch (error) {
      write = Promise.reject(error);
    }
    const job: Promise<void> = write
      .then(
        () => ({ saved: true, error: null as unknown }),
        (error: unknown) => ({ saved: false, error }),
      )
      .then(({ saved, error }) => {
        jobs.delete(job);
        const keys = Array.from(batch.keys());
        for (const key of keys) {
          const holders = (inFlight.get(key) ?? 1) - 1;
          if (holders > 0) inFlight.set(key, holders);
          else inFlight.delete(key);
        }
        if (sealed) return;
        if (saved) {
          onFlushed(keys);
        } else {
          onFlushFailed(keys);
          if (!isQuotaError(error)) recover();
        }
      });
    jobs.add(job);
    return job;
  }

  function onFlushed(keys: string[]): void {
    for (const key of keys) failed.delete(key);
    clearProblemIfHealthy();
    try {
      channel?.post({ type: 'changed', keys });
    } catch {
      /* the other windows catch up with the next change */
    }
  }

  function onFlushFailed(keys: string[]): void {
    for (const key of keys) {
      failed.add(key);
      // Unless a newer value is already queued or on its way, queue what memory holds now — never the stale batch.
      if (hasUnflushed(key)) continue;
      const current = warm.get(key);
      pending.set(key, current === undefined ? null : current);
    }
    deps.report('full');
    // The next write retries; so does this timer when nothing else is written.
    cancelRetry?.();
    cancelRetry = later(() => {
      cancelRetry = null;
      void flushNow();
    }, deps.retryMs);
  }

  async function settled(): Promise<void> {
    while (jobs.size) await Promise.all(Array.from(jobs));
  }

  function notify(keys: readonly string[]): void {
    for (const key of keys) {
      for (const listener of Array.from(listeners)) {
        try {
          listener(key);
        } catch {
          /* one listener failing must not starve the others */
        }
      }
    }
  }

  /**
   * A write failed for a reason other than a full disk: the connection may
   * have died (browsers drop it under memory pressure, or when site data is
   * cleared). Open a new one and reconcile — keys the database lost are
   * written back from memory, keys another window saved meanwhile are taken
   * from the database, and this window's own unsaved writes stay queued.
   */
  function recover(): void {
    const stale = backend;
    if (recovering || sealed || !stale) return;
    const attempt = async (): Promise<void> => {
      let fresh: DeviceBackend | null = null;
      try {
        fresh = await within(deps.openBackend(), deps.openTimeoutMs);
        const saved = new Map(await within(fresh.getAll(), deps.openTimeoutMs));
        if (sealed || backend !== stale) {
          fresh.close();
          return;
        }
        backend = fresh;
        try {
          stale.close();
        } catch {
          /* already closed */
        }
        const changed: string[] = [];
        for (const [key, value] of saved) {
          if (!inDatabase(key) || hasUnflushed(key) || warm.get(key) === value) continue;
          warm.set(key, value);
          changed.push(key);
        }
        for (const [key, value] of warm) {
          if (!saved.has(key) && !hasUnflushed(key)) pending.set(key, value);
        }
        notify(changed);
        if (pending.size) scheduleFlush();
      } catch {
        try {
          fresh?.close();
        } catch {
          /* never opened */
        }
        // Still out of reach: the retry timer (or the next write) tries again.
      }
    };
    recovering = attempt().finally(() => {
      recovering = null;
    });
  }

  /* ------------------------------- other windows --------------------------- */

  function seal(): void {
    sealed = true;
    pending = new Map();
    failed.clear();
    cancelRetry?.();
    cancelRetry = null;
    cancelSeal?.();
    // The page is expected to navigate away. If it does not, carry on from memory.
    cancelSeal = later(() => {
      cancelSeal = null;
      sealed = false;
    }, deps.sealMs);
  }

  function onMessage(message: DeviceMessage): void {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'reset-start') {
      if (backend) seal();
    } else if (message.type === 'reset') {
      if (!backend) return;
      seal();
      clearWindowKeys();
      deps.reload();
    } else if (message.type === 'changed' && Array.isArray(message.keys)) {
      const keys = message.keys.filter((key): key is string => typeof key === 'string');
      if (keys.length) remote = remote.then(() => applyRemote(keys));
    }
  }

  /** Another window saved these keys: take its values, except where this window has its own unsaved write. */
  async function applyRemote(keys: string[]): Promise<void> {
    const target = backend;
    if (!target || sealed) return;
    const wanted = keys.filter((key) => inDatabase(key) && !hasUnflushed(key));
    if (!wanted.length) return;
    let values: Array<string | null>;
    try {
      values = await target.getMany(wanted);
    } catch {
      // A window that only reads (a kitchen display) learns here that its connection died: reconnecting
      // reconciles everything, this change included.
      recover();
      return;
    }
    if (sealed) return;
    const changed: string[] = [];
    wanted.forEach((key, i) => {
      if (hasUnflushed(key)) return; // written here while the read was on its way: this window's write wins
      const value = values[i] ?? null;
      if (value === null) {
        if (!warm.delete(key)) return;
      } else {
        if (warm.get(key) === value) return;
        warm.set(key, value);
      }
      changed.push(key);
    });
    notify(changed);
  }

  /* ---------------------------------- opening ------------------------------ */

  /**
   * Move what earlier versions (or a session without a database) left in
   * `localStorage` into the database, then clean `localStorage`. Only saved
   * stores and archives move: other small `darwas:` keys that a module keeps
   * in `localStorage` itself (the sign-in throttle, the last session …) are
   * not this layer's to take.
   */
  async function migrateLegacy(target: DeviceBackend): Promise<void> {
    const legacy: Array<[string, string]> = [];
    for (const key of localKeys()) {
      if (LOCAL_ONLY.has(key)) continue;
      const value = localGet(key);
      if (value !== null && (isCold(key) || isSavedStore(value))) legacy.push([key, value]);
    }
    if (!legacy.length) return;
    try {
      const coldPresent = legacy.some(([key]) => isCold(key))
        ? new Set(await within(target.listColdKeys(COLD_PREFIX), deps.openTimeoutMs))
        : new Set<string>();
      // The database copy, when there is one, is the newer one.
      const missing = legacy.filter(([key]) => (isCold(key) ? !coldPresent.has(key) : !warm.has(key)));
      if (missing.length) await within(target.putMany(missing), deps.openTimeoutMs);
      for (const [key, value] of missing) if (!isCold(key)) warm.set(key, value);
      for (const [key] of legacy) localRemove(key);
    } catch {
      // The database cannot take the data now: serve it from memory, leave the localStorage copy where it is and
      // write it with the next flush.
      for (const [key, value] of legacy) {
        if (isCold(key) || warm.has(key)) continue;
        warm.set(key, value);
        pending.set(key, value);
        failed.add(key);
      }
      deps.report('full');
    }
  }

  /**
   * The device has been used (it has users or document sequences), yet none
   * of its saved stores is in `localStorage`: they were moved to the database.
   */
  function dataLivesInDatabase(): boolean {
    const keys = localKeys();
    const used = keys.some((key) => LOCAL_ONLY.has(key) && key !== `${VERSIONED_PREFIX}settings`);
    return used && !keys.some((key) => !LOCAL_ONLY.has(key) && !isCold(key) && isSavedStore(localGet(key) ?? ''));
  }

  async function start(): Promise<void> {
    let link: DeviceChannel | null = null;
    let request: Promise<DeviceBackend> | null = null;
    try {
      link = deps.openChannel();
      // Without a channel two windows would silently overwrite each other: stay on localStorage, which has one.
      if (!link) return;
      link.listen(onMessage);
      request = deps.openBackend();
      const candidate = await within(request, deps.openTimeoutMs);
      const entries = await within(candidate.getAll(), deps.openTimeoutMs);
      for (const [key, value] of entries) warm.set(key, value);
      backend = candidate;
      channel = link;
    } catch {
      // Missing, blocked or broken database: every key stays in localStorage, exactly as before.
      warm.clear();
      // Unless this device's data is in the database that would not open: then this session starts from
      // nothing and will be superseded by the database the next time it opens. Say so.
      if (dataLivesInDatabase()) deps.report('unavailable');
      try {
        link?.close();
      } catch {
        /* already closed */
      }
      // A connection that arrives after the deadline must not linger.
      request?.then(
        (late) => late.close(),
        () => {},
      );
      return;
    }
    // The database is in use from here on: nothing below may send the store back to localStorage.
    await migrateLegacy(backend);
    try {
      stopHide = deps.onHide(() => void flushNow());
      stopRestore = deps.onRestore(() => {
        seal();
        deps.reload();
      });
    } catch {
      /* without page events the timer still flushes */
    }
  }

  function open(): Promise<void> {
    if (!opening) {
      opening = start().catch(() => {});
      remote = opening;
    }
    return opening;
  }

  /* --------------------------------- cold keys ----------------------------- */

  async function putCold(key: string, value: string): Promise<void> {
    if (sealed) return;
    const full = coldKeyOf(key);
    try {
      if (backend) await backend.putCold(full, value);
      else localStore().setItem(full, value);
    } catch (error) {
      deps.report('full');
      if (backend && !isQuotaError(error)) recover();
      throw error instanceof Error ? error : new Error('The device refused to store the archive');
    }
  }

  async function getCold(key: string): Promise<string | null> {
    const full = coldKeyOf(key);
    if (!backend) return localGet(full);
    try {
      return await backend.getCold(full);
    } catch (error) {
      recover();
      throw error instanceof Error ? error : new Error('The device could not read the archive');
    }
  }

  async function listColdKeys(prefix = ''): Promise<string[]> {
    const full = coldKeyOf(prefix);
    if (backend) return backend.listColdKeys(full);
    return localKeys()
      .filter((key) => key.startsWith(full))
      .sort();
  }

  /* ----------------------------------- reset ------------------------------- */

  /** A reset signs the window out as well: what a module keeps per window (the session) lives in `sessionStorage`. */
  function clearWindowKeys(): void {
    try {
      const session = deps.session();
      if (!session) return;
      const keys: string[] = [];
      for (let i = 0; i < session.length; i++) {
        const key = session.key(i);
        if (key && key.startsWith(DEVICE_KEY_PREFIX)) keys.push(key);
      }
      for (const key of keys) session.removeItem(key);
    } catch {
      /* no session storage to clear */
    }
  }

  function reset(done: () => void): void {
    for (const key of localKeys()) localRemove(key);
    clearWindowKeys();
    warm.clear();
    pending = new Map();
    failed.clear();
    const target = backend;
    if (!target) {
      done();
      return;
    }
    // From here until the page navigates away nothing is written, here or in the other windows.
    seal();
    try {
      channel?.post({ type: 'reset-start' });
    } catch {
      /* the other windows still get the final message */
    }
    void settled()
      .then(() => within(target.clear(), deps.openTimeoutMs))
      .catch(() => {})
      .then(() => {
        try {
          channel?.post({ type: 'reset' });
        } catch {
          /* nobody to tell */
        }
        done();
      });
  }

  /* --------------------------------- inspection ---------------------------- */

  const backendKind = (): DeviceBackendKind => (backend ? backend.kind : localStore() === memoryStorage ? 'memory' : 'localStorage');

  const storage: DeviceStateStorage = {
    getItem: (key) => (inDatabase(key) ? (warm.get(key) ?? null) : localGet(key)),
    setItem: (key, value) => {
      if (!inDatabase(key)) {
        if (!sealed) localSet(key, value);
        return;
      }
      warm.set(key, value);
      if (sealed) return;
      pending.set(key, value);
      scheduleFlush();
    },
    removeItem: (key) => {
      if (!inDatabase(key)) {
        if (!sealed) localRemove(key);
        return;
      }
      warm.delete(key);
      if (sealed) return;
      pending.set(key, null);
      scheduleFlush();
    },
  };

  const savedKeys = (): string[] => {
    const keys = new Set<string>(localKeys().filter((key) => !isCold(key)));
    for (const key of warm.keys()) keys.add(key);
    return Array.from(keys).sort();
  };

  const flush = async (): Promise<void> => {
    void flushNow();
    await settled();
  };

  /** A saved value wherever it lives — including small keys a module keeps in `localStorage` itself. */
  const peek = (key: string): string | null => (inDatabase(key) && warm.has(key) ? warm.get(key)! : localGet(key));

  const inspector: DeviceInspector = {
    get backend() {
      return backendKind();
    },
    get: (key) => peek(fullKeyOf(key)),
    keys: savedKeys,
    sizes: () => Object.fromEntries(savedKeys().map((key) => [key, peek(key)?.length ?? 0])),
    flush,
    getCold,
    listColdKeys,
  };

  return {
    open,
    storage,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    flush,
    putCold,
    getCold,
    listColdKeys,
    reset,
    backendKind,
    inspector,
    dispose: () => {
      stopHide?.();
      stopHide = null;
      stopRestore?.();
      stopRestore = null;
      for (const cancel of Array.from(timers)) cancel();
      timers.clear();
      listeners.clear();
      try {
        channel?.close();
      } catch {
        /* already closed */
      }
      channel = null;
      try {
        backend?.close();
      } catch {
        /* already closed */
      }
      backend = null;
    },
  };
}

/* ------------------------------- the app's store -------------------------- */

/**
 * One store per page — also when this module is evaluated twice (a dev server
 * can serve one file under two addresses): a second copy would never be
 * opened and would quietly write the big keys to `localStorage`. Unit tests
 * keep the usual module semantics: a fresh module is a fresh store.
 */
const INSTANCE = Symbol.for('darwas.deviceStore');
const page = globalThis as typeof globalThis & { [INSTANCE]?: DeviceStore };
const device: DeviceStore =
  typeof window === 'undefined' || import.meta.env?.MODE === 'test' ? createDeviceStore() : (page[INSTANCE] ??= createDeviceStore());

/**
 * Open the device database and load it into memory. Await this once, before
 * importing any module that creates a store. It never rejects and never
 * hangs: when the database cannot be used the platform stays on
 * `localStorage`.
 */
export const openDeviceStore = (): Promise<void> => device.open();

/** The synchronous storage every persisted store reads and writes through. */
export const deviceStorage: DeviceStateStorage = device.storage;

/** Hear about database keys changed by another window of this device. */
export const subscribeDeviceKeys = (listener: (key: string) => void): (() => void) => device.subscribe(listener);

/** Resolves when every queued write has reached the device. */
export const flushDeviceStore = (): Promise<void> => device.flush();

/**
 * Keep a value on the device without holding it in memory (archives). Keys
 * live under `darwas:v1:archive:`; a key given without that prefix gets it.
 * Rejects when the device refuses the write, so the caller can keep its copy.
 */
export const putCold = (key: string, value: string): Promise<void> => device.putCold(key, value);

/** Read a cold value, or `null` when the device does not have it. */
export const getCold = (key: string): Promise<string | null> => device.getCold(key);

/** Full cold keys that start with `prefix` (given with or without `darwas:v1:archive:`), in key order. */
export const listColdKeys = (prefix = ''): Promise<string[]> => device.listColdKeys(prefix);

/**
 * Wipe every platform key on this device — localStorage, the database and its
 * cold keys, and this window's sessionStorage (so the window is signed out) —
 * then call `done`. Other windows of the device are told to start again.
 */
export const resetDeviceStore = (done: () => void): void => device.reset(done);

/** Where the big keys live right now: `indexeddb`, or `localStorage` / `memory` in the fallback. */
export const deviceBackendKind = (): DeviceBackendKind => device.backendKind();

/** Characters saved per key, wherever the key lives (archives excluded) — for a storage usage display. */
export const deviceStorageSizes = (): Record<string, number> => device.inspector.sizes();

declare global {
  interface Window {
    /** Development only: look inside the device store from the console or a test. */
    __darwasDeviceStore?: DeviceInspector;
  }
}

if (import.meta.env?.DEV && typeof window !== 'undefined') window.__darwasDeviceStore = device.inspector;

// The storage layer cannot be swapped under a running app: a hot update of this module reloads the page.
if (import.meta.hot) {
  import.meta.hot.accept(() => {
    if (typeof window !== 'undefined') window.location.reload();
  });
}
