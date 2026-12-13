/**
 * Consolidated statement of profit or loss: the three sectors side by side
 * with the group total — or one sector month by month — compared with the
 * same period of the previous fiscal year, printable and exportable.
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { useCurrentUser } from '@/core/auth';
import { formatNumber } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { downloadCsv } from '@/core/lib/csv';
import { useDocumentTitle } from '@/core/lib/hooks';
import { formatAmount } from '@/core/money';
import { PrintPreview } from '@/core/print';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import type { SectorId } from '@/core/types';
import { Alert, Button, EmptyState, Field, LinkButton, PageHeader, Panel, Select, Switch, useToast } from '@/core/ui';
import { PeriodControls } from './components/PeriodControls';
import { SectorChip } from '@/group/shared/SectorChip';
import { StatementTable } from './components/StatementTable';
import { isSectorId } from './lib/ledgerView';
import { ledgerQuery, withQuery } from './lib/links';
import { apportionNote, comparisonLedgerRange } from './lib/compare';
import { comparisonCaption, comparisonLabel, fiscalYearShort, monthsInRange, periodLabel, periodTag, rangeLabel } from './lib/period';
import { monthlyTrend } from './lib/pnl';
import { buildStatement, MAX_MONTH_COLUMNS, rowChange, statementLayout, type StatementColumn, type StatementRow } from './lib/statement';
import { commaJoin } from '@/group/shared/format';
import { useQueryUpdate } from '@/group/shared/query';
import { usePeriod } from './lib/usePeriod';
import { fm } from './messages';
import { PnlStatementDoc } from './PnlStatementDoc';

export default function PnlPage() {
  const { tr, lang, date } = useI18n();
  useDocumentTitle(tr(fm.pnlTitle));
  const { path } = useWorkspace();
  const toast = useToast();
  const user = useCurrentUser();
  const [params] = useSearchParams();
  const updateQuery = useQueryUpdate();
  const period = usePeriod({ allowCustom: true });
  const { entries, today, selection, range, compare, comparison, comparisonStatus, ledgerStart, hasComparison } = period;
  const [printing, setPrinting] = useState(false);

  const sectorParam = params.get('sector');
  const sector: SectorId | undefined = isSectorId(sectorParam) ? sectorParam : undefined;
  const comparing = params.get('compare') !== '0';
  const setParam = (key: string, value: string | null) =>
    updateQuery((next) => {
      if (value === null) next.delete(key);
      else next.set(key, value);
    });

  const layout = useMemo(
    () => statementLayout({ ...(sector ? { sector } : {}), range, ...(comparing ? { compare } : {}) }),
    [sector, range, compare, comparing],
  );
  // The comparison column reads the previous year like for like (a month held as one month-end summary is taken pro rata).
  const statement = useMemo(() => buildStatement(entries, layout, comparing ? comparison.entries : undefined), [entries, layout, comparing, comparison]);
  // Month-by-month figures of a single sector, for the printed monthly summary.
  const sectorMonths = useMemo(() => {
    if (!sector) return undefined;
    const months = monthsInRange(range);
    if (months.length > MAX_MONTH_COLUMNS) return undefined;
    return monthlyTrend(
      entries.filter((entry) => entry.sector === sector && entry.date >= range.from && entry.date <= range.to),
      months,
    );
  }, [entries, sector, range]);

  const periodText = periodLabel(selection, range, lang);
  const compareText = comparisonLabel(selection, compare, lang);
  const scopeText = sector ? tr(WORKSPACES[sector].name) : tr(fm.consolidated);
  const apportioned = hasComparison ? comparison.apportioned : [];
  const comparisonNotes = !comparing
    ? []
    : hasComparison
      ? [`${tr(fm.comparedWith, { period: comparisonCaption(selection, compare, lang) })}.`, ...apportioned.map((month) => apportionNote(month)[lang])]
      : comparisonStatus === 'partial' && ledgerStart
        ? [`${tr(fm.partialComparison, { date: date(ledgerStart, 'medium'), period: compareText })}.`]
        : comparisonStatus === 'not_started'
          ? [`${tr(fm.notStartedComparison, { fy: fiscalYearShort(selection.fy, lang) })}.`]
          : [`${tr(fm.noComparison, { period: compareText })}.`];
  // The postings behind a comparison figure include the whole summary of a month taken pro rata.
  const previousLedgerRange = comparisonLedgerRange(compare, apportioned);

  const hrefFor = (row: StatementRow, column: StatementColumn) =>
    withQuery(
      path('ledger'),
      ledgerQuery({
        ...(column.sector ? { sector: column.sector } : {}),
        // Gross profit is revenue less direct costs: the explorer adds up exactly those two kinds.
        ...(row.type === 'category' || row.type === 'total' ? { kind: row.kind } : row.id === 'gross' ? { kind: 'gross' as const } : {}),
        ...(row.type === 'category' && row.code ? { category: row.code } : {}),
        range: column.id === 'previous' ? previousLedgerRange : column.range,
      }),
    );

  const exportCsv = () => {
    const showPrevious = comparing && hasComparison;
    const headers = [
      tr(fm.line),
      ...layout.columns.map((column) => tr(column.label)),
      tr(layout.total.label),
      ...(showPrevious ? [tr(fm.previousYear), tr(fm.change), tr(fm.changePct)] : []),
    ];
    const cell = (row: StatementRow, value: number | null) => {
      if (row.type === 'section' || value === null) return '';
      return row.type === 'margin' ? formatNumber(value, { decimals: 1 }) : formatAmount(value, { grouping: false });
    };
    const rows = statement.rows.map((row) => {
      const change = rowChange(row);
      return [
        row.type === 'margin' ? `${tr(row.label)} (%)` : tr(row.label),
        ...layout.columns.map((_, index) => cell(row, row.values[index] ?? null)),
        cell(row, row.total),
        ...(showPrevious
          ? [cell(row, row.previous), cell(row, change.amount), row.type === 'section' || change.pct === null ? '' : formatNumber(change.pct, { decimals: 1 })]
          : []),
      ];
    });
    // What the comparison is and how it was read travels with the figures.
    const notes = showPrevious ? comparisonNotes.map((note) => [tr(fm.csvNote), note]) : [];
    downloadCsv(`profit-and-loss-${sector ?? 'group'}-${periodTag(selection, range)}`, headers, [...rows, ...(notes.length ? [[], ...notes] : [])]);
    toast.success(tr(fm.csvSaved));
  };

  const fileName = `Profit-and-loss-${sector ?? 'group'}-${periodTag(selection, range)}`;
  const foldedMonths = sector && layout.monthCount > MAX_MONTH_COLUMNS;

  return (
    <>
      <PageHeader
        title={tr(fm.pnlTitle)}
        subtitle={tr(sector ? fm.pnlSubtitleSector : fm.pnlSubtitleGroup)}
        back={sector ? { to: withQuery(path('pnl'), period.query), label: tr(fm.consolidated) } : undefined}
        actions={
          <>
            <Button icon={Download} onClick={exportCsv} disabled={!statement.hasPostings}>
              {tr(common.exportCsv)}
            </Button>
            <Button variant="primary" icon={Printer} onClick={() => setPrinting(true)} disabled={!statement.hasPostings}>
              {tr(fm.printStatement)}
            </Button>
          </>
        }
      />

      <PeriodControls period={period} allowCustom className="mb-4">
        <Field label={tr(fm.sectorScope)} className="w-full sm:w-64">
          <Select
            value={sector ?? ''}
            onChange={(value) => setParam('sector', isSectorId(value) ? value : null)}
            options={[{ value: '', label: tr(fm.consolidated) }, ...SECTOR_IDS.map((id) => ({ value: id, label: tr(WORKSPACES[id].shortName) }))]}
          />
        </Field>
        <Switch className="h-9" checked={comparing} onChange={(on) => setParam('compare', on ? null : '0')} label={tr(fm.compareSwitch)} />
      </PeriodControls>

      {foldedMonths ? (
        <Alert tone="info" className="mb-4">
          {tr(fm.tooManyMonths, { n: layout.monthCount })}
        </Alert>
      ) : null}

      <Panel
        padding="none"
        title={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{tr(fm.statementCaption, { period: periodText })}</span>
            {sector ? <SectorChip sector={sector} size="sm" /> : null}
          </span>
        }
        subtitle={
          <>
            {`${scopeText}. ${rangeLabel(range, lang)}. ${tr(fm.amountsInOmr)}.`}
            {comparisonNotes.length > 0 ? <span data-testid="comparison-basis"> {comparisonNotes.join(' ')}</span> : null}
          </>
        }
      >
        {statement.hasPostings ? (
          <StatementTable
            statement={statement}
            caption={commaJoin(lang, tr(fm.statementCaption, { period: periodText }), scopeText)}
            hasComparison={hasComparison}
            hrefFor={hrefFor}
          />
        ) : (
          <EmptyState
            title={tr(fm.emptyLedgerTitle)}
            description={tr(fm.emptyLedgerHint)}
            action={<LinkButton to={path('ledger')}>{tr(fm.ledgerTitle)}</LinkButton>}
          />
        )}
      </Panel>

      <p className="mt-3 text-[13px] text-ink-2">{tr(fm.pnlBasis)}</p>

      <PrintPreview open={printing} onClose={() => setPrinting(false)} title={commaJoin(lang, tr(fm.previewTitle), periodText)} fileName={fileName}>
        <PnlStatementDoc
          statement={statement}
          selection={selection}
          range={range}
          compare={compare}
          hasComparison={hasComparison}
          apportioned={apportioned}
          today={today}
          preparedBy={user ? { en: user.name_en, ar: user.name_ar } : undefined}
          months={sectorMonths}
        />
      </PrintPreview>
    </>
  );
}
