import { describe, expect, it } from 'vitest';
import { ALL_ROLES, MIN_PASSWORD_LENGTH, ROLES, type User, type UserAdminError } from '@/core/auth';
import { HQ_BRANCH_ID, MUSCAT_BRANCH_ID } from '@/core/company';
import { LOGISTICS_ROLES } from '@/sectors/logistics/data';
import { countText, ENTRY_COUNT, USER_COUNT } from '../shared/count';
import { areasOfRole, buildAccessMatrix, humanizeKey, ROLE_SUMMARY } from '../users/access';
import {
  accessibleWorkspaces,
  ADMIN_ERRORS,
  adminErrorField,
  countByDepartment,
  defaultBranchFor,
  filterUsers,
  generatePassword,
  isOnlySuperAdmin,
  isValidPhone,
  latinDigits,
  NO_USER_FILTERS,
  pinInput,
  pinOffered,
  pinPurpose,
  protectionOf,
  rolesByDepartment,
  sortUsers,
  suggestEmployeeId,
  validateUserForm,
  type UserFormValues,
} from '../users/lib';

let serial = 0;
function user(patch: Partial<User> & Pick<User, 'employeeId' | 'role'>): User {
  serial += 1;
  return {
    id: `usr_${serial}`,
    email: `${patch.employeeId.toLowerCase()}@darwas.om`,
    name_ar: 'اسم',
    name_en: 'Name',
    workspace: ROLES[patch.role].workspace,
    branchId: HQ_BRANCH_ID,
    active: true,
    salt: 's',
    passwordHash: 'h',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...patch,
  };
}

const owner = user({ employeeId: 'DH-0001', role: 'super_admin' });
const manager = user({ employeeId: 'LG-1001', role: 'logistics_manager', pinHash: 'x' });
const dispatcher = user({ employeeId: 'LG-1002', role: 'dispatcher', active: false });
const cashier = user({ employeeId: 'RC-3002', role: 'cashier', branchId: MUSCAT_BRANCH_ID, pinHash: 'y' });
const users = [cashier, dispatcher, owner, manager];

const validForm: UserFormValues = {
  employeeId: 'LG-1005',
  email: 'new.user@darwas.om',
  name_ar: 'موظف جديد',
  name_en: 'New Employee',
  role: 'dispatcher',
  branchId: HQ_BRANCH_ID,
  phone: '',
  password: 'Strong@2026',
  pin: '',
};

describe('user directory helpers', () => {
  it('filters by department, role and status', () => {
    expect(filterUsers(users, NO_USER_FILTERS)).toHaveLength(4);
    expect(filterUsers(users, { ...NO_USER_FILTERS, department: 'logistics' }).map((u) => u.employeeId)).toEqual(['LG-1002', 'LG-1001']);
    expect(filterUsers(users, { ...NO_USER_FILTERS, role: 'cashier' })).toEqual([cashier]);
    expect(filterUsers(users, { ...NO_USER_FILTERS, status: 'inactive' })).toEqual([dispatcher]);
    expect(filterUsers(users, { department: 'logistics', role: '', status: 'active' })).toEqual([manager]);
  });

  it('counts users per department and in total', () => {
    const counts = countByDepartment(users);
    expect(counts.all).toEqual({ total: 4, active: 3 });
    expect(counts.logistics).toEqual({ total: 2, active: 1 });
    expect(counts.construction).toEqual({ total: 0, active: 0 });
    expect(counts.group.total + counts.logistics.total + counts.construction.total + counts.restaurant.total).toBe(counts.all.total);
  });

  it('sorts by department, then Employee ID', () => {
    expect(sortUsers(users).map((u) => u.employeeId)).toEqual(['DH-0001', 'LG-1001', 'LG-1002', 'RC-3002']);
  });

  it('lists the workspaces a user can sign in to', () => {
    expect(accessibleWorkspaces(owner)).toEqual(['group', 'logistics', 'construction', 'restaurant']);
    expect(accessibleWorkspaces(cashier)).toEqual(['restaurant']);
  });

  it('suggests the next free Employee ID of a department series', () => {
    expect(suggestEmployeeId(users, 'logistics')).toBe('LG-1003');
    expect(suggestEmployeeId(users, 'construction')).toBe('CN-2001');
    expect(suggestEmployeeId(users, 'group')).toBe('DH-0002');
    expect(suggestEmployeeId([{ employeeId: 'rc-3010' }, { employeeId: 'RC-OLD' }], 'restaurant')).toBe('RC-3011');
  });

  it('offers a PIN to restaurant staff and to managers only', () => {
    expect(pinOffered('cashier')).toBe(true);
    expect(pinOffered('logistics_manager')).toBe(true);
    expect(pinOffered('dispatcher')).toBe(false);
    expect(pinPurpose('waiter')).toBe('signin');
    expect(pinPurpose('construction_manager')).toBe('approval');
    expect(pinPurpose('restaurant_manager')).toBe('both');
    expect(pinPurpose('storekeeper')).toBe('none');
    expect(defaultBranchFor('chef')).toBe(MUSCAT_BRANCH_ID);
    expect(defaultBranchFor('site_engineer')).toBe(HQ_BRANCH_ID);
  });

  it('groups every role under its department, manager first', () => {
    const groups = rolesByDepartment();
    expect(groups.map((group) => group.workspace)).toEqual(['group', 'logistics', 'construction', 'restaurant']);
    expect(groups.flatMap((group) => group.roles).sort()).toEqual([...ALL_ROLES].sort());
    for (const group of groups) expect(ROLES[group.roles[0]!].manager).toBe(true);
  });
});

