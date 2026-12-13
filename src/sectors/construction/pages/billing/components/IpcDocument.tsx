/**
 * The printed "Interim Payment Certificate — شهادة دفع مرحلية" on the bilingual A4 sheet of the print kit:
 * summary of account, BOQ progress table, approved variations, the deductions down to the amount receivable,
 * amount in words and the three signature boxes. Every figure is the one stored on the certificate.
 */
import type { ReactNode } from 'react';
import { findUser } from '@/core/auth';
import { arabicDays, formatDate, formatNumber } from '@/core/date';
import { common } from '@/core/i18n/common';
import { formatAmount, sumBy, type DocumentTotals } from '@/core/money';
import {
  Bi,
  DocKeyValues,
  DocSection,
  DocTable,
  DocTotals,
  DocumentSheet,
  type BiText,
  type DocTableColumn,
  type DocTotalsExtraRow,
} from '@/core/print';
import type { Baisa, ISODate } from '@/core/types';
import {
  ipcStatusLabels,
  isCertified,
  vocab,
  type BoqItem,
  type Ipc,
  type IpcItem,
  type IpcVariation,
  type Project,
  type VariationOrder,
} from '@/sectors/construction/data';
import { freeTextLine } from '@/sectors/construction/shared/print';
import { advanceOutstandingAfter, arabicMonths, ipcContractSnapshot, ltr, retentionHeldAfter } from '../lib';

/* ------------------------------ paper helpers ----------------------------- */

/** Dates on paper are numeric (dd/mm/yyyy) so they read the same in both languages. */
const day = (date: ISODate) => <span className="doc-num">{formatDate(date, 'en', 'short')}</span>;
const figure = (value: Baisa) => <span className="doc-num">{formatAmount(value)}</span>;
const code = (value: string) => <span className="doc-num">{value}</span>;
/** A percentage kept in reading order inside Arabic text (`10%`, never `%10`). */
const pct = (value: number) => ltr(`${formatNumber(value, { maxDecimals: 2 })}%`);
const percent = (value: number) => <span className="doc-num">{pct(value)}</span>;

/** A person's name in both languages from the employee id stored on a document. */
function person(employeeId: string | undefined): ReactNode {
  const user = findUser(employeeId);
  if (!user) return employeeId ? code(employeeId) : '—';
  return <Bi en={user.name_en} ar={user.name_ar} />;
}

const TITLE: BiText = { en: 'Interim Payment Certificate', ar: 'شهادة دفع مرحلية' };

/* ------------------------------- BOQ table -------------------------------- */

interface BoqLine {
  item: IpcItem;
  boq: BoqItem | undefined;
}

const boqColumns: readonly DocTableColumn<BoqLine>[] = [
  { key: 'code', header: { en: 'Item', ar: 'البند' }, cell: (line) => code(line.item.code), width: '11mm' },
  {
    key: 'description',
    header: { en: 'Description of work', ar: 'وصف الأعمال' },
    cell: (line) => (line.boq ? <Bi en={line.boq.description_en} ar={line.boq.description_ar} /> : '—'),
  },
  { key: 'amount', header: { en: 'Contract amount', ar: 'قيمة البند' }, cell: (line) => figure(line.item.amount), align: 'end', width: '22mm' },
  { key: 'previousPct', header: { en: 'Previous', ar: 'السابق' }, cell: (line) => percent(line.item.previousPct), align: 'end', width: '15mm' },
  { key: 'cumulativePct', header: { en: 'To date', ar: 'التراكمي' }, cell: (line) => percent(line.item.cumulativePct), align: 'end', width: '15mm' },
  { key: 'cumulativeValue', header: { en: 'Value to date', ar: 'القيمة التراكمية' }, cell: (line) => figure(line.item.cumulativeValue), align: 'end', width: '21mm' },
  { key: 'previousValue', header: { en: 'Previous value', ar: 'القيمة السابقة' }, cell: (line) => figure(line.item.previousValue), align: 'end', width: '21mm' },
  { key: 'thisValue', header: { en: 'This period', ar: 'هذه الفترة' }, cell: (line) => figure(line.item.thisValue), align: 'end', width: '21mm' },
];

interface VariationLine {
  variation: IpcVariation;
  order: VariationOrder | undefined;
}

const variationColumns: readonly DocTableColumn<VariationLine>[] = [
  { key: 'number', header: { en: 'Variation', ar: 'أمر التغيير' }, cell: (line) => code(line.variation.number), width: '28mm' },
  {
    key: 'description',
    header: { en: 'Description', ar: 'الوصف' },
    cell: (line) => (line.order ? <Bi en={line.order.description_en} ar={line.order.description_ar} /> : '—'),
  },
  { key: 'amount', header: { en: 'Amount (OMR)', ar: 'القيمة (ر.ع.)' }, cell: (line) => figure(line.variation.amount), align: 'end', width: '24mm' },
  { key: 'completion', header: { en: 'Done', ar: 'الإنجاز' }, cell: (line) => percent(line.variation.completionPct), align: 'end', width: '16mm' },
  { key: 'value', header: { en: 'Value to date', ar: 'القيمة التراكمية' }, cell: (line) => figure(line.variation.value), align: 'end', width: '24mm' },
];

