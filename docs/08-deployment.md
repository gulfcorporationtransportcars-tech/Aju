# Step 8: Worker, Docker and Deployment

**Files:** `apps/worker/`, `infra/docker/`, `docker-compose.yml`, `infra/nginx/luxora.conf`,
`infra/backup/`, `.github/workflows/ci.yml`, `.env.example`, `.env.production.example`

This is the guide for putting LUXORA Hub on a server and keeping it running: what runs
where, server size, DNS, the first deploy step by step, settings, migrations, backups,
updates, monitoring and a security checklist. It ends with the open points the Manager
still has to settle (VAT, WPS, Media Council).

---

## 1. What runs where

```
                  Internet (HTTPS only)
                         │
                ┌────────▼────────┐  ports 80 / 443 (the only open ports)
                │      nginx      │  Let's Encrypt certificates, security headers, gzip
                └──┬──────────┬───┘
     luxora.ae     │          │  admin.luxora.ae
  (+ /go/ links)   │          │
          ┌────────▼───┐  ┌───▼─────────┐
          │    web     │  │    admin    │   Next.js (standalone). admin includes Chromium
          │   :3000    │  │    :3001    │   for PDFs (invoices, quotations, client reports)
          └─────┬──────┘  └──────┬──────┘
                │   private network (http://api:4000)
          ┌─────▼────────────────▼─────┐        ┌──────────────┐
          │            api             │◄───────┤    worker    │  daily jobs, with the
          │  :4000  NestJS, applies    │ WORKER │  (no ports)  │  shared WORKER_TOKEN
          │  migrations when it starts │ _TOKEN └──────────────┘
          └─────────────┬──────────────┘
                  ┌─────▼──────┐
                  │  postgres  │  PostgreSQL 16, data in the "pgdata" volume
                  └────────────┘
```

| Container | Image | Listens on | Reachable from |
|---|---|---|---|
| `nginx` | `nginx:1.27-alpine` | 80, 443 | the internet |
| `web` | `infra/docker/web.Dockerfile` | 3000 | nginx; `127.0.0.1:3000` on the server |
| `admin` | `infra/docker/admin.Dockerfile` | 3001 | nginx; `127.0.0.1:3001` |
| `api` | `infra/docker/api.Dockerfile` | 4000 | web, admin, worker; `127.0.0.1:4000`. **Not public**, except the short links `luxora.ae/go/…` |
| `worker` | `infra/docker/worker.Dockerfile` | none | (calls the API) |
| `postgres` | `postgres:16-alpine` | 5432 | the private Docker network only |

All images run as the unprivileged `node` user, have a health check, and keep at most
50 MB of logs each (5 files × 10 MB).

### The worker

`apps/worker` is a small Node.js program with no dependencies. It decides **when** jobs run;
the work itself is done by the API (`POST /api/v1/internal/jobs/:name`), so every rule stays
in one place.

| Job | Default time (Dubai) | What it does |
|---|---|---|
| `document-expiry-alerts` | 07:00 daily (`EXPIRY_ALERTS_AT`) | Alerts at 90, 60, 30, 7 and 0 days before licences, visas, Emirates IDs, permits expire. Each alert is sent once. |
| `pdc-reminders` | 08:30 daily (`PDC_REMINDERS_AT`) | Post-dated cheques due within 3 days (or overdue) and not yet deposited: reminds Accounts and the Manager, once a day per cheque. |

- The worker sends the shared secret `WORKER_TOKEN` in the `X-Worker-Token` header. No staff
  login or password is involved. Without `WORKER_TOKEN` the API turns the job routes off.
  nginx never passes `/api/v1/internal` to the API.
- Jobs also run once when the worker starts (`RUN_ON_START=true`), so a restart or deploy
  catches up. Running a job twice is harmless.
- A job never overlaps itself; a failed job is logged and tried again at its next time.
- Run a job by hand: `docker compose exec worker node dist/main.js run pdc-reminders`.
- **Not done by the worker yet:** sending the queued e-mail / WhatsApp / push notifications,
  scheduled social posts and marketing broadcasts. Those need the providers' accounts (Meta,
  WhatsApp Business, an e-mail service, SMS). Until then the notifications are stored and
  visible in the app, and broadcasts stay queued. When they are connected, add a job per
  provider here.
