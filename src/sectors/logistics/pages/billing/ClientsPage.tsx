/**
 * `clients` — the client master: bilingual name, C.R., VATIN, contact,
 * address, credit terms, what each client owes and when it last shipped.
 * The manager and the accountant add and edit clients and see the balances;
 * a dispatcher reads the master without the money.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Banknote, Building2, CircleOff, EllipsisVertical, FilePlus2, Pencil, Plus, ScrollText, TriangleAlert, UserCheck, UserX } from 'lucide-react';
import { toOmanDate } from '@/core/date';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Drawer,
  DropdownMenu,
  EmptyState,
  IconButton,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  SegmentedControl,
  StatTile,
  useToast,
  type Column,
} from '@/core/ui';
import {
  clientBalance,
  errorMessage,
  terms,
  updateClient,
  useLogistics,
  type Client,
  type ClientBalance,
  type Trip,
  type TripStatus,
} from '@/sectors/logistics/data';
import { AmountRows, DateText } from './components/bits';
import { ClientFormDrawer } from './components/ClientFormDrawer';
import { useBillingPermissions, useTermsLabel, useToday } from './hooks';
import { csvAmount, waybillsText } from './lib';
import { m } from './messages';

const t = defineMessages({
  subtitle: {
    en: 'Who the company carries for: registration details, contacts, credit terms and what each client owes.',
    ar: 'الجهات التي تنقل لها الشركة: بيانات التسجيل وجهات الاتصال وشروط الائتمان وما على كل عميل.',
  },
  subtitleReadOnly: {
    en: 'Registration details and contacts of the clients you book shipments for. Credit terms and balances are kept by the accounts team.',
    ar: 'بيانات التسجيل وجهات الاتصال للعملاء الذين تُحجز لهم الشحنات. شروط الائتمان والأرصدة لدى قسم الحسابات.',
  },
  newClient: { en: 'New client', ar: 'عميل جديد' },
  activeClients: { en: 'Active clients', ar: 'العملاء النشطون' },
  inactiveCount: { en: '{n} inactive', ar: 'غير نشط: {n}' },
  noneInactive: { en: 'None inactive', ar: 'لا يوجد عميل غير نشط' },
  outstanding: { en: 'Outstanding balance', ar: 'الأرصدة القائمة' },
  owingClients: { en: '{n} clients owe money', ar: 'عملاء عليهم أرصدة: {n}' },
  overLimit: { en: 'Over credit limit', ar: 'تجاوزوا الحد الائتماني' },
  overLimitHint: { en: 'Open invoices plus unbilled deliveries', ar: 'الفواتير المفتوحة مع التسليمات غير المفوترة' },
  noneOverLimit: { en: 'Every client is within its limit', ar: 'جميع العملاء ضمن حدودهم' },
  unbilled: { en: 'Delivered, not yet invoiced', ar: 'مسلّمة ولم تُفوتر' },
  unbilledHint: { en: '{count} across {n} clients', ar: '{count} لدى {n} من العملاء' },
  nothingUnbilled: { en: 'Every delivery is invoiced', ar: 'كل التسليمات مفوترة' },
  caption: { en: 'Client master', ar: 'سجل العملاء' },
  searchPlaceholder: { en: 'Search name, code, C.R. or phone', ar: 'ابحث بالاسم أو الرمز أو السجل التجاري أو الهاتف' },
  show: { en: 'Show', ar: 'عرض' },
  showActive: { en: 'Active', ar: 'النشطون' },
  showAll: { en: 'All', ar: 'الكل' },
  code: { en: 'Code', ar: 'الرمز' },
  cr: { en: 'C.R. no.', ar: 'السجل التجاري' },
  contact: { en: 'Contact', ar: 'جهة الاتصال' },
  creditColumn: { en: 'Credit limit and terms', ar: 'الحد الائتماني والشروط' },
  balance: { en: 'Outstanding', ar: 'الرصيد القائم' },
  lastShipment: { en: 'Last shipment', ar: 'آخر شحنة' },
  noShipment: { en: 'No shipments yet', ar: 'لا شحنات بعد' },
  overLimitBadge: { en: 'Over limit', ar: 'تجاوز الحد' },
  overdueBadge: { en: '{amount} overdue', ar: 'متأخر {amount}' },
  notRegistered: { en: 'Not registered', ar: 'غير مسجل' },
  clientActions: { en: 'Actions for {name}', ar: 'إجراءات العميل {name}' },
  editClient: { en: 'Edit client', ar: 'تعديل بيانات العميل' },
  invoiceWaybills: { en: 'Invoice delivered waybills', ar: 'فوترة البوالص المسلّمة' },
  deactivate: { en: 'Deactivate client', ar: 'إيقاف العميل' },
  activate: { en: 'Reactivate client', ar: 'إعادة تفعيل العميل' },
  deactivateTitle: { en: 'Deactivate {name}?', ar: 'إيقاف العميل {name}؟' },
  deactivateBody: {
    en: 'No new shipments can be booked for an inactive client. Its waybills, invoices and balance stay as they are, and you can reactivate it at any time.',
    ar: 'لا يمكن حجز شحنات جديدة لعميل موقوف. تبقى بوالصه وفواتيره ورصيده كما هي، ويمكن إعادة تفعيله في أي وقت.',
  },
  deactivated: { en: 'Client {name} deactivated', ar: 'تم إيقاف العميل {name}' },
  activated: { en: 'Client {name} reactivated', ar: 'تمت إعادة تفعيل العميل {name}' },
  emptyTitle: { en: 'No clients yet', ar: 'لا يوجد عملاء بعد' },
  emptyBody: { en: 'Add the first client to start booking shipments.', ar: 'أضف أول عميل لبدء حجز الشحنات.' },
  detailsHeading: { en: 'Registration and contact', ar: 'التسجيل والاتصال' },
  creditHeading: { en: 'Credit position', ar: 'الموقف الائتماني' },
  invoiced: { en: 'Invoiced to date', ar: 'إجمالي المفوتر' },
  received: { en: 'Received to date', ar: 'إجمالي المحصَّل' },
  ofWhichOverdue: { en: 'Of which {amount} is overdue', ar: 'منها {amount} متأخرة السداد' },
  unbilledDeliveries: { en: 'Delivered, not yet invoiced', ar: 'مسلّمة ولم تُفوتر' },
  exposure: { en: 'Credit exposure', ar: 'إجمالي التعرض الائتماني' },
  creditAvailable: { en: 'Credit still available', ar: 'الائتمان المتاح' },
  overLimitAlert: { en: 'Exposure is {amount} above the credit limit.', ar: 'تجاوز التعرض الائتماني الحد المقرر بمبلغ {amount} حتى الآن.' },
  clientSince: { en: 'Client since', ar: 'عميل منذ' },
  csvNameAr: { en: 'Name (Arabic)', ar: 'الاسم (عربي)' },
  csvNameEn: { en: 'Name (English)', ar: 'الاسم (إنجليزي)' },
  csvTermsDays: { en: 'Payment terms (days)', ar: 'شروط السداد (أيام)' },
  csvOverdue: { en: 'Overdue', ar: 'المتأخر' },
});

/** Statuses of a shipment that has left the shipper: dispatched, on the road or delivered. */
const SHIPPED: ReadonlySet<TripStatus> = new Set<TripStatus>(['dispatched', 'in_transit', 'at_checkpoint', 'delivered']);
/** When a shipment left: its dispatch, or the planned pickup for a record without one. */
const shippedAt = (trip: Trip): string => trip.dispatchedAt ?? trip.pickupAt;

