/**
 * The device store's backend when the data lives on the office server: the same {@link DeviceBackend} contract as
 * the IndexedDB backend, over HTTP (`/api/kv/…`), with the same semantics enforced by the SERVER, the one commit
 * point of every computer:
 *
 *  - `writeMany` is one request and one atomic commit. A write whose revision may not replace the stored one is left
 *    out and reported back as `[key, stored row]` — the server is stricter than a browser database: a write is taken
 *    only from a computer that had seen what is stored (`mayReplace` in `server/lib/revision.cjs`).
 *  - `blind` writes (the page is being hidden or closed) go out with `fetch(…, { keepalive })` when small enough to
 *    outlive the page; the server guards them like any other write, so an older one never lands.
 *  - A write to stores this user may not change is refused whole (`NotAllowedError`), never retried.
 *  - `clear` is the owner's only.
 *
 * Failures reject with the names the device store understands: `NetworkError` (the server is out of reach: retried,
 * and the connection shows the offline banner), `UnauthorizedError` (signed out), `NotAllowedError` (refused).
 */
import { api, CLIENT_HEADER, ServerError } from '../server/api';
import type { DeviceBackend, DeviceWrite, DeviceWriteOptions } from './deviceBackend';

/** `fetch(…, { keepalive })` carries at most 64 KiB in all; stay under it. */
const KEEPALIVE_LIMIT = 60_000;

export interface ServerBackendHooks {
  /** This window's id, sent with every write so the live updates can tell its own commits apart. */
  clientId: string;
  /**
   * Answers carry the server's commit sequence. `snapshot`: everything up to `seq` is now in this window (the
   * first load). `seen`: the server is at least at `seq` — the live connection catches up if it is behind.
   */
  onSeq?: (seq: number, kind: 'snapshot' | 'seen', generation?: string) => void;
  /** A request failed: `network` (out of reach) or `unauthorized` (the session ended). */
  onFailure?: (kind: 'network' | 'unauthorized') => void;
  /** A request answered. */
  onSuccess?: () => void;
  /** Another `fetch` (tests: a client with its own session cookie). */
  fetch?: typeof fetch;
}

const withdrawn = (): Error => Object.assign(new Error('The write was withdrawn before it was sent'), { name: 'AbortError' });

/** Load nothing: the first call (`getAll`) is the device store's. Resolves at once. */
export function openServerBackend(hooks: ServerBackendHooks): Promise<DeviceBackend> {
  let open = true;
  const headers = { [CLIENT_HEADER]: hooks.clientId };

  async function call<T>(
    path: string,
    options: Parameters<typeof api>[1] = {},
    kind: 'snapshot' | 'seen' = 'seen',
  ): Promise<T> {
    if (!open) throw new Error('The server connection is closed');
    try {
      const result = await api<T>(path, { ...options, headers: { ...headers, ...options.headers }, ...(hooks.fetch ? { fetch: hooks.fetch } : {}) });
      hooks.onSuccess?.();
      const stamp = (result ?? {}) as { seq?: unknown; generation?: unknown };
      if (typeof stamp.seq === 'number') hooks.onSeq?.(stamp.seq, kind, typeof stamp.generation === 'string' ? stamp.generation : undefined);
      return result;
    } catch (error) {
      if (error instanceof ServerError && error.status === 0) hooks.onFailure?.('network');
      if (error instanceof ServerError && error.status === 401) hooks.onFailure?.('unauthorized');
      throw error;
    }
  }

  const backend: DeviceBackend = {
    kind: 'server',
    getAll: async () => (await call<{ seq: number; generation: string; entries: Array<[string, string]> }>('/api/kv', { timeoutMs: 60_000 }, 'snapshot')).entries,
    getMany: async (keys) => (await call<{ seq: number; values: Array<string | null> }>('/api/kv/get', { body: { keys }, timeoutMs: 60_000 })).values,
    putMany: async (entries, alsoDelete = []) => {
      await call('/api/kv/put', { body: { entries, delete: alsoDelete }, timeoutMs: 60_000 });
    },
    writeMany: async (writes: readonly DeviceWrite[], options: DeviceWriteOptions = {}) => {
      // Once sent, a write cannot be called back: the server decides, and the answer is used as usual.
      if (options.signal?.aborted) throw withdrawn();
      const body = { writes, ...(options.blind ? { blind: true } : {}) };
      const keepalive = !!options.blind && JSON.stringify(body).length < KEEPALIVE_LIMIT;
      const result = await call<{ seq: number; skipped: Array<[string, string]> }>('/api/kv/write', { body, keepalive, timeoutMs: 60_000 });
      return result.skipped;
    },
    deleteMany: async (keys) => {
      await call('/api/kv/delete', { body: { keys } });
    },
    clear: async () => {
      await call('/api/kv/clear', { body: {} });
    },
    getCold: async (key) => (await call<{ value: string | null }>(`/api/kv/cold?key=${encodeURIComponent(key)}`, { timeoutMs: 60_000 })).value,
    putCold: async (key, value) => {
      await call('/api/kv/cold', { body: { key, value }, timeoutMs: 60_000 });
    },
    listColdKeys: async (prefix) => (await call<{ keys: string[] }>(`/api/kv/cold-keys?prefix=${encodeURIComponent(prefix)}`)).keys,
    close: () => {
      open = false;
    },
  };
  return Promise.resolve(backend);
}
