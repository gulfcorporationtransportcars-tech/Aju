# syntax=docker/dockerfile:1.7
# LUXORA Hub public site: storefront, B2B portal and ad-client portal (Next.js, standalone
# output). Build from the repository root:
#   docker build -f infra/docker/web.Dockerfile -t luxora/web .
# Needs apps/web/next.config.* to set `output: "standalone"` and
# `outputFileTracingRoot: path.join(__dirname, "../..")`, like the staff panel.

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate \
 && apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@luxora/web..."
# Build the workspace packages the site uses (in dependency order), then the site itself.
# The Prisma client is generated first in case the site depends on @luxora/db.
RUN if [ -d packages/db/node_modules ]; then pnpm --filter @luxora/db generate; fi \
 && pnpm --filter "@luxora/web^..." run --if-present build \
 && pnpm --filter @luxora/web build \
 && mkdir -p apps/web/public

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
