import { describe, expect, it } from 'vitest';
import type { AuditAction, AuditEntry } from '@/core/audit';
import { atOmanTime } from '@/core/date';
import {
  ACTION_META,
  activeAuditFilterCount,
  activityByDay,
  actionMeta,
  actorRoleLabel,
  AUDIT_ACTIONS,
  distinctActors,
  entityLabel,
  failedSignInsSince,
  filterAudit,
  indexAudit,
  isMoneyMeta,
  metaLabel,
  mostActiveUsers,
  NO_AUDIT_FILTERS,
  QUICK_ACTIONS,
  quickFilterCounts,
  shortHash,
} from '../audit/lib';

let seq = 0;
function entry(patch: Partial<AuditEntry> & { action: AuditAction; at: string }): AuditEntry {
  seq += 1;
  return {
    seq,
    actorId: 'LG-1002',
    actorName_en: 'Nasser bin Ali Al Alawi',
    actorName_ar: 'ناصر بن علي العلوي',
    actorRole: 'dispatcher',
    workspace: 'logistics',
    entity: 'trip',
    entityId: `WB-2026-${String(seq).padStart(5, '0')}`,
    summary_en: `Entry ${seq}`,
    summary_ar: `قيد ${seq}`,
    prevHash: 'p'.repeat(64),
    hash: 'h'.repeat(64),
    ...patch,
  };
}

const cashier = { actorId: 'RC-3002', actorName_en: 'Mohammed Al Salti', actorName_ar: 'محمد الصلتي', actorRole: 'cashier', workspace: 'restaurant' as const };
const anonymous = { actorId: 'anonymous', actorName_en: 'Unauthenticated', actorName_ar: 'غير مسجّل', actorRole: 'anonymous' };

const entries: AuditEntry[] = [
  entry({ action: 'create', at: atOmanTime('2026-12-01', 9) }),
  entry({ action: 'login', at: atOmanTime('2026-12-10', 8), entity: 'session', entityId: 'LG-1002' }),
  entry({ action: 'approve', at: atOmanTime('2026-12-10', 23, 30), ...cashier, entity: 'pos_order', summary_en: 'Approved discount', summary_ar: 'اعتماد خصم' }),
  entry({ action: 'void', at: atOmanTime('2026-12-11', 0, 15), ...cashier, entity: 'pos_order', meta: { amount: 800, approvedBy: 'RC-3001' } }),
  entry({ action: 'login_failed', at: atOmanTime('2026-12-11', 12), ...anonymous, workspace: 'group', entity: 'session', entityId: 'DH-0001' }),
  entry({ action: 'post', at: atOmanTime('2026-12-12', 10), ...cashier, entity: 'pos_receipt', entityId: 'RC-2026-00077' }),
  entry({ action: 'payment', at: atOmanTime('2026-12-12', 10), ...cashier, entity: 'pos_receipt', entityId: 'RC-2026-00078' }),
];
const rows = indexAudit(entries);

