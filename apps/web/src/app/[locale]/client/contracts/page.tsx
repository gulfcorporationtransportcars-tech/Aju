import { getTranslations } from "next-intl/server";
import { SignContract } from "@/components/portal/ClientForms";
import { Alert, Card, Details, Empty, PageTitle, StatusPill, toneOf } from "@/components/ui";
import { api } from "@/lib/api";
import { aed, date } from "@/lib/format";
import { load, one, portalPage, type SearchParams } from "@/lib/me";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const t = await getTranslations({ locale: (await params).locale, namespace: "client" });
  return { title: t("contractsTitle") };
}

interface Contract {
  id: string;
  number: string;
  status: string;
  billingModel: string;
  startDate: string;
  endDate: string | null;
  monthlyFeeAed: string | null;
  terms: string | null;
  signedByClientAt: string | null;
  signedByLuxoraAt: string | null;
  items: { description: string; quantity: string; unitPrice: string }[];
}

export default async function Contracts({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale } = await portalPage(params, "AD_CLIENT", "/client/contracts");
  const sp = await searchParams;
  const t = await getTranslations("client");
  const te = await getTranslations("e");
  const list = await load(locale, () => api<Contract[]>("/portal/client/contracts"));
  return (
    <>
      <PageTitle title={t("contractsTitle")} />
      {one(sp.accepted) && <div className="mb-4"><Alert tone="good">{t("accepted")}</Alert></div>}
      {list.length === 0 ? (
        <Card><Empty>{t("noContracts")}</Empty></Card>
      ) : (
        <div className="space-y-6">
          {list.map((c) => (
            <Card key={c.id} title={c.number} action={<StatusPill tone={toneOf(c.status)} label={te.has(c.status) ? te(c.status) : c.status} />}>
              <Details
                items={[
                  [t("dates"), `${date(c.startDate, locale)}${c.endDate ? ` – ${date(c.endDate, locale)}` : ""}`],
                  [t("monthlyFee"), c.monthlyFeeAed ? aed(c.monthlyFeeAed, locale) : null],
                  [t("items"), c.items.map((i) => i.description).join(", ")],
                ]}
              />
              {c.signedByClientAt && <p className="mt-3 text-sm text-good">{t("signedOn", { date: date(c.signedByClientAt, locale) })}</p>}
              {c.terms && <p className="mt-4 whitespace-pre-line text-sm text-muted">{c.terms}</p>}
              {c.status === "DRAFT" && !c.signedByClientAt && (
                <div className="mt-5 border-t border-line pt-4">
                  <SignContract id={c.id} />
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
