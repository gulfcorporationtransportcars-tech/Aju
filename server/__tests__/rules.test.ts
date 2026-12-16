// @vitest-environment node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ROLES } from '../../src/core/auth/roles';
import { DEMO_ACCOUNTS } from '../../src/core/auth/seed';
import { builtOn as appBuiltOn, isNewerRevision as appIsNewer, withdrawalOf } from '../../src/core/lib/handover';
import { COMPANY, HQ_BRANCH_ID } from '../../src/core/company';
import { WORKSPACES as APP_WORKSPACES } from '../../src/core/sectors';
import { load, removeTempDirs, tempDir } from './helpers';

const revision = load('../lib/revision.cjs');
const access = load('../lib/access.cjs');
const { Backups, listBackups } = load('../lib/backups.cjs');
const { DataStore } = load('../lib/store.cjs');
const demo = load('../lib/demo.cjs');

afterEach(removeTempDirs);

describe('revisions: the server orders them exactly as the app does', () => {
  it('agrees with the app on every pair of a sample', () => {
    const windows = ['a', 'b', 'aa', 'b-', 'Z9', 'x_1'];
    const revs = [null, 'junk'];
    for (let n = 0; n < 4; n++) for (const w of windows) revs.push(`${n}:${w}:${1000 + n}`);
    for (const a of revs) {
      for (const b of revs) {
        expect(revision.isNewerRevision(a, b)).toBe(appIsNewer(a, b));
        if (a !== null && b !== null && a !== 'junk' && b !== 'junk') expect(revision.builtOn(a, b)).toBe(appBuiltOn(a, b));
      }
    }
  });

  it('takes a write only from a writer that had seen what is stored', () => {
    const stored = '5:A:100 4:B:90';
    // On top of the stored revision: lands.
    expect(revision.mayReplace(stored, '6:C:120', '5:A:100')).toBe(true);
    // Same count from another computer that never saw it (even a "greater" window id): left out.
    expect(revision.mayReplace(stored, '5:Z:130', '4:B:90')).toBe(false);
    // A higher count computed on older data: left out.
    expect(revision.mayReplace(stored, '7:Z:130', '4:B:90')).toBe(false);
    // Not later at all: left out.
    expect(revision.mayReplace(stored, '4:Z:130', '3:B:80')).toBe(false);
    // Built on a later revision another window of the same browser has not saved yet: lands.
    expect(revision.mayReplace(stored, '7:C:140', '6:D:135')).toBe(true);
    // The withdrawal of exactly the stored write: lands.
    expect(revision.mayReplace(stored, withdrawalOf('5:A:100', 150)!, '4:B:90')).toBe(true);
    // Nothing stored, or a writer that does not say what it built on (ordered by revision alone).
    expect(revision.mayReplace(null, '1:A:1', null)).toBe(true);
    expect(revision.mayReplace(stored, '6:C:120', undefined)).toBe(true);
    expect(revision.mayReplace(stored, '5:A:99', undefined)).toBe(false);
  });
});

describe('access: who may write which key', () => {
  it('knows every role of the app and its department', () => {
    const app = Object.fromEntries(Object.entries(ROLES).map(([role, meta]) => [role, meta.workspace]));
    expect(access.ROLE_WORKSPACE).toEqual(app);
    expect([...access.MANAGER_ROLES].sort()).toEqual(Object.keys(ROLES).filter((role) => ROLES[role as keyof typeof ROLES].manager).sort());
    expect([...access.PIN_LOGIN_WORKSPACES].sort()).toEqual(Object.values(APP_WORKSPACES).filter((w) => w.pinLogin).map((w) => w.id).sort());
  });

  it('uses the app\'s head-office branch and company details for the owner and the first-run defaults', () => {
    const { HQ_BRANCH_ID: serverHq, DEFAULT_COMPANY } = load('../lib/app.cjs');
    expect(serverHq).toBe(HQ_BRANCH_ID);
    expect(DEFAULT_COMPANY.cr).toBe(COMPANY.cr);
    expect(DEFAULT_COMPANY.tin).toBe(COMPANY.tin);
  });

  it('maps the app\'s stores to their department', () => {
    const cases: Record<string, string> = {
      'darwas:v1:logistics': 'logistics',
      'darwas:v1:logistics-fleet': 'logistics',
      'darwas:v1:construction': 'construction',
      'darwas:v1:restaurant': 'restaurant',
      'darwas:v1:restaurant-pos-ui': 'restaurant',
      'darwas:v1:ledger': 'shared',
      'darwas:v1:audit': 'shared',
      'darwas:v1:numbering': 'shared',
      'darwas:v1:ui-rail': 'shared',
      'darwas:v1:archive:audit-3': 'shared',
      'darwas:v1:tax': 'group',
      'darwas:v1:anything-else': 'group',
    };
    for (const [key, workspace] of Object.entries(cases)) expect(access.workspaceOfKey(key), key).toBe(workspace);
  });

  it('lets a department write its own stores and the shared ones, and only the owner the rest', () => {
    const user = (role: string, active = true) => ({ role, active });
    expect(access.canWriteKey(user('dispatcher'), 'darwas:v1:logistics')).toBe(true);
    expect(access.canWriteKey(user('dispatcher'), 'darwas:v1:ledger')).toBe(true);
    expect(access.canWriteKey(user('dispatcher'), 'darwas:v1:restaurant')).toBe(false);
    expect(access.canWriteKey(user('dispatcher'), 'darwas:v1:tax')).toBe(false);
    expect(access.canWriteKey(user('cashier'), 'darwas:v1:restaurant')).toBe(true);
    expect(access.canWriteKey(user('super_admin'), 'darwas:v1:construction')).toBe(true);
    expect(access.canWriteKey(user('super_admin'), 'darwas:v1:tax')).toBe(true);
    expect(access.canWriteKey(user('cashier', false), 'darwas:v1:restaurant')).toBe(false);
    // Revision rows are the server's own.
    expect(access.canWriteKey(user('super_admin'), 'darwas:v1:rev:ledger')).toBe(false);
  });
});

