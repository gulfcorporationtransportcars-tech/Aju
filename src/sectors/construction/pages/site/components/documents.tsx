/**
 * Printable documents of the site-operations module, all on the bilingual A4 sheet of the print kit:
 * "Daily Site Report — تقرير الموقع اليومي", "Subcontract Work Order — أمر عمل مقاول باطن" and
 * "Subcontract Payment Certificate — شهادة دفع مقاول باطن".
 */
import type { ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { formatDate, formatNumber } from '@/core/date';
import { ltr, useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { formatAmount, type DocumentTotals } from '@/core/money';
import { Bi, DocSection, DocTable, DocTotals, DocumentSheet, PrintPreview, type BiText, type DocTableColumn, type DocTotalsExtraRow } from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import {
  manDaysOf,
  paymentMethodLabels,
  settlementStatusLabels,
  subcontractStatusLabels,
  tradeLabels,
  weatherLabels,
  type BoqItem,
  type ManpowerRow,
  type Payment,
  type Project,
  type SiteLog,
  type SubcontractOrder,
  type SubcontractPayment,
  type SubcontractSummary,
  type Subcontractor,
} from '@/sectors/construction/data';
import { freeTextLine } from '@/sectors/construction/shared/print';

/* ------------------------------ paper helpers ----------------------------- */

/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (date: ISODate) => <span className="doc-num">{formatDate(date, 'en', 'short')}</span>;
const figure = (value: Baisa) => <span className="doc-num">{formatAmount(value)}</span>;
const count = (value: number, maxDecimals = 2) => <span className="doc-num">{formatNumber(value, { maxDecimals })}</span>;
const code = (value: string) => <span className="doc-num">{value}</span>;
const percent = (value: number) => <span className="doc-num">{`${formatNumber(value, { maxDecimals: 1 })}%`}</span>;

/** A person's name in both languages from the employee id stored on a document. */
function person(employeeId: string | undefined): ReactNode {
  const user = findUser(employeeId);
  if (!user) return employeeId ? code(employeeId) : '—';
  return <Bi en={user.name_en} ar={user.name_ar} />;
}

const boqItemValue = (item: BoqItem | undefined): ReactNode =>
  item ? (
    <>
      {code(item.code)} <Bi en={item.description_en} ar={item.description_ar} />
    </>
  ) : (
    <Bi en="General" ar="عام" />
  );

function siteParty(project: Project) {
  return {
    heading: { en: 'Project and site', ar: 'المشروع والموقع' },
    lines: [
      // The code on a line of its own, so a long project name never splits it.
      code(project.code),
      <Bi en={project.name_en} ar={project.name_ar} />,
      <Bi en={project.location_en} ar={project.location_ar} />,
      <Bi en={`Client: ${project.clientName_en}`} ar={`المالك: ${project.clientName_ar}`} />,
    ],
  };
}

function subcontractorParty(subcontractor: Subcontractor | undefined) {
  return {
    heading: { en: 'Subcontractor', ar: 'مقاول الباطن' },
    lines: subcontractor
      ? [
          <Bi en={subcontractor.name_en} ar={subcontractor.name_ar} />,
          <Bi en={subcontractor.trade_en} ar={subcontractor.trade_ar} />,
          ...(subcontractor.cr
            ? [
                <>
                  <Bi en="C.R. No." ar="س.ت" className="bi--inline" /> {code(subcontractor.cr)}
                </>,
              ]
            : []),
          ...(subcontractor.contactName ? [freeTextLine(subcontractor, 'contactName')] : []),
          code(subcontractor.phone),
        ]
      : ['—'],
  };
}

/* ---------------------------- daily site report --------------------------- */

const REPORT_TITLE: BiText = { en: 'Daily Site Report', ar: 'تقرير الموقع اليومي' };

interface CrewRow {
  row: ManpowerRow;
  item?: BoqItem;
}

const crewColumns: readonly DocTableColumn<CrewRow>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_row, index) => count(index + 1), width: '8mm' },
  { key: 'trade', header: { en: 'Trade', ar: 'المهنة' }, cell: ({ row }) => <Bi en={tradeLabels[row.trade].en} ar={tradeLabels[row.trade].ar} />, width: '44mm' },
  { key: 'item', header: { en: 'Work item', ar: 'بند العمل' }, cell: ({ item }) => boqItemValue(item) },
  { key: 'count', header: { en: 'Headcount', ar: 'العدد' }, cell: ({ row }) => count(row.count), align: 'end', width: '20mm' },
  { key: 'hours', header: { en: 'Hours', ar: 'الساعات' }, cell: ({ row }) => count(row.hours), align: 'end', width: '17mm' },
  { key: 'manDays', header: { en: 'Man-days', ar: 'أيام العمل' }, cell: ({ row }) => count(manDaysOf([row])), align: 'end', width: '21mm' },
];

