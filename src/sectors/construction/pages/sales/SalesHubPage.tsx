/**
 * Sales documents hub: quotations, sales orders, delivery challans and tax invoices as four registers with
 * the next step of each document one click away. Deep-linkable with `?tab=`.
 */
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardCheck, ClipboardList, FilePlus2, FileText, ReceiptText, Truck } from 'lucide-react';
import { useHasRole } from '@/core/auth';
import { todayISO } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { Button, LinkButton, PageHeader, Panel, Tabs, type TabItem } from '@/core/ui';
import {
  CAN,
  invoiceBalance,
  pendingCustomerLpos,
  quotationStatus,
  useConstruction,
  vocab,
} from '@/sectors/construction/data';
import { AcceptQuotationDialog } from './components/AcceptQuotationDialog';
import { ChallanDialog } from './components/ChallanDialog';
import { InvoiceDialog } from './components/InvoiceDialog';
import { PaymentDialog } from './components/PaymentDialog';
import { SalesOrderFormModal } from './components/SalesOrderFormModal';
import { ChallansRegister } from './hub/ChallansRegister';
import { InvoicesRegister } from './hub/InvoicesRegister';
import { OrdersRegister } from './hub/OrdersRegister';
import { QuotationsRegister } from './hub/QuotationsRegister';
import { indexById } from './lib';
import { m } from './messages';

const t = defineMessages({
  subtitleSales: {
    en: 'Quotation, sales order against the customer’s LPO, delivery challan, tax invoice. Each register shows what to do next.',
    ar: 'عرض السعر ثم أمر البيع بموجب أمر شراء العميل ثم إشعار التسليم ثم الفاتورة الضريبية. كل سجل يبيّن الخطوة التالية.',
  },
  subtitleStore: {
    en: 'Orders to dispatch from the warehouse and the delivery challans already issued.',
    ar: 'الأوامر المطلوب صرفها من المستودع وإشعارات التسليم الصادرة.',
  },
  registers: { en: 'Sales registers', ar: 'سجلات المبيعات' },
});

type HubTab = 'quotations' | 'orders' | 'challans' | 'invoices';
const PANEL_ID = 'sales-hub-panel';

