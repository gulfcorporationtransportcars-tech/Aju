/** Vehicle file, overview: specifications, odometer and service position, current or last trip, and running costs. */
import { Link } from 'react-router-dom';
import { ArrowRight, Wrench } from 'lucide-react';
import { ShareBar } from '@/core/charts';
import { arabicDays, daysBetween, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { useWorkspace } from '@/core/layout';
import { Button, KeyValue, Money, Panel, ProgressBar } from '@/core/ui';
import {
  fuelEfficiency,
  lastDays,
  SERVICE_TONE,
  serviceState,
  serviceStatus,
  terms,
  tripsOf,
  useLogistics,
  useLogisticsQuery,
  vehicleCostSummary,
  vehicleKind,
  vehicleType,
  type Vehicle,
} from '@/sectors/logistics/data';
import { useRecordsStart } from '@/sectors/logistics/shared';
import { RouteLabel, TripStatusBadge, useServiceText } from '../components/bits';
import type { JobActions } from '../components/JobActions';
import { serviceProgressPct } from '../lib';
import { m } from '../messages';

export function OverviewTab({ vehicle, canManage, canSeeCosts, jobs }: { vehicle: Vehicle; canManage: boolean; canSeeCosts: boolean; jobs: JobActions }) {
  const { tr, L, lang, num, date, dateTime, money } = useI18n();
  const dayCount = (count: number) => (lang === 'ar' ? arabicDays(count) : count === 1 ? tr(m.oneDay) : tr(m.dayCount, { n: count }));
  const { path } = useWorkspace();
  const serviceText = useServiceText();
  const today = todayISO();
  const driver = useLogistics((state) => state.drivers.find((entry) => entry.id === vehicle.defaultDriverId));
  const service = serviceStatus(vehicle);
  const trips = useLogisticsQuery((data) => tripsOf(data, { vehicleId: vehicle.id }), [vehicle.id]);
  const clients = useLogistics((state) => state.clients);
  const drivers = useLogistics((state) => state.drivers);
  const costs = useLogisticsQuery((data) => vehicleCostSummary(data, vehicle.id, lastDays(90, today), today), [vehicle.id, today]);
  const consumption = useLogisticsQuery((data) => fuelEfficiency(data, vehicle.id, lastDays(90, today)), [vehicle.id, today]);
  // Fill-ups and job cards may reach back less than 90 days: then the panel says since when it counts.
  const recordsStart = useRecordsStart('fleet');
  const shortRecord = recordsStart !== null && recordsStart > lastDays(90, today).from;
  const recordedDays = recordsStart ? daysBetween(recordsStart, today) + 1 : 0;

  // The trip the vehicle is out on, else the one it ran most recently (cancelled trips aside).
  const current = trips.find((trip) => trip.status === 'dispatched' || trip.status === 'in_transit' || trip.status === 'at_checkpoint');
  const last = current ?? trips.find((trip) => trip.status === 'delivered') ?? trips.find((trip) => trip.status !== 'cancelled');
  const tripClient = last ? clients.find((client) => client.id === last.clientId) : undefined;
  const tripDriver = last?.driverId ? drivers.find((entry) => entry.id === last.driverId) : undefined;
  const decimals = (value: number) => (value % 1 ? 1 : 0);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title={tr(m.specsTitle)}>
        <KeyValue
          columns={2}
          items={[
            { label: tr(m.csvFleetNo), value: <span className="num">{vehicle.code}</span> },
            {
              label: tr(terms.plate),
              value: (
                <span className="inline-flex flex-wrap items-baseline gap-x-2">
                  <span className="num">{L(vehicle, 'plate')}</span>
                  {vehicle.plate_en !== vehicle.plate_ar ? <span lang={lang === 'ar' ? 'en' : 'ar'} className="num font-normal text-ink-2">{lang === 'ar' ? vehicle.plate_en : vehicle.plate_ar}</span> : null}
                </span>
              ),
            },
            { label: tr(m.specKind), value: tr(vehicleKind[vehicle.kind]) },
            { label: tr(m.colType), value: tr(vehicleType[vehicle.type]) },
            { label: tr(m.fMake), value: vehicle.make || '—' },
            { label: tr(m.fModel), value: vehicle.model || '—' },
            { label: tr(m.fYear), value: <span className="num">{vehicle.year}</span> },
            { label: tr(m.specPayload), value: tr(m.tonnesValue, { n: num(vehicle.capacityTons, decimals(vehicle.capacityTons)) }) },
            {
              label: tr(m.specVolume),
              value: vehicle.capacityCbm > 0 ? tr(m.cbmValue, { n: num(vehicle.capacityCbm, decimals(vehicle.capacityCbm)) }) : tr(m.specOpenBody),
            },
            ...(vehicle.kind === 'truck' ? [{ label: tr(m.colAssignedDriver), value: driver ? L(driver) : tr(m.notAssigned) }] : []),
            { label: tr(m.specAdded), value: <span className="tabular">{date(vehicle.createdAt)}</span> },
          ]}
        />
        {L(vehicle, 'notes') ? (
          <div className="mt-4 border-t border-line pt-3">
            <p className="text-[13px] text-ink-2">{tr(m.fNotes)}</p>
            <p className="mt-0.5 text-sm whitespace-pre-line text-ink">{L(vehicle, 'notes')}</p>
          </div>
        ) : null}
      </Panel>

      <Panel
        title={tr(m.serviceTitle)}
        actions={
          canManage && service && service.status !== 'ok' ? (
            <Button size="sm" icon={Wrench} onClick={() => jobs.create({ vehicleId: vehicle.id, type: 'service' })}>
              {tr(m.openServiceJob)}
            </Button>
          ) : undefined
        }
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="text-[13px] text-ink-2">{tr(m.odometerNow)}</p>
            <p className="text-2xl leading-tight font-semibold text-ink">{tr(m.kmValue, { n: num(vehicle.odometerKm, decimals(vehicle.odometerKm)) })}</p>
          </div>
          {service ? (
            <p className={service.status === 'overdue' ? 'text-sm font-medium text-bad' : service.status === 'due_soon' ? 'text-sm font-medium text-warn' : 'text-sm text-ink-2'}>
              {tr(serviceState[service.status])}
            </p>
          ) : null}
        </div>
        {service ? (
          <div className="mt-4">
            <ProgressBar
              value={serviceProgressPct(service, vehicle.serviceIntervalKm)}
              tone={SERVICE_TONE[service.status]}
              label={tr(m.sinceService, { km: num(service.kmSinceService, decimals(service.kmSinceService)) })}
              showValue
            />
            <p className={service.status === 'overdue' ? 'mt-1.5 text-sm font-medium text-bad' : 'mt-1.5 text-sm text-ink'}>{serviceText(service)}</p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-ink-2">{tr(m.noServiceInterval)}</p>
        )}
        <KeyValue
          className="mt-4 border-t border-line pt-4"
          columns={3}
          items={[
            { label: tr(m.serviceInterval), value: service ? tr(m.everyKm, { km: num(vehicle.serviceIntervalKm) }) : '—' },
            {
              label: tr(m.lastService),
              value: vehicle.lastServiceDate
                ? vehicle.lastServiceOdometerKm > 0
                  ? tr(m.lastServiceAt, { date: date(vehicle.lastServiceDate), km: num(vehicle.lastServiceOdometerKm) })
                  : date(vehicle.lastServiceDate)
                : vehicle.lastServiceOdometerKm > 0
                  ? tr(m.lastServiceKmOnly, { km: num(vehicle.lastServiceOdometerKm) })
                  : tr(m.notRecorded),
            },
            { label: tr(m.nextServiceAt), value: service ? tr(m.kmValue, { n: num(service.nextServiceAtKm) }) : '—' },
          ]}
        />
      </Panel>

      <Panel
        title={tr(current ? m.currentTrip : m.lastTrip)}
        actions={
          last ? (
            <Link to={path(`trips/${last.id}`)} className="inline-flex items-center gap-1 rounded-sm text-sm font-medium text-accent-ink hover:underline">
              {tr(m.openTrip)}
              <ArrowRight className="rtl-flip size-4" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      >
        {last ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="num text-base font-semibold text-ink">{last.waybillNo}</span>
              <TripStatusBadge status={last.status} />
            </div>
            <p className="mt-1.5 text-sm text-ink">
              <RouteLabel originId={last.originId} destinationId={last.destinationId} />
            </p>
            <KeyValue
              className="mt-4 border-t border-line pt-4"
              columns={2}
              items={[
                { label: tr(terms.client), value: tripClient ? L(tripClient) : '—' },
                { label: tr(terms.driver), value: tripDriver ? L(tripDriver) : tr(m.notAssigned) },
                { label: tr(m.tripCargo), value: L(last.cargo, 'description') || '—' },
                { label: tr(terms.distance), value: tr(m.kmValue, { n: num(last.distanceKm, decimals(last.distanceKm)) }) },
                { label: tr(m.tripPickup), value: <span className="tabular">{dateTime(last.pickupAt)}</span> },
                last.deliveredAt
                  ? { label: tr(m.tripDelivered), value: <span className="tabular">{dateTime(last.deliveredAt)}</span> }
                  : { label: tr(m.tripPromised), value: <span className="tabular">{dateTime(last.promisedDeliveryAt)}</span> },
              ]}
            />
          </>
        ) : (
          <p className="text-sm text-ink-2">{tr(m.noTripYet)}</p>
        )}
      </Panel>

      {canSeeCosts ? (
        <Panel title={shortRecord && recordsStart ? tr(m.costsRecordedTitle, { date: date(recordsStart) }) : tr(m.costs90Title)}>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
            <div>
              <p className="text-[13px] text-ink-2">{tr(m.costRunning)}</p>
              <p className="text-2xl leading-tight font-semibold text-ink">
                <Money value={costs.runningCost} />
              </p>
            </div>
            <div className="ltr:text-end rtl:text-start">
              <p className="text-[13px] text-ink-2">{tr(m.costPerKm)}</p>
              <p className="text-base font-semibold text-ink">{costs.costPerKm !== null ? <Money value={Math.round(costs.costPerKm)} /> : '—'}</p>
            </div>
          </div>
          {costs.runningCost > 0 ? (
            <ShareBar
              className="mt-4"
              ariaLabel={tr(m.costShareAria)}
              valueFormat={money}
              segments={[
                ...(vehicle.kind === 'truck' ? [{ id: 'fuel', label: tr(m.costFuel), value: costs.fuelCost }] : []),
                { id: 'maintenance', label: tr(m.costMaintenance), value: costs.maintenanceCost },
              ]}
            />
          ) : null}
          <KeyValue
            className="mt-4 border-t border-line pt-4"
            columns={3}
            items={[
              ...(vehicle.kind === 'truck'
                ? [
                    { label: tr(m.costFuel), value: <Money value={costs.fuelCost} /> },
                    { label: tr(m.costLitres), value: tr(m.litresValue, { n: num(costs.fuelLitres, decimals(costs.fuelLitres)) }) },
                    {
                      label: tr(m.costAvgKmpl),
                      value: consumption.averageKmPerLitre !== null ? tr(m.kmPerLitreValue, { n: num(consumption.averageKmPerLitre, 2) }) : '—',
                    },
                  ]
                : []),
              { label: tr(m.costMaintenance), value: <Money value={costs.maintenanceCost} /> },
              { label: tr(m.costKm), value: tr(m.kmValue, { n: num(costs.km, decimals(costs.km)) }) },
              { label: tr(m.costTrips), value: <span className="num">{costs.trips}</span> },
            ]}
          />
          <p className="mt-4 text-[13px] text-ink-2">
            {tr(m.costsNote)}
            {shortRecord && recordsStart ? <> {tr(m.costsRecordedNote, { date: date(recordsStart), days: dayCount(recordedDays) })}</> : null}
          </p>
        </Panel>
      ) : null}
    </div>
  );
}
