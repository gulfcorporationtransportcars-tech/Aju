import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, Empty, PageTitle, StatusPill } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { revokeDelegation } from "@/lib/actions";
import { date } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import type { Delegation, Page } from "@/lib/types";
import { DelegationForm } from "./DelegationForm";

export default async function DelegationPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await requireStaff(locale);
  const t = await getTranslations("approvals");
  const tc = await getTranslations("common");
  const [delegations, staff] = await load(locale, () =>
    Promise.all([api<Delegation[]>("/approvals/delegations"), api<Page<{ id: string; fullName: string; status: string }>>("/users", { query: { type: "STAFF", pageSize: 200 } }).catch(() => ({ items: [], total: 0, page: 1, pageSize: 200 }))]),
  );
  const people = staff.items.filter((u) => u.id !== me.id && u.status === "ACTIVE");
  const now = Date.now();
  return (
    <>
      <Link href="/approvals" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        <span aria-hidden className="inline-block rtl:rotate-180">←</span> {tc("back")}
      </Link>
      <PageTitle title={t("delegation")} subtitle={t("delegationHelp")} />
      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        <DelegationForm locale={locale} people={people.map((p) => ({ id: p.id, name: p.fullName }))} />
        <Card title={t("activeDelegations")}>
          {delegations.length === 0 ? (
            <Empty>{t("noDelegations")}</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {delegations.map((d) => {
                const active = !d.revokedAt && new Date(d.endsAt).getTime() > now;
                return (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span>
                      <span className="block text-sm font-medium">
                        {d.fromUser.fullName} → {d.toUser.fullName}
                      </span>
                      <span className="block text-xs text-muted">
                        {date(d.startsAt, locale)} – {date(d.endsAt, locale)}
                        {d.reason ? ` · ${d.reason}` : ""}
                      </span>
                    </span>
                    {active && d.fromUserId === me.id ? (
                      <form action={revokeDelegation}>
                        <input type="hidden" name="id" value={d.id} />
                        <input type="hidden" name="locale" value={locale} />
                        <button type="submit" className="rounded-md border border-line px-3 py-1.5 text-sm hover:border-danger hover:text-danger">
                          {t("revoke")}
                        </button>
                      </form>
                    ) : (
                      <StatusPill tone={active ? "good" : "neutral"} label={active ? t("statusAPPROVED") : t("statusCANCELLED")} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
