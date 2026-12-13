import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudit, verifyAuditChain } from '../audit';
import {
  approvalPinLockSecondsRemaining,
  canAccessWorkspace,
  createUser,
  getCurrentUser,
  hasRole,
  lockSecondsRemaining,
  login,
  loginWithPin,
  logout,
  resetPassword,
  setUserActive,
  switchWorkspace,
  useAuth,
  verifyManagerPin,
} from '../auth';

const initial = useAuth.getState();

describe('auth — department access control', () => {
  beforeEach(() => {
    useAuth.setState({ ...initial, session: null }, true);
  });

  it('signs department staff in to their own department by employee id or email', () => {
    const byId = login('logistics', 'LG-1002', 'Dispatch@2026');
    expect(byId.ok).toBe(true);
    expect(getCurrentUser()?.role).toBe('dispatcher');
    logout();
    expect(getCurrentUser()).toBeNull();
    expect(login('logistics', 'DISPATCH@darwas.om', 'Dispatch@2026').ok).toBe(true);
  });

  it('rejects wrong passwords and unknown users identically', () => {
    expect(login('logistics', 'LG-1002', 'wrong')).toEqual({ ok: false, error: 'invalid_credentials' });
    expect(login('logistics', 'nobody', 'Dispatch@2026')).toEqual({ ok: false, error: 'invalid_credentials' });
  });

  it('blocks staff from signing in to another department', () => {
    expect(login('construction', 'LG-1002', 'Dispatch@2026')).toEqual({ ok: false, error: 'wrong_department' });
    expect(login('group', 'LG-1001', 'Logistics@2026')).toEqual({ ok: false, error: 'wrong_department' });
    expect(getCurrentUser()).toBeNull();
  });

  it('lets the super-admin sign in anywhere and switch workspace without signing out', () => {
    for (const ws of ['logistics', 'construction', 'restaurant', 'group'] as const) {
      expect(login(ws, 'DH-0001', 'Darwas@2026').ok).toBe(true);
      logout();
    }
    login('logistics', 'DH-0001', 'Darwas@2026');
    expect(switchWorkspace('group')).toBe(true);
    expect(useAuth.getState().session?.workspace).toBe('group');
    expect(getCurrentUser()?.employeeId).toBe('DH-0001');
  });

  it('never lets department staff switch workspace', () => {
    login('restaurant', 'RC-3002', 'Cashier@2026');
    expect(switchWorkspace('logistics')).toBe(false);
    expect(switchWorkspace('group')).toBe(false);
    expect(useAuth.getState().session?.workspace).toBe('restaurant');
  });

  it('offers PIN sign-in only on the restaurant department', () => {
    expect(loginWithPin('restaurant', '1111').ok).toBe(true);
    expect(getCurrentUser()?.role).toBe('cashier');
    logout();
    expect(loginWithPin('logistics', '1111')).toEqual({ ok: false, error: 'pin_not_enabled' });
    expect(loginWithPin('restaurant', '0000')).toEqual({ ok: false, error: 'invalid_credentials' });
    expect(loginWithPin('restaurant', '9999').ok).toBe(true); // owner PIN works on the POS
  });

  it('verifies manager override PINs', () => {
    expect(verifyManagerPin('restaurant', '1234')?.role).toBe('restaurant_manager');
    expect(verifyManagerPin('restaurant', '9999')?.role).toBe('super_admin');
    expect(verifyManagerPin('restaurant', '1111')).toBeNull(); // cashier is not a manager
    expect(verifyManagerPin('restaurant', 'abcd')).toBeNull();
  });

  it('locks an identifier after five failed attempts', () => {
    for (let i = 0; i < 4; i++) expect(login('logistics', 'LG-1003', 'bad')).toEqual({ ok: false, error: 'invalid_credentials' });
    expect(login('logistics', 'LG-1003', 'bad')).toEqual({ ok: false, error: 'locked' });
    expect(login('logistics', 'LG-1003', 'Fleet@2026')).toEqual({ ok: false, error: 'locked' });
  });

  it('applies role checks with super-admin bypass', () => {
    const dispatcher = { role: 'dispatcher', workspace: 'logistics' } as const;
    expect(hasRole(dispatcher, ['dispatcher', 'logistics_manager'])).toBe(true);
    expect(hasRole(dispatcher, ['logistics_accountant'])).toBe(false);
    expect(hasRole(dispatcher)).toBe(true);
    expect(hasRole({ role: 'super_admin' }, ['logistics_accountant'])).toBe(true);
    expect(hasRole(null, undefined)).toBe(false);
    expect(canAccessWorkspace(dispatcher, 'logistics')).toBe(true);
    expect(canAccessWorkspace(dispatcher, 'restaurant')).toBe(false);
  });

  it('restricts user administration to the super-admin and audits it', () => {
    login('logistics', 'LG-1001', 'Logistics@2026');
    const input = {
      employeeId: 'LG-1099',
      email: 'new.driver@darwas.om',
      name_ar: 'موظف جديد',
      name_en: 'New Employee',
      role: 'dispatcher' as const,
      password: 'Welcome@2026',
      branchId: 'HQ-SUR',
    };
    expect(createUser(input)).toEqual({ ok: false, error: 'forbidden' });
    logout();

    login('group', 'DH-0001', 'Darwas@2026');
    const created = createUser(input);
    expect(created.ok).toBe(true);
    expect(createUser(input)).toEqual({ ok: false, error: 'duplicate_employee_id' });
    expect(createUser({ ...input, employeeId: 'LG-1100', email: 'x@darwas.om', password: 'short' })).toEqual({
      ok: false,
      error: 'weak_password',
    });
    const owner = getCurrentUser()!;
    expect(setUserActive(owner.id, false)).toEqual({ ok: false, error: 'cannot_change_self' });
    if (created.ok) {
      expect(resetPassword(created.value.id, 'Changed@2026').ok).toBe(true);
      expect(setUserActive(created.value.id, false).ok).toBe(true);
    }
    logout();
    expect(login('logistics', 'LG-1099', 'Changed@2026')).toEqual({ ok: false, error: 'inactive' });

    const actions = useAudit.getState().entries.map((e) => e.action);
    expect(actions).toContain('user_admin');
    expect(actions).toContain('login_failed');
    expect(verifyAuditChain().valid).toBe(true);
  });
});

