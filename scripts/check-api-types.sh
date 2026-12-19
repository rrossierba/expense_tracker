#!/usr/bin/env bash
# Fails if frontend/types/generated.ts is out of date with the backend's
# OpenAPI schema. The schema is exported from the app, no server needed.
#   ./scripts/check-api-types.sh          check
#   ./scripts/check-api-types.sh --write  regenerate the file
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Importing the app needs a SECRET_KEY; this throwaway one is never used to sign
(cd "$ROOT/backend" && SECRET_KEY="openapi-export-only-$(date +%s%N)" ENVIRONMENT=development \
  uv run python -c "import json; from src.main import app; print(json.dumps(app.openapi()))") \
  >"$TMP/openapi.json"

(cd "$ROOT/frontend" && npx --no-install openapi-typescript "$TMP/openapi.json" -o "$TMP/generated.ts" >/dev/null)

if [[ "${1:-}" == "--write" ]]; then
  cp "$TMP/generated.ts" "$ROOT/frontend/types/generated.ts"
  echo "frontend/types/generated.ts regenerated"
elif diff -u "$ROOT/frontend/types/generated.ts" "$TMP/generated.ts" >"$TMP/diff.txt"; then
  echo "frontend/types/generated.ts is up to date"
else
  head -40 "$TMP/diff.txt"
  echo "frontend/types/generated.ts is out of date: run ./scripts/check-api-types.sh --write" >&2
  exit 1
fi
