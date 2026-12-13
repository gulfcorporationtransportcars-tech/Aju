/** Restock invoice detail, in a drawer: the items received, totals with input VAT, payments, and the goods receipt to print. */
import { Banknote, CircleCheck, CircleDashed, Clock, Printer, SearchX, type LucideIcon } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { Badge, Button, Drawer, EmptyState, KeyValue, Money, type Tone } from '@/core/ui';
import { Link } from 'react-router-dom';
import {
  RESTOCK_PAYMENT_METHOD_LABELS,
  RESTOCK_PAYMENT_STATUS_LABELS,
  restockBalance,
  type Ingredient,
  type RestockInvoice,
  type RestockPaymentStatus,
} from '@/sectors/restaurant/data';
import { m } from '../messages';
import { Qty, Section, staffName, UnitCost } from './common';

export const PAYMENT_LOOK: Record<RestockPaymentStatus, { tone: Tone; icon: LucideIcon }> = {
  unpaid: { tone: 'warn', icon: Clock },
  partial: { tone: 'info', icon: CircleDashed },
  paid: { tone: 'good', icon: CircleCheck },
};

/** Payment status of a restock invoice as icon + label. */
export function PaymentBadge({ status, size }: { status: RestockPaymentStatus; size?: 'sm' | 'md' }) {
  const { tr } = useI18n();
  const look = PAYMENT_LOOK[status];
  return (
    <Badge tone={look.tone} icon={look.icon} size={size}>
      {tr(RESTOCK_PAYMENT_STATUS_LABELS[status])}
    </Badge>
  );
}

export interface RestockDrawerProps {
  /** Whether the drawer is open (an invoice number is in the address). */
  open: boolean;
  invoice: RestockInvoice | undefined;
  ingredients: readonly Ingredient[];
  canManage: boolean;
  inventoryPath: string;
  onClose: () => void;
  onPay: (invoice: RestockInvoice) => void;
  onPrint: (invoice: RestockInvoice) => void;
}

