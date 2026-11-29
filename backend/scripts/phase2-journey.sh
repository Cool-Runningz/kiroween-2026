#!/usr/bin/env bash
# Phase 2 local end-to-end journey (Requirement 20.1-20.7, 20.10).
#
# Usage: scripts/phase2-journey.sh [SAM_LOCAL_LOG_FILE]
#   API_URL  base URL of the running API (default http://127.0.0.1:3000)
#
# This script only calls the API with curl. It does not start Docker, DynamoDB
# Local, SAM Local, or any server; start those first. It needs curl and node
# (node parses JSON). No AWS tooling or credentials are used.
#
# If SAM_LOCAL_LOG_FILE is given, the script fails if the issued management
# token appears in it.
#
# Every GET /disks assertion goes through list_until, which retries a bounded
# number of times to tolerate GSI1 eventual consistency on real AWS.

set -u

API_URL="${API_URL:-http://127.0.0.1:3000}"
API_URL="${API_URL%/}"
LOG_FILE="${1:-}"

LIST_ATTEMPTS=10
LIST_SLEEP=0.5

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAILURES=0
STATUS=""
BODY_FILE="$WORK_DIR/body.json"

pass() { echo "PASS: $1"; }
fail() { echo "FAIL: $1"; FAILURES=$((FAILURES + 1)); }

check() { # check <description> <expected> <actual>
  if [ "$2" = "$3" ]; then
    pass "$1"
  else
    fail "$1 (expected '$2', got '$3')"
  fi
}

# json_get <file> <js-expression over d>; prints the value, or nothing if absent/invalid.
json_get() {
  node -e '
    const fs = require("fs");
    let d;
    try { d = JSON.parse(fs.readFileSync(process.argv[1], "utf8")); } catch { process.exit(0); }
    let v;
    try { v = eval(process.argv[2]); } catch { process.exit(0); }
    if (v !== undefined && v !== null) process.stdout.write(typeof v === "object" ? JSON.stringify(v) : String(v));
  ' "$1" "$2"
}

# request <method> <path> <token-or-empty> [json-body]
# Sets STATUS and writes the response body to $BODY_FILE.
request() {
  local method="$1" path="$2" token="$3" data="${4:-}"
  local args=(-sS -o "$BODY_FILE" -w '%{http_code}' -X "$method")
  if [ -n "$token" ]; then
    args+=(-H "Authorization: Bearer $token")
  fi
  if [ -n "$data" ]; then
    args+=(-H "Content-Type: application/json" --data "$data")
  fi
  STATUS="$(curl "${args[@]}" "$API_URL$path")" || STATUS="000"
}

# list_until <description> <token-or-empty> <expected-status> [js-condition over d]
# Retries GET /disks up to LIST_ATTEMPTS times, sleeping LIST_SLEEP seconds
# between attempts, until the status matches and the optional condition holds.
list_until() {
  local desc="$1" token="$2" want_status="$3" cond="${4:-true}"
  local attempt=1
  while :; do
    request GET /disks "$token"
    if [ "$STATUS" = "$want_status" ] && [ "$(json_get "$BODY_FILE" "($cond) ? 'ok' : ''")" = "ok" ]; then
      pass "$desc"
      return 0
    fi
    if [ "$attempt" -ge "$LIST_ATTEMPTS" ]; then
      fail "$desc (status '$STATUS' after $attempt attempts)"
      return 1
    fi
    attempt=$((attempt + 1))
    sleep "$LIST_SLEEP"
  done
}

disk_body() { # disk_body <name>
  printf '{"name":"%s","creatorLabel":"Journey","colors":["classic-gray"],"labelStyle":"typewriter"}' "$1"
}

# --- Preflight ---------------------------------------------------------------

command -v curl >/dev/null 2>&1 || { echo "FAIL: curl is required"; exit 1; }
command -v node >/dev/null 2>&1 || { echo "FAIL: node is required"; exit 1; }
if [ -n "$LOG_FILE" ] && [ ! -r "$LOG_FILE" ]; then
  echo "FAIL: SAM Local log file not readable: $LOG_FILE"
  exit 1
fi

echo "Phase 2 journey against $API_URL"

# --- 20.1 First create (no token) -------------------------------------------

request POST /disks "" "$(disk_body "Journey one")"
check "POST /disks without token returns 201" "201" "$STATUS"
TOKEN="$(json_get "$BODY_FILE" "d.managementToken")"
DISK1="$(json_get "$BODY_FILE" "d.diskId")"
if [ -n "$TOKEN" ] && [ -n "$DISK1" ]; then
  pass "create response includes managementToken and diskId"
else
  fail "create response includes managementToken and diskId"
  echo "Cannot continue without a token and disk id."
  exit 1
fi

# --- 20.2 List and 401s -----------------------------------------------------

