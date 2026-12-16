/**
 * Server mode, before anyone has signed in on this browser: the app runs (the front page, the department sign-in
 * screens, the PIN pads), but the office server serves no data to a browser without a session, and nothing may be
 * kept on this computer instead. So the device store runs on these stand-ins:
 *
 *  - a backend that holds whatever the page writes in memory only (it is gone at the next page load — signing in
 *    loads the page again, on the server's data);
 *  - a channel that reaches no other window (a signed-out window must never hand its memory to a signed-in one);
 *  - a `localStorage` that lets only the per-computer preferences through (language and theme) and keeps every
 *    other key — revision stamps, hand-over copies — in memory as well.
 */
import type { DeviceBackend, DeviceWrite } from './deviceBackend';
import type { DeviceChannel } from './deviceStore';

export const SIGNED_OUT_BACKEND_KIND = 'signed-out';

export function openSignedOutBackend(): Promise<DeviceBackend> {
  const warm = new Map<string, string>();
  const cold = new Map<string, string>();
  const backend: DeviceBackend = {
    kind: SIGNED_OUT_BACKEND_KIND,
    getAll: async () => Array.from(warm.entries()),
    getMany: async (keys) => keys.map((key) => warm.get(key) ?? null),
    putMany: async (entries, alsoDelete = []) => {
      for (const [key, value] of entries) warm.set(key, value);
      for (const key of alsoDelete) warm.delete(key);
    },
    writeMany: async (writes: readonly DeviceWrite[]) => {
      for (const write of writes) {
        if (write.value === null) warm.delete(write.key);
        else warm.set(write.key, write.value);
      }
      return [];
    },
    deleteMany: async (keys) => {
      for (const key of keys) warm.delete(key);
    },
    clear: async () => {
      warm.clear();
      cold.clear();
    },
    getCold: async (key) => cold.get(key) ?? null,
    putCold: async (key, value) => {
      cold.set(key, value);
    },
    listColdKeys: async (prefix) => Array.from(cold.keys()).filter((key) => key.startsWith(prefix)).sort(),
    close: () => {},
  };
  return Promise.resolve(backend);
}

/** A channel to nobody. */
export const SILENT_CHANNEL: DeviceChannel = { post: () => {}, listen: () => {}, close: () => {} };

/** `localStorage` for {@link passThrough} keys, memory for every other one. */
export function signedOutLocalStorage(passThrough: readonly string[]): Storage {
  const memory = new Map<string, string>();
  let real: Storage | null = null;
  try {
    real = typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    real = null;
  }
  const kept = new Set(passThrough);
  const through = (key: string) => real !== null && kept.has(key);
  const keys = (): string[] => {
    const list = Array.from(memory.keys());
    for (const key of kept) {
      if (real?.getItem(key) !== null && real?.getItem(key) !== undefined && !memory.has(key)) list.push(key);
    }
    return list;
  };
  return {
    get length() {
      return keys().length;
    },
    clear: () => memory.clear(),
    getItem: (key) => (through(key) ? real!.getItem(key) : (memory.get(key) ?? null)),
    key: (index) => keys()[index] ?? null,
    removeItem: (key) => {
      if (through(key)) real!.removeItem(key);
      else memory.delete(key);
    },
    setItem: (key, value) => {
      if (through(key)) real!.setItem(key, value);
      else memory.set(key, value);
    },
  };
}
