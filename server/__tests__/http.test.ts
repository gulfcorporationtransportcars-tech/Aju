// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load, removeTempDirs, tempDir } from './helpers';

const { createApp } = load('../lib/app.cjs');
const { Auth, IDLE_MS, ABSOLUTE_MS, verifyPassword, verifyPin } = load('../lib/auth.cjs');

interface Running {
  app: { close: () => Promise<void>; store: { commit: (ops: unknown[]) => unknown }; auth: InstanceType<typeof Auth> };
  base: string;
  clock: { now: number };
}

let running: Running | null = null;

async function start(): Promise<Running> {
  const clock = { now: Date.now() };
  const app = createApp({ dataDir: tempDir(), appDir: null, now: () => clock.now, log: () => {} });
  const address = await app.listen(0, '127.0.0.1');
  running = { app, base: `http://127.0.0.1:${address.port}`, clock };
  return running;
}

afterEach(async () => {
  await running?.app.close();
  running = null;
  removeTempDirs();
});

/** A browser of one computer: keeps its session cookie. */
function client(base: string) {
  let cookie = '';
  const call = async (path: string, init: { method?: string; body?: unknown; csrf?: boolean } = {}) => {
    const method = init.method ?? (init.body === undefined ? 'GET' : 'POST');
    const headers: Record<string, string> = {};
    if (cookie) headers.Cookie = cookie;
    if (method !== 'GET' && init.csrf !== false) headers['X-Requested-With'] = 'darwas';
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}${path}`, { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!.endsWith('=') ? '' : set.split(';')[0]!;
    let data: Record<string, unknown> = {};
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
    return { status: response.status, data, headers: response.headers };
  };
  return { call, cookie: () => cookie };
}

async function addUser(app: Running['app'], input: Record<string, unknown>) {
  const built = await app.auth.buildUser({ branchId: 'hq', ...input });
  if (built.error) throw new Error(built.error);
  app.store.commit(app.auth.userOps(built.user));
  return built.user;
}

const OWNER = { employeeId: 'DH-0001', email: 'owner@example.om', name_en: 'Owner', name_ar: 'المالك', role: 'super_admin', password: 'Owner2026x', pin: '9999' };
const DISPATCHER = { employeeId: 'LG-1002', email: 'dispatch@example.om', name_en: 'Dispatcher', name_ar: 'المنسق', role: 'dispatcher', password: 'Dispatch2026' };

describe('accounts and sessions', () => {
  let r: Running;
  beforeEach(async () => {
    r = await start();
    await addUser(r.app, OWNER);
    await addUser(r.app, DISPATCHER);
  });

  it('hashes passwords and PINs with scrypt and a salt each, and never sends a hash out', async () => {
    const user = r.app.auth.findByIdentifier('DH-0001');
    expect(user.passwordHash).toMatch(/^scrypt:16384:8:1:/);
    expect(user.pinHash).toMatch(/^scrypt:4096:8:1:/);
    expect(await verifyPassword('Owner2026x', user.passwordHash)).toBe(true);
    expect(await verifyPassword('Owner2026y', user.passwordHash)).toBe(false);
    expect(await verifyPin('9999', user.pinHash)).toBe(true);
    const other = await r.app.auth.buildUser({ ...OWNER, employeeId: 'X-1', email: 'x@example.om', pin: undefined });
    expect(other.user.passwordHash).not.toBe(user.passwordHash);
    const owner = client(r.base);
    await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    const { data } = await owner.call('/api/users');
    expect(JSON.stringify(data)).not.toMatch(/scrypt|passwordHash|pinHash/);
    expect((data.users as unknown[]).length).toBe(2);
  });

  it('sets an HttpOnly, SameSite=Strict session cookie (not Secure on plain http) holding a 256-bit token', async () => {
    const response = await fetch(`${r.base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'darwas' },
      body: JSON.stringify({ identifier: 'dispatch@example.om', password: 'Dispatch2026' }),
    });
    expect(response.status).toBe(200);
    const cookie = response.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^darwas_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Secure');
    const body = (await response.json()) as { session: { workspace: string } };
    expect(body.session.workspace).toBe('logistics');
  });

  it('locks an account after five wrong passwords for one minute, and an address after twenty', async () => {
    const browser = client(r.base);
    for (let i = 0; i < 4; i++) {
      expect((await browser.call('/api/auth/login', { body: { identifier: 'LG-1002', password: `wrong${i}xx` } })).status).toBe(401);
    }
    const fifth = await browser.call('/api/auth/login', { body: { identifier: 'LG-1002', password: 'wrong5xx' } });
    expect(fifth.status).toBe(429);
    expect(fifth.data).toMatchObject({ error: 'locked', retryAfter: 60 });
    // The right password does not open a locked account, under its employee ID or its email …
    expect((await browser.call('/api/auth/login', { body: { identifier: 'LG-1002', password: 'Dispatch2026' } })).status).toBe(429);
    expect((await browser.call('/api/auth/login', { body: { identifier: 'Dispatch@Example.om', password: 'Dispatch2026' } })).status).toBe(429);
    // … until the minute is over.
    r.clock.now += 61_000;
    expect((await browser.call('/api/auth/login', { body: { identifier: 'LG-1002', password: 'Dispatch2026' } })).status).toBe(200);
    // Twenty failures from one address, spread over accounts, lock the address for every account.
    for (let i = 0; i < 20; i++) await browser.call('/api/auth/login', { body: { identifier: `nobody${i}`, password: 'whatever1' } });
    const owner = await browser.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    expect(owner.status).toBe(429);
  });

  it('ends a session after 12 hours without a request, and 24 hours after sign-in whatever happens', async () => {
    const browser = client(r.base);
    await browser.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    r.clock.now += IDLE_MS - 60_000;
    expect((await browser.call('/api/auth/me')).status).toBe(200);
    r.clock.now += IDLE_MS - 60_000;
    expect((await browser.call('/api/auth/me')).status).toBe(200);
    // Kept busy, it still ends 24 hours after sign-in.
    r.clock.now += ABSOLUTE_MS - 2 * (IDLE_MS - 60_000) + 1000;
    expect((await browser.call('/api/auth/me')).status).toBe(401);

    const idle = client(r.base);
    await idle.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    r.clock.now += IDLE_MS + 1000;
    expect((await idle.call('/api/auth/me')).status).toBe(401);
    // Ended for good: the next request does not bring it back.
    expect((await idle.call('/api/auth/me')).status).toBe(401);
    expect((await idle.call('/api/kv')).status).toBe(401);

    // A page left open: the server checking its live stream is not the person working, so it still ends.
    const open = client(r.base);
    await open.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    const token = open.cookie().slice(open.cookie().indexOf('=') + 1);
    r.clock.now += IDLE_MS - 60_000;
    expect(r.app.auth.resolve(token, { touch: false })).not.toBeNull();
    r.clock.now += 120_000;
    expect(r.app.auth.resolve(token, { touch: false })).toBeNull();
    expect((await open.call('/api/auth/me')).status).toBe(401);
  });

  it('signs a deactivated user out at once, and keeps the last owner', async () => {
    const owner = client(r.base);
    await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    const dispatcher = client(r.base);
    await dispatcher.call('/api/auth/login', { body: { identifier: 'LG-1002', password: 'Dispatch2026' } });
    const id = (await dispatcher.call('/api/auth/me')).data.user as { id: string };
    expect((await owner.call(`/api/users/${id.id}/active`, { body: { active: false } })).status).toBe(200);
    expect((await dispatcher.call('/api/auth/me')).status).toBe(401);
    const me = (await owner.call('/api/auth/me')).data.user as { id: string };
    expect((await owner.call(`/api/users/${me.id}/active`, { body: { active: false } })).data.error).toBe('cannot_change_self');
    // Only the owner administers users.
    expect((await dispatcher.call('/api/users', { body: { ...DISPATCHER, employeeId: 'Z-1' } })).status).toBe(401);
  });

  it('checks a manager approval PIN on the server and locks it after five wrong ones', async () => {
    const owner = client(r.base);
    await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    const ok = await owner.call('/api/auth/verify-manager-pin', { body: { workspace: 'restaurant', pin: '9999' } });
    expect(ok.status).toBe(200);
    expect((ok.data.approver as { employeeId: string }).employeeId).toBe('DH-0001');
    for (let i = 0; i < 4; i++) expect((await owner.call('/api/auth/verify-manager-pin', { body: { workspace: 'restaurant', pin: '1111' } })).status).toBe(403);
    expect((await owner.call('/api/auth/verify-manager-pin', { body: { workspace: 'restaurant', pin: '1111' } })).status).toBe(429);
    expect((await owner.call('/api/auth/verify-manager-pin', { body: { workspace: 'restaurant', pin: '9999' } })).status).toBe(429);
  });
});

