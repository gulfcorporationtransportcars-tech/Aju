/**
 * Printable documents of the projects module, all on the bilingual A4 sheet of the print kit:
 * "Bill of Quantities — جدول الكميات", "Material Requisition — طلب مواد" and
 * "Material Issue Note — إذن صرف مواد".
 */
import type { ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { formatDate, formatDateTime, formatNumber, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { computeTotals, formatAmount } from '@/core/money';
import { Bi, DocSection, DocTable, DocTotals, DocumentSheet, PrintPreview, type BiText, type DocTableColumn } from '@/core/print';
import { useVat } from '@/core/settings';
import type { Baisa, ISODate } from '@/core/types';
import {
  boqBudgetVsActual,
  projectStatusLabels,
  requisitionStatusLabels,
  unitLabels,
  useConstruction,
  type BoqBudgetRow,
  type BoqItem,
  type Project,
  type Requisition,
  type RequisitionIssue,
  type RequisitionLine,
} from '@/sectors/construction/data';
import { columnText } from '@/sectors/construction/shared/print';
import { groupBoqBySection } from '../lib';

/* ------------------------------ paper helpers ----------------------------- */

/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (date: ISODate) => <span className="doc-num">{formatDate(date, 'en', 'short')}</span>;
const figure = (value: Baisa) => <span className="doc-num">{formatAmount(value)}</span>;
const count = (value: number, maxDecimals = 3) => <span className="doc-num">{formatNumber(value, { maxDecimals })}</span>;
const code = (value: string) => <span className="doc-num">{value}</span>;
const percent = (value: number) => <span className="doc-num">{`${formatNumber(value, { maxDecimals: 1 })}%`}</span>;

/** A person's name in both languages from the employee id stored on a document. */
function person(employeeId: string | undefined): ReactNode {
  const user = findUser(employeeId);
  if (!user) return employeeId ? code(employeeId) : '—';
  return <Bi en={user.name_en} ar={user.name_ar} />;
}

const projectName = (project: Project) => <Bi en={project.name_en} ar={project.name_ar} />;

/* --------------------------- bill of quantities --------------------------- */

const BOQ_TITLE: BiText = { en: 'Bill of Quantities', ar: 'جدول الكميات' };

const boqColumns: readonly DocTableColumn<BoqBudgetRow>[] = [
  { key: 'code', header: { en: 'Item', ar: 'البند' }, cell: (row) => code(row.item.code), width: '12mm' },
  { key: 'description', header: { en: 'Description of work', ar: 'وصف الأعمال' }, cell: (row) => <Bi en={row.item.description_en} ar={row.item.description_ar} /> },
  {
    key: 'unit',
    header: common.unit,
    cell: (row) => <Bi en={unitLabels[row.item.unit].en} ar={unitLabels[row.item.unit].ar} stacked />,
    width: '15mm',
  },
  { key: 'qty', header: common.qty, cell: (row) => count(row.item.quantity), align: 'end', width: '17mm' },
  { key: 'rate', header: { en: 'Rate', ar: 'سعر الوحدة' }, cell: (row) => figure(row.item.rate), align: 'end', width: '19mm' },
  { key: 'amount', header: common.amountOmr, cell: (row) => figure(row.item.amount), align: 'end', width: '24mm' },
  { key: 'progress', header: { en: 'Done', ar: 'الإنجاز' }, cell: (row) => percent(row.progressPct), align: 'end', width: '14mm' },
  { key: 'workDone', header: { en: 'Work done', ar: 'قيمة المنجز' }, cell: (row) => figure(row.workDone), align: 'end', width: '24mm' },
];

interface SectionSummary {
  key: string;
  section_en: string;
  section_ar: string;
  items: number;
  amount: Baisa;
  workDone: Baisa;
}

const summaryColumns: readonly DocTableColumn<SectionSummary>[] = [
  { key: 'section', header: { en: 'Section', ar: 'القسم' }, cell: (row) => <Bi en={row.section_en} ar={row.section_ar} /> },
  { key: 'items', header: { en: 'Items', ar: 'عدد البنود' }, cell: (row) => count(row.items), align: 'end', width: '18mm' },
  { key: 'amount', header: common.amountOmr, cell: (row) => figure(row.amount), align: 'end', width: '30mm' },
  { key: 'workDone', header: { en: 'Work done', ar: 'قيمة المنجز' }, cell: (row) => figure(row.workDone), align: 'end', width: '30mm' },
];

/** The contract bill of quantities of a project with progress to date. Cost budgets are internal and stay off the paper. */
export function BoqSheet({ project }: { project: Project }) {
  const vat = useVat();
  const boqItems = useConstruction((state) => state.boqItems);
  const projectCosts = useConstruction((state) => state.projectCosts);
  const bva = boqBudgetVsActual({ boqItems, projectCosts }, project.id);
  const sections = groupBoqBySection(bva.rows);
  const totals = computeTotals([{ amount: bva.totals.amount }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct });

  return (
    <DocumentSheet
      title={BOQ_TITLE}
      number={project.code}
      status={projectStatusLabels[project.status]}
      meta={[
        { label: { en: 'Project', ar: 'المشروع' }, value: projectName(project) },
        { label: { en: 'Client', ar: 'المالك' }, value: <Bi en={project.clientName_en} ar={project.clientName_ar} /> },
        { label: { en: 'Site', ar: 'الموقع' }, value: <Bi en={project.location_en} ar={project.location_ar} /> },
        { label: { en: 'Start date', ar: 'تاريخ البدء' }, value: day(project.startDate) },
        { label: { en: 'Handover date', ar: 'تاريخ التسليم' }, value: day(project.handoverDate) },
        { label: { en: 'Progress as of', ar: 'الإنجاز حتى تاريخ' }, value: day(todayISO()) },
      ]}
      totals={<DocTotals totals={totals} totalLabel={{ en: 'Total incl. VAT (OMR)', ar: 'الإجمالي شامل الضريبة (ر.ع.)' }} />}
      amountInWords={totals.total}
      notes={{
        en: 'Rates are in Omani Rials and exclude VAT. Progress is the cumulative completion of each item and is the basis of the interim payment certificates.',
        ar: 'الأسعار بالريال العُماني ولا تشمل ضريبة القيمة المضافة. نسبة الإنجاز تراكمية لكل بند وهي أساس شهادات الدفع المرحلية.',
      }}
      signatures={[
        { en: 'Quantity surveyor', ar: 'مهندس الكميات' },
        { en: 'Division manager', ar: 'مدير القطاع' },
        { en: 'Client / Engineer', ar: 'المالك / المهندس' },
      ]}
    >
      {sections.map((section) => (
        <DocSection key={section.key} heading={{ en: section.section_en, ar: section.section_ar }}>
          <DocTable
            columns={boqColumns}
            rows={section.rows}
            rowKey={(row) => row.item.id}
            dense
            footer={
              <tr>
                <td colSpan={5}>
                  <Bi en="Section subtotal" ar="مجموع القسم" />
                </td>
                <td data-align="end">{figure(section.amount)}</td>
                <td />
                <td data-align="end">{figure(section.workDone)}</td>
              </tr>
            }
          />
        </DocSection>
      ))}
      <DocSection heading={{ en: 'Summary', ar: 'الملخص' }}>
        <DocTable
          columns={summaryColumns}
          rows={sections.map((section) => ({
            key: section.key,
            section_en: section.section_en,
            section_ar: section.section_ar,
            items: section.rows.length,
            amount: section.amount,
            workDone: section.workDone,
          }))}
          rowKey={(row) => row.key}
          dense
          footer={
            <tr>
              <td>
                <Bi en="Bill total" ar="إجمالي الجدول" />
              </td>
              <td data-align="end">{count(bva.rows.length)}</td>
              <td data-align="end">{figure(bva.totals.amount)}</td>
              <td data-align="end">{figure(bva.totals.workDone)}</td>
            </tr>
          }
        />
      </DocSection>
    </DocumentSheet>
  );
}

export function BoqPreview({ project, onClose }: { project: Project; onClose: () => void }) {
  const { tr } = useI18n();
  return (
    <PrintPreview open onClose={onClose} title={`${tr(BOQ_TITLE)} ${project.code}`} fileName={`BOQ-${project.code}`}>
      <BoqSheet project={project} />
    </PrintPreview>
  );
}

/* --------------------------- material requisition ------------------------- */

const REQUISITION_TITLE: BiText = { en: 'Material Requisition', ar: 'طلب مواد' };
const ISSUE_TITLE: BiText = { en: 'Material Issue Note', ar: 'إذن صرف مواد' };

const requisitionColumns: readonly DocTableColumn<RequisitionLine>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => count(index + 1), width: '8mm' },
  { key: 'code', header: { en: 'SKU', ar: 'رمز الصنف' }, cell: (line) => code(line.skuCode), width: '26mm' },
  { key: 'name', header: { en: 'Material', ar: 'المادة' }, cell: (line) => <Bi en={line.name_en} ar={line.name_ar} /> },
  { key: 'unit', header: common.unit, cell: (line) => <Bi en={unitLabels[line.unit].en} ar={unitLabels[line.unit].ar} stacked />, width: '15mm' },
  { key: 'requested', header: { en: 'Requested', ar: 'المطلوب' }, cell: (line) => count(line.qty), align: 'end', width: '19mm' },
  { key: 'issued', header: { en: 'Issued', ar: 'المصروف' }, cell: (line) => count(line.issuedQty), align: 'end', width: '19mm' },
  { key: 'balance', header: { en: 'Balance', ar: 'الباقي' }, cell: (line) => count(Math.max(0, line.qty - line.issuedQty)), align: 'end', width: '19mm' },
];

