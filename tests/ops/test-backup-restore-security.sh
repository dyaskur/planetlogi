#!/usr/bin/env bash
set -euo pipefail

# PlanetLogi automated security, failure-path, tamper, permission, interrupt-cleanup,
# off-host, and retention tests for scripts/ops/{backup,restore}-postgres.sh.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BACKUP_SCRIPT="${REPO_ROOT}/scripts/ops/backup-postgres.sh"
RESTORE_SCRIPT="${REPO_ROOT}/scripts/ops/restore-postgres.sh"
REAL_OPENSSL="$(command -v openssl)"

TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/planetlogi-ops-sec.XXXXXX")"
chmod 700 "$TEST_ROOT"

cleanup() {
  rm -rf "$TEST_ROOT"
}
trap cleanup EXIT INT TERM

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

assert_mode() {
  local expected="$1"
  local path="$2"
  local msg="$3"
  local actual
  actual="$(stat -c '%a' "$path" 2>/dev/null || stat -f '%Lp' "$path")"
  assert_eq "$expected" "$actual" "$msg"
}

assert_contains() {
  local haystack="$1"
  local needle="$2"
  local msg="$3"
  if printf '%s' "$haystack" | grep -qF -- "$needle"; then
    pass "$msg"
  else
    fail "${msg} (missing '${needle}' in output)"
  fi
}

assert_not_contains() {
  local haystack="$1"
  local needle="$2"
  local msg="$3"
  if printf '%s' "$haystack" | grep -qF -- "$needle"; then
    fail "${msg} (unexpectedly found '${needle}')"
  else
    pass "$msg"
  fi
}

expect_fail() {
  local msg="$1"
  shift
  local out=""
  if out="$("$@" 2>&1)"; then
    fail "${msg} (expected non-zero exit, got 0; output: ${out})"
  else
    pass "$msg"
  fi
  LAST_OUTPUT="$out"
}

# Build mock bin directory with spy openssl, mock pg_dump, mock psql.
MOCK_BIN="${TEST_ROOT}/mock-bin"
mkdir -p "$MOCK_BIN"
ARGV_LOG="${TEST_ROOT}/argv.log"
PSQL_CALLS_FILE="${TEST_ROOT}/psql-calls.count"
PGPASS_MODES_LOG="${TEST_ROOT}/pgpass-modes.log"
: > "$ARGV_LOG"
printf '0\n' > "$PSQL_CALLS_FILE"
: > "$PGPASS_MODES_LOG"

cat > "${MOCK_BIN}/openssl" <<EOF
#!/usr/bin/env bash
if [[ -v DATABASE_URL || -v TARGET_DATABASE_URL || -v BACKUP_ENCRYPTION_KEY_FILE || -v PGPASSWORD || -v BACKUP_ENCRYPTION_KEY || -v PGSSLPASSWORD ]]; then
  echo "Sensitive environment inherited" >&2
  exit 97
fi
printf 'openssl %s\n' "\$*" >> "${ARGV_LOG}"
exec "${REAL_OPENSSL}" "\$@"
EOF
chmod 755 "${MOCK_BIN}/openssl"

cat > "${MOCK_BIN}/pg_dump" <<EOF
#!/usr/bin/env bash
set -euo pipefail
if [[ -v DATABASE_URL || -v TARGET_DATABASE_URL || -v BACKUP_ENCRYPTION_KEY_FILE || -v PGPASSWORD || -v BACKUP_ENCRYPTION_KEY || -v PGSSLPASSWORD ]]; then
  echo "Sensitive environment inherited" >&2
  exit 97
fi
printf 'pg_dump %s\n' "\$*" >> "${ARGV_LOG}"
if [ "\${PGPASSWORD+x}" = "x" ] && [ -n "\${PGPASSWORD}" ]; then
  echo "MOCK_ERR: PGPASSWORD was exposed to pg_dump" >&2
  exit 91
fi
if [ "\${BACKUP_ENCRYPTION_KEY+x}" = "x" ]; then
  echo "MOCK_ERR: BACKUP_ENCRYPTION_KEY was exposed to pg_dump" >&2
  exit 92
fi
if [ "\${BACKUP_ENCRYPTION_KEY_FILE+x}" = "x" ]; then
  echo "MOCK_ERR: BACKUP_ENCRYPTION_KEY_FILE was exposed to pg_dump" >&2
  exit 93
fi
if [ -n "\${PGPASSFILE:-}" ]; then
  mode="\$(stat -c '%a' "\$PGPASSFILE" 2>/dev/null || stat -f '%Lp' "\$PGPASSFILE")"
  printf 'pg_dump:%s\n' "\$mode" >> "${PGPASS_MODES_LOG}"
fi
if [ -n "\${MOCK_PG_DUMP_READY_FILE:-}" ]; then
  : > "\$MOCK_PG_DUMP_READY_FILE"
fi
if [ -n "\${MOCK_PG_DUMP_SLEEP:-}" ]; then
  sleep "\$MOCK_PG_DUMP_SLEEP"
fi
cat <<'SQL'
-- PlanetLogi synthetic mock dump (no real child data)
CREATE TABLE synthetic_items (id integer PRIMARY KEY, label text NOT NULL);
INSERT INTO synthetic_items (id, label) VALUES (1, 'orbital-alpha'), (2, 'orbital-beta');
SQL
EOF
chmod 755 "${MOCK_BIN}/pg_dump"

