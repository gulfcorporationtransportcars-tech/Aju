#!/bin/sh
# Start the API: apply any new database migrations first (safe to run on every start;
# Prisma only applies migrations that are not in the database yet).
# Set RUN_MIGRATIONS=false to skip, e.g. when several API containers start at once.
#
# Other commands can be run in the same image, for example the first-time core seed:
#   docker compose run --rm -e MANAGER_PASSWORD='...' api seed-core
set -e

case "$1" in
  seed-core)
    exec node /app/packages/db/dist/seed-core.js
    ;;
  migrate)
    cd /app/packages/db && exec ./node_modules/.bin/prisma migrate deploy
    ;;
  "" | serve)
    if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
      echo "Applying database migrations..."
      (cd /app/packages/db && ./node_modules/.bin/prisma migrate deploy)
    fi
    exec node /app/apps/api/dist/main.js
    ;;
  *)
    exec "$@"
    ;;
esac