- **Scaling up:** the architecture (Step 1) plans Redis + BullMQ. One worker with an
  in-process timer is enough for one company on one server. Move to BullMQ when you need
  several workers, retries with back-off across restarts, or heavy queues (broadcasts to
  thousands, PDF batches, ad-platform sync). The job functions stay the same.

## 2. Server

**Where:** a VPS in a UAE region keeps the data in the country and close to users, for
example AWS `me-central-1` (UAE), Microsoft Azure *UAE North* (Dubai) or Oracle Cloud Dubai /
Abu Dhabi. Check the UAE Personal Data Protection Law with the company's adviser before
choosing a region outside the UAE.

| | Minimum | Recommended |
|---|---|---|
| CPU | 2 vCPU | 4 vCPU |
| Memory | 4 GB + 4 GB swap | 8 GB |
| Disk | 60 GB SSD | 120 GB SSD (database, images, 14 + 8 local backups) |
| OS | Ubuntu 24.04 LTS | Ubuntu 24.04 LTS |

Building the images on the server needs about 4 GB of free memory (the Next.js builds).
With a smaller server, build in CI and push to a private registry instead.

## 3. DNS

At the domain registrar (or Cloudflare), point these at the server's public IP:

| Type | Name | Value |
|---|---|---|
| A | `luxora.ae` | server IPv4 |
| A | `www.luxora.ae` | server IPv4 |
| A | `admin.luxora.ae` | server IPv4 |
| AAAA | same three | server IPv6, only if the server has one |

If Cloudflare is used, keep the records **DNS only** (grey cloud) until the certificates are
issued, then you may turn the proxy on with SSL mode *Full (strict)*. E-mail (MX, SPF, DKIM)
records are separate and unaffected.

## 4. First deploy, step by step

### 4.1 Prepare the server (once)

```bash
# as root on a fresh Ubuntu 24.04
apt-get update && apt-get -y upgrade
adduser luxora && usermod -aG sudo luxora           # day-to-day admin user
# copy your SSH key to /home/luxora/.ssh/authorized_keys, then in /etc/ssh/sshd_config:
#   PasswordAuthentication no   and   PermitRootLogin no      → systemctl restart ssh
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable
apt-get install -y unattended-upgrades fail2ban git certbot
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile \
  && echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Docker Engine + compose plugin (official repository)
curl -fsSL https://get.docker.com | sh
usermod -aG docker luxora
```

> Docker publishes ports past `ufw`. That is why only nginx publishes public ports; the apps
> are bound to `127.0.0.1` in `docker-compose.yml`. Don't change that.

### 4.2 Get the code and the settings

```bash
sudo mkdir -p /opt/luxora && sudo chown luxora: /opt/luxora
git clone <repository-url> /opt/luxora && cd /opt/luxora
cp .env.production.example .env && chmod 600 .env
openssl rand -hex 24      # → POSTGRES_PASSWORD
openssl rand -base64 48   # → JWT_ACCESS_SECRET
openssl rand -hex 32      # → WORKER_TOKEN
nano .env                 # paste the three values; check the domains
```

### 4.3 HTTPS certificates (Let's Encrypt)

nginx needs the certificate to start, so the first one is issued with certbot's own
temporary web server (port 80 must be free, i.e. before `docker compose up`):

```bash
sudo certbot certonly --standalone \
  -d luxora.ae -d www.luxora.ae -d admin.luxora.ae \
  --email it@luxora.ae --agree-tos --no-eff-email

# From now on renew through nginx (no downtime) and reload nginx after each renewal:
sudo mkdir -p /var/www/certbot
sudo certbot reconfigure --cert-name luxora.ae --webroot --webroot-path /var/www/certbot \
  --deploy-hook "cd /opt/luxora && docker compose exec -T nginx nginx -s reload"
```

Ubuntu's certbot package renews automatically twice a day (systemd timer). After the stack
is running, test it with `sudo certbot renew --dry-run`.

### 4.4 Build and start

