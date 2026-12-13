/**
 * Payment certificate — `ipcs/:id`. The full, transparent computation of the certificate (BOQ progress,
 * approved variations, gross, advance recovery, retention, net, VAT, receivable), its flow
 * Draft → Submitted → Certified → Payment, the client's payments and the printable bilingual certificate.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BadgeCheck, Calculator, FileX2, HandCoins, Printer, Send, Trash2, Undo2 } from 'lucide-react';
import { daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { PrintPreview } from '@/core/print';
import { useVat } from '@/core/settings';
import {
  Alert,
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  StatusPipeline,
  useToast,
  type Column,
} from '@/core/ui';
import {
  discardIpcDraft,
  errorMessage,
  ipcHistory,
  ipcVatAt,
  isCertified,
  paymentMethodLabels,
  previewIpc,
  submitIpc,
  useConstruction,
  vocab,
  withdrawIpc,
  type Payment,
} from '@/sectors/construction/data';
import { IpcStatusBadge, OverdueBadge } from './components/bits';
import { CertifyDialog, RecalculateDialog } from './components/IpcDialogs';
import { Computation } from './components/Computation';
import { IpcDocument } from './components/IpcDocument';
import { IpcBoqPanel, IpcVariationsPanel } from './components/IpcTables';
import { IpcPaymentDialog } from './components/ReceiptDialog';
import { useDayCount, usePermissions, useUserName } from './hooks';
import { formatPct, ipcFlowStep, ipcStaleCauses, ipcVatChanged, isOpenIpc } from './lib';
import { m } from './messages';

type Dialog = 'recalculate' | 'certify' | 'discard' | 'payment' | 'print' | null;

export default function IpcDetailPage() {
  const { id } = useParams();
  const { tr, L, date, dateTime, money } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const vat = useVat();
  const dayCount = useDayCount();
  const userName = useUserName();
  const { canBill } = usePermissions();
  const data = useConstruction();
  const today = todayISO();

  const ipc = data.ipcs.find((candidate) => candidate.id === id || candidate.number === id);
  const project = ipc ? data.projects.find((candidate) => candidate.id === ipc.projectId) : undefined;
  useDocumentTitle(ipc ? tr(m.ipcTitle, { number: ipc.number }) : tr(m.ipcsTitle));

  const [dialog, setDialog] = useState<Dialog>(null);
  const close = () => setDialog(null);

  const history = useMemo(() => (ipc ? ipcHistory(data, ipc.projectId, today) : []), [data, ipc, today]);
  const fresh = useMemo(
    () => (ipc && isOpenIpc(ipc) ? previewIpc(data, ipc.projectId, vat.ratePct) : undefined),
    [data, ipc, vat.ratePct],
  );

  if (!ipc || !project) {
    return (
      <>
        <PageHeader title={tr(m.ipcsTitle)} back={{ to: path('ipcs'), label: tr(m.backToIpcs) }} />
        <Panel>
          <EmptyState
            icon={FileX2}
            title={tr(m.ipcNotFound)}
            description={tr(m.ipcNotFoundBody)}
            action={
              <LinkButton to={path('ipcs')} variant="primary">
                {tr(m.backToIpcs)}
              </LinkButton>
            }
          />
        </Panel>
      </>
    );
  }

  const index = history.findIndex((row) => row.ipc.id === ipc.id);
  const row = history[index];
  const balance = row?.balance ?? 0;
  const overdue = row?.overdue ?? false;
  const previous = index > 0 ? history[index - 1]?.ipc : undefined;
  const next = index >= 0 ? history[index + 1]?.ipc : undefined;
  const certified = isCertified(ipc);
  const open = isOpenIpc(ipc);
  // Why the open certificate is out of date: the VAT rate in force, and / or the work behind it.
  const vatChanged = open && ipcVatChanged(ipc, vat.ratePct);
  const causes = open ? ipcStaleCauses(ipc, fresh) : [];
  const workChanged = causes.length > 0;
  const stale = vatChanged || workChanged;
  // A draft at a rate no longer in force cannot go to the client (`submitIpc` refuses it too).
  const submitBlocked = ipc.status === 'draft' && vatChanged;
  const lastPayment = ipc.payments[ipc.payments.length - 1];

  const run = (result: { ok: true } | { ok: false; error: string }, success: string) => {
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return false;
    }
    toast.success(success);
    return true;
  };

  /** The banner's text: what changed, then what recalculating (or certifying) would give. */
  const staleBody = (): string => {
    if (!fresh) return '';
    const rate = (pct: number) => formatPct(pct);
    const sentences: string[] = [];
    if (vatChanged) {
      sentences.push(
        vat.ratePct === 0
          ? tr(m.staleVatOff, { old: rate(ipc.vatRatePct) })
          : ipc.vatRatePct === 0
            ? tr(m.staleVatOn, { new: rate(vat.ratePct) })
            : tr(m.staleVatRate, { old: rate(ipc.vatRatePct), new: rate(vat.ratePct) }),
      );
      if (workChanged) sentences.push(tr(m.staleWorkToo));
    }
    if (fresh.thisGross <= 0) {
      sentences.push(tr(m.staleNothing));
    } else if (ipc.status === 'draft' || workChanged) {
      // What recalculating gives now: the gross when it moves, always the amount the client is asked for.
      if (fresh.thisGross !== ipc.thisGross) {
        sentences.push(
          tr(m.staleGrossAndTotal, {
            gross: money(fresh.thisGross),
            grossWas: money(ipc.thisGross),
            total: money(fresh.totalReceivable),
            totalWas: money(ipc.totalReceivable),
          }),
        );
      } else if (fresh.totalReceivable !== ipc.totalReceivable) {
        sentences.push(tr(m.staleTotalOnly, { total: money(fresh.totalReceivable), totalWas: money(ipc.totalReceivable) }));
      } else {
        sentences.push(tr(m.staleSameAmounts));
      }
    }
    if (vatChanged && ipc.status === 'draft' && fresh.thisGross > 0) sentences.push(tr(m.staleSubmitFirst));
    if (vatChanged && ipc.status === 'submitted') {
      const taxed = ipcVatAt(ipc, vat.ratePct);
      sentences.push(tr(m.staleVatAtCertify, { total: money(taxed.totalReceivable), totalWas: money(ipc.totalReceivable) }));
    }
    return sentences.join(' ');
  };

  const discard = () => {
    const number = ipc.number;
    if (run(discardIpcDraft(ipc.id), tr(m.discarded, { number }))) {
      navigate(path(`ipcs?project=${encodeURIComponent(project.id)}`), { replace: true });
    } else {
      close();
    }
  };

  const paymentColumns: Column<Payment>[] = [
    {
      key: 'date',
      header: tr(common.date),
      cell: (payment) => <span className="tabular whitespace-nowrap">{date(payment.date)}</span>,
      footer: tr(common.total),
    },
    { key: 'method', header: tr(common.paymentMethod), cell: (payment) => tr(paymentMethodLabels[payment.method]) },
    {
      key: 'reference',
      header: tr(common.reference),
      cell: (payment) => (payment.reference ? <span className="num">{payment.reference}</span> : <span className="text-ink-3">—</span>),
    },
    { key: 'by', header: tr(m.recordedBy), cell: (payment) => userName(payment.recordedBy), hideBelow: 'sm' },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: (payment) => <Money value={payment.amount} plain strong />,
      footer: <Money value={ipc.paidAmount} plain />,
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(m.ipcTitle, { number: ipc.number })}
        back={{ to: path(`ipcs?project=${encodeURIComponent(project.id)}`), label: tr(m.backToIpcs) }}
        meta={
          <>
            <IpcStatusBadge status={ipc.status} />
            {overdue && ipc.dueDate ? <OverdueBadge days={dayCount(daysBetween(ipc.dueDate, today))} /> : null}
            <Link to={path(`projects/${project.id}`)} className="hover:text-accent-ink hover:underline">
              {L(project)}
            </Link>
            <span className="num">{project.code}</span>
          </>
        }
        actions={
          <>
            {canBill && ipc.status === 'draft' ? (
              <>
                <Button variant="ghost" icon={Trash2} onClick={() => setDialog('discard')} data-testid="ipc-discard">
                  {tr(m.discardDraft)}
                </Button>
                <Button icon={Calculator} onClick={() => setDialog('recalculate')} data-testid="ipc-recalculate">
                  {tr(m.recalculate)}
                </Button>
              </>
            ) : null}
            {canBill && ipc.status === 'submitted' ? (
              <Button icon={Undo2} flipIcon onClick={() => run(withdrawIpc(ipc.id), tr(m.withdrawn, { number: ipc.number }))} data-testid="ipc-withdraw">
                {tr(m.withdrawIpc)}
              </Button>
            ) : null}
            <Button variant={canBill && ipc.status !== 'paid' ? 'secondary' : 'primary'} icon={Printer} onClick={() => setDialog('print')} data-testid="ipc-print">
              {tr(m.printIpc)}
            </Button>
            {canBill && ipc.status === 'draft' ? (
              <Button
                variant="primary"
                icon={Send}
                flipIcon
                disabled={submitBlocked}
                title={submitBlocked ? tr(errorMessage('vat_rate_changed')) : undefined}
                onClick={() => run(submitIpc(ipc.id), tr(m.submitted, { number: ipc.number }))}
                data-testid="ipc-submit"
              >
                {tr(m.submitIpc)}
              </Button>
            ) : null}
            {canBill && ipc.status === 'submitted' ? (
              <Button variant="primary" icon={BadgeCheck} onClick={() => setDialog('certify')} data-testid="ipc-certify">
                {tr(m.certifyIpc)}
              </Button>
            ) : null}
            {canBill && certified && balance > 0 ? (
              <Button variant="primary" icon={HandCoins} onClick={() => setDialog('payment')} data-testid="ipc-record-payment">
                {tr(m.recordPayment)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <Panel padding="md">
          <StatusPipeline
            label={tr(m.flowLabel)}
            current={ipcFlowStep(ipc.status)}
            tone={ipc.status === 'paid' ? 'good' : 'accent'}
            steps={[
              { id: 'draft', label: tr(m.stepDraft), caption: date(ipc.date, 'short') },
              { id: 'submitted', label: tr(m.stepSubmitted), ...(ipc.submittedAt ? { caption: date(ipc.submittedAt, 'short') } : {}) },
              { id: 'certified', label: tr(m.stepCertified), ...(ipc.certifiedDate ? { caption: date(ipc.certifiedDate, 'short') } : {}) },
              {
                id: 'payment',
                label: tr(ipc.status === 'paid' ? m.stepPaid : ipc.status === 'partially_paid' ? m.stepPartiallyPaid : m.stepPayment),
                ...(ipc.status === 'paid' && lastPayment
                  ? { caption: date(lastPayment.date, 'short') }
                  : ipc.status === 'partially_paid'
                    ? { caption: tr(m.receivedOf, { paid: money(ipc.paidAmount), total: money(ipc.totalReceivable) }) }
                    : ipc.dueDate
                      ? { caption: tr(m.dueOn, { date: date(ipc.dueDate, 'short') }) }
                      : {}),
              },
            ]}
          />
        </Panel>

        {stale && fresh ? (
          <Alert
            tone="warn"
            title={tr(
              vatChanged
                ? m.staleVatTitle
                : causes[0] === 'progress'
                  ? m.staleTitle
                  : causes[0] === 'variations'
                    ? m.staleVariationsTitle
                    : m.stalePositionTitle,
            )}
            action={
              canBill && fresh.thisGross > 0 && (ipc.status === 'draft' || workChanged) ? (
                <Button size="sm" icon={Calculator} onClick={() => setDialog('recalculate')} data-testid="ipc-stale-recalculate">
                  {tr(m.recalculate)}
                </Button>
              ) : undefined
            }
          >
            <span data-testid="ipc-stale-body">{staleBody()}</span>
          </Alert>
        ) : ipc.status === 'draft' ? (
          <Alert tone="info">{tr(m.draftNote)}</Alert>
        ) : ipc.status === 'submitted' ? (
          <Alert tone="info">{tr(m.submittedNote, { date: date(ipc.submittedAt) })}</Alert>
        ) : null}
        {!canBill ? <Alert tone="info">{tr(m.readOnlyNote)}</Alert> : null}

        {/* The computation leads; the schedules it is built from follow at full width. */}
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="flex min-w-0 flex-col gap-4">
            <Panel title={tr(m.computation)} subtitle={tr(m.computationSubtitle)} padding="none" bodyClassName="overflow-hidden rounded-b-lg">
              <Computation computation={ipc} project={project} />
            </Panel>

            {certified ? (
              <Panel title={tr(m.payments)} padding="none">
                <DataTable
                  bare
                  caption={tr(m.payments)}
                  columns={paymentColumns}
                  rows={ipc.payments}
                  rowKey={(payment) => payment.id}
                  pageSize={0}
                  empty={
                    <EmptyState
                      icon={HandCoins}
                      title={tr(m.noPayments)}
                      description={canBill && balance > 0 ? tr(m.noPaymentsBody) : undefined}
                      action={
                        canBill && balance > 0 ? (
                          <Button variant="primary" icon={HandCoins} onClick={() => setDialog('payment')}>
                            {tr(m.recordPayment)}
                          </Button>
                        ) : undefined
                      }
                    />
                  }
                />
              </Panel>
            ) : null}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Panel title={tr(m.settlement)}>
              {certified ? (
                <KeyValue
                  columns={1}
                  dense
                  items={[
                    { label: tr(vocab.totalReceivable), value: <Money value={ipc.totalReceivable} /> },
                    { label: tr(m.colReceived), value: <Money value={ipc.paidAmount} /> },
                    { label: tr(common.balanceDue), value: <Money value={balance} strong className={balance > 0 ? 'text-base' : undefined} /> },
                    ...(ipc.dueDate
                      ? [
                          {
                            label: tr(common.dueDate),
                            value: (
                              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                                <span className="tabular">{date(ipc.dueDate)}</span>
                                {overdue ? <OverdueBadge days={dayCount(daysBetween(ipc.dueDate, today))} size="sm" /> : null}
                              </span>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              ) : (
                <p className="text-sm text-ink-2">{tr(m.notCertifiedYet)}</p>
              )}
            </Panel>

            <Panel title={tr(m.details)}>
              <KeyValue
                columns={1}
                dense
                items={[
                  {
                    label: tr(vocab.project),
                    value: (
                      <Link to={path(`projects/${project.id}`)} className="font-medium text-accent-ink hover:underline">
                        {L(project)}
                      </Link>
                    ),
                  },
                  { label: tr(vocab.client), value: L(project, 'clientName') },
                  { label: tr(m.sequence), value: tr(m.sequenceOf, { n: ipc.seq }) },
                  { label: tr(vocab.periodEnd), value: <span className="tabular">{date(ipc.periodEnd)}</span> },
                  { label: tr(m.preparedBy), value: userName(ipc.createdBy) },
                  { label: tr(m.preparedOn), value: <span className="tabular">{date(ipc.date)}</span> },
                  ...(ipc.submittedAt ? [{ label: tr(m.submittedOn), value: <span className="tabular">{dateTime(ipc.submittedAt)}</span> }] : []),
                  ...(ipc.certifiedDate
                    ? [
                        { label: tr(m.certifiedOn), value: <span className="tabular">{date(ipc.certifiedDate)}</span> },
                        { label: tr(m.certifiedBy), value: userName(ipc.certifiedBy) },
                      ]
                    : []),
                  ...(previous
                    ? [
                        {
                          label: tr(m.previousIpc),
                          value: (
                            <Link to={path(`ipcs/${previous.id}`)} className="num font-medium text-accent-ink hover:underline">
                              {previous.number}
                            </Link>
                          ),
                        },
                      ]
                    : []),
                  ...(next
                    ? [
                        {
                          label: tr(m.nextIpc),
                          value: (
                            <Link to={path(`ipcs/${next.id}`)} className="num font-medium text-accent-ink hover:underline">
                              {next.number}
                            </Link>
                          ),
                        },
                      ]
                    : []),
                ]}
              />
            </Panel>
          </div>
        </div>

        <IpcBoqPanel ipc={ipc} />
        <IpcVariationsPanel ipc={ipc} />
      </div>

      {dialog === 'recalculate' && fresh ? <RecalculateDialog open onClose={close} ipc={ipc} project={project} fresh={fresh} /> : null}
      {dialog === 'certify' ? <CertifyDialog open onClose={close} ipc={ipc} project={project} /> : null}
      {dialog === 'payment' ? <IpcPaymentDialog open onClose={close} ipc={ipc} balance={balance} project={project} /> : null}
      <ConfirmDialog
        open={dialog === 'discard'}
        tone="danger"
        title={tr(m.discardTitle, { number: ipc.number })}
        message={tr(m.discardBody)}
        confirmLabel={tr(m.discardDraft)}
        onConfirm={discard}
        onCancel={close}
      />
      <PrintPreview open={dialog === 'print'} onClose={close} title={tr(m.ipcTitle, { number: ipc.number })} fileName={ipc.number}>
        <IpcDocument ipc={ipc} project={project} balance={balance} boqItems={data.boqItems} variations={data.variations} />
      </PrintPreview>
    </>
  );
}
