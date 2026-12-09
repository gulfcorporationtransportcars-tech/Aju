import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, Empty, PageTitle, StatusPill, statusTone } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, dateTime } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import type { Approval, Page } from "@/lib/types";

const TABS = ["mine", "requested", "all"] as const;
const SCOPE = { mine: "assigned", requested: "requested", all: "all" } as const;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "approvals" });
  return { title: t("title") };
}

export default async function ApprovalsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string; status?: string; page?: string; decided?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const me = await requireStaff(locale);
  const t = await getTranslations("approvals");
  const tt = await getTranslations("approvals.type");
  const isAdmin = hasPermission(me.permissions, "*");
  const tabs = TABS.filter((x) => x !== "all" || isAdmin);
  const tab = (tabs as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as (typeof TABS)[number]) : "mine";
  const showAll = sp.status === "all";
  const page = Math.max(1, Number(sp.page) || 1);
  const list = await load(locale, () => api<Page<Approval>>("/approvals", { query: { scope: SCOPE[tab], status: showAll ? undefined : "PENDING", page, pageSize: 25 } }));
  const href = (q: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ tab, status: showAll ? "all" : undefined, ...q }).filter(([, v]) => v) as [string, string][]);
    return `/approvals${p.size ? `?${p}` : ""}`;
  };
  const pages = Math.ceil(list.total / list.pageSize);

  return (
    <>
      <PageTitle
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          me.permissions.some((p) => p === "*" || p === "approval:delegate") ? (
            <Link href="/approvals/delegation" className="rounded-md border border-line bg-paper px-3 py-2 text-sm hover:border-gold-deep">
              {t("delegation")}
            </Link>
          ) : undefined
        }
      />
      {sp.decided && (
        <p role="status" className="mb-4 rounded-md border border-good/30 bg-good-bg px-3 py-2 text-sm text-good">
          ✓ {t("decided")}
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex gap-1 rounded-lg border border-line bg-paper p-1">
          {tabs.map((x) => (
            <Link key={x} role="tab" aria-selected={x === tab} href={href({ tab: x, page: undefined })} className={`rounded-md px-3 py-1.5 text-sm ${x === tab ? "bg-noir text-gold" : "text-muted hover:text-ink"}`}>
              {t(x === "mine" ? "tabMine" : x === "requested" ? "tabRequested" : "tabAll")}
            </Link>
          ))}
        </div>
        <div className="flex gap-1 text-sm">
          <Link href={href({ status: undefined, page: undefined })} aria-current={!showAll ? "true" : undefined} className={`rounded-md px-3 py-1.5 ${!showAll ? "bg-ivory font-medium" : "text-muted"}`}>
            {t("filterPending")}
          </Link>
          <Link href={href({ status: "all", page: undefined })} aria-current={showAll ? "true" : undefined} className={`rounded-md px-3 py-1.5 ${showAll ? "bg-ivory font-medium" : "text-muted"}`}>
            {t("filterDecided")}
          </Link>
        </div>
      </div>

      <Card>
        {list.items.length === 0 ? (
          <Empty>{t("empty")}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {list.items.map((a) => (
              <li key={a.id}>
                <Link href={`/approvals/${a.id}`} className="grid gap-1 py-3 hover:bg-ivory sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-4">
                  <span className="min-w-0">
                    <span className="block font-medium">{a.title}</span>
                    <span className="block text-xs text-muted">
                      {tt.has(a.type) ? tt(a.type) : a.type} · {t("requestedBy")}: {a.requestedBy?.fullName ?? "—"} · {dateTime(a.createdAt, locale)}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums">{a.amountAed ? aed(a.amountAed, locale) : ""}</span>
                  <span>
                    <StatusPill tone={statusTone(a.status)} label={t(`status${a.status}`)} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex justify-center gap-2 text-sm">
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
            <Link key={n} href={href({ page: String(n) })} aria-current={n === page ? "page" : undefined} className={`rounded-md px-3 py-1.5 ${n === page ? "bg-noir text-gold" : "border border-line bg-paper"}`}>
              {n}
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
