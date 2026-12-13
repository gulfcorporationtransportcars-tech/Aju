/**
 * Quotation builder — `sales/quotations/new`. Also revises a draft / sent quotation (`?edit=<id>`), starts
 * from a copy of an existing one (`?from=<id>`) and can be opened for a customer (`?customer=<id>`).
 * Every figure on the screen is what `previewSale` returns for the lines typed so far.
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Save, Send } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { addDays, todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import { Alert, Button, Combobox, DateInput, Field, LinkButton, PageHeader, Panel, Textarea, useToast } from '@/core/ui';
import {
  CAN,
  createQuotation,
  errorMessage,
  getConstruction,
  previewSale,
  sendQuotation,
  STANDARD_QUOTATION_TERMS,
  updateQuotation,
  useConstruction,
  vocab,
  type CreditApproval,
} from '@/sectors/construction/data';
import { CustomerCard } from './components/CreditPanel';
import { DiscountApprovalDialog } from './components/DiscountApprovalDialog';
import { LineEditor, TotalsBlock } from './components/LineEditor';
import {
  emptyLine,
  hasMissingPrice,
  daysText,
  indexById,
  lineFromDocument,
  previewByKey,
  repriceLines,
  toLineInputs,
  type LineDraft,
} from './lib';
import { m } from './messages';

const t = defineMessages({
  newTitle: { en: 'New quotation', ar: 'عرض سعر جديد' },
  editTitle: { en: 'Revise quotation {number}', ar: 'تعديل عرض السعر {number}' },
  subtitle: {
    en: 'Prices default to the customer’s tier for the unit chosen. Stock is shown for information; a quotation does not reserve it.',
    ar: 'الأسعار تتبع فئة العميل والوحدة المختارة. يُعرض المخزون للعلم فقط، فعرض السعر لا يحجز الكميات.',
  },
  editNote: {
    en: 'A revised quotation goes back to draft and must be sent to the customer again.',
    ar: 'عرض السعر المعدَّل يعود مسودةً ويجب إرساله إلى العميل مجدداً.',
  },
  customerPanel: { en: 'Customer', ar: 'العميل' },
  detailsPanel: { en: 'Validity and terms', ar: 'الصلاحية والشروط' },
  validityHint: { en: 'The quoted prices hold until this day.', ar: 'الأسعار المعروضة سارية حتى هذا اليوم.' },
  validityPast: { en: 'The validity date cannot be in the past.', ar: 'لا يمكن أن يكون تاريخ الصلاحية في الماضي.' },
  notesLabel: { en: 'Notes and terms', ar: 'الملاحظات والشروط' },
  notesHint: { en: 'Printed on the quotation as typed.', ar: 'تُطبع في عرض السعر كما هي.' },
  standardTerms: { en: 'Use standard terms', ar: 'إدراج الشروط المعتادة' },
  totalsPanel: { en: 'Totals', ar: 'الإجماليات' },
  saveDraft: { en: 'Save draft', ar: 'حفظ كمسودة' },
  saveAndSend: { en: 'Save and send', ar: 'حفظ وإرسال' },
  pickCustomerFirst: { en: 'Choose the customer to see their price tier, terms and credit position.', ar: 'اختر العميل ليظهر لك فئة السعر وشروط السداد والوضع الائتماني.' },
});

const DEFAULT_VALIDITY_DAYS = 14;
/** Standard terms printed on a quotation (the same text the demo quotations carry). */
const STANDARD_TERMS = STANDARD_QUOTATION_TERMS;

interface FormState {
  customerId: string | null;
  validUntil: ISODate | '';
  notes: string;
  lines: LineDraft[];
}