/* --------------------------------- sheet ---------------------------------- */

export interface IpcDocumentProps {
  ipc: Ipc;
  project: Project;
  /** Open balance of the certificate, from the data layer's `ipcHistory` (0 until it is certified). */
  balance: Baisa;
  boqItems: readonly BoqItem[];
  variations: readonly VariationOrder[];
}

export function IpcDocument({ ipc, project, balance, boqItems, variations }: IpcDocumentProps) {
  const certified = isCertified(ipc);
  const contract = ipcContractSnapshot(ipc, project);
  const boqById = new Map(boqItems.map((item) => [item.id, item]));
  const variationById = new Map(variations.map((order) => [order.id, order]));
  const boqLines: BoqLine[] = ipc.items.map((item) => ({ item, boq: boqById.get(item.boqItemId) }));
  const variationLines: VariationLine[] = ipc.variations.map((variation) => ({ variation, order: variationById.get(variation.variationId) }));

  // The certificate's gross heads the totals block; the deductions, the VAT and the amount receivable follow.
  const totals: DocumentTotals = {
    subtotal: ipc.thisGross,
    discount: 0,
    taxable: ipc.thisGross,
    exempt: 0,
    vat: 0,
    total: ipc.thisGross,
    ratePct: 0,
  };
  const extraRows: DocTotalsExtraRow[] = [
    {
      label: {
        en: `Less advance recovery (${pct(project.advanceRecoveryPct)})`,
        ar: `يخصم: استرداد الدفعة المقدمة (${pct(project.advanceRecoveryPct)})`,
      },
      value: ipc.advanceRecovery,
      negative: true,
    },
    {
      label: { en: `Less retention (${pct(project.retentionPct)})`, ar: `يخصم: المحتجز (${pct(project.retentionPct)})` },
      value: ipc.retention,
      negative: true,
    },
    { label: vocab.netCertified, value: ipc.netCertified, emphasis: true },
    // VAT is charged on this certificate's gross (the value of work certified), so its line names that base.
    ...(ipc.vatRatePct > 0
      ? [
          {
            label: {
              en: `VAT ${pct(ipc.vatRatePct)} on ${ltr(formatAmount(Math.max(0, ipc.thisGross)))}`,
              ar: `ضريبة القيمة المضافة ${pct(ipc.vatRatePct)} على ${ltr(formatAmount(Math.max(0, ipc.thisGross)))}`,
            },
            value: ipc.vat,
          },
        ]
      : []),
    { label: vocab.totalReceivable, value: ipc.totalReceivable, emphasis: true },
    ...(certified && ipc.paidAmount > 0
      ? [
          { label: { en: 'Received', ar: 'المحصَّل' }, value: ipc.paidAmount, negative: true },
          { label: common.balanceDue, value: balance, emphasis: true },
        ]
      : []),
  ];

  const capClause: BiText =
    project.retentionCapPct !== undefined
      ? {
          en: `, up to ${pct(project.retentionCapPct)} of the contract value,`,
          ar: ` وبما لا يتجاوز ${pct(project.retentionCapPct)} من قيمة العقد`,
        }
      : { en: '', ar: '' };
  const notes: BiText = {
    en:
      `Retention of ${pct(project.retentionPct)} is withheld from each certificate${capClause.en} and released in two halves: at practical completion and at the end of the ${project.dlpMonths}-month defects liability period.\n` +
      `Payment is due within ${project.paymentTermsDays} days of certification. Amounts are in Omani Rials; VAT is charged on the value of work certified.`,
    ar:
      `يُحتجز ${pct(project.retentionPct)} من كل مستخلص${capClause.ar}، ويُفرج عنه على دفعتين متساويتين: عند الإنجاز العملي، وعند انتهاء فترة ضمان العيوب البالغة ${arabicMonths(project.dlpMonths)}.\n` +
      `يستحق السداد خلال ${arabicDays(project.paymentTermsDays)} من تاريخ الاعتماد. المبالغ بالريال العُماني، وتُحتسب ضريبة القيمة المضافة على قيمة الأعمال المعتمدة.`,
  };

  return (
    <DocumentSheet
      title={TITLE}
      number={ipc.number}
      status={ipcStatusLabels[ipc.status]}
      meta={[
        { label: { en: 'Certificate date', ar: 'تاريخ الشهادة' }, value: day(ipc.certifiedDate ?? ipc.date) },
        { label: { en: 'Work done up to', ar: 'الأعمال المنجزة حتى' }, value: day(ipc.periodEnd) },
        { label: { en: 'Certificate no.', ar: 'رقم المستخلص' }, value: code(String(ipc.seq)) },
        { label: { en: 'Payment due', ar: 'تاريخ الاستحقاق' }, value: ipc.dueDate ? day(ipc.dueDate) : '—' },
        { label: { en: 'Project code', ar: 'رمز المشروع' }, value: code(project.code) },
        { label: { en: 'Prepared by', ar: 'أعدّها' }, value: person(ipc.createdBy) },
      ]}
      parties={[
        {
          heading: { en: 'Employer', ar: 'صاحب العمل' },
          lines: [
            <Bi en={project.clientName_en} ar={project.clientName_ar} />,
            ...(project.clientContact ? [freeTextLine(project, 'clientContact')] : []),
            ...(project.clientPhone ? [code(project.clientPhone)] : []),
          ],
        },
        {
          heading: { en: 'Project', ar: 'المشروع' },
          lines: [
            <Bi en={project.name_en} ar={project.name_ar} />,
            <Bi en={project.location_en} ar={project.location_ar} />,
            <Bi en={project.wilayat_en} ar={project.wilayat_ar} />,
          ],
        },
      ]}
      totals={<DocTotals totals={totals} totalLabel={{ en: 'Gross this certificate (OMR)', ar: 'إجمالي هذا المستخلص (ر.ع.)' }} extraRows={extraRows} hideSubtotal />}
      amountInWords={ipc.totalReceivable}
      notes={notes}
      signatures={[
        { en: 'Contractor’s quantity surveyor', ar: 'مهندس الكميات (المقاول)' },
        { en: 'Engineer', ar: 'الاستشاري' },
        { en: 'Client', ar: 'المالك' },
      ]}
    >
      <DocSection heading={{ en: 'Summary of account', ar: 'ملخص الحساب' }}>
        <DocKeyValues
          columns={4}
          items={[
            { label: { en: 'Original contract value', ar: 'قيمة العقد الأصلية' }, value: figure(contract.original) },
            { label: { en: 'Approved variations', ar: 'أوامر التغيير المعتمدة' }, value: figure(contract.variations) },
            { label: vocab.revisedContractValue, value: figure(contract.revised) },
            { label: vocab.grossCumulative, value: figure(ipc.grossCumulative) },
            { label: { en: 'BOQ work done to date', ar: 'المنجز من جدول الكميات' }, value: figure(ipc.boqWorkDone) },
            { label: { en: 'Variations done to date', ar: 'المنجز من أوامر التغيير' }, value: figure(ipc.variationWorkDone) },
            { label: vocab.previousCertified, value: figure(ipc.previousCertified) },
            { label: vocab.thisGross, value: figure(ipc.thisGross) },
            { label: { en: 'Advance received', ar: 'الدفعة المقدمة المستلمة' }, value: figure(ipc.advanceReceived) },
            { label: { en: 'Advance recovered before', ar: 'المسترد من المقدمة سابقاً' }, value: figure(ipc.advanceRecoveredBefore) },
            { label: { en: 'Advance outstanding after', ar: 'رصيد المقدمة بعد المستخلص' }, value: figure(advanceOutstandingAfter(ipc)) },
            {
              label: { en: 'Retention cap', ar: 'سقف المحتجز' },
              value: ipc.retentionCap !== undefined ? figure(ipc.retentionCap) : <Bi en="No cap" ar="بلا سقف" />,
            },
            { label: { en: 'Retention held before', ar: 'المحتجز سابقاً' }, value: figure(ipc.retentionHeldBefore) },
            { label: { en: 'Retention held after', ar: 'المحتجز بعد المستخلص' }, value: figure(retentionHeldAfter(ipc)) },
          ]}
        />
      </DocSection>

      <DocSection heading={{ en: 'BOQ progress', ar: 'إنجاز جدول الكميات' }}>
        <DocTable
          columns={boqColumns}
          rows={boqLines}
          rowKey={(line) => line.item.boqItemId}
          dense
          footer={
            <tr>
              <td colSpan={2}>
                <Bi en="Total" ar="الإجمالي" />
              </td>
              <td data-align="end">{figure(sumBy(ipc.items, (item) => item.amount))}</td>
              <td />
              <td />
              <td data-align="end">{figure(ipc.boqWorkDone)}</td>
              <td data-align="end">{figure(sumBy(ipc.items, (item) => item.previousValue))}</td>
              <td data-align="end">{figure(sumBy(ipc.items, (item) => item.thisValue))}</td>
            </tr>
          }
        />
      </DocSection>

      {variationLines.length > 0 ? (
        <DocSection heading={{ en: 'Approved variations', ar: 'أوامر التغيير المعتمدة' }}>
          <DocTable
            columns={variationColumns}
            rows={variationLines}
            rowKey={(line) => line.variation.variationId}
            dense
            footer={
              <tr>
                <td colSpan={2}>
                  <Bi en="Total" ar="الإجمالي" />
                </td>
                <td data-align="end">{figure(contract.variations)}</td>
                <td />
                <td data-align="end">{figure(ipc.variationWorkDone)}</td>
              </tr>
            }
          />
        </DocSection>
      ) : null}
    </DocumentSheet>
  );
}
