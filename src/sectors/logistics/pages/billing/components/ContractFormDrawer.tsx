/**
 * Add or edit a monthly haulage contract: client, bilingual title, monthly
 * rate (net of VAT), period and the trucks and trailers dedicated to it. The
 * client of an existing contract cannot change; the period cannot be cut so
 * that an invoiced month falls outside it (the store refuses).
 */
import { useState, type FormEvent } from 'react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { computeTotals } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, BilingualInput, Button, Checkbox, Combobox, DateInput, Drawer, Field, Money, MoneyInput, useToast } from '@/core/ui';
import {
  addContract,
  errorMessage,
  terms,
  updateContract,
  useLogistics,
  vehicleKind,
  vehicleType,
  type Contract,
  type Vehicle,
  type VehicleKind,
} from '@/sectors/logistics/data';
import { useTouched } from '../hooks';
import { monthsBetween } from '../lib';
import { m } from '../messages';

const t = defineMessages({
  addTitle: { en: 'New contract', ar: 'عقد جديد' },
  editTitle: { en: 'Edit contract {number}', ar: 'تعديل العقد {number}' },
  description: {
    en: 'A contract is invoiced once a month at its rate. Trips booked under it carry no freight charge of their own.',
    ar: 'يُفوتر العقد مرة كل شهر بقيمته الشهرية. الرحلات المحجوزة ضمنه لا تحمل أجور شحن خاصة بها.',
  },
  clientLocked: { en: 'The client of an existing contract cannot be changed.', ar: 'لا يمكن تغيير عميل عقد قائم.' },
  clientRequired: { en: 'Choose the client.', ar: 'اختر العميل.' },
  title: { en: 'Contract title', ar: 'عنوان العقد' },
  titleHint: { en: 'Printed on the invoice line. One language is enough; the other is filled in from it.', ar: 'يُطبع في بند الفاتورة. تكفي لغة واحدة ويُملأ الحقل الآخر منها.' },
  rateHint: { en: 'Net of VAT. With VAT at {rate}% the monthly invoice is {total}.', ar: 'غير شامل الضريبة. تبلغ الفاتورة الشهرية {total} مع ضريبة بنسبة \u2066{rate}%\u2069.' },
  rateHintNoVat: { en: 'Net amount invoiced each month.', ar: 'المبلغ الصافي المفوتر كل شهر.' },
  rateRequired: { en: 'Enter the monthly rate (above zero).', ar: 'أدخل القيمة الشهرية (أكبر من صفر).' },
  startDate: { en: 'Start date', ar: 'تاريخ البداية' },
  endDate: { en: 'End date', ar: 'تاريخ النهاية' },
  datesRequired: { en: 'Enter both dates.', ar: 'أدخل التاريخين.' },
  datesOrder: { en: 'The end date cannot be before the start date.', ar: 'لا يمكن أن يسبق تاريخ النهاية تاريخ البداية.' },
  periodMonths: { en: 'The period covers {n} monthly invoices.', ar: 'الفترة تغطي فواتير شهرية عددها {n}.' },
  vehicles: { en: 'Dedicated vehicles', ar: 'المركبات المخصصة' },
  vehiclesHint: {
    en: 'Optional. Contract revenue is shared between the dedicated trucks in the profitability report.',
    ar: 'اختياري. تُوزَّع إيرادات العقد على الشاحنات المخصصة في تقرير الربحية.',
  },
  vehiclesChosen: { en: '{n} selected', ar: 'المحدد: {n}' },
  created: { en: 'Contract {number} added', ar: 'تمت إضافة العقد {number}' },
  saved: { en: 'Contract {number} saved', ar: 'تم حفظ العقد {number}' },
  addContract: { en: 'Add contract', ar: 'إضافة العقد' },
  periodValue: { en: 'Contract value over the whole period, net', ar: 'قيمة العقد عن كامل المدة (الصافي)' },
});

const FORM_ID = 'contract-form';
const KINDS: readonly VehicleKind[] = ['truck', 'trailer'];

