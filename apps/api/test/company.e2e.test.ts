/**
 * Running the company: the licence vault with expiry alerts, shipments, and HR (leave,
 * payroll, the WPS salary file). Amounts are checked against the books.
 */
import { MANAGER, setup, teardown, TestContext } from "./helpers";

let ctx: TestContext;
let admin: Record<string, string>;
let store: Record<string, string>;
let sales: Record<string, string>;
const ids: Record<string, string> = {};
const api = (path: string) => `/api/v1${path}`;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const PERIOD = "2026-11";

const balance = async (code: string) => {
  const tb = await ctx.http().get(api("/finance/reports/trial-balance")).set(admin);
  const line = tb.body.lines.find((l: { code: string }) => l.code === code);
  return line ? Number(line.debit) - Number(line.credit) : 0;
};

beforeAll(async () => {
  ctx = await setup();
  const auth = async (email: string) => ({ Authorization: `Bearer ${await ctx.login(email)}` });
  admin = await auth(MANAGER.email);
  store = await auth("store@luxora.ae");
  sales = await auth("sales@luxora.ae");
  ids.bank = (await ctx.prisma.bankAccount.findFirstOrThrow()).id;
});
afterAll(() => teardown(ctx));

describe("Licence and document vault", () => {
  it("shows the SHAMS trade licence as expired and lists missing licences", async () => {
    const res = await ctx.http().get(api("/documents/company-status")).set(admin);
    expect(res.status).toBe(200);
    const licence = res.body.documents.find((doc: { type: string }) => doc.type === "TRADE_LICENCE");
    expect(licence).toMatchObject({ number: "2541889.01", state: "EXPIRED", fileMissing: true });
    expect(licence.daysLeft).toBeLessThan(0);
    ids.licence = licence.id;
    expect(res.body.missing).toEqual(expect.arrayContaining(["MEDIA_COUNCIL_LICENCE", "VAT_CERTIFICATE"]));
  });

  it("alerts the Manager once per threshold, and again after renewal", async () => {
    await ctx.http().post(api("/documents")).set(admin).send({ type: "INSURANCE", title: "Stock insurance", number: "POL-778", isCompanyDoc: true, expiresOn: inDays(25), fileUrl: "https://files.luxora.ae/ins.pdf" }).expect(201);
    expect((await ctx.http().post(api("/documents/expiry-alerts/run")).set(sales)).status).toBe(403);

    const first = await ctx.http().post(api("/documents/expiry-alerts/run")).set(admin);
    expect(first.status).toBe(200);
    const sent = first.body.sent.map((s: { title: string; daysBefore: number }) => [s.title, s.daysBefore]);
    expect(sent).toEqual(expect.arrayContaining([["Stock insurance", 30], [expect.stringMatching(/licence/i), 0]]));
    const note = await ctx.prisma.notification.findFirst({ where: { title: "Document expired", user: { email: MANAGER.email } } });
    expect(note?.body).toMatch(/2541889\.01\) expired \d+ day\(s\) ago/);

    const again = await ctx.http().post(api("/documents/expiry-alerts/run")).set(admin);
    expect(again.body.sent).toEqual([]); // never twice for the same threshold

    // Renewed: new expiry, old alerts cleared, status goes back to VALID
    await ctx.http().patch(api(`/documents/${ids.licence}`)).set(admin).send({ expiresOn: "2027-10-27", fileUrl: "https://files.luxora.ae/licences/shams-2027.pdf" }).expect(200);
    expect(await ctx.prisma.expiryAlert.count({ where: { documentId: ids.licence } })).toBe(0);
    const status = await ctx.http().get(api("/documents/company-status")).set(admin);
    expect(status.body.documents.find((doc: { id: string }) => doc.id === ids.licence)).toMatchObject({ state: "VALID", fileMissing: false });
  });

  it("protects licences from deletion and keeps one owner per document", async () => {
    expect((await ctx.http().delete(api(`/documents/${ids.licence}`)).set(admin)).status).toBe(400);
    const supplier = await ctx.prisma.supplier.findFirst();
    const customer = await ctx.prisma.customer.create({ data: { code: "CUS-7001", companyName: "Doc Test LLC", type: "RETAILER", emirate: "Dubai" } });
    const both = await ctx.http().post(api("/documents")).set(admin).send({ type: "OTHER", title: "x", fileUrl: "x", customerId: customer.id, supplierId: supplier?.id ?? "s" });
    expect(both.status).toBe(400);
  });
});

