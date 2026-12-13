/**
 * The fill-up table shared by the fuel register and the vehicle file, plus the
 * fuel dialogs (record a fill-up, remove one) behind one hook.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { SearchX, Trash2, TriangleAlert } from 'lucide-react';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { Badge, Button, DataTable, EmptyState, IconButton, matchesSearch, Money, SearchInput, type Column } from '@/core/ui';
import { terms, useLogistics } from '@/sectors/logistics/data';
import { csvMoney, type FuelRow } from '../lib';
import { m } from '../messages';
import { Plate, STACK_END } from './bits';
import { FuelLogDialog } from './FuelLogDialog';
import { RemoveFuelLogDialog } from './RemoveFuelLogDialog';

export interface FuelActions {
  /** Open the "Record fill-up" dialog, optionally for a given truck. */
  record: (vehicleId?: string) => void;
  remove: (row: FuelRow) => void;
  /** Render once in the page. */
  dialogs: ReactNode;
}

type Active = { kind: 'record'; vehicleId?: string } | { kind: 'remove'; logId: string } | null;

export function useFuelActions(): FuelActions {
  const fuelLogs = useLogistics((state) => state.fuelLogs);
  const vehicles = useLogistics((state) => state.vehicles);
  const [active, setActive] = useState<Active>(null);
  const close = () => setActive(null);
  const actions = useMemo(
    () => ({
      record: (vehicleId?: string) => setActive({ kind: 'record', vehicleId }),
      remove: (row: FuelRow) => setActive({ kind: 'remove', logId: row.fill.log.id }),
    }),
    [],
  );
  const log = active?.kind === 'remove' ? fuelLogs.find((entry) => entry.id === active.logId) : undefined;
  const dialogs = (
    <>
      {active?.kind === 'record' ? <FuelLogDialog open onClose={close} vehicleId={active.vehicleId} /> : null}
      {active?.kind === 'remove' && log ? <RemoveFuelLogDialog open onClose={close} log={log} vehicle={vehicles.find((entry) => entry.id === log.vehicleId)} /> : null}
    </>
  );
  return { ...actions, dialogs };
}

export interface FuelTableProps {
  rows: readonly FuelRow[];
  actions: FuelActions;
  canManage: boolean;
  /** Show the truck column (the fuel register); the vehicle file leaves it out. */
  showVehicle?: boolean;
  toolbar?: ReactNode;
  empty?: ReactNode;
  /** Name of the CSV file, without extension. */
  csvName: string;
  bare?: boolean;
  pageSize?: number;
}

