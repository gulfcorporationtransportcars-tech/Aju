import type { ActionSpec, Field, FormSpec } from "../types";

// ---------- Catalogue ----------
const brandFields: Field[] = [
  { name: "name", type: "text", required: true },
  { name: "category", type: "select", required: true, options: ["DESIGNER", "NICHE"] },
  { name: "originCountryCode", type: "text", ltr: true, placeholder: "FR", help: "countryCode" },
  { name: "website", type: "url", ltr: true },
  { name: "logoUrl", type: "url", ltr: true },
  { name: "isActive", type: "checkbox" },
  { name: "adLogoPermission", type: "checkbox", help: "adLogoPermission" },
  { name: "adPermissionNote", type: "text" },
  { name: "descriptionEn", type: "textarea" },
  { name: "descriptionAr", type: "textarea" },
];

export const PRICE_FIELDS: Field[] = [
  { name: "costAed", type: "money" },
  { name: "wholesaleAAed", type: "money" },
  { name: "wholesaleBAed", type: "money" },
  { name: "wholesaleCAed", type: "money" },
  { name: "exportPriceUsd", type: "money", label: "exportPriceUsd" },
  { name: "retailPriceAed", type: "money" },
  { name: "compareAtPriceAed", type: "money" },
  { name: "minSellingPriceAed", type: "money", help: "minSellingPrice" },
];

const variantFields: Field[] = [
  { name: "sku", type: "text", required: true, ltr: true },
  { name: "barcode", type: "text", ltr: true },
  { name: "sizeMl", type: "number" },
  { name: "packType", type: "select", options: ["RETAIL_BOX", "TESTER", "MINIATURE", "SAMPLE", "UNBOXED", "GIFT_SET"] },
  { name: "weightGrams", type: "number" },
  { name: "hsCode", type: "text", ltr: true, placeholder: "3303.00.10" },
  { name: "reorderLevel", type: "number" },
  { name: "reorderQty", type: "number" },
  { name: "isActive", type: "checkbox" },
  ...PRICE_FIELDS,
];

const productFields: Field[] = [
  { name: "brandId", type: "select", optionsFrom: "brands", required: true },
  { name: "kind", type: "select", options: ["FRAGRANCE", "COSMETIC", "SKINCARE", "SOAP", "ACCESSORY", "GIFT_SET", "WATCH", "JEWELLERY"] },
  { name: "nameEn", type: "text", required: true },
  { name: "nameAr", type: "text" },
  { name: "concentration", type: "select", options: ["PARFUM", "EXTRAIT", "EDP", "EDT", "EDC", "BODY_MIST", "OIL", "OTHER"] },
  { name: "gender", type: "select", options: ["MEN", "WOMEN", "UNISEX"] },
  { name: "fragranceFamilyId", type: "select", optionsFrom: "families" },
  { name: "launchYear", type: "number", min: 1700, max: 2100 },
  { name: "perfumer", type: "text" },
  { name: "isActive", type: "checkbox" },
  { name: "isPublishedOnline", type: "checkbox" },
  { name: "isPublishedB2b", type: "checkbox" },
  { name: "descriptionEn", type: "textarea" },
  { name: "descriptionAr", type: "textarea" },
];