describe("Shipping", () => {
  it("tracks a shipment through allowed steps only", async () => {
    const customer = await ctx.prisma.customer.findFirstOrThrow({ where: { code: "CUS-7001" } });
    const s = await ctx.http().post(api("/shipping/shipments")).set(store).send({ customerId: customer.id, mode: "COURIER", carrier: "Aramex", trackingNo: "AX123456", packages: 2 });
    expect(s.status).toBe(201);
    expect(s.body).toMatchObject({ number: expect.stringMatching(/^LUX-SHP-\d{4}-0001$/), status: "PENDING", destinationCountryCode: "AE" });
    ids.shipment = s.body.id;

    await ctx.http().post(api(`/shipping/shipments/${ids.shipment}/events`)).set(store).send({ status: "IN_TRANSIT", location: "Aramex Al Quoz hub" }).expect(201);
    const delivered = await ctx.http().post(api(`/shipping/shipments/${ids.shipment}/events`)).set(store).send({ status: "DELIVERED", location: "Deira" });
    expect(delivered.body.status).toBe("DELIVERED");
    expect(delivered.body.deliveredAt).not.toBeNull();
    expect(delivered.body.events.map((e: { status: string }) => e.status)).toEqual(["PENDING", "IN_TRANSIT", "DELIVERED"]);

    const back = await ctx.http().post(api(`/shipping/shipments/${ids.shipment}/events`)).set(store).send({ status: "IN_TRANSIT" });
    expect(back.status).toBe(409);
    expect((await ctx.http().get(api(`/shipping/shipments/${ids.shipment}/export-pack`)).set(admin)).status).toBe(400); // a UAE delivery
  });

  it("has no export invoices missing proof of export", async () => {
    const res = await ctx.http().get(api("/shipping/export-evidence")).set(admin);
    expect(res.body).toEqual({ missing: [], atRiskVatAed: "0.00", withEvidence: 0 });
  });
});