describe('backups', () => {
  it('makes one daily backup at the first write of an Oman day and keeps the last 30 daily and 10 start/stop', () => {
    const dir = tempDir();
    const store = new DataStore(dir).open();
    let now = Date.parse('2026-12-01T19:30:00Z'); // 23:30 in Oman
    const backups = new Backups(store, { now: () => now });
    store.commit([{ k: 'darwas:v1:a', v: '1' }]);
    expect(backups.afterCommit()?.name).toBe('daily-2026-12-01.json.gz');
    expect(backups.afterCommit()).toBeNull();
    now = Date.parse('2026-12-01T20:01:00Z'); // 00:01 on the 2nd in Oman
    expect(backups.afterCommit()?.name).toBe('daily-2026-12-02.json.gz');
    for (let day = 3; day <= 40; day++) {
      now += 86_400_000;
      backups.afterCommit();
    }
    for (let i = 0; i < 14; i++) {
      now += 1000;
      backups.create(i % 2 ? 'stop' : 'start');
    }
    const list = listBackups(backups.dir);
    expect(list.filter((item: { kind: string }) => item.kind === 'daily')).toHaveLength(30);
    expect(list.filter((item: { kind: string }) => item.kind === 'start' || item.kind === 'stop')).toHaveLength(10);
    // The newest are the ones kept.
    expect(list.some((item: { name: string }) => item.name === 'daily-2026-12-01.json.gz')).toBe(false);
    store.close();
  });

  it('restores a backup with restore-backup.cjs, keeping the replaced data aside', () => {
    const dir = tempDir();
    const store = new DataStore(dir).open();
    const backups = new Backups(store);
    store.commit([{ k: 'darwas:v1:a', v: 'before' }, { k: 'sys:session:abc', v: '{"userId":"u1"}' }]);
    const backup = backups.create('manual');
    store.commit([{ k: 'darwas:v1:a', v: 'after' }]);
    store.close();
    const { restore } = load('../restore-backup.cjs');
    const kept = restore(dir, backup.name);
    // Nothing of the replaced journal is left to be played on top of the backup.
    expect(existsSync(path.join(dir, 'journal.jsonl'))).toBe(false);
    const again = new DataStore(dir).open();
    expect(again.get('darwas:v1:a')?.value).toBe('before');
    expect(again.get('sys:generation')?.value).toMatch(/^[0-9a-f]{16}$/);
    // Sign-ins of the time of the backup do not come back.
    expect(again.get('sys:session:abc')).toBeNull();
    again.close();
    expect(kept).toContain('before-restore-');
  });
});

describe('the demo server', () => {
  it('has exactly the app\'s demo accounts (people, roles, passwords, PINs, branches, history)', () => {
    expect(demo.DEMO_ACCOUNTS).toEqual(DEMO_ACCOUNTS.map((account) => ({ ...account })));
  });

  it('dates the accounts in Oman time as the app does', () => {
    const now = Date.parse('2026-12-16T03:00:00Z'); // 07:00 in Oman
    expect(demo.pastOmanInstant(0, '06:20', now)).toBe('2026-12-16T02:20:00.000Z');
    // Still to come today: the day before.
    expect(demo.pastOmanInstant(0, '07:05', now)).toBe('2026-12-15T03:05:00.000Z');
    expect(demo.pastOmanInstant(1, '21:40', now)).toBe('2026-12-15T17:40:00.000Z');
  });
});
