/**
 * Type-level contract check for the print kit (compiled by `tsc`, never executed).
 *
 * The `Contract` types below are the public API promised to the sector teams,
 * written out independently of the implementation. Each one must be accepted
 * by the real component: if a prop is renamed, removed, narrowed or made
 * required, this file stops compiling. The usage section then exercises every
 * prop once, including the optional ones and both shapes of union props.
 */
import type { ComponentProps, JSX, ReactNode } from 'react';
import { computeTotals, omr, type DocumentTotals } from '@/core/money';
import type { Baisa, ISODateTime } from '@/core/types';
import {
  amountInWords,
  Bi,
  CompanyMark,
  DocKeyValues,
  DocSection,
  DocTable,
  DocTotals,
  DocumentSheet,
  PaperFit,
  PrintPreview,
  printNow,
  QrCode,
  ThermalReceipt,
  ThermalReport,
  usePrint,
  type BiProps,
  type BiText,
  type DocKeyValue,
  type DocKeyValuesProps,
  type DocParty,
  type DocSectionProps,
  type DocTableColumn,
  type DocTableProps,
  type DocTotalsExtraRow,
  type DocTotalsProps,
  type DocumentSheetProps,
  type PaperFitProps,
  type PaperSize,
  type PrintNowOptions,
  type PrintOptions,
  type PrintPreviewProps,
  type QrCodeProps,
  type ThermalMeta,
  type ThermalReceiptLine,
  type ThermalReceiptModifier,
  type ThermalReceiptProps,
  type ThermalReportProps,
  type ThermalReportRow,
  type ThermalReportSection,
} from '@/core/print';

/* ------------------------------- type helpers ------------------------------ */

/** `true` only when `Actual` accepts everything the contract allows a caller to pass. */
type Accepts<Contract, Actual> = [Contract] extends [Actual] ? true : false;
/** `true` only when both types are mutually assignable. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** Compiles only for `true` — a failed check is `false`, which does not satisfy the constraint. */
const ok = <T extends true>(): T => true as T;

// The helpers themselves: a mismatch must be a compile error, not silently accepted.
// @ts-expect-error — 'a4' alone is not the paper union
ok<Same<'a4' | 'receipt80', 'a4'>>();
// @ts-expect-error — a number is not an accepted QR value
ok<Accepts<{ value: number }, { value: string }>>();
// @ts-expect-error — a missing required prop is not accepted
ok<Accepts<{ value: string }, { value: string; size: number }>>();

/* --------------------------------- contract -------------------------------- */

namespace Contract {
  export interface BiText {
    en: string;
    ar: string;
  }

  export interface PrintPreview {
    open: boolean;
    onClose: () => void;
    title: string;
    paper?: 'a4' | 'receipt80';
    children: ReactNode;
    fileName?: string;
    onPrinted?: () => void;
    toolbar?: ReactNode;
  }

  export type Print = (opts?: { paper?: 'a4' | 'receipt80'; fileName?: string }) => void;

  export interface DocumentSheet {
    title: BiText;
    number: string;
    status?: BiText;
    branchId?: string;
    meta: readonly { label: BiText; value: ReactNode }[];
    parties?: readonly { heading: BiText; lines: readonly ReactNode[] }[];
    children: ReactNode;
    totals?: ReactNode;
    amountInWords?: Baisa;
    notes?: BiText | ReactNode;
    signatures?: readonly BiText[];
    qr?: { value: string; caption?: BiText };
    footerNote?: BiText;
  }

  export interface DocTable<T> {
    columns: readonly {
      key: string;
      header: BiText;
      cell: (row: T, index: number) => ReactNode;
      align?: 'start' | 'end' | 'center';
      width?: string;
    }[];
    rows: readonly T[];
    rowKey: (row: T, index: number) => string;
    footer?: ReactNode;
    dense?: boolean;
  }

  export interface DocTotals {
    totals: DocumentTotals;
    extraRows?: readonly { label: BiText; value: Baisa; emphasis?: boolean; negative?: boolean }[];
    totalLabel?: BiText;
    hideSubtotal?: boolean;
  }

  export interface DocSection {
    heading?: BiText;
    children: ReactNode;
  }

  export interface DocKeyValues {
    items: readonly { label: BiText; value: ReactNode }[];
    columns?: 2 | 3 | 4;
  }

  export interface Bi {
    en: string;
    ar: string;
    className?: string;
    stacked?: boolean;
  }

