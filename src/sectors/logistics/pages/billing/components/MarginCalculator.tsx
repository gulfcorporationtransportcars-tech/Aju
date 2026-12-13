/**
 * The what-if margin calculator: choose a route, a truck and a proposed
 * freight charge and see the fuel estimate, the maintenance allocation, the
 * total cost, the margin and the break-even charge. Everything is computed by
 * the data layer's `estimateTripMargin`, the same rules as the margins of
 * real trips, and updates as the user types. Nothing is saved.
 */
import { useMemo, useState } from 'react';
import { CircleCheck, RotateCcw, Target, TrendingDown, TriangleAlert } from 'lucide-react';
import { ShareBar } from '@/core/charts';
import { defineMessages, ltr, useI18n } from '@/core/i18n';
import { computeTotals, roundBaisa } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import { Alert, Badge, Button, Combobox, Field, Money, MoneyInput, NumberInput, Panel, Select } from '@/core/ui';
import {
  lastDays,
  createMarginContext,
  defaultDriverAllowance,
  defaultGateFees,
  estimateTripMargin,
  LOCATIONS,
  locationKind,
  routeBetween,
  terms,
  useLogistics,
  vehicleType,
} from '@/sectors/logistics/data';
import { formatRate, useRecordsStart } from '@/sectors/logistics/shared';
import { formatQuantity } from '../lib';
import { AmountRows } from './bits';

