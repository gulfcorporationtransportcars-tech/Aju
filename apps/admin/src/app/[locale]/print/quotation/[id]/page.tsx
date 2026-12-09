import { Doc, day, Lines, money, Totals } from "@/components/print/Doc";
import { api } from "@/lib/api";
import { loadOr404, staffPage } from "@/lib/me";
import { company } from "../../company";

interface Quotation {
  number: string;
  issueDate: string;
  validUntil: string | null;
  currencyCode: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  terms: string | null;
  customer: { companyName: string; trn: string | null };
  createdBy: { fullName: string } | null;
  lines: { description: string; quantity: number; unitPrice: string; discountPct: string; vatRate: string; lineTotal: string }[];
}

export default async function QuotationPrint({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale } = await staffPage(params);
  const { id } = await params;
  const [q, co] = await Promise.all([loadOr404(locale, () => api<Quotation>(`/sales/quotations/${encodeURIComponent(id)}`)), company()]);
  return (
    <Doc
      company={co}
      titleEn="Quotation"
      titleAr="عرض سعر"
      signatory={co.manager}
      meta={[
        ["Quotation no.", "رقم العرض", q.number],
        ["Date", "التاريخ", day(q.issueDate)],
        ["Valid until", "صالح حتى", day(q.validUntil)],
        ["To", "إلى", q.customer.companyName],
        ["Customer TRN", "الرقم الضريبي للعميل", q.customer.trn ?? "—"],
        ["Prepared by", "أعدّه", q.createdBy?.fullName ?? "—"],
      ]}
    >
      <Lines
        head={[["Description", "الوصف"], ["Qty", "الكمية", true], ["Unit price", "سعر الوحدة", true], ["Discount", "الخصم", true], ["VAT %", "الضريبة ٪", true], ["Net", "الصافي", true]]}
        rows={q.lines.map((l) => [l.description, l.quantity, money(l.unitPrice, q.currencyCode), Number(l.discountPct) ? `${Number(l.discountPct)}%` : "—", `${Number(l.vatRate)}%`, money(l.lineTotal, q.currencyCode)])}
      />
      <Totals rows={[["Total excluding VAT", "الإجمالي قبل الضريبة", money(q.subtotal, q.currencyCode)], ["VAT", "ضريبة القيمة المضافة", money(q.vatAmount, q.currencyCode)], ["Total", "الإجمالي", money(q.total, q.currencyCode), true]]} />
      {q.terms && <p className="mt-6 whitespace-pre-line">{q.terms}</p>}
      <p className="mt-4 text-[10px]">All products are 100% original, supplied with supplier invoices. جميع المنتجات أصلية 100٪ ومرفقة بفواتير الموردين.</p>
    </Doc>
  );
}
