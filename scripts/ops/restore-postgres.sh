#!/usr/bin/env bash
set -euo pipefail
umask 077

# PlanetLogi Safe Authenticated PostgreSQL Restore Script (ISSUE-26 / P5-INFRA-01)
#
# Usage:
#   BACKUP_ENCRYPTION_KEY_FILE=/path/to/key.txt \
#   TARGET_DATABASE_URL=postgres://user:pass@host:5432/planetlogi_dr_isolated \
#   EXPECTED_TARGET_DB=planetlogi_dr_isolated \
#   CREATE_ISOLATED_TARGET=1 \
#   ./restore-postgres.sh <backup.sql.gz.enc>
#
# Safety guarantees:
#   - Mandatory Encrypt-then-MAC (HMAC-SHA256) verification BEFORE decryption or DB writes.
#   - Rejects legacy ALLOW_UNVERIFIED_BACKUP=1 (authenticated integrity cannot be bypassed).
#   - Transport .sha256 sidecar hashes the explicitly selected archive only.
#   - Zero secrets in process arguments (PGPASSFILE mode 0600, OpenSSL -pass file:).
#   - Refuses system DBs (postgres, template0, template1) and mismatched EXPECTED_TARGET_DB.
#   - Refuses non-empty target DBs unless CONFIRM_DESTRUCTIVE_RESTORE="DESTROY:<db>".
#   - Restores inside a single PostgreSQL transaction (psql -X -v ON_ERROR_STOP=1).
#   - Automatically drops newly created isolated target DB if restore fails or is interrupted.

# Keep inputs available to this shell only. Clients receive a selected passfile.
export -n DATABASE_URL TARGET_DATABASE_URL PGPASSWORD PGPASSFILE BACKUP_ENCRYPTION_KEY BACKUP_ENCRYPTION_KEY_FILE
unset PGSERVICE PGSERVICEFILE PGSSLPASSWORD

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PL_LOG_PREFIX="restore"
# shellcheck source=scripts/ops/lib-postgres-backup.sh
source "${SCRIPT_DIR}/lib-postgres-backup.sh"

require_cmd openssl
require_cmd gunzip
require_cmd psql
require_cmd awk
require_cmd head
require_cmd tail
require_cmd cmp
require_cmd mktemp

ENC_FILE="${1:?Provide path to encrypted .sql.gz.enc backup file}"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"
: "${EXPECTED_TARGET_DB:?EXPECTED_TARGET_DB is required}"

if [ "${ALLOW_UNVERIFIED_BACKUP:-0}" = "1" ]; then
  die "ALLOW_UNVERIFIED_BACKUP=1 is no longer permitted: HMAC-SHA256 authentication cannot be bypassed (use ALLOW_MISSING_CHECKSUM=1 only when the optional .sha256 transport sidecar is absent)"
fi

if [ ! -f "$ENC_FILE" ] || [ ! -r "$ENC_FILE" ]; then
  die "Backup file not found or unreadable: ${ENC_FILE}"
fi

validate_db_name "$EXPECTED_TARGET_DB"
EXPECTED_DB_LOWER="$(printf '%s' "$EXPECTED_TARGET_DB" | tr '[:upper:]' '[:lower:]')"
case "$EXPECTED_DB_LOWER" in
  postgres|template0|template1)
    die "Refusing to restore into protected system database: ${EXPECTED_TARGET_DB}"
    ;;
esac

CREATE_ISOLATED_TARGET="${CREATE_ISOLATED_TARGET:-0}"
case "$CREATE_ISOLATED_TARGET" in
  0|1) ;;
  *) die "CREATE_ISOLATED_TARGET must be 0 or 1" ;;
esac

load_and_validate_encryption_key

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/planetlogi-restore.XXXXXX")"
chmod 700 "$WORK_DIR"

TGT_SANITIZED_URL=""
TGT_MAINT_SANITIZED_URL=""
TGT_PGPASSFILE=""
TGT_DBNAME=""
CREATED_TARGET_DB=0
RESTORE_SUCCEEDED=0
CLEANUP_DONE=0
ACTIVE_PID=""

