'use strict';
/**
 * The server's data store: no database engine, only files.
 *
 *  - Everything is held in memory (a Map of key -> { value, rev, seq }).
 *  - Every committed batch is ONE line of JSON appended to `journal.jsonl` and fsync'd before the commit returns
 *    (and so before the HTTP answer): what was acknowledged survives a crash or a power cut.
 *  - The journal is folded into `snapshot.json` on start and whenever it grows past `compactBytes`: the snapshot is
 *    written to a temporary file, fsync'd, then renamed over the old one (atomic), and only then is the journal
 *    emptied. A crash at any point leaves either the old snapshot + the whole journal, or the new snapshot + a
 *    journal whose lines it already contains (skipped by sequence number).
 *  - A torn last journal line (the machine died while writing it, so it was never acknowledged) is ignored and cut
 *    off. A damaged line anywhere else stops the start-up with a clear message instead of guessing.
 *
 * One batch is atomic: it is one line, and it is applied to memory only after it is on disk.
 *
 * Entry fields: `value` (string, or null when only a revision is kept — a removed key), `rev` (the revision row
 * `<rev> <parent>`, or null), `seq` (the commit that last changed it).
 */
const fs = require('fs');
const path = require('path');

const SNAPSHOT = 'snapshot.json';
const JOURNAL = 'journal.jsonl';
const FORMAT = 1;

function fsyncDir(dir) {
  // Makes a rename durable on Linux/macOS. Windows cannot open a directory: NTFS journals the rename itself.
  let fd = null;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch {
    /* not supported here */
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* already closed */
      }
    }
  }
}

/** Write `text` to `file` atomically and durably: temp file, fsync, rename, fsync the folder. */
function writeFileDurable(file, text) {
  const temp = `${file}.tmp-${process.pid}`;
  try {
    const fd = fs.openSync(temp, 'w');
    try {
      const data = typeof text === 'string' ? Buffer.from(text, 'utf8') : text;
      let written = 0;
      while (written < data.length) written += fs.writeSync(fd, data, written, data.length - written);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    renameWithRetry(temp, file);
  } catch (error) {
    // Disk full, or the file is held: the old file stays as it was, and no half-written copy is left taking space.
    fs.rmSync(temp, { force: true });
    throw error;
  }
  fsyncDir(path.dirname(file));
}

/**
 * Rename, retried for a moment when Windows refuses because something holds the target open for an instant (an
 * antivirus or backup program reading the file just written).
 */
function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (attempt >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}

class StoreCorruptError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StoreCorruptError';
  }
}

class DataStore {
  /**
   * @param {string} dir the data folder
   * @param {{ compactBytes?: number, onCommit?: (commit) => void }} options
   */
  constructor(dir, options = {}) {
    this.dir = dir;
    this.compactBytes = options.compactBytes ?? 16 * 1024 * 1024;
    this.entries = new Map();
    this.seq = 0;
    this.fd = null;
    this.journalBytes = 0;
    this.listeners = new Set();
    this.lastCompactedAt = null;
    /** Lines found torn at the end of the journal when the store was opened (0 or 1). */
    this.tornLines = 0;
    /** Keys removed whole since the store was opened, with the commit that removed them. */
    this.removed = new Map();
    /** The sequence the store was opened at: changes before it are known only as "every key that exists". */
    this.openedSeq = 0;
  }

  get snapshotFile() {
    return path.join(this.dir, SNAPSHOT);
  }

  get journalFile() {
    return path.join(this.dir, JOURNAL);
  }

