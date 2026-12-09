import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Prisma } from "@luxora/db";
import { buildWpsSif, calcPayslip, d, daysUntil, leaveDays, leaveDaysInMonth, PERMISSIONS, sum } from "@luxora/shared";
import type { Response } from "express";
import { z } from "zod";
import { AuthUser } from "../common/auth/auth-user";
import { CurrentUser, RequirePermissions } from "../common/auth/decorators";
import { Money, PageQuery, skipTake, toPage } from "../common/http/pagination";
import { zod } from "../common/http/zod.pipe";
import { PrismaService } from "../common/prisma/prisma.service";
import { AuditService } from "../core/audit/audit.service";
import { NotificationsService } from "../core/notifications/notifications.service";
import { NumberingService } from "../core/numbering/numbering.service";
import { ACC } from "../finance/ledger/accounts";
import { LedgerService } from "../finance/ledger/ledger.service";

const Period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the form 2026-11");

const EmployeeBody = z.object({
  userId: z.string().optional(),
  fullName: z.string().min(1),
  position: z.string().min(1),
  department: z.string().optional(),
  nationality: z.string().optional(),
  joinDate: z.coerce.date(),
  status: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]).default("ACTIVE"),
  basicSalaryAed: Money,
  allowancesAed: Money.default("0"),
  commissionPct: z.number().min(0).max(50).default(0),
  bankName: z.string().optional(),
  iban: z.string().regex(/^AE\d{21}$/, "A UAE IBAN is AE followed by 21 digits").optional(),
  molPersonalId: z.string().regex(/^\d{14}$/, "The MOHRE personal ID is 14 digits").optional(),
  emiratesIdNo: z.string().regex(/^784-?\d{4}-?\d{7}-?\d$/, "An Emirates ID looks like 784-1990-1234567-1").optional(),
  emiratesIdExpiry: z.coerce.date().optional(),
  visaExpiry: z.coerce.date().optional(),
  passportNo: z.string().optional(),
  passportExpiry: z.coerce.date().optional(),
});
type EmployeeBody = z.infer<typeof EmployeeBody>;

const LeaveBody = z.object({ employeeId: z.string().optional(), type: z.enum(["ANNUAL", "SICK", "UNPAID", "OTHER"]), startDate: z.coerce.date(), endDate: z.coerce.date(), reason: z.string().optional() }).refine((l) => l.endDate >= l.startDate, { message: "The end date is before the start date", path: ["endDate"] });
const PayrollBody = z.object({ period: Period, deductions: z.record(Money).default({}) }); // employeeId → other deductions (advances, fines)
const PayBody = z.object({ bankAccountId: z.string(), date: z.coerce.date().optional() });

/** Never sent to people without hr:read. */
const PRIVATE_FIELDS = ["basicSalaryAed", "allowancesAed", "commissionPct", "iban", "molPersonalId", "emiratesIdNo", "passportNo"] as const;

