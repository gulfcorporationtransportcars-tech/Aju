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
 *    saved together or not at all). When the page is hidden or unloaded,
 *    what is not saved yet is put and committed in that same task — the page
 *    may not live another (`flushOnHide`).
 *  - `settings`, `auth` and `numbering` stay in `localStorage`: they are small
 *    and are read before boot (language / theme) or must be shared
 *    synchronously between windows (document sequences).
 *  - Cold keys (`darwas:v1:archive:…`) are kept on the device but never held
 *    in memory — the audit archive lives there.
 *
 * Two windows of one device (a till beside a kitchen display):
 *
 *  - Every value has a revision, `<n>:<window>:<epoch ms>`, one more than the
 *    revision its writer held. Revisions order the writes of a key. The
 *    database and every window only ever move to a later revision, so a
 *    write computed on stale state loses instead of replacing data its
 *    window never saw.
 *  - Every write also leaves its revision and a short-lived hand-over copy in
 *    `localStorage` (see `handover.ts`), the one storage two windows read
 *    synchronously. Before every user action a window takes from there what
 *    the others wrote (`refreshFromOtherWindows`), so it does not act on
 *    stale data. What one tick wrote is taken whole or not at all.
 *  - After a flush the changed keys are broadcast, values included; the other
 *    windows tell their listeners (`syncAcrossTabs` rehydrates the store).
 *  - Two windows that act in the very same instant cannot see each other.
 *    One of the two actions then loses — whole: everything it wrote in its
 *    tick is taken back (`subscribeDeviceConflicts` says so), never a part.
 *
 * `localStorage` keys this layer keeps for itself (never a store):
 * `darwas:v1:rev:<name>` (revision stamp), `darwas:v1:live:<name>` (hand-over
 * copy), `darwas:v1:tick:<window>` (how far a window's ticks are complete)
 * and `darwas:v1:reset-pending`.
 *
 * If the database cannot be opened (no IndexedDB, private mode, a test
 * runner) nothing changes from the caller's point of view: every key is read
 * from and written to `localStorage`, and none of the bookkeeping is written.
 */
import type { StateStorage } from 'zustand/middleware';
import {
  COLD_PREFIX,
  openIndexedDbBackend,
  parseRevisionRow,
  REVISION_PREFIX,
  revisionKeyOf,
  type DeviceBackend,
  type DeviceWrite,
} from './deviceBackend';
import {
  builtOn,
  decodeHandover,
  encodeHandover,
  formatRevision,
  HANDOVER_LIMITS,
  handoverTail,
  isNewerRevision,
  nextHandover,
  parseRevision,
  resolveHandover,
  withdrawalOf,
  type HandoverLimits,
  type HandoverRecord,
} from './handover';
import { reportStorageProblem, storageProblem, type StorageProblem } from './storageHealth';

export { COLD_PREFIX, type DeviceBackend };

/** Every key the platform owns starts with this. */
export const DEVICE_KEY_PREFIX = 'darwas:';
const VERSIONED_PREFIX = 'darwas:v1:';
/** Keys that stay in `localStorage` even when the database is open. */
export const LOCAL_ONLY_KEYS: readonly string[] = ['settings', 'auth', 'numbering'].map((name) => `${VERSIONED_PREFIX}${name}`);
/**
 * Keys that stay on each computer when the data lives on the office server: the language and theme, the sign-in
 * session and screen preferences of the device (navigation rail, kitchen display, till layout). Document sequences
 * are shared data there: every computer must draw from the same sequence.
 */
export const SERVER_LOCAL_ONLY_KEYS: readonly string[] = ['settings', 'auth', 'ui-rail', 'restaurant-kds-prefs', 'restaurant-pos-ui'].map(
  (name) => `${VERSIONED_PREFIX}${name}`,
);
const PROBE_KEY = `${VERSIONED_PREFIX}__probe`;
const CHANNEL_NAME = 'darwas:v1:device';
/** `localStorage`: the hand-over copy of a database key (see `handover.ts`). */
export const HANDOVER_PREFIX = `${VERSIONED_PREFIX}live:`;
/**
 * `localStorage`, one per window (`darwas:v1:tick:<window id>`): the time stamp of the window's last write that
 * belongs to a finished tick. Another window takes a revision from a hand-over copy only once its tick is finished,
 * so it sees the whole of an action (the order, its postings, its audit entry) or nothing of it.
 */
const TICK_PREFIX = `${VERSIONED_PREFIX}tick:`;
/** A tick marker older than this, found when a window starts, belongs to a window that is gone or idle. */
const TICK_STALE_MS = 60_000;
/** `localStorage`: set while a reset has wiped `localStorage` but not yet the database. */
const RESET_MARKER = `${VERSIONED_PREFIX}reset-pending`;
/** A hand-over copy is removed this long after the last write of its key … */
const HANDOVER_KEEP_MS = 3000;
/** … and one older than this, found when a window starts, was left behind by a window that is gone. */
const HANDOVER_STALE_MS = 10_000;
/**
 * For this long after a write, a revision of the same key that another window wrote without it (both acted in the
 * same instant) takes back everything this window wrote in the same tick: the action is lost whole, never in part.
 * A write the database has not taken yet (its flush was refused, or has not run) stays open to that for as long as it
 * is unsaved: nothing can have been built on it but through a hand-over copy, which is recognised.
 */
const CONFLICT_WINDOW_MS = 1500;
/** Hand-over copies written by one window may hold this many characters in all: `localStorage` is small and shared. */
const HANDOVER_BUDGET = 2_500_000;

const handoverKeyOf = (key: string): string => `${HANDOVER_PREFIX}${key.startsWith(VERSIONED_PREFIX) ? key.slice(VERSIONED_PREFIX.length) : key}`;
/** The key a revision stamp or hand-over copy belongs to. */
const keyOfBookkeeping = (bookkeepingKey: string, prefix: string): string => {
  const name = bookkeepingKey.slice(prefix.length);
  return name.startsWith(DEVICE_KEY_PREFIX) ? name : `${VERSIONED_PREFIX}${name}`;
};
/** Keys this layer keeps for itself: never a store, never shown to testers. */
/** `localStorage`: which data the bookkeeping keys of this browser describe (`device`, or `server:<generation>`). */
const WORLD_KEY = `${VERSIONED_PREFIX}bookkeeping-world`;
const isBookkeeping = (key: string): boolean =>
  key.startsWith(REVISION_PREFIX) || key.startsWith(HANDOVER_PREFIX) || key.startsWith(TICK_PREFIX) || key === RESET_MARKER || key === WORLD_KEY;

/**
 * Revision stamps and hand-over copies describe one copy of the data: this browser's database, or one office
 * server's data. When the page now works on another copy (the same address served device data before, or the server
 * restored a backup), the old ones would make every new write look out of date. They are removed, once, before the
 * device store opens. Never throws.
 */
export function claimBookkeeping(world: string, storage?: Storage): void {
  try {
    const local = storage ?? window.localStorage;
    // Device mode leaves no marker: a browser that has never seen a server keeps exactly the keys it always had.
    const target = world === 'device' ? null : world;
    if (local.getItem(WORLD_KEY) === target) return;
    const stale: string[] = [];
    for (let i = 0; i < local.length; i++) {
      const key = local.key(i);
      if (key && isBookkeeping(key)) stale.push(key);
    }
    for (const key of stale) local.removeItem(key);
    if (target !== null) local.setItem(WORLD_KEY, target);
  } catch {
    /* no localStorage: nothing stale to remove */
  }
}

/* --------------------------------- contracts ------------------------------ */

/** What windows of one device tell each other. */
export type DeviceMessage =
  /**
   * These keys were saved. `revs` and `values` carry what was saved (`null` = removed), so the receiving window
   * needs no database read; it applies a key only when the revision is later than the one it holds.
   */
  | {
      type: 'changed';
      keys: string[];
      revs?: Record<string, string>;
      values?: Record<string, string | null>;
      /** The revision each value was written on top of (`null`: none) — how a window tells whether its own write was included. */
      parents?: Record<string, string | null>;
    }
  /**
   * Sent while a page is being hidden or unloaded: these keys are on their way to the database, written without
   * reading the revisions it holds, and the page may not live to say they were saved. A window takes a key whose
   * revision is later than its own and saves it too (as from a hand-over copy); a window that holds a later revision
   * of a key saves its own again (see `flushOnHide`). The fields are those of `changed`.
   */
  | {
      type: 'saving';
      keys: string[];
      revs?: Record<string, string>;
      values?: Record<string, string | null>;
      parents?: Record<string, string | null>;
    }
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
  /** The revision (`<n>:<window>:<epoch ms>`) this window holds of a database key, or `null`. */
  revision(key: string): string | null;
  /** Resolves once every queued write has reached the database. */
  flush(): Promise<void>;
  getCold(key: string): Promise<string | null>;
  listColdKeys(prefix?: string): Promise<string[]>;
}

