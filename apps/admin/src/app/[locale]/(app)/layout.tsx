import { hasPermission, PERMISSIONS } from "@luxora/shared/dist/permissions";
import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { Shell } from "@/components/Shell";
import { api } from "@/lib/api";
import { load, requireStaff } from "@/lib/me";
import type { Page, Notification } from "@/lib/types";

/** Every staff page: checks the session, then draws the menu and top bar. */
export default async function AppLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const me = await requireStaff(locale);
  const [pending, unread] = await load(locale, () =>
    Promise.all([
      hasPermission(me.permissions, PERMISSIONS.APPROVAL_READ) ? api<{ count: number }>("/approvals/pending-count") : Promise.resolve({ count: 0 }),
      api<Page<Notification>>("/notifications", { query: { unread: true, pageSize: 1 } }),
    ]),
  );
  return (
    <Shell me={me} locale={locale} pendingApprovals={pending.count} unreadNotifications={unread.total}>
      {children}
    </Shell>
  );
}
