import { describe, expect, it } from "vitest";
import { buildUtmUrl, monthRange, parseCsv, promotionDiscount, renderTemplate, slotBookingPrice, shortCode } from "../src/marketing";
import { buildWpsSif, calcPayslip, leaveDays, leaveDaysInMonth } from "../src/hr";

describe("marketing helpers", () => {
  it("fills message templates", () => {
    expect(renderTemplate("Hi {{customerName}}, use {{ couponCode }} {{missing}}!", { customerName: "Noor Salon", couponCode: "EID20" })).toBe("Hi Noor Salon, use EID20 !");
  });

  it("works out promotion discounts", () => {
    expect(promotionDiscount({ type: "PERCENT_OFF", value: 20 }, 1250).discount.toFixed(2)).toBe("250.00");
    expect(promotionDiscount({ type: "AMOUNT_OFF", value: 55 }, 40).discount.toFixed(2)).toBe("40.00"); // never more than the order
    const r = promotionDiscount({ type: "PERCENT_OFF", value: 10, minOrderAed: 500 }, 499.99);
    expect(r.eligible).toBe(false);
    expect(promotionDiscount({ type: "FREE_SHIPPING" }, 900).discount.toFixed(2)).toBe("0.00");
  });

  it("normalises ad-platform CSV headers like \"Amount spent (AED)\"", () => {
    const rows = parseCsv("Date,Amount spent (AED),Link-clicks\n2026-11-28,120.50,40\n");
    expect(rows[0]).toEqual({ date: "2026-11-28", amount_spent_aed: "120.50", link_clicks: "40" });
  });

  it("reads CSV exports with quotes and Windows line ends", () => {
    const rows = parseCsv('Date,Channel,Impressions,Spend\r\n2026-11-28,INSTAGRAM,"12,500",350.50\r\n\r\n2026-11-29,TIKTOK,9000,"210"\r\n');
    expect(rows).toEqual([
      { date: "2026-11-28", channel: "INSTAGRAM", impressions: "12,500", spend: "350.50" },
      { date: "2026-11-29", channel: "TIKTOK", impressions: "9000", spend: "210" },
    ]);
  });

  it("builds UTM links", () => {
    expect(buildUtmUrl("https://luxora.ae/b2b?ref=x", { source: "instagram", medium: "paid_social", campaign: "national-day-2026", content: "reel-1" })).toBe(
      "https://luxora.ae/b2b?ref=x&utm_source=instagram&utm_medium=paid_social&utm_campaign=national-day-2026&utm_content=reel-1",
    );
  });

  it("prices ad-slot bookings", () => {
    const s = new Date("2026-12-01T00:00:00Z");
    expect(slotBookingPrice("PER_WEEK", 2500, s, new Date("2026-12-15T00:00:00Z")).toFixed(2)).toBe("5000.00"); // 14 days = 2 weeks
    expect(slotBookingPrice("PER_WEEK", 2500, s, new Date("2026-12-16T00:00:00Z")).toFixed(2)).toBe("7500.00"); // 15 days = 3 started weeks
    expect(slotBookingPrice("PER_DAY", 100, s, new Date("2026-12-03T12:00:00Z")).toFixed(2)).toBe("300.00");
    expect(slotBookingPrice("PER_SEND", 750, s, s, { sends: 2 }).toFixed(2)).toBe("1500.00");
    expect(slotBookingPrice("PER_1000_IMPRESSIONS", 35, s, s, { impressions: 40000 }).toFixed(2)).toBe("1400.00");
  });

  it("makes short codes and month ranges in UAE time", () => {
    expect(shortCode(7)).toMatch(/^[2-9a-zA-Z]{7}$/);
    const { from, to } = monthRange("2026-11");
    expect(from.toISOString()).toBe("2026-10-31T20:00:00.000Z");
    expect(to.toISOString()).toBe("2026-11-30T19:59:59.999Z");
  });
});

describe("HR helpers", () => {
  it("counts leave days", () => {
    expect(leaveDays(new Date("2026-11-27"), new Date("2026-12-02"))).toBe(6);
    expect(leaveDaysInMonth(new Date("2026-11-27"), new Date("2026-12-02"), "2026-11")).toBe(4);
    expect(leaveDaysInMonth(new Date("2026-11-27"), new Date("2026-12-02"), "2026-12")).toBe(2);
    expect(leaveDaysInMonth(new Date("2026-10-01"), new Date("2026-10-05"), "2026-11")).toBe(0);
  });

  it("calculates a payslip with unpaid leave", () => {
    const p = calcPayslip({ basicAed: 6000, allowancesAed: 3000, commissionAed: 276, unpaidLeaveDays: 2 });
    expect(p.deductions.toFixed(2)).toBe("600.00"); // 9,000 ÷ 30 × 2
    expect(p.net.toFixed(2)).toBe("8676.00");
  });

  it("builds a WPS salary file", () => {
    const sif = buildWpsSif(
      { employerMolId: "1234567890123", employerBankRoutingCode: "803320101", fileCreatedAt: new Date("2026-12-01T06:30:00Z"), salaryMonth: "2026-11", employerReference: "LUXORA" },
      [{ molPersonalId: "10012345678901", agentRoutingCode: "803320101", iban: "AE07 0331 2345 6789 0123 456", payStart: "2026-11-01", payEnd: "2026-11-30", daysInPeriod: 30, fixedAed: 9000, variableAed: 276, leaveDays: 0 }],
    );
    expect(sif).toBe(
      "EDR,10012345678901,803320101,AE070331234567890123456,2026-11-01,2026-11-30,30,9000.00,276.00,0\n" +
        "SCR,1234567890123,803320101,2026-12-01,1030,112026,1,9276.00,AED,LUXORA\n",
    );
  });
});
