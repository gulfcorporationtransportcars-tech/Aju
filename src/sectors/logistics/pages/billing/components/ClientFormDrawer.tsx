/**
 * Add or edit a client: bilingual name, C.R., VATIN, contact, phone, email,
 * address and the credit terms (payment terms in days, credit limit). The
 * client's details are copied onto each tax invoice when it is issued, so
 * a change here applies to invoices issued from now on.
 */
import { useState, type FormEvent } from 'react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import { Alert, BilingualInput, Button, Drawer, Field, Input, MoneyInput, NumberInput, Switch, useToast } from '@/core/ui';
import { addClient, DEFAULT_PAYMENT_TERMS_DAYS, errorMessage, terms, updateClient, useLogistics, type Client } from '@/sectors/logistics/data';
import { useDays, useTouched } from '../hooks';

const t = defineMessages({
  addTitle: { en: 'New client', ar: 'عميل جديد' },
  editTitle: { en: 'Edit {code}', ar: 'تعديل {code}' },
  description: {
    en: 'These details are printed on the client’s waybills and tax invoices.',
    ar: 'تُطبع هذه البيانات على بوالص الشحن والفواتير الضريبية الخاصة بالعميل.',
  },
  clientName: { en: 'Client name', ar: 'اسم العميل' },
  nameHint: { en: 'One language is enough; the other is filled in from it.', ar: 'تكفي لغة واحدة ويُملأ الحقل الآخر منها.' },
  cr: { en: 'C.R. no.', ar: 'رقم السجل التجاري' },
  vatin: { en: 'VATIN', ar: 'رقم التعريف الضريبي' },
  vatinHint: { en: 'Leave empty when the client is not registered for VAT.', ar: 'اتركه فارغاً إذا لم يكن العميل مسجلاً في الضريبة.' },
  contact: { en: 'Contact person', ar: 'مسؤول الاتصال' },
  emailInvalid: { en: 'Enter a valid email address, or leave it empty.', ar: 'أدخل بريداً إلكترونياً صحيحاً أو اتركه فارغاً.' },
  creditHeading: { en: 'Credit terms', ar: 'شروط الائتمان' },
  termsLabel: { en: 'Payment terms', ar: 'شروط السداد' },
  termsSuffix: { en: 'days', ar: 'يوم' },
  termsHint: { en: 'Invoices fall due this many days after the invoice date. 0 means due on receipt.', ar: 'تُستحق الفواتير بعد هذا العدد من الأيام من تاريخ الفاتورة. صفر يعني الاستحقاق عند الاستلام.' },
  termsInvalid: { en: 'Enter a whole number of days between 0 and 365.', ar: 'أدخل عدداً صحيحاً من الأيام بين 0 و365.' },
  limitHint: { en: 'Open invoices plus deliveries not yet invoiced. 0 means no limit.', ar: 'الفواتير المفتوحة مع التسليمات غير المفوترة. صفر يعني بلا حد.' },
  limitInvalid: { en: 'Enter the limit in rials, or 0 for no limit.', ar: 'أدخل الحد بالريال، أو صفراً إن لم يكن هناك حد.' },
  active: { en: 'Active client: new shipments can be booked', ar: 'عميل نشط: يمكن حجز شحنات جديدة له' },
  created: { en: 'Client {name} added', ar: 'تمت إضافة العميل {name}' },
  saved: { en: 'Client {name} saved', ar: 'تم حفظ بيانات العميل {name}' },
  addClient: { en: 'Add client', ar: 'إضافة العميل' },
  termsPreview: { en: 'An invoice dated today falls due in {days}.', ar: 'الفاتورة المؤرخة اليوم تُستحق بعد {days}.' },
});

