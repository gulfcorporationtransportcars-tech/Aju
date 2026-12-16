// @vitest-environment node
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { load, removeTempDirs, tempDir } from './helpers';

const { DataStore, StoreCorruptError } = load('../lib/store.cjs');

afterEach(removeTempDirs);

const open = (dir: string, options = {}) => new DataStore(dir, options).open();

describe('the data store: journal and snapshot', () => {
  it('keeps every committed batch across a restart, and a batch is one journal line', () => {
    const dir = tempDir();
    const store = open(dir);
    store.commit([{ k: 'darwas:v1:ledger', v: '{"a":1}', r: '1:w:1 -' }, { k: 'darwas:v1:audit', v: '[]' }]);
    store.commit([{ k: 'darwas:v1:ledger', v: '{"a":2}', r: '2:w:2 1:w:1' }]);
    const lines = readFileSync(path.join(dir, 'journal.jsonl'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!).o).toHaveLength(2);
    store.close();
    const again = open(dir);
    expect(again.get('darwas:v1:ledger')).toMatchObject({ value: '{"a":2}', rev: '2:w:2 1:w:1' });
    expect(again.get('darwas:v1:audit')).toMatchObject({ value: '[]', rev: null });
    expect(again.seq).toBe(2);
    again.close();
  });

  it('ignores a torn last journal line (never acknowledged) and cuts it off', () => {
    const dir = tempDir();
    const store = open(dir);
    store.commit([{ k: 'darwas:v1:a', v: 'one' }]);
    store.close();
    // The machine died in the middle of writing the next line.
    const torn = JSON.stringify({ s: 2, t: 0, o: [{ k: 'darwas:v1:a', v: 'two' }] }).slice(0, 25);
    appendFileSync(path.join(dir, 'journal.jsonl'), torn);
    const again = open(dir);
    expect(again.tornLines).toBe(1);
    expect(again.get('darwas:v1:a')?.value).toBe('one');
    expect(again.seq).toBe(1);
    // The store goes on from the acknowledged state.
    again.commit([{ k: 'darwas:v1:a', v: 'three' }]);
    again.close();
    expect(open(dir).get('darwas:v1:a')?.value).toBe('three');
  });

  it('treats a complete line without its newline as torn too', () => {
    const dir = tempDir();
    open(dir).close();
    writeFileSync(path.join(dir, 'journal.jsonl'), JSON.stringify({ s: 1, t: 0, o: [{ k: 'darwas:v1:a', v: 'x' }] }));
    const store = open(dir);
    expect(store.get('darwas:v1:a')).toBeNull();
    store.close();
  });

  it('refuses to start on a damaged line in the middle of the journal instead of guessing', () => {
    const dir = tempDir();
    open(dir).close();
    const good = JSON.stringify({ s: 2, t: 0, o: [{ k: 'darwas:v1:a', v: 'x' }] });
    writeFileSync(path.join(dir, 'journal.jsonl'), `{"s":1,"t":0,"o":[{"k":"dar\n${good}\n`);
    expect(() => open(dir)).toThrow(StoreCorruptError);
  });

  it('survives a crash between the new snapshot and the emptied journal: no line is applied twice', () => {
    const dir = tempDir();
    const store = open(dir);
    store.commit([{ k: 'darwas:v1:list', v: '1' }]);
    store.commit([{ k: 'darwas:v1:list', v: '2' }]);
    const journal = readFileSync(path.join(dir, 'journal.jsonl'), 'utf8');
    store.compact();
    store.close();
    // The snapshot (seq 2) is in place but the old journal lines are still there.
    writeFileSync(path.join(dir, 'journal.jsonl'), `${journal}${JSON.stringify({ s: 3, t: 0, o: [{ k: 'darwas:v1:list', v: '3' }] })}\n`);
    const again = open(dir);
    expect(again.seq).toBe(3);
    expect(again.get('darwas:v1:list')?.value).toBe('3');
    again.close();
  });

  it('leaves no temporary snapshot behind and ignores one left by a crash', () => {
    const dir = tempDir();
    open(dir).close();
    writeFileSync(path.join(dir, 'snapshot.json.tmp-999'), '{"half');
    const store = open(dir);
    expect(existsSync(path.join(dir, 'snapshot.json.tmp-999'))).toBe(false);
    store.close();
  });

  it('compacts the journal into the snapshot once it grows past the limit', () => {
    const dir = tempDir();
    const store = open(dir, { compactBytes: 2000 });
    for (let i = 0; i < 40; i++) store.commit([{ k: 'darwas:v1:big', v: 'x'.repeat(100) + i }]);
    expect(statSync(path.join(dir, 'journal.jsonl')).size).toBeLessThan(2000);
    store.close();
    const again = open(dir);
    expect(again.get('darwas:v1:big')?.value).toBe(`${'x'.repeat(100)}39`);
    expect(again.seq).toBe(40);
    again.close();
  });

  it('leaves no half line behind when the disk refuses a write, so the next commit and the next start are clean', () => {
    const dir = tempDir();
    const store = open(dir);
    store.commit([{ k: 'darwas:v1:a', v: 'one' }]);
    // The disk fills up in the middle of the next line: part of it reaches the file, then the write fails.
    const real = fs.writeSync;
    const fill = (fd: number, buffer: NodeJS.ArrayBufferView, offset?: number | null): number => {
      real(fd, buffer, offset ?? 0, 10);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    };
    const spy = vi.spyOn(fs, 'writeSync').mockImplementationOnce(fill as unknown as typeof fs.writeSync);
    expect(() => store.commit([{ k: 'darwas:v1:a', v: 'two' }])).toThrow(/ENOSPC/);
    spy.mockRestore();
    expect(store.get('darwas:v1:a')?.value).toBe('one');
    expect(store.seq).toBe(1);
    // Space again: the next batch is acknowledged and must survive the restart.
    store.commit([{ k: 'darwas:v1:a', v: 'three' }]);
    store.close();
    const again = open(dir);
    expect(again.tornLines).toBe(0);
    expect(again.get('darwas:v1:a')?.value).toBe('three');
    expect(again.seq).toBe(2);
    again.close();
  });

  it('keeps taking writes when a compaction fails (the batch is already in the journal), and loses none of them', () => {
    const dir = tempDir();
    const store = open(dir, { compactBytes: 500 });
    const spy = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (let i = 0; i < 10; i++) store.commit([{ k: 'darwas:v1:big', v: 'x'.repeat(100) + i }]);
    expect(errors).toHaveBeenCalled();
    spy.mockRestore();
    errors.mockRestore();
    // No half-written snapshot copy is left taking space.
    expect(fs.readdirSync(dir).filter((name) => name.includes('.tmp-'))).toEqual([]);
    store.commit([{ k: 'darwas:v1:big', v: 'last' }]);
    store.close();
    const again = open(dir);
    expect(again.get('darwas:v1:big')?.value).toBe('last');
    expect(again.seq).toBe(11);
    again.close();
  });

  it('removes an entry with neither value nor revision, keeps a tombstone revision, and reports what changed since', () => {
    const dir = tempDir();
    const store = open(dir);
    store.commit([{ k: 'darwas:v1:a', v: 'x', r: '1:w:1' }]);
    const since = store.seq;
    store.commit([{ k: 'darwas:v1:a', v: null }, { k: 'darwas:v1:b', v: 'y' }]);
    store.commit([{ k: 'darwas:v1:b', v: null, r: null }]);
    expect(store.get('darwas:v1:a')).toMatchObject({ value: null, rev: '1:w:1' });
    expect(store.get('darwas:v1:b')).toBeNull();
    expect(store.changedSince(since)).toEqual({ changed: ['darwas:v1:a'], removed: ['darwas:v1:b'], complete: true });
    store.close();
  });
});
