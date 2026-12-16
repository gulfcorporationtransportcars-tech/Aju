// @vitest-environment node
/**
 * Two computers on one office server, end to end in-process: the real server, and on each "computer" the app's own
 * device store (`createDeviceStore`) on the server backend and live connection, with stores built like the app's.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { createDeviceStore, SERVER_LOCAL_ONLY_KEYS, type DeviceStore } from '../../src/core/lib/deviceStore';
import { initialWhenNothingStored } from '../../src/core/lib/persist';
import { openServerBackend } from '../../src/core/lib/serverBackend';
import { configureApi } from '../../src/core/server/api';
import { createServerConnection, type ServerConnection } from '../../src/core/server/connection';
import { load, removeTempDirs, tempDir } from './helpers';

const { createApp } = load('../lib/app.cjs');

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Numbering {
  counters: Record<string, number>;
}
interface Docs {
  list: string[];
}

type Persisted<T> = UseBoundStore<StoreApi<T>> & { persist: { rehydrate: () => Promise<void> | void } };

interface Computer {
  name: string;
  device: DeviceStore;
  connection: ServerConnection;
  numbering: Persisted<Numbering>;
  docs: Persisted<Docs>;
  conflicts: number;
  fetch: typeof fetch;
}

const NUMBERING = 'darwas:v1:numbering';
const DOCS = 'darwas:v1:logistics';

let app: { close: () => Promise<void>; auth: { buildUser: (input: unknown) => Promise<{ user: unknown; error?: string }>; userOps: (user: unknown) => unknown[] }; store: { commit: (ops: unknown[]) => unknown } } | null = null;
const computers: Computer[] = [];

afterEach(async () => {
  for (const computer of computers.splice(0)) {
    computer.connection.close();
    computer.device.dispose();
  }
  await app?.close();
  app = null;
  removeTempDirs();
});

async function startServer(): Promise<string> {
  app = createApp({ dataDir: tempDir(), appDir: null, log: () => {} });
  const address = await (app as unknown as { listen: (port: number, host: string) => Promise<{ port: number }> }).listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;
  configureApi({ baseUrl: base });
  for (const input of [
    { employeeId: 'LG-1001', email: 'a@example.om', name_en: 'A', name_ar: 'أ', role: 'logistics_manager', password: 'Manager2026', branchId: 'hq' },
    { employeeId: 'LG-1002', email: 'b@example.om', name_en: 'B', name_ar: 'ب', role: 'dispatcher', password: 'Dispatch2026', branchId: 'hq' },
    { employeeId: 'CN-2001', email: 'c@example.om', name_en: 'C', name_ar: 'ج', role: 'construction_manager', password: 'Builder2026', branchId: 'hq' },
  ]) {
    const built = await app!.auth.buildUser(input);
    app!.store.commit(app!.auth.userOps(built.user));
  }
  return base;
}

/** A computer signed in as `identifier`, with the device store open on the server. */
async function computer(base: string, name: string, identifier: string, password: string, docsKey: string = DOCS): Promise<Computer> {
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'darwas' },
    body: JSON.stringify({ identifier, password }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  const withCookie: typeof fetch = (input, init = {}) => fetch(input, { ...init, headers: { ...(init.headers as Record<string, string>), Cookie: cookie } });
  const connection = createServerConnection({ fetch: withCookie, reload: () => {} });
  const device = createDeviceStore({
    local: () => new MemoryStorage(),
    session: () => null,
    openBackend: () =>
      openServerBackend({ clientId: connection.clientId, onSeq: connection.noteSeq, onFailure: connection.noteFailure, onSuccess: connection.noteSuccess, fetch: withCookie }),
    openChannel: () => connection.channel(null),
    localOnly: SERVER_LOCAL_ONLY_KEYS,
    migrateLocal: false,
    report: () => {},
    problem: () => null,
    isHidden: () => false,
    onHide: () => () => {},
    onRestore: () => () => {},
    onUserAction: () => () => {},
    reload: () => {},
    windowId: () => name,
  });
  await device.open();
  expect(device.backendKind()).toBe('server');
  const storage = createJSONStorage<Numbering>(() => device.storage);
  // As `persistConfig`: a store whose saved state is gone goes back to its initial state.
  const numbering = create<Numbering>()(persist(() => ({ counters: {} }), { name: NUMBERING, storage, version: 1, merge: initialWhenNothingStored<Numbering>() }));
  const docs = create<Docs>()(
    persist(() => ({ list: [] as string[] }), { name: docsKey, storage: createJSONStorage<Docs>(() => device.storage), version: 1, merge: initialWhenNothingStored<Docs>() }),
  );
  // As `syncAcrossTabs`: a change from elsewhere rehydrates the store.
  device.subscribe((key) => {
    if (key === NUMBERING) void numbering.persist.rehydrate();
    if (key === docsKey) void docs.persist.rehydrate();
  });
  const made: Computer = { name, device, connection, numbering, docs, conflicts: 0, fetch: withCookie };
  device.onConflict(() => {
    made.conflicts += 1;
  });
  computers.push(made);
  return made;
}

