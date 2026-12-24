#!/usr/bin/env bash
set -euo pipefail

# PlanetLogi staged PostgreSQL 16 backup, tamper-rejection, isolated restore,
# rollback, and RPO/RTO drill using synthetic non-PII data ONLY.
#
# Uses a unique bridge network and container per run
# (no --network=host, no published host ports).

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKUP_SCRIPT="${REPO_ROOT}/scripts/ops/backup-postgres.sh"
RESTORE_SCRIPT="${REPO_ROOT}/scripts/ops/restore-postgres.sh"
MIGRATIONS_DIR="${REPO_ROOT}/apps/api/db/migrations"

RUN_ID="$(openssl rand -hex 8)"
DOCKER_NET="planetlogi-net-$RUN_ID"
PG_CONTAINER="pg-$RUN_ID"
NETWORK_ID=""
CONTAINER_ID=""
PG_IMAGE="postgres:16-alpine"
DB_USER="pl_drill_user"
DB_PASS_PLAIN="Dr1ll@Pg16:SynthVault99"
DB_PASS_ENC="Dr1ll%40Pg16%3ASynthVault99"
SRC_DB="planetlogi_source"
ISO_DB="planetlogi_dr_isolated"
TAMPER_DB="planetlogi_tamper_db"
ROLLBACK_DB="planetlogi_rollback_db"

WORK_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/planetlogi-pg16-drill.XXXXXX")"
chmod 700 "$WORK_ROOT"

cleanup() {
  local rc=$?
  if [ -n "$CONTAINER_ID" ]; then docker rm -fv "$CONTAINER_ID" >/dev/null || true; fi
  if [ -n "$NETWORK_ID" ]; then docker network rm "$NETWORK_ID" >/dev/null || true; fi
  rm -rf "$WORK_ROOT"
  return "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

PASS_COUNT=0
FAIL_COUNT=0

pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  printf '  [PASS] %s\n' "$1"
}

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  printf '  [FAIL] %s\n' "$1" >&2
}

assert_eq() {
  local expected="$1"
  local actual="$2"
  local msg="$3"
  if [ "$expected" = "$actual" ]; then
    pass "$msg"
  else
    fail "${msg} (expected='${expected}', actual='${actual}')"
  fi
}

now_ms() {
  python3 -c 'import time; print(int(time.time() * 1000))'
}

echo "=== Starting isolated PostgreSQL 16 drill environment (${DOCKER_NET} / ${PG_CONTAINER}) ==="
NETWORK_ID="$(docker network create --internal "$DOCKER_NET")"
CONTAINER_ID="$(docker run -d --name "$PG_CONTAINER" \
  --network "$DOCKER_NET" \
  -e "POSTGRES_USER=${DB_USER}" \
  -e "POSTGRES_PASSWORD=${DB_PASS_PLAIN}" \
  -e "POSTGRES_DB=${SRC_DB}" \
  "$PG_IMAGE")"

for i in $(seq 1 40); do
  if docker exec "$PG_CONTAINER" pg_isready -h 127.0.0.1 -U "$DB_USER" -d "$SRC_DB" >/dev/null 2>&1; then
    break
  fi
  if [ "$i" -eq 40 ]; then
    echo "PostgreSQL container failed to become ready" >&2
    exit 1
  fi
  sleep 0.5
done

PG_VERSION="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$SRC_DB" -At -c "SHOW server_version;")"
echo "PostgreSQL ready: ${PG_IMAGE} (server_version=${PG_VERSION})"

# Create PATH shims for pg_dump and psql running ephemerally inside postgres:16-alpine
# on the isolated bridge network, auditing PGPASSFILE mode & argv.
SHIM_BIN="${WORK_ROOT}/shim-bin"
mkdir -p "$SHIM_BIN"
ARGV_LOG="${WORK_ROOT}/docker-client-argv.log"
: > "$ARGV_LOG"

for tool in pg_dump psql; do
  cat > "${SHIM_BIN}/${tool}" <<EOF
