/** Driver file: who he is, his licence and permits with renewal, his allowance rule and his recent deliveries. */
import { Link } from 'react-router-dom';
import { CalendarCheck, CalendarOff, Pencil, RefreshCw } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Alert, Button, Drawer, ExpiryBadge, KeyValue, Money } from '@/core/ui';
import {
  documentType,
  DRIVER_DOCUMENT_TYPES,
  errorMessage,
  licenseClass,
  nationalityLabel,
  tripsOf,
  useLogisticsQuery,
  type DriverDocumentType,
} from '@/sectors/logistics/data';
import type { DriverRow } from '../lib';
import { m } from '../messages';
import { DriverStatusBadge, NoDispatchBadge, Plate, RouteLabel, TripStatusBadge } from './bits';
import { driverDocumentOf } from '@/sectors/logistics/shared';

export interface DriverDrawerProps {
  row: DriverRow;
  canManage: boolean;
  onClose: () => void;
  onEdit: () => void;
  onRenew: (type: DriverDocumentType) => void;
  onToggleLeave: () => void;
}

export function DriverDrawer({ row, canManage, onClose, onEdit, onRenew, onToggleLeave }: DriverDrawerProps) {
  const { tr, L, lang, num, pct, dateTime } = useI18n();
  const { path } = useWorkspace();
  const { driver, stats, vehicle, currentTrip } = row;
  const recent = useLogisticsQuery((data) => tripsOf(data, { driverId: driver.id }).slice(0, 5), [driver.id]);
  const otherName = lang === 'ar' ? driver.name_en : driver.name_ar;

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={L(driver)}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <span className="num">{driver.code}</span>
          <DriverStatusBadge status={driver.status} size="sm" />
          {row.licenceValid ? null : <NoDispatchBadge subject="driver" size="sm" />}
        </span>
      }
      footer={
        canManage ? (
          <>
            {driver.status === 'on_trip' ? null : (
              <Button icon={driver.status === 'on_leave' ? CalendarCheck : CalendarOff} onClick={onToggleLeave}>
                {tr(driver.status === 'on_leave' ? m.markAvailable : m.markOnLeave)}
              </Button>
            )}
            <Button variant="primary" icon={Pencil} onClick={onEdit}>
              {tr(m.editDriver)}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>{tr(common.close)}</Button>
        )
      }
    >
      <div className="flex flex-col gap-6">
        {row.licenceValid ? null : <Alert tone="bad">{tr(errorMessage('license_expired'))}</Alert>}

        <KeyValue
          columns={2}
          items={[
            { label: tr(lang === 'ar' ? common.nameEn : common.nameAr), value: <span dir="auto">{otherName || '—'}</span> },
            { label: tr(m.fNationality), value: tr(nationalityLabel(driver.nationality)) },
            { label: tr(common.phone), value: driver.phone ? <span className="num">{driver.phone}</span> : '—' },
            {
              label: tr(m.usualTruck),
              value: vehicle ? (
                <Link to={path(`fleet/${vehicle.id}`)} className="rounded-sm text-accent-ink hover:underline">
                  <Plate vehicle={vehicle} /> <span className="font-normal text-ink-2">{L(vehicle)}</span>
                </Link>
              ) : (
                tr(m.notAssigned)
              ),
            },
            {
              label: tr(m.colCurrentTrip),
              value: currentTrip ? (
                <Link to={path(`trips/${currentTrip.id}`)} className="num rounded-sm text-accent-ink hover:underline">
                  {currentTrip.waybillNo}
                </Link>
              ) : (
                tr(m.noCurrentTrip)
              ),
            },
            { label: tr(m.fLicenceClass), value: tr(licenseClass[driver.licenseClass]) },
          ]}
        />

        <section>
          <h3 className="text-[15px] font-semibold text-ink">{tr(m.driverDocuments)}</h3>
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {DRIVER_DOCUMENT_TYPES.map((type) => {
              const document = driverDocumentOf(driver, type);
              return (
                <li key={type} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm font-medium text-ink">{tr(documentType[type])}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
                      {document.number ? <span className="num">{document.number}</span> : null}
                      {document.expiry ? <ExpiryBadge date={document.expiry} showDate size="sm" /> : <span>{tr(type === 'port_pass' ? m.noPortPass : m.notRecorded)}</span>}
                    </p>
                  </div>
                  {canManage ? (
                    <Button size="sm" icon={RefreshCw} onClick={() => onRenew(type)} aria-label={tr(m.renewDocumentTitle, { document: tr(documentType[type]) })}>
                      {tr(document.expiry ? m.renew : common.add)}
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        <section>
          <h3 className="text-[15px] font-semibold text-ink">{tr(m.driverRecord)}</h3>
          <KeyValue
            className="mt-2"
            columns={4}
            items={[
              { label: tr(m.recordTrips), value: <span className="num">{stats.trips}</span> },
              { label: tr(m.recordOnTime), value: <span className="num">{stats.onTimePct !== null ? pct(stats.onTimePct, 0) : '—'}</span> },
              { label: tr(m.recordLate), value: <span className="num">{stats.late}</span> },
              { label: tr(m.recordDistance), value: tr(m.kmValue, { n: num(stats.distanceKm, stats.distanceKm % 1 ? 1 : 0) }) },
            ]}
          />
          {stats.lastDeliveredAt ? (
            <p className="mt-3 text-[13px] text-ink-2">
              {tr(m.recordLastDelivery)}: <span className="tabular text-ink">{dateTime(stats.lastDeliveredAt)}</span>
            </p>
          ) : null}
        </section>

        <section>
          <h3 className="text-[15px] font-semibold text-ink">{tr(m.driverAllowance)}</h3>
          <KeyValue
            className="mt-2"
            columns={2}
            items={[
              { label: tr(m.allowancePerTrip), value: <Money value={driver.allowance.perTrip} /> },
              { label: tr(m.allowancePerKm), value: <Money value={driver.allowance.perKm} /> },
            ]}
          />
          <p className="mt-2 text-[13px] text-ink-2">{tr(m.allowanceHint)}</p>
        </section>

        <section>
          <h3 className="text-[15px] font-semibold text-ink">{tr(m.recentTrips)}</h3>
          {recent.length === 0 ? (
            <p className="mt-2 text-sm text-ink-2">{tr(m.noRecentTrips)}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
              {recent.map((trip) => (
                <li key={trip.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2.5">
                  <div className="min-w-0 flex-1 basis-48">
                    <Link to={path(`trips/${trip.id}`)} className="num rounded-sm text-sm font-medium text-accent-ink hover:underline">
                      {trip.waybillNo}
                    </Link>
                    <p className="mt-0.5 text-[13px] text-ink-2">
                      <RouteLabel originId={trip.originId} destinationId={trip.destinationId} />
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <TripStatusBadge status={trip.status} size="sm" />
                    <span className="tabular text-[13px] text-ink-2">{dateTime(trip.deliveredAt ?? trip.pickupAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Drawer>
  );
}