describe('audit log indexing and filters', () => {
  it('orders newest first and breaks ties by the later sequence number', () => {
    expect(rows.map((row) => row.entry.seq)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(rows[2]!.date).toBe('2026-12-11');
    // 23:30 Oman time on the 10th is still the 10th in Oman although it is the 10th 19:30 UTC.
    expect(rows.find((row) => row.entry.seq === 3)!.date).toBe('2026-12-10');
  });

  it('filters by department, action, actor and Oman calendar dates (both ends included)', () => {
    const only = (patch: Partial<typeof NO_AUDIT_FILTERS>) => filterAudit(rows, { ...NO_AUDIT_FILTERS, ...patch }).map((row) => row.entry.seq);
    expect(only({})).toHaveLength(7);
    expect(only({ department: 'restaurant' })).toEqual([7, 6, 4, 3]);
    expect(only({ action: 'login' })).toEqual([2]);
    expect(only({ actor: 'rc-3002' })).toEqual([7, 6, 4, 3]);
    expect(only({ from: '2026-12-11' })).toEqual([7, 6, 5, 4]);
    expect(only({ to: '2026-12-10' })).toEqual([3, 2, 1]);
    expect(only({ from: '2026-12-10', to: '2026-12-10' })).toEqual([3, 2]);
    expect(only({ from: '2026-12-12', to: '2026-12-11' })).toEqual([]);
  });

  it('searches both languages, record numbers and recorded details', () => {
    const search = (q: string) => filterAudit(rows, { ...NO_AUDIT_FILTERS, q }).map((row) => row.entry.seq);
    expect(search('approved discount')).toEqual([3]);
    expect(search('اعتماد')).toEqual([3]);
    expect(search('RC-2026-00077')).toEqual([6]);
    expect(search('rc-3001')).toEqual([4]);
    expect(search('nothing like this')).toEqual([]);
  });

  it('applies the quick filters and counts what each would keep', () => {
    const quick = (name: keyof typeof QUICK_ACTIONS) => filterAudit(rows, { ...NO_AUDIT_FILTERS, quick: name }).map((row) => row.entry.seq);
    expect(quick('signins')).toEqual([2]);
    expect(quick('failed')).toEqual([5]);
    expect(quick('approvals')).toEqual([3]);
    expect(quick('voids')).toEqual([4]);
    expect(quick('money')).toEqual([7, 6]);
    expect(quick('user_admin')).toEqual([]);
    expect(quickFilterCounts(rows)).toEqual({ all: 7, signins: 1, failed: 1, approvals: 1, voids: 1, user_admin: 0, money: 2 });
    const restaurantOnly = filterAudit(rows, { ...NO_AUDIT_FILTERS, department: 'restaurant', quick: 'money' }, { ignoreQuick: true });
    expect(quickFilterCounts(restaurantOnly).all).toBe(4);
  });

  it('counts active filters and failed sign-ins in a window', () => {
    expect(activeAuditFilterCount(NO_AUDIT_FILTERS)).toBe(0);
    expect(activeAuditFilterCount({ ...NO_AUDIT_FILTERS, quick: 'failed', from: '2026-12-01', to: '2026-12-02', q: ' x ' })).toBe(3);
    expect(failedSignInsSince(entries, Date.parse(atOmanTime('2026-12-11', 0)))).toBe(1);
    expect(failedSignInsSince(entries, Date.parse(atOmanTime('2026-12-12', 0)))).toBe(0);
  });
});

describe('activity summary', () => {
  it('counts entries per day and department over the window', () => {
    const days = activityByDay(rows, '2026-12-12', 3);
    expect(days.map((day) => day.date)).toEqual(['2026-12-10', '2026-12-11', '2026-12-12']);
    expect(days[0]!.counts).toMatchObject({ logistics: 1, restaurant: 1 });
    expect(days[1]!.counts).toMatchObject({ restaurant: 1, group: 1 });
    expect(days[2]!.total).toBe(2);
    expect(days.reduce((sum, day) => sum + day.total, 0)).toBe(6); // the entry of 1 December is outside the window
  });

  it('ranks signed-in users and leaves out unauthenticated attempts', () => {
    const top = mostActiveUsers(rows, '2026-12-10');
    expect(top.map((actor) => [actor.actorId, actor.count])).toEqual([
      ['RC-3002', 4],
      ['LG-1002', 1],
    ]);
    expect(mostActiveUsers(rows, '2026-12-10', 1)).toHaveLength(1);
    expect(distinctActors(rows).map((actor) => actor.actorId).sort()).toEqual(['LG-1002', 'RC-3002', 'anonymous']);
  });
});

describe('audit labels', () => {
  it('names every action in both languages', () => {
    for (const action of AUDIT_ACTIONS) {
      expect(ACTION_META[action].label.en).not.toBe('');
      expect(ACTION_META[action].label.ar).toMatch(/[؀-ۿ]/);
    }
    expect(actionMeta('something_new').label.en).toBe('Something new');
  });

  it('falls back to readable names for unknown record types, roles and details', () => {
    expect(entityLabel('pos_order').ar).toBe('طلب نقطة البيع');
    expect(entityLabel('brand_new_thing').en).toBe('Brand new thing');
    expect(actorRoleLabel('cashier').en).toBe('Cashier');
    expect(actorRoleLabel('anonymous').en).toBe('Not signed in');
    expect(actorRoleLabel('system').ar).toBe('النظام');
    expect(metaLabel('approvedBy')?.en).toBe('Approved by');
    expect(metaLabel('mystery')).toBeNull();
  });

  it('reads only unambiguous whole-number keys as money', () => {
    expect(isMoneyMeta('amount', 800)).toBe(true);
    expect(isMoneyMeta('amount', '800')).toBe(false);
    expect(isMoneyMeta('value', 10)).toBe(false);
    expect(isMoneyMeta('qty', 3)).toBe(false);
    expect(isMoneyMeta('total', 12.5)).toBe(false);
  });

  it('shortens hashes for display', () => {
    expect(shortHash('a'.repeat(30) + 'b'.repeat(34))).toBe('aaaaaaaa…bbbbbbbb');
    expect(shortHash('short')).toBe('short');
  });
});
