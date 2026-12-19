#!/usr/bin/env bash
# Run every security check of the project and print a summary.
# Usage: ./scripts/security-scan.sh
# Exits with a non-zero status if any check reports a problem.
#
# Requirements: uv, npm, semgrep, gitleaks (brew install semgrep gitleaks).
# The list of tools and why each one is used is in README.md ("Security tools").

set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

declare -a RESULTS=()
FAILED=0

run_check() {
  local name="$1"
  shift
  echo
  echo "==> $name"
  if "$@"; then
    RESULTS+=("PASS  $name")
  else
    RESULTS+=("FAIL  $name")
    FAILED=1
  fi
}

# --- Backend (Python) -------------------------------------------------------
cd "$ROOT/backend" || exit 1

run_check "bandit (Python SAST)" \
  uv run bandit -c pyproject.toml -r src -q

uv export --no-dev --format requirements-txt -q > "$TMP_DIR/requirements.txt"
run_check "pip-audit (Python dependencies)" \
  uv run pip-audit -r "$TMP_DIR/requirements.txt" --disable-pip

# --- Frontend (TypeScript) --------------------------------------------------
cd "$ROOT/frontend" || exit 1

run_check "eslint + eslint-plugin-security (TypeScript SAST)" \
  npx eslint

run_check "npm audit (npm dependencies)" \
  npm audit --audit-level=low

# --- Whole repository -------------------------------------------------------
cd "$ROOT" || exit 1

run_check "semgrep (multi-language SAST)" \
  semgrep scan --metrics=off --error --quiet \
    --config p/python --config p/typescript --config p/react \
    --config p/nextjs --config p/owasp-top-ten --config p/dockerfile \
    --exclude node_modules --exclude .venv --exclude .next \
    --exclude frontend/types/generated.ts

run_check "gitleaks (secrets in git history)" \
  gitleaks git --redact --no-banner .

run_check "gitleaks (secrets in uncommitted changes)" \
  gitleaks git --pre-commit --redact --no-banner .

# --- Summary ----------------------------------------------------------------
echo
echo "==> Summary"
printf '  %s\n' "${RESULTS[@]}"
exit "$FAILED"
