'use strict';
/**
 * The office server: the app's files, the shared data store (/api/kv), live updates (/api/events), accounts and
 * sessions (/api/auth, /api/users, /api/setup) and backups (/api/backups). Node built-ins only.
 * The endpoints are listed in docs/ARCHITECTURE.md ("Server mode").
 */
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { DataStore } = require('./store.cjs');
const { Backups } = require('./backups.cjs');
const { Auth, publicUser, passwordProblem, validPin, hashPassword, hashPin, tokenHash, ABSOLUTE_MS, SESSION_PREFIX } = require('./auth.cjs');
const { formatRevisionRow, parseRevisionRow, mayReplace, isNewerRevision } = require('./revision.cjs');
const access = require('./access.cjs');
const { buildDemoUsers } = require('./demo.cjs');

const SERVER_VERSION = 1;
const APP_NAME = 'modern-mastiff-erp';
const COOKIE = 'darwas_session';
const CSRF_HEADER = 'x-requested-with';
const CSRF_VALUE = 'darwas';
const CLIENT_HEADER = 'x-darwas-client';
const KV_BODY_LIMIT = 64 * 1024 * 1024;
const SMALL_BODY_LIMIT = 64 * 1024;
const HEARTBEAT_MS = 15_000;
const COMPANY_KEY = 'sys:company';
/** The head-office branch of the app (`HQ_BRANCH_ID` in src/core/company.ts): the owner's branch. */
const HQ_BRANCH_ID = 'HQ-SUR';
const GENERATION_KEY = 'sys:generation';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/** The default company details (first-run setup shows them for confirmation). */
const DEFAULT_COMPANY = {
  name_en: 'Modern Mastiff LLC',
  name_ar: 'درواس الحديثة ش م م',
  cr: '1248706',
  tin: '1367238',
};

class HttpError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

function parseCookies(header) {
  const out = {};
  if (typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      out[name] = part.slice(eq + 1).trim();
    }
  }
  return out;
}

/** Hashes of the inline scripts of index.html, for the Content-Security-Policy. */
function inlineScriptHashes(html) {
  const hashes = [];
  const pattern = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html))) {
    if (!match[1].trim()) continue;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(match[1], 'utf8').digest('base64')}'`);
  }
  return hashes;
}

