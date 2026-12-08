import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, EnumText, Status } from "@/components/detail";
import { ActionButton } from "@/components/forms/ActionButton";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { Card, Kpi, PageTitle } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { loadOr404, staffPage } from "@/lib/me";
import { priceLists, staffUsers } from "@/lib/options";
import type { Page } from "@/lib/types";

interface CustomerDetail {
  id: string;
  code: string;
  type: string;
  status: string;
  companyName: string;
  tradeLicenceNo: string | null;
  tradeLicenceExpiry: string | null;
  trn: string | null;
  countryCode: string;
  emirate: string | null;
  city: string | null;
  address: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  priceTier: string;
  creditLimitAed: string;
  paymentTermsDays: number;
  marketingOptIn: boolean;
  whatsappOptIn: boolean;
  notes: string | null;
  salesperson: { fullName: string } | null;
  priceList: { name: string; isApproved: boolean } | null;
  outstandingAed: string;
  openOrdersAed: string;
  availableCreditAed: string;
  overdueInvoices: number;
  contacts: { id: string; name: string; position: string | null; email: string | null; phone: string | null; isPrimary: boolean }[];
}
interface Statement {
  lines: { date: string; type: string; number: string; debit: string; credit: string; dueDate: string | null; balance: string }[];
  closingBalanceAed: string;
}
interface Activity {
  id: string;
  type: string;
  subject: string;
  body: string | null;
  dueAt: string | null;
  doneAt: string | null;
  createdAt: string;
}

