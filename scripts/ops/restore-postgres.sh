#!/usr/bin/env bash
set -euo pipefail

# PlanetLogi Disaster Recovery PostgreSQL Restore Script (P5-INFRA-01)
# Usage: BACKUP_ENCRYPTION_KEY=... TARGET_DATABASE_URL=... ./restore-postgres.sh <backup.sql.gz.enc>
ENC_FILE="${1:?Provide path to encrypted .sql.gz.enc backup file}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY must be set and non-empty}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"

if [ ! -f "$ENC_FILE" ]; then
  echo "[restore] Backup file not found: $ENC_FILE" >&2
  exit 1
fi

CHECKSUM_FILE="${ENC_FILE}.sha256"
if [ -f "$CHECKSUM_FILE" ]; then
  echo "[restore] Verifying SHA-256 checksum..."
  EXPECTED_HASH="$(awk 'NR==1 { print $1 }' "$CHECKSUM_FILE")"
  # Strip optional GNU sha256sum leading backslash escape from legacy manifests
  EXPECTED_HASH="${EXPECTED_HASH#\\}"
  MANIFEST_PATH="$(awk 'NR==1 { sub(/^[^ \t]+[ \t]+\*?/, ""); print }' "$CHECKSUM_FILE")"
  ENC_BASE="$(basename "$ENC_FILE")"
  if [ -z "$EXPECTED_HASH" ] || [ "$(basename "$MANIFEST_PATH")" != "$ENC_BASE" ]; then
    echo "[restore] Checksum manifest does not match archive ${ENC_BASE}" >&2
    exit 1
  fi
  # Hash through stdin to avoid GNU sha256sum filename-escaping prefixes on paths
  # containing backslashes, while supporting both legacy path-bearing and basename manifests.
  ACTUAL_HASH="$(sha256sum < "$ENC_FILE" | awk '{ print $1 }')"
  if [ "$ACTUAL_HASH" != "$EXPECTED_HASH" ]; then
    echo "[restore] SHA-256 checksum mismatch for ${ENC_FILE}" >&2
    exit 1
  fi
  echo "${ENC_BASE}: OK"
elif [ "${ALLOW_UNVERIFIED_BACKUP:-0}" != "1" ]; then
  echo "[restore] Missing checksum file ${CHECKSUM_FILE} (set ALLOW_UNVERIFIED_BACKUP=1 to bypass)" >&2
  exit 1
fi

echo "[restore] Decrypting and restoring into TARGET_DATABASE_URL..."
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 \
  -in "$ENC_FILE" \
  -pass env:BACKUP_ENCRYPTION_KEY \
  | gunzip -c \
  | psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1

echo "[restore] Disaster recovery restore succeeded cleanly!"
