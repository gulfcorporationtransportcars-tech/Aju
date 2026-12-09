import { hasPermission } from "@luxora/shared/dist/permissions";
import { getTranslations } from "next-intl/server";
import { NewButton, Status } from "@/components/detail";
import { DataTable, listQuery, Pager, Toolbar } from "@/components/list";
import { ModuleNav } from "@/components/ModuleNav";
import { PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, staffPage, type SearchParams } from "@/lib/me";
import type { Page } from "@/lib/types";

interface User {
  id: string;
  type: string;
  status: string;
  email: string;
  fullName: string;
  title: string | null;
  isSignatory: boolean;
  lastLoginAt: string | null;
  role: { key: string; name: string } | null;
}

export default async function UsersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: SearchParams }) {
  const { locale, me } = await staffPage(params);
  const sp = await searchParams;
  const q = listQuery(sp);
  const t = await getTranslations("pages");
  const tf = await getTranslations("f");
  const te = await getTranslations("e");
  const type = ["STAFF", "B2B_CUSTOMER", "AD_CLIENT", "RETAIL_CUSTOMER"].includes(sp.type ?? "") ? sp.type : "STAFF";
  const data = await load(locale, () => api<Page<User>>("/users", { query: { ...q, type } }));
  return (
    <>
      <PageTitle title={t("settings")} />
      <ModuleNav module="settings" active="users" />
      <Toolbar base="/settings/users" query={sp} filters={[{ name: "type", label: tf("type"), options: ["STAFF", "B2B_CUSTOMER", "AD_CLIENT", "RETAIL_CUSTOMER"].map((v) => ({ value: v, label: te(v) })) }]}>
        {hasPermission(me.permissions, "user:manage") && <NewButton href="/settings/users/new" label={t("newUser")} />}
      </Toolbar>
      <DataTable
        rows={data.items}
        href={(u) => `/settings/users/${u.id}`}
        columns={[
          { key: "fullName", render: (u) => `${u.fullName}${u.isSignatory ? " ✍" : ""}` },
          { key: "email", render: (u) => <span dir="ltr">{u.email}</span> },
          { key: "roleKey", render: (u) => u.role?.name ?? "—" },
          { key: "title", render: (u) => u.title ?? "—", wideOnly: true },
          { key: "lastLoginAt", render: (u) => (u.lastLoginAt ? dateTime(u.lastLoginAt, locale) : "—"), wideOnly: true },
          { key: "status", render: (u) => <Status value={u.status} /> },
        ]}
      />
      <Pager base="/settings/users" query={sp} {...q} total={data.total} />
    </>
  );
}