/** What `nextDocNumber` does, plus the document it numbers — one action, one tick. */
function issueWaybill(computer: Computer): string {
  computer.device.refresh();
  void computer.numbering.persist.rehydrate();
  const next = (computer.numbering.getState().counters.WB ?? 0) + 1;
  computer.numbering.setState({ counters: { WB: next } });
  const number = `WB-${String(next).padStart(5, '0')}`;
  // The document records which computer issued it.
  const doc = `${number} ${computer.name}`;
  computer.docs.setState((state) => ({ list: [...state.list, doc] }));
  return doc;
}

async function serverValue(computer: Computer, key: string): Promise<string | null> {
  const response = await computer.fetch(`${new URL('/api/kv/get', (await import('../../src/core/server/api')).apiUrl('/')).href}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'darwas' },
    body: JSON.stringify({ keys: [key] }),
  });
  return ((await response.json()) as { values: Array<string | null> }).values[0] ?? null;
}

/** Wait until both computers hold what the server holds. */
async function settle(all: Computer[]): Promise<void> {
  for (let i = 0; i < 100; i++) {
    await Promise.all(all.map((c) => c.device.flush()));
    await wait(40);
    const [numbering, docs] = [await serverValue(all[0]!, NUMBERING), await serverValue(all[0]!, DOCS)];
    if (all.every((c) => c.device.inspector.get(NUMBERING) === numbering && c.device.inspector.get(DOCS) === docs)) return;
  }
  throw new Error('The computers did not settle');
}

/** Wait until every computer holds what the server holds for `keys` and the sequence. */
async function settleAll(all: Computer[], keys: string[]): Promise<void> {
  for (let i = 0; i < 150; i++) {
    await Promise.all(all.map((c) => c.device.flush()));
    await wait(40);
    const stored = await Promise.all([NUMBERING, ...keys].map((key) => serverValue(all[0]!, key)));
    if (all.every((c) => [NUMBERING, ...keys].every((key, k) => c.device.inspector.get(key) === stored[k]))) return;
  }
  throw new Error('The computers did not settle');
}

describe('two computers on one server', () => {
  it('see each other\'s changes live', async () => {
    const base = await startServer();
    const a = await computer(base, 'A', 'LG-1001', 'Manager2026');
    const b = await computer(base, 'B', 'LG-1002', 'Dispatch2026');
    await wait(100);
    const number = issueWaybill(a);
    for (let i = 0; i < 100 && !b.docs.getState().list.includes(number); i++) await wait(20);
    expect(b.docs.getState().list).toEqual([number]);
    expect(number).toBe('WB-00001 A');
    expect(b.numbering.getState().counters.WB).toBe(1);
  });

  it('never issue a document number twice, and leave no gaps, when both issue at the same instant', async () => {
    const base = await startServer();
    const a = await computer(base, 'A', 'LG-1001', 'Manager2026');
    const b = await computer(base, 'B', 'LG-1002', 'Dispatch2026');
    await wait(100);
    const want = 6;
    const done = new Map<Computer, string[]>([
      [a, []],
      [b, []],
    ]);
    let rounds = 0;
    let attempts = 0;
    while ([a, b].some((c) => done.get(c)!.length < want) && rounds < 60) {
      rounds += 1;
      // Both press "Create" in the same instant: neither can have seen the other's number.
      const issued = [a, b].filter((c) => done.get(c)!.length < want).map((c) => [c, issueWaybill(c)] as const);
      attempts += issued.length;
      await settle([a, b]);
      const list = JSON.parse((await serverValue(a, DOCS))!).state.list as string[];
      // A number that made it onto the server is kept by the computer that issued it; the other action was taken back.
      for (const [c, number] of issued) if (list.includes(number) && c.docs.getState().list.includes(number)) done.get(c)!.push(number);
    }
    const list = JSON.parse((await serverValue(a, DOCS))!).state.list as string[];
    const counter = JSON.parse((await serverValue(a, NUMBERING))!).state.counters.WB as number;
    expect(list).toHaveLength(2 * want);
    const numbers = list.map((doc) => doc.split(' ')[0]!);
    expect(new Set(numbers).size).toBe(numbers.length);
    // No gaps: exactly 1..n, and the sequence stands at n.
    expect([...numbers].sort()).toEqual(Array.from({ length: 2 * want }, (_, i) => `WB-${String(i + 1).padStart(5, '0')}`));
    expect(list.filter((doc) => doc.endsWith(' A'))).toHaveLength(want);
    expect(counter).toBe(2 * want);
    // The race happened, and every lost action was reported to its computer (so the person is told to repeat it).
    expect(a.conflicts + b.conflicts).toBeGreaterThan(0);
    expect(a.conflicts + b.conflicts).toBe(attempts - 2 * want);
    // Both computers hold exactly what the server holds.
    expect(a.docs.getState().list).toEqual(list);
    expect(b.docs.getState().list).toEqual(list);
  });

  it('three computers of different departments issuing from one sequence without pause never share a number', async () => {
    const base = await startServer();
    const keys = ['darwas:v1:logistics', 'darwas:v1:logistics-fleet', 'darwas:v1:construction'];
    const all = [
      await computer(base, 'A', 'LG-1001', 'Manager2026', keys[0]),
      await computer(base, 'B', 'LG-1002', 'Dispatch2026', keys[1]),
      await computer(base, 'C', 'CN-2001', 'Builder2026', keys[2]),
    ];
    await wait(100);
    const want = 8;
    const listOnServer = async (key: string) => JSON.parse((await serverValue(all[0]!, key)) ?? '{"state":{"list":[]}}').state.list as string[];
    // Each computer keeps issuing, 0 to 10 ms apart — often before it has heard whether its last action went through
    // — without waiting for the others; a lost action is simply done again (as the person would after the notice).
    for (let phase = 0; phase < 10; phase++) {
      const missing = await Promise.all(keys.map(async (key) => want - (await listOnServer(key)).length));
      if (missing.every((count) => count <= 0)) break;
      await Promise.all(
        all.map(async (c, index) => {
          for (let i = 0; i < missing[index]!; i++) {
            issueWaybill(c);
            await c.device.flush();
            await wait((index * 3 + i * 7) % 11);
          }
        }),
      );
      await settleAll(all, keys);
    }
    const lists = await Promise.all(keys.map(listOnServer));
    const numbers = lists.flat().map((doc) => doc.split(' ')[0]!);
    const counter = JSON.parse((await serverValue(all[0]!, NUMBERING))!).state.counters.WB as number;
    expect(lists.map((list) => list.length)).toEqual([want, want, want]);
    // Never the same number twice, no gaps, and the sequence stands at the last one issued.
    expect(new Set(numbers).size).toBe(numbers.length);
    expect([...numbers].sort()).toEqual(Array.from({ length: 3 * want }, (_, i) => `WB-${String(i + 1).padStart(5, '0')}`));
    expect(counter).toBe(3 * want);
    // Every computer holds what the server holds.
    all.forEach((c, index) => expect(c.docs.getState().list).toEqual(lists[index]));
  }, 30_000);

  it('a computer that missed events (stream down) catches up from the sequence it has', async () => {
    const base = await startServer();
    const a = await computer(base, 'A', 'LG-1001', 'Manager2026');
    const b = await computer(base, 'B', 'LG-1002', 'Dispatch2026');
    await wait(100);
    // B stops listening; A carries on.
    b.connection.close();
    const first = issueWaybill(a);
    await a.device.flush();
    await wait(100);
    expect(b.docs.getState().list).toEqual([]);
    // A new connection for B, starting from the sequence B has: it catches up.
    const again = createServerConnection({ fetch: b.fetch, reload: () => {} });
    const received: string[][] = [];
    again.channel(null).listen((message) => {
      if (message.type === 'changed') received.push(message.keys);
    });
    again.noteSeq(b.connection.seq(), 'snapshot');
    for (let i = 0; i < 100 && !received.flat().includes(DOCS); i++) await wait(20);
    again.close();
    expect(received.flat()).toContain(DOCS);
    expect(first).toBe('WB-00001 A');
  });
});
