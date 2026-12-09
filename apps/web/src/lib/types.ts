/** Shapes returned by the LUXORA API for the web shop and the portals. */

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Img {
  url: string;
  altEn: string | null;
  altAr: string | null;
}

export interface Named {
  id: string;
  nameEn: string;
  nameAr: string | null;
}

// ---------- Shop ----------
export interface Brand {
  name: string;
  slug: string;
  category: "DESIGNER" | "NICHE";
  logoUrl: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  productCount?: number;
}

export interface ProductCard {
  slug: string;
  nameEn: string;
  nameAr: string | null;
  gender: "MEN" | "WOMEN" | "UNISEX" | null;
  concentration: string | null;
  brand: { name: string; slug: string };
  image: Img | null;
  fromPriceAed: string | null;
  compareAtPriceAed: string | null;
  sizes: number[];
  inStock: boolean;
}

export interface ShopVariant {
  id: string;
  sku: string;
  barcode: string | null;
  sizeMl: number | null;
  packType: string;
  retailPriceAed: string;
  compareAtPriceAed: string | null;
  inStock: boolean;
  lowStock: boolean;
}

export interface ProductDetail {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string | null;
  kind: string;
  gender: ProductCard["gender"];
  concentration: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  launchYear: number | null;
  perfumer: string | null;
  seoTitleEn: string | null;
  seoTitleAr: string | null;
  seoDescriptionEn: string | null;
  seoDescriptionAr: string | null;
  updatedAt: string;
  brand: { name: string; slug: string; category: string };
  fragranceFamily: Named | null;
  images: Img[];
  notes: { top: Named[]; heart: Named[]; base: Named[] };
  variants: ShopVariant[];
  reviews: { count: number; average: number | null; items: { rating: number; title: string | null; body: string | null; createdAt: string; name: string }[] };
  related: ProductCard[];
}

export interface Filters {
  brands: Brand[];
  genders: string[];
  concentrations: string[];
  families: Named[];
  price: { min: number; max: number };
}

export interface CartLine {
  variantId: string;
  quantity: number;
  available: number;
  problem: "UNAVAILABLE" | "OUT_OF_STOCK" | "NOT_ENOUGH" | null;
  sku: string;
  sizeMl: number | null;
  packType: string;
  unitPriceAed: string;
  lineTotalAed: string;
  product: { slug: string; nameEn: string; nameAr: string | null; brand: string; image: Img | null };
}

export interface Cart {
  id: string | null;
  lines: CartLine[];
  itemCount: number;
  coupon: { code: string; valid: boolean; reason?: string; discountAed: string } | null;
  totals: { itemsAed: string; discountAed: string; shippingAed: string; totalAed: string; vatIncludedAed: string };
  canCheckout: boolean;
}

export interface ShopperOrder {
  number: string;
  status: string;
  paymentStatus: string;
  orderDate: string;
  subtotal: string;
  discount: string;
  shippingFee: string;
  vatAmount: string;
  total: string;
  isCashOnDelivery: boolean;
  giftWrap: boolean;
  giftMessage: string | null;
  shippingAddress: { name?: string; phone?: string; line1?: string; line2?: string; area?: string; city?: string; emirate?: string } | null;
  coupon: { code: string } | null;
  lines: { quantity: number; unitPrice: string; discountPct: string; vatRate: string; lineTotal: string; variant: { id: string; sku: string; sizeMl: number | null; packType: string; product: { slug: string; nameEn: string; nameAr: string | null; brand: { name: string } } } }[];
  onlinePayments?: { status: string }[];
}

export interface WishItem {
  id: string;
  sizeMl: number | null;
  retailPriceAed: string;
  onSale: boolean;
  inStock: boolean;
  product: { slug: string; nameEn: string; nameAr: string | null; brand: { name: string }; images: { url: string }[] };
}