#!/usr/bin/env bash
set -euo pipefail
printf '${tool} %s\n' "\$*" >> "${ARGV_LOG}"
if [ "\${PGPASSWORD+x}" = "x" ] && [ -n "\${PGPASSWORD}" ]; then
  echo "SHIM_ERR: PGPASSWORD was exposed to ${tool}" >&2
  exit 91
fi
if [ "\${BACKUP_ENCRYPTION_KEY+x}" = "x" ]; then
  echo "SHIM_ERR: BACKUP_ENCRYPTION_KEY was exposed to ${tool}" >&2
  exit 92
fi
if [ -z "\${PGPASSFILE:-}" ] || [ ! -f "\$PGPASSFILE" ]; then
  echo "SHIM_ERR: PGPASSFILE missing for ${tool}" >&2
  exit 93
fi
mode="\$(stat -c '%a' "\$PGPASSFILE" 2>/dev/null || stat -f '%Lp' "\$PGPASSFILE")"
if [ "\$mode" != "600" ]; then
  echo "SHIM_ERR: PGPASSFILE mode was \$mode (expected 600)" >&2
  exit 94
fi
exec docker run --rm -i \
  --user "$(id -u):$(id -g)" \
  -e HOME=/tmp \
  -e PGPASSFILE=/run/pgpass \
  -v "\${PGPASSFILE}:/run/pgpass:ro" \
  --network "${DOCKER_NET}" \
  --entrypoint "${tool}" \
  "${PG_IMAGE}" "\$@"
EOF
  chmod 755 "${SHIM_BIN}/${tool}"
done

export PATH="${SHIM_BIN}:${PATH}"