cat > "${MOCK_BIN}/psql" <<EOF
#!/usr/bin/env bash
set -euo pipefail
if [[ -v DATABASE_URL || -v TARGET_DATABASE_URL || -v BACKUP_ENCRYPTION_KEY_FILE || -v PGPASSWORD || -v BACKUP_ENCRYPTION_KEY || -v PGSSLPASSWORD ]]; then
  echo "Sensitive environment inherited" >&2
  exit 97
fi
printf 'psql %s\n' "\$*" >> "${ARGV_LOG}"
count="\$(cat "${PSQL_CALLS_FILE}")"
printf '%d\n' "\$((count + 1))" > "${PSQL_CALLS_FILE}"
if [ "\${PGPASSWORD+x}" = "x" ] && [ -n "\${PGPASSWORD}" ]; then
  echo "MOCK_ERR: PGPASSWORD was exposed to psql" >&2
  exit 91
fi
if [ "\${BACKUP_ENCRYPTION_KEY+x}" = "x" ]; then
  echo "MOCK_ERR: BACKUP_ENCRYPTION_KEY was exposed to psql" >&2
  exit 92
fi
if [ -n "\${PGPASSFILE:-}" ]; then
  mode="\$(stat -c '%a' "\$PGPASSFILE" 2>/dev/null || stat -f '%Lp' "\$PGPASSFILE")"
  printf 'psql:%s\n' "\$mode" >> "${PGPASS_MODES_LOG}"
fi
stdin_data=""
case " \$* " in
  *" -c "*) ;;
  *) stdin_data="\$(cat || true)" ;;
esac
case "\$*" in
  *"SELECT current_database() || '|' || count(*)"*)
    printf '%s|2\n' "\${MOCK_CURRENT_DB:-planetlogi_dr_isolated}"
    ;;
  *"SELECT current_database();"*)
    printf '%s\n' "\${MOCK_CURRENT_DB:-planetlogi_dr_isolated}"
    ;;
  *)
    if printf '%s' "\$stdin_data" | grep -q "pg_database"; then
      printf '%s\n' "\${MOCK_DB_EXISTS:-}"
    elif printf '%s' "\$stdin_data" | grep -q "pg_class"; then
      printf '%s\n' "\${MOCK_OBJ_COUNT:-0}"
    elif printf '%s' "\$stdin_data" | grep -q "quote_ident"; then
      printf 'DROP SCHEMA IF EXISTS public CASCADE;\n'
    fi
    ;;
esac
EOF
chmod 755 "${MOCK_BIN}/psql"

export PATH="${MOCK_BIN}:${PATH}"

VALID_KEY="PL-Orbital!Vault#7k9Qm2Zp8Rx4Wn6Tv"
WRONG_KEY="PL-Orbital!Vault#9z3Km5Qx7Rw1Bn8Hy"
DB_PASS_PLAIN="S3cr3t@Pass:With/Slash"
DB_PASS_ENC="S3cr3t%40Pass%3AWith%2FSlash"
DB_PASS_QUERY_PLAIN="Qry@Secret:99"
DB_PASS_QUERY_ENC="Qry%40Secret%3A99"
SRC_URL="postgres://pl_user:${DB_PASS_ENC}@db.internal:5432/planetlogi_src?sslmode=disable"
SRC_QUERY_URL="postgres://pl_user@db.internal:5432/planetlogi_src?sslmode=disable&password=${DB_PASS_QUERY_ENC}"
TGT_URL="postgres://pl_user:${DB_PASS_ENC}@db.internal:5432/planetlogi_dr_isolated?sslmode=disable"

KEY_FILE_OK="${TEST_ROOT}/key-0600.txt"
printf '%s\n' "$VALID_KEY" > "$KEY_FILE_OK"
chmod 600 "$KEY_FILE_OK"

KEY_FILE_BAD_MODE="${TEST_ROOT}/key-0644.txt"
printf '%s\n' "$VALID_KEY" > "$KEY_FILE_BAD_MODE"
chmod 644 "$KEY_FILE_BAD_MODE"

KEY_FILE_EMPTY="${TEST_ROOT}/key-empty.txt"
: > "$KEY_FILE_EMPTY"
chmod 600 "$KEY_FILE_EMPTY"

KEY_FILE_MULTILINE="${TEST_ROOT}/key-multi.txt"
printf '%s\nsecond-line\n' "$VALID_KEY" > "$KEY_FILE_MULTILINE"
chmod 600 "$KEY_FILE_MULTILINE"

BACKUP_DIR="${TEST_ROOT}/backups"
OFFHOST_DIR="${TEST_ROOT}/offhost"
LAST_OUTPUT=""

reset_psql_calls() {
  printf '0\n' > "$PSQL_CALLS_FILE"
}

get_psql_calls() {
  cat "$PSQL_CALLS_FILE"
}