run_psql() {
  local url="$1"
  shift
  if [ -n "$TGT_PGPASSFILE" ]; then
    env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
      PGPASSFILE="$TGT_PGPASSFILE" \
      psql -X "$url" "$@"
  else
    env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
      psql -X "$url" "$@"
  fi
}

cleanup() {
  local rc=$?
  if [ "$CLEANUP_DONE" -eq 1 ]; then
    return "$rc"
  fi
  CLEANUP_DONE=1
  if [ -n "$ACTIVE_PID" ]; then
    kill_process_tree "$ACTIVE_PID" TERM
    wait "$ACTIVE_PID" 2>/dev/null || true
    ACTIVE_PID=""
  fi
  # Roll back newly created isolated database BEFORE deleting WORK_DIR/PGPASSFILE.
  if [ "$CREATED_TARGET_DB" -eq 1 ] && [ "$RESTORE_SUCCEEDED" -eq 0 ] && [ -n "$TGT_MAINT_SANITIZED_URL" ]; then
    log_warn "Rolling back newly created isolated target database '${EXPECTED_TARGET_DB}'..."
    if ! run_psql "$TGT_MAINT_SANITIZED_URL" -v ON_ERROR_STOP=1 -v db="$EXPECTED_TARGET_DB" >/dev/null 2>&1 <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'db' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS "${EXPECTED_TARGET_DB}";
SQL
    then
      log_warn "Failed to drop isolated target database '${EXPECTED_TARGET_DB}'; manual cleanup may be required"
    else
      log_info "Rolled back (dropped) isolated target database '${EXPECTED_TARGET_DB}'"
    fi
  fi
  if [ -n "${WORK_DIR:-}" ] && [ -d "$WORK_DIR" ]; then
    rm -rf "$WORK_DIR"
  fi
  _PL_MASTER_KEY=""
  MAC_KEY_HEX=""
  return "$rc"
}

on_signal() {
  local sig_name="$1"
  local exit_code="$2"
  log_warn "Received SIG${sig_name}; aborting restore and rolling back..."
  if [ -n "$ACTIVE_PID" ]; then
    kill_process_tree "$ACTIVE_PID" TERM
    wait "$ACTIVE_PID" 2>/dev/null || true
    ACTIVE_PID=""
  fi
  exit "$exit_code"
}

trap cleanup EXIT
trap 'on_signal INT 130' INT
trap 'on_signal TERM 143' TERM

prepare_pg_connection "$TARGET_DATABASE_URL" "$WORK_DIR" "TGT" 1

if [ "$TGT_DBNAME" != "$EXPECTED_TARGET_DB" ]; then
  die "Target database mismatch: TARGET_DATABASE_URL points to '${TGT_DBNAME}', EXPECTED_TARGET_DB is '${EXPECTED_TARGET_DB}'"
fi

# Step A: Verify optional sidecar .sha256 transport manifest on explicitly selected archive.
CHECKSUM_FILE="${ENC_FILE}.sha256"
if [ -f "$CHECKSUM_FILE" ]; then
  verify_sha256_manifest "$ENC_FILE" "$CHECKSUM_FILE"
elif [ "${ALLOW_MISSING_CHECKSUM:-0}" = "1" ]; then
  log_warn "Sidecar checksum file ${CHECKSUM_FILE} is absent (ALLOW_MISSING_CHECKSUM=1); mandatory HMAC-SHA256 verification will still run"
else
  die "Missing sidecar checksum file ${CHECKSUM_FILE} (set ALLOW_MISSING_CHECKSUM=1 only if transport manifest is absent; HMAC-SHA256 verification remains mandatory)"
fi

# Step B: Stage archive to eliminate TOCTOU and verify authenticated envelope BEFORE decryption or DB access.
STAGED_ARCHIVE="${WORK_DIR}/archive.enc"
cp "$ENC_FILE" "$STAGED_ARCHIVE"
chmod 600 "$STAGED_ARCHIVE"

ACTUAL_SIZE="$(file_size_bytes "$STAGED_ARCHIVE")"
if [ "$ACTUAL_SIZE" -lt 160 ]; then
  die "Archive is too small or corrupted (${ACTUAL_SIZE} bytes)"
fi

