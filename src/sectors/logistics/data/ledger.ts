/**
 * Logistics chart of P&L categories and the ledger postings each document
 * implies.
 *
 * The posting builders are pure: store actions post their result when a
 * document is issued, and the seed derives the current month's ledger from the
 * very same functions — so the group P&L always equals what the sector's
 * documents say.
 *
 * | Event                         | Category                          | Date            | `ref`            |
 * | ----------------------------- | --------------------------------- | --------------- | ---------------- |
 * | Freight tax invoice issued    | FREIGHT (net) + output VAT        | invoice date    | invoice number   |
 * | Contract tax invoice issued   | CONTRACT (net) + output VAT       | invoice date    | invoice number   |
 * | Fuel fill-up recorded         | FUEL (net) + input VAT            | fill date       | fuel log number  |
 * | Maintenance job completed     | MAINTENANCE (net) + input VAT     | completion date | job card number  |
 * | Trip delivered (POD)          | DRIVER_ALLOWANCE, GATE_FEES, TRIP_OTHER | delivery date | waybill number |
 */
import { toOmanDate } from '@/core/date';
import { defineLedgerCategories, type LedgerInput } from '@/core/ledger';
import type { ISODate } from '@/core/types';
import type { FuelLog, Invoice, LogisticsData, MaintenanceJob, Period, Trip, TripCosts, Vehicle } from './types';

/** Logistics P&L categories: `LEDGER.FREIGHT`, `LEDGER.FUEL` … (the value of each key is its own code). */
export const LEDGER = defineLedgerCategories('logistics', {
  FREIGHT: { kind: 'revenue', en: 'Freight revenue', ar: 'إيرادات الشحن' },
  CONTRACT: { kind: 'revenue', en: 'Contract haulage revenue', ar: 'إيرادات عقود النقل' },
  FUEL: { kind: 'direct_cost', en: 'Fuel', ar: 'الوقود' },
  DRIVER_ALLOWANCE: { kind: 'direct_cost', en: 'Driver trip allowances', ar: 'بدلات رحلات السائقين' },
  GATE_FEES: { kind: 'direct_cost', en: 'Gate and port fees', ar: 'رسوم البوابات والموانئ' },
  MAINTENANCE: { kind: 'direct_cost', en: 'Maintenance and tyres', ar: 'الصيانة والإطارات' },
  TRIP_OTHER: { kind: 'direct_cost', en: 'Other trip costs', ar: 'مصاريف رحلات أخرى' },
  SALARIES: { kind: 'overhead', en: 'Salaries and wages', ar: 'الرواتب والأجور' },
  INSURANCE_REGISTRATION: { kind: 'overhead', en: 'Insurance and registration', ar: 'التأمين والتسجيل' },
  DEPRECIATION: { kind: 'overhead', en: 'Fleet depreciation', ar: 'إهلاك الأسطول' },
  ADMIN: { kind: 'overhead', en: 'Administration', ar: 'المصاريف الإدارية' },
});

/** A logistics ledger category code. */
export type LogisticsLedgerCategory = keyof typeof LEDGER;

/** `refType` values used on logistics postings. */
export const LEDGER_REF = {
  invoice: 'freight_invoice',
  fuel: 'fuel_log',
  maintenance: 'maintenance_job',
  waybill: 'waybill',
  accrual: 'overhead_accrual',
} as const;

const SECTOR = 'logistics' as const;

/** Net revenue + output VAT of a freight / contract tax invoice. Nothing for a void invoice. */
export function invoicePostings(invoice: Invoice): LedgerInput[] {
  if (invoice.status === 'void') return [];
  const contract = invoice.source === 'contract';
  return [
    {
      date: invoice.date,
      sector: SECTOR,
      category: contract ? LEDGER.CONTRACT : LEDGER.FREIGHT,
      amount: invoice.totals.taxable + invoice.totals.exempt,
      vat: invoice.totals.vat,
      ref: invoice.number,
      refType: LEDGER_REF.invoice,
      dimension: invoice.client.code,
      memo_en: `${contract ? 'Contract' : 'Freight'} invoice ${invoice.number} to ${invoice.client.name_en}`,
      memo_ar: `${contract ? 'فاتورة عقد' : 'فاتورة شحن'} ${invoice.number} إلى ${invoice.client.name_ar}`,
    },
  ];
}

