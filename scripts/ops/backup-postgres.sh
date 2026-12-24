#!/usr/bin/env bash
set -euo pipefail
umask 077

# PlanetLogi Authenticated Encrypted PostgreSQL Backup Script (ISSUE-26 / P5-INFRA-01)
#
# Format: PLANETLOGI-PG-BACKUP-V2 (Encrypt-then-MAC: AES-256-CBC + HMAC-SHA256
#         with domain-separated PBKDF2-HMAC-SHA256 derived keys; zero plaintext on disk).
#
# Required:
#   DATABASE_URL                 postgres:// or postgresql:// URI
#   BACKUP_ENCRYPTION_KEY_FILE   (preferred, mode 0600) OR BACKUP_ENCRYPTION_KEY
#
# Off-host storage:
#   BACKUP_OFFHOST_MODE          required (default) | dry-run | local-only
#   BACKUP_OFFHOST_TARGET        s3://<bucket>/<prefix> | rclone:<remote>:<path>
#                                | dir:<absolute-path> | hook:<executable-path>
#
# Optional:
#   BACKUP_DIR                   local archive directory (default: /tmp/planetlogi-backups)
#   BACKUP_PBKDF2_ITER           100000..2000000 (default: 600000)
#   BACKUP_TIMESTAMP             deterministic override (YYYYMMDDTHHMMSSZ)
#   BACKUP_RETENTION_DAYS        days to keep beyond MIN_KEEP (default: 14)
#   BACKUP_RETENTION_MIN_KEEP    minimum newest archives retained (default: 3)
#   BACKUP_RETENTION_COUNT       optional max archive count (respects MIN_KEEP)
#   BACKUP_S3_ENDPOINT_URL       optional S3-compatible endpoint (e.g. Cloudflare R2)

# Keep inputs available to this shell only. Clients receive a selected passfile.
export -n DATABASE_URL TARGET_DATABASE_URL PGPASSWORD PGPASSFILE BACKUP_ENCRYPTION_KEY BACKUP_ENCRYPTION_KEY_FILE
unset PGSERVICE PGSERVICEFILE PGSSLPASSWORD

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PL_LOG_PREFIX="backup"
# shellcheck source=scripts/ops/lib-postgres-backup.sh
source "${SCRIPT_DIR}/lib-postgres-backup.sh"

require_cmd pg_dump
require_cmd gzip
require_cmd openssl
require_cmd awk
require_cmd mktemp

: "${DATABASE_URL:?DATABASE_URL is required}"

load_and_validate_encryption_key

PBKDF2_ITER="${BACKUP_PBKDF2_ITER:-$PL_DEFAULT_PBKDF2_ITER}"
validate_pbkdf2_iter "$PBKDF2_ITER"

OFFHOST_MODE="${BACKUP_OFFHOST_MODE:-required}"
OFFHOST_TARGET="${BACKUP_OFFHOST_TARGET:-}"
OFFHOST_SCHEME=""
OFFHOST_DEST=""

case "$OFFHOST_MODE" in
  required|dry-run|local-only) ;;
  *)
    die "Invalid BACKUP_OFFHOST_MODE '${OFFHOST_MODE}' (expected: required, dry-run, or local-only)"
    ;;
esac

