/** Presentation helpers of the projects module. */
import { describe, expect, it } from 'vitest';
import { costSourcePath, groupBoqBySection, parseProjectTab } from '../lib';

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
    expect(costSourcePath({ source: 'site_log', projectId: 'prj_1', refId: 'log_4' })).toBe('site-logs?project=prj_1&log=log_4');
    expect(costSourcePath({ source: 'equipment', projectId: 'prj_1' })).toBe('equipment?project=prj_1&tab=history');
    expect(costSourcePath({ source: 'subcontract', projectId: 'prj_1' })).toBe('subcontracts?project=prj_1');
    const lookup = {
      equipmentAllocations: [{ id: 'eqa_2', equipmentId: 'eq_7' }],
      subcontractPayments: [{ id: 'spc_3', orderId: 'swo_5' }],
    } as unknown as Parameters<typeof costSourcePath>[1];
    expect(costSourcePath({ source: 'equipment', projectId: 'prj_1', refId: 'eqa_2' }, lookup)).toBe('equipment?project=prj_1&tab=history&machine=eq_7');
    expect(costSourcePath({ source: 'subcontract', projectId: 'prj_1', refId: 'spc_3' }, lookup)).toBe('subcontracts?project=prj_1&order=swo_5');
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
