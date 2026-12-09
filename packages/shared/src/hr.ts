import { d, Num, round2, Decimal } from "./money";

/** Calendar days in [start, end], both included. Dates are compared as UTC dates. */
export function leaveDays(start: Date, end: Date): number {
  const a = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
  const b = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  if (b < a) return 0;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** Days of a leave that fall inside a month ("2026-11"). */
export function leaveDaysInMonth(start: Date, end: Date, period: string): number {
  const [y, m] = period.split("-").map(Number);
  const monthStart = new Date(Date.UTC(y, m - 1, 1));
  const monthEnd = new Date(Date.UTC(y, m, 0));
  const s = start > monthStart ? start : monthStart;
  const e = end < monthEnd ? end : monthEnd;
  return leaveDays(s, e);
}

export interface PayslipInput {
  basicAed: Num;
  allowancesAed: Num;
  commissionAed?: Num;
  unpaidLeaveDays?: number;
  otherDeductionsAed?: Num;
}

/**
 * Monthly payslip. Unpaid leave is deducted at a daily rate of (basic + allowances) ÷ 30,
 * the usual UAE practice. Net pay can't go below zero.
 */
export function calcPayslip(p: PayslipInput) {
  const basic = d(p.basicAed);
  const allowances = d(p.allowancesAed);
  const commission = d(p.commissionAed ?? 0);
  const daily = basic.plus(allowances).dividedBy(30);
  const leaveDeduction = round2(daily.times(p.unpaidLeaveDays ?? 0));
  const deductions = leaveDeduction.plus(d(p.otherDeductionsAed ?? 0));
  const gross = basic.plus(allowances).plus(commission);
  const net = Decimal.max(d(0), round2(gross.minus(deductions)));
  return { basic, allowances, commission, deductions: round2(deductions), gross: round2(gross), net };
}

export interface WpsEmployeeLine {
  molPersonalId: string; // 14-digit labour card / personal ID
  agentRoutingCode: string; // employee's bank routing code (9 digits)
  iban: string;
  payStart: string; // YYYY-MM-DD
  payEnd: string;
  daysInPeriod: number;
  fixedAed: Num;
  variableAed: Num;
  leaveDays: number;
}

export interface WpsHeader {
  employerMolId: string; // 13-digit establishment ID
  employerBankRoutingCode: string;
  fileCreatedAt: Date;
  salaryMonth: string; // "2026-11"
  employerReference?: string;
}

/**
 * UAE Wage Protection System salary information file (SIF): one EDR line per employee
 * and a closing SCR line. Field order follows the common Central Bank layout; confirm
 * the exact format with LUXORA's bank or exchange house before the first upload.
 */
export function buildWpsSif(header: WpsHeader, lines: WpsEmployeeLine[]): string {
  const amt = (v: Num) => round2(v).toFixed(2);
  const edr = lines.map((l) =>
    ["EDR", l.molPersonalId, l.agentRoutingCode, l.iban.replace(/\s/g, ""), l.payStart, l.payEnd, l.daysInPeriod, amt(l.fixedAed), amt(l.variableAed), l.leaveDays].join(","),
  );
  const total = lines.reduce((acc, l) => acc.plus(l.fixedAed).plus(l.variableAed), d(0));
  const [y, m] = header.salaryMonth.split("-");
  const dt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(header.fileCreatedAt);
  const part = (t: string) => dt.find((p) => p.type === t)?.value ?? "";
  const scr = [
    "SCR",
    header.employerMolId,
    header.employerBankRoutingCode,
    `${part("year")}-${part("month")}-${part("day")}`,
    `${part("hour")}${part("minute")}`,
    `${m}${y}`,
    lines.length,
    amt(total),
    "AED",
    header.employerReference ?? "",
  ].join(",");
  return [...edr, scr].join("\n") + "\n";
}
