/**
 * Shared authentication & department access control (RBAC).
 *
 * Rules enforced here (not in the UI):
 *  - Department staff can only sign in to the department their role belongs to.
 *  - The Group Owner / Super-Admin can sign in to any department and switch
 *    workspace without signing out.
 *  - Fast PIN sign-in only works where the department enables it (restaurant).
 *  - Five failed attempts lock the identifier for one minute.
 *  - Every sign-in, failure, sign-out, workspace switch and user change is
 *    written to the immutable audit trail.
 *
 * Two identity providers behind one API:
 *  - device mode: a self-contained local provider (credentials are salted and
 *    hashed but live in the browser data layer), synchronous;
 *  - server mode (served by the office server): the server owns the accounts —
 *    scrypt hashes that never leave it, sessions in an HttpOnly cookie, lockouts —
 *    and this module only keeps the public fields of the users and mirrors the
 *    session. Sign-in, the approval-PIN check and user administration are then
 *    requests, so the screens call the asynchronous forms (`signIn`,
 *    `signInWithPin`, `checkManagerPin`, `adminCreateUser` …), which also work in
 *    device mode.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { audit, seedAuditOnce, setAuditContextResolver, type AuditEvent } from '../audit';
import { daysFromToday, nowISO } from '../date';
import { setLedgerActorResolver } from '../ledger';
import { deviceBackendKind, flushDeviceStore } from '../lib/deviceStore';
import { randomSalt, uid } from '../lib/ids';
import { persistConfig, STORAGE_PREFIX, syncAcrossTabs } from '../lib/persist';
import { hashSecret } from '../lib/sha256';
import { SIGNED_OUT_BACKEND_KIND } from '../lib/signedOutBackend';
import {
  ServerError,
  serverCreateUser,
  serverLogin,
  serverLogout,
  serverPinLogin,
  serverResetPassword,
  serverSetUserActive,
  serverSetUserPin,
  serverSwitchWorkspace,
  serverUpdateUser,
  serverUsers,
  serverVerifyManagerPin,
  type ServerUser,
  type SignedIn,
} from '../server/api';
import { serverContext, setServerContext } from '../server/context';
import { isServerMode } from '../server/mode';
import { WORKSPACES } from '../sectors';
import { err, ok, type ISODateTime, type Result, type WorkspaceId } from '../types';
import { ROLES, type Role } from './roles';
import { DEMO_ACCOUNTS, DEMO_MODE, type DemoAccount } from './seed';

export { ROLES, ALL_ROLES, rolesOfWorkspace, managerRoleOf, type Role, type RoleMeta } from './roles';
export { DEMO_ACCOUNTS, DEMO_MODE, type DemoAccount } from './seed';

export interface User {
  id: string;
  employeeId: string;
  email: string;
  name_ar: string;
  name_en: string;
  role: Role;
  /** Department the user is assigned to (derived from the role). */
  workspace: WorkspaceId;
  branchId: string;
  phone?: string;
  active: boolean;
  salt: string;
  passwordHash: string;
  pinHash?: string;
  createdAt: ISODateTime;
  lastLoginAt?: ISODateTime;
}

export interface Session {
  userId: string;
  /** Workspace the user is currently working in. */
  workspace: WorkspaceId;
  startedAt: ISODateTime;
  method: 'password' | 'pin';
}

/** `network`: server mode only — the office server did not answer. */
export type LoginError = 'invalid_credentials' | 'wrong_department' | 'inactive' | 'locked' | 'pin_not_enabled' | 'network';
export type UserAdminError =
  | 'forbidden'
  | 'not_found'
  | 'duplicate_employee_id'
  | 'duplicate_email'
  | 'duplicate_pin'
  | 'weak_password'
  | 'invalid_pin'
  | 'last_super_admin'
  | 'cannot_change_self'
  // Server mode only: the server checks the fields too, and may be out of reach.
  | 'invalid_employee_id'
  | 'invalid_email'
  | 'invalid_name'
  | 'network'
  | 'server_refused';

export interface NewUserInput {
  employeeId: string;
  email: string;
  name_ar: string;
  name_en: string;
  role: Role;
  password: string;
  pin?: string;
  branchId: string;
  phone?: string;
}

