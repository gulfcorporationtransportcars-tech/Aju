/**
 * The asynchronous key-value backend behind the device store, and its
 * IndexedDB implementation (database `darwas`, object store `kv`, string
 * values keyed by the same `darwas:v1:<name>` keys the stores use).
 *
 * The facade in `deviceStore.ts` only talks to the {@link DeviceBackend}
 * interface, so another backend (a desktop file store, a test double) is one
 * object with these methods.
 */

/** Keys under this prefix are cold: kept on the device, never loaded into memory at start-up. */
export const COLD_PREFIX = 'darwas:v1:archive:';

export const DEVICE_DB_NAME = 'darwas';
export const DEVICE_DB_STORE = 'kv';
const DEVICE_DB_VERSION = 1;

export interface DeviceBackend {
  readonly kind: 'indexeddb' | (string & {});
  /** Every warm entry (all keys except the cold ones). */
  getAll(): Promise<Array<[key: string, value: string]>>;
  /** Current values of some warm keys, read in one snapshot; `null` where a key is absent. */
  getMany(keys: readonly string[]): Promise<Array<string | null>>;
  /** Write entries (and delete `alsoDelete`) in ONE read-write transaction: all of it lands or none of it. */
  putMany(entries: ReadonlyArray<readonly [key: string, value: string]>, alsoDelete?: readonly string[]): Promise<void>;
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

const failure = (error: unknown, fallback: string): Error => (error instanceof Error ? error : new Error(fallback));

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
   */
  function transact<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => () => T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!open) {
        reject(new Error('The device database is closed'));
        return;
      }
      let tx: IDBTransaction;
      let result: () => T;
      try {
        tx = db.transaction(DEVICE_DB_STORE, mode);
        result = work(tx.objectStore(DEVICE_DB_STORE));
      } catch (error) {
        // `InvalidStateError`: the browser closed the connection behind our back.
        if (typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'InvalidStateError') open = false;
        reject(failure(error, 'The device database refused the transaction'));
        return;
      }
      tx.oncomplete = () => resolve(result());
      tx.onabort = () => reject(failure(tx.error, 'The device database aborted the transaction'));
      tx.onerror = () => reject(failure(tx.error, 'The device database reported an error'));
      // Do not wait for each request's callback before committing a write.
      if (mode === 'readwrite' && typeof tx.commit === 'function') {
        try {
          tx.commit();
        } catch {
          /* already finishing: `oncomplete` / `onabort` settles the promise */
        }
      }
    });
  }

  const coldRange = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}￿`, false, true);
  // Warm keys are everything outside [COLD_PREFIX, COLD_PREFIX + U+FFFF).
  const warmRanges = () => [IDBKeyRange.upperBound(COLD_PREFIX, true), IDBKeyRange.lowerBound(`${COLD_PREFIX}￿`)];

  return {
    kind: 'indexeddb',
    getAll: () =>
      transact('readonly', (store) => {
        const reads = warmRanges().map((range) => ({ keys: store.getAllKeys(range), values: store.getAll(range) }));
        return () => {
          const entries: Array<[string, string]> = [];
          for (const read of reads) {
            read.keys.result.forEach((key, i) => {
              const value: unknown = read.values.result[i];
              if (typeof key === 'string' && typeof value === 'string') entries.push([key, value]);
            });
          }
          return entries;
        };
      }),
    getMany: (keys) =>
      transact('readonly', (store) => {
        const reads = keys.map((key) => store.get(key));
        return () => reads.map((read) => (typeof read.result === 'string' ? read.result : null));
      }),
    putMany: (entries, alsoDelete = []) =>
      transact('readwrite', (store) => {
        for (const [key, value] of entries) store.put(value, key);
        for (const key of alsoDelete) store.delete(key);
        return () => undefined;
      }),
    deleteMany: (keys) =>
      transact('readwrite', (store) => {
        for (const key of keys) store.delete(key);
        return () => undefined;
      }),
    clear: () =>
      transact('readwrite', (store) => {
        store.clear();
        return () => undefined;
      }),
    getCold: (key) =>
      transact('readonly', (store) => {
        const read = store.get(key);
        return () => (typeof read.result === 'string' ? read.result : null);
      }),
    putCold: (key, value) =>
      transact('readwrite', (store) => {
        store.put(value, key);
        return () => undefined;
      }),
    listColdKeys: (prefix) =>
      transact('readonly', (store) => {
        const read = store.getAllKeys(coldRange(prefix));
        return () => read.result.filter((key): key is string => typeof key === 'string');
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
 */
export function openIndexedDbBackend(factory?: IDBFactory): Promise<DeviceBackend> {
  return new Promise<DeviceBackend>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      const idb = factory ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB);
      if (!idb) throw new Error('IndexedDB is not available');
      request = idb.open(DEVICE_DB_NAME, DEVICE_DB_VERSION);
    } catch (error) {
      reject(failure(error, 'IndexedDB refused to open'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DEVICE_DB_STORE)) db.createObjectStore(DEVICE_DB_STORE);
    };
    request.onerror = () => reject(failure(request.error, 'IndexedDB failed to open'));
    // `onblocked`: another window holds an older version open. Nothing to do but wait; the caller times out.
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DEVICE_DB_STORE)) {
        db.close();
        reject(new Error('The device database has an unexpected layout'));
        return;
      }
      resolve(wrapDatabase(db));
    };
  });
}
