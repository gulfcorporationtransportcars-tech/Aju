/**
 * New sales order taken directly against a customer's LPO (no quotation). Lines are priced by `previewSale`;
 * a credit-limit refusal opens the credit dialog (manager approval or PIN), a discount beyond what a sales
 * officer may give opens the discount approval (manager PIN).
 */
import { useEffect, useId, useMemo, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import { Alert, Button, Combobox, DateInput, Field, Input, Modal, Textarea, useToast } from '@/core/ui';
import {
  CAN,
  createSalesOrder,
  errorMessage,
  previewSale,
  useConstruction,
  vocab,
  type CreditApproval,
  type SalesOrder,
} from '@/sectors/construction/data';
import { emptyLine, hasMissingPrice, indexById, previewByKey, repriceLines, toLineInputs, type LineDraft } from '../lib';
import { m } from '../messages';
import { CreditOverrideDialog } from './CreditOverrideDialog';
import { DiscountApprovalDialog } from './DiscountApprovalDialog';
import { CustomerCard } from './CreditPanel';
import { LineEditor, TotalsBlock } from './LineEditor';

export interface SalesOrderFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Pre-select a customer (from the customer account). */
  customerId?: string;
  onCreated?: (order: SalesOrder) => void;
}

export function SalesOrderFormModal({ open, onClose, customerId: initialCustomerId, onCreated }: SalesOrderFormModalProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const vat = useVat();
  const data = useConstruction();
  const today = todayISO();

  const [customerId, setCustomerId] = useState<string | null>(null);
  const [lpoNumber, setLpoNumber] = useState('');
  const [lpoDate, setLpoDate] = useState<ISODate | ''>(today);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>(() => [emptyLine()]);
  const [error, setError] = useState<string | null>(null);
  const [creditOpen, setCreditOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const isManager = useHasRole(CAN.manageSales);

  useEffect(() => {
    if (!open) return;
    setCustomerId(initialCustomerId ?? null);
    setLpoNumber('');
    setLpoDate(todayISO());
    setDeliveryAddress('');
    setNotes('');
    setLines([emptyLine()]);
    setError(null);
    setCreditOpen(false);
    setDiscountOpen(false);
  }, [open, initialCustomerId]);

  const skuById = useMemo(() => indexById(data.skus), [data.skus]);
  const customerOptions = useMemo(
    () =>
      data.customers
        .filter((customer) => customer.active && !customer.walkIn)
        .map((customer) => ({ value: customer.id, label: L(customer), hint: customer.phone })),
    [data.customers, L],
  );
  const preview = useMemo(
    () => previewSale(data, { ...(customerId ? { customerId } : {}), lines: toLineInputs(lines) }, vat),
    [data, customerId, lines, vat],
  );
  const rows = useMemo(() => previewByKey(lines, preview), [lines, preview]);
  const customer = customerId ? preview.customer : undefined;
  const isCredit = customer?.type === 'credit';

  const chooseCustomer = (id: string | null) => {
    setCustomerId(id);
    const next = id ? data.customers.find((c) => c.id === id) : undefined;
    setLines((current) => repriceLines(current, skuById, next?.priceTier ?? 'retail'));
    if (next && !deliveryAddress.trim()) setDeliveryAddress(L(next, 'address'));
  };

  const lpoMissing = isCredit && !lpoNumber.trim();
  const dateError = lpoNumber.trim() && (lpoDate === '' ? tr(common.required) : lpoDate > today ? tr(m.lpoDateFuture) : null);
  const valid =
    Boolean(customer) && !preview.customerError && !preview.lineError && !hasMissingPrice(lines) && !lpoMissing && !dateError;

  const attempt = (approval?: CreditApproval): string | null => {
    if (!customerId) return 'invalid_input';
    const result = createSalesOrder(
      {
        customerId,
        lines: toLineInputs(lines),
        ...(lpoNumber.trim() ? { lpoNumber: lpoNumber.trim(), ...(lpoDate ? { lpoDate } : {}) } : {}),
        ...(deliveryAddress.trim() ? { deliveryAddress: deliveryAddress.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
      approval,
    );
    if (!result.ok) return result.error;
    toast.success(tr(result.value.creditOverride ? m.orderCreatedOverLimit : m.orderCreated, { number: result.value.number }));
    setCreditOpen(false);
    setDiscountOpen(false);
    onClose();
    onCreated?.(result.value);
    return null;
  };

  const submit = () => {
    if (!valid) return;
    const code = attempt();
    if (code === 'credit_limit_exceeded') {
      setError(null);
      setCreditOpen(true);
    } else if (code === 'discount_approval_required') {
      setError(null);
      setDiscountOpen(true);
    } else if (code) {
      setError(tr(errorMessage(code)));
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        title={tr(m.newSalesOrder)}
        description={tr(m.orderFormIntro)}
        footer={
          <>
            <Button onClick={onClose}>{tr(common.cancel)}</Button>
            <Button type="submit" form={formId} variant="primary" icon={ClipboardCheck} disabled={!valid} data-testid="order-submit">
              {tr(m.createOrder)}
            </Button>
          </>
        }
      >
        <form
          id={formId}
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {error ? <Alert tone="bad">{error}</Alert> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Field label={tr(common.customer)} required error={preview.customerError && customerId ? tr(errorMessage(preview.customerError)) : undefined}>
                <Combobox options={customerOptions} value={customerId} onChange={chooseCustomer} placeholder={tr(m.chooseCustomer)} clearable />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={tr(vocab.lpoNumber)} required={isCredit} hint={tr(isCredit ? m.lpoRequiredCredit : m.lpoOptional)}>
                  <Input ltr value={lpoNumber} onChange={(event) => setLpoNumber(event.target.value)} maxLength={40} name="lpoNumber" />
                </Field>
                <Field label={tr(vocab.lpoDate)} error={dateError || undefined}>
                  <DateInput value={lpoDate} onChange={setLpoDate} max={today} />
                </Field>
              </div>
              <Field label={tr(m.deliveryAddress)}>
                <Input value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} maxLength={160} />
              </Field>
            </div>
            <div className="rounded-lg border border-line bg-canvas p-3.5">
              {customer ? (
                <CustomerCard customer={customer} {...(preview.credit ? { credit: preview.credit } : {})} withDocument linked={false} />
              ) : (
                <p className="text-sm text-ink-2">{tr(m.customerRequired)}</p>
              )}
            </div>
          </div>

          <section aria-label={tr(m.lines)}>
            <h3 className="mb-2 text-sm font-semibold text-ink">{tr(m.lines)}</h3>
            <LineEditor lines={lines} onChange={setLines} skus={data.skus} tier={preview.tier} preview={rows} />
          </section>

          {preview.discount.needsApproval && !preview.lineError ? (
            <div data-testid="discount-needs-approval">
              <Alert tone={isManager ? 'info' : 'warn'}>
                {tr(isManager ? m.discountManagerNote : m.discountNeedsManager)}
              </Alert>
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <Field label={tr(common.notes)}>
              <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} maxLength={500} />
            </Field>
            <div>
              {preview.lineError && toLineInputs(lines).length === 0 ? (
                <p className="text-sm text-ink-2">{tr(m.noLinesYet)}</p>
              ) : (
                <TotalsBlock totals={preview.totals} />
              )}
            </div>
          </div>
        </form>
      </Modal>
      {customer && preview.credit ? (
        <CreditOverrideDialog
          open={creditOpen}
          onClose={() => setCreditOpen(false)}
          customer={customer}
          credit={preview.credit}
          onApprove={attempt}
        />
      ) : null}
      <DiscountApprovalDialog
        open={discountOpen}
        onClose={() => setDiscountOpen(false)}
        check={preview.discount}
        onApprove={(approval) => {
          const code = attempt(approval);
          // The discount is approved; the order also needs the credit-limit approval, asked for next.
          if (code === 'credit_limit_exceeded') {
            setDiscountOpen(false);
            setCreditOpen(true);
            return null;
          }
          return code;
        }}
      />
    </>
  );
}
