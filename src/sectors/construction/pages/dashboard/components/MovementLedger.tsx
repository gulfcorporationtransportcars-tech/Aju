/**
 * Stock movement ledger of a SKU, newest first: date, type, the source document (a link for a role that can
 * open it), quantity in and out, the unit cost applied and the running balance. Filter by type (kept in the
 * address bar as `?type=`), search by document number, export to CSV.
 */
import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useQueryParams } from '@/core/lib/query';
import { Button, DataTable, DocText, EmptyState, Money, Panel, SearchInput, Select, matchesSearch, type Column } from '@/core/ui';
import {
  adjustmentReasonLabels,
  movementTypeLabels,
  roundQty,
  unitLabels,
  type Project,
  type Sku,
  type StockMovement,
} from '@/sectors/construction/data';
import { OPENS, useUserName } from '../hooks';
import { MOVEMENT_TYPES, csvAmount, csvQty, isMovementType, movementLink, qtyText } from '../lib';
import { m } from '../messages';
import { MovementTypeBadge, ScreenLink } from './bits';

/** Base units received by the movements (footer of the "In" column). */
const quantityIn = (movements: readonly StockMovement[]): number => roundQty(movements.reduce((sum, movement) => sum + Math.max(movement.qty, 0), 0));
/** Base units issued by the movements (footer of the "Out" column). */
const quantityOut = (movements: readonly StockMovement[]): number => roundQty(movements.reduce((sum, movement) => sum + Math.max(-movement.qty, 0), 0));

export interface MovementLedgerProps {
  sku: Sku;
  /** Every movement of the SKU, newest first. */
  movements: readonly StockMovement[];
  projects: readonly Project[];
  canSeeCost: boolean;
  className?: string;
}

