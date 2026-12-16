'use strict';
/**
 * Accounts, passwords, PINs, sessions and sign-in throttling — all on the server.
 *
 *  - Users live in the data store under `sys:user:<id>`. Passwords and PINs are hashed with scrypt and a random salt
 *    per secret, compared in constant time; hashes never leave the server (`publicUser`).
 *  - A session is a random 256-bit token in an HttpOnly, SameSite=Strict cookie. The server keeps only the token's
 *    SHA-256 (`sys:session:<hash>`), so a copy of the data folder holds no usable session. Sessions end after 12 hours
 *    without a request and 24 hours after sign-in, whichever comes first.
 *  - Sign-in throttling mirrors the app: five wrong attempts on an account (or on a department's PIN pad, or its
 *    approval PIN) within 15 minutes lock it for one minute. On top of that one address that fails 20 times within
 *    15 minutes is locked out for five minutes, whatever account it tries.
 */
const crypto = require('crypto');
const { promisify } = require('util');
const { ROLE_WORKSPACE, MANAGER_ROLES, PIN_LOGIN_WORKSPACES, WORKSPACES, canAccessWorkspace } = require('./access.cjs');

const scrypt = promisify(crypto.scrypt);

const PASSWORD_COST = { N: 16384, r: 8, p: 1 };
const PIN_COST = { N: 4096, r: 8, p: 1 };
const KEY_LENGTH = 32;

const IDLE_MS = 12 * 60 * 60 * 1000;
const ABSOLUTE_MS = 24 * 60 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MS = 60_000;
const FAIL_WINDOW_MS = 15 * 60_000;
const IP_MAX_FAILED = 20;
const IP_LOCK_MS = 5 * 60_000;
const MIN_PASSWORD_LENGTH = 8;
const LOG_LIMIT = 2000;

const USER_PREFIX = 'sys:user:';
const SESSION_PREFIX = 'sys:session:';
const LOG_PREFIX = 'sys:log:';

