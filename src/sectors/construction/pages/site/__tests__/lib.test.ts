/**
 * Presentation helpers of the site-operations screens: the diary calendar, the attendance drafts of the daily
 * report form (what the form shows must be what the store posts), the manpower chart series and the roll-ups of
 * the equipment and subcontract registers.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, omanWeekday, todayISO } from '@/core/date';
import { omr } from '@/core/money';
import {
  addEquipment,
  addSiteLog,
  addSubcontractor,
  allocateEquipment,
  certifySubcontractPayment,
  createSubcontractOrder,
  equipmentAllocationRows,
  getConstruction,
  laborCostOf,
  recordSubcontractPayment,
  releaseEquipment,
  requestEquipment,
  siteManpowerSummary,
  subcontractSummaries,
  type ManpowerSummary,
  type Project,
  type Trade,
} from '@/sectors/construction/data';
import { as, ledgerFor, ok, project, resetAll } from '@/sectors/construction/data/__tests__/helpers';
import {
  OTHER_TRADES,
  WEEK_COLUMNS,
  blankCrewRow,
  crewDraftsFrom,
  crewRows,
  daysInRange,
  daysPastPlan,
  diaryDayKind,
  equipmentTotalsByProject,
  foldTrades,
  formatPoints,
  isBlankCrewRow,
  isCompleteCrewRow,
  isMonthKey,
  isRestDay,
  manpowerChartValues,
  missingLogDays,
  monthWeeks,
  parseDiaryView,
  parseEquipmentTab,
  parsePeriod,
  parseSubcontractTab,
  pickProject,
  previousLog,
  progressRows,
  shiftMonth,
  subcontractTotalsOf,
  subcontractorRollups,
  usualRates,
  type CrewDraft,
} from '../lib';

/** Strip the left-to-right isolates the formatters wrap figures in. */
const plain = (text: string) => text.replace(/[⁦⁩]/g, '');