interface AuthState {
  users: User[];
  session: Session | null;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MS = 60_000;
const PIN_ITERATIONS = 50;
export const MIN_PASSWORD_LENGTH = 8;

/** Served by the office server: the accounts live there (see the module comment). Fixed for the page's life. */
const SERVER = isServerMode();

/**
 * The office server's password rule: at least {@link MIN_PASSWORD_LENGTH} characters, with a letter and a digit.
 * Device mode asks only for the length.
 */
export const PASSWORD_NEEDS_LETTER_AND_DIGIT = SERVER;

/** Does `password` fall short of the rule in force (see {@link PASSWORD_NEEDS_LETTER_AND_DIGIT})? */
export function isWeakPassword(password: string, letterAndDigit: boolean = PASSWORD_NEEDS_LETTER_AND_DIGIT): boolean {
  if (password.length < MIN_PASSWORD_LENGTH) return true;
  return letterAndDigit && (!/\p{L}/u.test(password) || !/\d/.test(password));
}

const hashPassword = (password: string, salt: string) => hashSecret(password, salt);
const hashPin = (pin: string, salt: string) => hashSecret(`pin:${pin}`, salt, PIN_ITERATIONS);

/** An Oman-time instant some days ago; if that moment is still to come today, the day before. */
function pastOmanInstant(daysAgo: number, at: string): ISODateTime {
  const now = Date.now();
  let instant = new Date(`${daysFromToday(-daysAgo)}T${at}:00+04:00`).getTime();
  while (instant > now) instant -= 86_400_000;
  return new Date(instant).toISOString();
}

const joinedAt = (account: DemoAccount) => pastOmanInstant(account.joinedDaysAgo, '09:00');
const lastSeenAt = (account: DemoAccount) => pastOmanInstant(account.lastSeen.daysAgo, account.lastSeen.at);

function seedUsers(): User[] {
  return DEMO_ACCOUNTS.map((account) => {
    // Deterministic salt for seed accounts keeps the demo identical everywhere.
    const salt = `seed-${account.employeeId.toLowerCase()}`;
    return {
      id: `usr_${account.employeeId.toLowerCase()}`,
      employeeId: account.employeeId,
      email: account.email,
      name_ar: account.name_ar,
      name_en: account.name_en,
      role: account.role,
      workspace: ROLES[account.role].workspace,
      branchId: account.branchId,
      ...(account.phone ? { phone: account.phone } : {}),
      active: true,
      salt,
      passwordHash: hashPassword(account.password, salt),
      ...(account.pin ? { pinHash: hashPin(account.pin, salt) } : {}),
      createdAt: joinedAt(account),
      lastLoginAt: lastSeenAt(account),
    };
  });
}

/* ------------------------- accounts on the office server ------------------------ */

/** Stands in for the hash of a PIN the server holds: the user list only needs to know that one is set. */
const SERVER_PIN_MARK = 'server';

/** A user as the office server shares it, in the app's shape: no salt and no hashes ever reach the browser. */
function fromServerUser(user: ServerUser): User {
  const { hasPin, ...rest } = user;
  return { ...rest, salt: '', passwordHash: '', ...(hasPin ? { pinHash: SERVER_PIN_MARK } : {}) };
}

function serverSessionOf(signed: SignedIn): Session {
  return { userId: signed.user.id, workspace: signed.session.workspace, startedAt: signed.session.startedAt, method: signed.session.method };
}

const upsertUser = (users: User[], user: User): User[] =>
  users.some((u) => u.id === user.id) ? users.map((u) => (u.id === user.id ? user : u)) : [...users, user];

/** Server mode, the page runs without a session (its sign-in screens): signing in loads the page again. */
export function signInLoadsPage(): boolean {
  return SERVER && deviceBackendKind() === SIGNED_OUT_BACKEND_KIND;
}

/* ------------------------- where the session lives ------------------------ */

/**
 * Users are saved on the device. The session is kept per browser window
 * (`sessionStorage`), so a cashier in one window and the kitchen display in
 * another stay signed in as different people, and a reload keeps each of
 * them. A new window starts with the most recent sign-in on the device.
 * Signing out reaches every window of the same person.
 */
const TAB_SESSION_KEY = `${STORAGE_PREFIX}session`;
const LAST_SESSION_KEY = `${STORAGE_PREFIX}last-session`;
const SIGNED_OUT_KEY = `${STORAGE_PREFIX}signed-out`;
const THROTTLE_KEY = `${STORAGE_PREFIX}auth-throttle`;

function browserStorage(kind: 'local' | 'session'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function readJson<T>(storage: Storage | null, key: string): T | null {
  try {
    const raw = storage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: Storage | null, key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage refused the write: the session then lasts until the window reloads */
  }
}

function asSession(value: unknown): Session | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<Session>;
  const known = typeof candidate.workspace === 'string' && candidate.workspace in WORKSPACES;
  return typeof candidate.userId === 'string' && known && typeof candidate.startedAt === 'string' ? (candidate as Session) : null;
}

function initialSession(): Session | null {
  return (
    asSession(readJson(browserStorage('session'), TAB_SESSION_KEY)) ??
    asSession(readJson(browserStorage('local'), LAST_SESSION_KEY))
  );
}

/**
 * The starting state. Device mode: the users saved on the device (the demo accounts on a first run) and this
 * window's session. Server mode: the signed-in person (the full list follows from the server at once) and the
 * server's session; nobody when the browser is not signed in.
 */
function initialState(): AuthState {
  if (!SERVER) return { users: seedUsers(), session: initialSession() };
  const me = serverContext()?.me;
  return me ? { users: [fromServerUser(me.user)], session: serverSessionOf(me) } : { users: [], session: null };
}

export const useAuth = create<AuthState>()(
  persist(initialState, {
    ...persistConfig<AuthState, Pick<AuthState, 'users'>>('auth', {
      version: 1,
      // Server mode keeps no account on the computer: the list always comes from the server.
      partialize: (state) => ({ users: SERVER ? [] : state.users }),
    }),
    // Only the user list comes from the device; each window keeps its own session.
    merge: (persisted, current) => {
      if (SERVER) return current;
      const saved = persisted as Partial<AuthState> | undefined;
      return { ...current, users: Array.isArray(saved?.users) && saved.users.length ? saved.users : current.users };
    },
  }),
);

if (!SERVER) {
  // Pin the starting session to this window, then follow every change.
  writeJson(browserStorage('session'), TAB_SESSION_KEY, useAuth.getState().session);
  useAuth.subscribe((state, previous) => {
    if (state.session !== previous.session) writeJson(browserStorage('session'), TAB_SESSION_KEY, state.session);
  });

  // User administration in one window (new employee, deactivation, password reset) reaches the others.
  syncAcrossTabs(useAuth);
}

if (typeof window !== 'undefined' && !SERVER) {
  window.addEventListener('storage', (event) => {
    if (event.key !== SIGNED_OUT_KEY || !event.newValue) return;
    try {
      const { userId } = JSON.parse(event.newValue) as { userId?: string };
      if (userId && useAuth.getState().session?.userId === userId) useAuth.setState({ session: null });
    } catch {
      /* not ours */
    }
  });
}

/* ------------------------------- selectors ------------------------------- */

export function getCurrentUser(): User | null {
  const { session, users } = useAuth.getState();
  if (!session) return null;
  return users.find((u) => u.id === session.userId && u.active) ?? null;
}

export function getSession(): Session | null {
  return getCurrentUser() ? useAuth.getState().session : null;
}

/** Reactive signed-in user (or `null`). */
export function useCurrentUser(): User | null {
  return useAuth((s) => (s.session ? (s.users.find((u) => u.id === s.session!.userId && u.active) ?? null) : null));
}

/** Reactive session (or `null`). */
export function useSession(): Session | null {
  const user = useCurrentUser();
  const session = useAuth((s) => s.session);
  return user ? session : null;
}

export const isSuperAdmin = (user: Pick<User, 'role'> | null | undefined): boolean => user?.role === 'super_admin';

/** May this user work in the given department? */
export function canAccessWorkspace(user: Pick<User, 'role' | 'workspace'> | null | undefined, workspace: WorkspaceId): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return workspace !== 'group' && user.workspace === workspace;
}

