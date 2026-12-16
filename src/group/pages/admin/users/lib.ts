/**
 * Pure helpers of the user-management screen: filters and counts, form
 * validation, Employee ID suggestions, password generation and the bilingual
 * text of every `UserAdminError`.
 */
import {
  ALL_ROLES,
  canAccessWorkspace,
  isWeakPassword,
  MIN_PASSWORD_LENGTH,
  PASSWORD_NEEDS_LETTER_AND_DIGIT,
  ROLES,
  type Role,
  type User,
  type UserAdminError,
} from '@/core/auth';
import { BRANCHES, HQ_BRANCH_ID, MUSCAT_BRANCH_ID } from '@/core/company';
import type { Msg, WorkspaceId } from '@/core/types';
import { DEPARTMENTS } from '../shared/departments';

/* ------------------------------ filters, counts ----------------------------- */

export type StatusFilter = '' | 'active' | 'inactive';

export interface UserFilters {
  department: WorkspaceId | '';
  role: Role | '';
  status: StatusFilter;
}

export const NO_USER_FILTERS: UserFilters = { department: '', role: '', status: '' };

export function isRole(value: string | null | undefined): value is Role {
  return value !== null && value !== undefined && (ALL_ROLES as readonly string[]).includes(value);
}

export function filterUsers(users: readonly User[], filters: UserFilters): User[] {
  return users.filter((user) => {
    if (filters.department && user.workspace !== filters.department) return false;
    if (filters.role && user.role !== filters.role) return false;
    if (filters.status === 'active' && !user.active) return false;
    if (filters.status === 'inactive' && user.active) return false;
    return true;
  });
}

export interface DepartmentCount {
  total: number;
  active: number;
}

/** Users per department, plus the group-wide total under `all`. */
export function countByDepartment(users: readonly User[]): Record<WorkspaceId | 'all', DepartmentCount> {
  const counts: Record<WorkspaceId | 'all', DepartmentCount> = {
    all: { total: 0, active: 0 },
    group: { total: 0, active: 0 },
    logistics: { total: 0, active: 0 },
    construction: { total: 0, active: 0 },
    restaurant: { total: 0, active: 0 },
  };
  for (const user of users) {
    for (const key of ['all', user.workspace] as const) {
      counts[key].total += 1;
      if (user.active) counts[key].active += 1;
    }
  }
  return counts;
}

/** Department order, then Employee ID: the order a staff list is read in. */
export function sortUsers(users: readonly User[]): User[] {
  return [...users].sort(
    (a, b) =>
      DEPARTMENTS.indexOf(a.workspace) - DEPARTMENTS.indexOf(b.workspace) ||
      a.employeeId.localeCompare(b.employeeId, 'en', { numeric: true }),
  );
}

/** Everything the search box matches: ID, both names, email, phone and the role in both languages. */
export function userSearchText(user: User): string {
  const role = ROLES[user.role].label;
  return [user.employeeId, user.name_ar, user.name_en, user.email, user.phone ?? '', role.en, role.ar].join(' ');
}

/** The workspaces a user can sign in to, in display order. */
export function accessibleWorkspaces(user: Pick<User, 'role' | 'workspace'>): WorkspaceId[] {
  return DEPARTMENTS.filter((workspace) => canAccessWorkspace(user, workspace));
}

/* --------------------------------- roles ---------------------------------- */

/** Roles in department order (group, logistics, construction, restaurant), managers first. */
export function rolesByDepartment(): { workspace: WorkspaceId; roles: Role[] }[] {
  return DEPARTMENTS.map((workspace) => ({
    workspace,
    roles: ALL_ROLES.filter((role) => ROLES[role].workspace === workspace).sort(
      (a, b) => Number(ROLES[b].manager) - Number(ROLES[a].manager),
    ),
  }));
}

/** A 4-digit PIN is offered to restaurant staff (fast sign-in) and to managers (approvals). */
export function pinOffered(role: Role): boolean {
  return ROLES[role].workspace === 'restaurant' || ROLES[role].manager;
}

/** What the PIN is for, which decides the wording next to the field. */
export function pinPurpose(role: Role): 'signin' | 'approval' | 'both' | 'none' {
  const restaurant = ROLES[role].workspace === 'restaurant';
  const manager = ROLES[role].manager;
  if (restaurant && manager) return 'both';
  if (restaurant) return 'signin';
  if (manager) return 'approval';
  return 'none';
}

