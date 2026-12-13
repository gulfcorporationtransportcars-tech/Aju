/**
 * Dialogs of an open payment certificate: recalculate it from progress as it is now (with a before / after
 * comparison from the data layer's preview) and certify it (the step that freezes it and posts revenue).
 */
import { useId, useMemo, useState } from 'react';
import { BadgeCheck, Calculator } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, DataTable, DateInput, DocText, Field, KeyValue, Modal, Money, useToast, type Column } from '@/core/ui';
import {
  certifyIpc,
  dueDateFrom,
  errorMessage,
  ipcVatAt,
  recalculateIpc,
  useConstruction,
  vocab,
  type Ipc,
  type IpcComputation,
  type Project,
} from '@/sectors/construction/data';
import { useDayCount } from '../hooks';
import { formatPct, ipcIsStale, ipcVatChanged } from '../lib';
import { m } from '../messages';

/* ------------------------------- recalculate ------------------------------ */

interface CompareRow {
  key: string;
  label: string;
  stored: Baisa;
  fresh: Baisa;
  strong?: boolean;
}

export function RecalculateDialog({
  open,
  onClose,
  ipc,
  project,
  fresh,
}: {
  open: boolean;
  onClose: () => void;
  ipc: Ipc;
  project: Project;
  /** What the data layer would compute now (`previewIpc`). */
  fresh: IpcComputation;
}) {
  const { tr, date } = useI18n();
  const toast = useToast();
  const formId = useId();
  const today = todayISO();
  const ipcs = useConstruction((state) => state.ipcs);
  const [periodEnd, setPeriodEnd] = useState<ISODate | ''>(ipc.periodEnd);
  const [failure, setFailure] = useState<string | null>(null);

  const earliest = useMemo(() => {
    let latest = project.startDate;
    for (const other of ipcs) {
      if (other.projectId === project.id && other.id !== ipc.id && other.periodEnd > latest) latest = other.periodEnd;
    }
    return latest;
  }, [ipcs, project.id, project.startDate, ipc.id]);

  const periodError =
    periodEnd === ''
      ? tr(common.required)
      : periodEnd > today
        ? tr(errorMessage('future_date'))
        : periodEnd < project.startDate
          ? tr(m.periodBeforeStart, { date: date(project.startDate) })
          : periodEnd < earliest
            ? tr(m.periodBeforePrevious, { date: date(earliest) })
            : null;
  const nothing = fresh.thisGross <= 0;
  const changed = ipcIsStale(ipc, fresh) || periodEnd !== ipc.periodEnd;
  const valid = !periodError && !nothing && changed;

  const rows: CompareRow[] = [
    { key: 'grossCumulative', label: tr(vocab.grossCumulative), stored: ipc.grossCumulative, fresh: fresh.grossCumulative },
    { key: 'previousCertified', label: tr(vocab.previousCertified), stored: ipc.previousCertified, fresh: fresh.previousCertified },
    { key: 'thisGross', label: tr(vocab.thisGross), stored: ipc.thisGross, fresh: fresh.thisGross, strong: true },
    { key: 'advanceRecovery', label: tr(vocab.advanceRecovery), stored: ipc.advanceRecovery, fresh: fresh.advanceRecovery },
    { key: 'retention', label: tr(vocab.retention), stored: ipc.retention, fresh: fresh.retention },
    { key: 'netCertified', label: tr(vocab.netCertified), stored: ipc.netCertified, fresh: fresh.netCertified, strong: true },
    {
      key: 'vat',
      // When the rate itself moved, both rates are named: each column is VAT at its own rate.
      label:
        ipc.vatRatePct === fresh.vatRatePct
          ? tr(m.vatAt, { pct: formatPct(fresh.vatRatePct) })
          : tr(m.vatRates, {
              old: ipc.vatRatePct > 0 ? formatPct(ipc.vatRatePct) : tr(m.vatNone),
              new: fresh.vatRatePct > 0 ? formatPct(fresh.vatRatePct) : tr(m.vatNone),
            }),
      stored: ipc.vat,
      fresh: fresh.vat,
    },
    { key: 'totalReceivable', label: tr(vocab.totalReceivable), stored: ipc.totalReceivable, fresh: fresh.totalReceivable, strong: true },
  ];
  const columns: Column<CompareRow>[] = [
    { key: 'label', header: tr(m.computation), cell: (row) => <span className={row.strong ? 'font-semibold text-ink' : 'text-ink-2'}>{row.label}</span> },
    { key: 'stored', header: tr(m.recalcStored), align: 'end', cell: (row) => <Money value={row.stored} plain tone="none" className="text-ink-2" /> },
    {
      key: 'fresh',
      header: tr(m.recalcFresh),
      align: 'end',
      cell: (row) => <Money value={row.fresh} plain tone="none" strong={row.strong || row.fresh !== row.stored} />,
    },
  ];

  const submit = () => {
    if (!valid || periodEnd === '') return;
    const result = recalculateIpc(ipc.id, { periodEnd });
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.recalculated, { number: ipc.number }));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.recalcTitle, { number: ipc.number })}
      description={tr(m.recalcIntro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={Calculator} disabled={!valid} data-testid="ipc-recalculate-confirm">
            {tr(m.recalculate)}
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
        {nothing ? <Alert tone="warn">{tr(m.staleNothing)}</Alert> : null}
        <Field label={tr(m.periodEndLabel)} required hint={periodError ? undefined : tr(m.periodEndHint)} error={periodError ?? undefined} className="sm:max-w-60">
          <DateInput name="periodEnd" value={periodEnd} onChange={setPeriodEnd} min={earliest} max={today} />
        </Field>
        <DataTable dense caption={tr(m.recalcTitle, { number: ipc.number })} columns={columns} rows={rows} rowKey={(row) => row.key} pageSize={0} />
        {!nothing && !changed ? <p className="text-[13px] text-ink-2">{tr(m.recalcSame)}</p> : null}
      </form>
    </Modal>
  );
}