/**
 * Role check for navigation, routes and actions. `roles` undefined means
 * "everyone in the department". The super-admin always passes.
 */
export function hasRole(user: Pick<User, 'role'> | null | undefined, roles?: readonly Role[]): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return !roles || roles.includes(user.role);
}

/** Reactive role check for the signed-in user. */
export function useHasRole(roles?: readonly Role[]): boolean {
  const user = useCurrentUser();
  return hasRole(user, roles);
}

/** Is the signed-in user a department manager (or the super-admin)? */
export function isManager(user: Pick<User, 'role'> | null | undefined): boolean {
  return !!user && ROLES[user.role].manager;
}

const auditActor = (user: User) => ({ id: user.employeeId, name_en: user.name_en, name_ar: user.name_ar, role: user.role });

setAuditContextResolver(() => {
  const user = getCurrentUser();
  const session = useAuth.getState().session;
  return user && session ? { actor: auditActor(user), workspace: session.workspace } : {};
});
setLedgerActorResolver(() => getCurrentUser()?.employeeId);

/* ------------------------------ demo history ------------------------------ */

const SYSTEM_ACTOR = { id: 'system', name_en: 'System', name_ar: 'النظام', role: 'system' };

/**
 * The demo's access history: when each account was opened, each person's last sign-in, two failed
 * attempts and a password reset, so the user directory and the audit log's sign-in and
 * administration views have a past on first launch. Written once per device (`seedAuditOnce`);
 * the app calls it at start-up while `DEMO_MODE` is on.
 */
export function seedAccessHistory(): void {
  if (!DEMO_MODE) return;
  // Built from the demo accounts themselves (not the user list): on the demo server the list arrives from the
  // server a moment after start-up, and the history must be the same wherever it is written first.
  const byId = new Map(DEMO_ACCOUNTS.map((account) => [account.employeeId, account]));
  const owner = byId.get('DH-0001');
  if (!owner) return;
  const actorOfAccount = (account: DemoAccount) => ({ id: account.employeeId, name_en: account.name_en, name_ar: account.name_ar, role: account.role });
  const ownerActor = actorOfAccount(owner);
  const events: AuditEvent[] = [];
  for (const account of DEMO_ACCOUNTS) {
    const workspace = ROLES[account.role].workspace;
    events.push({
      action: 'user_admin',
      entity: 'user',
      entityId: account.employeeId,
      workspace: 'group',
      actor: account === owner ? SYSTEM_ACTOR : ownerActor,
      at: joinedAt(account),
      summary: {
        en: `Created user ${account.name_en} (${ROLES[account.role].label.en})`,
        ar: `إنشاء المستخدم ${account.name_ar} (${ROLES[account.role].label.ar})`,
      },
    });
    const byPin = workspace === 'restaurant' && account.pin !== undefined && !ROLES[account.role].manager;
    events.push({
      action: 'login',
      entity: 'session',
      entityId: account.employeeId,
      workspace,
      actor: actorOfAccount(account),
      at: lastSeenAt(account),
      summary: {
        en: `${account.name_en} signed in to ${WORKSPACES[workspace].name.en} (${byPin ? 'PIN' : 'password'})`,
        ar: `تسجيل دخول ${account.name_ar} إلى ${WORKSPACES[workspace].name.ar} (${byPin ? 'رمز PIN' : 'كلمة المرور'})`,
      },
    });
  }
  const failed = (workspace: WorkspaceId, identifier: string, daysAgo: number, at: string): AuditEvent => ({
    action: 'login_failed',
    entity: 'session',
    entityId: identifier,
    workspace,
    actor: { id: 'anonymous', name_en: 'Unauthenticated', name_ar: 'غير مسجّل', role: 'anonymous' },
    at: pastOmanInstant(daysAgo, at),
    summary: {
      en: `Failed sign-in to ${WORKSPACES[workspace].name.en} (invalid credentials)`,
      ar: `محاولة دخول فاشلة إلى ${WORKSPACES[workspace].name.ar}`,
    },
    meta: { reason: 'invalid_credentials' },
  });
  // A mistyped password just before the dispatcher's sign-in this morning, and a wrong PIN at the café till last night.
  events.push(failed('logistics', 'LG-1002', 0, '06:18'), failed('restaurant', 'PIN', 1, '23:08'));
  const dispatcher = byId.get('LG-1002');
  if (dispatcher) {
    events.push({
      action: 'user_admin',
      entity: 'user',
      entityId: dispatcher.employeeId,
      workspace: 'group',
      actor: ownerActor,
      at: pastOmanInstant(6, '10:15'),
      summary: { en: `Reset password for ${dispatcher.name_en}`, ar: `إعادة تعيين كلمة المرور للمستخدم ${dispatcher.name_ar}` },
    });
  }
  const surveyor = byId.get('CN-2006');
  if (surveyor) {
    events.push({
      action: 'user_admin',
      entity: 'user',
      entityId: surveyor.employeeId,
      workspace: 'group',
      actor: ownerActor,
      at: pastOmanInstant(30, '11:30'),
      summary: { en: `Updated user ${surveyor.name_en}`, ar: `تحديث بيانات المستخدم ${surveyor.name_ar}` },
      meta: { role: surveyor.role },
    });
  }
  seedAuditOnce('access-history', events);
}

/* --------------------------------- sign-in -------------------------------- */

interface Attempt {
  fails: number;
  lockedUntil: number;
  lastFailAt: number;
}

/** Wrong attempts older than this no longer count towards a lock. */
const FAIL_WINDOW_MS = 15 * 60_000;
const memoryAttempts = new Map<string, Attempt>();

