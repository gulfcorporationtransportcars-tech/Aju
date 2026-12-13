/**
 * Activity summary of the whole trail for the last 14 days: entries per day
 * stacked by department, and the users who recorded the most.
 */
import { useMemo } from 'react';
import { todayISO } from '@/core/date';
import { BarChart, ChartCard, chartTable, type ChartDatum, type ChartSeries } from '@/core/charts';
import { useI18n } from '@/core/i18n';
import type { ISODate } from '@/core/types';
import { Alert, Avatar, Panel } from '@/core/ui';
import { WORKSPACE_CHART_COLOR } from '@/group/shared/chartColors';
import { countText, ENTRY_COUNT } from '../shared/count';
import { AUDIT_DEPARTMENTS, departmentLabel, type DepartmentId } from '../shared/departments';
import { activityByDay, actorRoleLabel, mostActiveUsers, type AuditRow } from './lib';
import { m } from './messages';

const WINDOW_DAYS = 14;

export interface ActivitySummaryProps {
  rows: readonly AuditRow[];
  /**
   * Oman date of the first entry of the live trail while older entries sit in the archive and are not on
   * screen: days before it are incomplete, and the summary says so.
   */
  liveSince?: ISODate;
  /** Filter the log to one user (clicking a name in "most active"). */
  onSelectActor: (actorId: string) => void;
}

export function ActivitySummary({ rows, liveSince, onSelectActor }: ActivitySummaryProps) {
  const { tr, lang, date, month, num } = useI18n();
  const today = todayISO();

  const days = useMemo(() => activityByDay(rows, today, WINDOW_DAYS), [rows, today]);
  const active = useMemo(() => (days[0] ? mostActiveUsers(rows, days[0].date, 5) : []), [rows, days]);

  // The system column only appears when something was recorded with nobody signed in.
  const departments = useMemo<DepartmentId[]>(
    () => AUDIT_DEPARTMENTS.filter((id) => id !== 'system' || days.some((day) => day.counts.system > 0)),
    [days],
  );
  // A department wears the same colour here as on the finance charts; entries nobody signed in for are the neutral grey.
  const series = useMemo<ChartSeries[]>(
    () => departments.map((id) => ({ id, label: tr(departmentLabel(id)), color: id === 'system' ? 'neutral' : WORKSPACE_CHART_COLOR[id] })),
    [departments, tr],
  );
  const data = useMemo<ChartDatum[]>(
    () =>
      days.map((day) => ({
        key: day.date,
        // "12 Dec" / "12 ديسمبر": short enough for fourteen columns.
        label: `${Number(day.date.slice(8, 10))} ${month(day.date.slice(0, 7), 'narrow')}`,
        values: Object.fromEntries(departments.map((id) => [id, day.counts[id]])),
      })),
    [days, departments, month],
  );
  const count = (value: number) => num(value);
  const first = days[0]?.date ?? today;

  return (
    <section aria-labelledby="audit-activity" className="mt-8">
      <header className="mb-3">
        <h2 id="audit-activity" className="text-base font-semibold text-ink">
          {tr(m.activityTitle)}
        </h2>
        <p className="mt-0.5 text-sm text-ink-2">{tr(m.activitySubtitle)}</p>
      </header>
      {liveSince !== undefined && liveSince > first ? (
        <Alert tone="warn" className="mb-3">
          {tr(m.activityArchiveNote, { date: date(liveSince) })}
        </Alert>
      ) : null}
      <div className="grid gap-4 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title={tr(m.perDayTitle)}
          subtitle={tr(m.perDaySubtitle, { from: date(first), to: date(today) })}
          legend={series}
          table={chartTable(data, series, { categoryHeader: tr(m.day), format: count, total: tr(m.entriesTotal) })}
        >
          <BarChart data={data} series={series} mode="stacked" valueFormat={count} tooltipFormat={count} ariaLabel={tr(m.perDayAria)} />
        </ChartCard>

        <Panel title={tr(m.mostActive)} subtitle={tr(m.mostActiveSubtitle)} padding="none">
          {active.length === 0 ? (
            <p className="p-4 text-sm text-ink-2">{tr(m.mostActiveEmpty)}</p>
          ) : (
            <ol className="divide-y divide-line" data-testid="most-active">
              {active.map((actor) => {
                const name = lang === 'ar' ? actor.name_ar : actor.name_en;
                return (
                  <li key={actor.actorId} className="relative flex items-center gap-3 px-4 py-3 hover:bg-sunken/50 has-[:focus-visible]:bg-accent-soft/60">
                    <Avatar name={name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => onSelectActor(actor.actorId)}
                          aria-label={tr(m.filterToUser, { name })}
                          className="min-w-0 truncate rounded-sm text-start text-sm font-medium text-ink outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
                        >
                          {name}
                        </button>
                        <span className="shrink-0 text-sm font-medium text-ink">{countText(actor.count, ENTRY_COUNT, lang)}</span>
                      </div>
                      <p className="truncate text-[13px] text-ink-2">
                        <span className="num">{actor.actorId}</span> <span>{tr(actorRoleLabel(actor.role))}</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Panel>
      </div>
    </section>
  );
}
