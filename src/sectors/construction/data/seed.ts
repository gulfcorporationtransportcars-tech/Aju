/**
 * Demo data of the Building Materials & Construction division.
 *
 * The seed is not a table of hand-written records: it REPLAYS the same
 * business rules the live store uses (`actions/*`) against a historical
 * clock, signed in as the demo users. Quotations become orders, challans
 * deduct stock, GRNs move the average cost, requisitions post job cost, IPCs
 * are computed from BOQ progress — so every seeded figure reconciles with
 * the documents behind it, and the ledger postings of the current month are
 * exactly the postings those documents made.
 *
 * Everything is deterministic (`seededTools`) and dated relative to today.
 */
import type { AuditEvent } from '@/core/audit';
import { DEMO_ACCOUNTS } from '@/core/auth/seed';
import { COMPANY } from '@/core/company';
import { addDays, atOmanTime, endOfMonth, fiscalYearOf, omanWeekday, startOfMonth, todayISO } from '@/core/date';
import { buildMonthlyBaseline, type LedgerInput } from '@/core/ledger';
import { seededTools } from '@/core/lib/ids';
import { omr, percentOf, roundBaisa } from '@/core/money';
import type { Baisa, ISODate, Result } from '@/core/types';
import * as billing from './actions/billing';
import * as contracting from './actions/contracting';
import * as procurement from './actions/procurement';
import * as trading from './actions/trading';
import { LEDGER, SECTOR } from './ledger';
import { COUNTER_BASKET, SEED_SKUS } from './seed/catalog';
import { SEED_CUSTOMERS, SEED_EQUIPMENT, SEED_SUBCONTRACTORS, SEED_SUPPLIERS } from './seed/parties';
import {
  BOUNDARY,
  BOUNDARY_IPC_PROGRESS,
  COMMERCIAL,
  COMMERCIAL_IPC_PROGRESS,
  FITOUT,
  VILLA,
  VILLA_IPC_PROGRESS,
  type SeedProject,
} from './seed/projects';
import { STANDARD_QUOTATION_TERMS } from './messages';
import { WALK_IN_CUSTOMER, emptyConstructionData } from './state';
import { Tx, type Actor, type TxEnv } from './tx';
import type {
  BilingualReason,
  BudgetType,
  ConstructionData,
  CostType,
  EquipmentAllocation,
  Ipc,
  ManpowerRow,
  PaymentMethod,
  Project,
  ProjectCost,
  PurchaseOrder,
  Quotation,
  Requisition,
  SalesInvoice,
  SalesOrder,
  SubcontractOrder,
  SubcontractPayment,
  Trade,
  Unit,
  VariationOrder,
  Weather,
} from './types';
import { BARCODE_PREFIX, makeEan13 } from './units';

export interface SeedBundle {
  data: ConstructionData;
  /** Ledger postings of the seeded documents dated in the current month, plus month-to-date overhead accruals. */
  ledger: LedgerInput[];
  /** A short, plausible slice of history for the audit trail. */
  audits: AuditEvent[];
  /** Last document sequence used per prefix and fiscal year (for `ensureDocSequence`). */
  sequences: { prefix: string; year: number; last: number }[];
  /**
   * Documents of the current month the history voided: `ledger` carries their original postings, and the store
   * reverses them by reference right after seeding (`reverseLedgerByRef`), exactly as a live void does — so the
   * ledger holds an original-plus-reversal pair. `by` is the employee who voided it.
   */
  reversals: { ref: string; memo: { en: string; ar: string }; by: string }[];
  /** Steps that failed while replaying — always empty for a healthy seed (asserted by the tests). */
  errors: string[];
}

/** Day (relative to today) the warehouse went live on the system with its opening stock count. */
const OPENING_DAY = -125;
const DRY_OPENING = 10_000_000;

type Who = 'mgr' | 'sales' | 'proc' | 'store' | 'site' | 'qs';
const EMPLOYEE: Record<Who, string> = {
  mgr: 'CN-2001',
  sales: 'CN-2002',
  proc: 'CN-2003',
  store: 'CN-2004',
  site: 'CN-2005',
  qs: 'CN-2006',
};

/** Where each document sequence stood when the system went live (so numbers read like a going concern). */
const SEQUENCE_BASE: Record<string, number> = {
  QT: 212, SO: 187, DC: 243, SINV: 2140, PO: 96, GRN: 91, BILL: 91, ADJ: 14, MR: 58, PEX: 37, EQA: 31, SWO: 9, SPC: 22, VO: 4, PRJ: 2,
};

const DAILY_RATE: Record<Trade, Baisa> = {
  foreman: omr(12),
  mason: omr(9.5),
  carpenter: omr(9),
  steel_fixer: omr(8.5),
  labourer: omr(5.5),
  electrician: omr(9.5),
  plumber: omr(9),
  painter: omr(8),
  operator: omr(10),
};

interface Step {
  day: number;
  minute: number;
  seq: number;
  who: Who;
  label: string;
  run: () => void;
}

