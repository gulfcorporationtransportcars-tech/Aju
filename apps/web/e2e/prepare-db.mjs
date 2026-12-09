// Fresh database for the web browser tests: create it if needed, apply migrations, reset, seed,
// and add the staff who set up the sample data. Run by `pnpm e2e` before Playwright starts the servers.
// It uses its own database (luxora_e2e_web), so it can run next to the staff panel's tests.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { PrismaClient, seedCore } = require("@luxora/db");
const argon2 = require("argon2");

const here = path.dirname(fileURLToPath(import.meta.url));
export const E2E_DB = process.env.E2E_WEB_DATABASE_URL ?? "postgresql://postgres:postgres@localhost:5432/luxora_e2e_web";

const admin = new PrismaClient({ datasourceUrl: E2E_DB.replace(/\/[^/?]+(\?|$)/, "/postgres$1") });
const name = new URL(E2E_DB).pathname.slice(1);
const exists = await admin.$queryRawUnsafe(`SELECT 1 FROM pg_database WHERE datname = $1`, name);
if (!exists.length) await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
await admin.$disconnect();

const dbDir = path.resolve(here, "../../../packages/db");
execFileSync(path.join(dbDir, "node_modules/.bin/prisma"), ["migrate", "deploy"], { cwd: dbDir, env: { ...process.env, DATABASE_URL: E2E_DB }, stdio: "inherit" });

const prisma = new PrismaClient({ datasourceUrl: E2E_DB });
const tables = await prisma.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`);
await seedCore(prisma, { managerEmail: "althaf@luxora.ae", managerPassword: "Manager-Pass-2026" });
const hash = await argon2.hash("Staff-Pass-2026!");
for (const [roleKey, email, fullName] of [
  ["SALES", "sales@luxora.ae", "Sara Sales"],
  ["MARKETING", "marketing@luxora.ae", "Maya Marketing"],
]) {
  const role = await prisma.role.findUniqueOrThrow({ where: { key: roleKey } });
  await prisma.user.create({ data: { type: "STAFF", email, fullName, roleId: role.id, passwordHash: hash } });
}
await prisma.$disconnect();
console.log(`E2E database ready: ${name}`);
