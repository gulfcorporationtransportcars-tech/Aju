/**
 * Trip detail: the status pipeline and log, the assignment with its
 * pre-dispatch checklist, the proof of delivery, costs and margin (finance
 * roles), and the waybill with its public tracking link.
 */
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleCheck, Link2, Pencil, Printer, Route, ShieldAlert, SquareArrowOutUpRight } from 'lucide-react';
import { findUser } from '@/core/auth';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle, useNow } from '@/core/lib/hooks';
import { QrCode } from '@/core/print';
import {
  Alert,
  Badge,
  Button,
  cn,
  DocText,
  EmptyState,
  ExpiryBadge,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  ProgressBar,
  StatusPipeline,
  TONE_SOFT,
} from '@/core/ui';
import {
  cargoType,
  currentDocument,
  dispatchReadiness,
  getLocation,
  isActiveTrip,
  isInvoiceable,
  isOpenTrip,
  licenseClass,
  locationKind,
  packageUnit,
  payloadCapacityTons,
  POD_CONDITION_TONE,
  podCondition,
  routeBetween,
  terms,
  trackingPath,
  TRIP_PIPELINE,
  TRIP_STATUS_TONE,
  tripAction,
  tripMargin,
  tripNextActions,
  tripResources,
  tripStatus,
  useLogistics,
  useLogisticsQuery,
  vehicleType,
  type Driver,
  type Party,
  type Trip,
  type TripAction,
  type Vehicle,
} from '@/sectors/logistics/data';
import { DriverStatusBadge, VehicleStatusBadge } from '@/sectors/logistics/shared';
import { AmountRows } from './components/AmountRows';
import { IssueList } from './components/IssueList';
import { useTripActions, type TripActionsApi } from './components/TripActions';
import { DelayBadge, Plate, PunctualityBadge, RouteLabel, TRIP_STATUS_ICON, TripStatusBadge } from './components/TripBits';
import { TRIP_ACTION_ICON, TripMenu, useCopyTrackingLink } from './components/TripMenu';
import { trackingUrl } from './components/WaybillDocument';
import { useTripPermissions, type TripPermissions } from './hooks';
import { formatQuantity, lastEnteredAt, lastPipelineStatus, placeName } from './lib';
import { issueTag, m } from './messages';

export default function TripDetailPage() {
  const { id } = useParams();
  const { tr } = useI18n();
  const { path } = useWorkspace();
  const trip = useLogistics((state) => state.trips.find((candidate) => candidate.id === id));
  if (!trip) {
    return (
      <>
        <PageHeader title={tr(m.tripNotFoundTitle)} back={{ to: path('trips'), label: tr(m.tripsTitle) }} />
        <div className="rounded-lg border border-line bg-surface">
          <EmptyState icon={Route} title={tr(m.tripNotFoundTitle)} description={tr(m.tripNotFoundBody)} action={<LinkButton to={path('trips')}>{tr(m.backToTrips)}</LinkButton>} />
        </div>
      </>
    );
  }
  return <TripDetail trip={trip} />;
}

/** Display name of a staff member from an employee id. */
function useStaffName(): (employeeId: string | null | undefined) => string {
  const { L } = useI18n();
  return (employeeId) => {
    const user = findUser(employeeId);
    return user ? L(user) : (employeeId ?? '—');
  };
}

