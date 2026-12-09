/**
 * The demo data (Step 7): core seed + demo seed on an empty database, run twice.
 * The demo seed calls the real API over HTTP, so this starts the API on a free port.
 */
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient, seedCore, seedDemo, SeedDemoResult } from "@luxora/db";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/bootstrap";
import { MANAGER, resetDatabase } from "./helpers";

let app: INestApplication;
let prisma: PrismaClient;
let apiUrl: string;
let first: SeedDemoResult;
let second: SeedDemoResult;

beforeAll(async () => {
  prisma = new PrismaClient();
  await resetDatabase(prisma);
  await seedCore(prisma, { managerEmail: MANAGER.email, managerPassword: MANAGER.password });

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(moduleRef.createNestApplication());
  await app.listen(0, "127.0.0.1");
  apiUrl = `http://127.0.0.1:${(app.getHttpServer().address() as { port: number }).port}/api/v1`;

  const opts = { apiUrl, managerEmail: MANAGER.email, managerPassword: MANAGER.password, log: () => {} };
  first = await seedDemo(prisma, opts);
  // Running the core seed and the demo seed again must change nothing.
  await seedCore(prisma, { managerEmail: MANAGER.email, managerPassword: MANAGER.password });
  second = await seedDemo(prisma, opts);
}, 180_000);

afterAll(async () => {
  await app?.close();
  await prisma?.$disconnect();
});

describe("Demo data", () => {
  it("has the 16 brands, 30 products, 2 ad clients and 3 campaigns", () => {
    expect(first.counts).toMatchObject({ brands: 16, products: 30, adClients: 2, campaigns: 3, customers: 8 });
    expect(first.apiCalls).toBeGreaterThan(50);
  });

  it("is safe to run twice: the second run finds everything and makes no API calls", async () => {
    expect(second.counts).toEqual(first.counts);
    expect(second.apiCalls).toBe(0);
    expect(await prisma.salesOrder.count()).toBe(8);
    expect(await prisma.payment.count({ where: { reference: { startsWith: "DEMO-" } } })).toBeGreaterThan(5);
    expect(await prisma.document.count({ where: { type: "MEDIA_COUNCIL_LICENCE" } })).toBe(1);
  });

  it("keeps the books balanced and clears goods received not invoiced", async () => {
    const login = await fetch(`${apiUrl}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(MANAGER) });
    const { accessToken } = (await login.json()) as { accessToken: string };
    const auth = { Authorization: `Bearer ${accessToken}` };
    const tb = (await (await fetch(`${apiUrl}/finance/reports/trial-balance`, { headers: auth })).json()) as { balanced: boolean; lines: { code: string; debit: string; credit: string }[] };
    expect(tb.balanced).toBe(true);
    const bal = (code: string) => {
      const l = tb.lines.find((x) => x.code === code);
      return l ? Number(l.debit) - Number(l.credit) : 0;
    };
    expect(bal("2050")).toBe(0);
    expect(bal("1100")).toBeGreaterThan(0); // some invoices are still open
    expect(bal("1010")).toBeGreaterThan(0);
    const bs = (await (await fetch(`${apiUrl}/finance/reports/balance-sheet`, { headers: auth })).json()) as { balanced: boolean };
    expect(bs.balanced).toBe(true);

    const dash = (await (await fetch(`${apiUrl}/dashboard/manager`, { headers: auth })).json()) as Record<string, any>;
    expect(Number(dash.sales.monthAed)).toBeGreaterThan(0);
    expect(dash.approvals.pendingCount).toBe(3);
    expect(dash.advertising.liveInHouse).toBe(1);
    expect(dash.advertising.liveForClients).toBe(1);
    expect(dash.stock.lowStockCount).toBe(2);
  });

  it("leaves the SHAMS trade licence as it is (expired 27 Oct 2026), so the dashboard alert shows", async () => {
    const licence = await prisma.document.findFirstOrThrow({ where: { type: "TRADE_LICENCE", isCompanyDoc: true } });
    expect(licence.expiresOn?.toISOString().slice(0, 10)).toBe("2026-10-27");
  });

  it("never lets stock go below zero", async () => {
    expect(await prisma.stockLevel.count({ where: { onHand: { lt: 0 } } })).toBe(0);
    expect(await prisma.stockLevel.count({ where: { reserved: { gt: 0 } } })).toBeGreaterThan(0); // the corporate order waiting for delivery
  });
});
