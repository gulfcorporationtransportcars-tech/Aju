/**
 * Record a fuel fill-up. After saving, the dialog shows what the store
 * measured: the km/L of this fill against the previous full fill, the truck's
 * recent average and the efficiency warning when the store raises one.
 */
import { useId, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Gauge } from 'lucide-react';
import { todayISO } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { splitGross } from '@/core/money';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import { Alert, Button, Checkbox, Combobox, DateInput, Field, Input, KeyValue, Modal, Money, MoneyInput, NumberInput, useToast } from '@/core/ui';
import {
  addFuelLog,
  EFFICIENCY_ALERT_DROP_PCT,
  errorMessage,
  fuelEfficiency,
  fuelLinkableTrips,
  terms,
  tripStatus,
  useLogistics,
  useLogisticsQuery,
  type FuelLogResult,
  type LogisticsErrorCode,
} from '@/sectors/logistics/data';
import { m } from '../messages';
import { usePlaceName } from './bits';

const FORM_ID = 'fuel-log-form';

/** Which form field a store refusal points at; anything else is shown above the form. */
const ERROR_FIELD: Partial<Record<LogisticsErrorCode, 'vehicle' | 'driver' | 'trip' | 'litres' | 'cost' | 'date' | 'odometer'>> = {
  vehicle_not_found: 'vehicle',
  not_a_truck: 'vehicle',
  driver_not_found: 'driver',
  trip_not_found: 'trip',
  trip_vehicle_mismatch: 'trip',
  trip_not_dispatched: 'trip',
  invalid_litres: 'litres',
  invalid_amount: 'cost',
  invalid_date: 'date',
  invalid_odometer: 'odometer',
  odometer_below_previous: 'odometer',
  odometer_above_later: 'odometer',
};

export interface FuelLogDialogProps {
  open: boolean;
  onClose: () => void;
  /** Preselect a truck (the vehicle file opens the dialog for its own truck). */
  vehicleId?: string;
}

