/**
 * Compliance alerts — one register of every expiring document of the fleet
 * and the drivers: summary by state, filters (state, document type, holder),
 * a sortable table with CSV export, and renewal for the roles that keep the
 * papers. Holders that dispatch refuses are marked "cannot be dispatched".
 *
 * The filters live in the address (`?state=expired&type=mulkiya&holder=vehicle&id=…`),
 * so the dashboard's counts open the register already filtered.
 */
import { useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Ban, CircleCheck, CircleX, FilterX, IdCard, RefreshCw, ShieldCheck, TriangleAlert, Truck, Users, type LucideIcon } from 'lucide-react';
import { todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { useDocumentTitle } from '@/core/lib/hooks';
import type { Msg } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  cn,
  Combobox,
  DataTable,
  EmptyState,
  ExpiryBadge,
  LinkButton,
  PageHeader,
  Panel,
  SegmentedControl,
  Select,
  StatTile,
  type Column,
  type ComboOption,
  type Tone,
} from '@/core/ui';
import {
  DRIVER_DOCUMENT_TYPES,
  documentType,
  expiryLabel,
  useLogistics,
  useLogisticsQuery,
  VEHICLE_DOCUMENT_TYPES,
  type ComplianceDocType,
} from '@/sectors/logistics/data';
import { RenewDialog } from './components/RenewDialog';
import { useDashboardPermissions } from './hooks';
import {
  blockedHolders,
  buildComplianceRows,
  filterComplianceRows,
  hasComplianceFilters,
  NO_COMPLIANCE_FILTERS,
  STATE_FILTERS,
  summariseCompliance,
  type BlockReason,
  type ComplianceFilters,
  type ComplianceRow,
  type HolderKindFilter,
  type StateFilter,
} from './lib';
import { m } from './messages';

const DOC_TYPES: readonly ComplianceDocType[] = [...VEHICLE_DOCUMENT_TYPES, ...DRIVER_DOCUMENT_TYPES];
const HOLDER_KINDS: readonly HolderKindFilter[] = ['all', 'vehicle', 'driver'];

const STATE_TILES: readonly { state: Exclude<StateFilter, ''>; label: Msg; tone: Tone; icon: LucideIcon }[] = [
  { state: 'expired', label: m.compTileExpired, tone: 'bad', icon: CircleX },
  { state: 'critical', label: m.compTileCritical, tone: 'bad', icon: TriangleAlert },
  { state: 'warning', label: m.compTileWarning, tone: 'warn', icon: TriangleAlert },
  { state: 'ok', label: m.compTileValid, tone: 'good', icon: CircleCheck },
  { state: 'blocked', label: m.compTileBlocked, tone: 'bad', icon: Ban },
];

const REASON: Record<BlockReason, Msg> = {
  mulkiya: m.compReasonMulkiya,
  insurance: m.compReasonInsurance,
  driving_license: m.compReasonLicence,
};

/** The label of a state in the filter list: the expiry wording of the sector, plus "cannot be dispatched". */
const stateLabel = (state: Exclude<StateFilter, ''>): Msg => (state === 'blocked' ? m.compTileBlocked : expiryLabel[state]);