describe('auth — approval PIN cannot be guessed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T08:00:00Z'));
    useAuth.setState({ ...initial, session: null }, true);
  });
  afterEach(() => vi.useRealTimers());

  it('locks the department for a minute after five wrong PINs, then recovers', () => {
    const before = useAudit.getState().entries.length;
    for (let i = 0; i < 4; i++) expect(verifyManagerPin('construction', `000${i}`)).toBeNull();
    expect(approvalPinLockSecondsRemaining('construction')).toBe(0);
    expect(useAudit.getState().entries.length).toBe(before);

    // A correct PIN before the fifth failure still works and clears the count.
    expect(verifyManagerPin('construction', '4263')?.role).toBe('construction_manager');
    for (let i = 0; i < 5; i++) expect(verifyManagerPin('construction', `111${i}`)).toBeNull();
    expect(approvalPinLockSecondsRemaining('construction')).toBe(60);

    // While locked even the right PIN is refused, and the lock was audited once.
    expect(verifyManagerPin('construction', '4263')).toBeNull();
    const added = useAudit.getState().entries.slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ action: 'reject', entity: 'approval', workspace: 'construction' });
    expect(verifyAuditChain().valid).toBe(true);

    // Other departments are not affected.
    expect(verifyManagerPin('restaurant', '1234')?.role).toBe('restaurant_manager');

    vi.advanceTimersByTime(61_000);
    expect(approvalPinLockSecondsRemaining('construction')).toBe(0);
    expect(verifyManagerPin('construction', '4263')?.role).toBe('construction_manager');
  });
});

