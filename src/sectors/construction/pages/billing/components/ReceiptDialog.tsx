/**
 * Money received from a client — against a certified certificate (`IpcPaymentDialog`) or as the contract's
 * advance payment (`AdvanceDialog`). One form: amount (never more than what is open), method, date, reference.
 * The data layer validates again and its refusal is shown as it is.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa, ISODate, Result } from '@/core/types';
import { Alert, Button, DataTable, DateInput, Field, Input, KeyValue, Modal, Money, MoneyInput, Select, useToast, type Column } from '@/core/ui';
import {
  errorMessage,
  paymentMethodLabels,
  percentOfContract,
  recordAdvanceReceived,
  recordIpcPayment,
  vocab,
  type Ipc,
  type Payment,
  type PaymentInput,
  type PaymentMethod,
  type Project,
} from '@/sectors/construction/data';
import { useUserName } from '../hooks';
import { formatPct } from '../lib';
import { m } from '../messages';

const METHODS: readonly PaymentMethod[] = ['bank_transfer', 'cheque', 'cash', 'card'];

interface ReceiptDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Figures shown above the form (total, received, balance …). */
  summary: readonly { label: ReactNode; value: ReactNode }[];
  /** The most that can be received now. */
  openAmount: Baisa;
  /** Label of the button that fills in `openAmount`. */
  fillLabel: string;
  /** Message shown when the amount typed is more than `openAmount`. */
  overMessage: string;
  /** Earliest date the receipt can carry, with the message shown when it is earlier. */
  notBefore?: { date: ISODate; message: string };
  /** What is left after this receipt, named by `afterLabel`. */
  afterLabel: string;
  submitLabel: string;
  /** Runs the store action; a refusal is shown in the dialog. */
  onSubmit: (payment: PaymentInput) => Result<unknown, string>;
  /** Toast shown after a success. */
  successMessage: (payment: PaymentInput) => string;
  /** Changes when the dialog should start afresh (the document id). */
  resetKey: string;
  /** Extra content under the form (earlier receipts). */
  children?: ReactNode;
  submitTestId: string;
}

function ReceiptDialog({
  open,
  onClose,
  title,
  description,
  summary,
  openAmount,
  fillLabel,
  overMessage,
  notBefore,
  afterLabel,
  submitLabel,
  onSubmit,
  successMessage,
  resetKey,
  children,
  submitTestId,
}: ReceiptDialogProps) {
  const { tr } = useI18n();
  const toast = useToast();
  const formId = useId();
  const today = todayISO();
  const [amount, setAmount] = useState<Baisa | null>(openAmount);
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [date, setDate] = useState<ISODate | ''>(today);
  const [reference, setReference] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount(openAmount > 0 ? openAmount : null);
    setMethod('bank_transfer');
    setDate(todayISO());
    setReference('');
    setError(null);
    // Start afresh each time the dialog opens for a document — not while the user is typing.
  }, [open, resetKey]);

  const amountError =
    amount === null || amount <= 0 ? tr(m.amountRequired) : amount > openAmount ? overMessage : null;
  const dateError =
    date === ''
      ? tr(common.required)
      : date > today
        ? tr(errorMessage('future_date'))
        : notBefore && date < notBefore.date
          ? notBefore.message
          : null;
  const valid = !amountError && !dateError && openAmount > 0;

  const submit = () => {
    if (!valid || amount === null || date === '') return;
    const payment: PaymentInput = { amount, method, date, ...(reference.trim() ? { reference: reference.trim() } : {}) };
    const result = onSubmit(payment);
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(successMessage(payment));
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid={submitTestId}>
            {submitLabel}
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
        <KeyValue columns={1} dense items={summary} />
        {error ? <Alert tone="bad">{error}</Alert> : null}
        {openAmount > 0 ? (
          <>
            <Field label={tr(m.amountReceived)} required error={amount !== null && amountError ? amountError : undefined}>
              <div className="flex items-center gap-2">
                <MoneyInput value={amount} onChange={setAmount} autoFocus name="amount" />
                <Button className="shrink-0" onClick={() => setAmount(openAmount)}>
                  {fillLabel}
                </Button>
              </div>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr(common.paymentMethod)} required>
                <Select
                  name="method"
                  value={method}
                  onChange={(value) => setMethod(value as PaymentMethod)}
                  options={METHODS.map((value) => ({ value, label: tr(paymentMethodLabels[value]) }))}
                />
              </Field>
              <Field label={tr(m.paymentDate)} required error={dateError ?? undefined}>
                <DateInput value={date} onChange={setDate} max={today} name="date" {...(notBefore ? { min: notBefore.date } : {})} />
              </Field>
            </div>
            <Field label={tr(common.reference)} hint={tr(m.referenceHint)}>
              <Input ltr name="reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} />
            </Field>
            {amount !== null && !amountError ? (
              <p className="flex items-baseline justify-between gap-3 rounded-md bg-sunken px-3 py-2 text-sm text-ink-2">
                <span>{afterLabel}</span>
                <Money value={openAmount - amount} strong />
              </p>
            ) : null}
          </>
        ) : null}
        {children}
      </form>
    </Modal>
  );
}

