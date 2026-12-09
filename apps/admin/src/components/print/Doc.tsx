import type { ReactNode } from "react";

/** The seller block, from the "company.profile" setting. */
export interface Company {
  legalName: string;
  legalNameAr?: string;
  licenceNumber?: string;
  registrationAuthority?: string;
  businessAddress?: string;
  registeredAddress?: string;
  phone?: string;
  trn?: string | null;
  manager?: { name: string; title: string };
}

/**
 * An A4 document in LUXORA's style, English and Arabic side by side (UAE tax documents are
 * commonly bilingual). Printed by the browser or turned into a PDF on the server.
 */
export function Doc({ company, titleEn, titleAr, meta, children, signatory }: { company: Company; titleEn: string; titleAr: string; meta: [string, string, ReactNode][]; children: ReactNode; signatory?: { name: string; title: string } | null }) {
  return (
    <div className="mx-auto max-w-[210mm] bg-white p-[14mm] text-[11px] leading-snug text-black print:p-0">
      <header className="flex items-start justify-between gap-6 border-b-2 border-[#a8862f] pb-4">
        <div>
          <p dir="ltr" className="font-heading text-3xl font-semibold tracking-[0.3em] text-[#6f5718]">
            LUXORA
          </p>
          <p className="mt-1 font-medium">{company.legalName}</p>
          {company.businessAddress && <p>{company.businessAddress}</p>}
          <p>
            {company.phone}
            {company.licenceNumber ? ` · Licence ${company.licenceNumber}` : ""}
          </p>
          <p>TRN: {company.trn || "—"}</p>
        </div>
        <div dir="rtl" lang="ar" className="text-end">
          <p className="font-medium">{company.legalNameAr}</p>
          <p>{company.registrationAuthority ? "منطقة الشارقة للنشر والإعلام الحرة (شمس)" : ""}</p>
          <p>الرقم الضريبي: {company.trn || "—"}</p>
        </div>
      </header>
      <div className="my-5 flex items-end justify-between">
        <h1 className="font-heading text-2xl font-semibold">{titleEn}</h1>
        <h1 dir="rtl" lang="ar" className="font-heading text-2xl font-semibold">
          {titleAr}
        </h1>
      </div>
      <table className="mb-5 w-full">
        <tbody>
          {meta.map(([en, ar, v]) => (
            <tr key={en} className="border-b border-[#e7e1d3]">
              <td className="w-1/4 py-1 text-[#6b6457]">{en}</td>
              <td className="py-1 font-medium">{v}</td>
              <td dir="rtl" lang="ar" className="w-1/4 py-1 text-end text-[#6b6457]">
                {ar}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {children}
      {signatory && (
        <div className="mt-12 flex justify-between gap-8">
          <div className="w-60 border-t border-black pt-1">
            <p className="font-medium">{signatory.name}</p>
            <p>
              {signatory.title} · Authorised signatory / المفوّض بالتوقيع
            </p>
          </div>
          <div className="grid size-24 place-items-center rounded-full border-2 border-dashed border-[#a8862f] text-center text-[9px] text-[#6f5718]">
            Company stamp
            <br />
            ختم الشركة
          </div>
        </div>
      )}
      <footer className="mt-10 border-t border-[#e7e1d3] pt-2 text-[9px] text-[#6b6457]">
        {company.legalName} · {company.registeredAddress}
      </footer>
    </div>
  );
}

export function Lines({ head, rows }: { head: [string, string, boolean?][]; rows: ReactNode[][] }) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="bg-[#faf7f0]">
          {head.map(([en, ar, end]) => (
            <th key={en} className={`border border-[#e7e1d3] px-2 py-1.5 font-medium ${end ? "text-end" : "text-start"}`}>
              {en}
              <br />
              <span dir="rtl" lang="ar" className="font-normal text-[#6b6457]">
                {ar}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className={`border border-[#e7e1d3] px-2 py-1.5 ${head[j]?.[2] ? "text-end tabular-nums" : ""}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Totals({ rows }: { rows: [string, string, string, boolean?][] }) {
  return (
    <table className="ms-auto mt-3 w-80">
      <tbody>
        {rows.map(([en, ar, v, strong]) => (
          <tr key={en} className={strong ? "border-t-2 border-black text-[13px] font-semibold" : ""}>
            <td className="py-1">{en}</td>
            <td dir="rtl" lang="ar" className="py-1 text-[#6b6457]">
              {ar}
            </td>
            <td className="py-1 text-end tabular-nums">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const money = (v: string | number, currency = "AED") => `${currency} ${Number(v).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const day = (v: string | null | undefined) => (v ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dubai", day: "2-digit", month: "short", year: "numeric" }).format(new Date(v)) : "—");
