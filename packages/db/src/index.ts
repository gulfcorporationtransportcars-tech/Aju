export { PrismaClient, Prisma } from "@prisma/client";
export * from "@prisma/client";
export { seedCore, seedMarketing, COMPANY_PROFILE, CHART_OF_ACCOUNTS, MARKETING_SEASONS, SERVICE_PACKAGES, AD_SLOTS } from "./seed-core";
export { seedDemo, DEMO_PASSWORDS, DEMO_STAFF, DEMO_B2B_LOGIN, DEMO_CLIENT_LOGINS, DEMO_SHOP_LOGIN } from "./seed-demo";
export type { SeedDemoOptions, SeedDemoResult } from "./seed-demo";