/* --------------------------- certificate payment -------------------------- */

export function IpcPaymentDialog({
  open,
  onClose,
  ipc,
  balance,
  project,
}: {
  open: boolean;
  onClose: () => void;
  ipc: Ipc;
  /** Open balance of the certificate, from the data layer's `ipcHistory`. */
  balance: Baisa;
  project: Project | undefined;
}) {
  const { tr, L, date } = useI18n();
  return (
    <ReceiptDialog
      open={open}
      onClose={onClose}
      resetKey={ipc.id}
      title={tr(m.paymentFor, { number: ipc.number })}
      description={project ? L(project) : undefined}
      summary={[
        { label: tr(vocab.totalReceivable), value: <Money value={ipc.totalReceivable} /> },
        { label: tr(m.colReceived), value: <Money value={ipc.paidAmount} /> },
        { label: tr(common.balanceDue), value: <Money value={balance} strong /> },
      ]}
      openAmount={balance}
      fillLabel={tr(m.fullBalance)}
      overMessage={tr(errorMessage('overpayment'))}
      {...(ipc.certifiedDate
        ? { notBefore: { date: ipc.certifiedDate, message: tr(m.paymentBeforeCertified, { date: date(ipc.certifiedDate) }) } }
        : {})}
      afterLabel={tr(m.balanceAfter)}
      submitLabel={tr(m.recordPayment)}
      submitTestId="ipc-payment-submit"
      onSubmit={(payment) => recordIpcPayment(ipc.id, payment)}
      successMessage={() => tr(m.paymentRecorded, { number: ipc.number })}
    />
  );
}

/* ----------------------------- advance payment ---------------------------- */

export function AdvanceDialog({
  open,
  onClose,
  project,
  canRecord,
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  /** The signed-in role may record a receipt (and the project is not closed); otherwise the dialog only lists them. */
  canRecord: boolean;
}) {
  const { tr, L, date, money } = useI18n();
  const userName = useUserName();
  const entitlement = percentOfContract(project);
  const remaining = Math.max(0, entitlement - project.advanceReceived);

  const columns: Column<Payment>[] = [
    {
      key: 'date',
      header: tr(common.date),
      cell: (payment) => (
        <span className="flex flex-col">
          <span className="tabular whitespace-nowrap">{date(payment.date, 'short')}</span>
          <span className="text-xs text-ink-2">{userName(payment.recordedBy)}</span>
        </span>
      ),
      footer: tr(common.total),
    },
    {
      key: 'method',
      header: tr(common.paymentMethod),
      cell: (payment) => (
        <span className="flex flex-col">
          <span>{tr(paymentMethodLabels[payment.method])}</span>
          {payment.reference ? <span className="num self-start text-xs text-ink-2">{payment.reference}</span> : null}
        </span>
      ),
    },
    {
      key: 'amount',
      header: tr(common.amountOmr),
      align: 'end',
      cell: (payment) => <Money value={payment.amount} plain strong />,
      footer: <Money value={project.advanceReceived} plain />,
    },
  ];

  return (
    <ReceiptDialog
      open={open}
      onClose={onClose}
      resetKey={project.id}
      title={tr(m.advanceTitle)}
      description={L(project)}
      summary={[
        { label: tr(m.advanceEntitlement, { pct: formatPct(project.advancePct) }), value: <Money value={entitlement} /> },
        { label: tr(m.advanceReceived), value: <Money value={project.advanceReceived} /> },
        { label: tr(m.advanceStillDue), value: <Money value={remaining} strong /> },
      ]}
      openAmount={canRecord ? remaining : 0}
      fillLabel={tr(m.advanceAll)}
      overMessage={tr(errorMessage('advance_exceeds_contract'))}
      afterLabel={tr(m.advanceStillDue)}
      submitLabel={tr(m.recordAdvance)}
      submitTestId="advance-submit"
      onSubmit={(payment) => recordAdvanceReceived(project.id, payment)}
      successMessage={(payment) => tr(m.advanceRecorded, { amount: money(payment.amount), project: L(project) })}
    >
      {remaining === 0 ? <Alert tone="good">{tr(m.advanceFullyReceived)}</Alert> : null}
      {project.advanceReceipts.length > 0 ? (
        <div>
          <h3 className="mb-2 text-[13px] font-semibold text-ink-2">{tr(m.advanceBeforeStart)}</h3>
          <DataTable dense caption={tr(m.advanceReceipts)} columns={columns} rows={project.advanceReceipts} rowKey={(payment) => payment.id} pageSize={0} />
        </div>
      ) : null}
    </ReceiptDialog>
  );
}