describe('password generator', () => {
  it('produces a strong password of the requested length', () => {
    for (let run = 0; run < 25; run++) {
      const password = generatePassword(14);
      expect(password).toHaveLength(14);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/\d/);
      expect(password).toMatch(/[@#$%&*?]/);
      expect(password).not.toMatch(/[O0Il1]/);
    }
  });

  it('never goes below the minimum length and uses the random source it is given', () => {
    expect(generatePassword(2).length).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
    const first = generatePassword(12, () => 0);
    expect(first).toBe(generatePassword(12, () => 0));
    expect(new Set(Array.from({ length: 10 }, () => generatePassword())).size).toBeGreaterThan(1);
  });
});

describe('user form validation', () => {
  const options = { mode: 'create' as const, users };

  it('accepts a complete form', () => {
    expect(validateUserForm(validForm, options)).toEqual({});
  });

  it('reports each missing or malformed field', () => {
    const errors = validateUserForm(
      { ...validForm, employeeId: 'L G', email: 'not-an-email', name_en: ' ', role: null, branchId: 'nowhere', phone: '12ab', password: 'short' },
      options,
    );
    expect(Object.keys(errors).sort()).toEqual(['branchId', 'email', 'employeeId', 'name', 'password', 'phone', 'role']);
    expect(errors.password).toBe(ADMIN_ERRORS.weak_password);
  });

  it('catches a duplicate Employee ID or email before the store does, case-insensitively', () => {
    expect(validateUserForm({ ...validForm, employeeId: 'lg-1001' }, options).employeeId).toBe(ADMIN_ERRORS.duplicate_employee_id);
    expect(validateUserForm({ ...validForm, email: 'LG-1001@Darwas.om' }, options).email).toBe(ADMIN_ERRORS.duplicate_email);
  });

  it('checks the PIN only where one is offered', () => {
    expect(validateUserForm({ ...validForm, role: 'cashier', pin: '12' }, options).pin).toBe(ADMIN_ERRORS.invalid_pin);
    expect(validateUserForm({ ...validForm, role: 'cashier', pin: '1234' }, options).pin).toBeUndefined();
    expect(validateUserForm({ ...validForm, role: 'dispatcher', pin: '12' }, options).pin).toBeUndefined();
  });

  it('lets an edit keep the user’s own email and needs no password', () => {
    const editing = { mode: 'edit' as const, users, editingId: manager.id };
    expect(validateUserForm({ ...validForm, employeeId: manager.employeeId, email: manager.email, password: '' }, editing)).toEqual({});
    expect(validateUserForm({ ...validForm, email: owner.email, password: '' }, editing).email).toBe(ADMIN_ERRORS.duplicate_email);
  });

  it('validates optional phone numbers', () => {
    expect(isValidPhone('')).toBe(true);
    expect(isValidPhone('+968 9123 4567')).toBe(true);
    expect(isValidPhone('1234')).toBe(false);
    expect(isValidPhone('+968 abc')).toBe(false);
    // An Arabic keyboard types Arabic-Indic digits; an Urdu one Persian digits.
    expect(isValidPhone('+٩٦٨ ٩١٢٣ ٤٥٦٧')).toBe(true);
    expect(isValidPhone('۹۱۲۳ ۴۵۶۷')).toBe(true);
    expect(latinDigits('\u200e+٩٦٨ ۹۱۲۳-4567')).toBe('+968 9123-4567');
  });

  it('keeps the digits of a typed PIN whatever the keyboard', () => {
    expect(pinInput('٤٨٢١')).toBe('4821');
    expect(pinInput('۱۲۳۴')).toBe('1234');
    expect(pinInput('12a3-4 5')).toBe('1234');
    expect(pinInput('')).toBe('');
  });

  it('has bilingual text for every refusal of the auth module and knows where it belongs', () => {
    const codes: UserAdminError[] = [
      'forbidden',
      'not_found',
      'duplicate_employee_id',
      'duplicate_email',
      'duplicate_pin',
      'weak_password',
      'invalid_pin',
      'last_super_admin',
      'cannot_change_self',
    ];
    for (const code of codes) {
      expect(ADMIN_ERRORS[code].en.length).toBeGreaterThan(10);
      expect(ADMIN_ERRORS[code].ar).toMatch(/[؀-ۿ]/);
    }
    expect(adminErrorField('duplicate_pin')).toBe('pin');
    expect(adminErrorField('weak_password')).toBe('password');
    expect(adminErrorField('forbidden')).toBeNull();
  });
});

describe('account protection', () => {
  it('protects the signed-in administrator and the only active super-admin', () => {
    expect(protectionOf(owner, owner.id, users)).toBe('self');
    expect(protectionOf(owner, manager.id, users)).toBe('last_super_admin');
    expect(protectionOf(manager, owner.id, users)).toBeNull();
    const second = user({ employeeId: 'DH-0002', role: 'super_admin' });
    expect(protectionOf(owner, second.id, [...users, second])).toBeNull();
    expect(isOnlySuperAdmin(owner, users)).toBe(true);
    expect(isOnlySuperAdmin(owner, [...users, second])).toBe(false);
  });
});

describe('role and access matrix', () => {
  const matrix = buildAccessMatrix();

  it('has one block per department with that department’s roles only', () => {
    expect(matrix.map((department) => department.workspace)).toEqual(['group', 'logistics', 'construction', 'restaurant']);
    for (const department of matrix) {
      expect(department.areas.length).toBeGreaterThan(0);
      for (const role of department.roles) expect(ROLES[role].workspace).toBe(department.workspace);
      for (const area of department.areas) {
        expect(area.label.en).not.toBe('');
        expect(area.label.ar).not.toBe('');
        for (const role of area.roles) expect(department.roles).toContain(role);
      }
    }
  });

  it('lists what one role can do and describes every role', () => {
    // Exactly the permission groups the logistics store grants the dispatcher.
    const granted = Object.entries(LOGISTICS_ROLES as Record<string, readonly string[]>)
      .filter(([, roles]) => roles.includes('dispatcher'))
      .map(([key]) => key);
    expect(areasOfRole('dispatcher', matrix).map((area) => area.key).sort()).toEqual(granted.sort());
    expect(areasOfRole('super_admin', matrix).length).toBeGreaterThan(3);
    for (const role of ALL_ROLES) expect(ROLE_SUMMARY[role].ar).toMatch(/[؀-ۿ]/);
    expect(humanizeKey('manageCatalog')).toBe('Manage catalog');
  });
});

describe('counted nouns', () => {
  it('agrees in number in both languages', () => {
    expect(countText(0, USER_COUNT, 'en')).toBe('No users');
    expect(countText(1, USER_COUNT, 'en')).toBe('1 user');
    expect(countText(1234, ENTRY_COUNT, 'en')).toBe('1,234 entries');
    expect(countText(1, USER_COUNT, 'ar')).toBe('مستخدم واحد');
    expect(countText(2, USER_COUNT, 'ar')).toBe('مستخدمان');
    expect(countText(5, USER_COUNT, 'ar')).toBe('5 مستخدمين');
    expect(countText(16, USER_COUNT, 'ar')).toBe('16 مستخدماً');
    expect(countText(117, ENTRY_COUNT, 'ar')).toBe('117 قيداً');
    expect(countText(103, ENTRY_COUNT, 'ar')).toBe('103 قيود');
    expect(countText(200, ENTRY_COUNT, 'ar')).toBe('200 قيد');
  });
});