HDR_LINE1="" HDR_LINE2="" HDR_LINE3="" HDR_LINE4="" HDR_LINE5="" HDR_LINE6="" HDR_LINE7=""
exec 3<"$STAGED_ARCHIVE"
IFS= read -r HDR_LINE1 <&3 || die "Malformed archive header (missing magic line)"
IFS= read -r HDR_LINE2 <&3 || die "Malformed archive header (missing CIPHER line)"
IFS= read -r HDR_LINE3 <&3 || die "Malformed archive header (missing KDF line)"
IFS= read -r HDR_LINE4 <&3 || die "Malformed archive header (missing ITER line)"
IFS= read -r HDR_LINE5 <&3 || die "Malformed archive header (missing SALT line)"
IFS= read -r HDR_LINE6 <&3 || die "Malformed archive header (missing CIPHERTEXT_BYTES line)"
IFS= read -r HDR_LINE7 <&3 || die "Malformed archive header (missing MAC line)"
exec 3<&-

[ "$HDR_LINE1" = "$PL_ARCHIVE_MAGIC" ] || die "Unsupported or corrupted backup format (expected ${PL_ARCHIVE_MAGIC})"
[ "$HDR_LINE2" = "CIPHER=${PL_CIPHER}" ] || die "Unsupported cipher in backup header: ${HDR_LINE2}"
[ "$HDR_LINE3" = "KDF=${PL_KDF}" ] || die "Unsupported KDF in backup header: ${HDR_LINE3}"

if ! [[ "$HDR_LINE4" =~ ^ITER=([0-9]+)$ ]]; then
  die "Malformed ITER field in backup header"
fi
PBKDF2_ITER="${BASH_REMATCH[1]}"
validate_pbkdf2_iter "$PBKDF2_ITER"

if ! [[ "$HDR_LINE5" =~ ^SALT=([0-9a-f]{32})$ ]]; then
  die "Malformed SALT field in backup header"
fi
SALT_HEX="${BASH_REMATCH[1]}"
ENC_SALT_HEX="${SALT_HEX:0:16}"

if ! [[ "$HDR_LINE6" =~ ^CIPHERTEXT_BYTES=([0-9]+)$ ]]; then
  die "Malformed CIPHERTEXT_BYTES field in backup header"
fi
DECLARED_CT_BYTES="${BASH_REMATCH[1]}"
if [ "$DECLARED_CT_BYTES" -lt "$PL_MIN_CIPHERTEXT_BYTES" ]; then
  die "Invalid CIPHERTEXT_BYTES in backup header (${DECLARED_CT_BYTES})"
fi

if ! [[ "$HDR_LINE7" =~ ^MAC=([0-9a-f]{64})$ ]]; then
  die "Malformed MAC field in backup header"
fi
EXPECTED_MAC="${BASH_REMATCH[1]}"

AUTH_HEADER_FILE="${WORK_DIR}/auth_header.txt"
FULL_HEADER_FILE="${WORK_DIR}/full_header.txt"
{
  printf '%s\n' "$HDR_LINE1"
  printf '%s\n' "$HDR_LINE2"
  printf '%s\n' "$HDR_LINE3"
  printf '%s\n' "$HDR_LINE4"
  printf '%s\n' "$HDR_LINE5"
  printf '%s\n' "$HDR_LINE6"
} > "$AUTH_HEADER_FILE"
{
  cat "$AUTH_HEADER_FILE"
  printf '%s\n' "$HDR_LINE7"
} > "$FULL_HEADER_FILE"
chmod 600 "$AUTH_HEADER_FILE" "$FULL_HEADER_FILE"

FULL_HDR_BYTES="$(file_size_bytes "$FULL_HEADER_FILE")"
if ! LC_ALL=C head -c "$FULL_HDR_BYTES" "$STAGED_ARCHIVE" | cmp -s - "$FULL_HEADER_FILE"; then
  die "Archive header failed exact canonical byte verification (possible CR/NUL tampering)"
fi

EXPECTED_TOTAL_BYTES=$((FULL_HDR_BYTES + DECLARED_CT_BYTES))
if [ "$ACTUAL_SIZE" -ne "$EXPECTED_TOTAL_BYTES" ]; then
  die "Archive length mismatch: actual=${ACTUAL_SIZE} bytes, header expects=${EXPECTED_TOTAL_BYTES} bytes"