// ---------- B2B portal ----------
export interface TradeItem {
  variantId: string;
  sku: string;
  barcode: string | null;
  sizeMl: number | null;
  packType: string;
  brand: string;
  nameEn: string;
  nameAr: string | null;
  image: string | null;
  yourPriceAed: string;
  vatRate: string;
  rrpAed: string | null;
  priceBreaks: { minQty: number; price: string }[];
  available: number;
  availableMore: boolean;
}

export interface B2bAccount {
  code: string;
  companyName: string;
  status: string;
  trn: string | null;
  priceTier: string;
  hasOwnPriceList: boolean;
  paymentTermsDays: number;
  creditLimitAed: string;
  availableCreditAed: string | null;
  outstandingAed: string;
  overdueInvoices: number;
  vatRate: number;
}

export interface ResolvedLine {
  row: number;
  code: string;
  quantity: number;
  error?: "UNKNOWN_CODE" | "BAD_QUANTITY";
  shortBy?: number;
  item?: TradeItem;
}

export interface B2bCart {
  lines: { variantId: string; quantity: number; item: TradeItem | null; problem: "UNAVAILABLE" | "NOT_ENOUGH" | null; lineTotalAed: string }[];
  totals: { subtotalAed: string; vatAed: string; totalAed: string };
  credit: { limitAed: string; availableAed: string; termsDays: number } | null;
  canOrder: boolean;
}

export interface B2bOrder {
  id: string;
  number: string;
  status: string;
  orderDate: string;
  requiredBy: string | null;
  subtotal: string;
  vatAmount: string;
  total: string;
  shippingFee: string;
  notes: string | null;
  invoices: { id: string; number: string; status: string }[];
  _count?: { lines: number };
  lines?: { id: string; quantity: number; deliveredQty: number; unitPrice: string; discountPct: string; vatRate: string; lineTotal: string; variant: { sku: string; barcode: string | null; sizeMl: number | null; packType: string; product: { nameEn: string; nameAr: string | null; brand: { name: string } } } }[];
  deliveryNotes?: { number: string; deliveredOn: string }[];
}

export interface B2bInvoice {
  id: string;
  number: string;
  type: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  total: string;
  totalAed: string;
  amountPaid: string;
  balance: string;
  isOverdue?: boolean;
  salesOrder: { id: string; number: string } | null;
}

export interface B2bInvoiceDetail extends B2bInvoice {
  subtotal: string;
  vatAmount: string;
  vatAmountAed: string;
  customerTrn: string | null;
  billToSnapshot: { companyName?: string; address?: string; city?: string; emirate?: string; trn?: string } | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
  title: { en: string; ar: string };
  seller: { legalName?: string; legalNameAr?: string; businessAddress?: string; trn?: string | null; phone?: string } | null;
  lines: { description: string; quantity: string; unitPrice: string; discountPct: string; vatRate: string; vatAmount: string; lineTotal: string }[];
}

export interface Statement {
  customer: { code: string; companyName: string; trn: string | null };
  lines: { date: string; type: "INVOICE" | "CREDIT_NOTE" | "PAYMENT"; number: string; debit: string; credit: string; dueDate: string | null; balance: string }[];
  closingBalanceAed: string;
}

// ---------- Ad client portal ----------
export interface Kpis {
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  spendAed: string;
  revenueAed: string;
  ctrPct: string;
  cpcAed: string;
  cpmAed: string;
  cplAed: string;
  conversionRatePct: string;
  roas: string;
}

export interface ClientCampaign {
  id: string;
  code: string;
  name: string;
  objective: string;
  status: string;
  startDate: string;
  endDate: string;
  budgetAed: string;
  spentAed: string;
  performance?: Kpis;
}

export interface Budget {
  id: string;
  name: string;
  isActive?: boolean;
  toppedUpAed: string;
  spentAed: string;
  balanceAed: string;
  isLow: boolean;
  isApproved: boolean;
  topUps?: { amountAed: string; createdAt: string }[];
  spends?: { date: string; channel: string; amountAed: string; campaign: { code: string; name: string } | null }[];
}