const t = defineMessages({
  title: { en: 'Margin calculator', ar: 'حاسبة هامش الربح' },
  subtitle: {
    en: 'Price a shipment before you quote it. Nothing here is saved.',
    ar: 'سعّر الشحنة قبل تقديم العرض. لا يُحفظ شيء من هذه الحسابات.',
  },
  reset: { en: 'Start over', ar: 'البدء من جديد' },
  routeHeading: { en: 'Route and vehicle', ar: 'المسار والمركبة' },
  moneyHeading: { en: 'Charge and trip costs', ar: 'الأجور وتكاليف الرحلة' },
  choosePlace: { en: 'Choose a place', ar: 'اختر موقعاً' },
  sameRoute: { en: 'Choose a destination different from the origin.', ar: 'اختر وجهة مختلفة عن نقطة التحميل.' },
  distanceHintRoute: { en: 'Route table: {km} km, about {time} of driving loaded.', ar: 'جدول المسارات: {km} كم، نحو {time} قيادة بالحمولة.' },
  distanceHintManual: { en: 'This route is not in the table. Enter the road distance.', ar: 'هذا المسار غير موجود في الجدول. أدخل مسافة الطريق.' },
  distanceHintEdited: { en: 'Edited. The route table says {km} km.', ar: 'معدّلة. جدول المسارات يذكر {km} كم.' },
  distanceRequired: { en: 'Enter the distance in km (above zero).', ar: 'أدخل المسافة بالكيلومتر (أكبر من صفر).' },
  useRouteDistance: { en: 'Use {km} km', ar: 'استخدم {km} كم' },
  truckLabel: { en: 'Truck', ar: 'الشاحنة' },
  fleetAverage: { en: 'Any truck (fleet average)', ar: 'أي شاحنة (متوسط الأسطول)' },
  truckHintOwn: { en: 'Its own fills: {kmpl} km/L at {price} per litre, net of VAT.', ar: 'حسب تعبئاتها: {kmpl} كم/لتر بسعر {price} للتر، غير شامل الضريبة.' },
  truckHintFleet: { en: 'Fleet average: {kmpl} km/L at {price} per litre, net of VAT.', ar: 'متوسط الأسطول: {kmpl} كم/لتر بسعر {price} للتر، غير شامل الضريبة.' },
  truckHintNoHistory: { en: 'No fuel history for this truck yet, so the fleet average is used: {kmpl} km/L at {price} per litre.', ar: 'لا يوجد سجل وقود لهذه الشاحنة بعد، فيُستخدم متوسط الأسطول: {kmpl} كم/لتر بسعر {price} للتر.' },
  driverLabel: { en: 'Driver', ar: 'السائق' },
  noDriver: { en: 'Not chosen yet', ar: 'لم يُحدَّد بعد' },
  driverHint: { en: 'Fills in the trip allowance from the driver’s rule.', ar: 'يملأ بدل الرحلة حسب قاعدة السائق.' },
  weightLabel: { en: 'Cargo weight', ar: 'وزن البضاعة' },
  weightHint: { en: 'Optional. Used for the charge per tonne.', ar: 'اختياري. يُستخدم لحساب الأجور لكل طن.' },
  overweight: { en: 'Heavier than this truck’s rated load of {capacity} t.', ar: 'أثقل من الحمولة المقررة لهذه الشاحنة وهي {capacity} طن.' },
  freightLabel: { en: 'Proposed freight charge', ar: 'أجور الشحن المقترحة' },
  freightHint: { en: 'Net of VAT. The client pays {total} with VAT at {rate}%.', ar: 'غير شاملة الضريبة. يدفع العميل {total} مع ضريبة بنسبة \u2066{rate}%\u2069.' },
  freightHintPlain: { en: 'Net of VAT.', ar: 'غير شاملة الضريبة.' },
  allowanceHintRule: { en: 'The driver’s rule gives {amount} for this distance.', ar: 'قاعدة السائق تعطي {amount} لهذه المسافة.' },
  allowanceHintNone: { en: 'Choose a driver to fill it in, or type the amount.', ar: 'اختر سائقاً ليُملأ تلقائياً أو اكتب المبلغ.' },
  gateHint: { en: 'Usual fees on this route: {amount}', ar: 'الرسوم المعتادة لهذا المسار: {amount}' },
  amountInvalid: { en: 'Enter an amount, or 0.', ar: 'أدخل مبلغاً أو صفراً.' },
  targetLabel: { en: 'Target margin', ar: 'هامش الربح المستهدف' },
  targetResult: { en: 'Charge {amount} for a {pct}% margin', ar: 'اطلب {amount} لتحقيق هامش \u2066{pct}%\u2069' },
  useCharge: { en: 'Use this charge', ar: 'استخدم هذه الأجور' },
  resultTitle: { en: 'Result', ar: 'النتيجة' },
  needRoute: { en: 'Choose the route and enter the distance to see the costs.', ar: 'اختر المسار وأدخل المسافة لعرض التكاليف.' },
  marginOf: { en: 'Margin on this shipment', ar: 'هامش هذه الشحنة' },
  marginPctOfCharge: { en: '{pct} of the freight charge', ar: '{pct} من أجور الشحن' },
  noCharge: { en: 'Enter a freight charge to see the margin. The break-even charge is below.', ar: 'أدخل أجور الشحن لعرض الهامش. أجور نقطة التعادل أدناه.' },
  verdictLoss: { en: 'Loss', ar: 'خسارة' },
  verdictThin: { en: 'Thin margin', ar: 'هامش ضعيف' },
  verdictHealthy: { en: 'Healthy margin', ar: 'هامش جيد' },
  fuelEstimate: { en: 'Fuel estimate', ar: 'تقدير الوقود' },
  fuelNote: { en: 'About {litres} L at {price} per litre ({kmpl} km/L)', ar: 'نحو {litres} لتر بسعر {price} للتر ({kmpl} كم/لتر)' },
  maintenanceNote: { en: '{km} km at about {rate} per km, fleet average of the last 90 days', ar: '{km} كم بمعدل {rate} تقريباً للكيلومتر، متوسط الأسطول لآخر 90 يوماً' },
  maintenanceNoteSince: {
    en: '{km} km at about {rate} per km, fleet average since {date} (the job cards on record)',
    ar: '{km} كم بمعدل {rate} تقريباً للكيلومتر، متوسط الأسطول منذ {date} (أوامر الصيانة المسجّلة)',
  },
  breakEvenNote: { en: 'Below this charge the trip loses money.', ar: 'دون هذه الأجور تخسر الرحلة.' },
  perUnit: { en: 'Per km and per tonne', ar: 'لكل كيلومتر ولكل طن' },
  costPerKm: { en: 'Cost per km', ar: 'التكلفة لكل كم' },
  chargePerKm: { en: 'Charge per km', ar: 'الأجور لكل كم' },
  chargePerTonne: { en: 'Charge per tonne', ar: 'الأجور لكل طن' },
  costMix: { en: 'Where the cost goes (OMR)', ar: 'توزيع التكلفة (ر.ع.)' },
  costMixAria: { en: 'Share of each cost in the total trip cost', ar: 'حصة كل بند من إجمالي تكلفة الرحلة' },
  mixAllowance: { en: 'Allowance', ar: 'البدل' },
  mixGate: { en: 'Gate fees', ar: 'البوابات' },
  mixMaintenance: { en: 'Maintenance', ar: 'الصيانة' },
  mixOther: { en: 'Other', ar: 'أخرى' },
  liveSummary: { en: 'Total cost {cost}, margin {margin}, {pct} of the freight charge.', ar: 'إجمالي التكلفة {cost}، هامش الربح {margin}، أي {pct} من أجور الشحن.' },
  liveSummaryNoCharge: { en: 'Total cost and break-even charge {cost}.', ar: 'إجمالي التكلفة وأجور نقطة التعادل {cost}' },
});

