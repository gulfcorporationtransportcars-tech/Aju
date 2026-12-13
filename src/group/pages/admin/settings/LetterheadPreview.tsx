/**
 * A specimen document at true proportions, so the owner sees the letterhead
 * exactly as customers do: A4 tax invoice or 80 mm receipt, issued from the
 * head office or from Muscat Branch 1. Totals follow the saved VAT settings.
 */
import { useMemo, useState } from 'react';
import { FileText, Maximize2, ReceiptText } from 'lucide-react';
import { BRANCHES, HQ_BRANCH_ID } from '@/core/company';
import { formatDate, nowISO, todayISO } from '@/core/date';
import { useI18n } from '@/core/i18n';
import { common } from '@/core/i18n/common';
import { computeTotals, formatAmount } from '@/core/money';
import { DocTable, DocTotals, DocumentSheet, PaperFit, PrintPreview, ThermalReceipt, type BiText, type DocTableColumn } from '@/core/print';
import { useVat } from '@/core/settings';
import type { Baisa } from '@/core/types';
import { Button, SegmentedControl } from '@/core/ui';
import { EXAMPLE_MENU_PRICE, EXAMPLE_NET } from './lib';
import { m } from './messages';

type Paper = 'a4' | 'receipt';

const SPECIMEN: BiText = { en: 'Specimen', ar: 'نموذج' };
const SPECIMEN_NUMBER = 'INV-0000-00000';
const RECEIPT_NUMBER = 'RC-0000-00000';

interface SpecimenLine {
  name: BiText;
  amount: Baisa;
}

const INVOICE_LINE: SpecimenLine = { name: { en: 'Specimen line', ar: 'بند نموذجي' }, amount: EXAMPLE_NET };

const COLUMNS: readonly DocTableColumn<SpecimenLine>[] = [
  { key: 'no', header: { en: 'No.', ar: 'م' }, cell: (_line, index) => <span className="doc-num">{index + 1}</span>, width: '10mm' },
  { key: 'en', header: { en: 'Description', ar: '' }, cell: (line) => line.name.en },
  { key: 'ar', header: { en: '', ar: 'الوصف' }, cell: (line) => line.name.ar, align: 'end' },
  { key: 'amount', header: common.amountOmr, cell: (line) => <span className="doc-num">{formatAmount(line.amount)}</span>, align: 'end', width: '30mm' },
];

export function LetterheadPreview() {
  const { tr } = useI18n();
  const vat = useVat();
  const [paper, setPaper] = useState<Paper>('a4');
  const [branchId, setBranchId] = useState<string>(HQ_BRANCH_ID);
  const [fullSize, setFullSize] = useState(false);

  const invoiceTotals = useMemo(
    () => computeTotals([{ amount: INVOICE_LINE.amount }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct }),
    [vat.vatEnabled, vat.ratePct],
  );
  const receiptTotals = useMemo(
    () => computeTotals([{ amount: EXAMPLE_MENU_PRICE }], { vatEnabled: vat.vatEnabled, ratePct: vat.ratePct, pricesIncludeVat: vat.menuPricesIncludeVat }),
    [vat.vatEnabled, vat.ratePct, vat.menuPricesIncludeVat],
  );
  const issuedAt = useMemo(() => nowISO(), []);

  const branchOptions = BRANCHES.map((branch) => ({
    value: branch.id,
    label: tr(branch.isHeadOffice ? m.issuedFromHq : m.issuedFromBranch),
    testId: `preview-branch-${branch.id}`,
  }));

  const specimen =
    paper === 'a4' ? (
      <DocumentSheet
        title={common.taxInvoice}
        number={SPECIMEN_NUMBER}
        status={SPECIMEN}
        branchId={branchId}
        meta={[
          { label: common.date, value: <span className="doc-num">{formatDate(todayISO(), 'en', 'short')}</span> },
          { label: common.reference, value: <span className="doc-num">{SPECIMEN_NUMBER}</span> },
        ]}
        totals={<DocTotals totals={invoiceTotals} />}
        amountInWords={invoiceTotals.total}
      >
        <DocTable columns={COLUMNS} rows={[INVOICE_LINE]} rowKey={(_line, index) => String(index)} />
      </DocumentSheet>
    ) : (
      <ThermalReceipt
        branchId={branchId}
        number={RECEIPT_NUMBER}
        dateTime={issuedAt}
        lines={[{ name_en: 'Specimen item', name_ar: 'صنف نموذجي', qty: 1, unitPrice: EXAMPLE_MENU_PRICE, total: EXAMPLE_MENU_PRICE }]}
        totals={receiptTotals}
        pricesIncludeVat={vat.vatEnabled && vat.menuPricesIncludeVat}
        footer={SPECIMEN}
      />
    );

  return (
    <section aria-labelledby="letterhead-preview" className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <h3 id="letterhead-preview" className="text-sm font-semibold text-ink">
            {tr(m.letterheadTitle)}
          </h3>
          <p className="mt-0.5 text-[13px] text-ink-2">{tr(m.letterheadSubtitle)}</p>
        </div>
        <Button size="sm" icon={Maximize2} onClick={() => setFullSize(true)} data-testid="preview-full-size">
          {tr(m.fullSize)}
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <SegmentedControl<Paper>
          size="sm"
          label={tr(m.previewPaper)}
          value={paper}
          onChange={setPaper}
          options={[
            { value: 'a4', label: tr(m.paperA4), icon: FileText, testId: 'preview-a4' },
            { value: 'receipt', label: tr(m.paperReceipt), icon: ReceiptText, testId: 'preview-receipt' },
          ]}
        />
        <SegmentedControl size="sm" label={tr(m.previewBranch)} value={branchId} onChange={setBranchId} options={branchOptions} />
      </div>
      {/* The scaled-down sheet is a picture of the document: one image to assistive technology, so its own
          title does not become a second page heading. The full-size preview is the readable version. */}
      <div
        role="img"
        aria-label={tr(paper === 'a4' ? m.previewAltInvoice : m.previewAltReceipt)}
        className="mt-3 rounded-lg border border-line bg-sunken p-3 sm:p-4"
        data-testid="letterhead-preview"
      >
        <div aria-hidden="true">
          <PaperFit className={paper === 'receipt' ? 'mx-auto' : undefined}>{specimen}</PaperFit>
        </div>
      </div>
      <PrintPreview
        open={fullSize}
        onClose={() => setFullSize(false)}
        title={tr(paper === 'a4' ? m.specimenInvoice : m.specimenReceipt)}
        paper={paper === 'a4' ? 'a4' : 'receipt80'}
        fileName={paper === 'a4' ? 'darwas-letterhead-specimen' : 'darwas-receipt-specimen'}
      >
        {specimen}
      </PrintPreview>
    </section>
  );
}