  export interface ThermalReceipt {
    branchId?: string;
    title?: BiText;
    number: string;
    dateTime: ISODateTime;
    cashier?: string;
    meta?: readonly { label: BiText; value: ReactNode }[];
    lines: readonly {
      name_ar: string;
      name_en: string;
      qty: number;
      unitPrice: Baisa;
      total: Baisa;
      modifiers?: readonly { name_ar: string; name_en: string; price?: Baisa }[];
      note?: string;
    }[];
    totals: DocumentTotals;
    tenders?: readonly { label: BiText; amount: Baisa }[];
    change?: Baisa;
    footer?: BiText;
    qr?: string;
    pricesIncludeVat?: boolean;
  }

  export interface ThermalReport {
    title: BiText;
    branchId?: string;
    meta?: readonly { label: BiText; value: ReactNode }[];
    sections: readonly {
      heading?: BiText;
      rows: readonly { label: BiText; value: ReactNode; emphasis?: boolean }[];
    }[];
    footer?: BiText;
  }

  export interface QrCode {
    value: string;
    size?: number;
    title?: string;
    className?: string;
  }
}

/* -------------------- every contract prop is accepted ---------------------- */

interface Row {
  id: string;
  name_en: string;
  name_ar: string;
  amount: Baisa;
}

export const propsAccepted = [
  ok<Accepts<Contract.PrintPreview, ComponentProps<typeof PrintPreview>>>(),
  ok<Accepts<Contract.PrintPreview, PrintPreviewProps>>(),
  ok<Accepts<Contract.DocumentSheet, ComponentProps<typeof DocumentSheet>>>(),
  ok<Accepts<Contract.DocumentSheet, DocumentSheetProps>>(),
  ok<Accepts<Contract.DocTable<Row>, DocTableProps<Row>>>(),
  ok<Accepts<Contract.DocTotals, ComponentProps<typeof DocTotals>>>(),
  ok<Accepts<Contract.DocTotals, DocTotalsProps>>(),
  ok<Accepts<Contract.DocSection, ComponentProps<typeof DocSection>>>(),
  ok<Accepts<Contract.DocSection, DocSectionProps>>(),
  ok<Accepts<Contract.DocKeyValues, ComponentProps<typeof DocKeyValues>>>(),
  ok<Accepts<Contract.DocKeyValues, DocKeyValuesProps>>(),
  ok<Accepts<Contract.Bi, ComponentProps<typeof Bi>>>(),
  ok<Accepts<Contract.Bi, BiProps>>(),
  ok<Accepts<Contract.ThermalReceipt, ComponentProps<typeof ThermalReceipt>>>(),
  ok<Accepts<Contract.ThermalReceipt, ThermalReceiptProps>>(),
  ok<Accepts<Contract.ThermalReport, ComponentProps<typeof ThermalReport>>>(),
  ok<Accepts<Contract.ThermalReport, ThermalReportProps>>(),
  ok<Accepts<Contract.QrCode, ComponentProps<typeof QrCode>>>(),
  ok<Accepts<Contract.QrCode, QrCodeProps>>(),
] as const;

/* --------- nothing beyond the contract is required from a caller ----------- */

// If the kit ever added a required prop, the contract's props would no longer be enough to render it.
export const nothingExtraRequired = [
  ok<Same<keyof Contract.PrintPreview, keyof PrintPreviewProps>>(),
  ok<Same<keyof Contract.DocumentSheet, keyof DocumentSheetProps>>(),
  ok<Same<keyof Contract.DocTable<Row>, keyof DocTableProps<Row>>>(),
  ok<Same<keyof Contract.DocTotals, keyof DocTotalsProps>>(),
  ok<Same<keyof Contract.DocSection, keyof DocSectionProps>>(),
  ok<Same<keyof Contract.DocKeyValues, keyof DocKeyValuesProps>>(),
  ok<Same<keyof Contract.Bi, keyof BiProps>>(),
  ok<Same<keyof Contract.ThermalReceipt, keyof ThermalReceiptProps>>(),
  ok<Same<keyof Contract.ThermalReport, keyof ThermalReportProps>>(),
  ok<Same<keyof Contract.QrCode, keyof QrCodeProps>>(),
] as const;

/* ------------------------- exported types and helpers ---------------------- */