interface ProgressRow {
  item?: BoqItem;
  boqItemId: string;
  progressPct: number;
}

const progressColumns: readonly DocTableColumn<ProgressRow>[] = [
  { key: 'code', header: { en: 'Item', ar: 'البند' }, cell: (row) => code(row.item?.code ?? '—'), width: '14mm' },
  {
    key: 'description',
    header: { en: 'Description of work', ar: 'وصف الأعمال' },
    cell: (row) => (row.item ? <Bi en={row.item.description_en} ar={row.item.description_ar} /> : '—'),
  },
  { key: 'progress', header: { en: 'Cumulative progress', ar: 'الإنجاز التراكمي' }, cell: (row) => percent(row.progressPct), align: 'end', width: '34mm' },
];

/**
 * The site diary page of one day: weather, progress, issues, attendance by trade and the BOQ progress recorded.
 * Wage rates and the labour cost are internal and stay off the paper.
 */
export function DailyReportSheet({ log, project, boqItems }: { log: SiteLog; project: Project; boqItems: readonly BoqItem[] }) {
  const items = new Map(boqItems.map((item) => [item.id, item]));
  const crew: CrewRow[] = log.manpower.map((row) => ({ row, item: row.boqItemId ? items.get(row.boqItemId) : undefined }));
  const updates: ProgressRow[] = log.progressUpdates.map((update) => ({ ...update, item: items.get(update.boqItemId) }));
  const headcount = log.manpower.reduce((sum, row) => sum + row.count, 0);
  const hasIssues = log.issues_en.trim() !== '' || log.issues_ar.trim() !== '';
  return (
    <DocumentSheet
      title={REPORT_TITLE}
      number={log.number}
      meta={[
        { label: { en: 'Report date', ar: 'تاريخ التقرير' }, value: day(log.date) },
        { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project.code) },
        { label: { en: 'Weather', ar: 'حالة الطقس' }, value: <Bi en={weatherLabels[log.weather].en} ar={weatherLabels[log.weather].ar} /> },
        { label: { en: 'Reported by', ar: 'أعدّه' }, value: person(log.loggedBy) },
        { label: { en: 'Workers on site', ar: 'عدد العمال في الموقع' }, value: count(headcount) },
        { label: { en: 'Man-days', ar: 'أيام العمل' }, value: count(manDaysOf(log.manpower)) },
      ]}
      parties={[siteParty(project)]}
      signatures={[
        { en: 'Site engineer', ar: 'مهندس الموقع' },
        { en: 'Division manager', ar: 'مدير القطاع' },
        { en: 'Client / Engineer', ar: 'المالك / المهندس' },
      ]}
    >
      <DocSection heading={{ en: 'Work carried out', ar: 'الأعمال المنفّذة' }}>
        <Bi en={log.progress_en} ar={log.progress_ar} />
      </DocSection>
      {hasIssues ? (
        <DocSection heading={{ en: 'Issues and delays', ar: 'المعوقات والتأخيرات' }}>
          <Bi en={log.issues_en} ar={log.issues_ar} />
        </DocSection>
      ) : null}
      <DocSection heading={{ en: 'Manpower attendance', ar: 'حضور القوى العاملة' }}>
        {crew.length > 0 ? (
          <DocTable
            columns={crewColumns}
            rows={crew}
            rowKey={(_row, index) => String(index)}
            dense
            footer={
              <tr>
                <td colSpan={3}>
                  <Bi en="Total" ar="الإجمالي" />
                </td>
                <td data-align="end">{count(headcount)}</td>
                <td />
                <td data-align="end">{count(manDaysOf(log.manpower))}</td>
              </tr>
            }
          />
        ) : (
          <Bi en="No attendance was recorded for this day." ar="لم يُسجَّل حضور في هذا اليوم." />
        )}
      </DocSection>
      {updates.length > 0 ? (
        <DocSection heading={{ en: 'Progress recorded', ar: 'الإنجاز المسجَّل' }}>
          <DocTable columns={progressColumns} rows={updates} rowKey={(row) => row.boqItemId} dense />
        </DocSection>
      ) : null}
    </DocumentSheet>
  );
}

