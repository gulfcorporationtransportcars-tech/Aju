/**
 * VAT summary: output and input VAT per quarter (Oman returns are quarterly),
 * per month on expand, per sector and for the group — a management summary
 * prepared from the group ledger to support the tax return.
 */
import { Fragment, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, CircleCheck, Clock, Download, Hourglass, Printer, Settings } from 'lucide-react';
import { useAuditEntries } from '@/core/audit';
import { useCurrentUser } from '@/core/auth';
import { COMPANY } from '@/core/company';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { useWorkspace } from '@/core/layout';
import { downloadCsv } from '@/core/lib/csv';
import { useDocumentTitle } from '@/core/lib/hooks';
import { formatAmount } from '@/core/money';
import { PrintPreview } from '@/core/print';
import { SECTOR_IDS, WORKSPACES } from '@/core/sectors';
import { useSettings } from '@/core/settings';
import type { Baisa, SectorId } from '@/core/types';
import {
  Alert,
  Badge,
  Button,
  DataTable,
  Field,
  KeyValue,
  LinkButton,
  Money,
  PageHeader,
  Panel,
  Select,
  StatTile,
  cn,
  useToast,
  type Column,
  type Tone,
} from '@/core/ui';
import type { LucideIcon } from 'lucide-react';
import { AmountLink } from './components/AmountLink';
import { SectorChip } from '@/group/shared/SectorChip';
import { isSectorId, type KindFilter } from './lib/ledgerView';
import { ledgerQuery, withQuery } from './lib/links';
import { fiscalYearLabel, fiscalYearShort, type DateRange } from './lib/period';
import { quarterStatus, rateWhenPosted, VAT_RETURN_DUE_DAYS, VAT_SCOPES, vatYear, type QuarterStatus, type VatFigures, type VatScope } from './lib/vat';
import { commaJoin, formatRatePct, ratePctInText } from '@/group/shared/format';
import { vatRateChanges } from '@/group/shared/vatHistory';
import { useQueryUpdate } from '@/group/shared/query';
import { usePeriod } from './lib/usePeriod';
import { fm, QUARTER_STATUS } from './messages';
import { VatSummaryDoc } from './VatSummaryDoc';

const NUMERIC = 'tabular whitespace-nowrap ltr:text-end rtl:text-start';
const CELL = 'px-3 py-2.5 align-middle';
const HEAD = 'border-b border-line bg-canvas px-3 py-2 text-xs font-semibold whitespace-nowrap text-ink-2';

const STATUS_TONE: Record<QuarterStatus, { tone: Tone; icon: LucideIcon }> = {
  upcoming: { tone: 'neutral', icon: Clock },
  open: { tone: 'info', icon: Hourglass },
  due: { tone: 'warn', icon: Clock },
  ended: { tone: 'neutral', icon: CircleCheck },
};

type SectorPeriod = 'fy' | '1' | '2' | '3' | '4';

