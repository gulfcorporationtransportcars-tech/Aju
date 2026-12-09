import { hasPermission } from "@luxora/shared/dist/permissions";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { BackLink, Details, Status } from "@/components/detail";
import { Form } from "@/components/forms/Form";
import { Card, PageTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { load, staffPage } from "@/lib/me";
import { staffRoles } from "@/lib/options";
import type { Page } from "@/lib/types";

interface User {
  id: string;
  type: string;
  status: string;
  email: string;
  phone: string | null;
  fullName: string;
  title: string | null;
  locale: string;
  isSignatory: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  role: { key: string; name: string } | null;
}

export default async function UserPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, me } = await staffPage(params);
  const { id } = await params;
  const t = await getTranslations("pages");
  // There is no single-user endpoint, so look the user up in the full list
  const all = await load(locale, async () => {
    const out: User[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await api<Page<User>>("/users", { query: { page, pageSize: 200 } });
      out.push(...res.items);
      if (page * res.pageSize >= res.total) break;
    }
    return out;
  });
  const u = all.find((x) => x.id === id);
  if (!u) notFound();
  const manage = hasPermission(me.permissions, "user:manage");
  return (
    <>
      <BackLink href="/settings/users" />
      <PageTitle title={u.fullName} subtitle={u.email} actions={<Status value={u.status} />} />
      <Card>
        <Details
          columns={4}
          items={[
            ["roleKey", u.role?.name ?? null],
            ["title", u.title],
            ["phone", u.phone],
            ["isSignatory", u.isSignatory ? "✓" : "—"],
            ["lastLoginAt", u.lastLoginAt ? dateTime(u.lastLoginAt, locale) : null],
            ["createdAt", dateTime(u.createdAt, locale)],
          ]}
        />
      </Card>
      {manage && (
        <Card title={t("editUser")} subtitle={u.id === me.id ? t("editSelfHelp") : undefined} className="mt-4">
          <Form form="userEdit" id={u.id} defaults={{ ...u, roleKey: u.role?.key }} options={{ staffRoles: await staffRoles() }} columns={2} />
        </Card>
      )}
    </>
  );
}