/** Failed attempts are kept on the device, so reloading the page does not lift a lock. */
function readAttempts(): Map<string, Attempt> {
  const storage = browserStorage('local');
  if (!storage) return memoryAttempts;
  const saved = readJson<Record<string, Attempt>>(storage, THROTTLE_KEY);
  return new Map(saved && typeof saved === 'object' ? Object.entries(saved) : []);
}

function saveAttempts(map: Map<string, Attempt>): void {
  const now = Date.now();
  for (const [key, record] of map) {
    if (record.lockedUntil <= now && now - record.lastFailAt > FAIL_WINDOW_MS) map.delete(key);
  }
  memoryAttempts.clear();
  map.forEach((record, key) => memoryAttempts.set(key, record));
  writeJson(browserStorage('local'), THROTTLE_KEY, map.size ? Object.fromEntries(map) : null);
}

function throttleKey(workspace: WorkspaceId, identifier: string) {
  return `${workspace}:${identifier.trim().toLowerCase()}`;
}

function isLocked(key: string): boolean {
  const record = readAttempts().get(key);
  return !!record && record.lockedUntil > Date.now();
}

function registerFailure(key: string) {
  const map = readAttempts();
  const now = Date.now();
  const previous = map.get(key);
  const stale = !previous || now - previous.lastFailAt > FAIL_WINDOW_MS;
  const record: Attempt = { fails: (stale ? 0 : previous.fails) + 1, lockedUntil: previous?.lockedUntil ?? 0, lastFailAt: now };
  if (record.fails >= MAX_FAILED_ATTEMPTS) {
    record.fails = 0;
    record.lockedUntil = now + LOCK_MS;
  }
  map.set(key, record);
  saveAttempts(map);
}

function clearFailures(key: string) {
  const map = readAttempts();
  if (map.delete(key)) saveAttempts(map);
}

/**
 * Server mode: the office server counts the wrong attempts and answers a locked sign-in or approval PIN with how long
 * the lock still runs. Kept here (until the page reloads) so the screens can count down and refuse at once.
 */
const serverLocks = new Map<string, number>();

function noteServerLock(key: string, retryAfterSeconds: unknown): void {
  const seconds = typeof retryAfterSeconds === 'number' && retryAfterSeconds > 0 ? retryAfterSeconds : LOCK_MS / 1000;
  serverLocks.set(key, Date.now() + seconds * 1000);
}

function serverLockSeconds(key: string): number {
  const until = serverLocks.get(key);
  if (until === undefined) return 0;
  const left = Math.ceil((until - Date.now()) / 1000);
  if (left <= 0) serverLocks.delete(key);
  return Math.max(0, left);
}

/** Seconds remaining on a sign-in lock for this identifier (0 = not locked). */
export function lockSecondsRemaining(workspace: WorkspaceId, identifier: string): number {
  if (SERVER) return serverLockSeconds(throttleKey(workspace, identifier));
  const record = readAttempts().get(throttleKey(workspace, identifier));
  if (!record) return 0;
  return Math.max(0, Math.ceil((record.lockedUntil - Date.now()) / 1000));
}

/** Throttle identifier shared by every PIN-pad attempt in a department. */
const PIN_PAD_ID = 'pin-pad';

/** Seconds remaining on the PIN pad's lock for this department (0 = not locked). */
export function pinLockSecondsRemaining(workspace: WorkspaceId): number {
  return lockSecondsRemaining(workspace, PIN_PAD_ID);
}

/** The person signed in on this window is replaced by `user`: their side of it goes to the audit trail. */
function auditReplacedSession(user: User): void {
  const replaced = getCurrentUser();
  const replacedSession = useAuth.getState().session;
  if (replaced && replacedSession && replaced.id !== user.id) {
    audit({
      action: 'logout',
      entity: 'session',
      entityId: replaced.employeeId,
      workspace: replacedSession.workspace,
      actor: auditActor(replaced),
      summary: {
        en: `${replaced.name_en} signed out (another person signed in on the same window)`,
        ar: `تسجيل خروج ${replaced.name_ar} (دخول مستخدم آخر من النافذة نفسها)`,
      },
    });
  }
}

function auditSignIn(user: User, workspace: WorkspaceId, method: Session['method']): void {
  audit({
    action: 'login',
    entity: 'session',
    entityId: user.employeeId,
    workspace,
    actor: auditActor(user),
    summary: {
      en: `${user.name_en} signed in to ${WORKSPACES[workspace].name.en} (${method === 'pin' ? 'PIN' : 'password'})`,
      ar: `تسجيل دخول ${user.name_ar} إلى ${WORKSPACES[workspace].name.ar} (${method === 'pin' ? 'رمز PIN' : 'كلمة المرور'})`,
    },
  });
}

function startSession(user: User, workspace: WorkspaceId, method: Session['method']) {
  const now = nowISO();
  auditReplacedSession(user);
  const session: Session = { userId: user.id, workspace, startedAt: now, method };
  useAuth.setState((s) => ({
    session,
    users: s.users.map((u) => (u.id === user.id ? { ...u, lastLoginAt: now } : u)),
  }));
  writeJson(browserStorage('local'), LAST_SESSION_KEY, session);
  auditSignIn(user, workspace, method);
}

/**
 * Server mode: the sign-in this browser's session started with goes to the audit trail once — written by the first
 * window that loads on it (the sign-in itself happened before the data was loaded).
 */
const SERVER_SIGN_IN_KEY = `${STORAGE_PREFIX}server-sign-in`;

function recordServerSignIn(signed: SignedIn, user: User): void {
  const mark = `${signed.user.id}|${signed.session.startedAt}`;
  const local = browserStorage('local');
  try {
    if (local?.getItem(SERVER_SIGN_IN_KEY) === mark) return;
    local?.setItem(SERVER_SIGN_IN_KEY, mark);
  } catch {
    /* storage refused: the entry is written by this window regardless */
  }
  auditSignIn(user, signed.session.workspace, signed.session.method);
}

/** Server mode: take over a session the server just started (sign-in on a page that holds the shared data). */
function adoptServerSession(signed: SignedIn): User {
  const user = fromServerUser(signed.user);
  if (signInLoadsPage()) return user;
  auditReplacedSession(user);
  useAuth.setState((s) => ({ users: upsertUser(s.users, user), session: serverSessionOf(signed) }));
  const context = serverContext();
  if (context) setServerContext({ ...context, me: signed });
  recordServerSignIn(signed, user);
  return user;
}

