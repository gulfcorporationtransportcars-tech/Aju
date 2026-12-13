/**
 * Drivers registry: every driver with his licence, permits, status, current
 * trip and delivery record of the last 30 days.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, CalendarCheck, CalendarOff, CircleCheck, FolderOpen, IdCard, MoreHorizontal, Pencil, Plus, RefreshCw, SearchX, ShieldAlert, Truck, UserPlus, Users } from 'lucide-react';
import { todayISO } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import { useQueryParams } from '@/core/lib/query';
import { Button, cn, DataTable, DropdownMenu, EmptyState, ExpiryBadge, IconButton, LinkButton, PageHeader, Select, StatTile, useToast, type Column } from '@/core/ui';
import {
  DRIVER_STATUSES,
  driverStatus,
  errorMessage,
  expiryStatusOn,
  licenseClass,
  nationalityLabel,
  setDriverStatus,
  type Driver,
  type DriverDocumentType,
  type DriverStatus,
} from '@/sectors/logistics/data';
import { driverRenewalTarget, RenewDocumentDialog } from '@/sectors/logistics/shared';
import { DriverStatusBadge, NoDispatchBadge, RouteLabel, STACK_END } from './components/bits';
import { DriverDrawer } from './components/DriverDrawer';
import { DriverFormDrawer } from './components/DriverFormDrawer';
import { useDriverRows, useFleetPermissions } from './hooks';
import { csvMoney, needsRenewal, type DriverRow } from './lib';
import { m } from './messages';

type Active = { kind: 'add' } | { kind: 'view' | 'edit'; driverId: string } | { kind: 'renew'; driverId: string; type: DriverDocumentType } | null;
type AttentionFilter = 'all' | 'attention';

export default function DriversPage() {
  const { tr, L, lang, pct } = useI18n();
  const { path } = useWorkspace();
  const toast = useToast();
  const [params, patchQuery] = useQueryParams();
  const { canManage } = useFleetPermissions();
  useDocumentTitle(tr(m.driversTitle));

  const rows = useDriverRows();
  const today = todayISO();
  // `drivers?driver=<id>` (from the compliance register or the dashboard) opens that driver's file.
  const [active, setActive] = useState<Active>(() => {
    const linked = params.get('driver');
    return linked && rows.some((row) => row.driver.id === linked) ? { kind: 'view', driverId: linked } : null;
  });
  const linkedDriver = params.get('driver');
  useEffect(() => {
    if (linkedDriver === null) return;
    // A link followed while the page is already open; the parameter is then dropped so a reload does not reopen the file.
    if (rows.some((row) => row.driver.id === linkedDriver)) setActive({ kind: 'view', driverId: linkedDriver });
    patchQuery({ driver: '' });
  }, [linkedDriver, rows, patchQuery]);
  const activeRow = active && active.kind !== 'add' ? rows.find((row) => row.driver.id === active.driverId) : undefined;

  /* --------------------------------- filters --------------------------------- */
  const statusParam = params.get('status');
  const status: DriverStatus | '' = DRIVER_STATUSES.includes(statusParam as DriverStatus) ? (statusParam as DriverStatus) : '';
  const attention: AttentionFilter = params.get('show') === 'attention' ? 'attention' : 'all';
  // Each change patches the live address, so two changes made in quick succession both survive.
  const setFilter = (patch: { status?: DriverStatus | ''; show?: AttentionFilter }) => {
    const query: Record<string, string> = {};
    if (patch.status !== undefined) query.status = patch.status;
    if (patch.show !== undefined) query.show = patch.show === 'all' ? '' : patch.show;
    patchQuery(query);
  };
  const filtered = status !== '' || attention !== 'all';
  const visible = useMemo(
    () => rows.filter((row) => (status === '' || row.driver.status === status) && (attention === 'all' || needsRenewal(row.worstDocument))),
    [rows, status, attention],
  );

  const summary = useMemo(() => {
    const counts = { available: 0, onTrip: 0, onLeave: 0, documents: 0, licences: 0, blocked: 0 };
    for (const row of rows) {
      if (row.driver.status === 'available') counts.available += 1;
      else if (row.driver.status === 'on_trip') counts.onTrip += 1;
      else counts.onLeave += 1;
      if (needsRenewal(row.worstDocument)) counts.documents += 1;
      if (expiryStatusOn(row.driver.licenseExpiry, today) !== 'ok') counts.licences += 1;
      if (!row.licenceValid) counts.blocked += 1;
    }
    return counts;
  }, [rows, today]);

  const toggleLeave = useCallback(
    (driver: Driver) => {
      const next = driver.status === 'on_leave' ? 'available' : 'on_leave';
      const result = setDriverStatus(driver.id, next);
      if (result.ok) toast.success(tr(next === 'on_leave' ? m.driverOnLeave : m.driverAvailable, { name: L(driver) }));
      else toast.error(tr(errorMessage(result.error)));
    },
    [tr, L, toast],
  );

  /* ---------------------------------- columns -------------------------------- */
  const columns = useMemo<Column<DriverRow>[]>(() => {
    const list: Column<DriverRow>[] = [
      {
        key: 'driver',
        header: tr(m.colDriver),
        cell: ({ driver }) => (
          <span className="flex max-w-56 min-w-36 flex-col">
            <span className="truncate font-medium" title={`${driver.name_en}\n${driver.name_ar}`}>
              {L(driver)}
            </span>
            <span className="truncate text-[13px] text-ink-2">
              <span className="num">{driver.code}</span>
              {lang === 'ar' ? '، ' : ', '}
              {tr(nationalityLabel(driver.nationality))}
            </span>
            {driver.phone ? <span className="num text-[13px] text-ink-2">{driver.phone}</span> : null}
          </span>
        ),
        sortValue: ({ driver }) => L(driver),
      },
      {
        key: 'licence',
        header: tr(m.colLicence),
        cell: ({ driver, licenceValid }) => (
          <span className="flex min-w-36 flex-col items-start gap-0.5">
            <span className="num">{driver.licenseNo}</span>
            <span className="text-[13px] text-ink-2">{tr(licenseClass[driver.licenseClass])}</span>
            <ExpiryBadge date={driver.licenseExpiry} size="sm" />
            {licenceValid ? null : <NoDispatchBadge subject="driver" size="sm" />}
          </span>
        ),
        sortValue: ({ driver }) => driver.licenseExpiry,
      },
      {
        key: 'idCard',
        header: tr(m.colIdCard),
        cell: ({ driver }) => <ExpiryBadge date={driver.idCardExpiry} size="sm" />,
        sortValue: ({ driver }) => driver.idCardExpiry,
      },
      {
        key: 'portPass',
        header: tr(m.colPortPass),
        cell: ({ driver }) =>
          driver.portPassExpiry ? <ExpiryBadge date={driver.portPassExpiry} size="sm" /> : <span className="text-[13px] whitespace-nowrap text-ink-3">{tr(m.noPortPass)}</span>,
        sortValue: ({ driver }) => driver.portPassExpiry,
      },
      {
        key: 'status',
        header: tr(common.status),
        cell: ({ driver }) => <DriverStatusBadge status={driver.status} />,
        sortValue: ({ driver }) => DRIVER_STATUSES.indexOf(driver.status),
      },
      {
        key: 'trip',
        header: tr(m.colCurrentTrip),
        cell: ({ currentTrip }) =>
          currentTrip ? (
            <span className="flex max-w-40 min-w-28 flex-col">
              <Link to={path(`trips/${currentTrip.id}`)} className="num w-fit rounded-sm font-medium text-accent-ink hover:underline">
                {currentTrip.waybillNo}
              </Link>
              <RouteLabel originId={currentTrip.originId} destinationId={currentTrip.destinationId} short wrap className="text-[13px] text-ink-2" />
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ currentTrip }) => currentTrip?.waybillNo ?? '',
      },
      {
        key: 'deliveries',
        header: tr(m.colDeliveries),
        align: 'end',
        cell: ({ stats }) => (
          <span className={STACK_END}>
            <span className="num font-medium">{stats.trips}</span>
            {stats.onTimePct !== null ? (
              <span className={cn('text-[13px]', stats.onTimePct < 80 ? 'font-medium text-warn' : 'text-ink-2')}>{tr(m.onTimeShare, { pct: ltr(pct(stats.onTimePct, 0)) })}</span>
            ) : null}
          </span>
        ),
        sortValue: ({ stats }) => stats.trips,
      },
    ];
    if (canManage) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: ({ driver }) => (
          <DropdownMenu
            label={tr(m.rowActions, { name: L(driver) })}
            trigger={<IconButton icon={MoreHorizontal} size="sm" label={tr(m.rowActions, { name: L(driver) })} />}
            items={[
              { id: 'view', label: tr(m.driverFileTitle), icon: FolderOpen, onSelect: () => setActive({ kind: 'view', driverId: driver.id }) },
              { id: 'edit', label: tr(m.editDriver), icon: Pencil, onSelect: () => setActive({ kind: 'edit', driverId: driver.id }) },
              { separator: true },
              { id: 'licence', label: tr(m.renewLicence), icon: RefreshCw, onSelect: () => setActive({ kind: 'renew', driverId: driver.id, type: 'driving_license' }) },
              { id: 'card', label: tr(m.renewIdCard), icon: IdCard, onSelect: () => setActive({ kind: 'renew', driverId: driver.id, type: 'id_card' }) },
              {
                id: 'pass',
                label: tr(driver.portPassExpiry ? m.renewPortPass : m.issuePortPass),
                icon: RefreshCw,
                onSelect: () => setActive({ kind: 'renew', driverId: driver.id, type: 'port_pass' }),
              },
              { separator: true },
              {
                id: 'leave',
                label: tr(driver.status === 'on_leave' ? m.markAvailable : m.markOnLeave),
                icon: driver.status === 'on_leave' ? CalendarCheck : CalendarOff,
                onSelect: () => toggleLeave(driver),
              },
            ]}
          />
        ),
      });
    }
    return list;
  }, [tr, L, lang, pct, path, canManage, toggleLeave]);

  const csv = useMemo(
    () => ({
      filename: `drivers-${today}.csv`,
      headers: [
        tr(m.staffNo),
        tr(m.csvNameEn),
        tr(m.csvNameAr),
        tr(m.colNationality),
        tr(common.phone),
        tr(m.fLicenceNo),
        tr(m.csvLicenceClass),
        tr(m.colLicenceExpiry),
        tr(m.csvIdCardNo),
        tr(m.csvIdCardExpiry),
        tr(m.csvPortPassExpiry),
        tr(common.status),
        tr(m.colCurrentTrip),
        tr(m.colTrips30),
        tr(m.csvOnTimePct),
        tr(m.csvAllowancePerTrip),
        tr(m.csvAllowancePerKm),
        tr(m.csvCanDispatch),
      ],
      row: ({ driver, currentTrip, stats, licenceValid }: DriverRow) => [
        driver.code,
        driver.name_en,
        driver.name_ar,
        tr(nationalityLabel(driver.nationality)),
        driver.phone,
        driver.licenseNo,
        tr(licenseClass[driver.licenseClass]),
        driver.licenseExpiry,
        driver.idCardNo,
        driver.idCardExpiry ?? '',
        driver.portPassExpiry ?? '',
        tr(driverStatus[driver.status]),
        currentTrip?.waybillNo ?? '',
        stats.trips,
        stats.onTimePct !== null ? Math.round(stats.onTimePct) : '',
        csvMoney(driver.allowance.perTrip),
        csvMoney(driver.allowance.perKm),
        tr(licenceValid ? common.yes : common.no),
      ],
    }),
    [tr, today],
  );

  const toggleStatus = (value: DriverStatus) => setFilter({ status: status === value ? '' : value, show: 'all' });
  const activeTile = 'border-accent bg-accent-soft/40 hover:border-accent';

  return (
    <>
      <PageHeader
        title={tr(m.driversTitle)}
        subtitle={tr(m.driversSubtitle)}
        actions={
          <>
            <LinkButton to={path('compliance')} icon={ShieldAlert}>
              {tr(m.complianceLink)}
            </LinkButton>
            {canManage ? (
              <Button variant="primary" icon={UserPlus} onClick={() => setActive({ kind: 'add' })}>
                {tr(m.addDriver)}
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label={tr(m.tileDriversAvailable)}
          value={summary.available}
          hint={tr(m.tileDriversAvailableHint, { n: rows.length })}
          icon={CircleCheck}
          tone="good"
          onClick={() => toggleStatus('available')}
          className={cn(status === 'available' && activeTile)}
        />
        <StatTile
          label={tr(m.tileDriversOnTrip)}
          value={summary.onTrip}
          icon={Truck}
          tone="accent"
          onClick={() => toggleStatus('on_trip')}
          className={cn(status === 'on_trip' && activeTile)}
        />
        <StatTile
          label={tr(m.tileDriversOnLeave)}
          value={summary.onLeave}
          icon={CalendarOff}
          tone="neutral"
          onClick={() => toggleStatus('on_leave')}
          className={cn(status === 'on_leave' && activeTile)}
        />
        <StatTile
          label={tr(m.tileDriverDocuments)}
          value={summary.documents}
          hint={tr(m.tileDriverDocumentsHint, { n: summary.licences })}
          icon={IdCard}
          tone={summary.documents > 0 ? 'warn' : 'good'}
          onClick={() => setFilter({ show: attention === 'attention' ? 'all' : 'attention', status: '' })}
          className={cn(attention === 'attention' && activeTile)}
        />
        <StatTile
          className="col-span-2 md:col-span-1"
          label={tr(m.tileDriversBlocked)}
          value={summary.blocked}
          hint={tr(m.tileDriversBlockedHint)}
          icon={Ban}
          tone={summary.blocked > 0 ? 'bad' : 'good'}
        />
      </div>

      <DataTable
        caption={tr(m.driversTitle)}
        rows={visible}
        rowKey={(row) => row.driver.id}
        columns={columns}
        onRowClick={(row) => setActive({ kind: 'view', driverId: row.driver.id })}
        search={{ placeholder: tr(m.searchDrivers), text: (row) => row.searchText }}
        rowClassName={(row) => (row.licenceValid ? undefined : 'bg-bad-soft/30')}
        toolbar={
          <>
            <Select
              aria-label={tr(m.filterStatus)}
              className="w-full sm:w-44"
              value={status}
              onChange={(value) => setFilter({ status: value as DriverStatus | '' })}
              options={[{ value: '', label: tr(m.allStatuses) }, ...DRIVER_STATUSES.map((value) => ({ value, label: tr(driverStatus[value]) }))]}
            />
            <Select
              aria-label={tr(m.filterAttention)}
              className="w-full sm:w-60"
              value={attention}
              onChange={(value) => setFilter({ show: value as AttentionFilter })}
              options={[
                { value: 'all', label: tr(m.driverFilterAll) },
                { value: 'attention', label: tr(m.driverFilterAttention) },
              ]}
            />
            {filtered ? (
              <Button variant="ghost" size="sm" onClick={() => setFilter({ status: '', show: 'all' })}>
                {tr(m.clearFilters)}
              </Button>
            ) : null}
          </>
        }
        csv={csv}
        pageSize={20}
        empty={
          rows.length === 0 ? (
            <EmptyState
              icon={Users}
              title={tr(m.noDriversTitle)}
              description={tr(m.noDriversBody)}
              action={
                canManage ? (
                  <Button variant="primary" icon={Plus} onClick={() => setActive({ kind: 'add' })}>
                    {tr(m.addDriver)}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              icon={SearchX}
              title={tr(m.noDriverMatchTitle)}
              description={tr(m.noDriverMatchBody)}
              action={
                <Button size="sm" onClick={() => setFilter({ status: '', show: 'all' })}>
                  {tr(m.clearFilters)}
                </Button>
              }
            />
          )
        }
      />

      {active?.kind === 'add' ? <DriverFormDrawer open onClose={() => setActive(null)} /> : null}
      {active?.kind === 'edit' && activeRow ? <DriverFormDrawer open driver={activeRow.driver} onClose={() => setActive(null)} /> : null}
      {active?.kind === 'renew' && activeRow ? (
        <RenewDocumentDialog key={`${activeRow.driver.id}-${active.type}`} open target={driverRenewalTarget(activeRow.driver, active.type)} onClose={() => setActive(null)} />
      ) : null}
      {active?.kind === 'view' && activeRow ? (
        <DriverDrawer
          row={activeRow}
          canManage={canManage}
          onClose={() => setActive(null)}
          onEdit={() => setActive({ kind: 'edit', driverId: activeRow.driver.id })}
          onRenew={(type) => setActive({ kind: 'renew', driverId: activeRow.driver.id, type })}
          onToggleLeave={() => {
            // The confirmation toast lands where the drawer's buttons are, so the drawer steps aside.
            toggleLeave(activeRow.driver);
            setActive(null);
          }}
        />
      ) : null}
    </>
  );
}
