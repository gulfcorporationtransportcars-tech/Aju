import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudit, verifyAuditChain } from '../audit';
import {
  approvalPinLockSecondsRemaining,
  canAccessWorkspace,
  createUser,
  getCurrentUser,
  hasRole,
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