echo "=== 1. Encryption key & input validation ==="
expect_fail "Backup rejects unset encryption key" \
  env -u BACKUP_ENCRYPTION_KEY -u BACKUP_ENCRYPTION_KEY_FILE \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects empty BACKUP_ENCRYPTION_KEY" \
  env BACKUP_ENCRYPTION_KEY="" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects short key (<32 chars)" \
  env BACKUP_ENCRYPTION_KEY="PL-Short!Key#7k9Qm2Zp8Rx" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects repeated-character weak key" \
  env BACKUP_ENCRYPTION_KEY="AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects low-distinct-char key (<8 distinct)" \
  env BACKUP_ENCRYPTION_KEY="AABBCCDDAABBCCDDAABBCCDDAABBCCDDEE" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects placeholder key (changeme)" \
  env BACKUP_ENCRYPTION_KEY="PL-changeme-Vault#7k9Qm2Zp8Rx4Wn6Tv" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects placeholder key (password)" \
  env BACKUP_ENCRYPTION_KEY="PL-MyPassword#7k9Qm2Zp8Rx4Wn6Tv99" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects key with embedded newline" \
  env BACKUP_ENCRYPTION_KEY=$'PL-Orbital!Vault#7k9Qm2\nZp8Rx4Wn6Tv' \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects key file with 0644 permissions" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_BAD_MODE" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects empty key file" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_EMPTY" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects multiline key file" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_MULTILINE" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects missing key file" \
  env BACKUP_ENCRYPTION_KEY_FILE="${TEST_ROOT}/does-not-exist.key" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects both env key and key file set" \
  env BACKUP_ENCRYPTION_KEY="$VALID_KEY" BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects missing DATABASE_URL" \
  env -u DATABASE_URL BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects /tmp as BACKUP_DIR" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="/tmp" BACKUP_OFFHOST_MODE="local-only" \
  "$BACKUP_SCRIPT"

expect_fail "Backup rejects PBKDF2 iterations below minimum (99999)" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" BACKUP_OFFHOST_MODE="local-only" \
  BACKUP_PBKDF2_ITER="99999" \
  "$BACKUP_SCRIPT"

expect_fail "Restore rejects missing archive file" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  TARGET_DATABASE_URL="$TGT_URL" EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
  "$RESTORE_SCRIPT" "${TEST_ROOT}/missing.sql.gz.enc"

echo "=== 2. Off-host storage configuration & hook isolation ==="
expect_fail "Backup fails honestly in required mode without BACKUP_OFFHOST_TARGET" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" \
  BACKUP_PBKDF2_ITER="100000" \
  "$BACKUP_SCRIPT"
assert_contains "$LAST_OUTPUT" "BACKUP_OFFHOST_TARGET" "Error message mentions BACKUP_OFFHOST_TARGET"

expect_fail "Backup fails in dry-run mode without BACKUP_OFFHOST_TARGET" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" \
  BACKUP_OFFHOST_MODE="dry-run" BACKUP_PBKDF2_ITER="100000" \
  "$BACKUP_SCRIPT"

DRYRUN_OUT="$(
  BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" \
  BACKUP_OFFHOST_MODE="dry-run" BACKUP_OFFHOST_TARGET="s3://planetlogi-dr/prod" \
  BACKUP_TIMESTAMP="20261223T010000Z" \
  "$BACKUP_SCRIPT" 2>&1
)"
assert_contains "$DRYRUN_OUT" "DRY-RUN" "Dry-run prints honest DRY-RUN notice"
assert_contains "$DRYRUN_OUT" "LOCAL ONLY" "Dry-run warns archive is LOCAL ONLY"
DEFAULT_ENC="${BACKUP_DIR}/planetlogi-20261223T010000Z.sql.gz.enc"
assert_eq "ITER=600000" "$(sed -n '4p' "$DEFAULT_ENC")" "Default PBKDF2 iteration count is 600000"
assert_mode "700" "$BACKUP_DIR" "BACKUP_DIR mode is 0700"
assert_mode "600" "$DEFAULT_ENC" "Archive mode is 0600"
assert_mode "600" "${DEFAULT_ENC}.sha256" "Sidecar checksum mode is 0600"

# Hook test: verify no secret env/argv leaks to hook.
HOOK_AUDIT="${TEST_ROOT}/hook-audit.txt"
HOOK_OK="${TEST_ROOT}/offhost-hook.sh"
cat > "$HOOK_OK" <<EOF
#!/usr/bin/env bash
set -euo pipefail
if [[ -v DATABASE_URL || -v TARGET_DATABASE_URL || -v BACKUP_ENCRYPTION_KEY_FILE || -v PGPASSWORD || -v BACKUP_ENCRYPTION_KEY || -v PGSSLPASSWORD ]]; then
  echo "Sensitive environment inherited" >&2
  exit 97
fi
if [ "\${BACKUP_ENCRYPTION_KEY+x}" = "x" ] || [ "\${BACKUP_ENCRYPTION_KEY_FILE+x}" = "x" ] || [ "\${PGPASSWORD+x}" = "x" ]; then
  echo "SECRET ENV LEAKED TO HOOK" >&2
  exit 88
fi
printf 'args=%s\n' "\$*" > "${HOOK_AUDIT}"
EOF
chmod 700 "$HOOK_OK"

BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" \
TARGET_DATABASE_URL="$TGT_URL" PGSSLPASSWORD=synthetic PGPASSWORD=synthetic \
BACKUP_OFFHOST_TARGET="hook:${HOOK_OK}" \
BACKUP_PBKDF2_ITER="100000" BACKUP_TIMESTAMP="20261223T020000Z" \
"$BACKUP_SCRIPT" >/dev/null
pass "Off-host hook succeeds without secret env vars"
assert_not_contains "$(cat "$HOOK_AUDIT")" "$DB_PASS_PLAIN" "Hook argv does not contain DB password"
assert_not_contains "$(cat "$HOOK_AUDIT")" "$VALID_KEY" "Hook argv does not contain encryption key"