/** What the form starts with: a stored quotation to revise or copy, or a blank one. */
function initialState(params: URLSearchParams): { editId: string | null; state: FormState } {
  const data = getConstruction();
  const today = todayISO();
  const editId = params.get('edit');
  const source = data.quotations.find((q) => q.id === (editId ?? params.get('from')));
  const editable = source && editId && (source.status === 'draft' || source.status === 'sent');
  if (source && (editable || !editId)) {
    const customer = data.customers.find((c) => c.id === source.customerId);
    const skus = indexById(data.skus);
    const tier = customer?.priceTier ?? 'retail';
    return {
      editId: editable ? source.id : null,
      state: {
        customerId: customer?.active ? customer.id : null,
        validUntil: editable && source.validUntil >= today ? source.validUntil : addDays(today, DEFAULT_VALIDITY_DAYS),
        notes: source.notes ?? '',
        lines: source.lines.filter((line) => skus.get(line.skuId)?.active).map((line) => lineFromDocument(line, skus.get(line.skuId), tier)),
      },
    };
  }
  const customerId = params.get('customer');
  const customer = data.customers.find((c) => c.id === customerId && c.active && !c.walkIn);
  return {
    editId: null,
    state: { customerId: customer?.id ?? null, validUntil: addDays(today, DEFAULT_VALIDITY_DAYS), notes: STANDARD_TERMS, lines: [emptyLine()] },
  };
}