export function FuelTable({ rows, actions, canManage, showVehicle = false, toolbar, empty, csvName, bare, pageSize = 15 }: FuelTableProps) {
  const { tr, L, num, pct, date, amount } = useI18n();
  const { path } = useWorkspace();
  const { remove } = actions;

  // The search is applied here rather than inside the table, so the totals always match the rows on show.
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const visible = useMemo(() => (searching ? rows.filter((row) => matchesSearch(row.searchText, query)) : rows), [rows, query, searching]);

  const totals = useMemo(() => {
    let litres = 0;
    let cost = 0;
    let km = 0;
    let measuredLitres = 0;
    for (const { fill } of visible) {
      litres += fill.log.litres;
      cost += fill.log.cost;
      if (fill.kmPerLitre !== null && fill.km !== null && fill.litres !== null) {
        km += fill.km;
        measuredLitres += fill.litres;
      }
    }
    return { litres: Math.round(litres * 100) / 100, cost, kmPerLitre: measuredLitres > 0 ? km / measuredLitres : null };
  }, [visible]);

  const columns = useMemo<Column<FuelRow>[]>(() => {
    const decimals = (value: number) => (value % 1 ? 1 : 0);
    const list: Column<FuelRow>[] = [
      {
        key: 'date',
        header: tr(m.colFillDate),
        cell: ({ fill }) => (
          <span className="flex flex-col whitespace-nowrap">
            <span className="tabular">{date(fill.log.date)}</span>
            <span className="num text-[13px] text-ink-2">{fill.log.number}</span>
          </span>
        ),
        sortValue: ({ fill }) => `${fill.log.date} ${String(Math.round(fill.log.odometerKm)).padStart(8, '0')}`,
      },
    ];
    if (showVehicle) {
      list.push({
        key: 'vehicle',
        header: tr(m.colTruck),
        cell: ({ vehicle }) => (
          <span className="flex flex-col whitespace-nowrap">
            <Link to={path(`fleet/${vehicle.id}?tab=fuel`)} className="w-fit rounded-sm font-medium text-accent-ink hover:underline">
              <Plate vehicle={vehicle} />
            </Link>
            <span className="num text-[13px] text-ink-2">{vehicle.code}</span>
          </span>
        ),
        sortValue: ({ vehicle }) => vehicle.code,
      });
    }
    list.push(
      {
        key: 'driver',
        header: tr(terms.driver),
        hideBelow: 'md',
        cell: ({ driver }) =>
          driver ? (
            <span className="line-clamp-2 max-w-32 min-w-24" title={L(driver)}>
              {L(driver)}
            </span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ driver }) => (driver ? L(driver) : ''),
      },
      {
        key: 'station',
        header: tr(m.colStation),
        cell: ({ fill, trip }) => (
          <span className="flex max-w-44 min-w-28 flex-col">
            <span className="line-clamp-2" title={L(fill.log, 'station')}>
              {L(fill.log, 'station') || '—'}
            </span>
            {trip ? (
              <Link to={path(`trips/${trip.id}`)} className="num w-fit rounded-sm text-[13px] text-accent-ink hover:underline">
                {trip.waybillNo}
              </Link>
            ) : null}
          </span>
        ),
        sortValue: ({ fill }) => L(fill.log, 'station'),
      },
      {
        key: 'litres',
        header: tr(m.colLitres),
        align: 'end',
        cell: ({ fill }) => (
          <span className={STACK_END}>
            <span className="num">{num(fill.log.litres, 2)}</span>
            {fill.log.fullTank ? null : (
              <span className="text-[13px] text-ink-2" title={tr(m.partialFillTitle)}>
                {tr(m.partialFill)}
              </span>
            )}
          </span>
        ),
        sortValue: ({ fill }) => fill.log.litres,
        footer: <span className="num">{num(totals.litres, 2)}</span>,
      },
      {
        key: 'cost',
        header: tr(m.colCostPaid),
        align: 'end',
        cell: ({ fill }) => (
          <span className={STACK_END}>
            <Money value={fill.log.cost} plain />
            <span className="text-[13px] text-ink-2">{tr(m.perLitreValue, { amount: amount(fill.pricePerLitre) })}</span>
          </span>
        ),
        sortValue: ({ fill }) => fill.log.cost,
        footer: <Money value={totals.cost} plain />,
      },
      {
        key: 'odometer',
        header: tr(m.colOdometer),
        align: 'end',
        cell: ({ fill }) => (
          <span className={STACK_END}>
            <span className="num">{num(fill.log.odometerKm, decimals(fill.log.odometerKm))}</span>
            {fill.km !== null ? (
              <span className="text-[13px] text-ink-2">
                <span className="num">{`+${num(fill.km, decimals(fill.km))}`}</span> {tr(terms.km)}
              </span>
            ) : null}
          </span>
        ),
        sortValue: ({ fill }) => fill.log.odometerKm,
      },
      {
        key: 'kmpl',
        header: tr(m.colKmpl),
        align: 'end',
        cell: ({ fill }) =>
          fill.kmPerLitre !== null ? (
            <span className={fill.alert ? 'num font-semibold text-warn' : 'num font-medium'}>{num(fill.kmPerLitre, 2)}</span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ fill }) => fill.kmPerLitre,
        footer: totals.kmPerLitre !== null ? <span className="num">{num(totals.kmPerLitre, 2)}</span> : '—',
      },
      {
        key: 'alert',
        header: tr(m.colAlert),
        cell: ({ fill }) =>
          fill.alert ? (
            <span className="flex flex-col items-start gap-0.5">
              <Badge tone="warn" icon={TriangleAlert} size="sm">
                {tr(m.lowEfficiency)}
              </Badge>
              {fill.dropPct !== null ? <span className="text-[13px] whitespace-nowrap text-ink-2">{tr(m.lowEfficiencyBy, { pct: ltr(pct(fill.dropPct, 0)) })}</span> : null}
            </span>
          ) : fill.kmPerLitre !== null && fill.trailingAverage !== null ? (
            <span className="text-[13px] text-ink-2">{tr(m.efficiencyNormal)}</span>
          ) : (
            <span className="text-ink-3">—</span>
          ),
        sortValue: ({ fill }) => (fill.alert ? (fill.dropPct ?? 0) : fill.kmPerLitre !== null && fill.trailingAverage !== null ? 0 : null),
      },
    );
    if (canManage) {
      list.push({
        key: 'actions',
        header: tr(common.actions),
        align: 'end',
        cell: (row) => <IconButton icon={Trash2} size="sm" label={`${tr(m.removeFill)} ${row.fill.log.number}`} onClick={() => remove(row)} />,
      });
    }
    return list;
  }, [tr, L, num, pct, date, amount, path, showVehicle, canManage, remove, totals]);

  return (
    <DataTable
      caption={tr(m.fuelTitle)}
      rows={visible}
      rowKey={(row) => row.fill.log.id}
      columns={columns}
      bare={bare}
      pageSize={pageSize}
      rowClassName={(row) => (row.fill.alert ? 'bg-warn-soft/40' : undefined)}
      toolbar={
        <>
          <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchFuel)} aria-label={tr(m.searchFuel)} className="w-full sm:w-72" />
          {toolbar}
        </>
      }
      empty={
        searching ? (
          <EmptyState
            icon={SearchX}
            title={tr(common.noResults)}
            action={
              <Button size="sm" onClick={() => setQuery('')}>
                {tr(common.clear)}
              </Button>
            }
          />
        ) : (
          empty
        )
      }
      csv={{
        filename: `${csvName}.csv`,
        headers: [
          tr(m.csvLogNo),
          tr(m.colFillDate),
          tr(terms.plate),
          tr(m.csvFleetNo),
          tr(terms.driver),
          tr(m.colStation),
          tr(m.colLitres),
          tr(m.colCostPaid),
          tr(m.csvNet),
          tr(m.csvVat),
          tr(m.colPricePerLitre),
          tr(m.colOdometer),
          tr(m.csvFullTank),
          tr(m.colSinceLast),
          tr(m.colKmpl),
          tr(m.csvTrailingAverage),
          tr(m.csvAlert),
          tr(m.csvTrip),
        ],
        row: ({ fill, vehicle, driver, trip }) => [
          fill.log.number,
          fill.log.date,
          L(vehicle, 'plate'),
          vehicle.code,
          driver ? L(driver) : '',
          L(fill.log, 'station'),
          fill.log.litres,
          csvMoney(fill.log.cost),
          csvMoney(fill.log.net),
          csvMoney(fill.log.vat),
          csvMoney(fill.pricePerLitre),
          fill.log.odometerKm,
          tr(fill.log.fullTank ? common.yes : common.no),
          fill.km ?? '',
          fill.kmPerLitre !== null ? Math.round(fill.kmPerLitre * 100) / 100 : '',
          fill.trailingAverage !== null ? Math.round(fill.trailingAverage * 100) / 100 : '',
          tr(fill.alert ? common.yes : common.no),
          trip?.waybillNo ?? '',
        ],
      }}
    />
  );
}