```bash
cd /opt/luxora
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$(git rev-parse --short HEAD)/" .env   # tag images by commit (for rollback)
docker compose build                       # 5–15 minutes the first time
docker compose up -d postgres api          # the API applies the database migrations
docker compose logs -f api                 # wait for "LUXORA Hub API listening on :4000"

# Core data and the Manager's account. Type the password at the prompt so it is not
# saved in the shell history.
read -rs -p "Manager's first password: " MP && echo
docker compose run --rm -e MANAGER_PASSWORD="$MP" api seed-core && unset MP

docker compose up -d                       # worker, admin, web, nginx
docker compose ps                          # every service "healthy" after a minute
```

**Do not run the demo seed on this server.** Production gets the core seed only.

### 4.5 Check

- `https://luxora.ae` shows the storefront, `https://www.luxora.ae` redirects to it.
- `https://admin.luxora.ae` shows the staff sign-in; sign in as the Manager.
- `docker compose logs worker` shows `job done` for both jobs.
- `curl -I https://admin.luxora.ae/en/login` shows `strict-transport-security`.
- From your own computer, `curl https://luxora.ae/api/v1/health` must **not** reach the API.

### 4.6 First things to do in the staff panel

1. Settings → Company: check the details; add the **TRN** when the VAT certificate arrives.
2. Settings → Users: create the staff accounts with their real e-mails; the Manager can set
   up a delegate for when he travels.
3. Company → Documents: upload the **renewed SHAMS trade licence** (the current one expired on
   27 Oct 2026), the **UAE Media Council licence**, the Flexi Desk agreement, insurance and
   staff visas / Emirates IDs. Without the Media Council licence no campaign passes the
   compliance check.
4. Finance: bank account details (IBAN), opening balances (as a journal), opening stock
   (Inventory → Opening stock) with supplier invoices attached to each batch.
5. HR → the `hr.wps` setting: employer MOL ID and bank routing codes (see open points).

## 5. Settings (environment variables)

On the server everything is set in `/opt/luxora/.env` (from `.env.production.example`);
`docker-compose.yml` passes each app what it needs. For local development see `.env.example`.

| App | Variable | Meaning |
|---|---|---|
| postgres | `POSTGRES_PASSWORD` | Database password (letters and digits) |
| api | `DATABASE_URL` | Built by compose: `postgresql://luxora:…@postgres:5432/luxora_hub` |
| api | `JWT_ACCESS_SECRET` | Signs login tokens, ≥ 32 characters. Changing it signs everyone out. |
| api | `JWT_ACCESS_TTL_SECONDS`, `REFRESH_TTL_DAYS` | Session lengths (15 minutes / 30 days) |
| api | `CORS_ORIGINS` | Built from `SITE_DOMAIN` and `ADMIN_DOMAIN` |
| api | `PORT` | 4000 |
| api | `WORKER_TOKEN` | Shared with the worker, ≥ 32 characters |
| api | `RUN_MIGRATIONS` | `true`: apply migrations on start |
| api | `MANAGER_EMAIL` (+ `MANAGER_PASSWORD` given once on the command line) | Core seed only |
| worker | `API_URL` | `http://api:4000` |
| worker | `WORKER_TOKEN` | Same as the API's |
| worker | `EXPIRY_ALERTS_AT`, `PDC_REMINDERS_AT` | Dubai time `HH:MM`, or `every 30m` |
| worker | `RUN_ON_START`, `HEARTBEAT_FILE` | Run jobs at start; file for the health check |
| admin | `API_URL` | `http://api:4000` (no `/api/v1`) |
| admin | `PUBLIC_SITE_URL` | `https://luxora.ae` (for landing page and short links) |
| admin | `CHROMIUM_PATH` | `/usr/bin/chromium` (installed in the image) |
| web | `API_URL` | `http://api:4000` |
| web | `SITE_URL` | `https://luxora.ae` (links, sitemap, SEO) |
| all | `IMAGE_TAG` | Which image version to run (git commit) |

## 6. Database migrations

- The API container runs `prisma migrate deploy` every time it starts. It only applies
  migrations that are not in the database yet, in order, and stops the start-up if one fails.
- Run them by hand: `docker compose run --rm api migrate`.
- Several API containers starting at once: set `RUN_MIGRATIONS=false` on all but one.
- New migrations are made in development with `pnpm db:migrate` and committed in
  `packages/db/prisma/migrations`. Never edit a migration that has already been deployed.
- Migrations only go forward. **Take a backup before every update** (the update steps below
  do), so a bad migration can be undone by restoring it.