/* --------------------------------- certify -------------------------------- */

export function CertifyDialog({ open, onClose, ipc, project }: { open: boolean; onClose: () => void; ipc: Ipc; project: Project }) {
  const { tr, date, money } = useI18n();
  const toast = useToast();
  const dayCount = useDayCount();
  const formId = useId();
  const today = todayISO();
  const vat = useVat();
  // Certification is the tax point: what `certifyIpc` will post is VAT at the rate in force now.
  const taxed = ipcVatAt(ipc, vat.ratePct);
  const rateChanged = ipcVatChanged(ipc, vat.ratePct);
  const [certifiedOn, setCertifiedOn] = useState<ISODate | ''>(today);
  const [failure, setFailure] = useState<string | null>(null);

  const dateError =
    certifiedOn === ''
      ? tr(common.required)
      : certifiedOn > today
        ? tr(errorMessage('future_date'))
        : certifiedOn < ipc.periodEnd
          ? tr(m.certifyBeforePeriod, { date: date(ipc.periodEnd) })
          : null;

  const submit = () => {
    if (dateError || certifiedOn === '') return;
    const result = certifyIpc(ipc.id, { date: certifiedOn });
    if (!result.ok) {
      setFailure(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.certified, { number: ipc.number }), { description: tr(m.certifiedDescription, { amount: money(ipc.thisGross) }) });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(m.certifyTitle, { number: ipc.number })}
      description={<DocText text={tr(m.certifyIntro, { project: project.code })} />}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" icon={BadgeCheck} disabled={Boolean(dateError)} data-testid="ipc-certify-confirm">
            {tr(m.certifyIpc)}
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
        {rateChanged ? (
          <Alert tone="warn" title={tr(m.staleVatTitle)}>
            <span data-testid="ipc-certify-vat-changed">
              {taxed.vatRatePct === 0
                ? tr(m.certifyVatNowOff, { old: formatPct(ipc.vatRatePct) })
                : ipc.vatRatePct === 0
                  ? tr(m.certifyVatNowOn, { new: formatPct(taxed.vatRatePct) })
                  : tr(m.certifyVatChanged, { new: formatPct(taxed.vatRatePct), old: formatPct(ipc.vatRatePct) })}
            </span>
          </Alert>
        ) : null}
        <KeyValue
          columns={1}
          dense
          items={[
            { label: tr(m.certifyRevenue), value: <Money value={ipc.thisGross} /> },
            {
              label: taxed.vatRatePct > 0 ? tr(m.certifyVatAt, { pct: formatPct(taxed.vatRatePct) }) : tr(m.certifyNoVat),
              value: <Money value={taxed.vat} />,
            },
            { label: tr(vocab.advanceRecovery), value: <Money value={ipc.advanceRecovery} /> },
            { label: tr(vocab.retentionHeld), value: <Money value={ipc.retention} /> },
            { label: tr(vocab.totalReceivable), value: <Money value={taxed.totalReceivable} strong /> },
          ]}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.certifyDate)} required error={dateError ?? undefined}>
            <DateInput name="certifiedOn" value={certifiedOn} onChange={setCertifiedOn} min={ipc.periodEnd} max={today} />
          </Field>
          <div>
            <p className="text-[13px] font-medium text-ink">{tr(m.paymentDue)}</p>
            <p className="mt-1.5 flex h-9 items-center text-sm text-ink">
              <span className="tabular">{certifiedOn && !dateError ? date(dueDateFrom(certifiedOn, project.paymentTermsDays)) : '—'}</span>
            </p>
            <p className="text-[13px] text-ink-2">{tr(m.paymentTermsDays, { days: dayCount(project.paymentTermsDays) })}</p>
          </div>
        </div>
      </form>
    </Modal>
  );
}