async function hashSecret(secret, cost) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(secret).normalize('NFC'), salt, KEY_LENGTH, { ...cost, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${cost.N}:${cost.r}:${cost.p}:${salt.toString('base64')}:${hash.toString('base64')}`;
}

async function verifySecret(secret, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltText, hashText] = parts;
  const expected = Buffer.from(hashText, 'base64');
  const actual = await scrypt(String(secret).normalize('NFC'), Buffer.from(saltText, 'base64'), expected.length, {
    N: Number(N),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

const hashPassword = (password) => hashSecret(password, PASSWORD_COST);
const hashPin = (pin) => hashSecret(`pin:${pin}`, PIN_COST);
const verifyPassword = (password, stored) => verifySecret(password, stored);
const verifyPin = (pin, stored) => verifySecret(`pin:${pin}`, stored);

/** `null` when the password is acceptable, otherwise the error code. At least 8 characters, a letter and a digit. */
function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH || password.length > 200) return 'weak_password';
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) return 'weak_password';
  return null;
}

const validPin = (pin) => typeof pin === 'string' && /^\d{4}$/.test(pin);
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** The fields of a user that may leave the server. */
function publicUser(user) {
  if (!user) return null;
  const { passwordHash, pinHash, ...rest } = user;
  return { ...rest, hasPin: typeof pinHash === 'string' };
}

class Auth {
  /**
   * @param {import('./store.cjs').DataStore} store
   * @param {{ now?: () => number }} options
   */
  constructor(store, options = {}) {
    this.store = store;
    this.now = options.now ?? (() => Date.now());
    /** Last request per session (by token hash); not written to disk. */
    this.lastSeen = new Map();
    /** Throttle records: `fails`, `lastFailAt`, `lockedUntil`, by key. */
    this.attempts = new Map();
    this.logCounter = 0;
  }

  /* ---------------------------------- users --------------------------------- */

  users() {
    const list = [];
    for (const key of this.store.keys()) {
      if (!key.startsWith(USER_PREFIX)) continue;
      const user = this.readUser(key.slice(USER_PREFIX.length));
      if (user) list.push(user);
    }
    return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.employeeId.localeCompare(b.employeeId));
  }

  readUser(id) {
    const entry = this.store.get(`${USER_PREFIX}${id}`);
    if (!entry || typeof entry.value !== 'string') return null;
    try {
      return JSON.parse(entry.value);
    } catch {
      return null;
    }
  }

  hasUsers() {
    return this.store.keys().some((key) => key.startsWith(USER_PREFIX));
  }

  findByIdentifier(identifier) {
    const needle = String(identifier ?? '').trim().toLowerCase();
    if (!needle) return null;
    return this.users().find((user) => user.employeeId.toLowerCase() === needle || user.email.toLowerCase() === needle) ?? null;
  }

  /** Ops that save `user` (and a log line) — to commit together with anything else. */
  userOps(user) {
    return [{ k: `${USER_PREFIX}${user.id}`, v: JSON.stringify(user) }];
  }

  /**
   * Validate and build a new user (hashes included). Returns `{ user }` or `{ error }`.
   * `input`: employeeId, email, name_ar, name_en, role, password, pin?, branchId, phone?
   */
  async buildUser(input) {
    const employeeId = String(input.employeeId ?? '').trim().toUpperCase();
    const email = String(input.email ?? '').trim().toLowerCase();
    const name_ar = String(input.name_ar ?? '').trim();
    const name_en = String(input.name_en ?? '').trim();
    if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(employeeId)) return { error: 'invalid_employee_id' };
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return { error: 'invalid_email' };
    if (!name_ar || !name_en || name_ar.length > 120 || name_en.length > 120) return { error: 'invalid_name' };
    if (!(input.role in ROLE_WORKSPACE)) return { error: 'invalid_role' };
    const users = this.users();
    if (users.some((u) => u.employeeId.toUpperCase() === employeeId)) return { error: 'duplicate_employee_id' };
    if (users.some((u) => u.email.toLowerCase() === email)) return { error: 'duplicate_email' };
    const weak = passwordProblem(input.password);
    if (weak) return { error: weak };
    let pinHash;
    if (input.pin !== undefined && input.pin !== null && input.pin !== '') {
      if (!validPin(input.pin)) return { error: 'invalid_pin' };
      if (await this.pinInUse(input.pin)) return { error: 'duplicate_pin' };
      pinHash = await hashPin(input.pin);
    }
    const user = {
      id: `usr_${crypto.randomBytes(9).toString('base64url')}`,
      employeeId,
      email,
      name_ar,
      name_en,
      role: input.role,
      workspace: ROLE_WORKSPACE[input.role],
      branchId: String(input.branchId ?? '').slice(0, 64),
      ...(input.phone ? { phone: String(input.phone).slice(0, 32) } : {}),
      active: true,
      passwordHash: await hashPassword(input.password),
      ...(pinHash ? { pinHash } : {}),
      createdAt: new Date(this.now()).toISOString(),
    };
    return { user };
  }

  async pinInUse(pin, exceptUserId) {
    for (const user of this.users()) {
      if (user.id !== exceptUserId && user.pinHash && (await verifyPin(pin, user.pinHash))) return true;
    }
    return false;
  }

  /* --------------------------------- sessions -------------------------------- */

  /** Start a session for `user`: returns `{ token, session, ops }` — commit `ops` before handing out the token. */
  newSession(user, workspace, method) {
    const token = crypto.randomBytes(32).toString('base64url');
    const id = tokenHash(token);
    const at = this.now();
    const session = { id, userId: user.id, workspace, method, createdAt: at };
    this.lastSeen.set(id, at);
    const ops = [{ k: `${SESSION_PREFIX}${id}`, v: JSON.stringify(session) }];
    // Sessions that have run out are cleared out as new ones start.
    for (const key of this.store.keys()) {
      if (!key.startsWith(SESSION_PREFIX)) continue;
      const old = this.parseSession(key);
      if (!old || at - old.createdAt > ABSOLUTE_MS) ops.push({ k: key, v: null, r: null });
    }
    return { token, session, ops };
  }

  parseSession(key) {
    const entry = this.store.get(key);
    if (!entry || typeof entry.value !== 'string') return null;
    try {
      return JSON.parse(entry.value);
    } catch {
      return null;
    }
  }

  /**
   * The session and user of a token, or `null` (unknown, expired, or its user was deactivated). Counts as a request
   * (the idle timer starts again) unless `touch` is false: the server checking an open live stream is not the person
   * doing anything, and must not keep a forgotten session alive past its idle time.
   */
  resolve(token, { touch = true } = {}) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const id = tokenHash(token);
    const session = this.parseSession(`${SESSION_PREFIX}${id}`);
    if (!session) return null;
    const at = this.now();
    // After a restart the idle clock starts from the restart.
    const last = this.lastSeen.get(id) ?? Math.max(session.createdAt, at - 1);
    if (at - session.createdAt > ABSOLUTE_MS || at - last > IDLE_MS) {
      // Ended for good: with only the idle clock forgotten, the next request would count as the first one after a
      // restart and bring the session back.
      this.lastSeen.delete(id);
      this.store.commit([{ k: `${SESSION_PREFIX}${id}`, v: null, r: null }], { meta: { kind: 'session' } });
      return null;
    }
    const user = this.readUser(session.userId);
    if (!user || !user.active) return null;
    if (touch) this.lastSeen.set(id, at);
    else if (!this.lastSeen.has(id)) this.lastSeen.set(id, last);
    return { session, user, expiresAt: Math.min(session.createdAt + ABSOLUTE_MS, (touch ? at : last) + IDLE_MS) };
  }

  endSessionOps(token) {
    if (typeof token !== 'string') return [];
    const id = tokenHash(token);
    this.lastSeen.delete(id);
    return this.store.get(`${SESSION_PREFIX}${id}`) ? [{ k: `${SESSION_PREFIX}${id}`, v: null, r: null }] : [];
  }

  /** Ops that end every session of a user (deactivation, password reset). */
  endUserSessionsOps(userId) {
    const ops = [];
    for (const key of this.store.keys()) {
      if (!key.startsWith(SESSION_PREFIX)) continue;
      const session = this.parseSession(key);
      if (session && session.userId === userId) {
        ops.push({ k: key, v: null, r: null });
        this.lastSeen.delete(key.slice(SESSION_PREFIX.length));
      }
    }
    return ops;
  }

  /* --------------------------------- throttling ------------------------------ */

  lockSeconds(key) {
    const record = this.attempts.get(key);
    if (!record) return 0;
    return Math.max(0, Math.ceil((record.lockedUntil - this.now()) / 1000));
  }

  registerFailure(key, max = MAX_FAILED_ATTEMPTS, lockMs = LOCK_MS) {
    const at = this.now();
    const previous = this.attempts.get(key);
    const stale = !previous || at - previous.lastFailAt > FAIL_WINDOW_MS;
    const record = { fails: (stale ? 0 : previous.fails) + 1, lockedUntil: previous?.lockedUntil ?? 0, lastFailAt: at };
    if (record.fails >= max) {
      record.fails = 0;
      record.lockedUntil = at + lockMs;
    }
    this.attempts.set(key, record);
    // Old records are dropped as new ones come in.
    if (this.attempts.size > 5000) {
      for (const [k, r] of this.attempts) if (r.lockedUntil <= at && at - r.lastFailAt > FAIL_WINDOW_MS) this.attempts.delete(k);
    }
  }

  clearFailures(key) {
    this.attempts.delete(key);
  }

  /** The lock in force for this attempt (account / pad key, and the address), in seconds; 0 when free. */
  lockFor(key, ip) {
    return Math.max(this.lockSeconds(key), this.lockSeconds(`ip:${ip}`));
  }

  fail(key, ip) {
    this.registerFailure(key);
    this.registerFailure(`ip:${ip}`, IP_MAX_FAILED, IP_LOCK_MS);
  }

  /* ---------------------------------- sign-in -------------------------------- */

  /**
   * Password sign-in to `workspace` (left out: the user's own department). Returns `{ user, workspace }` or
   * `{ error, retryAfter? }`; error is one of invalid_credentials, locked, inactive, wrong_department, invalid_request.
   */
  async login({ workspace, identifier, password }, ip) {
    if ((workspace !== undefined && !WORKSPACES.includes(workspace)) || typeof identifier !== 'string' || typeof password !== 'string') {
      return { error: 'invalid_request' };
    }
    const user = this.findByIdentifier(identifier);
    // One lock per account, whichever name it is tried with (employee ID or email); unknown names have their own.
    const key = user ? `account:${user.id}` : `account:${identifier.trim().toLowerCase()}`;
    const locked = this.lockFor(key, ip);
    if (locked) return { error: 'locked', retryAfter: locked };
    // A missing account costs the same time as a wrong password.
    const matches = user ? await verifyPassword(password, user.passwordHash) : (await hashPassword(password), false);
    if (!user || !matches) {
      this.fail(key, ip);
      const after = this.lockFor(key, ip);
      return after ? { error: 'locked', retryAfter: after } : { error: 'invalid_credentials' };
    }
    if (!user.active) return { error: 'inactive' };
    // Without a department, the user's own.
    const target = workspace ?? ROLE_WORKSPACE[user.role];
    if (!canAccessWorkspace(user, target)) return { error: 'wrong_department' };
    this.clearFailures(key);
    return { user, workspace: target };
  }

  /** PIN-pad sign-in for a department that allows it. Same results as {@link login}, plus pin_not_enabled. */
  async loginWithPin({ workspace, pin }, ip) {
    if (!WORKSPACES.includes(workspace) || typeof pin !== 'string') return { error: 'invalid_request' };
    if (!PIN_LOGIN_WORKSPACES.has(workspace)) return { error: 'pin_not_enabled' };
    const key = `pin-pad:${workspace}`;
    const locked = this.lockFor(key, ip);
    if (locked) return { error: 'locked', retryAfter: locked };
    const candidates = [];
    if (/^\d{4,6}$/.test(pin)) {
      for (const user of this.users()) if (user.pinHash && (await verifyPin(pin, user.pinHash))) candidates.push(user);
    }
    const user = candidates.find((u) => u.active && canAccessWorkspace(u, workspace));
    if (!user) {
      if (candidates.some((u) => u.active)) return { error: 'wrong_department' };
      this.fail(key, ip);
      const after = this.lockFor(key, ip);
      return after ? { error: 'locked', retryAfter: after } : { error: 'invalid_credentials' };
    }
    this.clearFailures(key);
    return { user, workspace };
  }

  /** Manager approval PIN: the approving manager of the department (or the owner), or `{ error }`. */
  async verifyManagerPin({ workspace, pin }, ip) {
    if (!WORKSPACES.includes(workspace) || typeof pin !== 'string') return { error: 'invalid_request' };
    const key = `approval-pin:${workspace}`;
    const locked = this.lockFor(key, ip);
    if (locked) return { error: 'locked', retryAfter: locked };
    let approver = null;
    if (/^\d{4,6}$/.test(pin)) {
      for (const user of this.users()) {
        if (!user.active || !user.pinHash || !MANAGER_ROLES.has(user.role) || !canAccessWorkspace(user, workspace)) continue;
        if (await verifyPin(pin, user.pinHash)) {
          approver = user;
          break;
        }
      }
    }
    if (!approver) {
      this.fail(key, ip);
      const after = this.lockFor(key, ip);
      return after ? { error: 'locked', retryAfter: after } : { error: 'invalid_pin' };
    }
    this.clearFailures(key);
    return { user: approver };
  }

  /* ----------------------------------- log ----------------------------------- */

  /**
   * Ops that add a line to the server's security log (sign-ins, failures, user administration), keeping the
   * latest {@link LOG_LIMIT} lines.
   */
  logOps(event) {
    const at = this.now();
    this.logCounter = (this.logCounter + 1) % 1000;
    const key = `${LOG_PREFIX}${String(at).padStart(15, '0')}-${String(this.logCounter).padStart(3, '0')}`;
    const ops = [{ k: key, v: JSON.stringify({ at: new Date(at).toISOString(), ...event }) }];
    const keys = this.store.keys().filter((k) => k.startsWith(LOG_PREFIX));
    if (keys.length >= LOG_LIMIT) {
      keys.sort();
      for (const old of keys.slice(0, keys.length - LOG_LIMIT + 1)) ops.push({ k: old, v: null, r: null });
    }
    return ops;
  }

  log(limit = 200) {
    const keys = this.store.keys().filter((k) => k.startsWith(LOG_PREFIX)).sort().reverse().slice(0, limit);
    return keys.map((k) => {
      try {
        return JSON.parse(this.store.get(k).value);
      } catch {
        return null;
      }
    }).filter(Boolean);
  }
}

module.exports = {
  Auth,
  publicUser,
  passwordProblem,
  validPin,
  hashPassword,
  hashPin,
  verifyPassword,
  verifyPin,
  tokenHash,
  IDLE_MS,
  ABSOLUTE_MS,
  MAX_FAILED_ATTEMPTS,
  LOCK_MS,
  USER_PREFIX,
  SESSION_PREFIX,
};
