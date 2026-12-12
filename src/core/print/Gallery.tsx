/**
 * Print kit gallery (/__kit/print): every document type opens in the real
 * print preview, and two of them are rendered inline for quick visual checks.
 */
import { useState, type ReactNode } from 'react';
import { Eye, Printer } from 'lucide-react';
import { defineMessages, useI18n, type Msg } from '@/core/i18n';
import {
  INVOICE_NUMBER,
  IPC_NUMBER,
  QUOTATION_NUMBER,
  RECEIPT_NUMBER,
  SampleInvoice,
  SampleIpc,
  SampleQuotation,
  SampleReceipt,
  SampleWaybill,
  SampleZReport,
  WAYBILL_NUMBER,
  ZREPORT_NUMBER,
} from './GallerySamples';
import { PaperFit } from './PaperFit';
import { PrintPreview, printNow } from './PrintPreview';
import type { PaperSize } from './session';

const m = defineMessages({
  title: { en: 'Print kit', ar: 'عدّة الطباعة' },
  intro: {
    en: 'Every document is bilingual on the same sheet and prints through the browser: choose a printer, or save as PDF. Only the document reaches the paper.',
    ar: 'كل مستند ثنائي اللغة على الورقة نفسها ويُطبع من المتصفح: اختر طابعة أو احفظه بصيغة PDF. لا يصل إلى الورق سوى المستند.',
  },
  documents: { en: 'Documents', ar: 'المستندات' },
  document: { en: 'Document', ar: 'المستند' },
  paper: { en: 'Paper', ar: 'الورق' },
  a4: { en: 'A4 portrait', ar: 'A4 طولي' },
  receipt80: { en: '80 mm thermal roll', ar: 'لفة حرارية 80 ملم' },
  preview: { en: 'Preview', ar: 'معاينة' },
  previewOf: { en: 'Preview {name}', ar: 'معاينة {name}' },
  printDirect: { en: 'Print without preview', ar: 'طباعة بلا معاينة' },
  printDirectOf: { en: 'Print {name} without preview', ar: 'طباعة {name} بلا معاينة' },
  inline: { en: 'Rendered on the page', ar: 'معروضة داخل الصفحة' },
  inlineHint: {
    en: 'The same components, scaled to the column with PaperFit. They stay dark ink on white in dark mode.',
    ar: 'المكوّنات نفسها مصغّرة على عرض العمود باستخدام PaperFit، وتبقى بحبر داكن على ورق أبيض في الوضع الداكن.',
  },
  invoice: { en: 'Freight tax invoice', ar: 'فاتورة ضريبية لخدمات النقل' },
  invoiceHint: { en: 'Six lines, discount, VAT, part payment, amount in words, signatures and QR.', ar: 'ستة بنود مع خصم وضريبة ودفعة جزئية والمبلغ كتابةً وتوقيعات ورمز QR.' },
  waybill: { en: 'Waybill and delivery note', ar: 'بوليصة شحن وإشعار تسليم' },
  waybillHint: { en: 'Shipper and consignee, cargo table, truck and driver, tracking QR, receiver signature.', ar: 'الشاحن والمرسل إليه وجدول البضاعة وبيانات الشاحنة والسائق ورمز التتبّع وتوقيع المستلم.' },
  quotation: { en: 'Materials quotation, 45 lines', ar: 'عرض سعر مواد من 45 بنداً' },
  quotationHint: { en: 'Runs over several pages: the table header and the footer repeat, rows never split.', ar: 'يمتد على عدة صفحات: يتكرر رأس الجدول والتذييل ولا ينقسم أي بند بين صفحتين.' },
  ipc: { en: 'Interim payment certificate', ar: 'شهادة دفع مرحلية' },
  ipcHint: { en: 'Bill of quantities with advance recovery, retention and net amount receivable.', ar: 'جدول كميات مع استرداد الدفعة المقدمة والمحتجزات وصافي المبلغ المستحق.' },
  receipt: { en: 'Café receipt', ar: 'إيصال المقهى' },
  receiptHint: { en: 'Modifiers, kitchen notes, discount, split payment and change.', ar: 'إضافات وملاحظات المطبخ وخصم ودفع مقسّم والباقي.' },
  zreport: { en: 'Shift Z-report', ar: 'تقرير إغلاق الوردية' },
  zreportHint: { en: 'Sales, payments, orders and cash drawer count for one shift.', ar: 'المبيعات وطرق الدفع والطلبات وجرد درج النقد لوردية واحدة.' },
});

