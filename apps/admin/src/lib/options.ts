import "server-only";
import { api } from "./api";
import type { Option } from "./forms/types";
import type { Page } from "./types";

/** Choices for dropdowns, loaded from the API. Failures (e.g. no permission) give an empty list. */
const safe = async <T,>(fn: () => Promise<T>, fallback: T) => {
  try {
    return await fn();
  } catch {
    return fallback;
  }
};
const items = <T,>(x: T[] | Page<T>) => (Array.isArray(x) ? x : x.items);

export const staffUsers = () => safe(async () => items(await api<Page<{ id: string; fullName: string; email: string }>>("/users", { query: { type: "STAFF", pageSize: 200 } })).map((u) => ({ value: u.id, label: `${u.fullName} (${u.email})` })), [] as Option[]);

export const employees = () => safe(async () => items(await api<Page<{ id: string; fullName: string; employeeNo: string }>>("/hr/employees", { query: { pageSize: 200 } })).map((e) => ({ value: e.id, label: `${e.fullName} · ${e.employeeNo}` })), [] as Option[]);

export const bankAccounts = () =>
  safe(async () => items(await api<{ id: string; bankName: string; accountName: string; currencyCode?: string; account?: { code: string } }[]>("/finance/bank-accounts")).map((b) => ({ value: b.id, label: `${b.bankName} · ${b.accountName}${b.account ? ` (${b.account.code})` : ""}` })), [] as Option[]);

export const brands = () => safe(async () => (await api<{ id: string; name: string }[]>("/catalogue/brands")).map((b) => ({ value: b.id, label: b.name })), [] as Option[]);

export const families = () => safe(async () => (await api<{ id: string; nameEn: string }[]>("/catalogue/families")).map((f) => ({ value: f.id, label: f.nameEn })), [] as Option[]);

interface ProductWithVariants {
  nameEn: string;
  brand: { name: string };
  variants: { id: string; sku: string; sizeMl: number | null; packType: string; isActive: boolean }[];
}
/** Every active product size as "Brand Product 100ml · SKU". */
export const variants = () =>
  safe(async () => {
    const out: Option[] = [];
    for (let page = 1; page <= 10; page++) {
      const res = await api<Page<ProductWithVariants>>("/catalogue/products", { query: { page, pageSize: 200, active: "true" } });
      for (const p of res.items) for (const v of p.variants) if (v.isActive) out.push({ value: v.id, label: `${p.brand.name} ${p.nameEn}${v.sizeMl ? ` ${v.sizeMl}ml` : ""}${v.packType !== "RETAIL_BOX" ? ` (${v.packType.toLowerCase().replace("_", " ")})` : ""} · ${v.sku}` });
      if (page * res.pageSize >= res.total) break;
    }
    return out;
  }, [] as Option[]);

export const warehouses = () => safe(async () => (await api<{ id: string; code: string; name: string; isActive: boolean }[]>("/inventory/warehouses")).filter((w) => w.isActive).map((w) => ({ value: w.id, label: `${w.code} · ${w.name}` })), [] as Option[]);

export const suppliers = () => safe(async () => items(await api<Page<{ id: string; code: string; name: string; isActive: boolean }>>("/purchasing/suppliers", { query: { pageSize: 200 } })).filter((s) => s.isActive).map((s) => ({ value: s.id, label: `${s.name} · ${s.code}` })), [] as Option[]);

export const customers = () => safe(async () => items(await api<Page<{ id: string; code: string; companyName: string; status: string }>>("/crm/customers", { query: { pageSize: 200 } })).filter((c) => c.status !== "BLOCKED").map((c) => ({ value: c.id, label: `${c.companyName} · ${c.code}` })), [] as Option[]);

export const priceLists = () => safe(async () => (await api<{ id: string; name: string; tier: string; isApproved: boolean }[]>("/catalogue/price-lists")).map((p) => ({ value: p.id, label: `${p.name} (${p.tier})${p.isApproved ? "" : " *"}` })), [] as Option[]);