HOOK_FAIL="${TEST_ROOT}/offhost-hook-fail.sh"
printf '#!/usr/bin/env bash\nexit 42\n' > "$HOOK_FAIL"
chmod 700 "$HOOK_FAIL"
expect_fail "Failing off-host hook causes backup failure" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" \
  BACKUP_OFFHOST_TARGET="hook:${HOOK_FAIL}" \
  BACKUP_PBKDF2_ITER="100000" BACKUP_TIMESTAMP="20261223T020100Z" \
  "$BACKUP_SCRIPT"

HOOK_WORLD="${TEST_ROOT}/offhost-hook-world.sh"
printf '#!/usr/bin/env bash\nexit 0\n' > "$HOOK_WORLD"
chmod 777 "$HOOK_WORLD"
expect_fail "World-writable off-host hook is rejected" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  DATABASE_URL="$SRC_URL" BACKUP_DIR="$BACKUP_DIR" \
  BACKUP_OFFHOST_TARGET="hook:${HOOK_WORLD}" \
  BACKUP_PBKDF2_ITER="100000" BACKUP_TIMESTAMP="20261223T020200Z" \
  "$BACKUP_SCRIPT"

# dir: off-host backup + query-string password stripping test
BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
DATABASE_URL="$SRC_QUERY_URL" BACKUP_DIR="$BACKUP_DIR" \
BACKUP_OFFHOST_TARGET="dir:${OFFHOST_DIR}" \
BACKUP_PBKDF2_ITER="100001" BACKUP_TIMESTAMP="20261223T030000Z" \
"$BACKUP_SCRIPT" >/dev/null
VALID_ENC="${BACKUP_DIR}/planetlogi-20261223T030000Z.sql.gz.enc"
OFFHOST_ENC="${OFFHOST_DIR}/planetlogi-20261223T030000Z.sql.gz.enc"
assert_mode "700" "$OFFHOST_DIR" "Off-host dir mode is 0700"
assert_mode "600" "$OFFHOST_ENC" "Off-host archive mode is 0600"
assert_mode "600" "${OFFHOST_ENC}.sha256" "Off-host checksum mode is 0600"
assert_eq "$(sha256sum < "$VALID_ENC" | awk '{print $1}')" \
          "$(sha256sum < "$OFFHOST_ENC" | awk '{print $1}')" \
          "Off-host dir archive matches local archive SHA-256"

# Valid restore check (populates PGPASSFILE mode log & argv log for restore)
reset_psql_calls
BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
TARGET_DATABASE_URL="$TGT_URL" EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
CREATE_ISOLATED_TARGET=1 \
"$RESTORE_SCRIPT" "$OFFHOST_ENC" >/dev/null
pass "Valid authenticated archive passes restore check"

for param in dbname=postgres %64bname=postgres service=test host=elsewhere sslpassword=PrivateTest %70assword=PrivateTest %73slpassword=PrivateTest; do
  reset_psql_calls
  expect_fail "Reject unsafe parameter $param" env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
    TARGET_DATABASE_URL="$TGT_URL&$param" EXPECTED_TARGET_DB=planetlogi_dr_isolated \
    CREATE_ISOLATED_TARGET=1 "$RESTORE_SCRIPT" "$OFFHOST_ENC"
  assert_eq 0 "$(get_psql_calls)" "No database access with $param"
done
for isolated in 0 1; do
  expect_fail "Reject wrong connected database (isolated=$isolated)" env MOCK_CURRENT_DB=postgres \
    BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" TARGET_DATABASE_URL="$TGT_URL" \
    EXPECTED_TARGET_DB=planetlogi_dr_isolated CREATE_ISOLATED_TARGET="$isolated" "$RESTORE_SCRIPT" "$OFFHOST_ENC"
  assert_contains "$LAST_OUTPUT" "Connected database 'postgres'" "Identity checked before restore"
done

# Fail or signal after both directory copies have been written.
cat > "$MOCK_BIN/cp" <<EOF
#!/usr/bin/env bash
"$(command -v cp)" "\$@" || exit 1
if [[ "\$1" == *.sha256 ]]; then
  touch "$TEST_ROOT/copy-reached"
  if [[ "\$COPY_CASE" == TERM ]]; then kill -TERM "\$PPID"; fi
  exit 42
fi
EOF
chmod 700 "$MOCK_BIN/cp"
for scenario in failure TERM; do
  dest="$TEST_ROOT/copy-$scenario"
  expect_fail "Directory copy $scenario aborts backup" env COPY_CASE="$scenario" \
    DATABASE_URL="$SRC_URL" BACKUP_DIR="$dest-local" BACKUP_OFFHOST_TARGET="dir:$dest" \
    BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" BACKUP_PBKDF2_ITER=100000 "$BACKUP_SCRIPT"
  rm "$TEST_ROOT/copy-reached"
  assert_eq "" "$(ls -A "$dest")" "Directory copy $scenario leaves no staging files"
done
rm "$MOCK_BIN/cp"

# A failed container launch must never remove a container by name.
cat > "$MOCK_BIN/docker" <<'EOF'
#!/usr/bin/env bash
case "$1 $2" in
  "network create") echo owned-network ;;
  "run -d") exit 42 ;;
  *) echo "$*" >> "$CLEANUP_LOG" ;;
