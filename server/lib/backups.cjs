'use strict';
/**
 * Automatic backups: gzip'd copies of the whole data store in `<data>/backups/`.
 *
 *  - `start-<time>.json.gz` when the server starts, `stop-<time>.json.gz` when it shuts down (the last 10 of the two
 *    kinds together are kept);
 *  - `daily-<date>.json.gz` at the first write after midnight, Oman time (the last 30 are kept);
 *  - `manual-<time>.json.gz` from "Back up now" in the Group portal (the last 10 are kept).
 *
 * A backup is the snapshot format of `store.cjs`, so restoring one is putting it back as `snapshot.json`
 * (`restore-backup.cjs`).
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { writeFileDurable } = require('./store.cjs');

const KEEP = { daily: 30, startstop: 10, manual: 10 };
const NAME = /^(daily|start|stop|manual|before-restore)-([0-9TZ:.-]+)\.json\.gz$/;
const OMAN_OFFSET_MS = 4 * 60 * 60 * 1000;

/** `YYYY-MM-DD` in Oman (UTC+4, no daylight saving). */
const omanDate = (ms) => new Date(ms + OMAN_OFFSET_MS).toISOString().slice(0, 10);
/** A file-name-safe UTC time stamp. */
const stamp = (ms) => new Date(ms).toISOString().replace(/[:.]/g, '-');

function listBackups(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const list = [];
  for (const name of names) {
    const match = NAME.exec(name);
    if (!match) continue;
    let stat;
    try {
      stat = fs.statSync(path.join(dir, name));
    } catch {
      continue;
    }
    list.push({ name, kind: match[1], size: stat.size, createdAt: stat.mtime.toISOString(), mtimeMs: stat.mtimeMs });
  }
  // Newest first; the name breaks ties (two backups in the same millisecond of file time).
  return list.sort((a, b) => b.mtimeMs - a.mtimeMs || b.name.localeCompare(a.name));
}

class Backups {
  /**
   * @param {import('./store.cjs').DataStore} store
   * @param {{ dir?: string, now?: () => number, keep?: Partial<typeof KEEP> }} options
   */
  constructor(store, options = {}) {
    this.store = store;
    this.dir = options.dir ?? path.join(store.dir, 'backups');
    this.now = options.now ?? (() => Date.now());
    this.keep = { ...KEEP, ...(options.keep ?? {}) };
    fs.mkdirSync(this.dir, { recursive: true });
    const daily = listBackups(this.dir).find((item) => item.kind === 'daily');
    this.lastDailyDate = daily ? daily.name.slice('daily-'.length, 'daily-'.length + 10) : null;
    this.lastError = null;
  }

  /** Write a backup of what the store holds now. Returns its entry; throws when the disk refuses. */
  create(kind) {
    const at = this.now();
    const name = kind === 'daily' ? `daily-${omanDate(at)}.json.gz` : `${kind}-${stamp(at)}.json.gz`;
    const file = path.join(this.dir, name);
    const data = zlib.gzipSync(Buffer.from(this.store.serialize(), 'utf8'), { level: 6 });
    try {
      writeFileDurable(file, data);
      this.lastError = null;
    } catch (error) {
      this.lastError = `${error.message}`;
      throw error;
    }
    if (kind === 'daily') this.lastDailyDate = omanDate(at);
    this.rotate();
    return listBackups(this.dir).find((item) => item.name === name) ?? { name, kind, size: data.length, createdAt: new Date(at).toISOString() };
  }

  /** Called after every commit: the first write of an Oman day makes that day's backup. */
  afterCommit() {
    const today = omanDate(this.now());
    if (this.lastDailyDate === today) return null;
    try {
      return this.create('daily');
    } catch (error) {
      console.error(`Daily backup failed: ${error.message}`);
      return null;
    }
  }

  rotate() {
    const all = listBackups(this.dir);
    const drop = [
      ...all.filter((item) => item.kind === 'daily').slice(this.keep.daily),
      ...all.filter((item) => item.kind === 'start' || item.kind === 'stop').slice(this.keep.startstop),
      ...all.filter((item) => item.kind === 'manual').slice(this.keep.manual),
    ];
    for (const item of drop) fs.rmSync(path.join(this.dir, item.name), { force: true });
  }

  list() {
    return listBackups(this.dir);
  }

  latest() {
    return this.list()[0] ?? null;
  }

  /** Absolute path of a backup by file name, or `null` (unknown name, or not a plain file name). */
  fileOf(name) {
    if (typeof name !== 'string' || !NAME.test(name) || path.basename(name) !== name) return null;
    const file = path.join(this.dir, name);
    return fs.existsSync(file) ? file : null;
  }
}

module.exports = { Backups, listBackups, omanDate, KEEP };
