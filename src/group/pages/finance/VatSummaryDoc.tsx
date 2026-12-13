/** The printed VAT summary: quarters with their months, then the sectors, on the company letterhead. */
import type { ReactNode } from 'react';
import { formatDate, formatMonth } from '@/core/date';
import { translate } from '@/core/i18n';
import { formatAmount } from '@/core/money';
import { Bi, DocSection, DocTable, DocumentSheet, type BiText, type DocTableColumn } from '@/core/print';
import { COMPANY } from '@/core/company';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import type { ISODate } from '@/core/types';
import { ratePctInText } from '@/group/shared/format';
import { rangeLabel } from './lib/period';
import type { VatFigures, VatScope, VatYear } from './lib/vat';
import { fm } from './messages';

export interface VatSummaryDocProps {
  year: VatYear;
  /** Whose figures the quarterly table shows. */
  scope: VatScope;
  vatEnabled: boolean;
  ratePct: number;
  today: ISODate;
  preparedBy?: BiText;
}

interface PeriodRow {
  key: string;
  label: BiText;
  figures: VatFigures;
  level: 'quarter' | 'month' | 'total';
}

interface SectorRow {
  key: string;
  label: BiText;
  figures: VatFigures;
  total: boolean;
}

const TITLE: BiText = { en: 'VAT Summary', ar: 'ملخص ضريبة القيمة المضافة' };
const SCOPE: BiText = { en: 'Scope', ar: 'النطاق' };
const SCOPE_GROUP: BiText = { en: 'Group: all three sectors', ar: 'المجموعة: القطاعات الثلاثة' };
const RATE: BiText = { en: 'VAT rate', ar: 'نسبة الضريبة' };
const TIN: BiText = { en: 'Tax ID (TIN)', ar: 'الرقم الضريبي' };
const FISCAL_YEAR: BiText = { en: 'Fiscal year', ar: 'السنة المالية' };
const PERIOD: BiText = { en: 'Period', ar: 'الفترة' };
const SECTOR: BiText = { en: 'Sector', ar: 'القطاع' };
const NET: BiText = { en: 'Net VAT payable / (refundable)', ar: 'صافي الضريبة المستحقة / (المستردة)' };
const DISABLED: BiText = { en: 'VAT switched off', ar: 'الضريبة معطّلة' };
const BY_SECTOR: BiText = { en: 'By sector, fiscal year', ar: 'حسب القطاع، السنة المالية' };
const BY_QUARTER: BiText = { en: 'By quarter and month', ar: 'حسب الربع والشهر' };

const num = (text: string) => <span className="doc-num">{text}</span>;
const money = (value: number, bold: boolean): ReactNode => (bold ? <strong>{num(formatAmount(value))}</strong> : num(formatAmount(value)));
/** Accounting style: a refundable (negative) net amount is shown in brackets. */
const net = (value: number, bold: boolean): ReactNode => {
  const text = value < 0 ? `(${formatAmount(Math.abs(value))})` : formatAmount(value);
  return bold ? <strong>{num(text)}</strong> : num(text);
};

function figureColumns<T extends { figures: VatFigures }>(isBold: (row: T) => boolean): DocTableColumn<T>[] {
  return [
    { key: 'sales', header: fm.taxableSales, align: 'end', width: '27mm', cell: (row) => money(row.figures.taxableSales, isBold(row)) },
    { key: 'output', header: fm.outputVat, align: 'end', width: '24mm', cell: (row) => money(row.figures.outputVat, isBold(row)) },
    { key: 'purchases', header: fm.taxablePurchases, align: 'end', width: '27mm', cell: (row) => money(row.figures.taxablePurchases, isBold(row)) },
    { key: 'input', header: fm.inputVat, align: 'end', width: '24mm', cell: (row) => money(row.figures.inputVat, isBold(row)) },
    { key: 'net', header: NET, align: 'end', width: '27mm', cell: (row) => net(row.figures.netVat, isBold(row)) },
  ];
}