export const catalogueForms = {
  brandCreate: { method: "POST", path: "/catalogue/brands", fields: brandFields, submit: "create" },
  brandEdit: { method: "PATCH", path: "/catalogue/brands/:id", fields: brandFields },
  productCreate: {
    method: "POST",
    path: "/catalogue/products",
    redirect: "/catalogue/:rid",
    submit: "create",
    fields: [
      ...productFields,
      {
        name: "variants",
        type: "lines",
        required: true,
        fields: [
          { name: "sku", type: "text", required: true, ltr: true },
          { name: "sizeMl", type: "number" },
          { name: "packType", type: "select", options: ["RETAIL_BOX", "TESTER", "MINIATURE", "SAMPLE", "UNBOXED", "GIFT_SET"] },
          { name: "barcode", type: "text", ltr: true },
          { name: "reorderLevel", type: "number" },
          { name: "wholesaleAAed", type: "money" },
          { name: "wholesaleBAed", type: "money" },
          { name: "wholesaleCAed", type: "money" },
          { name: "retailPriceAed", type: "money" },
          { name: "minSellingPriceAed", type: "money" },
        ],
      },
    ],
  },
  productEdit: { method: "PATCH", path: "/catalogue/products/:id", fields: productFields },
  variantAdd: { method: "POST", path: "/catalogue/products/:id/variants", fields: variantFields, submit: "addVariant" },
  variantEdit: { method: "PATCH", path: "/catalogue/variants/:id", fields: variantFields },
  familyCreate: { method: "POST", path: "/catalogue/families", fields: [{ name: "nameEn", type: "text", required: true }, { name: "nameAr", type: "text" }], submit: "create" },
  priceListCreate: {
    method: "POST",
    path: "/catalogue/price-lists",
    redirect: "/catalogue/price-lists/:rid",
    submit: "create",
    fields: [
      { name: "name", type: "text", required: true },
      { name: "tier", type: "select", required: true, options: ["A", "B", "C", "EXPORT", "RETAIL", "CUSTOM"] },
      { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
      { name: "validFrom", type: "date" },
      { name: "validTo", type: "date" },
    ],
  },
  priceListItems: {
    method: "POST",
    path: "/catalogue/price-lists/:id/items",
    submit: "sendForApproval",
    fields: [{ name: "items", type: "lines", required: true, fields: [{ name: "variantId", type: "select", optionsFrom: "variants", required: true }, { name: "price", type: "money", required: true }, { name: "minQty", type: "number" }] }],
  },
} satisfies Record<string, FormSpec>;

// ---------- Inventory ----------
export const inventoryForms = {
  warehouseCreate: {
    method: "POST",
    path: "/inventory/warehouses",
    submit: "create",
    fields: [
      { name: "code", type: "text", required: true, ltr: true },
      { name: "name", type: "text", required: true },
      { name: "type", type: "select", options: ["OWN", "THIRD_PARTY", "IN_TRANSIT", "SHOWROOM"] },
      { name: "emirate", type: "select", options: ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] },
      { name: "address", type: "text", wide: true },
    ],
  },
  openingStock: {
    method: "POST",
    path: "/inventory/opening-stock",
    redirect: "/inventory",
    submit: "postOpeningStock",
    fields: [
      {
        name: "lines",
        type: "lines",
        required: true,
        minRows: 3,
        fields: [
          { name: "variantId", type: "select", optionsFrom: "variants", required: true },
          { name: "warehouseId", type: "select", optionsFrom: "warehouses", required: true },
          { name: "batchNo", type: "text", required: true, ltr: true },
          { name: "quantity", type: "number", required: true },
          { name: "unitCostAed", type: "money", required: true },
          { name: "expiresOn", type: "date" },
        ],
      },
    ],
  },
  stockAdjust: {
    method: "POST",
    path: "/inventory/adjustments",
    submit: "requestAdjustment",
    fields: [
      { name: "variantId", type: "hidden" },
      { name: "batchId", type: "select", optionsFrom: "batches", required: true },
      { name: "warehouseId", type: "select", optionsFrom: "warehouses", required: true },
      { name: "type", type: "select", required: true, options: ["ADJUSTMENT_PLUS", "ADJUSTMENT_MINUS", "DAMAGE", "SAMPLE", "TESTER_USE"] },
      { name: "quantity", type: "number", required: true, min: 1 },
      { name: "reason", type: "text", required: true, wide: true },
    ],
  },
  stockTransfer: {
    method: "POST",
    path: "/inventory/transfers",
    submit: "transfer",
    fields: [
      { name: "variantId", type: "hidden" },
      { name: "batchId", type: "select", optionsFrom: "batches", required: true },
      { name: "fromWarehouseId", type: "select", optionsFrom: "warehouses", required: true },
      { name: "toWarehouseId", type: "select", optionsFrom: "warehouses", required: true },
      { name: "quantity", type: "number", required: true, min: 1 },
      { name: "reason", type: "text" },
    ],
  },
  stockTakeStart: { method: "POST", path: "/inventory/stock-takes", redirect: "/inventory/stock-takes/:rid", submit: "startCount", fields: [{ name: "warehouseId", type: "select", optionsFrom: "warehouses", required: true }, { name: "notes", type: "text" }] },
  stockTakeCounts: { method: "PATCH", path: "/inventory/stock-takes/:id/counts", submit: "saveCounts", fields: [{ name: "lines", type: "lines", fields: [{ name: "lineId", type: "hidden" }, { name: "label", type: "display" }, { name: "countedQty", type: "number", min: 0 }] }] },
} satisfies Record<string, FormSpec>;

export const inventoryActions = {
  stockTakeSubmit: { method: "POST", path: "/inventory/stock-takes/:id/submit", label: "submitCount", tone: "primary", confirm: "submitCount" },
} satisfies Record<string, ActionSpec>;