esac
EOF
chmod 700 "$MOCK_BIN/docker"
expect_fail "Drill aborts on failed container creation" env CLEANUP_LOG="$TEST_ROOT/docker.log" \
  "$REPO_ROOT/tests/ops/test-postgres16-drill.sh"
assert_eq "network rm owned-network" "$(cat "$TEST_ROOT/docker.log")" "Drill removes only the network ID it created"
rm "$MOCK_BIN/docker"

echo "=== 3. Zero-argv secret audit & independent RFC 2104 MAC verification ==="
ARGV_CONTENT="$(cat "$ARGV_LOG")"
assert_not_contains "$ARGV_CONTENT" PrivateTest "No rejected query credentials in argv"
assert_not_contains "$ARGV_CONTENT" "$DB_PASS_PLAIN" "No decoded DB password in tool argv"
assert_not_contains "$ARGV_CONTENT" "$DB_PASS_ENC" "No encoded DB password in tool argv"
assert_not_contains "$ARGV_CONTENT" "$DB_PASS_QUERY_PLAIN" "No decoded query password in tool argv"
assert_not_contains "$ARGV_CONTENT" "$DB_PASS_QUERY_ENC" "No encoded query password in tool argv"
assert_not_contains "$ARGV_CONTENT" "$VALID_KEY" "No encryption key in tool argv"

# Verify every PGPASSFILE observed by mock pg_dump/psql was mode 600.
while IFS= read -r line; do
  [ -z "$line" ] && continue
  assert_eq "600" "${line#*:}" "PGPASSFILE mode is 0600 (${line%:*})"
done < "$PGPASS_MODES_LOG"

# Verify MAC independently using Python hashlib.pbkdf2_hmac + hmac.new (RFC 2104).
if command -v python3 >/dev/null 2>&1; then
  PY_MAC_CHECK="$(python3 - "$VALID_ENC" "$VALID_KEY" <<'PY'
import hashlib, hmac, sys

path, master_key = sys.argv[1], sys.argv[2]
data = open(path, "rb").read()
lines = data.splitlines(keepends=True)
auth_header = b"".join(lines[:6])
mac_line = lines[6].decode("ascii").rstrip("\n")
ct = b"".join(lines[7:])
hdr = dict(line.decode("ascii").rstrip("\n").split("=", 1) for line in lines[1:6])
salt_hex = hdr["SALT"]
iters = int(hdr["ITER"])
expected_mac = mac_line.split("=", 1)[1]
mac_salt = bytes.fromhex(salt_hex[16:32])
mac_pass = f"planetlogi-pgbackup-v2:mac:{salt_hex}:{master_key}".encode("utf-8")
# OpenSSL enc -aes-256-cbc -pbkdf2 -md sha256 derives 32-byte key + 16-byte IV = 48 bytes.
derived = hashlib.pbkdf2_hmac("sha256", mac_pass, mac_salt, iters, dklen=48)
mac_key = derived[:32]
got_mac = hmac.new(mac_key, auth_header + ct, hashlib.sha256).hexdigest()
assert got_mac == expected_mac, f"MAC mismatch: got={got_mac} expected={expected_mac}"
print(mac_key.hex())
PY
)"
  pass "Archive MAC matches independent Python RFC 2104 HMAC-SHA256"
  assert_not_contains "$ARGV_CONTENT" "$PY_MAC_CHECK" "No derived MAC key in tool argv"
fi

echo "=== 4. Target DB safety & legacy bypass rejection ==="
for sys_db in postgres template0 template1; do
  reset_psql_calls
  expect_fail "Restore refuses protected system DB '${sys_db}'" \
    env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
    TARGET_DATABASE_URL="postgres://pl_user:${DB_PASS_ENC}@db.internal:5432/${sys_db}" \
    EXPECTED_TARGET_DB="$sys_db" \
    "$RESTORE_SCRIPT" "$VALID_ENC"
  assert_eq "0" "$(get_psql_calls)" "psql not called for system DB '${sys_db}'"
done

reset_psql_calls
expect_fail "Restore refuses EXPECTED_TARGET_DB mismatch" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  TARGET_DATABASE_URL="$TGT_URL" \
  EXPECTED_TARGET_DB="some_other_db" \
  "$RESTORE_SCRIPT" "$VALID_ENC"
assert_eq "0" "$(get_psql_calls)" "psql not called on EXPECTED_TARGET_DB mismatch"

reset_psql_calls
expect_fail "Restore rejects legacy ALLOW_UNVERIFIED_BACKUP=1" \
  env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
  TARGET_DATABASE_URL="$TGT_URL" \
  EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
  ALLOW_UNVERIFIED_BACKUP=1 \
  "$RESTORE_SCRIPT" "$VALID_ENC"
assert_eq "0" "$(get_psql_calls)" "psql not called when ALLOW_UNVERIFIED_BACKUP=1"

reset_psql_calls
expect_fail "Restore rejects empty encryption key" \
  env BACKUP_ENCRYPTION_KEY="" \
  TARGET_DATABASE_URL="$TGT_URL" \
  EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
  "$RESTORE_SCRIPT" "$VALID_ENC"
assert_eq "0" "$(get_psql_calls)" "psql not called on empty key"

echo "=== 5. Tamper, wrong-key, and checksum spoofing rejection ==="
TAMPER_DIR="${TEST_ROOT}/tamper"
mkdir -p "$TAMPER_DIR"
chmod 700 "$TAMPER_DIR"

