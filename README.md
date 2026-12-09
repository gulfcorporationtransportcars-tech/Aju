# LUXORA Hub

Business management and advertising software for **LUXORA Perfume & Cosmetics Trading LLC**,
a UAE wholesaler of international and niche perfumes and cosmetics (SHAMS licence
2541889.01; business address Al Daghaya, Deira, Dubai; Manager: Althaf Najeeb).

One system for:

- **Wholesale trading:** catalogue of 16 brands, stock by batch and expiry (FEFO), purchasing
  with landed costs, quotations → orders → delivery notes → UAE tax invoices, customers and
  credit limits, post-dated cheques
- **Finance and UAE VAT:** double-entry ledger posted automatically, 5% VAT, zero-rated
  exports, VAT201 return, profit and loss, balance sheet, aged receivables and payables
- **Advertising:** LUXORA's own campaigns with the UAE compliance check (8A, 8C), and an
  agency service for outside clients with proposals, contracts, media budgets and a client
  portal (8B)
- **Company:** licence and document vault with expiry alerts, shipping and export papers,
  HR with the WPS salary file
- **Online:** retail storefront, B2B ordering portal and ad-client portal (English / Arabic)

Every money or stock change leaves a record, approvals go to the Manager (who can
delegate), and permissions are checked on the server for every request.

## The apps

| Folder | What it is | Local address |
|---|---|---|
| `apps/api` | NestJS API: all business rules, PostgreSQL through Prisma | http://localhost:4000/api/v1 |
| `apps/admin` | Next.js staff panel (mobile friendly, English/Arabic) | http://localhost:3001 |
| `apps/web` | Next.js public site: storefront, `/b2b` portal, `/client` portal, `/lp` landing pages | http://localhost:3000 |
| `apps/worker` | Scheduled jobs: licence expiry alerts, cheque reminders | (no web page) |
| `packages/db` | Prisma schema, migrations, core seed and demo seed | |
| `packages/shared` | Business rules shared by every app: VAT, pricing, FEFO, permissions... | |
| `packages/i18n` | English and Arabic text | |
| `infra/` | Dockerfiles, nginx, backup scripts | |

## Quick start (development)

You need **Node.js 22**, **pnpm 10** (`corepack enable`) and **PostgreSQL 16**.

```bash
# 1. Database user and databases (adjust to your PostgreSQL setup)
createuser -s luxora --pwprompt                # password: luxora (as in .env.example)
createdb -O luxora luxora_hub

# 2. Install and build
pnpm install
pnpm build                                     # shared rules → Prisma client → api → admin → worker

# 3. Settings: copy, then fill in JWT_ACCESS_SECRET, WORKER_TOKEN and MANAGER_PASSWORD
cp .env.example .env
set -a; source .env; set +a                    # load them into this terminal

# 4. Tables and data
pnpm db:migrate                                # create the tables (prisma migrate dev)
pnpm db:seed                                   # core data + the Manager's account
pnpm dev:api                                   # leave running: http://localhost:4000/api/v1/health

# 5. In a second terminal (same `set -a; source .env; set +a` first)
pnpm db:seed:demo                              # optional demo data, through the running API

# 6. The front ends and the worker (each in its own terminal)
cp apps/admin/.env.example apps/admin/.env.local
pnpm dev:admin                                 # http://localhost:3001/en/login
pnpm --filter @luxora/web dev                  # http://localhost:3000 (see docs/06)
pnpm dev:worker                                # runs the daily jobs once, then on schedule
```

Sign in to the staff panel as the Manager (`MANAGER_EMAIL` / `MANAGER_PASSWORD`). The demo
data and its logins (sales, warehouse, accounts, marketing, a B2B customer, two ad clients,
a shopper) are described in [docs/07-demo-data.md](docs/07-demo-data.md).

Try the whole stack in Docker instead: see [docs/08-deployment.md](docs/08-deployment.md)
(`docker compose up -d postgres api worker admin web` works without nginx; the apps are on
`127.0.0.1:3000`, `:3001` and `:4000`).

## Tests

```bash
createdb -O luxora luxora_test
DATABASE_URL=$TEST_DATABASE_URL pnpm --filter @luxora/db exec prisma migrate deploy
pnpm test        # business rules, translations, worker, API end-to-end (wipes luxora_test), staff panel
pnpm typecheck
pnpm e2e         # browser tests of the staff panel (needs `pnpm build`; creates luxora_e2e;
                 # first time: pnpm --filter @luxora/admin exec playwright install chromium)
```

The API tests run whole business cycles against a real database and check every amount
against the books, including the demo seed run twice on an empty database. CI
(`.github/workflows/ci.yml`) runs all of this, plus the Docker image builds, on every push.

## Useful commands

| Command | What it does |
|---|---|
| `pnpm build` | Build everything in the right order |
| `pnpm dev:api` / `dev:admin` / `dev:worker` | Run one app in development |
| `pnpm db:migrate` | Create / apply migrations in development |
| `pnpm db:seed` | Core data (safe to run again) |
| `pnpm db:seed:demo` | Demo data through the running API (safe to run again; refuses production) |
| `pnpm db:validate` | Check the Prisma schema |
| `pnpm --filter @luxora/db studio` | Browse the database |

## Documentation

The `docs/` folder follows the build step by step:

| Doc | Contents |
|---|---|
| [01-architecture.md](docs/01-architecture.md) | System design, folder structure, roles |
| [02-database.md](docs/02-database.md) | Database design (125 tables) |
| [03a-backend-foundation.md](docs/03a-backend-foundation.md) | Login, permissions, approvals engine, catalogue, inventory API |
| [03b-purchasing-sales-finance.md](docs/03b-purchasing-sales-finance.md) | Purchasing, sales & CRM, finance & UAE VAT |
| [03c-advertising-company.md](docs/03c-advertising-company.md) | Advertising (8A, 8B, 8C), influencers, shipping, documents & HR |
| [04a-admin-shell.md](docs/04a-admin-shell.md) | Staff panel: sign-in, English/Arabic layout, Manager dashboard, approvals |
| [04b-module-screens.md](docs/04b-module-screens.md) | Screens for every trading, finance and company module |
| [05a-advertising-screens.md](docs/05a-advertising-screens.md) | Campaigns, compliance check, creatives and copy assistant, calendar, messages, offers, landing pages, influencers |
| [05b-agency-and-pdfs.md](docs/05b-agency-and-pdfs.md) | Agency clients, proposals, contracts, media budgets, ad space, reports, and the PDF documents |
| [06-store-and-portals.md](docs/06-store-and-portals.md) | Storefront, B2B portal and ad-client portal (`apps/web`) |
| [07-demo-data.md](docs/07-demo-data.md) | What the demo data contains, and the demo logins |
| [08-deployment.md](docs/08-deployment.md) | Worker, Docker, server, DNS, first deploy, backups, updates, monitoring, security, open points |

`LUXORA_SOFTWARE_PROMPT.md` holds the full original requirements.

## Before going live

Read the security checklist and the open points in
[docs/08-deployment.md](docs/08-deployment.md): never load the demo data into production,
change every demo password on shared copies, renew the SHAMS trade licence (expired
27 October 2026), upload the UAE Media Council licence, and settle VAT registration and the
WPS salary file with the company's advisers and bank.
