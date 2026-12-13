/** Vehicle file, trips: every trip the truck or trailer was assigned to, with links to the trip. */
import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Route } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { DataTable, EmptyState, Panel, type Column } from '@/core/ui';
import { getLocation, terms, TRIP_STATUSES, tripsOf, tripStatus, useLogistics, useLogisticsQuery, type Client, type Driver, type Trip, type Vehicle } from '@/sectors/logistics/data';
import { Plate, RouteLabel, TripStatusBadge } from '../components/bits';
import { m } from '../messages';

interface TripHistoryRow {
  trip: Trip;
  client: Client | undefined;
  driver: Driver | undefined;
  /** The trailer a truck pulled, or the truck that pulled this trailer. */
  partner: Vehicle | undefined;
  searchText: string;
}

export function TripsTab({ vehicle }: { vehicle: Vehicle }) {
  const { tr, L, num, dateTime } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const trips = useLogisticsQuery((data) => tripsOf(data, { vehicleId: vehicle.id }), [vehicle.id]);
  const clients = useLogistics((state) => state.clients);
  const drivers = useLogistics((state) => state.drivers);
  const vehicles = useLogistics((state) => state.vehicles);

  const rows = useMemo<TripHistoryRow[]>(() => {
    const clientById = new Map(clients.map((client) => [client.id, client]));
    const driverById = new Map(drivers.map((driver) => [driver.id, driver]));
    const vehicleById = new Map(vehicles.map((entry) => [entry.id, entry]));
    return trips.map((trip) => {
      const client = clientById.get(trip.clientId);
      const driver = trip.driverId ? driverById.get(trip.driverId) : undefined;
      const partnerId = vehicle.kind === 'truck' ? trip.trailerId : trip.truckId;
      const partner = partnerId ? vehicleById.get(partnerId) : undefined;
      const origin = getLocation(trip.originId);
      const destination = getLocation(trip.destinationId);
      return {
        trip,
        client,
        driver,
        partner,
        searchText: [
          trip.waybillNo,
          client?.name_ar,
          client?.name_en,
          driver?.name_ar,
          driver?.name_en,
          partner?.plate_ar,
          partner?.plate_en,
          origin?.name_ar,
          origin?.name_en,
          destination?.name_ar,
          destination?.name_en,
        ]
          .filter(Boolean)
          .join(' '),
      };
    });
  }, [trips, clients, drivers, vehicles, vehicle.kind]);

  const columns = useMemo<Column<TripHistoryRow>[]>(
    () => [
      {
        key: 'waybill',
        header: tr(m.colWaybill),
        cell: ({ trip }) => (
          <Link to={path(`trips/${trip.id}`)} className="num rounded-sm font-medium text-accent-ink hover:underline">
            {trip.waybillNo}
          </Link>
        ),
        sortValue: ({ trip }) => trip.waybillNo,
      },
      {
        key: 'pickup',
        header: tr(m.colPickup),
        cell: ({ trip }) => <span className="tabular whitespace-nowrap">{dateTime(trip.pickupAt)}</span>,
        sortValue: ({ trip }) => trip.pickupAt,
      },
      {
        key: 'route',
        header: tr(m.colRoute),
        cell: ({ trip }) => <RouteLabel originId={trip.originId} destinationId={trip.destinationId} short className="max-w-56" />,
        sortValue: ({ trip }) => `${trip.originId} ${trip.destinationId}`,
      },
      {
        key: 'client',
        header: tr(m.colClient),
        hideBelow: 'md',
        cell: ({ client }) => (
          <span className="block max-w-44 truncate" title={client ? L(client) : undefined}>
            {client ? L(client) : '—'}
          </span>
        ),
        sortValue: ({ client }) => (client ? L(client) : ''),
      },
      {
        key: 'driver',
        header: tr(terms.driver),
        cell: ({ driver }) => (
          <span className="line-clamp-2 max-w-32 min-w-24" title={driver ? L(driver) : undefined}>
            {driver ? L(driver) : '—'}
          </span>
        ),
        sortValue: ({ driver }) => (driver ? L(driver) : ''),
      },
      {
        key: 'partner',
        header: tr(vehicle.kind === 'truck' ? terms.trailer : terms.truck),
        hideBelow: 'lg',
        cell: ({ partner }) => (partner ? <Plate vehicle={partner} /> : <span className="text-ink-3">—</span>),
        sortValue: ({ partner }) => partner?.code ?? '',
      },
      {
        key: 'distance',
        header: tr(m.colDistance),
        align: 'end',
        cell: ({ trip }) => <span className="num">{num(trip.distanceKm, trip.distanceKm % 1 ? 1 : 0)}</span>,
        sortValue: ({ trip }) => trip.distanceKm,
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ trip }) => <TripStatusBadge status={trip.status} size="sm" />,
        sortValue: ({ trip }) => TRIP_STATUSES.indexOf(trip.status),
      },
    ],
    [tr, L, num, dateTime, path, vehicle.kind],
  );

  return (
    <Panel title={tr(m.tripsTabTitle)} padding="none">
      <DataTable
        bare
        caption={tr(m.tripsTabTitle)}
        rows={rows}
        rowKey={(row) => row.trip.id}
        columns={columns}
        onRowClick={(row) => navigate(path(`trips/${row.trip.id}`))}
        search={{ placeholder: tr(m.searchTrips), text: (row) => row.searchText }}
        csv={{
          filename: `trips-${vehicle.code}.csv`,
          headers: [tr(m.colWaybill), tr(m.colPickup), tr(terms.origin), tr(terms.destination), tr(m.colClient), tr(terms.driver), tr(m.colDistance), tr(common.status)],
          row: ({ trip, client, driver }) => [
            trip.waybillNo,
            dateTime(trip.pickupAt),
            L(getLocation(trip.originId)),
            L(getLocation(trip.destinationId)),
            client ? L(client) : '',
            driver ? L(driver) : '',
            trip.distanceKm,
            tr(tripStatus[trip.status]),
          ],
        }}
        empty={<EmptyState icon={Route} title={tr(m.tripsTabEmptyTitle)} description={tr(m.tripsTabEmptyBody)} />}
      />
    </Panel>
  );
}