export function DailyReportPreview({ log, project, boqItems, onClose }: { log: SiteLog; project: Project; boqItems: readonly BoqItem[]; onClose: () => void }) {
  const { tr } = useI18n();
  return (
    <PrintPreview open onClose={onClose} title={`${tr(REPORT_TITLE)} ${log.number}`} fileName={log.number}>
      <DailyReportSheet log={log} project={project} boqItems={boqItems} />
    </PrintPreview>
  );
}

/* -------------------------- subcontract work order ------------------------ */

const WORK_ORDER_TITLE: BiText = { en: 'Subcontract Work Order', ar: 'أمر عمل مقاول باطن' };

interface ScopeRow {
  order: SubcontractOrder;
  item?: BoqItem;
}

const scopeColumns: readonly DocTableColumn<ScopeRow>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: () => count(1), width: '8mm' },
  { key: 'scope', header: { en: 'Scope of work', ar: 'نطاق العمل' }, cell: ({ order }) => <Bi en={order.scope_en} ar={order.scope_ar} /> },
  { key: 'item', header: { en: 'BOQ item', ar: 'بند جدول الكميات' }, cell: ({ item }) => code(item?.code ?? '—'), width: '22mm' },
  { key: 'value', header: { en: 'Value (OMR)', ar: 'القيمة (ر.ع.)' }, cell: ({ order }) => figure(order.value), align: 'end', width: '30mm' },
];

/** Totals of an amount that carries VAT at `ratePct` (0 = no VAT line), shaped for the kit's totals block. */
function totalsOf(net: Baisa, vat: Baisa, ratePct: number): DocumentTotals {
  return { subtotal: net, discount: 0, taxable: net, exempt: 0, vat, total: net + vat, ratePct: vat > 0 ? ratePct : 0 };
}

export interface WorkOrderSheetProps {
  summary: SubcontractSummary;
  item?: BoqItem;
  /** VAT rate in force, for the note on VAT-registered subcontractors. */
  vatRatePct: number;
}

/** The work order as issued to the subcontractor: scope, value, retention terms and both parties' signatures. */
export function WorkOrderSheet({ summary, item, vatRatePct }: WorkOrderSheetProps) {
  const { order, subcontractor, project } = summary;
  const retention = formatNumber(order.retentionPct, { maxDecimals: 2 });
  // Percentages inside the Arabic text are isolated so the sign stays after the figure.
  const retentionAr = ltr(`${retention}%`);
  const vatRate = formatNumber(vatRatePct, { maxDecimals: 2 });
  const vatNote: BiText =
    subcontractor?.vatRegistered && vatRatePct > 0
      ? {
          en: ` VAT at ${vatRate}% is added to each payment certificate against the subcontractor's tax invoice.`,
          ar: ` تُضاف ضريبة القيمة المضافة بنسبة ${ltr(`${vatRate}%`)} على كل شهادة دفع مقابل الفاتورة الضريبية للمقاول.`,
        }
      : { en: '', ar: '' };
  return (
    <DocumentSheet
      title={WORK_ORDER_TITLE}
      number={order.number}
      status={subcontractStatusLabels[order.status]}
      meta={[
        { label: { en: 'Order date', ar: 'تاريخ الأمر' }, value: day(order.date) },
        { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project?.code ?? '—') },
        { label: { en: 'BOQ item', ar: 'بند جدول الكميات' }, value: boqItemValue(item) },
        { label: { en: 'Retention', ar: 'نسبة المحتجز' }, value: <span className="doc-num">{`${retention}%`}</span> },
        { label: { en: 'Issued by', ar: 'أصدره' }, value: person(order.createdBy) },
        { label: { en: 'Order value (OMR)', ar: 'قيمة الأمر (ر.ع.)' }, value: figure(order.value) },
      ]}
      parties={[subcontractorParty(subcontractor), ...(project ? [siteParty(project)] : [])]}
      amountInWords={order.value}
      notes={{
        en: `The order value is in Omani Rials and excludes VAT. Payment is made against payment certificates for work done; ${retention}% of each certificate is retained and released when the work order is completed and closed.${vatNote.en} The subcontractor follows the site safety rules and the instructions of the site engineer.`,
        ar: `قيمة الأمر بالريال العُماني ولا تشمل ضريبة القيمة المضافة. يتم الدفع بموجب شهادات دفع عن الأعمال المنجزة، ويُحتجز ${retentionAr} من كل شهادة ويُفرج عنه عند إنجاز أمر العمل وإقفاله.${vatNote.ar} يلتزم المقاول بتعليمات السلامة في الموقع وتوجيهات مهندس الموقع.`,
      }}
      signatures={[
        { en: 'Quantity surveyor', ar: 'مهندس الكميات' },
        { en: 'Division manager', ar: 'مدير القطاع' },
        { en: 'Subcontractor', ar: 'مقاول الباطن' },
      ]}
    >
      <DocTable
        columns={scopeColumns}
        rows={[{ order, item }]}
        rowKey={({ order: row }) => row.id}
        footer={
          <tr>
            <td colSpan={3}>
              <Bi en="Order value, excluding VAT (OMR)" ar="قيمة الأمر غير شاملة الضريبة (ر.ع.)" />
            </td>
            <td data-align="end">{figure(order.value)}</td>
          </tr>
        }
      />
    </DocumentSheet>
  );
}

