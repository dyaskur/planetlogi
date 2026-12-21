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
  ENC_DIR="$(dirname "$ENC_FILE")"
  CHECKSUM_BASE="$(basename "$CHECKSUM_FILE")"
  (cd "$ENC_DIR" && sha256sum -c "$CHECKSUM_BASE")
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
