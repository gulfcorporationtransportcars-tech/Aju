#!/usr/bin/env node
'use strict';
/**
 * Put a backup back as the server's data. The server must be stopped.
 *
 *   node restore-backup.cjs                 list the backups and choose one
 *   node restore-backup.cjs <number|name>   restore that backup (asks to confirm)
 *   node restore-backup.cjs <name> --yes    restore without asking
 *   --data <folder> / DATA_DIR              the data folder (default: data/ next to this file; --demo: data-demo/)
 *
 * Before anything is replaced, the current data (snapshot and journal) is copied to
 * `<data>/before-restore-<time>/`, so a restore can itself be undone by copying those two files back.
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const zlib = require('zlib');
const { listBackups } = require('./lib/backups.cjs');
const { writeFileDurable, SNAPSHOT, JOURNAL, FORMAT } = require('./lib/store.cjs');
const { parseArgs, serverHolding } = require('./server.cjs');

function ask(question) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

const size = (bytes) => (bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Restore backup `name` into `dataDir`. Returns the folder the previous data was copied to.
 * Throws when the backup is unreadable (nothing is changed then).
 */
function restore(dataDir, name) {
  const backupDir = path.join(dataDir, 'backups');
  const file = path.join(backupDir, path.basename(name));
  const text = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  const parsed = JSON.parse(text);
  if (!parsed || parsed.format !== FORMAT || !Array.isArray(parsed.entries)) throw new Error(`${name} is not a backup of this server`);
  const keep = path.join(dataDir, `before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(keep, { recursive: true });
  for (const part of [SNAPSHOT, JOURNAL]) {
    const source = path.join(dataDir, part);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(keep, part));
  }
  // A new generation: computers that still hold the replaced data reload when they reconnect. Sign-ins of the time
  // of the backup are not brought back (someone signed out since, or had the password changed): everyone signs in.
  const generation = require('crypto').randomBytes(8).toString('hex');
  parsed.entries = parsed.entries.filter((entry) => entry[0] !== 'sys:generation' && !String(entry[0]).startsWith('sys:session:'));
  parsed.entries.push(['sys:generation', generation, null, parsed.seq]);
  // The journal belongs to the data that is replaced (it is in the copy above). It goes first: were it still there
  // beside the restored snapshot, its later lines would be played on top of the backup at the next start.
  fs.rmSync(path.join(dataDir, JOURNAL), { force: true });
  writeFileDurable(path.join(dataDir, SNAPSHOT), JSON.stringify(parsed));
  return keep;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const demo = args.flags.has('demo');
  const dataDir = path.resolve(args.values.data ?? process.env.DATA_DIR ?? path.join(__dirname, demo ? 'data-demo' : 'data'));
  const holder = await serverHolding(dataDir);
  if (holder) {
    console.error(`The server is running (process ${holder.pid}). Close its window first, then run this again.`);
    process.exit(1);
  }
  const backups = listBackups(path.join(dataDir, 'backups'));
  if (!backups.length) {
    console.log(`No backups in ${path.join(dataDir, 'backups')}.`);
    return;
  }
  let choice = process.argv.slice(2).find((arg) => !arg.startsWith('--') && arg !== args.values.data);
  if (!choice) {
    console.log(`Backups of ${dataDir} (newest first):`);
    backups.forEach((item, i) => console.log(`  ${String(i + 1).padStart(2)}. ${item.createdAt.replace('T', ' ').slice(0, 19)} UTC  ${item.kind.padEnd(7)} ${size(item.size).padStart(8)}  ${item.name}`));
    choice = await ask('Number of the backup to restore (Enter to cancel): ');
    if (!choice) return;
  }
  const picked = /^\d+$/.test(choice) ? backups[Number(choice) - 1] : backups.find((item) => item.name === choice);
  if (!picked) {
    console.error(`No backup ${choice}.`);
    process.exit(1);
  }
  if (!args.flags.has('yes')) {
    const answer = await ask(`Replace the current data with ${picked.name}? Type YES to continue: `);
    if (answer !== 'YES') {
      console.log('Nothing changed.');
      return;
    }
  }
  const keep = restore(dataDir, picked.name);
  console.log(`Restored ${picked.name}. The data it replaced is kept in ${keep}.`);
  console.log('Start the server again. Computers that were open must reload the page.');
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`Restore failed, nothing changed: ${error.message}`);
    process.exit(1);
  });
}

module.exports = { restore };
