/**
 * `profitability` — the trip margin calculator, the actual margins of
 * delivered trips (freight revenue minus fuel, driver allowance, gate and
 * port fees, maintenance allocation and other costs) and the breakdowns by
 * client, truck, corridor and driver for the chosen period.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Calculator, ChartNoAxesColumn, CircleCheck, FileSignature, Fuel, Route, TableProperties, TrendingDown, TriangleAlert, Truck, UserRound, Wallet } from 'lucide-react';
import { BarChart, ChartCard, formatAxisOMR, type ChartDatum, type ChartSeries } from '@/core/charts';
import { toOmanDate } from '@/core/date';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import type { Baisa } from '@/core/types';
import {
  Alert,
  Badge,
  DataTable,
  EmptyState,
  Field,
  matchesSearch,
  Money,
  NumberInput,
  PageHeader,
  Panel,
  SearchInput,
  SegmentedControl,
  Select,
  StatTile,
  Tabs,
  type Column,
} from '@/core/ui';
import {
  createMarginContext,
  inPeriod,
  lastDays,
  profitabilityBy,
  profitabilityDimension,
  terms,
  tripMargin,
  useLogistics,
  useLogisticsQuery,
  type Client,
  type Profitability,
  type ProfitabilityDimension,
  type ProfitabilityRow,
  type Trip,
  type TripMargin,
} from '@/sectors/logistics/data';
import { RecordsNotice, useRecordsStart } from '@/sectors/logistics/shared';
import { ClientCell, DateText, PeriodFilter, RouteLabel } from './components/bits';
import { MarginCalculator } from './components/MarginCalculator';
import { useToday, useVehiclesById } from './hooks';
import { csvAmount, formatQuantity, placeName, resolvePeriod, waybillsText, type PeriodChoice, type PeriodPreset } from './lib';
import { m } from './messages';

const t = defineMessages({
  subtitle: {
    en: 'Price a shipment before quoting it, then check what delivered trips really earned.',
    ar: 'سعّر الشحنة قبل تقديم العرض، ثم راجع ما حققته الرحلات المسلّمة فعلاً.',
  },
  tabsLabel: { en: 'Profitability views', ar: 'طرق عرض الربحية' },
  tabCalculator: { en: 'Margin calculator', ar: 'حاسبة الهامش' },
  tabTrips: { en: 'Actual trip margins', ar: 'هوامش الرحلات الفعلية' },
  tabBreakdown: { en: 'Breakdowns', ar: 'التحليلات' },
  periodLabel: { en: 'Delivered in', ar: 'سُلّمت خلال' },
  clientLabel: { en: 'Client', ar: 'العميل' },
  billingLabel: { en: 'Trips', ar: 'الرحلات' },
  billingSpot: { en: 'Charged per waybill', ar: 'بأجور لكل بوليصة' },
  billingContract: { en: 'Under a monthly contract', ar: 'ضمن عقد شهري' },
  billingAll: { en: 'All delivered trips', ar: 'كل الرحلات المسلّمة' },
  thresholdLabel: { en: 'Flag margins under', ar: 'نبّه للهوامش الأقل من' },
  searchPlaceholder: { en: 'Search waybill, client or place', ar: 'ابحث بالبوليصة أو العميل أو الموقع' },
  tripsDelivered: { en: 'Trips delivered', ar: 'الرحلات المسلّمة' },
  distanceTotal: { en: '{km} km carried', ar: 'المسافة المقطوعة {km} كم' },
  revenue: { en: 'Freight revenue, net', ar: 'إيرادات الشحن (الصافي)' },
  costs: { en: 'Trip costs', ar: 'تكاليف الرحلات' },
  costsHint: { en: 'Fuel is {pct} of the costs', ar: 'الوقود {pct} من التكاليف' },
  margin: { en: 'Margin', ar: 'هامش الربح' },
  marginHint: { en: '{pct} of revenue', ar: '{pct} من الإيرادات' },
  flagged: { en: 'Low or negative margins', ar: 'هوامش ضعيفة أو سالبة' },
  flaggedHint: { en: 'Under {pct}% of the freight charge', ar: 'أقل من \u2066{pct}%\u2069 من أجور الشحن' },
  noneFlagged: { en: 'No trip is under {pct}%', ar: 'لا توجد رحلة دون \u2066{pct}%\u2069' },
  tripsCaption: { en: 'Margins of delivered trips', ar: 'هوامش الرحلات المسلّمة' },
  waybill: { en: 'Waybill', ar: 'البوليصة' },
  distance: { en: 'Distance', ar: 'المسافة' },
  revenueColumn: { en: 'Revenue', ar: 'الإيراد' },
  fuelColumn: { en: 'Fuel', ar: 'الوقود' },
  allowanceColumn: { en: 'Allowance', ar: 'بدل السائق' },
  gateColumn: { en: 'Gate fees', ar: 'البوابات' },
  maintenanceColumn: { en: 'Maintenance', ar: 'الصيانة' },
  otherColumn: { en: 'Other', ar: 'أخرى' },
  marginPct: { en: 'Margin %', ar: 'نسبة الهامش' },
  fuelActual: { en: 'Actual: from the fuel logs linked to the trip', ar: 'فعلي: من تعبئات الوقود المرتبطة بالرحلة' },
  fuelEstimated: { en: 'Estimate: distance and average consumption', ar: 'تقديري: المسافة ومتوسط الاستهلاك' },
  fuelActualShort: { en: 'Actual', ar: 'فعلي' },
  fuelEstimateShort: { en: 'Est.', ar: 'تقديري' },
  flagLoss: { en: 'Loss', ar: 'خسارة' },
  flagLow: { en: 'Low margin', ar: 'هامش ضعيف' },
  flagContract: { en: 'Contract', ar: 'عقد' },
  flagOk: { en: 'Healthy', ar: 'جيد' },
  result: { en: 'Result', ar: 'النتيجة' },
  fuelNote: {
    en: 'Fuel marked "Est." is distance divided by the truck’s average consumption; "Actual" comes from fuel logs linked to the trip. Maintenance is distance times the fleet’s maintenance cost per km over the last 90 days.',
    ar: 'الوقود المشار إليه بكلمة «تقديري» هو المسافة مقسومة على متوسط استهلاك الشاحنة، و«فعلي» من تعبئات الوقود المرتبطة بالرحلة. الصيانة هي المسافة مضروبة في تكلفة صيانة الأسطول لكل كيلومتر خلال آخر 90 يوماً.',
  },
  fuelNoteSince: {
    en: 'Fuel marked "Est." is distance divided by the truck’s average consumption; "Actual" comes from fuel logs linked to the trip. Maintenance is distance times the fleet’s maintenance cost per km since {date}, when the job cards on record start.',
    ar: 'الوقود المشار إليه بكلمة «تقديري» هو المسافة مقسومة على متوسط استهلاك الشاحنة، و«فعلي» من تعبئات الوقود المرتبطة بالرحلة. الصيانة هي المسافة مضروبة في تكلفة صيانة الأسطول لكل كيلومتر منذ {date}، تاريخ بدء أوامر الصيانة المسجّلة.',
  },
  contractNote: {
    en: 'Trips under a monthly contract carry no freight of their own, so they show costs only. Their revenue is the contract invoice, counted in the breakdowns by client and by truck.',
    ar: 'الرحلات ضمن عقد شهري لا تحمل أجور شحن خاصة بها، فتظهر تكاليفها فقط. إيرادها هو فاتورة العقد، ويُحتسب في التحليل حسب العميل وحسب الشاحنة.',
  },
  emptyTripsTitle: { en: 'No delivered trips match', ar: 'لا توجد رحلات مسلّمة مطابقة' },
  emptyTripsBody: { en: 'Widen the period or change the client and trip filters.', ar: 'وسّع الفترة أو غيّر عامل تصفية العميل ونوع الرحلات.' },
  chartMarginBy: { en: 'Margin {dimension}', ar: 'هامش الربح {dimension}' },
  chartAria: { en: 'Horizontal bars of margin {dimension}', ar: 'أشرطة أفقية لهامش الربح {dimension}' },
  chartSubtitle: { en: 'Revenue minus trip costs, best first', ar: 'الإيرادات ناقص تكاليف الرحلات، الأفضل أولاً' },
  nameClient: { en: 'Client', ar: 'العميل' },
  nameVehicle: { en: 'Truck', ar: 'الشاحنة' },
  nameCorridor: { en: 'Corridor', ar: 'الممر' },
  nameDriver: { en: 'Driver', ar: 'السائق' },
  trips: { en: 'Trips', ar: 'الرحلات' },
  contractRevenue: { en: 'Contract revenue', ar: 'إيراد العقود' },
  totalCost: { en: 'Total cost', ar: 'إجمالي التكلفة' },
  detailTitle: { en: 'Breakdown in detail', ar: 'التحليل التفصيلي' },
  detailSubtitle: { en: 'Every cost behind the margin for the chosen view.', ar: 'كل بنود التكلفة وراء الهامش في طريقة العرض المختارة.' },
  dimensionLabel: { en: 'Group by', ar: 'التجميع حسب' },
  unattributed: {
    en: 'Contract revenue of {amount} earned in this period is not tied to a {dimension}, so this view leaves it out. It is counted by client and by truck.',
    ar: 'إيرادات عقود بقيمة {amount} مكتسبة في هذه الفترة غير مرتبطة بـ{dimension}، فلا تدخل في هذا العرض. تُحتسب في التحليل حسب العميل وحسب الشاحنة.',
  },
  contractBasis: {
    en: 'Contract revenue is each contract’s monthly rate spread over its days from {from} to {to}, the days whose trips are on record, whether or not the month is invoiced yet. A contract truck therefore earns its share even when the month’s invoice is dated outside the period.',
    ar: 'إيرادات العقود هي القيمة الشهرية لكل عقد موزعة على أيامه من {from} إلى {to}، وهي الأيام التي سُجّلت رحلاتها، سواء صدرت فاتورة الشهر أم لا. لذلك تنال شاحنة العقد حصتها حتى لو كان تاريخ فاتورة الشهر خارج الفترة.',
  },
  olderIncluded: {
    en: 'Also included: {count} delivered before then that were still being invoiced when records began.',
    ar: 'وتشمل الأرقام أيضاً {count} سُلّمت قبل ذلك وكانت قيد الفوترة عند بدء السجلات.',
  },
  dimensionCorridorWord: { en: 'corridor', ar: 'ممر محدد' },
  dimensionDriverWord: { en: 'driver', ar: 'سائق محدد' },
  dimensionVehicleWord: { en: 'truck', ar: 'شاحنة محددة' },
  emptyBreakdownTitle: { en: 'Nothing was delivered in this period', ar: 'لم تُسلَّم أي رحلة في هذه الفترة' },
  emptyBreakdownBody: { en: 'Choose a wider period to see the breakdowns.', ar: 'اختر فترة أوسع لعرض التحليلات.' },
  noTruck: { en: 'No truck', ar: 'بدون شاحنة' },
  csvDelivered: { en: 'Delivered', ar: 'تاريخ التسليم' },
  csvFuelSource: { en: 'Fuel basis', ar: 'أساس الوقود' },
  csvOrigin: { en: 'Origin', ar: 'نقطة التحميل' },
  csvDestination: { en: 'Destination', ar: 'وجهة التسليم' },
  csvDistance: { en: 'Distance (km)', ar: 'المسافة (كم)' },
  csvCode: { en: 'Code', ar: 'الرمز' },
});

type TabId = 'calculator' | 'trips' | 'breakdown';
type BillingFilter = 'spot' | 'contract' | 'all';
const TABS: readonly TabId[] = ['calculator', 'trips', 'breakdown'];
const DIMENSIONS: readonly ProfitabilityDimension[] = ['client', 'vehicle', 'corridor', 'driver'];
const REPORT_PRESETS: readonly PeriodPreset[] = ['last30', 'month', 'last90', 'fy', 'all', 'custom'];
const DIMENSION_NAME = { client: t.nameClient, vehicle: t.nameVehicle, corridor: t.nameCorridor, driver: t.nameDriver } as const;
const DIMENSION_ICON = { client: Building2, vehicle: Truck, corridor: Route, driver: UserRound } as const;
const DEFAULT_THRESHOLD = 20;

interface MarginRow {
  trip: Trip;
  client: Client | undefined;
  margin: TripMargin;
  flag: 'loss' | 'low' | 'contract' | 'ok';
  searchText: string;
}

export default function ProfitabilityPage() {
  const { tr } = useI18n();
  useDocumentTitle(tr(m.profitabilityTitle));
  const [params, patchQuery] = useQueryParams();
  const today = useToday();
  const requested = params.get('tab') as TabId | null;
  const tab: TabId = requested && TABS.includes(requested) ? requested : 'calculator';
  const [period, setPeriod] = useState<PeriodChoice>({ preset: 'last30', from: '', to: '' });

  return (
    <>
      <PageHeader title={tr(m.profitabilityTitle)} subtitle={tr(t.subtitle)} />
      <Tabs
        className="mb-5"
        label={tr(t.tabsLabel)}
        value={tab}
        onChange={(next) => patchQuery({ tab: next === 'calculator' ? '' : next })}
        panelId="profitability-panel"
        tabs={[
          { id: 'calculator', label: tr(t.tabCalculator), icon: Calculator, testId: 'tab-calculator' },
          { id: 'trips', label: tr(t.tabTrips), icon: TableProperties, testId: 'tab-trips' },
          { id: 'breakdown', label: tr(t.tabBreakdown), icon: ChartNoAxesColumn, testId: 'tab-breakdown' },
        ]}
      />
      <div id="profitability-panel" role="tabpanel">
        {tab === 'calculator' ? <MarginCalculator /> : null}
        {tab === 'trips' ? <TripMargins period={period} onPeriod={setPeriod} today={today} /> : null}
        {tab === 'breakdown' ? <Breakdowns period={period} onPeriod={setPeriod} today={today} /> : null}
      </div>
    </>
  );
}

/* ---------------------------- actual trip margins --------------------------- */

