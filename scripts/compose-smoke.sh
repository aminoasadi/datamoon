#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
project="datamoon-smoke-$(openssl rand -hex 5)"
temp_dir=$(mktemp -d)
cleanup() {
  local status=$?
  if (( status != 0 )); then compose ps >&2; compose logs --tail=80 >&2; fi
  compose down --volumes >&2 || true
  rm -rf "$temp_dir"
}
compose() { docker compose --env-file "$temp_dir/compose.env" -p "$project" "$@"; }
trap cleanup EXIT

image=${DATAMOON_SMOKE_IMAGE:-"$project:local"}
port=${DATAMOON_SMOKE_PORT:-44175}
unset DATAMOON_KEY DATAMOON_PORT DATAMOON_IMAGE DATAMOON_PUBLIC_ORIGIN
umask 077
cat > "$temp_dir/compose.env" <<CONFIG
DATAMOON_KEY=$(openssl rand -hex 32)
DATAMOON_PORT=$port
DATAMOON_IMAGE=$image
DATAMOON_PUBLIC_ORIGIN=
CONFIG
if [[ -n ${DATAMOON_SMOKE_IMAGE:-} ]]; then
  compose pull
  compose up --no-build --wait --wait-timeout 90
else
  compose up --build --wait --wait-timeout 90
fi

export DATAMOON_SMOKE_URL="http://127.0.0.1:$port"
export DATAMOON_SMOKE_STATE="$temp_dir/state.json"
npm run test:integration
compose stop app
compose up --no-build --wait --wait-timeout 90
node scripts/check-dashboard-persistence.mjs
compose exec -T workspace-db pg_dump -U datamoon -d datamoon -Fc > "$temp_dir/workspace.dump"
compose exec -T workspace-db createdb -U datamoon datamoon_restore_check
compose exec -T workspace-db pg_restore -U datamoon -d datamoon_restore_check --exit-on-error < "$temp_dir/workspace.dump"
restored=$(compose exec -T workspace-db psql -U datamoon -d datamoon_restore_check -Atc "SELECT count(*) FROM questions q JOIN collections c ON c.id = q.collection_id WHERE q.on_dashboard AND c.name = 'Team analytics'")
[[ "$restored" == 2 ]]
printf 'Compose smoke, restart persistence, and backup restore passed.\n'
