/**
 * Supplier restock invoices: the register (number, supplier, supplier invoice no., date, net, VAT, total,
 * payment status), the "New restock invoice" form that puts stock and lots on the shelves, payments to
 * suppliers, the invoice detail with its printable goods receipt, and the low-stock shortlist to reorder.
 *
 * The chef records deliveries (`RESTAURANT_ROLES.receiving`); supplier payments are the manager's (`RESTAURANT_ROLES.inventory`).
 * Deep links: `?invoice=<RST number>` opens an invoice; `?new=1` opens the form.
 */
import { useMemo, useState } from 'react';
import { FileInput, FilterX, PackagePlus, Plus, ReceiptText, SearchX, ShoppingCart, Wallet } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { startOfMonth, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { formatAmount } from '@/core/money';
import { PrintPreview } from '@/core/print';
import { Alert, Button, DataTable, EmptyState, Money, PageHeader, Panel, Select, StatTile, type Column } from '@/core/ui';
import {
  RESTAURANT_ROLES,
  RESTOCK_PAYMENT_STATUS_LABELS,
  findBranch,
  lowStockIngredients,
  restockBalance,
  supplierPayables,
  useRestaurant,
  type RestockInvoice,
  type RestockPaymentStatus,
} from '@/sectors/restaurant/data';
import { countText, Qty, qtyString, StockBadge } from './components/common';
import { GoodsReceiptDocument } from './components/GoodsReceiptDocument';
import { PayRestockModal } from './components/PayRestockModal';
import { PaymentBadge, RestockDrawer } from './components/RestockDrawer';
import { RestockFormModal } from './components/RestockFormModal';
import { lastPurchase, qtyText, reorderSuggestion, type ReorderSuggestion } from './lib';
import { COUNTS, m } from './messages';

const STATUSES: readonly RestockPaymentStatus[] = ['unpaid', 'partial', 'paid'];

const sumOf = (invoices: readonly RestockInvoice[], key: 'net' | 'vat' | 'total') => invoices.reduce((sum, invoice) => sum + invoice[key], 0);

export default function RestockPage() {
  const { tr, L, lang, date, money, num } = useI18n();
  useDocumentTitle(tr(m.restockTitle));
  const { path } = useWorkspace();
  const data = useRestaurant();
  const canManage = useHasRole(RESTAURANT_ROLES.inventory);
  const canReceive = useHasRole(RESTAURANT_ROLES.receiving);
  const [params, patchQuery] = useQueryParams();
  const [status, setStatus] = useState<RestockPaymentStatus | 'all'>('all');
  const [formLines, setFormLines] = useState<{ ingredientId: string; packs: number }[] | null>(null);
  const [payingId, setPayingId] = useState<string | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);

  const invoiceParam = params.get('invoice');
  const newParam = params.get('new');
  /** Set address parameters; `null` removes one. Starts from the live address, so quick successive changes all land. */
  const patchParams = (patch: Record<string, string | null>) =>
    patchQuery(Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value ?? ''])));

  const branchId = data.activeBranchId;
  const today = todayISO();
  const invoices = useMemo(() => data.restocks.filter((invoice) => invoice.branchId === branchId), [data.restocks, branchId]);
  const payables = useMemo(() => supplierPayables(data), [data]);
  // Priced as the invoice form prefills each line (last purchase price, else the average cost), so they agree.
  const suggestions = useMemo(
    () => lowStockIngredients(data).map((row) => reorderSuggestion(row, lastPurchase(data.restocks, row.id, branchId)?.costMilli ?? row.costMilli)),
    [data, branchId],
  );
  const branch = useMemo(() => findBranch(data), [data]);

  const monthStart = startOfMonth(today);
  const monthInvoices = invoices.filter((invoice) => invoice.date >= monthStart);
  const monthNet = monthInvoices.reduce((sum, invoice) => sum + invoice.net, 0);
  const monthVat = monthInvoices.reduce((sum, invoice) => sum + invoice.vat, 0);
  const reorderCost = suggestions.reduce((sum, suggestion) => sum + suggestion.estimatedCost, 0);

  const visible = status === 'all' ? invoices : invoices.filter((invoice) => invoice.paymentStatus === status);

  const selected = invoiceParam ? invoices.find((invoice) => invoice.number === invoiceParam) : undefined;
  const paying = payingId ? invoices.find((invoice) => invoice.id === payingId) : undefined;
  const printing = printingId ? invoices.find((invoice) => invoice.id === printingId) : undefined;
  const formOpen = canReceive && (formLines !== null || newParam !== null);
  const closeForm = () => {
    setFormLines(null);
    if (newParam !== null) patchParams({ new: null });
  };

  const supplierOf = (invoice: RestockInvoice) => (lang === 'ar' ? invoice.supplierName_ar : invoice.supplierName_en);

  const columns: Column<RestockInvoice>[] = [
    {
      key: 'number',
      header: tr(m.colInvoiceNo),
      cell: (invoice) => (
        <div className="flex flex-col items-start">
          <span className="num font-medium">{invoice.number}</span>
          {/* In a narrow table the supplier and date columns fold in here. */}
          <span dir="auto" className="text-[13px] @min-[40rem]:hidden">
            {supplierOf(invoice)}
          </span>
          <span className="num text-[13px] text-ink-2 @min-[40rem]:hidden">{date(invoice.date, 'short')}</span>
        </div>
      ),
      sortValue: (invoice) => invoice.number,
    },
    {
      key: 'supplier',
      header: tr(m.colSupplier),
      cell: (invoice) => (
        <div className="flex min-w-32 flex-col items-start sm:min-w-40">
          <span dir="auto">{supplierOf(invoice)}</span>
          <span className="num text-[13px] text-ink-2 @5xl:hidden">{invoice.supplierInvoiceNo}</span>
        </div>
      ),
      sortValue: supplierOf,
      hideBelowWidth: 640,
    },
    {
      key: 'supplierInvoice',
      header: tr(m.colSupplierInvoice),
      cell: (invoice) => <span className="num">{invoice.supplierInvoiceNo}</span>,
      sortValue: (invoice) => invoice.supplierInvoiceNo,
      // Shown under the supplier's name when the table is narrower than this.
      hideBelowWidth: 1024,
    },
    {
      key: 'date',
      header: tr(m.colDate),
      cell: (invoice) => <span className="num">{date(invoice.date, 'short')}</span>,
      sortValue: (invoice) => `${invoice.date}${invoice.createdAt}`,
      hideBelowWidth: 640,
    },
    { key: 'net', header: tr(m.colNet), align: 'end', cell: (invoice) => <Money value={invoice.net} plain />, sortValue: (invoice) => invoice.net, footer: (shown) => <Money value={sumOf(shown, 'net')} plain />, hideBelow: 'md' },
    { key: 'vat', header: tr(m.colVat), align: 'end', cell: (invoice) => <Money value={invoice.vat} plain />, sortValue: (invoice) => invoice.vat, footer: (shown) => <Money value={sumOf(shown, 'vat')} plain />, hideBelowWidth: 896 },
    {
      key: 'total',
      header: tr(m.colTotal),
      align: 'end',
      cell: (invoice) => <Money value={invoice.total} plain className="font-medium" />,
      sortValue: (invoice) => invoice.total,
      footer: (shown) => <Money value={sumOf(shown, 'total')} plain />,
    },
    {
      key: 'payment',
      header: tr(m.colPayment),
      cell: (invoice) => (
        <div className="flex flex-col items-start gap-0.5">
          <PaymentBadge status={invoice.paymentStatus} />
          {invoice.paymentStatus !== 'paid' ? <span className="text-[13px] text-ink-2">{tr(m.balanceOf, { amount: money(restockBalance(invoice)) })}</span> : null}
        </div>
      ),
      sortValue: (invoice) => STATUSES.indexOf(invoice.paymentStatus),
    },
  ];

  const reorderColumns: Column<ReorderSuggestion>[] = [
    {
      key: 'name',
      header: tr(m.colIngredient),
      cell: ({ row }) => (
        <div className="flex min-w-36 flex-col">
          <span className="font-medium">{L(row)}</span>
          <span className="sm:hidden">
            <StockBadge status={row.status} size="sm" />
          </span>
        </div>
      ),
      sortValue: ({ row }) => L(row),
    },
    { key: 'status', header: tr(m.colStatus), cell: ({ row }) => <StockBadge status={row.status} />, hideBelow: 'sm' },
    { key: 'onHand', header: tr(m.onHand), align: 'end', cell: ({ row }) => <Qty value={row.stockQty} unit={row.unit} strong /> },
    { key: 'minimum', header: tr(m.minimum), align: 'end', cell: ({ row }) => <Qty value={row.minQty} unit={row.unit} className="text-ink-2" />, hideBelow: 'md' },
    {
      key: 'suggested',
      header: tr(m.colSuggested),
      cell: ({ row, packs, orderQty }) => (
        <div className="flex flex-col">
          <span>
            <span className="num font-medium">{num(packs)}</span> × <span className="whitespace-nowrap">{L(row, 'pack')}</span>
          </span>
          <span className="text-[13px] text-ink-2">{qtyString(orderQty, row.unit, lang)}</span>
        </div>
      ),
    },
    {
      key: 'estimate',
      header: tr(m.colEstimate),
      align: 'end',
      cell: (suggestion) => <Money value={suggestion.estimatedCost} plain />,
      sortValue: (suggestion) => suggestion.estimatedCost,
      footer: (shown) => <Money value={shown.reduce((sum, suggestion) => sum + suggestion.estimatedCost, 0)} plain />,
      hideBelow: 'sm',
    },
    {
      key: 'supplier',
      header: tr(m.colLastSupplier),
      cell: ({ row }) => {
        const purchase = lastPurchase(data.restocks, row.id, branchId);
        return purchase ? (
          <div className="flex flex-col items-start">
            <span dir="auto">{supplierOf(purchase.invoice)}</span>
            <span className="num text-[13px] text-ink-2">{date(purchase.invoice.date, 'short')}</span>
          </div>
        ) : (
          <span className="text-ink-3">—</span>
        );
      },
      hideBelowWidth: 896,
    },
  ];

  return (
    <>
      <PageHeader
        title={tr(m.restockTitle)}
        subtitle={tr(m.restockSubtitle)}
        actions={
          canReceive ? (
            <Button variant="primary" icon={Plus} onClick={() => setFormLines([])} data-testid="new-restock">
              {tr(m.newRestock)}
            </Button>
          ) : undefined
        }
      />

      {!canManage ? (
        <Alert tone="info" className="mb-4">
          {tr(canReceive ? m.receiveOnlyRestock : m.readOnlyRestock)}
        </Alert>
      ) : null}

      <section className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="restock-tiles">
        <StatTile
          label={tr(m.tilePayables)}
          value={<Money value={payables.total} />}
          icon={Wallet}
          tone={payables.total > 0 ? 'warn' : 'good'}
          hint={payables.invoices.length > 0 ? tr(m.tilePayablesHint, { invoices: countText(payables.invoices.length, COUNTS.invoices, lang) }) : tr(m.tilePayablesNone)}
          onClick={payables.invoices.length > 0 ? () => setStatus((value) => (value === 'unpaid' ? 'all' : 'unpaid')) : undefined}
        />
        <StatTile
          label={tr(m.tileMonth)}
          value={<Money value={monthNet} />}
          icon={ReceiptText}
          hint={tr(m.tileMonthHint, { invoices: countText(monthInvoices.length, COUNTS.invoices, lang) })}
        />
        <StatTile label={tr(m.tileInputVat)} value={<Money value={monthVat} />} hint={tr(m.tileInputVatHint)} />
        <StatTile
          label={tr(m.tileReorder)}
          value={num(suggestions.length)}
          icon={ShoppingCart}
          tone={suggestions.length > 0 ? 'warn' : 'good'}
          hint={suggestions.length > 0 ? tr(m.tileReorderHint, { cost: money(reorderCost) }) : tr(m.tileReorderNone)}
        />
      </section>

      <Panel
        className="mb-4"
        padding="none"
        title={tr(m.reorderHeading)}
        subtitle={tr(m.reorderSubtitle)}
        actions={
          canReceive && suggestions.length > 0 ? (
            <Button
              size="sm"
              icon={PackagePlus}
              onClick={() => setFormLines(suggestions.map((suggestion) => ({ ingredientId: suggestion.row.id, packs: suggestion.packs })))}
              data-testid="reorder-start"
            >
              {tr(m.startInvoice)}
            </Button>
          ) : undefined
        }
      >
        {suggestions.length === 0 ? (
          <EmptyState icon={ShoppingCart} title={tr(m.reorderEmptyTitle)} description={tr(m.reorderEmptyBody)} className="py-8" />
        ) : (
          <DataTable
            bare
            dense
            caption={tr(m.reorderCaption)}
            columns={reorderColumns}
            rows={suggestions}
            rowKey={(suggestion) => suggestion.row.id}
            pageSize={8}
            csv={{
              filename: `reorder-list-${today}.csv`,
              headers: [tr(m.colIngredient), tr(m.csvOnHand), tr(m.csvMinimum), tr(m.csvPacks), tr(m.csvPack), tr(m.csvOrderQty), tr(m.colEstimate), tr(m.colLastSupplier)],
              row: ({ row, packs, orderQty, estimatedCost }) => {
                const purchase = lastPurchase(data.restocks, row.id, branchId);
                return [
                  L(row),
                  qtyText(row.stockQty).replace(/,/g, ''),
                  qtyText(row.minQty).replace(/,/g, ''),
                  packs,
                  L(row, 'pack'),
                  qtyText(orderQty).replace(/,/g, ''),
                  formatAmount(estimatedCost, { grouping: false }),
                  purchase ? supplierOf(purchase.invoice) : '',
                ];
              },
            }}
          />
        )}
      </Panel>

      <Panel padding="none" title={tr(m.registerHeading)}>
        <DataTable
          bare
          caption={tr(m.registerCaption)}
          columns={columns}
          rows={visible}
          rowKey={(invoice) => invoice.id}
          onRowClick={(invoice) => patchParams({ invoice: invoice.number })}
          initialSort={{ key: 'date', dir: 'desc' }}
          pageSize={15}
          search={{
            placeholder: tr(m.searchInvoices),
            text: (invoice) => `${invoice.number} ${invoice.supplierName_ar} ${invoice.supplierName_en} ${invoice.supplierInvoiceNo}`,
          }}
          toolbar={
            <>
              <Select
                aria-label={tr(m.statusFilter)}
                className="w-full sm:w-48"
                value={status}
                onChange={(value) => setStatus(value as RestockPaymentStatus | 'all')}
                options={[{ value: 'all', label: tr(m.allStatuses) }, ...STATUSES.map((value) => ({ value, label: tr(RESTOCK_PAYMENT_STATUS_LABELS[value]) }))]}
                name="restock-status"
              />
              {status !== 'all' ? (
                <Button variant="ghost" icon={FilterX} onClick={() => setStatus('all')} data-testid="restock-clear">
                  {tr(m.clearFilters)}
                </Button>
              ) : null}
            </>
          }
          empty={
            invoices.length === 0 ? (
              <EmptyState
                icon={FileInput}
                title={tr(m.noInvoicesTitle)}
                description={tr(canReceive ? m.noInvoicesBody : m.noInvoicesBodyRead)}
                action={
                  canReceive ? (
                    <Button variant="primary" icon={Plus} onClick={() => setFormLines([])}>
                      {tr(m.newRestock)}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState
                icon={SearchX}
                title={tr(m.noMatchTitle)}
                description={tr(m.noMatchBody)}
                action={
                  <Button size="sm" onClick={() => setStatus('all')}>
                    {tr(m.clearFilters)}
                  </Button>
                }
              />
            )
          }
          csv={
            canManage
              ? {
                  filename: 'restock-invoices.csv',
                  headers: [tr(m.colInvoiceNo), tr(m.colSupplier), tr(m.colSupplierInvoice), tr(m.colDate), tr(m.csvLines), tr(m.colNet), tr(m.colVat), tr(m.colTotal), tr(m.colPayment), tr(m.csvBalance)],
                  row: (invoice) => [
                    invoice.number,
                    supplierOf(invoice),
                    invoice.supplierInvoiceNo,
                    invoice.date,
                    invoice.lines.length,
                    formatAmount(invoice.net, { grouping: false }),
                    formatAmount(invoice.vat, { grouping: false }),
                    formatAmount(invoice.total, { grouping: false }),
                    tr(RESTOCK_PAYMENT_STATUS_LABELS[invoice.paymentStatus]),
                    formatAmount(restockBalance(invoice), { grouping: false }),
                  ],
                }
              : undefined
          }
        />
      </Panel>

      <RestockDrawer
        open={invoiceParam !== null}
        invoice={selected}
        ingredients={data.ingredients}
        canManage={canManage}
        inventoryPath={path('inventory')}
        onClose={() => patchParams({ invoice: null })}
        onPay={(invoice) => setPayingId(invoice.id)}
        onPrint={(invoice) => setPrintingId(invoice.id)}
      />
      {formOpen ? (
        <RestockFormModal
          initialLines={formLines ?? []}
          canPay={canManage}
          onClose={closeForm}
          onView={(invoice) => {
            setFormLines(null);
            patchParams({ new: null, invoice: invoice.number });
          }}
        />
      ) : null}
      {paying ? <PayRestockModal invoice={paying} onClose={() => setPayingId(null)} /> : null}
      <PrintPreview
        open={!!printing}
        onClose={() => setPrintingId(null)}
        title={printing ? tr(m.goodsReceiptPreview, { number: printing.number }) : ''}
        fileName={printing ? `goods-receipt-${printing.number}` : undefined}
      >
        {printing ? <GoodsReceiptDocument invoice={printing} branch={branch} ingredients={data.ingredients} /> : null}
      </PrintPreview>
    </>
  );
}