describe('auth — sessions belong to a window, users to the device', () => {
  const KEYS = {
    tab: 'darwas:v1:session',
    last: 'darwas:v1:last-session',
    signedOut: 'darwas:v1:signed-out',
    auth: 'darwas:v1:auth',
    throttle: 'darwas:v1:auth-throttle',
  };

  beforeEach(() => {
    useAuth.setState({ ...initial, session: null }, true);
    localStorage.removeItem(KEYS.last);
    localStorage.removeItem(KEYS.signedOut);
    localStorage.removeItem(KEYS.throttle);
  });

  it('keeps the session in this window and remembers the latest sign-in for new windows', () => {
    expect(login('restaurant', 'RC-3002', 'Cashier@2026').ok).toBe(true);
    const userId = useAuth.getState().session!.userId;
    expect(JSON.parse(sessionStorage.getItem(KEYS.tab)!).userId).toBe(userId);
    expect(JSON.parse(localStorage.getItem(KEYS.last)!).userId).toBe(userId);
    // The saved user list never carries a session.
    expect(JSON.parse(localStorage.getItem(KEYS.auth)!).state.session).toBeUndefined();

    logout();
    expect(sessionStorage.getItem(KEYS.tab)).toBeNull();
    expect(localStorage.getItem(KEYS.last)).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEYS.signedOut)!).userId).toBe(userId);
  });

  it('signs this window out when the same person signs out in another window, and leaves other people alone', () => {
    login('restaurant', 'RC-3004', 'Chef@2026');
    const chef = useAuth.getState().session!.userId;

    const signOutElsewhere = (userId: string) =>
      window.dispatchEvent(
        new StorageEvent('storage', { key: KEYS.signedOut, newValue: JSON.stringify({ userId, at: Date.now() }) }),
      );
    signOutElsewhere('usr_rc-3002');
    expect(getCurrentUser()?.employeeId).toBe('RC-3004');
    signOutElsewhere(chef);
    expect(getCurrentUser()).toBeNull();
  });

  it('follows user administration done in another window without losing its own session', () => {
    login('logistics', 'LG-1002', 'Dispatch@2026');
    const saved = JSON.parse(localStorage.getItem(KEYS.auth)!);
    saved.state.users = saved.state.users.map((u: { employeeId: string; active: boolean }) =>
      u.employeeId === 'LG-1003' ? { ...u, active: false } : u,
    );
    localStorage.setItem(KEYS.auth, JSON.stringify(saved));
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.auth }));
    expect(useAuth.getState().users.find((u) => u.employeeId === 'LG-1003')?.active).toBe(false);
    expect(getCurrentUser()?.employeeId).toBe('LG-1002');

    // …and a deactivation of the signed-in person ends their session here too.
    saved.state.users = saved.state.users.map((u: { employeeId: string; active: boolean }) =>
      u.employeeId === 'LG-1002' ? { ...u, active: false } : u,
    );
    localStorage.setItem(KEYS.auth, JSON.stringify(saved));
    window.dispatchEvent(new StorageEvent('storage', { key: KEYS.auth }));
    expect(getCurrentUser()).toBeNull();
  });

  it('writes a sign-out for the person replaced by another sign-in on the same window', () => {
    login('restaurant', 'RC-3002', 'Cashier@2026');
    const before = useAudit.getState().entries.length;
    loginWithPin('restaurant', '3333');
    const added = useAudit.getState().entries.slice(before);
    expect(added.map((e) => [e.action, e.actorId])).toEqual([
      ['logout', 'RC-3002'],
      ['login', 'RC-3004'],
    ]);
  });

  it('keeps a lock on the device and forgets old failures', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T08:00:00Z'));
    try {
      for (let i = 0; i < 4; i++) login('logistics', 'LG-1004', 'wrong');
      // Fifteen quiet minutes later the earlier mistakes no longer count.
      vi.advanceTimersByTime(16 * 60_000);
      expect(login('logistics', 'LG-1004', 'wrong').ok).toBe(false);
      expect(lockSecondsRemaining('logistics', 'LG-1004')).toBe(0);

      for (let i = 0; i < 4; i++) login('logistics', 'LG-1004', 'wrong');
      expect(lockSecondsRemaining('logistics', 'LG-1004')).toBe(60);
      // The lock is on the device, not in page memory.
      expect(Object.keys(JSON.parse(localStorage.getItem(KEYS.throttle)!))).toContain('logistics:lg-1004');
      const refused = login('logistics', 'LG-1004', 'Accounts@2026');
      expect(refused.ok).toBe(false);
      vi.advanceTimersByTime(61_000);
      expect(login('logistics', 'LG-1004', 'Accounts@2026').ok).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('demo access history', () => {
  it('seeded accounts were opened in the past and have a last sign-in before today', async () => {
    const { useAuth } = await import('../auth');
    const now = Date.now();
    for (const user of useAuth.getState().users.filter((u) => /^(DH|LG|CN|RC)-\d{4}$/.test(u.employeeId))) {
      expect(Date.parse(user.createdAt)).toBeLessThan(now - 30 * 86_400_000);
      expect(user.lastLoginAt).toBeDefined();
      expect(Date.parse(user.lastLoginAt!)).toBeLessThanOrEqual(now);
      expect(Date.parse(user.lastLoginAt!)).toBeGreaterThan(Date.parse(user.createdAt));
    }
  });

  it('writes sign-ins, failed sign-ins and user administration to the audit trail once, oldest first', async () => {
    const { seedAccessHistory } = await import('../auth');
    const { useAudit, verifyAuditChain } = await import('../audit');
    useAudit.setState({ entries: [], seededKeys: [] } as never);
    seedAccessHistory();
    const first = useAudit.getState().entries;
    expect(first.filter((e) => e.action === 'login').length).toBe(16);
    expect(first.filter((e) => e.action === 'login_failed').length).toBe(2);
    expect(first.filter((e) => e.action === 'user_admin').length).toBe(18);
    const times = first.map((e) => e.at);
    expect([...times].sort()).toEqual(times);
    expect(verifyAuditChain(first)).toMatchObject({ valid: true });
    seedAccessHistory();
    expect(useAudit.getState().entries).toHaveLength(first.length);
  });
});
