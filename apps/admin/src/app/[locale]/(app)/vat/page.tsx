import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";

type Box = { amountAed: string; vatAed: string };
interface VatReport {
  period: { from: string; to: string };
  boxes: Record<string, Box>;
  box8: Box;
  box11: Box;
  box12_totalDueTaxAed: string;
  box13_totalRecoverableTaxAed: string;
  box14_payableTaxAed: string;
  result: "PAYABLE" | "REFUNDABLE";
  counts: Record<string, number>;
  note?: string;
}
interface VatReturn {
  id: string;
  periodStart: string;
  periodEnd: string;
  status: string;
  outputVat: string;
  inputVat: string;
  netVatDue: string;
  filedAt: string | null;
  ftaReference: string | null;
}

/** The quarter (Dubai time) before the current one, as YYYY-MM-DD dates. */
function lastQuarter() {
  const now = new Date(Date.now() + 4 * 3_600_000);
  const q = Math.floor(now.getUTCMonth() / 3);
  const start = new Date(Date.UTC(now.getUTCFullYear(), (q - 1) * 3, 1));
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 0));
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

const ROWS = [
  ["1a", "box1a"],
  ["1b", "box1b"],
  ["1c", "box1c"],
  ["1d", "box1d"],
  ["1e", "box1e"],
  ["1f", "box1f"],
  ["1g", "box1g"],
  ["4", "box4"],
  ["5", "box5"],
  ["6", "box6"],
  ["9", "box9"],
  ["10", "box10"],
] as const;

export default async function VatPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const tu = await getTranslations("ui");
  const def = lastQuarter();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : def.from;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : def.to;
  const [r, returns] = await Promise.all([load(locale, () => api<VatReport>("/finance/vat/report", { query: { from, to } })), load(locale, () => api<VatReturn[]>("/finance/vat/returns"))]);
  const manage = hasPermission(me.permissions, "vat:manage");
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <PageTitle title={t("vat")} subtitle={t("vatHelp")} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{tu("from")}</span>
          <input type="date" name="from" defaultValue={from} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs text-muted">{tu("to")}</span>
          <input type="date" name="to" defaultValue={to} className="rounded-md border border-line bg-paper px-3 py-2 text-sm" />
        </label>
        <button className="rounded-md border border-line bg-paper px-3 py-2 text-sm">{tu("show")}</button>
      </form>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Kpi label={t("vatDue")} value={fmt(r.box12_totalDueTaxAed)} />
        <Kpi label={t("vatRecoverable")} value={fmt(r.box13_totalRecoverableTaxAed)} />
        <Kpi label={r.result === "PAYABLE" ? t("vatToPay") : t("vatRefund")} value={fmt(r.box14_payableTaxAed)} tone={r.result === "PAYABLE" ? "warning" : "good"} />
      </div>
      <Card title={t("vat201", { from: date(r.period.from, locale), to: date(r.period.to, locale) })}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th className="py-2 text-start font-medium">{t("box")}</th>
                <th className="py-2 text-end font-medium">{t("amountAed")}</th>
                <th className="py-2 text-end font-medium">{t("vatAed")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ROWS.map(([k, label]) => (
                <tr key={k}>
                  <td className="py-2">
                    <span className="me-2 inline-block w-8 font-medium" dir="ltr">
                      {k}
                    </span>
                    {t(label)}
                  </td>
                  <td className="py-2 text-end tabular-nums">{fmt(r.boxes[k]?.amountAed ?? "0")}</td>
                  <td className="py-2 text-end tabular-nums">{fmt(r.boxes[k]?.vatAed ?? "0")}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="py-2">8 · {t("box8")}</td>
                <td className="py-2 text-end tabular-nums">{fmt(r.box8.amountAed)}</td>
                <td className="py-2 text-end tabular-nums">{fmt(r.box8.vatAed)}</td>
              </tr>
              <tr className="font-semibold">
                <td className="py-2">11 · {t("box11")}</td>
                <td className="py-2 text-end tabular-nums">{fmt(r.box11.amountAed)}</td>
                <td className="py-2 text-end tabular-nums">{fmt(r.box11.vatAed)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {r.note && <p className="mt-3 text-xs text-muted">{r.note}</p>}
      </Card>
      <Card title={t("vatReturns")} className="mt-4">
        <DataTable
          rows={returns}
          columns={[
            { key: "period", render: (v) => `${date(v.periodStart, locale)} – ${date(v.periodEnd, locale)}` },
            { key: "outputVat", align: "end", render: (v) => fmt(v.outputVat) },
            { key: "inputVat", align: "end", render: (v) => fmt(v.inputVat) },
            { key: "netVatDue", align: "end", render: (v) => fmt(v.netVatDue) },
            { key: "ftaReference", render: (v) => v.ftaReference ?? "—" },
            { key: "status", render: (v) => (v.status === "DRAFT" && manage ? <ActionButton action="vatReturnFiled" id={v.id} /> : <Status value={v.status} />) },
          ]}
        />
        {manage && (
          <div className="mt-4 max-w-md">
            <p className="mb-2 text-sm font-medium">{t("prepareReturn")}</p>
            <Form form="vatReturnCreate" defaults={{ from, to }} columns={2} compact />
          </div>
        )}
      </Card>
    </>
  );
}