/** Net fuel cost + recoverable input VAT of one fill-up. */
export function fuelLogPostings(log: FuelLog, vehicle: Vehicle | undefined): LedgerInput[] {
  return [
    {
      date: log.date,
      sector: SECTOR,
      category: LEDGER.FUEL,
      amount: log.net,
      vat: log.vat,
      ref: log.number,
      refType: LEDGER_REF.fuel,
      ...(vehicle ? { dimension: vehicle.plate_en } : {}),
      memo_en: `Diesel ${log.litres} L${vehicle ? ` for ${vehicle.plate_en}` : ''}`,
      memo_ar: `ديزل ${log.litres} لتر${vehicle ? ` للمركبة ${vehicle.plate_ar}` : ''}`,
    },
  ];
}

/** Labour + parts (net) and input VAT of a completed maintenance job. Nothing while the job is open. */
export function maintenancePostings(job: MaintenanceJob, vehicle: Vehicle | undefined): LedgerInput[] {
  if (job.status !== 'completed' || !job.completedDate) return [];
  return [
    {
      date: job.completedDate,
      sector: SECTOR,
      category: LEDGER.MAINTENANCE,
      amount: job.labourCost + job.partsCost,
      vat: job.vat,
      ref: job.number,
      refType: LEDGER_REF.maintenance,
      ...(vehicle ? { dimension: vehicle.plate_en } : {}),
      memo_en: `${job.description_en}${vehicle ? ` (${vehicle.plate_en})` : ''}`,
      memo_ar: `${job.description_ar}${vehicle ? ` (${vehicle.plate_ar})` : ''}`,
    },
  ];
}

/**
 * Direct trip costs (driver allowance, gate / port fees, other costs). Pass a
 * `costs` delta to post an adjustment after delivery; zero lines are skipped
 * by the ledger.
 */
export function tripCostPostings(
  trip: Trip,
  truck: Vehicle | undefined,
  costs: TripCosts = trip.costs,
  date: ISODate | undefined = trip.deliveredAt ? toOmanDate(trip.deliveredAt) : undefined,
): LedgerInput[] {
  const base = {
    ...(date ? { date } : {}),
    sector: SECTOR,
    ref: trip.waybillNo,
    refType: LEDGER_REF.waybill,
    ...(truck ? { dimension: truck.plate_en } : {}),
  };
  return [
    {
      ...base,
      category: LEDGER.DRIVER_ALLOWANCE,
      amount: costs.driverAllowance,
      memo_en: `Driver allowance for waybill ${trip.waybillNo}`,
      memo_ar: `بدل السائق عن بوليصة الشحن ${trip.waybillNo}`,
    },
    {
      ...base,
      category: LEDGER.GATE_FEES,
      amount: costs.gateFees,
      memo_en: `Gate and port fees for waybill ${trip.waybillNo}`,
      memo_ar: `رسوم البوابات والموانئ عن بوليصة الشحن ${trip.waybillNo}`,
    },
    {
      ...base,
      category: LEDGER.TRIP_OTHER,
      amount: costs.otherCosts,
      memo_en: `Other trip costs for waybill ${trip.waybillNo}`,
      memo_ar: `مصاريف أخرى عن بوليصة الشحن ${trip.waybillNo}`,
    },
  ].filter((posting) => posting.amount !== 0);
}

/**
 * Every ledger posting implied by the documents dated inside `period`:
 * invoices by invoice date, fuel by fill date, maintenance by completion date
 * and trip costs by delivery date. Used to seed the current month and to
 * reconcile the ledger against the sector's documents.
 */
export function documentPostings(data: LogisticsData, period: Period): LedgerInput[] {
  const inPeriod = (date: ISODate | null | undefined) => !!date && date >= period.from && date <= period.to;
  const vehicles = new Map(data.vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const postings: LedgerInput[] = [];
  for (const invoice of data.invoices) {
    if (inPeriod(invoice.date)) postings.push(...invoicePostings(invoice));
  }
  for (const log of data.fuelLogs) {
    if (inPeriod(log.date)) postings.push(...fuelLogPostings(log, vehicles.get(log.vehicleId)));
  }
  for (const job of data.maintenanceJobs) {
    if (inPeriod(job.completedDate)) postings.push(...maintenancePostings(job, vehicles.get(job.vehicleId)));
  }
  for (const trip of data.trips) {
    if (trip.status !== 'delivered' || !trip.deliveredAt || !inPeriod(toOmanDate(trip.deliveredAt))) continue;
    postings.push(...tripCostPostings(trip, trip.truckId ? vehicles.get(trip.truckId) : undefined, trip.costsPosted ?? trip.costs));
  }
  return postings;
}