// ---------- Purchasing ----------
const supplierFields: Field[] = [
  { name: "code", type: "text", required: true, ltr: true },
  { name: "name", type: "text", required: true },
  { name: "countryCode", type: "text", ltr: true, placeholder: "FR", help: "countryCode" },
  { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
  { name: "paymentTermsDays", type: "number", min: 0 },
  { name: "trn", type: "text", ltr: true },
  { name: "contactName", type: "text" },
  { name: "email", type: "email", ltr: true },
  { name: "phone", type: "tel", ltr: true },
  { name: "whatsapp", type: "tel", ltr: true },
  { name: "address", type: "text", wide: true },
  { name: "isActive", type: "checkbox" },
  { name: "notes", type: "textarea" },
];

export const purchasingForms = {
  supplierCreate: { method: "POST", path: "/purchasing/suppliers", fields: supplierFields, redirect: "/purchasing/suppliers", submit: "create" },
  supplierEdit: { method: "PATCH", path: "/purchasing/suppliers/:id", fields: supplierFields },
  poCreate: {
    method: "POST",
    path: "/purchasing/orders",
    redirect: "/purchasing/:rid",
    submit: "create",
    fields: [
      { name: "supplierId", type: "select", optionsFrom: "suppliers", required: true },
      { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
      { name: "exchangeRate", type: "decimal", help: "exchangeRate" },
      { name: "expectedOn", type: "date" },
      { name: "notes", type: "textarea" },
      { name: "lines", type: "lines", required: true, minRows: 3, fields: [{ name: "variantId", type: "select", optionsFrom: "variants", required: true }, { name: "quantity", type: "number", required: true }, { name: "unitPrice", type: "money", required: true }, { name: "vatRate", type: "percent" }] },
    ],
  },
  goodsReceipt: {
    method: "POST",
    path: "/purchasing/receipts",
    redirect: "/purchasing/:id",
    submit: "receiveGoods",
    fields: [
      { name: "purchaseOrderId", type: "hidden" },
      { name: "supplierId", type: "hidden" },
      { name: "warehouseId", type: "select", optionsFrom: "warehouses", required: true },
      { name: "receivedOn", type: "date" },
      { name: "exchangeRate", type: "decimal", help: "exchangeRateReceipt" },
      { name: "notes", type: "text" },
      {
        name: "lines",
        type: "lines",
        required: true,
        fields: [
          { name: "purchaseOrderLineId", type: "hidden" },
          { name: "variantId", type: "select", optionsFrom: "poVariants", required: true },
          { name: "batchNo", type: "text", required: true, ltr: true },
          { name: "expiresOn", type: "date" },
          { name: "quantity", type: "number", required: true },
          { name: "unitPrice", type: "money", required: true },
        ],
      },
      { name: "landedCosts", type: "lines", minRows: 1, fields: [{ name: "type", type: "select", options: ["FREIGHT", "CUSTOMS_DUTY", "CLEARING", "INSURANCE", "LOCAL_TRANSPORT", "OTHER"], required: true }, { name: "amountAed", type: "money", required: true }, { name: "method", type: "select", options: ["BY_VALUE", "BY_QUANTITY", "BY_WEIGHT"] }, { name: "reference", type: "text" }] },
    ],
  },
  billCreate: {
    method: "POST",
    path: "/purchasing/bills",
    redirect: "/purchasing/bills",
    submit: "create",
    fields: [
      { name: "supplierId", type: "select", optionsFrom: "suppliers", required: true },
      { name: "purchaseOrderId", type: "select", optionsFrom: "purchaseOrders" },
      { name: "supplierRef", type: "text", required: true, ltr: true },
      { name: "billDate", type: "date", required: true },
      { name: "dueDate", type: "date" },
      { name: "currencyCode", type: "text", ltr: true, placeholder: "AED" },
      { name: "exchangeRate", type: "decimal" },
      { name: "subtotal", type: "money", required: true },
      { name: "vatAmount", type: "money" },
      { name: "debitAccount", type: "select", optionsFrom: "billAccounts", help: "debitAccount" },
    ],
  },
} satisfies Record<string, FormSpec>;

export const purchasingActions = {
  poSubmit: { method: "POST", path: "/purchasing/orders/:id/submit", label: "submitForApproval", tone: "primary" },
  poSend: { method: "POST", path: "/purchasing/orders/:id/send", label: "markSent", tone: "primary" },
  poCancel: { method: "POST", path: "/purchasing/orders/:id/cancel", label: "cancel", tone: "danger", confirm: "cancelOrder" },
} satisfies Record<string, ActionSpec>;