function contentSecurityPolicy(scriptHashes) {
  return [
    "default-src 'self'",
    `script-src 'self'${scriptHashes.length ? ` ${scriptHashes.join(' ')}` : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** The marker the app looks for to switch to server mode (`src/core/server/mode.ts`). */
const SERVER_META = `<meta name="darwas-server" content="${SERVER_VERSION}">`;
/** The same marker on the demo server: the app then shows the demo's sample data, sign-ins and DEMO label. */
const DEMO_SERVER_META = `<meta name="darwas-server" content="${SERVER_VERSION}" data-demo="1">`;

/**
 * Build the server. Nothing listens until `listen` is called.
 *
 * @param {{
 *   dataDir: string,
 *   appDir?: string | null,
 *   demo?: boolean,
 *   compactBytes?: number,
 *   now?: () => number,
 *   backups?: boolean,
 *   log?: (message: string) => void,
 *   instance?: string,
 * }} options
 */
/**
 * Names under which the API answers: an IP address, `localhost`, this computer's own name (with or without a
 * `.local`/`.lan`/`.home` suffix) and any listed in `ALLOWED_HOSTS` (comma separated). Any other name means a page of
 * another site has pointed its own name at this server (DNS rebinding), so the request is refused.
 */
function makeHostCheck(extra) {
  const own = os.hostname().toLowerCase();
  const names = new Set(['localhost', own, `${own}.local`, `${own}.lan`, `${own}.home`]);
  for (const name of String(extra ?? '').split(',')) if (name.trim()) names.add(name.trim().toLowerCase());
  return (header) => {
    if (typeof header !== 'string' || !header) return false;
    let name = header.toLowerCase();
    if (name.startsWith('[')) return /^\[[0-9a-f:.]+\](:\d+)?$/.test(name);
    name = name.replace(/:\d+$/, '');
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(name)) return true;
    return names.has(name);
  };
}

function createApp(options) {
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? ((message) => console.log(message));
  const store = new DataStore(options.dataDir, { compactBytes: options.compactBytes }).open();
  const auth = new Auth(store, { now });
  const backups = options.backups === false ? null : new Backups(store, { now });
  // Which copy of the data this is. A restored backup gets a new one (restore-backup.cjs): computers that were open
  // then reload instead of carrying on from data the server no longer has.
  if (!store.get(GENERATION_KEY)) store.commit([{ k: GENERATION_KEY, v: crypto.randomBytes(8).toString('hex') }], { meta: { kind: 'session' } });
  const generation = () => store.get(GENERATION_KEY).value;
  const appDir = options.appDir ?? null;
  const demo = !!options.demo;
  const hostAllowed = makeHostCheck(options.allowedHosts ?? process.env.ALLOWED_HOSTS);
  /** This run of the server (`server.lock` holds it too): tells a live server from a stale lock (see server.cjs). */
  const instance = typeof options.instance === 'string' ? options.instance : null;
  /** Live-update streams: `{ res, token, userId, clientId }`. */
  const streams = new Set();
  let closing = false;

  if (backups) {
    try {
      backups.create('start');
    } catch (error) {
      log(`Start-up backup failed: ${error.message}`);
    }
  }

  /* -------------------------------- live events ------------------------------- */

  function send(stream, event, data, id) {
    try {
      stream.res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${data}\n\n`);
    } catch {
      streams.delete(stream);
    }
  }

  /** The `changed` payload for client keys: values, revisions and parents, as the app's windows tell each other. */
  function changePayload(keys, seq, writer) {
    const revs = {};
    const values = {};
    const parents = {};
    const sent = [];
    for (const key of keys) {
      if (!access.isClientKey(key) || key.startsWith(access.COLD_PREFIX)) continue;
      const entry = store.get(key);
      sent.push(key);
      values[key] = entry ? entry.value : null;
      if (entry && entry.rev) {
        const row = parseRevisionRow(entry.rev);
        revs[key] = row.rev;
        if (row.parent !== undefined) parents[key] = row.parent;
      }
    }
    return { seq, writer: writer ?? null, keys: sent, revs, values, parents };
  }

  store.onCommit((commit) => {
    const meta = commit.meta ?? {};
    if (commit.clear) {
      for (const stream of streams) send(stream, 'reset', JSON.stringify({ seq: commit.seq }), commit.seq);
    } else {
      const keys = commit.ops.map((op) => op.k).filter((key) => access.isClientKey(key) && !key.startsWith(access.COLD_PREFIX));
      if (keys.length) {
        const data = JSON.stringify(changePayload(keys, commit.seq, meta.writer));
        for (const stream of streams) send(stream, 'changed', data, commit.seq);
      } else {
        for (const stream of streams) send(stream, 'seq', JSON.stringify({ seq: commit.seq }), commit.seq);
      }
      if (commit.ops.some((op) => op.k.startsWith('sys:user:'))) {
        for (const stream of streams) send(stream, 'users', JSON.stringify({ seq: commit.seq }));
      }
    }
    if (backups && meta.kind !== 'session') backups.afterCommit();
  });

  const heartbeat = setInterval(() => {
    for (const stream of Array.from(streams)) {
      // A session that ran out, or whose user was deactivated, stops receiving data.
      if (!auth.resolve(stream.token, { touch: false })) {
        send(stream, 'signed-out', '{}');
        stream.res.end();
        streams.delete(stream);
        continue;
      }
      send(stream, 'ping', JSON.stringify({ seq: store.seq, generation: generation() }));
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  /* ---------------------------------- helpers --------------------------------- */

  function securityHeaders(res, extra = {}) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Content-Security-Policy', extra.csp ?? contentSecurityPolicy([]));
  }

  function json(res, status, body, headers = {}) {
    const text = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(text),
      ...headers,
    });
    res.end(text);
  }

  function readBody(req, limit) {
    return new Promise((resolve, reject) => {
      const declared = Number(req.headers['content-length'] ?? 0);
      if (declared > limit) {
        reject(new HttpError(413, 'too_large'));
        req.resume();
        return;
      }
      const chunks = [];
      let size = 0;
      let failed = false;
      req.on('data', (chunk) => {
        if (failed) return;
        size += chunk.length;
        if (size > limit) {
          failed = true;
          reject(new HttpError(413, 'too_large'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (failed) return;
        if (!size) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new HttpError(400, 'invalid_json'));
        }
      });
      req.on('error', (error) => {
        if (!failed) reject(error);
      });
    });
  }

  const clientIp = (req) => (req.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
  const isHttps = (req) => !!req.socket.encrypted;

  function sessionCookie(req, token, maxAgeSeconds) {
    const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSeconds}`];
    if (isHttps(req)) parts.push('Secure');
    return parts.join('; ');
  }

  function currentSession(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    const resolved = token ? auth.resolve(token) : null;
    return resolved ? { ...resolved, token } : null;
  }

  function requireSession(req) {
    const current = currentSession(req);
    if (!current) throw new HttpError(401, 'unauthorized');
    return current;
  }

  function requireOwner(req) {
    const current = requireSession(req);
    if (current.user.role !== 'super_admin') throw new HttpError(403, 'forbidden');
    return current;
  }

  function sessionView(current) {
    return {
      user: publicUser(current.user),
      session: {
        workspace: current.session.workspace,
        method: current.session.method,
        startedAt: new Date(current.session.createdAt).toISOString(),
        expiresAt: new Date(current.expiresAt).toISOString(),
      },
    };
  }

  const actorOf = (user) => (user ? { id: user.id, employeeId: user.employeeId, name_en: user.name_en } : null);

  function company() {
    const entry = store.get(COMPANY_KEY);
    if (entry && typeof entry.value === 'string') {
      try {
        return { ...DEFAULT_COMPANY, ...JSON.parse(entry.value) };
      } catch {
        /* fall through to the defaults */
      }
    }
    return { ...DEFAULT_COMPANY };
  }

  /**
   * Sign `user` in: session + cookie + last sign-in + log line, in one commit. A session this browser held before
   * (another person signs in on the same computer) ends: its token is about to be replaced in the cookie. Its live
   * streams are closed quietly, so the other windows of the browser reconnect with the new session instead of being
   * told they were signed out.
   */
  function signIn(req, res, user, workspace, method, extraOps = []) {
    const { token, session, ops } = auth.newSession(user, workspace, method);
    const updated = { ...user, lastLoginAt: new Date(now()).toISOString() };
    const previousToken = parseCookies(req.headers.cookie)[COOKIE];
    const replaced = previousToken ? auth.endSessionOps(previousToken) : [];
    store.commit(
      [...extraOps, ...replaced, ...ops, ...auth.userOps(updated), ...auth.logOps({ type: 'login', user: actorOf(user), workspace, method, ip: clientIp(req) })],
      { meta: { kind: 'session' } },
    );
    if (replaced.length) {
      for (const stream of Array.from(streams)) {
        if (stream.token !== previousToken) continue;
        try {
          stream.res.end();
        } catch {
          /* already closed */
        }
        streams.delete(stream);
      }
    }
    const view = sessionView({ session, user: updated, expiresAt: session.createdAt + ABSOLUTE_MS });
    json(res, 200, view, { 'Set-Cookie': sessionCookie(req, token, Math.floor(ABSOLUTE_MS / 1000)) });
  }

  function loginFailed(req, res, result, workspace, identifier) {
    store.commit(auth.logOps({ type: 'login_failed', workspace, identifier: String(identifier ?? '').slice(0, 64), reason: result.error, ip: clientIp(req) }), {
      meta: { kind: 'session' },
    });
    const status = result.error === 'locked' ? 429 : result.error === 'invalid_request' ? 400 : result.error === 'invalid_credentials' ? 401 : 403;
    json(res, status, { error: result.error, ...(result.retryAfter ? { retryAfter: result.retryAfter } : {}) }, result.retryAfter ? { 'Retry-After': String(result.retryAfter) } : {});
  }

  /* ----------------------------------- kv ------------------------------------- */

  function assertKeys(keys, { cold = false } = {}) {
    if (!Array.isArray(keys) || keys.length > 10_000) throw new HttpError(400, 'invalid_keys');
    for (const key of keys) {
      if (!access.isClientKey(key)) throw new HttpError(400, 'invalid_key', { key: String(key).slice(0, 100) });
      if (!cold && key.startsWith(access.COLD_PREFIX)) throw new HttpError(400, 'cold_key', { key });
    }
  }

  function assertMayWrite(user, keys) {
    const forbidden = keys.filter((key) => !access.canWriteKey(user, key));
    if (forbidden.length) throw new HttpError(403, 'forbidden', { keys: forbidden });
  }

  /** Every warm entry and revision row, as `DeviceBackend.getAll` returns them. */
  function allEntries() {
    const entries = [];
    for (const key of store.keys()) {
      if (!access.isClientKey(key) || key.startsWith(access.COLD_PREFIX)) continue;
      const entry = store.get(key);
      if (entry.value !== null) entries.push([key, entry.value]);
      if (entry.rev !== null) entries.push([`${access.REVISION_PREFIX}${key.slice(access.KEY_PREFIX.length)}`, entry.rev]);
    }
    return entries;
  }

  /** Values of keys, revision rows included (`darwas:v1:rev:<name>`), as `DeviceBackend.getMany`. */
  function readMany(keys) {
    return keys.map((key) => {
      if (key.startsWith(access.REVISION_PREFIX)) {
        const owner = `${access.KEY_PREFIX}${key.slice(access.REVISION_PREFIX.length)}`;
        return store.get(owner)?.rev ?? null;
      }
      if (!access.isClientKey(key) || key.startsWith(access.COLD_PREFIX)) return null;
      return store.get(key)?.value ?? null;
    });
  }

  function validateWrites(writes) {
    if (!Array.isArray(writes) || writes.length > 10_000) throw new HttpError(400, 'invalid_writes');
    for (const write of writes) {
      if (!write || typeof write !== 'object') throw new HttpError(400, 'invalid_writes');
      if (!(typeof write.value === 'string' || write.value === null)) throw new HttpError(400, 'invalid_value', { key: write.key });
      if (!(typeof write.rev === 'string' || write.rev === null)) throw new HttpError(400, 'invalid_rev', { key: write.key });
      if (!(write.parent === undefined || write.parent === null || typeof write.parent === 'string')) throw new HttpError(400, 'invalid_parent', { key: write.key });
      if (typeof write.rev === 'string' && (write.rev.length > 80 || write.rev.includes(' '))) throw new HttpError(400, 'invalid_rev', { key: write.key });
      if (typeof write.parent === 'string' && (write.parent.length > 80 || write.parent.includes(' '))) throw new HttpError(400, 'invalid_parent', { key: write.key });
    }
    assertKeys(writes.map((write) => write.key));
  }

  /** Which browser (session) last wrote each key — in memory: tells a late write of that same browser from a conflict. */
  const lastWriterOf = new Map();
  /** Revisions refused in a conflict, per key (in memory, the latest 64): a write built on one of them lost too. */
  const refusedRevs = new Map();
  const refusedOf = (key, rev) => rev !== undefined && rev !== null && !!refusedRevs.get(key)?.has(rev);
  function rememberRefused(key, rev) {
    if (rev === null) return;
    let set = refusedRevs.get(key);
    if (!set) refusedRevs.set(key, (set = new Set()));
    set.add(rev);
    if (set.size > 64) set.delete(set.values().next().value);
  }

  /**
   * `DeviceBackend.writeMany` on the server: one request = one atomic commit. A write whose revision may not replace
   * the stored one (`mayReplace`) is left out and reported back as `[key, stored row]`:
   *  - when it is already there (the same revision: a request sent again), or this browser has itself written a later
   *    revision since (its requests overtook each other), the rest of the batch lands;
   *  - otherwise it was computed on data its computer had not seen — another computer wrote the key meanwhile — and
   *    NOTHING of the batch lands: every write is reported back with what is stored, and the computer takes back the
   *    whole action. A batch is one action (or the few a computer made in one moment); landing the rest of it would
   *    leave the action half-done on the server until that computer took it back, for every other computer to build
   *    on (a document kept while the sequence that numbered it was refused: its number issued twice). A write built
   *    on a refused one (the next action, made before this computer heard the answer) is refused the same way.
   */
  function writeMany(current, body, writer) {
    const writes = body.writes;
    validateWrites(writes);
    assertMayWrite(current.user, writes.map((write) => write.key));
    const session = current.session.id;
    const skipped = [];
    const ops = [];
    const seen = new Map();
    let conflict = false;
    for (const write of writes) {
      const stored = seen.has(write.key) ? seen.get(write.key) : (store.get(write.key)?.rev ?? null);
      if (write.rev !== null && (refusedOf(write.key, write.parent) || !mayReplace(stored, write.rev, write.parent))) {
        skipped.push([write.key, stored]);
        const row = stored === null ? null : parseRevisionRow(stored);
        const alreadyThere = row !== null && row.rev === write.rev;
        const overtaken = row !== null && (row.parent === write.rev || (lastWriterOf.get(write.key) === session && isNewerRevision(row.rev, write.rev)));
        if (refusedOf(write.key, write.parent) || !(alreadyThere || overtaken)) conflict = true;
        continue;
      }
      const op = { k: write.key, v: write.value };
      if (write.rev !== null) {
        op.r = formatRevisionRow(write.rev, write.parent);
        seen.set(write.key, op.r);
      }
      ops.push(op);
    }
    if (conflict) {
      for (const write of writes) rememberRefused(write.key, write.rev);
      return { seq: store.seq, skipped: writes.map((write) => [write.key, store.get(write.key)?.rev ?? null]) };
    }
    const commit = store.commit(ops, { meta: { kind: 'kv', writer, userId: current.user.id } });
    for (const op of ops) lastWriterOf.set(op.k, session);
    return { seq: commit ? commit.seq : store.seq, skipped };
  }

  /* --------------------------------- routes ----------------------------------- */

  const routes = [];
  const route = (method, pattern, handler, opts = {}) => routes.push({ method, pattern, handler, ...opts });

  route('GET', '/api/health', (req, res) => {
    json(res, 200, { app: APP_NAME, server: SERVER_VERSION, ok: true, demo, setupRequired: !auth.hasUsers(), generation: generation(), seq: store.seq, time: new Date(now()).toISOString(), ...(instance ? { instance } : {}) });
  });

  route('GET', '/api/company', (req, res) => json(res, 200, { company: company() }));

  route('GET', '/api/setup', (req, res) => json(res, 200, { required: !auth.hasUsers(), company: company() }));

  route('POST', '/api/setup', async (req, res, body) => {
    if (auth.hasUsers()) throw new HttpError(409, 'already_set_up');
    const owner = body.owner ?? {};
    const details = body.company ?? {};
    const next = { ...DEFAULT_COMPANY };
    for (const field of ['name_en', 'name_ar', 'cr', 'tin']) {
      if (details[field] === undefined) continue;
      const value = String(details[field]).trim();
      if (!value || value.length > 200) throw new HttpError(400, 'invalid_company', { field });
      next[field] = value;
    }
    const built = await auth.buildUser({ ...owner, role: 'super_admin', branchId: owner.branchId ?? HQ_BRANCH_ID });
    if (built.error) throw new HttpError(400, built.error);
    // A second request that raced this one: only the first owner is created.
    if (auth.hasUsers()) throw new HttpError(409, 'already_set_up');
    const ops = [
      { k: COMPANY_KEY, v: JSON.stringify(next) },
      ...auth.userOps(built.user),
      ...auth.logOps({ type: 'setup', user: actorOf(built.user), ip: clientIp(req) }),
    ];
    signIn(req, res, built.user, 'group', 'password', ops);
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('POST', '/api/auth/login', async (req, res, body) => {
    const result = await auth.login(body, clientIp(req));
    if (result.error) return loginFailed(req, res, result, body.workspace, body.identifier);
    signIn(req, res, result.user, result.workspace, 'password');
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('POST', '/api/auth/pin', async (req, res, body) => {
    const result = await auth.loginWithPin(body, clientIp(req));
    if (result.error) return loginFailed(req, res, result, body.workspace, 'PIN');
    signIn(req, res, result.user, result.workspace, 'pin');
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('POST', '/api/auth/logout', (req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    const current = currentSession(req);
    const ops = auth.endSessionOps(token);
    if (current) ops.push(...auth.logOps({ type: 'logout', user: actorOf(current.user), ip: clientIp(req) }));
    if (ops.length) store.commit(ops, { meta: { kind: 'session' } });
    for (const stream of Array.from(streams)) {
      if (stream.token === token) {
        send(stream, 'signed-out', '{}');
        stream.res.end();
        streams.delete(stream);
      }
    }
    json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('GET', '/api/auth/me', (req, res) => {
    const current = requireSession(req);
    json(res, 200, sessionView(current));
  });

  /** The owner moves to another department without signing out. */
  route('POST', '/api/auth/switch', (req, res, body) => {
    const current = requireSession(req);
    if (!access.WORKSPACES.includes(body.workspace) || !access.canAccessWorkspace(current.user, body.workspace)) throw new HttpError(403, 'forbidden');
    const session = { ...current.session, workspace: body.workspace };
    store.commit([{ k: `${SESSION_PREFIX}${session.id}`, v: JSON.stringify(session) }], { meta: { kind: 'session' } });
    json(res, 200, sessionView({ ...current, session }));
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('POST', '/api/auth/verify-manager-pin', async (req, res, body) => {
    const current = requireSession(req);
    const result = await auth.verifyManagerPin(body, clientIp(req));
    if (result.error) {
      if (result.error === 'locked') {
        store.commit(auth.logOps({ type: 'approval_pin_locked', workspace: body.workspace, user: actorOf(current.user), ip: clientIp(req) }), { meta: { kind: 'session' } });
      }
      const status = result.error === 'locked' ? 429 : result.error === 'invalid_request' ? 400 : 403;
      return json(res, status, { error: result.error, ...(result.retryAfter ? { retryAfter: result.retryAfter } : {}) });
    }
    json(res, 200, { approver: publicUser(result.user) });
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  /* users */

  route('GET', '/api/users', (req, res) => {
    requireSession(req);
    json(res, 200, { users: auth.users().map(publicUser) });
  });

  route('POST', '/api/users', async (req, res, body) => {
    const { user: admin } = requireOwner(req);
    const built = await auth.buildUser(body);
    if (built.error) throw new HttpError(built.error.startsWith('duplicate') ? 409 : 400, built.error);
    store.commit([...auth.userOps(built.user), ...auth.logOps({ type: 'user_created', by: actorOf(admin), user: actorOf(built.user), role: built.user.role })], {
      meta: { kind: 'users' },
    });
    json(res, 201, { user: publicUser(built.user) });
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  const userRoute = /^\/api\/users\/([A-Za-z0-9_-]{1,64})$/;
  const userAction = /^\/api\/users\/([A-Za-z0-9_-]{1,64})\/(active|password|pin)$/;

  function targetUser(id) {
    const user = auth.readUser(id);
    if (!user) throw new HttpError(404, 'not_found');
    return user;
  }

  const otherActiveOwners = (id) => auth.users().filter((u) => u.id !== id && u.active && u.role === 'super_admin').length;

  route('PATCH', userRoute, async (req, res, body, params) => {
    const { user: admin } = requireOwner(req);
    const current = targetUser(params[0]);
    const next = { ...current };
    if (body.name_ar !== undefined) next.name_ar = String(body.name_ar).trim();
    if (body.name_en !== undefined) next.name_en = String(body.name_en).trim();
    if (!next.name_ar || !next.name_en || next.name_ar.length > 120 || next.name_en.length > 120) throw new HttpError(400, 'invalid_name');
    if (body.email !== undefined) {
      const email = String(body.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'invalid_email');
      if (auth.users().some((u) => u.id !== current.id && u.email.toLowerCase() === email)) throw new HttpError(409, 'duplicate_email');
      next.email = email;
    }
    if (body.branchId !== undefined) next.branchId = String(body.branchId).slice(0, 64);
    if (body.phone !== undefined) {
      if (body.phone) next.phone = String(body.phone).slice(0, 32);
      else delete next.phone;
    }
    if (body.role !== undefined && body.role !== current.role) {
      if (!(body.role in access.ROLE_WORKSPACE)) throw new HttpError(400, 'invalid_role');
      if (current.id === admin.id) throw new HttpError(409, 'cannot_change_self');
      if (current.role === 'super_admin' && otherActiveOwners(current.id) === 0) throw new HttpError(409, 'last_super_admin');
      next.role = body.role;
      next.workspace = access.ROLE_WORKSPACE[body.role];
    }
    store.commit([...auth.userOps(next), ...auth.logOps({ type: 'user_updated', by: actorOf(admin), user: actorOf(next), role: next.role })], { meta: { kind: 'users' } });
    json(res, 200, { user: publicUser(next) });
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('POST', userAction, async (req, res, body, params) => {
    const { user: admin, token } = requireOwner(req);
    const current = targetUser(params[0]);
    const action = params[1];
    /** The fields this request changes; applied to the user as it is when the commit happens (hashing awaits). */
    const changes = {};
    let clearPin = false;
    const ops = [];
    if (action === 'active') {
      if (typeof body.active !== 'boolean') throw new HttpError(400, 'invalid_request');
      if (!body.active) {
        if (current.id === admin.id) throw new HttpError(409, 'cannot_change_self');
        if (current.role === 'super_admin' && otherActiveOwners(current.id) === 0) throw new HttpError(409, 'last_super_admin');
      }
      changes.active = body.active;
    } else if (action === 'password') {
      const weak = passwordProblem(body.password);
      if (weak) throw new HttpError(400, weak);
      changes.passwordHash = await hashPassword(body.password);
    } else if (body.pin === null || body.pin === '' || body.pin === undefined) {
      clearPin = true;
    } else {
      if (!validPin(body.pin)) throw new HttpError(400, 'invalid_pin');
      if (await auth.pinInUse(body.pin, current.id)) throw new HttpError(409, 'duplicate_pin');
      changes.pinHash = await hashPin(body.pin);
    }
    const next = { ...targetUser(current.id), ...changes };
    if (clearPin) delete next.pinHash;
    if (action === 'active' && !next.active) ops.push(...auth.endUserSessionsOps(current.id));
    if (action === 'password') {
      // Everyone signed in with the old password is signed out (the owner keeps this session).
      const own = tokenHash(token);
      ops.push(...auth.endUserSessionsOps(current.id).filter((op) => !op.k.endsWith(own)));
    }
    const type = action === 'active' ? (next.active ? 'user_activated' : 'user_deactivated') : action === 'password' ? 'password_reset' : next.pinHash ? 'pin_set' : 'pin_cleared';
    ops.push(...auth.logOps({ type, by: actorOf(admin), user: actorOf(next) }));
    store.commit([...auth.userOps(next), ...ops], { meta: { kind: 'users' } });
    json(res, 200, { user: publicUser(next) });
  }, { body: SMALL_BODY_LIMIT, csrf: true });


  route('GET', '/api/security-log', (req, res, _body, _params, url) => {
    requireOwner(req);
    const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit')) || 200));
    json(res, 200, { entries: auth.log(limit) });
  });

  /* kv */

  route('GET', '/api/kv', (req, res) => {
    requireSession(req);
    json(res, 200, { seq: store.seq, generation: generation(), entries: allEntries() });
  });

  route('GET', '/api/kv/seq', (req, res) => {
    requireSession(req);
    json(res, 200, { seq: store.seq, generation: generation() });
  });

  route('POST', '/api/kv/get', (req, res, body) => {
    requireSession(req);
    if (!Array.isArray(body.keys) || body.keys.length > 20_000 || body.keys.some((key) => typeof key !== 'string')) throw new HttpError(400, 'invalid_keys');
    json(res, 200, { seq: store.seq, values: readMany(body.keys) });
  }, { body: 4 * 1024 * 1024, csrf: true });

  route('POST', '/api/kv/write', (req, res, body) => {
    const current = requireSession(req);
    const writer = typeof req.headers[CLIENT_HEADER] === 'string' ? req.headers[CLIENT_HEADER].slice(0, 64) : null;
    json(res, 200, writeMany(current, body, writer));
  }, { body: KV_BODY_LIMIT, csrf: true });

  route('POST', '/api/kv/put', (req, res, body) => {
    const current = requireSession(req);
    const entries = Array.isArray(body.entries) ? body.entries : [];
    const removed = Array.isArray(body.delete) ? body.delete : [];
    if (entries.some((item) => !Array.isArray(item) || typeof item[1] !== 'string')) throw new HttpError(400, 'invalid_entries');
    const keys = [...entries.map((item) => item[0]), ...removed];
    assertKeys(keys);
    assertMayWrite(current.user, keys);
    const ops = [...entries.map(([k, v]) => ({ k, v })), ...removed.map((k) => ({ k, v: null }))];
    const commit = store.commit(ops, { meta: { kind: 'kv', writer: req.headers[CLIENT_HEADER] ?? null, userId: current.user.id } });
    json(res, 200, { seq: commit ? commit.seq : store.seq });
  }, { body: KV_BODY_LIMIT, csrf: true });

  route('POST', '/api/kv/delete', (req, res, body) => {
    const current = requireSession(req);
    assertKeys(body.keys);
    assertMayWrite(current.user, body.keys);
    const commit = store.commit(body.keys.map((k) => ({ k, v: null, r: null })), { meta: { kind: 'kv', writer: req.headers[CLIENT_HEADER] ?? null, userId: current.user.id } });
    json(res, 200, { seq: commit ? commit.seq : store.seq });
  }, { body: 4 * 1024 * 1024, csrf: true });

  route('POST', '/api/kv/clear', (req, res) => {
    const { user } = requireOwner(req);
    if (backups) backups.create('manual');
    const commit = store.commit(auth.logOps({ type: 'data_cleared', by: actorOf(user), ip: clientIp(req) }), { clear: true, meta: { kind: 'kv' } });
    json(res, 200, { seq: commit.seq });
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('GET', '/api/kv/cold', (req, res, _body, _params, url) => {
    requireSession(req);
    const key = url.searchParams.get('key');
    if (!access.isClientKey(key) || !key.startsWith(access.COLD_PREFIX)) throw new HttpError(400, 'invalid_key');
    json(res, 200, { value: store.get(key)?.value ?? null });
  });

  route('POST', '/api/kv/cold', (req, res, body) => {
    const current = requireSession(req);
    if (!access.isClientKey(body.key) || !body.key.startsWith(access.COLD_PREFIX) || typeof body.value !== 'string') throw new HttpError(400, 'invalid_key');
    assertMayWrite(current.user, [body.key]);
    const commit = store.commit([{ k: body.key, v: body.value }], { meta: { kind: 'kv', userId: current.user.id } });
    json(res, 200, { seq: commit.seq });
  }, { body: KV_BODY_LIMIT, csrf: true });

  route('GET', '/api/kv/cold-keys', (req, res, _body, _params, url) => {
    requireSession(req);
    const prefix = url.searchParams.get('prefix') ?? access.COLD_PREFIX;
    if (!prefix.startsWith(access.COLD_PREFIX)) throw new HttpError(400, 'invalid_prefix');
    json(res, 200, { keys: store.keys().filter((key) => key.startsWith(prefix)).sort() });
  });

  route('GET', '/api/kv/changes', (req, res, _body, _params, url) => {
    requireSession(req);
    const since = Number(url.searchParams.get('since'));
    if (!Number.isInteger(since) || since < 0) throw new HttpError(400, 'invalid_since');
    json(res, 200, changesSince(since));
  });

  function changesSince(since) {
    const { changed, removed, complete } = store.changedSince(since);
    const payload = changePayload([...changed, ...removed], store.seq, null);
    return { ...payload, generation: generation(), complete };
  }

  route('GET', '/api/events', (req, res, _body, _params, url) => {
    const current = requireSession(req);
    const clientId = typeof url.searchParams.get('client') === 'string' ? url.searchParams.get('client').slice(0, 64) : null;
    const given = req.headers['last-event-id'] ?? url.searchParams.get('since');
    const lastId = typeof given === 'string' && /^\d{1,15}$/.test(given) ? Number(given) : null;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    req.socket.setKeepAlive(true);
    req.socket.setNoDelay(true);
    const stream = { res, token: current.token, userId: current.user.id, clientId };
    res.write(`retry: 2000\n\n`);
    send(stream, 'hello', JSON.stringify({ seq: store.seq, generation: generation() }), store.seq);
    // Whatever this computer missed since it last heard from the server, before anything new.
    if (lastId !== null && lastId < store.seq) {
      const missed = changesSince(lastId);
      if (missed.keys.length) send(stream, 'changed', JSON.stringify(missed), store.seq);
    }
    streams.add(stream);
    req.on('close', () => streams.delete(stream));
  }, { stream: true });

  /* backups */

  route('GET', '/api/backups', (req, res) => {
    requireOwner(req);
    json(res, 200, {
      enabled: !!backups,
      dataDir: path.resolve(store.dir),
      backupDir: backups ? path.resolve(backups.dir) : null,
      latest: backups ? backups.latest() : null,
      lastError: backups ? backups.lastError : null,
      backups: backups ? backups.list() : [],
    });
  });

  route('POST', '/api/backups', (req, res) => {
    const { user } = requireOwner(req);
    if (!backups) throw new HttpError(409, 'backups_disabled');
    let backup;
    try {
      backup = backups.create('manual');
    } catch (error) {
      throw new HttpError(500, 'backup_failed', { message: error.message });
    }
    store.commit(auth.logOps({ type: 'backup', by: actorOf(user), name: backup.name }), { meta: { kind: 'session' } });
    json(res, 201, { backup });
  }, { body: SMALL_BODY_LIMIT, csrf: true });

  route('GET', /^\/api\/backups\/([A-Za-z0-9TZ:._-]{1,120})$/, (req, res, _body, params) => {
    requireOwner(req);
    const file = backups ? backups.fileOf(params[0]) : null;
    if (!file) throw new HttpError(404, 'not_found');
    const stat = fs.statSync(file);
    res.writeHead(200, {
      'Content-Type': 'application/gzip',
      'Content-Length': stat.size,
      'Content-Disposition': `attachment; filename="${params[0]}"`,
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  });

  /* ---------------------------------- static ---------------------------------- */

  let indexCache = null;
  function indexHtml() {
    const file = path.join(appDir, 'index.html');
    const stat = fs.statSync(file);
    if (!indexCache || indexCache.mtimeMs !== stat.mtimeMs) {
      const raw = fs.readFileSync(file, 'utf8');
      const marker = demo ? DEMO_SERVER_META : SERVER_META;
      const html = raw.includes('name="darwas-server"') ? raw : raw.replace(/<head>/i, `<head>\n    ${marker}`);
      indexCache = { mtimeMs: stat.mtimeMs, html, csp: contentSecurityPolicy(inlineScriptHashes(html)) };
    }
    return indexCache;
  }

  function serveStatic(req, res, pathname) {
    if (!appDir || !fs.existsSync(path.join(appDir, 'index.html'))) {
      json(res, 503, { error: 'app_not_built', message: 'The app is not built: run npm run build (or use the release folder).' });
      return;
    }
    const index = indexHtml();
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      throw new HttpError(400, 'bad_path');
    }
    if (decoded.includes('\0')) throw new HttpError(400, 'bad_path');
    const root = path.resolve(appDir);
    const file = path.resolve(root, `.${path.posix.normalize(`/${decoded}`)}`);
    const inside = file === root || file.startsWith(root + path.sep);
    let stat = null;
    if (inside && file !== root) {
      try {
        stat = fs.statSync(file);
      } catch {
        stat = null;
      }
    }
    if (stat && stat.isFile() && path.basename(file) !== 'index.html') {
      const immutable = decoded.startsWith('/assets/');
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': stat.size,
        'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(file).pipe(res);
      return;
    }
    // A missing file under /assets/ is a real 404 (an old tab asking for a chunk of an earlier build).
    if (decoded.startsWith('/assets/') || !inside) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Not found');
      return;
    }
    // Every other path is a route of the app.
    res.setHeader('Content-Security-Policy', index.csp);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Length': Buffer.byteLength(index.html) });
    res.end(req.method === 'HEAD' ? undefined : index.html);
  }

  /* --------------------------------- dispatch --------------------------------- */

  async function handle(req, res) {
    securityHeaders(res);
    const url = new URL(req.url ?? '/', 'http://local');
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed');
      serveStatic(req, res, pathname);
      return;
    }
    if (closing) throw new HttpError(503, 'shutting_down');
    // DNS rebinding: a page of another site can point its own name at this server; the browser then sends that name.
    if (!hostAllowed(req.headers.host)) throw new HttpError(403, 'host_not_allowed');
    let matched = null;
    let params = [];
    let pathMatched = false;
    for (const candidate of routes) {
      const found = typeof candidate.pattern === 'string' ? (candidate.pattern === pathname ? [] : null) : candidate.pattern.exec(pathname)?.slice(1) ?? null;
      if (!found) continue;
      pathMatched = true;
      if (candidate.method === req.method) {
        matched = candidate;
        params = found;
        break;
      }
    }
    if (!matched) throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'method_not_allowed' : 'not_found');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      // CSRF: a page of another site cannot send this header without a CORS preflight, which this server never grants.
      if (req.headers[CSRF_HEADER] !== CSRF_VALUE) throw new HttpError(403, 'csrf');
      const origin = req.headers.origin;
      if (typeof origin === 'string' && origin !== 'null') {
        let host = null;
        try {
          host = new URL(origin).host;
        } catch {
          host = null;
        }
        if (host !== req.headers.host) throw new HttpError(403, 'csrf');
      }
    }
    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readBody(req, matched.body ?? SMALL_BODY_LIMIT);
    if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_json');
    await matched.handler(req, res, body, params, url);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof HttpError) {
        json(res, error.status, { error: error.code, ...error.extra });
        return;
      }
      log(`Request failed: ${req.method} ${req.url}: ${error && error.stack ? error.stack : error}`);
      json(res, 500, { error: 'server_error' });
    });
  });
  server.requestTimeout = 120_000;
  server.headersTimeout = 30_000;
  server.keepAliveTimeout = 65_000;

  /** Stop: no new requests, live streams closed, a shutdown backup, the journal synced and closed. */
  async function close() {
    if (closing) return;
    closing = true;
    clearInterval(heartbeat);
    for (const stream of Array.from(streams)) {
      try {
        stream.res.end();
      } catch {
        /* already closed */
      }
    }
    streams.clear();
    await new Promise((resolve) => {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') server.closeIdleConnections?.();
      setTimeout(() => {
        server.closeAllConnections?.();
        resolve();
      }, 2000).unref();
    });
    if (backups) {
      try {
        backups.create('stop');
      } catch (error) {
        log(`Shutdown backup failed: ${error.message}`);
      }
    }
    store.close();
  }

  /**
   * The demo server's sign-in accounts, created on its first start (an empty `data-demo/`): the same people,
   * passwords and PINs the demo has always had. The sample data itself is filled in by the app, dated today, the
   * first time each department is opened. A production server never calls this.
   */
  async function ensureDemoAccounts() {
    if (!demo || auth.hasUsers()) return 0;
    const users = await buildDemoUsers(auth, now());
    if (auth.hasUsers()) return 0;
    store.commit([...users.flatMap((user) => auth.userOps(user)), ...auth.logOps({ type: 'demo_accounts', count: users.length })], { meta: { kind: 'users' } });
    return users.length;
  }

  return {
    server,
    store,
    auth,
    backups,
    generation,
    company,
    close,
    ensureDemoAccounts,
    listen(port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          resolve(server.address());
        });
      });
    },
  };
}

module.exports = { createApp, HttpError, DEFAULT_COMPANY, HQ_BRANCH_ID, SERVER_META, DEMO_SERVER_META, COOKIE, CSRF_HEADER, CSRF_VALUE, CLIENT_HEADER, inlineScriptHashes, parseCookies };
