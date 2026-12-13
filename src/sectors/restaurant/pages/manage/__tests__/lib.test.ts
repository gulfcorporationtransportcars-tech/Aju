import { describe, expect, it } from 'vitest';
import { addDays } from '@/core/date';
import type { ComplianceAlert, ComplianceDoc, DiningTable, MenuItem } from '@/sectors/restaurant/data';
import {
  MAX_PERIOD_DAYS,
  branchInputOf,
  branchPatchOf,
  branchProblems,
  changePct,
  dailyRows,
  datesProblem,
  defaultRenewal,
  defaultTableSize,
  docProblems,
  dropTable,
  duplicateDraft,
  emptyDocDraft,
  freeSpot,
  groupDraftOf,
  groupProblems,
  hourWindow,
  itemDraftOf,
  itemInputOf,
  itemProblems,
  moved,
  newItemDraft,
  newTableId,
  nextTableLabel,
  nudgeTable,
  overlappingTableIds,
  parsePreset,
  periodDays,
  priceViews,
  renewalTimeline,
  resolvePeriod,
  sameFloorPlan,
  tableProblems,
  tablesOverlap,
  termMonths,
  topByRevenue,
  trendPeriod,
  typicalHourly,
  typicalSoFar,
  validBranchId,
  zoneFrames,
  type BranchDraft,
  barValueOMR,
} from '../lib';

const TODAY = '2026-12-13';

