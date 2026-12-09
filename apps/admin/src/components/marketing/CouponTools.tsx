"use client";

import { useTranslations } from "next-intl";
import { startTransition, useActionState } from "react";
import type { Option } from "@/lib/forms/types";
import { type CheckState, checkCoupon, type CouponState, generateCoupons } from "@/lib/marketing-actions";

const inputCls = "w-full rounded-md border border-line bg-paper px-3 py-2 text-sm";

/** Make coupon codes for one promotion; the new codes are shown so they can be copied. */
export function CouponMaker({ promotionId, influencers }: { promotionId: string; influencers: Option[] }) {
  const t = useTranslations("coupons");
  const tu = useTranslations("ui");
  const [state, action, pending] = useActionState<CouponState, FormData>(generateCoupons, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="promotionId" value={promotionId} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("oneCode")}</span>
          <input name="code" dir="ltr" placeholder="EID20" className={`${inputCls} uppercase`} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("orPrefix")}</span>
          <input name="prefix" dir="ltr" placeholder="DSD" className={`${inputCls} uppercase`} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("count")}</span>
          <input name="count" type="number" min={1} max={500} defaultValue={1} className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("maxUses")}</span>
          <input name="maxUses" type="number" min={1} className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("influencer")}</span>
          <select name="influencerId" className={inputCls} defaultValue="">
            <option value="">—</option>
            {influencers.map((i) => (
              <option key={i.value} value={i.value}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button disabled={pending} className="rounded-md border border-line bg-paper px-4 py-2 text-sm hover:border-gold-deep disabled:opacity-60">
        {t("make")}
      </button>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error === "error" ? tu("error") : state.error}</p>}
      {state.codes && (
        <div role="status" className="rounded-md bg-good-bg p-3 text-sm">
          <p className="font-medium text-good">{t("made", { count: state.codes.length })}</p>
          <p dir="ltr" className="mt-1 select-all break-words font-mono text-xs">
            {state.codes.join(", ")}
          </p>
        </div>
      )}
    </form>
  );
}

/** Check a code against an order, exactly as checkout will. */
export function CouponChecker() {
  const t = useTranslations("coupons");
  const tu = useTranslations("ui");
  const [state, action, pending] = useActionState<CheckState, FormData>(checkCoupon, {});
  const r = state.result;
  return (
    <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); startTransition(() => action(data)); }} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("code")}</span>
          <input name="code" required dir="ltr" className={`${inputCls} uppercase`} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("orderAed")}</span>
          <input name="orderAed" required inputMode="decimal" className={inputCls} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium">{t("customer")}</span>
          <select name="audience" className={inputCls} defaultValue="RETAIL">
            <option value="RETAIL">{t("retail")}</option>
            <option value="B2B">{t("trade")}</option>
          </select>
        </label>
      </div>
      <button disabled={pending} className="rounded-md border border-line bg-paper px-4 py-2 text-sm hover:border-gold-deep disabled:opacity-60">
        {t("check")}
      </button>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error === "checkInput" ? t("checkInput") : state.error === "error" ? tu("error") : state.error}</p>}
      {r && (
        <p role="status" className={`rounded-md p-3 text-sm ${r.valid ? "bg-good-bg text-good" : "bg-danger-bg text-danger"}`}>
          {r.valid ? t("valid", { name: r.promotion?.name ?? "", discount: r.discountAed, total: r.orderAfterDiscountAed ?? "" }) : `✗ ${r.reason}`}
          {r.valid && r.freeShipping ? ` · ${t("freeShipping")}` : ""}
        </p>
      )}
    </form>
  );
}