function TripMargins({ period, onPeriod, today }: { period: PeriodChoice; onPeriod: (value: PeriodChoice) => void; today: string }) {
  const { tr, L, lang, pct, num, date } = useI18n();
  const navigate = useNavigate();
  const { path } = useWorkspace();
  const data = useLogistics();
  const recordsStart = useRecordsStart('trips');
  const fleetStart = useRecordsStart('fleet');
  const fleetSince = fleetStart && fleetStart > lastDays(90, today).from ? fleetStart : null;
  const [clientId, setClientId] = useState('');
  const [billing, setBilling] = useState<BillingFilter>('spot');
  const [threshold, setThreshold] = useState<number | null>(DEFAULT_THRESHOLD);
  const [query, setQuery] = useState('');
  const limit = threshold ?? 0;
  const range = resolvePeriod(period, today);

  /** Every delivered trip of the period with its margin; one margin context for all of them. */
  const delivered = useMemo(() => {
    const context = createMarginContext(data, today);
    const clients = new Map(data.clients.map((client) => [client.id, client]));
    return data.trips
      .filter((trip) => trip.status === 'delivered' && trip.deliveredAt && inPeriod(toOmanDate(trip.deliveredAt), range))
      .map((trip) => {
        const client = clients.get(trip.clientId);
        return {
          trip,
          client,
          margin: tripMargin(trip, context),
          searchText: [trip.waybillNo, client?.code, client?.name_ar, client?.name_en, placeName(trip.originId, 'ar'), placeName(trip.originId, 'en'), placeName(trip.destinationId, 'ar'), placeName(trip.destinationId, 'en'), trip.cargo.description_ar, trip.cargo.description_en]
            .filter(Boolean)
            .join(' '),
        };
      })
      .sort((a, b) => (b.trip.deliveredAt as string).localeCompare(a.trip.deliveredAt as string));
  }, [data, today, range.from, range.to]);

  const rows = useMemo<MarginRow[]>(
    () =>
      delivered
        .filter((row) => {
          if (clientId && row.trip.clientId !== clientId) return false;
          if (billing === 'spot' && row.margin.underContract) return false;
          if (billing === 'contract' && !row.margin.underContract) return false;
          return !query || matchesSearch(row.searchText, query);
        })
        .map((row) => ({
          ...row,
          flag: row.margin.underContract ? 'contract' : row.margin.margin < 0 ? 'loss' : row.margin.marginPct !== null && row.margin.marginPct < limit ? 'low' : 'ok',
        })),
    [delivered, clientId, billing, query, limit],
  );

  const sum = (pick: (row: MarginRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const totals = {
    distance: sum((row) => row.trip.distanceKm),
    revenue: sum((row) => row.margin.revenue),
    fuel: sum((row) => row.margin.fuel),
    allowance: sum((row) => row.margin.driverAllowance),
    gate: sum((row) => row.margin.gateFees),
    maintenance: sum((row) => row.margin.maintenanceAllocation),
    other: sum((row) => row.margin.otherCosts),
    cost: sum((row) => row.margin.totalCost),
    margin: sum((row) => row.margin.margin),
  };
  const totalPct = totals.revenue > 0 ? (totals.margin / totals.revenue) * 100 : null;
  const flagged = rows.filter((row) => row.flag === 'loss' || row.flag === 'low').length;
  // Older waybills on file from before the records start (still being invoiced then): counted, and said so.
  const older = recordsStart ? rows.filter((row) => row.trip.deliveredAt && toOmanDate(row.trip.deliveredAt) < recordsStart).length : 0;
  const clientOptions = useMemo(() => {
    const ids = new Set(delivered.map((row) => row.trip.clientId));
    return data.clients
      .filter((client) => ids.has(client.id))
      .map((client) => ({ value: client.id, label: lang === 'ar' ? client.name_ar : client.name_en }))
      .sort((a, b) => a.label.localeCompare(b.label, lang));
  }, [delivered, data.clients, lang]);

  const flagBadge = (row: MarginRow) =>
    row.flag === 'loss' ? (
      <Badge tone="bad" icon={TrendingDown} size="sm">
        {tr(t.flagLoss)}
      </Badge>
    ) : row.flag === 'low' ? (
      <Badge tone="warn" icon={TriangleAlert} size="sm">
        {tr(t.flagLow)}
      </Badge>
    ) : row.flag === 'contract' ? (
      <Badge tone="info" icon={FileSignature} size="sm" title={tr(terms.underContract)}>
        {tr(t.flagContract)}
      </Badge>
    ) : (
      <Badge tone="good" icon={CircleCheck} size="sm">
        {tr(t.flagOk)}
      </Badge>
    );

  const cost = (value: Baisa) => <Money value={value} plain />;
  // The answer first (margin and its verdict), then revenue and the cost lines that explain it.
  const columns: Column<MarginRow>[] = [
    {
      key: 'waybill',
      header: tr(t.waybill),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="num font-medium text-accent-ink">{row.trip.waybillNo}</span>
          <DateText value={row.trip.deliveredAt} className="text-xs text-ink-2" />
        </span>
      ),
      sortValue: (row) => row.trip.deliveredAt ?? '',
    },
    {
      key: 'client',
      header: tr(terms.client),
      cell: (row) => (
        <span className="flex max-w-48 min-w-0 flex-col 2xl:max-w-72">
          <span className="truncate" title={row.client ? L(row.client) : undefined}>
            {row.client ? L(row.client) : '—'}
          </span>
          {/* The route may run onto a second line: two port names cut to "Sohar Po… → Khatmat…" say nothing. */}
          <span className="text-xs text-ink-2">
            <RouteLabel originId={row.trip.originId} destinationId={row.trip.destinationId} wrap />
            <span className="ms-2 whitespace-nowrap">
              <span className="num">{formatQuantity(row.trip.distanceKm, 0)}</span> {tr(terms.km)}
            </span>
          </span>
        </span>
      ),
      sortValue: (row) => (row.client ? L(row.client) : ''),
    },
    {
      key: 'margin',
      header: tr(terms.margin),
      align: 'end',
      cell: (row) => (
        <span className="inline-flex flex-col items-end rtl:items-start">
          <Money value={row.margin.margin} plain strong />
          <span className="num text-xs text-ink-2">{row.margin.marginPct === null ? '—' : pct(row.margin.marginPct)}</span>
        </span>
      ),
      sortValue: (row) => row.margin.margin,
      footer: (
        <span className="inline-flex flex-col items-end rtl:items-start">
          <Money value={totals.margin} plain />
          <span className="num text-xs font-normal text-ink-2">{totalPct === null ? '—' : pct(totalPct)}</span>
        </span>
      ),
    },
    { key: 'flag', header: tr(t.result), cell: flagBadge, sortValue: (row) => (row.margin.marginPct === null ? null : row.margin.marginPct) },
    { key: 'revenue', header: tr(t.revenueColumn), align: 'end', cell: (row) => cost(row.margin.revenue), sortValue: (row) => row.margin.revenue, footer: cost(totals.revenue) },
    {
      key: 'fuel',
      header: tr(t.fuelColumn),
      align: 'end',
      cell: (row) => (
        <span className="inline-flex flex-col items-end rtl:items-start" title={tr(row.margin.fuelSource === 'actual' ? t.fuelActual : t.fuelEstimated)}>
          {cost(row.margin.fuel)}
          <span className="text-[11px] text-ink-2">{tr(row.margin.fuelSource === 'actual' ? t.fuelActualShort : t.fuelEstimateShort)}</span>
        </span>
      ),
      sortValue: (row) => row.margin.fuel,
      footer: cost(totals.fuel),
    },
    { key: 'allowance', header: tr(t.allowanceColumn), align: 'end', cell: (row) => cost(row.margin.driverAllowance), sortValue: (row) => row.margin.driverAllowance, footer: cost(totals.allowance) },
    { key: 'gate', header: tr(t.gateColumn), align: 'end', cell: (row) => cost(row.margin.gateFees), sortValue: (row) => row.margin.gateFees, footer: cost(totals.gate) },
    { key: 'maintenance', header: tr(t.maintenanceColumn), align: 'end', cell: (row) => cost(row.margin.maintenanceAllocation), sortValue: (row) => row.margin.maintenanceAllocation, footer: cost(totals.maintenance) },
    { key: 'other', header: tr(t.otherColumn), align: 'end', cell: (row) => cost(row.margin.otherCosts), sortValue: (row) => row.margin.otherCosts, footer: cost(totals.other) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-3">
        {/* Not a Field: the filter holds up to three controls (preset and two dates), each with its own name. */}
        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto">
          <span className="text-sm font-medium text-ink">{tr(t.periodLabel)}</span>
          <PeriodFilter value={period} onChange={onPeriod} presets={REPORT_PRESETS} today={today} />
        </div>
        <Field label={tr(t.clientLabel)} className="w-full sm:w-56">
          <Select value={clientId} onChange={setClientId} options={[{ value: '', label: tr(m.allClients) }, ...clientOptions]} name="client" />
        </Field>
        <Field label={tr(t.billingLabel)} className="w-full sm:w-56">
          <Select
            value={billing}
            onChange={(value) => setBilling(value as BillingFilter)}
            name="billing"
            options={[
              { value: 'spot', label: tr(t.billingSpot) },
              { value: 'contract', label: tr(t.billingContract) },
              { value: 'all', label: tr(t.billingAll) },
            ]}
          />
        </Field>
        <Field label={tr(t.thresholdLabel)} className="w-[calc(50%-0.375rem)] sm:w-40">
          <NumberInput value={threshold} onChange={setThreshold} min={0} max={100} step={5} decimals={1} suffix="%" name="threshold" />
        </Field>
      </div>

      <RecordsNotice kind="trips" period={range} recordsStart={recordsStart}>
        {older > 0 ? tr(t.olderIncluded, { count: waybillsText(older, lang) }) : null}
      </RecordsNotice>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <StatTile label={tr(t.tripsDelivered)} value={rows.length} icon={Truck} hint={tr(t.distanceTotal, { km: num(totals.distance) })} />
        <StatTile label={tr(t.revenue)} value={<Money value={totals.revenue} />} icon={Wallet} />
        <StatTile
          label={tr(t.costs)}
          value={<Money value={totals.cost} />}
          icon={Fuel}
          hint={totals.cost > 0 ? tr(t.costsHint, { pct: ltr(pct((totals.fuel / totals.cost) * 100, 0)) }) : undefined}
        />
        <StatTile
          label={tr(t.margin)}
          value={<Money value={totals.margin} />}
          tone={totals.margin < 0 ? 'bad' : 'good'}
          hint={totalPct !== null ? tr(t.marginHint, { pct: ltr(pct(totalPct)) }) : undefined}
        />
        <StatTile
          className="col-span-2 xl:col-span-1"
          label={tr(t.flagged)}
          value={flagged}
          tone={flagged > 0 ? 'warn' : 'good'}
          hint={tr(flagged > 0 ? t.flaggedHint : t.noneFlagged, { pct: formatQuantity(limit, 1) })}
        />
      </div>

      {billing !== 'spot' ? <Alert tone="info">{tr(t.contractNote)}</Alert> : null}

      <DataTable
        caption={tr(t.tripsCaption)}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.trip.id}
        onRowClick={(row) => navigate(path(`trips/${row.trip.id}`))}
        rowClassName={(row) => (row.flag === 'loss' ? 'bg-bad-soft/40' : row.flag === 'low' ? 'bg-warn-soft/40' : undefined)}
        initialSort={{ key: 'waybill', dir: 'desc' }}
        dense
        toolbar={<SearchInput value={query} onChange={setQuery} placeholder={tr(t.searchPlaceholder)} aria-label={tr(t.searchPlaceholder)} className="w-full sm:w-72" />}
        csv={{
          filename: `trip-margins-${today}.csv`,
          headers: [
            tr(terms.waybillNo),
            tr(t.csvDelivered),
            tr(terms.client),
            tr(t.csvOrigin),
            tr(t.csvDestination),
            tr(t.csvDistance),
            tr(t.revenueColumn),
            tr(t.fuelColumn),
            tr(t.csvFuelSource),
            tr(t.allowanceColumn),
            tr(t.gateColumn),
            tr(t.maintenanceColumn),
            tr(t.otherColumn),
            tr(t.totalCost),
            tr(terms.margin),
            tr(t.marginPct),
            tr(t.result),
          ],
          row: (row) => [
            row.trip.waybillNo,
            row.trip.deliveredAt ? toOmanDate(row.trip.deliveredAt) : '',
            row.client ? L(row.client) : '',
            placeName(row.trip.originId, lang),
            placeName(row.trip.destinationId, lang),
            row.trip.distanceKm,
            csvAmount(row.margin.revenue),
            csvAmount(row.margin.fuel),
            tr(row.margin.fuelSource === 'actual' ? t.fuelActualShort : t.fuelEstimateShort),
            csvAmount(row.margin.driverAllowance),
            csvAmount(row.margin.gateFees),
            csvAmount(row.margin.maintenanceAllocation),
            csvAmount(row.margin.otherCosts),
            csvAmount(row.margin.totalCost),
            csvAmount(row.margin.margin),
            row.margin.marginPct === null ? '' : row.margin.marginPct.toFixed(1),
            tr(row.flag === 'loss' ? t.flagLoss : row.flag === 'low' ? t.flagLow : row.flag === 'contract' ? t.flagContract : t.flagOk),
          ],
        }}
        empty={<EmptyState icon={Truck} title={tr(t.emptyTripsTitle)} description={tr(t.emptyTripsBody)} />}
      />
      <p className="max-w-4xl text-[13px] text-ink-2">{fleetSince ? tr(t.fuelNoteSince, { date: date(fleetSince, 'medium') }) : tr(t.fuelNote)}</p>
    </div>
  );
}

/* --------------------------------- breakdowns ------------------------------- */

function Breakdowns({ period, onPeriod, today }: { period: PeriodChoice; onPeriod: (value: PeriodChoice) => void; today: string }) {
  const { tr, L, lang, money, pct, date } = useI18n();
  const vehicles = useVehiclesById();
  const [dimension, setDimension] = useState<ProfitabilityDimension>('client');
  const range = resolvePeriod(period, today);
  const recordsStart = useRecordsStart('trips');
  const reports = useLogisticsQuery(
    (data) => Object.fromEntries(DIMENSIONS.map((item) => [item, profitabilityBy(data, item, range, today)])) as Record<ProfitabilityDimension, Profitability>,
    [range.from, range.to, today],
  );

  /** Display name of a row: trucks by fleet number and plate, corridors by their two short place names, the rest by name. */
  const rowName = (kind: ProfitabilityDimension, row: ProfitabilityRow): string => {
    if (kind === 'vehicle') {
      const vehicle = vehicles.get(row.key);
      return vehicle ? `${vehicle.code} (${lang === 'ar' ? vehicle.plate_ar : vehicle.plate_en})` : tr(t.noTruck);
    }
    if (kind === 'corridor') {
      const [a, b] = row.key.split('~');
      if (a && b) return `${placeName(a, lang, true)} – ${placeName(b, lang, true)}`;
    }
    return L(row);
  };

  const series: ChartSeries[] = [{ id: 'margin', label: tr(terms.margin) }];
  const report = reports[dimension];
  const hasContractColumn = dimension === 'client' || dimension === 'vehicle';
  const empty = reports.client.rows.length === 0;
  const figure = (value: Baisa) => <Money value={value} plain />;

  // Summary first (what was earned), then the cost lines behind it; on a narrow screen the cost detail scrolls sideways.
  const columns: Column<ProfitabilityRow>[] = [
    {
      key: 'name',
      header: tr(DIMENSION_NAME[dimension]),
      cell: (row) => <ClientCell name={rowName(dimension, row)} code={dimension === 'vehicle' ? L(row) : row.code} className="max-w-52 2xl:max-w-72" />,
      sortValue: (row) => rowName(dimension, row),
    },
    { key: 'trips', header: tr(t.trips), align: 'end', cell: (row) => <span className="num">{row.trips}</span>, sortValue: (row) => row.trips, footer: <span className="num">{report.totals.trips}</span> },
    { key: 'revenue', header: tr(t.revenueColumn), align: 'end', cell: (row) => figure(row.revenue), sortValue: (row) => row.revenue, footer: figure(report.totals.revenue) },
    ...(hasContractColumn
      ? ([
          {
            key: 'contract',
            header: tr(t.contractRevenue),
            align: 'end',
            cell: (row) => (row.contractRevenue ? figure(row.contractRevenue) : <span className="text-ink-3">—</span>),
            sortValue: (row) => row.contractRevenue,
            footer: figure(report.totals.contractRevenue),
          },
        ] satisfies Column<ProfitabilityRow>[])
      : []),
    { key: 'cost', header: tr(t.totalCost), align: 'end', cell: (row) => figure(row.totalCost), sortValue: (row) => row.totalCost, footer: figure(report.totals.totalCost) },
    { key: 'margin', header: tr(terms.margin), align: 'end', cell: (row) => <Money value={row.margin} plain strong />, sortValue: (row) => row.margin, footer: figure(report.totals.margin) },
    {
      key: 'pct',
      header: tr(t.marginPct),
      align: 'end',
      cell: (row) => (row.marginPct === null ? <span className="text-ink-3">—</span> : <span className="num">{pct(row.marginPct)}</span>),
      sortValue: (row) => row.marginPct,
      footer: report.totals.marginPct === null ? '—' : <span className="num">{pct(report.totals.marginPct)}</span>,
    },
    { key: 'fuel', header: tr(t.fuelColumn), align: 'end', cell: (row) => figure(row.fuel), sortValue: (row) => row.fuel, footer: figure(report.totals.fuel) },
    { key: 'allowance', header: tr(t.allowanceColumn), align: 'end', cell: (row) => figure(row.driverAllowance), sortValue: (row) => row.driverAllowance, footer: figure(report.totals.driverAllowance) },
    { key: 'gate', header: tr(t.gateColumn), align: 'end', cell: (row) => figure(row.gateFees), sortValue: (row) => row.gateFees, footer: figure(report.totals.gateFees) },
    { key: 'maintenance', header: tr(t.maintenanceColumn), align: 'end', cell: (row) => figure(row.maintenanceAllocation), sortValue: (row) => row.maintenanceAllocation, footer: figure(report.totals.maintenanceAllocation) },
    { key: 'other', header: tr(t.otherColumn), align: 'end', cell: (row) => figure(row.otherCosts), sortValue: (row) => row.otherCosts, footer: figure(report.totals.otherCosts) },
    {
      key: 'distance',
      header: tr(t.distance),
      align: 'end',
      cell: (row) => <span className="num">{formatQuantity(row.distanceKm, 0)}</span>,
      sortValue: (row) => row.distanceKm,
      footer: <span className="num">{formatQuantity(report.totals.distanceKm, 0)}</span>,
    },
  ];

  const unattributedWord = dimension === 'corridor' ? t.dimensionCorridorWord : dimension === 'driver' ? t.dimensionDriverWord : t.dimensionVehicleWord;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface p-3">
        {/* Not a Field: the filter holds up to three controls (preset and two dates), each with its own name. */}
        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:w-auto">
          <span className="text-sm font-medium text-ink">{tr(t.periodLabel)}</span>
          <PeriodFilter value={period} onChange={onPeriod} presets={REPORT_PRESETS} today={today} />
        </div>
      </div>

      <RecordsNotice kind="trips" period={range} recordsStart={recordsStart} />

      {empty ? (
        <Panel>
          <EmptyState icon={ChartNoAxesColumn} title={tr(t.emptyBreakdownTitle)} description={tr(t.emptyBreakdownBody)} />
        </Panel>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            {DIMENSIONS.map((kind) => {
              const current = reports[kind];
              const chartData: ChartDatum[] = current.rows.map((row) => ({ key: row.key, label: rowName(kind, row), values: { margin: row.margin } }));
              const title = tr(t.chartMarginBy, { dimension: tr(profitabilityDimension[kind]).toLocaleLowerCase(lang) });
              return (
                <ChartCard
                  key={kind}
                  title={title}
                  subtitle={tr(t.chartSubtitle)}
                  table={{
                    headers: [tr(DIMENSION_NAME[kind]), tr(t.trips), tr(t.revenueColumn), ...(kind === 'client' || kind === 'vehicle' ? [tr(t.contractRevenue)] : []), tr(t.totalCost), tr(terms.margin), tr(t.marginPct)],
                    rows: current.rows.map((row) => [
                      rowName(kind, row),
                      row.trips,
                      money(row.revenue),
                      ...(kind === 'client' || kind === 'vehicle' ? [money(row.contractRevenue)] : []),
                      money(row.totalCost),
                      money(row.margin),
                      row.marginPct === null ? '—' : pct(row.marginPct),
                    ]),
                  }}
                >
                  <BarChart
                    data={chartData}
                    series={series}
                    orientation="horizontal"
                    maxBars={10}
                    valueFormat={formatAxisOMR}
                    tooltipFormat={money}
                    ariaLabel={tr(t.chartAria, { dimension: tr(profitabilityDimension[kind]).toLocaleLowerCase(lang) })}
                    legend={false}
                  />
                </ChartCard>
              );
            })}
          </div>

          <Panel
            title={tr(t.detailTitle)}
            subtitle={tr(t.detailSubtitle)}
            padding="none"
            actions={
              <SegmentedControl
                label={tr(t.dimensionLabel)}
                size="sm"
                value={dimension}
                onChange={setDimension}
                options={DIMENSIONS.map((kind) => ({ value: kind, label: tr(DIMENSION_NAME[kind]), icon: DIMENSION_ICON[kind], testId: `dimension-${kind}` }))}
              />
            }
          >
            {report.unattributedContractRevenue > 0 ? (
              <div className="border-b border-line p-3">
                <Alert tone="info">{tr(t.unattributed, { amount: money(report.unattributedContractRevenue), dimension: tr(unattributedWord) })}</Alert>
              </div>
            ) : null}
            <DataTable
              key={dimension}
              bare
              caption={`${tr(t.detailTitle)} ${tr(profitabilityDimension[dimension])}`}
              columns={columns}
              rows={report.rows}
              rowKey={(row) => row.key}
              pageSize={0}
              dense
              csv={{
                filename: `profitability-${dimension}-${today}.csv`,
                headers: [
                  tr(DIMENSION_NAME[dimension]),
                  tr(t.csvCode),
                  tr(t.trips),
                  tr(t.csvDistance),
                  tr(t.revenueColumn),
                  tr(t.contractRevenue),
                  tr(t.fuelColumn),
                  tr(t.allowanceColumn),
                  tr(t.gateColumn),
                  tr(t.maintenanceColumn),
                  tr(t.otherColumn),
                  tr(t.totalCost),
                  tr(terms.margin),
                  tr(t.marginPct),
                ],
                row: (row) => [
                  rowName(dimension, row),
                  row.code,
                  row.trips,
                  row.distanceKm,
                  csvAmount(row.revenue),
                  csvAmount(row.contractRevenue),
                  csvAmount(row.fuel),
                  csvAmount(row.driverAllowance),
                  csvAmount(row.gateFees),
                  csvAmount(row.maintenanceAllocation),
                  csvAmount(row.otherCosts),
                  csvAmount(row.totalCost),
                  csvAmount(row.margin),
                  row.marginPct === null ? '' : row.marginPct.toFixed(1),
                ],
              }}
            />
            {report.contractWindow ? (
              <p className="border-t border-line px-4 py-3 text-[13px] text-ink-2" data-testid="contract-basis">
                {tr(t.contractBasis, { from: date(report.contractWindow.from, 'medium'), to: date(report.contractWindow.to, 'medium') })}
              </p>
            ) : null}
          </Panel>
        </>
      )}
    </div>
  );
}