export function FuelLogDialog({ open, onClose, vehicleId: initialVehicleId }: FuelLogDialogProps) {
  const { tr, L, lang, num, date: formatDate } = useI18n();
  const toast = useToast();
  const vat = useVat();
  const place = usePlaceName();
  const stationListId = useId();
  const vehicles = useLogistics((state) => state.vehicles);
  const drivers = useLogistics((state) => state.drivers);
  const fuelLogs = useLogistics((state) => state.fuelLogs);
  const today = todayISO();

  const trucks = useMemo(() => vehicles.filter((vehicle) => vehicle.kind === 'truck'), [vehicles]);
  const [vehicleId, setVehicleId] = useState<string | null>(initialVehicleId ?? null);
  const vehicle = trucks.find((truck) => truck.id === vehicleId);
  const [driverId, setDriverId] = useState<string | null>(() => trucks.find((truck) => truck.id === initialVehicleId)?.defaultDriverId ?? null);
  const [date, setDate] = useState<ISODate | ''>(today);
  const [station, setStation] = useState('');
  const [litres, setLitres] = useState<number | null>(null);
  const [cost, setCost] = useState<Baisa | null>(null);
  const [odometer, setOdometer] = useState<number | null>(null);
  const [fullTank, setFullTank] = useState(true);
  const [tripId, setTripId] = useState('');
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<LogisticsErrorCode | null>(null);
  const [saved, setSaved] = useState<FuelLogResult | null>(null);

  const linkable = useLogisticsQuery((data) => (vehicleId ? fuelLinkableTrips(data, vehicleId) : []), [vehicleId]);
  /** Station names already used, so a known station keeps its name in both languages. */
  const stations = useMemo(() => {
    const known = new Map<string, { ar: string; en: string }>();
    for (const log of fuelLogs) if (log.station_en || log.station_ar) known.set(`${log.station_en}|${log.station_ar}`, { ar: log.station_ar, en: log.station_en });
    return Array.from(known.values());
  }, [fuelLogs]);

  const touch = (field: string) => {
    setTouched((current) => new Set(current).add(field));
    setRefusal(null);
  };
  const chooseVehicle = (id: string | null) => {
    setVehicleId(id);
    setDriverId(trucks.find((truck) => truck.id === id)?.defaultDriverId ?? null);
    setTripId('');
    touch('vehicle');
  };
  const chooseTrip = (id: string) => {
    setTripId(id);
    // The driver of the linked trip filled the tank.
    const trip = linkable.find((candidate) => candidate.id === id);
    if (trip?.driverId) setDriverId(trip.driverId);
    touch('trip');
  };

  const problems = {
    vehicle: vehicleId === null,
    litres: litres === null || !(litres > 0),
    cost: cost === null || cost <= 0,
    date: date === '' || date > today,
    odometer: odometer === null || !(odometer > 0),
  };
  const invalid = Object.values(problems).some(Boolean);
  const refusedField = refusal ? ERROR_FIELD[refusal] : undefined;
  const errorOf = (field: keyof typeof problems | 'driver' | 'trip', code: LogisticsErrorCode | null): string | undefined => {
    if (refusedField === field && refusal) return tr(errorMessage(refusal));
    return code && field in problems && problems[field as keyof typeof problems] && touched.has(field) ? tr(errorMessage(code)) : undefined;
  };

  const pricePerLitre = litres && cost && litres > 0 ? Math.round(cost / litres) : null;
  const split = cost !== null && cost > 0 ? splitGross(cost, vat.ratePct) : null;
  const sinceLast = vehicle && odometer !== null && odometer > vehicle.odometerKm ? odometer - vehicle.odometerKm : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (invalid || vehicleId === null || litres === null || cost === null || odometer === null || date === '') return;
    const typed = station.trim();
    const known = stations.find((entry) => entry.ar === typed || entry.en.toLowerCase() === typed.toLowerCase());
    const result = addFuelLog({
      vehicleId,
      driverId,
      date,
      station: known ?? typed,
      litres,
      cost,
      odometerKm: odometer,
      fullTank,
      tripId: tripId || null,
    });
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    toast.success(tr(m.fillSaved, { number: result.value.log.number }));
    setSaved(result.value);
  };

  const recordAnother = () => {
    setSaved(null);
    setLitres(null);
    setCost(null);
    setOdometer(null);
    setStation('');
    setTripId('');
    setFullTank(true);
    setTouched(new Set());
    setRefusal(null);
  };

  if (saved) {
    return <FuelResult open={open} onClose={onClose} result={saved} onAnother={recordAnother} />;
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={tr(m.fuelFormTitle)}
      footer={
        <>
          <Button onClick={onClose}>{tr(common.cancel)}</Button>
          <Button type="submit" form={FORM_ID} variant="primary" disabled={invalid}>
            {tr(m.fuelSave)}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="flex flex-col gap-4">
        {refusal && !refusedField ? <Alert tone="bad">{tr(errorMessage(refusal))}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr(m.fFuelTruck)} required error={errorOf('vehicle', 'vehicle_not_found')}>
            <Combobox
              options={trucks.map((truck) => ({ value: truck.id, label: `${L(truck, 'plate')}  ${L(truck)}`, hint: truck.code }))}
              value={vehicleId}
              onChange={chooseVehicle}
              placeholder={tr(m.fFuelTruckPlaceholder)}
            />
          </Field>
          <Field label={tr(m.fFuelDriver)} error={errorOf('driver', null)}>
            <Combobox
              options={drivers.map((driver) => ({ value: driver.id, label: L(driver), hint: driver.code }))}
              value={driverId}
              onChange={(value) => {
                setDriverId(value);
                touch('driver');
              }}
              placeholder={tr(m.fFuelDriverPlaceholder)}
              clearable
            />
          </Field>
          <Field label={tr(m.fFuelDate)} required error={errorOf('date', 'invalid_date')}>
            <DateInput
              value={date}
              max={today}
              onChange={(value) => {
                setDate(value);
                touch('date');
              }}
            />
          </Field>
          <Field label={tr(m.fFuelStation)}>
            <Input
              value={station}
              onChange={(event) => setStation(event.target.value)}
              list={stationListId}
              placeholder={tr(m.fFuelStationPlaceholder)}
              maxLength={80}
              dir="auto"
              autoComplete="off"
            />
          </Field>
          <datalist id={stationListId}>
            {stations.map((entry) => (
              <option key={`${entry.en}|${entry.ar}`} value={lang === 'ar' ? entry.ar : entry.en} />
            ))}
          </datalist>
          <Field label={tr(m.fFuelLitres)} required error={errorOf('litres', 'invalid_litres')}>
            <NumberInput
              value={litres}
              onChange={(value) => {
                setLitres(value);
                touch('litres');
              }}
              min={0}
              max={5000}
              decimals={2}
              suffix={tr(terms.litres)}
            />
          </Field>
          <Field label={tr(m.fFuelCost)} required hint={tr(m.fFuelCostHint)} error={errorOf('cost', 'invalid_amount')}>
            <MoneyInput
              value={cost}
              onChange={(value) => {
                setCost(value);
                touch('cost');
              }}
            />
          </Field>
          <Field
            label={tr(m.fFuelOdometer)}
            required
            hint={vehicle ? tr(m.fFuelOdometerHint, { km: num(vehicle.odometerKm) }) : undefined}
            error={errorOf('odometer', 'invalid_odometer')}
          >
            <NumberInput
              value={odometer}
              onChange={(value) => {
                setOdometer(value);
                touch('odometer');
              }}
              min={0}
              max={9_999_999}
              decimals={1}
              suffix={tr(terms.km)}
            />
          </Field>
          <Field
            label={tr(m.fFuelTrip)}
            hint={vehicleId && linkable.length === 0 ? tr(m.fFuelTripNoneAvailable) : tr(m.fFuelTripHint)}
            error={errorOf('trip', null)}
          >
            <Combobox
              options={linkable.map((trip) => ({
                value: trip.id,
                label: `${trip.waybillNo}  ${tr(m.routeFromTo, { from: place(trip.originId, true), to: place(trip.destinationId, true) })}`,
                hint: `${tr(tripStatus[trip.status])}, ${formatDate(trip.pickupAt, 'short')}`,
              }))}
              value={tripId || null}
              onChange={(value) => chooseTrip(value ?? '')}
              placeholder={tr(m.fFuelTripNone)}
              disabled={linkable.length === 0}
              clearable
            />
          </Field>
        </div>
        <div>
          <Checkbox checked={fullTank} onChange={setFullTank} label={tr(m.fFuelFullTank)} />
          <p className="mt-1 ps-7 text-[13px] text-ink-2">{tr(m.fFuelFullTankHint)}</p>
        </div>
        {pricePerLitre !== null && split ? (
          <div className="rounded-lg border border-line bg-canvas px-4 py-1">
            <KeyValue
              columns={1}
              dense
              items={[
                { label: tr(m.previewPrice), value: <Money value={pricePerLitre} /> },
                ...(vat.ratePct > 0
                  ? [
                      {
                        label: `${tr(m.previewNetVat)} (${ltr(`${vat.ratePct}%`)})`,
                        value: (
                          <span className="inline-flex flex-wrap items-center justify-end gap-x-1.5">
                            <Money value={split.net} />
                            <span className="text-ink-3" aria-hidden="true">
                              +
                            </span>
                            <Money value={split.vat} />
                          </span>
                        ),
                      },
                    ]
                  : []),
                ...(sinceLast !== null ? [{ label: tr(m.previewDistance), value: <span className="num">{tr(m.kmValue, { n: num(sinceLast, sinceLast % 1 ? 1 : 0) })}</span> }] : []),
              ]}
            />
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

/** What the store measured for the fill that was just saved. */
function FuelResult({ open, onClose, result, onAnother }: { open: boolean; onClose: () => void; result: FuelLogResult; onAnother: () => void }) {
  const { tr, L, num, pct } = useI18n();
  const vehicle = useLogistics((state) => state.vehicles.find((entry) => entry.id === result.log.vehicleId));
  const fill = useLogisticsQuery((data) => fuelEfficiency(data, result.log.vehicleId).fills.find((entry) => entry.log.id === result.log.id), [result.log.id, result.log.vehicleId]);
  const measured = result.kmPerLitre !== null;
  // The second click of a double-click on "Save fill-up" lands on whatever now sits under the pointer: ignore it,
  // so the measured km/L stays on screen until it is dismissed on purpose.
  const shownAt = useRef(performance.now());
  const deliberate = (action: () => void) => (event: MouseEvent) => {
    if (event.detail > 1 && performance.now() - shownAt.current < 1500) return;
    action();
  };
  // A backdrop under the pointer gets the same treatment: the dialog only closes once the result had a moment on screen.
  const closeSettled = () => {
    if (performance.now() - shownAt.current < 600) return;
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={closeSettled}
      size="lg"
      title={tr(m.fillSavedTitle)}
      description={
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="num font-medium text-ink">{result.log.number}</span>
          {vehicle ? <span className="num">{L(vehicle, 'plate')}</span> : null}
          {vehicle ? <span>{L(vehicle)}</span> : null}
        </span>
      }
      footer={
        <>
          <Button onClick={deliberate(onAnother)}>{tr(m.recordAnother)}</Button>
          <Button variant="primary" onClick={deliberate(onClose)}>
            {tr(common.done)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4" data-testid="fuel-result">
        <div className="flex items-center gap-3 rounded-lg border border-line bg-canvas px-4 py-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-md bg-accent-soft text-accent-ink">
            <Gauge className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] text-ink-2">{tr(m.resultKmpl)}</p>
            {measured ? (
              <p className="text-2xl leading-tight font-semibold text-ink" data-testid="fuel-result-kmpl">
                {tr(m.kmPerLitreValue, { n: num(result.kmPerLitre ?? 0, 2) })}
              </p>
            ) : (
              <p className="text-sm text-ink">{tr(result.log.fullTank ? m.resultNotMeasuredFirst : m.resultNotMeasuredPartial)}</p>
            )}
          </div>
        </div>
        {measured ? (
          <KeyValue
            columns={2}
            items={[
              { label: tr(m.resultDistance), value: fill?.km != null ? <span className="num">{tr(m.kmValue, { n: num(fill.km, fill.km % 1 ? 1 : 0) })}</span> : '—' },
              {
                label: tr(m.resultAverage),
                value: result.trailingAverage !== null ? <span className="num">{tr(m.kmPerLitreValue, { n: num(result.trailingAverage, 2) })}</span> : '—',
              },
            ]}
          />
        ) : null}
        {result.efficiencyAlert ? (
          <Alert tone="warn" title={tr(m.resultAlertTitle)}>
            {tr(m.resultAlertBody, { pct: ltr(pct(result.dropPct ?? 0, 0)) })}
          </Alert>
        ) : measured && result.dropPct !== null && result.dropPct <= -EFFICIENCY_ALERT_DROP_PCT ? (
          <Alert tone="info">{tr(m.resultAbove, { pct: ltr(pct(Math.abs(result.dropPct), 0)) })}</Alert>
        ) : measured && result.trailingAverage !== null ? (
          <Alert tone="good">{tr(m.resultInLine)}</Alert>
        ) : measured ? (
          <Alert tone="info">{tr(m.resultNoHistory)}</Alert>
        ) : null}
      </div>
    </Modal>
  );
}