/** Server mode: the refusal of a sign-in as the screens know it (a lock also starts the countdown here). */
function serverLoginError(error: unknown, lockKey: string): LoginError {
  if (!(error instanceof ServerError) || error.status === 0 || error.status >= 500) return 'network';
  if (error.status === 429) {
    noteServerLock(lockKey, error.data.retryAfter);
    return 'locked';
  }
  const code = error.code as LoginError;
  return code === 'wrong_department' || code === 'inactive' || code === 'pin_not_enabled' ? code : 'invalid_credentials';
}

/** Keep the list of users in step with the server (at start-up, and whenever an owner changes an account). */
export async function refreshServerUsers(): Promise<void> {
  if (!SERVER || !serverContext()?.me) return;
  try {
    const { users } = await serverUsers();
    useAuth.setState({ users: users.map(fromServerUser) });
  } catch {
    /* out of reach or signed out: the connection shows it; the list stays as it was */
  }
}

function recordFailedLogin(workspace: WorkspaceId, identifier: string, reason: LoginError) {
  audit({
    action: 'login_failed',
    entity: 'session',
    entityId: identifier.slice(0, 64),
    workspace,
    actor: { id: 'anonymous', name_en: 'Unauthenticated', name_ar: 'غير مسجّل', role: 'anonymous' },
    summary: {
      en: `Failed sign-in to ${WORKSPACES[workspace].name.en} (${reason.replace(/_/g, ' ')})`,
      ar: `محاولة دخول فاشلة إلى ${WORKSPACES[workspace].name.ar}`,
    },
    meta: { reason },
  });
}

/** Standard sign-in with Employee ID or email + password, scoped to one department. */
export function login(workspace: WorkspaceId, identifier: string, password: string): Result<User, LoginError> {
  const key = throttleKey(workspace, identifier);
  if (isLocked(key)) return err('locked');
  const needle = identifier.trim().toLowerCase();
  const user = useAuth
    .getState()
    .users.find((u) => u.employeeId.toLowerCase() === needle || u.email.toLowerCase() === needle);

  if (!user || !needle || hashPassword(password, user.salt) !== user.passwordHash) {
    registerFailure(key);
    recordFailedLogin(workspace, identifier, 'invalid_credentials');
    return err(isLocked(key) ? 'locked' : 'invalid_credentials');
  }
  if (!user.active) {
    recordFailedLogin(workspace, identifier, 'inactive');
    return err('inactive');
  }
  if (!canAccessWorkspace(user, workspace)) {
    recordFailedLogin(workspace, identifier, 'wrong_department');
    return err('wrong_department');
  }
  clearFailures(key);
  startSession(user, workspace, 'password');
  return ok(user);
}

/** Fast PIN-pad sign-in (cashier / waiter shift sign-in). */
export function loginWithPin(workspace: WorkspaceId, pin: string): Result<User, LoginError> {
  if (!WORKSPACES[workspace].pinLogin) return err('pin_not_enabled');
  const key = throttleKey(workspace, PIN_PAD_ID);
  if (isLocked(key)) return err('locked');
  const candidates = /^\d{4,6}$/.test(pin)
    ? useAuth.getState().users.filter((u) => u.pinHash && u.pinHash === hashPin(pin, u.salt))
    : [];
  const user = candidates.find((u) => u.active && canAccessWorkspace(u, workspace));
  if (!user) {
    const elsewhere = candidates.find((u) => u.active);
    if (elsewhere) {
      recordFailedLogin(workspace, 'PIN', 'wrong_department');
      return err('wrong_department');
    }
    registerFailure(key);
    recordFailedLogin(workspace, 'PIN', 'invalid_credentials');
    return err(isLocked(key) ? 'locked' : 'invalid_credentials');
  }
  clearFailures(key);
  startSession(user, workspace, 'pin');
  return ok(user);
}

/**
 * Sign in with Employee ID or email + password, in either mode: {@link login} on the device, or the office server.
 * In server mode a page without data (see {@link signInLoadsPage}) must then be loaded again by the caller.
 */
export async function signIn(workspace: WorkspaceId, identifier: string, password: string): Promise<Result<User, LoginError>> {
  if (!SERVER) return login(workspace, identifier, password);
  const key = throttleKey(workspace, identifier);
  if (serverLockSeconds(key) > 0) return err('locked');
  try {
    return ok(adoptServerSession(await serverLogin(workspace, identifier.trim(), password)));
  } catch (error) {
    return err(serverLoginError(error, key));
  }
}

/** Fast PIN-pad sign-in in either mode (see {@link signIn}). */
export async function signInWithPin(workspace: WorkspaceId, pin: string): Promise<Result<User, LoginError>> {
  if (!SERVER) return loginWithPin(workspace, pin);
  if (!WORKSPACES[workspace].pinLogin) return err('pin_not_enabled');
  const key = throttleKey(workspace, PIN_PAD_ID);
  if (serverLockSeconds(key) > 0) return err('locked');
  try {
    return ok(adoptServerSession(await serverPinLogin(workspace, pin)));
  } catch (error) {
    return err(serverLoginError(error, key));
  }
}

/**
 * Server mode: what this window has written reaches the server, the session ends there (every window of this
 * browser shares it), and the page loads again without data — on the sign-in screen it was sent to.
 */
async function endServerSession(): Promise<void> {
  try {
    await flushDeviceStore();
  } catch {
    /* nothing more can be done for it: the session is ending */
  }
  serverContext()?.connection?.close();
  try {
    await serverLogout();
  } catch {
    /* out of reach: the cookie is dropped when the session runs out; the page still leaves the data */
  }
  if (typeof window !== 'undefined') window.location.reload();
}