## 7. Backups and restore

### Nightly backup

`infra/backup/backup.sh` makes a compressed `pg_dump` of the whole database, checks that it
can be read back, keeps **14 daily and 8 weekly** copies (weekly = Friday) in
`/var/backups/luxora`, and can upload each copy to S3-compatible storage.

```bash
sudo mkdir -p /var/backups/luxora && sudo chown luxora: /var/backups/luxora
crontab -e        # as the luxora user:
30 2 * * * /opt/luxora/infra/backup/backup.sh >> /var/backups/luxora/backup.log 2>&1
```

**Off-site copy (strongly recommended):** a copy on the same server is lost with the
server. Install the AWS CLI (`sudo apt-get install -y awscli` or the official installer),
create a bucket in a UAE/GCC region (AWS S3 `me-central-1`, or Cloudflare R2, Wasabi...),
create an access key that can only write to that bucket, then:

```bash
aws configure                      # the bucket key; for R2 also set S3_ENDPOINT_URL below
# in the crontab line, before the script:
S3_BUCKET=s3://luxora-backups/db S3_ENDPOINT_URL=https://<account>.r2.cloudflarestorage.com \
BACKUP_GPG_RECIPIENT=backups@luxora.ae /opt/luxora/infra/backup/backup.sh ...
```

- `BACKUP_GPG_RECIPIENT` encrypts the off-site copy with a GPG public key imported on the
  server (`gpg --import backups-public.asc`). Keep the private key **off** the server
  (e.g. with the Manager), or the backups can't be decrypted.
- Set a lifecycle rule on the bucket to delete copies after, say, 90 days.
- All settings: see the top of `backup.sh` (`KEEP_DAILY`, `KEEP_WEEKLY`, `WEEKLY_DAY`...).
- Also keep a safe copy of `/opt/luxora/.env` (the secrets) outside the server.

### Restore

```bash
cd /opt/luxora
ls -lt /var/backups/luxora/daily | head                         # pick a backup
infra/backup/restore.sh /var/backups/luxora/daily/luxora_hub_2026-12-09_023000.dump \
  --yes-replace-the-database
```

The script stops nginx and the apps, saves a safety copy of the current database next to
the backup (`….before-restore.dump`), restores in one transaction, and starts everything
again (the API re-applies any newer migrations). From S3: download the file, decrypt it
(`gpg --output x.dump --decrypt x.dump.gpg`), then restore it the same way.

**Test a restore every month** on a scratch server or a spare database: a backup that has
never been restored is not a backup.

## 8. Updates and rollback

```bash
cd /opt/luxora
infra/backup/backup.sh                                  # 1. backup first
git pull                                                # 2. new code
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$(git rev-parse --short HEAD)/" .env
docker compose build                                    # 3. new images (old ones stay)
docker compose up -d                                    # 4. replace containers; API migrates
docker compose ps && docker compose logs --tail=50 api  # 5. check
```

**Rollback** (the previous images are still on the server):

```bash
sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=<previous commit>/" .env
git checkout <previous commit>
docker compose up -d --no-build
```

If the update included a migration, also restore the backup from step 1: the old code may
not work with the new database layout. Remove old images now and then with
`docker image prune -a --filter "until=720h"`.

## 9. Monitoring and logs

- **Status:** `docker compose ps` (each service shows `healthy` / `unhealthy`).
- **Logs:** `docker compose logs -f api` (or `worker`, `admin`, `web`, `nginx`, `postgres`).
  The worker writes one JSON object per line: `docker compose logs worker | grep '"error"'`.
- **Uptime:** add an external monitor (e.g. UptimeRobot, Better Stack) on
  `https://luxora.ae` and `https://admin.luxora.ae/en/login`, alerting the Manager by
  e-mail / WhatsApp.
- **Disk:** `df -h` and `docker system df`; alert at 80% full. The database size:
  `docker compose exec postgres psql -U luxora -d luxora_hub -c "SELECT pg_size_pretty(pg_database_size('luxora_hub'))"`.
- **Backups:** check `/var/backups/luxora/backup.log` ends with `done` each morning.
- **In the app:** the Manager's dashboard shows licence expiries, overdue invoices, low stock
  and expiring batches; Settings → Audit log shows who changed what.
