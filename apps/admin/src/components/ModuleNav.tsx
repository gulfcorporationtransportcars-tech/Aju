import { getTranslations } from "next-intl/server";
import { SubNav } from "./list";

/** The sub-pages of each module (labels are keys under "pages"). */
const MODULES = {
  catalogue: [
    ["products", "/catalogue"],
    ["brands", "/catalogue/brands"],
    ["priceLists", "/catalogue/price-lists"],
  ],
  inventory: [
    ["stock", "/inventory"],
    ["expiring", "/inventory/expiring"],
    ["movements", "/inventory/movements"],
    ["openingStock", "/inventory/opening-stock"],
    ["stockTake", "/inventory/stock-takes/new"],
    ["warehouses", "/inventory/warehouses"],
  ],
  purchasing: [
    ["purchaseOrders", "/purchasing"],
    ["suppliers", "/purchasing/suppliers"],
    ["bills", "/purchasing/bills"],
  ],
  sales: [
    ["orders", "/sales"],
    ["quotations", "/sales/quotations"],
    ["invoices", "/sales/invoices"],
    ["commissions", "/sales/commissions"],
  ],
  crm: [
    ["customers", "/crm"],
    ["leads", "/crm/leads"],
    ["activities", "/crm/activities"],
  ],
  finance: [
    ["payments", "/finance"],
    ["receivables", "/finance/receivables"],
    ["cheques", "/finance/pdcs"],
    ["expenses", "/finance/expenses"],
    ["journals", "/finance/journals"],
    ["accounts", "/finance/accounts"],
  ],
  shipping: [
    ["shipments", "/shipping"],
    ["exportEvidence", "/shipping/export-evidence"],
  ],
  agency: [
    ["agencyClients", "/agency"],
    ["proposals", "/agency/proposals"],
    ["adSpace", "/agency/ad-space"],
    ["clientReports", "/agency/reports"],
    ["work", "/agency/work"],
    ["packages", "/agency/packages"],
  ],
  messages: [
    ["broadcasts", "/marketing/broadcasts"],
    ["audiences", "/marketing/broadcasts/audiences"],
    ["templates", "/marketing/broadcasts/templates"],
    ["optOuts", "/marketing/broadcasts/opt-outs"],
  ],
  settings: [
    ["users", "/settings/users"],
    ["companySettings", "/settings"],
    ["auditLog", "/settings/audit"],
  ],
} as const;

export async function ModuleNav<M extends keyof typeof MODULES>({ module, active }: { module: M; active: (typeof MODULES)[M][number][0] }) {
  const t = await getTranslations("pages");
  return <SubNav active={active} items={MODULES[module].map(([key, href]) => ({ key, href, label: t(key) }))} />;
}