fi

CIPHERTEXT_FILE="${WORK_DIR}/ciphertext.bin"
LC_ALL=C tail -c +"$((FULL_HDR_BYTES + 1))" "$STAGED_ARCHIVE" > "$CIPHERTEXT_FILE"
chmod 600 "$CIPHERTEXT_FILE"

EXTRACTED_CT_BYTES="$(file_size_bytes "$CIPHERTEXT_FILE")"
if [ "$EXTRACTED_CT_BYTES" -ne "$DECLARED_CT_BYTES" ]; then
  die "Extracted ciphertext size mismatch: got=${EXTRACTED_CT_BYTES}, expected=${DECLARED_CT_BYTES}"
fi

# Verify AES-256-CBC block alignment (OpenSSL `-S <salt>` emits raw ciphertext without Salted__ prefix;
# ENC_SALT_HEX is bound in the HMAC-authenticated header and passed explicitly on decrypt).
if [ $((DECLARED_CT_BYTES % 16)) -ne 0 ]; then
  die "Ciphertext length (${DECLARED_CT_BYTES}) is not a valid AES-256-CBC block multiple"
fi

MAC_KEY_HEX="$(derive_mac_key_hex "$SALT_HEX" "$PBKDF2_ITER" "$WORK_DIR")"
COMPUTED_MAC="$(hmac_sha256_streams "$MAC_KEY_HEX" "$WORK_DIR" "$AUTH_HEADER_FILE" "$CIPHERTEXT_FILE")"
MAC_KEY_HEX=""

if ! constant_time_hex_eq "$COMPUTED_MAC" "$EXPECTED_MAC"; then
  die "HMAC-SHA256 authentication failed: wrong key or tampered archive (refusing to decrypt or touch database)"
fi
log_info "HMAC-SHA256 authentication verified (Encrypt-then-MAC OK)"

# Drop staged duplicate early to conserve disk space.
rm -f "$STAGED_ARCHIVE" "$AUTH_HEADER_FILE" "$FULL_HEADER_FILE"

# Step C: Verify target database isolation / non-destructive safety.
REPLACE_PREAMBLE=""
if [ "$CREATE_ISOLATED_TARGET" -eq 1 ]; then
  log_info "Checking isolated target database '${EXPECTED_TARGET_DB}' does not already exist..."
  DB_EXISTS="$(run_psql "$TGT_MAINT_SANITIZED_URL" -At -v ON_ERROR_STOP=1 -v db="$EXPECTED_TARGET_DB" <<'SQL'
SELECT 1 FROM pg_database WHERE datname = :'db';
SQL
)"
  if [ "$DB_EXISTS" = "1" ]; then
    die "Target database '${EXPECTED_TARGET_DB}' already exists; refusing to overwrite in CREATE_ISOLATED_TARGET=1 mode"
  fi
  log_info "Creating isolated target database '${EXPECTED_TARGET_DB}'..."
  run_psql "$TGT_MAINT_SANITIZED_URL" -v ON_ERROR_STOP=1 >/dev/null <<SQL
CREATE DATABASE "${EXPECTED_TARGET_DB}";
SQL
  CREATED_TARGET_DB=1
fi

ACTUAL_DB="$(run_psql "$TGT_SANITIZED_URL" -At -v ON_ERROR_STOP=1 -c "SELECT current_database();" </dev/null)"
if [ "$ACTUAL_DB" != "$EXPECTED_TARGET_DB" ]; then
  die "Connected database '${ACTUAL_DB}' does not match EXPECTED_TARGET_DB '${EXPECTED_TARGET_DB}'"
fi