interface DocParties {
  project: Project;
  item?: BoqItem;
}

function siteParty({ project }: DocParties) {
  return {
    heading: { en: 'Deliver to site', ar: 'التسليم إلى الموقع' },
    lines: [
      <Bi en={`${project.code} ${project.name_en}`} ar={`${project.name_ar} ${project.code}`} />,
      <Bi en={project.location_en} ar={project.location_ar} />,
    ],
  };
}

const warehouseParty = {
  heading: { en: 'Issued from', ar: 'جهة الصرف' },
  lines: [
    <Bi en="Building materials warehouse" ar="مستودع مواد البناء" />,
    <Bi en="Internal transfer at average cost, no VAT" ar="تحويل داخلي بمتوسط التكلفة، بدون ضريبة" />,
  ],
};

function requisitionMeta(requisition: Requisition, { project, item }: DocParties) {
  return [
    { label: { en: 'Requisition date', ar: 'تاريخ الطلب' }, value: day(requisition.date) },
    { label: { en: 'Needed by', ar: 'مطلوب قبل' }, value: day(requisition.neededBy) },
    { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project.code) },
    {
      label: { en: 'BOQ item', ar: 'بند جدول الكميات' },
      value: item ? (
        <>
          {code(item.code)} <Bi en={item.description_en} ar={item.description_ar} />
        </>
      ) : (
        <Bi en="General" ar="عام" />
      ),
    },
    { label: { en: 'Requested by', ar: 'مقدّم الطلب' }, value: person(requisition.requestedBy) },
    {
      label: requisition.status === 'rejected' ? { en: 'Rejected by', ar: 'رفضه' } : { en: 'Approved by', ar: 'اعتمده' },
      value: requisition.decidedBy ? person(requisition.decidedBy) : <Bi en="Awaiting approval" ar="بانتظار الاعتماد" />,
    },
  ];
}