function must<T>(result: Result<T, string>): T {
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/** One replay of the whole scenario. `openings` = opening stock per SKU code (null → dry run with unlimited stock). */
function replay(openings: Map<string, number> | null, today: ISODate, realNow: number) {
  const clock = { today, now: new Date(realNow).toISOString(), who: 'mgr' as Who };
  const actors = new Map<string, Actor>();
  for (const account of DEMO_ACCOUNTS) {
    actors.set(account.employeeId, { id: account.employeeId, role: account.role, name_en: account.name_en, name_ar: account.name_ar });
  }
  const counters = new Map<string, number>();
  const openingYear = fiscalYearOf(addDays(today, OPENING_DAY));
  const env: TxEnv = {
    mode: 'seed',
    today: () => clock.today,
    now: () => clock.now,
    actor: () => actors.get(EMPLOYEE[clock.who]) ?? null,
    vat: () => ({ vatEnabled: true, ratePct: COMPANY.defaultVatPct }),
    lastSeq: (prefix, year) => (year > openingYear ? 0 : (SEQUENCE_BASE[prefix] ?? 0)),
    id: (prefix) => {
      const next = (counters.get(prefix) ?? 0) + 1;
      counters.set(prefix, next);
      return `${prefix}_${next}`;
    },
    verifyManagerPin: () => null,
  };
  const tx = new Tx(emptyConstructionData(), env);
  // The walk-in counter customer has been on file since the warehouse went live.
  tx.put('customers', { ...WALK_IN_CUSTOMER, createdAt: atOmanTime(addDays(today, OPENING_DAY), 6, 0) });
  const tools = seededTools(4263);
  const steps: Step[] = [];
  const errors: string[] = [];

  const at = (day: number, hhmm: number, who: Who, label: string, run: () => void): void => {
    steps.push({ day, minute: Math.floor(hhmm / 100) * 60 + (hhmm % 100), seq: steps.length, who, label, run });
  };
  const date = (day: number): ISODate => addDays(today, day);
  const isFriday = (day: number) => omanWeekday(date(day)) === 5;

  /* ------------------------------ master data ----------------------------- */

  const skuId = new Map<string, string>();
  const customerId = new Map<string, string>();
  const supplierId = new Map<string, string>();
  const subcontractorId = new Map<string, string>();
  const equipmentId = new Map<string, string>();
  const projects = new Map<string, Project>();
  const boqId = new Map<string, string>();
  const sku = (code: string) => skuId.get(code)!;
  const boq = (projectKey: string, code: string) => boqId.get(`${projectKey}/${code}`)!;

  at(OPENING_DAY, 600, 'mgr', 'catalog', () => {
    SEED_SKUS.forEach((s, index) => {
      const created = must(
        trading.addSku(tx, {
          code: s.code,
          barcode: makeEan13(`${BARCODE_PREFIX}${String(100 + index * 3).padStart(7, '0')}`),
          name_en: s.name_en,
          name_ar: s.name_ar,
          category: s.category,
          baseUnit: s.baseUnit,
          units: s.units.map(([unit, factor], j) => ({
            unit,
            factor,
            ...(unit === 'pallet' || unit === 'bundle' || unit === 'carton' || unit === 'box'
              ? { barcode: makeEan13(`${BARCODE_PREFIX}${String(5000 + index * 10 + j).padStart(7, '0')}`) }
              : {}),
          })),
          retailPrice: omr(s.retail),
          wholesalePrice: omr(s.wholesale),
          cost: omr(s.cost),
          openingQty: openings ? (openings.get(s.code) ?? 0) : DRY_OPENING,
          minStock: s.minStock,
          reorderQty: s.reorderQty,
          bin: s.bin,
        }),
      );
      skuId.set(s.code, created.id);
    });
  });

  at(OPENING_DAY, 630, 'mgr', 'customers', () => {
    for (const c of SEED_CUSTOMERS) {
      const created = must(
        trading.addCustomer(tx, {
          name_en: c.name_en,
          name_ar: c.name_ar,
          address_en: c.address_en,
          address_ar: c.address_ar,
          type: c.type,
          priceTier: c.priceTier,
          phone: c.phone,
          ...(c.contactName ? { contactName: c.contactName, contactName_en: c.contactName, ...(c.contactName_ar ? { contactName_ar: c.contactName_ar } : {}) } : {}),
          ...(c.cr ? { cr: c.cr } : {}),
          ...(c.vatin ? { vatin: c.vatin } : {}),
          creditLimit: omr(c.creditLimit),
          paymentTermsDays: c.paymentTermsDays,
        }),
      );
      customerId.set(c.key, created.id);
    }
  });

  at(OPENING_DAY, 700, 'proc', 'suppliers', () => {
    for (const s of SEED_SUPPLIERS) {
      const created = must(
        procurement.addSupplier(tx, {
          name_en: s.name_en,
          name_ar: s.name_ar,
          address_en: s.address_en,
          address_ar: s.address_ar,
          phone: s.phone,
          email: s.email,
          contactName: s.contactName,
          contactName_en: s.contactName,
          contactName_ar: s.contactName_ar,
          cr: s.cr,
          vatin: s.vatin,
          vatRegistered: true,
          paymentTermsDays: s.paymentTermsDays,
          categories: [...s.categories],
          leadTimeDays: s.leadTimeDays,
        }),
      );
      supplierId.set(s.key, created.id);
    }
  });

  // Overlapping supplier price lists: the usual source sells at our cost, the others a little above
  // (or, now and then, below with a longer lead time) so the comparison has something to say.
  SEED_SKUS.forEach((s, index) => {
    const sources = SEED_SUPPLIERS.filter((sup) => sup.categories.includes(s.category));
    const primary = index % sources.length;
    sources.forEach((sup, j) => {
      let multiplier = 1;
      let extraLead = tools.int(0, 1);
      if (j !== primary) {
        if (tools.chance(0.3)) {
          multiplier = tools.float(0.965, 0.99);
          extraLead = tools.int(3, 6);
        } else multiplier = tools.float(1.015, 1.075);
      }
      const unitCost = Math.max(5, Math.round((s.cost * multiplier * 1000) / 5) * 5);
      const pack = s.units[0]?.[1] ?? 1;
      const moq = Math.max(pack, Math.round((s.reorderQty * tools.pick([0.1, 0.25, 0.5])) / pack) * pack);
      const day = j === primary ? OPENING_DAY : -tools.int(6, 96);
      at(day, 800 + j, 'proc', `price ${s.code}`, () => {
        must(
          procurement.setSupplierPrice(tx, {
            supplierId: supplierId.get(sup.key)!,
            skuId: sku(s.code),
            unitCost,
            minOrderQty: moq,
            leadTimeDays: sup.leadTimeDays + extraLead,
          }),
        );
      });
    });
  });

  at(-312, 800, 'mgr', 'equipment', () => {
    for (const e of SEED_EQUIPMENT) {
      const created = must(
        contracting.addEquipment(tx, {
          code: e.code,
          name_en: e.name_en,
          name_ar: e.name_ar,
          type: e.type,
          ownership: e.ownership,
          dailyRate: omr(e.dailyRate),
          ...(e.plate ? { plate: e.plate } : {}),
          ...(e.rentedFrom ? { rentedFrom: e.rentedFrom } : {}),
        }),
      );
      equipmentId.set(e.code, created.id);
    }
    for (const s of SEED_SUBCONTRACTORS) {
      const created = must(
        contracting.addSubcontractor(tx, {
          name_en: s.name_en,
          name_ar: s.name_ar,
          trade_en: s.trade_en,
          trade_ar: s.trade_ar,
          phone: s.phone,
          contactName: s.contactName,
          contactName_en: s.contactName,
          contactName_ar: s.contactName_ar,
          cr: s.cr,
          vatRegistered: s.vatRegistered,
        }),
      );
      subcontractorId.set(s.key, created.id);
    }
  });

  /* ------------------------------ sales chain ----------------------------- */

  type LineSpec = readonly [code: string, unit: Unit, qty: number, discountPct?: number];
  const salesLines = (lines: readonly LineSpec[]) =>
    lines.map(([code, unit, qty, discountPct]) => ({ skuId: sku(code), unit, qty, ...(discountPct ? { discountPct } : {}) }));

  const TRUCKS = [
    { plate: '7214 AS', driver: 'عبدالله العريمي' },
    { plate: '3390 BD', driver: 'Mohammed Iqbal' },
    { plate: '9056 RK', driver: 'سالم الجعفري' },
  ];
  const RECEIVERS = ['أمين مخزن الموقع', 'م. ناصر', 'راشد (مراقب العمال)', 'عمران (مشرف الموقع)', 'المالك'];
  const bankRef = () => `TRF-${tools.int(100000, 999999)}`;

  interface OrderSpec {
    d: number;
    cust: string;
    lpo?: string;
    lines: readonly LineSpec[];
    /** Raise it through a quotation created on this day. */
    quote?: number;
    /** Deliveries: day and delivered quantity per line (0 = not on this challan). */
    del?: readonly { d: number; q: readonly number[] }[];
    /** Invoices: each takes every challan not yet invoiced on that day. */
    inv?: readonly { d: number; type: 'cash' | 'credit'; pay?: readonly { d: number; f: number }[]; method?: PaymentMethod }[];
    /** Created by the manager with a credit-limit override. */
    override?: boolean;
    cancel?: { d: number; reason: BilingualReason };
  }

  const order = (spec: OrderSpec): void => {
    const ref: { quotation?: Quotation; order?: SalesOrder } = {};
    const who: Who = spec.override ? 'mgr' : 'sales';
    const approval = spec.override ? { managerOverride: true } : undefined;
    if (spec.quote !== undefined) {
      at(spec.quote, 1000, 'sales', `quotation ${spec.cust}`, () => {
        ref.quotation = must(
          trading.createQuotation(tx, {
            customerId: customerId.get(spec.cust)!,
            validUntil: addDays(tx.today, 14),
            lines: salesLines(spec.lines),
            notes: STANDARD_QUOTATION_TERMS,
          }),
        );
      });
      at(spec.quote, 1040, 'sales', `send quotation ${spec.cust}`, () => {
        must(trading.sendQuotation(tx, ref.quotation!.id));
      });
      at(spec.d, 930, who, `accept quotation ${spec.cust}`, () => {
        ref.order = must(trading.acceptQuotation(tx, ref.quotation!.id, { ...(spec.lpo ? { lpoNumber: spec.lpo } : {}) }, approval));
      });
    } else {
      at(spec.d, 930, who, `order ${spec.cust}`, () => {
        ref.order = must(
          trading.createSalesOrder(
            tx,
            { customerId: customerId.get(spec.cust)!, lines: salesLines(spec.lines), ...(spec.lpo ? { lpoNumber: spec.lpo } : {}) },
            approval,
          ),
        );
      });
    }
    (spec.del ?? []).forEach((delivery, index) => {
      at(delivery.d, 745 + index * 100 + 300, 'store', `challan ${spec.cust}`, () => {
        const truck = tools.pick(TRUCKS);
        const lines = ref.order!.lines
          .map((line, i) => ({ lineId: line.id, qty: delivery.q[i] ?? 0 }))
          .filter((l) => l.qty > 0);
        must(
          trading.createDeliveryChallan(tx, ref.order!.id, lines, {
            vehiclePlate: truck.plate,
            driverName: truck.driver,
            receiverName: tools.pick(RECEIVERS),
          }),
        );
      });
    });
    (spec.inv ?? []).forEach((inv) => {
      const made: { invoice?: SalesInvoice } = {};
      at(inv.d, 1500, 'sales', `invoice ${spec.cust}`, () => {
        made.invoice = must(
          trading.createInvoiceFromOrder(tx, ref.order!.id, {
            paymentType: inv.type,
            ...(inv.method ? { paymentMethod: inv.method } : {}),
          }),
        );
      });
      (inv.pay ?? []).forEach((pay) => {
        at(pay.d, 1310, 'sales', `payment ${spec.cust}`, () => {
          const current = tx.find('invoices', made.invoice!.id)!;
          const balance = current.totals.total - current.paidAmount;
          const amount = pay.f >= 1 ? balance : Math.min(balance, Math.round((current.totals.total * pay.f) / 50_000) * 50_000);
          must(trading.recordCustomerPayment(tx, current.id, { amount, method: 'bank_transfer', reference: bankRef() }));
        });
      });
    });
    if (spec.cancel) {
      const cancel = spec.cancel;
      at(cancel.d, 1100, 'sales', `cancel order ${spec.cust}`, () => {
        must(trading.cancelSalesOrder(tx, ref.order!.id, cancel.reason));
      });
    }
  };

  // Older, closed business — gives the receivables their aging spread.
  order({ d: -123, cust: 'ashkharah', lpo: 'AT-PO-0741', lines: [['BLK-H6', 'pallet', 60], ['CEM-OPC-50', 'ton', 15], ['PNT-PTY-25', 'bag', 60], ['PNT-EMU-18', 'drum', 30]], del: [{ d: -122, q: [60, 15, 60, 30] }], inv: [{ d: -122, type: 'credit', pay: [{ d: -100, f: 0.7 }] }] });
  order({ d: -112, cust: 'wadi', lpo: 'WBK/LPO/198', lines: [['CEM-OPC-50', 'ton', 60], ['BLK-H8', 'pallet', 90], ['STL-RB-12', 'ton', 8]], del: [{ d: -111, q: [60, 90, 8] }], inv: [{ d: -111, type: 'credit', pay: [{ d: -70, f: 0.4 }] }] });
  order({ d: -104, cust: 'wadi', lpo: 'WBK/LPO/203', lines: [['AGG-SND-W', 'trip', 9], ['AGG-20', 'trip', 8], ['CEM-SRC-50', 'ton', 30]], del: [{ d: -103, q: [9, 8, 30] }], inv: [{ d: -103, type: 'credit' }] });
  order({ d: -88, cust: 'jaalan', lpo: 'JCE/LPO/0987', lines: [['STL-RB-10', 'ton', 9], ['STL-RB-08', 'ton', 5], ['STL-BRC-A142', 'sheet', 60], ['STL-BW-25', 'roll', 15]], del: [{ d: -87, q: [9, 5, 60, 15] }], inv: [{ d: -87, type: 'credit', pay: [{ d: -50, f: 0.5 }] }] });
  order({ d: -66, cust: 'sharqiyah', lpo: 'ASC/LPO/2188', lines: [['CEM-OPC-50', 'ton', 90], ['STL-RB-16', 'ton', 9], ['TMB-PLY-18', 'sheet', 120]], del: [{ d: -65, q: [90, 9, 120] }], inv: [{ d: -65, type: 'credit', pay: [{ d: -33, f: 1 }] }] });
  order({ d: -47, cust: 'rasalhadd', lpo: 'RHD/PO/4398', lines: [['BLK-H8', 'pallet', 150], ['BLK-S8', 'pallet', 30], ['AGG-SND-W', 'trip', 8], ['CEM-OPC-50', 'ton', 45]], del: [{ d: -46, q: [150, 30, 8, 45] }], inv: [{ d: -46, type: 'credit' }] });
  order({ d: -40, cust: 'bilad', lpo: 'BSB-0331', lines: [['ELC-CBL-2.5', 'roll', 60], ['ELC-CBL-4', 'roll', 30], ['ELC-CND-20', 'bundle', 30], ['ELC-BOX-3X3', 'box', 15], ['ELC-MCB-20', 'box', 8], ['PLB-PPR-25', 'bundle', 12]], del: [{ d: -39, q: [60, 30, 30, 15, 8, 12] }], inv: [{ d: -39, type: 'credit', pay: [{ d: -8, f: 1 }] }] });

  // The last 30 days.
  order({ d: -29, quote: -31, cust: 'sharqiyah', lpo: 'ASC/LPO/2231', lines: [['CEM-OPC-50', 'ton', 120], ['STL-RB-12', 'ton', 15], ['STL-RB-16', 'ton', 8], ['STL-BW-25', 'roll', 18]], del: [{ d: -28, q: [120, 15, 8, 18] }], inv: [{ d: -28, type: 'credit', pay: [{ d: -5, f: 0.5 }] }] });
  order({ d: -27, cust: 'qalhat', lpo: 'QCS-PO-0917', lines: [['BLK-H8', 'pallet', 220], ['BLK-H6', 'pallet', 90], ['CEM-SRC-50', 'ton', 60], ['AGG-SND-W', 'trip', 12]], del: [{ d: -26, q: [120, 90, 60, 0] }, { d: -25, q: [100, 0, 0, 12] }], inv: [{ d: -25, type: 'credit' }] });
  order({ d: -25, cust: 'hamood', lines: [['BLK-H8', 'pallet', 30], ['CEM-OPC-50', 'ton', 12], ['STL-RB-12', 'ton', 1], ['AGG-SND-W', 'trip', 2]], del: [{ d: -24, q: [30, 12, 1, 2] }], inv: [{ d: -24, type: 'cash' }] });
  order({ d: -23, quote: -26, cust: 'jaalan', lpo: 'JCE/LPO/1042', lines: [['STL-RB-12', 'ton', 12], ['STL-RB-10', 'ton', 8], ['TMB-PLY-18', 'sheet', 150], ['TMB-WW-2X4', 'bundle', 6]], del: [{ d: -22, q: [12, 8, 150, 6] }], inv: [{ d: -22, type: 'credit' }] });
  order({ d: -21, cust: 'ashkharah', lpo: 'AT-PO-0778', lines: [['PNT-EMU-18', 'drum', 40], ['PNT-WSH-18', 'drum', 20], ['PNT-PRM-18', 'drum', 25], ['PNT-PTY-25', 'bag', 60], ['PNT-ENM-3.6', 'carton', 12]], del: [{ d: -20, q: [40, 20, 25, 60, 12] }], inv: [{ d: -20, type: 'credit' }] });
  order({ d: -19, cust: 'rasalhadd', lpo: 'RHD/PO/4471', lines: [['CEM-OPC-50', 'ton', 150], ['CEM-SRC-50', 'ton', 45], ['STL-RB-16', 'ton', 12], ['STL-RB-20', 'ton', 6], ['AGG-20', 'trip', 15]], del: [{ d: -18, q: [90, 45, 12, 6, 15] }, { d: -12, q: [60, 0, 0, 0, 0] }], inv: [{ d: -17, type: 'credit' }, { d: -12, type: 'credit' }] });
  order({ d: -17, cust: 'carpentry', lines: [['TMB-PLY-12', 'sheet', 60], ['TMB-WW-2X2', 'bundle', 2], ['HDW-NL-3', 'carton', 3]], del: [{ d: -17, q: [60, 2, 3] }], inv: [{ d: -17, type: 'cash', method: 'card' }] });
  order({ d: -16, cust: 'bilad', lpo: 'BSB-0356', lines: [['PLB-PVC-4', 'length', 90], ['PLB-PVC-2', 'length', 120], ['PLB-PPR-25', 'bundle', 18], ['PLB-ELB-4', 'box', 8], ['PLB-GV-1', 'box', 6], ['PLB-TNK-500', 'pcs', 6]], del: [{ d: -15, q: [90, 120, 18, 8, 6, 6] }], inv: [{ d: -15, type: 'credit', pay: [{ d: -2, f: 1 }] }] });
  order({ d: -14, cust: 'sharqiyah', lpo: 'ASC/LPO/2254', lines: [['BLK-H8', 'pallet', 300], ['BLK-H4', 'pallet', 60], ['CEM-OPC-50', 'ton', 75], ['AGG-SND-P', 'trip', 9]], del: [{ d: -13, q: [220, 60, 75, 9] }], inv: [{ d: -13, type: 'credit' }] });
  order({ d: -13, cust: 'hamood', lines: [['CEM-TA-25', 'pallet', 2], ['CEM-WHT-25', 'bag', 12], ['PLB-PVC-4', 'length', 14], ['PLB-ELB-4', 'pcs', 20]], del: [{ d: -13, q: [2, 12, 14, 20] }], inv: [{ d: -13, type: 'cash' }] });
  order({ d: -12, cust: 'ashkharah', lpo: 'AT-PO-0785', lines: [['BLK-H4', 'pallet', 20], ['CEM-OPC-50', 'ton', 10]], cancel: { d: -11, reason: { en: 'Customer postponed the project and withdrew the LPO', ar: 'أجّل العميل المشروع وسحب أمر الشراء' } } });
  order({ d: -11, cust: 'qalhat', lpo: 'QCS-PO-0931', lines: [['STL-RB-12', 'ton', 9], ['STL-RB-10', 'ton', 6], ['STL-BRC-A142', 'sheet', 90], ['CEM-OPC-50', 'ton', 60]], del: [{ d: -10, q: [9, 6, 90, 60] }], inv: [{ d: -9, type: 'credit' }] });
  order({ d: -10, cust: 'ashkharah', lpo: 'AT-PO-0792', override: true, lines: [['BLK-H6', 'pallet', 180], ['BLK-H4', 'pallet', 80], ['CEM-OPC-50', 'ton', 25]], del: [{ d: -9, q: [180, 80, 25] }], inv: [{ d: -9, type: 'credit' }] });
  order({ d: -10, cust: 'tiwi', lines: [['PLB-PVC-2', 'length', 60], ['PLB-GV-1', 'box', 3], ['PLB-PPR-25', 'bundle', 8]], del: [{ d: -10, q: [60, 3, 8] }], inv: [{ d: -10, type: 'cash' }] });
  order({ d: -8, cust: 'wadi', lpo: 'WBK/LPO/212', lines: [['CEM-OPC-50', 'ton', 15], ['BLK-H6', 'pallet', 40]] });
  order({ d: -7, cust: 'tiwi', lines: [['PLB-PPR-25', 'bundle', 14], ['ELC-CBL-2.5', 'roll', 30], ['ELC-MCB-20', 'box', 6], ['ELC-CND-20', 'bundle', 12], ['ELC-BOX-3X3', 'box', 8]], del: [{ d: -7, q: [14, 30, 6, 12, 8] }], inv: [{ d: -7, type: 'cash', method: 'card' }] });
  order({ d: -6, quote: -9, cust: 'jaalan', lpo: 'JCE/LPO/1055', lines: [['AGG-20', 'trip', 18], ['AGG-10', 'trip', 9], ['AGG-SUB', 'trip', 15], ['AGG-SND-W', 'trip', 6]], del: [{ d: -5, q: [18, 9, 15, 0] }] });
  order({ d: -6, cust: 'sharqiyah', lpo: 'ASC/LPO/2262', lines: [['CEM-SRC-50', 'ton', 45], ['STL-BRC-A142', 'sheet', 60], ['STL-BW-25', 'roll', 15]], del: [{ d: -6, q: [45, 60, 15] }], inv: [{ d: -5, type: 'credit' }] });
  order({ d: -5, cust: 'qalhat', lpo: 'QCS-PO-0944', lines: [['STL-RB-16', 'ton', 8], ['STL-RB-12', 'ton', 4], ['TMB-PLY-18', 'sheet', 90], ['TMB-WW-2X2', 'bundle', 4], ['HDW-NL-3', 'carton', 6]] });
  order({ d: -4, cust: 'sharqiyah', lpo: 'ASC/LPO/2269', lines: [['CEM-OPC-50', 'ton', 60], ['CEM-TA-25', 'pallet', 4], ['CEM-WHT-25', 'bag', 40]] });
  order({ d: -3, cust: 'rasalhadd', lpo: 'RHD/PO/4502', lines: [['BLK-INT-6', 'pallet', 45], ['BLK-S8', 'pallet', 30], ['HDW-DPM-1000', 'roll', 15], ['HDW-WPM-4', 'roll', 60]], del: [{ d: -2, q: [45, 30, 15, 60] }] });
  order({ d: -2, cust: 'bilad', lpo: 'BSB-0371', lines: [['PNT-WSH-18', 'drum', 15], ['PNT-PTY-25', 'bag', 60], ['PNT-ENM-3.6', 'carton', 9], ['HDW-SHV', 'pcs', 30], ['HDW-WB-85', 'pcs', 8], ['HDW-CD-9', 'box', 6]] });
  order({ d: -1, quote: -2, cust: 'saif', lines: [['BLK-H8', 'pallet', 20], ['CEM-OPC-50', 'ton', 8], ['STL-RB-10', 'ton', 1], ['AGG-SND-W', 'trip', 1]] });

  // Quotations that did not (yet) become orders: two sent and still valid, one draft, one rejected, two expired.
  const quote = (d: number, cust: string, validDays: number, lines: readonly LineSpec[], then: 'sent' | 'draft' | { rejectDay: number; reason: BilingualReason }) => {
    const ref: { quotation?: Quotation } = {};
    at(d, 1100, 'sales', `quotation ${cust}`, () => {
      ref.quotation = must(
        trading.createQuotation(tx, {
          customerId: customerId.get(cust)!,
          validUntil: addDays(tx.today, validDays),
          lines: salesLines(lines),
          notes: STANDARD_QUOTATION_TERMS,
        }),
      );
    });
    if (then === 'draft') return;
    at(d, 1130, 'sales', `send quotation ${cust}`, () => {
      must(trading.sendQuotation(tx, ref.quotation!.id));
    });
    if (then !== 'sent') {
      at(then.rejectDay, 1000, 'sales', `reject quotation ${cust}`, () => {
        must(trading.rejectQuotation(tx, ref.quotation!.id, then.reason));
      });
    }
  };
  quote(-22, 'bilad', 14, [['ELC-DB-12', 'pcs', 12], ['ELC-MCB-20', 'box', 10], ['ELC-CBL-4', 'roll', 40]], 'sent');
  quote(-18, 'hamood', 14, [['BLK-INT-6', 'pallet', 12], ['CEM-OPC-50', 'ton', 4], ['AGG-SUB', 'trip', 2]], 'sent');
  quote(-15, 'wadi', 14, [['STL-RB-16', 'ton', 10], ['STL-RB-20', 'ton', 5]], { rejectDay: -13, reason: { en: 'Customer found a lower steel price from a Muscat trader', ar: 'وجد العميل سعراً أقل للحديد لدى تاجر في مسقط' } });
  quote(-3, 'rasalhadd', 14, [['CEM-OPC-50', 'ton', 180], ['STL-RB-12', 'ton', 20], ['STL-RB-16', 'ton', 14], ['TMB-PLY-18', 'sheet', 200]], 'sent');
  quote(-1, 'qalhat', 14, [['BLK-H8', 'pallet', 160], ['AGG-SND-P', 'trip', 8], ['CEM-SRC-50', 'ton', 30]], 'sent');
  quote(0, 'carpentry', 10, [['TMB-PLY-18', 'sheet', 40], ['TMB-PLY-12', 'sheet', 60], ['HDW-NL-3', 'carton', 4]], 'draft');

  // Counter sales: today and each of the last 14 days (quieter on Fridays).
  const basketWeight = COUNTER_BASKET.reduce((s, b) => s + b[4], 0);
  const CASH_CUSTOMERS = ['hamood', 'saif', 'carpentry', 'tiwi'];
  const nowMinute = Math.floor(((realNow + 4 * 3_600_000) % 86_400_000) / 60_000);
  // Today's tickets draw from their own generator, so the rest of the data set does not depend on the time of day.
  const todayTools = seededTools(977);
  const TODAY_TICKETS = 10;
  for (let day = -14; day <= 0; day++) {
    const r = day === 0 ? todayTools : tools;
    const friday = isFriday(day);
    const tickets = day === 0 ? TODAY_TICKETS : friday ? r.int(4, 5) : r.int(9, 12);
    for (let i = 0; i < tickets; i++) {
      // Trading hours 07:30–20:00 (Fridays from 16:00).
      let minute = (friday ? 16 * 60 : 7 * 60 + 30) + Math.floor(((friday ? 240 : 750) * (i + r.rnd())) / tickets);
      const lineCount = r.pick([1, 1, 2, 2, 2, 3]);
      const picked = new Map<string, LineSpec>();
      while (picked.size < lineCount) {
        let roll = r.float(0, basketWeight);
        const [code, unit, min, max] = COUNTER_BASKET.find((item) => (roll -= item[4]) <= 0) ?? COUNTER_BASKET[0]!;
        const raw = r.int(min, max);
        picked.set(code, [code, unit, raw > 20 ? Math.round(raw / 5) * 5 : raw]);
      }
      const named = r.chance(0.28) ? r.pick(CASH_CUSTOMERS) : undefined;
      const method: 'cash' | 'card' | 'bank_transfer' = r.pick(['cash', 'cash', 'cash', 'cash', 'cash', 'cash', 'card', 'card', 'card', 'bank_transfer']);
      const roundUp = r.chance(0.5);
      const reference = `POS-${r.int(100000, 999999)}`;
      if (day === 0) {
        // The opening stock is planned for the whole of today's trade (dry run); the live data holds the tickets
        // rung up so far — and always at least three, squeezed in before now when the day has barely begun.
        if (openings && i >= 3 && minute > nowMinute) continue;
        minute = Math.min(minute, Math.max(0, nowMinute - (2 - Math.min(i, 2))));
      }
      at(day, Math.floor(minute / 60) * 100 + (minute % 60), 'sales', 'counter sale', () => {
        const sale = must(
          trading.counterSale(tx, {
            ...(named ? { customerId: customerId.get(named)! } : {}),
            lines: salesLines([...picked.values()]),
            payment: { method, ...(method === 'card' ? { reference } : {}) },
          }),
        );
        if (method === 'cash' && roundUp) {
          // Re-state the cash handed over (next whole 5 rials) on the stored invoice.
          const tendered = Math.ceil(sale.totals.total / 5000) * 5000;
          tx.put('invoices', { ...sale, tendered, change: tendered - sale.totals.total });
        }
      });
    }
  }
  // One counter sale of this morning voided by the manager (goods back in stock, cash refunded). It is TODAY's,
  // so it always falls in the current month and the store can reverse its ledger postings the way a live void
  // does (dated the day of the void): the group ledger then holds an original-plus-reversal pair.
  {
    const ref: { sale?: SalesInvoice } = {};
    at(0, 740, 'sales', 'counter sale to void', () => {
      ref.sale = must(
        trading.counterSale(tx, { lines: salesLines([['PLB-PVC-4', 'length', 12], ['PLB-ELB-4', 'pcs', 16]]), payment: { method: 'cash' } }),
      );
    });
    at(0, 755, 'mgr', 'void counter sale', () => {
      must(
        trading.voidInvoice(tx, ref.sale!.id, {
          en: 'Wrong pipe size sold — the customer brought the goods back within the hour',
          ar: 'بيع مقاس أنابيب خاطئ — أعاد العميل البضاعة خلال ساعة',
        }),
      );
    });
  }

  // Stock adjustments by the storekeeper.
  const adjust = (d: number, code: string, qty: number, reason: 'damaged' | 'count_correction', note: string) =>
    at(d, 1615, 'store', `adjust ${code}`, () => {
      must(trading.adjustStock(tx, sku(code), qty, reason, note));
    });
  adjust(-20, 'CEM-OPC-50', -12, 'damaged', 'Bags torn while unloading the delivery truck');
  adjust(-13, 'BLK-H8', -85, 'damaged', 'Broken blocks found when restacking pallets');
  adjust(-7, 'PLB-PPR-25', 6, 'count_correction', 'Cycle count found one extra part bundle in bin P-03');
  adjust(-2, 'PNT-ENM-3.6', -3, 'damaged', 'Dented, leaking tins removed from the shelf');

  /* ------------------------------ procurement ----------------------------- */

  interface PoSpec {
    d: number;
    sup: string;
    lines: readonly (readonly [code: string, unit: Unit, qty: number])[];
    /** Expected delivery, days after the order date. */
    due: number;
    submit?: number;
    approve?: number;
    reject?: { d: number; reason: BilingualReason };
    /** Receipts: day, quantity per line, supplier invoice number. */
    grn?: readonly { d: number; q: readonly number[]; invoice: string; pay?: readonly { d: number; f: number }[] }[];
  }
  const po = (spec: PoSpec): void => {
    const ref: { order?: PurchaseOrder } = {};
    at(spec.d, 1000, 'proc', `PO ${spec.sup}`, () => {
      ref.order = must(
        procurement.createPurchaseOrder(tx, {
          supplierId: supplierId.get(spec.sup)!,
          expectedDate: addDays(tx.today, spec.due),
          lines: spec.lines.map(([code, unit, qty]) => ({ skuId: sku(code), unit, qty })),
        }),
      );
    });
    if (spec.submit !== undefined) {
      at(spec.submit, 1030, 'proc', `submit PO ${spec.sup}`, () => {
        must(procurement.submitPurchaseOrder(tx, ref.order!.id));
      });
    }
    if (spec.approve !== undefined) {
      at(spec.approve, 1400, 'mgr', `approve PO ${spec.sup}`, () => {
        must(procurement.approvePurchaseOrder(tx, ref.order!.id));
      });
    }
    if (spec.reject) {
      const reject = spec.reject;
      at(reject.d, 1400, 'mgr', `reject PO ${spec.sup}`, () => {
        must(procurement.rejectPurchaseOrder(tx, ref.order!.id, reject.reason));
      });
    }
    (spec.grn ?? []).forEach((receipt) => {
      const made: { billId?: string } = {};
      at(receipt.d, 830, 'store', `GRN ${spec.sup}`, () => {
        const lines = ref.order!.lines
          .map((line, i) => ({ lineId: line.id, qty: receipt.q[i] ?? 0 }))
          .filter((l) => l.qty > 0);
        made.billId = must(procurement.receiveGoods(tx, ref.order!.id, lines, { supplierInvoiceNo: receipt.invoice })).billId;
      });
      (receipt.pay ?? []).forEach((pay) => {
        at(pay.d, 1130, 'proc', `pay ${spec.sup}`, () => {
          const bill = tx.find('supplierBills', made.billId)!;
          const balance = bill.total - bill.paidAmount;
          const amount = pay.f >= 1 ? balance : Math.min(balance, Math.round((bill.total * pay.f) / 50_000) * 50_000);
          must(procurement.recordSupplierPayment(tx, bill.id, { amount, method: 'bank_transfer', reference: bankRef() }));
        });
      });
    });
  };

  // Older orders — their bills give the payables an aging spread.
  po({ d: -124, sup: 'nizwa', due: 3, submit: -124, approve: -124, lines: [['PNT-EMU-18', 'drum', 110], ['PNT-PRM-18', 'drum', 20], ['HDW-CD-9', 'box', 4]], grn: [{ d: -121, q: [110, 20, 4], invoice: 'NPT/INV/3391', pay: [{ d: -104, f: 0.9 }] }] });
  po({ d: -118, sup: 'waha', due: 2, submit: -118, approve: -117, lines: [['CEM-OPC-50', 'ton', 240], ['CEM-SRC-50', 'ton', 80]], grn: [{ d: -115, q: [240, 80], invoice: 'AWC-18842', pay: [{ d: -84, f: 1 }] }] });
  po({ d: -105, sup: 'muttrah', due: 4, submit: -105, approve: -104, lines: [['PLB-PVC-4', 'length', 200], ['PLB-PVC-2', 'length', 260], ['ELC-CBL-2.5', 'roll', 120], ['ELC-CBL-4', 'roll', 60], ['PLB-TNK-500', 'pcs', 12]], grn: [{ d: -100, q: [200, 260, 120, 60, 12], invoice: 'MSE-0026714', pay: [{ d: -68, f: 0.5 }] }] });
  po({ d: -100, sup: 'sohar', due: 6, submit: -100, approve: -99, lines: [['STL-RB-12', 'ton', 24], ['STL-RB-16', 'ton', 14], ['STL-RB-10', 'ton', 14], ['STL-RB-08', 'ton', 6]], grn: [{ d: -94, q: [24, 14, 14, 6], invoice: 'SIST/TI/55208', pay: [{ d: -48, f: 0.6 }] }] });
  po({ d: -72, sup: 'surblocks', due: 1, submit: -72, approve: -72, lines: [['BLK-H8', 'pallet', 300], ['BLK-H6', 'pallet', 160], ['BLK-S8', 'pallet', 60]], grn: [{ d: -71, q: [300, 160, 60], invoice: 'SBF-7731', pay: [{ d: -55, f: 1 }] }] });
  po({ d: -58, sup: 'waha', due: 2, submit: -58, approve: -57, lines: [['CEM-OPC-50', 'ton', 200], ['CEM-TA-25', 'pallet', 8]], grn: [{ d: -55, q: [200, 8], invoice: 'AWC-19377', pay: [{ d: -24, f: 1 }] }] });

  // The last 30 days.
  po({ d: -29, sup: 'waha', due: 2, submit: -29, approve: -28, lines: [['CEM-OPC-50', 'ton', 260], ['CEM-SRC-50', 'ton', 120]], grn: [{ d: -27, q: [260, 120], invoice: 'AWC-19806' }] });
  po({ d: -27, sup: 'sohar', due: 5, submit: -27, approve: -26, lines: [['STL-RB-12', 'ton', 30], ['STL-RB-10', 'ton', 16], ['STL-RB-16', 'ton', 22], ['STL-RB-20', 'ton', 8], ['STL-RB-08', 'ton', 5]], grn: [{ d: -22, q: [30, 16, 22, 8, 5], invoice: 'SIST/TI/56114' }] });
  po({ d: -25, sup: 'surblocks', due: 1, submit: -25, approve: -25, lines: [['BLK-H8', 'pallet', 420], ['BLK-H6', 'pallet', 260], ['BLK-H4', 'pallet', 120], ['BLK-S8', 'pallet', 50], ['BLK-INT-6', 'pallet', 50]], grn: [{ d: -24, q: [420, 260, 120, 50, 50], invoice: 'SBF-8142', pay: [{ d: -8, f: 1 }] }] });
  po({ d: -22, sup: 'crushers', due: 1, submit: -22, approve: -22, lines: [['AGG-SND-W', 'trip', 24], ['AGG-20', 'trip', 34], ['AGG-10', 'trip', 12], ['AGG-SUB', 'trip', 18], ['AGG-SND-P', 'trip', 14]], grn: [{ d: -21, q: [24, 34, 12, 18, 14], invoice: 'SSC/2206' }] });
  po({ d: -18, sup: 'muttrah', due: 3, submit: -18, approve: -17, lines: [['PLB-PPR-25', 'bundle', 40], ['ELC-CBL-2.5', 'roll', 80], ['ELC-MCB-20', 'box', 20], ['ELC-BOX-3X3', 'box', 30], ['PLB-GV-1', 'box', 10], ['PLB-ELB-4', 'box', 12]], grn: [{ d: -14, q: [40, 80, 20, 30, 10, 12], invoice: 'MSE-0027390' }] });
  po({ d: -15, sup: 'ruwi', due: 4, submit: -15, approve: -14, lines: [['TMB-PLY-18', 'bundle', 8], ['HDW-NL-3', 'carton', 12], ['HDW-CD-9', 'box', 8], ['TMB-PLY-12', 'bundle', 3], ['TMB-WW-2X2', 'bundle', 8]], grn: [{ d: -10, q: [8, 12, 8, 0, 0], invoice: 'RTH-4471/A' }] });
  po({ d: -12, sup: 'nizwa', due: 3, submit: -12, approve: -11, lines: [['PNT-WSH-18', 'drum', 60], ['PNT-PRM-18', 'drum', 50], ['PNT-ENM-3.6', 'carton', 30], ['PNT-PTY-25', 'bag', 200], ['HDW-WPM-4', 'roll', 80]], grn: [{ d: -9, q: [60, 50, 30, 200, 80], invoice: 'NPT/INV/3620' }] });
  po({ d: -9, sup: 'barka', due: 3, submit: -9, reject: { d: -8, reason: { en: 'Quoted timber price is above the Ruwi Timber list — ask for a requote', ar: 'سعر الخشب المعروض أعلى من قائمة أسعار أخشاب روي — اطلب عرض سعر جديد' } }, lines: [['TMB-WW-2X4', 'bundle', 20]] });
  po({ d: -6, sup: 'waha', due: 7, submit: -6, approve: -5, lines: [['CEM-OPC-50', 'ton', 160], ['CEM-WHT-25', 'bag', 160], ['CEM-TA-25', 'pallet', 6]] });
  po({ d: -4, sup: 'sohar', due: 6, submit: -4, approve: -3, lines: [['STL-RB-12', 'ton', 20], ['STL-BRC-A142', 'sheet', 200]] });
  po({ d: -2, sup: 'surblocks', due: 3, submit: -2, lines: [['BLK-H8', 'pallet', 300], ['BLK-INT-6', 'pallet', 40]] });
  po({ d: -1, sup: 'muttrah', due: 5, submit: -1, lines: [['ELC-CND-20', 'bundle', 60], ['PLB-PVC-4', 'length', 150]] });
  po({ d: 0, sup: 'nizwa', due: 4, lines: [['PNT-EMU-18', 'drum', 160]] });

  /* -------------------------------- projects ------------------------------ */

  const openProject = (seed: SeedProject): void => {
    at(seed.createdDay, 900, 'mgr', `project ${seed.key}`, () => {
      const project = must(
        contracting.createProject(tx, {
          name_en: seed.name_en,
          name_ar: seed.name_ar,
          clientName_en: seed.clientName_en,
          clientName_ar: seed.clientName_ar,
          clientContact: seed.clientContact,
          clientContact_ar: seed.clientContact,
          clientContact_en: seed.clientContact_en,
          clientPhone: seed.clientPhone,
          type: seed.type,
          location_en: seed.location_en,
          location_ar: seed.location_ar,
          wilayat_en: seed.wilayat_en,
          wilayat_ar: seed.wilayat_ar,
          contractValue: omr(seed.contractValue),
          startDate: date(seed.startDay),
          handoverDate: date(seed.handoverDay),
          advancePct: seed.advancePct,
          advanceRecoveryPct: seed.advanceRecoveryPct,
          retentionPct: seed.retentionPct,
          ...(seed.retentionCapPct !== undefined ? { retentionCapPct: seed.retentionCapPct } : {}),
          dlpMonths: seed.dlpMonths,
          paymentTermsDays: seed.paymentTermsDays,
          siteEngineerId: EMPLOYEE.site,
          qsId: EMPLOYEE.qs,
        }),
      );
      projects.set(seed.key, project);
    });
    at(seed.createdDay, 1100, 'qs', `BOQ ${seed.key}`, () => {
      for (const item of seed.boq) {
        const amount = item.quantity * item.rate;
        const created = must(
          contracting.addBoqItem(tx, projects.get(seed.key)!.id, {
            code: item.code,
            section_en: item.section_en,
            section_ar: item.section_ar,
            description_en: item.description_en,
            description_ar: item.description_ar,
            unit: item.unit,
            quantity: item.quantity,
            rate: omr(item.rate),
            budget: {
              material: omr(Math.round(amount * item.budget[0])),
              labor: omr(Math.round(amount * item.budget[1])),
              equipment: omr(Math.round(amount * item.budget[2])),
              subcontract: omr(Math.round(amount * item.budget[3])),
            },
          }),
        );
        boqId.set(`${seed.key}/${item.code}`, created.id);
      }
    });
    if (seed.planning) return;
    at(seed.startDay, 800, 'mgr', `start ${seed.key}`, () => {
      projects.set(seed.key, must(contracting.setProjectStatus(tx, projects.get(seed.key)!.id, 'active')));
    });
    if (seed.advancePct > 0) {
      at(seed.startDay + 3, 1200, 'qs', `advance ${seed.key}`, () => {
        const amount = percentOf(omr(seed.contractValue), seed.advancePct);
        must(billing.recordAdvanceReceived(tx, projects.get(seed.key)!.id, { amount, method: 'bank_transfer', reference: bankRef() }));
      });
    }
  };

  const variations = new Map<string, VariationOrder>();
  const variation = (key: string, projectKey: string, d: number, amount: number, description_en: string, description_ar: string, decision?: { d: number; approve: boolean; reason?: BilingualReason }) => {
    at(d, 1000, 'qs', `variation ${key}`, () => {
      variations.set(
        key,
        must(billing.proposeVariation(tx, { projectId: projects.get(projectKey)!.id, amount: omr(amount), description_en, description_ar })),
      );
    });
    if (decision) {
      at(decision.d, 1500, 'mgr', `decide variation ${key}`, () => {
        const id = variations.get(key)!.id;
        variations.set(key, must(decision.approve ? billing.approveVariation(tx, id) : billing.rejectVariation(tx, id, decision.reason ?? { en: '', ar: '' })));
      });
    }
  };

  interface IpcSpec {
    project: string;
    progress: Record<string, number>;
    /** Completion % of approved variations at this certificate. */
    vo?: Record<string, number>;
    period: number;
    certify: number;
    pay?: readonly { d: number; f: number }[];
  }
  const ipc = (spec: IpcSpec): void => {
    const ref: { ipc?: Ipc } = {};
    at(spec.period, 1630, 'qs', `progress for IPC ${spec.project}`, () => {
      for (const [code, pct] of Object.entries(spec.progress)) {
        const item = tx.find('boqItems', boq(spec.project, code))!;
        if (item.progressPct !== pct) must(contracting.setBoqProgress(tx, item.id, pct));
      }
      for (const [key, pct] of Object.entries(spec.vo ?? {})) {
        must(billing.setVariationProgress(tx, variations.get(key)!.id, pct));
      }
    });
    at(spec.period + 1, 900, 'qs', `draft IPC ${spec.project}`, () => {
      ref.ipc = must(billing.draftIpc(tx, projects.get(spec.project)!.id, { periodEnd: date(spec.period) }));
    });
    at(spec.period + 1, 1500, 'qs', `submit IPC ${spec.project}`, () => {
      must(billing.submitIpc(tx, ref.ipc!.id));
    });
    at(spec.certify, 1100, 'qs', `certify IPC ${spec.project}`, () => {
      must(billing.certifyIpc(tx, ref.ipc!.id));
    });
    (spec.pay ?? []).forEach((pay) => {
      at(pay.d, 1200, 'qs', `IPC payment ${spec.project}`, () => {
        const current = tx.find('ipcs', ref.ipc!.id)!;
        const balance = current.totalReceivable - current.paidAmount;
        const amount = pay.f >= 1 ? balance : Math.min(balance, Math.round((current.totalReceivable * pay.f) / 1_000_000) * 1_000_000);
        must(billing.recordIpcPayment(tx, current.id, { amount, method: 'bank_transfer', reference: bankRef() }));
      });
    });
  };

  // (3) Completed boundary wall — three certificates, practical completion, half the retention released.
  openProject(BOUNDARY);
  ipc({ project: 'boundary', progress: BOUNDARY_IPC_PROGRESS[0]!, period: -262, certify: -258, pay: [{ d: -235, f: 1 }] });
  ipc({ project: 'boundary', progress: BOUNDARY_IPC_PROGRESS[1]!, period: -205, certify: -200, pay: [{ d: -178, f: 1 }] });
  ipc({ project: 'boundary', progress: BOUNDARY_IPC_PROGRESS[2]!, period: -153, certify: -147, pay: [{ d: -120, f: 1 }] });
  at(-150, 1000, 'mgr', 'practical completion boundary', () => {
    projects.set('boundary', must(contracting.setProjectStatus(tx, projects.get('boundary')!.id, 'completed')));
  });
  at(-140, 1100, 'qs', 'retention release boundary', () => {
    must(billing.releaseRetention(tx, projects.get('boundary')!.id, 'practical_completion', { reference: bankRef() }));
  });

  // (1) Villa — three certificates (two paid, one certified and unpaid), variations in every state.
  openProject(VILLA);
  variation('pergola', 'villa', -95, 2850, 'Additional car shade and garden pergola requested by the owner', 'إضافة مظلة سيارات وبرجولة للحديقة بطلب المالك', { d: -90, approve: true });
  variation('ceiling', 'villa', -60, -420, 'Omission of the false ceiling in the store and laundry rooms', 'إلغاء السقف المعلّق في غرفتي المخزن والغسيل', { d: -55, approve: true });
  variation('lighting', 'villa', -35, 780, 'Additional external façade lighting', 'إنارة إضافية للواجهات الخارجية', { d: -32, approve: false, reason: { en: 'Owner declined the price and will arrange the lighting separately', ar: 'رفض المالك السعر وسيتولى تركيب الإنارة بنفسه' } });
  variation('porcelain', 'villa', -4, 1960, 'Upgrade of the floor tiles to 60 × 60 cm porcelain', 'ترقية بلاط الأرضيات إلى بورسلان 60 × 60 سم');
  ipc({ project: 'villa', progress: VILLA_IPC_PROGRESS[0]!, period: -132, certify: -128, pay: [{ d: -104, f: 1 }] });
  ipc({ project: 'villa', progress: VILLA_IPC_PROGRESS[1]!, vo: { ceiling: 100 }, period: -52, certify: -48, pay: [{ d: -19, f: 1 }] });
  ipc({ project: 'villa', progress: VILLA_IPC_PROGRESS[2]!, vo: { pergola: 40 }, period: -10, certify: -6 });
  at(-1, 1700, 'qs', 'variation progress villa', () => {
    must(billing.setVariationProgress(tx, variations.get('pergola')!.id, 60));
  });
  // IPC 4 of the villa: drafted from yesterday's surveyed progress and submitted to the owner's engineer, who has
  // not certified it yet (after the progress sync below, which runs at 17:30).
  {
    const ref: { ipc?: Ipc } = {};
    at(-1, 1745, 'qs', 'draft IPC 4 villa', () => {
      ref.ipc = must(billing.draftIpc(tx, projects.get('villa')!.id, { periodEnd: date(-1) }));
    });
    at(-1, 1750, 'qs', 'submit IPC 4 villa', () => {
      must(billing.submitIpc(tx, ref.ipc!.id));
    });
  }

  // (2) Commercial building — three certificates: two paid, the latest certified last week and part paid on account.
  openProject(COMMERCIAL);
  variation('transformer', 'commercial', -3, 9800, 'Additional transformer room required by the electricity distribution company', 'غرفة محوّل إضافية بطلب شركة توزيع الكهرباء');
  ipc({ project: 'commercial', progress: COMMERCIAL_IPC_PROGRESS[0]!, period: -88, certify: -84, pay: [{ d: -52, f: 1 }] });
  ipc({ project: 'commercial', progress: COMMERCIAL_IPC_PROGRESS[1]!, period: -42, certify: -38, pay: [{ d: -9, f: 1 }] });
  ipc({ project: 'commercial', progress: COMMERCIAL_IPC_PROGRESS[2]!, period: -12, certify: -8, pay: [{ d: -1, f: 0.42 }] });

  // (4) A clinic fit-out signed last week: in planning until the site is handed over.
  openProject(FITOUT);

  /* ------------------------------ requisitions ---------------------------- */

  interface MrSpec {
    d: number;
    project: string;
    item?: string;
    lines: readonly (readonly [code: string, qty: number, unit?: Unit])[];
    approve?: number;
    reject?: { d: number; reason: BilingualReason };
    cancel?: number;
    /** Issues: day and (optionally) the quantity per line in base units; omitted = everything outstanding. */
    issue?: readonly { d: number; q?: readonly number[] }[];
    note?: { ar: string; en: string };
  }
  const mr = (spec: MrSpec): void => {
    const ref: { req?: Requisition } = {};
    at(spec.d, 1345, 'site', `MR ${spec.project}`, () => {
      ref.req = must(
        contracting.createRequisition(tx, {
          projectId: projects.get(spec.project)!.id,
          ...(spec.item ? { boqItemId: boq(spec.project, spec.item) } : {}),
          neededBy: addDays(tx.today, 2),
          lines: spec.lines.map(([code, qty, unit]) => ({ skuId: sku(code), qty, ...(unit ? { unit } : {}) })),
          ...(spec.note ? { note_ar: spec.note.ar, note_en: spec.note.en } : {}),
        }),
      );
    });
    if (spec.approve !== undefined) {
      at(spec.approve, 1445, 'mgr', `approve MR ${spec.project}`, () => {
        must(contracting.approveRequisition(tx, ref.req!.id));
      });
    }
    if (spec.reject) {
      const reject = spec.reject;
      at(reject.d, 1445, 'mgr', `reject MR ${spec.project}`, () => {
        must(contracting.rejectRequisition(tx, ref.req!.id, reject.reason));
      });
    }
    if (spec.cancel !== undefined) {
      at(spec.cancel, 1000, 'site', `cancel MR ${spec.project}`, () => {
        must(contracting.cancelRequisition(tx, ref.req!.id));
      });
    }
    (spec.issue ?? []).forEach((issue) => {
      at(issue.d, 715, 'store', `issue MR ${spec.project}`, () => {
        const current = tx.find('requisitions', ref.req!.id)!;
        const lines = issue.q ? current.lines.map((l, i) => ({ lineId: l.id, qty: issue.q![i] ?? 0 })).filter((l) => l.qty > 0) : undefined;
        must(contracting.issueRequisition(tx, current.id, lines));
      });
    });
  };

  // Villa — every status: issued, partially issued, approved awaiting issue, two awaiting approval, rejected, cancelled.
  mr({ d: -20, project: 'villa', item: 'C.2', lines: [['BLK-H6', 600], ['BLK-H4', 450], ['CEM-OPC-50', 30]], approve: -20, issue: [{ d: -19 }] });
  mr({ d: -18, project: 'villa', item: 'D.1', lines: [['AGG-SND-P', 1, 'trip'], ['CEM-OPC-50', 4, 'ton']], approve: -18, issue: [{ d: -17 }] });
  mr({ d: -15, project: 'villa', item: 'E.1', lines: [['ELC-CND-20', 6, 'bundle'], ['ELC-BOX-3X3', 3, 'box'], ['ELC-CBL-2.5', 10], ['ELC-CBL-4', 3]], approve: -15, issue: [{ d: -14 }] });
  mr({ d: -13, project: 'villa', item: 'E.3', lines: [['PLB-PVC-4', 20], ['PLB-PVC-2', 30], ['PLB-PPR-25', 60], ['PLB-ELB-4', 40], ['PLB-GV-1', 8]], approve: -13, issue: [{ d: -12 }] });
  mr({ d: -11, project: 'villa', item: 'D.2', lines: [['AGG-SND-P', 12], ['CEM-OPC-50', 3, 'ton']], approve: -11, issue: [{ d: -10 }] });
  mr({ d: -9, project: 'villa', lines: [['HDW-WB-85', 6], ['HDW-SHV', 10]], reject: { d: -9, reason: { en: 'Use the wheelbarrows and shovels returned from the Al Kamil site', ar: 'استخدموا العربات اليدوية والمجارف المرتجعة من موقع الكامل' } } });
  mr({ d: -8, project: 'villa', item: 'F.2', lines: [['BLK-H8', 1200], ['CEM-OPC-50', 40], ['STL-RB-10', 30], ['AGG-SND-W', 6]], approve: -8, issue: [{ d: -7, q: [800, 40, 30, 6] }], note: { ar: 'قواعد السور الخارجي والمداميك الأولى', en: 'Boundary wall footings and the first block courses' } });
  mr({ d: -6, project: 'villa', item: 'D.3', lines: [['CEM-TA-25', 60], ['CEM-WHT-25', 10], ['AGG-SND-W', 8]], approve: -6, issue: [{ d: -5 }] });
  mr({ d: -5, project: 'villa', item: 'D.3', lines: [['CEM-TA-25', 60]], cancel: -4, note: { ar: 'مكرر لطلب البلاط المرفوع في اليوم السابق', en: 'Duplicate of the tile request raised the day before' } });
  mr({ d: -4, project: 'villa', item: 'D.1', lines: [['CEM-OPC-50', 3, 'ton'], ['AGG-SND-P', 12]], approve: -4, issue: [{ d: -3 }] });
  mr({ d: -2, project: 'villa', item: 'D.2', lines: [['CEM-OPC-50', 50], ['AGG-SND-P', 10], ['HDW-NL-3', 10]], approve: -1 });
  mr({ d: -1, project: 'villa', item: 'E.3', lines: [['PLB-TNK-500', 2], ['PLB-PPR-25', 40], ['PLB-GV-1', 6]] });
  mr({ d: 0, project: 'villa', item: 'D.4', lines: [['PNT-PRM-18', 6], ['PNT-EMU-18', 10], ['PNT-PTY-25', 30]], note: { ar: 'بدء الدهانات الداخلية الأسبوع القادم', en: 'Interior painting starts next week' } });

  // Commercial building.
  mr({ d: -16, project: 'commercial', item: 'B.1', lines: [['STL-RB-16', 5, 'ton'], ['STL-RB-12', 4, 'ton'], ['STL-RB-10', 2, 'ton'], ['STL-BW-25', 6], ['TMB-PLY-18', 60], ['TMB-WW-2X4', 120]], approve: -16, issue: [{ d: -15 }] });
  mr({ d: -9, project: 'commercial', item: 'B.2', lines: [['STL-RB-20', 3, 'ton'], ['STL-RB-16', 4, 'ton'], ['TMB-PLY-18', 40], ['HDW-NL-3', 2, 'carton'], ['ELC-CND-20', 8, 'bundle'], ['ELC-BOX-3X3', 4, 'box']], approve: -9, issue: [{ d: -8 }] });
  mr({ d: -4, project: 'commercial', item: 'B.2', lines: [['STL-RB-12', 5, 'ton'], ['STL-RB-08', 2, 'ton']], approve: -4, issue: [{ d: -3, q: [187.5, 422] }], note: { ar: 'باقي حديد 12 ملم عند وصول شحنة الحديد القادمة', en: 'Rest of the 12 mm steel when the next steel shipment arrives' } });
  mr({ d: -1, project: 'commercial', item: 'A.2', lines: [['CEM-SRC-50', 200], ['BLK-H8', 2000]] });

  /* -------------------------- direct project expenses --------------------- */

  const expense = (d: number, project: string, item: string, type: CostType, amount: number, reference: string, description_en: string, description_ar: string) =>
    at(d, 1530, 'qs', `expense ${project}`, () => {
      must(
        contracting.recordProjectExpense(tx, projects.get(project)!.id, {
          boqItemId: boq(project, item),
          type,
          amount: omr(amount),
          vat: percentOf(omr(amount), COMPANY.defaultVatPct),
          reference,
          description_en,
          description_ar,
        }),
      );
    });
  expense(-20, 'commercial', 'B.1', 'material', 2677.5, 'RMX-TI-20418', 'Ready-mix concrete C35, 85 m³ — ground floor slab, pour 2', 'خرسانة جاهزة C35 بكمية 85 م³ — بلاطة الطابق الأرضي، الصبة الثانية');
  expense(-13, 'villa', 'D.3', 'material', 408, 'CTC-INV-7719', 'Ceramic floor tiles 60 × 60 cm, 120 m²', 'بلاط أرضيات سيراميك 60 × 60 سم بمساحة 120 م²');
  expense(-11, 'commercial', 'B.2', 'material', 1260, 'RMX-TI-20466', 'Ready-mix concrete C40, 40 m³ — first floor columns', 'خرسانة جاهزة C40 بكمية 40 م³ — أعمدة الطابق الأول');
  expense(-5, 'commercial', 'B.2', 'material', 2835, 'RMX-TI-20531', 'Ready-mix concrete C35, 90 m³ — first floor slab, pour 1', 'خرسانة جاهزة C35 بكمية 90 م³ — بلاطة الطابق الأول، الصبة الأولى');
  expense(-3, 'commercial', 'B.2', 'other', 185, 'LAB-CT-3381', 'Concrete cube testing, first floor slab', 'فحص مكعبات الخرسانة لبلاطة الطابق الأول');

  /* -------------------------------- site logs ----------------------------- */

  const WEATHER: readonly Weather[] = ['clear', 'clear', 'clear', 'clear', 'hot', 'humid', 'humid', 'windy', 'windy', 'dusty'];
  const NO_ISSUES = { en: 'No issues or delays reported.', ar: 'لا توجد معوقات أو تأخيرات.' };
  const row = (trade: Trade, count: number, item?: string, hours = 8): { trade: Trade; count: number; hours: number; item?: string } => ({
    trade,
    count,
    hours,
    ...(item ? { item } : {}),
  });

  interface LogPlan {
    project: string;
    /** First day (relative to today) to log; days run up to yesterday, skipping Fridays. */
    from: number;
    crew: (k: number, day: number) => { trade: Trade; count: number; hours: number; item?: string }[];
    notes: readonly { en: string; ar: string }[];
    issues: Record<number, { en: string; ar: string }>;
    /** BOQ progress updates keyed by k = working days before yesterday (0 = the latest log). */
    progress: Record<number, Record<string, number>>;
  }
  const siteLogs = (plan: LogPlan): void => {
    const days: number[] = [];
    for (let day = plan.from; day <= -1; day++) if (!isFriday(day)) days.push(day);
    days.forEach((day, index) => {
      const k = days.length - 1 - index;
      const weather = tools.pick(WEATHER);
      at(day, 1615, 'site', `site log ${plan.project}`, () => {
        const manpower: ManpowerRow[] = plan.crew(k, day).map((r) => ({
          trade: r.trade,
          count: r.count,
          hours: r.hours,
          dailyRate: DAILY_RATE[r.trade],
          ...(r.item ? { boqItemId: boq(plan.project, r.item) } : {}),
        }));
        const note = plan.notes[index % plan.notes.length]!;
        const issue = plan.issues[k] ?? NO_ISSUES;
        must(
          contracting.addSiteLog(tx, {
            projectId: projects.get(plan.project)!.id,
            weather,
            progress_en: note.en,
            progress_ar: note.ar,
            issues_en: issue.en,
            issues_ar: issue.ar,
            manpower,
            progressUpdates: Object.entries(plan.progress[k] ?? {}).map(([code, progressPct]) => ({
              boqItemId: boq(plan.project, code),
              progressPct,
            })),
          }),
        );
      });
    });
  };

  siteLogs({
    project: 'villa',
    from: -21,
    crew: (k) => [
      row('foreman', 1),
      ...(k >= 12 ? [row('carpenter', 1, 'B.3'), row('steel_fixer', 1, 'B.3')] : []),
      ...(k >= 10 ? [row('mason', 1, 'C.2'), row('labourer', 2, 'C.2')] : k >= 6 ? [row('mason', 1, 'C.2'), row('labourer', 1, 'C.2', 4)] : []),
      row('mason', 2, 'D.1'),
      row('labourer', 2, 'D.1'),
      ...(k <= 9 ? [row('mason', 2, 'D.2'), row('labourer', 2, 'D.2')] : []),
      ...(k <= 11 ? [row('plumber', 2, 'E.3'), row('labourer', 1, 'E.3')] : []),
      ...(k <= 5 ? [row('mason', 1, 'D.3'), row('labourer', 1, 'D.3')] : []),
      ...(k <= 4 ? [row('mason', 1, 'F.2'), row('labourer', 3, 'F.2')] : []),
      ...(k >= 5 && k <= 7 ? [row('operator', 1, 'F.2')] : []),
    ],
    notes: [
      { en: 'Internal plastering continued on the first-floor bedrooms; plumbing risers tested under pressure.', ar: 'استمرار البياض الداخلي في غرف نوم الطابق الأول؛ فحص الصواعد الصحية تحت الضغط.' },
      { en: 'Internal 4" partitions completed in the ground-floor service area; curing of yesterday\'s plaster.', ar: 'إنجاز القواطع الداخلية 4 بوصة في منطقة الخدمات بالطابق الأرضي؛ رشّ بياض الأمس بالماء.' },
      { en: 'External plaster scaffolding erected on the north elevation; first coat applied.', ar: 'تركيب سقالات البياض الخارجي على الواجهة الشمالية وتنفيذ الطبقة الأولى.' },
      { en: 'Electrical first fix: conduits and boxes fixed in the first-floor walls before plastering.', ar: 'تأسيس الكهرباء: تثبيت المواسير والعلب في جدران الطابق الأول قبل البياض.' },
      { en: 'Drainage pipework laid in the ground-floor bathrooms; inspection chambers set out.', ar: 'تمديد مواسير الصرف في حمامات الطابق الأرضي وتحديد مواقع غرف التفتيش.' },
      { en: 'Internal plaster to the majlis and dining room ceilings; parapet coping cast.', ar: 'بياض أسقف المجلس وغرفة الطعام؛ صبّ غطاء دروة السطح.' },
    ],
    issues: {
      3: { en: 'Half a day lost: plaster sand delivery arrived after 11:00.', ar: 'ضياع نصف يوم بسبب وصول شحنة رمل البياض بعد الساعة 11:00.' },
      8: { en: 'Strong wind stopped external plastering on the scaffold in the afternoon.', ar: 'توقف البياض الخارجي على السقالات بعد الظهر بسبب الرياح القوية.' },
      13: { en: 'Municipality inspector visited; no remarks.', ar: 'زيارة مفتش البلدية دون ملاحظات.' },
    },
    progress: {
      14: { 'C.2': 55 },
      11: { 'C.2': 65, 'D.1': 30 },
      5: { 'C.2': 75, 'E.1': 60 },
      4: { 'D.1': 42, 'D.2': 20, 'E.3': 40 },
      3: { 'C.2': 80, 'D.1': 46, 'D.3': 5, 'E.1': 65, 'F.2': 8 },
      1: { 'D.2': 30, 'B.3': 80, 'D.7': 10 },
      0: { 'D.1': 50, 'D.2': 35, 'D.3': 10, 'E.1': 70, 'E.3': 45, 'F.2': 15 },
    },
  });

  siteLogs({
    project: 'commercial',
    from: -14,
    crew: (k) => {
      const item = k >= 7 ? 'B.1' : 'B.2';
      return [
        row('foreman', 2),
        row('carpenter', 10, item),
        row('steel_fixer', 8, item),
        row('mason', 3, item),
        row('labourer', k % 4 === 0 ? 16 : 13, item),
        row('operator', 2, item),
        ...(k <= 6 ? [row('electrician', 2, 'E.1'), row('plumber', 2, 'E.2')] : []),
      ];
    },
    notes: [
      { en: 'First-floor slab formwork and props to grid lines A–D; column starters cleaned.', ar: 'شدّات بلاطة الطابق الأول ودعاماتها للمحاور A–D؛ تنظيف أشاير الأعمدة.' },
      { en: 'Reinforcement fixing to the first-floor slab bottom mat; cover blocks placed.', ar: 'تسليح الشبكة السفلية لبلاطة الطابق الأول ووضع بسكوت الخرسانة.' },
      { en: 'First-floor columns cast, grid lines 1–4; formwork struck to the ground-floor slab edge.', ar: 'صبّ أعمدة الطابق الأول للمحاور 1–4؛ فكّ شدّات حافة بلاطة الطابق الأرضي.' },
      { en: 'Slab conduits and sleeves installed and inspected by the consultant before the pour.', ar: 'تركيب مواسير وفتحات البلاطة واعتمادها من الاستشاري قبل الصبّ.' },
      { en: 'First-floor slab pour 1 completed with the truck-mounted pump; curing started.', ar: 'إنجاز الصبة الأولى لبلاطة الطابق الأول بالمضخة المحمولة وبدء المعالجة بالماء.' },
    ],
    issues: {
      2: { en: 'Concrete pump arrived 90 minutes late; pour finished after sunset under the tower lights.', ar: 'تأخر وصول مضخة الخرسانة 90 دقيقة؛ انتهى الصبّ بعد الغروب تحت أبراج الإنارة.' },
      7: { en: 'Consultant asked for additional top bars over grid line C before approval.', ar: 'طلب الاستشاري إضافة حديد علوي فوق المحور C قبل الاعتماد.' },
    },
    // All after the certificate's survey (12 days ago): k ≤ 7 is at most 9 days back.
    progress: {
      7: { 'B.1': 100 },
      5: { 'B.2': 20 },
      3: { 'B.2': 40, 'E.1': 5 },
      1: { 'B.2': 55, 'E.2': 5 },
      0: { 'B.2': 60 },
    },
  });

  /* ------------------------------- equipment ------------------------------ */

  const allocate = (code: string, project: string, from: number, to: number | null, item?: string) => {
    const ref: { allocation?: EquipmentAllocation } = {};
    at(from, 730, 'mgr', `allocate ${code}`, () => {
      ref.allocation = must(
        contracting.allocateEquipment(tx, {
          equipmentId: equipmentId.get(code)!,
          projectId: projects.get(project)!.id,
          ...(item ? { boqItemId: boq(project, item) } : {}),
        }),
      );
    });
    if (to !== null) {
      at(to, 1700, 'site', `release ${code}`, () => {
        must(contracting.releaseEquipment(tx, ref.allocation!.id));
      });
    }
  };
  allocate('EQ-01', 'commercial', -148, -118, 'A.1');
  allocate('EQ-09', 'commercial', -147, -32);
  allocate('EQ-13', 'commercial', -120, -32, 'B.1');
  allocate('EQ-03', 'villa', -160, -86, 'B.2');
  allocate('EQ-03', 'villa', -62, null, 'D.1');
  allocate('EQ-07', 'villa', -44, null, 'D.2');
  allocate('EQ-08', 'commercial', -40, null, 'B.2');
  allocate('EQ-09', 'commercial', -31, null);
  allocate('EQ-13', 'commercial', -31, null, 'B.2');
  allocate('EQ-06', 'villa', -19, -13, 'F.2');
  allocate('EQ-11', 'commercial', -16, -10, 'B.2');
  allocate('EQ-02', 'villa', -9, -6, 'F.2');
  allocate('EQ-12', 'commercial', -5, -5, 'B.2');
  at(-6, 900, 'mgr', 'maintenance EQ-04', () => {
    must(contracting.setEquipmentStatus(tx, equipmentId.get('EQ-04')!, 'maintenance'));
  });
  at(-1, 1500, 'site', 'request EQ-05', () => {
    must(
      contracting.requestEquipment(tx, {
        equipmentId: equipmentId.get('EQ-05')!,
        projectId: projects.get('villa')!.id,
        boqItemId: boq('villa', 'F.2'),
        from: date(1),
        plannedTo: date(6),
        note_ar: 'صبّ مسائي لقواعد السور الخارجي',
        note_en: 'Evening pour of the boundary wall footings',
      }),
    );
  });

  /* ------------------------------ subcontracts ---------------------------- */

  interface SwoSpec {
    d: number;
    project: string;
    sub: string;
    item: string;
    value: number;
    retentionPct: number;
    scope_en: string;
    scope_ar: string;
    /** Certificates: day, gross OMR, reference, progress % after it, payment day (full). */
    certs?: readonly { d: number; gross: number; reference: string; progress: number; pay?: number }[];
    close?: number;
    /** Day the retention released at closing was paid to the subcontractor. */
    releasePaid?: number;
  }
  const swo = (spec: SwoSpec): void => {
    const ref: { order?: SubcontractOrder } = {};
    at(spec.d, 1000, 'qs', `SWO ${spec.sub}`, () => {
      ref.order = must(
        contracting.createSubcontractOrder(tx, {
          projectId: projects.get(spec.project)!.id,
          subcontractorId: subcontractorId.get(spec.sub)!,
          boqItemId: boq(spec.project, spec.item),
          value: omr(spec.value),
          retentionPct: spec.retentionPct,
          scope_en: spec.scope_en,
          scope_ar: spec.scope_ar,
        }),
      );
    });
    (spec.certs ?? []).forEach((cert) => {
      const made: { certificate?: SubcontractPayment } = {};
      at(cert.d, 1130, 'qs', `certify ${spec.sub}`, () => {
        must(contracting.updateSubcontractProgress(tx, ref.order!.id, cert.progress));
        made.certificate = must(
          contracting.certifySubcontractPayment(tx, ref.order!.id, { grossAmount: omr(cert.gross), reference: cert.reference }),
        );
      });
      if (cert.pay !== undefined) {
        at(cert.pay, 1230, 'qs', `pay ${spec.sub}`, () => {
          const current = tx.find('subcontractPayments', made.certificate!.id)!;
          must(
            contracting.recordSubcontractPayment(tx, current.id, {
              amount: current.payable - current.paidAmount,
              method: 'bank_transfer',
              reference: bankRef(),
            }),
          );
        });
      }
    });
    if (spec.close !== undefined) {
      at(spec.close, 1000, 'qs', `close ${spec.sub}`, () => {
        must(contracting.closeSubcontractOrder(tx, ref.order!.id));
      });
    }
    if (spec.releasePaid !== undefined) {
      at(spec.releasePaid, 1230, 'qs', `pay retention ${spec.sub}`, () => {
        const release = tx.data.subcontractPayments.find((c) => c.orderId === ref.order!.id && c.kind === 'retention_release')!;
        must(contracting.recordSubcontractPayment(tx, release.id, { amount: release.payable, method: 'bank_transfer', reference: bankRef() }));
      });
    }
  };
  swo({ d: -190, project: 'villa', sub: 'waterproofing', item: 'A.4', value: 690, retentionPct: 10, scope_en: 'Anti-termite soil treatment and bituminous waterproofing to footings and tie beams', scope_ar: 'معالجة التربة ضد النمل الأبيض والعزل البيتوميني للقواعد والميدات', certs: [{ d: -176, gross: 690, reference: 'SWI/INV/0412', progress: 100, pay: -160 }], close: -120, releasePaid: -112 });
  swo({ d: -152, project: 'villa', sub: 'electrical', item: 'E.1', value: 1560, retentionPct: 5, scope_en: 'Labour for electrical first fix: conduits, boxes and wire pulling', scope_ar: 'مصنعية تأسيس الكهرباء: تمديد المواسير وتثبيت العلب وسحب الأسلاك', certs: [{ d: -44, gross: 780, reference: 'ABE-APP-01', progress: 50, pay: -36 }, { d: -8, gross: 312, reference: 'ABE-APP-02', progress: 70 }] });
  swo({ d: -62, project: 'villa', sub: 'waterproofing', item: 'F.1', value: 1450, retentionPct: 10, scope_en: 'Roof waterproofing membrane, insulation boards and protection screed', scope_ar: 'عزل السطح بالأغشية وألواح العزل الحراري وخرسانة الحماية', certs: [{ d: -36, gross: 580, reference: 'SWI/INV/0467', progress: 40, pay: -21 }] });
  swo({ d: -30, project: 'villa', sub: 'aluminium', item: 'D.7', value: 3400, retentionPct: 10, scope_en: 'Supply and installation of aluminium windows, sliding doors and double glazing', scope_ar: 'توريد وتركيب نوافذ الألمنيوم والأبواب المنزلقة والزجاج المزدوج', certs: [{ d: -4, gross: 340, reference: 'GCA-2291', progress: 10 }] });
  swo({ d: -3, project: 'villa', sub: 'gypsum', item: 'D.5', value: 1980, retentionPct: 10, scope_en: 'Gypsum board false ceilings with shadow gap and access panels', scope_ar: 'أسقف معلّقة من ألواح الجبس مع فاصل ظل وفتحات صيانة' });
  swo({ d: -146, project: 'commercial', sub: 'shoring', item: 'A.1', value: 3200, retentionPct: 10, scope_en: 'Temporary shoring of the excavation and well-point dewatering', scope_ar: 'السند المؤقت لجوانب الحفر ونزح المياه الجوفية', certs: [{ d: -135, gross: 1600, reference: 'OFS-PC-01', progress: 50, pay: -121 }, { d: -112, gross: 1600, reference: 'OFS-PC-02', progress: 100, pay: -96 }] });
  swo({ d: -60, project: 'commercial', sub: 'mep', item: 'E.1', value: 28200, retentionPct: 10, scope_en: 'Complete electrical, plumbing, drainage and fire-fighting installation', scope_ar: 'تنفيذ كامل الأعمال الكهربائية والصحية والصرف ومكافحة الحريق', certs: [{ d: -7, gross: 1400, reference: 'AJM/IPA/01', progress: 5 }] });

  // Whatever the daily logs did not reach (a Friday, say) is brought to today's surveyed progress.
  at(-1, 1730, 'qs', 'progress sync', () => {
    for (const seed of [VILLA, COMMERCIAL]) {
      for (const item of seed.boq) {
        const current = tx.find('boqItems', boq(seed.key, item.code))!;
        if (current.progressPct !== item.progress) must(contracting.setBoqProgress(tx, current.id, item.progress));
      }
    }
  });

  /* --------------------------------- replay ------------------------------- */

  steps.sort((a, b) => a.day - b.day || a.minute - b.minute || a.seq - b.seq);
  for (const step of steps) {
    clock.today = date(step.day);
    clock.who = step.who;
    const at0 = Date.parse(atOmanTime(clock.today, 0, step.minute));
    clock.now = new Date(Math.min(at0, realNow - 1000)).toISOString();
    try {
      step.run();
    } catch (error) {
      errors.push(`day ${step.day} ${step.label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return { tx, errors, projects, boqId, date };
}

/* -------------------------------------------------------------------------- */
/*  Opening stock                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Work out each SKU's opening stock so that, after everything the scenario
 * sells, issues and receives, the warehouse ends on the planned level and
 * never runs negative on the way.
 */
function planOpenings(dry: ConstructionData): Map<string, number> {
  const lowest = new Map<string, number>();
  for (const m of dry.stockMovements) {
    lowest.set(m.skuId, Math.min(lowest.get(m.skuId) ?? DRY_OPENING, m.balanceAfter));
  }
  const openings = new Map<string, number>();
  for (const seed of SEED_SKUS) {
    const sku = dry.skus.find((s) => s.code === seed.code);
    if (!sku) continue;
    const netChange = sku.stockQty - DRY_OPENING;
    const deepest = (lowest.get(sku.id) ?? DRY_OPENING) - DRY_OPENING;
    openings.set(seed.code, Math.ceil(Math.max(seed.target - netChange, -deepest) - 1e-9));
  }
  return openings;
}

/* -------------------------------------------------------------------------- */
/*  Job cost brought forward                                                  */
/* -------------------------------------------------------------------------- */

const BROUGHT_FORWARD: Record<BudgetType, { en: string; ar: string }> = {
  material: { en: 'Materials to date (brought forward)', ar: 'مواد حتى تاريخه (رصيد مرحّل)' },
  labor: { en: 'Site labour to date (brought forward)', ar: 'أجور عمالة حتى تاريخه (رصيد مرحّل)' },
  equipment: { en: 'Equipment to date (brought forward)', ar: 'معدات حتى تاريخه (رصيد مرحّل)' },
  subcontract: { en: 'Subcontract work to date (brought forward)', ar: 'أعمال مقاولي الباطن حتى تاريخه (رصيد مرحّل)' },
};

/**
 * The detailed documents only cover the recent weeks. The job cost each BOQ
 * item accumulated before that is brought forward as summary rows, sized so
 * that actual cost to date = budget × progress × the item's planned overrun.
 * All of them predate the current month, so the ledger baseline covers them.
 */
function broughtForwardCosts(
  data: ConstructionData,
  seeds: readonly SeedProject[],
  projects: Map<string, Project>,
  boqId: Map<string, string>,
  date: (day: number) => ISODate,
): ProjectCost[] {
  const booked = new Map<string, Baisa>();
  for (const cost of data.projectCosts) {
    const key = `${cost.boqItemId ?? ''}|${cost.type}`;
    booked.set(key, (booked.get(key) ?? 0) + cost.amount);
  }
  const rows: ProjectCost[] = [];
  let n = 0;
  for (const seed of seeds) {
    const project = projects.get(seed.key);
    if (!project) continue;
    for (const item of seed.boq) {
      const id = boqId.get(`${seed.key}/${item.code}`);
      const record = data.boqItems.find((b) => b.id === id);
      if (!record || item.progress <= 0) continue;
      const [from, to] = item.window;
      for (const type of ['material', 'labor', 'equipment', 'subcontract'] as const) {
        const target = roundBaisa((record.budget[type] * item.progress * item.factor) / 100);
        const gap = target - (booked.get(`${record.id}|${type}`) ?? 0);
        if (gap < 1000) continue;
        const parts = to - from >= 40 ? 3 : to - from >= 12 ? 2 : 1;
        let remaining = gap;
        for (let p = 0; p < parts; p++) {
          const amount = p === parts - 1 ? remaining : Math.round(gap / parts / 1000) * 1000;
          remaining -= amount;
          rows.push({
            id: `cost_bf_${++n}`,
            projectId: project.id,
            boqItemId: record.id,
            date: date(Math.round(from + ((to - from) * (p + 1)) / parts)),
            type,
            amount,
            ref: `BF-${project.code.replace(/^PRJ-/, '')}-${item.code}`,
            source: 'opening',
            description_en: BROUGHT_FORWARD[type].en,
            description_ar: BROUGHT_FORWARD[type].ar,
            createdBy: EMPLOYEE.qs,
          });
        }
      }
    }
  }
  return rows;
}

/* -------------------------------------------------------------------------- */
/*  Ledger & audit extracts                                                   */
/* -------------------------------------------------------------------------- */

/** Typical monthly overheads of the division (OMR) and whether VAT applies. */
export const MONTHLY_OVERHEADS: readonly { category: keyof typeof LEDGER; monthly: number; vatable: boolean; en: string; ar: string }[] = [
  { category: 'SALARIES', monthly: 9500, vatable: false, en: 'Salaries and wages — month to date', ar: 'الرواتب والأجور — حتى تاريخه' },
  { category: 'RENT_UTILITIES', monthly: 2800, vatable: true, en: 'Warehouse rent and utilities — month to date', ar: 'إيجار المستودع والمرافق — حتى تاريخه' },
  { category: 'ADMIN', monthly: 1900, vatable: true, en: 'Administration — month to date', ar: 'المصروفات الإدارية — حتى تاريخه' },
];

function currentMonthLedger(tx: Tx, today: ISODate): { ledger: LedgerInput[]; reversals: SeedBundle['reversals'] } {
  const monthStart = startOfMonth(today);
  const kept: LedgerInput[] = [];
  const earlier: LedgerInput[] = [];
  const reversals: SeedBundle['reversals'] = [];
  for (const effect of tx.effects) {
    if (effect.kind === 'post') {
      if ((effect.input.date ?? today) >= monthStart) kept.push(effect.input);
      else earlier.push(effect.input);
      continue;
    }
    // A reversal of this month's postings keeps the originals: the store reverses them by reference once they
    // are posted, as a live void does, so the ledger shows the pair (the seed's voids are dated today, the day
    // the core dates a reversal) …
    if (kept.some((p) => p.ref === effect.ref)) {
      const by = tx.audits.find((a) => a.action === 'void' && a.entityId === effect.ref)?.actor?.id ?? 'system';
      reversals.push({ ref: effect.ref, memo: effect.memo, by });
    }
    // … and mirrors, in this month, postings the baseline of an earlier month already covers.
    if (effect.date >= monthStart) {
      for (const posted of earlier.filter((p) => p.ref === effect.ref)) {
        kept.push({ ...posted, date: effect.date, amount: -posted.amount, vat: -(posted.vat ?? 0), memo_en: effect.memo.en, memo_ar: effect.memo.ar });
      }
    }
  }
  const dayOfMonth = Number(today.slice(8, 10));
  const daysInMonth = Number(endOfMonth(today).slice(8, 10));
  for (const overhead of MONTHLY_OVERHEADS) {
    const amount = roundBaisa((omr(overhead.monthly) * dayOfMonth) / daysInMonth);
    kept.push({
      date: today,
      sector: SECTOR,
      category: LEDGER[overhead.category],
      amount,
      vat: overhead.vatable ? percentOf(amount, COMPANY.defaultVatPct) : 0,
      ref: `ACC-${today.slice(0, 7)}`,
      refType: 'accrual',
      memo_en: overhead.en,
      memo_ar: overhead.ar,
      source: 'seed',
    });
  }
  return { ledger: kept, reversals };
}

/** The approvals, rejections, certifications and other notable moments of the replay — about two dozen. */
function auditExtract(events: readonly AuditEvent[]): AuditEvent[] {
  const notable = events.filter(
    (e) =>
      e.action === 'approve' ||
      e.action === 'reject' ||
      e.action === 'void' ||
      (e.action === 'post' && e.entity === 'ipc') ||
      e.entity === 'retention_release' ||
      e.entity === 'stock_adjustment' ||
      (e.action === 'status' && e.entity === 'project'),
  );
  // Keep the trail varied: at most three of each kind of event, except certificates, which all stay.
  const byKind = new Map<string, AuditEvent[]>();
  for (const event of notable.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))) {
    const kind = `${event.action}:${event.entity}`;
    byKind.set(kind, [...(byKind.get(kind) ?? []), event]);
  }
  const kept: AuditEvent[] = [];
  for (const [kind, list] of byKind) kept.push(...(kind === 'post:ipc' ? list : list.slice(-3)));
  return kept.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
}

/**
 * Month-end summary postings for the months before the current one, at the
 * division's typical monthly magnitudes (OMR): material sales 95,000 against
 * 78,000 cost of sales; contract revenue 62,000 against site materials
 * 21,000, labour 12,500, subcontractors 11,000 and equipment 4,200; overheads
 * 14,200. Building activity slows in the summer heat and picks up from October.
 */
export function buildLedgerBaseline(): LedgerInput[] {
  const season = [1.04, 1.05, 1.08, 1, 0.95, 0.87, 0.82, 0.85, 0.96, 1.05, 1.09, 1.07];
  return buildMonthlyBaseline({
    sector: SECTOR,
    seed: 4263,
    yearlyGrowth: 0.08,
    vatRatePct: COMPANY.defaultVatPct,
    lines: [
      { category: LEDGER.MATERIAL_SALES, monthly: omr(95000), seasonality: season, vatable: true },
      // Input VAT on stock purchases is carried on the cost-of-sales summary line.
      { category: LEDGER.MATERIAL_COGS, monthly: omr(78000), seasonality: season, vatable: true },
      { category: LEDGER.CONTRACT_REVENUE, monthly: omr(62000), seasonality: season, vatable: true, jitter: 0.12 },
      { category: LEDGER.SITE_MATERIALS, monthly: omr(21000), seasonality: season, jitter: 0.1 },
      { category: LEDGER.SITE_LABOR, monthly: omr(12500), seasonality: season },
      { category: LEDGER.SUBCONTRACT, monthly: omr(11000), seasonality: season, vatable: true, jitter: 0.12 },
      { category: LEDGER.EQUIPMENT, monthly: omr(4200), seasonality: season },
      ...MONTHLY_OVERHEADS.map((o) => ({ category: LEDGER[o.category], monthly: omr(o.monthly), vatable: o.vatable, jitter: 0.03 })),
    ],
  });
}

/* -------------------------------------------------------------------------- */
/*  Public                                                                    */
/* -------------------------------------------------------------------------- */

/** Build the whole demo data set as of today. Deterministic for a given day. */
export function buildSeed(): SeedBundle {
  const today = todayISO();
  const realNow = Date.now();
  const dry = replay(null, today, realNow);
  const real = replay(planOpenings(dry.tx.data), today, realNow);
  const data = real.tx.data;
  data.projectCosts = [
    ...broughtForwardCosts(data, [VILLA, COMMERCIAL, BOUNDARY, FITOUT], real.projects, real.boqId, real.date),
    ...data.projectCosts,
  ].sort((a, b) => a.date.localeCompare(b.date));
  const current = currentMonthLedger(real.tx, today);
  return {
    data,
    ledger: current.ledger,
    reversals: current.reversals,
    audits: auditExtract(real.tx.audits),
    sequences: [...real.tx.sequences.values()],
    errors: [...dry.errors.map((e) => `dry run — ${e}`), ...real.errors],
  };
}
