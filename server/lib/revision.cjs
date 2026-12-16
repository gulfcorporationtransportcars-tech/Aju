'use strict';
/**
 * Revisions, exactly as the app writes them (`src/core/lib/handover.ts`): `<n>:<window>:<epoch ms>`.
 * A stored revision row is `<rev>` or `<rev> <parent>` (`-` for no parent), as in `deviceBackend.ts`.
 * `test/server/revision.test.ts` checks these functions against the app's own.
 */

const PATTERN = /^(\d{1,15}):([A-Za-z0-9_-]{1,40}):(\d{1,15})$/;

/** `{ n, window, at }`, or `null` for anything that is not a revision. */
function parseRevision(raw) {
  if (typeof raw !== 'string') return null;
  const match = PATTERN.exec(raw);
  if (!match) return null;
  return { n: Number(match[1]), window: match[2], at: Number(match[3]) };
}

/** Whether `candidate` is a later revision than `than` (no revision is older than any revision; ties by window id). */
function isNewerRevision(candidate, than) {
  const a = parseRevision(candidate);
  if (!a) return false;
  const b = parseRevision(than);
  if (!b) return true;
  if (a.n !== b.n) return a.n > b.n;
  return a.window > b.window;
}

/** Whether a value written on top of `from` was built on the value at `mine` (see `builtOn` in handover.ts). */
function builtOn(from, mine) {
  if (from === mine) return true;
  const a = parseRevision(from);
  const b = parseRevision(mine);
  return a !== null && b !== null && a.n > b.n;
}

/** Whether `rev` takes back the write `of` (`withdrawalOf` in handover.ts: same count, window id plus `-`). */
function isWithdrawalOf(rev, of) {
  const a = parseRevision(rev);
  const b = parseRevision(of);
  return a !== null && b !== null && a.n === b.n && a.window === `${b.window}-`;
}

function formatRevisionRow(rev, parent) {
  return parent === undefined ? rev : `${rev} ${parent === null ? '-' : parent}`;
}

/** `{ rev, parent }`; `parent` is `undefined` when the row does not say, `null` for none. */
function parseRevisionRow(row) {
  const space = row.indexOf(' ');
  if (space < 0) return { rev: row, parent: undefined };
  const parent = row.slice(space + 1);
  return { rev: row.slice(0, space), parent: parent === '-' ? null : parent };
}

/**
 * The server's write guard — the single commit point of every computer. A write of `rev` (written on top of
 * `parent`; `undefined`: its writer did not say) lands over the stored row only when
 *  - nothing with a revision is stored, or
 *  - it is a later revision AND its writer had seen what is stored: it was written on top of the stored revision
 *    (or on a later one another window of the same browser had not saved yet), or it takes back exactly the stored
 *    write. A writer that did not say what it built on is held to the order of revisions alone.
 * Everything else was computed on data its computer had not seen: it is left out, and that computer takes the stored
 * value and loses its action whole.
 */
function mayReplace(storedRow, rev, parent) {
  if (rev === null || rev === undefined) return true;
  if (storedRow === null || storedRow === undefined) return true;
  const stored = parseRevisionRow(storedRow).rev;
  if (!parseRevision(stored)) return true;
  if (!isNewerRevision(rev, stored)) return false;
  if (parent === undefined) return true;
  return builtOn(parent, stored) || isWithdrawalOf(rev, stored);
}

module.exports = { parseRevision, isNewerRevision, builtOn, isWithdrawalOf, formatRevisionRow, parseRevisionRow, mayReplace };
