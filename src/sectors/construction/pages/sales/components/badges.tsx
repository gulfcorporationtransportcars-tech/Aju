/** Status badges of the sales documents. Every status carries its own icon as well as its tone. */
import { Banknote, CreditCard, Store, Warehouse } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { Badge } from '@/core/ui';
import {
  customerTypeLabels,
  invoiceDisplayStatus,
  invoiceKindLabels,
  invoiceStatusLabels,
  priceTierLabels,
  quotationStatus,
  quotationStatusLabels,
  salesOrderStatusLabels,
  type Customer,
  type InvoiceKind,
  type PriceTier,
  type Quotation,
  type SalesInvoice,
  type SalesOrderStatus,
} from '@/sectors/construction/data';
import { INVOICE_LOOK, ORDER_LOOK, QUOTATION_LOOK } from '../lib';

type Size = 'sm' | 'md';

export function QuotationBadge({ quotation, size = 'md' }: { quotation: Pick<Quotation, 'status' | 'validUntil'>; size?: Size }) {
  const { tr } = useI18n();
  const status = quotationStatus(quotation, todayISO());
  const look = QUOTATION_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(quotationStatusLabels[status])}
    </Badge>
  );
}

export function OrderBadge({ status, size = 'md' }: { status: SalesOrderStatus; size?: Size }) {
  const { tr } = useI18n();
  const look = ORDER_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(salesOrderStatusLabels[status])}
    </Badge>
  );
}

export function InvoiceBadge({
  invoice,
  size = 'md',
}: {
  invoice: Pick<SalesInvoice, 'status' | 'totals' | 'paidAmount' | 'dueDate'>;
  size?: Size;
}) {
  const { tr } = useI18n();
  const status = invoiceDisplayStatus(invoice, todayISO());
  const look = INVOICE_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(invoiceStatusLabels[status])}
    </Badge>
  );
}

export function InvoiceKindBadge({ kind, size = 'md' }: { kind: InvoiceKind; size?: Size }) {
  const { tr } = useI18n();
  return (
    <Badge tone="neutral" icon={kind === 'counter' ? Store : Warehouse} size={size}>
      {tr(invoiceKindLabels[kind])}
    </Badge>
  );
}

export function CustomerTypeBadge({ type, size = 'md' }: { type: Customer['type']; size?: Size }) {
  const { tr } = useI18n();
  return (
    <Badge tone={type === 'credit' ? 'accent' : 'neutral'} icon={type === 'credit' ? CreditCard : Banknote} size={size}>
      {tr(customerTypeLabels[type])}
    </Badge>
  );
}

export function TierBadge({ tier, size = 'md' }: { tier: PriceTier; size?: Size }) {
  const { tr } = useI18n();
  return (
    <Badge tone="neutral" icon={false} size={size}>
      {tr(priceTierLabels[tier])}
    </Badge>
  );
}
