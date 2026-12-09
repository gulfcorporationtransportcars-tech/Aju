# syntax=docker/dockerfile:1.7
# LUXORA Hub worker (scheduled jobs). Build from the repository root:
#   docker build -f infra/docker/worker.Dockerfile -t luxora/worker .
# The worker has no runtime dependencies: the image holds only Node and the compiled code.

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@luxora/worker..."
RUN pnpm --filter @luxora/worker build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production HEARTBEAT_FILE=/tmp/luxora-worker-heartbeat
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/worker/package.json ./package.json
COPY --from=build --chown=node:node /repo/apps/worker/dist ./dist
USER node
HEALTHCHECK --interval=60s --timeout=5s --start-period=30s --retries=3 CMD ["node", "dist/healthcheck.js"]
CMD ["node", "dist/main.js"]
