/** Add or edit a supplier: bilingual name and address, contacts, C.R. / VATIN, VAT status, payment terms, lead time, categories. */
import { useEffect, useId, useState } from 'react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { Alert, BilingualInput, type BilingualValue, Button, Checkbox, Drawer, Field, Input, NumberInput, Switch, useToast } from '@/core/ui';
import {
  SKU_CATEGORIES,
  addSupplier,
  errorMessage,
  skuCategoryLabels,
  updateSupplier,
  type SkuCategory,
  type Supplier,
} from '@/sectors/construction/data';
import { freeTextInput, freeTextValue } from '@/sectors/construction/shared/bilingual';

const t = defineMessages({
  addTitle: { en: 'Add supplier', ar: 'إضافة مورّد' },
  editTitle: { en: 'Edit supplier', ar: 'تعديل بيانات المورّد' },
  intro: {
    en: 'The name and address are printed on purchase orders in both languages.',
    ar: 'يُطبع الاسم والعنوان على أوامر الشراء باللغتين.',
  },
  name: { en: 'Supplier name', ar: 'اسم المورّد' },
  nameError: { en: 'Enter the supplier name in Arabic and in English.', ar: 'أدخل اسم المورّد بالعربية والإنجليزية.' },
  address: { en: 'Address', ar: 'العنوان' },
  phoneError: { en: 'Enter a phone number.', ar: 'أدخل رقم الهاتف.' },
  contact: { en: 'Contact person', ar: 'مسؤول التواصل' },
  cr: { en: 'C.R. no.', ar: 'رقم السجل التجاري' },
  vatin: { en: 'VATIN', ar: 'رقم التعريف الضريبي' },
  vatRegistered: { en: 'VAT-registered: its invoices carry input VAT', ar: 'مسجّل في ضريبة القيمة المضافة: فواتيره تتضمن ضريبة مدخلات' },
  termsDays: { en: 'Payment terms', ar: 'شروط السداد' },
  termsHint: { en: 'Days from the bill date; 0 means payment on delivery', ar: 'عدد الأيام من تاريخ الفاتورة؛ 0 يعني الدفع عند التوريد' },
  termsError: { en: 'Enter payment terms between 0 and 365 days.', ar: 'أدخل شروط سداد بين 0 و365 يوماً.' },
  leadDays: { en: 'Usual lead time', ar: 'مدة التوريد المعتادة' },
  leadHint: { en: 'Days from order to delivery', ar: 'عدد الأيام من الأمر إلى التوريد' },
  leadError: { en: 'Enter the lead time in whole days.', ar: 'أدخل مدة التوريد بالأيام.' },
  days: { en: 'days', ar: 'يوم' },
  categories: { en: 'Supplies', ar: 'يورّد' },
  categoriesHint: { en: 'The categories this supplier is usually asked to quote for', ar: 'الفئات التي يُطلب من هذا المورّد تسعيرها عادةً' },
  emailError: { en: 'This email address does not look right.', ar: 'عنوان البريد الإلكتروني غير صحيح.' },
  priceListNote: {
    en: 'After saving, enter the supplier’s prices in the price list of its file so it appears in price comparisons.',
    ar: 'بعد الحفظ، أدخل أسعار المورّد في قائمة الأسعار بملفه ليظهر في مقارنات الأسعار.',
  },
  added: { en: 'Supplier {name} added', ar: 'تمت إضافة المورّد {name}' },
  updated: { en: 'Supplier {name} updated', ar: 'تم تحديث بيانات المورّد {name}' },
});

