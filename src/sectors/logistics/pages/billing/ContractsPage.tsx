/**
 * `contracts` — monthly client haulage contracts: rate, period, dedicated
 * vehicles, how many months are invoiced and which month is next, with the
 * "Invoice month" shortcut, add / edit, and a month-by-month view of each
 * contract.
 */
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarCheck, CalendarClock, CalendarPlus, CircleCheck, FileSignature, FileText, Hourglass, Pencil, Plus, type LucideIcon } from 'lucide-react';
import { defineMessages, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import type { ISODate } from '@/core/types';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  EmptyState,
  IconButton,
  KeyValue,
  Money,
  PageHeader,
  ProgressBar,
  StatTile,
  type Column,
  type Tone,
} from '@/core/ui';
import {
  contractMonths,
  contractMonthState,
  isContractActiveOn,
  terms,
  useLogistics,
  type Client,
  type Contract,
  type ContractMonth,
  type ContractMonthState,
  type Invoice,
  type Vehicle,
} from '@/sectors/logistics/data';
import { ClientCell, DateText } from './components/bits';
import { ContractFormDrawer } from './components/ContractFormDrawer';
import { ContractInvoiceDialog } from './components/ContractInvoiceDialog';
import { useBillingPermissions, useToday, useVehiclesById } from './hooks';
import { csvAmount, invoiceNet } from './lib';
import { m } from './messages';

const t = defineMessages({
  subtitle: {
    en: 'Clients billed a fixed monthly rate for dedicated trucks. Each month inside the contract period is invoiced once.',
    ar: 'عملاء يُفوترون بقيمة شهرية ثابتة مقابل شاحنات مخصصة. يُفوتر كل شهر ضمن مدة العقد مرة واحدة.',
  },
  newContract: { en: 'New contract', ar: 'عقد جديد' },
  activeContracts: { en: 'Active contracts', ar: 'العقود السارية' },
  ofTotal: { en: 'Of {n} on record', ar: 'من أصل {n} في السجل' },
  monthlyValue: { en: 'Contracted per month, net', ar: 'قيمة العقود شهرياً (الصافي)' },
  monthlyValueHint: { en: 'Active contracts only', ar: 'العقود السارية فقط' },
  readyToInvoice: { en: 'Months ready to invoice', ar: 'أشهر جاهزة للفوترة' },
  readyValue: { en: 'Worth {amount} net', ar: 'بقيمة {amount} صافي' },
  nothingReady: { en: 'Every month to date is invoiced', ar: 'كل الأشهر حتى اليوم مفوترة' },
  invoicedToDate: { en: 'Invoiced under contracts, net', ar: 'المفوتر ضمن العقود (الصافي)' },
  invoicedMonthsCount: { en: '{n} monthly invoices', ar: 'فواتير شهرية: {n}' },
  caption: { en: 'Monthly client contracts', ar: 'عقود العملاء الشهرية' },
  searchPlaceholder: { en: 'Search contract, client or plate', ar: 'ابحث برقم العقد أو العميل أو اللوحة' },
  title: { en: 'Contract', ar: 'العقد' },
  periodColumn: { en: 'Period', ar: 'المدة' },
  vehiclesColumn: { en: 'Dedicated vehicles', ar: 'المركبات المخصصة' },
  vehiclesShort: { en: 'Vehicles', ar: 'المركبات' },
  nextShort: { en: 'Next to invoice', ar: 'الشهر التالي' },
  noVehicles: { en: 'None', ar: 'لا يوجد' },
  monthsInvoiced: { en: 'Months invoiced', ar: 'الأشهر المفوترة' },
  monthsOf: { en: '{done} of {total}', ar: '{done} من {total}' },
  nextMonth: { en: 'Next month to invoice', ar: 'الشهر التالي للفوترة' },
  invoiceMonth: { en: 'Invoice month', ar: 'فوترة الشهر' },
  invoiceMonthOf: { en: 'Invoice {month} of contract {number}', ar: 'فوترة {month} للعقد {number}' },
  upToDate: { en: 'Nothing to invoice yet', ar: 'لا شيء للفوترة حالياً' },
  startsOn: { en: 'Starts {month}', ar: 'يبدأ في {month}' },
  completed: { en: 'Fully invoiced', ar: 'مفوتر بالكامل' },
  stateActive: { en: 'Active', ar: 'سارٍ' },
  stateUpcoming: { en: 'Not started', ar: 'لم يبدأ' },
  stateEnded: { en: 'Ended', ar: 'منتهٍ' },
  editContract: { en: 'Edit contract {number}', ar: 'تعديل العقد {number}' },
  emptyTitle: { en: 'No contracts yet', ar: 'لا توجد عقود بعد' },
  emptyBody: { en: 'Add a contract for a client you bill a fixed monthly rate.', ar: 'أضف عقداً لعميل يُفوتر بقيمة شهرية ثابتة.' },
  monthsTitle: { en: 'Contract {number}', ar: 'العقد {number}' },
  monthsHeading: { en: 'Month by month', ar: 'شهراً بشهر' },
  monthState: { en: 'Billing', ar: 'الفوترة' },
  invoiceColumn: { en: 'Invoice', ar: 'الفاتورة' },
  invoice: { en: 'Invoice', ar: 'فوترة' },
  monthlyRateNet: { en: 'Monthly rate, net', ar: 'القيمة الشهرية (الصافي)' },
  csvStart: { en: 'Start date', ar: 'تاريخ البداية' },
  csvEnd: { en: 'End date', ar: 'تاريخ النهاية' },
  csvMonthsTotal: { en: 'Months in period', ar: 'أشهر المدة' },
});

