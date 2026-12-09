import { Doc, day, Lines, money, Totals } from "@/components/print/Doc";
import { api } from "@/lib/api";
import { loadOr404, staffPage } from "@/lib/me";
import { company } from "../../company";

interface Invoice {
  number: string;
  type: string;
  issueDate: string;
  supplyDate: string | null;
  dueDate: string | null;
  currencyCode: string;
  exchangeRate: string;
  subtotal: string;
  vatAmount: string;
  total: string;
  totalAed: string;
  vatAmountAed: string;
  amountPaid: string;
  amountCredited: string;
  balance: string;
  customerTrn: string | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
  billToSnapshot: { companyName?: string; address?: string; city?: string; emirate?: string; countryCode?: string } | null;
  customer: { companyName: string } | null;
  title: { en: string; ar: string };
  lines: { description: string; quantity: string; unitPrice: string; discountPct: string; vatRate: string; vatAmount: string; lineTotal: string }[];
}

/** UAE tax invoice: seller and buyer TRN, date of supply, VAT per line and in AED, signatory. */
export default async function InvoicePrint({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale } = await staffPage(params);
  const { id } = await params;
  const [inv, co] = await Promise.all([loadOr404(locale, () => api<Invoice>(`/sales/invoices/${encodeURIComponent(id)}`)), company()]);
  const cur = inv.currencyCode;
  const bill = inv.billToSnapshot;
  return (
    <Doc
      company={co}
      titleEn={inv.title.en}
      titleAr={inv.title.ar}
      signatory={inv.signatoryName ? { name: inv.signatoryName, title: inv.signatoryTitle ?? "Manager" } : co.manager}
      meta={[
        ["Invoice no.", "رقم الفاتورة", inv.number],
        ["Date", "التاريخ", day(inv.issueDate)],
        ["Date of supply", "تاريخ التوريد", day(inv.supplyDate ?? inv.issueDate)],
        ["Due date", "تاريخ الاستحقاق", day(inv.dueDate)],
        ["Bill to", "فاتورة إلى", [bill?.companyName ?? inv.customer?.companyName, bill?.address, bill?.city, bill?.emirate, bill?.countryCode].filter(Boolean).join(", ")],
        ["Customer TRN", "الرقم الضريبي للعميل", inv.customerTrn ?? "—"],
      ]}
    >
      <Lines
        head={[["Description", "الوصف"], ["Qty", "الكمية", true], ["Unit price", "سعر الوحدة", true], ["Discount", "الخصم", true], ["Net", "الصافي", true], ["VAT %", "الضريبة ٪", true], ["VAT", "الضريبة", true]]}
        rows={inv.lines.map((l) => [l.description, Number(l.quantity), money(l.unitPrice, cur), Number(l.discountPct) ? `${Number(l.discountPct)}%` : "—", money(l.lineTotal, cur), `${Number(l.vatRate)}%`, money(l.vatAmount, cur)])}
      />
      <Totals
        rows={[
          ["Total excluding VAT", "الإجمالي قبل الضريبة", money(inv.subtotal, cur)],
          ["VAT", "ضريبة القيمة المضافة", money(inv.vatAmount, cur)],
          ["Total", "الإجمالي", money(inv.total, cur), true],
          ...(cur !== "AED" ? ([["Total in AED", "الإجمالي بالدرهم", money(inv.totalAed)], ["VAT in AED", "الضريبة بالدرهم", money(inv.vatAmountAed)]] as [string, string, string][]) : []),
          ...(Number(inv.amountPaid) || Number(inv.amountCredited) ? ([["Balance due", "الرصيد المستحق", money(inv.balance, cur)]] as [string, string, string][]) : []),
        ]}
      />
      {inv.type === "EXPORT_INVOICE" && <p className="mt-4 text-[10px]">Zero-rated export of goods (UAE VAT law, Article 45). تصدير سلع خاضع لنسبة الصفر.</p>}
    </Doc>
  );
}
