#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "=== Syntax check: bash -n ==="
cd "$REPO_ROOT"
for script in scripts/ops/*.sh tests/ops/*.sh; do
  bash -n "$script"
done
echo "bash -n OK"

if command -v shellcheck >/dev/null 2>&1; then
  echo "=== Static analysis: shellcheck ==="
  # Check the shared library through both callers so its constants have consumers.
  shellcheck -x scripts/ops/{backup,restore}-postgres.sh tests/ops/*.sh
  echo "shellcheck OK"
else
  echo "=== shellcheck not installed; skipped ==="
fi

echo ""
echo "=== Running backup/restore security & failure-path suite ==="
"${REPO_ROOT}/tests/ops/test-backup-restore-security.sh"

echo ""
echo "=== Running staged PostgreSQL 16 backup/tamper/restore drill ==="
"${REPO_ROOT}/tests/ops/test-postgres16-drill.sh"
