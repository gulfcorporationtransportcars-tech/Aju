/**
 * Issue one freight tax invoice for delivered waybills of a client: pick the
 * client (only clients with delivered, un-invoiced waybills are offered), tick
 * the waybills, check the totals at the configured VAT rate, set the invoice
 * date and create. The store issues the number, posts the revenue and marks
 * the waybills invoiced.
 */
import { useMemo, useState, type FormEvent } from 'react';
import { PackageCheck } from 'lucide-react';
import { todayISO, toOmanDate } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useVat } from '@/core/settings';
import type { ISODate } from '@/core/types';
import { Alert, Button, Checkbox, Combobox, DataTable, DateInput, EmptyState, Field, Modal, Money, useToast, type Column } from '@/core/ui';
import {
  createInvoiceFromTrips,
  dueDateFor,
  errorMessage,
  previewInvoiceFromTrips,
  terms,
  uninvoicedByClient,
  useLogistics,
  useLogisticsQuery,
  type Invoice,
  type Trip,
} from '@/sectors/logistics/data';
import { useTermsLabel } from '../hooks';
import { formatQuantity, waybillsText } from '../lib';
import { m } from '../messages';
import { AmountRows, DateText, RouteLabel } from './bits';

const t = defineMessages({
  description: {
    en: 'One line per waybill. Revenue and output VAT are posted when the invoice is created.',
    ar: 'سطر لكل بوليصة شحن. تُقيَّد الإيرادات وضريبة المخرجات عند إنشاء الفاتورة.',
  },
  clientHint: { en: 'Only clients with delivered waybills not yet invoiced.', ar: 'العملاء الذين لديهم بوالص مسلّمة لم تُفوتر بعد فقط.' },
  clientOptionHint: { en: '{count}, {amount}', ar: '{count}، {amount}' },
  nothingTitle: { en: 'Every delivered waybill is invoiced', ar: 'جميع البوالص المسلّمة مفوترة' },
  nothingBody: {
    en: 'A waybill appears here once its proof of delivery is recorded.',
    ar: 'تظهر البوليصة هنا بعد تسجيل إثبات تسليمها.',
  },
  clientClear: {
    en: '{client} has no delivered waybills waiting for an invoice. Choose another client.',
    ar: 'لا توجد لدى {client} بوالص مسلّمة بانتظار الفوترة. اختر عميلاً آخر.',
  },
  waybillsToInclude: { en: 'Waybills to include', ar: 'البوالص المطلوب فوترتها' },
  selectAll: { en: 'Select all', ar: 'تحديد الكل' },
  selectedOf: { en: '{selected} of {total} selected', ar: 'تم تحديد {selected} من {total}' },
  cargo: { en: 'Cargo', ar: 'البضاعة' },
  includeWaybill: { en: 'Include waybill', ar: 'تضمين البوليصة' },
  dateHint: {
    en: 'Not before the latest delivery selected and not after today.',
    ar: 'لا يسبق آخر تسليم محدد ولا يتجاوز اليوم.',
  },
  dateInvalid: {
    en: 'Choose a date from {from} to today.',
    ar: 'اختر تاريخاً من {from} إلى اليوم.',
  },
  subtotal: { en: 'Subtotal, {count}', ar: 'المجموع الفرعي، {count}' },
  vatOff: { en: 'VAT is switched off in the settings', ar: 'ضريبة القيمة المضافة معطّلة في الإعدادات' },
  dueDate: { en: 'Due date', ar: 'تاريخ الاستحقاق' },
  dueNote: { en: 'Client terms: {terms}', ar: 'شروط العميل: {terms}' },
  pickClient: { en: 'Choose a client to see the waybills ready for invoicing.', ar: 'اختر عميلاً لعرض بوالصه الجاهزة للفوترة.' },
});

const FORM_ID = 'invoice-from-waybills-form';
const NO_TRIPS: readonly Trip[] = [];