/** The requisition as raised: what the site asked for, what has been issued and what is still to come. */
export function RequisitionSheet({ requisition, project, item }: { requisition: Requisition } & DocParties) {
  const notes: BiText[] = [];
  // Each language column gets the text in its own language; a one-language text prints once, in its column.
  const add = (field: string, label: BiText) => {
    const en = columnText(requisition, field, 'en');
    const ar = columnText(requisition, field, 'ar');
    if (en || ar) notes.push({ en: en ? `${label.en}: ${en}` : '', ar: ar ? `${label.ar}: ${ar}` : '' });
  };
  add('note', { en: 'Note', ar: 'ملاحظة' });
  add('rejectionReason', { en: 'Reason for rejection', ar: 'سبب الرفض' });
  return (
    <DocumentSheet
      title={REQUISITION_TITLE}
      number={requisition.number}
      status={requisitionStatusLabels[requisition.status]}
      meta={requisitionMeta(requisition, { project, item })}
      parties={[siteParty({ project }), warehouseParty]}
      notes={
        notes.length > 0
          ? { en: notes.map((note) => note.en).filter(Boolean).join('\n'), ar: notes.map((note) => note.ar).filter(Boolean).join('\n') }
          : undefined
      }
      signatures={[
        { en: 'Site engineer', ar: 'مهندس الموقع' },
        { en: 'Division manager', ar: 'مدير القطاع' },
        { en: 'Storekeeper', ar: 'أمين المستودع' },
      ]}
    >
      <DocTable columns={requisitionColumns} rows={requisition.lines} rowKey={(line) => line.id} />
    </DocumentSheet>
  );
}

interface IssueRow {
  key: string;
  skuCode: string;
  name_en: string;
  name_ar: string;
  unit: RequisitionLine['unit'] | null;
  qty: number;
  unitCost: Baisa;
  cost: Baisa;
  stockAfter: number;
}