interface Sample {
  id: string;
  name: Msg;
  hint: Msg;
  paper: PaperSize;
  number: string;
  render: () => ReactNode;
}

const samples: readonly Sample[] = [
  { id: 'invoice', name: m.invoice, hint: m.invoiceHint, paper: 'a4', number: INVOICE_NUMBER, render: () => <SampleInvoice /> },
  { id: 'waybill', name: m.waybill, hint: m.waybillHint, paper: 'a4', number: WAYBILL_NUMBER, render: () => <SampleWaybill /> },
  { id: 'quotation', name: m.quotation, hint: m.quotationHint, paper: 'a4', number: QUOTATION_NUMBER, render: () => <SampleQuotation /> },
  { id: 'ipc', name: m.ipc, hint: m.ipcHint, paper: 'a4', number: IPC_NUMBER, render: () => <SampleIpc /> },
  { id: 'receipt', name: m.receipt, hint: m.receiptHint, paper: 'receipt80', number: RECEIPT_NUMBER, render: () => <SampleReceipt /> },
  { id: 'zreport', name: m.zreport, hint: m.zreportHint, paper: 'receipt80', number: ZREPORT_NUMBER, render: () => <SampleZReport /> },
];

const button =
  'inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm font-medium disabled:opacity-60';

export default function Gallery() {
  const { tr } = useI18n();
  const [openId, setOpenId] = useState<string | null>(null);
  const [printing, setPrinting] = useState<string | null>(null);
  const open = samples.find((sample) => sample.id === openId);

  const printDirect = async (sample: Sample) => {
    setPrinting(sample.id);
    try {
      await printNow(sample.render(), { paper: sample.paper, fileName: sample.number });
    } finally {
      setPrinting(null);
    }
  };

  return (
    <div className="space-y-8">
      <header className="max-w-3xl space-y-2">
        <h1 className="text-2xl font-semibold text-ink">{tr(m.title)}</h1>
        <p className="text-ink-2">{tr(m.intro)}</p>
      </header>

      <section aria-labelledby="print-gallery-documents" className="space-y-3">
        <h2 id="print-gallery-documents" className="text-lg font-semibold text-ink">
          {tr(m.documents)}
        </h2>
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {samples.map((sample) => (
            <li key={sample.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="font-medium text-ink">{tr(sample.name)}</p>
                <p className="text-sm text-ink-2">{tr(sample.hint)}</p>
              </div>
              <p className="w-40 text-sm text-ink-2">{tr(sample.paper === 'a4' ? m.a4 : m.receipt80)}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid={`preview-${sample.id}`}
                  aria-label={tr(m.previewOf, { name: tr(sample.name) })}
                  onClick={() => setOpenId(sample.id)}
                  className={`${button} border-transparent bg-accent text-accent-fg hover:bg-accent-strong`}
                >
                  <Eye className="size-4" aria-hidden="true" />
                  {tr(m.preview)}
                </button>
                <button
                  type="button"
                  data-testid={`print-${sample.id}`}
                  aria-label={tr(m.printDirectOf, { name: tr(sample.name) })}
                  onClick={() => void printDirect(sample)}
                  disabled={printing !== null}
                  className={`${button} border-line bg-surface text-ink hover:bg-sunken`}
                >
                  <Printer className="size-4" aria-hidden="true" />
                  {tr(m.printDirect)}
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="print-gallery-inline" className="space-y-3">
        <div className="max-w-3xl space-y-1">
          <h2 id="print-gallery-inline" className="text-lg font-semibold text-ink">
            {tr(m.inline)}
          </h2>
          <p className="text-sm text-ink-2">{tr(m.inlineHint)}</p>
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
          <figure className="min-w-0 space-y-2" data-testid="inline-invoice">
            <figcaption className="text-sm font-medium text-ink-2">{tr(m.invoice)}</figcaption>
            <PaperFit>
              <SampleInvoice />
            </PaperFit>
          </figure>
          <figure className="min-w-0 space-y-2 lg:w-[80mm]" data-testid="inline-receipt">
            <figcaption className="text-sm font-medium text-ink-2">{tr(m.receipt)}</figcaption>
            <PaperFit>
              <SampleReceipt />
            </PaperFit>
          </figure>
        </div>
      </section>

      <PrintPreview
        open={open !== undefined}
        onClose={() => setOpenId(null)}
        title={open ? `${tr(open.name)} ${open.number}` : ''}
        paper={open?.paper}
        fileName={open?.number}
      >
        {open?.render()}
      </PrintPreview>
    </div>
  );
}
