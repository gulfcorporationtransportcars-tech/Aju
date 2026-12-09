/**
 * Scheduled jobs the worker runs: document expiry alerts and post-dated cheque reminders.
 * The worker authenticates with the shared WORKER_TOKEN, not a staff login.
 */
import { MANAGER, setup, teardown, TestContext } from "./helpers";

let ctx: TestContext;
let accounts: Record<string, string>;
const api = (path: string) => `/api/v1${path}`;
const TOKEN = { "X-Worker-Token": "test-worker-token-test-worker-token-0001" };
const inDays = (n: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(new Date(Date.now() + n * 86_400_000));

beforeAll(async () => {
  ctx = await setup();
  accounts = { Authorization: `Bearer ${await ctx.login("accounts@luxora.ae")}` };
});
afterAll(() => teardown(ctx));

describe("Worker job routes", () => {
  it("refuse a missing or wrong token, and unknown jobs", async () => {
    expect((await ctx.http().post(api("/internal/jobs/pdc-reminders"))).status).toBe(401);
    expect((await ctx.http().post(api("/internal/jobs/pdc-reminders")).set({ "X-Worker-Token": "nope" })).status).toBe(401);
    expect((await ctx.http().post(api("/internal/jobs/make-coffee")).set(TOKEN)).status).toBe(404);
  });

  it("send the expired SHAMS licence alert once", async () => {
    const first = await ctx.http().post(api("/internal/jobs/document-expiry-alerts")).set(TOKEN);
    expect(first.status).toBe(200);
    expect(first.body.job).toBe("document-expiry-alerts");
    expect(first.body.result.sent).toEqual([expect.objectContaining({ title: "SHAMS trade licence", daysBefore: 0 })]);
    const manager = await ctx.prisma.user.findUniqueOrThrow({ where: { email: MANAGER.email } });
    expect(await ctx.prisma.notification.count({ where: { userId: manager.id, title: "Document expired", channel: "WHATSAPP" } })).toBe(1);

    const again = await ctx.http().post(api("/internal/jobs/document-expiry-alerts")).set(TOKEN);
    expect(again.body.result.sent).toEqual([]);
  });

  it("remind Accounts and the Manager about cheques due within 3 days, once a day", async () => {
    const customer = await ctx.prisma.customer.create({ data: { code: "CUS-JOB-1", type: "RETAILER", companyName: "Cheque Test Trading" } });
    for (const [chequeNo, days] of [["100001", 1], ["100002", 10]] as const) {
      await ctx.http().post(api("/finance/pdcs")).set(accounts).send({ customerId: customer.id, chequeNo, bankName: "Emirates NBD", chequeDate: inDays(days), amount: 2500 }).expect(201);
    }
    const res = await ctx.http().post(api("/internal/jobs/pdc-reminders")).set(TOKEN);
    expect(res.status).toBe(200);
    expect(res.body.result.reminded).toEqual([expect.objectContaining({ chequeNo: "100001", chequeDate: inDays(1) })]);

    const accountant = await ctx.prisma.user.findUniqueOrThrow({ where: { email: "accounts@luxora.ae" } });
    const note = await ctx.prisma.notification.findFirstOrThrow({ where: { userId: accountant.id, title: "Cheque to deposit", channel: "IN_APP" } });
    expect(note.body).toContain("Cheque 100001");
    expect(note.body).toContain("Cheque Test Trading");
    const manager = await ctx.prisma.user.findUniqueOrThrow({ where: { email: MANAGER.email } });
    expect(await ctx.prisma.notification.count({ where: { userId: manager.id, title: "Cheque to deposit" } })).toBe(2); // in-app + email

    const again = await ctx.http().post(api("/internal/jobs/pdc-reminders")).set(TOKEN);
    expect(again.body.result.reminded).toEqual([]);
  });
});
