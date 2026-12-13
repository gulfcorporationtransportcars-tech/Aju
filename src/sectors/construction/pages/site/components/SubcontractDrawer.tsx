/**
 * A subcontract work order in full: who does what on which project, progress against what has been certified,
 * the account (value, certified, retention, paid, balance), every payment certificate with its payments, and the
 * actions of the signed-in role — update progress, certify a payment, pay a certificate, close the order, print.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Gauge, Lock, Printer } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useVat } from '@/core/settings';
import { Alert, Badge, Button, ConfirmDialog, DataTable, Drawer, IconButton, KeyValue, Money, ProgressBar, useToast, type Column } from '@/core/ui';
import {
  closeSubcontractOrder,
  errorMessage,
  paymentMethodLabels,
  subcontractSummary,
  useConstruction,
  vocab,
  type Payment,
  type SubcontractPayment,
} from '@/sectors/construction/data';
import { usePermissions, useUserName } from '../hooks';
import { formatPct } from '../lib';
import { m } from '../messages';
import { SettlementBadge, SubcontractStatusBadge } from './bits';
import { SubcontractPreview } from './documents';
import { CertificatePaymentDialog, CertifyDialog, ProgressDialog } from './SubcontractDialogs';

type Dialog = 'progress' | 'certify' | 'close' | { pay: string } | { print: string | null } | null;

interface PaymentLine {
  payment: Payment;
  certificate: SubcontractPayment;
}

export interface SubcontractDrawerProps {
  orderId: string;
  onClose: () => void;
  /** Open straight into this action (the row buttons of the register). */
  start?: 'certify' | 'progress';
}

