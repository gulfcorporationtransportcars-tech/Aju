/**
 * Presentation helpers of the billing module: report periods, place names,
 * joined invoice rows for the register and plain-number formatting for CSV
 * files. Business rules stay in the data layer; nothing here writes state.
 */
import { addDays, currentFiscalYear, fiscalYearRange, monthKey, startOfMonth } from '@/core/date';
import { formatAmount } from '@/core/money';
import type { Baisa, ISODate, Lang } from '@/core/types';
import {
  ALL_TIME,
  getLocation,
  invoiceBalance,
  invoiceDaysPastDue,
  invoicePaid,
  invoiceStatusOn,
  type Client,
  type Invoice,
  type InvoiceDisplayStatus,
  type Period,
} from '@/sectors/logistics/data';

/* --------------------------------- places --------------------------------- */

/** A corridor node's name without its bracketed qualifier: "Muscat (Rusayl logistics)" → "Muscat". */
export function shortPlaceName(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/u, '').trim() || name;
}

/** Localised name of a corridor node (the id itself when the node is unknown). */
export function placeName(id: string | null | undefined, lang: Lang, short = false): string {
  const location = getLocation(id);
  if (!location) return id ?? '';
  const name = lang === 'ar' ? location.name_ar : location.name_en;
  return short ? shortPlaceName(name) : name;
}

/* --------------------------------- numbers -------------------------------- */

/** `24` → "24", `7.5` → "7.5", `12.345` → "12.35" (km, tonnes, litres). */
export function formatQuantity(value: number, maxDecimals = 2): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals }).format(value);
}

/** An amount for a CSV cell: rials with three decimals and no thousands separator, so a spreadsheet reads it as a number. */
export function csvAmount(value: Baisa): string {
  return formatAmount(value, { grouping: false });
}

/** A rate in baisa (per km, per litre) as rials with three decimals: `31.6` → "0.032". */
export function formatRate(baisa: number): string {
  return (baisa / 1000).toFixed(3);
}

/** A waybill count in words, with the Arabic plural a native reader expects: "4 waybills" / "4 بوالص شحن". */
export function waybillsText(count: number, lang: Lang): string {
  if (lang === 'en') return count === 1 ? '1 waybill' : `${count} waybills`;
  if (count === 1) return 'بوليصة شحن واحدة';
  if (count === 2) return 'بوليصتا شحن';
  const tail = count % 100;
  return tail >= 3 && tail <= 10 ? `${count} بوالص شحن` : `${count} بوليصة شحن`;
}

/* --------------------------------- periods -------------------------------- */

export type PeriodPreset = 'all' | 'month' | 'last30' | 'last90' | 'fy' | 'custom';

/** The period filter of a report: a preset, plus the two dates of a custom range. */
export interface PeriodChoice {
  preset: PeriodPreset;
  from: ISODate | '';
  to: ISODate | '';
}

export const ALL_DATES: PeriodChoice = { preset: 'all', from: '', to: '' };

/** The inclusive date range a choice stands for as of `today`. An unfinished custom range is open on that side. */
export function resolvePeriod(choice: PeriodChoice, today: ISODate): Period {
  switch (choice.preset) {
    case 'month':
      return { from: startOfMonth(today), to: today };
    case 'last30':
      return { from: addDays(today, -29), to: today };
    case 'last90':
      return { from: addDays(today, -89), to: today };
    case 'fy': {
      const { start, end } = fiscalYearRange(currentFiscalYear());
      return { from: start, to: end };
    }
    case 'custom':
      return { from: choice.from || ALL_TIME.from, to: choice.to || ALL_TIME.to };
    default:
      return ALL_TIME;
  }
}

/** `true` when the period has no lower or upper bound worth printing. */
export function isOpenPeriod(period: Period): boolean {
  return period.from === ALL_TIME.from && period.to === ALL_TIME.to;
}

/* ------------------------------ invoice rows ------------------------------ */

/** An invoice with the figures the register shows, computed once per render of the list. */
export interface InvoiceRow {
  invoice: Invoice;
  /** Net of VAT (after any discount). */
  net: Baisa;
  vat: Baisa;
  total: Baisa;
  paid: Baisa;
  balance: Baisa;
  displayStatus: InvoiceDisplayStatus;
  daysPastDue: number;
  /** Everything the search box looks through, in both languages. */
  searchText: string;
}

/** Net amount of an invoice: what was posted to revenue. */
export function invoiceNet(invoice: Pick<Invoice, 'totals'>): Baisa {
  return invoice.totals.taxable + invoice.totals.exempt;
}

/** Build the register rows, newest invoice first. */
export function buildInvoiceRows(invoices: readonly Invoice[], clients: readonly Client[], today: ISODate): InvoiceRow[] {
  const clientById = new Map(clients.map((client) => [client.id, client]));
  return invoices
    .map((invoice) => {
      const client = clientById.get(invoice.clientId);
      return {
        invoice,
        net: invoiceNet(invoice),
        vat: invoice.totals.vat,
        total: invoice.totals.total,
        paid: invoicePaid(invoice),
        balance: invoiceBalance(invoice),
        displayStatus: invoiceStatusOn(invoice, today),
        daysPastDue: invoiceDaysPastDue(invoice, today),
        searchText: [
          invoice.number,
          invoice.client.code,
          invoice.client.name_ar,
          invoice.client.name_en,
          client?.name_ar,
          client?.name_en,
          invoice.contractMonth,
          ...invoice.lines.map((line) => line.waybillNo),
          ...invoice.payments.map((payment) => payment.receiptNo),
        ]
          .filter(Boolean)
          .join(' '),
      };
    })
    .sort((a, b) => b.invoice.date.localeCompare(a.invoice.date) || b.invoice.number.localeCompare(a.invoice.number));
}

/** Month keys (`YYYY-MM`) from `from` to `to`, both included. */
export function monthsBetween(from: ISODate, to: ISODate): string[] {
  const months: string[] = [];
  let [year, month] = monthKey(from).split('-').map(Number) as [number, number];
  const last = monthKey(to);
  for (let guard = 0; guard < 600; guard += 1) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (key > last) break;
    months.push(key);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months;
}