- For more (graphs, alerting on CPU/memory), Netdata or Prometheus + Grafana can be added
  later as extra containers.

## 10. Security checklist

- [ ] **No demo data in production**, and on any staging/training copy reachable from the
      internet **all demo passwords changed** (`Demo-Staff-2026!` etc., see
      `docs/07-demo-data.md`) or the demo users suspended.
- [ ] The Manager's password is long and unique; each member of staff has their own login.
- [ ] `.env` is `chmod 600`, not in git, and has fresh random values for
      `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET` and `WORKER_TOKEN`.
- [ ] Only ports 22, 80 and 443 open (`ufw status`); SSH by key only; root login off;
      fail2ban running; unattended security updates on.
- [ ] HTTPS everywhere (HSTS on), certificate renewal tested (`certbot renew --dry-run`).
- [ ] The API is not reachable from the internet (section 4.5); PostgreSQL has no published
      port.
- [ ] Optional: limit `admin.luxora.ae` to the office / VPN addresses (`allow` lines in
      `infra/nginx/luxora.conf`).
- [ ] Nightly backups running, copied off-site, encrypted, and a restore tested.
- [ ] Staff accounts of people who leave are suspended the same day (this also ends their
      sessions).
- [ ] The audit log is reviewed monthly; approvals are delegated only for set dates.
- [ ] Two-step login (OTP by WhatsApp/SMS) is planned in the requirements but not built yet:
      until then, the IP allow-list above is a good extra lock for the staff panel.

## 11. Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request:

1. `pnpm install --frozen-lockfile`, `pnpm db:validate`, `pnpm build`, `pnpm typecheck`
2. creates the `luxora_test` database on a PostgreSQL 16 service and applies the migrations
3. `pnpm test`: shared business rules, translations, worker scheduling, API end-to-end tests
   (including the demo seed run twice) and the staff panel's unit tests
4. installs Chromium and runs the staff panel's browser tests (`pnpm e2e`)
5. a second job checks `docker-compose.yml`, builds all four images (web only when
   `apps/web` exists) and checks that the API image starts, migrates and turns healthy.

## 12. Open points for the Manager

| Area | What is open | What the system does today |
|---|---|---|
| **Trade licence** | The SHAMS licence 2541889.01 **expired on 27 Oct 2026**. Renew it and upload the new copy. | Red alert on the dashboard; daily reminders. |
| **VAT** | Register for VAT (mandatory above AED 375,000 of taxable supplies in 12 months; voluntary from AED 187,500) and enter the **TRN** in Settings. Ask the tax adviser to confirm: whether the SHAMS free zone is a *designated zone* for VAT, the **reverse charge on imported goods** (how goods are cleared through customs), and **zero-rating** agency services to clients outside the UAE. | Invoices are VAT-compliant (5%, AED amounts, EN/AR); without a TRN the invoice shows none. VAT201 report ready. Agency services always charged 5%. |
| **Corporate tax** | Register with the FTA and confirm with the adviser whether LUXORA's income qualifies for the free-zone 0% rate. | P&L and balance sheet exports are ready for the adviser. |
| **WPS (salaries)** | Confirm the SIF file layout, the employer MOL establishment ID and the bank routing codes with LUXORA's bank before the first live salary run; fill in the `hr.wps` setting. | The WPS file is generated from the payroll run in the standard EDR/SCR layout. |
| **UAE Media Council** | Upload LUXORA's advertising licence (number, expiry, file). Check each influencer's advertiser permit before booking them. | No campaign passes the compliance check without a valid licence; influencer deals are blocked without a valid permit. |
| **Brand permissions** | Get written permission (or distributor letters) to use each brand's name and logo in ads, and record it on the brand. | The compliance check blocks campaigns using brands without permission. |
| **Messaging providers** | Choose and connect e-mail, WhatsApp Business (Meta-approved templates) and SMS providers. | Notifications and broadcasts are stored and queued, not sent. |
| **Payments and couriers** | Choose a payment gateway (Stripe, Telr, PayTabs or Network International) and couriers (Aramex...). | Adapters are designed with mock versions (Step 1, rule 6). |
| **Files** | Choose storage for uploaded files (AWS S3 / Cloudflare R2 in a UAE/GCC region). | Documents keep a file address; scans still marked "pending upload". |
