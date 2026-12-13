/**
 * The retention ledger of one project: the terms (rate, cap, defects liability period), what each certificate
 * withheld and the running total, the releases received, the balance held, and the two scheduled releases —
 * half at practical completion, the remainder when the DLP ends — with the action to record one when it is due.
 * All figures are the data layer's `retentionLedger`.
 */
import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { LockOpen, Milestone } from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import type { ISODate } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  DateInput,
  EmptyState,
  Field,
  Input,
  KeyValue,
  LinkButton,
  Modal,
  Money,
  Panel,
  useToast,
  type Column,
} from '@/core/ui';
import {
  errorMessage,
  projectStatusLabels,
  releaseRetention,
  retentionReleaseLabels,
  vocab,
  type RetentionLedger,
  type RetentionRelease,
  type RetentionScheduleRow,
} from '@/sectors/construction/data';
import { useDayCount, useUserName } from '../hooks';
import { csvAmount, formatPct, monthsText } from '../lib';
import { m } from '../messages';
import { ReleaseStageBadge } from './bits';

type CertificateRow = RetentionLedger['rows'][number];

/* ------------------------------ release dialog ---------------------------- */

function ReleaseDialog({ ledger, row, onClose }: { ledger: RetentionLedger; row: RetentionScheduleRow; onClose: () => void }) {
  const { tr, L, date, money } = useI18n();
  const toast = useToast();
  const formId = useId();
  const today = todayISO();
  const [releasedOn, setReleasedOn] = useState<ISODate | ''>(today);
  const [reference, setReference] = useState('');
  const [failure, setFailure] = useState<string | null>(null);

  const dateError =
    releasedOn === ''
      ? tr(common.required)
      : releasedOn > today
        ? tr(errorMessage('future_date'))
        : row.dueDate && releasedOn < row.dueDate
          ? tr(m.releaseBeforeDue, { date: date(row.dueDate) })
          : null;

  const submit = () => {
    if (dateError || releasedOn === '') return;
    const result = releaseRetention(ledger.project.id, row.kind, { date: releasedOn, ...(reference.trim() ? { reference: reference.trim() } : {}) });
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.retentionReleased, { amount: money(result.value.amount), project: L(ledger.project) }));
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={tr(m.releaseTitle)}
      description={tr(m.releaseIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={LockOpen} disabled={Boolean(dateError)} data-testid="retention-release-confirm">
            {tr(m.releaseConfirm)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {failure ? <Alert tone="bad">{failure}</Alert> : null}
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(vocab.project), value: L(ledger.project) },
            { label: tr(m.colRelease), value: tr(retentionReleaseLabels[row.kind]) },
            { label: tr(m.colHeld), value: <Money value={ledger.held} /> },
            { label: tr(m.colReleased), value: <Money value={ledger.released} /> },
            { label: tr(m.colBalanceHeld), value: <Money value={ledger.balance} /> },
            { label: tr(m.releaseAmount), value: <Money value={row.amount} strong className="text-base" /> },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.releaseDate)} required error={dateError ?? undefined}>
            <DateInput name="releasedOn" value={releasedOn} onChange={setReleasedOn} max={today} {...(row.dueDate ? { min: row.dueDate } : {})} />
          </Field>
          <Field label={tr(common.reference)} hint={tr(m.referenceHint)}>
            <Input ltr name="reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------ schedule row ------------------------------ */