describe('the data API', () => {
  let r: Running;
  beforeEach(async () => {
    r = await start();
    await addUser(r.app, OWNER);
    await addUser(r.app, DISPATCHER);
  });

  const write = (key: string, value: string | null, rev: string, parent?: string | null) => ({ key, value, rev, ...(parent === undefined ? {} : { parent }) });

  it('answers 401 without a session and 403 without the CSRF header', async () => {
    const anonymous = client(r.base);
    expect((await anonymous.call('/api/kv')).status).toBe(401);
    expect((await anonymous.call('/api/kv/write', { body: { writes: [] } })).status).toBe(401);
    const owner = client(r.base);
    expect((await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' }, csrf: false })).status).toBe(403);
    await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    const refused = await owner.call('/api/kv/write', { body: { writes: [write('darwas:v1:ledger', '{}', '1:a:1', null)] }, csrf: false });
    expect(refused).toMatchObject({ status: 403, data: { error: 'csrf' } });
    // A request from a page of another site is refused even with the header.
    const response = await fetch(`${r.base}/api/kv/write`, {
      method: 'POST',
      headers: { Cookie: owner.cookie(), 'X-Requested-With': 'darwas', Origin: 'http://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: [] }),
    });
    expect(response.status).toBe(403);
  });

  it('refuses (403) a write to another department\'s stores, whole: nothing of the batch lands', async () => {
    const dispatcher = client(r.base);
    await dispatcher.call('/api/auth/login', { body: { identifier: 'LG-1002', password: 'Dispatch2026' } });
    const refused = await dispatcher.call('/api/kv/write', {
      body: { writes: [write('darwas:v1:logistics', '{"mine":1}', '1:d:1', null), write('darwas:v1:restaurant', '{"theirs":1}', '1:d:1', null)] },
    });
    expect(refused).toMatchObject({ status: 403, data: { error: 'forbidden', keys: ['darwas:v1:restaurant'] } });
    const all = (await dispatcher.call('/api/kv')).data.entries as Array<[string, string]>;
    expect(all.map(([key]) => key)).not.toContain('darwas:v1:logistics');
    // Its own department and the shared stores are fine; clearing everything is the owner's only.
    expect((await dispatcher.call('/api/kv/write', { body: { writes: [write('darwas:v1:logistics', '{}', '1:d:1', null), write('darwas:v1:ledger', '{}', '1:d:1', null)] } })).status).toBe(200);
    expect((await dispatcher.call('/api/kv/clear', { body: {} })).status).toBe(403);
  });

  it('guards every write by revision and reports what it left out; one request is one commit', async () => {
    const owner = client(r.base);
    await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    const first = await owner.call('/api/kv/write', { body: { writes: [write('darwas:v1:ledger', 'L1', '1:a:1', null), write('darwas:v1:audit', 'A1', '1:a:1', null)] } });
    expect(first.data.skipped).toEqual([]);
    // Another computer, same instant, computed on nothing: its ledger write is refused, and with it the whole batch
    // (its numbering write too): nothing of a lost action lands, every write is reported with what is stored.
    const second = await owner.call('/api/kv/write', { body: { writes: [write('darwas:v1:ledger', 'L-other', '1:b:2', null), write('darwas:v1:numbering', 'N', '1:b:2', null)] } });
    expect(second.data.skipped).toEqual([['darwas:v1:ledger', '1:a:1 -'], ['darwas:v1:numbering', null]]);
    expect(second.data.seq).toBe(first.data.seq);
    // Its next action, built on the refused write before it heard the answer, is refused too.
    const chained = await owner.call('/api/kv/write', { body: { writes: [write('darwas:v1:numbering', 'N2', '2:b:3', '1:b:2')] } });
    expect(chained.data.skipped).toEqual([['darwas:v1:numbering', null]]);
    // The same request sent again (its answer was lost) is no conflict: what is new in it lands.
    const again = await owner.call('/api/kv/write', { body: { writes: [write('darwas:v1:ledger', 'L1', '1:a:1', null), write('darwas:v1:numbering', 'N', '1:a:4', null)] } });
    expect(again.data.skipped).toEqual([['darwas:v1:ledger', '1:a:1 -']]);
    expect(again.data.seq).toBe((first.data.seq as number) + 1);
    // On top of what is stored: lands.
    const third = await owner.call('/api/kv/write', { body: { writes: [write('darwas:v1:ledger', 'L2', '2:b:3', '1:a:1')] } });
    expect(third.data.skipped).toEqual([]);
    const values = await owner.call('/api/kv/get', { body: { keys: ['darwas:v1:ledger', 'darwas:v1:rev:ledger', 'darwas:v1:numbering'] } });
    expect(values.data.values).toEqual(['L2', '2:b:3 1:a:1', 'N']);
  });

  it('pushes every committed batch to the other signed-in computers as it happens', async () => {
    const a = client(r.base);
    const b = client(r.base);
    await a.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Owner2026x' } });
    await b.call('/api/auth/login', { body: { identifier: 'LG-1002', password: 'Dispatch2026' } });
    const controller = new AbortController();
    const response = await fetch(`${r.base}/api/events?client=b`, { headers: { Cookie: b.cookie() }, signal: controller.signal });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader();
    let text = '';
    const read = async (until: string) => {
      while (!text.includes(until)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await read('event: hello');
    await a.call('/api/kv/write', { body: { writes: [write('darwas:v1:ledger', 'L1', '1:a:1', null)] } });
    await read('event: changed');
    const frame = text.slice(text.indexOf('event: changed'));
    const data = JSON.parse(frame.slice(frame.indexOf('data: ') + 6, frame.indexOf('\n', frame.indexOf('data: '))));
    expect(data).toMatchObject({ keys: ['darwas:v1:ledger'], values: { 'darwas:v1:ledger': 'L1' }, revs: { 'darwas:v1:ledger': '1:a:1' }, parents: { 'darwas:v1:ledger': null } });
    controller.abort();
  });
});

describe('the app files', () => {
  it('serves the app with the server-mode marker and a CSP that allows only its own inline script, never a file outside the app', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const path = await import('node:path');
    const root = tempDir();
    const appDir = path.join(root, 'app');
    mkdirSync(path.join(appDir, 'assets'), { recursive: true });
    writeFileSync(path.join(appDir, 'index.html'), '<!doctype html><html><head><script>window.x=1</script></head><body></body></html>');
    writeFileSync(path.join(appDir, 'assets', 'app.js'), 'console.log(1)');
    writeFileSync(path.join(root, 'secret.txt'), 'do not serve');
    const app = createApp({ dataDir: path.join(root, 'data'), appDir, log: () => {} });
    const address = await app.listen(0, '127.0.0.1');
    running = { app, base: `http://127.0.0.1:${address.port}`, clock: { now: Date.now() } };
    const base = running.base;

    const page = await fetch(`${base}/logistics/trips`);
    const html = await page.text();
    expect(html).toContain('<meta name="darwas-server" content="1">');
    const csp = page.headers.get('content-security-policy')!;
    expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');

    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.headers.get('content-type')).toContain('javascript');
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect((await fetch(`${base}/assets/missing.js`)).status).toBe(404);

    for (const attempt of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt']) {
      const response = await fetch(`${base}${attempt}`);
      expect(await response.text(), attempt).not.toContain('do not serve');
    }
    // Too big a body is refused before it is read.
    const huge = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'darwas' },
      body: JSON.stringify({ identifier: 'x'.repeat(200_000), password: 'y' }),
    });
    expect(huge.status).toBe(413);
  });
});

