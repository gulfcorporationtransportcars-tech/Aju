/** Shared fixtures for the construction data-layer tests. */
import { GENESIS_HASH, useAudit } from '@/core/audit';
import { useAuth } from '@/core/auth';
import { nowISO } from '@/core/date';
import { useLedger, type LedgerEntry } from '@/core/ledger';
import { omr } from '@/core/money';
import { useNumbering } from '@/core/numbering';
import { useSettings } from '@/core/settings';
import type { Result } from '@/core/types';
import {
  addBoqItem,
  addCustomer,
  addSku,
  addSupplier,
  createProject,
  getConstruction,
  resetConstructionData,
  type BoqItem,
  type Customer,
  type Project,
  type ProjectInput,
  type Sku,
  type Supplier,
} from '../index';

export type Who = 'owner' | 'mgr' | 'sales' | 'proc' | 'store' | 'site' | 'qs' | 'dispatcher' | 'nobody';

const USER_ID: Record<Exclude<Who, 'nobody'>, string> = {
  owner: 'usr_dh-0001',
  mgr: 'usr_cn-2001',
  sales: 'usr_cn-2002',
  proc: 'usr_cn-2003',
  store: 'usr_cn-2004',
  site: 'usr_cn-2005',
  qs: 'usr_cn-2006',
  dispatcher: 'usr_lg-1002',
};

/** Switch the signed-in user without going through the login screen (no audit entries, no hashing). */
export function as(who: Who): void {
  useAuth.setState({
    session: who === 'nobody' ? null : { userId: USER_ID[who], workspace: 'construction', startedAt: nowISO(), method: 'password' },
  });
}

/** Empty company file, empty ledger / audit / numbering, VAT 5 %, manager signed in. */
export function resetAll(): void {
  useLedger.setState({ entries: [], seededKeys: [] });
  useAudit.setState({ entries: [], anchorHash: GENESIS_HASH, seededKeys: [] });
  useNumbering.setState({ counters: {} });
  useSettings.setState({ vatEnabled: true, vatRatePct: 5 });
  resetConstructionData();
  as('mgr');
}

/** Unwrap a successful result or fail the test with the error code. */
export function ok<T>(result: Result<T, string>): T {
  if (!result.ok) throw new Error(`expected ok, got error "${result.error}"`);
  return result.value;
}

/** The error code of a refused action (fails the test if it succeeded). */
export function errorOf(result: Result<unknown, string>): string {
  if (result.ok) throw new Error('expected an error, but the action succeeded');
  return result.error;
}

export const ledger = (): LedgerEntry[] => useLedger.getState().entries;
export const ledgerFor = (ref: string): LedgerEntry[] => ledger().filter((e) => e.ref === ref);
export const auditCount = (): number => useAudit.getState().entries.length;
export const lastAudit = () => useAudit.getState().entries[useAudit.getState().entries.length - 1]!;
export const sku = (id: string): Sku => getConstruction().skus.find((s) => s.id === id)!;

export interface Fixture {
  cement: Sku;
  rebar: Sku;
  sand: Sku;
  /** A zero-rated item, to exercise exempt lines. */
  exempt: Sku;
  creditCustomer: Customer;
  cashCustomer: Customer;
  supplier: Supplier;
  /** A supplier that is not VAT-registered. */
  smallSupplier: Supplier;
}

/**
 * A small warehouse: cement (bag / ton 20 / pallet 40), 12 mm rebar (bar / ton 93.75), washed sand (m³ / trip 20),
 * a credit customer with a 5,000 OMR limit on wholesale prices, a retail cash customer and two suppliers.
 */
