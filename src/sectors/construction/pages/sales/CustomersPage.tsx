/**
 * Customers & credit accounts — `customers`. The register, or — with `?customer=<id>` — that customer's
 * account (open orders, invoices, payments, statement). Customers are added and edited in a drawer.
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHasRole } from '@/core/auth';
import { defineMessages, useI18n } from '@/core/i18n';
import { useDocumentTitle } from '@/core/lib/hooks';
import { CAN, customerAccount, useConstruction } from '@/sectors/construction/data';
import { CustomerFormDrawer } from './components/CustomerFormDrawer';
import { DocumentNotFound } from './components/DocumentNotFound';
import { CustomerAccount } from './customers/CustomerAccount';
import { CustomersList } from './customers/CustomersList';
import { m } from './messages';

const t = defineMessages({
  title: { en: 'Customers', ar: 'العملاء' },
});

export default function CustomersPage() {
  const { tr, L } = useI18n();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  const canManage = useHasRole(CAN.manageCustomers);
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customer');
  const [form, setForm] = useState<{ open: boolean; customerId?: string }>({ open: false });

  const account = useMemo(() => (customerId ? customerAccount(data, customerId) : undefined), [data, customerId]);
  useDocumentTitle(account ? L(account.customer) : tr(t.title));

  const editing = form.customerId ? data.customers.find((customer) => customer.id === form.customerId) : undefined;
  const drawer = canManage ? (
    <CustomerFormDrawer
      open={form.open}
      onClose={() => setForm((current) => ({ ...current, open: false }))}
      {...(editing ? { customer: editing } : {})}
      onSaved={(saved) => {
        if (!form.customerId) setParams({ customer: saved.id });
      }}
    />
  ) : null;

  if (customerId) {
    if (!account) return <DocumentNotFound title={tr(t.title)} backTo="customers" backLabel={tr(m.backToCustomers)} what="customer" />;
    return (
      <>
        <CustomerAccount
          key={account.customer.id}
          account={account}
          canSell={canSell}
          canManage={canManage}
          onEdit={() => setForm({ open: true, customerId: account.customer.id })}
        />
        {drawer}
      </>
    );
  }

  return (
    <>
      <CustomersList data={data} canManage={canManage} onOpen={(id) => setParams({ customer: id })} onAdd={() => setForm({ open: true })} />
      {drawer}
    </>
  );
}