export function logout(): void {
  const user = getCurrentUser();
  const session = useAuth.getState().session;
  if (user && session) {
    audit({
      action: 'logout',
      entity: 'session',
      entityId: user.employeeId,
      summary: { en: `${user.name_en} signed out`, ar: `تسجيل خروج ${user.name_ar}` },
    });
  }
  useAuth.setState({ session: null });
  if (SERVER) {
    if (session) void endServerSession();
    return;
  }
  if (session) {
    const local = browserStorage('local');
    if (asSession(readJson(local, LAST_SESSION_KEY))?.userId === session.userId) writeJson(local, LAST_SESSION_KEY, null);
    // Other windows signed in as the same person follow (they receive this as a storage event).
    writeJson(local, SIGNED_OUT_KEY, { userId: session.userId, at: Date.now() });
  }
}

/** Move the session to another workspace without signing out (super-admin only). */
export function switchWorkspace(workspace: WorkspaceId): boolean {
  const user = getCurrentUser();
  const session = useAuth.getState().session;
  if (!user || !session || !canAccessWorkspace(user, workspace)) return false;
  if (session.workspace === workspace) return true;
  const moved: Session = { ...session, workspace };
  useAuth.setState({ session: moved });
  // The server's session follows (it only labels where the owner works: what may be written depends on the role).
  if (SERVER) void serverSwitchWorkspace(workspace).catch(() => {});
  const local = browserStorage('local');
  if (asSession(readJson(local, LAST_SESSION_KEY))?.userId === user.id) writeJson(local, LAST_SESSION_KEY, moved);
  audit({
    action: 'switch_workspace',
    entity: 'session',
    entityId: user.employeeId,
    workspace,
    summary: {
      en: `${user.name_en} switched to ${WORKSPACES[workspace].name.en}`,
      ar: `انتقال ${user.name_ar} إلى ${WORKSPACES[workspace].name.ar}`,
    },
  });
  return true;
}

/** Throttle identifier shared by every approval-PIN attempt in a department. */
const APPROVAL_PIN_ID = 'approval-pin';

/** Seconds remaining on the approval-PIN lock for this department (0 = not locked). */
export function approvalPinLockSecondsRemaining(workspace: WorkspaceId): number {
  return lockSecondsRemaining(workspace, APPROVAL_PIN_ID);
}

/**
 * Manager override: returns the approving manager when `pin` belongs to an
 * active manager of the department (or the super-admin). Used for POS
 * discounts, voids and other approval-gated actions.
 *
 * Wrong PINs are counted per department: after five in a row the check is
 * locked for a minute (it returns `null` even for a correct PIN, and
 * `approvalPinLockSecondsRemaining` gives the countdown), and the lock is
 * written to the audit trail, so an approval cannot be obtained by guessing.
 */
export function verifyManagerPin(workspace: WorkspaceId, pin: string): User | null {
  if (SERVER) return serverApproval(workspace, pin);
  const key = throttleKey(workspace, APPROVAL_PIN_ID);
  if (isLocked(key)) return null;
  const approver = /^\d{4,6}$/.test(pin)
    ? useAuth
        .getState()
        .users.find(
          (u) =>
            u.active &&
            !!u.pinHash &&
            ROLES[u.role].manager &&
            canAccessWorkspace(u, workspace) &&
            u.pinHash === hashPin(pin, u.salt),
        )
    : undefined;
  if (approver) {
    clearFailures(key);
    return approver;
  }
  registerFailure(key);
  if (isLocked(key)) {
    audit({
      action: 'reject',
      entity: 'approval',
      entityId: 'manager-pin',
      workspace,
      summary: {
        en: `Approval PIN locked for one minute after ${MAX_FAILED_ATTEMPTS} wrong attempts in ${WORKSPACES[workspace].name.en}`,
        ar: `إيقاف رمز الاعتماد لمدة دقيقة بعد ${MAX_FAILED_ATTEMPTS} محاولات خاطئة في ${WORKSPACES[workspace].name.ar}`,
      },
      meta: { attempts: MAX_FAILED_ATTEMPTS },
    });
  }
  return null;
}

/**
 * Server mode: approval PINs are checked by the office server ({@link checkManagerPin}, before the action), and the
 * store action — synchronous, like every action — then finds the approval here. An approval is good for that PIN in
 * that department for a short while (an action that is repeated after a conflict needs it again).
 */
const APPROVAL_TTL_MS = 30_000;
const serverApprovals = new Map<string, { approver: User; until: number }>();

function serverApproval(workspace: WorkspaceId, pin: string): User | null {
  const key = `${workspace}:${pin}`;
  const granted = serverApprovals.get(key);
  if (!granted) return null;
  if (granted.until <= Date.now()) {
    serverApprovals.delete(key);
    return null;
  }
  return useAuth.getState().users.find((u) => u.id === granted.approver.id && u.active) ?? granted.approver;
}

/**
 * How a manager's approval PIN fared: `ok` (approved), `invalid` (not a manager's PIN here), `locked` (five wrong
 * PINs: see {@link approvalPinLockSecondsRemaining}), `network` (the office server did not answer), or `local`
 * (device mode: the action checks the PIN itself).
 */
export type ManagerPinCheck = 'ok' | 'invalid' | 'locked' | 'network' | 'local';

/**
 * Check a manager's approval PIN before running an approval-gated action with it. In device mode it settles at once
 * with `local` and the action does the check, as it always has. In server mode the office server checks it (and
 * counts wrong PINs); an approved PIN is then accepted by {@link verifyManagerPin} inside the action.
 */
