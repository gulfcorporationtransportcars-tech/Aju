export interface CustomerLabel {
  id: string;
  code: string;
  companyName: string;
  trn: string | null;
}
export interface DocLine {
  id: string;
  variantId: string;
  quantity: number;
  deliveredQty?: number;
  unitPrice: string;
  discountPct: string;
  vatRate: string;
  lineTotal: string;
  belowMinPrice: boolean;
  description?: string;
  variant: { sku: string; sizeMl: number | null; packType: string; product: { nameEn: string; brand: { name: string } } };
}
export const lineLabel = (l: DocLine) => `${l.variant.product.brand.name} ${l.variant.product.nameEn}${l.variant.sizeMl ? ` ${l.variant.sizeMl}ml` : ""}`;