const issueColumns: readonly DocTableColumn<IssueRow>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_row, index) => count(index + 1), width: '8mm' },
  { key: 'code', header: { en: 'SKU', ar: 'رمز الصنف' }, cell: (row) => code(row.skuCode), width: '26mm' },
  { key: 'name', header: { en: 'Material', ar: 'المادة' }, cell: (row) => <Bi en={row.name_en} ar={row.name_ar} /> },
  {
    key: 'unit',
    header: common.unit,
    cell: (row) => (row.unit ? <Bi en={unitLabels[row.unit].en} ar={unitLabels[row.unit].ar} stacked /> : '—'),
    width: '15mm',
  },
  { key: 'qty', header: { en: 'Issued', ar: 'المصروف' }, cell: (row) => count(row.qty), align: 'end', width: '18mm' },
  { key: 'unitCost', header: { en: 'Unit cost', ar: 'تكلفة الوحدة' }, cell: (row) => figure(row.unitCost), align: 'end', width: '19mm' },
  { key: 'cost', header: { en: 'Cost (OMR)', ar: 'التكلفة (ر.ع.)' }, cell: (row) => figure(row.cost), align: 'end', width: '23mm' },
];

/** One issue from the warehouse against a requisition: quantities handed over and the cost charged to the project. */
export function IssueNoteSheet({ requisition, issue, project, item }: { requisition: Requisition; issue: RequisitionIssue } & DocParties) {
  const index = requisition.issues.findIndex((candidate) => candidate.id === issue.id);
  const rows: IssueRow[] = issue.lines.map((line) => {
    const source = requisition.lines.find((candidate) => candidate.id === line.lineId);
    return {
      key: line.lineId,
      skuCode: source?.skuCode ?? line.skuId,
      name_en: source?.name_en ?? '',
      name_ar: source?.name_ar ?? '',
      unit: source?.unit ?? null,
      qty: line.qty,
      unitCost: line.unitCost,
      cost: line.cost,
      stockAfter: line.stockAfter,
    };
  });
  return (
    <DocumentSheet
      title={ISSUE_TITLE}
      number={`${requisition.number}/${index + 1}`}
      meta={[
        { label: { en: 'Issued on', ar: 'تاريخ الصرف' }, value: code(formatDateTime(issue.at, 'en', 'short')) },
        { label: { en: 'Requisition', ar: 'طلب المواد' }, value: code(requisition.number) },
        { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project.code) },
        {
          label: { en: 'BOQ item', ar: 'بند جدول الكميات' },
          value: item ? (
            <>
              {code(item.code)} <Bi en={item.description_en} ar={item.description_ar} />
            </>
          ) : (
            <Bi en="General" ar="عام" />
          ),
        },
        { label: { en: 'Issued by', ar: 'صرفه' }, value: person(issue.issuedBy) },
        { label: { en: 'Requested by', ar: 'مقدّم الطلب' }, value: person(requisition.requestedBy) },
      ]}
      parties={[siteParty({ project }), warehouseParty]}
      notes={{
        en: `The cost of OMR ${formatAmount(issue.total)} is charged to the job cost of ${project.code} at the warehouse average cost. Internal transfer: no revenue and no VAT.`,
        ar: `تُحمَّل تكلفة قدرها ${formatAmount(issue.total)} ر.ع. على تكلفة المشروع ${project.code} بمتوسط تكلفة المستودع. تحويل داخلي: بلا إيراد وبلا ضريبة.`,
      }}
      signatures={[
        { en: 'Issued by (storekeeper)', ar: 'أمين المستودع' },
        { en: 'Received on site by', ar: 'المستلم في الموقع' },
      ]}
    >
      <DocTable
        columns={issueColumns}
        rows={rows}
        rowKey={(row) => row.key}
        footer={
          <tr>
            <td colSpan={6}>
              <Bi en="Cost charged to the project (OMR)" ar="التكلفة المحمّلة على المشروع (ر.ع.)" />
            </td>
            <td data-align="end">{figure(issue.total)}</td>
          </tr>
        }
      />
    </DocumentSheet>
  );
}

/** Print preview of a requisition, or of one of its issue notes when `issueId` is given. */
export function RequisitionPreview({
  requisition,
  project,
  item,
  issueId,
  onClose,
}: { requisition: Requisition; issueId?: string; onClose: () => void } & DocParties) {
  const { tr } = useI18n();
  const issue = issueId ? requisition.issues.find((candidate) => candidate.id === issueId) : undefined;
  if (issue) {
    const number = `${requisition.number}-${requisition.issues.indexOf(issue) + 1}`;
    return (
      <PrintPreview open onClose={onClose} title={`${tr(ISSUE_TITLE)} ${number}`} fileName={`ISSUE-${number}`}>
        <IssueNoteSheet requisition={requisition} issue={issue} project={project} item={item} />
      </PrintPreview>
    );
  }
  return (
    <PrintPreview open onClose={onClose} title={`${tr(REQUISITION_TITLE)} ${requisition.number}`} fileName={requisition.number}>
      <RequisitionSheet requisition={requisition} project={project} item={item} />
    </PrintPreview>
  );
}
