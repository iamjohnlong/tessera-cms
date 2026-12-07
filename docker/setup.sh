#!/bin/sh
# First run of the self-hosted stack (docs/SELF-HOSTING.md): starts the backend, stores an
# admin key in .env, deploys the functions, then starts the dashboard and the Studio.
# Safe to re-run; after an upgrade it redeploys and rebuilds.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  cp docker/env.example .env
  echo "Created .env from docker/env.example; review the URLs and ports in it."
fi

docker compose up -d --wait backend

if ! grep -Eq '^CONVEX_SELF_HOSTED_ADMIN_KEY=.+' .env; then
  key=$(docker compose exec -T backend ./generate_admin_key.sh | tail -n 1)
  grep -v '^CONVEX_SELF_HOSTED_ADMIN_KEY=' .env >.env.tmp || true
  printf 'CONVEX_SELF_HOSTED_ADMIN_KEY=%s\n' "$key" >>.env.tmp
  mv .env.tmp .env
  echo "Stored a new admin key in .env."
fi

docker compose run --rm --build deploy
docker compose up -d --build --wait
# Reads a value from .env without sourcing it (values may contain spaces or `<`).
setting() {
  value=$(grep -E "^$1=" .env | tail -n 1 | cut -d= -f2-)
  echo "${value:-$2}"
}
echo
echo "Studio:    http://localhost:$(setting STUDIO_PORT 3000)  (the first account to sign up owns the instance)"
echo "Dashboard: http://localhost:$(setting DASHBOARD_PORT 6791)  (log in with CONVEX_SELF_HOSTED_ADMIN_KEY)"
echo "APIs:      $(setting CONVEX_SITE_ORIGIN http://127.0.0.1:3211)/graphql, /rest/v1, /mcp"
