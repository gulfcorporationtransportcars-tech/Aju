/**
 * The printed statement of profit or loss: a bilingual A4 sheet on the company
 * letterhead, English line names on the left, Arabic on the right and the
 * figures between them.
 */
import type { ReactNode } from 'react';
import { formatDate, formatMonth, formatNumber } from '@/core/date';
import { formatAmount } from '@/core/money';
import { Bi, DocSection, DocTable, DocumentSheet, type BiText, type DocTableColumn } from '@/core/print';
import { WORKSPACES } from '@/core/sectors';
import type { ISODate } from '@/core/types';
import { formatSigned } from '@/group/shared/format';
import { apportionNote, type ApportionedMonth } from './lib/compare';
import type { PeriodSelection, DateRange } from './lib/period';
import { periodTag, rangeLabel, statementPeriod } from './lib/period';
import type { MonthPoint } from './lib/pnl';
import { ratioOrNull } from './lib/pnl';
import type { Statement, StatementRow } from './lib/statement';
import { rowChange } from './lib/statement';
import { fm } from './messages';

export interface PnlStatementDocProps {
  statement: Statement;
  selection: PeriodSelection;
  range: DateRange;
  compare: DateRange;
  /** False when the comparison period has no postings, or not all of them (its columns are left out). */
  hasComparison: boolean;
  /** Months of the comparison period taken pro rata from a month-end summary (explained under the statement). */
  apportioned?: readonly ApportionedMonth[];
  today: ISODate;
  /** Name of the person printing, in both languages. */
  preparedBy?: BiText;
  /** Month-by-month figures of a single-sector statement. */
  months?: readonly MonthPoint[];
}

const TITLE_GROUP: BiText = { en: 'Consolidated Statement of Profit or Loss', ar: 'قائمة الأرباح والخسائر الموحّدة' };
const TITLE_SECTOR: BiText = { en: 'Statement of Profit or Loss', ar: 'قائمة الأرباح والخسائر' };
const SCOPE: BiText = { en: 'Scope', ar: 'النطاق' };
const SCOPE_GROUP: BiText = { en: 'Group: all three sectors', ar: 'المجموعة: القطاعات الثلاثة' };
const CURRENCY: BiText = { en: 'Currency', ar: 'العملة' };
const CURRENCY_VALUE: BiText = { en: 'Omani Rial (OMR), 3 decimals', ar: 'ريال عُماني (ر.ع.) بثلاث خانات عشرية' };
const COMPARATIVE: BiText = { en: 'Comparative period', ar: 'فترة المقارنة' };
const DESCRIPTION_EN: BiText = { en: 'Description', ar: '' };
const DESCRIPTION_AR: BiText = { en: '', ar: 'البيان' };
const AMOUNT: BiText = { en: 'Amount (OMR)', ar: 'المبلغ (ر.ع.)' };
const BASIS: BiText = {
  en: 'Management statement prepared from the group ledger, which holds the postings of the three sectors. Amounts are in Omani Rial and net of VAT. Revenue is recognised when the tax invoice or receipt is issued and costs when incurred. Unaudited.',
  ar: 'قائمة إدارية أُعدّت من دفتر المجموعة الذي يضم قيود القطاعات الثلاثة. المبالغ بالريال العُماني وبدون ضريبة القيمة المضافة. يُعترف بالإيراد عند إصدار الفاتورة الضريبية أو الإيصال، وبالتكاليف عند تحمّلها. غير مدققة.',
};

const num = (text: string) => <span className="doc-num">{text}</span>;
const strong = (node: ReactNode, on: boolean) => (on ? <strong>{node}</strong> : node);

function figure(row: StatementRow, value: number | null) {
  if (row.type === 'section' || value === null) return '';
  if (row.type === 'margin') return num(`${formatNumber(value, { decimals: 1 })}%`);
  if (row.type === 'category' && value === 0) return '–';
  return strong(num(formatAmount(value)), row.type !== 'category');
}

function label(row: StatementRow, lang: 'en' | 'ar') {
  const text = row.label[lang];
  if (row.type === 'section' || row.type === 'total' || row.type === 'profit') return <strong>{text}</strong>;
  // Category and margin lines sit one step in from their heading, on the outer side of each language.
  return <span style={{ display: 'block', [lang === 'en' ? 'paddingLeft' : 'paddingRight']: '3mm' }}>{text}</span>;
}

/** A change in percent, signed with the same minus as the amounts in the row. */
function signedPct(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '–';
  return num(`${formatSigned(value, 1)}%`);
}

/** A change of a margin in percentage points, with its unit in both languages: "+0.3 pts / نقطة". */
function signedPoints(value: number) {
  return (
    <>
      {num(formatSigned(value, 1))} <span lang="en">{fm.points.en}</span> /{' '}
      <span lang="ar" dir="rtl">
        {fm.points.ar}
      </span>
    </>
  );
}

