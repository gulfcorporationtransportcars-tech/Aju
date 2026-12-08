export interface Variant {
  id: string;
  sku: string;
  barcode: string | null;
  sizeMl: number | null;
  packType: string;
  isActive: boolean;
  reorderLevel: number;
  reorderQty: number;
  weightGrams: number | null;
  hsCode: string | null;
  costAed?: string;
  wholesaleAAed: string;
  wholesaleBAed: string;
  wholesaleCAed: string;
  exportPriceUsd: string;
  retailPriceAed: string;
  compareAtPriceAed: string | null;
  minSellingPriceAed: string;
}
export interface Product {
  id: string;
  brandId: string;
  kind: string;
  nameEn: string;
  nameAr: string | null;
  gender: string | null;
  concentration: string | null;
  fragranceFamilyId: string | null;
  launchYear: number | null;
  perfumer: string | null;
  isActive: boolean;
  isPublishedOnline: boolean;
  isPublishedB2b: boolean;
  descriptionEn: string | null;
  descriptionAr: string | null;
  brand: { id: string; name: string; category: string };
  fragranceFamily: { nameEn: string } | null;
  variants: Variant[];
}
