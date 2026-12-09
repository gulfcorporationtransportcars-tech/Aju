import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { date, dateTime } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import { approvedCreatives, campaigns, liveCampaigns, socialAccounts, staffUsers } from "@/lib/options";
import type { Page } from "@/lib/types";

interface CalendarItem {
  id: string;
  title: string;
  channel: string;
  status: string;
  scheduledAt: string;
  notes: string | null;
  campaign: { id: string; code: string; name: string } | null;
}
interface Season {
  id: string;
  key: string;
  nameEn: string;
  nameAr: string;
  startDate: string;
  endDate: string;
  year: number;
}
interface Post {
  id: string;
  caption: string;
  scheduledAt: string;
  status: string;
  error: string | null;
  socialAccount: { name: string; channel: string };
}

const DUBAI = 4 * 3_600_000;
/** "2026-12" for the current Dubai month. */
const thisMonth = () => new Date(Date.now() + DUBAI).toISOString().slice(0, 7);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** The Dubai calendar day ("2026-12-02") a stored time falls on. */
const dubaiDay = (iso: string) => new Date(new Date(iso).getTime() + DUBAI).toISOString().slice(0, 10);

export default async function CalendarPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const t = await getTranslations("pages");
  const tc = await getTranslations("calendar");
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : thisMonth();
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const last = new Date(Date.UTC(y, m, 0));
  // Weeks start on Monday; the grid shows whole weeks around the month
  const gridStart = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * 86_400_000);
  const days = Math.ceil(((last.getTime() - gridStart.getTime()) / 86_400_000 + 1) / 7) * 7;
  const manage = hasPermission(me.permissions, "marketing:manage");
  const [cal, posts, seasons, accounts] = await Promise.all([
    load(locale, () => api<{ items: CalendarItem[]; seasons: Season[] }>("/marketing/calendar", { query: { from: `${ymd(gridStart)}T00:00:00+04:00`, to: `${ymd(new Date(gridStart.getTime() + (days - 1) * 86_400_000))}T23:59:59+04:00` } })),
    load(locale, () => api<Page<Post>>("/marketing/social-posts", { query: { pageSize: 50 } })),
    load(locale, () => api<Season[]>("/marketing/seasons", { query: { year: y } })),
    load(locale, () => api<{ id: string; channel: string; name: string; isActive: boolean }[]>("/marketing/social-accounts")),
  ]);
  const [camps, live, creatives, accts, users] = manage ? await Promise.all([campaigns(), liveCampaigns(), approvedCreatives(), socialAccounts(), staffUsers()]) : [[], [], [], [], []];
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale === "ar" ? "ar-AE" : "en-AE", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 5 + i))));
  const seasonOn = (day: string) => cal.seasons.filter((s) => day >= s.startDate.slice(0, 10) && day <= s.endDate.slice(0, 10));
  const today = new Date(Date.now() + DUBAI).toISOString().slice(0, 10);

  return (
    <>
      <PageTitle title={t("calendar")} subtitle={t("calendarHelp")} />
      <div className="mb-3 flex items-center justify-between gap-2">
        <Link href={`/marketing/calendar?month=${prev}`} className="rounded-md border border-line bg-paper px-3 py-1.5 text-sm">
          <span aria-hidden className="inline-block rtl:rotate-180">←</span> <span className="sr-only">{tc("previous")}</span>
        </Link>
        <h2 className="font-heading text-2xl font-semibold">{new Intl.DateTimeFormat(locale === "ar" ? "ar-AE-u-nu-latn" : "en-AE", { month: "long", year: "numeric", timeZone: "UTC" }).format(first)}</h2>
        <Link href={`/marketing/calendar?month=${next}`} className="rounded-md border border-line bg-paper px-3 py-1.5 text-sm">
          <span className="sr-only">{tc("next")}</span> <span aria-hidden className="inline-block rtl:rotate-180">→</span>
        </Link>
      </div>

      {/* Month grid: one cell per day; seasons shade the days they cover */}
      <div className="overflow-x-auto rounded-lg border border-line bg-paper">
        <div className="grid min-w-[44rem] grid-cols-7">
          {weekdays.map((w) => (
            <div key={w} className="border-b border-line bg-ivory/60 px-2 py-1.5 text-xs font-medium text-muted">
              {w}
            </div>
          ))}
          {Array.from({ length: days }, (_, i) => {
            const d = new Date(gridStart.getTime() + i * 86_400_000);
            const key = ymd(d);
            const inMonth = d.getUTCMonth() === m - 1;
            const items = cal.items.filter((x) => dubaiDay(x.scheduledAt) === key);
            const s = seasonOn(key);
            return (
              <div key={key} className={`min-h-24 border-b border-e border-line p-1.5 ${inMonth ? "" : "bg-ivory/40 text-muted"} ${s.length ? "bg-gold/10" : ""}`}>
                <p className={`text-xs ${key === today ? "inline-block rounded-full bg-noir px-1.5 font-semibold text-gold" : ""}`}>{d.getUTCDate()}</p>
                {/* The name shows on the season's first day and at the start of each week; shading marks the rest */}
                {s.filter((x) => i % 7 === 0 || x.startDate.slice(0, 10) === key).map((x) => (
                  <p key={x.id} className="truncate text-[10px] font-medium text-gold-ink" title={locale === "ar" ? x.nameAr : x.nameEn}>
                    {locale === "ar" ? x.nameAr : x.nameEn}
                  </p>
                ))}
                <ul className="mt-1 space-y-0.5">
                  {items.map((x) => (
                    <li key={x.id} className="truncate rounded bg-ivory px-1 text-[11px]" title={`${x.title} · ${x.channel}`}>
                      <span className={x.status === "PUBLISHED" ? "text-good" : x.status === "CANCELLED" ? "text-muted line-through" : ""}>{x.title}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card title={tc("thisMonth")}>
          <DataTable
            rows={cal.items}
            empty={tc("nothingPlanned")}
            columns={[
              { key: "scheduledAt", render: (x) => dateTime(x.scheduledAt, locale) },
              { key: "title", render: (x) => (x.campaign ? `${x.title} · ${x.campaign.code}` : x.title) },
              { key: "channel", render: (x) => <EnumText value={x.channel} /> },
              { key: "status", render: (x) => (manage ? <span className="flex flex-wrap items-center gap-2"><Status value={x.status} /><ActionButton action="calendarStatus" id={x.id} /></span> : <Status value={x.status} />) },
            ]}
          />
        </Card>
        {manage && (
          <Card title={tc("addItem")}>
            <Form form="calendarCreate" options={{ campaigns: camps, staffUsers: users }} defaults={{ status: "PLANNED", channel: "INSTAGRAM" }} columns={1} compact />
          </Card>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card title={tc("posts")} subtitle={tc("postsHelp")}>
          <DataTable
            rows={posts.items}
            empty="—"
            columns={[
              { key: "scheduledAt", render: (p) => dateTime(p.scheduledAt, locale) },
              { key: "account", render: (p) => p.socialAccount.name },
              { key: "caption", render: (p) => <span className="line-clamp-2 text-xs">{p.caption}</span>, wideOnly: true },
              { key: "status", render: (p) => <span title={p.error ?? undefined}><Status value={p.status} /></span> },
              {
                key: "actions",
                render: (p) =>
                  manage && ["SCHEDULED", "DRAFT", "FAILED"].includes(p.status) ? (
                    <span className="flex flex-wrap gap-2">
                      {p.status !== "DRAFT" && <ActionButton action="socialPostPublished" id={p.id} />}
                      <ActionButton action="socialPostCancel" id={p.id} />
                    </span>
                  ) : (
                    ""
                  ),
              },
            ]}
          />
        </Card>
        {manage && (
          <Card title={tc("schedulePost")} subtitle={tc("schedulePostHelp")}>
            <Form form="socialPostCreate" options={{ socialAccounts: accts, liveCampaigns: live, approvedCreatives: creatives }} columns={1} compact />
          </Card>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={tc("seasons", { year: y })} subtitle={tc("seasonsHelp")}>
          <ul className="divide-y divide-line">
            {seasons.map((s) => (
              <li key={s.id} className="py-2">
                {manage ? (
                  <details>
                    <summary className="cursor-pointer text-sm">
                      <span className="font-medium">{locale === "ar" ? s.nameAr : s.nameEn}</span> · {date(s.startDate, locale)} – {date(s.endDate, locale)}
                    </summary>
                    <div className="mt-2">
                      <Form form="seasonEdit" id={s.id} defaults={s as unknown as Record<string, unknown>} columns={2} compact />
                    </div>
                  </details>
                ) : (
                  <p className="text-sm">
                    <span className="font-medium">{locale === "ar" ? s.nameAr : s.nameEn}</span> · {date(s.startDate, locale)} – {date(s.endDate, locale)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card title={tc("accounts")} subtitle={tc("accountsHelp")}>
          <DataTable rows={accounts} empty="—" columns={[{ key: "name", render: (a) => <span dir="ltr">{a.name}</span> }, { key: "channel", render: (a) => <EnumText value={a.channel} /> }, { key: "status", render: (a) => <Status value={a.isActive ? "ACTIVE" : "INACTIVE"} /> }]} />
          {manage && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {tc("addAccount")}</summary>
              <div className="mt-3">
                <Form form="socialAccountCreate" defaults={{ channel: "INSTAGRAM" }} columns={1} compact />
              </div>
            </details>
          )}
        </Card>
      </div>
    </>
  );
}
