/** Read-only lines of a sales document: item (linking to the SKU file), quantity, price, discount, amount. */
import { Link } from 'react-router-dom';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { DataTable, Money, type Column } from '@/core/ui';
import { unitLabels, type SalesLine } from '@/sectors/construction/data';
import { qtyText } from '../lib';
import { m } from '../messages';

export interface LinesTableProps<T extends SalesLine> {
  caption: string;
  lines: readonly T[];
  /** Columns placed between the quantity and the unit price (delivered, invoiced, stock on hand …). */
  extraColumns?: readonly Column<T>[];
  /** Hide prices and amounts (delivery view for the warehouse). */
  hidePrices?: boolean;
}

export function LinesTable<T extends SalesLine>({ caption, lines, extraColumns = [], hidePrices = false }: LinesTableProps<T>) {
  const { tr, L, num } = useI18n();
  const { path } = useWorkspace();
  const discounted = lines.some((line) => line.discountPct > 0);
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0);

  const columns: Column<T>[] = [
    { key: 'no', header: '#', cell: (_line, index) => <span className="num text-ink-2">{index + 1}</span>, className: 'w-8' },
    {
      key: 'item',
      header: tr(m.item),
      cell: (line) => (
        <div className="min-w-40">
          <p className="font-medium text-ink">{L(line)}</p>
          <Link to={path(`catalog/${line.skuId}`)} className="num text-[13px] text-accent-ink hover:underline">
            {line.skuCode}
          </Link>
        </div>
      ),
    },
    {
      key: 'qty',
      header: tr(common.quantity),
      align: 'end',
      cell: (line) => (
        <span className="whitespace-nowrap">
          <span className="num font-medium">{qtyText(line.qty)}</span> <span className="text-ink-2">{tr(unitLabels[line.unit])}</span>
        </span>
      ),
    },
    ...extraColumns,
    ...(hidePrices
      ? []
      : ([
          { key: 'price', header: tr(m.priceOmr), align: 'end', cell: (line) => <Money value={line.unitPrice} plain /> },
          ...(discounted
            ? [
                {
                  key: 'discount',
                  header: tr(m.discountPct),
                  align: 'end',
                  cell: (line: T) =>
                    line.discountPct > 0 ? <span className="num">{num(line.discountPct, Number.isInteger(line.discountPct) ? 0 : 2)}%</span> : <span className="text-ink-3">—</span>,
                } satisfies Column<T>,
              ]
            : []),
          {
            key: 'amount',
            header: tr(common.amountOmr),
            align: 'end',
            cell: (line) => <Money value={line.amount} plain strong />,
            footer: <Money value={subtotal} plain />,
          },
        ] satisfies Column<T>[])),
  ];

  return <DataTable bare caption={caption} columns={columns} rows={lines} rowKey={(line) => line.id} pageSize={0} />;
}
