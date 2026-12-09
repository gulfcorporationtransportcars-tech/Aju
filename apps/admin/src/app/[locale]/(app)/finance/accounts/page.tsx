import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { EnumText } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { DataTable } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { load, staffPage } from "@/lib/me";

export default async function AccountsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale, me } = await staffPage(params);
  const t = await getTranslations("pages");
  const manage = hasPermission(me.permissions, "finance:manage");
  const [accts, banks] = await Promise.all([
    load(locale, () => api<{ id: string; code: string; name: string; type: string; isSystem: boolean; isActive: boolean }[]>("/finance/accounts")),
    load(locale, () => api<{ id: string; bankName: string; accountName: string; accountNo: string | null; iban: string | null; currencyCode: string; account: { code: string } }[]>("/finance/bank-accounts")),
  ]);
  return (
    <>
      <PageTitle title={t("finance")} />
      <ModuleNav module="finance" active="accounts" />
      <Card title={t("bankAccounts")}>
        <DataTable
          rows={banks}
          columns={[
            { key: "bankName" },
            { key: "accountName" },
            { key: "iban", render: (b) => (b.iban ? <span dir="ltr">{b.iban}</span> : (b.accountNo ?? "—")) },
            { key: "currencyCode" },
            { key: "code", render: (b) => b.account.code },
          ]}
        />
        {manage && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-gold-ink">+ {t("newBankAccount")}</summary>
            <div className="mt-3">
              <Form form="bankAccountCreate" defaults={{ currencyCode: "AED" }} columns={3} />
            </div>
          </details>
        )}
      </Card>
      <Card title={t("chartOfAccounts")} className="mt-4">
        <DataTable rows={accts} columns={[{ key: "code", render: (a) => <span dir="ltr">{a.code}</span> }, { key: "name" }, { key: "type", render: (a) => <EnumText value={a.type} /> }, { key: "system", render: (a) => (a.isSystem ? "✓" : "") }]} />
        {manage && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-gold-ink">+ {t("newAccount")}</summary>
            <div className="mt-3">
              <Form form="accountCreate" columns={3} />
            </div>
          </details>
        )}
      </Card>
    </>
  );
}