function ScheduleRow({ row, canRelease, onRelease }: { row: RetentionScheduleRow; canRelease: boolean; onRelease: () => void }) {
  const { tr, date } = useI18n();
  const dayCount = useDayCount();
  const today = todayISO();
  const away = row.dueDate ? daysBetween(today, row.dueDate) : null;

  const when =
    row.status === 'released' && row.release
      ? tr(m.releasedOn, { date: date(row.release.date) })
      : row.dueDate
        ? tr(row.status === 'due' ? m.dueSinceDate : m.dueDateOn, { date: date(row.dueDate) })
        : tr(m.dateUnknown);
  const countdown =
    row.status === 'scheduled' && away !== null
      ? tr(m.inDays, { days: dayCount(away) })
      : row.status === 'due' && away !== null
        ? away === 0
          ? tr(m.dueToday)
          : tr(m.dueSince, { days: dayCount(-away) })
        : null;

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3" data-testid={`retention-schedule-${row.kind}`}>
      <div className="min-w-0 flex-1 basis-56">
        <p className="text-sm font-medium text-ink">{tr(retentionReleaseLabels[row.kind])}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
          <span>{when}</span>
          {countdown ? (
            <Badge size="sm" tone={row.status === 'due' ? 'warn' : 'neutral'} icon={false}>
              {countdown}
            </Badge>
          ) : null}
          {row.release?.reference ? <span className="num">{row.release.reference}</span> : null}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Money value={row.amount} strong />
        <ReleaseStageBadge stage={row.status} size="sm" />
        {row.status === 'due' && row.amount > 0 && canRelease ? (
          <Button size="sm" variant="primary" icon={LockOpen} onClick={onRelease} data-testid={`release-${row.kind}`}>
            {tr(m.releaseRetention)}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/* --------------------------------- ledger --------------------------------- */

export function RetentionLedgerPanel({ ledger, canRelease }: { ledger: RetentionLedger; canRelease: boolean }) {
  const { tr, L, date, lang } = useI18n();
  const { path } = useWorkspace();
  const userName = useUserName();
  const [releasing, setReleasing] = useState<RetentionScheduleRow | null>(null);
  const { project } = ledger;
  const pending = ledger.schedule.some((row) => row.status === 'pending');

  const certificateColumns: Column<CertificateRow>[] = [
    {
      key: 'ipc',
      header: tr(m.colCertificate),
      cell: ({ ipc }) => (
        <Link to={path(`ipcs/${ipc.id}`)} className="num font-medium whitespace-nowrap text-accent-ink hover:underline">
          {ipc.number}
        </Link>
      ),
      footer: tr(common.total),
    },
    {
      key: 'certified',
      header: tr(m.colCertifiedOn),
      cell: ({ ipc }) => <span className="tabular whitespace-nowrap">{date(ipc.certifiedDate, 'short')}</span>,
      hideBelow: 'sm',
    },
    {
      key: 'gross',
      header: tr(m.colIpcGross),
      align: 'end',
      cell: ({ ipc }) => <Money value={ipc.thisGross} plain className="text-ink-2" />,
      hideBelow: 'sm',
    },
    {
      key: 'retention',
      header: tr(m.colRetentionHeld),
      align: 'end',
      cell: ({ ipc, retention }) => (
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          {ipc.retentionCapped ? (
            <Badge tone="warn" size="sm">
              {tr(m.retCapped)}
            </Badge>
          ) : null}
          <Money value={retention} plain strong />
        </span>
      ),
      footer: <Money value={ledger.held} plain />,
    },
    {
      key: 'cumulative',
      header: tr(m.colCumulative),
      align: 'end',
      cell: ({ cumulative }) => <Money value={cumulative} plain />,
    },
  ];

  const releaseColumns: Column<RetentionRelease>[] = [
    { key: 'date', header: tr(common.date), cell: (release) => <span className="tabular whitespace-nowrap">{date(release.date, 'short')}</span> },
    { key: 'kind', header: tr(m.colRelease), cell: (release) => tr(retentionReleaseLabels[release.kind]), footer: tr(common.total) },
    {
      key: 'reference',
      header: tr(common.reference),
      cell: (release) => (release.reference ? <span className="num">{release.reference}</span> : <span className="text-ink-3">—</span>),
      hideBelow: 'sm',
    },
    { key: 'by', header: tr(m.releasedBy), cell: (release) => userName(release.releasedBy), hideBelow: 'md' },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: (release) => <Money value={release.amount} plain strong />,
      footer: <Money value={ledger.released} plain />,
    },
  ];

  return (
    <Panel
      id={`retention-${project.id}`}
      title={tr(m.ledgerOf, { project: L(project) })}
      subtitle={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num">{project.code}</span>
          <Badge size="sm" icon={false}>
            {tr(projectStatusLabels[project.status])}
          </Badge>
        </span>
      }
      padding="none"
      actions={
        <LinkButton to={path(`ipcs?project=${encodeURIComponent(project.id)}`)} size="sm" icon={Milestone}>
          {tr(vocab.ipcs)}
        </LinkButton>
      }
    >
      <div className="grid gap-px overflow-hidden rounded-b-lg bg-line xl:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col bg-surface">
          <div className="p-4">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(vocab.retention), value: tr(m.retentionRate, { pct: formatPct(ledger.retentionPct) }) },
                {
                  label: ledger.retentionCapPct !== undefined ? tr(m.retentionCapOf, { pct: formatPct(ledger.retentionCapPct) }) : tr(m.retCap),
                  value:
                    ledger.capAmount !== undefined ? (
                      <span className="inline-flex flex-wrap items-center justify-end gap-2">
                        {ledger.capReached ? (
                          <Badge tone="info" size="sm">
                            {tr(m.capReached)}
                          </Badge>
                        ) : null}
                        <Money value={ledger.capAmount} plain />
                      </span>
                    ) : (
                      <span className="text-ink-2">{tr(m.retentionNoCap)}</span>
                    ),
                },
                { label: tr(m.dlpMonths), value: monthsText(project.dlpMonths, lang) },
                {
                  label: tr(vocab.practicalCompletion),
                  value: ledger.practicalCompletionDate ? (
                    <span className="tabular">{date(ledger.practicalCompletionDate)}</span>
                  ) : (
                    <span className="text-ink-2">{tr(m.practicalCompletionNotYet)}</span>
                  ),
                },
                {
                  label: tr(m.dlpEnds),
                  value: ledger.dlpEndDate ? <span className="tabular">{date(ledger.dlpEndDate)}</span> : <span className="text-ink-3">—</span>,
                },
                { label: tr(m.colHeld), value: <Money value={ledger.held} plain /> },
                { label: tr(m.colReleased), value: <Money value={ledger.released} plain /> },
                { label: tr(m.colBalanceHeld), value: <Money value={ledger.balance} strong className="text-base" /> },
              ]}
            />
          </div>

          <section className="border-t border-line">
            <header className="px-4 pt-3">
              <h3 className="text-[13px] font-semibold text-ink">{tr(m.schedule)}</h3>
              <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.scheduleSubtitle)}</p>
            </header>
            <ul className="divide-y divide-line">
              {ledger.schedule.map((row) => (
                <ScheduleRow key={row.kind} row={row} canRelease={canRelease} onRelease={() => setReleasing(row)} />
              ))}
            </ul>
            {pending ? (
              <div className="px-4 pb-4">
                <Alert
                  tone="info"
                  action={
                    <LinkButton to={path(`projects/${project.id}`)} size="sm">
                      {tr(m.openProject)}
                    </LinkButton>
                  }
                >
                  {tr(m.recordCompletionHint)}
                </Alert>
              </div>
            ) : null}
          </section>
        </div>

        <div className="flex min-w-0 flex-col bg-surface">
          <h3 className="px-4 pt-3 pb-2 text-[13px] font-semibold text-ink">{tr(m.retentionByIpc)}</h3>
          <DataTable
            bare
            dense
            caption={tr(m.retentionByIpc)}
            columns={certificateColumns}
            rows={ledger.rows}
            rowKey={({ ipc }) => ipc.id}
            pageSize={0}
            csv={{
              filename: `retention-${project.code}.csv`,
              headers: [tr(m.colCertificate), tr(m.colCertifiedOn), tr(m.colIpcGross), tr(m.colRetentionHeld), tr(m.colCumulative)],
              row: ({ ipc, retention, cumulative }) => [ipc.number, ipc.certifiedDate ?? '', csvAmount(ipc.thisGross), csvAmount(retention), csvAmount(cumulative)],
            }}
            empty={<EmptyState icon={Milestone} title={tr(m.noRetentionRows)} description={tr(m.noRetentionRowsBody)} />}
          />
          <h3 className="border-t border-line px-4 pt-3 pb-2 text-[13px] font-semibold text-ink">{tr(m.releases)}</h3>
          {ledger.releases.length > 0 ? (
            <DataTable bare dense caption={tr(m.releases)} columns={releaseColumns} rows={ledger.releases} rowKey={(release) => release.id} pageSize={0} />
          ) : (
            <p className="px-4 pb-4 text-sm text-ink-2">{tr(m.noReleases)}</p>
          )}
        </div>
      </div>

      {releasing ? <ReleaseDialog ledger={ledger} row={releasing} onClose={() => setReleasing(null)} /> : null}
    </Panel>
  );
}
