/**
 * LPO acceptance: turn a quotation into a sales order, capturing the customer's LPO number and date.
 * When the store answers `credit_limit_exceeded` the credit dialog takes over (manager approval or PIN).
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { FileCheck2 } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { ISODate } from '@/core/types';
import { Alert, Button, DateInput, Field, Input, KeyValue, Modal, Money, useToast } from '@/core/ui';
import {
  acceptQuotation,
  customerCreditStatus,
  errorMessage,
  useConstruction,
  vocab,
  type CreditApproval,
  type Quotation,
  type SalesOrder,
} from '@/sectors/construction/data';
import { m } from '../messages';
import { CreditOverrideDialog } from './CreditOverrideDialog';
import { CreditPosition } from './CreditPanel';

export interface AcceptQuotationDialogProps {
  open: boolean;
  onClose: () => void;
  quotation: Quotation;
  onAccepted?: (order: SalesOrder) => void;
}

export function AcceptQuotationDialog({ open, onClose, quotation, onAccepted }: AcceptQuotationDialogProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const data = useConstruction();
  const customer = data.customers.find((c) => c.id === quotation.customerId);
  const credit = useMemo(
    () => customerCreditStatus(data, quotation.customerId, quotation.totals.total),
    [data, quotation.customerId, quotation.totals.total],
  );
  const today = todayISO();
  const isCredit = customer?.type === 'credit';

  const [lpoNumber, setLpoNumber] = useState('');
  const [lpoDate, setLpoDate] = useState<ISODate | ''>(today);
  const [error, setError] = useState<string | null>(null);
  const [creditOpen, setCreditOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLpoNumber('');
    setLpoDate(todayISO());
    setError(null);
    setCreditOpen(false);
  }, [open, quotation.id]);

  const lpoMissing = isCredit && !lpoNumber.trim();
  const dateError = lpoDate === '' ? tr(common.required) : lpoDate > today ? tr(m.lpoDateFuture) : null;
  const valid = !lpoMissing && !dateError;

  /** Run the acceptance; returns the store's error code, or `null` once the order exists. */
  const attempt = (approval?: CreditApproval): string | null => {
    if (lpoDate === '') return 'invalid_date';
    const result = acceptQuotation(
      quotation.id,
      { ...(lpoNumber.trim() ? { lpoNumber: lpoNumber.trim() } : {}), lpoDate },
      approval,
    );
    if (!result.ok) return result.error;
    toast.success(tr(result.value.creditOverride ? m.orderCreatedOverLimit : m.quotationAccepted, { number: result.value.number }));
    setCreditOpen(false);
    onClose();
    onAccepted?.(result.value);
    return null;
  };

  const submit = () => {
    if (!valid) return;
    const code = attempt();
    if (code === 'credit_limit_exceeded') {
      setError(null);
      setCreditOpen(true);
    } else if (code) {
      setError(tr(errorMessage(code)));
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={tr(m.acceptTitle, { number: quotation.number })}
        description={customer ? L(customer) : undefined}
        footer={
          <>
            <Button onClick={onClose}>{tr(common.cancel)}</Button>
            <Button type="submit" form={formId} variant="primary" icon={FileCheck2} disabled={!valid} data-testid="accept-submit">
              {tr(m.acceptAndCreate)}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <p className="text-sm text-ink-2">{tr(m.acceptIntro)}</p>
          {error ? <Alert tone="bad">{error}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr(vocab.lpoNumber)} required={isCredit} hint={tr(isCredit ? m.lpoRequiredCredit : m.lpoOptional)}>
              <Input ltr value={lpoNumber} onChange={(event) => setLpoNumber(event.target.value)} maxLength={40} name="lpoNumber" autoFocus />
            </Field>
            <Field label={tr(vocab.lpoDate)} required error={dateError ?? undefined}>
              <DateInput value={lpoDate} onChange={setLpoDate} max={today} />
            </Field>
          </div>
          {isCredit ? (
            <CreditPosition credit={credit} withDocument exceedNote={tr(m.exceedOnAccept)} />
          ) : (
            <KeyValue
              columns={1}
              dense
              items={[{ label: tr(common.totalInclVat), value: <Money value={quotation.totals.total} strong /> }]}
            />
          )}
        </form>
      </Modal>
      {customer ? (
        <CreditOverrideDialog
          open={creditOpen}
          onClose={() => setCreditOpen(false)}
          customer={customer}
          credit={credit}
          onApprove={attempt}
        />
      ) : null}
    </>
  );
}