rehash_archive() {
  local path="$1"
  local h
  h="$(sha256sum < "$path" | awk '{print $1}')"
  printf '%s  %s\n' "$h" "$(basename "$path")" > "${path}.sha256"
  chmod 600 "$path" "${path}.sha256"
}

run_tamper_expect_reject() {
  local name="$1"
  local path="$2"
  shift 2
  reset_psql_calls
  expect_fail "$name" \
    env BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
    TARGET_DATABASE_URL="$TGT_URL" \
    EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
    "$@" \
    "$RESTORE_SCRIPT" "$path"
  assert_eq "0" "$(get_psql_calls)" "psql never invoked for: ${name}"
}

# 5a. Flip 1 byte in ciphertext + recompute .sha256
T_CT="${TAMPER_DIR}/ct-flip.sql.gz.enc"
python3 - "$VALID_ENC" "$T_CT" <<'PY'
import sys
b = bytearray(open(sys.argv[1], "rb").read())
b[-5] ^= 0x01
open(sys.argv[2], "wb").write(b)
PY
rehash_archive "$T_CT"
run_tamper_expect_reject "Rejects 1-byte ciphertext flip even with valid .sha256" "$T_CT"

# 5b. Tamper header ITER (100001 -> 100000) + recompute .sha256
T_ITER="${TAMPER_DIR}/hdr-iter.sql.gz.enc"
python3 - "$VALID_ENC" "$T_ITER" <<'PY'
import sys
b = open(sys.argv[1], "rb").read().replace(b"ITER=100001\n", b"ITER=100000\n", 1)
open(sys.argv[2], "wb").write(b)
PY
rehash_archive "$T_ITER"
run_tamper_expect_reject "Rejects tampered ITER header" "$T_ITER"

# 5c. Tamper header SALT + recompute .sha256
T_SALT="${TAMPER_DIR}/hdr-salt.sql.gz.enc"
python3 - "$VALID_ENC" "$T_SALT" <<'PY'
import sys
b = open(sys.argv[1], "rb").read()
idx = b.index(b"SALT=") + 5
b2 = bytearray(b)
b2[idx] = ord('0') if b2[idx] != ord('0') else ord('1')
open(sys.argv[2], "wb").write(b2)
PY
rehash_archive "$T_SALT"
run_tamper_expect_reject "Rejects tampered SALT header" "$T_SALT"

# 5d. Tamper header magic
T_MAGIC="${TAMPER_DIR}/hdr-magic.sql.gz.enc"
python3 - "$VALID_ENC" "$T_MAGIC" <<'PY'
import sys
b = open(sys.argv[1], "rb").read().replace(b"PLANETLOGI-PG-BACKUP-V2", b"PLANETLOGI-PG-BACKUP-V1", 1)
open(sys.argv[2], "wb").write(b)
PY
rehash_archive "$T_MAGIC"
run_tamper_expect_reject "Rejects tampered magic header" "$T_MAGIC"

# 5e. Truncate 1 byte
T_TRUNC="${TAMPER_DIR}/ct-trunc.sql.gz.enc"
python3 - "$VALID_ENC" "$T_TRUNC" <<'PY'
import sys
b = open(sys.argv[1], "rb").read()[:-1]
open(sys.argv[2], "wb").write(b)
PY
rehash_archive "$T_TRUNC"
run_tamper_expect_reject "Rejects truncated archive" "$T_TRUNC"

# 5f. Append 1 byte
T_APP="${TAMPER_DIR}/ct-append.sql.gz.enc"
cp "$VALID_ENC" "$T_APP"
printf 'X' >> "$T_APP"
rehash_archive "$T_APP"
run_tamper_expect_reject "Rejects archive with appended trailing byte" "$T_APP"

# 5g. Tamper MAC hex
T_MAC="${TAMPER_DIR}/hdr-mac.sql.gz.enc"
python3 - "$VALID_ENC" "$T_MAC" <<'PY'
import sys
b = open(sys.argv[1], "rb").read()
idx = b.index(b"MAC=") + 4
b2 = bytearray(b)
b2[idx] = ord('a') if b2[idx] != ord('a') else ord('b')
open(sys.argv[2], "wb").write(b2)
PY
rehash_archive "$T_MAC"
run_tamper_expect_reject "Rejects tampered MAC hex" "$T_MAC"

# 5h. CRLF injection in header line
T_CRLF="${TAMPER_DIR}/hdr-crlf.sql.gz.enc"
python3 - "$VALID_ENC" "$T_CRLF" <<'PY'
import sys
b = open(sys.argv[1], "rb").read().replace(b"CIPHER=aes-256-cbc\n", b"CIPHER=aes-256-cbc\r\n", 1)
open(sys.argv[2], "wb").write(b)
PY
rehash_archive "$T_CRLF"
run_tamper_expect_reject "Rejects CRLF-smuggled header" "$T_CRLF"

# 5i. Tampered .sha256 sidecar
T_SUM="${TAMPER_DIR}/bad-sum.sql.gz.enc"
cp "$VALID_ENC" "$T_SUM"
printf '%064d  %s\n' 0 "$(basename "$T_SUM")" > "${T_SUM}.sha256"
chmod 600 "$T_SUM" "${T_SUM}.sha256"
run_tamper_expect_reject "Rejects mismatched .sha256 checksum" "$T_SUM"

