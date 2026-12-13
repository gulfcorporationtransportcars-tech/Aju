import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Load the data layer the way a fresh browser tab does. */
async function boot() {
  vi.resetModules();
  const construction = await import('../index');
  const ledger = await import('@/core/ledger');
  const audit = await import('@/core/audit');
  const numbering = await import('@/core/numbering');
  const auth = await import('@/core/auth');
  const date = await import('@/core/date');
  return { construction, ledger, audit, numbering, auth, date };
}

describe('store — demo data on first load', () => {
  beforeEach(() => localStorage.clear());

  it('seeds the data set, the ledger, the audit trail and the document sequences', async () => {
    const { construction, ledger, audit, numbering, auth, date } = await boot();
    const data = construction.getConstruction();
    expect(data.seededOn).toBe(date.todayISO());
    expect(data.skus).toHaveLength(48);
    expect(data.projects).toHaveLength(4);
    expect(data.customers[0]).toMatchObject({ id: construction.WALK_IN_CUSTOMER_ID, walkIn: true });

    // Ledger: 23 months of baseline + this month's documents; categories registered as the right kinds.
    const state = ledger.useLedger.getState();
    expect(state.seededKeys).toEqual(expect.arrayContaining(['construction-baseline', 'construction-current']));
    const mine = state.entries.filter((e) => e.sector === 'construction');
    expect(mine.filter((e) => e.source === 'baseline')).toHaveLength(23 * 10);
    expect(mine.filter((e) => e.source === 'seed').length).toBeGreaterThan(20);
    expect(mine.find((e) => e.category === construction.LEDGER.MATERIAL_SALES)!.kind).toBe('revenue');
    expect(mine.find((e) => e.category === construction.LEDGER.SITE_LABOR)!.kind).toBe('direct_cost');
    expect(mine.find((e) => e.category === construction.LEDGER.SALARIES)!.kind).toBe('overhead');
    const monthStart = date.startOfMonth(date.todayISO());
    expect(mine.filter((e) => e.source === 'baseline').every((e) => e.date < monthStart)).toBe(true);

    // The month-to-date P&L of the ledger is what the screens derive from the documents.
    const pnl = construction.divisionPnl(state.entries);
    const invoices = data.invoices.filter((i) => i.status !== 'void' && i.date >= monthStart);
    const ipcs = data.ipcs.filter((i) => construction.isCertified(i) && i.certifiedDate! >= monthStart);
    expect(pnl.revenue).toBe(
      invoices.reduce((s, i) => s + i.totals.taxable + i.totals.exempt, 0) + ipcs.reduce((s, i) => s + i.thisGross, 0),
    );
    expect(pnl.outputVat).toBe(invoices.reduce((s, i) => s + i.totals.vat, 0) + ipcs.reduce((s, i) => s + i.vat, 0));
    // Today's voided counter sale left an original-plus-reversal pair, as a live void does.
    const reversal = mine.find((e) => e.reversalOf);
    expect(reversal).toBeDefined();
    expect(mine.find((e) => e.id === reversal!.reversalOf)).toMatchObject({ ref: reversal!.ref, amount: -reversal!.amount });
    expect(data.invoices.find((i) => i.number === reversal!.ref)!.status).toBe('void');
    const typical = ledger.profitAndLoss(state.entries, { sector: 'construction', to: date.addDays(monthStart, -1) });
    expect(typical.grossMarginPct).toBeGreaterThan(10);
    expect(typical.netProfit).toBeGreaterThan(0);

    // Audit history is in place and the chain verifies.
    expect(audit.useAudit.getState().seededKeys).toContain('construction-seed');
    expect(audit.useAudit.getState().entries.filter((e) => e.workspace === 'construction').length).toBeGreaterThanOrEqual(12);
    expect(audit.verifyAuditChain().valid).toBe(true);

    // New documents continue after the seeded numbers.
    const year = Number(date.todayISO().slice(0, 4));
    const highest = (prefix: string, numbers: string[]) =>
      Math.max(0, ...numbers.filter((n) => n.startsWith(`${prefix}-${year}-`)).map((n) => Number(n.split('-').pop())));
    const lastInvoice = highest('SINV', data.invoices.map((i) => i.number));
    expect(numbering.peekDocNumber('SINV')).toBe(numbering.formatDocNumber('SINV', year, lastInvoice + 1));
    expect(numbering.peekDocNumber('SO')).toBe(numbering.formatDocNumber('SO', year, highest('SO', data.salesOrders.map((o) => o.number)) + 1));
    expect(numbering.peekDocNumber('MR')).toBe(numbering.formatDocNumber('MR', year, highest('MR', data.requisitions.map((r) => r.number)) + 1));

    const signedIn = auth.login('construction', 'CN-2002', 'Sales@2026');
    expect(signedIn.ok).toBe(true);
    const cement = data.skus.find((s) => s.code === 'CEM-OPC-50')!;
    const sale = construction.counterSale({ lines: [{ skuId: cement.id, unit: 'bag', qty: 5 }], payment: { method: 'cash' } });
    expect(sale.ok && sale.value.number).toBe(numbering.formatDocNumber('SINV', year, lastInvoice + 1));
    expect(construction.getConstruction().skus.find((s) => s.id === cement.id)!.stockQty).toBe(cement.stockQty - 5);

    // A refused action consumes no number.
    const refused = construction.counterSale({ lines: [{ skuId: cement.id, unit: 'bag', qty: 1_000_000 }], payment: { method: 'cash' } });
    expect(refused).toEqual({ ok: false, error: 'insufficient_stock:CEM-OPC-50' });
    expect(numbering.peekDocNumber('SINV')).toBe(numbering.formatDocNumber('SINV', year, lastInvoice + 2));
  });

  it('never reuses a document number, even if the shared counters are lost', async () => {
    const { construction, numbering, auth, date } = await boot();
    const data = construction.getConstruction();
    const year = Number(date.todayISO().slice(0, 4));
    const highest = Math.max(...data.invoices.filter((i) => i.number.startsWith(`SINV-${year}-`)).map((i) => Number(i.number.split('-').pop())));
    numbering.useNumbering.setState({ counters: {} });
    expect(numbering.peekDocNumber('SINV')).toBe(numbering.formatDocNumber('SINV', year, 1));
    expect(auth.login('construction', 'CN-2002', 'Sales@2026').ok).toBe(true);
    const cement = data.skus.find((s) => s.code === 'CEM-OPC-50')!;
    const sale = construction.counterSale({ lines: [{ skuId: cement.id, unit: 'bag', qty: 1 }], payment: { method: 'cash' } });
    expect(sale.ok && sale.value.number).toBe(numbering.formatDocNumber('SINV', year, highest + 1));
    // The counter has caught up with the data.
    expect(numbering.peekDocNumber('SINV')).toBe(numbering.formatDocNumber('SINV', year, highest + 2));
  });

  it('rehydrates from storage without re-seeding or losing anything', async () => {
    const first = await boot();
    const before = JSON.stringify(first.construction.getConstruction());
    const ledgerCount = first.ledger.useLedger.getState().entries.length;
    const auditCount = first.audit.useAudit.getState().entries.length;
    const stored = localStorage.getItem('darwas:v1:construction')!;
    expect(stored.length).toBeLessThan(1_000_000); // budget: well under 1.5 MB

    const second = await boot();
    expect(second.construction.useConstruction).not.toBe(first.construction.useConstruction);
    expect(JSON.stringify(second.construction.getConstruction())).toBe(before);
    expect(second.ledger.useLedger.getState().entries).toHaveLength(ledgerCount);
    expect(second.audit.useAudit.getState().entries).toHaveLength(auditCount);
    expect(second.audit.verifyAuditChain().valid).toBe(true);
  });

  it('starts empty after a reset, with only the walk-in customer', async () => {
    const { construction } = await boot();
    construction.resetConstructionData();
    const data = construction.getConstruction();
    expect(data.skus).toHaveLength(0);
    expect(data.customers).toHaveLength(1);
    expect(data.seededOn).not.toBeNull();
  });
});
