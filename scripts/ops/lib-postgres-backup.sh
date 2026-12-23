#!/usr/bin/env bash
# PlanetLogi shared PostgreSQL backup/restore security helpers (ISSUE-26 / P5-INFRA-01)
# Sourced by scripts/ops/backup-postgres.sh and scripts/ops/restore-postgres.sh.

PL_ARCHIVE_MAGIC="PLANETLOGI-PG-BACKUP-V2"
PL_CIPHER="aes-256-cbc"
PL_KDF="pbkdf2-hmac-sha256"
PL_DEFAULT_PBKDF2_ITER=600000
PL_MIN_PBKDF2_ITER=100000
PL_MAX_PBKDF2_ITER=2000000
PL_MIN_KEY_LEN=32
PL_MIN_KEY_DISTINCT_CHARS=8
PL_MIN_CIPHERTEXT_BYTES=32
PL_LOG_PREFIX="${PL_LOG_PREFIX:-ops}"

_PL_MASTER_KEY=""

log_info() {
  printf '[%s] %s\n' "$PL_LOG_PREFIX" "$*"
}

log_warn() {
  printf '[%s] WARNING: %s\n' "$PL_LOG_PREFIX" "$*" >&2
}

log_err() {
  printf '[%s] ERROR: %s\n' "$PL_LOG_PREFIX" "$*" >&2
}

die() {
  log_err "$@"
  exit 1
}

require_cmd() {
  local cmd="$1"
  command -v "$cmd" >/dev/null 2>&1 || die "Required command not found: ${cmd}"
}

is_positive_int() {
  local val="$1"
  [[ "$val" =~ ^[0-9]+$ ]] && [ "$val" -ge 1 ]
}

file_size_bytes() {
  local path="$1"
  wc -c < "$path" | tr -d '[:space:]'
}

file_mode_octal() {
  local path="$1"
  local mode=""
  if mode="$(stat -L -c '%a' "$path" 2>/dev/null)"; then
    printf '%s\n' "$mode"
  elif mode="$(stat -c '%a' "$path" 2>/dev/null)"; then
    printf '%s\n' "$mode"
  elif mode="$(stat -Lf '%Lp' "$path" 2>/dev/null)"; then
    printf '%s\n' "$mode"
  elif mode="$(stat -f '%Lp' "$path" 2>/dev/null)"; then
    printf '%s\n' "$mode"
  else
    return 1
  fi
}

file_mtime_epoch() {
  local path="$1"
  local mtime=""
  if mtime="$(stat -c '%Y' "$path" 2>/dev/null)"; then
    printf '%s\n' "$mtime"
  elif mtime="$(stat -f '%m' "$path" 2>/dev/null)"; then
    printf '%s\n' "$mtime"
  else
    return 1
  fi
}

compute_sha256_file() {
  local path="$1"
  local digest=""
  if [ ! -f "$path" ]; then
    die "Cannot compute SHA-256 of missing file: ${path}"
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    digest="$(sha256sum < "$path" | awk '{print tolower($1)}')"
  elif command -v shasum >/dev/null 2>&1; then
    digest="$(shasum -a 256 < "$path" | awk '{print tolower($1)}')"
  elif command -v openssl >/dev/null 2>&1; then
    digest="$(openssl dgst -sha256 < "$path" | awk '{print tolower($NF)}')"
  else
    die "No SHA-256 tool available (need sha256sum, shasum, or openssl)"
  fi
  if ! [[ "$digest" =~ ^[0-9a-f]{64}$ ]]; then
    die "Failed to compute valid SHA-256 digest for ${path}"
  fi
  printf '%s\n' "$digest"
}

constant_time_hex_eq() {
  local a="$1"
  local b="$2"
  local diff=0
  local i
  if ! [[ "$a" =~ ^[0-9a-f]{64}$ ]] || ! [[ "$b" =~ ^[0-9a-f]{64}$ ]]; then
    return 1
  fi
  for ((i = 0; i < 64; i++)); do
    if [ "${a:i:1}" != "${b:i:1}" ]; then
      diff=1
    fi
  done
  [ "$diff" -eq 0 ]
}

