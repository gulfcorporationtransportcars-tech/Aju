/**
 * Add or edit a customer. Anyone who sells can keep names, contacts and the price tier up to date; the
 * account type, credit limit and payment terms are the division manager's to set (the store enforces it).
 */
import { useEffect, useId, useState } from 'react';
import { useHasRole } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import type { Baisa } from '@/core/types';
import {
  Alert,
  BilingualInput,
  type BilingualValue,
  Button,
  Drawer,
  Field,
  Input,
  MoneyInput,
  NumberInput,
  SegmentedControl,
  Switch,
  useToast,
} from '@/core/ui';
import {
  CAN,
  addCustomer,
  customerTypeLabels,
  errorMessage,
  priceTierLabels,
  updateCustomer,
  vocab,
  type Customer,
  type CustomerType,
  type PriceTier,
} from '@/sectors/construction/data';
import { freeTextInput, freeTextValue } from '@/sectors/construction/shared/bilingual';
import { m } from '../messages';
import { CustomerTypeBadge } from './badges';

const t = defineMessages({
  addTitle: { en: 'Add customer', ar: 'إضافة عميل' },
  editTitle: { en: 'Edit customer', ar: 'تعديل بيانات العميل' },
  customerName: { en: 'Customer name', ar: 'اسم العميل' },
  accountType: { en: 'Account type', ar: 'نوع الحساب' },
  termsInDays: { en: 'Payment terms (days)', ar: 'مدة السداد (بالأيام)' },
  termsHint: { en: 'Invoices fall due this many days after they are issued.', ar: 'تستحق الفواتير بعد هذه المدة من تاريخ إصدارها.' },
  limitHint: { en: 'Includes VAT. Unpaid invoices plus open orders may not exceed it.', ar: 'يشمل الضريبة. لا تتجاوزه الفواتير غير المسددة مع الأوامر المفتوحة.' },
  tierHint: { en: 'Wholesale prices are for contractors and resellers.', ar: 'أسعار الجملة للمقاولين وتجار التجزئة.' },
  activeAccount: { en: 'Active account', ar: 'الحساب نشط' },
  inactiveHint: { en: 'An inactive customer cannot be quoted, ordered for or sold to.', ar: 'لا يمكن إصدار عروض أو أوامر أو بيع لعميل غير نشط.' },
  added: { en: 'Customer {name} added', ar: 'تمت إضافة العميل {name}' },
  updated: { en: 'Customer {name} updated', ar: 'تم تحديث بيانات العميل {name}' },
  nameRequired: { en: 'Enter the name in both languages.', ar: 'أدخل الاسم باللغتين.' },
  limitRequired: { en: 'Enter the credit limit.', ar: 'أدخل الحد الائتماني.' },
  termsRequired: { en: 'Enter the payment terms, from 0 to 365 days.', ar: 'أدخل مدة السداد من 0 إلى 365 يوماً.' },
});

export interface CustomerFormDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Edit this customer; omit to add one. */
  customer?: Customer;
  onSaved?: (customer: Customer) => void;
}

