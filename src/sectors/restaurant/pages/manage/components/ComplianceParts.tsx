/** Parts of the compliance screen: the document drawer with its renewal history, and the 12-month renewal calendar. */
import { useRef } from 'react';
import { CalendarClock, CircleAlert, CircleCheck, CircleX, Pencil, RefreshCw, TriangleAlert, type LucideIcon } from 'lucide-react';
import { findUser, ROLES } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { Badge, Button, DocText, Drawer, ExpiryBadge, KeyValue, Panel, cn, type Tone } from '@/core/ui';
import { COMPLIANCE_TYPE_LABELS, type ComplianceAlert, type ComplianceDoc } from '@/sectors/restaurant/data';
import { termMonths, type RenewalTimeline } from '../lib';
import { COUNTS, comp } from '../messages';
import { countText, staffName } from './shared';

export const STATUS_TONE: Record<ComplianceAlert['status'], Tone> = { expired: 'bad', critical: 'bad', warning: 'warn', ok: 'good' };
/** The same icons as the kit's expiry badge: a cross once expired, a warning while due, a tick while valid. */
const STATUS_ICON: Record<ComplianceAlert['status'], LucideIcon> = { expired: CircleX, critical: TriangleAlert, warning: TriangleAlert, ok: CircleCheck };

/** "40 days" / "Today" / "6 days overdue" — the days left of a document in words. */
export function DaysLeft({ daysLeft }: { daysLeft: number }) {
  const { tr, lang } = useI18n();
  if (daysLeft === 0) return <span className="font-medium text-bad">{tr(comp.expiresToday)}</span>;
  if (daysLeft < 0) return <span className="font-medium text-bad">{tr(comp.overdueBy, { days: countText(-daysLeft, COUNTS.days, lang) })}</span>;
  return <span className={daysLeft <= 7 ? 'font-medium text-bad' : daysLeft <= 30 ? 'font-medium text-warn' : 'text-ink'}>{countText(daysLeft, COUNTS.days, lang)}</span>;
}

/** The staff member a health card belongs to, with their role. */
export function holderOf(doc: ComplianceDoc, lang: 'ar' | 'en'): { name: string; role: string | null } | null {
  if (doc.type !== 'health_card' && !doc.holderId) return null;
  const user = findUser(doc.holderId);
  const stored = lang === 'ar' ? doc.holderName_ar || doc.holderName_en : doc.holderName_en || doc.holderName_ar;
  const name = stored || (doc.holderId ? staffName(doc.holderId, lang) : '');
  if (!name) return null;
  return { name, role: user ? (lang === 'ar' ? ROLES[user.role].label.ar : ROLES[user.role].label.en) : null };
}

/* --------------------------------- drawer --------------------------------- */

export interface ComplianceDrawerProps {
  alert: ComplianceAlert;
  open: boolean;
  onClose: () => void;
  onRenew: () => void;
  onEdit: () => void;
}