/** Restaurant staff work at Muscat Branch 1; everyone else at the head office. */
export function defaultBranchFor(role: Role): string {
  return ROLES[role].workspace === 'restaurant' ? MUSCAT_BRANCH_ID : HQ_BRANCH_ID;
}

/* ------------------------------ Employee IDs ------------------------------ */

export const EMPLOYEE_ID_PREFIX: Record<WorkspaceId, string> = {
  group: 'DH',
  logistics: 'LG',
  construction: 'CN',
  restaurant: 'RC',
};

/** First number of each department's series, used when it has no employee yet. */
const SERIES_START: Record<WorkspaceId, number> = { group: 1, logistics: 1001, construction: 2001, restaurant: 3001 };

/** The next free Employee ID of a department's series: `LG-1005` after `LG-1004`. */
export function suggestEmployeeId(users: readonly Pick<User, 'employeeId'>[], workspace: WorkspaceId): string {
  const prefix = EMPLOYEE_ID_PREFIX[workspace];
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  let highest = SERIES_START[workspace] - 1;
  for (const user of users) {
    const match = pattern.exec(user.employeeId.trim());
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `${prefix}-${String(highest + 1).padStart(4, '0')}`;
}

/* -------------------------------- passwords ------------------------------- */

// No look-alikes (O/0, l/1/I) so a password can be read out or copied by hand.
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';
const SYMBOLS = '@#$%&*?';

/** Uniform random integer in `[0, max)`. */
export type RandomInt = (max: number) => number;

const cryptoRandomInt: RandomInt = (max) => {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    // Rejection sampling keeps the choice uniform.
    const limit = Math.floor(0x1_0000_0000 / max) * max;
    const buffer = new Uint32Array(1);
    do crypto.getRandomValues(buffer);
    while (buffer[0]! >= limit);
    return buffer[0]! % max;
  }
  return Math.floor(Math.random() * max);
};

/** A strong password with at least one upper-case letter, lower-case letter, digit and symbol. */
export function generatePassword(length = 12, randomInt: RandomInt = cryptoRandomInt): string {
  const size = Math.max(length, MIN_PASSWORD_LENGTH, 4);
  const pick = (alphabet: string) => alphabet[randomInt(alphabet.length)]!;
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < size) chars.push(pick(all));
  // Fisher–Yates, so the guaranteed characters do not always lead.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

/* -------------------------------- validation ------------------------------ */

const EMPLOYEE_ID_PATTERN = /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const isValidEmployeeId = (value: string): boolean => {
  const id = value.trim();
  return id.length >= 3 && id.length <= 16 && EMPLOYEE_ID_PATTERN.test(id);
};
export const isValidEmail = (value: string): boolean => EMAIL_PATTERN.test(value.trim());

const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Latin digits for the Arabic-Indic (٠-٩) and Persian / Urdu (۰-۹) ones an Arabic or Urdu keyboard types,
 * and no invisible direction marks (they come along when a number is pasted from Arabic text).
 */
export function latinDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_INDIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    .replace(/[‎‏؜‪-‮⁦-⁩]/g, '');
}

/** What a PIN field keeps of typed or pasted text: its first four digits, in Latin figures. */
export const pinInput = (text: string): string => latinDigits(text).replace(/\D/g, '').slice(0, 4);

export const isValidPin = (value: string): boolean => /^\d{4}$/.test(value);
/** Optional field: empty is fine; otherwise 8–15 digits with an optional leading +, spaces or hyphens. */
export const isValidPhone = (value: string): boolean => {
  const phone = latinDigits(value).trim();
  if (phone === '') return true;
  if (!/^\+?[\d\s-]+$/.test(phone)) return false;
  const digits = phone.replace(/\D/g, '').length;
  return digits >= 8 && digits <= 15;
};

export interface UserFormValues {
  employeeId: string;
  email: string;
  name_ar: string;
  name_en: string;
  role: Role | null;
  branchId: string;
  phone: string;
  password: string;
  pin: string;
}

export type UserFormField = 'employeeId' | 'email' | 'name' | 'role' | 'branchId' | 'phone' | 'password' | 'pin';
export type UserFormErrors = Partial<Record<UserFormField, Msg>>;