export function ContractFormDrawer({ contract, open, onClose }: { contract: Contract | null; open: boolean; onClose: () => void }) {
  const { tr, L, lang, money } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const clients = useLogistics((state) => state.clients);
  const vehicles = useLogistics((state) => state.vehicles);

  const [clientId, setClientId] = useState<string | null>(contract?.clientId ?? null);
  const [title, setTitle] = useState({ ar: contract?.title_ar ?? '', en: contract?.title_en ?? '' });
  const [rate, setRate] = useState<Baisa | null>(contract?.monthlyRate ?? null);
  const [startDate, setStartDate] = useState<ISODate | ''>(contract?.startDate ?? '');
  const [endDate, setEndDate] = useState<ISODate | ''>(contract?.endDate ?? '');
  const [vehicleIds, setVehicleIds] = useState<ReadonlySet<string>>(() => new Set(contract?.vehicleIds ?? []));
  const { touched, touch } = useTouched<'client' | 'title' | 'rate' | 'start' | 'end'>();
  const [error, setError] = useState<string | null>(null);

  const clientError = !clientId ? tr(t.clientRequired) : undefined;
  const titleError = title.ar.trim() === '' && title.en.trim() === '' ? tr(errorMessage('title_required')) : undefined;
  const rateError = rate === null || rate <= 0 ? tr(t.rateRequired) : undefined;
  const datesError = !startDate || !endDate ? tr(t.datesRequired) : startDate > endDate ? tr(t.datesOrder) : undefined;
  const invalid = Boolean(clientError || titleError || rateError || datesError);
  const monthCount = startDate && endDate && startDate <= endDate ? monthsBetween(startDate, endDate).length : 0;
  const totals = computeTotals([{ amount: rate ?? 0 }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct });

  const toggleVehicle = (id: string, checked: boolean) =>
    setVehicleIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || !clientId || rate === null || !startDate || !endDate) return;
    const fields = { title_ar: title.ar, title_en: title.en, monthlyRate: rate, startDate, endDate, vehicleIds: Array.from(vehicleIds) };
    const result = contract ? updateContract(contract.id, fields) : addContract({ clientId, ...fields });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(contract ? t.saved : t.created, { number: result.value.number }));
    onClose();
  };

  const vehicleLabel = (vehicle: Vehicle) => (
    <span className="flex min-w-0 flex-col">
      <span>
        <span className="num font-medium">{L(vehicle, 'plate')}</span> <span className="num text-ink-2">{vehicle.code}</span>
      </span>
      <span className="truncate text-xs text-ink-2">
        {tr(vehicleType[vehicle.type])}
        {lang === 'ar' ? '، ' : ', '}
        {L(vehicle)}
      </span>
    </span>
  );

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={contract ? tr(t.editTitle, { number: contract.number }) : tr(t.addTitle)}
      description={tr(t.description)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {contract ? tr(common.saveChanges) : tr(t.addContract)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-5">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <Field label={tr(terms.client)} required hint={contract ? tr(t.clientLocked) : undefined} error={touched('client') ? clientError : undefined}>
          <Combobox
            value={clientId}
            onChange={(value) => {
              setClientId(value);
              touch('client');
            }}
            disabled={Boolean(contract)}
            placeholder={tr(m.chooseClient)}
            options={clients
              .filter((client) => client.active || client.id === contract?.clientId)
              .map((client) => ({ value: client.id, label: L(client), hint: client.code }))}
          />
        </Field>
        <BilingualInput
          label={tr(t.title)}
          value={title}
          onChange={(value) => {
            setTitle(value);
            touch('title');
          }}
          required="either"
          hint={tr(t.titleHint)}
          error={touched('title') ? titleError : undefined}
        />
        <Field
          label={tr(terms.monthlyRate)}
          required
          hint={
            rate && rate > 0
              ? totals.ratePct > 0
                ? tr(t.rateHint, { rate: totals.ratePct, total: money(totals.total) })
                : tr(t.rateHintNoVat)
              : tr(t.rateHintNoVat)
          }
          error={touched('rate') ? rateError : undefined}
        >
          <MoneyInput
            value={rate}
            onChange={(value) => {
              setRate(value);
              touch('rate');
            }}
            name="monthlyRate"
          />
        </Field>
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
          <Field label={tr(t.startDate)} required error={touched('start') && !startDate ? tr(t.datesRequired) : undefined}>
            <DateInput
              value={startDate}
              onChange={(value) => {
                setStartDate(value);
                touch('start');
              }}
              name="startDate"
            />
          </Field>
          <Field
            label={tr(t.endDate)}
            required
            error={startDate && endDate && startDate > endDate ? tr(t.datesOrder) : touched('end') && !endDate ? tr(t.datesRequired) : undefined}
          >
            <DateInput
              value={endDate}
              onChange={(value) => {
                setEndDate(value);
                touch('end');
              }}
              name="endDate"
            />
          </Field>
        </div>
        {monthCount > 0 ? <p className="-mt-2 text-[13px] text-ink-2">{tr(t.periodMonths, { n: monthCount })}</p> : null}

        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="text-sm font-medium text-ink">{tr(t.vehicles)}</legend>
          <p className="text-[13px] text-ink-2">
            {tr(t.vehiclesHint)} {vehicleIds.size > 0 ? <span className="font-medium text-ink">{tr(t.vehiclesChosen, { n: vehicleIds.size })}</span> : null}
          </p>
          {KINDS.map((kind) => {
            const list = vehicles.filter((vehicle) => vehicle.kind === kind);
            if (list.length === 0) return null;
            return (
              <div key={kind} className="flex flex-col gap-2">
                <h4 className="text-[13px] font-semibold text-ink-2">{tr(vehicleKind[kind])}</h4>
                <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
                  {list.map((vehicle) => (
                    <Checkbox key={vehicle.id} checked={vehicleIds.has(vehicle.id)} onChange={(checked) => toggleVehicle(vehicle.id, checked)} label={vehicleLabel(vehicle)} />
                  ))}
                </div>
              </div>
            );
          })}
        </fieldset>
        {rate && rate > 0 && monthCount > 0 ? (
          <p className="rounded-lg border border-line bg-canvas px-4 py-3 text-[13px] text-ink-2">
            {tr(t.periodValue)} <Money value={rate * monthCount} strong />
          </p>
        ) : null}
      </form>
    </Drawer>
  );
}