export async function checkManagerPin(workspace: WorkspaceId, pin: string): Promise<ManagerPinCheck> {
  if (!SERVER) return 'local';
  const lockKey = throttleKey(workspace, APPROVAL_PIN_ID);
  if (serverLockSeconds(lockKey) > 0) return 'locked';
  if (!/^\d{4,6}$/.test(pin)) return 'invalid';
  try {
    const { approver } = await serverVerifyManagerPin(workspace, pin);
    serverApprovals.set(`${workspace}:${pin}`, { approver: fromServerUser(approver), until: Date.now() + APPROVAL_TTL_MS });
    return 'ok';
  } catch (error) {
    if (!(error instanceof ServerError) || error.status === 0 || error.status >= 500) return 'network';
    if (error.status !== 429) return 'invalid';
    noteServerLock(lockKey, error.data.retryAfter);
    audit({
      action: 'reject',
      entity: 'approval',
      entityId: 'manager-pin',
      workspace,
      summary: {
        en: `Approval PIN locked for one minute after ${MAX_FAILED_ATTEMPTS} wrong attempts in ${WORKSPACES[workspace].name.en}`,
        ar: `إيقاف رمز الاعتماد لمدة دقيقة بعد ${MAX_FAILED_ATTEMPTS} محاولات خاطئة في ${WORKSPACES[workspace].name.ar}`,
      },
      meta: { attempts: MAX_FAILED_ATTEMPTS },
    });
    return 'locked';
  }
}

/* ---------------------------- user administration ------------------------- */

/** The audit entries of user administration, the same in both modes. */
const adminAudit = {
  created: (user: User): AuditEvent => ({
    action: 'user_admin',
    entity: 'user',
    entityId: user.employeeId,
    summary: {
      en: `Created user ${user.name_en} (${ROLES[user.role].label.en})`,
      ar: `إنشاء المستخدم ${user.name_ar} (${ROLES[user.role].label.ar})`,
    },
  }),
  updated: (user: User): AuditEvent => ({
    action: 'user_admin',
    entity: 'user',
    entityId: user.employeeId,
    summary: { en: `Updated user ${user.name_en}`, ar: `تحديث بيانات المستخدم ${user.name_ar}` },
    meta: { role: user.role },
  }),
  active: (user: User): AuditEvent => ({
    action: 'user_admin',
    entity: 'user',
    entityId: user.employeeId,
    summary: {
      en: `${user.active ? 'Activated' : 'Deactivated'} user ${user.name_en}`,
      ar: `${user.active ? 'تفعيل' : 'تعطيل'} المستخدم ${user.name_ar}`,
    },
  }),
  password: (user: User): AuditEvent => ({
    action: 'user_admin',
    entity: 'user',
    entityId: user.employeeId,
    summary: { en: `Reset password for ${user.name_en}`, ar: `إعادة تعيين كلمة المرور للمستخدم ${user.name_ar}` },
  }),
  pin: (user: User, set: boolean): AuditEvent => ({
    action: 'user_admin',
    entity: 'user',
    entityId: user.employeeId,
    summary: {
      en: `${set ? 'Set' : 'Cleared'} sign-in PIN for ${user.name_en}`,
      ar: `${set ? 'تعيين' : 'إلغاء'} رمز الدخول السريع للمستخدم ${user.name_ar}`,
    },
  }),
};

const SERVER_ADMIN_ERRORS: ReadonlySet<string> = new Set<UserAdminError>([
  'not_found',
  'duplicate_employee_id',
  'duplicate_email',
  'duplicate_pin',
  'weak_password',
  'invalid_pin',
  'last_super_admin',
  'cannot_change_self',
  'invalid_employee_id',
  'invalid_email',
  'invalid_name',
]);

function serverAdminError(error: unknown): UserAdminError {
  if (!(error instanceof ServerError) || error.status === 0 || error.status >= 500) return 'network';
  if (SERVER_ADMIN_ERRORS.has(error.code)) return error.code as UserAdminError;
  if (error.status === 401 || error.status === 403) return 'forbidden';
  return 'server_refused';
}

/** Server mode: one user-administration request; on success the list and the audit trail follow. */
async function serverAdmin(request: () => Promise<{ user: ServerUser }>, entry: (user: User) => AuditEvent): Promise<Result<User, UserAdminError>> {
  if (!requireSuperAdmin()) return err('forbidden');
  try {
    const user = fromServerUser((await request()).user);
    useAuth.setState((s) => ({ users: upsertUser(s.users, user) }));
    audit(entry(user));
    return ok(user);
  } catch (error) {
    return err(serverAdminError(error));
  }
}

/** {@link createUser} in either mode (server mode: the office server creates the account). */
export function adminCreateUser(input: NewUserInput): Promise<Result<User, UserAdminError>> {
  if (!SERVER) return Promise.resolve(createUser(input));
  const { phone, pin, ...rest } = input;
  return serverAdmin(() => serverCreateUser({ ...rest, ...(phone ? { phone } : {}), ...(pin ? { pin } : {}) }), adminAudit.created);
}

/** {@link updateUser} in either mode. */
export function adminUpdateUser(
  id: string,
  patch: Partial<Pick<User, 'name_ar' | 'name_en' | 'email' | 'role' | 'branchId' | 'phone'>>,
): Promise<Result<User, UserAdminError>> {
  if (!SERVER) return Promise.resolve(updateUser(id, patch));
  return serverAdmin(() => serverUpdateUser(id, patch), adminAudit.updated);
}

/** {@link setUserActive} in either mode (server mode: a deactivated user is signed out everywhere). */
export function adminSetUserActive(id: string, active: boolean): Promise<Result<User, UserAdminError>> {
  if (!SERVER) return Promise.resolve(setUserActive(id, active));
  return serverAdmin(() => serverSetUserActive(id, active), adminAudit.active);
}

/** {@link resetPassword} in either mode (server mode: the user's other sessions end). */
export function adminResetPassword(id: string, newPassword: string): Promise<Result<User, UserAdminError>> {
  if (!SERVER) return Promise.resolve(resetPassword(id, newPassword));
  if (isWeakPassword(newPassword)) return Promise.resolve(err('weak_password'));
  return serverAdmin(() => serverResetPassword(id, newPassword), adminAudit.password);
}

/** {@link setUserPin} in either mode. */
export function adminSetUserPin(id: string, pin: string | null): Promise<Result<User, UserAdminError>> {
  if (!SERVER) return Promise.resolve(setUserPin(id, pin));
  const clearing = pin === null || pin === '';
  if (!clearing && !validPin(pin)) return Promise.resolve(err('invalid_pin'));
  return serverAdmin(() => serverSetUserPin(id, clearing ? null : pin), (user) => adminAudit.pin(user, !clearing));
}

