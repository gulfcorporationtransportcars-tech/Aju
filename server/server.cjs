#!/usr/bin/env node
'use strict';
/**
 * Modern Mastiff ERP — the office server. Needs Node.js 18 or later and nothing else.
 *
 *   node server.cjs                      serve the app on port 8080 to every computer of the office network
 *   node server.cjs --demo               the demo, on port 8081 with its own data folder (data-demo/)
 *   node server.cjs --create-owner       add an owner (super-admin) account — first start, or recovery
 *   node server.cjs --reset-password ID  set a new password for an account (recovery)
 *   node server.cjs --help
 *
 * Settings (environment or flags): PORT / --port (8080), HOST / --host (all interfaces), DATA_DIR / --data
 * (data/ next to this file; data-demo/ with --demo), APP_DIR / --app (app/ next to this file, else ../dist),
 * --no-open (do not open the browser).
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { exec } = require('child_process');
const { createApp } = require('./lib/app.cjs');
const { DataStore } = require('./lib/store.cjs');
const { Auth, passwordProblem, hashPassword, publicUser } = require('./lib/auth.cjs');

const LOCK_FILE = 'server.lock';

function parseArgs(argv) {
  const args = { flags: new Set(), values: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    if (eq > 0) args.values[name] = arg.slice(eq + 1);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') && VALUED.has(name)) args.values[name] = argv[++i];
    else args.flags.add(name);
  }
  return args;
}

const VALUED = new Set(['port', 'host', 'data', 'app', 'employee-id', 'email', 'name-en', 'name-ar', 'password', 'pin', 'reset-password']);

function settings(args) {
  const demo = args.flags.has('demo');
  const here = __dirname;
  const appCandidates = [args.values.app, process.env.APP_DIR, path.join(here, 'app'), path.join(here, '..', 'dist')].filter(Boolean);
  const appDir = appCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? appCandidates[0];
  return {
    demo,
    // The demo has a port of its own, so it can run beside the real server for training.
    port: Number(args.values.port ?? process.env.PORT ?? (demo ? 8081 : 8080)),
    host: args.values.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir: path.resolve(args.values.data ?? process.env.DATA_DIR ?? path.join(here, demo ? 'data-demo' : 'data')),
    appDir: path.resolve(appDir),
    open: !args.flags.has('no-open') && !process.env.NO_OPEN,
  };
}

/* ------------------------------ single process ----------------------------- */

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** The process the lock file of a data folder names, if that process number is running at all; or `null`. */
function lockHolder(dataDir) {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(dataDir, LOCK_FILE), 'utf8'));
    return lock && Number.isInteger(lock.pid) && lock.pid !== process.pid && isAlive(lock.pid) ? lock : null;
  } catch {
    return null;
  }
}

/** How long a server may take from writing its lock to answering on its port. */
const LOCK_STARTUP_MS = 60_000;

/**
 * The server using a data folder, or `null`. The process number in the lock file alone is not proof: after a power
 * cut or a crash the lock stays behind, and once the computer has restarted the same number can belong to any other
 * program (Windows reuses them quickly). A lock older than a start-up counts only when the server it names still
 * answers on its port as that same run (`instance`).
 */
async function serverHolding(dataDir) {
  const holder = lockHolder(dataDir);
  if (!holder || typeof holder.instance !== 'string') return holder;
  const started = Date.parse(holder.startedAt);
  if (!Number.isFinite(started) || Date.now() - started < LOCK_STARTUP_MS) return holder;
  const host = !holder.host || holder.host === '0.0.0.0' || holder.host === '::' ? '127.0.0.1' : holder.host;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const response = await fetch(`http://${host.includes(':') ? `[${host}]` : host}:${holder.port}/api/health`, { signal: controller.signal });
    clearTimeout(timer);
    const health = await response.json();
    return health && health.instance === holder.instance ? holder : null;
  } catch {
    return null;
  }
}

async function takeLock(dataDir, port, host, instance) {
  const holder = await serverHolding(dataDir);
  if (holder) {
    console.error(`Another server (process ${holder.pid}) is already using ${dataDir}. Stop it first.`);
    process.exit(1);
  }
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, LOCK_FILE), JSON.stringify({ pid: process.pid, port, host, instance, startedAt: new Date().toISOString() }));
}

function releaseLock(dataDir) {
  try {
    const lock = JSON.parse(fs.readFileSync(path.join(dataDir, LOCK_FILE), 'utf8'));
    if (lock.pid === process.pid) fs.rmSync(path.join(dataDir, LOCK_FILE), { force: true });
  } catch {
    /* no lock */
  }
}

