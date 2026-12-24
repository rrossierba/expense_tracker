#!/usr/bin/env bash
# Run every security check of the project and print a summary.
# Usage: ./scripts/security-scan.sh
# Exits with a non-zero status if any check reports a problem.
#
# Requirements: uv, npm, semgrep, gitleaks, trivy and a running Docker
# (brew install semgrep gitleaks trivy).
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

# `--pre-commit` alone only sees unstaged changes of tracked files: staged changes
# and new files (not ignored by git) need their own scan.
scan_uncommitted_secrets() {
  local status=0 file
  gitleaks git --pre-commit --staged --redact --no-banner . || status=1
  gitleaks git --pre-commit --redact --no-banner . || status=1
  while IFS= read -r -d '' file; do
    [ -f "$file" ] || continue
    gitleaks dir --redact --no-banner --log-level warn "$file" || status=1
  done < <(git ls-files --others --exclude-standard -z)
  return "$status"
}

run_check "gitleaks (secrets in uncommitted changes)" \
  scan_uncommitted_secrets

# --- Containers -------------------------------------------------------------
# No anonymous usage data to Aqua, no announcements in the output
export TRIVY_DISABLE_TELEMETRY=true TRIVY_SKIP_VERSION_CHECK=true

# Trivy does not read .gitignore: skip the local git worktrees (.claude) and
# the dependency and build folders.
run_check "trivy config (Dockerfile misconfigurations)" \
  trivy config --quiet --exit-code 1 \
    --skip-dirs .claude --skip-dirs '**/node_modules' --skip-dirs '**/.venv' \
    --skip-dirs '**/.next' .

# The production images are built from scratch with fresh base images
# (--pull): the scan covers the system packages and everything installed.
build_and_scan_image() {
  local service="$1"
  shift
  local image="expense-tracker-$service:security-scan"
  docker build --quiet --pull --target prod -t "$image" "$@" "$ROOT/$service" >/dev/null \
    && trivy image --quiet --exit-code 1 --scanners vuln,secret \
      --ignorefile "$ROOT/.trivyignore.yaml" "$image"
}

run_check "trivy image (backend production image)" \
  build_and_scan_image backend

run_check "trivy image (frontend production image)" \
  build_and_scan_image frontend \
    --build-arg NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1

# --- Summary ----------------------------------------------------------------
echo
echo "==> Summary"
printf '  %s\n' "${RESULTS[@]}"
exit "$FAILED"
