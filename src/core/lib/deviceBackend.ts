/**
 * The asynchronous key-value backend behind the device store, and its
 * IndexedDB implementation (database `darwas`, object store `kv`, string
 * values keyed by the same `darwas:v1:<name>` keys the stores use).
 *
 * The facade in `deviceStore.ts` only talks to the {@link DeviceBackend}
 * interface, so another backend (a desktop file store, a test double) is one
 * object with these methods.
 */

import { isNewerRevision } from './handover';

/** Keys under this prefix are cold: kept on the device, never loaded into memory at start-up. */
export const COLD_PREFIX = 'darwas:v1:archive:';
/**
 * The revision of a saved value is kept beside it, under this prefix plus the
 * value's key. (The same prefix names the revision stamps in `localStorage`.)
 */
export const REVISION_PREFIX = 'darwas:v1:rev:';
/** Where the revision of `key` is kept. */
export const revisionKeyOf = (key: string): string => `${REVISION_PREFIX}${key.startsWith('darwas:v1:') ? key.slice('darwas:v1:'.length) : key}`;

/**
 * What the database keeps under {@link revisionKeyOf}: the revision, and —
 * where its writer knew it — the revision that value was written on top of
 * (`-` for none): `<rev>` or `<rev> <parent>`.
 */
export function formatRevisionRow(rev: string, parent?: string | null): string {
  return parent === undefined ? rev : `${rev} ${parent ?? '-'}`;
}

/** The parts of a revision row; `parent` is `undefined` when the row does not say. */
export function parseRevisionRow(row: string): { rev: string; parent: string | null | undefined } {
  const space = row.indexOf(' ');
  if (space < 0) return { rev: row, parent: undefined };
  const parent = row.slice(space + 1);
  return { rev: row.slice(0, space), parent: parent === '-' ? null : parent };
}

export const DEVICE_DB_NAME = 'darwas';
export const DEVICE_DB_STORE = 'kv';

/** One write of a flush: `value: null` deletes the key. */
export interface DeviceWrite {
  key: string;
  value: string | null;
  /**
   * The revision of this value. With one, the write only lands if the
   * database does not already hold the same or a later revision of the key —
   * so a slow window can never put an older state back over a newer one.
   */
  rev: string | null;
  /** The revision this value was written on top of (`null`: none); leave out when not known. */
  parent?: string | null;
}

/** How {@link DeviceBackend.writeMany} goes about it. */
export interface DeviceWriteOptions {
  /**
   * Put every write as it is, without reading the stored revisions first, and
   * commit — all of it in the task of the call. A guarded write (the default)
   * puts nothing until its read of the stored revisions has answered, a task
   * later: a page that goes away in between (it is being closed, or has just
   * navigated away) never commits it. Only for a caller that knows that no
   * later revision of these keys can be stored (see `flushOnHide` in
   * `deviceStore.ts`). Nothing is left out: resolves with `[]`.
   */
  blind?: boolean;
  /**
   * Withdraw a guarded write that has not committed yet: it is aborted and
   * rejects (name `AbortError`), and none of it lands. A write that is
   * already committing lands as usual.
   */
  signal?: AbortSignal;
}

export interface DeviceBackend {
  readonly kind: 'indexeddb' | (string & {});
  /** Every warm entry (all keys except the cold ones), revision entries (`darwas:v1:rev:…`) included. */
  getAll(): Promise<Array<[key: string, value: string]>>;
  /** Current values of some warm keys, read in one snapshot; `null` where a key is absent. */
  getMany(keys: readonly string[]): Promise<Array<string | null>>;
  /** Write entries (and delete `alsoDelete`) in ONE read-write transaction: all of it lands or none of it. */
  putMany(entries: ReadonlyArray<readonly [key: string, value: string]>, alsoDelete?: readonly string[]): Promise<void>;
  /**
   * Write values together with their revisions in ONE read-write transaction.
   * A write whose revision is not later than the one stored is left out;
   * resolves with those, as `[key, stored revision row]` (see {@link formatRevisionRow}).
   * With `{ blind: true }` nothing is read or left out, and the transaction
   * is committed in the task of the call (see {@link DeviceWriteOptions}).
   */
  writeMany(writes: readonly DeviceWrite[], options?: DeviceWriteOptions): Promise<Array<[key: string, stored: string]>>;
  deleteMany(keys: readonly string[]): Promise<void>;
  /** Remove everything, warm and cold. */
  clear(): Promise<void>;
  getCold(key: string): Promise<string | null>;
  putCold(key: string, value: string): Promise<void>;
  /** Cold keys that start with `prefix` (a full key prefix), in key order. */
  listColdKeys(prefix: string): Promise<string[]>;
  /** Release the connection. Later calls reject. */
  close(): void;
}

