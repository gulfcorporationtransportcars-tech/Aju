/**
 * The live connection of this window to the office server.
 *
 *  - Live updates: `GET /api/events` (Server-Sent Events, read with `fetch` so it works the same everywhere) pushes
 *    every committed batch — keys, values, revisions, parents and the writing window — to every signed-in computer.
 *    They are handed to the device store exactly as a `changed` message from another window of the same browser,
 *    so stores rehydrate, and an action computed on stale data loses whole (the existing conflict rule).
 *  - Catching up: every event carries the server's commit sequence. After a reconnect the stream starts from the
 *    last sequence this window has (`since`), and before every user action a cheap sequence check
 *    (`GET /api/kv/seq`, at most once a second) fetches what an unlucky window missed (`GET /api/kv/changes`).
 *  - Status: `online`, `offline` (out of reach for more than a moment: the banner shows, and the page is made inert
 *    so nobody keeps working on changes that cannot be saved), `signed-out` (the session ended). It recovers by
 *    itself: reconnecting with backoff, probing `/api/health`.
 *  - A restored backup (another data generation) reloads the page: what it holds is no longer the server's data.
 */
import type { DeviceChannel, DeviceMessage } from '../lib/deviceStore';
import { api, apiUrl, ServerError } from './api';

export type ConnectionState = 'connecting' | 'online' | 'offline' | 'signed-out';

interface ChangedPayload {
  seq: number;
  writer?: string | null;
  keys: string[];
  revs: Record<string, string>;
  values: Record<string, string | null>;
  parents: Record<string, string | null>;
  generation?: string;
  complete?: boolean;
}

export interface ServerConnectionDeps {
  fetch: typeof fetch;
  /** Run `task` after `ms`; returns a canceller. */
  defer: (task: () => void, ms: number) => () => void;
  now: () => number;
  /** Reload the page (a restored backup). */
  reload: () => void;
  /** Call `listener(hidden)` when the page is hidden or shown again; returns the unsubscriber. */
  onVisibility: (listener: (hidden: boolean) => void) => () => void;
}

/** How long the server may be out of reach before the offline banner shows: a blip does not block anyone. */
const OFFLINE_GRACE_MS = 2500;
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15000];
const CHECK_INTERVAL_MS = 1000;
/** No event at all (the server sends a ping every 15 s) for this long: the stream is dead, start a new one. */
const SILENCE_MS = 40_000;
/**
 * A browser keeps at most six connections to one server, and every live stream holds one. A window hidden this
 * long (a tab in the background) lets its stream go, so a computer with many tabs open never runs out; it catches up
 * from its sequence number the moment it is shown again (and the server's guard covers anything in between).
 */
const HIDDEN_RELEASE_MS = 20_000;

export interface ServerConnection {
  readonly clientId: string;
  state(): ConnectionState;
  subscribe(listener: () => void): () => void;
  /** The device store's channel: this browser's other windows plus the server's live updates. */
  channel(local: DeviceChannel | null): DeviceChannel;
  /** Sequence numbers from answers (see `ServerBackendHooks.onSeq`). */
  noteSeq(seq: number, kind: 'snapshot' | 'seen', generation?: string): void;
  noteFailure(kind: 'network' | 'unauthorized'): void;
  noteSuccess(): void;
  /** Cheap check that nothing was missed (throttled): call before user actions. */
  check(): void;
  /** Hear when the user list changed on the server (user administration on another computer). */
  onUsersChanged(listener: () => void): () => void;
  /** The last commit sequence this window has. */
  seq(): number;
  close(): void;
}

function defaultDeps(): ServerConnectionDeps {
  return {
    fetch: (...args) => fetch(...args),
    defer: (task, ms) => {
      const id = setTimeout(task, ms);
      return () => clearTimeout(id);
    },
    now: () => Date.now(),
    reload: () => window.location.reload(),
    onVisibility: (listener) => {
      if (typeof document === 'undefined') return () => {};
      const onChange = () => listener(document.visibilityState === 'hidden');
      document.addEventListener('visibilitychange', onChange);
      return () => document.removeEventListener('visibilitychange', onChange);
    },
  };
}