const THIN_MARGIN_PCT = 15;
const DEFAULT_ORIGIN = 'muscat';
const DEFAULT_DESTINATION = 'sur';
const DEFAULT_TARGET_PCT = 25;

export function MarginCalculator() {
  const { tr, L, lang, money, amount, num, pct, duration, date } = useI18n();
  const vat = useVat();
  // The maintenance rate looks back 90 days; when the records are younger it says since when it counts.
  const fleetStart = useRecordsStart('fleet');
  const rateSince = fleetStart && fleetStart > lastDays(90).from ? fleetStart : null;
  const data = useLogistics();
  const context = useMemo(() => createMarginContext(data), [data]);
  const trucks = useMemo(() => data.vehicles.filter((vehicle) => vehicle.kind === 'truck'), [data.vehicles]);

  const [originId, setOriginId] = useState<string | null>(DEFAULT_ORIGIN);
  const [destinationId, setDestinationId] = useState<string | null>(DEFAULT_DESTINATION);
  const [distanceKm, setDistanceKm] = useState<number | null>(() => routeBetween(DEFAULT_ORIGIN, DEFAULT_DESTINATION)?.km ?? null);
  const [truckId, setTruckId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [weightTons, setWeightTons] = useState<number | null>(null);
  const [freight, setFreight] = useState<Baisa | null>(null);
  const [allowance, setAllowance] = useState<Baisa | null>(0);
  const [gateFees, setGateFees] = useState<Baisa | null>(() => defaultGateFees(DEFAULT_ORIGIN, DEFAULT_DESTINATION));
  const [otherCosts, setOtherCosts] = useState<Baisa | null>(0);
  const [targetPct, setTargetPct] = useState<number | null>(DEFAULT_TARGET_PCT);

  const route = originId && destinationId && originId !== destinationId ? routeBetween(originId, destinationId) : null;
  const sameRoute = Boolean(originId && destinationId && originId === destinationId);
  const driver = data.drivers.find((item) => item.id === driverId);
  const truck = trucks.find((item) => item.id === truckId);

  /** A new route resets what depends on it: distance, usual gate fees and the driver's allowance. */
  const changeRoute = (nextOrigin: string | null, nextDestination: string | null) => {
    setOriginId(nextOrigin);
    setDestinationId(nextDestination);
    const next = nextOrigin && nextDestination && nextOrigin !== nextDestination ? routeBetween(nextOrigin, nextDestination) : null;
    setDistanceKm(next?.km ?? null);
    setGateFees(nextOrigin && nextDestination ? defaultGateFees(nextOrigin, nextDestination) : 0);
    if (driver && next) setAllowance(defaultDriverAllowance(driver, next.km));
  };

  const changeDistance = (km: number | null) => {
    setDistanceKm(km);
    if (driver && km && km > 0) setAllowance(defaultDriverAllowance(driver, km));
  };

  const changeDriver = (id: string) => {
    setDriverId(id);
    const next = data.drivers.find((item) => item.id === id);
    if (next && distanceKm && distanceKm > 0) setAllowance(defaultDriverAllowance(next, distanceKm));
  };

  const reset = () => {
    setOriginId(DEFAULT_ORIGIN);
    setDestinationId(DEFAULT_DESTINATION);
    setDistanceKm(routeBetween(DEFAULT_ORIGIN, DEFAULT_DESTINATION)?.km ?? null);
    setTruckId('');
    setDriverId('');
    setWeightTons(null);
    setFreight(null);
    setAllowance(0);
    setGateFees(defaultGateFees(DEFAULT_ORIGIN, DEFAULT_DESTINATION));
    setOtherCosts(0);
    setTargetPct(DEFAULT_TARGET_PCT);
  };

  const ready = Boolean(originId && destinationId && !sameRoute && distanceKm && distanceKm > 0);
  const estimate = useMemo(
    () =>
      ready && originId && destinationId
        ? estimateTripMargin(
            data,
            {
              originId,
              destinationId,
              distanceKm,
              truckId: truckId || null,
              driverId: driverId || null,
              freightCharge: freight ?? 0,
              driverAllowance: allowance ?? 0,
              gateFees: gateFees ?? 0,
              otherCosts: otherCosts ?? 0,
            },
            context,
          )
        : null,
    [ready, data, context, originId, destinationId, distanceKm, truckId, driverId, freight, allowance, gateFees, otherCosts],
  );

  const placeOptions = useMemo(
    () => LOCATIONS.map((location) => ({ value: location.id, label: lang === 'ar' ? location.name_ar : location.name_en, hint: tr(locationKind[location.kind]) })),
    [lang, tr],
  );

  /**
   * A rate in baisa (per litre, per km) with four decimals: rounded to three, "78.6 L at OMR 0.250" would not
   * multiply back to the fuel estimate beside it.
   */
  const rate = (baisa: number) => formatRate(baisa, lang);
  const truckFuel = truckId ? context.truckFuel.get(truckId) : undefined;
  const truckHint = !truckId
    ? tr(t.truckHintFleet, { kmpl: num(context.fleetKmPerLitre, 2), price: rate(context.fleetCostPerLitre) })
    : truckFuel?.kmPerLitre
      ? tr(t.truckHintOwn, { kmpl: num(truckFuel.kmPerLitre, 2), price: rate(truckFuel.costPerLitre ?? context.fleetCostPerLitre) })
      : tr(t.truckHintNoHistory, { kmpl: num(context.fleetKmPerLitre, 2), price: rate(context.fleetCostPerLitre) });

  const freightTotals = computeTotals([{ amount: freight ?? 0 }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct });
  const hasCharge = freight !== null && freight > 0;
  const ruleAllowance = driver && distanceKm && distanceKm > 0 ? defaultDriverAllowance(driver, distanceKm) : null;
  const usualGateFees = originId && destinationId ? defaultGateFees(originId, destinationId) : 0;
  const targetCharge =
    estimate && targetPct !== null && targetPct >= 0 && targetPct < 100 ? roundBaisa(estimate.totalCost / (1 - targetPct / 100)) : null;

  const verdict =
    !estimate || !hasCharge || estimate.marginPct === null
      ? null
      : estimate.margin < 0
        ? ({ tone: 'bad', icon: TrendingDown, label: t.verdictLoss } as const)
        : estimate.marginPct < THIN_MARGIN_PCT
          ? ({ tone: 'warn', icon: TriangleAlert, label: t.verdictThin } as const)
          : ({ tone: 'good', icon: CircleCheck, label: t.verdictHealthy } as const);

  const moneyField = (value: Baisa | null) => (value === null ? tr(t.amountInvalid) : undefined);

  return (
    <Panel
      title={tr(t.title)}
      subtitle={tr(t.subtitle)}
      actions={
        <Button size="sm" icon={RotateCcw} onClick={reset}>
          {tr(t.reset)}
        </Button>
      }
    >
      <div className="grid items-start gap-6 lg:grid-cols-5">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-3">
          <fieldset className="flex min-w-0 flex-col gap-4">
            <legend className="mb-3 text-sm font-semibold text-ink">{tr(t.routeHeading)}</legend>
            <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field label={tr(terms.origin)} required>
                <Combobox value={originId} onChange={(value) => changeRoute(value, destinationId)} options={placeOptions} placeholder={tr(t.choosePlace)} />
              </Field>
              <Field label={tr(terms.destination)} required error={sameRoute ? tr(t.sameRoute) : undefined}>
                <Combobox value={destinationId} onChange={(value) => changeRoute(originId, value)} options={placeOptions} placeholder={tr(t.choosePlace)} />
              </Field>
              <Field
                label={tr(terms.distance)}
                required
                error={!sameRoute && originId && destinationId && !(distanceKm && distanceKm > 0) ? (route ? tr(t.distanceRequired) : tr(t.distanceHintManual)) : undefined}
                hint={
                  route ? (
                    distanceKm === route.km ? (
                      tr(t.distanceHintRoute, { km: formatQuantity(route.km), time: duration(Math.round(route.hours * 60)) })
                    ) : (
                      <>
                        {tr(t.distanceHintEdited, { km: formatQuantity(route.km) })}{' '}
                        <button type="button" className="rounded-sm font-medium text-accent-ink underline underline-offset-2" onClick={() => changeDistance(route.km)}>
                          {tr(t.useRouteDistance, { km: formatQuantity(route.km) })}
                        </button>
                      </>
                    )
                  ) : originId && destinationId && !sameRoute ? (
                    tr(t.distanceHintManual)
                  ) : undefined
                }
              >
                <NumberInput value={distanceKm} onChange={changeDistance} min={0} max={5000} step={1} decimals={1} suffix={tr(terms.km)} name="distanceKm" />
              </Field>
              <Field label={tr(t.weightLabel)} hint={tr(t.weightHint)} error={truck && weightTons && weightTons > truck.capacityTons ? tr(t.overweight, { capacity: formatQuantity(truck.capacityTons) }) : undefined}>
                <NumberInput value={weightTons} onChange={setWeightTons} min={0} max={200} step={0.5} decimals={2} suffix={tr(terms.tonnes)} name="weightTons" />
              </Field>
              <Field label={tr(t.truckLabel)} hint={truckHint} className="sm:col-span-2">
                <Select
                  value={truckId}
                  onChange={setTruckId}
                  name="truck"
                  options={[
                    { value: '', label: tr(t.fleetAverage) },
                    ...trucks.map((vehicle) => ({
                      value: vehicle.id,
                      label: `${vehicle.code}  ${lang === 'ar' ? vehicle.plate_ar : vehicle.plate_en}  ${L(vehicle)} (${tr(vehicleType[vehicle.type])})`,
                    })),
                  ]}
                />
              </Field>
            </div>
          </fieldset>

          <fieldset className="flex min-w-0 flex-col gap-4">
            <legend className="mb-3 text-sm font-semibold text-ink">{tr(t.moneyHeading)}</legend>
            <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
              <Field
                label={tr(t.freightLabel)}
                hint={hasCharge && freightTotals.ratePct > 0 ? tr(t.freightHint, { total: money(freightTotals.total), rate: freightTotals.ratePct }) : tr(t.freightHintPlain)}
              >
                <MoneyInput value={freight} onChange={setFreight} name="freight" />
              </Field>
              <Field label={tr(t.driverLabel)} hint={tr(t.driverHint)}>
                <Select
                  value={driverId}
                  onChange={changeDriver}
                  name="driver"
                  options={[{ value: '', label: tr(t.noDriver) }, ...data.drivers.map((item) => ({ value: item.id, label: `${L(item)} (${item.code})` }))]}
                />
              </Field>
              <Field
                label={tr(terms.driverAllowance)}
                error={moneyField(allowance)}
                hint={ruleAllowance !== null ? tr(t.allowanceHintRule, { amount: money(ruleAllowance) }) : tr(t.allowanceHintNone)}
              >
                <MoneyInput value={allowance} onChange={setAllowance} name="allowance" />
              </Field>
              <Field label={tr(terms.gateFees)} error={moneyField(gateFees)} hint={tr(t.gateHint, { amount: money(usualGateFees) })}>
                <MoneyInput value={gateFees} onChange={setGateFees} name="gateFees" />
              </Field>
              <Field label={tr(terms.otherCosts)} error={moneyField(otherCosts)}>
                <MoneyInput value={otherCosts} onChange={setOtherCosts} name="otherCosts" />
              </Field>
              <Field
                label={tr(t.targetLabel)}
                hint={targetCharge !== null && targetPct !== null ? tr(t.targetResult, { amount: money(targetCharge), pct: formatQuantity(targetPct, 1) }) : undefined}
              >
                <div className="flex items-center gap-2">
                  <NumberInput value={targetPct} onChange={setTargetPct} min={0} max={95} step={1} decimals={1} suffix="%" name="targetPct" className="min-w-0 flex-1" />
                  <Button icon={Target} disabled={targetCharge === null || targetCharge === freight} onClick={() => (targetCharge !== null ? setFreight(targetCharge) : undefined)}>
                    {tr(t.useCharge)}
                  </Button>
                </div>
              </Field>
            </div>
          </fieldset>
        </div>

        <div className="min-w-0 rounded-lg border border-line bg-canvas p-4 lg:sticky lg:top-4 lg:col-span-2" data-testid="calculator-result">
          <h3 className="text-sm font-semibold text-ink">{tr(t.resultTitle)}</h3>
          {/* One short sentence for screen readers instead of re-reading the whole card on every keystroke. */}
          <p className="sr-only" aria-live="polite">
            {estimate ? tr(hasCharge ? t.liveSummary : t.liveSummaryNoCharge, { cost: money(estimate.totalCost), margin: money(estimate.margin), pct: estimate.marginPct === null ? '' : ltr(pct(estimate.marginPct)) }) : tr(t.needRoute)}
          </p>
          {!estimate ? (
            <p className="mt-3 text-sm text-ink-2">{tr(t.needRoute)}</p>
          ) : (
            <div className="mt-3 flex flex-col gap-4">
              {hasCharge ? (
                <div>
                  <p className="text-[13px] text-ink-2">{tr(t.marginOf)}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Money value={estimate.margin} strong className="text-2xl" />
                    {verdict ? (
                      <Badge tone={verdict.tone} icon={verdict.icon}>
                        {tr(verdict.label)}
                      </Badge>
                    ) : null}
                  </p>
                  {estimate.marginPct !== null ? <p className="mt-1 text-[13px] text-ink-2">{tr(t.marginPctOfCharge, { pct: ltr(pct(estimate.marginPct)) })}</p> : null}
                </div>
              ) : (
                <Alert tone="info">{tr(t.noCharge)}</Alert>
              )}

              <AmountRows
                rows={[
                  ...(hasCharge ? [{ label: tr(terms.freightCharge), value: <Money value={estimate.revenue} /> }] : []),
                  {
                    label: tr(t.fuelEstimate),
                    value: <Money value={estimate.fuel} />,
                    note: `${tr(t.fuelNote, { litres: formatQuantity(estimate.fuelLitres, 1), price: rate(estimate.costPerLitre), kmpl: num(estimate.kmPerLitre, 2) })}. ${tr(estimate.fuelBasis === 'truck' ? terms.fuelBasisTruck : terms.fuelBasisFleet)}`,
                  },
                  { label: tr(terms.driverAllowance), value: <Money value={estimate.driverAllowance} /> },
                  { label: tr(terms.gateFees), value: <Money value={estimate.gateFees} /> },
                  {
                    label: tr(terms.maintenanceAllocation),
                    value: <Money value={estimate.maintenanceAllocation} />,
                    note: rateSince
                      ? tr(t.maintenanceNoteSince, { km: formatQuantity(estimate.distanceKm), rate: rate(estimate.maintenancePerKm), date: date(rateSince, 'medium') })
                      : tr(t.maintenanceNote, { km: formatQuantity(estimate.distanceKm), rate: rate(estimate.maintenancePerKm) }),
                  },
                  ...(estimate.otherCosts > 0 ? [{ label: tr(terms.otherCosts), value: <Money value={estimate.otherCosts} /> }] : []),
                  { label: tr(terms.totalCost), value: <Money value={estimate.totalCost} />, strong: true },
                  ...(hasCharge
                    ? [
                        {
                          label: tr(terms.margin),
                          value: <Money value={estimate.margin} />,
                          strong: true,
                          note: estimate.marginPct !== null ? `${tr(terms.marginPct)} ${ltr(pct(estimate.marginPct))}` : undefined,
                        },
                      ]
                    : []),
                  { label: tr(terms.breakEvenFreight), value: <Money value={estimate.breakEvenFreight} />, note: tr(t.breakEvenNote) },
                ]}
              />

              <div>
                <h4 className="mb-1 text-[13px] font-semibold text-ink-2">{tr(t.perUnit)}</h4>
                <AmountRows
                  rows={[
                    { label: tr(t.costPerKm), value: <Money value={roundBaisa(estimate.totalCost / estimate.distanceKm)} /> },
                    ...(hasCharge ? [{ label: tr(t.chargePerKm), value: <Money value={roundBaisa(estimate.revenue / estimate.distanceKm)} /> }] : []),
                    ...(hasCharge && weightTons && weightTons > 0 ? [{ label: tr(t.chargePerTonne), value: <Money value={roundBaisa(estimate.revenue / weightTons)} /> }] : []),
                  ]}
                />
              </div>

              {estimate.totalCost > 0 ? (
                <div>
                  <h4 className="mb-2 text-[13px] font-semibold text-ink-2">{tr(t.costMix)}</h4>
                  <ShareBar
                    ariaLabel={tr(t.costMixAria)}
                    valueFormat={amount}
                    segments={[
                      { id: 'fuel', label: tr(terms.fuelCost), value: estimate.fuel },
                      { id: 'allowance', label: tr(t.mixAllowance), value: estimate.driverAllowance },
                      { id: 'gate', label: tr(t.mixGate), value: estimate.gateFees },
                      { id: 'maintenance', label: tr(t.mixMaintenance), value: estimate.maintenanceAllocation },
                      { id: 'other', label: tr(t.mixOther), value: estimate.otherCosts },
                    ].filter((segment) => segment.value > 0)}
                  />
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