export function PnlStatementDoc({ statement, selection, range, compare, hasComparison, apportioned = [], today, preparedBy, months }: PnlStatementDocProps) {
  const { layout, rows } = statement;
  const sector = layout.sector;
  const compared = Boolean(layout.previous) && hasComparison;
  const period = statementPeriod(selection, range, today);
  const scope: BiText = sector ? WORKSPACES[sector].name : SCOPE_GROUP;
  const number = `PL-${periodTag(selection, range)}${sector ? `-${WORKSPACES[sector].codes[0] ?? sector.slice(0, 3).toUpperCase()}` : ''}`;

  // A consolidated statement prints the three sectors and the group; a single sector prints its total (months follow in their own table).
  const detail = sector ? [] : layout.columns;
  const figureWidth = detail.length > 0 ? '21mm' : '30mm';
  const columns: DocTableColumn<StatementRow>[] = [
    { key: 'en', header: DESCRIPTION_EN, cell: (row) => label(row, 'en') },
    ...detail.map((column, index): DocTableColumn<StatementRow> => ({
      key: column.id,
      header: column.label,
      align: 'end',
      width: figureWidth,
      cell: (row) => figure(row, row.values[index] ?? null),
    })),
    {
      key: 'total',
      header: sector ? AMOUNT : layout.total.label,
      align: 'end',
      width: figureWidth,
      cell: (row) => strong(figure(row, row.total), row.type !== 'section' && row.type !== 'margin'),
    },
    ...(compared
      ? ([
          { key: 'previous', header: fm.previousYear, align: 'end', width: figureWidth, cell: (row) => figure(row, row.previous) },
          ...(sector
            ? ([
                {
                  key: 'change',
                  header: fm.change,
                  align: 'end',
                  width: figureWidth,
                  cell: (row) => {
                    const { amount } = rowChange(row);
                    if (row.type === 'section' || amount === null) return '';
                    return row.type === 'margin' ? signedPoints(amount) : num(formatAmount(amount));
                  },
                },
              ] satisfies DocTableColumn<StatementRow>[])
            : []),
          {
            key: 'pct',
            header: fm.changePct,
            align: 'end',
            width: '12mm',
            cell: (row) => (row.type === 'section' || row.type === 'margin' ? '' : signedPct(rowChange(row).pct)),
          },
        ] satisfies DocTableColumn<StatementRow>[])
      : []),
    { key: 'ar', header: DESCRIPTION_AR, align: 'end', cell: (row) => <span dir="rtl" lang="ar" style={{ display: 'block' }}>{label(row, 'ar')}</span> },
  ];

  const monthColumns: DocTableColumn<MonthPoint>[] = [
    {
      key: 'month',
      header: fm.month,
      cell: (point) => <Bi en={formatMonth(point.month, 'en', 'long')} ar={formatMonth(point.month, 'ar', 'long')} />,
    },
    { key: 'revenue', header: fm.revenue, align: 'end', width: '26mm', cell: (point) => num(formatAmount(point.revenue)) },
    { key: 'expenses', header: fm.expenses, align: 'end', width: '26mm', cell: (point) => num(formatAmount(point.expenses)) },
    { key: 'net', header: fm.netProfit, align: 'end', width: '26mm', cell: (point) => <strong>{num(formatAmount(point.netProfit))}</strong> },
    {
      key: 'margin',
      header: fm.netMargin,
      align: 'end',
      width: '20mm',
      cell: (point) => {
        const margin = ratioOrNull(point.netProfit, point.revenue);
        return margin === null ? '–' : num(`${formatNumber(margin, { decimals: 1 })}%`);
      },
    },
  ];
  const postedMonths = months?.filter((point) => point.hasData) ?? [];

  return (
    <DocumentSheet
      title={sector ? TITLE_SECTOR : TITLE_GROUP}
      number={number}
      meta={[
        { label: fm.period, value: <Bi en={period.en} ar={period.ar} stacked /> },
        { label: SCOPE, value: <Bi en={scope.en} ar={scope.ar} stacked /> },
        { label: CURRENCY, value: <Bi en={CURRENCY_VALUE.en} ar={CURRENCY_VALUE.ar} stacked /> },
        ...(compared
          ? [{ label: COMPARATIVE, value: <Bi en={rangeLabel(compare, 'en')} ar={rangeLabel(compare, 'ar')} stacked /> }]
          : []),
        { label: fm.printedOn, value: num(formatDate(today, 'en', 'short')) },
        ...(preparedBy ? [{ label: fm.preparedBy, value: <Bi en={preparedBy.en} ar={preparedBy.ar} stacked /> }] : []),
      ]}
      notes={
        compared && apportioned.length > 0
          ? {
              en: [BASIS.en, ...apportioned.map((month) => apportionNote(month).en)].join(' '),
              ar: [BASIS.ar, ...apportioned.map((month) => apportionNote(month).ar)].join(' '),
            }
          : BASIS
      }
      signatures={[
        { en: 'Prepared by: finance', ar: 'أعدّها: الشؤون المالية' },
        { en: 'Approved by: group owner', ar: 'اعتمدها: مالك المجموعة' },
      ]}
    >
      <DocTable columns={columns} rows={rows} rowKey={(row) => row.id} dense />
      {sector && postedMonths.length > 1 ? (
        <DocSection heading={fm.monthlySummary}>
          <DocTable
            columns={monthColumns}
            rows={postedMonths}
            rowKey={(point) => point.month}
            dense
            footer={(() => {
              const revenue = postedMonths.reduce((sum, point) => sum + point.revenue, 0);
              const expenses = postedMonths.reduce((sum, point) => sum + point.expenses, 0);
              const margin = ratioOrNull(revenue - expenses, revenue);
              return (
                <tr>
                  <td>
                    <Bi en={fm.totalColumn.en} ar={fm.totalColumn.ar} />
                  </td>
                  <td data-align="end">{num(formatAmount(revenue))}</td>
                  <td data-align="end">{num(formatAmount(expenses))}</td>
                  <td data-align="end">{num(formatAmount(revenue - expenses))}</td>
                  <td data-align="end">{margin === null ? '–' : num(`${formatNumber(margin, { decimals: 1 })}%`)}</td>
                </tr>
              );
            })()}
          />
        </DocSection>
      ) : null}
    </DocumentSheet>
  );
}