export function MovementLedger({ sku, movements, projects, canSeeCost, className }: MovementLedgerProps) {
  const { tr, L, date, time } = useI18n();
  const userName = useUserName();
  const [params, setParams] = useQueryParams();
  const typeParam = params.get('type');
  const type = isMovementType(typeParam) ? typeParam : null;
  const [query, setQuery] = useState('');
  const base = tr(unitLabels[sku.baseUnit]);

  const projectById = useMemo(() => new Map(projects.map((project) => [project.id, project])), [projects]);
  const countByType = useMemo(() => {
    const counts = new Map<string, number>();
    for (const movement of movements) counts.set(movement.type, (counts.get(movement.type) ?? 0) + 1);
    return counts;
  }, [movements]);
  const rows = useMemo(
    () => movements.filter((movement) => (!type || movement.type === type) && matchesSearch(`${movement.ref} ${movement.note ?? ''}`, query)),
    [movements, type, query],
  );

  const columns = useMemo<Column<StockMovement>[]>(() => {
    const list: Column<StockMovement>[] = [
      {
        key: 'date',
        header: tr(common.date),
        cell: (movement) => (
          <span className="flex flex-col items-start">
            <span className="tabular whitespace-nowrap">{date(movement.date, 'medium')}</span>
            <span className="num text-xs text-ink-2">{time(movement.at)}</span>
          </span>
        ),
        sortValue: (movement) => movement.at,
        footer: <span className="font-semibold">{tr(common.total)}</span>,
      },
      {
        key: 'type',
        header: tr(common.type),
        cell: (movement) => (
          <span className="flex max-w-64 flex-col items-start gap-1">
            <MovementTypeBadge type={movement.type} size="sm" />
            {movement.reason ? <span className="text-[13px] text-ink-2">{tr(adjustmentReasonLabels[movement.reason])}</span> : null}
            {movement.note ? (
              <span className="text-[13px] text-ink-2" dir="auto">
                <DocText text={movement.note} />
              </span>
            ) : null}
          </span>
        ),
        sortValue: (movement) => tr(movementTypeLabels[movement.type]),
      },
      {
        key: 'ref',
        header: tr(m.colDocument),
        cell: (movement) => {
          const link = movementLink(movement);
          const project = movement.projectId ? projectById.get(movement.projectId) : undefined;
          return (
            <span className="flex flex-col items-start">
              {link ? (
                <ScreenLink to={link.to} roles={link.roles} numeric className="whitespace-nowrap">
                  {movement.ref}
                </ScreenLink>
              ) : (
                <span className="num whitespace-nowrap">{movement.ref}</span>
              )}
              {project ? (
                <span className="text-[13px] text-ink-2">
                  {tr(m.toSite)}{' '}
                  <ScreenLink to={`projects/${project.id}?tab=costs`} roles={OPENS.projects} className="font-normal">
                    {L(project)}
                  </ScreenLink>
                </span>
              ) : null}
            </span>
          );
        },
        sortValue: (movement) => movement.ref,
      },
      {
        key: 'in',
        header: tr(m.colIn),
        align: 'end',
        cell: (movement) => (movement.qty > 0 ? <span className="num font-medium text-good">{qtyText(movement.qty)}</span> : <span className="text-ink-3">—</span>),
        sortValue: (movement) => (movement.qty > 0 ? movement.qty : null),
        footer: (shown) => <span className="num">{qtyText(quantityIn(shown))}</span>,
      },
      {
        key: 'out',
        header: tr(m.colOut),
        align: 'end',
        cell: (movement) => (movement.qty < 0 ? <span className="num font-medium text-ink">{qtyText(-movement.qty)}</span> : <span className="text-ink-3">—</span>),
        sortValue: (movement) => (movement.qty < 0 ? -movement.qty : null),
        footer: (shown) => <span className="num">{qtyText(quantityOut(shown))}</span>,
      },
    ];
    if (canSeeCost) {
      list.push({
        key: 'unitCost',
        header: tr(m.colUnitCostOmr),
        align: 'end',
        cell: (movement) => <Money value={movement.unitCost} plain />,
        sortValue: (movement) => movement.unitCost,
        hideBelow: 'md',
      });
    }
    list.push(
      {
        key: 'balance',
        header: tr(m.colBalanceUnit, { unit: base }),
        align: 'end',
        cell: (movement) => <span className="num font-semibold">{qtyText(movement.balanceAfter)}</span>,
      },
      {
        key: 'by',
        header: tr(m.colBy),
        cell: (movement) => <span className="text-[13px] text-ink-2">{userName(movement.userId)}</span>,
        hideBelow: 'lg',
      },
    );
    return list;
  }, [tr, L, date, time, userName, projectById, canSeeCost, base]);

  const typeOptions = [
    { value: '', label: `${tr(m.allTypes)} (${movements.length})` },
    ...MOVEMENT_TYPES.filter((value) => countByType.has(value)).map((value) => ({
      value,
      label: `${tr(movementTypeLabels[value])} (${countByType.get(value) ?? 0})`,
    })),
  ];

  return (
    <Panel title={tr(m.ledgerTitle)} subtitle={tr(m.ledgerSubtitle)} padding="none" className={className} id="stock-ledger">
      {movements.length === 0 ? (
        <EmptyState icon={History} title={tr(m.ledgerEmpty)} description={tr(m.ledgerEmptyBody)} />
      ) : (
        <DataTable
          bare
          caption={tr(m.ledgerTitle)}
          columns={columns}
          rows={rows}
          rowKey={(movement) => movement.id}
          pageSize={15}
          toolbar={
            <>
              <SearchInput value={query} onChange={setQuery} placeholder={tr(m.searchLedger)} aria-label={tr(m.searchLedger)} className="w-full sm:w-64" />
              <Select value={type ?? ''} onChange={(value) => setParams({ type: value })} options={typeOptions} aria-label={tr(m.movementType)} className="w-full sm:w-56" name="movement-type" />
            </>
          }
          csv={{
            filename: `stock-ledger-${sku.code}`,
            headers: [
              tr(common.date),
              tr(common.time),
              tr(common.type),
              tr(m.reasonLabel),
              tr(m.colDocument),
              tr(m.colIn),
              tr(m.colOut),
              ...(canSeeCost ? [tr(m.colUnitCost)] : []),
              tr(common.balance),
              tr(m.colBy),
              tr(common.notes),
            ],
            row: (movement) => [
              movement.date,
              time(movement.at),
              tr(movementTypeLabels[movement.type]),
              movement.reason ? tr(adjustmentReasonLabels[movement.reason]) : '',
              movement.ref,
              movement.qty > 0 ? csvQty(movement.qty) : '',
              movement.qty < 0 ? csvQty(-movement.qty) : '',
              ...(canSeeCost ? [csvAmount(movement.unitCost)] : []),
              csvQty(movement.balanceAfter),
              userName(movement.userId),
              movement.note ?? '',
            ],
          }}
          empty={
            <EmptyState
              icon={History}
              title={tr(m.ledgerNoType)}
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setQuery('');
                    setParams({ type: '' });
                  }}
                >
                  {tr(m.showAllTypes)}
                </Button>
              }
            />
          }
        />
      )}
    </Panel>
  );
}
