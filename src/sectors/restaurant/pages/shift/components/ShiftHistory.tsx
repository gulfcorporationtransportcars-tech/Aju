/** Past shifts with their sales and variance; a row opens the shift's Z-report for reading and reprinting. */
import { History } from 'lucide-react';
import { toOmanDate } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount } from '@/core/money';
import { Alert, DataTable, EmptyState, Money, Panel, type Column } from '@/core/ui';
import { rc, type Shift, type ZReport } from '@/sectors/restaurant/data';
import { varianceState } from '../lib';
import { m } from '../messages';
import { VARIANCE_LOOK, VarianceBadge, staffBi, staffName } from './common';

type ClosedShift = Shift & { zReport: ZReport };

export interface ShiftHistoryProps {
  /** Closed shifts the signed-in user may see, most recent first. */
  shifts: readonly Shift[];
  /** The list is limited to the user's own shifts (a cashier). */
  ownOnly: boolean;
  /** Managers get the CSV export. */
  canExport: boolean;
  onOpen: (shift: Shift) => void;
}

export function ShiftHistory({ shifts, ownOnly, canExport, onOpen }: ShiftHistoryProps) {
  const { tr, lang, date, time, num } = useI18n();
  const rows = shifts.filter((shift): shift is ClosedShift => shift.status === 'closed' && !!shift.zReport);
  /** Totals follow the search box: the table hands each footer the rows it still lists. */
  const sum = (list: readonly ClosedShift[], pick: (z: ZReport) => number) => list.reduce((total, shift) => total + pick(shift.zReport), 0);

  const columns: Column<ClosedShift>[] = [
    {
      key: 'number',
      header: tr(m.shiftNo),
      cell: (row) => <span className="num font-medium">{row.number}</span>,
      sortValue: (row) => row.number,
    },
    {
      key: 'date',
      header: tr(m.csvDate),
      cell: (row) => (
        <div>
          <span className="tabular">{date(row.zReport.openedAt)}</span>
          <span className="num block text-[13px] text-ink-2">{`${time(row.zReport.openedAt)} – ${time(row.zReport.closedAt)}`}</span>
        </div>
      ),
      sortValue: (row) => row.zReport.closedAt,
    },
    { key: 'cashier', header: tr(rc.cashier), cell: (row) => staffName(row.zReport.cashierId, lang), sortValue: (row) => staffName(row.zReport.cashierId, lang), hideBelow: 'md', className: 'min-w-36' },
    {
      key: 'receipts',
      header: tr(m.receipts),
      align: 'end',
      cell: (row) => num(row.zReport.orders),
      sortValue: (row) => row.zReport.orders,
      hideBelow: 'xl',
      footer: (list) => num(sum(list, (z) => z.orders)),
    },
    {
      key: 'net',
      header: tr(rc.netSales),
      align: 'end',
      cell: (row) => <Money value={row.zReport.netSales} plain tone="none" />,
      sortValue: (row) => row.zReport.netSales,
      footer: (list) => <Money value={sum(list, (z) => z.netSales)} plain tone="none" />,
    },
    {
      key: 'total',
      header: tr(m.totalSales),
      align: 'end',
      cell: (row) => <Money value={row.zReport.total} plain tone="none" />,
      sortValue: (row) => row.zReport.total,
      hideBelow: 'xl',
      footer: (list) => <Money value={sum(list, (z) => z.total)} plain tone="none" />,
    },
    {
      key: 'counted',
      header: tr(rc.countedCash),
      align: 'end',
      cell: (row) => <Money value={row.zReport.countedCash} plain tone="none" />,
      sortValue: (row) => row.zReport.countedCash,
      hideBelow: 'xl',
    },
    {
      key: 'variance',
      header: tr(rc.variance),
      cell: (row) => <VarianceBadge variance={row.zReport.variance} />,
      sortValue: (row) => row.zReport.variance,
      footer: (list) => <VarianceBadge variance={sum(list, (z) => z.variance)} />,
    },
  ];

  return (
    <div className="relative flex flex-col gap-4">
      {ownOnly ? <Alert tone="info">{tr(m.historyOwnOnly)}</Alert> : null}
      <Panel padding="none">
        <DataTable
          bare
          caption={tr(m.shiftsCaption)}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          onRowClick={onOpen}
          initialSort={{ key: 'date', dir: 'desc' }}
          search={{ placeholder: tr(m.searchShifts), text: (row) => `${row.number} ${staffBi(row.zReport.cashierId).en} ${staffBi(row.zReport.cashierId).ar}` }}
          empty={<EmptyState icon={History} title={tr(m.historyEmpty)} description={tr(m.historyEmptyBody)} />}
          csv={
            canExport
              ? {
                  filename: 'shift-history.csv',
                  headers: [
                    tr(m.shiftNo),
                    tr(m.openedAt),
                    tr(m.closedAt),
                    tr(rc.cashier),
                    tr(m.receiptsIssued),
                    tr(m.grossSalesNet),
                    tr(rc.discounts),
                    tr(m.refundsExclVat),
                    tr(m.netAfterRefunds),
                    tr(m.vatAfterRefunds),
                    tr(m.totalAfterRefunds),
                    tr(m.cashSales),
                    tr(m.cashRefunds),
                    tr(m.cashDrops),
                    tr(m.payOuts),
                    tr(m.payIns),
                    tr(rc.openingFloat),
                    tr(rc.expectedCash),
                    tr(rc.countedCash),
                    tr(rc.variance),
                    tr(common.status),
                  ],
                  row: (row) => {
                    const z = row.zReport;
                    return [
                      row.number,
                      // ISO dates, as in every other export of the café.
                      `${toOmanDate(z.openedAt)} ${time(z.openedAt)}`,
                      `${toOmanDate(z.closedAt)} ${time(z.closedAt)}`,
                      staffName(z.cashierId, lang),
                      z.receiptsIssued ?? z.orders,
                      formatAmount(z.grossSales, { grouping: false }),
                      formatAmount(z.discounts, { grouping: false }),
                      formatAmount(z.refunds.net ?? 0, { grouping: false }),
                      formatAmount(z.netSales, { grouping: false }),
                      formatAmount(z.vat, { grouping: false }),
                      formatAmount(z.total, { grouping: false }),
                      formatAmount(z.cashSales, { grouping: false }),
                      formatAmount(z.cashRefunds, { grouping: false }),
                      formatAmount(z.cashDrops, { grouping: false }),
                      formatAmount(z.payOuts, { grouping: false }),
                      formatAmount(z.payIns, { grouping: false }),
                      formatAmount(z.openingFloat, { grouping: false }),
                      formatAmount(z.expectedCash, { grouping: false }),
                      formatAmount(z.countedCash, { grouping: false }),
                      formatAmount(z.variance, { grouping: false }),
                      tr(VARIANCE_LOOK[varianceState(z.variance)].label),
                    ];
                  },
                }
              : undefined
          }
        />
      </Panel>
    </div>
  );
}