export default function QuotationFormPage() {
  const { tr, L, lang } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const toast = useToast();
  const vat = useVat();
  const data = useConstruction();
  const [params] = useSearchParams();
  const [{ editId, state: initial }] = useState(() => initialState(params));
  const [form, setForm] = useState<FormState>(() => (initial.lines.length > 0 ? initial : { ...initial, lines: [emptyLine()] }));
  const [error, setError] = useState<string | null>(null);
  const [approving, setApproving] = useState<{ thenSend: boolean } | null>(null);
  const isManager = useHasRole(CAN.manageSales);
  const today = todayISO();

  const editing = editId ? data.quotations.find((q) => q.id === editId) : undefined;
  useDocumentTitle(editing ? tr(t.editTitle, { number: editing.number }) : tr(t.newTitle));

  const skuById = useMemo(() => indexById(data.skus), [data.skus]);
  const customerOptions = useMemo(
    () =>
      data.customers
        .filter((customer) => customer.active && !customer.walkIn)
        .map((customer) => ({ value: customer.id, label: L(customer), hint: customer.phone })),
    [data.customers, L],
  );
  const preview = useMemo(
    () => previewSale(data, { ...(form.customerId ? { customerId: form.customerId } : {}), lines: toLineInputs(form.lines) }, vat),
    [data, form.customerId, form.lines, vat],
  );
  const rows = useMemo(() => previewByKey(form.lines, preview), [form.lines, preview]);
  const customer = form.customerId ? preview.customer : undefined;
  const hasLines = toLineInputs(form.lines).length > 0;

  const chooseCustomer = (id: string | null) => {
    const next = id ? data.customers.find((c) => c.id === id) : undefined;
    setForm((current) => ({ ...current, customerId: id, lines: repriceLines(current.lines, skuById, next?.priceTier ?? 'retail') }));
  };

  const validityError = form.validUntil === '' ? tr(common.required) : form.validUntil < today ? tr(t.validityPast) : null;
  const valid = Boolean(customer) && !preview.customerError && !validityError && !preview.lineError && !hasMissingPrice(form.lines);

  /** Save (and send); returns the store's error code, or `null` when the quotation was saved. */
  const save = (thenSend: boolean, approval?: CreditApproval): string | null => {
    if (!valid || !form.customerId || form.validUntil === '') return null;
    const input = { customerId: form.customerId, validUntil: form.validUntil, lines: toLineInputs(form.lines), notes: form.notes };
    const saved = editing ? updateQuotation(editing.id, input, approval) : createQuotation(input, approval);
    if (!saved.ok) {
      // A discount beyond what a sales officer may give: the manager types a PIN, then the save is retried.
      if (saved.error === 'discount_approval_required' && !approval) setApproving({ thenSend });
      else if (!approval) setError(tr(errorMessage(saved.error)));
      return saved.error;
    }
    setApproving(null);
    if (thenSend) {
      const sent = sendQuotation(saved.value.id);
      if (sent.ok) toast.success(tr(m.quotationSent, { number: saved.value.number }));
      else toast.error(tr(errorMessage(sent.error)));
    } else {
      toast.success(tr(m.quotationSaved, { number: saved.value.number }));
    }
    navigate(path(`sales/quotations/${saved.value.id}`));
    return null;
  };

  const backTo = editing ? path(`sales/quotations/${editing.id}`) : path('sales?tab=quotations');
  const validity = (days: number) => (
    <Button key={days} size="sm" onClick={() => setForm((current) => ({ ...current, validUntil: addDays(today, days) }))}>
      {daysText(days, lang)}
    </Button>
  );

  return (
    <>
      <PageHeader
        title={editing ? tr(t.editTitle, { number: editing.number }) : tr(t.newTitle)}
        subtitle={tr(t.subtitle)}
        back={{ to: backTo, label: editing ? tr(m.quotationNo, { number: editing.number }) : tr(m.backToSales) }}
      />

      <div className="flex flex-col gap-4">
        {editing ? <Alert tone="info">{tr(t.editNote)}</Alert> : null}
        {error ? <Alert tone="bad">{error}</Alert> : null}

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title={tr(t.customerPanel)}>
            <div className="flex flex-col gap-4">
              <Field
                label={tr(common.customer)}
                required
                error={preview.customerError && form.customerId ? tr(errorMessage(preview.customerError)) : undefined}
              >
                <Combobox options={customerOptions} value={form.customerId} onChange={chooseCustomer} placeholder={tr(m.chooseCustomer)} clearable />
              </Field>
              {customer ? (
                <CustomerCard customer={customer} {...(preview.credit ? { credit: preview.credit } : {})} withDocument exceedNote={tr(m.exceedOnAccept)} />
              ) : (
                <p className="text-sm text-ink-2">{tr(t.pickCustomerFirst)}</p>
              )}
            </div>
          </Panel>

          <Panel title={tr(t.detailsPanel)}>
            <div className="flex flex-col gap-4">
              <Field label={tr(vocab.validUntil)} required hint={tr(t.validityHint)} error={validityError ?? undefined}>
                <DateInput value={form.validUntil} onChange={(validUntil) => setForm((current) => ({ ...current, validUntil }))} min={today} />
              </Field>
              <div className="flex flex-wrap gap-2">
                {[7, 14, 30].map((days) => validity(days))}
              </div>
              <Field label={tr(t.notesLabel)} hint={tr(t.notesHint)}>
                <Textarea
                  value={form.notes}
                  onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                  rows={5}
                  maxLength={1200}
                  dir="auto"
                />
              </Field>
              <div>
                <Button size="sm" onClick={() => setForm((current) => ({ ...current, notes: STANDARD_TERMS }))}>
                  {tr(t.standardTerms)}
                </Button>
              </div>
            </div>
          </Panel>
        </div>

        <Panel title={tr(m.lines)}>
          <LineEditor
            lines={form.lines}
            onChange={(lines) => setForm((current) => ({ ...current, lines }))}
            skus={data.skus}
            tier={preview.tier}
            preview={rows}
          />
        </Panel>

        {preview.discount.needsApproval && hasLines ? (
          <div data-testid="discount-needs-approval">
            <Alert tone={isManager ? 'info' : 'warn'}>
              {tr(isManager ? m.discountManagerNote : m.discountNeedsManager)}
            </Alert>
          </div>
        ) : null}

        <Panel title={tr(t.totalsPanel)}>
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="md:w-96">
              {hasLines ? <TotalsBlock totals={preview.totals} /> : <p className="text-sm text-ink-2">{tr(m.noLinesYet)}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <LinkButton to={backTo} variant="ghost">
                {tr(common.cancel)}
              </LinkButton>
              <Button icon={Save} disabled={!valid} onClick={() => save(false)} data-testid="quotation-save">
                {tr(t.saveDraft)}
              </Button>
              <Button variant="primary" icon={Send} disabled={!valid} onClick={() => save(true)} data-testid="quotation-save-send">
                {tr(t.saveAndSend)}
              </Button>
            </div>
          </div>
        </Panel>
      </div>

      <DiscountApprovalDialog
        open={approving !== null}
        onClose={() => setApproving(null)}
        check={preview.discount}
        onApprove={(approval) => save(approving?.thenSend ?? false, approval)}
      />
    </>
  );
}
