/**
 * The app's sign-in module in server mode (`core/auth`), against the real office server in-process: sign-in and its
 * lockout, the approval PIN checked by the server and then honoured by the synchronous store action, and user
 * administration through the server — never a hash in the browser.
 *
 * The module decides its mode when it is imported, so each test loads a fresh copy of it under the server's marker.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { load, removeTempDirs, tempDir } from '../../../server/__tests__/helpers';

const { createApp } = load('../lib/app.cjs');

interface TestApp {
  close: () => Promise<void>;
  listen: (port: number, host: string) => Promise<{ port: number }>;
  auth: { buildUser: (input: unknown) => Promise<{ user: Record<string, unknown>; error?: string }>; userOps: (user: unknown) => unknown[] };
  store: { commit: (ops: unknown[]) => unknown };
}

let app: TestApp | null = null;
let base = '';
let cookie = '';

/** `fetch` with one browser's cookie jar (the session cookie the server sets). */
const browserFetch: typeof fetch = async (input, init = {}) => {
  const headers = { ...(init.headers as Record<string, string>), ...(cookie ? { Cookie: cookie } : {}) };
  const response = await fetch(input, { ...init, headers });
  const set = response.headers.get('set-cookie');
  if (set) {
    const pair = set.split(';')[0]!;
    cookie = pair.endsWith('=') ? '' : pair;
  }
  return response;
};

const OWNER = { employeeId: 'MM-0001', email: 'owner@example.om', name_en: 'Owner', name_ar: 'المالك', role: 'super_admin', password: 'Owner2026pass', pin: '9876', branchId: 'HQ-SUR' };
const CAFE_MANAGER = { employeeId: 'RC-3001', email: 'cafe@example.om', name_en: 'Cafe Manager', name_ar: 'مديرة المقهى', role: 'restaurant_manager', password: 'Cafe2026pass', pin: '1234', branchId: 'BR1-MAWALEH' };
const CASHIER = { employeeId: 'RC-3002', email: 'cashier@example.om', name_en: 'Cashier', name_ar: 'أمين الصندوق', role: 'cashier', password: 'Cashier2026', pin: '1111', branchId: 'BR1-MAWALEH' };

type AuthModule = typeof import('../auth');

/** A fresh copy of the app's modules, in server mode, signed in as `who` (or nobody). */
async function loadAuth(who: { employeeId: string; password: string } | null): Promise<AuthModule> {
  vi.resetModules();
  const api = await import('../server/api');
  api.configureApi({ fetch: browserFetch, baseUrl: base });
  const health = await api.serverHealth();
  const me = who ? await api.serverLogin(undefined, who.employeeId, who.password) : null;
  const context = await import('../server/context');
  context.setServerContext({ health, me, connection: null });
  return import('../auth');
}

