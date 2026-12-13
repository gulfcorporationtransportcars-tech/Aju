/**
 * A daily site report in full: the day's weather, progress note and issues, the manpower attendance with the
 * cost of every row, the BOQ progress it recorded and where the labour cost went — with print and amend.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FilePen, Printer } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Alert, Badge, Button, DataTable, Drawer, KeyValue, Money, cn, type Column } from '@/core/ui';
import {
  manDaysOf,
  manpowerRowCost,
  tradeLabels,
  useConstruction,
  vocab,
  type BoqItem,
  type BoqProgressUpdate,
  type ManpowerRow,
} from '@/sectors/construction/data';
import { usePermissions, useUserName } from '../hooks';
import { formatPct, formatQty } from '../lib';
import { m } from '../messages';
import { BoqItemCell, WeatherBadge } from './bits';
import { DailyReportPreview } from './documents';

export interface SiteLogDrawerProps {
  logId: string;
  onClose: () => void;
  /** Open the amend form for this report. */
  onAmend: (logId: string) => void;
}

interface CrewLine {
  key: number;
  row: ManpowerRow;
  item?: BoqItem;
}

interface UpdateLine {
  update: BoqProgressUpdate;
  item?: BoqItem;
}

export function SiteLogDrawer({ logId, onClose, onAmend }: SiteLogDrawerProps) {
  const { tr, L, lang, date, dateTime, money } = useI18n();
  const { path } = useWorkspace();
  const userName = useUserName();
  const permissions = usePermissions();
  const siteLogs = useConstruction((state) => state.siteLogs);
  const projects = useConstruction((state) => state.projects);
  const boqItems = useConstruction((state) => state.boqItems);
  const [printing, setPrinting] = useState(false);

  const log = siteLogs.find((candidate) => candidate.id === logId);
  const project = log ? projects.find((candidate) => candidate.id === log.projectId) : undefined;
  const items = useMemo(() => new Map(boqItems.map((item) => [item.id, item])), [boqItems]);

  if (!log || !project) {
    return (
      <Drawer open onClose={onClose} title={tr(vocab.siteLog)} width="md">
        <Alert tone="warn">{tr(m.logNotFound)}</Alert>
      </Drawer>
    );
  }

  const crew: CrewLine[] = log.manpower.map((row, index) => ({ key: index, row, item: row.boqItemId ? items.get(row.boqItemId) : undefined }));
  const updates: UpdateLine[] = log.progressUpdates.map((update) => ({ update, item: items.get(update.boqItemId) }));
  const headcount = log.manpower.reduce((sum, row) => sum + row.count, 0);
  const manDays = manDaysOf(log.manpower);
  const canAmend = permissions.canLog && project.status !== 'closed';
  const other = lang === 'ar' ? 'en' : 'ar';
  const hasIssues = log.issues_ar.trim() !== '' || log.issues_en.trim() !== '';

  const crewColumns: Column<CrewLine>[] = [
    {
      key: 'trade',
      header: tr(m.trade),
      cell: ({ row }) => <span className="whitespace-nowrap">{tr(tradeLabels[row.trade])}</span>,
      footer: tr(m.totalRow),
    },
    { key: 'item', header: tr(m.workedOn), cell: ({ item }) => <BoqItemCell item={item} /> },
    {
      key: 'count',
      header: tr(vocab.headcount),
      align: 'end',
      cell: ({ row }) => <span className="num">{row.count}</span>,
      footer: <span className="num">{headcount}</span>,
    },
    { key: 'hours', header: tr(m.hours), align: 'end', cell: ({ row }) => <span className="num">{formatQty(row.hours)}</span>, hideBelow: 'sm' },
    {
      key: 'manDays',
      header: tr(vocab.manDays),
      align: 'end',
      cell: ({ row }) => <span className="num">{formatQty(manDaysOf([row]))}</span>,
      footer: <span className="num">{formatQty(manDays)}</span>,
      hideBelow: 'sm',
    },
    { key: 'rate', header: tr(vocab.dailyRate), align: 'end', cell: ({ row }) => <Money value={row.dailyRate} plain />, hideBelow: 'sm' },
    {
      key: 'cost',
      header: tr(m.rowCost),
      align: 'end',
      cell: ({ row }) => <Money value={manpowerRowCost(row)} plain />,
      footer: <Money value={log.laborCost} plain />,
    },
  ];

  const updateColumns: Column<UpdateLine>[] = [
    { key: 'item', header: tr(vocab.boqItem), cell: ({ item }) => <BoqItemCell item={item} className="max-w-64" /> },
    {
      key: 'recorded',
      header: tr(m.recordedProgress),
      align: 'end',
      cell: ({ update }) => <span className="num font-medium">{formatPct(update.progressPct)}</span>,
    },
    {
      key: 'now',
      header: tr(m.progressNow),
      align: 'end',
      cell: ({ update, item }) =>
        item ? (
          <span className="flex flex-col gap-0.5 ltr:items-end rtl:items-start">
            <span className="num">{formatPct(item.progressPct)}</span>
            {item.progressPct !== update.progressPct && item.progressAsOf && item.progressAsOf !== log.date ? (
              <span className="text-xs whitespace-nowrap text-ink-2">{tr(m.asOf, { date: date(item.progressAsOf, 'short') })}</span>
            ) : null}
          </span>
        ) : (
          '—'
        ),
    },
  ];

  const note = (field: 'progress' | 'issues') => {
    const primary = L(log, field);
    const secondary = log[`${field}_${other}`];
    return (
      <div className="flex flex-col gap-1">
        <p className="text-sm whitespace-pre-line text-ink">{primary}</p>
        {secondary && secondary !== primary ? (
          <p className={cn('text-[13px] whitespace-pre-line text-ink-2', lang === 'ar' ? 'text-right' : 'text-left')} lang={other} dir={other === 'ar' ? 'rtl' : 'ltr'}>
            {secondary}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        width="xl"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {tr(vocab.siteLog)} <span className="num">{log.number}</span>
            </span>
            <WeatherBadge weather={log.weather} />
          </span>
        }
        description={date(log.date, 'weekday')}
        footer={
          <>
            <Button icon={Printer} onClick={() => setPrinting(true)}>
              {tr(m.printReport)}
            </Button>
            {canAmend ? (
              <Button variant="primary" icon={FilePen} onClick={() => onAmend(log.id)}>
                {tr(m.amendLog)}
              </Button>
            ) : null}
          </>
        }
      >
        <div className="flex flex-col gap-5">
          <KeyValue
            columns={2}
            items={[
              {
                label: tr(vocab.project),
                value: (
                  <Link to={path(`projects/${project.id}`)} className="text-accent-ink hover:underline">
                    <span className="num">{project.code}</span> {L(project)}
                  </Link>
                ),
              },
              { label: tr(vocab.siteLocation), value: L(project, 'location') },
              {
                label: tr(m.loggedBy),
                value: (
                  <span className="flex flex-col">
                    <span>{userName(log.loggedBy)}</span>
                    <span className="tabular text-[13px] font-normal text-ink-2">{dateTime(log.loggedAt)}</span>
                  </span>
                ),
              },
              {
                label: tr(m.onSiteThatDay),
                value: (
                  <span className="flex flex-col">
                    <span>
                      {tr(m.workersCount, { n: headcount })}
                    </span>
                    <span className="text-[13px] font-normal text-ink-2">{tr(m.manDaysCount, { n: formatQty(manDays) })}</span>
                  </span>
                ),
              },
            ]}
          />
          {log.updatedAt ? (
            <p>
              <Badge tone="info" icon={FilePen}>
                {tr(m.amendedAt, { date: dateTime(log.updatedAt) })}
              </Badge>
            </p>
          ) : null}

          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold text-ink">{tr(m.progressNote)}</h3>
            {note('progress')}
          </section>
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold text-ink">{tr(m.issuesDelays)}</h3>
            {hasIssues ? note('issues') : <p className="text-sm text-ink-2">{tr(m.noIssues)}</p>}
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{tr(m.attendance)}</h3>
            {crew.length > 0 ? (
              <DataTable caption={tr(m.attendance)} columns={crewColumns} rows={crew} rowKey={(line) => String(line.key)} pageSize={0} dense />
            ) : (
              <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[13px] text-ink-2">{tr(m.noAttendance)}</p>
            )}
            <p className="text-[13px] text-ink-2">
              {tr(m.postedNote, { amount: money(log.laborCost), code: project.code })}{' '}
              <Link to={path(`projects/${project.id}?tab=costs&source=site_log`)} className="font-medium text-accent-ink hover:underline">
                {tr(m.openJobCost)}
              </Link>
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{tr(m.boqProgress)}</h3>
            {updates.length > 0 ? (
              <DataTable caption={tr(m.boqProgress)} columns={updateColumns} rows={updates} rowKey={(line) => line.update.boqItemId} pageSize={0} dense />
            ) : (
              <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[13px] text-ink-2">{tr(m.noUpdatesRecorded)}</p>
            )}
          </section>
        </div>
      </Drawer>
      {printing ? <DailyReportPreview log={log} project={project} boqItems={boqItems} onClose={() => setPrinting(false)} /> : null}
    </>
  );
}