export const userFormMessages = {
  required: { en: 'This field is required', ar: 'هذا الحقل مطلوب' },
  employeeIdFormat: {
    en: 'Use 3 to 16 letters and digits, with hyphens between groups, for example LG-1005.',
    ar: 'استخدم من 3 إلى 16 حرفاً ورقماً مع شرطة بين المجموعات، مثل LG-1005.',
  },
  emailFormat: { en: 'Enter a valid email address, for example name@darwas.om.', ar: 'أدخل بريداً إلكترونياً صحيحاً، مثل name@darwas.om.' },
  nameBoth: { en: 'Enter the name in both Arabic and English.', ar: 'أدخل الاسم بالعربية والإنجليزية.' },
  roleRequired: { en: 'Choose a role.', ar: 'اختر الدور الوظيفي.' },
  branchRequired: { en: 'Choose a branch.', ar: 'اختر الفرع.' },
  phoneFormat: {
    en: 'Enter 8 to 15 digits; a leading + and spaces are allowed, for example +968 9123 4567.',
    ar: 'أدخل من 8 إلى 15 رقماً، ويمكن البدء بعلامة + واستخدام المسافات، مثل ‎+968 9123 4567.',
  },
} as const satisfies Record<string, Msg>;

/** Text of every refusal `@/core/auth` can return from a user-administration action. */
export const ADMIN_ERRORS: Record<UserAdminError, Msg> = {
  forbidden: {
    en: 'Only the Group Owner / Super-Admin can manage users. Sign in with that account and try again.',
    ar: 'إدارة المستخدمين متاحة لمالك المجموعة / المدير العام فقط. سجّل الدخول بذلك الحساب ثم أعد المحاولة.',
  },
  not_found: {
    en: 'This user no longer exists. Close the dialog and refresh the list.',
    ar: 'هذا المستخدم لم يعد موجوداً. أغلق النافذة وحدّث القائمة.',
  },
  duplicate_employee_id: {
    en: 'Another user already has this Employee ID. Choose a different one.',
    ar: 'الرقم الوظيفي مستخدم لموظف آخر. اختر رقماً مختلفاً.',
  },
  duplicate_email: {
    en: 'Another user already signs in with this email. Enter a different address.',
    ar: 'هذا البريد الإلكتروني مسجّل لمستخدم آخر. أدخل عنواناً مختلفاً.',
  },
  duplicate_pin: {
    en: 'This PIN is already in use by another user. Choose a different 4-digit PIN.',
    ar: 'رمز PIN مستخدم لدى موظف آخر. اختر رمزاً مختلفاً من 4 أرقام.',
  },
  weak_password: PASSWORD_NEEDS_LETTER_AND_DIGIT
    ? {
        en: `The password is too weak. Use at least ${MIN_PASSWORD_LENGTH} characters, with at least one letter and one digit.`,
        ar: `كلمة المرور ضعيفة. استخدم ${MIN_PASSWORD_LENGTH} أحرف على الأقل، منها حرف ورقم على الأقل.`,
      }
    : {
        en: `The password is too short. Use at least ${MIN_PASSWORD_LENGTH} characters.`,
        ar: `كلمة المرور قصيرة. استخدم ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`,
      },
  invalid_pin: {
    en: 'The PIN must be exactly 4 digits.',
    ar: 'يجب أن يتكوّن رمز PIN من 4 أرقام بالضبط.',
  },
  last_super_admin: {
    en: 'This is the only active Super-Admin account. Give another user the Super-Admin role first.',
    ar: 'هذا هو حساب المدير العام النشط الوحيد. امنح مستخدماً آخر دور المدير العام أولاً.',
  },
  cannot_change_self: {
    en: 'You cannot change the role of, or deactivate, the account you are signed in with. Ask another Super-Admin to do it.',
    ar: 'لا يمكنك تغيير دور الحساب الذي سجّلت به الدخول أو تعطيله. اطلب ذلك من مدير عام آخر.',
  },
  invalid_employee_id: {
    en: 'Use letters, digits and hyphens for the Employee ID, for example LG-1005.',
    ar: 'استخدم الأحرف والأرقام والشرطة في الرقم الوظيفي، مثل LG-1005.',
  },
  invalid_email: {
    en: 'Enter a valid email address, for example name@darwas.om.',
    ar: 'أدخل بريداً إلكترونياً صحيحاً، مثل name@darwas.om.',
  },
  invalid_name: {
    en: 'Enter the name in both Arabic and English (up to 120 characters each).',
    ar: 'أدخل الاسم بالعربية والإنجليزية (حتى 120 حرفاً لكل منهما).',
  },
  network: {
    en: 'The office server did not answer, so nothing was changed. Check the connection and try again.',
    ar: 'لم يستجب خادم المكتب، فلم يتغير شيء. تحقق من الاتصال وحاول مجدداً.',
  },
  server_refused: {
    en: 'The office server did not accept this change. Check the details and try again.',
    ar: 'لم يقبل خادم المكتب هذا التغيير. تحقق من البيانات وحاول مجدداً.',
  },
};