export default async function CustomerPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  const tc = await getTranslations("common");
  const enc = encodeURIComponent(id);
  const [c, st, acts] = await Promise.all([
    loadOr404(locale, () => api<CustomerDetail>(`/crm/customers/${enc}`)),
    loadOr404(locale, () => api<Statement>(`/crm/customers/${enc}/statement`)),
    loadOr404(locale, () => api<Page<Activity>>("/crm/activities", { query: { customerId: id, pageSize: 20 } })),
  ]);
  const manage = hasPermission(me.permissions, "crm:manage");
  const [pl, users] = manage ? await Promise.all([priceLists(), staffUsers()]) : [[], []];
  const fmt = (v: string) => aed(v, locale);
  return (
    <>
      <BackLink href="/crm" />
      <PageTitle
        title={c.companyName}
        subtitle={`${c.code} · ${c.emirate ?? c.countryCode}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Status value={c.status} />
            {hasPermission(me.permissions, "sales:manage") && (
              <>
                <Link href={`/sales/quotations/new?customerId=${c.id}`} className="rounded-md border border-line bg-paper px-3 py-2 text-sm hover:border-gold-deep">
                  + {t("newQuotation")}
                </Link>
                <Link href={`/sales/new?customerId=${c.id}`} className="rounded-md bg-noir px-3 py-2 text-sm text-gold">
                  + {t("newOrder")}
                </Link>
              </>
            )}
          </div>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label={t("owes")} value={fmt(c.outstandingAed)} note={c.overdueInvoices ? t("overdueInvoices", { count: c.overdueInvoices }) : undefined} tone={c.overdueInvoices ? "danger" : undefined} />
        <Kpi label={t("openOrders")} value={fmt(c.openOrdersAed)} />
        <Kpi label={t("creditLimit")} value={fmt(c.creditLimitAed)} note={tc("days", { count: c.paymentTermsDays })} />
        <Kpi label={t("availableCredit")} value={fmt(c.availableCreditAed)} tone={Number(c.availableCreditAed) < 0 ? "danger" : "good"} note={Number(c.availableCreditAed) < 0 ? t("overLimit") : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t("customerDetails")} className="lg:col-span-2">
          <Details
            items={[
              ["type", <EnumText key="t" value={c.type} />],
              ["priceTier", `${c.priceTier}${c.priceList ? ` · ${c.priceList.name}` : ""}`],
              ["salespersonId", c.salesperson?.fullName ?? null],
              ["trn", c.trn ? <span dir="ltr">{c.trn}</span> : null],
              ["tradeLicenceNo", c.tradeLicenceNo],
              ["tradeLicenceExpiry", c.tradeLicenceExpiry ? date(c.tradeLicenceExpiry, locale) : null],
              ["contactName", c.contactName],
              ["phone", c.phone ? <a href={`tel:${c.phone}`} dir="ltr" className="text-gold-ink hover:underline">{c.phone}</a> : null],
              ["whatsapp", c.whatsapp ? <a href={`https://wa.me/${c.whatsapp.replace(/\D/g, "")}`} dir="ltr" className="text-gold-ink hover:underline">{c.whatsapp}</a> : null],
              ["email", c.email ? <a href={`mailto:${c.email}`} dir="ltr" className="text-gold-ink hover:underline">{c.email}</a> : null],
              ["address", [c.address, c.city, c.emirate].filter(Boolean).join(", ") || null],
              ["marketingOptIn", c.marketingOptIn ? "✓" : "—"],
              ["notes", c.notes],
            ]}
          />
        </Card>
        <Card title={t("contacts")}>
          <ul className="divide-y divide-line text-sm">
            {c.contacts.map((p) => (
              <li key={p.id} className="py-2">
                <p className="font-medium">
                  {p.name} {p.isPrimary && "★"}
                </p>
                <p className="text-xs text-muted">{[p.position, p.phone, p.email].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
          {manage && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {t("addContact")}</summary>
              <div className="mt-3">
                <Form form="contactAdd" id={c.id} columns={1} compact />
              </div>
            </details>
          )}
        </Card>
      </div>
      <Card title={t("statement")} subtitle={t("statementHelp")} className="mt-4">
        <DataTable
          rows={st.lines.map((l, i) => ({ ...l, id: `${l.number}-${i}` }))}
          columns={[
            { key: "date", render: (l) => date(l.date, locale) },
            { key: "type", render: (l) => <EnumText value={l.type} /> },
            { key: "number", render: (l) => <span dir="ltr">{l.number}</span> },
            { key: "debit", align: "end", render: (l) => (Number(l.debit) ? fmt(l.debit) : "") },
            { key: "credit", align: "end", render: (l) => (Number(l.credit) ? fmt(l.credit) : "") },
            { key: "balance", align: "end", render: (l) => fmt(l.balance) },
          ]}
        />
        <p className="mt-3 text-end text-sm font-semibold">
          {t("closingBalance")}: {fmt(st.closingBalanceAed)}
        </p>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t("activities")}>
          <ul className="divide-y divide-line text-sm">
            {acts.items.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-2 py-2">
                <div>
                  <p className="font-medium">
                    <EnumText value={a.type} /> · {a.subject}
                  </p>
                  <p className="text-xs text-muted">{[a.dueAt && `${t("due")} ${date(a.dueAt, locale)}`, a.doneAt && `✓ ${date(a.doneAt, locale)}`, a.body].filter(Boolean).join(" · ")}</p>
                </div>
                {!a.doneAt && manage && <ActionButton action="activityDone" id={a.id} />}
              </li>
            ))}
          </ul>
          {manage && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm text-gold-ink">+ {t("addActivity")}</summary>
              <div className="mt-3">
                <Form form="activityAdd" defaults={{ customerId: c.id, type: "CALL" }} columns={1} compact />
              </div>
            </details>
          )}
        </Card>
        {manage && (
          <Card title={t("changeCredit")} subtitle={t("changeCreditHelp")}>
            <Form form="customerCredit" id={c.id} defaults={{ creditLimitAed: c.creditLimitAed, paymentTermsDays: c.paymentTermsDays }} columns={2} compact />
          </Card>
        )}
      </div>
      {manage && (
        <Card title={t("editCustomer")} className="mt-4">
          <Form form="customerEdit" id={c.id} defaults={c as unknown as Record<string, unknown>} options={{ priceLists: pl, staffUsers: users }} columns={3} />
        </Card>
      )}
    </>
  );
}
