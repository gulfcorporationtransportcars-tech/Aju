import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, Empty, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { markNotificationRead } from "@/lib/actions";
import { dateTime } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import type { Notification, Page } from "@/lib/types";

export default async function NotificationsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ all?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaff(locale);
  const all = (await searchParams).all === "1";
  const t = await getTranslations("notifications");
  const list = await load(locale, () => api<Page<Notification>>("/notifications", { query: { unread: all ? undefined : true, pageSize: 50 } }));
  return (
    <>
      <PageTitle title={t("title")} />
      <div className="mb-4 flex gap-1 text-sm">
        <Link href="/notifications" aria-current={!all ? "true" : undefined} className={`rounded-md px-3 py-1.5 ${!all ? "bg-paper font-medium shadow-sm" : "text-muted"}`}>
          {t("unread")}
        </Link>
        <Link href="/notifications?all=1" aria-current={all ? "true" : undefined} className={`rounded-md px-3 py-1.5 ${all ? "bg-paper font-medium shadow-sm" : "text-muted"}`}>
          {t("all")}
        </Link>
      </div>
      <Card>
        {list.items.length === 0 ? (
          <Empty>{t("empty")}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {list.items.map((n) => (
              <li key={n.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className={`text-sm ${n.readAt ? "" : "font-semibold"}`}>
                    {!n.readAt && <span aria-hidden className="me-2 inline-block size-2 rounded-full bg-gold-deep align-middle" />}
                    {n.link ? (
                      <Link href={n.link} className="underline-offset-4 hover:underline">
                        {n.title}
                      </Link>
                    ) : (
                      n.title
                    )}
                  </p>
                  <p className="text-sm text-muted">{n.body}</p>
                  <p className="mt-1 text-xs text-muted">{dateTime(n.createdAt, locale)}</p>
                </div>
                {!n.readAt && (
                  <form action={markNotificationRead}>
                    <input type="hidden" name="id" value={n.id} />
                    <input type="hidden" name="locale" value={locale} />
                    <button type="submit" className="rounded-md border border-line px-3 py-1.5 text-xs hover:border-gold-deep">
                      {t("markRead")}
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