function TripDetail({ trip }: { trip: Trip }) {
  const { tr, L } = useI18n();
  const { path } = useWorkspace();
  const permissions = useTripPermissions();
  const actions = useTripActions();
  const now = useNow(60_000);
  const client = useLogistics((state) => state.clients.find((candidate) => candidate.id === trip.clientId));
  useDocumentTitle(trip.waybillNo);

  // Header buttons: the primary step, plus the alternative step where the pipeline offers two (deliver or checkpoint).
  const headerActions: TripAction[] = permissions.canOperate
    ? tripNextActions(trip)
        .filter((action, index) => index === 0 || action === 'deliver' || action === 'checkpoint')
        .slice(0, 2)
    : [];

  return (
    <>
      <PageHeader
        back={{ to: path('trips'), label: tr(m.tripsTitle) }}
        title={<span className="num">{trip.waybillNo}</span>}
        subtitle={client ? L(client) : undefined}
        meta={
          <>
            <TripStatusBadge status={trip.status} />
            <DelayBadge trip={trip} now={now} />
            <PunctualityBadge trip={trip} />
            {trip.contractId ? <Badge tone="info">{tr(terms.underContract)}</Badge> : null}
            <RouteLabel originId={trip.originId} destinationId={trip.destinationId} className="font-medium text-ink" />
          </>
        }
        actions={
          <>
            {headerActions.map((action, index) => (
              <Button
                key={action}
                variant={index === 0 ? 'primary' : 'secondary'}
                icon={TRIP_ACTION_ICON[action]}
                onClick={() => actions.run(action, trip)}
                data-testid={`trip-action-${action}`}
              >
                {tr(tripAction[action])}
              </Button>
            ))}
            <Button icon={Printer} onClick={() => actions.run('print', trip)} data-testid="trip-print">
              {tr(m.printWaybill)}
            </Button>
            <TripMenu trip={trip} actions={actions} canOperate={permissions.canOperate} exclude={headerActions} hideOpen showTrackingPage size="md" />
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <StatusPanel trip={trip} />
          <AssignmentPanel trip={trip} permissions={permissions} actions={actions} />
          <PodPanel trip={trip} permissions={permissions} actions={actions} />
          <ShipmentPanel trip={trip} permissions={permissions} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {permissions.canSeeFinance ? <CostsPanel trip={trip} permissions={permissions} actions={actions} /> : null}
          <TrackingPanel trip={trip} actions={actions} />
          <RecordPanel trip={trip} />
        </div>
      </div>

      {actions.dialogs}
    </>
  );
}

/* --------------------------------- status --------------------------------- */

function StatusPanel({ trip }: { trip: Trip }) {
  const { tr, L, dateTime, lang } = useI18n();
  const staffName = useStaffName();
  const current = lastPipelineStatus(trip);
  const currentIndex = TRIP_PIPELINE.indexOf(current);
  const entered = lastEnteredAt(trip);
  const cancelled = trip.status === 'cancelled';
  const events = [...trip.statusHistory].reverse();
  return (
    <Panel title={tr(m.statusPanel)}>
      <StatusPipeline
        label={tr(m.statusPanel)}
        current={current}
        tone={cancelled ? 'bad' : trip.status === 'delivered' ? 'good' : 'accent'}
        steps={TRIP_PIPELINE.map((status, index) => ({
          id: status,
          label: tr(tripStatus[status]),
          // Only steps the trip has reached carry a time; a checkpoint it has since left is behind it, not ahead.
          // A run that went straight through says so rather than ticking a stop it never made.
          caption:
            index <= currentIndex && entered[status]
              ? dateTime(entered[status])
              : index < currentIndex && status === 'at_checkpoint'
                ? tr(m.noCheckpointStop)
                : undefined,
          icon: TRIP_STATUS_ICON[status],
        }))}
      />

      {cancelled ? (
        <Alert tone="bad" className="mt-4" title={tr(m.cancelledOn, { time: dateTime(trip.cancelledAt) })}>
          {L(trip, 'cancelReason') ? <DocText text={L(trip, 'cancelReason')} /> : tr(m.noReasonGiven)}
        </Alert>
      ) : null}

      <h3 className="mt-5 mb-3 text-sm font-semibold text-ink">{tr(m.statusLog)}</h3>
      <ol className="flex flex-col" data-testid="status-log">
        {events.map((event, index) => {
          const Icon = TRIP_STATUS_ICON[event.status];
          const latest = index === 0;
          const place = event.locationId ? placeName(event.locationId, lang) : '';
          const note = L(event, 'note');
          return (
            <li key={`${event.at}-${event.status}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
              {index < events.length - 1 ? <span aria-hidden="true" className="absolute start-[15px] top-8 bottom-0 w-px bg-line-strong" /> : null}
              <span
                aria-hidden="true"
                className={cn(
                  'relative z-[1] grid size-8 shrink-0 place-items-center rounded-full',
                  latest ? TONE_SOFT[TRIP_STATUS_TONE[event.status]] : 'border border-line bg-surface text-ink-3',
                )}
              >
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 pt-0.5">
                <p className={cn('text-sm text-ink', latest ? 'font-semibold' : 'font-medium')}>
                  {place ? tr(m.statusAtPlace, { status: tr(tripStatus[event.status]), place }) : tr(tripStatus[event.status])}
                </p>
                <p className="flex flex-wrap gap-x-3 text-[13px] text-ink-2">
                  <span className="tabular">{dateTime(event.at)}</span>
                  <span>{tr(m.recordedBy, { name: staffName(event.by) })}</span>
                </p>
                {note ? (
                  <p className="mt-1 rounded-md bg-sunken px-2.5 py-1.5 text-[13px] whitespace-pre-line text-ink">
                    <DocText text={note} />
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/* ------------------------------- assignment -------------------------------- */

function ResourceBlock({ label, title, lines, link }: { label: string; title: ReactNode; lines: ReactNode[]; link?: { to: string; label: string } }) {
  return (
    <div className="min-w-0 rounded-md border border-line p-3">
      <p className="text-[13px] text-ink-2">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-ink">{title}</p>
      <div className="mt-2 flex flex-col gap-1.5 text-[13px] text-ink-2">
        {lines.map((line, index) => (
          <div key={index} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {line}
          </div>
        ))}
      </div>
      {link ? (
        <Link to={link.to} className="mt-2 inline-block text-[13px] font-medium text-accent-ink underline-offset-2 hover:underline">
          {link.label}
        </Link>
      ) : null}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['tr'];

/** `live` adds today's availability and document validity: meaningful while the trip is open, noise on a finished one. */
function vehicleLines(vehicle: Vehicle, live: boolean, tr: Translate, L: ReturnType<typeof useI18n>['L']): ReactNode[] {
  const identity: ReactNode[] = [
    <>
      <span>{L(vehicle)}</span>
      <span>{tr(vehicleType[vehicle.type])}</span>
    </>,
    <span>{tr(vehicle.type === 'tractor_head' ? m.towsTons : m.capacityTons, { n: formatQuantity(vehicle.capacityTons) })}</span>,
  ];
  if (!live) return identity;
  const mulkiya = currentDocument(vehicle, 'mulkiya');
  const insurance = currentDocument(vehicle, 'insurance');
  const missing = (
    <Badge tone="bad" size="sm">
      {tr(m.notOnRecord)}
    </Badge>
  );
  return [
    ...identity,
    <VehicleStatusBadge status={vehicle.status} size="sm" />,
    <>
      <span>{tr(m.mulkiya)}</span>
      {mulkiya ? <ExpiryBadge date={mulkiya.expiryDate} size="sm" /> : missing}
    </>,
    ...(vehicle.kind === 'truck'
      ? [
          <>
            <span>{tr(m.insurance)}</span>
            {insurance ? <ExpiryBadge date={insurance.expiryDate} size="sm" /> : missing}
          </>,
        ]
      : []),
  ];
}

function driverLines(driver: Driver, live: boolean, tr: Translate): ReactNode[] {
  const identity: ReactNode[] = [
    <>
      <span className="num">{driver.code}</span>
      {driver.phone ? <span className="num">{driver.phone}</span> : null}
    </>,
    <span>
      {tr(m.licence)} <span className="num">{driver.licenseNo}</span>
    </span>,
    <span>{tr(licenseClass[driver.licenseClass])}</span>,
  ];
  if (!live) return identity;
  return [
    identity[0],
    <DriverStatusBadge status={driver.status} size="sm" />,
    <>
      {identity[1]}
      <ExpiryBadge date={driver.licenseExpiry} size="sm" />
    </>,
    identity[2],
    ...(driver.portPassExpiry
      ? [
          <>
            <span>{tr(m.portPass)}</span>
            <ExpiryBadge date={driver.portPassExpiry} size="sm" />
          </>,
        ]
      : []),
  ];
}

function AssignmentPanel({ trip, permissions, actions }: { trip: Trip; permissions: TripPermissions; actions: TripActionsApi }) {
  const { tr, L, dateTime, lang } = useI18n();
  const { path } = useWorkspace();
  const staffName = useStaffName();
  const { truck, trailer, driver } = useLogisticsQuery((data) => tripResources(data, trip), [trip]);
  const readiness = useLogisticsQuery((data) => dispatchReadiness(data, trip), [trip]);
  const booked = trip.status === 'booked';
  /** Today's availability and document validity only matter while the trip can still be dispatched or is on the road. */
  const live = isOpenTrip(trip);
  const canChange = booked && permissions.canOperate;
  const assigned = Boolean(truck || driver);
  const capacityTons = truck && (truck.type !== 'tractor_head' || trailer) ? payloadCapacityTons(truck, trailer) : null;
  const overweight = capacityTons !== null && trip.cargo.weightTons > capacityTons;
  const separator = lang === 'ar' ? '، ' : ', ';

  return (
    <Panel
      title={tr(m.assignmentPanel)}
      subtitle={booked ? tr(m.assignmentSubtitleBooked) : undefined}
      actions={
        canChange && assigned ? (
          <>
            <Button size="sm" variant="ghost" onClick={() => actions.run('unassign', trip)} data-testid="assignment-remove">
              {tr(m.removeAssignment)}
            </Button>
            <Button size="sm" icon={TRIP_ACTION_ICON.assign} onClick={() => actions.run('assign', trip)} data-testid="assignment-change">
              {tr(m.changeAssignment)}
            </Button>
          </>
        ) : undefined
      }
    >
      {!assigned ? (
        <EmptyState
          icon={TRIP_ACTION_ICON.assign}
          className="py-6"
          title={tr(m.notAssignedTitle)}
          description={trip.status === 'cancelled' ? undefined : tr(permissions.canOperate ? m.notAssignedBody : m.notAssignedBodyReadOnly)}
          action={
            canChange ? (
              <Button variant="primary" onClick={() => actions.run('assign', trip)}>
                {tr(tripAction.assign)}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {truck ? (
              <ResourceBlock
                label={tr(terms.truck)}
                title={
                  <>
                    <span className="num">{truck.code}</span> <Plate vehicle={truck} />
                  </>
                }
                lines={vehicleLines(truck, live, tr, L)}
                link={{ to: path(`fleet/${truck.id}`), label: tr(m.openVehicleFile) }}
              />
            ) : null}
            {trailer ? (
              <ResourceBlock
                label={tr(terms.trailer)}
                title={
                  <>
                    <span className="num">{trailer.code}</span> <Plate vehicle={trailer} />
                  </>
                }
                lines={vehicleLines(trailer, live, tr, L)}
                link={{ to: path(`fleet/${trailer.id}`), label: tr(m.openVehicleFile) }}
              />
            ) : null}
            {driver ? (
              <ResourceBlock
                label={tr(terms.driver)}
                title={L(driver)}
                lines={driverLines(driver, live, tr)}
                link={{ to: path(`drivers?driver=${driver.id}`), label: tr(m.openDriverFile) }}
              />
            ) : null}
          </div>

          {capacityTons !== null ? (
            <ProgressBar
              value={trip.cargo.weightTons}
              max={Math.max(capacityTons, trip.cargo.weightTons)}
              tone={overweight ? 'bad' : trip.cargo.weightTons > capacityTons * 0.9 ? 'warn' : 'good'}
              label={tr(m.payloadUse, { weight: formatQuantity(trip.cargo.weightTons), capacity: formatQuantity(capacityTons) })}
              showValue={!overweight}
            />
          ) : null}

          {booked ? (
            readiness.ready ? (
              <Alert
                tone="good"
                icon={CircleCheck}
                title={tr(m.readyToDispatch)}
                action={
                  permissions.canOperate ? (
                    <Button size="sm" variant="primary" icon={TRIP_ACTION_ICON.dispatch} onClick={() => actions.run('dispatch', trip)}>
                      {tr(tripAction.dispatch)}
                    </Button>
                  ) : undefined
                }
              >
                {tr(m.checksPassedBody)}
              </Alert>
            ) : (
              <section aria-labelledby="assignment-checklist" className="flex flex-col gap-2">
                <h3 id="assignment-checklist" className="text-sm font-semibold text-ink">
                  {tr(readiness.readyWithOverride ? m.overrideNeededTitle : m.cannotDispatchTitle)}
                </h3>
                <IssueList issues={readiness.issues} />
                {readiness.readyWithOverride && permissions.canOperate ? (
                  <div>
                    <Button size="sm" icon={ShieldAlert} onClick={() => actions.run('dispatch', trip)} data-testid="assignment-override">
                      {tr(permissions.canApprove ? m.dispatchWithOverride : m.dispatchWithPin)}
                    </Button>
                  </div>
                ) : null}
              </section>
            )
          ) : null}

          {trip.dispatchOverride ? (
            <Alert tone="warn" icon={ShieldAlert} title={tr(terms.managerOverride)}>
              {tr(m.overrideRecord, {
                name: staffName(trip.dispatchOverride.by),
                time: dateTime(trip.dispatchOverride.at),
                issues: trip.dispatchOverride.issues.map((code) => tr(issueTag[code])).join(separator),
              })}
            </Alert>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

/* ----------------------------- proof of delivery --------------------------- */

function PodPanel({ trip, permissions, actions }: { trip: Trip; permissions: TripPermissions; actions: TripActionsApi }) {
  const { tr, L, dateTime } = useI18n();
  const staffName = useStaffName();
  const pod = trip.pod;
  if (trip.status === 'cancelled') return null;
  const canDeliver = permissions.canOperate && tripNextActions(trip).includes('deliver');

  return (
    <Panel
      title={tr(terms.proofOfDelivery)}
      actions={
        canDeliver ? (
          <Button size="sm" variant="primary" icon={TRIP_ACTION_ICON.deliver} onClick={() => actions.run('deliver', trip)}>
            {tr(tripAction.deliver)}
          </Button>
        ) : undefined
      }
    >
      {pod ? (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]" data-testid="pod-record">
          <KeyValue
            columns={2}
            items={[
              { label: tr(terms.receivedBy), value: L(pod, 'receiverName') },
              { label: tr(m.receivedAt), value: <span className="tabular">{dateTime(pod.receivedAt)}</span> },
              { label: tr(m.receiverId), value: pod.receiverId ? <span className="num">{pod.receiverId}</span> : '—' },
              { label: tr(m.receiverPhone), value: pod.receiverPhone ? <span className="num">{pod.receiverPhone}</span> : '—' },
              {
                label: tr(m.conditionOfGoods),
                value: <Badge tone={POD_CONDITION_TONE[pod.condition]}>{tr(podCondition[pod.condition])}</Badge>,
              },
              { label: tr(m.recordedByLabel), value: staffName(pod.recordedBy) },
              ...(L(pod, 'remarks') ? [{ label: tr(m.remarks), value: <DocText text={L(pod, 'remarks')} /> }] : []),
            ]}
          />
          <figure className="min-w-0">
            <figcaption className="mb-1.5 text-[13px] text-ink-2">{tr(terms.signature)}</figcaption>
            {pod.signature ? (
              // A signature is ink on paper: it keeps a white ground in both themes, like the pad it was drawn on.
              <img
                src={pod.signature}
                alt={tr(m.signatureOf, { name: L(pod, 'receiverName') })}
                className="h-28 w-full rounded-md border border-line object-contain p-1"
                style={{ backgroundColor: 'white' }}
                data-testid="pod-signature"
              />
            ) : (
              <p className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-[13px] text-ink-3">{tr(m.noSignature)}</p>
            )}
          </figure>
        </div>
      ) : (
        <p className="text-sm text-ink-2">{tr(isActiveTrip(trip) && trip.status !== 'dispatched' ? m.podPendingOnRoad : m.podPendingNotYet)}</p>
      )}
    </Panel>
  );
}

/* --------------------------------- shipment -------------------------------- */

function PartyBlock({ heading, party }: { heading: string; party: Party }) {
  const { L } = useI18n();
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-ink-2">{heading}</p>
      <p className="mt-0.5 text-sm font-semibold text-ink">{L(party)}</p>
      {L(party, 'address') ? <p className="text-[13px] text-ink-2">{L(party, 'address')}</p> : null}
      {party.phone ? (
        <a href={`tel:${party.phone.replace(/\s+/g, '')}`} className="num text-[13px] text-accent-ink underline-offset-2 hover:underline">
          {party.phone}
        </a>
      ) : null}
    </div>
  );
}

function ShipmentPanel({ trip, permissions }: { trip: Trip; permissions: TripPermissions }) {
  const { tr, L, dateTime, lang, duration } = useI18n();
  const route = routeBetween(trip.originId, trip.destinationId);
  const via = (route?.path ?? []).slice(1, -1);
  const origin = getLocation(trip.originId);
  const destination = getLocation(trip.destinationId);
  const separator = lang === 'ar' ? '، ' : ', ';
  const place = (location: typeof origin, id: string) =>
    location ? (
      <>
        {L(location)} <span className="font-normal text-ink-2">({tr(locationKind[location.kind])})</span>
      </>
    ) : (
      id
    );
  return (
    <Panel title={tr(m.shipmentPanel)}>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        <PartyBlock heading={tr(terms.shipper)} party={trip.shipper} />
        <PartyBlock heading={tr(terms.consignee)} party={trip.consignee} />
      </div>
      <hr className="my-4 border-line" />
      <KeyValue
        columns={3}
        items={[
          { label: tr(terms.cargo), value: L(trip.cargo, 'description') },
          { label: tr(m.cargoTypeLabel), value: tr(cargoType[trip.cargo.type]) },
          { label: tr(terms.weight), value: tr(m.weightTons, { n: formatQuantity(trip.cargo.weightTons) }) },
          { label: tr(terms.volume), value: trip.cargo.volumeCbm > 0 ? tr(m.volumeCbm, { n: formatQuantity(trip.cargo.volumeCbm) }) : '—' },
          {
            label: tr(terms.packages),
            value: trip.cargo.packages > 0 ? `${formatQuantity(trip.cargo.packages, 0)} ${tr(packageUnit[trip.cargo.packageUnit])}` : '—',
          },
          ...(permissions.canOperate || permissions.canSeeFinance
            ? [
                {
                  label: tr(m.freightChargeNet),
                  value: trip.contractId ? tr(terms.underContract) : <Money value={trip.freightCharge} />,
                },
              ]
            : []),
          { label: tr(terms.origin), value: place(origin, trip.originId) },
          { label: tr(terms.destination), value: place(destination, trip.destinationId) },
          {
            label: tr(terms.distance),
            value: (
              <>
                {tr(m.distanceKm, { n: formatQuantity(trip.distanceKm, 1) })}
                {route ? <span className="font-normal text-ink-2"> {tr(m.typicalDriving, { time: duration(route.hours * 60) })}</span> : null}
              </>
            ),
          },
          ...(via.length ? [{ label: tr(m.via), value: via.map((id) => placeName(id, lang, true)).join(separator) }] : []),
          { label: tr(terms.pickup), value: <span className="tabular">{dateTime(trip.pickupAt)}</span> },
          { label: tr(terms.promisedDelivery), value: <span className="tabular">{dateTime(trip.promisedDeliveryAt)}</span> },
          ...(trip.dispatchedAt ? [{ label: tr(m.dispatchedAt), value: <span className="tabular">{dateTime(trip.dispatchedAt)}</span> }] : []),
          ...(trip.deliveredAt ? [{ label: tr(m.deliveredAt), value: <span className="tabular">{dateTime(trip.deliveredAt)}</span> }] : []),
        ]}
      />
      {L(trip, 'notes') ? (
        <>
          <hr className="my-4 border-line" />
          <p className="text-[13px] text-ink-2">{tr(m.specialInstructions)}</p>
          <p className="mt-0.5 text-sm whitespace-pre-line text-ink">
            <DocText text={L(trip, 'notes')} />
          </p>
        </>
      ) : null}
    </Panel>
  );
}

/* ------------------------------ costs and margin --------------------------- */

function CostsPanel({ trip, permissions, actions }: { trip: Trip; permissions: TripPermissions; actions: TripActionsApi }) {
  const { tr, pct, date, num } = useI18n();
  const { path } = useWorkspace();
  const margin = useLogisticsQuery((data) => tripMargin(trip, data), [trip]);
  const fuelLogs = useLogisticsQuery((data) => data.fuelLogs.filter((log) => log.tripId === trip.id).sort((a, b) => a.date.localeCompare(b.date)), [trip.id]);
  const invoice = useLogistics((state) => (trip.invoiceId ? state.invoices.find((candidate) => candidate.id === trip.invoiceId) : undefined));
  const cancelled = trip.status === 'cancelled';
  const marginTone = margin.marginPct === null ? 'neutral' : margin.margin < 0 ? 'bad' : margin.marginPct < 15 ? 'warn' : 'good';

  return (
    <Panel
      title={tr(m.costsPanel)}
      actions={
        permissions.canEditCosts && !cancelled ? (
          <Button size="sm" icon={Pencil} onClick={() => actions.run('costs', trip)} data-testid="costs-edit">
            {tr(m.editCosts)}
          </Button>
        ) : undefined
      }
    >
      {cancelled ? (
        <p className="text-sm text-ink-2">{tr(m.cancelledNoCosts)}</p>
      ) : (
        <div className="flex flex-col gap-3" data-testid="costs-panel">
          <AmountRows
            rows={[
              {
                label: tr(terms.freightRevenue),
                value: margin.underContract ? <span className="text-ink-2">{tr(terms.underContract)}</span> : <Money value={margin.revenue} />,
              },
              {
                label: tr(terms.fuelCost),
                note: tr(margin.fuelSource === 'actual' ? terms.fuelActual : terms.fuelEstimate),
                value: <Money value={margin.fuel} />,
              },
              { label: tr(terms.driverAllowance), value: <Money value={margin.driverAllowance} /> },
              { label: tr(terms.gateFees), value: <Money value={margin.gateFees} /> },
              { label: tr(terms.maintenanceAllocation), note: tr(m.maintenanceBasis), value: <Money value={margin.maintenanceAllocation} /> },
              ...(margin.otherCosts ? [{ label: tr(terms.otherCosts), value: <Money value={margin.otherCosts} /> }] : []),
              { label: tr(terms.totalCost), value: <Money value={margin.totalCost} />, strong: true },
              // A contract trip earns its revenue through the monthly invoice: a margin of "minus its costs" would mislead.
              ...(margin.underContract
                ? []
                : [
                    {
                      label: (
                        <span className="inline-flex flex-wrap items-center gap-2">
                          {tr(terms.margin)}
                          {margin.marginPct !== null ? (
                            <Badge tone={marginTone} size="sm">
                              <span className="num">{pct(margin.marginPct)}</span>
                            </Badge>
                          ) : null}
                        </span>
                      ),
                      value: <Money value={margin.margin} />,
                      strong: true,
                    },
                  ]),
            ]}
          />
          {margin.underContract ? <p className="text-[13px] text-ink-2">{tr(m.contractMarginNote)}</p> : null}

          {fuelLogs.length > 0 ? (
            <div>
              <p className="mb-1 text-[13px] font-medium text-ink">{tr(m.linkedFuelLogs)}</p>
              <ul className="flex flex-col gap-1 text-[13px] text-ink-2">
                {fuelLogs.map((log) => (
                  <li key={log.id} className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span>
                      <span className="num">{log.number}</span> <span className="tabular">{date(log.date)}</span>
                    </span>
                    <span>
                      {tr(m.litres, { n: num(log.litres, 1) })} <Money value={log.net} plain className="ms-2" />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
            <span className="text-ink-2">{tr(m.invoiceState)}</span>
            {invoice ? (
              <Link to={path(`billing/${invoice.id}`)} className="num font-medium text-accent-ink underline-offset-2 hover:underline">
                {invoice.number}
              </Link>
            ) : trip.contractId ? (
              <span className="text-ink">{tr(terms.underContract)}</span>
            ) : isInvoiceable(trip) ? (
              <LinkButton size="sm" to={`${path('billing')}?new=1&client=${encodeURIComponent(trip.clientId)}`}>
                {tr(m.createInvoice)}
              </LinkButton>
            ) : (
              <span className="text-ink">{tr(isOpenTrip(trip) ? m.invoiceAfterDelivery : m.notInvoiced)}</span>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}

/* --------------------------------- tracking -------------------------------- */

function TrackingPanel({ trip, actions }: { trip: Trip; actions: TripActionsApi }) {
  const { tr } = useI18n();
  const copyLink = useCopyTrackingLink();
  const url = trackingUrl(trip);
  return (
    <Panel title={tr(m.trackingPanel)} subtitle={tr(m.trackingSubtitle)}>
      <div className="flex flex-wrap items-start gap-4">
        <QrCode value={url} size={112} title={tr(m.qrTitle, { waybill: trip.waybillNo })} className="shrink-0 rounded-md border border-line" />
        <div className="flex min-w-0 flex-1 basis-40 flex-col gap-2">
          <div>
            <p className="text-[13px] text-ink-2">{tr(terms.trackingCode)}</p>
            <p className="num text-base font-semibold text-ink" data-testid="tracking-code">
              {trip.trackingCode}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon={Link2} onClick={() => copyLink(trip)} data-testid="copy-tracking-link">
              {tr(m.copyTrackingLink)}
            </Button>
            <LinkButton size="sm" to={trackingPath(trip)} target="_blank" icon={SquareArrowOutUpRight}>
              {tr(m.openTrackingPage)}
            </LinkButton>
            <Button size="sm" icon={Printer} onClick={() => actions.run('print', trip)}>
              {tr(m.printWaybill)}
            </Button>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/* ---------------------------------- record --------------------------------- */

function RecordPanel({ trip }: { trip: Trip }) {
  const { tr, L, dateTime } = useI18n();
  const staffName = useStaffName();
  const contract = useLogistics((state) => (trip.contractId ? state.contracts.find((candidate) => candidate.id === trip.contractId) : undefined));
  return (
    <Panel title={tr(m.recordPanel)}>
      <KeyValue
        columns={1}
        dense
        items={[
          { label: tr(m.bookedBy), value: staffName(trip.createdBy) },
          { label: tr(common.createdAt), value: <span className="tabular">{dateTime(trip.createdAt)}</span> },
          { label: tr(common.updatedAt), value: <span className="tabular">{dateTime(trip.updatedAt)}</span> },
          { label: tr(m.updatedBy), value: staffName(trip.updatedBy) },
          ...(contract
            ? [
                {
                  label: tr(terms.contract),
                  value: (
                    <>
                      <span className="num">{contract.number}</span> {L(contract, 'title')}
                    </>
                  ),
                },
              ]
            : []),
        ]}
      />
    </Panel>
  );
}