export function SubcontractDrawer({ orderId, onClose, start }: SubcontractDrawerProps) {
  const { tr, L, lang, date, money } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const vat = useVat();
  const userName = useUserName();
  const permissions = usePermissions();
  const data = useConstruction();
  const [dialog, setDialog] = useState<Dialog>(start ?? null);
  const [justCertified, setJustCertified] = useState<string | null>(null);

  const summary = useMemo(() => subcontractSummary(data, orderId), [data, orderId]);

  if (!summary) {
    return (
      <Drawer open onClose={onClose} title={tr(vocab.subcontractOrder)} width="md">
        <Alert tone="warn">{tr(errorMessage('not_found'))}</Alert>
      </Drawer>
    );
  }

  const { order, subcontractor, project } = summary;
  const item = order.boqItemId ? data.boqItems.find((candidate) => candidate.id === order.boqItemId) : undefined;
  const closed = order.status === 'closed';
  const canCertify = permissions.canManageSubcontracts && !closed && summary.uncertified > 0;
  const canProgress = permissions.canUpdateSubcontractProgress && !closed;
  const canClose = permissions.canManageSubcontracts && order.status === 'completed';
  const other = lang === 'ar' ? 'en' : 'ar';
  const ahead = summary.certifiedPct > order.progressPct;
  const newest = [...summary.certificateList].reverse();
  const fresh = justCertified ? summary.certificateList.find((certificate) => certificate.id === justCertified) : undefined;
  const payments: PaymentLine[] = summary.certificateList
    .flatMap((certificate) => certificate.payments.map((payment) => ({ payment, certificate })))
    .sort((a, b) => b.payment.date.localeCompare(a.payment.date) || b.payment.at.localeCompare(a.payment.at));
  const paying = dialog !== null && typeof dialog === 'object' && 'pay' in dialog ? summary.certificateList.find((certificate) => certificate.id === dialog.pay) : undefined;
  const printing = dialog !== null && typeof dialog === 'object' && 'print' in dialog ? dialog : null;

  const confirmClose = () => {
    const result = closeSubcontractOrder(order.id);
    setDialog(null);
    if (result.ok) {
      toast.success(tr(m.orderClosed, { number: order.number }), {
        description: result.value.retentionReleased > 0 ? tr(m.orderClosedReleased, { amount: money(result.value.retentionReleased) }) : undefined,
      });
    } else toast.error(tr(errorMessage(result.error)));
  };

  const totalVat = summary.certificateList.reduce((sum, certificate) => sum + certificate.vat, 0);
  const certificateColumns: Column<SubcontractPayment>[] = [
    {
      key: 'number',
      header: tr(m.certificateNo),
      cell: (certificate) => (
        <span className="flex flex-col items-start gap-0.5">
          <span className="num font-medium whitespace-nowrap">{certificate.number}</span>
          <span className="tabular text-xs text-ink-2">{date(certificate.date, 'short')}</span>
          <span className="num text-xs whitespace-nowrap text-ink-2">{certificate.reference}</span>
          {certificate.kind === 'retention_release' ? (
            <Badge tone="info" size="sm">
              {tr(m.retentionReleaseLabel)}
            </Badge>
          ) : null}
          <span className="mt-0.5">
            <SettlementBadge status={certificate.status} size="sm" />
          </span>
        </span>
      ),
      footer: tr(m.totalRow),
    },
    { key: 'gross', header: tr(m.grossOmr), align: 'end', cell: (certificate) => (certificate.kind === 'retention_release' ? <span className="text-ink-3">—</span> : <Money value={certificate.gross} plain />), footer: <Money value={summary.certified} plain /> },
    {
      key: 'retention',
      header: tr(vocab.retention),
      align: 'end',
      cell: (certificate) => (certificate.kind === 'retention_release' ? <span className="text-ink-3">—</span> : <Money value={certificate.retention} plain />),
      footer: <Money value={summary.retentionHeld} plain />,
      hideBelow: 'sm',
    },
    // The VAT column appears only when a certificate carries VAT (a VAT-registered subcontractor).
    ...(totalVat > 0
      ? ([
          {
            key: 'vat',
            header: tr(common.vat),
            align: 'end',
            cell: (certificate) => <Money value={certificate.vat} plain />,
            footer: <Money value={totalVat} plain />,
            hideBelow: 'md',
          },
        ] satisfies Column<SubcontractPayment>[])
      : []),
    { key: 'payable', header: tr(m.payableOmr), align: 'end', cell: (certificate) => <Money value={certificate.payable} plain strong />, footer: <Money value={summary.payable} plain /> },
    {
      key: 'balance',
      header: tr(common.balance),
      align: 'end',
      cell: (certificate) => <Money value={certificate.payable - certificate.paidAmount} plain />,
      footer: <Money value={summary.balance} plain />,
    },
    {
      key: 'actions',
      header: tr(common.actions),
      cell: (certificate) => (
        <span className="flex items-center gap-1">
          {permissions.canManageSubcontracts && certificate.status !== 'paid' ? (
            <Button size="sm" onClick={() => setDialog({ pay: certificate.id })}>
              {tr(m.pay)}
            </Button>
          ) : null}
          <IconButton size="sm" icon={Printer} label={tr(m.printCertificateN, { number: certificate.number })} onClick={() => setDialog({ print: certificate.id })} />
        </span>
      ),
    },
  ];

  const paymentColumns: Column<PaymentLine>[] = [
    {
      key: 'date',
      header: tr(common.date),
      cell: ({ payment }) => (
        <span className="flex flex-col">
          <span className="tabular whitespace-nowrap">{date(payment.date, 'short')}</span>
          <span className="text-xs text-ink-2">{userName(payment.recordedBy)}</span>
        </span>
      ),
      footer: tr(m.totalRow),
    },
    { key: 'certificate', header: tr(m.certificateNo), cell: ({ certificate }) => <span className="num whitespace-nowrap">{certificate.number}</span> },
    {
      key: 'method',
      header: tr(common.paymentMethod),
      cell: ({ payment }) => (
        <span className="flex flex-col">
          <span>{tr(paymentMethodLabels[payment.method])}</span>
          {payment.reference ? <span className="num self-start text-xs text-ink-2">{payment.reference}</span> : null}
        </span>
      ),
      hideBelow: 'sm',
    },
    { key: 'amount', header: tr(common.amountOmr), align: 'end', cell: ({ payment }) => <Money value={payment.amount} plain strong />, footer: <Money value={summary.paid} plain /> },
  ];

  const footer = (
    <>
      <Button icon={Printer} onClick={() => setDialog({ print: null })}>
        {tr(m.printWorkOrder)}
      </Button>
      {canClose ? (
        <Button icon={Lock} onClick={() => setDialog('close')}>
          {tr(m.closeOrder)}
        </Button>
      ) : null}
      {canProgress ? (
        <Button icon={Gauge} onClick={() => setDialog('progress')}>
          {tr(m.updateProgress)}
        </Button>
      ) : null}
      {canCertify ? (
        <Button variant="primary" icon={BadgeCheck} onClick={() => setDialog('certify')} data-testid="open-certify">
          {tr(m.certifyPayment)}
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        width="xl"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              {tr(vocab.subcontractOrder)} <span className="num">{order.number}</span>
            </span>
            <SubcontractStatusBadge status={order.status} />
          </span>
        }
        description={subcontractor ? L(subcontractor) : undefined}
        footer={footer}
      >
        <div className="flex flex-col gap-5">
          {fresh ? (
            <Alert
              tone="good"
              icon={BadgeCheck}
              title={tr(m.justCertifiedTitle, { number: fresh.number })}
              action={
                <Button size="sm" icon={Printer} onClick={() => setDialog({ print: fresh.id })}>
                  {tr(m.printCertificate)}
                </Button>
              }
            >
              {tr(m.justCertifiedBody, { gross: money(fresh.gross), code: project?.code ?? '', retention: money(fresh.retention), payable: money(fresh.payable) })}
            </Alert>
          ) : null}
          {closed ? (
            <Alert tone="neutral" icon={Lock} title={tr(m.closedTitle)}>
              {order.retentionReleased > 0
                ? tr(m.closedReleased, { amount: money(order.retentionReleased), date: date(order.retentionReleasedOn) })
                : tr(m.closedNoRetention)}
            </Alert>
          ) : null}
          {order.status === 'completed' && summary.balance > 0 ? <Alert tone="info">{tr(m.completedUnpaid, { amount: money(summary.balance) })}</Alert> : null}

          <KeyValue
            columns={2}
            items={[
              {
                label: tr(vocab.project),
                value: project ? (
                  <Link to={path(`projects/${project.id}`)} className="text-accent-ink hover:underline">
                    <span className="num">{project.code}</span> {L(project)}
                  </Link>
                ) : (
                  '—'
                ),
              },
              {
                label: tr(vocab.subcontractor),
                value: subcontractor ? (
                  <span className="flex flex-col">
                    <span>{L(subcontractor)}</span>
                    <span className="text-[13px] font-normal text-ink-2">
                      {L(subcontractor, 'trade')} <span className="num ms-1">{subcontractor.phone}</span>
                    </span>
                  </span>
                ) : (
                  '—'
                ),
              },
              {
                label: tr(vocab.boqItem),
                value: item ? (
                  <span>
                    <span className="num">{item.code}</span> <span className="font-normal">{L(item, 'description')}</span>
                  </span>
                ) : (
                  tr(m.generalSite)
                ),
              },
              {
                label: tr(m.orderDate),
                value: (
                  <span className="flex flex-col">
                    <span className="tabular">{date(order.date)}</span>
                    <span className="text-[13px] font-normal text-ink-2">{tr(m.issuedBy, { name: userName(order.createdBy) })}</span>
                  </span>
                ),
              },
            ]}
          />

          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold text-ink">{tr(m.scopeOfWork)}</h3>
            <p className="text-sm text-ink">{L(order, 'scope')}</p>
            {order[`scope_${other}`] && order[`scope_${other}`] !== L(order, 'scope') ? (
              <p className="text-[13px] text-end text-ink-2" lang={other} dir={other === 'ar' ? 'rtl' : 'ltr'}>
                {order[`scope_${other}`]}
              </p>
            ) : null}
          </section>

          <section className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">{tr(m.progressAndCertified)}</h3>
              {ahead ? <Badge tone="warn">{tr(m.certifiedAhead)}</Badge> : null}
            </div>
            <ProgressBar value={order.progressPct} label={tr(m.workProgress)} showValue />
            <ProgressBar value={summary.certifiedPct} tone={ahead ? 'warn' : 'neutral'} label={tr(m.certifiedOfValue, { pct: formatPct(summary.certifiedPct) })} />
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{tr(m.account)}</h3>
            <div className="grid gap-x-8 gap-y-0 rounded-lg border border-line px-4 py-1 sm:grid-cols-2">
              <KeyValue
                columns={1}
                dense
                items={[
                  { label: tr(m.orderValue), value: <Money value={summary.value} /> },
                  { label: tr(m.certifiedToDate), value: <Money value={summary.certified} /> },
                  { label: tr(m.remainingToCertify), value: <Money value={summary.uncertified} strong /> },
                  { label: tr(m.retentionRate), value: <span className="num">{formatPct(order.retentionPct)}</span> },
                ]}
              />
              <KeyValue
                columns={1}
                dense
                className="border-t border-line sm:border-t-0"
                items={[
                  { label: tr(vocab.retentionHeld), value: <Money value={summary.retentionBalance} /> },
                  { label: tr(m.payableToDate), value: <Money value={summary.payable} /> },
                  { label: tr(common.paid), value: <Money value={summary.paid} /> },
                  { label: tr(m.balancePayable), value: <Money value={summary.balance} strong /> },
                ]}
              />
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-ink">{tr(m.certificatesTitle)}</h3>
            {newest.length > 0 ? (
              <DataTable caption={tr(m.certificatesTitle)} columns={certificateColumns} rows={newest} rowKey={(certificate) => certificate.id} pageSize={0} dense />
            ) : (
              <p className="rounded-lg border border-dashed border-line px-3 py-3 text-[13px] text-ink-2">
                {canCertify ? tr(m.noCertificatesCanCertify) : tr(m.noCertificates)}
              </p>
            )}
          </section>

          {payments.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-ink">{tr(m.paymentsTitle)}</h3>
              <DataTable caption={tr(m.paymentsTitle)} columns={paymentColumns} rows={payments} rowKey={(line) => line.payment.id} pageSize={0} dense />
            </section>
          ) : null}
        </div>
      </Drawer>

      {dialog === 'progress' ? <ProgressDialog summary={summary} onClose={() => setDialog(null)} /> : null}
      {dialog === 'certify' ? <CertifyDialog summary={summary} onClose={() => setDialog(null)} onCertified={(certificate) => setJustCertified(certificate.id)} /> : null}
      {paying ? <CertificatePaymentDialog certificate={paying} summary={summary} onClose={() => setDialog(null)} /> : null}
      {printing ? (
        <SubcontractPreview summary={summary} item={item} vatRatePct={vat.ratePct} {...(printing.print ? { certificateId: printing.print } : {})} onClose={() => setDialog(null)} />
      ) : null}
      <ConfirmDialog
        open={dialog === 'close'}
        title={tr(m.closeOrderTitle, { number: order.number })}
        message={
          summary.retentionBalance > 0
            ? tr(m.closeOrderBody, { amount: money(summary.retentionBalance), name: subcontractor ? L(subcontractor) : '' })
            : tr(m.closeOrderBodyNoRetention)
        }
        confirmLabel={tr(m.closeOrder)}
        onConfirm={confirmClose}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}