export const typesMatch = [
  ok<Same<BiText, Contract.BiText>>(),
  ok<Same<PaperSize, 'a4' | 'receipt80'>>(),
  ok<Same<PrintOptions, { paper?: 'a4' | 'receipt80'; fileName?: string }>>(),
  ok<Same<NonNullable<PrintPreviewProps['paper']>, PaperSize>>(),
  ok<Same<DocKeyValue, { label: BiText; value: ReactNode }>>(),
  ok<Same<DocParty, { heading: BiText; lines: readonly ReactNode[] }>>(),
  ok<Same<DocTotalsExtraRow, { label: BiText; value: Baisa; emphasis?: boolean; negative?: boolean }>>(),
  ok<Same<DocTableColumn<Row>, Contract.DocTable<Row>['columns'][number]>>(),
  ok<Same<ThermalMeta, { label: BiText; value: ReactNode }>>(),
  ok<Same<ThermalReceiptLine, Contract.ThermalReceipt['lines'][number]>>(),
  ok<Same<ThermalReceiptModifier, { name_ar: string; name_en: string; price?: Baisa }>>(),
  ok<Same<ThermalReportSection, Contract.ThermalReport['sections'][number]>>(),
  ok<Same<ThermalReportRow, { label: BiText; value: ReactNode; emphasis?: boolean }>>(),
  // Functions and hooks.
  ok<Same<ReturnType<typeof usePrint>, { print: Contract.Print }>>(),
  ok<Same<typeof amountInWords, (baisa: Baisa, lang: 'ar' | 'en') => string>>(),
  ok<Same<ReturnType<typeof PrintPreview>, JSX.Element | null>>(),
  ok<Same<ReturnType<typeof DocumentSheet>, JSX.Element>>(),
  ok<Same<ReturnType<typeof DocTotals>, JSX.Element>>(),
  ok<Same<ReturnType<typeof DocSection>, JSX.Element>>(),
  ok<Same<ReturnType<typeof DocKeyValues>, JSX.Element>>(),
  ok<Same<ReturnType<typeof Bi>, JSX.Element>>(),
  ok<Same<ReturnType<typeof ThermalReceipt>, JSX.Element>>(),
  ok<Same<ReturnType<typeof ThermalReport>, JSX.Element>>(),
  ok<Same<ReturnType<typeof QrCode>, JSX.Element>>(),
  ok<Same<ReturnType<typeof printNow>, Promise<void>>>(),
  // Additions beyond the brief stay optional extras.
  ok<Same<PrintNowOptions, PrintOptions & { onPrinted?: () => void }>>(),
  ok<Same<PaperFitProps, { children: ReactNode; zoom?: number | 'fit'; className?: string; onScale?: (scale: number) => void }>>(),
  ok<Same<ComponentProps<typeof CompanyMark>, { mono?: boolean; className?: string }>>(),
] as const;

/* ---------------- misuse that the types must keep rejecting ---------------- */

const text: BiText = { en: 'Paid', ar: 'مدفوعة' };
const totals: DocumentTotals = computeTotals([{ amount: omr(100) }], { vatEnabled: true, ratePct: 5 });

export function rejected() {
  return (
    <>
      {/* @ts-expect-error — a document needs both languages */}
      <Bi en="Paid" />
      {/* @ts-expect-error — the only papers are A4 and the 80mm roll */}
      <PrintPreview open onClose={() => {}} title="x" paper="a5">
        {null}
      </PrintPreview>
      {/* @ts-expect-error — a sheet cannot be issued without a number */}
      <DocumentSheet title={text} meta={[]}>
        {null}
      </DocumentSheet>
      {/* @ts-expect-error — a title must be bilingual, not a plain string */}
      <DocumentSheet title="Tax Invoice" number="1" meta={[]}>
        {null}
      </DocumentSheet>
      {/* @ts-expect-error — totals come from computeTotals(), not a bare number */}
      <DocTotals totals={105000} />
      {/* @ts-expect-error — key/value grids have 2, 3 or 4 columns */}
      <DocKeyValues items={[]} columns={5} />
      {/* @ts-expect-error — `align` is start | end | center */}
      <DocTable columns={[{ key: 'a', header: text, cell: () => null, align: 'right' }]} rows={[]} rowKey={() => 'k'} />
      {/* @ts-expect-error — a receipt line needs both names, quantity, unit price and total */}
      <ThermalReceipt number="1" dateTime="2026-12-12T09:42:00.000Z" lines={[{ name_en: 'Tea', qty: 1 }]} totals={totals} />
      {/* @ts-expect-error — a report needs its sections */}
      <ThermalReport title={text} />
      {/* @ts-expect-error — a QR code encodes a string */}
      <QrCode value={42} />
    </>
  );
}

