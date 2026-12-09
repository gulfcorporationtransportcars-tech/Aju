import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { api, ApiError, publicApi } from "./api";
import { CART_COOKIE } from "./session";
import type { Cart } from "./types";
import type { CompanyProfile } from "@/components/store/Footer";

const EMPTY: Cart = { id: null, lines: [], itemCount: 0, coupon: null, totals: { itemsAed: "0.00", discountAed: "0.00", shippingAed: "0.00", totalAed: "0.00", vatIncludedAed: "0.00" }, canCheckout: false };

/** This browser's bag (empty if it has none yet). Once per request. */
export const getCart = cache(async (): Promise<Cart> => {
  if (!(await cookies()).get(CART_COOKIE)?.value) return EMPTY;
  try {
    return await api<Cart>("/store/cart", { cart: true, token: "" });
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) return EMPTY;
    throw e;
  }
});

export const getCompany = cache(async (): Promise<CompanyProfile | null> => {
  try {
    return await publicApi<CompanyProfile>("/settings/public/company.profile");
  } catch {
    return null;
  }
});