export default function CompliancePage() {
  const { tr, L, date } = useI18n();
  const { path } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { canManageFleet } = useDashboardPermissions();
  const today = todayISO();
  const [renewKey, setRenewKey] = useState<string | null>(null);
  useDocumentTitle(tr(m.compTitle));

  const vehicles = useLogistics((state) => state.vehicles);
  const drivers = useLogistics((state) => state.drivers);
  const rows = useLogisticsQuery((data) => buildComplianceRows(data, today), [today]);
  const blocked = useLogisticsQuery((data) => blockedHolders(data, today), [today]);
  const summary = useMemo(() => summariseCompliance(rows, blocked), [rows, blocked]);

  /* --------------------------------- filters --------------------------------- */
  const holderOptions = useMemo<ComboOption[]>(
    () => [
      ...vehicles.map((vehicle) => ({ value: vehicle.id, label: L(vehicle, 'plate'), hint: `${vehicle.code} ${L(vehicle)}` })),
      ...drivers.map((driver) => ({ value: driver.id, label: L(driver), hint: driver.code })),
    ],
    [vehicles, drivers, L],
  );
  const requested = { state: params.get('state'), type: params.get('type'), holder: params.get('holder'), id: params.get('id') };
  const filters = useMemo<ComplianceFilters>(
    () => ({
      state: STATE_FILTERS.includes(requested.state as Exclude<StateFilter, ''>) ? (requested.state as StateFilter) : '',
      docType: DOC_TYPES.includes(requested.type as ComplianceDocType) ? (requested.type as ComplianceDocType) : '',
      holderKind: HOLDER_KINDS.includes(requested.holder as HolderKindFilter) ? (requested.holder as HolderKindFilter) : 'all',
      holderId: holderOptions.some((option) => option.value === requested.id) ? requested.id : null,
    }),
    [requested.state, requested.type, requested.holder, requested.id, holderOptions],
  );
  // The address is the source of truth; the ref lets two changes made before the next render build on each other.
  const latest = useRef(filters);
  latest.current = filters;
  const setFilters = (patch: Partial<ComplianceFilters>) => {
    const next = { ...latest.current, ...patch };
    // One specific holder makes the vehicles / drivers switch redundant.
    if (patch.holderId) next.holderKind = 'all';
    if (patch.holderKind && patch.holderKind !== 'all') next.holderId = null;
    const query: Record<string, string> = {};
    if (next.state) query.state = next.state;
    if (next.docType) query.type = next.docType;
    if (next.holderKind !== 'all') query.holder = next.holderKind;
    if (next.holderId) query.id = next.holderId;
    latest.current = next;
    setParams(query, { replace: true });
  };
  const clearFilters = () => {
    latest.current = NO_COMPLIANCE_FILTERS;
    setParams({}, { replace: true });
  };
  const filtered = useMemo(() => filterComplianceRows(rows, filters), [rows, filters]);
  const filtering = hasComplianceFilters(filters);
  const renewing = renewKey ? rows.find((row) => row.key === renewKey) : undefined;

  /* ---------------------------------- table ---------------------------------- */
  const columns = useMemo<Column<ComplianceRow>[]>(() => {
    const identity = (row: ComplianceRow) =>
      row.ownerKind === 'vehicle' ? (
        <>
          <p className="font-medium text-ink">
            <span className="num">{L(row, 'plate')}</span>
          </p>
          <p className="text-[13px] text-ink-2">{L(row, 'ownerName')}</p>
        </>
      ) : (
        <p className="font-medium text-ink">{L(row, 'ownerName')}</p>
      );
    const list: Column<ComplianceRow>[] = [
      {
        key: 'holder',
        header: tr(m.compColHolder),
        sortValue: (row) => row.ownerCode,
        cell: (row) => {
          const HolderIcon = row.ownerKind === 'vehicle' ? Truck : IdCard;
          return (
            <div className="flex flex-col items-start gap-1">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <HolderIcon className="size-4 shrink-0 text-ink-3" role="img" aria-label={tr(row.ownerKind === 'vehicle' ? m.csvHolderVehicle : m.csvHolderDriver)} />
                <span className="num font-medium text-ink">{row.ownerCode}</span>
              </span>
              {row.holderBlocked ? (
                <Badge tone="bad" icon={Ban} size="sm">
                  {tr(row.ownerKind === 'vehicle' ? m.compBlockedVehicle : m.compBlockedDriver)}
                </Badge>
              ) : null}
              {/* On a phone the other columns are folded into this one, so a row reads without scrolling sideways. */}
              <div className="min-w-36 sm:hidden">
                {identity(row)}
                <p className="mt-1 text-[13px] text-ink">{tr(documentType[row.docType])}</p>
                <p className="text-[13px] text-ink-2">{tr(m.compExpiresOn, { date: date(row.expiryDate) })}</p>
              </div>
            </div>
          );
        },
      },
      {
        key: 'identity',
        header: tr(m.compColIdentity),
        hideBelow: 'sm',
        sortValue: (row) => (row.ownerKind === 'vehicle' ? L(row, 'plate') : L(row, 'ownerName')),
        cell: (row) => <div className="min-w-32">{identity(row)}</div>,
      },
      {
        key: 'document',
        header: tr(m.compColDocument),
        hideBelow: 'sm',
        sortValue: (row) => tr(documentType[row.docType]),
        cell: (row) => <span className="inline-block min-w-36">{tr(documentType[row.docType])}</span>,
      },
      {
        key: 'number',
        header: tr(m.compColNumber),
        hideBelow: 'sm',
        sortValue: (row) => row.number,
        cell: (row) => (row.number ? <span className="num">{row.number}</span> : <span className="text-ink-3">—</span>),
      },
      {
        key: 'issued',
        header: tr(m.compColIssued),
        hideBelow: 'lg',
        sortValue: (row) => row.issueDate,
        cell: (row) => (row.issueDate ? <span className="tabular whitespace-nowrap">{date(row.issueDate)}</span> : <span className="text-ink-3">—</span>),
      },
      {
        key: 'expires',
        header: tr(m.compColExpires),
        hideBelow: 'sm',
        sortValue: (row) => row.expiryDate,
        cell: (row) => <span className="tabular whitespace-nowrap">{date(row.expiryDate)}</span>,
      },
      {
        key: 'left',
        header: tr(m.compColLeft),
        sortValue: (row) => row.daysLeft,
        cell: (row) => <ExpiryBadge date={row.expiryDate} />,
      },
    ];
    if (canManageFleet) {
      list.push({
        key: 'actions',
        header: tr(m.renew),
        align: 'end',
        cell: (row) => (
          <Button
            size="sm"
            icon={RefreshCw}
            className="max-sm:gap-0 max-sm:px-2"
            onClick={() => setRenewKey(row.key)}
            aria-label={tr(m.renewAria, { document: tr(documentType[row.docType]), holder: `${row.ownerCode} ${row.ownerKind === 'vehicle' ? L(row, 'plate') : L(row, 'ownerName')}` })}
            data-testid={`renew-${row.ownerCode}-${row.docType}`}
          >
            <span className="max-sm:sr-only">{tr(m.renew)}</span>
          </Button>
        ),
      });
    }
    return list;
  }, [tr, L, date, canManageFleet]);

  const openHolder = (row: ComplianceRow) => navigate(path(row.ownerKind === 'vehicle' ? `fleet/${row.ownerId}?tab=documents` : 'drivers'));

  return (
    <>
      <PageHeader
        title={tr(m.compTitle)}
        subtitle={tr(m.compSubtitle)}
        actions={
          <>
            <LinkButton to={path('fleet')} icon={Truck}>
              {tr(m.compOpenFleet)}
            </LinkButton>
            <LinkButton to={path('drivers')} icon={Users}>
              {tr(m.compOpenDrivers)}
            </LinkButton>
          </>
        }
      />

      <div className="flex flex-col gap-4">
        <section aria-label={tr(m.compTiles)} className="@container">
          <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-5">
            {STATE_TILES.map(({ state, label, tone, icon }) => {
              const bucket = summary[state];
              const active = filters.state === state;
              return (
                <StatTile
                  key={state}
                  label={tr(label)}
                  value={bucket.total}
                  tone={tone}
                  icon={icon}
                  hint={tr(m.compTileHint, { vehicles: bucket.vehicles, drivers: bucket.drivers })}
                  onClick={() => setFilters({ state: active ? '' : state })}
                  footer={active ? <span className="font-medium text-accent-ink">{tr(m.compFilterActive)}</span> : undefined}
                  className={cn(state === 'blocked' && 'col-span-2 @2xl:col-span-1', active && 'border-accent hover:border-accent')}
                />
              );
            })}
          </div>
        </section>

        {blocked.length > 0 ? (
          <Alert tone="bad" icon={Ban} title={tr(m.compBlockedTitle)}>
            <ul className="mt-1 flex flex-col gap-1" data-testid="blocked-holders">
              {blocked.map((holder) => (
                <li key={holder.id} className="flex flex-wrap items-baseline gap-x-2">
                  <button
                    type="button"
                    onClick={() => setFilters({ state: '', docType: '', holderId: holder.id })}
                    className="rounded-sm font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
                  >
                    {holder.kind === 'vehicle' ? <span className="num">{L(holder, 'plate')}</span> : L(holder)}{' '}
                    <span className="num font-normal">({holder.code})</span>
                  </button>
                  <span>{holder.reasons.map((reason) => tr(REASON[reason])).join(tr(m.listSeparator))}</span>
                </li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <Panel title={tr(m.compRegister)} subtitle={tr(m.compShown, { shown: filtered.length, total: rows.length })} padding="none">
          <DataTable
            bare
            caption={tr(m.compRegister)}
            rows={filtered}
            rowKey={(row) => row.key}
            columns={columns}
            initialSort={{ key: 'left', dir: 'asc' }}
            onRowClick={openHolder}
            rowClassName={(row) => (row.blocksDispatch ? 'bg-bad-soft/40' : undefined)}
            search={{
              placeholder: tr(m.compSearch),
              text: (row) =>
                `${row.ownerCode} ${row.plate_ar} ${row.plate_en} ${row.ownerName_ar} ${row.ownerName_en} ${row.number} ${documentType[row.docType].ar} ${documentType[row.docType].en}`,
            }}
            toolbar={
              <>
                <Select
                  aria-label={tr(m.compStateFilter)}
                  className="w-full sm:w-52"
                  value={filters.state}
                  onChange={(state) => setFilters({ state: state as StateFilter })}
                  options={[{ value: '', label: tr(m.compAllStates) }, ...STATE_FILTERS.map((state) => ({ value: state, label: tr(stateLabel(state)) }))]}
                />
                <Select
                  aria-label={tr(m.compTypeFilter)}
                  className="w-full sm:w-56"
                  value={filters.docType}
                  onChange={(docType) => setFilters({ docType: docType as ComplianceDocType | '' })}
                  options={[{ value: '', label: tr(m.compAllTypes) }, ...DOC_TYPES.map((type) => ({ value: type, label: tr(documentType[type]) }))]}
                />
                <SegmentedControl<HolderKindFilter>
                  label={tr(m.compHolderKind)}
                  value={filters.holderKind}
                  onChange={(holderKind) => setFilters({ holderKind })}
                  options={[
                    { value: 'all', label: tr(m.compHolderAll), testId: 'holder-all' },
                    { value: 'vehicle', label: tr(m.compHolderVehicles), testId: 'holder-vehicle' },
                    { value: 'driver', label: tr(m.compHolderDrivers), testId: 'holder-driver' },
                  ]}
                />
                <Combobox
                  aria-label={tr(m.compHolderPickLabel)}
                  className="w-full sm:w-60"
                  options={holderOptions}
                  value={filters.holderId}
                  onChange={(holderId) => setFilters({ holderId })}
                  placeholder={tr(m.compHolderPick)}
                  clearable
                />
                {filtering ? (
                  <Button variant="ghost" size="sm" icon={FilterX} onClick={clearFilters}>
                    {tr(m.compClearFilters)}
                  </Button>
                ) : null}
              </>
            }
            empty={
              rows.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title={tr(m.compNoDocuments)}
                  description={tr(m.compNoDocumentsHint)}
                  action={<LinkButton to={path('fleet')}>{tr(m.compOpenFleet)}</LinkButton>}
                />
              ) : filtering ? (
                <EmptyState
                  icon={FilterX}
                  title={tr(m.compEmpty)}
                  description={tr(m.compEmptyHint)}
                  action={<Button onClick={clearFilters}>{tr(m.compClearFilters)}</Button>}
                />
              ) : undefined
            }
            csv={{
              filename: `compliance-documents-${today}`,
              headers: [
                tr(m.compColHolderKind),
                tr(m.compColHolder),
                tr(m.compColIdentity),
                tr(m.compColDocument),
                tr(m.compColNumber),
                tr(m.compColIssued),
                tr(m.compColExpires),
                tr(m.compColDaysLeft),
                tr(m.compColState),
                tr(m.compColBlocks),
              ],
              row: (row) => [
                tr(row.ownerKind === 'vehicle' ? m.csvHolderVehicle : m.csvHolderDriver),
                row.ownerCode,
                row.ownerKind === 'vehicle' ? `${L(row, 'plate')} ${L(row, 'ownerName')}` : L(row, 'ownerName'),
                tr(documentType[row.docType]),
                row.number,
                row.issueDate ?? '',
                row.expiryDate,
                row.daysLeft,
                tr(expiryLabel[row.expiryStatus]),
                tr(row.blocksDispatch ? common.yes : common.no),
              ],
            }}
          />
        </Panel>
      </div>

      {renewing ? <RenewDialog key={renewing.key} item={renewing} open onClose={() => setRenewKey(null)} /> : null}
    </>
  );
}