// @ts-expect-error — the language is 'ar' or 'en'
amountInWords(1000, 'fr');
// @ts-expect-error — the amount is a number of baisa
amountInWords('1000', 'en');

/* ---------------------- every prop, exercised in JSX ----------------------- */

const rows: readonly Row[] = [
  { id: 'a', name_en: 'Freight, Sohar to Sur', name_ar: 'نقل من صحار إلى صور', amount: omr(185) },
  { id: 'b', name_en: 'Loading labour', name_ar: 'عمالة التحميل', amount: omr(56) },
];

const columns: readonly DocTableColumn<Row>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_row, index) => index + 1, width: '8mm' },
  { key: 'en', header: { en: 'Description', ar: '' }, cell: (row) => row.name_en, align: 'start' },
  { key: 'ar', header: { en: '', ar: 'الوصف' }, cell: (row) => row.name_ar, align: 'center' },
  { key: 'amount', header: { en: 'Amount (OMR)', ar: 'المبلغ (ر.ع.)' }, cell: (row) => <span className="doc-num">{row.amount}</span>, align: 'end', width: '24mm' },
];

const meta: readonly DocKeyValue[] = [
  { label: { en: 'Invoice date', ar: 'تاريخ الفاتورة' }, value: '12/12/2026' },
  { label: { en: 'Payment terms', ar: 'شروط الدفع' }, value: <Bi en="Net 30 days" ar="30 يوماً" className="bi--inline" stacked={false} /> },
];

const parties: readonly DocParty[] = [{ heading: { en: 'Bill to', ar: 'الفاتورة إلى' }, lines: ['Al Maha Trading LLC', <Bi en="Muscat" ar="مسقط" />] }];

const extraRows: readonly DocTotalsExtraRow[] = [
  { label: { en: 'Retention (5%)', ar: 'محتجزات الضمان (5%)' }, value: omr(5), negative: true },
  { label: { en: 'Net receivable (OMR)', ar: 'صافي المستحق (ر.ع.)' }, value: omr(100), emphasis: true },
  { label: { en: 'Paid', ar: 'المدفوع' }, value: omr(10) },
];

export function Sheet(): JSX.Element {
  return (
    <DocumentSheet
      title={{ en: 'Tax Invoice', ar: 'فاتورة ضريبية' }}
      number="INV-2026-00042"
      status={text}
      branchId="BR1-MAWALEH"
      meta={meta}
      parties={parties}
      totals={<DocTotals totals={totals} extraRows={extraRows} totalLabel={{ en: 'Gross certified (OMR)', ar: 'إجمالي المعتمد (ر.ع.)' }} />}
      amountInWords={totals.total}
      notes={{ en: 'Payment within 30 days.', ar: 'السداد خلال 30 يوماً.' }}
      signatures={[
        { en: 'Prepared by', ar: 'أعدّها' },
        { en: 'Received by', ar: 'استلمها' },
      ]}
      qr={{ value: 'INV-2026-00042', caption: { en: 'Scan to verify', ar: 'امسح للتحقق' } }}
      footerNote={{ en: 'Thank you for your business.', ar: 'شكراً لتعاملكم معنا.' }}
    >
      <DocTable
        columns={columns}
        rows={rows}
        rowKey={(row, index) => `${row.id}-${index}`}
        footer={
          <tr>
            <td colSpan={4}>Two lines</td>
          </tr>
        }
        dense
      />
      <DocSection heading={{ en: 'Transport details', ar: 'بيانات النقل' }}>
        <DocKeyValues items={meta} columns={2} />
        <DocKeyValues items={meta} columns={3} />
        <DocKeyValues items={meta} columns={4} />
        <DocKeyValues items={meta} />
      </DocSection>
      <DocSection>
        <Bi en="Unheaded section" ar="قسم بلا عنوان" stacked />
      </DocSection>
    </DocumentSheet>
  );
}