if [ "$CREATE_ISOLATED_TARGET" -eq 0 ]; then
  OBJ_COUNT="$(run_psql "$TGT_SANITIZED_URL" -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT (
  SELECT count(*)
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
) + (
  SELECT count(*)
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
);
SQL
)"
  if ! [[ "$OBJ_COUNT" =~ ^[0-9]+$ ]]; then
    die "Failed to inspect existing object count in '${EXPECTED_TARGET_DB}'"
  fi
  if [ "$OBJ_COUNT" -gt 0 ]; then
    REQUIRED_CONFIRM="DESTROY:${EXPECTED_TARGET_DB}"
    if [ "${CONFIRM_DESTRUCTIVE_RESTORE:-}" != "$REQUIRED_CONFIRM" ]; then
      die "Target database '${EXPECTED_TARGET_DB}' is not empty (${OBJ_COUNT} user objects). Refusing destructive restore; use CREATE_ISOLATED_TARGET=1 with a new DB name, or explicitly set CONFIRM_DESTRUCTIVE_RESTORE='${REQUIRED_CONFIRM}'"
    fi
    log_warn "Confirmed destructive replace of '${EXPECTED_TARGET_DB}' (${OBJ_COUNT} user objects); dropping schemas inside the restore transaction..."
    DROP_STMTS="$(run_psql "$TGT_SANITIZED_URL" -At -v ON_ERROR_STOP=1 <<'SQL'
SELECT 'DROP SCHEMA IF EXISTS ' || quote_ident(nspname) || ' CASCADE;'
FROM pg_namespace
WHERE nspname NOT IN ('pg_catalog', 'information_schema')
  AND nspname NOT LIKE 'pg_toast%'
  AND nspname NOT LIKE 'pg_temp_%'
ORDER BY nspname;
SQL
)"
    REPLACE_PREAMBLE="${DROP_STMTS}"$'\n'"CREATE SCHEMA public;"$'\n'
  fi
fi

# Step D: Decrypt and restore inside a single transaction (zero plaintext SQL on disk).
ENC_PASS_FILE="${WORK_DIR}/enc.pass"
write_domain_passfile "enc" "$SALT_HEX" "$ENC_PASS_FILE"
_PL_MASTER_KEY=""
unset BACKUP_ENCRYPTION_KEY BACKUP_ENCRYPTION_KEY_FILE PGPASSWORD || true

log_info "Decrypting and restoring into isolated target '${EXPECTED_TARGET_DB}' (single transaction, ON_ERROR_STOP=1)..."

(
  set -euo pipefail
  umask 077
  {
    # Recheck the actual writer connection before any schema changes.
    cat <<'SQL' || exit 1
BEGIN;
SELECT current_database() = :'expected' AS correct_target \gset
\if :correct_target
\else
DO $$ BEGIN RAISE EXCEPTION 'Unexpected restore database'; END $$;
\endif
SQL
    if [ -n "$REPLACE_PREAMBLE" ]; then
      printf '%s' "$REPLACE_PREAMBLE" || exit 1
    fi
    openssl enc -d -aes-256-cbc -pbkdf2 -iter "$PBKDF2_ITER" -md sha256 \
      -S "$ENC_SALT_HEX" \
      -in "$CIPHERTEXT_FILE" \
      -pass "file:${ENC_PASS_FILE}" \
      | gunzip -c || exit 1
    # EOF without COMMIT closes the connection with the transaction open.
    printf '\nCOMMIT;\n'
  } | run_psql "$TGT_SANITIZED_URL" -v expected="$EXPECTED_TARGET_DB" -v ON_ERROR_STOP=1 >/dev/null
) &
ACTIVE_PID=$!
RESTORE_RC=0
wait "$ACTIVE_PID" || RESTORE_RC=$?
ACTIVE_PID=""

rm -f "$ENC_PASS_FILE" "$CIPHERTEXT_FILE"

if [ "$RESTORE_RC" -ne 0 ]; then
  die "Transactional restore failed with exit code ${RESTORE_RC} (all changes rolled back)"
fi

RESTORE_SUCCEEDED=1

# Step E: Post-restore sanity check.
SANITY="$(run_psql "$TGT_SANITIZED_URL" -At -v ON_ERROR_STOP=1 -c "SELECT current_database() || '|' || count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema');" </dev/null)"
RESTORED_DB="${SANITY%%|*}"
RESTORED_TABLES="${SANITY##*|}"
log_info "Restore succeeded cleanly: database=${RESTORED_DB}, tables=${RESTORED_TABLES}"