export function CustomerFormDrawer({ open, onClose, customer, onSaved }: CustomerFormDrawerProps) {
  const { tr, L } = useI18n();
  const toast = useToast();
  const formId = useId();
  const isManager = useHasRole(CAN.manageSales);

  const [name, setName] = useState({ ar: '', en: '' });
  const [address, setAddress] = useState({ ar: '', en: '' });
  const [phone, setPhone] = useState('');
  const [contactName, setContactName] = useState<BilingualValue>({ ar: '', en: '' });
  const [cr, setCr] = useState('');
  const [vatin, setVatin] = useState('');
  const [type, setType] = useState<CustomerType>('cash');
  const [tier, setTier] = useState<PriceTier>('retail');
  const [creditLimit, setCreditLimit] = useState<Baisa | null>(null);
  const [terms, setTerms] = useState<number | null>(30);
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName({ ar: customer?.name_ar ?? '', en: customer?.name_en ?? '' });
    setAddress({ ar: customer?.address_ar ?? '', en: customer?.address_en ?? '' });
    setPhone(customer?.phone ?? '');
    setContactName(freeTextValue(customer, 'contactName'));
    setCr(customer?.cr ?? '');
    setVatin(customer?.vatin ?? '');
    setType(customer?.type ?? 'cash');
    setTier(customer?.priceTier ?? 'retail');
    setCreditLimit(customer && customer.type === 'credit' ? customer.creditLimit : null);
    setTerms(customer && customer.type === 'credit' ? customer.paymentTermsDays : 30);
    setActive(customer?.active ?? true);
    setError(null);
  }, [open, customer]);

  const credit = type === 'credit';
  const nameMissing = !name.ar.trim() || !name.en.trim();
  const phoneMissing = !phone.trim();
  const limitMissing = credit && isManager && creditLimit === null;
  const termsMissing = credit && isManager && (terms === null || terms < 0 || terms > 365);
  const valid = !nameMissing && !phoneMissing && !limitMissing && !termsMissing;

  const submit = () => {
    if (!valid) return;
    const details = {
      name_ar: name.ar,
      name_en: name.en,
      address_ar: address.ar,
      address_en: address.en,
      phone,
      ...freeTextInput('contactName', contactName),
      cr,
      vatin,
      priceTier: tier,
    };
    // Only the manager sends the credit terms; anyone else leaves them as they are on file.
    const creditTerms = isManager
      ? { type, ...(credit ? { creditLimit: creditLimit ?? 0, paymentTermsDays: terms ?? 30 } : {}) }
      : {};
    const result = customer
      ? updateCustomer(customer.id, { ...details, ...creditTerms, active })
      : addCustomer({ ...details, type: 'cash', ...creditTerms });
    if (!result.ok) {
      setError(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(customer ? t.updated : t.added, { name: L(result.value) }));
    onClose();
    onSaved?.(result.value);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title={tr(customer ? t.editTitle : t.addTitle)}
      description={customer ? L(customer) : undefined}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={formId} variant="primary" disabled={!valid} data-testid="customer-submit">
            {tr(customer ? common.saveChanges : t.addTitle)}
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
        <BilingualInput label={tr(t.customerName)} value={name} onChange={setName} required />
        <BilingualInput label={tr(m.contact)} value={contactName} onChange={setContactName} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(common.phone)} required>
            <Input ltr type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={24} name="phone" placeholder="+968 9000 0000" />
          </Field>
          <Field label={tr(m.crNumber)}>
            <Input ltr value={cr} onChange={(event) => setCr(event.target.value)} maxLength={20} name="cr" />
          </Field>
          <Field label={tr(m.vatinNumber)}>
            <Input ltr value={vatin} onChange={(event) => setVatin(event.target.value)} maxLength={20} name="vatin" />
          </Field>
        </div>
        <BilingualInput label={tr(common.address)} value={address} onChange={setAddress} />

        <Field label={tr(m.tier)} hint={tr(t.tierHint)}>
          <SegmentedControl
            label={tr(m.tier)}
            value={tier}
            onChange={setTier}
            options={[
              { value: 'retail', label: tr(priceTierLabels.retail), testId: 'tier-retail' },
              { value: 'wholesale', label: tr(priceTierLabels.wholesale), testId: 'tier-wholesale' },
            ]}
          />
        </Field>

        <section className="flex flex-col gap-4 rounded-lg border border-line p-4">
          {isManager ? (
            <Field label={tr(t.accountType)}>
              <SegmentedControl
                label={tr(t.accountType)}
                value={type}
                onChange={setType}
                options={[
                  { value: 'cash', label: tr(customerTypeLabels.cash), testId: 'type-cash' },
                  { value: 'credit', label: tr(customerTypeLabels.credit), testId: 'type-credit' },
                ]}
              />
            </Field>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-ink">{tr(t.accountType)}</p>
              <CustomerTypeBadge type={type} />
              <Alert tone="info">{tr(errorMessage('credit_terms_manager_only'))}</Alert>
            </div>
          )}
          {credit ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={tr(vocab.creditLimit)} required={isManager} hint={tr(t.limitHint)} error={limitMissing ? tr(t.limitRequired) : undefined}>
                <MoneyInput value={creditLimit} onChange={setCreditLimit} disabled={!isManager} name="creditLimit" />
              </Field>
              <Field label={tr(t.termsInDays)} required={isManager} hint={tr(t.termsHint)} error={termsMissing ? tr(t.termsRequired) : undefined}>
                <NumberInput value={terms} onChange={setTerms} min={0} max={365} disabled={!isManager} name="paymentTermsDays" />
              </Field>
            </div>
          ) : null}
        </section>

        {customer ? (
          <Field label={tr(common.status)} hint={tr(t.inactiveHint)}>
            <Switch checked={active} onChange={setActive} label={tr(t.activeAccount)} />
          </Field>
        ) : null}
        {nameMissing && (name.ar || name.en) ? <p className="text-[13px] text-ink-2">{tr(t.nameRequired)}</p> : null}
      </form>
    </Drawer>
  );
}