validate_offhost_target() {
  local target="$1"
  local mode="$2"
  case "$target" in
    s3://*)
      OFFHOST_SCHEME="s3"
      OFFHOST_DEST="${target#s3://}"
      if [ -z "$OFFHOST_DEST" ] || [[ "$OFFHOST_DEST" == /* ]]; then
        die "Invalid s3:// BACKUP_OFFHOST_TARGET (expected s3://<bucket>/<prefix>)"
      fi
      if [[ "$OFFHOST_DEST" == *[[:cntrl:]]* ]]; then
        die "Invalid control character in BACKUP_OFFHOST_TARGET"
      fi
      if [ "$mode" = "required" ]; then
        require_cmd aws
      fi
      ;;
    rclone:*)
      OFFHOST_SCHEME="rclone"
      OFFHOST_DEST="${target#rclone:}"
      if ! [[ "$OFFHOST_DEST" =~ ^[^:[:space:]]+:.*$ ]]; then
        die "Invalid rclone: BACKUP_OFFHOST_TARGET (expected rclone:<remote>:<path>)"
      fi
      if [ "$mode" = "required" ]; then
        require_cmd rclone
      fi
      ;;
    dir:*)
      OFFHOST_SCHEME="dir"
      OFFHOST_DEST="${target#dir:}"
      if [[ "$OFFHOST_DEST" != /* ]]; then
        die "Invalid dir: BACKUP_OFFHOST_TARGET (must be an absolute path)"
      fi
      local norm_dest="${OFFHOST_DEST%/}"
      case "$norm_dest" in
        ""|"/tmp"|"/var/tmp")
          die "Refusing shared world-writable root directory as off-host target: ${OFFHOST_DEST}"
          ;;
      esac
      ;;
    hook:*)
      OFFHOST_SCHEME="hook"
      OFFHOST_DEST="${target#hook:}"
      if [[ "$OFFHOST_DEST" != /* ]]; then
        die "Invalid hook: BACKUP_OFFHOST_TARGET (must be an absolute executable path)"
      fi
      if [ "$mode" = "required" ]; then
        if [ ! -f "$OFFHOST_DEST" ] || [ ! -x "$OFFHOST_DEST" ]; then
          die "Off-host hook is missing or not executable: ${OFFHOST_DEST}"
        fi
        local hmode
        hmode="$(file_mode_octal "$OFFHOST_DEST")" || die "Unable to inspect permissions of off-host hook"
        if (( (8#$hmode & 002) != 0 )); then
          die "Off-host hook must not be world-writable (mode ${hmode}): ${OFFHOST_DEST}"
        fi
      fi
      ;;
    *)
      die "Unsupported BACKUP_OFFHOST_TARGET scheme (expected s3://, rclone:, dir:, or hook:)"
      ;;
  esac
}

if [ "$OFFHOST_MODE" = "required" ]; then
  if [ -z "$OFFHOST_TARGET" ]; then
    die "BACKUP_OFFHOST_TARGET is required when BACKUP_OFFHOST_MODE=required (configure s3://, rclone:, dir:, or hook:, or explicitly set BACKUP_OFFHOST_MODE=dry-run or local-only)"
  fi
  validate_offhost_target "$OFFHOST_TARGET" "$OFFHOST_MODE"
elif [ "$OFFHOST_MODE" = "dry-run" ]; then
  if [ -z "$OFFHOST_TARGET" ]; then
    die "BACKUP_OFFHOST_TARGET is required when BACKUP_OFFHOST_MODE=dry-run (no off-host target configured)"
  fi
  validate_offhost_target "$OFFHOST_TARGET" "$OFFHOST_MODE"
else
  log_warn "BACKUP_OFFHOST_MODE=local-only: archive will NOT be replicated off-host"
fi

RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
RETENTION_MIN_KEEP="${BACKUP_RETENTION_MIN_KEEP:-3}"
RETENTION_COUNT="${BACKUP_RETENTION_COUNT:-}"

is_positive_int "$RETENTION_DAYS" || die "BACKUP_RETENTION_DAYS must be a positive integer"
is_positive_int "$RETENTION_MIN_KEEP" || die "BACKUP_RETENTION_MIN_KEEP must be a positive integer"
if [ -n "$RETENTION_COUNT" ]; then
  is_positive_int "$RETENTION_COUNT" || die "BACKUP_RETENTION_COUNT must be a positive integer"
fi

TIMESTAMP="${BACKUP_TIMESTAMP:-$(date -u +%Y%m%dT%H%M%SZ)}"
if ! [[ "$TIMESTAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ ]]; then
  die "Invalid BACKUP_TIMESTAMP '${TIMESTAMP}' (expected YYYYMMDDTHHMMSSZ)"
fi

OUT_DIR="${BACKUP_DIR:-/tmp/planetlogi-backups}"
NORM_OUT_DIR="${OUT_DIR%/}"
case "$NORM_OUT_DIR" in
  ""|"/tmp"|"/var/tmp")
    die "Refusing shared world-writable root directory as BACKUP_DIR: ${OUT_DIR}"
    ;;
esac

mkdir -p "$OUT_DIR"
chmod 700 "$OUT_DIR"

OUT_DIR_MODE="$(file_mode_octal "$OUT_DIR")" || die "Unable to inspect BACKUP_DIR permissions"
if (( (8#$OUT_DIR_MODE & 077) != 0 )); then
  die "BACKUP_DIR must not be group/world-accessible (mode ${OUT_DIR_MODE}): ${OUT_DIR}"
fi

ENC_BASE="planetlogi-${TIMESTAMP}.sql.gz.enc"
ENC_FILE="${OUT_DIR}/${ENC_BASE}"
CHECKSUM_FILE="${ENC_FILE}.sha256"

if [ -e "$ENC_FILE" ] || [ -e "$CHECKSUM_FILE" ]; then
  die "Backup archive already exists for timestamp ${TIMESTAMP}: ${ENC_FILE}"
fi

WORK_DIR="$(mktemp -d "${OUT_DIR}/.planetlogi-work.XXXXXX")"
chmod 700 "$WORK_DIR"

ACTIVE_PID=""
CLEANUP_DONE=0
BACKUP_COMMITTED=0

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
  if [ -n "${WORK_DIR:-}" ] && [ -d "$WORK_DIR" ]; then
    rm -rf "$WORK_DIR"
  fi
  if [ -n "$OFFHOST_STAGE" ]; then
    rm -rf -- "$OFFHOST_STAGE"
  fi
  if [ "$BACKUP_COMMITTED" -eq 0 ]; then
    rm -f "${OUT_DIR}/${ENC_BASE}.tmp"* "${OUT_DIR}/${ENC_BASE}.sha256.tmp"* 2>/dev/null || true
  fi
  _PL_MASTER_KEY=""
  MAC_KEY_HEX=""
  return "$rc"
}

on_signal() {
  local sig_name="$1"
  local exit_code="$2"
  log_warn "Received SIG${sig_name}; aborting backup and cleaning up temporary data..."
  if [ -n "$ACTIVE_PID" ]; then
    kill_process_tree "$ACTIVE_PID" TERM
    wait "$ACTIVE_PID" 2>/dev/null || true
    ACTIVE_PID=""
  fi
  exit "$exit_code"
}

OFFHOST_STAGE=""
trap cleanup EXIT
trap 'on_signal INT 130' INT
trap 'on_signal TERM 143' TERM

prepare_pg_connection "$DATABASE_URL" "$WORK_DIR" "SRC" 0

SALT_HEX="$(openssl rand -hex 16 | tr '[:upper:]' '[:lower:]')"
if ! [[ "$SALT_HEX" =~ ^[0-9a-f]{32}$ ]]; then
  die "Failed to generate random salt via OpenSSL"
fi
ENC_SALT_HEX="${SALT_HEX:0:16}"

ENC_PASS_FILE="${WORK_DIR}/enc.pass"
write_domain_passfile "enc" "$SALT_HEX" "$ENC_PASS_FILE"

CIPHERTEXT_FILE="${WORK_DIR}/ciphertext.bin"
touch "$CIPHERTEXT_FILE"
chmod 600 "$CIPHERTEXT_FILE"

log_info "Streaming encrypted PostgreSQL dump (AES-256-CBC + Encrypt-then-MAC HMAC-SHA256, PBKDF2 ${PBKDF2_ITER} iter, zero plaintext on disk)..."

# Run pipeline in a monitored subshell so SIGINT/SIGTERM cleanly stops all stages.
(
  set -euo pipefail
  umask 077
  if [ -n "$SRC_PGPASSFILE" ]; then
    env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
      PGPASSFILE="$SRC_PGPASSFILE" \
      pg_dump "$SRC_SANITIZED_URL" --no-owner --no-acl \
      | gzip -9 \
      | openssl enc -aes-256-cbc -pbkdf2 -iter "$PBKDF2_ITER" -md sha256 \
          -S "$ENC_SALT_HEX" -pass "file:${ENC_PASS_FILE}" \
          -out "$CIPHERTEXT_FILE"
  else
    env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
      pg_dump "$SRC_SANITIZED_URL" --no-owner --no-acl \
      | gzip -9 \
      | openssl enc -aes-256-cbc -pbkdf2 -iter "$PBKDF2_ITER" -md sha256 \
          -S "$ENC_SALT_HEX" -pass "file:${ENC_PASS_FILE}" \
          -out "$CIPHERTEXT_FILE"
  fi
) &
ACTIVE_PID=$!
PIPELINE_RC=0
wait "$ACTIVE_PID" || PIPELINE_RC=$?
ACTIVE_PID=""

# Immediately erase credential files once pg_dump + openssl finish.
rm -f "$ENC_PASS_FILE"
if [ -n "$SRC_PGPASSFILE" ] && [[ "$SRC_PGPASSFILE" == "${WORK_DIR}/"* ]]; then
  rm -f "$SRC_PGPASSFILE"
fi

if [ "$PIPELINE_RC" -ne 0 ]; then
  die "Encrypted backup pipeline failed with exit code ${PIPELINE_RC}"
fi

CIPHERTEXT_BYTES="$(file_size_bytes "$CIPHERTEXT_FILE")"
if ! is_positive_int "$CIPHERTEXT_BYTES" || [ "$CIPHERTEXT_BYTES" -lt "$PL_MIN_CIPHERTEXT_BYTES" ]; then
  die "Encrypted ciphertext is unexpectedly small (${CIPHERTEXT_BYTES} bytes)"
fi

AUTH_HEADER_FILE="${WORK_DIR}/auth_header.txt"
{
  printf '%s\n' "$PL_ARCHIVE_MAGIC"
  printf 'CIPHER=%s\n' "$PL_CIPHER"
  printf 'KDF=%s\n' "$PL_KDF"
  printf 'ITER=%s\n' "$PBKDF2_ITER"
  printf 'SALT=%s\n' "$SALT_HEX"
  printf 'CIPHERTEXT_BYTES=%s\n' "$CIPHERTEXT_BYTES"
} > "$AUTH_HEADER_FILE"
chmod 600 "$AUTH_HEADER_FILE"

MAC_KEY_HEX="$(derive_mac_key_hex "$SALT_HEX" "$PBKDF2_ITER" "$WORK_DIR")"
MAC_HEX="$(hmac_sha256_streams "$MAC_KEY_HEX" "$WORK_DIR" "$AUTH_HEADER_FILE" "$CIPHERTEXT_FILE")"

# Clear secret material from memory as soon as MAC computation finishes.
_PL_MASTER_KEY=""
MAC_KEY_HEX=""
unset BACKUP_ENCRYPTION_KEY BACKUP_ENCRYPTION_KEY_FILE PGPASSWORD || true

STAGED_ARCHIVE="${WORK_DIR}/archive.enc"
{
  cat "$AUTH_HEADER_FILE"
  printf 'MAC=%s\n' "$MAC_HEX"
  cat "$CIPHERTEXT_FILE"
} > "$STAGED_ARCHIVE"
chmod 600 "$STAGED_ARCHIVE"
rm -f "$CIPHERTEXT_FILE" "$AUTH_HEADER_FILE"

ARCHIVE_SHA256="$(compute_sha256_file "$STAGED_ARCHIVE")"
STAGED_CHECKSUM="${WORK_DIR}/archive.sha256"
printf '%s  %s\n' "$ARCHIVE_SHA256" "$ENC_BASE" > "$STAGED_CHECKSUM"
chmod 600 "$STAGED_CHECKSUM"

mv "$STAGED_ARCHIVE" "$ENC_FILE"
mv "$STAGED_CHECKSUM" "$CHECKSUM_FILE"
chmod 600 "$ENC_FILE" "$CHECKSUM_FILE"
BACKUP_COMMITTED=1

ARCHIVE_BYTES="$(file_size_bytes "$ENC_FILE")"
log_info "Authenticated encrypted archive ready: ${ENC_FILE} (${ARCHIVE_BYTES} bytes, sha256=${ARCHIVE_SHA256})"

upload_offhost() {
  case "$OFFHOST_SCHEME" in
    s3)
      local s3_prefix="${OFFHOST_DEST%/}"
      local -a aws_args=()
      if [ -n "${BACKUP_S3_ENDPOINT_URL:-}" ]; then
        aws_args+=(--endpoint-url "$BACKUP_S3_ENDPOINT_URL")
      fi
      if [ "$OFFHOST_MODE" = "dry-run" ]; then
        log_warn "DRY-RUN: would upload to s3://${s3_prefix}/${ENC_BASE} and .sha256 (archive is LOCAL ONLY)"
        return 0
      fi
      env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
        aws "${aws_args[@]}" s3 cp "$ENC_FILE" "s3://${s3_prefix}/${ENC_BASE}"
      env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
        aws "${aws_args[@]}" s3 cp "$CHECKSUM_FILE" "s3://${s3_prefix}/${ENC_BASE}.sha256"
      log_info "Uploaded archive and checksum manifest to s3://${s3_prefix}/${ENC_BASE}"
      ;;
    rclone)
      local rc_prefix="${OFFHOST_DEST%/}"
      if [ "$OFFHOST_MODE" = "dry-run" ]; then
        log_warn "DRY-RUN: would upload via rclone to ${rc_prefix}/${ENC_BASE} and .sha256 (archive is LOCAL ONLY)"
        return 0
      fi
      env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
        rclone copyto "$ENC_FILE" "${rc_prefix}/${ENC_BASE}"
      env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
        rclone copyto "$CHECKSUM_FILE" "${rc_prefix}/${ENC_BASE}.sha256"
      log_info "Uploaded archive and checksum manifest via rclone to ${rc_prefix}/${ENC_BASE}"
      ;;
    dir)
      local dest_dir="${OFFHOST_DEST%/}"
      if [ "$OFFHOST_MODE" = "dry-run" ]; then
        log_warn "DRY-RUN: would replicate to directory ${dest_dir}/${ENC_BASE} and .sha256 (archive is LOCAL ONLY)"
        return 0
      fi
      mkdir -p "$dest_dir"
      chmod 700 "$dest_dir"
      OFFHOST_STAGE="$(mktemp -d "${dest_dir}/.planetlogi-copy.XXXXXX")"
      local tmp_enc="$OFFHOST_STAGE/$ENC_BASE"
      local tmp_sum="$tmp_enc.sha256"
      cp "$ENC_FILE" "$tmp_enc"
      cp "$CHECKSUM_FILE" "$tmp_sum"
      chmod 600 "$tmp_enc" "$tmp_sum"
      local copied_sha
      copied_sha="$(compute_sha256_file "$tmp_enc")"
      if ! constant_time_hex_eq "$copied_sha" "$ARCHIVE_SHA256"; then
        rm -f "$tmp_enc" "$tmp_sum"
        die "Off-host directory copy verification failed (SHA-256 mismatch)"
      fi
      mv "$tmp_enc" "${dest_dir}/${ENC_BASE}"
      mv "$tmp_sum" "${dest_dir}/${ENC_BASE}.sha256"
      chmod 600 "${dest_dir}/${ENC_BASE}" "${dest_dir}/${ENC_BASE}.sha256"
      log_info "Replicated and SHA-256 verified archive at ${dest_dir}/${ENC_BASE}"
      ;;
    hook)
      if [ "$OFFHOST_MODE" = "dry-run" ]; then
        log_warn "DRY-RUN: would invoke off-host hook ${OFFHOST_DEST} with ${ENC_FILE} ${CHECKSUM_FILE} (archive is LOCAL ONLY)"
        return 0
      fi
      env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE -u PGPASSWORD \
        "$OFFHOST_DEST" "$ENC_FILE" "$CHECKSUM_FILE"
      log_info "Off-host hook completed: ${OFFHOST_DEST}"
      ;;
  esac
}

if [ "$OFFHOST_MODE" != "local-only" ]; then
  upload_offhost
fi

prune_backup_dir() {
  local dir="$1"
  local label="$2"
  local protect_base="$3"
  local now_epoch
  now_epoch="$(date -u +%s)"
  local max_age_sec=$((RETENTION_DAYS * 86400))

  if [ ! -d "$dir" ]; then
    return 0
  fi

  local -a archives=()
  local entry base
  while IFS= read -r base; do
    [ -n "$base" ] && archives+=("$base")
  done < <(
    find "$dir" -maxdepth 1 -type f -name 'planetlogi-*.sql.gz.enc' -print \
      | awk -F/ '{print $NF}' \
      | grep -E '^planetlogi-[0-9]{8}T[0-9]{6}Z\.sql\.gz\.enc$' \
      | sort -r || true
  )

  local idx=0
  local pruned=0
  local mtime age_sec should_prune
  for base in "${archives[@]}"; do
    idx=$((idx + 1))
    entry="${dir}/${base}"
    if [ "$base" = "$protect_base" ]; then
      continue
    fi
    if [ "$idx" -le "$RETENTION_MIN_KEEP" ]; then
      continue
    fi
    should_prune=0
    mtime="$(file_mtime_epoch "$entry")" || continue
    age_sec=$((now_epoch - mtime))
    if [ "$age_sec" -gt "$max_age_sec" ]; then
      should_prune=1
    fi
    if [ -n "$RETENTION_COUNT" ] && [ "$idx" -gt "$RETENTION_COUNT" ]; then
      should_prune=1
    fi
    if [ "$should_prune" -eq 1 ]; then
      rm -f "$entry" "${entry}.sha256"
      pruned=$((pruned + 1))
      log_info "Pruned expired ${label} archive: ${base}"
    fi
  done
  log_info "Retention check (${label}): kept $((idx - pruned)), pruned ${pruned} (days=${RETENTION_DAYS}, min_keep=${RETENTION_MIN_KEEP}${RETENTION_COUNT:+, max_count=${RETENTION_COUNT}})"
}

prune_backup_dir "$OUT_DIR" "local" "$ENC_BASE"
if [ "$OFFHOST_MODE" = "required" ] && [ "$OFFHOST_SCHEME" = "dir" ]; then
  prune_backup_dir "${OFFHOST_DEST%/}" "off-host" "$ENC_BASE"
fi
