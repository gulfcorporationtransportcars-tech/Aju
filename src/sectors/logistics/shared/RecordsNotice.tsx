/**
 * The notice above a report whose period starts before the documents on
 * record do. The device keeps a window of detailed documents (waybills,
 * fill-ups, job cards); earlier months exist only as monthly totals in the
 * group ledger. A 90-day or fiscal-year report then covers only the recorded
 * part of its period, and says so here, with the dates it really covers.
 */
import type { ReactNode } from 'react';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import type { ISODate } from '@/core/types';
import { Alert } from '@/core/ui';
import { fleetRecordsStart, recordedPart, startsBeforeRecords, tripRecordsStart, useLogisticsQuery, type Period } from '@/sectors/logistics/data';

/** Which documents a report is built from. */
export type RecordsKind = 'trips' | 'invoices' | 'fleet';

const t = defineMessages({
  tripsTitle: { en: 'Waybill records start on {date}', ar: 'تبدأ سجلات بوالص الشحن في {date}' },
  invoicesTitle: { en: 'Invoice records start on {date}', ar: 'تبدأ سجلات الفواتير في {date}' },
  fleetTitle: { en: 'Fill-ups and job cards on record start on {date}', ar: 'تبدأ سجلات تعبئة الوقود وأوامر الصيانة في {date}' },
  covers: {
    en: 'These figures cover {from} to {to}, not the whole period chosen.',
    ar: 'تغطي هذه الأرقام الفترة من {from} إلى {to}، وليس كامل الفترة المختارة.',
  },
  nothingCovered: {
    en: 'Nothing of the period chosen is on record in detail.',
    ar: 'لا توجد سجلات تفصيلية لأي جزء من الفترة المختارة.',
  },
  ledgerTrips: {
    en: 'Earlier months are only in the monthly ledger totals (the revenue chart on the dashboard).',
    ar: 'الأشهر السابقة متاحة فقط كمجاميع شهرية في دفتر الأستاذ (مخطط الإيرادات في لوحة القيادة).',
  },
  ledgerInvoices: {
    en: 'Invoices dated earlier are the older ones that were still open when records began; earlier months are only in the monthly ledger totals.',
    ar: 'الفواتير الأقدم المعروضة هي التي كانت لا تزال مفتوحة عند بدء السجلات، والأشهر السابقة متاحة فقط كمجاميع شهرية في دفتر الأستاذ.',
  },
  ledgerFleet: {
    en: 'Earlier fuel and maintenance spend is only in the monthly ledger totals (the chart on the dashboard).',
    ar: 'إنفاق الوقود والصيانة في الأشهر السابقة متاح فقط كمجاميع شهرية في دفتر الأستاذ (المخطط في لوحة القيادة).',
  },
});

const TITLE = { trips: t.tripsTitle, invoices: t.invoicesTitle, fleet: t.fleetTitle } as const;
const LEDGER_NOTE = { trips: t.ledgerTrips, invoices: t.ledgerInvoices, fleet: t.ledgerFleet } as const;

/** First day of continuous records of a kind (waybills and invoices share the trip records). */
export function useRecordsStart(kind: RecordsKind): ISODate | null {
  const today = todayISO();
  return useLogisticsQuery((data) => (kind === 'fleet' ? fleetRecordsStart(data, today) : tripRecordsStart(data, today)), [kind, today]);
}

export interface RecordsNoticeProps {
  kind: RecordsKind;
  /** The report period. */
  period: Period;
  /** First day of continuous records (`useRecordsStart`). */
  recordsStart: ISODate | null;
  /** A sentence of the screen's own, added after the standard wording. */
  children?: ReactNode;
  className?: string;
}

/** Nothing when the records cover the whole period; otherwise an information alert with the dates really covered. */
export function RecordsNotice({ kind, period, recordsStart, children, className }: RecordsNoticeProps) {
  const { tr, date } = useI18n();
  if (!recordsStart || !startsBeforeRecords(period, recordsStart)) return null;
  const covered = recordedPart(period, recordsStart, todayISO());
  return (
    <Alert tone="info" title={tr(TITLE[kind], { date: date(recordsStart, 'medium') })} className={className}>
      <span data-testid="records-notice">
        {covered ? tr(t.covers, { from: date(covered.from, 'medium'), to: date(covered.to, 'medium') }) : tr(t.nothingCovered)} {tr(LEDGER_NOTE[kind])}
        {children ? <> {children}</> : null}
      </span>
    </Alert>
  );
}