export default function SalesHubPage() {
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const data = useConstruction();
  const canSell = useHasRole(CAN.sell);
  const canDispatch = useHasRole(CAN.dispatch);
  const [params, setParams] = useSearchParams();
  useDocumentTitle(tr(m.salesDocuments));

  const [acceptId, setAcceptId] = useState<string | null>(null);
  const [deliverId, setDeliverId] = useState<string | null>(null);
  const [invoiceFor, setInvoiceFor] = useState<{ orderId: string; challanIds?: string[] } | null>(null);
  const [payId, setPayId] = useState<string | null>(null);
  const [orderFormOpen, setOrderFormOpen] = useState(false);

  const customers = useMemo(() => indexById(data.customers), [data.customers]);
  const orders = useMemo(() => indexById(data.salesOrders), [data.salesOrders]);
  const invoices = useMemo(() => indexById(data.invoices), [data.invoices]);

  // What each register still has to act on — the number on its tab.
  const counts = useMemo(() => {
    const today = todayISO();
    return {
      quotations: data.quotations.filter((q) => ['draft', 'sent'].includes(quotationStatus(q, today))).length,
      orders: pendingCustomerLpos(data).length,
      challans: data.challans.filter((challan) => !challan.invoiceId && orders.get(challan.salesOrderId)?.status !== 'cancelled').length,
      invoices: data.invoices.filter((invoice) => invoiceBalance(invoice) > 0).length,
    };
  }, [data, orders]);

  // A storekeeper works from the orders to dispatch and the challans; quotations and invoices belong to sales.
  const available: HubTab[] = canSell ? ['quotations', 'orders', 'challans', 'invoices'] : ['orders', 'challans'];
  const requested = params.get('tab') as HubTab | null;
  const tab: HubTab = requested && available.includes(requested) ? requested : canSell ? 'quotations' : 'challans';
  const selectTab = (next: HubTab) => setParams({ tab: next }, { replace: true });

  const tabItems: TabItem<HubTab>[] = (
    [
      { id: 'quotations', label: tr(vocab.quotations), icon: FileText, badge: counts.quotations || undefined, testId: 'tab-quotations' },
      { id: 'orders', label: tr(vocab.salesOrders), icon: ClipboardList, badge: counts.orders || undefined, testId: 'tab-orders' },
      { id: 'challans', label: tr(vocab.deliveryChallans), icon: Truck, badge: counts.challans || undefined, testId: 'tab-challans' },
      { id: 'invoices', label: tr(vocab.invoices), icon: ReceiptText, badge: counts.invoices || undefined, testId: 'tab-invoices' },
    ] satisfies TabItem<HubTab>[]
  ).filter((item) => available.includes(item.id));

  const acceptQuotation = acceptId ? data.quotations.find((q) => q.id === acceptId) : undefined;
  const deliverOrder = deliverId ? orders.get(deliverId) : undefined;
  const invoiceOrder = invoiceFor ? orders.get(invoiceFor.orderId) : undefined;
  const payInvoice = payId ? invoices.get(payId) : undefined;

  return (
    <>
      <PageHeader
        title={tr(m.salesDocuments)}
        subtitle={tr(canSell ? t.subtitleSales : t.subtitleStore)}
        actions={
          canSell ? (
            <>
              <Button icon={ClipboardCheck} onClick={() => setOrderFormOpen(true)} data-testid="new-order">
                {tr(m.newSalesOrder)}
              </Button>
              <LinkButton to={path('sales/quotations/new')} variant="primary" icon={FilePlus2}>
                {tr(m.newQuotation)}
              </LinkButton>
            </>
          ) : undefined
        }
      />

      <Panel padding="none">
        <div className="border-b border-line px-2 pt-1">
          <Tabs label={tr(t.registers)} tabs={tabItems} value={tab} onChange={selectTab} panelId={PANEL_ID} />
        </div>
        <div id={PANEL_ID} role="tabpanel">
          {tab === 'quotations' ? (
            <QuotationsRegister quotations={data.quotations} customers={customers} orders={orders} onAccept={(q) => setAcceptId(q.id)} />
          ) : null}
          {tab === 'orders' ? (
            <OrdersRegister
              orders={data.salesOrders}
              customers={customers}
              canSell={canSell}
              canDispatch={canDispatch}
              onDeliver={(order) => setDeliverId(order.id)}
              onInvoice={(order) => setInvoiceFor({ orderId: order.id })}
            />
          ) : null}
          {tab === 'challans' ? (
            <ChallansRegister
              data={data}
              customers={customers}
              orders={orders}
              invoices={invoices}
              canSell={canSell}
              canDispatch={canDispatch}
              onDeliver={(order) => setDeliverId(order.id)}
              onInvoice={(order, challanId) => setInvoiceFor({ orderId: order.id, challanIds: [challanId] })}
            />
          ) : null}
          {tab === 'invoices' ? (
            <InvoicesRegister invoices={data.invoices} customers={customers} canSell={canSell} onPay={(invoice) => setPayId(invoice.id)} />
          ) : null}
        </div>
      </Panel>

      {acceptQuotation ? (
        <AcceptQuotationDialog
          open
          onClose={() => setAcceptId(null)}
          quotation={acceptQuotation}
          onAccepted={(order) => navigate(path(`sales/orders/${order.id}`))}
        />
      ) : null}
      {deliverOrder ? (
        <ChallanDialog
          open
          onClose={() => setDeliverId(null)}
          order={deliverOrder}
          onCreated={(challan) => navigate(path(`sales/challans/${challan.id}`))}
        />
      ) : null}
      {invoiceOrder && invoiceFor ? (
        <InvoiceDialog
          open
          onClose={() => setInvoiceFor(null)}
          order={invoiceOrder}
          {...(invoiceFor.challanIds ? { initialChallanIds: invoiceFor.challanIds } : {})}
          onCreated={(invoice) => navigate(path(`sales/invoices/${invoice.id}`))}
        />
      ) : null}
      {payInvoice ? (
        <PaymentDialog open onClose={() => setPayId(null)} invoice={payInvoice} customer={customers.get(payInvoice.customerId)} />
      ) : null}
      {canSell ? (
        <SalesOrderFormModal open={orderFormOpen} onClose={() => setOrderFormOpen(false)} onCreated={(order) => navigate(path(`sales/orders/${order.id}`))} />
      ) : null}
    </>
  );
}
