#!/usr/bin/env bash
set -euo pipefail
umask 077

# PlanetLogi Encrypted Daily PostgreSQL Backup Script (P5-INFRA-01)
# Requires: DATABASE_URL, BACKUP_ENCRYPTION_KEY (non-empty)
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY must be set and non-empty}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="${BACKUP_DIR:-/tmp/planetlogi-backups}"
mkdir -p "$OUT_DIR"

ENC_FILE="${OUT_DIR}/planetlogi-${TIMESTAMP}.sql.gz.enc"
TMP_ENC_FILE="${ENC_FILE}.tmp.$$"
cleanup() {
  rm -f "$TMP_ENC_FILE"
}
trap cleanup EXIT

echo "[backup] Streaming encrypted PostgreSQL dump (AES-256-CBC + PBKDF2, zero plaintext on disk)..."
pg_dump "$DATABASE_URL" --no-owner --no-acl \
  | gzip -9 \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
      -out "$TMP_ENC_FILE" \
      -pass env:BACKUP_ENCRYPTION_KEY

mv "$TMP_ENC_FILE" "$ENC_FILE"
(cd "$OUT_DIR" && sha256sum "$(basename "$ENC_FILE")") > "${ENC_FILE}.sha256"
echo "[backup] Encrypted archive ready: ${ENC_FILE}"