export function fixture(): Fixture {
  as('mgr');
  const cement = ok(
    addSku({
      code: 'CEM-OPC-50', name_en: 'OPC cement 50 kg', name_ar: 'أسمنت بورتلاندي 50 كجم', category: 'cement', baseUnit: 'bag',
      units: [{ unit: 'ton', factor: 20 }, { unit: 'pallet', factor: 40, barcode: '6071200050017' }],
      retailPrice: omr(1.45), wholesalePrice: omr(1.38), cost: omr(1.27), openingQty: 1000, minStock: 400, reorderQty: 800, bin: 'A-01',
    }),
  );
  const rebar = ok(
    addSku({
      code: 'STL-RB-12', name_en: 'Rebar 12 mm × 12 m', name_ar: 'حديد تسليح 12 ملم × 12 م', category: 'steel', baseUnit: 'bar',
      units: [{ unit: 'ton', factor: 93.75 }],
      retailPrice: omr(2.6), wholesalePrice: omr(2.48), cost: omr(2.3), openingQty: 500, minStock: 300, reorderQty: 750, bin: 'S-03',
    }),
  );
  const sand = ok(
    addSku({
      code: 'AGG-SND-W', name_en: 'Washed sand', name_ar: 'رمل مغسول', category: 'aggregates', baseUnit: 'm3',
      units: [{ unit: 'trip', factor: 20 }],
      retailPrice: omr(4.5), wholesalePrice: omr(4), cost: omr(3.2), openingQty: 100, minStock: 60, reorderQty: 160, bin: 'G-01',
    }),
  );
  const exempt = ok(
    addSku({
      code: 'EXM-01', name_en: 'Zero-rated item', name_ar: 'صنف معفى من الضريبة', category: 'hardware', baseUnit: 'pcs',
      retailPrice: omr(10), wholesalePrice: omr(9), cost: omr(7), openingQty: 50, minStock: 5, reorderQty: 20, vatable: false,
    }),
  );
  const creditCustomer = ok(
    addCustomer({
      name_en: 'Sur Contracting LLC', name_ar: 'شركة صور للمقاولات ش.م.م', address_en: 'Sur', address_ar: 'صور', type: 'credit',
      priceTier: 'wholesale', phone: '+968 2554 0000', creditLimit: omr(5000), paymentTermsDays: 30,
    }),
  );
  const cashCustomer = ok(
    addCustomer({
      name_en: 'Hamad Al Araimi', name_ar: 'حمد العريمي', address_en: 'Sur', address_ar: 'صور', type: 'cash', priceTier: 'retail',
      phone: '+968 9900 0000',
    }),
  );
  const supplier = ok(
    addSupplier({
      name_en: 'Cement Distribution Est.', name_ar: 'مؤسسة توزيع الأسمنت', address_en: 'Muscat', address_ar: 'مسقط', phone: '+968 2444 0000',
      vatRegistered: true, paymentTermsDays: 30, categories: ['cement', 'steel'], leadTimeDays: 2,
    }),
  );
  const smallSupplier = ok(
    addSupplier({
      name_en: 'Local Crusher', name_ar: 'الكسارة المحلية', address_en: 'Al Kamil', address_ar: 'الكامل', phone: '+968 9911 0000',
      vatRegistered: false, paymentTermsDays: 15, categories: ['aggregates', 'cement'], leadTimeDays: 5,
    }),
  );
  return { cement, rebar, sand, exempt, creditCustomer, cashCustomer, supplier, smallSupplier };
}

export const PROJECT_TERMS: ProjectInput = {
  name_en: 'Test villa', name_ar: 'فيلا تجريبية', clientName_en: 'Client', clientName_ar: 'المالك', clientContact: 'Client',
  clientPhone: '+968 9000 0000', type: 'villa', location_en: 'Sur', location_ar: 'صور', wilayat_en: 'Sur', wilayat_ar: 'صور',
  contractValue: omr(100000), startDate: '2020-01-01', handoverDate: '2035-01-01', advancePct: 10, advanceRecoveryPct: 25,
  retentionPct: 10, retentionCapPct: 5, dlpMonths: 12, paymentTermsDays: 30, siteEngineerId: 'CN-2005', qsId: 'CN-2006', status: 'active',
};

/** An active project with BOQ items `[code, quantity, rate OMR, material budget OMR, labour budget OMR]`. */
export function project(
  items: readonly (readonly [string, number, number, number, number])[],
  terms: Partial<ProjectInput> = {},
): { project: Project; items: BoqItem[] } {
  as('mgr');
  const created = ok(createProject({ ...PROJECT_TERMS, ...terms }));
  const boq = items.map(([code, quantity, rate, material, labor]) =>
    ok(
      addBoqItem(created.id, {
        code, section_en: 'Works', section_ar: 'الأعمال', description_en: `Item ${code}`, description_ar: `البند ${code}`,
        unit: 'ls', quantity, rate: omr(rate), budget: { material: omr(material), labor: omr(labor), equipment: 0, subcontract: 0 },
      }),
    ),
  );
  return { project: created, items: boq };
}