describe('diary calendar', () => {
  it('lays a month out in weeks that start on Saturday and end on the Friday rest day', () => {
    const weeks = monthWeeks('2026-12');
    expect(WEEK_COLUMNS[0]).toBe(6);
    expect(WEEK_COLUMNS[6]).toBe(5);
    for (const week of weeks) {
      expect(week).toHaveLength(7);
      week.forEach((day, slot) => {
        if (day) expect(omanWeekday(day)).toBe(WEEK_COLUMNS[slot]);
      });
    }
    const days = weeks.flat().filter((day): day is string => day !== null);
    expect(days[0]).toBe('2026-12-01');
    expect(days.at(-1)).toBe('2026-12-31');
    expect(days).toHaveLength(31);
    // 1 December 2026 is a Tuesday: three empty slots (Sat, Sun, Mon) lead the first week.
    expect(weeks[0]!.slice(0, 4)).toEqual([null, null, null, '2026-12-01']);
  });

  it('handles leap Februaries and month arithmetic across a year end', () => {
    expect(monthWeeks('2028-02').flat().filter(Boolean)).toHaveLength(29);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2027-01', -1)).toBe('2026-12');
    expect(shiftMonth('2026-03', -5)).toBe('2025-10');
    expect(isMonthKey('2026-12')).toBe(true);
    expect(isMonthKey('2026-13')).toBe(false);
    expect(isMonthKey(null)).toBe(false);
  });

  it('classifies the days of a live site: logged, missing, due today, rest, before the start, future', () => {
    const site: Pick<Project, 'status' | 'startDate'> = { status: 'active', startDate: '2026-12-01' };
    const today = '2026-12-13'; // a Sunday
    expect(diaryDayKind('2026-12-12', site, true, today)).toBe('logged');
    expect(diaryDayKind('2026-12-12', site, false, today)).toBe('missing');
    expect(diaryDayKind(today, site, false, today)).toBe('due');
    expect(diaryDayKind('2026-12-11', site, false, today)).toBe('rest');
    expect(isRestDay('2026-12-11')).toBe(true);
    expect(diaryDayKind('2026-11-30', site, false, today)).toBe('before_start');
    expect(diaryDayKind('2026-12-14', site, false, today)).toBe('future');
    // A report written on a Friday still shows as a report.
    expect(diaryDayKind('2026-12-11', site, true, today)).toBe('logged');
    // Nobody is expected to report on a site that is not live.
    expect(diaryDayKind('2026-12-12', { ...site, status: 'on_hold' }, false, today)).toBe('idle');
  });

  it('lists the past working days without a report and never counts today or Fridays', () => {
    const site: Pick<Project, 'status' | 'startDate'> = { status: 'active', startDate: '2026-12-05' };
    const logged = new Set(['2026-12-05', '2026-12-07', '2026-12-10']);
    expect(missingLogDays(site, logged, '2026-12-01', '2026-12-13', '2026-12-13')).toEqual(['2026-12-06', '2026-12-08', '2026-12-09', '2026-12-12']);
    expect(missingLogDays({ ...site, status: 'completed' }, logged, '2026-12-01', '2026-12-13', '2026-12-13')).toEqual([]);
    expect(daysInRange('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('project selection', () => {
  const make = (id: string, code: string, status: Project['status'], siteEngineerId: string) => ({ id, code, status, siteEngineerId }) as Project;
  const projects = [make('a', 'PRJ-1', 'completed', 'CN-2005'), make('b', 'PRJ-2', 'active', 'CN-9999'), make('c', 'PRJ-3', 'active', 'CN-2005')];

  it('opens on the project named in the address, by id or by code', () => {
    expect(pickProject(projects, 'a', 'CN-2005')?.id).toBe('a');
    expect(pickProject(projects, 'PRJ-2', 'CN-2005')?.id).toBe('b');
  });

  it("falls back to the engineer's own live site, then the first live site, then anything", () => {
    expect(pickProject(projects, null, 'CN-2005')?.id).toBe('c');
    expect(pickProject(projects, 'nope', 'CN-2001')?.id).toBe('b');
    expect(pickProject([projects[0]!], null, 'CN-2001')?.id).toBe('a');
    expect(pickProject([], null, 'CN-2001')).toBeUndefined();
  });
});

describe('manpower chart', () => {
  const row = (trade: Trade, headcount: number): ManpowerSummary['byTrade'][number] => ({ trade, headcount, manDays: headcount, cost: 0 });

  it('gives every trade its own series while they fit', () => {
    const { shown, folded } = foldTrades([row('foreman', 2), row('mason', 9), row('labourer', 20)]);
    expect(shown).toEqual(['foreman', 'mason', 'labourer']);
    expect(folded).toEqual([]);
  });

  it('folds the quietest trades into "other" when more than eight attended, keeping the trade order', () => {
    const all: Trade[] = ['foreman', 'mason', 'carpenter', 'steel_fixer', 'labourer', 'electrician', 'plumber', 'painter', 'operator'];
    const byTrade = all.map((trade, index) => row(trade, index === 0 ? 1 : index === 7 ? 2 : 10 + index));
    const { shown, folded } = foldTrades(byTrade);
    expect(shown).toHaveLength(7);
    expect(folded).toEqual(['foreman', 'painter']);
    expect(shown).toEqual(all.filter((trade) => !folded.includes(trade)));

    const day = Object.fromEntries(all.map((trade) => [trade, 3])) as Record<Trade, number>;
    const values = manpowerChartValues(day, shown, folded);
    expect(Object.keys(values)).toHaveLength(8);
    expect(values[OTHER_TRADES]).toBe(6);
    expect(Object.values(values).reduce((sum, value) => sum + value, 0)).toBe(27);
  });

  it('formats a change in percentage points with its sign', () => {
    expect(plain(formatPoints(3.24))).toBe('+3.2');
    expect(plain(formatPoints(-1))).toBe('−1');
    expect(plain(formatPoints(0.04))).toBe('0');
  });
});

describe('attendance drafts and the store', () => {
  let site: ReturnType<typeof project>;

  beforeEach(() => {
    resetAll();
    site = project([
      ['A.1', 1, 20000, 8000, 4000],
      ['A.2', 1, 10000, 3000, 2000],
    ]);
    as('site');
  });

  it('keeps complete rows, drops blank ones and never passes a half-typed row to the store', () => {
    const drafts: CrewDraft[] = [
      { key: 1, trade: 'mason', boqItemId: site.items[0]!.id, count: 4, hours: 8, dailyRate: omr(9.5) },
      blankCrewRow(2),
      { key: 3, trade: 'labourer', boqItemId: null, count: 6, hours: 4, dailyRate: omr(5.5) },
      { key: 4, trade: 'painter', boqItemId: null, count: null, hours: 8, dailyRate: omr(9) },
      { key: 5, trade: 'plumber', boqItemId: null, count: 2.5, hours: 8, dailyRate: omr(9) },
      { key: 6, trade: 'operator', boqItemId: null, count: 1, hours: 25, dailyRate: omr(12) },
    ];
    expect(isBlankCrewRow(drafts[1]!)).toBe(true);
    expect(drafts.map(isCompleteCrewRow)).toEqual([true, false, true, false, false, false]);
    const rows = crewRows(drafts);
    expect(rows).toEqual([
      { trade: 'mason', count: 4, hours: 8, dailyRate: omr(9.5), boqItemId: site.items[0]!.id },
      { trade: 'labourer', count: 6, hours: 4, dailyRate: omr(5.5) },
    ]);
  });

  it('saves exactly what the form showed: the labour cost on screen is the cost posted to the project', () => {
    const drafts: CrewDraft[] = [
      { key: 1, trade: 'mason', boqItemId: site.items[0]!.id, count: 4, hours: 8, dailyRate: omr(9.5) },
      { key: 2, trade: 'labourer', boqItemId: null, count: 6, hours: 4, dailyRate: omr(5.5) },
    ];
    const rows = crewRows(drafts);
    const shown = laborCostOf(rows);
    expect(shown).toBe(omr(38) + omr(16.5));
    const log = ok(
      addSiteLog({
        projectId: site.project.id,
        weather: 'clear',
        progress_en: 'Blockwork',
        progress_ar: 'أعمال الطابوق',
        manpower: rows,
        progressUpdates: progressRows([
          { key: 1, boqItemId: site.items[0]!.id, progressPct: 35 },
          { key: 2, boqItemId: null, progressPct: null },
        ]),
      }),
    );
    expect(log.laborCost).toBe(shown);
    expect(ledgerFor(log.number).reduce((sum, entry) => sum + entry.amount, 0)).toBe(shown);
    expect(getConstruction().boqItems.find((item) => item.id === site.items[0]!.id)!.progressPct).toBe(35);
    // Amending starts from the saved rows.
    expect(crewRows(crewDraftsFrom(log.manpower, 10))).toEqual(log.manpower);
    expect(crewDraftsFrom(log.manpower, 10).map((draft) => draft.key)).toEqual([10, 11]);
  });

  it("offers the usual rate of each trade from the site's own latest report, then from other sites", () => {
    const today = todayISO();
    ok(addSiteLog({ projectId: site.project.id, date: addDays(today, -2), weather: 'clear', progress_en: 'a', progress_ar: 'أ', manpower: [{ trade: 'mason', count: 1, hours: 8, dailyRate: omr(9) }] }));
    ok(addSiteLog({ projectId: site.project.id, date: addDays(today, -1), weather: 'clear', progress_en: 'a', progress_ar: 'أ', manpower: [{ trade: 'mason', count: 1, hours: 8, dailyRate: omr(9.5) }] }));
    const other = project([['B.1', 1, 5000, 1000, 1000]]);
    as('site');
    ok(
      addSiteLog({
        projectId: other.project.id,
        weather: 'hot',
        progress_en: 'a',
        progress_ar: 'أ',
        manpower: [
          { trade: 'mason', count: 1, hours: 8, dailyRate: omr(11) },
          { trade: 'painter', count: 1, hours: 8, dailyRate: omr(8) },
        ],
      }),
    );
    const logs = getConstruction().siteLogs;
    expect(usualRates(logs, site.project.id)).toEqual({ mason: omr(9.5), painter: omr(8) });
    expect(usualRates(logs, other.project.id).mason).toBe(omr(11));
    // The crew a new report can copy is the latest report before its date.
    expect(previousLog(logs, site.project.id, today)?.date).toBe(addDays(today, -1));
    expect(previousLog(logs, site.project.id, addDays(today, -1))?.date).toBe(addDays(today, -2));
    expect(previousLog(logs, site.project.id, addDays(today, -2))).toBeUndefined();
    // And the period summary the screen charts counts both reports of the site.
    expect(siteManpowerSummary(getConstruction(), site.project.id, { from: addDays(today, -13), to: today }).logCount).toBe(2);
  });
});

describe('equipment totals by project', () => {
  beforeEach(() => resetAll());

  it('splits posted cost from the accrual of machines still on site and leaves requests out', () => {
    const today = todayISO();
    const a = project([['A.1', 1, 20000, 8000, 4000]], { startDate: addDays(today, -60) });
    const b = project([['B.1', 1, 20000, 8000, 4000]], { startDate: addDays(today, -60) });
    as('mgr');
    const machine = (code: string, rate: number) =>
      ok(addEquipment({ code, name_en: code, name_ar: code, type: 'mixer', ownership: 'owned', dailyRate: omr(rate) }));
    const mixer = machine('EQ-01', 6);
    const scaffold = machine('EQ-02', 12);
    const crane = machine('EQ-03', 120);

    // Ten days on site A, released yesterday: 10 × 6.
    const stay = ok(allocateEquipment({ equipmentId: mixer.id, projectId: a.project.id, from: addDays(today, -10) }));
    ok(releaseEquipment(stay.id, { date: addDays(today, -1) }));
    // Still on site A since four days ago: 5 days × 12 accrued (first and last day count).
    ok(allocateEquipment({ equipmentId: scaffold.id, projectId: a.project.id, from: addDays(today, -4) }));
    // On site B today only.
    ok(allocateEquipment({ equipmentId: crane.id, projectId: b.project.id }));
    // A request reserves nothing and costs nothing.
    as('site');
    ok(requestEquipment({ equipmentId: mixer.id, projectId: b.project.id, from: addDays(today, 3) }));

    const totals = equipmentTotalsByProject(equipmentAllocationRows(getConstruction()));
    expect(totals.map((row) => row.project.id)).toEqual([a.project.id, b.project.id]);
    expect(totals[0]).toMatchObject({ allocations: 2, onSite: 1, days: 15, posted: omr(60), accruing: omr(60), total: omr(120) });
    expect(totals[1]).toMatchObject({ allocations: 1, onSite: 1, days: 1, posted: 0, accruing: omr(120), total: omr(120) });
  });

  it('counts the days a machine has stayed past its planned last day', () => {
    expect(daysPastPlan(undefined, '2026-12-13')).toBe(0);
    expect(daysPastPlan('2026-12-13', '2026-12-13')).toBe(0);
    expect(daysPastPlan('2026-12-20', '2026-12-13')).toBe(0);
    expect(daysPastPlan('2026-12-10', '2026-12-13')).toBe(3);
  });
});

describe('subcontract roll-ups', () => {
  beforeEach(() => resetAll());

  it('totals work orders per subcontractor and across the register', () => {
    const { project: p } = project([['A.1', 1, 20000, 8000, 4000]]);
    as('qs');
    const sub = (name: string, vatRegistered: boolean) =>
      ok(addSubcontractor({ name_en: name, name_ar: name, trade_en: 'Works', trade_ar: 'أعمال', phone: '+968 9000 0000', vatRegistered }));
    const first = sub('First', true);
    const second = sub('Second', false);
    const idle = sub('Idle', false);
    const one = ok(createSubcontractOrder({ projectId: p.id, subcontractorId: first.id, value: omr(1000), retentionPct: 10, scope_en: 's', scope_ar: 'ن' }));
    const two = ok(createSubcontractOrder({ projectId: p.id, subcontractorId: first.id, value: omr(500), retentionPct: 5, scope_en: 's', scope_ar: 'ن' }));
    ok(createSubcontractOrder({ projectId: p.id, subcontractorId: second.id, value: omr(2000), retentionPct: 10, scope_en: 's', scope_ar: 'ن' }));
    // 400 gross at 10 % retention with 5 % VAT: payable 360 + 20 = 380; paid 100.
    const certificate = ok(certifySubcontractPayment(one.id, { grossAmount: omr(400), reference: 'INV-1' }));
    ok(recordSubcontractPayment(certificate.id, { amount: omr(100), method: 'bank_transfer' }));
    // 200 gross at 5 % retention with VAT: payable 190 + 10 = 200; unpaid.
    ok(certifySubcontractPayment(two.id, { grossAmount: omr(200), reference: 'INV-2' }));

    const summaries = subcontractSummaries(getConstruction());
    const rollups = subcontractorRollups(getConstruction().subcontractors, summaries);
    const of = (id: string) => rollups.find((row) => row.subcontractor.id === id)!;
    expect(of(first.id)).toMatchObject({ orders: 2, openOrders: 2, value: omr(1500), certified: omr(600), retentionBalance: omr(50), balance: omr(480) });
    expect(of(second.id)).toMatchObject({ orders: 1, openOrders: 1, value: omr(2000), certified: 0, retentionBalance: 0, balance: 0 });
    expect(of(idle.id)).toMatchObject({ orders: 0, openOrders: 0, value: 0, balance: 0 });

    expect(subcontractTotalsOf(summaries)).toEqual({
      value: omr(3500),
      certified: omr(600),
      retentionHeld: omr(50),
      retentionBalance: omr(50),
      paid: omr(100),
      balance: omr(480),
      unpaidCertificates: 2,
    });
  });
});

describe('address-bar parameters', () => {
  it('reads tabs, views and periods and falls back to the default for anything else', () => {
    expect(parseDiaryView('list')).toBe('list');
    expect(parseDiaryView('grid')).toBe('calendar');
    expect(parseDiaryView(null)).toBe('calendar');
    expect(parsePeriod('30')).toBe(30);
    expect(parsePeriod('60')).toBe(60);
    expect(parsePeriod('7')).toBe(14);
    expect(parseEquipmentTab('history')).toBe('history');
    expect(parseEquipmentTab('register')).toBe('register');
    expect(parseEquipmentTab('x')).toBe('board');
    expect(parseSubcontractTab('directory')).toBe('directory');
    expect(parseSubcontractTab('subcontractors')).toBe('directory');
    expect(parseSubcontractTab(null)).toBe('orders');
  });
});
