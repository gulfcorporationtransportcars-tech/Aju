import type { ActionSpec, Field, FormSpec } from "../types";

const EMIRATES = ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];
const CUSTOMER_TYPES = ["RETAILER", "SALON", "ONLINE_SELLER", "DISTRIBUTOR", "EXPORT_BUYER", "CORPORATE", "OTHER"];

const saleLines: Field = {
  name: "lines",
  type: "lines",
  required: true,
  minRows: 3,
  fields: [
    { name: "variantId", type: "select", optionsFrom: "variants", required: true },
    { name: "quantity", type: "number", required: true },
    { name: "unitPrice", type: "money", help: "unitPriceBlank" },
    { name: "discountPct", type: "percent" },
  ],
};

const customerFields: Field[] = [
  { name: "companyName", type: "text", required: true },
  { name: "type", type: "select", required: true, options: CUSTOMER_TYPES },
  { name: "status", type: "select", options: ["PROSPECT", "PENDING_VERIFICATION", "ACTIVE", "ON_HOLD", "BLOCKED"] },
  { name: "priceTier", type: "select", options: ["A", "B", "C", "EXPORT", "RETAIL", "CUSTOM"] },
  { name: "priceListId", type: "select", optionsFrom: "priceLists" },
  { name: "salespersonId", type: "select", optionsFrom: "staffUsers" },
  { name: "tradeLicenceNo", type: "text", ltr: true },
  { name: "tradeLicenceExpiry", type: "date" },
  { name: "trn", type: "text", ltr: true, placeholder: "100XXXXXXXXXXXX", help: "trn" },
  { name: "countryCode", type: "text", ltr: true, placeholder: "AE", help: "countryCode" },
  { name: "emirate", type: "select", options: EMIRATES },
  { name: "city", type: "text" },
  { name: "address", type: "text", wide: true },
  { name: "contactName", type: "text" },
  { name: "email", type: "email", ltr: true },
  { name: "phone", type: "tel", ltr: true },
  { name: "whatsapp", type: "tel", ltr: true },
  { name: "website", type: "text", ltr: true },
  { name: "instagram", type: "text", ltr: true },
  { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
  { name: "marketingOptIn", type: "checkbox", help: "marketingOptIn" },
  { name: "whatsappOptIn", type: "checkbox" },
  { name: "notes", type: "textarea" },
];

export const salesForms = {
  // ---------- CRM ----------
  customerCreate: {
    method: "POST",
    path: "/crm/customers",
    redirect: "/crm/:rid",
    submit: "create",
    fields: [...customerFields, { name: "creditLimitAed", type: "money", help: "creditNeedsApproval" }, { name: "paymentTermsDays", type: "number", min: 0, max: 365 }],
  },
  customerEdit: { method: "PATCH", path: "/crm/customers/:id", fields: customerFields },
  customerCredit: { method: "POST", path: "/crm/customers/:id/credit", submit: "requestCredit", fields: [{ name: "creditLimitAed", type: "money", required: true }, { name: "paymentTermsDays", type: "number", required: true, min: 0, max: 365 }] },
  contactAdd: {
    method: "POST",
    path: "/crm/customers/:id/contacts",
    submit: "addContact",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "position", type: "text" },
      { name: "email", type: "email", ltr: true },
      { name: "phone", type: "tel", ltr: true },
      { name: "whatsapp", type: "tel", ltr: true },
      { name: "isPrimary", type: "checkbox" },
    ],
  },
  activityAdd: {
    method: "POST",
    path: "/crm/activities",
    submit: "addActivity",
    fields: [
      { name: "customerId", type: "hidden" },
      { name: "type", type: "select", required: true, options: ["CALL", "MEETING", "WHATSAPP", "EMAIL", "VISIT", "NOTE", "TASK"] },
      { name: "subject", type: "text", required: true },
      { name: "dueAt", type: "date", help: "dueAt" },
      { name: "body", type: "textarea" },
    ],
  },
  leadCreate: {
    method: "POST",
    path: "/crm/leads",
    submit: "create",
    fields: [
      { name: "companyName", type: "text", required: true },
      { name: "contactName", type: "text" },
      { name: "email", type: "email", ltr: true },
      { name: "phone", type: "tel", ltr: true },
      { name: "whatsapp", type: "tel", ltr: true },
      { name: "customerType", type: "select", options: CUSTOMER_TYPES },
      { name: "countryCode", type: "text", ltr: true, placeholder: "AE" },
      { name: "estValueAed", type: "money" },
      { name: "interestedBrands", type: "tags", wide: true, help: "tags" },
    ],
  },
  // ---------- Sales ----------
  quotationCreate: {
    method: "POST",
    path: "/sales/quotations",
    redirect: "/sales/quotations/:rid",
    submit: "create",
    fields: [{ name: "customerId", type: "select", optionsFrom: "customers", required: true }, { name: "validUntil", type: "date", help: "validUntil" }, { name: "terms", type: "textarea" }, { name: "notes", type: "textarea" }, saleLines],
  },
  orderCreate: {
    method: "POST",
    path: "/sales/orders",
    redirect: "/sales/:rid",
    submit: "create",
    fields: [
      { name: "customerId", type: "select", optionsFrom: "customers", required: true },
      { name: "warehouseId", type: "select", optionsFrom: "warehouses", help: "warehouseAny" },
      { name: "requiredBy", type: "date" },
      { name: "shippingFee", type: "money" },
      { name: "notes", type: "textarea" },
      saleLines,
    ],
  },
  orderDeliverPart: {
    method: "POST",
    path: "/sales/orders/:id/deliveries",
    submit: "deliver",
    fields: [{ name: "receivedBy", type: "text" }, { name: "notes", type: "text" }, { name: "lines", type: "lines", fields: [{ name: "lineId", type: "hidden" }, { name: "label", type: "display" }, { name: "quantity", type: "number" }] }],
  },
  creditNote: {
    method: "POST",
    path: "/sales/invoices/:id/credit-notes",
    submit: "requestCreditNote",
    fields: [
      { name: "reason", type: "text", required: true, wide: true },
      { name: "restock", type: "checkbox", help: "restock" },
      { name: "warehouseId", type: "select", optionsFrom: "warehouses" },
      { name: "lines", type: "lines", required: true, fields: [{ name: "invoiceLineId", type: "hidden" }, { name: "label", type: "display" }, { name: "quantity", type: "number" }] },
    ],
  },
  invoicePayment: {
    method: "POST",
    path: "/finance/payments",
    submit: "recordPayment",
    fields: [
      { name: "direction", type: "const", value: "RECEIVED" },
      { name: "customerId", type: "hidden" },
      { name: "allocations.0.invoiceId", type: "hidden" },
      { name: "amount", type: "money", required: true },
      { name: "allocations.0.amount", type: "hidden", from: "amount" },
      { name: "method", type: "select", required: true, options: ["BANK_TRANSFER", "CASH", "CHEQUE", "CARD", "ONLINE_GATEWAY", "CASH_ON_DELIVERY"] },
      { name: "bankAccountId", type: "select", optionsFrom: "bankAccounts", help: "bankUnlessCash" },
      { name: "date", type: "date" },
      { name: "reference", type: "text", ltr: true },
    ],
  },
} satisfies Record<string, FormSpec>;