/* ---------------------- subcontract payment certificate ------------------- */

const CERTIFICATE_TITLE: BiText = { en: 'Subcontract Payment Certificate', ar: 'شهادة دفع مقاول باطن' };

interface AccountRow {
  key: string;
  label: BiText;
  amount: Baisa;
  strong?: boolean;
}

const accountColumns: readonly DocTableColumn<AccountRow>[] = [
  { key: 'label', header: { en: 'Summary of account', ar: 'ملخص الحساب' }, cell: (row) => <Bi en={row.label.en} ar={row.label.ar} /> },
  {
    key: 'amount',
    header: common.amountOmr,
    cell: (row) => (row.strong ? <strong>{figure(row.amount)}</strong> : figure(row.amount)),
    align: 'end',
    width: '36mm',
  },
];

const paymentColumns: readonly DocTableColumn<Payment>[] = [
  { key: 'date', header: common.date, cell: (payment) => day(payment.date), width: '26mm' },
  {
    key: 'method',
    header: common.paymentMethod,
    cell: (payment) => <Bi en={paymentMethodLabels[payment.method].en} ar={paymentMethodLabels[payment.method].ar} />,
  },
  { key: 'reference', header: common.reference, cell: (payment) => (payment.reference ? code(payment.reference) : '—') },
  { key: 'amount', header: common.amountOmr, cell: (payment) => figure(payment.amount), align: 'end', width: '32mm' },
];

export interface CertificateSheetProps {
  certificate: SubcontractPayment;
  summary: SubcontractSummary;
  item?: BoqItem;
}

/**
 * One payment certificate of a work order: the account to date (order value, certified before, this certificate,
 * balance of the order), then gross, VAT, retention held and the amount payable, with the payments made against it.
 */