type Account = { code: string; name: string; type: string; isActive: boolean };
const accountList = () => api<Account[]>("/finance/accounts");
export const accounts = () => safe(async () => (await accountList()).filter((a) => a.isActive).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` })), [] as Option[]);
export const expenseAccounts = () => safe(async () => (await accountList()).filter((a) => a.isActive && a.type === "EXPENSE" && /^[5-7]/.test(a.code)).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` })), [] as Option[]);
/** A supplier bill is charged to goods received not invoiced (2050) or an expense account. */
export const billAccounts = () => safe(async () => (await accountList()).filter((a) => a.isActive && (a.code === "2050" || a.type === "EXPENSE")).map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` })), [] as Option[]);

export const openBills = () =>
  safe(async () => {
    const res = await api<Page<{ id: string; number: string; supplierRef: string; total: string; amountPaid: string; currencyCode: string; status: string; supplier: { name: string } }>>("/purchasing/bills", { query: { pageSize: 200 } });
    return res.items.filter((b) => b.status === "UNPAID" || b.status === "PARTIALLY_PAID").map((b) => ({ value: b.id, label: `${b.number} · ${b.supplier.name} · ${b.supplierRef} · ${b.currencyCode} ${(Number(b.total) - Number(b.amountPaid)).toFixed(2)}` }));
  }, [] as Option[]);

export const purchaseOrders = () => safe(async () => items(await api<Page<{ id: string; number: string; status: string; supplier: { name: string } }>>("/purchasing/orders", { query: { pageSize: 200 } })).filter((p) => p.status !== "CANCELLED" && p.status !== "DRAFT").map((p) => ({ value: p.id, label: `${p.number} · ${p.supplier.name}` })), [] as Option[]);

/** Orders that can be shipped. */
export const shippableOrders = () =>
  safe(async () => {
    const res = await api<Page<{ id: string; number: string; status: string; customer: { companyName: string } | null }>>("/sales/orders", { query: { pageSize: 200 } });
    return res.items.filter((o) => ["CONFIRMED", "PARTIALLY_DELIVERED", "DELIVERED", "INVOICED"].includes(o.status)).map((o) => ({ value: o.id, label: `${o.number} · ${o.customer?.companyName ?? ""}` }));
  }, [] as Option[]);

export const staffRoles = () => safe(async () => (await api<{ key: string; name: string }[]>("/roles")).filter((r) => !["AD_CLIENT", "B2B_CUSTOMER", "RETAIL_CUSTOMER"].includes(r.key)).map((r) => ({ value: r.key, label: r.name })), [] as Option[]);

// ---------- Advertising ----------
type CampaignRow = { id: string; code: string; name: string; status: string; ownerType: string };
const campaignRows = () => api<Page<CampaignRow>>("/marketing/campaigns", { query: { pageSize: 200 } });
export const campaigns = () => safe(async () => (await campaignRows()).items.filter((c) => c.status !== "CANCELLED" && c.status !== "COMPLETED").map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })), [] as Option[]);
/** Campaigns that may go out (posts, broadcasts): approved or live. */
export const liveCampaigns = () => safe(async () => (await campaignRows()).items.filter((c) => c.status === "APPROVED" || c.status === "LIVE").map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })), [] as Option[]);

export const products = () =>
  safe(async () => {
    const out: Option[] = [];
    for (let page = 1; page <= 10; page++) {
      const res = await api<Page<{ id: string; nameEn: string; concentration: string | null; brand: { name: string } }>>("/catalogue/products", { query: { page, pageSize: 200, active: "true" } });
      out.push(...res.items.map((p) => ({ value: p.id, label: `${p.brand.name} ${p.nameEn}${p.concentration ? ` ${p.concentration}` : ""}` })));
      if (page * res.pageSize >= res.total) break;
    }
    return out;
  }, [] as Option[]);

export const approvedCreatives = () => safe(async () => items(await api<Page<{ id: string; title: string; status: string; version: number }>>("/marketing/creatives", { query: { pageSize: 200 } })).filter((c) => c.status === "APPROVED" || c.status === "LIVE").map((c) => ({ value: c.id, label: `${c.title} (v${c.version})` })), [] as Option[]);

export const socialAccounts = () => safe(async () => (await api<{ id: string; channel: string; name: string; isActive: boolean; adClientId: string | null }[]>("/marketing/social-accounts")).filter((a) => a.isActive).map((a) => ({ value: a.id, label: `${a.name} · ${a.channel.toLowerCase()}` })), [] as Option[]);

export const segments = () => safe(async () => (await api<{ id: string; name: string }[]>("/marketing/segments")).map((s) => ({ value: s.id, label: s.name })), [] as Option[]);

export const templates = () => safe(async () => (await api<{ id: string; name: string; channel: string; locale: string }[]>("/marketing/templates")).map((t) => ({ value: t.id, label: `${t.name} · ${t.channel.toLowerCase()} · ${t.locale}` })), [] as Option[]);

// ---------- Agency ----------
export const adClients = () => safe(async () => items(await api<Page<{ id: string; code: string; companyName: string }>>("/agency/clients", { query: { pageSize: 200 } })).map((c) => ({ value: c.id, label: `${c.companyName} · ${c.code}` })), [] as Option[]);
export const servicePackages = () => safe(async () => (await api<{ id: string; nameEn: string; priceAed: string; billingModel: string; isActive: boolean }[]>("/agency/packages")).filter((p) => p.isActive).map((p) => ({ value: p.id, label: `${p.nameEn} · AED ${Number(p.priceAed).toFixed(0)}` })), [] as Option[]);
export const adSlots = () => safe(async () => (await api<{ id: string; name: string; pricing: string; priceAed: string; isActive: boolean }[]>("/agency/slots")).filter((s) => s.isActive).map((s) => ({ value: s.id, label: `${s.name} · AED ${Number(s.priceAed).toFixed(0)} ${s.pricing.toLowerCase().replace(/_/g, " ")}` })), [] as Option[]);
