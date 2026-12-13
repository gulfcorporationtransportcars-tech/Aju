/** The latest tax invoices and site requisitions that carry a SKU — where its stock has been going. */
import { Ban, CircleCheck, CircleX, ClipboardList, Hourglass, PackageCheck, PackageOpen, ReceiptText, type LucideIcon } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { Badge, EmptyState, Money, Panel, type Tone } from '@/core/ui';
import {
  invoiceKindLabels,
  requisitionStatusLabels,
  unitLabels,
  vocab,
  type RequisitionStatus,
  type Sku,
} from '@/sectors/construction/data';
import { OPENS } from '../hooks';
import { qtyText, type SkuRequisitionRow, type SkuSaleRow } from '../lib';
import { m } from '../messages';
import { Qty, ScreenLink } from './bits';

const REQUISITION_LOOK: Record<RequisitionStatus, { tone: Tone; icon: LucideIcon }> = {
  submitted: { tone: 'warn', icon: Hourglass },
  approved: { tone: 'info', icon: CircleCheck },
  rejected: { tone: 'bad', icon: CircleX },
  partially_issued: { tone: 'accent', icon: PackageOpen },
  issued: { tone: 'good', icon: PackageCheck },
  cancelled: { tone: 'neutral', icon: Ban },
};

export function RecentSales({ sku, rows, className }: { sku: Sku; rows: readonly SkuSaleRow[]; className?: string }) {
  const { tr, L, date } = useI18n();
  return (
    <Panel title={tr(m.recentSales)} padding="none" className={className}>
      {rows.length === 0 ? (
        <EmptyState icon={ReceiptText} title={tr(m.recentSalesEmpty)} className="py-8" />
      ) : (
        <ul className="divide-y divide-line" data-testid="recent-sales">
          {rows.map(({ invoice, customer, baseQty, amount }) => (
            <li key={invoice.id} className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
              <span className="flex min-w-0 flex-col">
                <span className="flex flex-wrap items-center gap-x-2">
                  <ScreenLink to={`sales/invoices/${invoice.id}`} roles={OPENS.invoice} numeric>
                    {invoice.number}
                  </ScreenLink>
                  <Badge size="sm">{tr(invoiceKindLabels[invoice.kind])}</Badge>
                </span>
                <span className="text-[13px] text-ink-2">
                  <span className="tabular">{date(invoice.date, 'medium')}</span> {invoice.buyerName || (customer ? L(customer) : tr(vocab.walkInCustomer))}
                </span>
              </span>
              <span className="flex shrink-0 flex-col ltr:items-end rtl:items-start">
                <Qty value={baseQty} unit={sku.baseUnit} strong />
                <Money value={amount} className="text-[13px] text-ink-2" />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function RecentRequisitions({ sku, rows, className }: { sku: Sku; rows: readonly SkuRequisitionRow[]; className?: string }) {
  const { tr, L, date } = useI18n();
  const unit = tr(unitLabels[sku.baseUnit]);
  return (
    <Panel title={tr(m.recentRequisitions)} padding="none" className={className}>
      {rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title={tr(m.recentRequisitionsEmpty)} className="py-8" />
      ) : (
        <ul className="divide-y divide-line" data-testid="recent-requisitions">
          {rows.map(({ requisition, project, line }) => (
            <li key={requisition.id} className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
              <span className="flex min-w-0 flex-col">
                <ScreenLink to={`requisitions?mr=${requisition.id}`} roles={OPENS.requisitions} numeric className="w-fit">
                  {requisition.number}
                </ScreenLink>
                <span className="text-[13px] text-ink-2">
                  <span className="tabular">{date(requisition.date, 'medium')}</span> {project ? L(project) : ''}
                </span>
                <span className="text-[13px] text-ink-2">
                  {tr(m.issuedOf, { issued: ltr(qtyText(line.issuedQty)), requested: ltr(qtyText(line.qty)), unit })}
                </span>
              </span>
              <span className="shrink-0">
                <Badge tone={REQUISITION_LOOK[requisition.status].tone} icon={REQUISITION_LOOK[requisition.status].icon} size="sm">
                  {tr(requisitionStatusLabels[requisition.status])}
                </Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