  /** Load the snapshot and replay the journal, then fold it all into a fresh snapshot. */
  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    for (const name of fs.readdirSync(this.dir)) {
      // Temporary files of a snapshot that was never renamed into place: the crash happened before it counted.
      if (name.startsWith(`${SNAPSHOT}.tmp-`)) fs.rmSync(path.join(this.dir, name), { force: true });
    }
    if (fs.existsSync(this.snapshotFile)) {
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(this.snapshotFile, 'utf8'));
      } catch (error) {
        throw new StoreCorruptError(`The snapshot ${this.snapshotFile} cannot be read (${error.message}). Restore a backup with restore-backup.cjs.`);
      }
      this.loadSnapshot(parsed);
    }
    this.replayJournal();
    this.compact();
    this.openedSeq = this.seq;
    this.removed.clear();
    return this;
  }

  loadSnapshot(parsed) {
    if (!parsed || parsed.format !== FORMAT || !Array.isArray(parsed.entries) || typeof parsed.seq !== 'number') {
      throw new StoreCorruptError(`The snapshot ${this.snapshotFile} is not a data file of this server.`);
    }
    this.entries.clear();
    for (const item of parsed.entries) {
      const [key, value, rev, seq] = item;
      this.entries.set(key, { value: value ?? null, rev: rev ?? null, seq: typeof seq === 'number' ? seq : parsed.seq });
    }
    this.seq = parsed.seq;
  }

  replayJournal() {
    if (!fs.existsSync(this.journalFile)) return;
    const buffer = fs.readFileSync(this.journalFile);
    let offset = 0;
    let goodEnd = 0;
    while (offset < buffer.length) {
      const newline = buffer.indexOf(0x0a, offset);
      const end = newline < 0 ? buffer.length : newline;
      const line = buffer.subarray(offset, end).toString('utf8');
      const isLast = newline < 0 || newline === buffer.length - 1;
      let record = null;
      try {
        record = line.trim() ? JSON.parse(line) : null;
      } catch {
        record = undefined;
      }
      if (record === undefined || (record !== null && (typeof record.s !== 'number' || !Array.isArray(record.o)))) {
        // A line without its newline, or a damaged last line: written while the machine died, never acknowledged.
        if (newline < 0 || isLast) {
          this.tornLines = 1;
          break;
        }
        throw new StoreCorruptError(
          `The journal ${this.journalFile} is damaged at byte ${offset}. Restore a backup with restore-backup.cjs.`,
        );
      }
      if (newline < 0) {
        // Complete JSON but no newline: the newline is written with the line, so this line is torn too.
        this.tornLines = 1;
        break;
      }
      if (record && record.s > this.seq) this.apply(record);
      offset = newline + 1;
      goodEnd = offset;
    }
    if (goodEnd < buffer.length) fs.truncateSync(this.journalFile, goodEnd);
  }

  /** Apply a journal record to memory. */
  apply(record) {
    if (record.c) {
      for (const key of Array.from(this.entries.keys())) {
        if (key.startsWith('sys:')) continue;
        this.entries.delete(key);
        this.removed.set(key, record.s);
      }
    }
    for (const op of record.o) {
      const { k: key } = op;
      const current = this.entries.get(key) ?? { value: null, rev: null, seq: record.s };
      const next = {
        value: 'v' in op ? op.v : current.value,
        rev: 'r' in op ? op.r : current.rev,
        seq: record.s,
      };
      if (next.value === null && next.rev === null) {
        this.entries.delete(key);
        this.removed.set(key, record.s);
      } else {
        this.entries.set(key, next);
        this.removed.delete(key);
      }
    }
    this.seq = record.s;
  }

  /** Everything, as the snapshot holds it. */
  serialize() {
    const entries = [];
    for (const [key, entry] of this.entries) entries.push([key, entry.value, entry.rev, entry.seq]);
    return JSON.stringify({ format: FORMAT, seq: this.seq, savedAt: new Date().toISOString(), entries });
  }

  /** Fold everything into the snapshot and start an empty journal. */
  compact() {
    this.closeJournal();
    writeFileDurable(this.snapshotFile, this.serialize());
    // The snapshot holds every line of the journal now (lines at or below its sequence are skipped on load).
    const fd = fs.openSync(this.journalFile, 'w');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fsyncDir(this.dir);
    this.fd = fs.openSync(this.journalFile, 'a');
    this.journalBytes = 0;
    this.lastCompactedAt = new Date().toISOString();
  }

  closeJournal() {
    if (this.fd !== null) {
      try {
        fs.fsyncSync(this.fd);
      } catch {
        /* nothing unsynced */
      }
      fs.closeSync(this.fd);
      this.fd = null;
    }
  }

  /**
   * Commit one batch: `ops` are `{ k, v?, r? }` (a field left out is left as it is; `v: null` removes the value,
   * `r: null` the revision; an entry with neither is removed). `clear: true` first removes every non-system key.
   * Returns the commit (`{ seq, ops, clear, meta }`), after it is on disk.
   */
  commit(ops, options = {}) {
    if (this.fd === null) throw new Error('The data store is closed');
    if (!ops.length && !options.clear) return null;
    const record = { s: this.seq + 1, t: Date.now(), o: ops };
    if (options.clear) record.c = 1;
    const line = Buffer.from(`${JSON.stringify(record)}\n`, 'utf8');
    try {
      let written = 0;
      while (written < line.length) written += fs.writeSync(this.fd, line, written, line.length - written);
      fs.fsyncSync(this.fd);
    } catch (error) {
      // The disk refused (full, or gone): nothing of this batch counts. Cut off whatever part of the line reached the
      // file, so the next commit does not glue its line onto a broken one (that would refuse the next start-up).
      try {
        fs.ftruncateSync(this.fd, this.journalBytes);
      } catch {
        /* the next start cuts a torn last line off */
      }
      throw error;
    }
    this.journalBytes += line.length;
    this.apply(record);
    const commit = { seq: record.s, ops, clear: !!options.clear, meta: options.meta ?? null };
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(commit);
      } catch (error) {
        console.error('A commit listener failed:', error);
      }
    }
    if (this.journalBytes >= this.compactBytes) {
      // The batch is already safe in the journal: a compaction that fails (disk full) only postpones the next one.
      try {
        this.compact();
      } catch (error) {
        console.error(`Compacting the journal failed, it goes on growing for now: ${error.message}`);
        if (this.fd === null) this.fd = fs.openSync(this.journalFile, 'a');
        this.journalBytes = fs.fstatSync(this.fd).size;
        this.compactBytes = this.journalBytes + Math.max(1024 * 1024, Math.floor(this.compactBytes / 4));
      }
    }
    return commit;
  }

  onCommit(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get(key) {
    return this.entries.get(key) ?? null;
  }

  keys() {
    return Array.from(this.entries.keys());
  }

  /**
   * What changed after commit `seq`: `changed` keys (they exist), `removed` keys (removed whole). `complete` is false
   * when `seq` is older than this process: then every existing key is listed and removals are not known.
   */
  changedSince(seq) {
    const complete = seq >= this.openedSeq;
    const changed = [];
    for (const [key, entry] of this.entries) if (!complete || entry.seq > seq) changed.push(key);
    const removed = [];
    if (complete) for (const [key, at] of this.removed) if (at > seq) removed.push(key);
    return { changed, removed, complete };
  }

  close() {
    this.closeJournal();
  }
}

module.exports = { DataStore, StoreCorruptError, writeFileDurable, SNAPSHOT, JOURNAL, FORMAT };