export function createServerConnection(overrides: Partial<ServerConnectionDeps> = {}): ServerConnection {
  const deps = { ...defaultDeps(), ...overrides };
  const clientId = `${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 8).toString(36)}`;
  let current: ConnectionState = 'connecting';
  const listeners = new Set<() => void>();
  const usersListeners = new Set<() => void>();
  let handler: ((message: DeviceMessage) => void) | null = null;
  let lastSeq = -1;
  let generation: string | null = null;
  let closed = false;
  let streamAbort: AbortController | null = null;
  let streaming = false;
  let attempt = 0;
  let cancelReconnect: (() => void) | null = null;
  let cancelOffline: (() => void) | null = null;
  let cancelSilence: (() => void) | null = null;
  let cancelCatchUp: (() => void) | null = null;
  let lastCheck = 0;
  let catchingUp: Promise<void> | null = null;
  let probing = false;
  /** The stream was let go because the page is hidden: not "offline". */
  let resting = false;
  let cancelRest: (() => void) | null = null;

  function setState(next: ConnectionState): void {
    if (current === next || current === 'signed-out') return;
    current = next;
    for (const listener of Array.from(listeners)) listener();
  }

  /** Out of reach: say so once the grace period is over, unless it came back meanwhile. */
  function wentAway(): void {
    if (cancelOffline || current === 'offline' || current === 'signed-out') return;
    cancelOffline = deps.defer(() => {
      cancelOffline = null;
      if (!streaming) setState('offline');
    }, OFFLINE_GRACE_MS);
  }

  function cameBack(): void {
    cancelOffline?.();
    cancelOffline = null;
    setState('online');
  }

  function signedOut(): void {
    setState('signed-out');
    stopStream();
  }

  function checkGeneration(next: string | undefined): boolean {
    if (!next) return true;
    if (generation === null) {
      generation = next;
      return true;
    }
    if (generation !== next) {
      // The server's data was replaced by a backup: start again from it.
      closed = true;
      deps.reload();
      return false;
    }
    return true;
  }

  function deliver(payload: ChangedPayload): void {
    if (typeof payload.seq === 'number') lastSeq = Math.max(lastSeq, payload.seq);
    if (!handler || !Array.isArray(payload.keys) || !payload.keys.length) return;
    // This window's own commits are already in it.
    if (payload.writer && payload.writer === clientId) return;
    handler({ type: 'changed', keys: payload.keys, revs: payload.revs, values: payload.values, parents: payload.parents });
  }

  function onEvent(event: string, data: string): void {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = data ? (JSON.parse(data) as Record<string, unknown>) : {};
    } catch {
      return;
    }
    if (event === 'hello') {
      if (!checkGeneration(parsed.generation as string | undefined)) return;
      attempt = 0;
      cameBack();
      // A server that restarted from a backup older than what this window has seen: its data went back in time.
      if (typeof parsed.seq === 'number' && lastSeq > parsed.seq) {
        closed = true;
        deps.reload();
      }
    } else if (event === 'changed') {
      const payload = parsed as unknown as ChangedPayload;
      // A commit went by unseen (between two streams): fetch everything since the last one this window has.
      if (lastSeq >= 0 && typeof payload.seq === 'number' && payload.seq > lastSeq + 1 && !payload.complete && payload.generation === undefined) void catchUp();
      deliver(payload);
    } else if (event === 'ping' || event === 'seq') {
      if (event === 'ping' && !checkGeneration(parsed.generation as string | undefined)) return;
      if (typeof parsed.seq === 'number' && parsed.seq > lastSeq) {
        // A commit without stores in it (a sign-in) that follows the last one: nothing was missed.
        if (event === 'seq' && parsed.seq === lastSeq + 1) lastSeq = parsed.seq;
        else void catchUp();
      }
    } else if (event === 'reset') {
      handler?.({ type: 'reset' });
    } else if (event === 'users') {
      for (const listener of Array.from(usersListeners)) listener();
    } else if (event === 'signed-out') {
      signedOut();
    }
  }

  function armSilence(): void {
    cancelSilence?.();
    cancelSilence = deps.defer(() => {
      cancelSilence = null;
      streamAbort?.abort();
    }, SILENCE_MS);
  }

  function stopStream(): void {
    streamAbort?.abort();
    streamAbort = null;
    streaming = false;
    cancelSilence?.();
    cancelSilence = null;
  }

  async function runStream(): Promise<void> {
    if (closed || current === 'signed-out' || streamAbort || resting) return;
    const controller = new AbortController();
    streamAbort = controller;
    try {
      const query = `client=${encodeURIComponent(clientId)}${lastSeq >= 0 ? `&since=${lastSeq}` : ''}`;
      const response = await deps.fetch(apiUrl(`/api/events?${query}`), {
        headers: { Accept: 'text/event-stream', ...(lastSeq >= 0 ? { 'Last-Event-ID': String(lastSeq) } : {}) },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (response.status === 401) {
        signedOut();
        return;
      }
      if (!response.ok || !response.body) throw new Error(`events: ${response.status}`);
      streaming = true;
      armSilence();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        armSilence();
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          let event = 'message';
          const data: string[] = [];
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
          }
          if (data.length) onEvent(event, data.join('\n'));
          if (closed) return;
          boundary = buffer.indexOf('\n\n');
        }
      }
    } catch {
      /* dropped: reconnect below */
    } finally {
      if (streamAbort === controller) streamAbort = null;
      streaming = false;
      cancelSilence?.();
      cancelSilence = null;
    }
    // (`current` may have changed while the stream ran.)
    if (closed || (current as ConnectionState) === 'signed-out' || resting) return;
    wentAway();
    scheduleReconnect();
  }

  function scheduleReconnect(): void {
    if (cancelReconnect || closed) return;
    const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
    attempt += 1;
    cancelReconnect = deps.defer(() => {
      cancelReconnect = null;
      void runStream();
    }, wait);
  }

  /** Fetch what changed since the last sequence this window has, and hand it to the device store. */
  function catchUp(): Promise<void> {
    if (catchingUp || lastSeq < 0 || closed) return catchingUp ?? Promise.resolve();
    const since = lastSeq;
    catchingUp = (async () => {
      try {
        const payload = await api<ChangedPayload>(`/api/kv/changes?since=${since}`, { timeoutMs: 30_000, fetch: deps.fetch });
        if (!checkGeneration(payload.generation)) return;
        cameBack();
        deliver({ ...payload, writer: null });
      } catch (error) {
        if (error instanceof ServerError && error.status === 401) signedOut();
        else if (error instanceof ServerError && error.status === 0) wentAway();
      } finally {
        catchingUp = null;
      }
    })();
    return catchingUp;
  }

  /** While out of reach, ask the server now and then whether it is back (writes are retried by the device store). */
  async function probe(): Promise<void> {
    if (probing || closed) return;
    probing = true;
    try {
      const result = await api<{ seq: number; generation: string }>('/api/kv/seq', { timeoutMs: 4000, fetch: deps.fetch });
      if (!checkGeneration(result.generation)) return;
      cameBack();
      if (result.seq > lastSeq) void catchUp();
      if (!streamAbort) {
        cancelReconnect?.();
        cancelReconnect = null;
        attempt = 0;
        void runStream();
      }
    } catch (error) {
      if (error instanceof ServerError && error.status === 401) signedOut();
      else wentAway();
    } finally {
      probing = false;
    }
  }

  const stopVisibility = deps.onVisibility((hidden) => {
    cancelRest?.();
    cancelRest = null;
    if (hidden) {
      cancelRest = deps.defer(() => {
        cancelRest = null;
        resting = true;
        cancelReconnect?.();
        cancelReconnect = null;
        stopStream();
      }, HIDDEN_RELEASE_MS);
    } else if (resting) {
      resting = false;
      attempt = 0;
      if (lastSeq >= 0) void runStream();
    }
  });

  const connection: ServerConnection = {
    clientId,
    state: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    channel: (local) => ({
      post: (message) => local?.post(message),
      listen: (next) => {
        handler = next;
        local?.listen(next);
      },
      close: () => {
        local?.close();
        connection.close();
      },
    }),
    noteSeq: (seq, kind, nextGeneration) => {
      if (!checkGeneration(nextGeneration)) return;
      if (kind === 'snapshot') {
        lastSeq = Math.max(lastSeq, seq);
        // The first load is in: live updates from here on.
        if (!streamAbort && !cancelReconnect) void runStream();
        return;
      }
      // Our own commit is the next one: nothing in between to miss. Otherwise, give the stream a moment first.
      if (seq > lastSeq + 1 && !cancelCatchUp) {
        cancelCatchUp = deps.defer(() => {
          cancelCatchUp = null;
          if (seq > lastSeq) void catchUp();
        }, 700);
      } else if (seq === lastSeq + 1) {
        lastSeq = seq;
      }
    },
    noteFailure: (kind) => {
      if (kind === 'unauthorized') signedOut();
      else {
        wentAway();
        void probe();
      }
    },
    noteSuccess: () => {
      if (current === 'offline') cameBack();
    },
    check: () => {
      const at = deps.now();
      if (at - lastCheck < CHECK_INTERVAL_MS || closed || current === 'signed-out') return;
      lastCheck = at;
      void probe();
    },
    onUsersChanged: (listener) => {
      usersListeners.add(listener);
      return () => usersListeners.delete(listener);
    },
    seq: () => lastSeq,
    close: () => {
      closed = true;
      stopStream();
      cancelReconnect?.();
      cancelOffline?.();
      cancelCatchUp?.();
      cancelRest?.();
      stopVisibility();
    },
  };
  return connection;
}
