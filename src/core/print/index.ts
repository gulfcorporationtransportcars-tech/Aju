/**
 * Print kit — import everything from '@/core/print'.
 *
 *  - `PrintPreview` / `usePrint` / `printNow`: show and print a document (only the document reaches the paper).
 *  - `DocumentSheet` + `DocTable` / `DocTotals` / `DocSection` / `DocKeyValues` / `Bi`: bilingual A4 documents.
 *  - `ThermalReceipt` / `ThermalReport`: 80mm thermal paper.
 *  - `QrCode`, `amountInWords`, `PaperFit`, `CompanyMark`: helpers.
 *
 * Rules of use:
 *  - Put only `DocumentSheet`, `ThermalReceipt` or `ThermalReport` inside `PrintPreview` / `printNow`: the page
 *    margins live in those components, so anything else would print to the edge of the paper.
 *  - Several documents can be printed as one job (pass an array): each A4 sheet starts on a new page and each
 *    receipt gets a page of its own height.
 *  - Inside a sheet, wrap numbers, codes, dates and phone numbers in `<span className="doc-num">` so they keep
 *    their order next to Arabic text; format money with `formatAmount` (always 3 decimals).
 *  - `no-print` hides an element on paper, `print-only` hides it on screen.
 *
 * See `GallerySamples.tsx` for a complete worked example of every document type
 * (rendered at /__kit/print by `Gallery.tsx`).
 */
export { amountInWords } from './amountInWords';
export { Bi, type BiProps, type BiText } from './Bi';
export { CompanyMark } from './CompanyMark';
export {
  DocKeyValues,
  DocSection,
  DocTable,
  DocTotals,
  DocumentSheet,
  type DocKeyValue,
  type DocKeyValuesProps,
  type DocParty,
  type DocSectionProps,
  type DocSignature,
  type DocTableColumn,
  type DocTableProps,
  type DocTotalsExtraRow,
  type DocTotalsProps,
  type DocumentSheetProps,
} from './DocumentSheet';
export { PaperFit, type PaperFitProps } from './PaperFit';
export { PrintPreview, printNow, usePrint, type PrintNowOptions, type PrintPreviewProps } from './PrintPreview';
export { QrCode, type QrCodeProps } from './QrCode';
export { type PaperSize, type PrintOptions } from './session';
export {
  ThermalReceipt,
  ThermalReport,
  type ThermalMeta,
  type ThermalReceiptLine,
  type ThermalReceiptModifier,
  type ThermalReceiptProps,
  type ThermalReportProps,
  type ThermalReportRow,
  type ThermalReportSection,
} from './ThermalReceipt';
