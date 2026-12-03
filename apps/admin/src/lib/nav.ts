import { hasPermission, PERMISSIONS as P } from "@luxora/shared/dist/permissions";

/** One entry in the side menu. `step` marks screens that arrive in a later part. */
export interface NavItem {
  key: string; // message key under "nav"
  href: string; // without the locale
  permission?: string;
  step?: "Step 4B" | "Step 5";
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
      { key: "catalogue", href: "/catalogue", permission: P.CATALOGUE_READ, step: "Step 4B" },
      { key: "inventory", href: "/inventory", permission: P.INVENTORY_READ, step: "Step 4B" },
      { key: "purchasing", href: "/purchasing", permission: P.PURCHASING_READ, step: "Step 4B" },
      { key: "sales", href: "/sales", permission: P.SALES_READ, step: "Step 4B" },
      { key: "crm", href: "/crm", permission: P.CRM_READ, step: "Step 4B" },
    ],
  },
  {
    key: "groupMoney",
    items: [
      { key: "finance", href: "/finance", permission: P.FINANCE_READ, step: "Step 4B" },
      { key: "vat", href: "/vat", permission: P.VAT_MANAGE, step: "Step 4B" },
      { key: "reports", href: "/reports", permission: P.REPORT_FINANCE, step: "Step 4B" },
    ],
  },
  {
    key: "groupAdvertising",
    items: [
      { key: "campaigns", href: "/marketing/campaigns", permission: P.MARKETING_READ, step: "Step 5" },
      { key: "creatives", href: "/marketing/creatives", permission: P.MARKETING_READ, step: "Step 5" },
      { key: "influencers", href: "/marketing/influencers", permission: P.MARKETING_READ, step: "Step 5" },
      { key: "agency", href: "/agency", permission: P.AGENCY_READ, step: "Step 5" },
    ],
  },
  {
    key: "groupCompany",
    items: [
      { key: "documents", href: "/company/documents", permission: P.DOCUMENT_READ, step: "Step 4B" },
      { key: "shipping", href: "/shipping", permission: P.SHIPPING_MANAGE, step: "Step 4B" },
      { key: "hr", href: "/hr", permission: P.HR_READ, step: "Step 4B" },
      { key: "settings", href: "/settings", permission: P.SETTINGS_MANAGE, step: "Step 4B" },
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
