import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { CouponChecker, CouponMaker } from "@/components/marketing/CouponTools";
import { Card, Empty, PageTitle, StatusPill } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { campaigns } from "@/lib/options";
import type { Page } from "@/lib/types";

interface Promotion {
  id: string;
  name: string;
  type: string;
  value: string | null;
  appliesTo: string;
  minOrderAed: string | null;
  minQty: number | null;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  campaignId: string | null;
  _count: { coupons: number };
}

export default async function PromotionsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const tp = await getTranslations("promotion");
  const list = await load(locale, () => api<Promotion[]>("/marketing/promotions"));
  const manage = hasPermission(me.permissions, "marketing:manage");
  const [camps, infl] = manage ? await Promise.all([campaigns(), api<Page<{ id: string; name: string }>>("/marketing/influencers", { query: { pageSize: 200 } }).then((r) => r.items.map((i) => ({ value: i.id, label: i.name }))).catch(() => [])]) : [[], []];
  const now = Date.now();
  const describe = (p: Promotion) => {
    const v = p.value ? Number(p.value) : 0;
    if (["PERCENT_OFF", "FLASH_SALE", "VOLUME_DISCOUNT"].includes(p.type)) return tp("percentOff", { value: v });
    if (p.type === "AMOUNT_OFF") return tp("amountOff", { value: aed(v, locale, { decimals: 0 }) });
    return null;
  };
  return (
    <>
      <PageTitle title={t("promotions")} subtitle={tp("help")} />
      <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
        <div className="space-y-3">
          {list.length === 0 && <Empty>{tp("none")}</Empty>}
          {list.map((p) => {
            const running = p.isActive && new Date(p.startsAt).getTime() <= now && new Date(p.endsAt).getTime() >= now;
            return (
              <Card
                key={p.id}
                title={p.name}
                subtitle={[describe(p), p.minOrderAed ? tp("minOrder", { amount: aed(p.minOrderAed, locale, { decimals: 0 }) }) : null, `${date(p.startsAt, locale)} – ${date(p.endsAt, locale)}`].filter(Boolean).join(" · ")}
                action={<StatusPill tone={running ? "good" : p.isActive ? "warning" : "neutral"} label={running ? tp("running") : p.isActive ? tp("notNow") : tp("off")} />}
              >
                <p className="mb-3 text-xs text-muted">
                  <EnumText value={p.type} /> · <EnumText value={p.appliesTo} /> · {tp("codes", { count: p._count.coupons })}
                </p>
                {manage && (
                  <details>
                    <summary className="cursor-pointer text-sm text-gold-ink">+ {tp("makeCodes")}</summary>
                    <div className="mt-3">
                      <CouponMaker promotionId={p.id} influencers={infl} />
                    </div>
                  </details>
                )}
              </Card>
            );
          })}
        </div>
        <div className="space-y-4">
          <Card title={tp("checkCode")} subtitle={tp("checkCodeHelp")}>
            <CouponChecker />
          </Card>
          {manage && (
            <Card title={tp("new")}>
              <Form form="promotionCreate" options={{ campaigns: camps }} defaults={{ type: "PERCENT_OFF", appliesTo: "RETAIL" }} columns={1} compact />
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