list_until "GET /disks with token returns the created disk" "$TOKEN" 200 \
  "Array.isArray(d.disks) && d.disks.some(x => x.diskId === '$DISK1')"
list_until "GET /disks with no token returns 401" "" 401
WRONG_TOKEN="$(printf 'A%.0s' $(seq 1 43))"
list_until "GET /disks with a wrong well-formed token returns 401" "$WRONG_TOKEN" 401

# --- 20.3 Second create with the token --------------------------------------

request POST /disks "$TOKEN" "$(disk_body "Journey two")"
check "second POST /disks with token returns 201" "201" "$STATUS"
DISK2="$(json_get "$BODY_FILE" "d.diskId")"
if [ -z "$(json_get "$BODY_FILE" "d.managementToken")" ]; then
  pass "second create response has no managementToken"
else
  fail "second create response has no managementToken"
fi
list_until "GET /disks then returns both disks" "$TOKEN" 200 \
  "d.disks.length === 2 && d.disks.some(x => x.diskId === '$DISK1') && d.disks.some(x => x.diskId === '$DISK2')"

# --- 20.4 Ownership: second identity ----------------------------------------

request POST /disks "" "$(disk_body "Other identity")"
check "second identity POST /disks returns 201" "201" "$STATUS"
TOKEN_B="$(json_get "$BODY_FILE" "d.managementToken")"
DISK_B="$(json_get "$BODY_FILE" "d.diskId")"
if [ -z "$TOKEN_B" ]; then
  fail "second identity received a managementToken"
  echo "Cannot continue without a second token."
  exit 1
fi

request GET "/disks/$DISK1" "$TOKEN_B"
check "GET /disks/{diskId} with another identity's token returns 404" "404" "$STATUS"
cp "$BODY_FILE" "$WORK_DIR/foreign.json"
MISSING_ID="00000000-0000-4000-8000-000000000000"
request GET "/disks/$MISSING_ID" "$TOKEN_B"
check "GET /disks/{nonexistent} returns 404" "404" "$STATUS"
if cmp -s "$WORK_DIR/foreign.json" "$BODY_FILE"; then
  pass "foreign-disk 404 body is identical to nonexistent-disk 404 body"
else
  fail "foreign-disk 404 body is identical to nonexistent-disk 404 body"
fi

# --- 20.5 Update changes name, not publishedGeneration ----------------------

request PUT "/disks/$DISK1" "$TOKEN" "$(disk_body "Renamed disk")"
check "PUT /disks/{diskId} returns 200" "200" "$STATUS"
check "PUT returns the new name" "Renamed disk" "$(json_get "$BODY_FILE" "d.name")"
check "PUT leaves publishedGeneration at 0" "0" "$(json_get "$BODY_FILE" "d.publishedGeneration")"

# --- 20.6 Save and stale save -----------------------------------------------

request POST "/disks/$DISK1/save" "$TOKEN" '{"expectedGeneration":0}'
check "POST save with expectedGeneration 0 returns 200" "200" "$STATUS"
check "save returns publishedGeneration 1" "1" "$(json_get "$BODY_FILE" "d.publishedGeneration")"
request POST "/disks/$DISK1/save" "$TOKEN" '{"expectedGeneration":0}'
check "repeat save with expectedGeneration 0 returns 409" "409" "$STATUS"
check "repeat save returns code STALE_WRITE" "STALE_WRITE" "$(json_get "$BODY_FILE" "d.code")"

# --- 20.7 Delete ------------------------------------------------------------

request DELETE "/disks/$DISK1" "$TOKEN"
check "DELETE /disks/{diskId} returns 200" "200" "$STATUS"
request DELETE "/disks/$DISK1" "$TOKEN"
check "repeat DELETE returns 404" "404" "$STATUS"
request DELETE "/disks/$DISK2" "$TOKEN"
check "DELETE of the last disk returns 200" "200" "$STATUS"
list_until "GET /disks after deleting every disk returns 200 with empty disks" "$TOKEN" 200 \
  "Array.isArray(d.disks) && d.disks.length === 0"

# Clean up the second identity's disk (best effort, not asserted).
request DELETE "/disks/$DISK_B" "$TOKEN_B"

# --- 20.10 Token must not appear in SAM Local output -----------------------

if [ -n "$LOG_FILE" ]; then
  if grep -F -q -e "$TOKEN" -e "$TOKEN_B" "$LOG_FILE"; then
    fail "SAM Local log does not contain an issued management token"
  else
    pass "SAM Local log does not contain an issued management token"
  fi
else
  echo "SKIP: no SAM Local log file given; token-in-logs check not run"
fi

# --- Result -----------------------------------------------------------------

if [ "$FAILURES" -eq 0 ]; then
  echo "Journey result: PASS"
  exit 0
fi
echo "Journey result: FAIL ($FAILURES failed)"
exit 1