type ContractState = 'active' | 'upcoming' | 'ended';
const STATE_TONE: Record<ContractState, Tone> = { active: 'good', upcoming: 'info', ended: 'neutral' };
const STATE_ICON: Record<ContractState, LucideIcon> = { active: CircleCheck, upcoming: Hourglass, ended: CalendarCheck };
const STATE_LABEL = { active: t.stateActive, upcoming: t.stateUpcoming, ended: t.stateEnded } as const;
const MONTH_TONE: Record<ContractMonthState, Tone> = { invoiced: 'good', billable: 'warn', upcoming: 'neutral' };
const MONTH_ICON: Record<ContractMonthState, LucideIcon> = { invoiced: CircleCheck, billable: CalendarClock, upcoming: Hourglass };

interface ContractRow {
  contract: Contract;
  client: Client | undefined;
  vehicles: Vehicle[];
  months: ContractMonth[];
  invoiced: number;
  billable: string[];
  /** First month not yet invoiced that can be invoiced now. */
  next: string | null;
  /** First month still to come, when nothing is billable. */
  upcoming: string | null;
  state: ContractState;
  searchText: string;
}

const contractState = (contract: Contract, today: ISODate): ContractState =>
  isContractActiveOn(contract, today) ? 'active' : contract.startDate > today ? 'upcoming' : 'ended';

