#!/usr/bin/env bash
# CORS preflight check for Phase 2 (Requirements 15.1-15.4, 20.8).
#
# Usage: scripts/check-cors.sh [BASE_URL]
#   BASE_URL defaults to $API_BASE_URL or http://127.0.0.1:3000
#   ALLOWED_ORIGIN defaults to http://localhost:5173
#
# Requires a running `sam local start-api`. Sends no credentials.
# Exits non-zero if any check fails.

set -u

BASE_URL="${1:-${API_BASE_URL:-http://127.0.0.1:3000}}"
BASE_URL="${BASE_URL%/}"
ORIGIN="${ALLOWED_ORIGIN:-http://localhost:5173}"
# Any well-formed UUID; the preflight and the 401 do not need the disk to exist.
DISK_ID="00000000-0000-4000-8000-000000000000"

FAILURES=0
HEADERS=""
STATUS=""

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }

# Print the value of a response header (case-insensitive name), CR stripped.
header_value() {
  printf '%s\n' "$HEADERS" | tr -d '\r' \
    | awk -v name="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" '
        { i = index($0, ":"); if (i == 0) next
          k = tolower(substr($0, 1, i - 1))
          if (k == name) { v = substr($0, i + 1); sub(/^[ \t]+/, "", v); print v; exit } }'
}

# Case-insensitive check that a comma-separated header list contains a token.
list_contains() {
  printf '%s' "$1" | tr -d ' ' | tr '[:upper:]' '[:lower:]' | tr ',' '\n' \
    | grep -qx "$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')"
}

# Run curl -i; fill HEADERS (last response header block) and STATUS.
do_request() {
  local out
  if ! out="$(curl -s -i --max-time 10 "$@")"; then
    HEADERS=""
    STATUS="000"
    return 1
  fi
  STATUS="$(printf '%s\n' "$out" | tr -d '\r' | awk '/^HTTP\//{s=$2} END{print s}')"
  HEADERS="$(printf '%s\n' "$out" | tr -d '\r' | awk '/^HTTP\//{h=""} {h=h $0 "\n"} /^$/{exit} END{printf "%s", h}')"
  return 0
}

check_origin() {
  local label="$1" got
  got="$(header_value Access-Control-Allow-Origin)"
  if [ "$got" = "$ORIGIN" ]; then
    pass "$label: Access-Control-Allow-Origin = $ORIGIN"
  else
    fail "$label: Access-Control-Allow-Origin expected '$ORIGIN', got '${got:-<missing>}'"
  fi
}

check_preflight() {
  local label="$1" path="$2" method="$3" got item

  if ! do_request -X OPTIONS "$BASE_URL$path" \
    -H "Origin: $ORIGIN" \
    -H "Access-Control-Request-Method: $method" \
    -H "Access-Control-Request-Headers: authorization,content-type"; then
    fail "$label: request failed (is SAM Local running at $BASE_URL?)"
    return
  fi

  case "$STATUS" in
    2??) pass "$label: preflight status $STATUS" ;;
    *) fail "$label: preflight expected 2xx, got $STATUS" ;;
  esac

  check_origin "$label"

  got="$(header_value Access-Control-Allow-Headers)"
  for item in Authorization Content-Type; do
    if list_contains "$got" "$item"; then
      pass "$label: Allow-Headers includes $item"
    else
      fail "$label: Allow-Headers missing $item (got '${got:-<missing>}')"
    fi
  done

  got="$(header_value Access-Control-Allow-Methods)"
  for item in GET POST PUT DELETE; do
    if list_contains "$got" "$item"; then
      pass "$label: Allow-Methods includes $item"
    else
      fail "$label: Allow-Methods missing $item (got '${got:-<missing>}')"
    fi
  done
}

# CORS headers must also be present on error responses (Requirement 15.3).
check_error_response() {
  local label="$1" expected="$2" method="$3" path="$4" got item

  if ! do_request -X "$method" "$BASE_URL$path" -H "Origin: $ORIGIN"; then
    fail "$label: request failed (is SAM Local running at $BASE_URL?)"
    return
  fi

  if [ "$STATUS" = "$expected" ]; then
    pass "$label: status $STATUS"
  else
    fail "$label: expected status $expected, got $STATUS"
  fi

  check_origin "$label"

  got="$(header_value Access-Control-Allow-Headers)"
  for item in Authorization Content-Type; do
    if list_contains "$got" "$item"; then
      pass "$label: Allow-Headers includes $item"
    else
      fail "$label: Allow-Headers missing $item (got '${got:-<missing>}')"
    fi
  done

  got="$(header_value Access-Control-Allow-Methods)"
  for item in GET POST PUT DELETE; do
    if list_contains "$got" "$item"; then
      pass "$label: Allow-Methods includes $item"
    else
      fail "$label: Allow-Methods missing $item (got '${got:-<missing>}')"
    fi
  done
}

echo "CORS check against $BASE_URL with Origin $ORIGIN"
echo

check_preflight "OPTIONS /disks" "/disks" "POST"
check_preflight "OPTIONS /disks/{diskId}" "/disks/$DISK_ID" "PUT"
check_preflight "OPTIONS /disks/{diskId}/save" "/disks/$DISK_ID/save" "POST"

# 401: GET /disks with no Authorization header.
check_error_response "401 GET /disks (no token)" "401" "GET" "/disks"
# 404: a path that matches no route (handled by the Lambda).
check_error_response "404 GET /no-such-route" "404" "GET" "/no-such-route"

echo
if [ "$FAILURES" -eq 0 ]; then
  echo "All CORS checks passed."
  exit 0
fi
echo "$FAILURES CORS check(s) failed."
exit 1