describe('periods', () => {
  it('reads presets and falls back to seven days', () => {
    expect(parsePreset('30d')).toBe('30d');
    expect(parsePreset('bogus')).toBe('7d');
    expect(parsePreset(null)).toBe('7d');
  });

  it('resolves each preset against today', () => {
    expect(resolvePeriod('today', null, null, TODAY)).toEqual({ from: TODAY, to: TODAY });
    expect(resolvePeriod('7d', null, null, TODAY)).toEqual({ from: '2026-12-07', to: TODAY });
    expect(periodDays(resolvePeriod('30d', null, null, TODAY))).toBe(30);
    expect(resolvePeriod('month', null, null, TODAY)).toEqual({ from: '2026-12-01', to: TODAY });
  });

  it('keeps a custom period inside what the records can answer', () => {
    expect(resolvePeriod('custom', '2026-12-01', '2026-12-05', TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-05' });
    // An end in the future is today; a start after the end falls back to the last 14 days.
    expect(resolvePeriod('custom', '2026-12-10', '2027-01-30', TODAY)).toEqual({ from: '2026-12-10', to: TODAY });
    expect(resolvePeriod('custom', '2026-12-12', '2026-12-05', TODAY)).toEqual({ from: '2026-11-22', to: '2026-12-05' });
    // A start before the retained history is moved up to it.
    const far = resolvePeriod('custom', '2020-01-01', TODAY, TODAY);
    expect(periodDays(far)).toBe(MAX_PERIOD_DAYS);
    expect(resolvePeriod('custom', 'not-a-date', null, TODAY)).toEqual({ from: addDays(TODAY, -13), to: TODAY });
  });

  it('widens a short period for a trend', () => {
    expect(trendPeriod({ from: TODAY, to: TODAY })).toEqual({ from: '2026-12-07', to: TODAY });
    expect(trendPeriod({ from: '2026-11-01', to: TODAY })).toEqual({ from: '2026-11-01', to: TODAY });
  });
});

describe('today against a usual day', () => {
  it('averages the weekday row over the weeks', () => {
    const revenue = Array.from({ length: 7 }, () => Array.from({ length: 24 }, (_, hour) => hour * 800));
    const hourly = typicalHourly({ revenue, weeks: 8 }, 0);
    expect(hourly).toHaveLength(24);
    expect(hourly[10]).toBe(1000);
  });

  it('counts the hours gone by and the share of the running hour (Oman time)', () => {
    const hourly = Array.from({ length: 24 }, () => 1000);
    // 06:30 UTC is 10:30 in Oman: ten full hours and half of the eleventh.
    expect(typicalSoFar(hourly, Date.parse('2026-12-13T06:30:00Z'))).toBe(10_500);
    expect(typicalSoFar(hourly, Date.parse('2026-12-12T20:00:00Z'))).toBe(0);
  });

  it('gives no change without a usual figure', () => {
    expect(changePct(150, 100)).toBe(50);
    expect(changePct(150, 0)).toBeNull();
  });

  it('draws the trading hours with the running hour in view', () => {
    const series = Array.from({ length: 24 }, (_, hour) => (hour >= 7 && hour <= 22 ? 1 : 0));
    expect(hourWindow([series])).toEqual({ from: 7, to: 22 });
    expect(hourWindow([series], 3)).toEqual({ from: 3, to: 22 });
    expect(hourWindow([Array(24).fill(0)])).toEqual({ from: 0, to: 23 });
  });
});

describe('analytics series', () => {
  it('labels bar ends with three decimals and keeps the axis compact', () => {
    expect(barValueOMR(163_330)).toBe('163.330');
    expect(barValueOMR(133_720)).toBe('133.720');
    expect(barValueOMR.forAxis(250_000, 50_000)(150_000)).toBe('150');
  });

  it('leaves food cost and average ticket empty on a day without net sales', () => {
    const rows = dailyRows([
      { date: '2026-12-12', orders: 10, net: 50_000, vat: 2_500, total: 52_500, cogs: 15_000 },
      { date: '2026-12-13', orders: 1, net: -4_000, vat: -200, total: -4_200, cogs: 0 },
      { date: '2026-12-14', orders: 0, net: 0, vat: 0, total: 0, cogs: 0 },
    ]);
    expect(rows[0]).toMatchObject({ foodCostPct: 30, averageTicket: 5_000 });
    expect(rows[1]).toMatchObject({ foodCostPct: null, averageTicket: null });
    expect(rows[2]).toMatchObject({ foodCostPct: null, averageTicket: null });
  });

  it('ranks dishes by net revenue', () => {
    const items = [
      { itemId: 'a', qty: 10, net: 5_000 },
      { itemId: 'b', qty: 2, net: 9_000 },
      { itemId: 'c', qty: 4, net: 5_000 },
      { itemId: 'd', qty: 1, net: 0 },
    ] as unknown as Parameters<typeof topByRevenue>[0];
    expect(topByRevenue(items, 3).map((row) => row.itemId)).toEqual(['b', 'a', 'c']);
  });
});

describe('menu prices', () => {
  const vat = { vatEnabled: true, ratePct: 5, menuPricesIncludeVat: true };
  it('shows the price before VAT beside an inclusive price', () => {
    expect(priceViews(1_050, true, vat)).toEqual({ listed: 1_050, other: 1_000, otherKind: 'excl' });
  });
  it('shows what the guest pays beside an exclusive price', () => {
    expect(priceViews(1_000, true, { ...vat, menuPricesIncludeVat: false })).toEqual({ listed: 1_000, other: 1_050, otherKind: 'incl' });
  });
  it('has no twin for an exempt item or with VAT off', () => {
    expect(priceViews(1_000, false, vat).other).toBeNull();
    expect(priceViews(1_000, true, { ...vat, vatEnabled: false }).other).toBeNull();
  });
});

describe('menu item form', () => {
  const item: MenuItem = {
    id: 'itm_x',
    categoryId: 'cat_coffee',
    name_ar: 'لاتيه',
    name_en: 'Latte',
    description_ar: '',
    description_en: '',
    price: 1_600,
    sizes: [
      { id: 'sz_r', name_ar: 'وسط', name_en: 'Regular', price: 1_600 },
      { id: 'sz_l', name_ar: 'كبير', name_en: 'Large', price: 1_900 },
    ],
    defaultSizeId: 'sz_l',
    modifierGroupIds: ['grp_milk'],
    station: 'barista',
    prepMinutes: 4,
    vatable: true,
    available: false,
    active: true,
    sortOrder: 1,
  } as MenuItem;

  it('starts a new item at the category station', () => {
    const draft = newItemDraft({ id: 'cat_coffee', station: 'barista' });
    expect(draft).toMatchObject({ categoryId: 'cat_coffee', station: 'barista', prepMinutes: 5, available: true });
  });

  it('round-trips an item and keeps the preselected size', () => {
    const draft = itemDraftOf(item);
    expect(itemProblems(draft)).toEqual({});
    let n = 0;
    const input = itemInputOf(draft, () => `new-${++n}`);
    expect(input.defaultSizeId).toBe('sz_l');
    expect(input.price).toBe(1_900);
    expect(input.sizes?.map((size) => size.id)).toEqual(['sz_r', 'sz_l']);
    expect(n).toBe(0);
  });

  it('flags the same rules the store applies', () => {
    const draft = itemDraftOf(item);
    expect(itemProblems({ ...draft, name: { ar: ' ', en: '' } }).name).toBe('name_required');
    expect(itemProblems({ ...draft, sizes: [], price: null }).price).toBe('invalid_price');
    expect(itemProblems({ ...draft, sizes: [draft.sizes[0]!, { ...draft.sizes[1]!, name: { ar: 'x', en: 'regular' } }] }).sizes).toBe('invalid_sizes');
    expect(itemProblems({ ...draft, prepMinutes: 241 }).prepMinutes).toBe('invalid_prep_minutes');
    expect(itemProblems({ ...draft, categoryId: '' }).categoryId).toBe('category_not_found');
  });

  it('duplicates under a copy name, with sizes that remember their source', () => {
    const copy = duplicateDraft(item);
    expect(copy.name).toEqual({ ar: 'لاتيه (نسخة)', en: 'Latte (copy)' });
    expect(copy.sizes.map((size) => [size.id, size.sourceId])).toEqual([
      [undefined, 'sz_r'],
      [undefined, 'sz_l'],
    ]);
    expect(copy.available).toBe(true);
    let n = 0;
    const input = itemInputOf(copy, () => `new-${++n}`);
    expect(input.sizes?.map((size) => size.id)).toEqual(['new-1', 'new-2']);
    expect(input.defaultSizeId).toBe('new-2');
  });

  it('checks modifier group limits against the options', () => {
    const draft = groupDraftOf();
    expect(groupProblems(draft)).toMatchObject({ name: 'name_required', options: 'invalid_options' });
    const named = { ...draft, name: { ar: '', en: 'Toppings' }, options: draft.options.map((option, i) => ({ ...option, name: { ar: '', en: `O${i}` } })) };
    expect(groupProblems(named)).toEqual({});
    expect(groupProblems({ ...named, min: 3, max: 2 }).limits).toBe('invalid_min_max');
    expect(groupProblems({ ...named, min: 3, max: 3 }).limits).toBe('invalid_min_max');
    expect(groupProblems({ ...named, options: [{ ...named.options[0]!, price: null }] }).options).toBe('invalid_price');
  });

  it('moves entries within bounds', () => {
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
  });
});

describe('compliance', () => {
  const doc = (id: string, expiryDate: string): ComplianceDoc =>
    ({ id, branchId: 'BR1', type: 'pest_control', title_ar: id, title_en: id, number: id, issueDate: '2026-01-01', expiryDate, history: [] }) as ComplianceDoc;
  const alert = (id: string, daysLeft: number): ComplianceAlert => ({ doc: doc(id, addDays(TODAY, daysLeft)), daysLeft, status: daysLeft < 0 ? 'expired' : daysLeft <= 7 ? 'critical' : daysLeft <= 30 ? 'warning' : 'ok' });

  it('lays renewals out month by month', () => {
    const timeline = renewalTimeline([alert('late', -6), alert('soon', 5), alert('jan', 30), alert('far', 500)], TODAY);
    expect(timeline.overdue.map((a) => a.doc.id)).toEqual(['late']);
    expect(timeline.months).toHaveLength(12);
    expect(timeline.months[0]).toMatchObject({ key: '2026-12' });
    expect(timeline.months[0]!.docs.map((a) => a.doc.id)).toEqual(['soon']);
    expect(timeline.months[1]!.docs.map((a) => a.doc.id)).toEqual(['jan']);
    expect(timeline.months[11]!.key).toBe('2027-11');
    expect(timeline.later).toBe(1);
  });

  it('proposes the same term again from today', () => {
    expect(termMonths('2026-01-01', '2027-01-01')).toBe(12);
    expect(termMonths('2026-01-01', '2026-07-01')).toBe(6);
    expect(defaultRenewal({ number: 'HC-1', issueDate: '2025-12-07', expiryDate: '2026-12-07' }, TODAY)).toEqual({
      number: 'HC-1',
      issueDate: TODAY,
      expiryDate: '2027-12-13',
      fee: null,
    });
  });

  it('validates documents like the store', () => {
    expect(datesProblem('', '2027-01-01')).toBe('issue_required');
    expect(datesProblem('2026-01-01', '')).toBe('expiry_required');
    expect(datesProblem('2026-01-01', '2026-01-01')).toBe('invalid_dates');
    expect(datesProblem('2026-01-01', '2026-01-02')).toBeNull();
    const draft = emptyDocDraft('signboard_license', TODAY);
    expect(docProblems(draft)).toEqual({ title: 'title_required', number: 'number_required' });
    expect(docProblems({ ...draft, title: { ar: '', en: 'Sign' }, number: 'SB-1' })).toEqual({});
  });
});

describe('branches', () => {
  const draft: BranchDraft = {
    id: ' br2-qurum ',
    name: { ar: '', en: 'Qurum' },
    address: { ar: '', en: '' },
    phone: '',
    licenseNo: 'L1',
    activityCode: '561007',
    receiptFooter: { ar: '', en: '' },
  };
  it('validates codes and required fields', () => {
    expect(validBranchId('BR2-QURUM')).toBe(true);
    expect(validBranchId('b')).toBe(false);
    expect(validBranchId('BR 2')).toBe(false);
    expect(branchProblems(draft, ['BR1-MAWALEH'], true)).toEqual({});
    expect(branchProblems(draft, ['BR2-QURUM'], true).id).toBe('duplicate_branch');
    expect(branchProblems({ ...draft, name: { ar: '', en: '' }, licenseNo: ' ' }, [], false)).toEqual({ name: 'name_required', licenseNo: 'license_required' });
  });
  it('builds the store input and leaves the code out of an edit', () => {
    expect(branchInputOf(draft).id).toBe('BR2-QURUM');
    expect('id' in branchPatchOf(draft)).toBe(false);
  });
});

describe('floor plan', () => {
  const table = (id: string, x: number, y: number, w = 10, h = 10, zone: DiningTable['zone'] = 'indoor'): DiningTable => ({ id, label: id, seats: 4, zone, x, y, w, h, shape: 'rect' });

  it('snaps a dropped table to the grid and keeps it on the floor', () => {
    expect(dropTable(table('T1', 0, 0), 13.2, 7.9)).toMatchObject({ x: 14, y: 8 });
    expect(dropTable(table('T1', 0, 0), 97, -5)).toMatchObject({ x: 90, y: 0 });
  });

  it('nudges by a step and stops at the walls', () => {
    expect(nudgeTable(table('T1', 5, 5), 1, 0)).toMatchObject({ x: 6, y: 5 });
    expect(nudgeTable(table('T1', 88, 2), 5, -5)).toMatchObject({ x: 90, y: 0 });
  });

  it('tells overlapping tables from touching ones', () => {
    expect(tablesOverlap(table('a', 0, 0), table('b', 10, 0))).toBe(false);
    expect(tablesOverlap(table('a', 0, 0), table('b', 9, 9))).toBe(true);
    expect([...overlappingTableIds([table('a', 0, 0), table('b', 5, 5), table('c', 50, 50)])].sort()).toEqual(['a', 'b']);
  });

  it('finds a free place for a new table', () => {
    const tables = [table('a', 0, 0, 40, 40)];
    const spot = freeSpot(tables, 10, 10);
    expect(tablesOverlap({ ...spot, w: 10, h: 10 }, tables[0]!)).toBe(false);
  });

  it('labels and names new tables uniquely', () => {
    expect(nextTableLabel([table('T1', 0, 0), table('T2', 0, 0)], 'indoor')).toBe('T3');
    expect(nextTableLabel([table('O1', 0, 0)], 'terrace')).toBe('O2');
    expect(newTableId('BR1', 'T9', new Set())).toBe('BR1-T9');
    expect(newTableId('BR1', 'T9', new Set(['BR1-T9']))).toBe('BR1-T9-2');
  });

  it('sizes a table by its seats', () => {
    expect(defaultTableSize(2, 'round')).toEqual({ w: 10, h: 14 });
    expect(defaultTableSize(8, 'rect')).toEqual({ w: 13, h: 22 });
  });

  it('validates a table like the store', () => {
    const draft = { label: 't1', seats: 4, zone: 'indoor' as const, shape: 'rect' as const, w: 10, h: 10 };
    expect(tableProblems(draft, ['T1'])).toEqual({ label: 'label_taken' });
    expect(tableProblems({ ...draft, label: ' ', seats: 0, w: 5 }, [])).toEqual({ label: 'label_required', seats: 'seats_range', size: 'size_range' });
  });

  it('compares plans and frames the zones', () => {
    const plan = [table('a', 0, 0), table('b', 20, 30, 10, 10, 'terrace'), table('c', 40, 10)];
    expect(sameFloorPlan(plan, [...plan].reverse())).toBe(true);
    expect(sameFloorPlan(plan, [plan[0]!, plan[1]!, { ...plan[2]!, x: 42 }])).toBe(false);
    expect(zoneFrames(plan)).toEqual([
      { zone: 'indoor', x: 0, y: 0, w: 50, h: 20, tables: 2, seats: 8 },
      { zone: 'terrace', x: 20, y: 30, w: 10, h: 10, tables: 1, seats: 4 },
    ]);
  });
});