export default function ContractsPage() {
  const { tr, L, lang, month: formatMonth, money } = useI18n();
  useDocumentTitle(tr(m.contractsTitle));
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const { canBill } = useBillingPermissions();
  const today = useToday();
  const data = useLogistics();
  const vehiclesById = useVehiclesById();

  const [editing, setEditing] = useState<Contract | 'new' | null>(null);
  const [invoicing, setInvoicing] = useState<{ contractId: string; month: string } | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);

  const rows = useMemo<ContractRow[]>(() => {
    const clients = new Map(data.clients.map((client) => [client.id, client]));
    return data.contracts
      .map((contract) => {
        const client = clients.get(contract.clientId);
        const vehicles = contract.vehicleIds.map((id) => vehiclesById.get(id)).filter((vehicle): vehicle is Vehicle => Boolean(vehicle));
        const months = contractMonths(data, contract, today);
        const billable = months.filter((item) => item.state === 'billable').map((item) => item.month);
        return {
          contract,
          client,
          vehicles,
          months,
          invoiced: months.filter((item) => item.state === 'invoiced').length,
          billable,
          next: billable[0] ?? null,
          upcoming: months.find((item) => item.state === 'upcoming')?.month ?? null,
          state: contractState(contract, today),
          searchText: [
            contract.number,
            contract.title_ar,
            contract.title_en,
            client?.code,
            client?.name_ar,
            client?.name_en,
            ...vehicles.flatMap((vehicle) => [vehicle.code, vehicle.plate_ar, vehicle.plate_en]),
          ]
            .filter(Boolean)
            .join(' '),
        };
      })
      .sort((a, b) => b.contract.number.localeCompare(a.contract.number));
  }, [data, vehiclesById, today]);

  const active = rows.filter((row) => row.state === 'active');
  const readyMonths = rows.reduce((count, row) => count + row.billable.length, 0);
  const readyValue = rows.reduce((total, row) => total + row.billable.length * row.contract.monthlyRate, 0);
  const contractInvoices = data.invoices.filter((invoice) => invoice.source === 'contract' && invoice.status !== 'void');
  const invoicedNet = contractInvoices.reduce((total, invoice) => total + invoiceNet(invoice), 0);
  const viewing = rows.find((row) => row.contract.id === viewingId);

  const columns: Column<ContractRow>[] = [
    {
      key: 'number',
      header: tr(t.title),
      cell: (row) => (
        <span className="flex max-w-44 min-w-0 flex-col 2xl:max-w-72">
          <span className="num font-medium text-accent-ink">{row.contract.number}</span>
          <span className="line-clamp-2 text-xs text-ink-2" title={L(row.contract, 'title')}>
            {L(row.contract, 'title')}
          </span>
        </span>
      ),
      sortValue: (row) => row.contract.number,
    },
    {
      key: 'client',
      header: tr(terms.client),
      cell: (row) => <ClientCell name={row.client ? L(row.client) : '—'} code={row.client?.code} className="max-w-36 2xl:max-w-64" />,
      sortValue: (row) => (row.client ? L(row.client) : ''),
    },
    {
      key: 'rate',
      header: tr(terms.monthlyRate),
      align: 'end',
      cell: (row) => <Money value={row.contract.monthlyRate} plain />,
      sortValue: (row) => row.contract.monthlyRate,
      // Active contracts among the rows the search leaves: what is billed each month.
      footer: (rows) => <Money value={rows.reduce((total, row) => total + (row.state === 'active' ? row.contract.monthlyRate : 0), 0)} plain />,
    },
    {
      key: 'period',
      header: tr(t.periodColumn),
      cell: (row) => (
        <span className="flex flex-col gap-1">
          <span className="whitespace-nowrap">
            <DateText value={row.contract.startDate} /> <span className="text-ink-3">{tr(m.to)}</span> <DateText value={row.contract.endDate} />
          </span>
          <Badge tone={STATE_TONE[row.state]} icon={STATE_ICON[row.state]} size="sm" className="w-fit">
            {tr(STATE_LABEL[row.state])}
          </Badge>
        </span>
      ),
      sortValue: (row) => row.contract.startDate,
    },
    {
      key: 'vehicles',
      header: tr(t.vehiclesShort),
      cell: (row) =>
        row.vehicles.length === 0 ? (
          <span className="text-ink-3">{tr(t.noVehicles)}</span>
        ) : (
          <span className="flex max-w-36 flex-wrap gap-1">
            {row.vehicles.map((vehicle) => (
              <Link
                key={vehicle.id}
                to={path(`fleet/${vehicle.id}`)}
                className="num rounded-md border border-line bg-canvas px-1.5 py-0.5 text-xs text-ink hover:border-line-strong"
                title={L(vehicle)}
              >
                {L(vehicle, 'plate')}
              </Link>
            ))}
          </span>
        ),
      sortValue: (row) => row.vehicles.length,
    },
    {
      key: 'months',
      header: tr(t.monthsInvoiced),
      cell: (row) => (
        <ProgressBar
          className="w-20"
          size="sm"
          value={row.invoiced}
          max={Math.max(1, row.months.length)}
          tone={row.billable.length > 0 ? 'warn' : 'accent'}
          label={tr(t.monthsOf, { done: row.invoiced, total: row.months.length })}
        />
      ),
      sortValue: (row) => row.invoiced,
    },
    {
      key: 'next',
      header: tr(t.nextShort),
      cell: (row) =>
        row.next ? (
          <span className="flex flex-col items-start gap-1">
            <span className="whitespace-nowrap font-medium">{formatMonth(row.next, 'long')}</span>
            {canBill ? (
              <Button
                size="sm"
                icon={CalendarPlus}
                aria-label={tr(t.invoiceMonthOf, { month: formatMonth(row.next, 'long'), number: row.contract.number })}
                onClick={() => setInvoicing({ contractId: row.contract.id, month: row.next as string })}
              >
                {tr(t.invoiceMonth)}
              </Button>
            ) : null}
          </span>
        ) : (
          <span className="whitespace-nowrap text-ink-2">
            {row.upcoming ? (row.invoiced === 0 && row.state === 'upcoming' ? tr(t.startsOn, { month: formatMonth(row.upcoming, 'long') }) : tr(t.upToDate)) : tr(t.completed)}
          </span>
        ),
      sortValue: (row) => row.next ?? row.upcoming ?? '9999-99',
    },
    ...(canBill
      ? ([
          {
            key: 'actions',
            header: tr(common.actions),
            align: 'end',
            cell: (row) => <IconButton icon={Pencil} size="sm" label={tr(t.editContract, { number: row.contract.number })} onClick={() => setEditing(row.contract)} />,
          },
        ] satisfies Column<ContractRow>[])
      : []),
  ];

  return (
    <>
      <PageHeader
        title={tr(m.contractsTitle)}
        subtitle={tr(t.subtitle)}
        actions={
          canBill ? (
            <Button variant="primary" icon={Plus} onClick={() => setEditing('new')} data-testid="new-contract">
              {tr(t.newContract)}
            </Button>
          ) : undefined
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label={tr(t.activeContracts)} value={active.length} icon={FileSignature} hint={tr(t.ofTotal, { n: rows.length })} />
        <StatTile
          label={tr(t.monthlyValue)}
          value={<Money value={active.reduce((total, row) => total + row.contract.monthlyRate, 0)} />}
          icon={CalendarCheck}
          hint={tr(t.monthlyValueHint)}
        />
        <StatTile
          label={tr(t.readyToInvoice)}
          value={readyMonths}
          icon={CalendarClock}
          tone={readyMonths > 0 ? 'warn' : 'good'}
          hint={readyMonths > 0 ? tr(t.readyValue, { amount: money(readyValue) }) : tr(t.nothingReady)}
        />
        <StatTile
          label={tr(t.invoicedToDate)}
          value={<Money value={invoicedNet} />}
          icon={FileText}
          hint={tr(t.invoicedMonthsCount, { n: contractInvoices.length })}
          to={path('billing')}
        />
      </div>

      <DataTable
        caption={tr(t.caption)}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.contract.id}
        onRowClick={(row) => setViewingId(row.contract.id)}
        search={{ placeholder: tr(t.searchPlaceholder), text: (row) => row.searchText }}
        csv={{
          filename: `contracts-${today}.csv`,
          headers: [
            tr(m.contractNo),
            tr(terms.client),
            tr(t.title),
            tr(terms.monthlyRate),
            tr(t.csvStart),
            tr(t.csvEnd),
            tr(common.status),
            tr(t.vehiclesColumn),
            tr(t.monthsInvoiced),
            tr(t.csvMonthsTotal),
            tr(t.nextMonth),
          ],
          row: (row) => [
            row.contract.number,
            row.client ? L(row.client) : '',
            L(row.contract, 'title'),
            csvAmount(row.contract.monthlyRate),
            row.contract.startDate,
            row.contract.endDate,
            tr(STATE_LABEL[row.state]),
            row.vehicles.map((vehicle) => (lang === 'ar' ? vehicle.plate_ar : vehicle.plate_en)).join(' / '),
            row.invoiced,
            row.months.length,
            row.next ?? '',
          ],
        }}
        empty={
          <EmptyState
            icon={FileSignature}
            title={tr(t.emptyTitle)}
            description={tr(t.emptyBody)}
            action={
              canBill ? (
                <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
                  {tr(t.newContract)}
                </Button>
              ) : undefined
            }
          />
        }
      />

      {editing ? <ContractFormDrawer open contract={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
      {invoicing ? (
        <ContractInvoiceDialog
          open
          initialContractId={invoicing.contractId}
          initialMonth={invoicing.month}
          onClose={() => setInvoicing(null)}
          onCreated={(invoice: Invoice) => navigate(path(`billing/${invoice.id}`))}
        />
      ) : null}
      {viewing ? (
        <ContractMonthsDrawer
          row={viewing}
          canBill={canBill}
          onClose={() => setViewingId(null)}
          onEdit={() => {
            setViewingId(null);
            setEditing(viewing.contract);
          }}
          onInvoice={(month) => {
            setViewingId(null);
            setInvoicing({ contractId: viewing.contract.id, month });
          }}
        />
      ) : null}
    </>
  );
}

/** One contract month by month: what is invoiced (with the invoice), what is ready and what is still to come. */
function ContractMonthsDrawer({
  row,
  canBill,
  onClose,
  onEdit,
  onInvoice,
}: {
  row: ContractRow;
  canBill: boolean;
  onClose: () => void;
  onEdit: () => void;
  onInvoice: (month: string) => void;
}) {
  const { tr, L, month: formatMonth } = useI18n();
  const { path } = useWorkspace();
  const invoices = useLogistics((state) => state.invoices);
  const invoiceNumber = (id: string | null) => invoices.find((invoice) => invoice.id === id)?.number;

  const columns: Column<ContractMonth>[] = [
    { key: 'month', header: tr(m.month), cell: (item) => <span className="whitespace-nowrap font-medium">{formatMonth(item.month, 'long')}</span> },
    {
      key: 'state',
      header: tr(t.monthState),
      cell: (item) => (
        <Badge tone={MONTH_TONE[item.state]} icon={MONTH_ICON[item.state]} size="sm">
          {tr(contractMonthState[item.state])}
        </Badge>
      ),
    },
    {
      key: 'invoice',
      header: tr(t.invoiceColumn),
      align: 'end',
      cell: (item) =>
        item.invoiceId ? (
          <Link to={path(`billing/${item.invoiceId}`)} className="num font-medium text-accent-ink underline-offset-2 hover:underline">
            {invoiceNumber(item.invoiceId)}
          </Link>
        ) : item.state === 'billable' && canBill ? (
          <Button size="sm" icon={CalendarPlus} aria-label={tr(t.invoiceMonthOf, { month: formatMonth(item.month, 'long'), number: row.contract.number })} onClick={() => onInvoice(item.month)}>
            {tr(t.invoice)}
          </Button>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
  ];

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={tr(t.monthsTitle, { number: row.contract.number })}
      description={L(row.contract, 'title')}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.close)}</Button>
          {canBill ? (
            <Button icon={Pencil} onClick={onEdit}>
              {tr(common.edit)}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <KeyValue
          columns={2}
          items={[
            { label: tr(terms.client), value: row.client ? L(row.client) : '—' },
            { label: tr(t.monthlyRateNet), value: <Money value={row.contract.monthlyRate} /> },
            {
              label: tr(t.periodColumn),
              value: (
                <span className="whitespace-nowrap">
                  <DateText value={row.contract.startDate} variant="medium" /> <span className="font-normal text-ink-3">{tr(m.to)}</span>{' '}
                  <DateText value={row.contract.endDate} variant="medium" />
                </span>
              ),
            },
            {
              label: tr(common.status),
              value: (
                <Badge tone={STATE_TONE[row.state]} icon={STATE_ICON[row.state]} size="sm">
                  {tr(STATE_LABEL[row.state])}
                </Badge>
              ),
            },
            {
              label: tr(t.vehiclesColumn),
              value:
                row.vehicles.length === 0 ? (
                  tr(t.noVehicles)
                ) : (
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {row.vehicles.map((vehicle) => (
                      <Link key={vehicle.id} to={path(`fleet/${vehicle.id}`)} className="text-accent-ink underline-offset-2 hover:underline">
                        <span className="num">{L(vehicle, 'plate')}</span> <span className="font-normal text-ink-2">{L(vehicle)}</span>
                      </Link>
                    ))}
                  </span>
                ),
            },
            { label: tr(t.monthsInvoiced), value: tr(t.monthsOf, { done: row.invoiced, total: row.months.length }) },
          ]}
        />
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-ink">{tr(t.monthsHeading)}</h3>
          <DataTable caption={tr(t.monthsHeading)} columns={columns} rows={row.months} rowKey={(item) => item.month} pageSize={0} dense />
        </div>
      </div>
    </Drawer>
  );
}
