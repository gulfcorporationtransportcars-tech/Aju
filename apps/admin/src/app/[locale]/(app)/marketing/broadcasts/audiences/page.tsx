import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, Empty, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { number } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { brands } from "@/lib/options";

interface Segment {
  id: string;
  name: string;
  description: string | null;
  rules: { audience: string; customerTypes?: string[]; emirates?: string[]; priceTiers?: string[]; boughtBrandIds?: string[] };
}
interface Preview {
  reachable: number;
  skippedNoConsent: number;
  skippedNoAddress: number;
  skippedOptOut: number;
}

/** Saved audiences, each with how many people each channel can reach (only those who agreed to be contacted). */
export default async function AudiencesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const tb = await getTranslations("broadcast");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<Segment[]>("/marketing/segments"));
  const previews = await Promise.all(
    list.map(async (s) => Object.fromEntries(await Promise.all((["EMAIL", "WHATSAPP", "SMS"] as const).map(async (ch) => [ch, await api<Preview>(`/marketing/segments/${s.id}/preview`, { query: { channel: ch } }).catch(() => null)] as const))) as Record<string, Preview | null>),
  );
  const manage = hasPermission(me.permissions, "marketing:manage");
  const b = manage ? await brands() : [];
  const brandName = new Map(b.map((x) => [x.value, x.label]));
  return (
    <>
      <PageTitle title={t("broadcasts")} subtitle={tb("audiencesHelp")} />
      <ModuleNav module="messages" active="audiences" />
      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-3">
          {list.length === 0 && <Empty>{tb("noAudiences")}</Empty>}
          {list.map((s, i) => (
            <Card key={s.id} title={s.name} subtitle={s.description ?? undefined}>
              <p className="mb-3 text-xs text-muted">
                {[te(s.rules.audience), ...(s.rules.customerTypes ?? []).map((x) => te(x)), ...(s.rules.emirates ?? []).map((x) => te(x)), ...(s.rules.priceTiers ?? []).map((x) => `${tb("tier")} ${x}`), ...(s.rules.boughtBrandIds ?? []).map((x) => brandName.get(x) ?? x)].join(" · ")}
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                {(["EMAIL", "WHATSAPP", "SMS"] as const).map((ch) => {
                  const p = previews[i][ch];
                  return (
                    <div key={ch} className="rounded-md border border-line p-2 text-sm">
                      <p className="text-xs text-muted">
                        <EnumText value={ch} />
                      </p>
                      <p className="font-heading text-2xl font-semibold lining-nums">{p ? number(p.reachable, locale) : "—"}</p>
                      {p && <p className="text-xs text-muted">{tb("skipped", { consent: p.skippedNoConsent, address: p.skippedNoAddress, optOut: p.skippedOptOut })}</p>}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
        {manage && (
          <Card title={tb("newAudience")}>
            <Form form="segmentCreate" options={{ brands: b }} defaults={{ rules: { audience: "B2B" } }} columns={1} compact />
          </Card>
        )}
      </div>
    </>
  );
}