beforeEach(async () => {
  document.head.insertAdjacentHTML('beforeend', '<meta name="darwas-server" content="1">');
  window.localStorage.clear();
  cookie = '';
  app = createApp({ dataDir: tempDir(), appDir: null, log: () => {}, backups: false }) as TestApp;
  const address = await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${address.port}`;
  for (const input of [OWNER, CAFE_MANAGER, CASHIER]) {
    const built = await app.auth.buildUser(input);
    app.store.commit(app.auth.userOps(built.user));
  }
});

afterEach(async () => {
  document.head.querySelector('meta[name="darwas-server"]')?.remove();
  await app?.close();
  app = null;
  removeTempDirs();
  vi.resetModules();
});

describe('server mode: signing in', () => {
  it('signs in through the server and keeps no hash in the browser', async () => {
    const auth = await loadAuth(null);
    expect(auth.useAuth.getState().users).toEqual([]);
    expect(auth.getCurrentUser()).toBeNull();

    const wrong = await auth.signIn('restaurant', CASHIER.employeeId, 'not-it-2026');
    expect(wrong).toEqual({ ok: false, error: 'invalid_credentials' });

    const result = await auth.signIn('restaurant', CASHIER.email, CASHIER.password);
    expect(result.ok).toBe(true);
    const user = auth.getCurrentUser()!;
    expect(user.employeeId).toBe('RC-3002');
    expect(user.passwordHash).toBe('');
    expect(user.salt).toBe('');
    expect(auth.useAuth.getState().session).toMatchObject({ userId: user.id, workspace: 'restaurant', method: 'password' });
    expect(cookie).toMatch(/^darwas_session=/);
    // Nothing about the accounts is kept on the computer.
    expect(window.localStorage.getItem('darwas:v1:auth') ?? '').not.toContain('RC-3002');
  });

  it('signs in with the PIN pad, and refuses another department', async () => {
    const auth = await loadAuth(null);
    expect(await auth.signInWithPin('restaurant', '1111')).toMatchObject({ ok: true });
    expect(auth.getCurrentUser()?.employeeId).toBe('RC-3002');
    expect(await auth.signIn('logistics', CASHIER.employeeId, CASHIER.password)).toEqual({ ok: false, error: 'wrong_department' });
    expect(await auth.signInWithPin('logistics', '1111')).toEqual({ ok: false, error: 'pin_not_enabled' });
  });

  it('locks after five wrong passwords and counts the lock down from the server’s answer', async () => {
    const auth = await loadAuth(null);
    for (let i = 0; i < 4; i++) expect((await auth.signIn('restaurant', CASHIER.employeeId, `wrong-${i}-pass`)).ok).toBe(false);
    const fifth = await auth.signIn('restaurant', CASHIER.employeeId, 'wrong-5-pass');
    expect(fifth).toEqual({ ok: false, error: 'locked' });
    expect(auth.lockSecondsRemaining('restaurant', CASHIER.employeeId)).toBeGreaterThan(50);
    // Refused at once while the lock runs, even with the right password.
    expect(await auth.signIn('restaurant', CASHIER.employeeId, CASHIER.password)).toEqual({ ok: false, error: 'locked' });
  });

  it('says so when the server cannot be reached', async () => {
    const auth = await loadAuth(null);
    await app!.close();
    app = null;
    expect(await auth.signIn('group', OWNER.employeeId, OWNER.password)).toEqual({ ok: false, error: 'network' });
  });

  it('starts from the signed-in person, fetches the user list and records the sign-in once', async () => {
    const auth = await loadAuth(OWNER);
    expect(auth.getCurrentUser()?.employeeId).toBe('MM-0001');
    await vi.waitFor(() => expect(auth.useAuth.getState().users).toHaveLength(3));
    const { useAudit } = await import('../audit');
    const logins = useAudit.getState().entries.filter((entry) => entry.action === 'login');
    expect(logins).toHaveLength(1);
    expect(logins[0]!.actorId).toBe('MM-0001');
    for (const user of auth.useAuth.getState().users) expect(user.passwordHash).toBe('');
  });
});

describe('server mode: manager approval PIN', () => {
  it('is checked by the server first, then honoured by the action', async () => {
    const auth = await loadAuth(CASHIER);
    // Before the server has approved it, the action's synchronous check refuses even a right PIN.
    expect(auth.verifyManagerPin('restaurant', CAFE_MANAGER.pin)).toBeNull();
    expect(await auth.checkManagerPin('restaurant', '0000')).toBe('invalid');
    expect(auth.verifyManagerPin('restaurant', '0000')).toBeNull();
    expect(await auth.checkManagerPin('restaurant', CAFE_MANAGER.pin)).toBe('ok');
    expect(auth.verifyManagerPin('restaurant', CAFE_MANAGER.pin)?.employeeId).toBe('RC-3001');
    // Only for that department and that PIN.
    expect(auth.verifyManagerPin('construction', CAFE_MANAGER.pin)).toBeNull();
    // A cashier's PIN is not an approval.
    expect(await auth.checkManagerPin('restaurant', CASHIER.pin)).toBe('invalid');
  });

  it('locks the department’s approvals after five wrong PINs', async () => {
    const auth = await loadAuth(CASHIER);
    for (let i = 0; i < 4; i++) expect(await auth.checkManagerPin('restaurant', `000${i}`)).toBe('invalid');
    expect(await auth.checkManagerPin('restaurant', '0004')).toBe('locked');
    expect(auth.approvalPinLockSecondsRemaining('restaurant')).toBeGreaterThan(50);
    expect(await auth.checkManagerPin('restaurant', CAFE_MANAGER.pin)).toBe('locked');
  });

  it('is the device’s own check in device mode', async () => {
    document.head.querySelector('meta[name="darwas-server"]')?.remove();
    vi.resetModules();
    const auth = await import('../auth');
    expect(await auth.checkManagerPin('restaurant', '1234')).toBe('local');
  });
});

describe('server mode: user administration', () => {
  it('creates, edits, deactivates and resets through the server, with the audit trail', async () => {
    const auth = await loadAuth(OWNER);
    await vi.waitFor(() => expect(auth.useAuth.getState().users).toHaveLength(3));

    const weak = await auth.adminCreateUser({ employeeId: 'LG-1005', email: 'new@example.om', name_ar: 'جديد', name_en: 'New', role: 'dispatcher', password: 'onlyletters', branchId: 'HQ-SUR' });
    expect(weak).toEqual({ ok: false, error: 'weak_password' });
    const duplicate = await auth.adminCreateUser({ employeeId: 'RC-3002', email: 'x@example.om', name_ar: 'س', name_en: 'X', role: 'cashier', password: 'Strong2026', branchId: 'HQ-SUR' });
    expect(duplicate).toEqual({ ok: false, error: 'duplicate_employee_id' });

    const created = await auth.adminCreateUser({ employeeId: 'LG-1005', email: 'new@example.om', name_ar: 'جديد', name_en: 'New Dispatcher', role: 'dispatcher', password: 'Dispatch2026', branchId: 'HQ-SUR' });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.value.id : '';
    expect(auth.useAuth.getState().users.find((u) => u.id === id)?.passwordHash).toBe('');

    expect((await auth.adminUpdateUser(id, { name_en: 'Renamed Dispatcher' })).ok).toBe(true);
    expect(auth.findUser('LG-1005')?.name_en).toBe('Renamed Dispatcher');
    expect((await auth.adminSetUserPin(id, '4321')).ok).toBe(true);
    expect(auth.findUser('LG-1005')?.pinHash).toBeTruthy();
    expect((await auth.adminResetPassword(id, 'Another2026')).ok).toBe(true);
    expect((await auth.adminSetUserActive(id, false)).ok).toBe(true);
    expect(auth.findUser('LG-1005')?.active).toBe(false);
    expect(await auth.adminSetUserActive(auth.getCurrentUser()!.id, false)).toEqual({ ok: false, error: 'cannot_change_self' });

    const { useAudit } = await import('../audit');
    const admin = useAudit.getState().entries.filter((entry) => entry.action === 'user_admin').map((entry) => entry.summary_en);
    expect(admin).toEqual([
      'Created user New Dispatcher (Dispatcher)',
      'Updated user Renamed Dispatcher',
      'Set sign-in PIN for Renamed Dispatcher',
      'Reset password for Renamed Dispatcher',
      'Deactivated user Renamed Dispatcher',
    ]);
    for (const entry of useAudit.getState().entries.filter((e) => e.action === 'user_admin')) expect(entry.actorId).toBe('MM-0001');
  });

  it('is the owner’s only', async () => {
    const auth = await loadAuth(CAFE_MANAGER);
    const result = await auth.adminCreateUser({ employeeId: 'RC-3009', email: 'z@example.om', name_ar: 'ز', name_en: 'Z', role: 'waiter', password: 'Waiter2026', branchId: 'BR1-MAWALEH' });
    expect(result).toEqual({ ok: false, error: 'forbidden' });
  });
});