count_distinct_chars() {
  local str="$1"
  local limit="$2"
  local distinct=""
  local len=${#str}
  local dlen=0
  local i j ch found
  for ((i = 0; i < len; i++)); do
    ch="${str:i:1}"
    found=0
    for ((j = 0; j < dlen; j++)); do
      if [ "${distinct:j:1}" = "$ch" ]; then
        found=1
        break
      fi
    done
    if [ "$found" -eq 0 ]; then
      distinct+="$ch"
      dlen=$((dlen + 1))
      if [ "$dlen" -ge "$limit" ]; then
        break
      fi
    fi
  done
  printf '%d\n' "$dlen"
}

load_and_validate_encryption_key() {
  local LC_ALL=C
  local has_env=0
  local has_file=0
  local raw_key=""
  local key_file=""
  local mode=""
  local file_bytes=0
  local expected_bytes=0
  local distinct_count=0
  local lowered=""

  if [ "${BACKUP_ENCRYPTION_KEY+x}" = "x" ]; then
    has_env=1
  fi
  if [ "${BACKUP_ENCRYPTION_KEY_FILE+x}" = "x" ]; then
    has_file=1
  fi

  if [ "$has_env" -eq 1 ] && [ "$has_file" -eq 1 ]; then
    die "Set either BACKUP_ENCRYPTION_KEY_FILE or BACKUP_ENCRYPTION_KEY, not both"
  fi
  if [ "$has_env" -eq 0 ] && [ "$has_file" -eq 0 ]; then
    die "Encryption key required: set BACKUP_ENCRYPTION_KEY_FILE (preferred) or BACKUP_ENCRYPTION_KEY"
  fi

  if [ "$has_file" -eq 1 ]; then
    key_file="$BACKUP_ENCRYPTION_KEY_FILE"
    if [ -z "$key_file" ]; then
      die "BACKUP_ENCRYPTION_KEY_FILE must not be empty"
    fi
    if [ ! -f "$key_file" ] || [ ! -r "$key_file" ]; then
      die "BACKUP_ENCRYPTION_KEY_FILE is missing, not a regular file, or unreadable: ${key_file}"
    fi
    mode="$(file_mode_octal "$key_file")" || die "Unable to inspect permissions of BACKUP_ENCRYPTION_KEY_FILE"
    if ! [[ "$mode" =~ ^[0-7]+$ ]]; then
      die "Unable to parse permissions of BACKUP_ENCRYPTION_KEY_FILE"
    fi
    if (( (8#$mode & 077) != 0 )); then
      die "BACKUP_ENCRYPTION_KEY_FILE has overly permissive mode ${mode} (must not grant group/other access; run chmod 600)"
    fi
    file_bytes="$(file_size_bytes "$key_file")"
    if [ "$file_bytes" -eq 0 ]; then
      die "BACKUP_ENCRYPTION_KEY_FILE is empty"
    fi
    IFS= read -r -d '' raw_key < "$key_file" || true
    if [[ "$raw_key" == *$'\n' ]]; then
      raw_key="${raw_key%$'\n'}"
      expected_bytes=$(( ${#raw_key} + 1 ))
    else
      expected_bytes=${#raw_key}
    fi
    # Catch embedded NUL bytes dropped by bash read.
    local c_len
    c_len="$(LC_ALL=C printf '%s' "$raw_key" | wc -c | tr -d '[:space:]')"
    if [ "$file_bytes" -ne "$expected_bytes" ] && [ "$file_bytes" -ne "$((c_len + 1))" ] && [ "$file_bytes" -ne "$c_len" ]; then
      die "BACKUP_ENCRYPTION_KEY_FILE contains invalid characters (such as NUL bytes)"
    fi
  else
    raw_key="$BACKUP_ENCRYPTION_KEY"
  fi

  if [ -z "$raw_key" ]; then
    die "Encryption key must not be empty"
  fi

  # Reject control characters (0x00-0x1f, 0x7f), including newlines, CR, and tabs.
  if [[ "$raw_key" == *[[:cntrl:]]* ]]; then
    die "Encryption key must be a single line without control characters"
  fi

  if [ "${#raw_key}" -lt "$PL_MIN_KEY_LEN" ]; then
    die "Encryption key is too short (minimum ${PL_MIN_KEY_LEN} characters required)"
  fi

  distinct_count="$(count_distinct_chars "$raw_key" "$PL_MIN_KEY_DISTINCT_CHARS")"
  if [ "$distinct_count" -lt "$PL_MIN_KEY_DISTINCT_CHARS" ]; then
    die "Encryption key is too weak (minimum ${PL_MIN_KEY_DISTINCT_CHARS} distinct characters required)"
  fi

  lowered="$(printf '%s' "$raw_key" | tr '[:upper:]' '[:lower:]')"
  local bad_token
  for bad_token in \
    "changeme" \
    "replace-me" \
    "replaceme" \
    "placeholder" \
    "example" \
    "password" \
    "default" \
    "your-" \
    "00000000" \
    "12345678" \
    "test-key" \
    "dummy"; do
    if [[ "$lowered" == *"$bad_token"* ]]; then
      die "Encryption key rejected: appears to be a weak or placeholder value"
    fi
  done

  _PL_MASTER_KEY="$raw_key"
}

validate_pbkdf2_iter() {
  local iter="$1"
  if ! [[ "$iter" =~ ^[0-9]+$ ]]; then
    die "PBKDF2 iteration count must be an integer between ${PL_MIN_PBKDF2_ITER} and ${PL_MAX_PBKDF2_ITER}"
  fi
  if [ "$iter" -lt "$PL_MIN_PBKDF2_ITER" ] || [ "$iter" -gt "$PL_MAX_PBKDF2_ITER" ]; then
    die "PBKDF2 iteration count must be between ${PL_MIN_PBKDF2_ITER} and ${PL_MAX_PBKDF2_ITER}"
  fi
}

validate_db_name() {
  local db="$1"
  if ! [[ "$db" =~ ^[A-Za-z_][A-Za-z0-9_-]{0,62}$ ]]; then
    die "Invalid PostgreSQL database name: ${db}"
  fi
}

url_decode_into() {
  local out_var="$1"
  local input="$2"
  local result=""
  local len=${#input}
  local i=0
  local ch hex oct
  while [ "$i" -lt "$len" ]; do
    ch="${input:i:1}"
    if [ "$ch" = "%" ]; then
      if [ $((i + 2)) -ge "$len" ]; then
        die "Malformed percent-encoding in database URL"
      fi
      hex="${input:i+1:2}"
      if ! [[ "$hex" =~ ^[0-9A-Fa-f]{2}$ ]]; then
        die "Invalid percent-encoding escape in database URL"
      fi
      if [ "$hex" = "00" ]; then
        die "Database URL must not contain NUL bytes"
      fi
      printf -v oct '%03o' "$((16#$hex))"
      printf -v result '%s%b' "$result" "\\0${oct}"
      i=$((i + 3))
    else
      result+="$ch"
      i=$((i + 1))
    fi
  done
  printf -v "$out_var" '%s' "$result"
}

escape_pgpass_field() {
  local val="$1"
  val="${val//\\/\\\\}"
  val="${val//:/\\:}"
  printf '%s' "$val"
}

# Parses a postgres:// or postgresql:// URI without exposing credentials in argv.
# Populates:
#   <PREFIX>_SANITIZED_URL
#   <PREFIX>_MAINT_SANITIZED_URL
#   <PREFIX>_PGPASSFILE
#   <PREFIX>_DBNAME
#   <PREFIX>_HOST
#   <PREFIX>_PORT
#   <PREFIX>_USER
prepare_pg_connection() {
  local raw_url="$1"
  local work_dir="$2"
  local prefix="$3"
  local include_maint_db="${4:-0}"

  if [ -z "$raw_url" ]; then
    die "Database URL for ${prefix} must not be empty"
  fi
  local LC_ALL=C
  if [[ "$raw_url" == *[[:cntrl:]]* ]]; then
    die "Database URL for ${prefix} must not contain control characters"
  fi

  local scheme="" rest=""
  case "$raw_url" in
    postgres://*)
      scheme="postgres"
      rest="${raw_url#postgres://}"
      ;;
    postgresql://*)
      scheme="postgresql"
      rest="${raw_url#postgresql://}"
      ;;
    *)
      die "Database URL for ${prefix} must use postgres:// or postgresql:// scheme"
      ;;
  esac

  local query="" path_part="" authority=""
  if [[ "$rest" == *\?* ]]; then
    query="${rest#*\?}"
    rest="${rest%%\?*}"
  fi
  # Reject URL fragments
  if [[ "$query" == *#* ]] || [[ "$rest" == *#* ]]; then
    die "Database URL for ${prefix} must not contain URL fragments"
  fi

  if [[ "$rest" != */* ]]; then
    die "Database URL for ${prefix} must include a database name path (e.g. /planetlogi)"
  fi
  authority="${rest%%/*}"
  path_part="${rest#*/}"
  if [ -z "$path_part" ] || [[ "$path_part" == */* ]]; then
    die "Database URL for ${prefix} must specify a single database name"
  fi

  local dbname=""
  url_decode_into dbname "$path_part"
  validate_db_name "$dbname"

  local userinfo="" hostport="$authority"
  if [[ "$authority" == *@* ]]; then
    userinfo="${authority%@*}"
    hostport="${authority##*@}"
  fi

  local user_raw="" pass_raw="" has_userinfo_pass=0
  if [ -n "$userinfo" ]; then
    if [[ "$userinfo" == *:* ]]; then
      user_raw="${userinfo%%:*}"
      pass_raw="${userinfo#*:}"
      has_userinfo_pass=1
    else
      user_raw="$userinfo"
    fi
  fi

  local host="" port="5432"
  if [[ "$hostport" == \[* ]]; then
    if ! [[ "$hostport" =~ ^\[([^\]]+)\](:([0-9]+))?$ ]]; then
      die "Invalid IPv6 host specification in database URL for ${prefix}"
    fi
    host="${BASH_REMATCH[1]}"
    if [ -n "${BASH_REMATCH[3]:-}" ]; then
      port="${BASH_REMATCH[3]}"
    fi
  elif [[ "$hostport" == *:* ]]; then
    host="${hostport%:*}"
    port="${hostport##*:}"
    if [[ "$host" == *:* ]]; then
      die "Invalid host:port specification in database URL for ${prefix}"
    fi
  else
    host="$hostport"
  fi

  if [ -z "$host" ]; then
    die "Database host is missing in URL for ${prefix}"
  fi
  if ! [[ "$port" =~ ^[0-9]+$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    die "Invalid database port in URL for ${prefix}"
  fi

  local has_query_pass=0 query_pass="" safe_query=""
  if [ -n "$query" ]; then
    local IFS='&'
    local -a params=()
    read -r -a params <<< "$query"
    local param pkey pkey_lower pval
    for param in "${params[@]}"; do
      if [ -z "$param" ]; then
        continue
      fi
      if [[ "$param" == *=* ]]; then
        pkey="${param%%=*}"
        pval="${param#*=}"
      else
        pkey="$param"
        pval=""
      fi
      pkey_lower="$(printf '%s' "$pkey" | tr '[:upper:]' '[:lower:]')"
      case "$pkey_lower" in
        password)
          if [ "$has_userinfo_pass" -eq 1 ]; then
            die "Database URL for ${prefix} specifies password in both userinfo and query string"
          fi
          has_query_pass=1
          url_decode_into query_pass "$pval"
          ;;
        passfile)
          # Strip caller-supplied passfile parameter; controlled via PGPASSFILE env var.
          ;;
        sslmode|connect_timeout|application_name|sslrootcert|sslcert|sslkey|target_session_attrs)
          if [ -n "$safe_query" ]; then
            safe_query+="&${param}"
          else
            safe_query="$param"
          fi
          ;;
        *)
          # Reject encoded names too. libpq decodes them before interpretation.
          die "Unsupported database URL parameter for ${prefix}"
          ;;
      esac
    done
  fi

  local user_decoded=""
  if [ -n "$user_raw" ]; then
    url_decode_into user_decoded "$user_raw"
  fi

  local db_password="" has_password=0
  if [ "$has_userinfo_pass" -eq 1 ]; then
    url_decode_into db_password "$pass_raw"
    has_password=1
  elif [ "$has_query_pass" -eq 1 ]; then
    db_password="$query_pass"
    has_password=1
  elif [ "${PGPASSWORD+x}" = "x" ] && [ -n "$PGPASSWORD" ]; then
    db_password="$PGPASSWORD"
    has_password=1
  fi

  local pgpass_path=""
  if [ "$has_password" -eq 1 ]; then
    if [[ "$db_password" == *[[:cntrl:]]* ]]; then
      die "Database password for ${prefix} must not contain control characters"
    fi
    pgpass_path="${work_dir}/${prefix}.pgpass"
    local esc_host esc_port esc_db esc_user esc_pass
    esc_host="$(escape_pgpass_field "$host")"
    esc_port="$(escape_pgpass_field "$port")"
    esc_db="$(escape_pgpass_field "$dbname")"
    if [ -n "$user_decoded" ]; then
      esc_user="$(escape_pgpass_field "$user_decoded")"
    elif [ -n "${PGUSER:-}" ]; then
      esc_user="$(escape_pgpass_field "$PGUSER")"
    else
      esc_user="*"
    fi
    esc_pass="$(escape_pgpass_field "$db_password")"
    (
      umask 077
      : > "$pgpass_path"
      chmod 600 "$pgpass_path"
      printf '%s:%s:%s:%s:%s\n' "$esc_host" "$esc_port" "$esc_db" "$esc_user" "$esc_pass" >> "$pgpass_path"
      if [ "$include_maint_db" -eq 1 ] && [ "$dbname" != "postgres" ]; then
        printf '%s:%s:postgres:%s:%s\n' "$esc_host" "$esc_port" "$esc_user" "$esc_pass" >> "$pgpass_path"
      fi
    )
    chmod 600 "$pgpass_path"
  elif [ -n "${PGPASSFILE:-}" ]; then
    if [ ! -f "$PGPASSFILE" ] || [ ! -r "$PGPASSFILE" ]; then
      die "Configured PGPASSFILE is missing or unreadable: ${PGPASSFILE}"
    fi
    local pgpass_mode
    pgpass_mode="$(file_mode_octal "$PGPASSFILE")" || die "Unable to inspect PGPASSFILE permissions"
    if (( (8#$pgpass_mode & 077) != 0 )); then
      die "PGPASSFILE has overly permissive mode ${pgpass_mode} (must be 0600 or stricter)"
    fi
    pgpass_path="$PGPASSFILE"
  fi

  local auth_sanitized=""
  if [ -n "$user_raw" ]; then
    auth_sanitized="${user_raw}@${hostport}"
  else
    auth_sanitized="$hostport"
  fi

  local sanitized_url="${scheme}://${auth_sanitized}/${path_part}"
  local maint_url="${scheme}://${auth_sanitized}/postgres"
  if [ -n "$safe_query" ]; then
    sanitized_url+="?${safe_query}"
    maint_url+="?${safe_query}"
  fi

  printf -v "${prefix}_SANITIZED_URL" '%s' "$sanitized_url"
  printf -v "${prefix}_MAINT_SANITIZED_URL" '%s' "$maint_url"
  printf -v "${prefix}_PGPASSFILE" '%s' "$pgpass_path"
  printf -v "${prefix}_DBNAME" '%s' "$dbname"
  printf -v "${prefix}_HOST" '%s' "$host"
  printf -v "${prefix}_PORT" '%s' "$port"
  printf -v "${prefix}_USER" '%s' "$user_decoded"
}

write_domain_passfile() {
  local domain="$1"
  local salt_hex="$2"
  local out_file="$3"
  if [ -z "$_PL_MASTER_KEY" ]; then
    die "Encryption key has not been loaded"
  fi
  if ! [[ "$salt_hex" =~ ^[0-9a-f]{32}$ ]]; then
    die "Internal error: invalid salt format"
  fi
  (
    umask 077
    : > "$out_file"
    chmod 600 "$out_file"
    printf 'planetlogi-pgbackup-v2:%s:%s:%s\n' "$domain" "$salt_hex" "$_PL_MASTER_KEY" > "$out_file"
  )
  chmod 600 "$out_file"
}

# Derives a 256-bit domain-separated MAC key (64 lowercase hex chars) without placing
# any secret material in process arguments.
derive_mac_key_hex() {
  local salt_hex="$1"
  local iter="$2"
  local work_dir="$3"
  local mac_salt="${salt_hex:16:16}"
  local pass_file=""
  local kdf_out=""
  local mac_key=""

  pass_file="$(mktemp "${work_dir}/mac-pass.XXXXXX")"
  chmod 600 "$pass_file"
  write_domain_passfile "mac" "$salt_hex" "$pass_file"

  if ! kdf_out="$(openssl enc -aes-256-cbc -pbkdf2 -iter "$iter" -md sha256 \
      -S "$mac_salt" -pass "file:${pass_file}" -P </dev/null 2>/dev/null)"; then
    rm -f "$pass_file"
    die "Failed to derive HMAC authentication key via OpenSSL PBKDF2"
  fi
  rm -f "$pass_file"

  mac_key="$(printf '%s\n' "$kdf_out" | awk -F= '$1=="key" || $1=="key " { gsub(/[[:space:]]/, "", $2); print tolower($2) }')"
  if ! [[ "$mac_key" =~ ^[0-9a-f]{64}$ ]]; then
    die "Derived HMAC key had unexpected format"
  fi
  printf '%s\n' "$mac_key"
}

# Pure-Bash RFC 2104 HMAC-SHA256 over one or more files.
# Secret key material is fed through bash builtin printf to openssl stdin; zero secrets in argv.
hmac_sha256_streams() {
  local key_hex="$1"
  local work_dir="$2"
  shift 2
  if ! [[ "$key_hex" =~ ^[0-9a-f]{64}$ ]]; then
    die "Internal error: invalid HMAC key format"
  fi

  local ipad_esc="" opad_esc=""
  local i byte
  for ((i = 0; i < 64; i += 2)); do
    byte=$((16#${key_hex:i:2}))
    printf -v ipad_esc '%s\\0%03o' "$ipad_esc" "$((byte ^ 0x36))"
    printf -v opad_esc '%s\\0%03o' "$opad_esc" "$((byte ^ 0x5c))"
  done
  for ((i = 32; i < 64; i++)); do
    ipad_esc+='\0066'
    opad_esc+='\0134'
  done

  local inner_file=""
  local mac_out=""
  inner_file="$(mktemp "${work_dir}/hmac-inner.XXXXXX")"
  chmod 600 "$inner_file"

  if ! {
    printf '%b' "$ipad_esc"
    cat "$@"
  } | openssl dgst -sha256 -binary > "$inner_file"; then
    rm -f "$inner_file"
    die "Failed computing inner HMAC-SHA256 digest"
  fi

  if ! mac_out="$({
    printf '%b' "$opad_esc"
    cat "$inner_file"
  } | openssl dgst -sha256 | awk '{print tolower($NF)}')"; then
    rm -f "$inner_file"
    die "Failed computing outer HMAC-SHA256 digest"
  fi
  rm -f "$inner_file"

  if ! [[ "$mac_out" =~ ^[0-9a-f]{64}$ ]]; then
    die "Computed HMAC-SHA256 digest had unexpected format"
  fi
  printf '%s\n' "$mac_out"
}

# Verifies a sidecar .sha256 manifest against the explicitly selected archive path only.
# Never invokes `sha256sum -c` and never reads a producer-supplied path.
verify_sha256_manifest() {
  local enc_file="$1"
  local checksum_file="$2"
  local enc_base=""
  local line_count=0
  local first_line=""
  local expected_hash=""
  local manifest_path=""
  local actual_hash=""

  enc_base="$(basename "$enc_file")"
  line_count="$(awk 'NF > 0 { c++ } END { print c + 0 }' "$checksum_file")"
  if [ "$line_count" -ne 1 ]; then
    die "Checksum manifest must contain exactly 1 non-empty entry: ${checksum_file}"
  fi

  first_line="$(awk 'NF > 0 { print; exit }' "$checksum_file")"
  # Strip optional trailing CR for CRLF tolerance only on manifest sidecar text.
  first_line="${first_line%$'\r'}"

  if ! [[ "$first_line" =~ ^\\?([0-9A-Fa-f]{64})[[:space:]]+\*?([^[:space:]].*)$ ]]; then
    die "Malformed SHA-256 checksum manifest: ${checksum_file}"
  fi
  expected_hash="$(printf '%s' "${BASH_REMATCH[1]}" | tr '[:upper:]' '[:lower:]')"
  manifest_path="${BASH_REMATCH[2]}"

  # Reject any directory traversal, slashes, or mismatched filename in the manifest.
  if [[ "$manifest_path" == */* ]] || [[ "$manifest_path" == *\\* ]] || [[ "$manifest_path" == *".."* ]]; then
    die "Checksum manifest contains disallowed path entry (expected basename ${enc_base})"
  fi
  if [ "$manifest_path" != "$enc_base" ]; then
    die "Checksum manifest filename mismatch: manifest references '${manifest_path}', selected archive is '${enc_base}'"
  fi

  actual_hash="$(compute_sha256_file "$enc_file")"
  if ! constant_time_hex_eq "$actual_hash" "$expected_hash"; then
    die "SHA-256 transport checksum mismatch for ${enc_base}"
  fi
  log_info "SHA-256 transport checksum OK for ${enc_base} (unkeyed transport check only; MAC verification next)"
}

# Kills descendant processes of a PID using /proc when available, plus pkill fallback.
kill_process_tree() {
  local pid="$1"
  local sig="${2:-TERM}"
  local child=""
  if [ -z "$pid" ]; then
    return 0
  fi
  if [ -r "/proc/${pid}/task/${pid}/children" ]; then
    for child in $(cat "/proc/${pid}/task/${pid}/children" 2>/dev/null || true); do
      kill_process_tree "$child" "$sig"
    done
  elif command -v pkill >/dev/null 2>&1; then
    pkill "-${sig}" -P "$pid" 2>/dev/null || true
  fi
  kill "-${sig}" "$pid" 2>/dev/null || true
}
