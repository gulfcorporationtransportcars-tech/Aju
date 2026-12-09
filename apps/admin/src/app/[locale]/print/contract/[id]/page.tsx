import { notFound } from "next/navigation";
import { Doc, day, Lines, money } from "@/components/print/Doc";
import { api } from "@/lib/api";
import { load, staffPage } from "@/lib/me";
import { company } from "../../company";

interface Contract {
  id: string;
  number: string;
  adClientId: string;
  status: string;
  billingModel: string;
  startDate: string | null;
  endDate: string | null;
  monthlyFeeAed: string | null;
  billingDay: number | null;
  terms: string | null;
  signedByClientAt: string | null;
  signedByLuxoraAt: string | null;
  adClient: { companyName: string };
  items: { description: string; quantity: string; unitPrice: string; lineTotal?: string }[];
}

/** Advertising services agreement (8B), signed by the client and LUXORA's authorised signatory. */
export default async function ContractPrint({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale } = await staffPage(params);
  const { id } = await params;
  const [all, co] = await Promise.all([load(locale, () => api<Contract[]>("/agency/contracts")), company()]);
  const c = all.find((x) => x.id === id);
  if (!c) notFound();
  return (
    <Doc
      company={co}
      titleEn="Advertising Services Agreement"
      titleAr="اتفاقية خدمات إعلانية"
      signatory={co.manager}
      meta={[
        ["Agreement no.", "رقم الاتفاقية", c.number],
        ["Client", "العميل", c.adClient.companyName],
        ["Term", "المدة", `${day(c.startDate)} – ${day(c.endDate)}`],
        ["Billing", "الفوترة", `${c.billingModel.replace(/_/g, " ").toLowerCase()}${c.billingDay ? `, day ${c.billingDay} of each month` : ""}`],
        ["Monthly fee", "الرسوم الشهرية", c.monthlyFeeAed ? `${money(c.monthlyFeeAed)} + VAT 5%` : "—"],
        ["Signed by client", "توقيع العميل", c.signedByClientAt ? day(c.signedByClientAt) : "—"],
        ["Signed by LUXORA", "توقيع لوكسورا", c.signedByLuxoraAt ? day(c.signedByLuxoraAt) : "—"],
      ]}
    >
      <Lines head={[["Service", "الخدمة"], ["Qty", "الكمية", true], ["Price", "السعر", true]]} rows={c.items.map((i) => [i.description, Number(i.quantity), money(i.unitPrice)])} />
      <div className="mt-5 space-y-2">
        <p>
          <strong>Media budget.</strong> Money the client pays for ad spend is held for the client and spent only on the client&apos;s campaigns, with every spend shown in the client portal. Unused money is refunded at the end of the agreement.
        </p>
        <p>
          <strong>Approvals.</strong> No advertisement goes live before LUXORA&apos;s Manager and the client have approved it. All advertising follows UAE Media Council rules.
        </p>
        <p>
          <strong>VAT.</strong> Fees are subject to UAE VAT at 5%. Tax invoices are issued monthly.
        </p>
        {c.terms && <p className="whitespace-pre-line">{c.terms}</p>}
      </div>
    </Doc>
  );
}