# Apply all PlanetLogi migrations (-- +goose Up sections) to planetlogi_source.
MIGRATION_COUNT=0
for mig in "$MIGRATIONS_DIR"/*.sql; do
  MIGRATION_COUNT=$((MIGRATION_COUNT + 1))
  awk '/^-- \+goose Down/{exit} {print}' "$mig" \
    | docker exec -i "$PG_CONTAINER" psql -X -U "$DB_USER" -d "$SRC_DB" -v ON_ERROR_STOP=1 >/dev/null
done
pass "Applied ${MIGRATION_COUNT} PlanetLogi migrations cleanly to ${SRC_DB}"

# Seed strictly synthetic non-PII data (zero real child data).
docker exec -i "$PG_CONTAINER" psql -X -U "$DB_USER" -d "$SRC_DB" -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
INSERT INTO user_accounts (id, role, email, display_name, password_hash, preferred_locale, timezone)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'PARENT',
  'synthetic-parent@synthetic.planetlogi.test',
  'Synthetic Parent One',
  'not-a-real-hash-synthetic-fixture',
  'en',
  'Asia/Jakarta'
);

INSERT INTO schools (id, name, country_code, license_seats)
VALUES (
  '00000000-0000-4000-8000-000000000010',
  'PlanetLogi Synthetic Demo School',
  'ID',
  50
);

INSERT INTO classrooms (id, school_id, name, grade, academic_year)
VALUES (
  '00000000-0000-4000-8000-000000000020',
  '00000000-0000-4000-8000-000000000010',
  'Synthetic Orbit Class 3A',
  3,
  2026
);

INSERT INTO student_profiles (
  id, parent_account_id, school_id, classroom_id, login_id, password_hash,
  first_name, masked_display_name, grade, preferred_locale, timezone, crew_code
)
VALUES
  (
    '00000000-0000-4000-8000-000000000101',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000010',
    '00000000-0000-4000-8000-000000000020',
    'synth_pilot_01',
    'not-a-real-hash-synthetic-fixture',
    'SyntheticOne',
    'Synthetic A.',
    3, 'en', 'Asia/Jakarta', 'SYNTH0001'
  ),
  (
    '00000000-0000-4000-8000-000000000102',
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000010',
    '00000000-0000-4000-8000-000000000020',
    'synth_pilot_02',
    'not-a-real-hash-synthetic-fixture',
    'SyntheticTwo',
    'Synthetic B.',
    4, 'id', 'Asia/Jakarta', 'SYNTH0002'
  );

INSERT INTO phase2_state (student_id, module, payload)
VALUES (
  '00000000-0000-4000-8000-000000000101',
  'synthetic-pre-backup-t0',
  '{"marker":"T0","synthetic":true}'::jsonb
);

INSERT INTO shared_state (scope, key, payload)
VALUES (
  'synthetic_drill',
  'synthetic-shared-t0',
  '{"planet":"Orbit-Demo","synthetic":true}'::jsonb
);
SQL
pass "Seeded synthetic non-PII fixture data into ${SRC_DB}"

SRC_TABLE_COUNT="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$SRC_DB" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema');")"

DRILL_KEY="PL-Drill!Vault#8v4Kp2Mx9Rw6Tn3Qy"
KEY_FILE="${WORK_ROOT}/drill.key"
printf '%s\n' "$DRILL_KEY" > "$KEY_FILE"
chmod 600 "$KEY_FILE"

BACKUP_DIR="${WORK_ROOT}/backups"
OFFHOST_DIR="${WORK_ROOT}/offhost"
SRC_URL="postgres://${DB_USER}:${DB_PASS_ENC}@${PG_CONTAINER}:5432/${SRC_DB}?sslmode=disable"
ISO_URL="postgres://${DB_USER}:${DB_PASS_ENC}@${PG_CONTAINER}:5432/${ISO_DB}?sslmode=disable"
TAMPER_URL="postgres://${DB_USER}:${DB_PASS_ENC}@${PG_CONTAINER}:5432/${TAMPER_DB}?sslmode=disable"
ROLLBACK_URL="postgres://${DB_USER}:${DB_PASS_ENC}@${PG_CONTAINER}:5432/${ROLLBACK_DB}?sslmode=disable"

echo "=== 1. Staged encrypted backup (default 600,000 PBKDF2 iterations) ==="
T_BKP_START="$(now_ms)"
BACKUP_TS="20261223T150000Z"
BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
DATABASE_URL="$SRC_URL" \
BACKUP_DIR="$BACKUP_DIR" \
BACKUP_OFFHOST_TARGET="dir:${OFFHOST_DIR}" \
BACKUP_TIMESTAMP="$BACKUP_TS" \
"$BACKUP_SCRIPT"
T_BKP_END="$(now_ms)"
BACKUP_MS=$((T_BKP_END - T_BKP_START))

OFFHOST_ENC="${OFFHOST_DIR}/planetlogi-${BACKUP_TS}.sql.gz.enc"
ARCHIVE_BYTES="$(wc -c < "$OFFHOST_ENC" | tr -d '[:space:]')"
pass "Encrypted backup + off-host replication succeeded (${BACKUP_MS} ms, ${ARCHIVE_BYTES} bytes)"

# Insert post-backup T1 row into source to demonstrate logical snapshot RPO boundary.
docker exec -i "$PG_CONTAINER" psql -X -U "$DB_USER" -d "$SRC_DB" -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
INSERT INTO phase2_state (student_id, module, payload)
VALUES (
  '00000000-0000-4000-8000-000000000101',
  'synthetic-post-backup-t1',
  '{"marker":"T1","synthetic":true}'::jsonb
);
SQL
pass "Inserted post-backup T1 synthetic marker into ${SRC_DB} for RPO boundary check"

echo "=== 2. Live tamper rejection test against PostgreSQL 16 ==="
TAMPER_DIR="${WORK_ROOT}/tamper"
mkdir -p "$TAMPER_DIR"
chmod 700 "$TAMPER_DIR"
TAMPER_ENC="${TAMPER_DIR}/tampered.sql.gz.enc"
python3 - "$OFFHOST_ENC" "$TAMPER_ENC" <<'PY'
import sys
b = bytearray(open(sys.argv[1], "rb").read())
b[-7] ^= 0x04
open(sys.argv[2], "wb").write(b)
PY
TAMPER_HASH="$(sha256sum < "$TAMPER_ENC" | awk '{print $1}')"
printf '%s  %s\n' "$TAMPER_HASH" "$(basename "$TAMPER_ENC")" > "${TAMPER_ENC}.sha256"
chmod 600 "$TAMPER_ENC" "${TAMPER_ENC}.sha256"

if BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
   TARGET_DATABASE_URL="$TAMPER_URL" \
   EXPECTED_TARGET_DB="$TAMPER_DB" \
   CREATE_ISOLATED_TARGET=1 \
   "$RESTORE_SCRIPT" "$TAMPER_ENC" 2>/dev/null; then
  fail "Tampered archive unexpectedly restored"
else
  pass "Tampered archive (with recomputed .sha256) rejected by HMAC check"
fi
TAMPER_DB_EXISTS="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d postgres -At -c "SELECT count(*) FROM pg_database WHERE datname = '${TAMPER_DB}';")"
assert_eq "0" "$TAMPER_DB_EXISTS" "Isolated tamper DB was never created"

echo "=== 3. Safe isolated restore drill from off-host copy (measure RTO) ==="
T_RST_START="$(now_ms)"
BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
TARGET_DATABASE_URL="$ISO_URL" \
EXPECTED_TARGET_DB="$ISO_DB" \
CREATE_ISOLATED_TARGET=1 \
"$RESTORE_SCRIPT" "$OFFHOST_ENC"
T_RST_END="$(now_ms)"
RESTORE_RTO_MS=$((T_RST_END - T_RST_START))
pass "Isolated restore succeeded from off-host copy (RTO=${RESTORE_RTO_MS} ms)"

ISO_TABLE_COUNT="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema');")"
assert_eq "$SRC_TABLE_COUNT" "$ISO_TABLE_COUNT" "Restored table count matches source (${SRC_TABLE_COUNT})"

PGCRYPTO_EXISTS="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT count(*) FROM pg_extension WHERE extname = 'pgcrypto';")"
assert_eq "1" "$PGCRYPTO_EXISTS" "pgcrypto extension restored cleanly"

ROW_SUMMARY="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT (SELECT count(*) FROM user_accounts) || ',' || (SELECT count(*) FROM schools) || ',' || (SELECT count(*) FROM classrooms) || ',' || (SELECT count(*) FROM student_profiles) || ',' || (SELECT count(*) FROM phase2_state WHERE module = 'synthetic-pre-backup-t0') || ',' || (SELECT count(*) FROM shared_state WHERE scope = 'synthetic_drill' AND key = 'synthetic-shared-t0');")"
assert_eq "1,1,1,2,1,1" "$ROW_SUMMARY" "All pre-backup synthetic rows match 100%"

T1_IN_ISO="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT count(*) FROM phase2_state WHERE module = 'synthetic-post-backup-t1';")"
T1_IN_SRC="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$SRC_DB" -At -c "SELECT count(*) FROM phase2_state WHERE module = 'synthetic-post-backup-t1';")"
assert_eq "0" "$T1_IN_ISO" "Post-backup T1 marker absent in restored DB (logical snapshot RPO)"
assert_eq "1" "$T1_IN_SRC" "Post-backup T1 marker still present in source DB"

echo "=== 4. Non-empty refusal, confirmed replace, and rollback safety ==="
if BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
   TARGET_DATABASE_URL="$ISO_URL" \
   EXPECTED_TARGET_DB="$ISO_DB" \
   "$RESTORE_SCRIPT" "$OFFHOST_ENC" 2>/dev/null; then
  fail "Non-empty DB restore unexpectedly succeeded without CONFIRM_DESTRUCTIVE_RESTORE"
else
  pass "Refuses destructive restore into non-empty DB without explicit confirmation"
fi

# Insert a sentinel row, then run confirmed destructive replace and confirm sentinel is cleared.
docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -v ON_ERROR_STOP=1 -c \
  "INSERT INTO phase2_state (student_id, module, payload) VALUES ('00000000-0000-4000-8000-000000000101', 'sentinel-before-replace', '{}'::jsonb);" >/dev/null
# Simulate a producer that reports failure only after emitting all valid SQL.
cat > "$SHIM_BIN/gunzip" <<EOF
#!/usr/bin/env bash
"$(command -v gunzip)" "\$@" || exit 1
touch "$WORK_ROOT/producer-failed"
exit 42
EOF
chmod 700 "$SHIM_BIN/gunzip"
if BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" TARGET_DATABASE_URL="$ISO_URL" \
   EXPECTED_TARGET_DB="$ISO_DB" CONFIRM_DESTRUCTIVE_RESTORE="DESTROY:$ISO_DB" \
   "$RESTORE_SCRIPT" "$OFFHOST_ENC" 2>/dev/null; then
  fail "Late producer failure reported success"
fi
rm "$SHIM_BIN/gunzip"
test -f "$WORK_ROOT/producer-failed"
assert_eq "1" "$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c \
  "SELECT count(*) FROM phase2_state WHERE module = 'sentinel-before-replace';")" \
  "Late producer failure rolled back schema drops and preserved sentinel"

BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
TARGET_DATABASE_URL="$ISO_URL" \
EXPECTED_TARGET_DB="$ISO_DB" \
CONFIRM_DESTRUCTIVE_RESTORE="DESTROY:${ISO_DB}" \
"$RESTORE_SCRIPT" "$OFFHOST_ENC" >/dev/null
SENTINEL_AFTER="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT count(*) FROM phase2_state WHERE module = 'sentinel-before-replace';")"
assert_eq "0" "$SENTINEL_AFTER" "Confirmed destructive replace cleanly reset schema to backup state"

# Craft a validly authenticated archive whose SQL fails mid-restore (division by zero).
BAD_SQL_ENC="${WORK_ROOT}/failing-valid.sql.gz.enc"
BAD_SALT="$(openssl rand -hex 16 | tr '[:upper:]' '[:lower:]')"
BAD_ENC_SALT="${BAD_SALT:0:16}"
BAD_ITER=100000
BAD_PASS="${WORK_ROOT}/bad-enc.pass"
printf 'planetlogi-pgbackup-v2:enc:%s:%s\n' "$BAD_SALT" "$DRILL_KEY" > "$BAD_PASS"
chmod 600 "$BAD_PASS"
BAD_CT="${WORK_ROOT}/bad-ct.bin"
printf 'CREATE TABLE rollback_probe(id integer);\nSELECT 1 / 0;\n' \
  | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -iter "$BAD_ITER" -md sha256 \
      -S "$BAD_ENC_SALT" -pass "file:${BAD_PASS}" -out "$BAD_CT"
rm -f "$BAD_PASS"
BAD_CT_BYTES="$(wc -c < "$BAD_CT" | tr -d '[:space:]')"
BAD_HDR="${WORK_ROOT}/bad-hdr.txt"
{
  printf 'PLANETLOGI-PG-BACKUP-V2\n'
  printf 'CIPHER=aes-256-cbc\n'
  printf 'KDF=pbkdf2-hmac-sha256\n'
  printf 'ITER=%s\n' "$BAD_ITER"
  printf 'SALT=%s\n' "$BAD_SALT"
  printf 'CIPHERTEXT_BYTES=%s\n' "$BAD_CT_BYTES"
} > "$BAD_HDR"
BAD_MAC="$(python3 - "$BAD_HDR" "$BAD_CT" "$BAD_SALT" "$BAD_ITER" "$DRILL_KEY" <<'PY'
import hashlib, hmac, sys
hdr = open(sys.argv[1], "rb").read()
ct = open(sys.argv[2], "rb").read()
salt_hex, iters, key = sys.argv[3], int(sys.argv[4]), sys.argv[5]
mac_pass = f"planetlogi-pgbackup-v2:mac:{salt_hex}:{key}".encode("utf-8")
mac_key = hashlib.pbkdf2_hmac("sha256", mac_pass, bytes.fromhex(salt_hex[16:32]), iters, dklen=48)[:32]
print(hmac.new(mac_key, hdr + ct, hashlib.sha256).hexdigest())
PY
)"
{ cat "$BAD_HDR"; printf 'MAC=%s\n' "$BAD_MAC"; cat "$BAD_CT"; } > "$BAD_SQL_ENC"
BAD_SHA="$(sha256sum < "$BAD_SQL_ENC" | awk '{print $1}')"
printf '%s  %s\n' "$BAD_SHA" "$(basename "$BAD_SQL_ENC")" > "${BAD_SQL_ENC}.sha256"
chmod 600 "$BAD_SQL_ENC" "${BAD_SQL_ENC}.sha256"

# 4a. Mid-restore SQL failure in confirmed replace rolls back DROP SCHEMA!
if BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
   TARGET_DATABASE_URL="$ISO_URL" \
   EXPECTED_TARGET_DB="$ISO_DB" \
   CONFIRM_DESTRUCTIVE_RESTORE="DESTROY:${ISO_DB}" \
   "$RESTORE_SCRIPT" "$BAD_SQL_ENC" 2>/dev/null; then
  fail "Failing SQL archive unexpectedly succeeded in destructive replace mode"
else
  pass "Mid-restore SQL failure aborted cleanly in destructive replace mode"
fi
STILL_STUDENTS="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT count(*) FROM student_profiles;")"
PROBE_EXISTS="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d "$ISO_DB" -At -c "SELECT count(*) FROM information_schema.tables WHERE table_name = 'rollback_probe';")"
assert_eq "2" "$STILL_STUDENTS" "Transactional rollback preserved existing synthetic student rows after failed replace"
assert_eq "0" "$PROBE_EXISTS" "Failed restore left no partial rollback_probe table"

# 4b. Mid-restore SQL failure in CREATE_ISOLATED_TARGET=1 drops the newly created DB!
if BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE" \
   TARGET_DATABASE_URL="$ROLLBACK_URL" \
   EXPECTED_TARGET_DB="$ROLLBACK_DB" \
   CREATE_ISOLATED_TARGET=1 \
   "$RESTORE_SCRIPT" "$BAD_SQL_ENC" 2>/dev/null; then
  fail "Failing SQL archive unexpectedly succeeded in CREATE_ISOLATED_TARGET=1 mode"
else
  pass "Mid-restore SQL failure aborted cleanly in CREATE_ISOLATED_TARGET=1 mode"
fi
ROLLBACK_DB_EXISTS="$(docker exec "$PG_CONTAINER" psql -U "$DB_USER" -d postgres -At -c "SELECT count(*) FROM pg_database WHERE datname = '${ROLLBACK_DB}';")"
assert_eq "0" "$ROLLBACK_DB_EXISTS" "Trap automatically dropped newly created isolated DB '${ROLLBACK_DB}' after failure"

echo "=== 5. Client argv secret leak audit ==="
ARGV_CONTENT="$(cat "$ARGV_LOG")"
if printf '%s' "$ARGV_CONTENT" | grep -qF -- "$DB_PASS_PLAIN"; then
  fail "Decoded DB password leaked into docker client argv"
elif printf '%s' "$ARGV_CONTENT" | grep -qF -- "$DB_PASS_ENC"; then
  fail "Encoded DB password leaked into docker client argv"
elif printf '%s' "$ARGV_CONTENT" | grep -qF -- "$DRILL_KEY"; then
  fail "Encryption key leaked into docker client argv"
else
  pass "Zero DB password or encryption key leaks in pg_dump/psql argv"
fi

echo ""
echo "=== PostgreSQL 16 Drill Summary (Synthetic Non-PII Data) ==="
printf '  Timestamp (UTC)      : %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
printf '  PostgreSQL Image     : %s (server_version=%s)\n' "$PG_IMAGE" "$PG_VERSION"
printf '  Migrations Applied   : %d\n' "$MIGRATION_COUNT"
printf '  User Tables Restored : %s\n' "$ISO_TABLE_COUNT"
printf '  Backup Duration      : %d ms\n' "$BACKUP_MS"
printf '  Archive Size         : %d bytes\n' "$ARCHIVE_BYTES"
printf '  Isolated Restore RTO : %d ms\n' "$RESTORE_RTO_MS"
printf '  Logical Snapshot RPO : Age of newest verified off-host snapshot from snapshot start (T1 absent, T0 present)\n'
printf '  Assertions           : %d passed, %d failed\n' "$PASS_COUNT" "$FAIL_COUNT"

[ "$FAIL_COUNT" -eq 0 ]