@Controller("hr")
export class HrController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numbering: NumberingService,
    private readonly ledger: LedgerService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------- Employees ----------
  @Get("employees")
  @RequirePermissions(PERMISSIONS.HR_READ)
  async employees(@Query(zod(PageQuery.extend({ status: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]).optional() }))) q: PageQuery & { status?: "ACTIVE" | "ON_LEAVE" | "TERMINATED" }) {
    const where: Prisma.EmployeeWhereInput = { status: q.status, ...(q.q ? { fullName: { contains: q.q, mode: "insensitive" } } : {}) };
    const [items, total] = await Promise.all([this.prisma.employee.findMany({ where, orderBy: { fullName: "asc" }, ...skipTake(q) }), this.prisma.employee.count({ where })]);
    return toPage(items.map((e) => ({ ...e, expiries: expiries(e) })), total, q);
  }

  @Get("employees/:id")
  @RequirePermissions(PERMISSIONS.HR_READ)
  async employee(@Param("id") id: string) {
    const e = await this.prisma.employee.findUnique({ where: { id }, include: { leaves: { orderBy: { startDate: "desc" } }, payslips: { orderBy: { period: "desc" } }, documents: true } });
    if (!e) throw new NotFoundException();
    return { ...e, expiries: expiries(e), annualLeaveTakenThisYear: annualLeaveTaken(e.leaves) };
  }

  @Post("employees")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  async createEmployee(@CurrentUser() me: AuthUser, @Body(zod(EmployeeBody)) body: EmployeeBody) {
    return this.prisma.$transaction(async (tx) => {
      const e = await tx.employee.create({ data: { ...body, employeeNo: await this.numbering.next("EMP", tx, body.joinDate) } });
      await this.audit.log({ userId: me.id, action: "CREATE", entityType: "Employee", entityId: e.id, after: redact(e) }, tx);
      return e;
    });
  }

  @Patch("employees/:id")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  async updateEmployee(@CurrentUser() me: AuthUser, @Param("id") id: string, @Body(zod(EmployeeBody.partial())) body: Partial<EmployeeBody>) {
    const before = await this.prisma.employee.findUniqueOrThrow({ where: { id } });
    const after = await this.prisma.employee.update({ where: { id }, data: body });
    // Salary changes are audited by field name only: amounts stay out of the audit log
    await this.audit.log({ userId: me.id, action: "UPDATE", entityType: "Employee", entityId: id, before: redact(before), after: { ...redact(after), changed: Object.keys(body) } });
    return after;
  }

  /** Visas, Emirates IDs and passports expiring within `days` (default 60). */
  @Get("expiries")
  @RequirePermissions(PERMISSIONS.HR_READ)
  async expiring(@Query(zod(z.object({ days: z.coerce.number().int().min(0).max(365).default(60) }))) q: { days: number }) {
    const list = await this.prisma.employee.findMany({ where: { status: { not: "TERMINATED" } } });
    return list.flatMap((e) => expiries(e).filter((x) => x.daysLeft <= q.days).map((x) => ({ employeeId: e.id, fullName: e.fullName, ...x }))).sort((a, b) => a.daysLeft - b.daysLeft);
  }

  // ---------- Leave ----------
  @Get("leave")
  @RequirePermissions(PERMISSIONS.HR_READ)
  leave(@Query(zod(z.object({ status: z.enum(["REQUESTED", "APPROVED", "REJECTED"]).optional() }))) q: { status?: "REQUESTED" | "APPROVED" | "REJECTED" }) {
    return this.prisma.leaveRequest.findMany({ where: { status: q.status }, include: { employee: { select: { fullName: true, employeeNo: true } } }, orderBy: { startDate: "desc" } });
  }

  /** Any staff member can ask for their own leave; HR can enter it for anyone. */
  @Post("leave")
  async requestLeave(@CurrentUser() me: AuthUser, @Body(zod(LeaveBody)) body: z.infer<typeof LeaveBody>) {
    if (me.type !== "STAFF") throw new ForbiddenException();
    const isHr = me.permissions.includes("*") || me.permissions.includes(PERMISSIONS.HR_MANAGE) || me.permissions.includes("hr:*");
    const own = await this.prisma.employee.findUnique({ where: { userId: me.id } });
    const employeeId = body.employeeId ?? own?.id;
    if (!employeeId) throw new BadRequestException("No HR record is linked to your login");
    if (employeeId !== own?.id && !isHr) throw new ForbiddenException("You can only request leave for yourself");
    const overlap = await this.prisma.leaveRequest.findFirst({ where: { employeeId, status: { not: "REJECTED" }, startDate: { lte: body.endDate }, endDate: { gte: body.startDate } } });
    if (overlap) throw new ConflictException("There is already leave booked on some of those days");
    const leave = await this.prisma.leaveRequest.create({ data: { employeeId, type: body.type, startDate: body.startDate, endDate: body.endDate, reason: body.reason } });
    return { ...leave, days: leaveDays(leave.startDate, leave.endDate) };
  }

  @Post("leave/:id/approve")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  @HttpCode(200)
  approveLeave(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.decideLeave(me, id, "APPROVED");
  }

  @Post("leave/:id/reject")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  @HttpCode(200)
  rejectLeave(@CurrentUser() me: AuthUser, @Param("id") id: string) {
    return this.decideLeave(me, id, "REJECTED");
  }

  private async decideLeave(me: AuthUser, id: string, status: "APPROVED" | "REJECTED") {
    const res = await this.prisma.leaveRequest.updateMany({ where: { id, status: "REQUESTED" }, data: { status } });
    if (res.count !== 1) throw new ConflictException("Only requested leave can be decided");
    const leave = await this.prisma.leaveRequest.findUniqueOrThrow({ where: { id }, include: { employee: true } });
    await this.audit.log({ userId: me.id, action: status, entityType: "LeaveRequest", entityId: id, after: leave });
    if (leave.employee.userId) await this.notifications.notify({ userId: leave.employee.userId, title: `Leave ${status.toLowerCase()}`, body: `${leave.startDate.toISOString().slice(0, 10)} to ${leave.endDate.toISOString().slice(0, 10)}`, link: "/hr/leave" });
    return leave;
  }

  // ---------- Payroll ----------
  /**
   * Create the month's payslips for every active employee: basic + allowances + sales
   * commission earned that month − unpaid leave − other deductions.
   * Posts Dr 6100 Salaries & commissions / Cr 2300 Salaries payable.
   */
  @Post("payroll/run")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  async runPayroll(@CurrentUser() me: AuthUser, @Body(zod(PayrollBody)) body: z.infer<typeof PayrollBody>) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.payslip.count({ where: { period: body.period } });
      if (existing) throw new ConflictException(`Payroll for ${body.period} has already been run`);
      const [y, m] = body.period.split("-").map(Number);
      const monthStart = new Date(Date.UTC(y, m - 1, 1));
      const monthEnd = new Date(Date.UTC(y, m, 0));
      const staff = await tx.employee.findMany({ where: { status: { not: "TERMINATED" }, joinDate: { lte: monthEnd } }, include: { leaves: { where: { status: "APPROVED", type: "UNPAID", startDate: { lte: monthEnd }, endDate: { gte: monthStart } } } } });
      if (staff.length === 0) throw new BadRequestException("No employees to pay");
      const unknown = Object.keys(body.deductions).filter((id) => !staff.some((e) => e.id === id));
      if (unknown.length) throw new BadRequestException("Deductions were given for people not on this payroll");

      const slips = [];
      for (const e of staff) {
        const commissions = e.userId ? await tx.commission.findMany({ where: { userId: e.userId, period: body.period, status: { in: ["PENDING", "APPROVED"] } } }) : [];
        const unpaid = e.leaves.reduce((a, l) => a + leaveDaysInMonth(l.startDate, l.endDate, body.period), 0);
        const p = calcPayslip({ basicAed: e.basicSalaryAed.toString(), allowancesAed: e.allowancesAed.toString(), commissionAed: sum(commissions.map((c) => c.amount.toString())), unpaidLeaveDays: unpaid, otherDeductionsAed: body.deductions[e.id] ?? 0 });
        slips.push(await tx.payslip.create({ data: { employeeId: e.id, period: body.period, basicAed: p.basic.toString(), allowancesAed: p.allowances.toString(), commissionAed: p.commission.toString(), deductionsAed: p.deductions.toString(), netAed: p.net.toString() } }));
        if (commissions.length) await tx.commission.updateMany({ where: { id: { in: commissions.map((c) => c.id) } }, data: { status: "APPROVED" } });
      }
      const net = sum(slips.map((s) => s.netAed.toString()));
      await this.ledger.post(tx, { date: monthEnd, source: "PAYROLL", refType: "Payroll", refId: body.period, memo: `Payroll ${body.period}`, userId: me.id, lines: [{ account: ACC.SALARIES, debit: net }, { account: ACC.SALARIES_PAYABLE, credit: net }] });
      await this.audit.log({ userId: me.id, action: "RUN_PAYROLL", entityType: "Payroll", entityId: body.period, after: { employees: slips.length, netAed: net.toFixed(2) } }, tx);
      return { period: body.period, employees: slips.length, totalNetAed: net.toFixed(2), payslips: slips };
    });
  }

  @Get("payroll/:period")
  @RequirePermissions(PERMISSIONS.HR_READ)
  async payroll(@Param("period") period: string) {
    const slips = await this.prisma.payslip.findMany({ where: { period }, include: { employee: { select: { fullName: true, employeeNo: true, position: true } } }, orderBy: { employee: { fullName: "asc" } } });
    return { period, payslips: slips, totalNetAed: sum(slips.map((s) => s.netAed.toString())).toFixed(2), paid: slips.length > 0 && slips.every((s) => s.paidAt) };
  }

  /** Salaries transferred: Dr 2300 Salaries payable / Cr bank. Commissions are marked paid. */
  @Post("payroll/:period/pay")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  @HttpCode(200)
  async payPayroll(@CurrentUser() me: AuthUser, @Param("period") period: string, @Body(zod(PayBody)) body: z.infer<typeof PayBody>) {
    return this.prisma.$transaction(async (tx) => {
      const slips = await tx.payslip.findMany({ where: { period, paidAt: null }, include: { employee: true } });
      if (slips.length === 0) throw new ConflictException(`Nothing unpaid for ${period}`);
      const bank = await tx.bankAccount.findUniqueOrThrow({ where: { id: body.bankAccountId }, include: { account: true } });
      const date = body.date ?? new Date();
      const net = sum(slips.map((s) => s.netAed.toString()));
      await tx.payslip.updateMany({ where: { id: { in: slips.map((s) => s.id) } }, data: { paidAt: date } });
      const userIds = slips.flatMap((s) => (s.employee.userId ? [s.employee.userId] : []));
      await tx.commission.updateMany({ where: { userId: { in: userIds }, period, status: "APPROVED" }, data: { status: "PAID" } });
      await this.ledger.post(tx, { date, source: "PAYROLL", refType: "PayrollPayment", refId: period, memo: `Salaries ${period} via WPS`, userId: me.id, lines: [{ account: ACC.SALARIES_PAYABLE, debit: net }, { account: bank.account.code, credit: net }] });
      await this.audit.log({ userId: me.id, action: "PAY_PAYROLL", entityType: "Payroll", entityId: period, after: { employees: slips.length, netAed: net.toFixed(2) } }, tx);
      return { period, paid: slips.length, totalNetAed: net.toFixed(2) };
    });
  }

  /**
   * WPS salary file (SIF) for the bank. Employer and routing codes come from the
   * "hr.wps" setting: { employerMolId, employerBankRoutingCode, defaultAgentRoutingCode,
   * agentRoutingCodes?: { [employeeNo]: code }, employerReference? }.
   */
  @Get("payroll/:period/wps")
  @RequirePermissions(PERMISSIONS.HR_MANAGE)
  async wps(@Param("period") period: string, @Res() res: Response) {
    const setting = await this.prisma.setting.findUnique({ where: { key: "hr.wps" } });
    const cfg = z
      .object({ employerMolId: z.string().regex(/^\d{13}$/), employerBankRoutingCode: z.string().regex(/^\d{9}$/), defaultAgentRoutingCode: z.string().regex(/^\d{9}$/), agentRoutingCodes: z.record(z.string()).default({}), employerReference: z.string().optional() })
      .safeParse(setting?.value);
    if (!cfg.success) throw new BadRequestException("Set up WPS first: settings key hr.wps needs employerMolId (13 digits), employerBankRoutingCode and defaultAgentRoutingCode (9 digits)");
    const slips = await this.prisma.payslip.findMany({ where: { period }, include: { employee: true } });
    if (slips.length === 0) throw new NotFoundException(`No payroll for ${period}`);
    const problems = slips.filter((s) => !s.employee.iban || !s.employee.molPersonalId).map((s) => `${s.employee.fullName}: missing ${!s.employee.iban ? "IBAN" : "MOHRE personal ID"}`);
    if (problems.length) throw new BadRequestException({ message: "Complete these HR records before creating the WPS file", problems });
    const [y, m] = period.split("-").map(Number);
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const unpaid = await this.prisma.leaveRequest.findMany({ where: { status: "APPROVED", type: "UNPAID", employeeId: { in: slips.map((s) => s.employeeId) } } });
    const sif = buildWpsSif(
      { employerMolId: cfg.data.employerMolId, employerBankRoutingCode: cfg.data.employerBankRoutingCode, fileCreatedAt: new Date(), salaryMonth: period, employerReference: cfg.data.employerReference },
      slips.map((s) => {
        const fixed = d(s.basicAed.toString()).plus(s.allowancesAed.toString()).minus(s.deductionsAed.toString());
        return {
          molPersonalId: s.employee.molPersonalId!,
          agentRoutingCode: cfg.data.agentRoutingCodes[s.employee.employeeNo] ?? cfg.data.defaultAgentRoutingCode,
          iban: s.employee.iban!,
          payStart: `${period}-01`,
          payEnd: `${period}-${String(days).padStart(2, "0")}`,
          daysInPeriod: days,
          fixedAed: fixed.isNegative() ? "0" : fixed.toString(),
          variableAed: s.commissionAed.toString(),
          leaveDays: unpaid.filter((l) => l.employeeId === s.employeeId).reduce((a, l) => a + leaveDaysInMonth(l.startDate, l.endDate, period), 0),
        };
      }),
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${cfg.data.employerMolId}${period.replace("-", "")}.SIF"`);
    res.send(sif);
  }
}

function expiries(e: { visaExpiry: Date | null; emiratesIdExpiry: Date | null; passportExpiry: Date | null }) {
  return (
    [
      ["VISA", e.visaExpiry],
      ["EMIRATES_ID", e.emiratesIdExpiry],
      ["PASSPORT", e.passportExpiry],
    ] as const
  )
    .filter(([, date]) => date)
    .map(([what, date]) => ({ what, expiresOn: date!, daysLeft: daysUntil(date!) }));
}

function annualLeaveTaken(leaves: { type: string; status: string; startDate: Date; endDate: Date }[]) {
  const year = new Date().getUTCFullYear();
  return leaves.filter((l) => l.type === "ANNUAL" && l.status === "APPROVED" && l.startDate.getUTCFullYear() === year).reduce((a, l) => a + leaveDays(l.startDate, l.endDate), 0);
}

function redact<T extends object>(e: T): Partial<T> {
  const copy = { ...e } as Record<string, unknown>;
  for (const k of PRIVATE_FIELDS) if (k in copy) copy[k] = "[private]";
  return copy as Partial<T>;
}