export interface DeviceStore {
  /**
   * Change how the store will open — another backend and channel (the office server), other local-only keys. Only
   * before {@link open}; afterwards it throws.
   */
  configure(overrides: Partial<DeviceStoreDeps>): void;
  /** Open the database and load it into memory. Never rejects, never hangs; safe to call again. */
  open(): Promise<void>;
  readonly storage: DeviceStateStorage;
  /** Hear about keys another window changed (after this window's copy was updated). */
  subscribe(listener: (key: string) => void): () => void;
  /**
   * Take, synchronously, what other windows have written since this window last looked — all keys it has loaded,
   * or the named ones (store names or full keys) — and tell the listeners. Returns whether anything changed.
   */
  refresh(names?: readonly string[]): boolean;
  /**
   * Hear when an action of this window was undone because another window changed the same store in the same
   * instant (see `CONFLICT_WINDOW_MS`): `keys` are the stores taken back to what they held before the action.
   */
  onConflict(listener: (keys: string[]) => void): () => void;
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
  /**
   * Call `refresh` at the start of every user action (capture phase of `pointerdown`, `keydown`, `click` and
   * `submit`), before any handler of the app runs; returns the unsubscriber.
   */
  onUserAction: (refresh: () => void) => () => void;
  /** Epoch milliseconds. */
  now: () => number;
  /** A name for this window, unique among the windows of the device. */
  windowId: () => string;
  /** Sizes of the hand-over copies (see `handover.ts`). */
  handover: HandoverLimits;
  /** Keys kept in `localStorage` even when the database is open (see {@link LOCAL_ONLY_KEYS}). */
  localOnly: readonly string[];
  /** Move stores that earlier versions left in `localStorage` into the database when it opens (device mode only). */
  migrateLocal: boolean;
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

/** The channel between the windows of this browser (`BroadcastChannel`), or `null` where there is none. */
export function openBroadcastChannel(): DeviceChannel | null {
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
    onUserAction: (refresh) => {
      if (typeof window === 'undefined') return () => {};
      const events = ['pointerdown', 'keydown', 'click', 'submit'] as const;
      const listener = () => refresh();
      for (const type of events) window.addEventListener(type, listener, true);
      return () => {
        for (const type of events) window.removeEventListener(type, listener, true);
      };
    },
    now: () => Date.now(),
    windowId: () => `${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 6).toString(36)}`,
    handover: HANDOVER_LIMITS,
    localOnly: LOCAL_ONLY_KEYS,
    migrateLocal: true,
  };
}

/* ---------------------------------- facade -------------------------------- */