export const salesActions = {
  quotationSend: { method: "POST", path: "/sales/quotations/:id/send", label: "sendQuotation", tone: "primary" },
  quotationAccept: { method: "POST", path: "/sales/quotations/:id/accept", label: "markAccepted" },
  quotationConvert: { method: "POST", path: "/sales/quotations/:id/convert", label: "convertToOrder", tone: "primary", fields: [{ name: "warehouseId", type: "select", optionsFrom: "warehouses" }], redirect: "/sales/quotations/:id" },
  orderConfirm: { method: "POST", path: "/sales/orders/:id/confirm", label: "confirmOrder", tone: "primary" },
  orderConfirmOverride: { method: "POST", path: "/sales/orders/:id/confirm", label: "confirmOverCredit", tone: "danger", confirm: "overrideCredit", fields: [{ name: "overrideCredit", type: "const", value: true }] },
  orderCancel: { method: "POST", path: "/sales/orders/:id/cancel", label: "cancel", tone: "danger", fields: [{ name: "reason", type: "text" }] },
  orderDeliverAll: { method: "POST", path: "/sales/orders/:id/deliveries", label: "deliverEverything", tone: "primary", confirm: "deliverAll" },
  orderInvoice: { method: "POST", path: "/sales/orders/:id/invoice", label: "createInvoice", tone: "primary", confirm: "createInvoice" },
  activityDone: { method: "POST", path: "/crm/activities/:id/done", label: "markDone" },
  leadStage: {
    method: "PATCH",
    path: "/crm/leads/:id",
    label: "moveStage",
    fields: [
      { name: "stage", type: "select", required: true, options: ["NEW", "CONTACTED", "SAMPLE_SENT", "NEGOTIATION", "WON", "LOST"] },
      { name: "lostReason", type: "text", help: "lostReason" },
    ],
  },
  leadConvert: { method: "POST", path: "/crm/leads/:id/convert", label: "convertToCustomer", tone: "primary", confirm: "convertLead", redirect: "/crm/:rid" },
} satisfies Record<string, ActionSpec>;