/** A short list of labelled amounts; long labels wrap while the figures keep their column. */
function FigureRows({ heading, rows, className }: { heading: string; rows: { label: string; value: Baisa; strong?: boolean }[]; className?: string }) {
  return (
    <div className={className}>
      <h3 className="text-[13px] font-semibold text-ink">{heading}</h3>
      <dl className="mt-1 divide-y divide-line">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-4 py-1.5">
            <dt className={cn('min-w-0 text-[13px]', row.strong ? 'font-medium text-ink' : 'text-ink-2')}>{row.label}</dt>
            <dd className="shrink-0 text-sm text-ink">
              <Money value={row.value} plain strong={row.strong} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

interface SectorRow {
  sector: SectorId;
  figures: VatFigures;
}

export default function VatPage() {
  const { tr, lang, date, month, num } = useI18n();
  useDocumentTitle(tr(fm.vatTitle));
  const { path } = useWorkspace();
  const toast = useToast();
  const user = useCurrentUser();
  const [params] = useSearchParams();
  const updateQuery = useQueryUpdate();
  const period = usePeriod({ allowCustom: false });
  const { entries, today, years, selection, update } = period;
  const fy = selection.fy;
  const vatEnabled = useSettings((state) => state.vatEnabled);
  const ratePct = useSettings((state) => state.vatRatePct);
  const [printing, setPrinting] = useState(false);
  const [sectorPeriod, setSectorPeriod] = useState<SectorPeriod>('fy');

  const sectorParam = params.get('sector');
  const scope: VatScope = isSectorId(sectorParam) ? sectorParam : 'group';
  const setScope = (value: string) =>
    updateQuery((next) => {
      if (isSectorId(value)) next.set('sector', value);
      else next.delete('sector');
    });

  // Stock purchases are worked back at the rate in force when each was posted, so changing the rate in
  // settings leaves the quarters already reported as they were.
  const auditEntries = useAuditEntries();
  const rateChanges = useMemo(() => vatRateChanges(auditEntries), [auditEntries]);
  const year = useMemo(() => vatYear(entries, fy, rateWhenPosted(rateChanges, ratePct)), [entries, fy, rateChanges, ratePct]);
  const statuses = useMemo(() => year.quarters.map((row) => quarterStatus(row.quarter, today)), [year, today]);
  // The quarter in progress opens on arrival; the rest stay folded.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => {
    const open = year.quarters.find((row) => row.quarter.range.from <= today && today <= row.quarter.range.to);
    return new Set(open ? [`${fy}-${open.quarter.index}`] : []);
  });
  const toggle = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const total = year.total[scope];
  const rateText = formatRatePct(ratePct);
  const fyShort = fiscalYearShort(fy, lang);
  const scopeName = scope === 'group' ? tr(fm.groupTotal) : tr(WORKSPACES[scope].shortName);
  const fyRange: DateRange = { from: `${fy}-01-01`, to: `${fy}-12-31` };

  const ledgerHref = (range: DateRange, kind?: KindFilter, sector: VatScope = scope) =>
    withQuery(path('ledger'), ledgerQuery({ ...(sector !== 'group' ? { sector } : {}), ...(kind ? { kind } : {}), range }));

  const netCell = (value: Baisa, strong = false) => (
    <>
      <span className="block">
        <Money value={Math.abs(value)} plain strong={strong} tone="none" />
      </span>
      <span className="block text-xs font-normal text-ink-2">{tr(value > 0 ? fm.payable : value < 0 ? fm.refundable : fm.nil)}</span>
    </>
  );

  const figureCells = (figures: VatFigures, range: DateRange, strong: boolean, border: string, sector: VatScope = scope) => (
    <>
      <td className={cn(CELL, NUMERIC, border)}>
        <AmountLink value={figures.taxableSales} to={ledgerHref(range, 'revenue', sector)} strong={strong} label={tr(fm.taxableSales)} />
      </td>
      <td className={cn(CELL, NUMERIC, border)}>
        <AmountLink value={figures.outputVat} to={ledgerHref(range, 'revenue', sector)} strong={strong} label={tr(fm.outputVat)} />
      </td>
      <td className={cn(CELL, NUMERIC, border)}>
        <AmountLink value={figures.taxablePurchases} to={ledgerHref(range, 'cost', sector)} strong={strong} label={tr(fm.taxablePurchases)} />
      </td>
      <td className={cn(CELL, NUMERIC, border)}>
        <AmountLink value={figures.inputVat} to={ledgerHref(range, 'cost', sector)} strong={strong} label={tr(fm.inputVat)} />
      </td>
      <td className={cn(CELL, NUMERIC, border)}>{netCell(figures.netVat, strong)}</td>
    </>
  );

  /* ------------------------------- by sector ------------------------------- */
  const sectorQuarter = sectorPeriod === 'fy' ? undefined : year.quarters[Number(sectorPeriod) - 1];
  const sectorFigures = sectorQuarter ? sectorQuarter.figures : year.total;
  const sectorRange = sectorQuarter ? sectorQuarter.quarter.range : fyRange;
  const sectorRows: SectorRow[] = SECTOR_IDS.map((sector) => ({ sector, figures: sectorFigures[sector] }));
  const groupFigures = sectorFigures.group;
  const sectorColumns: Column<SectorRow>[] = [
    {
      key: 'sector',
      header: tr(fm.sector),
      cell: (row) => <SectorChip sector={row.sector} label="full" />,
      sortValue: (row) => tr(WORKSPACES[row.sector].name),
      footer: <SectorChip sector="group" name={tr(fm.groupTotal)} />,
    },
    {
      key: 'sales',
      header: tr(fm.taxableSales),
      align: 'end',
      cell: (row) => <AmountLink value={row.figures.taxableSales} to={ledgerHref(sectorRange, 'revenue', row.sector)} />,
      sortValue: (row) => row.figures.taxableSales,
      footer: <Money value={groupFigures.taxableSales} plain />,
    },
    {
      key: 'output',
      header: tr(fm.outputVat),
      align: 'end',
      cell: (row) => (
        <span data-testid={`vat-${row.sector}-output`}>
          <AmountLink value={row.figures.outputVat} to={ledgerHref(sectorRange, 'revenue', row.sector)} />
        </span>
      ),
      sortValue: (row) => row.figures.outputVat,
      footer: <span data-testid="vat-group-output"><Money value={groupFigures.outputVat} plain /></span>,
    },
    {
      key: 'purchases',
      header: tr(fm.taxablePurchases),
      align: 'end',
      cell: (row) => <AmountLink value={row.figures.taxablePurchases} to={ledgerHref(sectorRange, 'cost', row.sector)} />,
      sortValue: (row) => row.figures.taxablePurchases,
      footer: <Money value={groupFigures.taxablePurchases} plain />,
    },
    {
      key: 'input',
      header: tr(fm.inputVat),
      align: 'end',
      cell: (row) => (
        <span data-testid={`vat-${row.sector}-input`}>
          <AmountLink value={row.figures.inputVat} to={ledgerHref(sectorRange, 'cost', row.sector)} />
        </span>
      ),
      sortValue: (row) => row.figures.inputVat,
      footer: <span data-testid="vat-group-input"><Money value={groupFigures.inputVat} plain /></span>,
    },
    {
      key: 'net',
      header: tr(fm.netPayableRefundable),
      align: 'end',
      cell: (row) => netCell(row.figures.netVat, true),
      sortValue: (row) => row.figures.netVat,
      footer: netCell(groupFigures.netVat, true),
    },
  ];

  /* ---------------------------------- CSV ---------------------------------- */
  const exportCsv = () => {
    const headers = [
      tr(fm.period),
      tr(common.from),
      tr(common.to),
      tr(fm.sector),
      tr(fm.taxableSales),
      tr(fm.outputVat),
      tr(fm.taxablePurchases),
      tr(fm.inputVat),
      tr(fm.netVat),
    ];
    const plain = (value: Baisa) => formatAmount(value, { grouping: false });
    const line = (label: string, range: DateRange, figures: Record<VatScope, VatFigures>) =>
      VAT_SCOPES.map((id) => [
        label,
        range.from,
        range.to,
        id === 'group' ? tr(fm.groupTotal) : tr(WORKSPACES[id].shortName),
        plain(figures[id].taxableSales),
        plain(figures[id].outputVat),
        plain(figures[id].taxablePurchases),
        plain(figures[id].inputVat),
        plain(figures[id].netVat),
      ]);
    const rows = [
      ...year.quarters.flatMap((row) => [
        ...line(tr(fm.quarterLong, { n: row.quarter.index }), row.quarter.range, row.figures),
        ...row.months.flatMap((item) => line(month(item.month, 'long'), item.range, item.figures)),
      ]),
      ...line(tr(fm.fyTotal), fyRange, year.total),
    ];
    downloadCsv(`vat-summary-FY${fy}`, headers, rows);
    toast.success(tr(fm.csvSaved));
  };

  const ledgerPurchases = total.taxablePurchases - total.derivedPurchases;
  // Input VAT of stock purchases whose value could not be worked back (posted at a rate of zero).
  const underived = total.vatOnlyInput !== 0 && total.derivedPurchases === 0;

  return (
    <>
      <PageHeader
        title={tr(fm.vatTitle)}
        subtitle={tr(fm.vatSubtitle)}
        actions={
          <>
            <Button icon={Download} onClick={exportCsv}>
              {tr(common.exportCsv)}
            </Button>
            <Button variant="primary" icon={Printer} onClick={() => setPrinting(true)}>
              {tr(common.printPdf)}
            </Button>
          </>
        }
      />

      <div className="no-print mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-lg border border-line bg-surface p-3">
        <Field label={tr(fm.fiscalYear)} className="w-full sm:w-72">
          <Select
            value={String(fy)}
            onChange={(value) => update({ fy: Number(value) })}
            options={years.map((item) => ({ value: String(item), label: fiscalYearLabel(item, lang) }))}
          />
        </Field>
        <Field label={tr(fm.sector)} className="w-full sm:w-64">
          <Select
            value={scope}
            onChange={setScope}
            options={[{ value: 'group', label: tr(fm.groupTotal) }, ...SECTOR_IDS.map((id) => ({ value: id, label: tr(WORKSPACES[id].shortName) }))]}
          />
        </Field>
      </div>

      {vatEnabled ? null : (
        <Alert
          tone="warn"
          className="mb-4"
          action={
            <LinkButton to={path('settings#tax')} size="sm" icon={Settings}>
              {tr(fm.taxSettings)}
            </LinkButton>
          }
        >
          {tr(fm.vatDisabledAlert)}
        </Alert>
      )}

      <Panel
        className="mb-4"
        title={tr(fm.vatRegistration)}
        actions={
          <LinkButton to={path('settings#tax')} size="sm" icon={Settings}>
            {tr(fm.taxSettings)}
          </LinkButton>
        }
      >
        <KeyValue
          columns={4}
          items={[
            {
              label: tr(fm.vatStatus),
              value: <span data-testid="vat-status">{vatEnabled ? <Badge tone="good">{tr(fm.vatEnabled)}</Badge> : <Badge tone="warn">{tr(fm.vatDisabled)}</Badge>}</span>,
            },
            {
              label: tr(fm.vatRate),
              value: (
                <>
                  <span className="num" data-testid="vat-rate">{rateText}</span>
                  <span className="block text-[13px] font-normal text-ink-2">{tr(vatEnabled ? fm.vatRateHintOn : fm.vatRateHintOff)}</span>
                </>
              ),
            },
            {
              label: tr(fm.tin),
              value: (
                <>
                  <span className="num">{COMPANY.tin}</span>
                  <span className="block text-[13px] font-normal text-ink-2">
                    {tr(fm.cr)} <span className="num">{COMPANY.cr}</span>
                  </span>
                </>
              ),
            },
            {
              label: tr(fm.filing),
              value: (
                <>
                  {tr(fm.filingQuarterly)}
                  <span className="block text-[13px] font-normal text-ink-2">{tr(fm.filingHint, { n: VAT_RETURN_DUE_DAYS })}</span>
                </>
              ),
            },
          ]}
        />
      </Panel>

      <section aria-label={commaJoin(lang, fyShort, scopeName)} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label={tr(fm.taxableSales)} value={<Money value={total.taxableSales} />} hint={commaJoin(lang, fyShort, scopeName)} />
        <StatTile label={tr(fm.outputVat)} value={<Money value={total.outputVat} />} hint={tr(fm.onTaxableSales)} />
        <StatTile
          label={tr(fm.inputVat)}
          value={<Money value={total.inputVat} />}
          hint={
            <>
              {tr(fm.onTaxablePurchases)} <Money value={total.taxablePurchases} plain />
            </>
          }
        />
        <StatTile
          label={tr(total.netVat < 0 ? fm.netVatRefundable : fm.netVatPayable)}
          tone={total.netVat < 0 ? 'info' : 'accent'}
          value={<Money value={Math.abs(total.netVat)} tone="none" />}
          hint={tr(fm.outputMinusInput)}
        />
      </section>

      <Panel
        className="mt-4"
        padding="none"
        title={tr(fm.byQuarter, { fy: fyShort })}
        subtitle={`${scopeName}. ${tr(fm.amountsInOmr)}. ${tr(fm.byQuarterHint)}`}
      >
        <div className="scrollbar-thin relative overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <caption className="sr-only">{commaJoin(lang, tr(fm.byQuarter, { fy: fyShort }), scopeName)}</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(HEAD, 'text-start')}>
                  {tr(fm.period)}
                </th>
                <th scope="col" className={cn(HEAD, 'text-start')}>
                  {tr(fm.status)}
                </th>
                <th scope="col" className={cn(HEAD, 'text-start')}>
                  {tr(fm.returnDue)}
                </th>
                <th scope="col" className={cn(HEAD, NUMERIC)}>
                  {tr(fm.taxableSales)}
                </th>
                <th scope="col" className={cn(HEAD, NUMERIC)}>
                  {tr(fm.outputVat)}
                </th>
                <th scope="col" className={cn(HEAD, NUMERIC)}>
                  {tr(fm.taxablePurchases)}
                </th>
                <th scope="col" className={cn(HEAD, NUMERIC)}>
                  {tr(fm.inputVat)}
                </th>
                <th scope="col" className={cn(HEAD, NUMERIC)}>
                  {tr(fm.netPayableRefundable)}
                </th>
              </tr>
            </thead>
            <tbody>
              {year.quarters.map((row, index) => {
                const key = `${fy}-${row.quarter.index}`;
                const open = expanded.has(key);
                const name = tr(fm.quarterLong, { n: row.quarter.index });
                const { status, dueDate } = statuses[index]!;
                const look = STATUS_TONE[status];
                const border = index === 0 ? '' : 'border-t border-line';
                return (
                  <Fragment key={key}>
                    <tr data-quarter={row.quarter.index} className="font-medium text-ink">
                      <th scope="row" className={cn(CELL, 'text-start font-medium', border)}>
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={tr(open ? fm.collapseQuarter : fm.expandQuarter, { quarter: name })}
                          onClick={() => toggle(key)}
                          className="-ms-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-start hover:bg-sunken"
                        >
                          <ChevronRight className={cn('size-4 shrink-0 text-ink-3 transition-transform', open ? 'rotate-90' : 'rtl-flip')} aria-hidden="true" />
                          <span className="whitespace-nowrap">
                            <span className="block">{name}</span>
                            <span className="block text-xs font-normal text-ink-2">{`${month(row.quarter.months[0]!, 'narrow')} – ${month(row.quarter.months[2]!, 'short')}`}</span>
                          </span>
                        </button>
                      </th>
                      <td className={cn(CELL, border)}>
                        <Badge tone={look.tone} icon={look.icon} size="sm">
                          {tr(QUARTER_STATUS[status])}
                        </Badge>
                      </td>
                      <td className={cn(CELL, 'font-normal whitespace-nowrap', border)}>
                        <span className="tabular">{date(dueDate)}</span>
                      </td>
                      {figureCells(row.figures[scope], row.quarter.range, true, border)}
                    </tr>
                    {open
                      ? row.months.map((item) => (
                          <tr key={item.month} data-month={item.month} className="bg-canvas/60 text-ink">
                            <th scope="row" className={cn(CELL, 'border-t border-line ps-10 text-start font-normal')} colSpan={3}>
                              {month(item.month, 'long')}
                            </th>
                            {figureCells(item.figures[scope], item.range, false, 'border-t border-line')}
                          </tr>
                        ))
                      : null}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-canvas font-semibold text-ink">
                <th scope="row" colSpan={3} className={cn(CELL, 'border-t border-line-strong text-start font-semibold')}>
                  {tr(fm.fyTotal)}
                </th>
                {figureCells(total, fyRange, true, 'border-t border-line-strong')}
              </tr>
            </tfoot>
          </table>
        </div>
      </Panel>

      <Panel className="mt-4" padding="none" title={tr(fm.bySector)} subtitle={tr(fm.bySectorHint)}>
        <DataTable
          bare
          caption={tr(fm.bySector)}
          columns={sectorColumns}
          rows={sectorRows}
          rowKey={(row) => row.sector}
          pageSize={0}
          toolbar={
            <Select
              className="w-full sm:w-64"
              aria-label={tr(fm.quarterSwitch)}
              value={sectorPeriod}
              onChange={(value) => setSectorPeriod(value as SectorPeriod)}
              options={[
                { value: 'fy', label: commaJoin(lang, tr(fm.wholeYear), fyShort) },
                ...year.quarters.map((row) => ({ value: String(row.quarter.index), label: tr(fm.quarterLong, { n: row.quarter.index }) })),
              ]}
            />
          }
        />
      </Panel>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title={tr(fm.reconciliation, { fy: fyShort })} subtitle={scopeName}>
          <FigureRows
            heading={tr(fm.revenue)}
            rows={[
              { label: tr(fm.taxableSales), value: total.taxableSales },
              { label: tr(fm.salesWithoutVat), value: total.salesWithoutVat },
              { label: tr(fm.totalRevenueNet), value: total.taxableSales + total.salesWithoutVat, strong: true },
            ]}
          />
          <FigureRows
            className="mt-4"
            heading={tr(fm.expenses)}
            rows={[
              { label: tr(fm.purchasesInLedger), value: ledgerPurchases },
              { label: tr(fm.costsWithoutVat), value: total.costsWithoutVat },
              { label: tr(fm.totalCostsNet), value: ledgerPurchases + total.costsWithoutVat, strong: true },
            ]}
          />
          <FigureRows
            className="mt-4"
            heading={tr(fm.taxablePurchases)}
            rows={[
              { label: tr(fm.purchasesInLedger), value: ledgerPurchases },
              { label: tr(fm.stockPurchasesDerived), value: total.derivedPurchases },
              { label: tr(fm.taxablePurchases), value: total.taxablePurchases, strong: true },
              { label: tr(fm.stockVat), value: total.vatOnlyInput },
            ]}
          />
        </Panel>
        <div className="flex flex-col gap-4">
          <Alert tone="info" title={tr(fm.managementNoteTitle)}>
            {tr(fm.managementNote)}
          </Alert>
          <Alert tone="neutral" title={tr(fm.stockNoteTitle)}>
            {underived ? tr(fm.stockNoteNoRate) : tr(fm.stockNote, { rate: ratePctInText(ratePct) })}
          </Alert>
          <Alert tone="neutral" title={tr(fm.sourceNoteTitle)}>
            {tr(fm.vatSourceNote, { n: num(total.count) })}
          </Alert>
        </div>
      </div>

      <PrintPreview open={printing} onClose={() => setPrinting(false)} title={commaJoin(lang, tr(fm.vatTitle), fyShort)} fileName={`VAT-summary-FY${fy}`}>
        <VatSummaryDoc
          year={year}
          scope={scope}
          vatEnabled={vatEnabled}
          ratePct={ratePct}
          today={today}
          preparedBy={user ? { en: user.name_en, ar: user.name_ar } : undefined}
        />
      </PrintPreview>
    </>
  );
}