describe("HR: leave, payroll and the WPS file", () => {
  it("keeps employee records and warns about visas running out", async () => {
    const storeUser = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "store@luxora.ae" } });
    expect((await ctx.http().post(api("/hr/employees")).set(admin).send({ fullName: "x", position: "x", joinDate: "2026-01-01", basicSalaryAed: 1, iban: "GB123" })).status).toBe(400);
    const e = await ctx.http().post(api("/hr/employees")).set(admin).send({
      userId: storeUser.id,
      fullName: "Rashid Store",
      position: "Storekeeper",
      joinDate: "2026-01-01",
      basicSalaryAed: 6000,
      allowancesAed: 3000,
      iban: "AE070331234567890123456",
      visaExpiry: inDays(20),
    });
    expect(e.status).toBe(201);
    expect(e.body.employeeNo).toMatch(/EMP/);
    ids.employee = e.body.id;
    expect((await ctx.http().get(api("/hr/employees")).set(sales)).status).toBe(403);

    const exp = await ctx.http().get(api("/hr/expiries?days=60")).set(admin);
    expect(exp.body).toEqual([expect.objectContaining({ fullName: "Rashid Store", what: "VISA", daysLeft: 20 })]);
  });

  it("lets staff ask for their own leave; HR decides", async () => {
    const leave = await ctx.http().post(api("/hr/leave")).set(store).send({ type: "UNPAID", startDate: "2026-11-10", endDate: "2026-11-11", reason: "Family matter" });
    expect(leave.status).toBe(201);
    expect((await ctx.http().post(api("/hr/leave")).set(store).send({ type: "ANNUAL", startDate: "2026-11-11", endDate: "2026-11-12" })).status).toBe(409); // overlaps
    expect((await ctx.http().post(api("/hr/leave")).set(sales).send({ employeeId: ids.employee, type: "ANNUAL", startDate: "2026-12-20", endDate: "2026-12-21" })).status).toBe(403); // only HR files for others
    expect((await ctx.http().post(api(`/hr/leave/${leave.body.id}/approve`)).set(store)).status).toBe(403);
    const ok = await ctx.http().post(api(`/hr/leave/${leave.body.id}/approve`)).set(admin);
    expect(ok.body.status).toBe("APPROVED");
    expect((await ctx.http().post(api(`/hr/leave/${leave.body.id}/reject`)).set(admin)).status).toBe(409);
  });

  it("runs payroll once, with unpaid leave deducted, and posts it", async () => {
    const run = await ctx.http().post(api("/hr/payroll/run")).set(admin).send({ period: PERIOD });
    expect(run.status).toBe(201);
    // (6,000 + 3,000) ÷ 30 = 300 a day × 2 unpaid days = 600
    expect(run.body).toMatchObject({ employees: 1, totalNetAed: "8400.00" });
    expect(run.body.payslips[0]).toMatchObject({ basicAed: "6000", allowancesAed: "3000", deductionsAed: "600", netAed: "8400" });
    expect(await balance("6100")).toBe(8400);
    expect(await balance("2300")).toBe(-8400);
    expect((await ctx.http().post(api("/hr/payroll/run")).set(admin).send({ period: PERIOD })).status).toBe(409);
  });

  it("builds the WPS salary file once the employer codes are set", async () => {
    expect((await ctx.http().get(api(`/hr/payroll/${PERIOD}/wps`)).set(admin)).status).toBe(400);
    await ctx.prisma.setting.create({ data: { key: "hr.wps", value: { employerMolId: "1000000123456", employerBankRoutingCode: "803320101", defaultAgentRoutingCode: "803320101" } } });
    expect((await ctx.http().get(api(`/hr/payroll/${PERIOD}/wps`)).set(admin)).body.problems).toEqual(["Rashid Store: missing MOHRE personal ID"]);

    await ctx.http().patch(api(`/hr/employees/${ids.employee}`)).set(admin).send({ molPersonalId: "10012345678901" }).expect(200);
    const wps = await ctx.http().get(api(`/hr/payroll/${PERIOD}/wps`)).set(admin);
    expect(wps.status).toBe(200);
    expect(wps.headers["content-disposition"]).toContain("1000000123456202611.SIF");
    const [edr, scr] = wps.text.trim().split("\n");
    expect(edr).toBe("EDR,10012345678901,803320101,AE070331234567890123456,2026-11-01,2026-11-30,30,8400.00,0.00,2");
    expect(scr).toMatch(/^SCR,1000000123456,803320101,\d{4}-\d{2}-\d{2},\d{4},112026,1,8400.00,AED,$/);
  });

  it("pays salaries from the bank", async () => {
    const pay = await ctx.http().post(api(`/hr/payroll/${PERIOD}/pay`)).set(admin).send({ bankAccountId: ids.bank });
    expect(pay.body).toMatchObject({ paid: 1, totalNetAed: "8400.00" });
    expect(await balance("2300")).toBe(0);
    expect((await ctx.http().get(api(`/hr/payroll/${PERIOD}`)).set(admin)).body.paid).toBe(true);
    expect((await ctx.http().post(api(`/hr/payroll/${PERIOD}/pay`)).set(admin).send({ bankAccountId: ids.bank })).status).toBe(409);

    // Salary figures never appear in the audit log
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({ where: { entityType: "Employee", entityId: ids.employee, action: "CREATE" } });
    expect(JSON.stringify(audit.after)).not.toContain("6000");
    expect((await ctx.http().get(api("/finance/reports/trial-balance")).set(admin)).body.balanced).toBe(true);
  });
});
