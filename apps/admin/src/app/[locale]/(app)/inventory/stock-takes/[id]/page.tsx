import { getTranslations } from "next-intl/server";
import { BackLink, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { loadOr404, staffPage } from "@/lib/me";

interface StockTake {
  id: string;
  number: string;
  status: string;
  notes: string | null;
  warehouse: { code: string; name: string };
  lines: { id: string; batchNo: string; systemQty: number; countedQty: number | null; variant: { sku: string; sizeMl: number | null; product: { nameEn: string; brand: { name: string } } } }[];
}

export default async function StockTakePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const st = await loadOr404(locale, () => api<StockTake>(`/inventory/stock-takes/${encodeURIComponent(id)}`));
  const label = (l: StockTake["lines"][number]) => `${l.variant.product.brand.name} ${l.variant.product.nameEn}${l.variant.sizeMl ? ` ${l.variant.sizeMl}ml` : ""} · ${l.batchNo}`;
  const counting = st.status === "COUNTING";
  const allCounted = st.lines.every((l) => l.countedQty !== null);
  return (
    <>
      <BackLink href="/inventory" />
      <PageTitle title={`${t("stockTake")} ${st.number}`} subtitle={`${st.warehouse.code} · ${st.warehouse.name}`} actions={<Status value={st.status} />} />
      {counting ? (
        <Card title={t("countSheet")} subtitle={t("countSheetHelp")} action={allCounted ? <ActionButton action="stockTakeSubmit" id={st.id} /> : undefined}>
          {/* The system quantity is hidden on purpose so the count is blind */}
          <Form form="stockTakeCounts" id={st.id} columns={1} defaults={{ lines: st.lines.map((l) => ({ lineId: l.id, label: label(l), countedQty: l.countedQty ?? "" })) }} />
        </Card>
      ) : (
        <DataTable
          rows={st.lines}
          columns={[
            { key: "product", render: label },
            { key: "systemQty", align: "end" },
            { key: "countedQty", align: "end", render: (l) => l.countedQty ?? "—" },
            { key: "difference", align: "end", render: (l) => { const d = (l.countedQty ?? 0) - l.systemQty; return <span className={d < 0 ? "text-danger" : d > 0 ? "text-good" : ""}>{d > 0 ? `+${d}` : d}</span>; } },
          ]}
        />
      )}
    </>
  );
}
