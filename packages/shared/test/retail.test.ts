import { describe, expect, it } from "vitest";
import { allocate, calcRetailOrder, d, netOfVat, sum, vatPerLine } from "../src";

describe("online shop totals (VAT included in shelf prices)", () => {
  it("takes the 5% VAT out of the shelf price and charges delivery under AED 300", () => {
    const t = calcRetailOrder([{ variantId: "a", quantity: 1, unitPriceInclAed: "250" }]);
    expect(t.itemsInclAed.toFixed(2)).toBe("250.00");
    expect(t.shippingInclAed.toFixed(2)).toBe("20.00");
    expect(t.totalAed.toFixed(2)).toBe("270.00");
    expect(t.subtotalNetAed.toFixed(2)).toBe("238.10");
    expect(t.shippingNetAed.toFixed(2)).toBe("19.05");
    expect(t.netAed.plus(t.vatAed).toFixed(2)).toBe("270.00");
    expect(t.vatAed.toFixed(2)).toBe("12.85");
  });

  it("delivers free from AED 300 after the discount", () => {
    expect(calcRetailOrder([{ variantId: "a", quantity: 2, unitPriceInclAed: "150" }]).shippingInclAed.toFixed(2)).toBe("0.00");
    // 320 − 40 = 280: under the threshold again
    expect(calcRetailOrder([{ variantId: "a", quantity: 2, unitPriceInclAed: "160" }], { discountInclAed: "40" }).shippingInclAed.toFixed(2)).toBe("20.00");
    expect(calcRetailOrder([{ variantId: "a", quantity: 1, unitPriceInclAed: "100" }], { freeShipping: true }).shippingInclAed.toFixed(2)).toBe("0.00");
  });

  it("spreads a coupon over the lines so the line nets add up to the order", () => {
    const t = calcRetailOrder(
      [
        { variantId: "a", quantity: 1, unitPriceInclAed: "1350" },
        { variantId: "b", quantity: 3, unitPriceInclAed: "99.99" },
      ],
      { discountInclAed: "164.997" },
    );
    expect(t.discountInclAed.toFixed(2)).toBe("165.00");
    expect(t.totalAed.toFixed(2)).toBe("1484.97");
    const lineNets = sum(t.lines.map((l) => l.lineNetAed));
    expect(lineNets.plus(t.shippingNetAed).toFixed(2)).toBe(t.netAed.toFixed(2));
    expect(t.lines[0].discountPct.toFixed(2)).toBe("10.00");
    // VAT is within a fils of 5/105 of the total
    expect(t.vatAed.minus(t.totalAed.times(5).dividedBy(105)).abs().lessThanOrEqualTo("0.015")).toBe(true);
  });

  it("never discounts more than the goods", () => {
    const t = calcRetailOrder([{ variantId: "a", quantity: 1, unitPriceInclAed: "50" }], { discountInclAed: "80" });
    expect(t.discountInclAed.toFixed(2)).toBe("50.00");
    expect(t.totalAed.toFixed(2)).toBe("20.00");
  });

  it("allocates with the last share taking the rounding", () => {
    expect(allocate("10.00", [1, 1, 1]).map((x) => x.toFixed(2))).toEqual(["3.33", "3.33", "3.34"]);
    expect(netOfVat("105").toFixed(2)).toBe("100.00");
  });

  it("gives invoice lines VAT that adds up to the document VAT", () => {
    const vats = vatPerLine(["238.10", "19.05"], "12.85");
    expect(sum(vats).toFixed(2)).toBe("12.85");
    expect(vats.map((v) => v.toFixed(2))).toEqual(["11.90", "0.95"]);
    expect(d(vatPerLine([], 0).length).toNumber()).toBe(0);
  });
});