describe('the demo server and the first run', () => {
  it('creates the demo sign-ins on the demo server only, and marks its pages as the demo', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    const path = await import('node:path');
    const root = tempDir();
    const appDir = path.join(root, 'app');
    mkdirSync(appDir, { recursive: true });
    writeFileSync(path.join(appDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');

    const production = createApp({ dataDir: path.join(root, 'data'), appDir, log: () => {}, backups: false });
    expect(await production.ensureDemoAccounts()).toBe(0);
    expect(production.auth.hasUsers()).toBe(false);
    await production.close();

    const app = createApp({ dataDir: path.join(root, 'data-demo'), appDir, demo: true, log: () => {}, backups: false });
    const address = await app.listen(0, '127.0.0.1');
    running = { app, base: `http://127.0.0.1:${address.port}`, clock: { now: Date.now() } };
    expect(await app.ensureDemoAccounts()).toBe(16);
    // Once: a second start finds them.
    expect(await app.ensureDemoAccounts()).toBe(0);

    const health = await client(running.base).call('/api/health');
    expect(health.data).toMatchObject({ demo: true, setupRequired: false });
    expect(await (await fetch(`${running.base}/`)).text()).toContain('<meta name="darwas-server" content="1" data-demo="1">');

    const owner = client(running.base);
    expect((await owner.call('/api/auth/login', { body: { identifier: 'DH-0001', password: 'Darwas@2026' } })).status).toBe(200);
    const cashier = client(running.base);
    expect((await cashier.call('/api/auth/pin', { body: { workspace: 'restaurant', pin: '1111' } })).data).toMatchObject({ user: { employeeId: 'RC-3002' } });
    const users = (await owner.call('/api/users')).data.users as Array<{ id: string; employeeId: string }>;
    expect(users.find((u) => u.employeeId === 'LG-1001')?.id).toBe('usr_lg-1001');
  });

  it('refuses API calls made under another site\'s name (DNS rebinding), and answers under an address or this computer\'s name', async () => {
    const { base } = await start();
    const port = Number(new URL(base).port);
    const { request } = await import('node:http');
    const { hostname } = await import('node:os');
    const statusWith = (host: string) =>
      new Promise<number>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port, path: '/api/setup', method: 'GET', headers: { Host: host } }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on('error', reject);
        req.end();
      });
    expect(await statusWith('evil.example.com')).toBe(403);
    expect(await statusWith(`evil.example.com:${port}`)).toBe(403);
    for (const ok of [`127.0.0.1:${port}`, `192.168.1.20:${port}`, `localhost:${port}`, `${hostname()}:${port}`, `[::1]:${port}`]) {
      expect(await statusWith(ok)).not.toBe(403);
    }
  });

  it('runs the first-run setup once, with the company details as confirmed', async () => {
    const { app, base } = await start();
    const browser = client(base);
    expect((await browser.call('/api/setup')).data).toMatchObject({ required: true, company: { cr: '1248706', tin: '1367238' } });
    const weak = await browser.call('/api/setup', { body: { owner: { ...OWNER, password: 'letters-only' } } });
    expect(weak).toMatchObject({ status: 400, data: { error: 'weak_password' } });
    const done = await browser.call('/api/setup', { body: { company: { name_en: 'Modern Mastiff L.L.C.' }, owner: OWNER } });
    expect(done.status).toBe(200);
    expect(done.data).toMatchObject({ user: { employeeId: 'DH-0001', role: 'super_admin' }, session: { workspace: 'group' } });
    expect((await browser.call('/api/auth/me')).status).toBe(200);
    expect((await browser.call('/api/company')).data).toMatchObject({ company: { name_en: 'Modern Mastiff L.L.C.', cr: '1248706' } });
    expect((await client(base).call('/api/setup', { body: { owner: { ...OWNER, employeeId: 'DH-0002', email: 'x@example.om' } } })).status).toBe(409);
    expect(app.auth.users()).toHaveLength(1);
  });

  it('ends the session a browser held when another person signs in on it', async () => {
    const { app, base } = await start();
    await addUser(app, OWNER);
    await addUser(app, { employeeId: 'RC-3002', email: 'c@example.om', name_en: 'C', name_ar: 'ج', role: 'cashier', password: 'Cashier2026', pin: '1111' });
    const browser = client(base);
    await browser.call('/api/auth/login', { body: { identifier: 'DH-0001', password: OWNER.password } });
    const first = browser.cookie();
    await browser.call('/api/auth/pin', { body: { workspace: 'restaurant', pin: '1111' } });
    expect(browser.cookie()).not.toBe(first);
    expect((await browser.call('/api/auth/me')).data).toMatchObject({ user: { employeeId: 'RC-3002' } });
    // The owner's token is no longer a session.
    const stale = await fetch(`${base}/api/auth/me`, { headers: { Cookie: first } });
    expect(stale.status).toBe(401);
  });
});