# 5j. Spoofed producer path in .sha256
T_SPOOF1="${TAMPER_DIR}/spoof1.sql.gz.enc"
cp "$VALID_ENC" "$T_SPOOF1"
OTHER_HASH="$(sha256sum < "$KEY_FILE_OK" | awk '{print $1}')"
printf '%s  /etc/passwd\n' "$OTHER_HASH" > "${T_SPOOF1}.sha256"
run_tamper_expect_reject "Rejects absolute producer path in .sha256" "$T_SPOOF1"

T_SPOOF2="${TAMPER_DIR}/spoof2.sql.gz.enc"
cp "$VALID_ENC" "$T_SPOOF2"
printf '%s  ../spoof2.sql.gz.enc\n' "$(sha256sum < "$T_SPOOF2" | awk '{print $1}')" > "${T_SPOOF2}.sha256"
run_tamper_expect_reject "Rejects relative traversal path in .sha256" "$T_SPOOF2"

T_SPOOF3="${TAMPER_DIR}/spoof3.sql.gz.enc"
cp "$VALID_ENC" "$T_SPOOF3"
printf '%s  different-archive.sql.gz.enc\n' "$(sha256sum < "$T_SPOOF3" | awk '{print $1}')" > "${T_SPOOF3}.sha256"
run_tamper_expect_reject "Rejects wrong basename in .sha256" "$T_SPOOF3"

# 5k. Missing .sha256 handling
T_NOSUM="${TAMPER_DIR}/no-sum.sql.gz.enc"
cp "$VALID_ENC" "$T_NOSUM"
chmod 600 "$T_NOSUM"
run_tamper_expect_reject "Rejects missing .sha256 by default" "$T_NOSUM"

reset_psql_calls
BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
TARGET_DATABASE_URL="$TGT_URL" \
EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
CREATE_ISOLATED_TARGET=1 \
ALLOW_MISSING_CHECKSUM=1 \
"$RESTORE_SCRIPT" "$T_NOSUM" >/dev/null
pass "ALLOW_MISSING_CHECKSUM=1 succeeds for valid HMAC-authenticated archive"

T_NOSUM_BAD="${TAMPER_DIR}/no-sum-bad.sql.gz.enc"
cp "$T_CT" "$T_NOSUM_BAD"
chmod 600 "$T_NOSUM_BAD"
run_tamper_expect_reject "ALLOW_MISSING_CHECKSUM=1 still rejects tampered archive via HMAC" "$T_NOSUM_BAD" ALLOW_MISSING_CHECKSUM=1

# 5l. Wrong encryption key
WRONG_KEY_FILE="${TEST_ROOT}/wrong-key.txt"
printf '%s\n' "$WRONG_KEY" > "$WRONG_KEY_FILE"
chmod 600 "$WRONG_KEY_FILE"
reset_psql_calls
expect_fail "Rejects wrong encryption key before decrypting" \
  env BACKUP_ENCRYPTION_KEY_FILE="$WRONG_KEY_FILE" \
  TARGET_DATABASE_URL="$TGT_URL" \
  EXPECTED_TARGET_DB="planetlogi_dr_isolated" \
  "$RESTORE_SCRIPT" "$VALID_ENC"
assert_eq "0" "$(get_psql_calls)" "psql never invoked on wrong key"

echo "=== 6. Interrupted run cleanup (SIGTERM and SIGINT) ==="
for sig in TERM INT; do
  INT_DIR="${TEST_ROOT}/int-${sig}"
  mkdir -p "$INT_DIR"
  chmod 700 "$INT_DIR"
  READY_FILE="${TEST_ROOT}/int-${sig}.ready"
  ERR_FILE="${TEST_ROOT}/int-${sig}.err"
  rm -f "$READY_FILE" "$ERR_FILE"
  # Use python3 to spawn the script with SIGINT/SIGTERM at SIG_DFL (non-interactive
  # bash sets SIGINT=SIG_IGN for `cmd &`, which POSIX forbids child traps from overriding).
  rc="$(
    MOCK_PG_DUMP_READY_FILE="$READY_FILE" \
    MOCK_PG_DUMP_SLEEP=30 \
    BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
    DATABASE_URL="$SRC_URL" \
    BACKUP_DIR="$INT_DIR" \
    BACKUP_OFFHOST_MODE="local-only" \
    BACKUP_PBKDF2_ITER="100000" \
    BACKUP_TIMESTAMP="20261223T040000Z" \
    python3 - "$BACKUP_SCRIPT" "$READY_FILE" "$ERR_FILE" "$sig" <<'PY'
import os, signal, subprocess, sys, time

script, ready_file, err_file, sig_name = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
sig = signal.SIGINT if sig_name == "INT" else signal.SIGTERM

def reset_sigs():
    signal.signal(signal.SIGINT, signal.SIG_DFL)
    signal.signal(signal.SIGTERM, signal.SIG_DFL)

with open(err_file, "wb") as ef:
    proc = subprocess.Popen(
        [script],
        stdout=subprocess.DEVNULL,
        stderr=ef,
        preexec_fn=reset_sigs,
    )
    for _ in range(100):
        if os.path.exists(ready_file):
            break
        time.sleep(0.05)
    time.sleep(0.1)
    proc.send_signal(sig)
    try:
        rc = proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()
        with open(err_file, "r", errors="replace") as rf:
            sys.stderr.write(rf.read())
        raise
    print(rc if rc >= 0 else 128 + (-rc))