/** The minimum a caller must pass, and `notes` as a node / `qr` without a caption. */
export function MinimalSheets(): JSX.Element {
  return (
    <>
      <DocumentSheet title={text} number="DN-1" meta={[]}>
        <DocTable columns={columns} rows={rows} rowKey={(row) => row.id} />
        <DocTotals totals={totals} />
      </DocumentSheet>
      <DocumentSheet title={text} number="DN-2" meta={[]} notes={<p>Custom remarks</p>} qr={{ value: 'DN-2' }}>
        {null}
      </DocumentSheet>
    </>
  );
}

export function Receipt(): JSX.Element {
  return (
    <ThermalReceipt
      branchId="BR1-MAWALEH"
      title={{ en: 'Simplified tax invoice', ar: 'فاتورة ضريبية مبسطة' }}
      number="RC-2026-00917"
      dateTime="2026-12-12T09:42:00.000Z"
      cashier="Maryam"
      meta={[{ label: { en: 'Table', ar: 'الطاولة' }, value: '7' }]}
      lines={[
        {
          name_ar: 'شاي كرك',
          name_en: 'Karak tea',
          qty: 2,
          unitPrice: omr(0.3),
          total: omr(0.7),
          modifiers: [
            { name_ar: 'هيل إضافي', name_en: 'Extra cardamom', price: omr(0.05) },
            { name_ar: 'بدون سكر', name_en: 'No sugar' },
          ],
          note: 'بدون بصل',
        },
        { name_ar: 'مياه معدنية', name_en: 'Mineral water', qty: 1, unitPrice: omr(0.2), total: omr(0.2) },
      ]}
      totals={totals}
      tenders={[
        { label: { en: 'Card', ar: 'بطاقة' }, amount: omr(2) },
        { label: { en: 'Cash', ar: 'نقداً' }, amount: omr(5) },
      ]}
      change={omr(4)}
      footer={{ en: 'See you again', ar: 'نراكم قريباً' }}
      qr="RC-2026-00917"
      pricesIncludeVat
    />
  );
}

export function Report(): JSX.Element {
  return (
    <>
      <ThermalReport
        title={{ en: 'Shift Z-report', ar: 'تقرير إغلاق الوردية' }}
        branchId="BR1-MAWALEH"
        meta={[{ label: { en: 'Cashier', ar: 'الكاشير' }, value: 'Maryam' }]}
        sections={[
          {
            heading: { en: 'Sales', ar: 'المبيعات' },
            rows: [
              { label: { en: 'Gross sales', ar: 'إجمالي المبيعات' }, value: '412.350' },
              { label: { en: 'Total collected', ar: 'إجمالي المتحصلات' }, value: <span className="doc-num">393.750</span>, emphasis: true },
            ],
          },
          { rows: [] },
        ]}
        footer={{ en: 'End of report', ar: 'نهاية التقرير' }}
      />
      <ThermalReceipt number="RC-1" dateTime="2026-12-12T09:42:00.000Z" lines={[]} totals={totals} />
      <ThermalReport title={text} sections={[]} />
    </>
  );
}

export function Previews(): JSX.Element {
  const { print } = usePrint();
  const papers: readonly PaperSize[] = ['a4', 'receipt80'];
  return (
    <>
      <PrintPreview open={false} onClose={() => {}} title="Tax invoice INV-2026-00042">
        <Sheet />
      </PrintPreview>
      <PrintPreview open onClose={() => {}} title="Receipt" paper="receipt80" fileName="RC-2026-00917" onPrinted={() => {}}>
        <Receipt />
      </PrintPreview>
      <PrintPreview open onClose={() => {}} title="Waybill" paper="a4">
        <PaperFit zoom="fit" className="w-full" onScale={(scale: number) => void scale}>
          <Sheet />
        </PaperFit>
        <PaperFit zoom={0.5}>
          <CompanyMark mono className="size-6" />
          <CompanyMark />
        </PaperFit>
      </PrintPreview>
      <button type="button" onClick={() => print()}>
        {amountInWords(totals.total, 'en')}
      </button>
      <button type="button" onClick={() => print({ paper: papers[1], fileName: 'RC-7' })}>
        {amountInWords(totals.total, 'ar')}
      </button>
      <button type="button" onClick={() => void printNow(<Receipt />, { paper: 'receipt80', fileName: 'RC-7', onPrinted: () => {} })}>
        <QrCode value="https://example.test/track/WB-1" size={120} title="Track WB-1" className="mx-auto" />
        <QrCode value="WB-1" />
      </button>
      <button type="button" onClick={() => void printNow(<Sheet />)}>
        <Bi en="Print" ar="طباعة" />
      </button>
    </>
  );
}