interface ClientRow {
  client: Client;
  balance: ClientBalance | null;
  lastTrip: Trip | undefined;
  searchText: string;
}

export default function ClientsPage() {
  const { tr, L, lang, money } = useI18n();
  useDocumentTitle(tr(m.clientsTitle));
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const toast = useToast();
  const { canBill } = useBillingPermissions();
  const termsLabel = useTermsLabel();
  const today = useToday();
  const data = useLogistics();

  const [show, setShow] = useState<'active' | 'all'>('active');
  const [editing, setEditing] = useState<Client | 'new' | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState<Client | null>(null);

  const rows = useMemo<ClientRow[]>(() => {
    // The last shipment that actually left: a booking for tomorrow, or one later cancelled, is not a shipment.
    const lastTrip = new Map<string, Trip>();
    for (const trip of data.trips) {
      if (!SHIPPED.has(trip.status)) continue;
      const current = lastTrip.get(trip.clientId);
      if (!current || shippedAt(trip) > shippedAt(current)) lastTrip.set(trip.clientId, trip);
    }
    return data.clients
      .map((client) => ({
        client,
        balance: canBill ? clientBalance(data, client.id, today) : null,
        lastTrip: lastTrip.get(client.id),
        searchText: [client.code, client.name_ar, client.name_en, client.cr, client.vatin, client.contactName_ar, client.contactName_en, client.phone, client.email, client.address_ar, client.address_en]
          .filter(Boolean)
          .join(' '),
      }))
      .sort((a, b) => a.client.code.localeCompare(b.client.code));
  }, [data, canBill, today]);

  const visible = show === 'active' ? rows.filter((row) => row.client.active) : rows;
  const inactiveCount = rows.filter((row) => !row.client.active).length;
  const outstanding = rows.reduce((total, row) => total + (row.balance?.balance ?? 0), 0);
  const owing = rows.filter((row) => (row.balance?.balance ?? 0) > 0).length;
  const overLimit = rows.filter((row) => row.balance?.overLimit).length;
  const unbilled = rows.reduce((total, row) => total + (row.balance?.unbilled ?? 0), 0);
  const unbilledTrips = rows.reduce((total, row) => total + (row.balance?.unbilledTrips ?? 0), 0);
  const unbilledClients = rows.filter((row) => (row.balance?.unbilledTrips ?? 0) > 0).length;
  const viewing = rows.find((row) => row.client.id === viewingId);

  const setActive = (client: Client, active: boolean) => {
    const result = updateClient(client.id, { active });
    if (!result.ok) {
      toast.error(tr(errorMessage(result.error)));
      return;
    }
    toast.success(tr(active ? t.activated : t.deactivated, { name: L(client) }));
  };

  const inactiveBadge = (
    <Badge tone="neutral" icon={CircleOff} size="sm">
      {tr(common.inactive)}
    </Badge>
  );

  const columns: Column<ClientRow>[] = [
    {
      key: 'name',
      header: tr(terms.client),
      cell: (row) => (
        <span className="flex max-w-56 min-w-40 flex-col gap-0.5 2xl:max-w-80">
          <span className="truncate font-medium text-ink" title={L(row.client)}>
            {L(row.client)}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="num text-xs text-ink-2">{row.client.code}</span>
            {row.client.active ? null : inactiveBadge}
          </span>
        </span>
      ),
      sortValue: (row) => L(row.client),
    },
    {
      key: 'cr',
      header: tr(t.cr),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="num">{row.client.cr || '—'}</span>
          <span className="num text-xs text-ink-2">{row.client.vatin || tr(t.notRegistered)}</span>
        </span>
      ),
      sortValue: (row) => row.client.cr,
    },
    {
      key: 'contact',
      header: tr(t.contact),
      cell: (row) => (
        <span className="flex max-w-44 flex-col">
          <span className="truncate">{L(row.client, 'contactName') || '—'}</span>
          {row.client.phone ? <span className="num text-xs text-ink-2">{row.client.phone}</span> : null}
        </span>
      ),
      sortValue: (row) => L(row.client, 'contactName'),
    },
    // The dispatcher has room for the address; finance sees credit terms and balances in its place (the address is in the client file).
    ...(canBill
      ? ([
          {
            key: 'credit',
            header: tr(t.creditColumn),
            align: 'end',
            cell: (row) => (
              <span className="flex flex-col items-end rtl:items-start">
                {row.client.creditLimit > 0 ? <Money value={row.client.creditLimit} plain /> : <span className="text-ink-3">{tr(m.noLimit)}</span>}
                <span className="text-xs whitespace-nowrap text-ink-2">{termsLabel(row.client.paymentTermsDays)}</span>
              </span>
            ),
            sortValue: (row) => row.client.creditLimit,
          },
          {
            key: 'balance',
            header: tr(t.balance),
            align: 'end',
            cell: (row) => (
              <span className="flex flex-col items-end gap-0.5 rtl:items-start">
                <Money value={row.balance?.balance ?? 0} plain strong={(row.balance?.balance ?? 0) > 0} className={(row.balance?.balance ?? 0) === 0 ? 'text-ink-3' : undefined} />
                {row.balance?.overLimit ? (
                  <Badge tone="bad" icon={TriangleAlert} size="sm">
                    {tr(t.overLimitBadge)}
                  </Badge>
                ) : (row.balance?.overdue ?? 0) > 0 ? (
                  <span className="text-xs whitespace-nowrap text-bad">{tr(t.overdueBadge, { amount: money(row.balance?.overdue ?? 0) })}</span>
                ) : null}
              </span>
            ),
            sortValue: (row) => row.balance?.balance ?? 0,
            footer: (rows) => <Money value={rows.reduce((total, row) => total + (row.balance?.balance ?? 0), 0)} plain />,
          },
        ] satisfies Column<ClientRow>[])
      : ([
          {
            key: 'address',
            header: tr(common.address),
            hideBelow: 'lg',
            cell: (row) => (
              <span className="block max-w-72 truncate text-ink-2" title={L(row.client, 'address')}>
                {L(row.client, 'address') || '—'}
              </span>
            ),
          },
        ] satisfies Column<ClientRow>[])),
    {
      key: 'last',
      header: tr(t.lastShipment),
      cell: (row) =>
        row.lastTrip ? (
          <span className="flex flex-col">
            <DateText value={toOmanDate(shippedAt(row.lastTrip))} />
            <Link to={path(`trips/${row.lastTrip.id}`)} className="num text-xs text-accent-ink underline-offset-2 hover:underline">
              {row.lastTrip.waybillNo}
            </Link>
          </span>
        ) : (
          <span className="text-ink-3">{tr(t.noShipment)}</span>
        ),
      sortValue: (row) => (row.lastTrip ? shippedAt(row.lastTrip) : ''),
    },
    ...(canBill
      ? ([
          {
            key: 'actions',
            header: tr(common.actions),
            align: 'end',
            cell: (row) => (
              <DropdownMenu
                label={tr(t.clientActions, { name: L(row.client) })}
                trigger={<IconButton icon={EllipsisVertical} size="sm" label={tr(t.clientActions, { name: L(row.client) })} />}
                items={[
                  { id: 'edit', label: tr(t.editClient), icon: Pencil, onSelect: () => setEditing(row.client) },
                  { id: 'statement', label: tr(m.openStatement), icon: ScrollText, onSelect: () => navigate(path(`receivables?client=${row.client.id}`)) },
                  {
                    id: 'invoice',
                    label: tr(t.invoiceWaybills),
                    icon: FilePlus2,
                    hint: row.balance?.unbilledTrips ? String(row.balance.unbilledTrips) : undefined,
                    hidden: !row.balance?.unbilledTrips,
                    onSelect: () => navigate(path(`billing?new=1&client=${row.client.id}`)),
                  },
                  { separator: true },
                  row.client.active
                    ? { id: 'deactivate', label: tr(t.deactivate), icon: UserX, tone: 'danger', onSelect: () => setDeactivating(row.client) }
                    : { id: 'activate', label: tr(t.activate), icon: UserCheck, onSelect: () => setActive(row.client, true) },
                ]}
              />
            ),
          },
        ] satisfies Column<ClientRow>[])
      : []),
  ];

  return (
    <>
      <PageHeader
        title={tr(m.clientsTitle)}
        subtitle={tr(canBill ? t.subtitle : t.subtitleReadOnly)}
        actions={
          canBill ? (
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')} data-testid="new-client">
              {tr(t.newClient)}
            </Button>
          ) : undefined
        }
      />

      {canBill ? (
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatTile
            label={tr(t.activeClients)}
            value={rows.length - inactiveCount}
            icon={Building2}
            hint={inactiveCount > 0 ? tr(t.inactiveCount, { n: inactiveCount }) : tr(t.noneInactive)}
          />
          <StatTile label={tr(t.outstanding)} value={<Money value={outstanding} />} icon={Banknote} hint={tr(t.owingClients, { n: owing })} to={path('receivables')} />
          <StatTile
            label={tr(t.overLimit)}
            value={overLimit}
            tone={overLimit > 0 ? 'bad' : 'good'}
            hint={overLimit > 0 ? tr(t.overLimitHint) : tr(t.noneOverLimit)}
          />
          <StatTile
            label={tr(t.unbilled)}
            value={<Money value={unbilled} />}
            icon={FilePlus2}
            tone={unbilledTrips > 0 ? 'warn' : 'good'}
            hint={unbilledTrips > 0 ? tr(t.unbilledHint, { count: waybillsText(unbilledTrips, lang), n: unbilledClients }) : tr(t.nothingUnbilled)}
            to={unbilledTrips > 0 ? path('billing?new=1') : undefined}
          />
        </div>
      ) : null}

      <DataTable
        caption={tr(t.caption)}
        columns={columns}
        rows={visible}
        rowKey={(row) => row.client.id}
        onRowClick={(row) => setViewingId(row.client.id)}
        search={{ placeholder: tr(t.searchPlaceholder), text: (row) => row.searchText }}
        toolbar={
          inactiveCount > 0 ? (
            <SegmentedControl
              label={tr(t.show)}
              size="sm"
              value={show}
              onChange={setShow}
              options={[
                { value: 'active', label: tr(t.showActive) },
                { value: 'all', label: tr(t.showAll) },
              ]}
            />
          ) : undefined
        }
        csv={{
          filename: `clients-${today}.csv`,
          headers: [
            tr(t.code),
            tr(t.csvNameAr),
            tr(t.csvNameEn),
            tr(t.cr),
            tr(common.vatin),
            tr(t.contact),
            tr(common.phone),
            tr(common.email),
            tr(common.address),
            ...(canBill ? [tr(t.csvTermsDays), tr(terms.creditLimit), tr(t.balance), tr(t.csvOverdue)] : []),
            tr(t.lastShipment),
            tr(common.status),
          ],
          row: (row) => [
            row.client.code,
            row.client.name_ar,
            row.client.name_en,
            row.client.cr,
            row.client.vatin,
            L(row.client, 'contactName'),
            row.client.phone,
            row.client.email,
            L(row.client, 'address'),
            ...(canBill ? [row.client.paymentTermsDays, csvAmount(row.client.creditLimit), csvAmount(row.balance?.balance ?? 0), csvAmount(row.balance?.overdue ?? 0)] : []),
            row.lastTrip ? toOmanDate(shippedAt(row.lastTrip)) : '',
            tr(row.client.active ? common.active : common.inactive),
          ],
        }}
        empty={
          <EmptyState
            icon={Building2}
            title={tr(t.emptyTitle)}
            description={tr(t.emptyBody)}
            action={
              canBill ? (
                <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                  {tr(t.newClient)}
                </Button>
              ) : undefined
            }
          />
        }
      />

      {editing ? <ClientFormDrawer open client={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDialog
        open={deactivating !== null}
        tone="danger"
        title={deactivating ? tr(t.deactivateTitle, { name: L(deactivating) }) : ''}
        message={tr(t.deactivateBody)}
        confirmLabel={tr(t.deactivate)}
        onCancel={() => setDeactivating(null)}
        onConfirm={() => {
          if (deactivating) setActive(deactivating, false);
          setDeactivating(null);
        }}
      />
      {viewing ? (
        <Drawer
          open
          onClose={() => setViewingId(null)}
          width="lg"
          title={L(viewing.client)}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <span className="num">{viewing.client.code}</span>
              {viewing.client.active ? (
                <Badge tone="good" icon={UserCheck} size="sm">
                  {tr(common.active)}
                </Badge>
              ) : (
                <Badge tone="neutral" icon={CircleOff} size="sm">
                  {tr(common.inactive)}
                </Badge>
              )}
            </span>
          }
          footer={
            <>
              <Button onClick={() => setViewingId(null)}>{tr(common.close)}</Button>
              {canBill ? (
                <>
                  <LinkButton to={path(`receivables?client=${viewing.client.id}`)} icon={ScrollText}>
                    {tr(m.openStatement)}
                  </LinkButton>
                  <Button
                    variant="primary"
                    icon={Pencil}
                    onClick={() => {
                      setViewingId(null);
                      setEditing(viewing.client);
                    }}
                  >
                    {tr(common.edit)}
                  </Button>
                </>
              ) : null}
            </>
          }
        >
          <div className="flex flex-col gap-6">
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-ink">{tr(t.detailsHeading)}</h3>
              <KeyValue
                columns={2}
                items={[
                  { label: tr(common.nameAr), value: <span dir="rtl">{viewing.client.name_ar}</span> },
                  { label: tr(common.nameEn), value: <span dir="ltr">{viewing.client.name_en}</span> },
                  { label: tr(t.cr), value: <span className="num">{viewing.client.cr || '—'}</span> },
                  { label: tr(common.vatin), value: viewing.client.vatin ? <span className="num">{viewing.client.vatin}</span> : tr(t.notRegistered) },
                  { label: tr(t.contact), value: L(viewing.client, 'contactName') || '—' },
                  { label: tr(common.phone), value: <span className="num">{viewing.client.phone || '—'}</span> },
                  { label: tr(common.email), value: <span className="num">{viewing.client.email || '—'}</span> },
                  { label: tr(common.address), value: L(viewing.client, 'address') || '—' },
                  {
                    label: tr(t.lastShipment),
                    value: viewing.lastTrip ? (
                      <Link to={path(`trips/${viewing.lastTrip.id}`)} className="text-accent-ink underline-offset-2 hover:underline">
                        <span className="num">{viewing.lastTrip.waybillNo}</span> <DateText value={toOmanDate(shippedAt(viewing.lastTrip))} className="font-normal text-ink-2" />
                      </Link>
                    ) : (
                      tr(t.noShipment)
                    ),
                  },
                  { label: tr(t.clientSince), value: <DateText value={viewing.client.createdAt} variant="medium" /> },
                ]}
              />
            </section>
            {viewing.balance ? (
              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold text-ink">{tr(t.creditHeading)}</h3>
                {viewing.balance.overLimit ? (
                  <Alert tone="bad">{tr(t.overLimitAlert, { amount: money(viewing.balance.exposure - viewing.balance.creditLimit) })}</Alert>
                ) : null}
                <div className="rounded-lg border border-line bg-canvas px-4 py-1">
                  <AmountRows
                    rows={[
                      { label: tr(terms.paymentTerms), value: termsLabel(viewing.client.paymentTermsDays) },
                      { label: tr(t.invoiced), value: <Money value={viewing.balance.invoiced} /> },
                      { label: tr(t.received), value: <Money value={viewing.balance.paid} /> },
                      {
                        label: tr(t.balance),
                        value: <Money value={viewing.balance.balance} />,
                        strong: true,
                        note: viewing.balance.overdue > 0 ? tr(t.ofWhichOverdue, { amount: money(viewing.balance.overdue) }) : undefined,
                      },
                      {
                        label: tr(t.unbilledDeliveries),
                        value: <Money value={viewing.balance.unbilled} />,
                        note: viewing.balance.unbilledTrips > 0 ? waybillsText(viewing.balance.unbilledTrips, lang) : undefined,
                      },
                      { label: tr(t.exposure), value: <Money value={viewing.balance.exposure} />, strong: true },
                      { label: tr(terms.creditLimit), value: viewing.balance.creditLimit > 0 ? <Money value={viewing.balance.creditLimit} /> : tr(m.noLimit) },
                      ...(viewing.balance.creditAvailable !== null
                        ? [{ label: tr(t.creditAvailable), value: <Money value={Math.max(0, viewing.balance.creditAvailable)} /> }]
                        : []),
                    ]}
                  />
                </div>
                {viewing.balance.unbilledTrips > 0 ? (
                  <LinkButton to={path(`billing?new=1&client=${viewing.client.id}`)} icon={FilePlus2} className="w-fit">
                    {tr(t.invoiceWaybills)}
                  </LinkButton>
                ) : null}
              </section>
            ) : null}
          </div>
        </Drawer>
      ) : null}
    </>
  );
}