export interface SupplierFormDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Edit this supplier; without it a new one is added. */
  supplier?: Supplier;
  onSaved?: (supplier: Supplier) => void;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SupplierFormDrawer({ open, onClose, supplier, onSaved }: SupplierFormDrawerProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();

  const [name, setName] = useState({ ar: '', en: '' });
  const [address, setAddress] = useState({ ar: '', en: '' });
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [contactName, setContactName] = useState<BilingualValue>({ ar: '', en: '' });
  const [cr, setCr] = useState('');
  const [vatin, setVatin] = useState('');
  const [vatRegistered, setVatRegistered] = useState(true);
  const [termsDays, setTermsDays] = useState<number | null>(30);
  const [leadDays, setLeadDays] = useState<number | null>(3);
  const [categories, setCategories] = useState<SkuCategory[]>([]);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName({ ar: supplier?.name_ar ?? '', en: supplier?.name_en ?? '' });
    setAddress({ ar: supplier?.address_ar ?? '', en: supplier?.address_en ?? '' });
    setPhone(supplier?.phone ?? '');
    setEmail(supplier?.email ?? '');
    setContactName(freeTextValue(supplier, 'contactName'));
    setCr(supplier?.cr ?? '');
    setVatin(supplier?.vatin ?? '');
    setVatRegistered(supplier?.vatRegistered ?? true);
    setTermsDays(supplier?.paymentTermsDays ?? 30);
    setLeadDays(supplier?.leadTimeDays ?? 3);
    setCategories(supplier ? [...supplier.categories] : []);
    setTouched(false);
    setError(null);
    // Reset only when the drawer opens (for a supplier), never while typing.
  }, [open, supplier?.id]);

  const nameError = name.ar.trim() === '' || name.en.trim() === '' ? tr(t.nameError) : null;
  const phoneError = phone.trim() === '' ? tr(t.phoneError) : null;
  const emailError = email.trim() !== '' && !EMAIL.test(email.trim()) ? tr(t.emailError) : null;
  const termsError = termsDays === null || termsDays < 0 || termsDays > 365 ? tr(t.termsError) : null;
  const leadError = leadDays === null || leadDays < 0 ? tr(t.leadError) : null;
  const valid = !nameError && !phoneError && !emailError && !termsError && !leadError;

  const toggleCategory = (category: SkuCategory, on: boolean) =>
    setCategories((current) => (on ? [...current.filter((c) => c !== category), category] : current.filter((c) => c !== category)));

  const submit = () => {
    setTouched(true);
    if (!valid || termsDays === null || leadDays === null) return;
    const input = {
      name_ar: name.ar,
      name_en: name.en,
      address_ar: address.ar,
      address_en: address.en,
      phone,
      email,
      ...freeTextInput('contactName', contactName),
      cr,
      vatin,
      vatRegistered,
      paymentTermsDays: termsDays,
      leadTimeDays: leadDays,
      categories: SKU_CATEGORIES.filter((category) => categories.includes(category)),
    };
    const result = supplier ? updateSupplier(supplier.id, input) : addSupplier(input);
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(supplier ? t.updated : t.added, { name: L(result.value) }));
    onSaved?.(result.value);
    onClose();
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={tr(supplier ? t.editTitle : t.addTitle)}
      description={tr(t.intro)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={touched && !valid} data-testid="supplier-save">
            {tr(supplier ? common.saveChanges : t.addTitle)}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {error ? <Alert tone="bad">{error}</Alert> : null}
        <BilingualInput label={tr(t.name)} value={name} onChange={setName} required error={touched ? nameError : undefined} />
        <BilingualInput label={tr(t.address)} value={address} onChange={setAddress} />
        <BilingualInput label={tr(t.contact)} value={contactName} onChange={setContactName} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(common.phone)} required error={touched ? phoneError : undefined}>
            <Input ltr type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={24} placeholder="+968 9xxx xxxx" name="phone" />
          </Field>
          <Field label={tr(common.email)} error={emailError ?? undefined}>
            <Input ltr type="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={80} name="email" />
          </Field>
          <Field label={tr(t.cr)}>
            <Input ltr value={cr} onChange={(event) => setCr(event.target.value)} maxLength={20} name="cr" />
          </Field>
          <Field label={tr(t.vatin)}>
            <Input ltr value={vatin} onChange={(event) => setVatin(event.target.value)} maxLength={20} name="vatin" />
          </Field>
        </div>
        <Switch checked={vatRegistered} onChange={setVatRegistered} label={tr(t.vatRegistered)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(t.termsDays)} required hint={tr(t.termsHint)} error={termsError ?? undefined}>
            <NumberInput value={termsDays} onChange={setTermsDays} min={0} suffix={tr(t.days)} name="paymentTermsDays" />
          </Field>
          <Field label={tr(t.leadDays)} required hint={tr(t.leadHint)} error={leadError ?? undefined}>
            <NumberInput value={leadDays} onChange={setLeadDays} min={0} suffix={tr(t.days)} name="leadTimeDays" />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-ink">{tr(t.categories)}</legend>
          <p className="text-[13px] text-ink-2">{tr(t.categoriesHint)}</p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
            {SKU_CATEGORIES.map((category) => (
              <Checkbox
                key={category}
                checked={categories.includes(category)}
                onChange={(on) => toggleCategory(category, on)}
                label={tr(skuCategoryLabels[category])}
              />
            ))}
          </div>
        </fieldset>
        {supplier ? null : <p className="text-[13px] text-ink-2">{tr(t.priceListNote)}</p>}
      </form>
    </Drawer>
  );
}