/**
 * The error to reject with. What the database raises keeps its name — the
 * facade tells a full disk (`QuotaExceededError`) from a broken connection by
 * it — also when it is not an `Error` of this realm (a `DOMException` made by
 * a test environment's DOM, or by another frame, fails `instanceof Error`).
 */
function failure(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error;
  if (typeof error === 'object' && error !== null && typeof (error as { name?: unknown }).name === 'string') {
    const { name, message } = error as { name: string; message?: unknown };
    return Object.assign(new Error(typeof message === 'string' && message ? message : fallback, { cause: error }), { name });
  }
  return new Error(fallback);
}

const withdrawn = (): Error => Object.assign(new Error('The write was withdrawn before it committed'), { name: 'AbortError' });

function wrapDatabase(db: IDBDatabase): DeviceBackend {
  let open = true;
  // Another window is upgrading or deleting the database: let it, and let our writes fail loudly instead of blocking it.
  db.onversionchange = () => {
    open = false;
    db.close();
  };
  db.onclose = () => {
    open = false;
  };

  /**
   * Run `work` inside one transaction. The transaction and its requests are
   * created synchronously (so a call made while the page is being hidden is
   * already on its way to disk); the promise settles when it commits.
   * `work` calls `done` once it has issued its last request, and wraps what it
   * does inside a request's callback in `guard` (an error there must undo the
   * whole transaction, not surface as an uncaught error with half of it saved).
   * Aborting `signal` aborts the transaction unless it is already committing.
   */
  function transact<T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore, done: () => void, guard: (step: () => void) => void) => () => T,
    signal?: AbortSignal,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!open) {
        reject(new Error('The device database is closed'));
        return;
      }
      if (signal?.aborted) {
        reject(withdrawn());
        return;
      }
      let tx: IDBTransaction;
      try {
        tx = db.transaction(DEVICE_DB_STORE, mode);
      } catch (error) {
        // `InvalidStateError`: the browser closed the connection behind our back.
        if (typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'InvalidStateError') open = false;
        reject(failure(error, 'The device database refused the transaction'));
        return;
      }
      // A failed request reports its own error before the transaction has one: keep the first, it names the cause
      // (`QuotaExceededError` on a full disk).
      let cause: unknown = null;
      tx.onerror = (event) => {
        cause ??= (event.target as IDBRequest | null)?.error ?? null;
      };
      const onSignal = () => {
        cause ??= withdrawn();
        try {
          tx.abort();
        } catch {
          /* already committing: it lands */
        }
      };
      signal?.addEventListener('abort', onSignal, { once: true });
      const settle = () => signal?.removeEventListener('abort', onSignal);
      tx.onabort = () => {
        settle();
        reject(failure(tx.error ?? cause, 'The device database aborted the transaction'));
      };
      // Commit as soon as the last request is issued — a write without waiting for each request's callback, a read
      // too: a transaction that waits for this page to tell it to commit holds back every write queued behind it, and
      // when the page goes away first, the browser aborts them all.
      // Reads are left to commit by themselves: on an on-disk Chromium profile an explicitly committed read of
      // large values can complete without delivering its results. A read finishes on its own as soon as its
      // requests do, so it holds nothing back for long.
      const done = () => {
        if (mode === 'readonly' || typeof tx.commit !== 'function') return;
        try {
          tx.commit();
        } catch {
          /* already finishing: `oncomplete` / `onabort` settles the promise */
        }
      };
      // Part of the work may already be queued when a step fails: none of it may land.
      const undo = (error: unknown) => {
        cause ??= error;
        try {
          tx.abort();
        } catch {
          /* not started, or already aborted */
        }
        reject(failure(error, 'The device database refused the request'));
      };
      const guard = (step: () => void) => {
        try {
          step();
        } catch (error) {
          undo(error);
        }
      };
      let result: () => T;
      try {
        result = work(tx.objectStore(DEVICE_DB_STORE), done, guard);
      } catch (error) {
        undo(error);
        return;
      }
      tx.oncomplete = () => {
        settle();
        resolve(result());
      };
    });
  }

  /**
   * The result of a read, kept when its request succeeds. On a real on-disk profile, Chromium refuses
   * `request.result` once a committed read-only transaction has completed ("The request has not finished"),
   * so results are never read later from the request itself.
   */
  const kept = <T,>(request: IDBRequest<T>): { value: T | undefined } => {
    const box: { value: T | undefined } = { value: undefined };
    request.addEventListener('success', () => {
      box.value = request.result;
    });
    return box;
  };

  const coldRange = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}￿`, false, true);
  // Warm keys are everything outside [COLD_PREFIX, COLD_PREFIX + U+FFFF).
  const warmRanges = () => [IDBKeyRange.upperBound(COLD_PREFIX, true), IDBKeyRange.lowerBound(`${COLD_PREFIX}￿`)];

  return {
    kind: 'indexeddb',
    getAll: () =>
      transact('readonly', (store, done) => {
        const reads = warmRanges().map((range) => ({ keys: kept(store.getAllKeys(range)), values: kept(store.getAll(range)) }));
        done();
        return () => {
          const entries: Array<[string, string]> = [];
          for (const read of reads) {
            (read.keys.value ?? []).forEach((key, i) => {
              const value: unknown = read.values.value?.[i];
              if (typeof key === 'string' && typeof value === 'string') entries.push([key, value]);
            });
          }
          return entries;
        };
      }),
    getMany: (keys) =>
      transact('readonly', (store, done) => {
        const reads = keys.map((key) => kept(store.get(key)));
        done();
        return () => reads.map((read) => (typeof read.value === 'string' ? read.value : null));
      }),
    putMany: (entries, alsoDelete = []) =>
      transact('readwrite', (store, done) => {
        for (const [key, value] of entries) store.put(value, key);
        for (const key of alsoDelete) store.delete(key);
        done();
        return () => undefined;
      }),
    writeMany: (writes, options = {}) =>
      transact(
        'readwrite',
        (store, done, guard) => {
          const skipped: Array<[string, string]> = [];
          const apply = (write: DeviceWrite) => {
            if (write.value === null) store.delete(write.key);
            else store.put(write.value, write.key);
            if (write.rev !== null) store.put(formatRevisionRow(write.rev, write.parent), revisionKeyOf(write.key));
          };
          if (options.blind) {
            // Everything now, and committed now: nothing waits for a later task of this page.
            for (const write of writes) apply(write);
            done();
            return () => skipped;
          }
          let waiting = 0;
          for (const write of writes) {
            if (write.rev === null) {
              apply(write);
              continue;
            }
            // Read the stored revision and decide inside the same transaction: nothing can slip in between.
            waiting += 1;
            const read = store.get(revisionKeyOf(write.key));
            read.onsuccess = () =>
              guard(() => {
                const stored: unknown = read.result;
                if (typeof stored === 'string' && !isNewerRevision(write.rev, parseRevisionRow(stored).rev)) skipped.push([write.key, stored]);
                else apply(write);
                if (--waiting === 0) done();
              });
          }
          if (waiting === 0) done();
          return () => skipped;
        },
        options.signal,
      ),
    deleteMany: (keys) =>
      transact('readwrite', (store, done) => {
        for (const key of keys) {
          store.delete(key);
          store.delete(revisionKeyOf(key));
        }
        done();
        return () => undefined;
      }),
    clear: () =>
      transact('readwrite', (store, done) => {
        store.clear();
        done();
        return () => undefined;
      }),
    getCold: (key) =>
      transact('readonly', (store, done) => {
        const read = kept(store.get(key));
        done();
        return () => (typeof read.value === 'string' ? read.value : null);
      }),
    putCold: (key, value) =>
      transact('readwrite', (store, done) => {
        store.put(value, key);
        done();
        return () => undefined;
      }),
    listColdKeys: (prefix) =>
      transact('readonly', (store, done) => {
        const read = kept(store.getAllKeys(coldRange(prefix)));
        done();
        return () => (read.value ?? []).filter((key): key is string => typeof key === 'string');
      }),
    close: () => {
      open = false;
      db.close();
    },
  };
}

/**
 * Open (creating it on first use) the device database. Rejects when
 * IndexedDB is missing or refuses to open — the caller then stays on
 * `localStorage`.
 *
 * The database is opened at whatever version it has: a page of this build
 * keeps working when a later build has upgraded the database, as long as the
 * `kv` store is there. A database that lacks the store (created by a tool, or
 * by a probe that opened the name) gets it added.
 */
export function openIndexedDbBackend(factory?: IDBFactory): Promise<DeviceBackend> {
  return new Promise<DeviceBackend>((resolve, reject) => {
    const idb = factory ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB);
    if (!idb) {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const open = (version?: number): void => {
      let request: IDBOpenDBRequest;
      try {
        request = version === undefined ? idb.open(DEVICE_DB_NAME) : idb.open(DEVICE_DB_NAME, version);
      } catch (error) {
        reject(failure(error, 'IndexedDB refused to open'));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(DEVICE_DB_STORE)) db.createObjectStore(DEVICE_DB_STORE);
      };
      request.onerror = () => reject(failure(request.error, 'IndexedDB failed to open'));
      // `onblocked`: another window holds the database open and will not let go. Nothing to do but wait; the caller times out.
      request.onsuccess = () => {
        const db = request.result;
        if (db.objectStoreNames.contains(DEVICE_DB_STORE)) {
          resolve(wrapDatabase(db));
          return;
        }
        const next = db.version + 1;
        db.close();
        // Once: a database that still lacks the store after an upgrade made for it is not ours to use.
        if (version === undefined) open(next);
        else reject(new Error('The device database has an unexpected layout'));
      };
    };
    open();
  });
}