const FORM_ID = 'client-form';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ClientFormDrawer({ client, open, onClose }: { client: Client | null; open: boolean; onClose: () => void }) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const days = useDays();
  const clients = useLogistics((state) => state.clients);

  const [name, setName] = useState({ ar: client?.name_ar ?? '', en: client?.name_en ?? '' });
  const [cr, setCr] = useState(client?.cr ?? '');
  const [vatin, setVatin] = useState(client?.vatin ?? '');
  const [contact, setContact] = useState({ ar: client?.contactName_ar ?? '', en: client?.contactName_en ?? '' });
  const [phone, setPhone] = useState(client?.phone ?? '');
  const [email, setEmail] = useState(client?.email ?? '');
  const [address, setAddress] = useState({ ar: client?.address_ar ?? '', en: client?.address_en ?? '' });
  const [termsDays, setTermsDays] = useState<number | null>(client?.paymentTermsDays ?? DEFAULT_PAYMENT_TERMS_DAYS);
  const [creditLimit, setCreditLimit] = useState<Baisa | null>(client?.creditLimit ?? 0);
  const [active, setActive] = useState(client?.active ?? true);
  const { touched, touch } = useTouched<'name'>();
  const [error, setError] = useState<string | null>(null);

  const nameError = name.ar.trim() === '' && name.en.trim() === '' ? tr(errorMessage('name_required')) : undefined;
  const crValue = cr.trim();
  const crError = crValue && clients.some((other) => other.id !== client?.id && other.cr === crValue) ? tr(errorMessage('duplicate_cr')) : undefined;
  const emailError = email.trim() && !EMAIL.test(email.trim()) ? tr(t.emailInvalid) : undefined;
  const termsError = termsDays === null || !Number.isInteger(termsDays) || termsDays < 0 || termsDays > 365 ? tr(t.termsInvalid) : undefined;
  const limitError = creditLimit === null ? tr(t.limitInvalid) : undefined;
  const invalid = Boolean(nameError || crError || emailError || termsError || limitError);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || termsDays === null || creditLimit === null) return;
    const fields = {
      name_ar: name.ar,
      name_en: name.en,
      cr: crValue,
      vatin: vatin.trim(),
      contactName_ar: contact.ar,
      contactName_en: contact.en,
      phone: phone.trim(),
      email: email.trim(),
      address_ar: address.ar,
      address_en: address.en,
      paymentTermsDays: termsDays,
      creditLimit,
    };
    const result = client ? updateClient(client.id, { ...fields, active }) : addClient(fields);
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(client ? t.saved : t.created, { name: L(result.value) }));
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={client ? tr(t.editTitle, { code: client.code }) : tr(t.addTitle)}
      description={tr(t.description)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {client ? tr(common.saveChanges) : tr(t.addClient)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-5">
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <BilingualInput
          label={tr(t.clientName)}
          value={name}
          onChange={(value) => {
            setName(value);
            touch('name');
          }}
          required="either"
          hint={tr(t.nameHint)}
          error={touched('name') ? nameError : undefined}
        />
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
          <Field label={tr(t.cr)} error={crError}>
            <Input ltr value={cr} onChange={(event) => setCr(event.target.value)} maxLength={20} inputMode="numeric" name="cr" />
          </Field>
          <Field label={tr(t.vatin)} hint={tr(t.vatinHint)}>
            <Input ltr value={vatin} onChange={(event) => setVatin(event.target.value)} maxLength={20} name="vatin" />
          </Field>
        </div>
        <BilingualInput label={tr(t.contact)} value={contact} onChange={setContact} />
        <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
          <Field label={tr(common.phone)}>
            <Input ltr type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={24} name="phone" />
          </Field>
          <Field label={tr(common.email)} error={emailError}>
            <Input ltr type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={80} name="email" />
          </Field>
        </div>
        <BilingualInput label={tr(common.address)} value={address} onChange={setAddress} multiline />

        <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border border-line p-4">
          <legend className="px-1 text-sm font-semibold text-ink">{tr(t.creditHeading)}</legend>
          <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
            <Field
              label={tr(t.termsLabel)}
              required
              hint={!termsError && termsDays !== null && termsDays > 0 ? tr(t.termsPreview, { days: days(termsDays) }) : tr(t.termsHint)}
              error={termsError}
            >
              <NumberInput value={termsDays} onChange={setTermsDays} min={0} max={365} step={1} suffix={tr(t.termsSuffix)} name="paymentTermsDays" />
            </Field>
            <Field label={tr(terms.creditLimit)} required hint={tr(t.limitHint)} error={limitError}>
              <MoneyInput value={creditLimit} onChange={setCreditLimit} name="creditLimit" />
            </Field>
          </div>
        </fieldset>

        {client ? <Switch checked={active} onChange={setActive} label={tr(t.active)} /> : null}
      </form>
    </Drawer>
  );
}