/** One document: its current period, holder and notes, and every period it replaced. */
export function ComplianceDrawer({ alert, open, onClose, onRenew, onEdit }: ComplianceDrawerProps) {
  const { tr, L, lang, date } = useI18n();
  const renewRef = useRef<HTMLButtonElement>(null);
  const { doc } = alert;
  const holder = holderOf(doc, lang);
  const history = [...doc.history].reverse();

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={L(doc, 'title')}
      description={tr(COMPLIANCE_TYPE_LABELS[doc.type])}
      initialFocusRef={renewRef}
      footer={
        <>
          <Button icon={Pencil} onClick={onEdit} data-testid="compliance-drawer-edit">
            {tr(comp.editDetails)}
          </Button>
          <Button ref={renewRef} variant="primary" icon={RefreshCw} onClick={onRenew} data-testid="compliance-drawer-renew">
            {tr(comp.renew)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-3">
          <ExpiryBadge date={doc.expiryDate} />
          <span className="text-sm">
            <DaysLeft daysLeft={alert.daysLeft} />
          </span>
        </div>
        <KeyValue
          columns={2}
          items={[
            { label: tr(comp.number), value: <span className="num font-medium">{doc.number}</span> },
            { label: tr(comp.validFor), value: countText(termMonths(doc.issueDate, doc.expiryDate), COUNTS.months, lang) },
            { label: tr(comp.issueDate), value: date(doc.issueDate, 'long') },
            { label: tr(comp.expiryDate), value: date(doc.expiryDate, 'long') },
            ...(holder
              ? [
                  { label: tr(comp.holder), value: holder.name },
                  { label: tr(comp.role), value: holder.role ?? <span className="num">{doc.holderId}</span> },
                ]
              : []),
          ]}
        />
        {doc.notes ? (
          <section>
            <h3 className="mb-1 text-sm font-semibold text-ink">{tr(comp.notes)}</h3>
            <p className="text-sm whitespace-pre-line text-ink">
              <DocText text={doc.notes} />
            </p>
          </section>
        ) : null}
        <section>
          <h3 className="mb-2 text-sm font-semibold text-ink">{tr(comp.history)}</h3>
          {history.length === 0 ? (
            <p className="text-[13px] text-ink-2">{tr(comp.noHistory)}</p>
          ) : (
            <ol className="flex flex-col divide-y divide-line rounded-md border border-line" data-testid="compliance-history">
              {history.map((period) => (
                <li key={`${period.renewedAt}-${period.number}`} className="flex flex-col gap-0.5 px-3 py-2.5 text-sm">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-medium text-ink">
                      {tr(comp.historyPeriod, { from: date(period.issueDate), to: date(period.expiryDate) })}
                    </span>
                    <span className="num text-[13px] text-ink-2">{period.number}</span>
                  </span>
                  <span className="text-[13px] text-ink-2">{tr(comp.renewedBy, { date: date(period.renewedAt), name: staffName(period.by, lang) })}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Drawer>
  );
}

/* -------------------------------- calendar -------------------------------- */

export interface RenewalCalendarProps {
  timeline: RenewalTimeline;
  /** `YYYY-MM` of the current month. */
  currentMonth: string;
  onOpen: (alert: ComplianceAlert) => void;
  className?: string;
}

/** What falls due in each of the next twelve months, with the overdue documents first. */
export function RenewalCalendar({ timeline, currentMonth, onOpen, className }: RenewalCalendarProps) {
  const { tr, L, lang, month, date } = useI18n();
  const lastMonth = timeline.months[timeline.months.length - 1]?.key;

  const entry = (alert: ComplianceAlert) => (
    <li key={alert.doc.id}>
      <button
        type="button"
        onClick={() => onOpen(alert)}
        className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-start outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{L(alert.doc, 'title')}</span>
          <span className="num block text-xs text-ink-2">{date(alert.doc.expiryDate, 'short')}</span>
        </span>
        <Badge tone={STATUS_TONE[alert.status]} icon={STATUS_ICON[alert.status]} size="sm" className="shrink-0">
          {alert.daysLeft < 0
            ? tr(comp.overdueBy, { days: countText(-alert.daysLeft, COUNTS.days, lang) })
            : alert.daysLeft === 0
              ? tr(comp.expiresToday)
              : countText(alert.daysLeft, COUNTS.days, lang)}
        </Badge>
      </button>
    </li>
  );

  return (
    <Panel title={tr(comp.timelineTitle)} subtitle={tr(comp.timelineSubtitle)} padding="none" className={className}>
      <div className="@container" data-testid="compliance-calendar">
        {timeline.overdue.length > 0 ? (
          <section className="border-b border-line bg-bad-soft/40 px-3 py-2.5" aria-label={tr(comp.overdueNow)}>
            <h3 className="flex items-center gap-1.5 px-2 text-[13px] font-semibold text-bad">
              <CircleAlert className="size-4" aria-hidden="true" />
              {tr(comp.overdueNow)}
            </h3>
            <ul className="grid @3xl:grid-cols-2 @5xl:grid-cols-3">{timeline.overdue.map(entry)}</ul>
          </section>
        ) : null}
        {/* Hairlines between the months come from the 1px gaps over the line colour. */}
        <ol aria-label={tr(comp.timelineAria)} className="grid gap-px bg-line @3xl:grid-cols-2 @5xl:grid-cols-3">
          {timeline.months.map((bucket) => {
            const empty = bucket.docs.length === 0;
            return (
              <li key={bucket.key} className="flex min-w-0 flex-col gap-1 bg-surface px-3 py-2.5" data-month={bucket.key}>
                <h3 className={cn('flex items-center justify-between gap-2 px-2 text-[13px]', empty ? 'text-ink-3' : 'font-semibold text-ink')}>
                  <span className="flex items-center gap-1.5">
                    {bucket.key === currentMonth ? <CalendarClock className="size-3.5 text-accent-ink" aria-hidden="true" /> : null}
                    {month(bucket.key, 'long')}
                  </span>
                  {empty ? <span className="font-normal">{tr(comp.nothingDue)}</span> : <span className="num font-normal text-ink-2">{bucket.docs.length}</span>}
                </h3>
                {empty ? null : <ul className="flex min-w-0 flex-col">{bucket.docs.map(entry)}</ul>}
              </li>
            );
          })}
        </ol>
      </div>
      {timeline.later > 0 && lastMonth ? (
        <p className="border-t border-line px-5 py-2.5 text-[13px] text-ink-2">
          {tr(comp.laterNote, { n: countText(timeline.later, COUNTS.documents, lang), month: month(lastMonth, 'long') })}
        </p>
      ) : null}
    </Panel>
  );
}
