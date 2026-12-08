import { getTranslations } from "next-intl/server";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { date } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";

interface Row {
  id: string;
  variantId: string;
  onHand: number;
  reserved: number;
  variant: { sku: string; sizeMl: number | null; product: { nameEn: string; brand: { name: string } } };
  warehouse: { code: string };
  batch: { batchNo: string; expiresOn: string };
}

export default async function ExpiringPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await staffPage(params);
  const sp = await searchParams;
  const days = [30, 90, 180, 365].includes(Number(sp.days)) ? Number(sp.days) : 90;
  const t = await getTranslations("pages");
  const tc = await getTranslations("common");
  const rows = await load(locale, () => api<Row[]>("/inventory/expiring", { query: { days } }));
  const left = (d: string) => Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000);
  return (
    <>
      <PageTitle title={t("inventory")} subtitle={t("expiringHelp", { days })} />
      <ModuleNav module="inventory" active="expiring" />
      <form className="mb-4 flex items-center gap-2 text-sm">
        {[30, 90, 180, 365].map((d) => (
          <button key={d} name="days" value={d} className={`rounded-md px-3 py-1.5 ${d === days ? "bg-noir text-gold" : "border border-line bg-paper"}`}>
            {tc("days", { count: d })}
          </button>
        ))}
      </form>
      <DataTable
        rows={rows}
        href={(r) => `/inventory/${r.variantId}`}
        columns={[
          { key: "product", render: (r) => `${r.variant.product.brand.name} ${r.variant.product.nameEn}${r.variant.sizeMl ? ` ${r.variant.sizeMl}ml` : ""}` },
          { key: "batchNo", render: (r) => <span dir="ltr">{r.batch.batchNo}</span> },
          { key: "warehouseId", render: (r) => r.warehouse.code },
          { key: "onHand", align: "end" },
          { key: "expiresOn", render: (r) => date(r.batch.expiresOn, locale) },
          { key: "daysLeft", render: (r) => { const d = left(r.batch.expiresOn); return <StatusPill tone={d < 0 ? "danger" : d <= 30 ? "warning" : "neutral"} label={d < 0 ? `-${tc("days", { count: -d })}` : tc("days", { count: d })} />; } },
        ]}
      />
    </>
  );
}