export function CertificateSheet({ certificate, summary, item }: CertificateSheetProps) {
  if (certificate.kind === 'retention_release') return <RetentionReleaseSheet certificate={certificate} summary={summary} item={item} />;
  const { order, subcontractor, project } = summary;
  // Certificates of the order up to and including this one, in the order they were issued.
  const index = summary.certificateList.findIndex((candidate) => candidate.id === certificate.id);
  const earlier = index >= 0 ? summary.certificateList.slice(0, index) : [];
  const certifiedBefore = earlier.reduce((sum, candidate) => sum + candidate.gross, 0);
  const cumulative = certifiedBefore + certificate.gross;
  // The rate the VAT was worked out at, as stored on the certificate (older records: worked back from the amounts).
  const ratePct = certificate.vatRatePct ?? (certificate.gross > 0 ? Math.round((certificate.vat / certificate.gross) * 10000) / 100 : 0);
  const balance = certificate.payable - certificate.paidAmount;

  const account: AccountRow[] = [
    { key: 'value', label: { en: 'Work order value', ar: 'قيمة أمر العمل' }, amount: order.value },
    { key: 'before', label: { en: 'Certified by previous certificates', ar: 'المعتمد في الشهادات السابقة' }, amount: certifiedBefore },
    { key: 'this', label: { en: 'Work certified by this certificate', ar: 'الأعمال المعتمدة في هذه الشهادة' }, amount: certificate.gross, strong: true },
    { key: 'cumulative', label: { en: 'Certified to date', ar: 'المعتمد حتى تاريخه' }, amount: cumulative },
    { key: 'remaining', label: { en: 'Balance of the work order', ar: 'المتبقي من أمر العمل' }, amount: order.value - cumulative },
  ];
  const extraRows: DocTotalsExtraRow[] = [
    {
      label: {
        en: `Less retention ${formatNumber(order.retentionPct, { maxDecimals: 2 })}%`,
        ar: `يخصم: المحتجز ${ltr(`${formatNumber(order.retentionPct, { maxDecimals: 2 })}%`)}`,
      },
      value: certificate.retention,
      negative: true,
    },
    { label: { en: 'Net payable (OMR)', ar: 'صافي المستحق (ر.ع.)' }, value: certificate.payable, emphasis: true },
    ...(certificate.paidAmount > 0
      ? [
          { label: { en: 'Paid', ar: 'المدفوع' }, value: certificate.paidAmount, negative: true },
          { label: { en: 'Balance due (OMR)', ar: 'الرصيد المستحق (ر.ع.)' }, value: balance, emphasis: true },
        ]
      : []),
  ];

  return (
    <DocumentSheet
      title={CERTIFICATE_TITLE}
      number={certificate.number}
      status={settlementStatusLabels[certificate.status]}
      meta={[
        { label: { en: 'Certificate date', ar: 'تاريخ الشهادة' }, value: day(certificate.date) },
        { label: { en: 'Work order', ar: 'أمر العمل' }, value: code(order.number) },
        { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project?.code ?? '—') },
        { label: { en: "Subcontractor's reference", ar: 'مرجع المقاول' }, value: code(certificate.reference) },
        { label: { en: 'BOQ item', ar: 'بند جدول الكميات' }, value: boqItemValue(item) },
        { label: { en: 'Certified by', ar: 'اعتمدها' }, value: person(certificate.certifiedBy) },
      ]}
      parties={[subcontractorParty(subcontractor), ...(project ? [siteParty(project)] : [])]}
      totals={
        <DocTotals
          totals={totalsOf(certificate.gross, certificate.vat, ratePct)}
          // Without VAT the subtotal would only repeat the gross certified.
          hideSubtotal={certificate.vat === 0}
          totalLabel={
            certificate.vat > 0
              ? { en: 'Total with VAT (OMR)', ar: 'الإجمالي شاملاً الضريبة (ر.ع.)' }
              : { en: 'Work certified (OMR)', ar: 'الأعمال المعتمدة (ر.ع.)' }
          }
          extraRows={extraRows}
        />
      }
      amountInWords={certificate.payable}
      notes={{
        en: `Scope: ${order.scope_en}. Retention is held until the work order is completed and closed.`,
        ar: `نطاق العمل: ${order.scope_ar}. يبقى المحتجز لدى الشركة حتى إنجاز أمر العمل وإقفاله.`,
      }}
      signatures={[
        { en: 'Quantity surveyor', ar: 'مهندس الكميات' },
        { en: 'Division manager', ar: 'مدير القطاع' },
        { en: 'Subcontractor', ar: 'مقاول الباطن' },
      ]}
    >
      <DocTable columns={accountColumns} rows={account} rowKey={(row) => row.key} />
      {certificate.payments.length > 0 ? (
        <DocSection heading={{ en: 'Payments made', ar: 'الدفعات المسدَّدة' }}>
          <DocTable columns={paymentColumns} rows={certificate.payments} rowKey={(payment) => payment.id} dense />
        </DocSection>
      ) : null}
    </DocumentSheet>
  );
}

const RELEASE_TITLE: BiText = { en: 'Retention Release Voucher', ar: 'سند الإفراج عن المحتجز' };

/**
 * The retention release of a closed work order: the retention held by its certificates and released to the
 * subcontractor — no work is certified by it — with the payments made against it.
 */
