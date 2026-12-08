import type { ActionSpec, Field, FormSpec } from "../types";

export const DOCUMENT_TYPES = ["TRADE_LICENCE", "ESTABLISHMENT_CARD", "VAT_CERTIFICATE", "MEDIA_COUNCIL_LICENCE", "INSURANCE", "TENANCY_FLEXI_DESK", "MEMORANDUM_OF_ASSOCIATION", "SUPPLIER_INVOICE", "CERTIFICATE_OF_ORIGIN", "CUSTOMER_TRADE_LICENCE", "EMPLOYEE_VISA", "EMIRATES_ID", "PASSPORT", "CONTRACT", "AIRWAY_BILL", "BILL_OF_LADING", "PACKING_LIST", "OTHER"] as const;
export const SHIPMENT_STATUSES = ["PENDING", "PICKED_UP", "IN_TRANSIT", "CUSTOMS", "OUT_FOR_DELIVERY", "DELIVERED", "FAILED", "RETURNED"] as const;

const documentFields: Field[] = [
  { name: "type", type: "select", required: true, options: DOCUMENT_TYPES },
  { name: "title", type: "text", required: true },
  { name: "number", type: "text", ltr: true },
  { name: "issuer", type: "text" },
  { name: "issuedOn", type: "date" },
  { name: "expiresOn", type: "date", help: "expiresOn" },
  { name: "fileUrl", type: "text", required: true, ltr: true, wide: true, help: "fileLink" },
  { name: "isCompanyDoc", type: "checkbox", help: "isCompanyDoc" },
];

const shipmentEdit: Field[] = [
  { name: "carrier", type: "text" },
  { name: "trackingNo", type: "text", ltr: true },
  { name: "incoterm", type: "select", options: ["EXW", "FCA", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"] },
  { name: "packages", type: "number", min: 1 },
  { name: "grossWeightKg", type: "decimal" },
  { name: "shippingCostAed", type: "money" },
];

export const companyForms = {
  documentCreate: { method: "POST", path: "/documents", redirect: "/company/documents/:rid", submit: "create", fields: [...documentFields, { name: "employeeId", type: "select", optionsFrom: "employees", help: "documentOwner" }, { name: "shipmentId", type: "hidden" }] },
  documentEdit: { method: "PATCH", path: "/documents/:id", fields: documentFields, submit: "saveRenewal" },
  shipmentCreate: {
    method: "POST",
    path: "/shipping/shipments",
    redirect: "/shipping/:rid",
    submit: "create",
    fields: [
      { name: "salesOrderId", type: "select", optionsFrom: "orders", help: "shipmentOrder" },
      { name: "customerId", type: "select", optionsFrom: "customers" },
      { name: "mode", type: "select", required: true, options: ["OWN_DRIVER", "COURIER", "AIR_FREIGHT", "SEA_FREIGHT", "ROAD_FREIGHT"] },
      { name: "destinationCountryCode", type: "text", ltr: true, placeholder: "AE", help: "countryCode" },
      ...shipmentEdit,
    ],
  },
  shipmentEdit: { method: "PATCH", path: "/shipping/shipments/:id", fields: shipmentEdit },
  shipmentEvent: {
    method: "POST",
    path: "/shipping/shipments/:id/events",
    submit: "addTracking",
    fields: [{ name: "status", type: "select", required: true, optionsFrom: "nextStatuses" }, { name: "location", type: "text" }, { name: "note", type: "text" }],
  },
} satisfies Record<string, FormSpec>;

export const companyActions = {
  documentDelete: { method: "DELETE", path: "/documents/:id", label: "delete", tone: "danger", confirm: "deleteDocument", redirect: "/company/documents" },
  documentAlertsRun: { method: "POST", path: "/documents/expiry-alerts/run", label: "sendAlertsNow" },
} satisfies Record<string, ActionSpec>;

// ---------- Settings & users ----------
export const settingsForms = {
  userCreate: {
    method: "POST",
    path: "/users",
    redirect: "/settings/users",
    submit: "create",
    fields: [
      { name: "type", type: "const", value: "STAFF" },
      { name: "fullName", type: "text", required: true },
      { name: "email", type: "email", required: true, ltr: true },
      { name: "phone", type: "tel", ltr: true },
      { name: "title", type: "text" },
      { name: "roleKey", type: "select", optionsFrom: "staffRoles", required: true },
      { name: "password", type: "password", required: true, ltr: true, help: "password" },
      { name: "locale", type: "select", options: ["EN", "AR"] },
      { name: "isSignatory", type: "checkbox", help: "isSignatory" },
    ],
  },
  userEdit: {
    method: "PATCH",
    path: "/users/:id",
    fields: [
      { name: "fullName", type: "text" },
      { name: "phone", type: "tel", ltr: true },
      { name: "title", type: "text" },
      { name: "roleKey", type: "select", optionsFrom: "staffRoles" },
      { name: "status", type: "select", options: ["ACTIVE", "SUSPENDED"], help: "suspend" },
      { name: "locale", type: "select", options: ["EN", "AR"] },
      { name: "isSignatory", type: "checkbox" },
      { name: "password", type: "password", ltr: true, help: "newPassword" },
    ],
  },
  settingWps: {
    method: "PUT",
    path: "/settings/hr.wps",
    fields: [
      { name: "employerMolId", type: "text", required: true, ltr: true, help: "employerMolId" },
      { name: "employerBankRoutingCode", type: "text", required: true, ltr: true, help: "routingCode" },
      { name: "defaultAgentRoutingCode", type: "text", required: true, ltr: true, help: "routingCode" },
      { name: "employerReference", type: "text", ltr: true },
    ],
  },
  settingJson: { method: "PUT", path: "/settings/:id", fields: [{ name: "$", type: "json", required: true, label: "value" }] },
} satisfies Record<string, FormSpec>;
