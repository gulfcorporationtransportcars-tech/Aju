import { hasPermission } from "@luxora/shared/dist/permissions";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, PageTitle, StatusPill, statusTone } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api, ApiError } from "@/lib/api";
import { cancelApproval } from "@/lib/actions";
import { aed, dateTime } from "@/lib/format";
import { load, requireStaff } from "@/lib/me";
import type { Approval } from "@/lib/types";
import { DecisionForm } from "./DecisionForm";

/** "creditLimitAed" → "Credit limit aed": readable labels for the request's detail fields. */
const humanize = (key: string) =>
  key
    .replace(/Aed$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
/** Internal record ids mean nothing to a person, so they are not shown. */
const isInternalId = (key: string) => key === "id" || /Id$/.test(key) || /Ids$/.test(key);
const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default async function ApprovalPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const me = await requireStaff(locale);
  const t = await getTranslations("approvals");
  const tt = await getTranslations("approvals.type");
  const tc = await getTranslations("common");
  const a = await load(locale, async () => {
    try {
      return await api<Approval>(`/approvals/${encodeURIComponent(id)}`);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
      throw e;
    }
  });
  const canDecide = a.status === "PENDING" && (a.assignedToId === me.id || hasPermission(me.permissions, "*"));
  const canCancel = a.status === "PENDING" && a.requestedById === me.id;

  return (
    <>
      <Link href="/approvals" className="mb-3 inline-block text-sm text-muted hover:text-ink">
        <span aria-hidden className="inline-block rtl:rotate-180">←</span> {tc("back")}
      </Link>
      <PageTitle title={a.title} subtitle={tt.has(a.type) ? tt(a.type) : a.type} actions={<StatusPill tone={statusTone(a.status)} label={t(`status${a.status}`)} />} />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card title={t("details")}>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {a.amountAed && (
              <div>
                <dt className="text-xs text-muted">{t("amount")}</dt>
                <dd className="font-heading text-2xl font-semibold tabular-nums">{aed(a.amountAed, locale)}</dd>
              </div>
            )}
            <div>
              <dt className="text-xs text-muted">{t("requestedBy")}</dt>
              <dd>{a.requestedBy?.fullName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t("assignedTo")}</dt>
              <dd>{a.assignedTo?.fullName ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t("requestedAt")}</dt>
              <dd>{dateTime(a.createdAt, locale)}</dd>
            </div>
            {a.decidedAt && (
              <div>
                <dt className="text-xs text-muted">{t("decidedAt")}</dt>
                <dd>
                  {dateTime(a.decidedAt, locale)}
                  {a.decidedBy ? ` · ${a.decidedBy.fullName}` : ""}
                </dd>
              </div>
            )}
            {Object.entries(a.details ?? {})
              .filter(([k]) => !isInternalId(k))
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted">{humanize(k)}</dt>
                  <dd className="break-words">{/Aed$/.test(k) && v !== null && v !== "" && !Number.isNaN(Number(v)) ? aed(String(v), locale) : show(v)}</dd>
                </div>
              ))}
          </dl>
          {a.decisionNote && (
            <div className="mt-4 rounded-md bg-ivory p-3 text-sm">
              <p className="text-xs text-muted">{t("decisionNote")}</p>
              <p>{a.decisionNote}</p>
            </div>
          )}
        </Card>
        <div className="space-y-4">
          {canDecide && <DecisionForm id={a.id} locale={locale} />}
          {a.status === "PENDING" && !canDecide && <p className="rounded-md bg-ivory p-3 text-sm text-muted">{t("notYours")}</p>}
          {canCancel && (
            <form action={cancelApproval}>
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="locale" value={locale} />
              <button type="submit" className="w-full rounded-md border border-line bg-paper px-4 py-2.5 text-sm hover:border-danger hover:text-danger">
                {t("cancelRequest")}
              </button>
            </form>
          )}
        </div>
      </div>
    </>
  );
}