export function VatSummaryDoc({ year, scope, vatEnabled, ratePct, today, preparedBy }: VatSummaryDocProps) {
  const quarterLabel = (index: number): BiText => ({
    en: translate(fm.quarterLong, 'en', { n: index }),
    ar: translate(fm.quarterLong, 'ar', { n: index }),
  });
  const periodRows: PeriodRow[] = year.quarters.flatMap((row) => [
    {
      key: `q${row.quarter.index}`,
      label: {
        en: `${quarterLabel(row.quarter.index).en} (${rangeLabel(row.quarter.range, 'en')})`,
        ar: `${quarterLabel(row.quarter.index).ar} (${rangeLabel(row.quarter.range, 'ar')})`,
      },
      figures: row.figures[scope],
      level: 'quarter' as const,
    },
    ...row.months.map((month) => ({
      key: month.month,
      label: { en: formatMonth(month.month, 'en', 'long'), ar: formatMonth(month.month, 'ar', 'long') },
      figures: month.figures[scope],
      level: 'month' as const,
    })),
  ]);
  periodRows.push({ key: 'total', label: fm.fyTotal, figures: year.total[scope], level: 'total' });

  const sectorRows: SectorRow[] = [
    ...SECTOR_IDS.map((id) => ({ key: id, label: WORKSPACES[id].name as BiText, figures: year.total[id], total: false })),
    { key: 'group', label: fm.groupTotal, figures: year.total.group, total: true },
  ];

  const scopeText: BiText = scope === 'group' ? SCOPE_GROUP : WORKSPACES[scope].name;
  // Kept whole and left to right inside the Arabic sentence.
  const rateText = ratePctInText(ratePct);
  const hasDerived = year.total[scope].vatOnlyInput !== 0 || year.total.group.vatOnlyInput !== 0;
  const underived = year.total[scope].vatOnlyInput !== 0 && year.total[scope].derivedPurchases === 0;
  const stockNote: BiText = underived
    ? fm.stockNoteNoRate
    : { en: translate(fm.stockNote, 'en', { rate: rateText }), ar: translate(fm.stockNote, 'ar', { rate: rateText }) };

  return (
    <DocumentSheet
      title={TITLE}
      number={`VAT-FY${year.fy}${scope === 'group' ? '' : `-${WORKSPACES[scope].codes[0] ?? scope}`}`}
      meta={[
        { label: FISCAL_YEAR, value: num(`${formatDate(`${year.fy}-01-01`, 'en', 'short')} – ${formatDate(`${year.fy}-12-31`, 'en', 'short')}`) },
        { label: TIN, value: num(COMPANY.tin) },
        { label: RATE, value: vatEnabled ? num(rateText) : <Bi en={`${DISABLED.en} (${rateText})`} ar={`${DISABLED.ar} (${rateText})`} stacked /> },
        { label: SCOPE, value: <Bi en={scopeText.en} ar={scopeText.ar} stacked /> },
        { label: fm.printedOn, value: num(formatDate(today, 'en', 'short')) },
        ...(preparedBy ? [{ label: fm.preparedBy, value: <Bi en={preparedBy.en} ar={preparedBy.ar} stacked /> }] : []),
      ]}
      notes={
        <>
          <p lang="en">{fm.managementNote.en}</p>
          <p lang="ar" dir="rtl">
            {fm.managementNote.ar}
          </p>
          {hasDerived ? (
            <>
              <p lang="en">{stockNote.en}</p>
              <p lang="ar" dir="rtl">
                {stockNote.ar}
              </p>
            </>
          ) : null}
        </>
      }
      signatures={[
        { en: 'Prepared by: finance', ar: 'أعدّه: الشؤون المالية' },
        { en: 'Reviewed by: group owner', ar: 'راجعه: مالك المجموعة' },
      ]}
    >
      <DocSection heading={BY_QUARTER}>
        <DocTable
          dense
          columns={[
            {
              key: 'period',
              header: PERIOD,
              cell: (row) =>
                row.level === 'month' ? (
                  <span style={{ display: 'block', paddingLeft: '3mm' }}>
                    <Bi en={row.label.en} ar={row.label.ar} />
                  </span>
                ) : (
                  <strong>
                    <Bi en={row.label.en} ar={row.label.ar} stacked />
                  </strong>
                ),
            },
            ...figureColumns<PeriodRow>((row) => row.level !== 'month'),
          ]}
          rows={periodRows}
          rowKey={(row) => row.key}
        />
      </DocSection>
      <DocSection heading={BY_SECTOR}>
        <DocTable
          dense
          columns={[
            {
              key: 'sector',
              header: SECTOR,
              cell: (row) => (row.total ? <strong><Bi en={row.label.en} ar={row.label.ar} stacked /></strong> : <Bi en={row.label.en} ar={row.label.ar} stacked />),
            },
            ...figureColumns<SectorRow>((row) => row.total),
          ]}
          rows={sectorRows}
          rowKey={(row) => row.key}
        />
      </DocSection>
    </DocumentSheet>
  );
}