function requireSuperAdmin(): User | null {
  const user = getCurrentUser();
  return isSuperAdmin(user) ? user : null;
}

const validPin = (pin: string) => /^\d{4}$/.test(pin);

function pinInUse(pin: string, exceptUserId?: string): boolean {
  return useAuth.getState().users.some((u) => u.id !== exceptUserId && !!u.pinHash && u.pinHash === hashPin(pin, u.salt));
}

export function createUser(input: NewUserInput): Result<User, UserAdminError> {
  if (!requireSuperAdmin()) return err('forbidden');
  const { users } = useAuth.getState();
  const employeeId = input.employeeId.trim().toUpperCase();
  const email = input.email.trim().toLowerCase();
  if (users.some((u) => u.employeeId.toUpperCase() === employeeId)) return err('duplicate_employee_id');
  if (users.some((u) => u.email.toLowerCase() === email)) return err('duplicate_email');
  if (input.password.length < MIN_PASSWORD_LENGTH) return err('weak_password');
  if (input.pin !== undefined && input.pin !== '') {
    if (!validPin(input.pin)) return err('invalid_pin');
    if (pinInUse(input.pin)) return err('duplicate_pin');
  }
  const salt = randomSalt();
  const user: User = {
    id: uid('usr'),
    employeeId,
    email,
    name_ar: input.name_ar.trim(),
    name_en: input.name_en.trim(),
    role: input.role,
    workspace: ROLES[input.role].workspace,
    branchId: input.branchId,
    ...(input.phone ? { phone: input.phone } : {}),
    active: true,
    salt,
    passwordHash: hashPassword(input.password, salt),
    ...(input.pin ? { pinHash: hashPin(input.pin, salt) } : {}),
    createdAt: nowISO(),
  };
  useAuth.setState((s) => ({ users: [...s.users, user] }));
  audit(adminAudit.created(user));
  return ok(user);
}

export function updateUser(
  id: string,
  patch: Partial<Pick<User, 'name_ar' | 'name_en' | 'email' | 'role' | 'branchId' | 'phone'>>,
): Result<User, UserAdminError> {
  const admin = requireSuperAdmin();
  if (!admin) return err('forbidden');
  const { users } = useAuth.getState();
  const current = users.find((u) => u.id === id);
  if (!current) return err('not_found');
  if (patch.email && users.some((u) => u.id !== id && u.email.toLowerCase() === patch.email!.trim().toLowerCase())) {
    return err('duplicate_email');
  }
  if (patch.role && patch.role !== current.role) {
    if (current.id === admin.id) return err('cannot_change_self');
    const otherAdmins = users.filter((u) => u.id !== id && u.active && u.role === 'super_admin').length;
    if (current.role === 'super_admin' && otherAdmins === 0) return err('last_super_admin');
  }
  const role = patch.role ?? current.role;
  const updated: User = {
    ...current,
    ...patch,
    ...(patch.email ? { email: patch.email.trim().toLowerCase() } : {}),
    role,
    workspace: ROLES[role].workspace,
  };
  useAuth.setState((s) => ({ users: s.users.map((u) => (u.id === id ? updated : u)) }));
  audit(adminAudit.updated(updated));
  return ok(updated);
}

export function setUserActive(id: string, active: boolean): Result<User, UserAdminError> {
  const admin = requireSuperAdmin();
  if (!admin) return err('forbidden');
  const { users } = useAuth.getState();
  const current = users.find((u) => u.id === id);
  if (!current) return err('not_found');
  if (!active) {
    if (current.id === admin.id) return err('cannot_change_self');
    const otherAdmins = users.filter((u) => u.id !== id && u.active && u.role === 'super_admin').length;
    if (current.role === 'super_admin' && otherAdmins === 0) return err('last_super_admin');
  }
  const updated = { ...current, active };
  useAuth.setState((s) => ({ users: s.users.map((u) => (u.id === id ? updated : u)) }));
  audit(adminAudit.active(updated));
  return ok(updated);
}

export function resetPassword(id: string, newPassword: string): Result<User, UserAdminError> {
  if (!requireSuperAdmin()) return err('forbidden');
  const current = useAuth.getState().users.find((u) => u.id === id);
  if (!current) return err('not_found');
  if (newPassword.length < MIN_PASSWORD_LENGTH) return err('weak_password');
  const updated: User = { ...current, passwordHash: hashPassword(newPassword, current.salt) };
  useAuth.setState((s) => ({ users: s.users.map((u) => (u.id === id ? updated : u)) }));
  audit(adminAudit.password(updated));
  return ok(updated);
}

/** Set (or clear with `null`) a user's 4-digit fast sign-in PIN. */
export function setUserPin(id: string, pin: string | null): Result<User, UserAdminError> {
  if (!requireSuperAdmin()) return err('forbidden');
  const current = useAuth.getState().users.find((u) => u.id === id);
  if (!current) return err('not_found');
  const updated: User = { ...current };
  if (pin === null || pin === '') {
    delete updated.pinHash;
  } else {
    if (!validPin(pin)) return err('invalid_pin');
    if (pinInUse(pin, id)) return err('duplicate_pin');
    updated.pinHash = hashPin(pin, current.salt);
  }
  useAuth.setState((s) => ({ users: s.users.map((u) => (u.id === id ? updated : u)) }));
  audit(adminAudit.pin(updated, !!pin));
  return ok(updated);
}

/** Look up a user's display record by id or employee id (for "created by" labels). */
export function findUser(idOrEmployeeId: string | null | undefined): User | undefined {
  if (!idOrEmployeeId) return undefined;
  return useAuth.getState().users.find((u) => u.id === idOrEmployeeId || u.employeeId === idOrEmployeeId);
}

/* ------------------------------ server mode start ------------------------------ */

if (SERVER) {
  const context = serverContext();
  if (context?.me) {
    const signedIn = context.me;
    const me = useAuth.getState().users.find((u) => u.id === signedIn.user.id);
    if (me) recordServerSignIn(signedIn, me);
    void refreshServerUsers();
    context.connection?.onUsersChanged(() => void refreshServerUsers());
  }
}
