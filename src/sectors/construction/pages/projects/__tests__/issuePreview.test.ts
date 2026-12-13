/**
 * The issue form's preview must agree with the data layer's `issueRequisition` to the baisa and to the error
 * code: whatever the preview shows is what the store does.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayISO } from '@/core/date';
import { omr } from '@/core/money';
import {
  adjustStock,
  approveRequisition,
  createRequisition,
  getConstruction,
  issueRequisition,
  type Requisition,
} from '@/sectors/construction/data';
import { as, errorOf, fixture, ok, project, resetAll, type Fixture } from '@/sectors/construction/data/__tests__/helpers';
import { previewIssue } from '../issuePreview';
import { costSourcePath, groupBoqBySection, parseProjectTab } from '../lib';

let f: Fixture;
let mr: Requisition;

const current = () => getConstruction().requisitions.find((candidate) => candidate.id === mr.id)!;

beforeEach(() => {
  resetAll();
  f = fixture();
  const { project: p, items } = project([['A.1', 1, 20000, 8000, 4000]]);
  as('site');
  mr = ok(
    createRequisition({
      projectId: p.id,
      boqItemId: items[0]!.id,
      neededBy: addDays(todayISO(), 2),
      lines: [
        { skuId: f.cement.id, qty: 60 },
        { skuId: f.sand.id, qty: 12.5 },
      ],
    }),
  );
  as('mgr');
  ok(approveRequisition(mr.id));
  as('store');
});

describe('previewIssue', () => {
  it('with no quantities previews everything outstanding, exactly as the action issues it', () => {
    const preview = previewIssue(getConstruction(), current());
    expect(preview).toMatchObject({ total: omr(76.2 + 40), lineCount: 2, complete: true });
    expect(preview.error).toBeUndefined();
    expect(preview.lines.map((line) => [line.qty, line.onHand, line.stockAfter, line.unitCost, line.cost])).toEqual([
      [60, 1000, 940, omr(1.27), omr(76.2)],
      [12.5, 100, 87.5, omr(3.2), omr(40)],
    ]);

    const issued = ok(issueRequisition(mr.id));
    expect(issued.status).toBe('issued');
    expect(issued.issuedCost).toBe(preview.total);
    expect(issued.issues[0]!.lines.map((line) => [line.qty, line.stockBefore, line.stockAfter, line.unitCost, line.cost])).toEqual(
      preview.lines.map((line) => [line.qty, line.onHand, line.stockAfter, line.unitCost, line.cost]),
    );
  });

  it('previews a partial issue and what stays on the requisition', () => {
    const [cement] = current().lines;
    const quantities = [{ lineId: cement!.id, qty: 20 }];
    const preview = previewIssue(getConstruction(), current(), quantities);
    expect(preview).toMatchObject({ total: omr(25.4), lineCount: 1, complete: false });
    expect(preview.error).toBeUndefined();
    expect(preview.lines.map((line) => line.qty)).toEqual([20, 0]);

    const part = ok(issueRequisition(mr.id, quantities));
    expect(part).toMatchObject({ status: 'partially_issued', issuedCost: preview.total });

    // The balance is what the next preview offers.
    const next = previewIssue(getConstruction(), current());
    expect(next.lines.map((line) => [line.outstanding, line.qty])).toEqual([
      [40, 40],
      [12.5, 12.5],
    ]);
    expect(next.complete).toBe(true);
  });

  it('names the same refusal as the action', () => {
    const [cement, sand] = current().lines;
    const cases: { lineId: string; qty: number }[][] = [
      [{ lineId: cement!.id, qty: 61 }],
      [{ lineId: cement!.id, qty: 0 }],
      [],
      [{ lineId: 'unknown', qty: 1 }],
      [
        { lineId: cement!.id, qty: 5 },
        { lineId: cement!.id, qty: 5 },
      ],
    ];
    for (const quantities of cases) {
      expect(previewIssue(getConstruction(), current(), quantities).error).toBe(errorOf(issueRequisition(mr.id, quantities)));
    }
    expect(previewIssue(getConstruction(), current(), [{ lineId: cement!.id, qty: 61 }]).lines[0]!.error).toBe('exceeds_requested');

    // Most of the sand leaves the warehouse: the 12.5 m³ on the requisition can no longer be issued in full.
    as('mgr');
    ok(adjustStock(f.sand.id, -95, 'damaged'));
    as('store');
    const short = previewIssue(getConstruction(), current());
    expect(short.error).toBe('insufficient_stock:AGG-SND-W');
    expect(short.lines.map((line) => line.error)).toEqual([undefined, 'insufficient_stock:AGG-SND-W']);
    expect(errorOf(issueRequisition(mr.id))).toBe(short.error);

    // What is on hand can still go.
    const fits = [{ lineId: sand!.id, qty: 5 }];
    expect(previewIssue(getConstruction(), current(), fits).error).toBeUndefined();
    expect(ok(issueRequisition(mr.id, fits)).status).toBe('partially_issued');
  });
});

describe('presentation helpers', () => {
  it('groups BOQ rows by section with subtotals, keeping bill order', () => {
    const row = (code: string, section: string, amount: number) =>
      ({
        item: { id: code, code, section_en: section, section_ar: section, amount },
        workDone: amount / 2,
        budget: { material: 10, labor: 20, equipment: 30, subcontract: 40 },
        budgetTotal: 100,
        plannedMargin: amount - 100,
      }) as unknown as Parameters<typeof groupBoqBySection>[0][number];
    const groups = groupBoqBySection([row('A.1', 'Substructure', 1000), row('B.1', 'Finishes', 400), row('A.2', 'Substructure', 600)]);
    expect(groups.map((group) => [group.key, group.rows.length, group.amount, group.workDone, group.budget.total, group.plannedMargin])).toEqual([
      ['Substructure', 2, 1600, 800, 200, 1400],
      ['Finishes', 1, 400, 200, 100, 300],
    ]);
    expect(groups[0]!.budget).toMatchObject({ material: 20, labor: 40, equipment: 60, subcontract: 80 });
  });

  it('links a job-cost row to the screen of its source document', () => {
    expect(costSourcePath({ source: 'requisition', projectId: 'prj_1', refId: 'mr_9' })).toBe('requisitions?project=prj_1&mr=mr_9');
    expect(costSourcePath({ source: 'site_log', projectId: 'prj_1' })).toBe('site-logs?project=prj_1');
    expect(costSourcePath({ source: 'equipment', projectId: 'prj_1' })).toBe('equipment?project=prj_1');
    expect(costSourcePath({ source: 'subcontract', projectId: 'prj_1' })).toBe('subcontracts?project=prj_1');
    expect(costSourcePath({ source: 'expense', projectId: 'prj_1' })).toBeNull();
    expect(costSourcePath({ source: 'opening', projectId: 'prj_1' })).toBeNull();
  });

  it('reads the project tab from the address bar, with aliases', () => {
    expect(parseProjectTab(null)).toBe('overview');
    expect(parseProjectTab('boq')).toBe('boq');
    expect(parseProjectTab('BUDGET')).toBe('budget');
    expect(parseProjectTab('ledger')).toBe('costs');
    expect(parseProjectTab('nonsense')).toBe('overview');
  });
});
