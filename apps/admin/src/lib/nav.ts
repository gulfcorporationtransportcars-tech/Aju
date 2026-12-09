import { hasPermission, PERMISSIONS as P } from "@luxora/shared/dist/permissions";

/** One entry in the side menu. `step` marks screens that arrive in a later part. */
export interface NavItem {
  key: string; // message key under "nav"
  href: string; // without the locale
  permission?: string;
  step?: "Step 5B";
}

export interface NavGroup {
  key?: string; // message key under "nav"; none for the top group
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    items: [
      { key: "dashboard", href: "/" },
      { key: "approvals", href: "/approvals", permission: P.APPROVAL_READ },
      { key: "notifications", href: "/notifications" },
    ],
  },
  {
    key: "groupTrading",
    items: [
      { key: "catalogue", href: "/catalogue", permission: P.CATALOGUE_READ },
      { key: "inventory", href: "/inventory", permission: P.INVENTORY_READ },
      { key: "purchasing", href: "/purchasing", permission: P.PURCHASING_READ },
      { key: "sales", href: "/sales", permission: P.SALES_READ },
      { key: "crm", href: "/crm", permission: P.CRM_READ },
    ],
  },
  {
    key: "groupMoney",
    items: [
      { key: "finance", href: "/finance", permission: P.FINANCE_READ },
      { key: "vat", href: "/vat", permission: P.VAT_MANAGE },
      { key: "reports", href: "/reports", permission: P.REPORT_FINANCE },
    ],
  },
  {
    key: "groupAdvertising",
    items: [
      { key: "campaigns", href: "/marketing/campaigns", permission: P.MARKETING_READ },
      { key: "creatives", href: "/marketing/creatives", permission: P.MARKETING_READ },
      { key: "calendar", href: "/marketing/calendar", permission: P.MARKETING_READ },
      { key: "broadcasts", href: "/marketing/broadcasts", permission: P.MARKETING_READ },
      { key: "promotions", href: "/marketing/promotions", permission: P.MARKETING_READ },
      { key: "landingPages", href: "/marketing/landing-pages", permission: P.MARKETING_READ },
      { key: "influencers", href: "/marketing/influencers", permission: P.MARKETING_READ },
      { key: "marketingAnalytics", href: "/marketing/analytics", permission: P.MARKETING_READ },
      { key: "agency", href: "/agency", permission: P.AGENCY_READ, step: "Step 5B" },
    ],
  },
  {
    key: "groupCompany",
    items: [
      { key: "documents", href: "/company/documents", permission: P.DOCUMENT_READ },
      { key: "shipping", href: "/shipping", permission: P.SHIPPING_MANAGE },
      { key: "hr", href: "/hr", permission: P.HR_READ },
      { key: "settings", href: "/settings", permission: P.SETTINGS_MANAGE },
    ],
  },
];

/** The menu as this user may see it: items they lack permission for are left out, as are empty groups. */
export function visibleNav(permissions: readonly string[]): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || hasPermission(permissions, i.permission)) })).filter((g) => g.items.length > 0);
}

/** The menu item a path belongs to (longest matching href), e.g. "/marketing/campaigns/123" → campaigns. */
export function navItemFor(path: string): NavItem | undefined {
  const all = NAV.flatMap((g) => g.items);
  return all
    .filter((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(i.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0];
}