export interface InvoiceFromWaybillsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Client to start with (from `?client=`). */
  initialClientId?: string | null;
  onCreated: (invoice: Invoice) => void;
}

export function InvoiceFromWaybillsDialog({ open, onClose, initialClientId, onCreated }: InvoiceFromWaybillsDialogProps) {
  const { tr, L, lang, date: formatDate, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const termsLabel = useTermsLabel();
  const today = todayISO();
  const groups = useLogisticsQuery((data) => uninvoicedByClient(data));
  const clients = useLogistics((state) => state.clients);

  const [clientId, setClientId] = useState<string | null>(() => (initialClientId && groups.some((group) => group.clientId === initialClientId) ? initialClientId : null));
  const group = groups.find((item) => item.clientId === clientId);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set(group?.trips.map((trip) => trip.id) ?? []));
  const [date, setDate] = useState<ISODate | ''>(today);
  const [error, setError] = useState<string | null>(null);

  const requestedClient = initialClientId && !groups.some((item) => item.clientId === initialClientId) ? clients.find((client) => client.id === initialClientId) : undefined;
  const client = clients.find((item) => item.id === clientId);
  const trips = group?.trips ?? NO_TRIPS;
  const selectedIds = useMemo(() => trips.filter((trip) => selected.has(trip.id)).map((trip) => trip.id), [trips, selected]);
  const preview = useLogisticsQuery((data) => (clientId ? previewInvoiceFromTrips(data, clientId, selectedIds, vat) : null), [clientId, selectedIds, vat.vatEnabled, vat.ratePct]);

  const latestDelivery = trips.reduce<ISODate>((latest, trip) => {
    if (!selected.has(trip.id) || !trip.deliveredAt) return latest;
    const delivered = toOmanDate(trip.deliveredAt);
    return delivered > latest ? delivered : latest;
  }, '');
  const dateError = !date || date > today || (latestDelivery !== '' && date < latestDelivery) ? tr(t.dateInvalid, { from: formatDate(latestDelivery || today, 'short') }) : undefined;
  const invalid = !clientId || selectedIds.length === 0 || Boolean(dateError);

  const chooseClient = (next: string | null) => {
    setClientId(next);
    setSelected(new Set(groups.find((item) => item.clientId === next)?.trips.map((trip) => trip.id) ?? []));
    setError(null);
  };

  const toggle = (tripId: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(tripId)) next.delete(tripId);
      else next.add(tripId);
      return next;
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || !clientId || !date) return;
    const result = createInvoiceFromTrips(clientId, selectedIds, { date });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(m.invoiceCreated, { number: result.value.number }));
    onCreated(result.value);
  };

  const columns: Column<Trip>[] = [
    {
      key: 'waybill',
      header: tr(terms.waybillNo),
      cell: (trip) => (
        <Checkbox
          checked={selected.has(trip.id)}
          onChange={() => toggle(trip.id)}
          label={
            <>
              <span className="sr-only">{tr(t.includeWaybill)} </span>
              <span className="num font-medium">{trip.waybillNo}</span>
            </>
          }
        />
      ),
      sortValue: (trip) => trip.waybillNo,
    },
    { key: 'delivered', header: tr(m.deliveredOn), cell: (trip) => <DateText value={trip.deliveredAt} />, sortValue: (trip) => trip.deliveredAt ?? '' },
    { key: 'route', header: tr(m.route), hideBelowWidth: 640, cell: (trip) => <RouteLabel originId={trip.originId} destinationId={trip.destinationId} /> },
    {
      key: 'cargo',
      header: tr(t.cargo),
      // The freight being billed must always show: the cargo text gives way first on a narrow dialog.
      hideBelowWidth: 896,
      cell: (trip) => (
        <span className="block min-w-44 text-ink-2">
          {L(trip.cargo, 'description')}
          {lang === 'ar' ? '، ' : ', '}
          <span className="num">{formatQuantity(trip.cargo.weightTons)}</span> {tr(terms.tonnes)}
        </span>
      ),
    },
    {
      key: 'freight',
      header: tr(terms.freightCharge),
      align: 'end',
      cell: (trip) => <Money value={trip.freightCharge} plain />,
      sortValue: (trip) => trip.freightCharge,
    },
  ];

  const nothingToInvoice = groups.length === 0;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={tr(m.invoiceWaybills)}
      description={tr(t.description)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(m.createInvoice)}
          </Button>
        </>
      }
    >
      {nothingToInvoice ? (
        <EmptyState icon={PackageCheck} title={tr(t.nothingTitle)} description={tr(t.nothingBody)} />
      ) : (
        <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {error ? <Alert tone="bad">{error}</Alert> : null}
          {requestedClient && !clientId ? <Alert tone="info">{tr(t.clientClear, { client: L(requestedClient) })}</Alert> : null}
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <Field label={tr(terms.client)} required hint={tr(t.clientHint)}>
              <Combobox
                value={clientId}
                onChange={chooseClient}
                placeholder={tr(m.chooseClient)}
                options={groups.map((item) => ({
                  value: item.clientId,
                  label: `${L(item)} (${item.code})`,
                  hint: tr(t.clientOptionHint, { count: waybillsText(item.trips.length, lang), amount: money(item.amount) }),
                }))}
              />
            </Field>
            <Field label={tr(m.invoiceDate)} required hint={tr(t.dateHint)} error={clientId ? dateError : undefined}>
              <DateInput value={date} onChange={setDate} min={latestDelivery || undefined} max={today} name="date" />
            </Field>
          </div>

          {group ? (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <h3 className="text-sm font-semibold text-ink">{tr(t.waybillsToInclude)}</h3>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="text-[13px] text-ink-2">{tr(t.selectedOf, { selected: selectedIds.length, total: trips.length })}</span>
                    <Checkbox
                      checked={selectedIds.length === trips.length}
                      onChange={(checked) => setSelected(new Set(checked ? trips.map((trip) => trip.id) : []))}
                      label={tr(t.selectAll)}
                    />
                  </div>
                </div>
                <DataTable
                  caption={tr(t.waybillsToInclude)}
                  columns={columns}
                  rows={trips}
                  rowKey={(trip) => trip.id}
                  onRowClick={(trip) => toggle(trip.id)}
                  rowClassName={(trip) => (selected.has(trip.id) ? undefined : 'text-ink-2 [&_td]:text-ink-2')}
                  pageSize={0}
                  dense
                  maxHeight="16rem"
                />
                {selectedIds.length === 0 ? <p className="text-[13px] font-medium text-bad">{tr(errorMessage('no_trips'))}</p> : null}
              </div>

              <div className="rounded-lg border border-line bg-canvas px-4 py-1 sm:ms-auto sm:w-96">
                <AmountRows
                  rows={[
                    { label: tr(t.subtotal, { count: waybillsText(selectedIds.length, lang) }), value: <Money value={preview?.totals.subtotal ?? 0} /> },
                    preview && preview.totals.ratePct > 0
                      ? { label: tr(common.vatPct, { rate: preview.totals.ratePct }), value: <Money value={preview.totals.vat} /> }
                      : { label: tr(common.vat), value: <Money value={0} />, note: tr(t.vatOff) },
                    { label: tr(preview && preview.totals.ratePct > 0 ? common.totalInclVat : common.total), value: <Money value={preview?.totals.total ?? 0} />, strong: true },
                    {
                      label: tr(t.dueDate),
                      value: date && client ? <DateText value={dueDateFor(date, client.paymentTermsDays)} variant="medium" /> : '—',
                      note: client ? tr(t.dueNote, { terms: termsLabel(client.paymentTermsDays) }) : undefined,
                    },
                  ]}
                />
              </div>
            </>
          ) : (
            <p className="rounded-lg border border-dashed border-line-strong px-4 py-6 text-center text-sm text-ink-2">{tr(t.pickClient)}</p>
          )}
        </form>
      )}
    </Modal>
  );
}