export function RestockDrawer({ open, invoice, ingredients, canManage, inventoryPath, onClose, onPay, onPrint }: RestockDrawerProps) {
  const { tr, L, lang, date, pct } = useI18n();
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));
  const balance = invoice ? restockBalance(invoice) : 0;
  const ratePct = invoice && invoice.net > 0 ? (invoice.vat * 100) / invoice.net : 0;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="xl"
      title={invoice ? tr(m.invoiceTitle, { number: invoice.number }) : tr(m.invoiceNotFoundTitle)}
      description={invoice ? <span dir="auto">{lang === 'ar' ? invoice.supplierName_ar : invoice.supplierName_en}</span> : undefined}
      footer={
        invoice ? (
          <>
            <Button icon={Printer} onClick={() => onPrint(invoice)} data-testid="restock-print">
              {tr(m.printReceipt)}
            </Button>
            {canManage && balance > 0 ? (
              <Button variant="primary" icon={Banknote} onClick={() => onPay(invoice)} data-testid="restock-pay">
                {tr(m.recordPayment)}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {!invoice ? (
        <EmptyState icon={SearchX} title={tr(m.invoiceNotFoundTitle)} description={tr(m.invoiceNotFoundBody)} />
      ) : (
        <div className="flex flex-col gap-6">
          <KeyValue
            columns={3}
            items={[
              { label: tr(m.colSupplierInvoice), value: <span className="num">{invoice.supplierInvoiceNo}</span> },
              { label: tr(m.formDate), value: <span className="num">{date(invoice.date)}</span> },
              { label: tr(m.receivedBy), value: staffName(invoice.receivedBy, lang) },
              { label: tr(m.colPayment), value: <PaymentBadge status={invoice.paymentStatus} /> },
              { label: tr(m.colTotal), value: <Money value={invoice.total} strong /> },
              { label: tr(m.balanceDue), value: <Money value={balance} strong /> },
            ]}
          />

          <Section title={tr(m.linesHeading)}>
            <div className="scrollbar-thin overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[34rem] border-separate border-spacing-0 text-sm" data-testid="restock-lines">
                <thead>
                  <tr className="text-xs font-semibold text-ink-2 [&>th]:border-b [&>th]:border-line [&>th]:bg-canvas [&>th]:px-3 [&>th]:py-2">
                    <th scope="col" className="text-start">
                      {tr(m.colIngredient)}
                    </th>
                    <th scope="col" className="ltr:text-end rtl:text-start">
                      {tr(m.quantity)}
                    </th>
                    <th scope="col" className="ltr:text-end rtl:text-start">
                      {tr(m.colUnitCost)}
                    </th>
                    <th scope="col" className="text-start">
                      {tr(m.formExpiry)}
                    </th>
                    <th scope="col" className="ltr:text-end rtl:text-start">
                      {tr(m.costOmr)}
                    </th>
                  </tr>
                </thead>
                <tbody className="[&>tr>td]:border-b [&>tr>td]:border-line [&>tr>td]:px-3 [&>tr>td]:py-2">
                  {invoice.lines.map((line, index) => {
                    const ingredient = byId.get(line.ingredientId);
                    return (
                      <tr key={`${line.ingredientId}-${index}`}>
                        <td>
                          <Link to={`${inventoryPath}?ingredient=${encodeURIComponent(line.ingredientId)}`} className="font-medium text-accent-ink underline-offset-2 hover:underline">
                            {ingredient ? L(ingredient) : line.ingredientId}
                          </Link>
                        </td>
                        <td className="tabular ltr:text-end rtl:text-start">
                          <Qty value={line.qty} unit={ingredient?.unit ?? 'pcs'} />
                        </td>
                        <td className="tabular ltr:text-end rtl:text-start">
                          <UnitCost costMilli={line.costMilli} unit={ingredient?.unit ?? 'pcs'} />
                        </td>
                        <td>{line.expiryDate ? <span className="num">{date(line.expiryDate)}</span> : <span className="text-ink-3">—</span>}</td>
                        <td className="tabular ltr:text-end rtl:text-start">
                          <Money value={line.packCost} plain />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="[&>tr>td]:px-3 [&>tr>td]:py-1.5">
                  <tr>
                    <td colSpan={4} className="text-ink-2 ltr:text-end rtl:text-start">
                      {tr(m.formNet)}
                    </td>
                    <td className="tabular ltr:text-end rtl:text-start">
                      <Money value={invoice.net} plain />
                    </td>
                  </tr>
                  <tr>
                    <td colSpan={4} className="text-ink-2 ltr:text-end rtl:text-start">
                      {tr(m.formInputVat, { rate: pct(ratePct, 1).replace('%', '').replace(/\.0$/, '') })}
                    </td>
                    <td className="tabular ltr:text-end rtl:text-start">
                      <Money value={invoice.vat} plain />
                    </td>
                  </tr>
                  <tr className="font-semibold">
                    <td colSpan={4} className="ltr:text-end rtl:text-start">
                      {tr(m.formTotal)}
                    </td>
                    <td className="tabular ltr:text-end rtl:text-start">
                      <Money value={invoice.total} plain />
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Section>

          <Section title={tr(m.paymentsHeading)}>
            {invoice.payments.length === 0 ? (
              <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-center text-sm text-ink-2">{tr(m.noPayments)}</p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line" data-testid="restock-payments">
                {invoice.payments.map((payment) => (
                  <li key={payment.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="num">{date(payment.date)}</span>
                      <span className="text-ink-2">{` ${tr(RESTOCK_PAYMENT_METHOD_LABELS[payment.method])}`}</span>
                      {payment.reference ? <span className="num text-ink-2">{` ${payment.reference}`}</span> : null}
                      <span className="text-ink-3">{` (${staffName(payment.by, lang)})`}</span>
                    </span>
                    <Money value={payment.amount} strong />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      )}
    </Drawer>
  );
}