export function adminErrorMessage(code: UserAdminError): Msg {
  return ADMIN_ERRORS[code];
}

/** The form field a refusal belongs to; `null` means it concerns the whole form. */
export function adminErrorField(code: UserAdminError): UserFormField | null {
  switch (code) {
    case 'duplicate_employee_id':
    case 'invalid_employee_id':
      return 'employeeId';
    case 'duplicate_email':
    case 'invalid_email':
      return 'email';
    case 'invalid_name':
      return 'name';
    case 'duplicate_pin':
    case 'invalid_pin':
      return 'pin';
    case 'weak_password':
      return 'password';
    case 'last_super_admin':
    case 'cannot_change_self':
      return 'role';
    default:
      return null;
  }
}

export interface ValidateOptions {
  mode: 'create' | 'edit';
  users: readonly User[];
  /** The user being edited; excluded from the duplicate checks. */
  editingId?: string;
}

/**
 * Everything that can be checked before the store is asked: the same rules
 * `createUser` / `updateUser` enforce (with their messages), plus formats.
 * A duplicate PIN is only known to the store, which hashes them.
 */
export function validateUserForm(values: UserFormValues, { mode, users, editingId }: ValidateOptions): UserFormErrors {
  const errors: UserFormErrors = {};
  const others = users.filter((user) => user.id !== editingId);

  if (mode === 'create') {
    const employeeId = values.employeeId.trim();
    if (employeeId === '') errors.employeeId = userFormMessages.required;
    else if (!isValidEmployeeId(employeeId)) errors.employeeId = userFormMessages.employeeIdFormat;
    else if (others.some((user) => user.employeeId.toUpperCase() === employeeId.toUpperCase())) {
      errors.employeeId = ADMIN_ERRORS.duplicate_employee_id;
    }
  }

  const email = values.email.trim();
  if (email === '') errors.email = userFormMessages.required;
  else if (!isValidEmail(email)) errors.email = userFormMessages.emailFormat;
  else if (others.some((user) => user.email.toLowerCase() === email.toLowerCase())) errors.email = ADMIN_ERRORS.duplicate_email;

  if (values.name_ar.trim() === '' || values.name_en.trim() === '') errors.name = userFormMessages.nameBoth;
  if (!values.role) errors.role = userFormMessages.roleRequired;
  if (!BRANCHES.some((branch) => branch.id === values.branchId)) errors.branchId = userFormMessages.branchRequired;
  if (!isValidPhone(values.phone)) errors.phone = userFormMessages.phoneFormat;

  if (mode === 'create') {
    if (values.password === '') errors.password = userFormMessages.required;
    else if (isWeakPassword(values.password)) errors.password = ADMIN_ERRORS.weak_password;
    if (values.pin !== '' && values.role && pinOffered(values.role) && !isValidPin(values.pin)) errors.pin = ADMIN_ERRORS.invalid_pin;
  }
  return errors;
}

/* ------------------------------- protection ------------------------------- */

export type Protection = 'self' | 'last_super_admin' | null;

/**
 * Why an account cannot be deactivated or moved to another role: it is the
 * signed-in administrator's own account, or the only active super-admin.
 * Mirrors the checks in `setUserActive` / `updateUser`.
 */
export function protectionOf(target: User, currentUserId: string | undefined, users: readonly User[]): Protection {
  if (target.id === currentUserId) return 'self';
  if (target.role === 'super_admin') {
    const otherAdmins = users.filter((user) => user.id !== target.id && user.active && user.role === 'super_admin').length;
    if (otherAdmins === 0) return 'last_super_admin';
  }
  return null;
}

/** Is this the only active super-admin account of the group? */
export function isOnlySuperAdmin(target: User, users: readonly User[]): boolean {
  return (
    target.role === 'super_admin' &&
    target.active &&
    !users.some((user) => user.id !== target.id && user.active && user.role === 'super_admin')
  );
}