describe('one server per data folder', () => {
  it('honours a lock whose server answers as that run, and takes over one left behind by a crash', async () => {
    const { writeFileSync } = await import('node:fs');
    const path = await import('node:path');
    const { serverHolding } = load('../server.cjs');
    const dataDir = tempDir();
    const lockFile = path.join(dataDir, 'server.lock');
    const app = createApp({ dataDir, appDir: null, log: () => {}, backups: false, instance: 'run-1' });
    const address = await app.listen(0, '127.0.0.1');
    running = { app, base: `http://127.0.0.1:${address.port}`, clock: { now: Date.now() } };
    // A process number that is running (this test's parent), as after a restart of the computer.
    const lock = { pid: process.ppid, port: address.port, host: '0.0.0.0', instance: 'run-1', startedAt: new Date(Date.now() - 3_600_000).toISOString() };
    writeFileSync(lockFile, JSON.stringify(lock));
    expect(await serverHolding(dataDir)).toMatchObject({ instance: 'run-1' });
    // The number now belongs to another program: nothing of this server answers as that run.
    writeFileSync(lockFile, JSON.stringify({ ...lock, instance: 'run-0' }));
    expect(await serverHolding(dataDir)).toBeNull();
    writeFileSync(lockFile, JSON.stringify({ ...lock, port: 1, instance: 'run-0' }));
    expect(await serverHolding(dataDir)).toBeNull();
    // A server still starting (its lock is fresh) is not second-guessed.
    writeFileSync(lockFile, JSON.stringify({ ...lock, port: 1, startedAt: new Date().toISOString() }));
    expect(await serverHolding(dataDir)).toMatchObject({ pid: process.ppid });
  });
});