/* ---------------------------------- prompts --------------------------------- */

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (text) => {
        if (text.includes(question)) process.stdout.write(text);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function value(args, name, question, options) {
  if (args.values[name] !== undefined) return String(args.values[name]);
  if (!process.stdin.isTTY) throw new Error(`--${name} is required when not run in a terminal`);
  return ask(question, options);
}

/** Open the data folder directly (the server must be stopped) for an account task. */
async function openOffline(config) {
  if (await serverHolding(config.dataDir)) {
    console.error(`The server is running on ${config.dataDir}. Stop it first (close its window), then run this again.`);
    process.exit(1);
  }
  const store = new DataStore(config.dataDir).open();
  return { store, auth: new Auth(store) };
}

async function createOwner(args, config) {
  const { store, auth } = await openOffline(config);
  try {
    console.log(`Create an owner (super-admin) account in ${config.dataDir}`);
    const input = {
      employeeId: await value(args, 'employee-id', 'Employee ID (e.g. DH-0001): '),
      email: await value(args, 'email', 'Email: '),
      name_en: await value(args, 'name-en', 'Name in English: '),
      name_ar: await value(args, 'name-ar', 'Name in Arabic: '),
      password: await value(args, 'password', 'Password (8+ characters, a letter and a digit): ', { hidden: true }),
      role: 'super_admin',
      branchId: 'HQ-SUR',
    };
    const pin = args.values.pin;
    if (pin) input.pin = pin;
    const built = await auth.buildUser(input);
    if (built.error) {
      console.error(`Not created: ${built.error.replace(/_/g, ' ')}.`);
      process.exitCode = 1;
      return;
    }
    store.commit([...auth.userOps(built.user), ...auth.logOps({ type: 'user_created', by: { id: 'console' }, user: { id: built.user.id, employeeId: built.user.employeeId } })]);
    console.log(`Owner ${built.user.employeeId} created.`);
    return publicUser(built.user);
  } finally {
    store.close();
  }
}

async function resetPassword(args, config) {
  const { store, auth } = await openOffline(config);
  try {
    const user = auth.findByIdentifier(args.values['reset-password']);
    if (!user) {
      console.error(`No account ${args.values['reset-password']}.`);
      process.exitCode = 1;
      return;
    }
    const password = await value(args, 'password', `New password for ${user.employeeId}: `, { hidden: true });
    const weak = passwordProblem(password);
    if (weak) {
      console.error('Not changed: the password needs 8 or more characters, with a letter and a digit.');
      process.exitCode = 1;
      return;
    }
    const next = { ...user, passwordHash: await hashPassword(password), active: true };
    store.commit([...auth.userOps(next), ...auth.endUserSessionsOps(user.id), ...auth.logOps({ type: 'password_reset', by: { id: 'console' }, user: { id: user.id, employeeId: user.employeeId } })]);
    console.log(`Password for ${user.employeeId} changed (the account is active).`);
  } finally {
    store.close();
  }
}

/* ----------------------------------- serve ---------------------------------- */

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' || item.family === 4) {
        if (!item.internal) out.push(item.address);
      }
    }
  }
  return out;
}

async function serve(config) {
  const instance = crypto.randomBytes(12).toString('hex');
  await takeLock(config.dataDir, config.port, config.host, instance);
  let app;
  try {
    app = createApp({ dataDir: config.dataDir, appDir: config.appDir, demo: config.demo, instance });
  } catch (error) {
    releaseLock(config.dataDir);
    console.error(`The server could not open its data: ${error.message}`);
    process.exit(1);
  }
  if (config.demo) {
    const created = await app.ensureDemoAccounts();
    if (created) console.log(`Demo: created the ${created} demo sign-in accounts (the sample data fills in as each department is opened).`);
  }
  try {
    await app.listen(config.port, config.host);
  } catch (error) {
    await app.close();
    releaseLock(config.dataDir);
    console.error(error.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Close the other program or start with --port.` : `Could not start: ${error.message}`);
    process.exit(1);
  }
  const local = `http://localhost:${config.port}`;
  console.log(`Modern Mastiff ERP${config.demo ? ' (DEMO)' : ''} is running. Keep this window open while people work.`);
  console.log(`  On this computer:      ${local}`);
  for (const address of lanAddresses()) console.log(`  From other computers:  http://${address}:${config.port}`);
  console.log(`  Data folder:           ${config.dataDir}`);
  if (!app.auth.hasUsers()) console.log('  First start: open the address above to set up the company and the owner account.');

  let stopping = false;
  const stop = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`Stopping (${signal}): saving and backing up...`);
    try {
      await app.close();
    } finally {
      releaseLock(config.dataDir);
      console.log('Stopped. Your data is saved.');
      process.exit(0);
    }
  };
  // SIGHUP: the console window is being closed (Windows gives a few seconds); SIGBREAK: Ctrl+Break on Windows.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    try {
      process.on(signal, () => void stop(signal));
    } catch {
      /* signal not supported here */
    }
  }
  process.on('uncaughtException', (error) => {
    console.error('Unexpected error:', error);
    void stop('error');
  });

  if (config.open) {
    const command = process.platform === 'win32' ? `start "" ${local}` : process.platform === 'darwin' ? `open ${local}` : `xdg-open ${local}`;
    exec(command, () => {});
  }
  return app;
}

function help() {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(3, 15).map((line) => line.replace(/^ \*\/?\s?/, '')).join('\n'));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = settings(args);
  if (args.flags.has('help')) return help();
  if (args.flags.has('create-owner')) return createOwner(args, config);
  if (args.values['reset-password']) return resetPassword(args, config);
  await serve(config);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}

module.exports = { parseArgs, settings, lockHolder, serverHolding };