function RetentionReleaseSheet({ certificate, summary, item }: CertificateSheetProps) {
  const { order, subcontractor, project } = summary;
  const ordinary = summary.certificateList.filter((candidate) => candidate.kind !== 'retention_release');
  const certified = ordinary.reduce((sum, candidate) => sum + candidate.gross, 0);
  const held = ordinary.reduce((sum, candidate) => sum + candidate.retention, 0);
  const balance = certificate.payable - certificate.paidAmount;
  const account: AccountRow[] = [
    { key: 'value', label: { en: 'Work order value', ar: 'قيمة أمر العمل' }, amount: order.value },
    { key: 'certified', label: { en: 'Work certified on the order', ar: 'الأعمال المعتمدة على أمر العمل' }, amount: certified },
    {
      key: 'held',
      label: {
        en: `Retention held by the certificates (${formatNumber(order.retentionPct, { maxDecimals: 2 })}%)`,
        ar: `المحتجز من الشهادات (${ltr(`${formatNumber(order.retentionPct, { maxDecimals: 2 })}%`)})`,
      },
      amount: held,
    },
    { key: 'released', label: { en: 'Retention released by this voucher', ar: 'المحتجز المُفرَج عنه بهذا السند' }, amount: certificate.payable, strong: true },
  ];
  const extraRows: DocTotalsExtraRow[] =
    certificate.paidAmount > 0
      ? [
          { label: { en: 'Paid', ar: 'المدفوع' }, value: certificate.paidAmount, negative: true },
          { label: { en: 'Balance due (OMR)', ar: 'الرصيد المستحق (ر.ع.)' }, value: balance, emphasis: true },
        ]
      : [];
  return (
    <DocumentSheet
      title={RELEASE_TITLE}
      number={certificate.number}
      status={settlementStatusLabels[certificate.status]}
      meta={[
        { label: { en: 'Release date', ar: 'تاريخ الإفراج' }, value: day(certificate.date) },
        { label: { en: 'Work order', ar: 'أمر العمل' }, value: code(order.number) },
        { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project?.code ?? '—') },
        { label: { en: 'Reference', ar: 'المرجع' }, value: code(certificate.reference) },
        { label: { en: 'BOQ item', ar: 'بند جدول الكميات' }, value: boqItemValue(item) },
        { label: { en: 'Released by', ar: 'أفرج عنه' }, value: person(certificate.certifiedBy) },
      ]}
      parties={[subcontractorParty(subcontractor), ...(project ? [siteParty(project)] : [])]}
      totals={
        <DocTotals
          totals={totalsOf(certificate.payable, 0, 0)}
          hideSubtotal
          totalLabel={{ en: 'Retention released (OMR)', ar: 'المحتجز المُفرَج عنه (ر.ع.)' }}
          extraRows={extraRows}
        />
      }
      amountInWords={certificate.payable}
      notes={{
        en: `Scope: ${order.scope_en}. The work order is closed; the retention held on it is released to the subcontractor. No work is certified by this voucher.`,
        ar: `نطاق العمل: ${order.scope_ar}. أُقفل أمر العمل، ويُفرَج عن المحتجز لدى الشركة لصالح مقاول الباطن. لا يعتمد هذا السند أي أعمال.`,
      }}
      signatures={[
        { en: 'Quantity surveyor', ar: 'مهندس الكميات' },
        { en: 'Division manager', ar: 'مدير القطاع' },
        { en: 'Subcontractor', ar: 'مقاول الباطن' },
      ]}
    >
      <DocTable columns={accountColumns} rows={account} rowKey={(row) => row.key} />
      {certificate.payments.length > 0 ? (
        <DocSection heading={{ en: 'Payments made', ar: 'الدفعات المسدَّدة' }}>
          <DocTable columns={paymentColumns} rows={certificate.payments} rowKey={(payment) => payment.id} dense />
        </DocSection>
      ) : null}
    </DocumentSheet>
  );
}

/** Print preview of a work order, or of one of its payment certificates when `certificateId` is given. */
export function SubcontractPreview({
  summary,
  item,
  certificateId,
  vatRatePct,
  onClose,
}: {
  summary: SubcontractSummary;
  item?: BoqItem;
  certificateId?: string;
  vatRatePct: number;
  onClose: () => void;
}) {
  const { tr } = useI18n();
  const certificate = certificateId ? summary.certificateList.find((candidate) => candidate.id === certificateId) : undefined;
  if (certificate) {
    return (
      <PrintPreview
        open
        onClose={onClose}
        title={`${tr(certificate.kind === 'retention_release' ? RELEASE_TITLE : CERTIFICATE_TITLE)} ${certificate.number}`}
        fileName={certificate.number}
      >
        <CertificateSheet certificate={certificate} summary={summary} item={item} />
      </PrintPreview>
    );
  }
  return (
    <PrintPreview open onClose={onClose} title={`${tr(WORK_ORDER_TITLE)} ${summary.order.number}`} fileName={summary.order.number}>
      <WorkOrderSheet summary={summary} item={item} vatRatePct={vatRatePct} />
    </PrintPreview>
  );
}