PY
  )"
  if [ "$rc" -ne 0 ]; then
    pass "Backup exited non-zero on SIG${sig} (rc=${rc})"
  else
    fail "Backup unexpectedly exited 0 on SIG${sig}"
  fi
  leftovers="$(find "$INT_DIR" -mindepth 1 | wc -l | tr -d '[:space:]')"
  assert_eq "0" "$leftovers" "Zero temp dirs or partial archives remain after SIG${sig}"
done

echo "=== 7. Retention policy pruning & MIN_KEEP floor ==="
RET_DIR="${TEST_ROOT}/ret-local"
RET_OFFHOST="${TEST_ROOT}/ret-offhost"
mkdir -p "$RET_DIR" "$RET_OFFHOST"
chmod 700 "$RET_DIR" "$RET_OFFHOST"
printf 'keep me\n' > "${RET_DIR}/notes.txt"

make_aged_dummy() {
  local dir="$1"
  local ts="$2"
  local days_ago="$3"
  local f="${dir}/planetlogi-${ts}.sql.gz.enc"
  printf 'dummy\n' > "$f"
  printf '%064d  planetlogi-%s.sql.gz.enc\n' 0 "$ts" > "${f}.sha256"
  chmod 600 "$f" "${f}.sha256"
  touch -d "${days_ago} days ago" "$f" "${f}.sha256"
}

make_aged_dummy "$RET_DIR" "20261101T000000Z" 50
make_aged_dummy "$RET_DIR" "20261110T000000Z" 40
make_aged_dummy "$RET_DIR" "20261120T000000Z" 30
make_aged_dummy "$RET_DIR" "20261201T000000Z" 20
make_aged_dummy "$RET_DIR" "20261220T000000Z" 3
make_aged_dummy "$RET_OFFHOST" "20261101T000000Z" 50
make_aged_dummy "$RET_OFFHOST" "20261110T000000Z" 40
make_aged_dummy "$RET_OFFHOST" "20261120T000000Z" 30
make_aged_dummy "$RET_OFFHOST" "20261201T000000Z" 20
make_aged_dummy "$RET_OFFHOST" "20261220T000000Z" 3

BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
DATABASE_URL="$SRC_URL" \
BACKUP_DIR="$RET_DIR" \
BACKUP_OFFHOST_TARGET="dir:${RET_OFFHOST}" \
BACKUP_RETENTION_DAYS=7 \
BACKUP_RETENTION_MIN_KEEP=3 \
BACKUP_PBKDF2_ITER="100000" \
BACKUP_TIMESTAMP="20261223T050000Z" \
"$BACKUP_SCRIPT" >/dev/null

# Top 3 newest (20261223, 20261220, 20261201) kept due to MIN_KEEP=3; 20261120/1110/1101 pruned!
kept_local="$(find "$RET_DIR" -maxdepth 1 -name 'planetlogi-*.sql.gz.enc' | wc -l | tr -d '[:space:]')"
kept_offhost="$(find "$RET_OFFHOST" -maxdepth 1 -name 'planetlogi-*.sql.gz.enc' | wc -l | tr -d '[:space:]')"
assert_eq "3" "$kept_local" "Local retention pruned aged archives while honoring MIN_KEEP=3"
assert_eq "3" "$kept_offhost" "Off-host dir retention pruned aged archives while honoring MIN_KEEP=3"
assert_eq "1" "$([ -f "${RET_DIR}/planetlogi-20261201T000000Z.sql.gz.enc" ] && echo 1 || echo 0)" "MIN_KEEP preserved 3rd newest (20d old) archive"
assert_eq "0" "$([ -f "${RET_DIR}/planetlogi-20261120T000000Z.sql.gz.enc" ] && echo 1 || echo 0)" "Aged archive 20261120 pruned"
assert_eq "0" "$([ -f "${RET_DIR}/planetlogi-20261120T000000Z.sql.gz.enc.sha256" ] && echo 1 || echo 0)" "Aged archive .sha256 pruned"
assert_eq "1" "$([ -f "${RET_DIR}/notes.txt" ] && echo 1 || echo 0)" "Unrelated notes.txt left untouched"

# Verify BACKUP_RETENTION_COUNT=2 still respects MIN_KEEP=3.
make_aged_dummy "$RET_DIR" "20261221T000000Z" 2
make_aged_dummy "$RET_OFFHOST" "20261221T000000Z" 2
BACKUP_ENCRYPTION_KEY_FILE="$KEY_FILE_OK" \
DATABASE_URL="$SRC_URL" \
BACKUP_DIR="$RET_DIR" \
BACKUP_OFFHOST_TARGET="dir:${RET_OFFHOST}" \
BACKUP_RETENTION_DAYS=30 \
BACKUP_RETENTION_COUNT=2 \
BACKUP_RETENTION_MIN_KEEP=3 \
BACKUP_PBKDF2_ITER="100000" \
BACKUP_TIMESTAMP="20261223T060000Z" \
"$BACKUP_SCRIPT" >/dev/null
kept_count="$(find "$RET_DIR" -maxdepth 1 -name 'planetlogi-*.sql.gz.enc' | wc -l | tr -d '[:space:]')"
assert_eq "3" "$kept_count" "BACKUP_RETENTION_COUNT=2 respects BACKUP_RETENTION_MIN_KEEP=3"

printf '\n=== Security test summary: %d passed, %d failed ===\n' "$PASS_COUNT" "$FAIL_COUNT"
[ "$FAIL_COUNT" -eq 0 ]