/** The backend refused the write for good — not a passing failure to retry (the office server's 403). */
const isRefusal = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'NotAllowedError';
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
  let stopActions: (() => void) | null = null;
  let windowName: string | null = null;
  const windowId = (): string => (windowName ??= deps.windowId());

  /** Warm keys, as last written here, last taken from another window or last read from the database. */
  const warm = new Map<string, string>();
  /** The revision of what this window holds for each database key (also of a key it holds as removed). */
  const revs = new Map<string, string>();
  /** Database keys with a value this window has not handed to the database yet. */
  const pending = new Set<string>();
  /** Keys inside a transaction that has not committed yet, with how many transactions hold them. */
  const inFlight = new Map<string, number>();
  /** Keys whose last write was refused and has not been made good yet. */
  const failed = new Set<string>();
  /** The revision stamp of each database key as this window last saw it in `localStorage`. */
  const stamps = new Map<string, string | null>();
  /** The revision each held revision was written on top of, where known (`null`: on none). */
  const parents = new Map<string, string | null>();
  /** This window's latest write of each key, while it could still clash with a write another window made in the same instant. */
  interface OwnWrite {
    rev: string;
    /** What the key held before this tick wrote it. */
    baseRev: string | null;
    baseValue: string | null;
    at: number;
    /** Every key written in the same tick: one action. */
    group: Set<string>;
    /**
     * When it was written, another window had already stamped a later revision of the key that this window could not
     * take (its hand-over copy was missing): this write loses once that revision arrives, however late — the device
     * may have refused it for a while. It stays open to a whole take-back until then.
     */
    contested?: boolean;
  }
  const ownWrites = new Map<string, OwnWrite>();
  let tickGroup: Set<string> | null = null;
  /** Time stamp of this window's latest write: strictly increasing, so it tells the writes of one tick from the next. */
  let lastStamp = 0;
  let tickOpen = false;
  let cancelForget: (() => void) | null = null;
  const conflictListeners = new Set<(keys: string[]) => void>();
  /** The hand-over copy of a key as this window last read or wrote it — the chain its next write continues. */
  const chains = new Map<string, HandoverRecord[]>();
  /** Hand-over copies this window looks after: characters written (0 for one it took over from a window that is gone). */
  const copies = new Map<string, number>();
  const copyTimers = new Map<string, () => void>();
  /** Database keys a store of this window has asked for, whether or not the device holds them yet. */
  const watched = new Set<string>();
  /** Keys that live in `localStorage`, with the value this window last read or wrote there. */
  const seenLocal = new Map<string, string | null>();
  let localFailed = false;
  const jobs = new Set<Promise<void>>();
  /**
   * Guarded writes on their way: each puts nothing until its read of the stored revisions has answered, a task later.
   * `withdraw` aborts one that has not committed; `withdrawn` says its writes were handed to another write.
   */
  interface Flight {
    batch: readonly DeviceWrite[];
    withdraw: () => void;
    withdrawn: boolean;
  }
  const flights = new Set<Flight>();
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
  /** Another window wiped the device while this one was still opening. */
  let resetWhileOpening = false;
  /** Detached (tests): a save that settles now has no window to report to. */
  let disposed = false;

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

  const isPlatformKey = (key: string): boolean => key.startsWith(DEVICE_KEY_PREFIX) && !isBookkeeping(key);
  let localOnlyKeys = new Set(deps.localOnly);
  const inDatabase = (key: string): boolean => backend !== null && isPlatformKey(key) && !localOnlyKeys.has(key) && !isCold(key);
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

  /** Hand-over copies are a convenience: when `localStorage` is full they are the first thing to go. */
  function dropHandoverCopies(): boolean {
    const held = localKeys().filter((key) => key.startsWith(HANDOVER_PREFIX));
    for (const key of held) localRemove(key);
    chains.clear();
    copies.clear();
    return held.length > 0;
  }

  /** Write to `localStorage`, making room by dropping hand-over copies if it is full. Returns whether it was written. */
  function localWrite(key: string, value: string): boolean {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        localStore().setItem(key, value);
        return true;
      } catch {
        if (attempt > 0 || !dropHandoverCopies()) return false;
      }
    }
    return false;
  }

  /** A refused write never throws into a store action: the in-memory state stays authoritative. */
  function localSet(key: string, value: string): void {
    if (localWrite(key, value)) {
      seenLocal.set(key, value);
      localFailed = false;
      clearProblemIfHealthy();
    } else {
      localFailed = true;
      deps.report('full');
    }
  }

  /* --------------------------- revisions & hand-over ----------------------- */

  /**
   * The next revision of `key`: one more than the revision this window holds.
   * A window that writes without holding the latest revision — it acted on
   * stale state — thereby writes a revision that loses to the latest one,
   * instead of replacing data it never saw.
   */
  function nextRevision(key: string): string {
    const held = parseRevision(revs.get(key))?.n ?? 0;
    lastStamp = Math.max(deps.now(), lastStamp + 1);
    return formatRevision(held + 1, windowId(), lastStamp);
  }

  /**
   * The writes of one tick — one action — become visible to the other
   * windows together: when the tick is over, this window says up to which
   * time stamp its writes are complete.
   */
  function closeTickSoon(): void {
    if (tickOpen) return;
    tickOpen = true;
    queueMicrotask(() => {
      tickOpen = false;
      if (!sealed && backend) localWrite(`${TICK_PREFIX}${windowId()}`, String(lastStamp));
    });
  }

  /** Whether the tick a revision was written in is over (see {@link closeTickSoon}). */
  function isComplete(rev: string, cache: Map<string, number>): boolean {
    const parsed = parseRevision(rev);
    if (!parsed) return false;
    let upTo = cache.get(parsed.window);
    if (upTo === undefined) {
      upTo = Number(localGet(`${TICK_PREFIX}${parsed.window}`) ?? 0) || 0;
      cache.set(parsed.window, upTo);
    }
    return parsed.at <= upTo;
  }

  function dropCopy(key: string): void {
    localRemove(handoverKeyOf(key));
    chains.delete(key);
    copies.delete(key);
    copyTimers.get(key)?.();
    copyTimers.delete(key);
  }

  /**
   * Stop looking after a hand-over copy, removing it if it is still the copy
   * of what this window holds — a later one belongs to the window that wrote it.
   */
  function releaseCopy(key: string): void {
    if (localGet(revisionKeyOf(key)) === (revs.get(key) ?? null)) {
      dropCopy(key);
      return;
    }
    copies.delete(key);
    copyTimers.get(key)?.();
    copyTimers.delete(key);
  }

  const isSaved = (key: string): boolean => !hasUnflushed(key) && !failed.has(key);

  /**
   * A hand-over copy has done its work once its revision is in the database
   * (the broadcast has told every window by then). Until then it stays: if
   * this window dies first, the next window to start takes the write from it.
   */
  function watchCopy(key: string): void {
    copyTimers.get(key)?.();
    copyTimers.set(
      key,
      later(() => {
        copyTimers.delete(key);
        if (!copies.has(key)) return;
        if (isSaved(key)) releaseCopy(key);
        else watchCopy(key);
      }, HANDOVER_KEEP_MS),
    );
  }

  /**
   * Leave the revision and the hand-over copy of a write in `localStorage`,
   * where the other windows can read them at once. Never fails the write: if
   * `localStorage` refuses, the other windows learn of it from the broadcast.
   */
  function publish(
    key: string,
    rev: string,
    value: string | null,
    base: { rev: string | null; value: string | null },
    from: string | null = base.rev,
  ): void {
    closeTickSoon();
    const stamped = localGet(revisionKeyOf(key));
    // Another window is already ahead of this revision: the write has lost (this window acted on stale state).
    // Its stamp and its copy stay; this window takes the later revision as soon as it arrives — and with it takes
    // back the rest of this action, whenever that is.
    if (stamped !== null && !isNewerRevision(rev, stamped)) {
      const own = ownWrites.get(key);
      if (own && own.rev === rev) own.contested = true;
      return;
    }
    const copyKey = handoverKeyOf(key);
    const previous = chains.get(key);
    const records = nextHandover(previous, { rev, value, baseRev: base.rev, baseValue: base.value, from }, deps.now(), deps.handover);
    let written = false;
    if (records) {
      const text = encodeHandover(records);
      let others = 0;
      for (const [other, size] of copies) if (other !== key) others += size;
      if (others + text.length <= HANDOVER_BUDGET) {
        try {
          // The copy first, the stamp after it: a window that sees the new stamp finds the copy in place.
          localStore().setItem(copyKey, text);
          written = true;
          chains.set(key, records);
          copies.set(key, text.length);
        } catch {
          /* localStorage is full: no hand-over for this write */
        }
      }
    }
    if (!written) {
      // What is there now describes an older revision.
      localRemove(copyKey);
      chains.delete(key);
      copies.delete(key);
    }
    stamps.set(key, localWrite(revisionKeyOf(key), rev) ? rev : localGet(revisionKeyOf(key)));
    if (written) watchCopy(key);
  }

  /** What is kept for a possible clash (the value before each write) is megabytes: let go of it once the time is up. */
  function forgetOldWritesLater(): void {
    if (cancelForget) return;
    cancelForget = later(() => {
      cancelForget = null;
      const now = deps.now();
      // An action with a contested write is kept whole (all its keys) until the revision it loses to arrives.
      const contested = new Set(Array.from(ownWrites.values(), (write) => (write.contested ? write.group : null)));
      for (const [key, write] of ownWrites) {
        if (now - write.at > CONFLICT_WINDOW_MS && isSaved(key) && !contested.has(write.group)) ownWrites.delete(key);
      }
      // A chain this window read but does not look after is only of use to a write that follows at once.
      for (const key of Array.from(chains.keys())) if (!copies.has(key)) chains.delete(key);
      // Keep looking while something may still be let go of; a contested action waits for the revision it loses to.
      if (Array.from(ownWrites.values()).some((write) => !contested.has(write.group))) forgetOldWritesLater();
    }, CONFLICT_WINDOW_MS + 500);
  }

  /** Remember a write of this window: its rev, and what the key held before the tick (one action) began. */
  function noteOwnWrite(key: string, rev: string, base: { rev: string | null; value: string | null }): OwnWrite {
    const group = (tickGroup ??= new Set());
    group.add(key);
    const earlier = ownWrites.get(key);
    const first = earlier && earlier.group === group ? earlier : null;
    const write: OwnWrite = { rev, baseRev: first ? first.baseRev : base.rev, baseValue: first ? first.baseValue : base.value, at: deps.now(), group };
    ownWrites.set(key, write);
    forgetOldWritesLater();
    // What the other windows are told this revision was built on: what this window held when the tick began.
    parents.set(key, write.baseRev);
    return write;
  }

  /**
   * This window now holds `value` at `rev`, written by another window on top
   * of revision `from` (`undefined`: not known). Returns the other keys that
   * had to be taken back with it — see {@link takeBack}.
   */
  function accept(key: string, rev: string, value: string | null, confirmed: boolean, from: string | null | undefined): string[] {
    const own = ownWrites.get(key);
    ownWrites.delete(key);
    // A later revision that was written without this window's own write — a recent one, or one the database has not
    // taken yet: the two acted in the same instant, and this window's action lost.
    const open = own !== undefined && (deps.now() - own.at <= CONFLICT_WINDOW_MS || !isSaved(key) || own.contested === true);
    const clashed = open && from !== undefined && own.rev === revs.get(key) && !builtOn(from, own.rev);
    if (value === null) warm.delete(key);
    else warm.set(key, value);
    revs.set(key, rev);
    if (from === undefined) parents.delete(key);
    else parents.set(key, from);
    failed.delete(key);
    if (confirmed) {
      pending.delete(key);
    } else {
      // Taken from a hand-over copy: its writer may die before it saves, so save it from here too. The database
      // leaves out whichever of the two arrives second.
      pending.add(key);
      scheduleFlush();
    }
    clearProblemIfHealthy();
    return clashed ? takeBack(own, key) : [];
  }

  /**
   * One write of an action lost to another window's write of the same key.
   * The rest of the action — what this window wrote to other keys in the
   * same tick — is taken back to what those keys held before, so the action
   * is lost whole: an order is never left paid without its ledger postings,
   * nor posted without being paid. A key something has been written on top
   * of since stays as it is. Returns the keys taken back.
   */
  function takeBack(lost: OwnWrite, lostKey: string): string[] {
    const reverted: string[] = [];
    for (const key of lost.group) {
      if (key === lostKey) continue;
      const write = ownWrites.get(key);
      if (!write || write.group !== lost.group || revs.get(key) !== write.rev || !inDatabase(key)) continue;
      if (withdraw(key, write)) reverted.push(key);
    }
    if (reverted.length) scheduleFlush();
    const keys = [lostKey, ...reverted];
    for (const listener of Array.from(conflictListeners)) {
      try {
        listener(keys);
      } catch {
        /* one listener failing must not starve the others */
      }
    }
    return reverted;
  }

  /**
   * Put `key` back to what it held before `write` (this window's latest write
   * of it), as a revision that orders right after the write, and queue that.
   */
  function withdraw(key: string, write: OwnWrite): boolean {
    lastStamp = Math.max(deps.now(), lastStamp + 1);
    const rev = withdrawalOf(write.rev, lastStamp);
    if (!rev) return false;
    ownWrites.delete(key);
    const base = { rev: write.rev, value: warm.get(key) ?? null };
    if (write.baseValue === null) warm.delete(key);
    else warm.set(key, write.baseValue);
    revs.set(key, rev);
    // Back to what the key held before the action; a write another window made at the same count stays ahead.
    parents.set(key, write.baseRev);
    publish(key, rev, write.baseValue, base, write.baseRev);
    pending.add(key);
    return true;
  }

  /**
   * Take a database key from its hand-over copy if another window has written
   * a later revision than this window holds. Returns the keys that changed:
   * none, or the key (and whatever had to be taken back with it).
   */
  function pull(key: string): string[] {
    const stamp = localGet(revisionKeyOf(key));
    if (stamp === (stamps.has(key) ? stamps.get(key) : undefined)) return [];
    const held = revs.get(key) ?? null;
    if (stamp === null || parseRevision(stamp)?.window === windowId() || !isNewerRevision(stamp, held)) {
      stamps.set(key, stamp);
      return [];
    }
    const all = decodeHandover(localGet(handoverKeyOf(key)));
    if (!all) {
      stamps.set(key, stamp);
      return [];
    }
    // Only as far as finished ticks reach: an action another window is in the middle of is not taken in part.
    const ticks = new Map<string, number>();
    let complete = 0;
    while (complete < all.length && isComplete(all[complete]!.rev, ticks)) complete += 1;
    const records = complete === all.length ? all : all.slice(0, complete);
    // The rest is looked at again next time (its tick is over within the same task of the window that writes it).
    if (complete === all.length) stamps.set(key, stamp);
    const found = records.length ? resolveHandover(records, { rev: held, value: warm.get(key) ?? null }) : null;
    if (!found || !isNewerRevision(found.rev, held)) return [];
    chains.set(key, records);
    return [key, ...accept(key, found.rev, found.value, false, found.from)];
  }

  function refresh(names?: readonly string[]): boolean {
    if (sealed) return false;
    const keys = names ? names.map(fullKeyOf) : new Set([...warm.keys(), ...watched, ...seenLocal.keys()]);
    const changed: string[] = [];
    for (const key of keys) {
      if (inDatabase(key)) {
        changed.push(...pull(key));
      } else if (seenLocal.has(key)) {
        // A key that lives in localStorage: every window reads the same copy.
        const current = localGet(key);
        if (current !== seenLocal.get(key)) {
          seenLocal.set(key, current);
          changed.push(key);
        }
      }
    }
    notify(changed);
    return changed.length > 0;
  }

  /**
   * When a window starts: a hand-over copy that is ahead of the database is a
   * write that has not been saved — by a window still at work, or by one that
   * died before it could. Either way this window starts from it and saves it.
   * Copies nobody needs any more are removed.
   */
  function takeOverHandovers(): void {
    const now = deps.now();
    for (const stampKey of localKeys()) {
      if (!stampKey.startsWith(REVISION_PREFIX)) continue;
      const key = keyOfBookkeeping(stampKey, REVISION_PREFIX);
      if (!inDatabase(key)) continue;
      if (pull(key).length) copies.set(key, 0);
    }
    for (const tickKey of localKeys()) {
      if (tickKey.startsWith(TICK_PREFIX) && now - (Number(localGet(tickKey)) || 0) > TICK_STALE_MS) localRemove(tickKey);
    }
    for (const copyKey of localKeys()) {
      if (!copyKey.startsWith(HANDOVER_PREFIX)) continue;
      const key = keyOfBookkeeping(copyKey, HANDOVER_PREFIX);
      if (copies.has(key)) {
        watchCopy(key);
        continue;
      }
      const tail = parseRevision(handoverTail(decodeHandover(localGet(copyKey))));
      if (!tail || now - tail.at > HANDOVER_STALE_MS) localRemove(copyKey);
    }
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

  function scheduleRetry(): void {
    cancelRetry?.();
    cancelRetry = later(() => {
      cancelRetry = null;
      void flushNow();
    }, deps.retryMs);
  }

  /** What memory holds for `key`, as a write for the database. */
  function writeOf(key: string): DeviceWrite {
    const item: DeviceWrite = { key, value: warm.get(key) ?? null, rev: revs.get(key) ?? null };
    if (parents.has(key)) item.parent = parents.get(key)!;
    return item;
  }

  /**
   * Take `keys` off the queue and hand what memory holds for them to the database in one transaction — guarded,
   * or `blind` (see {@link flushOnHide}). Starts synchronously; never rejects.
   */
  function send(target: DeviceBackend, keys: readonly string[], blind: boolean): Promise<void> {
    const batch = keys.map(writeOf);
    for (const key of keys) {
      pending.delete(key);
      inFlight.set(key, (inFlight.get(key) ?? 0) + 1);
    }
    const controller = blind || typeof AbortController === 'undefined' ? null : new AbortController();
    const flight: Flight | null = controller ? { batch, withdraw: () => controller.abort(), withdrawn: false } : null;
    let write: Promise<Array<[string, string]>>;
    try {
      write = target.writeMany(batch, blind ? { blind: true } : controller ? { signal: controller.signal } : undefined);
    } catch (error) {
      write = Promise.reject(error);
    }
    if (flight) flights.add(flight);
    const job: Promise<void> = write
      .then(
        (skipped) => ({ saved: true, skipped, error: null as unknown }),
        (error: unknown) => ({ saved: false, skipped: [] as Array<[string, string]>, error }),
      )
      .then(({ saved, skipped, error }) => {
        jobs.delete(job);
        if (flight) flights.delete(flight);
        for (const { key } of batch) {
          const holders = (inFlight.get(key) ?? 1) - 1;
          if (holders > 0) inFlight.set(key, holders);
          else inFlight.delete(key);
        }
        if (sealed || disposed) return;
        if (saved) {
          onFlushed(batch, new Map(skipped));
        } else if (isRefusal(error)) {
          // The backend will never take this batch (the office server refused this user these stores): the action is
          // lost whole, and every key goes back to what the backend holds.
          remote = remote.then(() => takeBackendVersion(batch.map((item) => [item.key, item.rev])));
        } else if (!flight?.withdrawn) {
          onFlushFailed(batch.map((item) => item.key));
          if (!isQuotaError(error)) recover();
        }
        // A withdrawn write failed on purpose: its keys went out again with a write of their own.
      });
    jobs.add(job);
    return job;
  }

  /** Hand everything queued to the database in one guarded transaction. Starts synchronously; never rejects. */
  function flushNow(): Promise<void> {
    const target = backend;
    if (!target || sealed || pending.size === 0) return Promise.resolve();
    cancelRetry?.();
    cancelRetry = null;
    // What is written from here on belongs to the next tick (the next action).
    tickGroup = null;
    return send(target, Array.from(pending), false);
  }

  /**
   * Whether this window holds the latest revision of `key` — as far as the
   * revision stamps in `localStorage` tell, read synchronously: no other
   * window has stamped a later one, and this window's write of it was not
   * already out of date when it was made.
   */
  function holdsLatest(key: string): boolean {
    const own = ownWrites.get(key);
    if (own?.contested && own.rev === revs.get(key)) return false;
    return !isNewerRevision(localGet(revisionKeyOf(key)), revs.get(key) ?? null);
  }

  /** `keys` by action — what one tick of this window wrote; a key that is not this window's latest write stands alone. */
  function actionsOf(keys: Iterable<string>): string[][] {
    const actions = new Map<Set<string> | string, string[]>();
    for (const key of keys) {
      const own = ownWrites.get(key);
      const id = own && own.rev === revs.get(key) ? own.group : key;
      const action = actions.get(id);
      if (action) action.push(key);
      else actions.set(id, [key]);
    }
    return Array.from(actions.values());
  }

  /**
   * The page is being hidden or unloaded (`pagehide`; `visibilitychange` to
   * hidden): whatever this window has not saved must be on its way to the
   * database — committed — before this task ends. A guarded write puts nothing
   * until its read of the stored revisions has answered, a task later, and a
   * page that goes away in between (closed at once, or navigated away in the
   * task that wrote) never commits it: measured in a browser, such a write
   * almost never reached the disk, and only the hand-over copy kept it — when
   * there was one. So, all in this task:
   *
   *  1. Take what the other windows have written, as before a user action
   *     (`refresh`). A later revision of a key this window has an unsaved write
   *     for is taken now; an action of this window that it overrides is taken
   *     back whole and reported now, while the page can still say so.
   *  2. An action with a write that was out of date when it was made
   *     (`contested`: another window had stamped the same or a later revision
   *     first, so that revision cannot carry this write) has lost, whatever its
   *     value is — even when this window could not take it. It is taken back
   *     whole now and reported: its keys go back to what they held before it.
   *  3. Withdraw the guarded writes still waiting for their read. Such a
   *     transaction needs a later task of this page, and it holds back every
   *     write queued behind it: when the page goes, the browser aborts them all.
   *     Their keys are written again below, with what memory holds now.
   *  4. Write blind — put as it is, without reading the stored revisions, and
   *     commit in this task — every action of which this window holds the
   *     latest revision of every key. No later revision can be in the database:
   *     a window stamps a revision before it saves it, a stamp only moves
   *     forward, and this window has read the stamps. (Two processes can, for a
   *     moment, each read their own stamp as the latest: see 6.)
   *  5. Another window has stamped a later revision of a key after this window
   *     last looked, and its value could not be taken (its hand-over copy was
   *     refused, or its tick is not over). This window's unsaved write of the
   *     key must not go blind over it. Either that revision was built on this
   *     write — the other window took it from the hand-over copy before it
   *     acted: then it carries this write, and that window saves it as part of
   *     its own, the rest of this window's action with it (it took the whole
   *     tick). Or it was not — the two acted in the same instant: then this
   *     write lost, and must be lost whole, never in part, and reported. Which
   *     of the two, only the later revision's parent tells, and that is in the
   *     database. So the whole action keeps the guarded write: the database
   *     leaves out what is older than what it holds, and this window, told of
   *     the later revision, takes the action back and says so. A page that goes
   *     away first saves nothing of the action from here: in the first case the
   *     other window has it all; in the second only a window that lives on can
   *     take an action back, and another window may still take the rest of it
   *     from its hand-over copies — as it could before this window hid.
   *  6. Announce the blind writes now, values included (`saving`), not after
   *     they commit: the page may not live to. Another window takes a key that
   *     is later than what it holds — the hand-over copy may have been refused —
   *     and saves it too. And if two windows in two processes stamped the same
   *     key in the same instant without seeing each other's stamp, a window that
   *     holds a later revision than one written blind saves its own again, so
   *     the database does not stay on the older one.
   */
  function flushOnHide(): Promise<void> {
    const target = backend;
    if (!target || sealed) return Promise.resolve();
    const waiting = Array.from(flights).filter((flight) => !flight.withdrawn);
    const contested = Array.from(ownWrites).filter(([key, own]) => own.contested && own.rev === revs.get(key) && inDatabase(key));
    if (pending.size === 0 && waiting.length === 0 && contested.length === 0) return Promise.resolve();
    // 1.
    refresh();
    // 2. (What `refresh` took is no longer this window's write.)
    const lost: string[] = [];
    for (const [key, own] of contested) {
      if (ownWrites.get(key) !== own || own.rev !== revs.get(key)) continue;
      if (withdraw(key, own)) lost.push(key, ...takeBack(own, key));
    }
    notify(lost);
    // 3.
    const unsaved = new Set(pending);
    for (const flight of waiting) {
      flight.withdrawn = true;
      flight.withdraw();
      for (const { key } of flight.batch) unsaved.add(key);
    }
    if (unsaved.size === 0) return Promise.resolve();
    cancelRetry?.();
    cancelRetry = null;
    tickGroup = null;
    // 4. and 5.
    const blind: string[] = [];
    const guarded: string[] = [];
    for (const action of actionsOf(unsaved)) (action.every(holdsLatest) ? blind : guarded).push(...action);
    const sent: Array<Promise<void>> = [];
    if (blind.length) {
      sent.push(send(target, blind, true));
      // 6.
      const sentRevs: Record<string, string> = {};
      const values: Record<string, string | null> = {};
      const sentParents: Record<string, string | null> = {};
      for (const { key, value, rev, parent } of blind.map(writeOf)) {
        values[key] = value;
        if (rev !== null) sentRevs[key] = rev;
        if (parent !== undefined) sentParents[key] = parent;
      }
      try {
        channel?.post({ type: 'saving', keys: blind, revs: sentRevs, values, parents: sentParents });
      } catch {
        /* the hand-over copies, and the database, still have it */
      }
    }
    if (guarded.length) sent.push(send(target, guarded, false));
    return Promise.all(sent).then(() => undefined);
  }

  function onFlushed(batch: readonly DeviceWrite[], skipped: ReadonlyMap<string, string>): void {
    const keys: string[] = [];
    const sentRevs: Record<string, string> = {};
    const sentParents: Record<string, string | null> = {};
    const values: Record<string, string | null> = {};
    const behind: string[] = [];
    const refused: Array<[string, string | null]> = [];
    for (const { key, value, rev, parent } of batch) {
      failed.delete(key);
      const stored = skipped.get(key);
      if (stored !== undefined) {
        const storedRev = stored === null ? null : parseRevisionRow(stored).rev;
        const held = revs.get(key) ?? null;
        if (isNewerRevision(storedRev, held)) {
          // The database already holds a later revision than this window: fetch it. This write did not land, so
          // unless the stored revision was built on it, its action has lost — however long ago it was made.
          const own = ownWrites.get(key);
          if (own && own.rev === rev) own.contested = true;
          behind.push(key);
        } else if (held === rev && storedRev !== held) {
          // Left out although it orders later: the office server takes a write only from a computer that had seen
          // what it holds (see `mayReplace` in server/lib/revision.cjs). What the server holds stands.
          refused.push([key, rev]);
        }
        continue;
      }
      keys.push(key);
      if (rev !== null) sentRevs[key] = rev;
      if (parent !== undefined) sentParents[key] = parent;
      values[key] = value;
    }
    clearProblemIfHealthy();
    if (keys.length) {
      try {
        channel?.post({ type: 'changed', keys, revs: sentRevs, values, parents: sentParents });
      } catch {
        /* the other windows catch up with the next change */
      }
    }
    if (behind.length) remote = remote.then(() => applyRemote(behind));
    if (refused.length) remote = remote.then(() => takeBackendVersion(refused));
  }

  /**
   * The backend refused these writes for good (`[key, the revision sent]`): take what it holds for each key this
   * window has not written again since, and take back the rest of the actions they belonged to — they are lost
   * whole, and the conflict listeners are told.
   */
  async function takeBackendVersion(writes: ReadonlyArray<readonly [string, string | null]>): Promise<void> {
    const target = backend;
    if (!target || sealed) return;
    const wanted = writes.filter(([key, rev]) => inDatabase(key) && (revs.get(key) ?? null) === rev && !hasUnflushed(key));
    if (!wanted.length) return;
    const keys = wanted.map(([key]) => key);
    let read: Array<string | null>;
    try {
      read = await target.getMany([...keys, ...keys.map(revisionKeyOf)]);
    } catch {
      recover();
      return;
    }
    if (sealed) return;
    const changed: string[] = [];
    const groups = new Set<Set<string>>();
    wanted.forEach(([key, rev], i) => {
      // Written again meanwhile: that write goes out on its own and meets the same guard.
      if ((revs.get(key) ?? null) !== rev || hasUnflushed(key)) return;
      const own = ownWrites.get(key);
      if (own && own.rev === rev) {
        groups.add(own.group);
        ownWrites.delete(key);
      }
      const value = read[i] ?? null;
      const row = read[keys.length + i] ?? null;
      if (value === null) warm.delete(key);
      else warm.set(key, value);
      if (row === null) {
        revs.delete(key);
        parents.delete(key);
      } else {
        const parsed = parseRevisionRow(row);
        revs.set(key, parsed.rev);
        if (parsed.parent === undefined) parents.delete(key);
        else parents.set(key, parsed.parent);
      }
      failed.delete(key);
      changed.push(key);
    });
    if (!changed.length) return;
    const reverted: string[] = [];
    for (const group of groups) {
      for (const key of group) {
        if (changed.includes(key)) continue;
        const write = ownWrites.get(key);
        if (!write || write.group !== group || revs.get(key) !== write.rev || !inDatabase(key)) continue;
        if (withdraw(key, write)) reverted.push(key);
      }
    }
    if (reverted.length) scheduleFlush();
    clearProblemIfHealthy();
    const all = [...changed, ...reverted];
    notify(all);
    for (const listener of Array.from(conflictListeners)) {
      try {
        listener(all);
      } catch {
        /* one listener failing must not starve the others */
      }
    }
  }

  function onFlushFailed(keys: string[]): void {
    for (const key of keys) {
      failed.add(key);
      // Queue the key again: the next flush writes what memory holds by then — never the stale batch.
      pending.add(key);
    }
    deps.report('full');
    // The next write retries; so does this timer when nothing else is written.
    scheduleRetry();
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

  /** Load what a backend holds: values into `values`, their revisions into `revisions`. */
  function sort(entries: ReadonlyArray<readonly [string, string]>): {
    values: Map<string, string>;
    revisions: Map<string, string>;
    origins: Map<string, string | null>;
  } {
    const values = new Map<string, string>();
    const revisions = new Map<string, string>();
    const origins = new Map<string, string | null>();
    for (const [key, value] of entries) {
      if (key.startsWith(REVISION_PREFIX)) {
        const row = parseRevisionRow(value);
        const owner = keyOfBookkeeping(key, REVISION_PREFIX);
        revisions.set(owner, row.rev);
        if (row.parent !== undefined) origins.set(owner, row.parent);
      } else {
        values.set(key, value);
      }
    }
    return { values, revisions, origins };
  }

  /**
   * A write failed for a reason other than a full disk: the connection may
   * have died (browsers drop it under memory pressure, or when site data is
   * cleared). Open a new one and reconcile by revision — what the database
   * holds in a later revision is taken from it, everything else this window
   * holds is written back (the database leaves out what it already has).
   */
  function recover(): void {
    const stale = backend;
    if (recovering || sealed || !stale) return;
    const attempt = async (): Promise<void> => {
      let fresh: DeviceBackend | null = null;
      try {
        fresh = await within(deps.openBackend(), deps.openTimeoutMs);
        const saved = sort(await within(fresh.getAll(), deps.openTimeoutMs));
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
        for (const key of new Set([...saved.values.keys(), ...saved.revisions.keys(), ...warm.keys(), ...revs.keys()])) {
          if (!inDatabase(key)) continue;
          const stored = saved.revisions.get(key) ?? null;
          const held = revs.get(key) ?? null;
          const theirs = saved.values.get(key) ?? null;
          const mine = warm.get(key) ?? null;
          if (stored !== null && isNewerRevision(stored, held)) {
            // Saved by another window meanwhile.
            changed.push(...accept(key, stored, theirs, true, saved.origins.has(key) ? saved.origins.get(key)! : undefined));
            if (theirs !== mine) changed.push(key);
          } else if (stored === held && theirs === mine) {
            // Already there.
          } else if (held === null && mine === null && !hasUnflushed(key)) {
            // A key this window has never held, saved without a revision (moved from localStorage by another window).
            if (theirs !== null) {
              warm.set(key, theirs);
              changed.push(key);
            }
          } else {
            // The database lost it, or holds an older revision: write it back.
            pending.add(key);
          }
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
    pending.clear();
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

  function restartAfterReset(): void {
    seal();
    clearWindowKeys();
    deps.reload();
  }

  function onMessage(message: DeviceMessage): void {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'reset-start') {
      if (backend) seal();
    } else if (message.type === 'reset') {
      if (backend) restartAfterReset();
      // Still opening: what this window is loading may be what the other one has just wiped.
      else if (opening) resetWhileOpening = true;
    } else if ((message.type === 'changed' || message.type === 'saving') && Array.isArray(message.keys)) {
      remote = remote.then(() => applyChanged(message));
    }
  }

  /**
   * Another window saved these keys (`changed`), or is saving them as its page goes away (`saving`): take every one
   * that is a later revision than this window holds.
   */
  function applyChanged(message: Extract<DeviceMessage, { type: 'changed' | 'saving' }>): Promise<void> | void {
    if (!backend || sealed) return;
    const saving = message.type === 'saving';
    const sentRevs = message.revs && typeof message.revs === 'object' ? message.revs : {};
    const values = message.values && typeof message.values === 'object' ? message.values : {};
    const sentParents = message.parents && typeof message.parents === 'object' ? message.parents : {};
    const changed: string[] = [];
    const unread: string[] = [];
    let saveAgain = false;
    for (const key of message.keys) {
      if (typeof key !== 'string' || !inDatabase(key)) continue;
      const rev = sentRevs[key];
      const value = values[key];
      if (typeof rev !== 'string' || !parseRevision(rev) || !(typeof value === 'string' || value === null) || !Object.hasOwn(values, key)) {
        // Sent without its value: read it — once it is saved.
        if (!saving) unread.push(key);
        continue;
      }
      const held = revs.get(key) ?? null;
      if (!isNewerRevision(rev, held)) {
        // Written blind over a later revision than its writer could see: put the later one back.
        if (saving && isNewerRevision(held, rev)) {
          pending.add(key);
          saveAgain = true;
        }
        continue;
      }
      const parent = sentParents[key];
      const from = Object.hasOwn(sentParents, key) && (parent === null || parseRevision(parent)) ? parent : undefined;
      // A write on its way may not arrive (its page is going away): saved from here too, as from a hand-over copy.
      changed.push(key, ...accept(key, rev, value, !saving, from));
    }
    notify(changed);
    if (saveAgain) scheduleFlush();
    if (unread.length) return applyRemote(unread);
  }

  /** Read these keys from the database and take every one it holds in a later revision than this window. */
  async function applyRemote(keys: string[]): Promise<void> {
    const target = backend;
    if (!target || sealed) return;
    const wanted = keys.filter((key) => inDatabase(key));
    if (!wanted.length) return;
    let read: Array<string | null>;
    try {
      read = await target.getMany([...wanted, ...wanted.map(revisionKeyOf)]);
    } catch {
      // A window that only reads (a kitchen display) learns here that its connection died: reconnecting
      // reconciles everything, this change included.
      recover();
      return;
    }
    if (sealed) return;
    const changed: string[] = [];
    wanted.forEach((key, i) => {
      const value = read[i] ?? null;
      const row = read[wanted.length + i] ?? null;
      const stored = row === null ? null : parseRevisionRow(row).rev;
      const held = revs.get(key) ?? null;
      if (stored !== null ? !isNewerRevision(stored, held) : held !== null || hasUnflushed(key)) return;
      if ((warm.get(key) ?? null) === value && stored === held) return;
      if (stored !== null) changed.push(...accept(key, stored, value, true, parseRevisionRow(row!).parent));
      else if (value === null) warm.delete(key);
      else warm.set(key, value);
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
      if (localOnlyKeys.has(key) || isBookkeeping(key)) continue;
      const value = localGet(key);
      if (value !== null && (isCold(key) || isSavedStore(value))) legacy.push([key, value]);
    }
    if (!legacy.length) return;
    try {
      const coldPresent = legacy.some(([key]) => isCold(key))
        ? new Set(await within(target.listColdKeys(COLD_PREFIX), deps.openTimeoutMs))
        : new Set<string>();
      // The database copy, when there is one, is the newer one.
      const missing = legacy.filter(([key]) => (isCold(key) ? !coldPresent.has(key) : !warm.has(key) && !revs.has(key)));
      if (missing.length) await within(target.putMany(missing), deps.openTimeoutMs);
      for (const [key, value] of missing) if (!isCold(key)) warm.set(key, value);
      for (const [key] of legacy) localRemove(key);
    } catch {
      // The database cannot take the data now: serve it from memory, leave the localStorage copy where it is and
      // write it with the next flush.
      for (const [key, value] of legacy) {
        if (isCold(key) || warm.has(key) || revs.has(key)) continue;
        warm.set(key, value);
        pending.add(key);
        failed.add(key);
      }
      deps.report('full');
      scheduleRetry();
    }
  }

  /**
   * The device has been used (it has users or document sequences), yet none
   * of its saved stores is in `localStorage`: they were moved to the database.
   */
  function dataLivesInDatabase(): boolean {
    const keys = localKeys();
    const used = keys.some((key) => localOnlyKeys.has(key) && key !== `${VERSIONED_PREFIX}settings`);
    return used && !keys.some((key) => !localOnlyKeys.has(key) && !isCold(key) && !isBookkeeping(key) && isSavedStore(localGet(key) ?? ''));
  }

  /** Open the database and read it — one deadline for both. A reset another session could not finish is finished first. */
  async function openAndLoad(): Promise<{ candidate: DeviceBackend; entries: Array<[string, string]> }> {
    const candidate = await deps.openBackend();
    try {
      if (localGet(RESET_MARKER) !== null) {
        await candidate.clear();
        localRemove(RESET_MARKER);
      }
      return { candidate, entries: await candidate.getAll() };
    } catch (error) {
      try {
        candidate.close();
      } catch {
        /* already closed */
      }
      throw error;
    }
  }

  async function start(): Promise<void> {
    let link: DeviceChannel | null = null;
    let request: ReturnType<typeof openAndLoad> | null = null;
    try {
      link = deps.openChannel();
      // Without a channel two windows would silently overwrite each other: stay on localStorage, which has one.
      if (link) {
        link.listen(onMessage);
        request = openAndLoad();
        const { candidate, entries } = await within(request, deps.openTimeoutMs);
        const loaded = sort(entries);
        for (const [key, value] of loaded.values) warm.set(key, value);
        for (const [key, rev] of loaded.revisions) revs.set(key, rev);
        for (const [key, parent] of loaded.origins) parents.set(key, parent);
        backend = candidate;
        channel = link;
      }
    } catch {
      // Missing, blocked or broken database: every key stays in localStorage, exactly as before.
      warm.clear();
      revs.clear();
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
        (late) => late.candidate.close(),
        () => {},
      );
    }
    try {
      stopActions = deps.onUserAction(() => void refresh());
    } catch {
      /* without page events callers can still refresh by hand */
    }
    if (!backend) return;
    if (resetWhileOpening) {
      restartAfterReset();
      return;
    }
    // The database is in use from here on: nothing below may send the store back to localStorage.
    if (deps.migrateLocal) await migrateLegacy(backend);
    takeOverHandovers();
    try {
      stopHide = deps.onHide(() => {
        void flushOnHide();
        // What is saved needs no hand-over copy; what is still on its way keeps one, in case the page dies first.
        for (const key of Array.from(copies.keys())) if (isSaved(key)) releaseCopy(key);
      });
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
    // Refused, not skipped: the caller keeps its copy until the device has taken the archive.
    if (sealed) throw new Error('The device is being reset');
    const full = coldKeyOf(key);
    try {
      if (backend) await backend.putCold(full, value);
      else if (!localWrite(full, value)) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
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
    revs.clear();
    parents.clear();
    ownWrites.clear();
    tickGroup = null;
    tickOpen = false;
    cancelForget?.();
    cancelForget = null;
    stamps.clear();
    chains.clear();
    copies.clear();
    watched.clear();
    seenLocal.clear();
    pending.clear();
    failed.clear();
    const target = backend;
    if (!target) {
      done();
      return;
    }
    // From here until the page navigates away nothing is written, here or in the other windows.
    seal();
    // If this page dies before the database is wiped, the next one to open finishes the job.
    localWrite(RESET_MARKER, String(deps.now()));
    try {
      channel?.post({ type: 'reset-start' });
    } catch {
      /* the other windows still get the final message */
    }
    const wipe = async (): Promise<void> => {
      await settled();
      try {
        await within(target.clear(), deps.openTimeoutMs);
      } catch {
        // The connection may have died: one more try on a new one.
        const fresh = await within(deps.openBackend(), deps.openTimeoutMs);
        try {
          await within(fresh.clear(), deps.openTimeoutMs);
        } finally {
          fresh.close();
        }
      }
      localRemove(RESET_MARKER);
    };
    void wipe()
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
    getItem: (key) => {
      if (isBookkeeping(key)) return null;
      if (inDatabase(key)) {
        watched.add(key);
        // Another window may have written this key a moment ago (a store loaded for the first time, a reload on demand).
        // Everything taken is announced — the key itself too: the caller is not necessarily its only reader (a store
        // already holding it would otherwise keep the old value, and the broadcast that follows brings nothing newer).
        // A listener that reloads the key from here finds nothing new the second time.
        if (!sealed) notify(pull(key));
        return warm.get(key) ?? null;
      }
      const value = localGet(key);
      seenLocal.set(key, value);
      return value;
    },
    setItem: (key, value) => {
      if (isBookkeeping(key)) return;
      if (!inDatabase(key)) {
        if (!sealed) localSet(key, value);
        return;
      }
      const base = { rev: revs.get(key) ?? null, value: warm.get(key) ?? null };
      warm.set(key, value);
      if (sealed) return;
      const rev = nextRevision(key);
      revs.set(key, rev);
      publish(key, rev, value, base, noteOwnWrite(key, rev, base).baseRev);
      pending.add(key);
      scheduleFlush();
    },
    removeItem: (key) => {
      if (isBookkeeping(key)) return;
      if (!inDatabase(key)) {
        if (sealed) return;
        localRemove(key);
        seenLocal.set(key, null);
        return;
      }
      const base = { rev: revs.get(key) ?? null, value: warm.get(key) ?? null };
      warm.delete(key);
      if (sealed) return;
      const rev = nextRevision(key);
      revs.set(key, rev);
      publish(key, rev, null, base, noteOwnWrite(key, rev, base).baseRev);
      pending.add(key);
      scheduleFlush();
    },
  };

  const savedKeys = (): string[] => {
    const keys = new Set<string>(localKeys().filter((key) => !isCold(key) && !isBookkeeping(key)));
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
    revision: (key) => (inDatabase(fullKeyOf(key)) ? (revs.get(fullKeyOf(key)) ?? null) : null),
    flush,
    getCold,
    listColdKeys,
  };

  return {
    configure: (overrides) => {
      if (opening) throw new Error('The device store is already open');
      Object.assign(deps, overrides);
      localOnlyKeys = new Set(deps.localOnly);
    },
    open,
    storage,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh,
    onConflict: (listener) => {
      conflictListeners.add(listener);
      return () => conflictListeners.delete(listener);
    },
    flush,
    putCold,
    getCold,
    listColdKeys,
    reset,
    backendKind,
    inspector,
    dispose: () => {
      disposed = true;
      stopHide?.();
      stopHide = null;
      stopRestore?.();
      stopRestore = null;
      stopActions?.();
      stopActions = null;
      for (const cancel of Array.from(timers)) cancel();
      timers.clear();
      copyTimers.clear();
      listeners.clear();
      conflictListeners.clear();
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

/** Set the store up for another backend (server mode) before {@link openDeviceStore}. */
export const configureDeviceStore = (overrides: Partial<DeviceStoreDeps>): void => device.configure(overrides);

/** The synchronous storage every persisted store reads and writes through. */
export const deviceStorage: DeviceStateStorage = device.storage;

/** Hear about database keys changed by another window of this device. */
export const subscribeDeviceKeys = (listener: (key: string) => void): (() => void) => device.subscribe(listener);

/**
 * Take, synchronously, what other windows of the device have written since
 * this window last looked, and tell the listeners (`syncAcrossTabs`
 * rehydrates the stores). `names` limits it to some stores (`'ledger'` or the
 * full key). Returns whether anything changed. Runs by itself before every
 * user action once the device store is open.
 */
export const refreshDeviceKeys = (names?: readonly string[]): boolean => device.refresh(names);

/**
 * Hear when an action of this window was undone because another window
 * changed the same store in the same instant. `keys` are the stores (full
 * keys) that went back to what they held before the action.
 */
export const subscribeDeviceConflicts = (listener: (keys: string[]) => void): (() => void) => device.onConflict(listener);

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
